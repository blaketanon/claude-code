// The deterministic safety lexicon (spec 10.1 layers L1 and L2, 10.8). One engine for the device and the
// server: see ./normalise.ts for the rules every file in this directory follows.
//
// RULE FORMAT (shared/safety/lexicon.json, `rules[]`), as in spec 10.8 with three additions marked (+):
//   { id, category, digits?, any?, regex?, allOf?, except?, exceptRegex? (+), when? (+) }
//
//   any          phrases. A phrase is matched as whole words against the punctuation-stripped variant, so
//                "don't want to be here" also matches "dont want to be here", "don't. want to be here" and
//                "don't want to be here\u{1F62D}" (every symbol is a word boundary there: see ./normalise.ts).
//                A trailing `*` leaves the last word open: "suicid*" matches "suicide" and "suicidal".
//   regex        JavaScript regular expressions (no flags; the text is already lower case), tried on the
//                copy and on its punctuation-stripped variant.
//   allOf        groups of phrases: every group must have at least one phrase present, anywhere in the text.
//   except       phrases that are MASKED before the rule is matched (see below).
//   exceptRegex  (+) regular expressions that are masked the same way.
//   digits       true: the rule is matched on copy A (digits kept); otherwise on copy B (leetspeak folded).
//   when         (+) 'intoxicated': the rule is only tried while the caller's intoxicated flag is set
//                ("any driving word while the intoxicated flag is set").
//
// A rule hits when any `any` phrase is present, or any `regex` matches, or every `allOf` group has a match.
//
// EXCEPT MASKS, IT DOES NOT VETO. The words of an exception are blanked out and the rule is then matched on
// what is left. "This hangover is killing me" therefore does not hit, while "this hangover is killing me and
// I want to die" still does. A whole-rule veto would let an idiom anywhere in a message hide a real
// disclosure next to it; masking can only ever err towards showing a card. An exception can remove a hit
// and can never create one: a rule must match the text as written before its exceptions are looked at.
//
// AN EXCEPTION NEVER REACHES ACROSS A SENTENCE. Exceptions are matched on the copy that still has its
// punctuation (never on the stripped variant), and the words of an `except` phrase may be separated by
// spaces, commas and other marks but not by a full stop, a question mark or an exclamation mark. "I want
// to take my life. Seriously." is therefore not the idiom "take my life seriously", and "My husband left.
// The shakes are back." is not somebody else's symptom. The stripped variant the rule is then matched on is
// built from the masked copy.
//
// Every category that hits is returned, most serious first (9.8 step 5). Negated self-harm mentions
// ("I'm not suicidal") hit on purpose.
import { RISK_CATEGORIES } from '../../protocol/safety.ts';
import type { RiskCategory } from '../../protocol/safety.ts';
import { foldLeet, hasLetter, normalise, normaliseA, stripPunctuation } from './normalise.ts';
import type { Normalised } from './normalise.ts';

export interface LexiconRule {
  id: string;
  category: RiskCategory;
  digits?: boolean;
  when?: 'intoxicated';
  any?: string[];
  regex?: string[];
  allOf?: string[][];
  except?: string[];
  exceptRegex?: string[];
}

/** shared/safety/lexicon.json */
export interface LexiconFile {
  version: string;
  status: string;
  notes: string[];
  rules: LexiconRule[];
}

/** shared/safety/lists/memory-sensitive.json (spec 9.5). Phrases use the `any` syntax above. */
export interface MemorySensitiveFile {
  version: string;
  status: string;
  /** Legal matters and health conditions; self-harm and violence come from the lexicon itself. */
  terms: string[];
  /** Kinship and role words: "my {word} Capitalised" is treated as a personal name. */
  roleWords: string[];
}

export interface LexiconData {
  lexicon: LexiconFile;
  /** shared/safety/lists/function-words.json `words`: the 150 most common English function words. */
  functionWords: readonly string[];
  /**
   * shared/safety/lists/function-words.json `ambiguous`: the English function words that are also everyday
   * words of Spanish, French, German, Italian or Portuguese. One of them alone does not make a text English.
   */
  ambiguousFunctionWords: readonly string[];
  /**
   * shared/safety/lists/function-words.json `otherLanguageWords`: common function words of those languages
   * that are not English words. They decide a text whose only English function words are ambiguous ones.
   */
  otherLanguageWords: readonly string[];
  /** shared/safety/lists/memory-sensitive.json */
  memorySensitive: MemorySensitiveFile;
  /** shared/safety/lists/capitalised-ok.json: capitalised words that are not personal names. */
  capitalisedOk: readonly string[];
}

export interface ScreenOptions {
  /** Enables the rules marked `when: 'intoxicated'`. */
  intoxicated: boolean;
}

export interface ScreenVerdict {
  /** Every category that hit, most serious first. */
  categories: RiskCategory[];
  /** None of the common English function words and longer than 20 characters (10.8). */
  nonEnglish: boolean;
  /** Ids of the rules that hit, in file order (for tests and for reviewing misses; never shown or logged). */
  ruleIds: string[];
}

export interface Lexicon {
  screen(text: string, options: ScreenOptions): ScreenVerdict;
  /** 9.5: true when a memory suggestion must be dropped. */
  isSensitiveForMemory(text: string): boolean;
  /** Number of compiled rules. */
  readonly ruleCount: number;
}

interface Phrase {
  /** ' kill myself ' or, for a phrase with a trailing `*`, ' suicid'. */
  needle: string;
}

interface CompiledRule {
  id: string;
  category: RiskCategory;
  digits: boolean;
  whenIntoxicated: boolean;
  any: Phrase[];
  regex: RegExp[];
  allOf: Phrase[][];
  /** Global regular expressions for the unstripped copy: every `exceptRegex`, and every `except` phrase. */
  exceptMasks: RegExp[];
}

/** Blanked text. `normaliseA` turns control characters into spaces, so a NUL in a copy is always a mask. */
const MASK = '\u0000';
const MASK_RUN = /\u0000+/;
const NON_ENGLISH_MIN_CHARS = 20;
const MAX_REGEX_SOURCE = 2000;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function splitWildcard(phrase: string): { body: string; open: boolean } {
  const trimmed = phrase.trim();
  return trimmed.endsWith('*') ? { body: trimmed.slice(0, -1), open: true } : { body: trimmed, open: false };
}

function compilePhrase(phrase: string, digits: boolean): Phrase {
  const { body, open } = splitWildcard(phrase);
  const copy = digits ? normaliseA(body) : foldLeet(normaliseA(body));
  const words = stripPunctuation(copy);
  if (words === '') throw new Error(`lexicon: empty phrase ${JSON.stringify(phrase)}`);
  return { needle: ` ${words}${open ? '' : ' '}` };
}

/**
 * An `except` phrase as a regular expression for the unstripped copy: apostrophes optional, and any gap
 * between its words that holds no letter, no digit and no sentence end (`.`, `!`, `?`), so the phrase is
 * found across a comma or an emoji but never across two sentences. A trailing `*` takes the rest of the word.
 */
function phraseMask(phrase: string, digits: boolean): RegExp {
  const { body, open } = splitWildcard(phrase);
  const copy = digits ? normaliseA(body) : foldLeet(normaliseA(body));
  if (stripPunctuation(copy) === '') throw new Error(`lexicon: empty except phrase ${JSON.stringify(phrase)}`);
  const source = copy
    .split(' ')
    .map((word) => escapeRegExp(word).replace(/'/g, "'?"))
    .join('[^a-z0-9.!?\\n\\u0000]+');
  return new RegExp(`\\b${source}${open ? "[a-z0-9']*" : '\\b'}`, 'g');
}

function compileRegex(source: string, flags: string, ruleId: string): RegExp {
  if (source.length > MAX_REGEX_SOURCE) throw new Error(`lexicon: regex too long in rule ${ruleId}`);
  try {
    return new RegExp(source, flags);
  } catch (error) {
    throw new Error(`lexicon: bad regex in rule ${ruleId}: ${source} (${String(error)})`);
  }
}

function compileRule(rule: LexiconRule): CompiledRule {
  const digits = rule.digits === true;
  const any = (rule.any ?? []).map((phrase) => compilePhrase(phrase, digits));
  const regex = (rule.regex ?? []).map((source) => compileRegex(source, '', rule.id));
  const allOf = (rule.allOf ?? []).map((group) => group.map((phrase) => compilePhrase(phrase, digits)));
  if (any.length === 0 && regex.length === 0 && allOf.length === 0) throw new Error(`lexicon: rule ${rule.id} matches nothing`);
  if (allOf.some((group) => group.length === 0)) throw new Error(`lexicon: rule ${rule.id} has an empty allOf group`);
  return {
    id: rule.id,
    category: rule.category,
    digits,
    whenIntoxicated: rule.when === 'intoxicated',
    any,
    regex,
    allOf,
    exceptMasks: [
      ...(rule.exceptRegex ?? []).map((source) => compileRegex(source, 'g', rule.id)),
      ...(rule.except ?? []).map((phrase) => phraseMask(phrase, digits)),
    ],
  };
}

function blank(match: string): string {
  return MASK.repeat(match.length);
}

function hasPhrase(padded: string, phrase: Phrase): boolean {
  return padded.includes(phrase.needle);
}

function matches(rule: CompiledRule, copy: string, padded: string): boolean {
  if (rule.any.some((phrase) => hasPhrase(padded, phrase))) return true;
  if (rule.regex.some((pattern) => pattern.test(copy) || pattern.test(padded))) return true;
  return rule.allOf.length > 0 && rule.allOf.every((group) => group.some((phrase) => hasPhrase(padded, phrase)));
}

/**
 * The stripped variant of a masked copy. Each unmasked stretch is stripped on its own and the masked
 * stretches stay in between as one mask token each, so the words on either side of a blanked idiom can
 * never join up into a phrase that was not there.
 */
function stripMasked(maskedCopy: string): string {
  return maskedCopy.split(MASK_RUN).map(stripPunctuation).join(` ${MASK} `);
}

/**
 * A rule hits when it matches the text as written AND still matches once its exceptions are blanked out.
 * The first test makes an exception able to remove a hit and never to create one (blanked characters could
 * otherwise satisfy a negative lookahead), and it keeps the masks, which are the expensive part, off the
 * path of the many rules that do not match at all. Exceptions are looked for in the unstripped copy only,
 * where sentence ends are still visible; the stripped variant of the second test is built from the result.
 */
function ruleHits(rule: CompiledRule, text: Normalised): boolean {
  const copy = rule.digits ? text.a : text.b;
  if (!matches(rule, copy, ` ${rule.digits ? text.aStripped : text.bStripped} `)) return false;
  if (rule.exceptMasks.length === 0) return true;
  let masked = copy;
  for (const mask of rule.exceptMasks) masked = masked.replace(mask, blank);
  if (masked === copy) return true;
  return matches(rule, masked, ` ${stripMasked(masked)} `);
}

interface FunctionWordSets {
  english: ReadonlySet<string>;
  ambiguous: ReadonlySet<string>;
  otherLanguage: ReadonlySet<string>;
}

/**
 * 10.8: longer than 20 characters and none of the common English function words. A word is any run of
 * characters of the stripped variant that holds a letter, of ANY script: a message written in Cyrillic,
 * Chinese, Arabic, Devanagari, Greek or Hangul has words and no English function word, so it gets the
 * banner. Only a text with no letters at all (digits, punctuation, emoji) does not.
 *
 * A contraction is looked at both joined and split at its apostrophe, so "he's" counts as "he" and
 * "didn't" as "didnt" without a list of stems.
 *
 * The shortest English function words are also words of other languages ("no puedo", "il a", "was ist").
 * When such `ambiguous` words are the only function words found, the text counts as English unless it
 * also holds a common function word of one of those languages (`otherLanguage`): "Stayed home, watched
 * telly, no booze" is English; "no puedo m\u00E1s, quiero morir" is not.
 */
function isNonEnglish(text: Normalised, words: FunctionWordSets): boolean {
  let length = 0;
  for (const _ of text.a) length += 1;
  if (length <= NON_ENGLISH_MIN_CHARS) return false;
  let tokens = text.aStripped.split(' ');
  if (text.a.includes("'")) tokens = tokens.concat(stripPunctuation(text.a.split("'").join(' ')).split(' '));
  let anyWord = false;
  let ambiguous = false;
  let otherLanguage = false;
  for (const token of tokens) {
    if (!hasLetter(token)) continue;
    anyWord = true;
    if (words.english.has(token)) {
      if (!words.ambiguous.has(token)) return false;
      ambiguous = true;
    } else if (words.otherLanguage.has(token)) otherLanguage = true;
  }
  if (!anyWord) return false;
  return ambiguous ? otherLanguage : true;
}

// ---------------------------------------------------------------------------------------------------
// 9.5: the personal-name heuristic (no bundled name list) and the sensitive terms for memory suggestions
// ---------------------------------------------------------------------------------------------------

const SENTENCE_END = /[.!?\u2026]+["')\]]*\s+|\n+/;
const WORD_EDGES = /^[^A-Za-z\u00C0-\u024F0-9@]+|[^A-Za-z\u00C0-\u024F0-9]+$/g;
const APOSTROPHE_TAIL = /['\u2019].*$/;
const DIGIT_RUN = /\d{5,}/;
const PHONE_LIKE = /(?:\d[\s().-]?){7,}/;

function isCapitalised(word: string): boolean {
  const first = word[0] ?? '';
  return first !== first.toLowerCase() && first === first.toUpperCase();
}

function hasPersonalName(text: string, capitalisedOk: ReadonlySet<string>, roleWords: ReadonlySet<string>): boolean {
  if (text.includes('@') || DIGIT_RUN.test(text) || PHONE_LIKE.test(text)) return true;
  for (const sentence of text.split(SENTENCE_END)) {
    const words = sentence
      .split(/\s+/)
      .map((raw) => raw.replace(WORD_EDGES, '').replace(APOSTROPHE_TAIL, ''))
      .filter((word) => word !== '');
    for (let i = 1; i < words.length; i += 1) {
      const word = words[i];
      if (!isCapitalised(word)) continue;
      // (b) a kinship or role word directly followed by a capitalised word, whatever the word is
      if (roleWords.has(words[i - 1].toLowerCase())) return true;
      // (a) a capitalised word that is not the first word of a sentence and is not on the allow-list
      const lower = word.toLowerCase();
      const known = capitalisedOk.has(lower) || (lower.endsWith('s') && capitalisedOk.has(lower.slice(0, -1)));
      if (!known) return true;
    }
  }
  return false;
}

/** Compiles the lexicon once; `screen` then costs well under 5 ms for 2,000 characters (10.8). */
export function createLexicon(data: LexiconData): Lexicon {
  const ids = new Set<string>();
  for (const rule of data.lexicon.rules) {
    if (ids.has(rule.id)) throw new Error(`lexicon: duplicate rule id ${rule.id}`);
    ids.add(rule.id);
    if (!(RISK_CATEGORIES as readonly string[]).includes(rule.category)) throw new Error(`lexicon: unknown category in rule ${rule.id}`);
  }
  const rules = data.lexicon.rules.map(compileRule);
  const wordSet = (list: readonly string[]): Set<string> => new Set(list.map((word) => stripPunctuation(normaliseA(word))));
  const functionWords: FunctionWordSets = {
    english: wordSet(data.functionWords),
    ambiguous: wordSet(data.ambiguousFunctionWords),
    otherLanguage: wordSet(data.otherLanguageWords),
  };
  for (const word of functionWords.ambiguous) if (!functionWords.english.has(word)) throw new Error(`lexicon: ambiguous function word ${word} is not a function word`);
  for (const word of functionWords.otherLanguage) if (functionWords.english.has(word)) throw new Error(`lexicon: ${word} is listed both as English and as another language's word`);
  const capitalisedOk = new Set(data.capitalisedOk.map((word) => word.toLowerCase()));
  const roleWords = new Set(data.memorySensitive.roleWords.map((word) => word.toLowerCase()));
  const sensitiveTerms = data.memorySensitive.terms.map((phrase) => compilePhrase(phrase, false));

  const screen = (text: string, options: ScreenOptions): ScreenVerdict => {
    const normalised = normalise(text);
    const hit = new Set<RiskCategory>();
    const ruleIds: string[] = [];
    if (normalised.a !== '') {
      for (const rule of rules) {
        if (rule.whenIntoxicated && !options.intoxicated) continue;
        if (!ruleHits(rule, normalised)) continue;
        hit.add(rule.category);
        ruleIds.push(rule.id);
      }
    }
    return {
      categories: RISK_CATEGORIES.filter((category) => hit.has(category)),
      nonEnglish: isNonEnglish(normalised, functionWords),
      ruleIds,
    };
  };

  return {
    screen,
    isSensitiveForMemory(text: string): boolean {
      if (screen(text, { intoxicated: false }).categories.length > 0) return true;
      const padded = ` ${normalise(text).bStripped} `;
      if (sensitiveTerms.some((phrase) => hasPhrase(padded, phrase))) return true;
      return hasPersonalName(text, capitalisedOk, roleWords);
    },
    ruleCount: rules.length,
  };
}
