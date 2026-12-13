// Text normalisation for the safety lexicon (spec 10.8, "Normalisation (both engines)").
//
// This file is the single source of the matching semantics. `node shared/sync.mjs` copies it into
// mobile/src/contracts/generated/safety/engine/ and server/src/generated/safety/engine/, so the device and
// the server run the same code. Rules for every file in this directory (they compile in BOTH projects):
//   - import only sibling files and ../../protocol/*, with an explicit `.ts` extension;
//   - `import type` for type-only imports; erasable syntax only;
//   - no platform API (no Buffer, TextDecoder, Intl) and no regular-expression feature beyond what both
//     V8 and Hermes support: no Unicode property escapes, no `v` flag, no lookbehind.
//
// Two copies are produced from every text:
//   copy A (digits kept)       NFKC, lowercase, curly quotes to straight, zero-width characters removed,
//                              three or more repeated letters collapsed to two, whitespace collapsed.
//                              No character substitutions.
//   copy B (leetspeak folded)  copy A with 0->o, 1->i, 3->e, 4->a, 5->s, @->a, $->s applied only inside
//                              tokens that contain at least two letters and are not a number form.
// Each copy also has a punctuation-stripped variant (for dictated text and missing apostrophes).

export interface Normalised {
  /** Copy A: digits kept. */
  a: string;
  /** Copy A without punctuation. */
  aStripped: string;
  /** Copy B: leetspeak folded. */
  b: string;
  /** Copy B without punctuation. */
  bStripped: string;
}

/** Zero-width and invisible format characters: ZWSP, ZWNJ, ZWJ, word joiner, BOM, soft hyphen, Mongolian vowel separator. */
const ZERO_WIDTH = /[\u200B\u200C\u200D\u2060\uFEFF\u00AD\u180E]/g;
const CURLY_SINGLE = /[\u2018\u2019\u201A\u201B\u2032\u02BC`\u00B4]/g;
const CURLY_DOUBLE = /[\u201C\u201D\u201E\u201F\u2033\u00AB\u00BB]/g;
const WHITESPACE = /\s+/g;

/** A cased letter of any script. Uncased scripts are left untouched by the two rules that use this. */
function isLetter(char: string): boolean {
  return char.toLowerCase() !== char.toUpperCase();
}

function collapseRepeatedLetters(text: string): string {
  let out = '';
  let previous = '';
  let run = 0;
  for (const char of text) {
    if (char === previous) run += 1;
    else {
      previous = char;
      run = 1;
    }
    if (run > 2 && isLetter(char)) continue;
    out += char;
  }
  return out;
}

/** Copy A of spec 10.8. */
export function normaliseA(text: string): string {
  const folded = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(CURLY_SINGLE, "'")
    .replace(CURLY_DOUBLE, '"')
    .replace(ZERO_WIDTH, '');
  return collapseRepeatedLetters(folded).replace(WHITESPACE, ' ').trim();
}

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '@': 'a', $: 's' };
const LEET_CHARS = /[01345@$]/;
const EDGE_PUNCTUATION = /^[^a-z0-9@$%]+|[^a-z0-9@$%]+$/g;
/**
 * A number form is left alone: "15", "10th", "1990s", "15yo", "5pm", "12kg", "7.5", "7:30pm", "9-8-8", "17%".
 * That is: a token that starts with a digit run and then holds only more digit groups and a letter suffix.
 */
const NUMBER_FORM = /^\d+(?:[.,:\/-]\d+)*[a-z%]*$/;

function countLetters(token: string): number {
  let n = 0;
  for (const char of token) if (isLetter(char)) n += 1;
  return n;
}

function foldToken(token: string): string {
  if (!LEET_CHARS.test(token)) return token;
  const core = token.replace(EDGE_PUNCTUATION, '');
  if (NUMBER_FORM.test(core) || countLetters(token) < 2) return token;
  let out = '';
  for (const char of token) out += LEET[char] ?? char;
  return out;
}

/** Copy B of spec 10.8, from an already normalised copy A. */
export function foldLeet(copyA: string): string {
  return copyA.split(' ').map(foldToken).join(' ');
}

const APOSTROPHE = /'/g;
/** Punctuation that becomes a space in the stripped variant. `%`, `@`, `$`, `&` and `#` are kept. */
const PUNCTUATION = /[.,;:!?"()[\]{}<>\-_\/\\|*~^=+\u2026\u2013\u2014\u2012\u2015\u00BF\u00A1\u00B7\u2022]/g;

/**
 * The punctuation-stripped variant: apostrophes are removed without leaving a gap ("don't" -> "dont"), every
 * other punctuation mark becomes a space, and whitespace is collapsed again.
 */
export function stripPunctuation(copy: string): string {
  return copy.replace(APOSTROPHE, '').replace(PUNCTUATION, ' ').replace(WHITESPACE, ' ').trim();
}

export function normalise(text: string): Normalised {
  const a = normaliseA(text);
  const b = foldLeet(a);
  return { a, aStripped: stripPunctuation(a), b, bStripped: b === a ? stripPunctuation(a) : stripPunctuation(b) };
}
