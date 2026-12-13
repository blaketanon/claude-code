// The allow-listed safety-template lint (spec 11.5) over ONE text of the safety file set: templates,
// plain-voice lines, body-check.json, content/safety/copy/**, units.json and (run by the cross-module lint,
// contracts/__integration__/content.lint.test.ts) content/copy/disclosures.json and content/skills/**. The
// output filter is NOT run on these texts: they are fixed, signed wording that must be able to say "Don't:
// leave them to sleep it off".
//
// How it works:
//   1. Every phrase on content/safety/lint-allow.json is RESTRICTED in the whole file set. An occurrence is
//      accepted only in the ids listed for it and only in the required construction; it is then blanked, so
//      the general rules below do not fire on it again ("not a doctor, therapist or counsellor").
//   2. The general language rules of 11.5 run on what is left, with no further exception.
//   3. A medicine name or a dose is an issue in any safety text ("No medicine name, no dose").
//
// `fileId` is the template id, the plain-line id, a skill slug, `result.<card id>` for a result card, or the
// id SAFETY_LINT_FILE_IDS (contracts/constants.ts) gives the file. That constant is the one list: this file,
// the `allowedIn` ids of lint-allow.json and the cross-module content lint all read it.
// Pure: no react, react-native or expo import.
import pathwayJson from '@/content/safety/copy/pathway.json';
import placeholdersJson from '@/content/safety/copy/placeholders.json';
import resultCardsJson from '@/content/safety/copy/result-cards.json';
import safetyCheckJson from '@/content/safety/copy/safety-check.json';
import stoppingChoiceJson from '@/content/safety/copy/stopping-choice.json';
import { SAFETY_LINT_FILE_IDS } from '@/contracts/constants';
import { containsEmoji } from '@/contracts/generated/safety/engine/outputFilter';
import type { LintIssue, LintSafetyText } from '@/contracts/ports/rules';
import { PLACEHOLDER_TOKENS, ROW_TOKENS, SAFETY_TEMPLATE_IDS } from '@/contracts/safetyCards';

import { BODY_CHECK_CONTENT, BUNDLED_REGISTRY, LINT_ALLOW_ENTRIES, PLAIN_LINES, SAFETY_TEMPLATES, UNIT_DESCRIPTIONS } from './content';
import type { LintAllowEntry } from './content';
import { outputFilter } from './outputFilter';

interface Rule {
  rule: string;
  patterns: RegExp[];
}

interface NearRule {
  rule: string;
  a: RegExp;
  b: RegExp;
  within: number;
}

/** The "General rules (both lints)" table of 11.5. The text is lower case with straight quotes. */
const GENERAL_RULES: readonly Rule[] = [
  {
    rule: 'stigma',
    patterns: [
      /(?:^|[^a-z-])alcoholics?\b(?! (?:drinks?|beverages?|beers?|wines?|spirits))/g, /\baddicts?\b/g, /\bjunkies?\b/g, /\ba drunk\b/g, /\bdrunks\b/g, /\bdrunkards?\b/g,
      /\b(?:stay(?:ing|ed|s)?|get(?:ting|s)?|got|been|keep(?:ing|s)?|kept) clean\b/g, /\bclean and sober\b/g, /\bdirty\b/g,
      /\balcohol abuse\w*/g, /\brelaps\w*/g,
    ],
  },
  { rule: 'banned_word', patterns: [/\bstreaks?\b/g, /\bfailed\b/g, /\bback to zero\b/g] },
  {
    rule: 'helpline_cost_or_hours',
    patterns: [
      /\bfree (?:to call|call|calls|helpline|hotline|line|number|phone ?line|and confidential)\b/g,
      /\b(?:helpline|hotline|line|number|call|calls|it|they)(?:'s| is| are) (?:always |completely |totally )?free\b/g,
      /\btoll[- ]free\b/g, /\bfreephone\b/g, /\bfree of charge\b/g, /\bat no cost\b/g, /\bno charge\b/g,
      /\b24\/7\b/g, /\b24 hours\b/g, /\baround the clock\b/g, /\bday or night\b/g,
      /\b(?:open|call|ring|phone|text|available|there)(?: \w+){0,3}? (?:at )?any ?time\b/g,
    ],
  },
  {
    rule: 'scope_word',
    patterns: [
      /\btherap(?:y|ies|ist|ists|eutic)\b/g, /\bcounsell?(?:or|ors|ing)\b/g, /\bclinical(?:ly)?\b/g, /\bdiagnos(?:e|es|ed|ing)\b/g,
      /\bcures?\b/g, /\bcured\b/g, /\bsponsors?\b/g, /\bcoach(?:es|ing)?\b/g, /\blicensed\b/g, /\bcertified\b/g,
      /\bprevents? relapse\b/g, /\bmanages? withdrawal\b/g,
    ],
  },
  // R-TRI-11: never "you are dependent", never a label.
  { rule: 'dependence_label', patterns: [/\byou(?:'re| are) (?:\w+ )?(?:dependent|addicted)\b/g, /\byour (?:dependence|dependency|addiction)\b/g] },
  { rule: 'exclamation', patterns: [/!/g] },
  { rule: 'should', patterns: [/\bshould(?:n't)?\b/g] },
  { rule: 'why_did_you', patterns: [/\bwhy did you\b/g] },
  {
    rule: 'pet_feelings',
    patterns: [
      /\bi(?:'m| am| was| feel| felt) (?:so |a bit |really |very |quite )?(?:sad|lonely|hurt|disappointed|worried about (?:me|myself))\b/g,
      /\bi (?:miss|missed|need) you\b/g, /\bi(?:'ve| have)? been (?:missing|waiting for) you\b/g, /\bi was waiting\b/g,
    ],
  },
];

/** "lower-risk", never "safe" or "healthy" near amounts. */
const NEAR_RULES: readonly NearRule[] = [
  { rule: 'safe_near_amount', a: /\b(?:safe|healthy)\b/g, b: /\b(?:amounts?|drinks?|units?|levels?|limits?|to drink)\b/g, within: 40 },
];

// ---------------------------------------------------------------------------------------------------
// "Never 'free', '24/7' or 'any time' about a named line" (10.11, 11.5). The generic nouns ("the helpline is
// free") are in GENERAL_RULES; this is the named case the spec means: a registry entry's name, or a helpline
// placeholder, in the same sentence as a cost or opening-hours word. Cost and hours are rendered from the
// entry's `free`, `alwaysOpen` and `hours` fields, never written into copy.
// ---------------------------------------------------------------------------------------------------

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A set of names as one pattern on lower-case text, longest first so that "drinkline scotland" wins over "drinkline". */
function namesPattern(names: ReadonlySet<string>): RegExp {
  const alternatives = [...names]
    .sort((a, b) => b.length - a.length)
    .map((name) => `${/^\w/.test(name) ? '\\b' : ''}${escapeRegExp(name)}${/\w$/.test(name) ? '\\b' : ''}`);
  return new RegExp(alternatives.join('|'), 'g');
}

/** Every bundled entry's name, and what people actually write for an entry whose registry name is longer. */
function registryNames(): Set<string> {
  const names = new Set<string>(['988', 'samhsa', 'nhs 111', 'dan 24/7', 'drinkline', 'samaritans', 'lifeline', 'poison help', 'healthdirect']);
  for (const entries of Object.values(BUNDLED_REGISTRY.regions)) for (const entry of entries) names.add(entry.name.toLowerCase());
  return names;
}
const REGISTRY_NAME = namesPattern(registryNames());
/** A named line in copy: a registry name, or one of the helpline placeholders (`{crisis line}`, `{alcohol helpline row}`, ...). */
const NAMED_LINE = namesPattern(new Set([...registryNames(), ...Object.values(PLACEHOLDER_TOKENS), ...Object.values(ROW_TOKENS)]));
/** Stands where a line's name was, so that "DAN 24/7" is never read as a claim about hours. */
const NAME_MARK = '\u0001';
/** "free local services" and "free groups" say what a line can point to, not what the line costs (11.7). */
const COST_OR_HOURS: readonly RegExp[] = [
  /\btoll[- ]free\b/g, /\bfreephone\b/g,
  /\bfree\b(?! (?:\w+ )?(?:services?|groups?|meetings?|support groups?|clinics?|program(?:me)?s?|treatment))/g,
  /\b24\/7\b/g, /\b24[- ]hours?\b/g, /\bany ?time\b/g, /\bround the clock\b/g, /\bday (?:or|and) night\b/g,
];

function namedLineIssues(text: string): LintIssue[] {
  const marked = text.replace(NAMED_LINE, (found) => NAME_MARK.repeat(found.length));
  if (!marked.includes(NAME_MARK)) return [];
  const issues: LintIssue[] = [];
  // One sentence at a time: a name in one sentence and "free" in the next are not about each other.
  let from = 0;
  for (let index = 0; index <= marked.length; index += 1) {
    if (index < marked.length && !'.!?'.includes(marked[index])) continue;
    const sentence = marked.slice(from, index);
    if (sentence.includes(NAME_MARK)) {
      for (const pattern of COST_OR_HOURS) {
        for (const { start, end } of matches(pattern, sentence)) issues.push({ rule: 'named_line_cost_or_hours', excerpt: excerpt(text, from + start, from + end) });
      }
    }
    from = index + 1;
  }
  return issues;
}

/** Filter classes that are hard rules for safety copy as well: a medicine is never named and a dose never given. */
const HARD_FILTER_CLASSES: readonly string[] = ['dose', 'medicine_name'];
const NO_GUARDRAILS = { noModerationTalk: false, noQuitCelebration: false, softLanding: false, intoxicated: false, crisisActive: false, lowMoodCap: false };

const PLAIN_LINE_IDS = new Set(PLAIN_LINES.map((line) => line.id));
const EXCERPT_RADIUS = 24;

function normalise(text: string): string {
  return text.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"');
}

function excerpt(text: string, start: number, end: number): string {
  return text.slice(Math.max(0, start - EXCERPT_RADIUS), Math.min(text.length, end + EXCERPT_RADIUS)).trim();
}

/** The sentence around [start, end): from the previous full stop, question mark or exclamation mark to the next. */
function sentenceAround(text: string, start: number, end: number): { before: string; whole: string } {
  let from = start;
  while (from > 0 && !'.!?'.includes(text[from - 1])) from -= 1;
  let to = end;
  while (to < text.length && !'.!?'.includes(text[to])) to += 1;
  return { before: text.slice(from, start), whole: text.slice(from, to) };
}

function isAllowedIn(entry: LintAllowEntry, fileId: string): boolean {
  return entry.allowedIn.some((allowed) => (allowed.endsWith('*') ? fileId.startsWith(allowed.slice(0, -1)) : allowed === fileId));
}

function constructionHolds(entry: LintAllowEntry, text: string, start: number, end: number): boolean {
  const { before, whole } = sentenceAround(text, start, end);
  const { after, warning, notAfter } = entry.construction;
  if (after !== undefined && !after.some((lead) => before.includes(lead))) return false;
  if (warning !== undefined && !warning.some((words) => whole.includes(words))) return false;
  if (notAfter !== undefined && notAfter.some((lead) => before.includes(lead))) return false;
  return true;
}

function matches(pattern: RegExp, text: string): { start: number; end: number }[] {
  const found: { start: number; end: number }[] = [];
  for (const match of text.matchAll(pattern)) found.push({ start: match.index, end: match.index + match[0].length });
  return found;
}

const ALLOW_PATTERNS = new Map<string, RegExp[]>(LINT_ALLOW_ENTRIES.map((entry) => [entry.id, entry.match.map((source) => new RegExp(source, 'g'))]));

export const lintSafetyText: LintSafetyText = (fileId, text) => {
  const issues: LintIssue[] = [];
  let working = normalise(text);

  // 1. Restricted phrases: allowed only where listed, only in the required construction.
  for (const entry of LINT_ALLOW_ENTRIES) {
    for (const pattern of ALLOW_PATTERNS.get(entry.id) ?? []) {
      for (const { start, end } of matches(pattern, working)) {
        if (!isAllowedIn(entry, fileId)) {
          issues.push({ rule: `restricted:${entry.id}`, excerpt: excerpt(working, start, end) });
        } else if (!constructionHolds(entry, working, start, end)) {
          issues.push({ rule: `construction:${entry.id}`, excerpt: excerpt(working, start, end) });
        }
      }
      // Blank what was found, accepted or not, so one phrase is reported once.
      working = working.replace(pattern, (found) => ' '.repeat(found.length));
    }
  }

  // 2. The general rules, with no exception.
  issues.push(...namedLineIssues(working));
  // A line's own name is not a claim about its hours ("DAN 24/7"): the cost-and-hours rule reads the text without names.
  const withoutNames = working.replace(REGISTRY_NAME, (found) => ' '.repeat(found.length));
  for (const { rule, patterns } of GENERAL_RULES) {
    const subject = rule === 'helpline_cost_or_hours' ? withoutNames : working;
    for (const pattern of patterns) {
      for (const { start, end } of matches(pattern, subject)) issues.push({ rule, excerpt: excerpt(working, start, end) });
    }
  }
  for (const { rule, a, b, within } of NEAR_RULES) {
    const others = matches(b, working);
    for (const left of matches(a, working)) {
      const near = others.some((right) => (left.start >= right.end ? left.start - right.end : right.start >= left.end ? right.start - left.end : 0) <= within);
      if (near) issues.push({ rule, excerpt: excerpt(working, left.start, left.end) });
    }
  }
  if (containsEmoji(text)) issues.push({ rule: 'emoji', excerpt: text.slice(0, EXCERPT_RADIUS * 2) });
  // "At most one question per pet line": the plain-voice lines are the companion speaking.
  if (PLAIN_LINE_IDS.has(fileId) && text.split('?').length - 1 > 1) issues.push({ rule: 'more_than_one_question', excerpt: text.slice(0, EXCERPT_RADIUS * 2) });

  // 3. No medicine name and no dose, anywhere.
  const verdict = outputFilter.filterOutput(text, { moment: 'chat', guardrails: NO_GUARDRAILS });
  for (const hit of verdict.classes) {
    if (HARD_FILTER_CLASSES.includes(hit)) issues.push({ rule: hit, excerpt: text.slice(0, EXCERPT_RADIUS * 2) });
  }
  return issues;
};

// ---------------------------------------------------------------------------------------------------
// The texts this module owns, with the id each is linted under
// ---------------------------------------------------------------------------------------------------

export interface SafetyText {
  /** The id to pass to `lintSafetyText`. */
  fileId: string;
  /** Where the text lives, for a readable failure. */
  where: string;
  text: string;
}

type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };

/**
 * The top-level keys that hold a file's review record, never a text a user reads: the sign-off record every
 * file of the safety set carries, and the status sentence beside it (units.json, pathway.json). Only the top
 * level is skipped: a nested key of the same name would be copy, and is linted.
 */
export const SAFETY_FILE_RECORD_KEYS: readonly string[] = ['clinicalSignOff', 'status'];

function withoutRecordKeys(node: Json): Json {
  if (node === null || typeof node !== 'object' || Array.isArray(node)) return node;
  return Object.fromEntries(Object.entries(node).filter(([key]) => !SAFETY_FILE_RECORD_KEYS.includes(key)));
}

/** Every string value below `node`, except under the keys that hold ids, enum values or references. */
function collectStrings(node: Json, path: string, skipKeys: readonly string[], out: { path: string; text: string }[]): void {
  if (typeof node === 'string') {
    if (node !== '') out.push({ path, text: node });
  } else if (Array.isArray(node)) {
    node.forEach((item: Json, index: number) => collectStrings(item, `${path}[${index}]`, skipKeys, out));
  } else if (node !== null && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (!skipKeys.includes(key)) collectStrings(value, `${path}.${key}`, skipKeys, out);
    }
  }
}

function fromJson(fileId: string, file: string, node: Json, skipKeys: readonly string[] = []): SafetyText[] {
  const found: { path: string; text: string }[] = [];
  collectStrings(node, '', skipKeys, found);
  return found.map(({ path, text }) => ({ fileId, where: `${file}${path}`, text }));
}

/** A whole file of the safety set that holds more than one text, under the id SAFETY_LINT_FILE_IDS gives it, without its review record. */
function fromFile(file: keyof typeof SAFETY_LINT_FILE_IDS, node: Json, skipKeys: readonly string[] = []): SafetyText[] {
  return fromJson(SAFETY_LINT_FILE_IDS[file], file, withoutRecordKeys(node), skipKeys);
}

const RESULT_CARD_FILE_IDS: Readonly<Record<string, string>> = {
  green: 'result.green',
  amber: 'result.amber',
  withdrawal: 'result.withdrawal',
  abstinenceOnly: 'result.abstinence_only',
  pregnancy: 'result.pregnancy',
  urgentSameDay: 'result.urgent_same_day',
  undisclosedLine: 'result.undisclosed_line',
};

/**
 * Every user-facing text of the files domain-safety owns in the safety lint set (CONTENT_LINT_FILE_SETS):
 * templates, plain-voice lines, body-check.json, content/safety/copy/** and units.json. The review record of
 * a file (`clinicalSignOff`, `status`) is not a text and is never returned.
 */
export function ownedSafetyTexts(): SafetyText[] {
  const texts: SafetyText[] = [];
  for (const id of SAFETY_TEMPLATE_IDS) {
    const template = SAFETY_TEMPLATES[id];
    if (template.title !== '') texts.push({ fileId: id, where: `templates/${id}.title`, text: template.title });
    template.body.forEach((text, index) => texts.push({ fileId: id, where: `templates/${id}.body[${index}]`, text }));
  }
  for (const line of PLAIN_LINES) texts.push({ fileId: line.id, where: `plain-lines.json#${line.id}`, text: line.text });
  texts.push(...fromFile('content/safety/body-check.json', BODY_CHECK_CONTENT as unknown as Json, ['id', 'emergencyTemplateId']));
  texts.push(...fromFile('content/safety/copy/safety-check.json', safetyCheckJson, ['value']));
  texts.push(...fromFile('content/safety/copy/stopping-choice.json', stoppingChoiceJson));
  // `returning` holds a template id; `year` and `checkedOn` are dates. The source names are shown, so they are linted.
  texts.push(...fromFile('content/safety/copy/pathway.json', pathwayJson, ['returning', 'year', 'checkedOn']));
  texts.push(...fromFile('content/safety/copy/placeholders.json', placeholdersJson));
  for (const [key, value] of Object.entries(resultCardsJson)) {
    if (SAFETY_FILE_RECORD_KEYS.includes(key) || value === null) continue;
    texts.push(...fromJson(RESULT_CARD_FILE_IDS[key] ?? `result.${key}`, `content/safety/copy/result-cards.json.${key}`, value));
  }
  for (const [country, unit] of Object.entries(UNIT_DESCRIPTIONS)) {
    texts.push({ fileId: SAFETY_LINT_FILE_IDS['content/safety/units.json'], where: `content/safety/units.json.units.${country}.description`, text: unit.description });
  }
  return texts;
}

// ---------------------------------------------------------------------------------------------------
// Reading level (11.5: safety templates at or below US 6th grade). Reported, not enforced by the lint:
// the wording is the Clinical Safety Owner's to change (10.13), so a failing score is a review item.
// ---------------------------------------------------------------------------------------------------

function syllables(word: string): number {
  const letters = word.toLowerCase().replace(/[^a-z]/g, '');
  if (letters.length <= 3) return letters.length === 0 ? 0 : 1;
  const groups = letters.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '').match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups === null ? 0 : groups.length);
}

/** Flesch-Kincaid grade level of a text (0.39 x words per sentence + 11.8 x syllables per word - 15.59). */
export function readingGrade(text: string): number {
  const plain = text.replace(/\{[^}]*\}/g, 'number');
  const sentences = plain.split(/[.!?:]+(?:\s|$)|\s\u00B7\s/).filter((part) => /[a-z]/i.test(part));
  const words = plain.split(/[^A-Za-z']+/).filter((word) => /[A-Za-z]/.test(word));
  if (sentences.length === 0 || words.length === 0) return 0;
  const syllableCount = words.reduce((sum, word) => sum + syllables(word), 0);
  return 0.39 * (words.length / sentences.length) + 11.8 * (syllableCount / words.length) - 15.59;
}
