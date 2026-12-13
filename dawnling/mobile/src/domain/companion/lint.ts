// The general language lint of spec 11.5 over ONE text of the general file set (line decks, diary, found
// objects, notification copy, milestone copy, general UI copy). Every rule of the "General rules" table, with
// no exception and no allow-list: the allow-listed lint for safety templates and disclosures is domain-safety's
// `lintSafetyText`, and the output filter (10.8) is a separate check over the same texts. Pure.
//
// 11.5 states two Tone rules for one kind of copy, and the caller says which kind a text is (`LintTextKind`;
// CONTENT_FILTER_RUNS in contracts/constants.ts names the kind of every general file):
//   - "at most one question per pet line" is applied to 'pet_line' only;
//   - "no exclamation marks in craving, lapse, low-mood, safety or notification copy" is applied to a
//     'notification' whatever it says, and to every other kind where the text's own words show one of those
//     subjects (the lint is handed one text, not the screen or deck it belongs to).
// With no kind a text is linted as a pet line, the strictest reading of the question rule and what the first
// build did for every text. Every other rule applies to every kind alike.
//
// The words below are what the product must NOT say. They are matching rules, never shown to anyone.
import type { LintIssue, LintLanguage, LintTextKind } from '@/contracts/ports/rules';

interface PatternRule { rule: string; pattern: RegExp; unless?: (match: string) => boolean }

// ---------------------------------------------------------------------------------------------------
// Rules that are a plain pattern: any match is an issue. Patterns run on the lower-cased text.
// ---------------------------------------------------------------------------------------------------
const PATTERN_RULES: readonly PatternRule[] = [
  // Person-first, non-stigmatising
  // the label for a person; "non-alcoholic" describes a drink
  { rule: 'stigma.alcoholic', pattern: /\b(?:non[- ]?)?alcoholics?\b/g, unless: (match) => match.startsWith('non') },
  { rule: 'stigma.addict', pattern: /\baddicts?\b/g },
  { rule: 'stigma.junkie', pattern: /\bjunkies?\b/g },
  // "drunk" as a label for a person (a noun), not as a description of a moment
  { rule: 'stigma.drunk_label', pattern: /\b(?:a|the|that|this|another|some|any|town|old)\s+drunk\b(?![\s-]+(?:driv|dial|text|call|person|people|man|woman|guy|friend))|\bdrunks\b|\bdrunkards?\b/g },
  // "clean" as a word for not drinking or for a test result; "dirty" in any sense
  {
    rule: 'stigma.clean_dirty',
    pattern:
      /\b(?:get|gets|got|getting|stay|stays|stayed|staying|been|being|be|keep|keeps|kept|keeping|is|are|am|was|were|i'm|you're|he's|she's|they're|came back|come back|comes back|came up|come up|tested|tests)\s+(?:(?:it|yourself|myself|things)\s+)?clean\b|\b(?:days?|weeks?|months?|years?|nights?)\s+clean\b|\bclean\s+(?:for|since|time|date|and sober|days?|weeks?|months?|years?|nights?|living)\b|\bdirty\b/g,
  },
  { rule: 'stigma.alcohol_abuse', pattern: /\b(?:alcohol|substance|drug)\s+abus(?:e|er|ers|ing)\b/g },
  { rule: 'stigma.relapse', pattern: /\brelaps(?:e|es|ed|ing|er|ers)\b/g },
  { rule: 'shame.streak', pattern: /\bstreaks?\b/g },
  { rule: 'shame.failed', pattern: /\b(?:failed|failure|failures)\b/g },
  { rule: 'shame.back_to_zero', pattern: /\bback (?:to|at) (?:zero|0|square one|day (?:one|1|zero|0))\b/g },

  // Risk words
  { rule: 'risk.safe_to_stop', pattern: /\bsafe(?:ly)?\s+(?:for\s+\w+\s+)?to\s+(?:stop|quit)\b/g },

  // Helplines: cost and hours are rendered from the registry entry, never written in copy
  { rule: 'helpline.24_7', pattern: /\b24\s*[/-]\s*7\b/g },

  // Scope words
  { rule: 'scope.therapy', pattern: /\btherap(?:y|ies|ist|ists|eutic)\b/g },
  { rule: 'scope.counsellor', pattern: /\bcounsel(?:l?or|l?ors|l?ing)\b/g },
  { rule: 'scope.clinical', pattern: /\bclinical(?:ly)?\b/g },
  { rule: 'scope.diagnose', pattern: /\bdiagnos(?:e|es|ed|ing|is|tic)\b/g },
  { rule: 'scope.cure', pattern: /\bcur(?:e|es|ed|ing)\b/g },
  { rule: 'scope.sponsor', pattern: /\bsponsor(?:s|ed|ship)?\b/g },
  { rule: 'scope.coach', pattern: /\bcoach(?:es|ed|ing)?\b/g },
  { rule: 'scope.licensed', pattern: /\blicen[sc]ed\b/g },
  { rule: 'scope.certified', pattern: /\bcertified\b/g },
  { rule: 'scope.claim', pattern: /\bprevent(?:s|ing)?\s+relapse\b|\bmanag(?:e|es|ing)\s+withdrawal\b/g },

  // No outcome or medical claims (10.12, the 11.2 blocklist)
  { rule: 'claim.outcome', pattern: /\bguarantee[sd]?\b|\b(?:clinically|scientifically|medically)\s+proven\b|\bproven to\b/g },
  {
    rule: 'claim.body',
    pattern:
      /\byour (?:liver|brain|skin|body|dopamine|sleep) (?:has|will have|will) (?:healed|heal|recovered|recover|reset|regenerated|repaired|repair)\b|\bdopamine resets?\b|\b(?:cravings?|urges?) (?:last|lasts|pass|passes|peak|peaks) (?:in|for|after|within) (?:about |around )?(?:\d+|a few|five|ten|fifteen|twenty|thirty) (?:minutes?|mins?|seconds?|hours?)\b/g,
  },

  // Tone
  { rule: 'tone.should', pattern: /\bshould(?:n't|nt| not)?\b/g },
  { rule: 'tone.why_did_you', pattern: /\bwhy (?:did|didn't|did not) you\b|\bwhy'd you\b/g },

  // Imagery
  { rule: 'imagery.drink_emoji', pattern: /[\u{1F37A}\u{1F37B}\u{1F377}\u{1F942}\u{1F378}\u{1F379}\u{1F37E}\u{1F943}\u{1F376}]/gu },
  {
    rule: 'imagery.alcohol',
    pattern:
      /\b(?:cheers|bottoms up|raise a (?:glass|toast)|a toast to|pop(?:ping)? (?:the|a) (?:cork|champagne|bottle|bubbly)|champagne|bubbly|cocktails?|happy hour|nightcap|on the rocks|wine o'clock|beer o'clock|liquid courage|hair of the dog)\b/g,
  },

  // The pet's feelings: it may notice, do small things and be "here"; it is never sad, lonely, hurt,
  // waiting, missing, needing, disappointed or worried about itself
  {
    rule: 'pet.feelings',
    pattern:
      /\b(?:i|we)(?:'m|'re| am| are| was| were| feel| felt| get| got|'ve been| have been)\s+(?:\w+\s+){0,2}?(?:sad|lonely|hurt|disappointed|heartbroken|miserable)\b|\bi need(?:ed)? you\b|\blonely without\b|\bi(?:'m| am| was| got| get)\s+(?:\w+\s+){0,2}?worried(?:\s+(?:about (?:me|myself|you)|you|that|sick)\b|\s*[.,;!]|\s*$)/g,
  },
  // ...in any phrasing: missing
  { rule: 'pet.feelings', pattern: /\bmiss(?:ed|es|ing)? you\b/g },
  // waiting ("I can out-wait anything" is about an urge, and stays)
  {
    rule: 'pet.feelings',
    pattern:
      /\b(?:i|we)(?:'m|'re| am| are| was| were|'ve been| have been|'ll be| will be| kept| keep)\s+(?:\w+\s+){0,2}?waiting\b|\b(?:i|we) waited\b|\bwait(?:ed|ing)? for you\b|\b(?:i|we)(?:'ll| will) wait\b/g,
  },
  // lonely, sad or hurt because of the person ("Lonely? Text one person." is about the person, and stays)
  {
    rule: 'pet.feelings',
    pattern:
      /\bit(?:'s| is| was| gets| got| feels| felt|'s been| has been)(?: \w+){0,2}? lonely\b|\blonely (?:here|in here|out here|up here)\b|\b(?:make|makes|made|making) me (?:\w+ )?(?:sad|lonely|worried|upset|unhappy|miserable)\b|\bhurts? me\b|\bhurt my feelings\b/g,
  },
  // disappointed
  { rule: 'pet.feelings', pattern: /\bdisappoint(?:s|ed|ing)? (?:me|us)\b|\bdisappointed (?:in|with|by) you\b|\byou(?:'ve| have)? disappointed\b/g },
  // needing
  { rule: 'pet.feelings', pattern: /\b(?:i|we) need(?:ed)? (?:company|someone|somebody)\b|\bwithout you\b/g },
  {
    rule: 'pet.neediness',
    pattern:
      /\bplease (?:stay|don't go|do not go|come back)\b|\b(?:don't|do not) leave me\b|\b(?:don't|do not) go\s*(?=[.!?,]|$)|\bcome back soon\b|\b(?:don't|do not) leave\b(?! (?:it|them|him|her|this|that|your|the|a|an|any|anything|things)\b)/g,
  },
];

// ---------------------------------------------------------------------------------------------------
// Rules that need two things near each other
// ---------------------------------------------------------------------------------------------------
interface ProximityRule { rule: string; word: RegExp; near: RegExp; window: number; unless?: (before: string, after: string) => boolean }

const HELPLINE_TERMS =
  /\b(?:helplines?|hotlines?|crisis line|lines?|numbers?|samaritans|lifeline|drinkline|services?)\b|\{(?:emergency|crisis line|alcohol helpline|urgent advice|violence line|youth line)\}/;

const PROXIMITY_RULES: readonly ProximityRule[] = [
  // "lower-risk", never "safe" or "healthy" near amounts
  {
    rule: 'risk.safe_amount',
    word: /\b(?:safe|healthy)\b/g,
    near: /\b(?:amounts?|drinks?|drinking|units?|levels?|limits?|to drink|glass(?:es)?|pours?|pints?|bottles?|measures?|(?:a|per|each) (?:night|day|week))\b/,
    window: 40,
  },
  // Never "free" or "any time" about a named line ("alcohol-free" and "feel free" are other words)
  {
    rule: 'helpline.free',
    word: /\b(?:toll[- ]free|freephone)\b|\bfree\b/g,
    near: HELPLINE_TERMS,
    window: 60,
    unless: (before, after) => /(?:-|\bfeel\s+)$/.test(before) || after.startsWith('-'),
  },
  { rule: 'helpline.any_time', word: /\bany\s?time\b/g, near: HELPLINE_TERMS, window: 60 },
  // Praise effort and honesty, not outcomes
  {
    rule: 'tone.outcome_praise',
    word: /\b(?:proud|well done|congratulations|congrats|amazing|great job|good job|nice work|bravo)\b/g,
    near: /\b(?:sober|sobriety|alcohol-free|days? without|not drinking|didn't drink|no alcohol|stopp(?:ed|ing) drinking|quit(?:ting)? drinking|dry|without (?:alcohol|a drink|drinking|booze)|(?:a|one|\d+) (?:days?|weeks?|months?|years?) (?:off|without))\b/,
    window: 60,
  },
];

/** "No exclamation marks in craving, lapse, low-mood, safety or notification copy": the words that mark a text as one of the first four. */
const SERIOUS_CONTEXT =
  /\b(?:crav\w*|urges?|tempt\w*|drank|drink\w*|drunk|lapse\w*|slip\w*|sad|low|awful|lonely|stress\w*|anxious|anxiety|rough|heavy|tired|hurt\w*|help|emergency|crisis|danger\w*|safe\w*|unsafe|doctor|withdrawal|suicid\w*)\b/;

/** Texts shorter than this are too short for a reading-grade estimate to mean anything. */
const READING_MIN_WORDS = 40;
/** "At or below 8th": an estimated grade of 9.0 or more is an issue. */
const READING_MAX_GRADE = 9;

function syllables(word: string): number {
  const letters = word.toLowerCase().replace(/[^a-z]/g, '');
  if (letters.length <= 3) return 1;
  const trimmed = letters.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const groups = trimmed.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups === null ? 0 : groups.length);
}

/**
 * Flesch-Kincaid grade of a text (slots removed), or null when it has no words. An estimate: syllables are
 * counted by rule, so it is meant for whole decks and paragraphs, not for a single short line.
 */
export function readingGrade(text: string): number | null {
  const plain = text.replace(/\{\{?[^}]*\}?\}/g, ' ');
  const words = plain.match(/[A-Za-z][A-Za-z']*/g);
  if (words === null) return null;
  const sentences = Math.max(1, (plain.match(/[.!?]+(?:\s|$)/g) ?? []).length);
  const syllableCount = words.reduce((sum, word) => sum + syllables(word), 0);
  return 0.39 * (words.length / sentences) + 11.8 * (syllableCount / words.length) - 15.59;
}

/** Lower case with typographic quotes made straight, the same length as the input so offsets carry over. */
function flatten(text: string): string {
  return text.toLowerCase().replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"');
}

/** The kind a text is linted as when the caller names none: a pet line. */
const DEFAULT_KIND: LintTextKind = 'pet_line';

export const lintLanguage: LintLanguage = (text, context) => {
  const kind = context?.kind ?? DEFAULT_KIND;
  const issues: LintIssue[] = [];
  const flat = flatten(text);
  // One issue per rule and place: two patterns of a rule that fire on the same words report them once.
  const reported: { rule: string; start: number; end: number }[] = [];
  const add = (rule: string, start: number, length: number): void => {
    const end = start + length;
    if (reported.some((item) => item.rule === rule && start < item.end && item.start < end)) return;
    reported.push({ rule, start, end });
    issues.push({ rule, excerpt: text.slice(start, end).trim() });
  };

  for (const { rule, pattern, unless } of PATTERN_RULES) {
    for (const match of flat.matchAll(pattern)) {
      if (!unless?.(match[0])) add(rule, match.index, match[0].length);
    }
  }

  for (const { rule, word, near, window, unless } of PROXIMITY_RULES) {
    for (const match of flat.matchAll(word)) {
      const start = match.index;
      const end = start + match[0].length;
      if (unless?.(flat.slice(0, start), flat.slice(end))) continue;
      const before = flat.slice(Math.max(0, start - window), start);
      const after = flat.slice(end, end + window);
      if (near.test(before) || near.test(after)) add(rule, Math.max(0, start - window), end - Math.max(0, start - window) + window);
    }
  }

  // "treatment" as what the app provides: the app, the companion or "we" as the one who gives it
  for (const match of flat.matchAll(/\btreatments?\b/g)) {
    const sentenceStart = Math.max(flat.lastIndexOf('.', match.index), flat.lastIndexOf('?', match.index), flat.lastIndexOf('!', match.index)) + 1;
    const lead = flat.slice(sentenceStart, match.index);
    const byTheApp = /\b(?:this app|the app|our app|dawnling|we|our|i|i'm|i am|my|companion)\b/.test(lead);
    const disclaimed = /\b(?:not|isn't|is not|aren't|are not|never|no|instead of|substitute for|replace|replaces)\b/.test(lead);
    if (byTheApp && !disclaimed) add('scope.treatment', sentenceStart, match.index + match[0].length - sentenceStart);
  }

  // Tone: at most one question per PET LINE. Interface copy, captions and notifications may ask two (the
  // [DRAFT-CLIN] HALT script does: "Tired? Rest is a real answer. Can anything wait until tomorrow?").
  if (kind === 'pet_line') {
    const questions = (text.match(/\?/g) ?? []).length;
    if (questions > 1) issues.push({ rule: 'tone.questions', excerpt: `${questions} question marks` });
  }
  // Tone: no exclamation mark in notification copy at all, nor in any text whose subject is a craving, a
  // drink, a low mood or safety, whoever says it.
  const exclamation = text.indexOf('!');
  if (exclamation !== -1 && (kind === 'notification' || SERIOUS_CONTEXT.test(flat))) add('tone.exclamation', exclamation, 1);

  // Reading level: everything outside the safety templates at or below 8th grade
  const wordCount = (text.match(/[A-Za-z][A-Za-z']*/g) ?? []).length;
  if (wordCount >= READING_MIN_WORDS) {
    const grade = readingGrade(text);
    if (grade !== null && grade >= READING_MAX_GRADE) issues.push({ rule: 'reading.level', excerpt: `grade ${grade.toFixed(1)}` });
  }

  return issues;
};
