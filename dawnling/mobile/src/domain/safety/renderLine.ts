// `renderLine` (spec 7.1, 9.6 step 4): the only place a stored line becomes display text. The result is for
// display only: it is never stored and never sent, so neither the nickname nor a resolved phone number ever
// leaves the device, and a signed `wireText` keeps verifying.
// Pure: no react, react-native or expo import.
import type { RenderLine } from '@/contracts/ports/rules';
import { LINE_SLOT_TOKENS, PLACEHOLDER_TOKENS } from '@/contracts/safetyCards';
import type { PlaceholderKind } from '@/contracts/safetyCards';

const KIND_BY_TOKEN = new Map<string, PlaceholderKind>(
  (Object.keys(PLACEHOLDER_TOKENS) as PlaceholderKind[]).map((kind) => [PLACEHOLDER_TOKENS[kind], kind])
);

/** `{{name}}` first, then any single-brace token made of lower-case words ("{emergency}", "{crisis line row}"). */
const TOKEN = /\{\{name\}\}|\{[a-z][a-z ]*\}/g;
const SENTENCE_START = /(?:^|[.!?\u2026]["')\]]*\s+)$/;

/** Tidies what a removed slot leaves behind: the stray comma, the doubled space, the gap before a full stop. */
function tidy(text: string): string {
  return text
    .replace(/([.!?\u2026])[ \t]*[,;:][ \t]*/g, '$1 ')
    .replace(/[ \t]+([,.!?;:])/g, '$1')
    .replace(/[,;:]\s*(?=[,.!?;:])/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/^[,;:\s]+/, '')
    .replace(/\s+$/, '');
}

function capitaliseFirst(text: string): string {
  return text.length === 0 ? text : text[0].toUpperCase() + text.slice(1);
}

/** A sentence that lost its first word to a removed slot starts with a capital letter again. */
function recapitalise(text: string): string {
  return text.replace(/(^|[.!?\u2026]["')\]]*\s+)([a-z])/g, (_match, lead: string, letter: string) => lead + letter.toUpperCase());
}

/**
 * One pass over the wire text: a substituted value is never scanned again, so braces inside a reason or a
 * nickname cannot be read as a placeholder. A token this function does not know (and a helpline-row token,
 * which the safety surface draws as a row, not as text) is removed rather than shown raw.
 */
export const renderLine: RenderLine = (wireText, context) => {
  let removed = false;
  let lastIndex = 0;
  let out = '';
  const remove = (): string => {
    removed = true;
    return '';
  };
  const value = (token: string, startsSentence: boolean): string => {
    if (token === LINE_SLOT_TOKENS.nameSigned || token === LINE_SLOT_TOKENS.name) {
      const nickname = context.nickname?.trim() ?? '';
      return nickname === '' ? remove() : nickname;
    }
    if (token === LINE_SLOT_TOKENS.pet) {
      const petName = context.petName?.trim() ?? '';
      return petName === '' ? remove() : petName;
    }
    if (token === LINE_SLOT_TOKENS.reason) {
      const reason = context.reason?.trim() ?? '';
      // 11.1: one of the user's reasons, verbatim, in quotes.
      return reason === '' ? remove() : `"${reason}"`;
    }
    if (token === LINE_SLOT_TOKENS.n) {
      return context.n === undefined || context.n === null || !Number.isFinite(context.n) ? remove() : String(context.n);
    }
    const kind = KIND_BY_TOKEN.get(token);
    if (kind === undefined) return remove();
    const resolved = context.resolve(kind);
    // Fallback words ("a crisis line") take a capital at the start of a sentence; a name or number is left as it is.
    const isFallbackWords = resolved.entry === null && resolved.supporter === null;
    return isFallbackWords && startsSentence ? capitaliseFirst(resolved.text) : resolved.text;
  };

  for (const match of wireText.matchAll(TOKEN)) {
    const index = match.index;
    out += wireText.slice(lastIndex, index);
    out += value(match[0], SENTENCE_START.test(out));
    lastIndex = index + match[0].length;
  }
  out += wireText.slice(lastIndex);
  return removed ? recapitalise(tidy(out)) : out;
};
