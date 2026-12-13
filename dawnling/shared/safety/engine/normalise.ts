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
//   copy A (digits kept)       NFKC, lowercase, curly quotes to straight, dashes to a hyphen, zero-width
//                              characters removed, control characters to spaces, three or more repeated
//                              letters collapsed to two, whitespace collapsed. No character substitutions.
//   copy B (leetspeak folded)  copy A with 0->o, 1->i, 3->e, 4->a, 5->s, @->a, $->s applied only inside
//                              tokens that contain at least two letters and are not a number form.
// Each copy also has a punctuation-stripped variant (for dictated text and missing apostrophes), in which
// every character that is not a letter, a digit or `%` is a word boundary: "can't go on\u{1F62D}", "#suicidal"
// and "kill\u{1F62D}myself" are matched like the same words typed with spaces.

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
const ZERO_WIDTH = /[​‌‍⁠﻿­᠎]/g;
const CURLY_SINGLE = /[‘’‚‛′ʼ`´]/g;
const CURLY_DOUBLE = /[“”„‟″«»]/g;
/** Hyphen, non-breaking hyphen, figure dash, en dash, em dash, horizontal bar and the minus sign: all written as "-". */
const DASHES = /[‐-―−]/g;
/** C0 and C1 control characters. They become spaces, so NUL can never reach the lexicon (it is its mask character). */
const CONTROL = /[\u0000-\u001F\u007F-\u009F]/g;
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
    .replace(DASHES, '-')
    .replace(ZERO_WIDTH, '')
    .replace(CONTROL, ' ');
  return collapseRepeatedLetters(folded).replace(WHITESPACE, ' ').trim();
}

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '@': 'a', $: 's' };
const LEET_CHARS = /[01345@$]/;
const EDGE_PUNCTUATION = /^[^a-z0-9@$%]+|[^a-z0-9@$%]+$/g;
/**
 * A number form is left alone (10.8): `^\d+(st|nd|rd|th|s)?$`, or digits with a unit suffix such as "15yo".
 * So "15", "10th", "1990s", "15yo", "5pm", "12kg", "7.5", "7:30pm", "9-8-8" and "17%" are untouched. The
 * suffix list is closed on purpose: any other word that merely STARTS with a digit ("5uicide", "4lcohol",
 * "0verdose") is leetspeak and is folded.
 */
const NUMBER_FORM =
  /^\d+(?:[.,:\/-]\d+)*(?:st|nd|rd|th|s|yo|y|yr|yrs|years?|kg|kgs|g|mg|mcg|lb|lbs|oz|ml|cl|l|km|kms|k|m|mi|mm|cm|ft|mph|kph|am|pm|h|hr|hrs|hours?|min|mins|minutes?|sec|secs|d|days?|w|wk|wks|weeks?|mo|mos|months?|x|%)?$/;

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

const APOSTROPHE = "'";
const HASH = 0x23;
const PERCENT = 0x25;

/**
 * Code-point ranges (inclusive) above Latin-1 that are NOT part of a word: punctuation, symbols, emoji and
 * invisible selectors (ASCII and Latin-1 are decided in `isSeparator`). Written as ranges, not as Unicode property escapes, so V8 and Hermes agree whatever
 * their Unicode tables say. Letters and marks of every script are outside these ranges and stay in the word.
 */
const SEPARATOR_RANGES: readonly (readonly [number, number])[] = [
  [0x055a, 0x055f], // Armenian punctuation
  [0x0589, 0x058a],
  [0x05be, 0x05be], // Hebrew punctuation
  [0x05c0, 0x05c0],
  [0x05c3, 0x05c3],
  [0x05f3, 0x05f4],
  [0x060c, 0x060d], // Arabic comma, semicolon, question mark, full stop
  [0x061b, 0x061b],
  [0x061e, 0x061f],
  [0x066a, 0x066d],
  [0x06d4, 0x06d4],
  [0x0964, 0x0965], // Devanagari danda
  [0x2000, 0x2bff], // general punctuation, currency, arrows, mathematical and technical symbols, dingbats, emoji
  [0x2e00, 0x2e7f], // supplemental punctuation
  [0x3000, 0x303f], // CJK symbols and punctuation
  [0xe000, 0xf8ff], // private use (for example the vendor logo some keyboards type)
  [0xfe00, 0xfe1f], // variation selectors, vertical forms
  [0xfe30, 0xfe6f], // CJK compatibility forms, small form variants
  [0xfff0, 0xffff], // specials, including the replacement character
  [0x1f000, 0x1fbff], // emoji and pictographs, regional indicators, skin-tone modifiers
  [0xe0000, 0xe01ef], // tags and the variation selectors supplement
];

function isAsciiWordChar(code: number): boolean {
  return (code >= 0x30 && code <= 0x39) || (code >= 0x61 && code <= 0x7a) || (code >= 0x41 && code <= 0x5a) || code === PERCENT;
}

function isSeparator(code: number): boolean {
  if (code < 0x80) return !isAsciiWordChar(code);
  // Latin-1: U+0080-U+00BF is controls, punctuation and symbols except the three letters (feminine and
  // masculine ordinal, micro sign); above it only the multiplication and division signs are not letters.
  if (code <= 0x00bf) return code !== 0x00aa && code !== 0x00b5 && code !== 0x00ba;
  if (code < 0x055a) return code === 0x00d7 || code === 0x00f7;
  for (const [from, to] of SEPARATOR_RANGES) if (code >= from && code <= to) return true;
  return false;
}

/** `$`, the Latin-1 currency signs and the currency-symbols block. */
function isCurrency(code: number): boolean {
  return code === 0x24 || (code >= 0x00a2 && code <= 0x00a5) || (code >= 0x20a0 && code <= 0x20cf);
}

function isDigit(char: string | undefined): boolean {
  return char !== undefined && char >= '0' && char <= '9';
}

/** A digit directly beside position `i`, or one space away ("15 \u20AC", "$ 15"). */
function besideDigit(chars: readonly string[], i: number, step: 1 | -1): boolean {
  return isDigit(chars[i + step]) || (chars[i + step] === ' ' && isDigit(chars[i + 2 * step]));
}

/**
 * The punctuation-stripped variant: apostrophes are removed without leaving a gap ("don't" -> "dont"), every
 * other character that is not a letter, a digit or `%` becomes a space, and whitespace is collapsed again.
 * So an emoji, a `#`, an `&` or any other symbol typed straight against a word no longer hides the word.
 *
 * Two marks stay where they qualify a NUMBER, so that a number rule cannot read an amount of money or a
 * rank as an age: a currency sign next to a digit ("$15", "15€") and a `#` directly before one ("#15").
 * `%` is always kept ("i'm 15% sure").
 */
export function stripPunctuation(copy: string): string {
  const chars = Array.from(copy);
  let out = '';
  for (let i = 0; i < chars.length; i += 1) {
    const char = chars[i];
    if (char === APOSTROPHE) continue;
    const code = char.codePointAt(0) ?? 0;
    if (!isSeparator(code)) out += char;
    else if (isCurrency(code) && (besideDigit(chars, i, 1) || besideDigit(chars, i, -1))) out += char;
    else if (code === HASH && isDigit(chars[i + 1])) out += char;
    else out += ' ';
  }
  return out.replace(WHITESPACE, ' ').trim();
}

/** True when a token of a stripped variant holds at least one letter (of any script), not only digits and kept marks. */
export function hasLetter(token: string): boolean {
  for (const char of token) {
    const code = char.codePointAt(0) ?? 0;
    if (!(code >= 0x30 && code <= 0x39) && code !== PERCENT && code !== HASH && !isCurrency(code)) return true;
  }
  return false;
}

export function normalise(text: string): Normalised {
  const a = normaliseA(text);
  const b = foldLeet(a);
  const aStripped = stripPunctuation(a);
  return { a, aStripped, b, bStripped: b === a ? aStripped : stripPunctuation(b) };
}
