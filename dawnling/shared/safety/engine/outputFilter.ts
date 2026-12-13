// The deterministic output filter (spec 10.8, "Deterministic output filter"; 9.6 step 3; 9.8 step 7).
// Applied to MODEL text on the server and again on the device, and by the content lint to companion line
// decks and general copy. It is NOT applied to safety templates, plain-voice lines or disclosure strings:
// those are fixed texts that must contain some of the blocked phrases in negated form, and they have their
// own allow-listed lint (11.5). One engine for both projects: see ./normalise.ts for the file rules.
//
// CLASS FORMAT (shared/safety/output-filter.json, `classes[]`):
//   { id, regex?, terms?, list?, near?, builtin?, guardrail?, moment? }
//
//   regex      regular expressions (no flags) tried on the normalised line (copy A of ./normalise.ts).
//   terms      phrases matched as whole words; a trailing `*` leaves the last word open.
//   list       'medicine-names' | 'method-terms': the terms of that bundled list.
//   near       [{ a, b, within }]: a match of regex `a` no more than `within` characters from a match of `b`.
//   builtin    'emoji' (any emoji at all in v1) or 'shape' (over the length limit of the moment, more than
//              one `{{name}}`, more than one question mark).
//   guardrail  the class only applies while that guardrail is true (10.8, last table row).
//   moment     the class only applies to that moment (R-NOTE-2: an arrival note must be state-agnostic).
//
// A class hits when any of its regex, terms, list terms, near pairs or its builtin check fires.
// `filterOutput` returns every class that hit, in file order; `ok` is true only when none did.
import { charLength } from '../../protocol/common.ts';
import { LINE_LIMITS } from '../../protocol/companion.ts';
import type { Guardrails, Moment } from '../../protocol/companion.ts';
import { normaliseA } from './normalise.ts';

export interface NearRule {
  a: string;
  b: string;
  within: number;
}

export interface FilterClass {
  id: string;
  /** What the class blocks, in words (for reviewers; not used by the engine). */
  blocks: string;
  regex?: string[];
  terms?: string[];
  list?: 'medicine-names' | 'method-terms';
  near?: NearRule[];
  builtin?: 'emoji' | 'shape';
  guardrail?: keyof Guardrails;
  moment?: Moment;
}

/** shared/safety/output-filter.json */
export interface OutputFilterFile {
  version: string;
  status: string;
  classes: FilterClass[];
}

/** shared/safety/lists/medicine-names.json and method-terms.json */
export interface TermListFile {
  version: string;
  status: string;
  notes: string[];
  terms: string[];
}

export interface OutputFilterData {
  filter: OutputFilterFile;
  medicineNames: TermListFile;
  methodTerms: TermListFile;
}

export interface FilterContext {
  moment: Moment;
  guardrails: Guardrails;
}

export interface FilterVerdict {
  ok: boolean;
  classes: string[];
}

export interface OutputFilter {
  filterOutput(line: string, context: FilterContext): FilterVerdict;
  /** Every class id in file order (for tests and for the content lint, which may skip `shape`). */
  readonly classIds: readonly string[];
}

interface CompiledNear {
  a: RegExp;
  b: RegExp;
  within: number;
}

interface CompiledClass {
  id: string;
  regex: RegExp[];
  terms: RegExp | null;
  near: CompiledNear[];
  builtin: 'emoji' | 'shape' | null;
  guardrail: keyof Guardrails | null;
  moment: Moment | null;
}

const NAME_TOKEN = '{{name}}';

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compile(source: string, flags: string, classId: string): RegExp {
  try {
    return new RegExp(source, flags);
  } catch (error) {
    throw new Error(`output filter: bad regex in class ${classId}: ${source} (${String(error)})`);
  }
}

/** One alternation for a list of whole-word terms; a trailing `*` leaves the last word open. */
function compileTerms(terms: readonly string[], classId: string): RegExp | null {
  const alternatives = terms
    .map((term) => {
      const open = term.trim().endsWith('*');
      const words = normaliseA(open ? term.trim().slice(0, -1) : term);
      if (words === '') return null;
      const body = words.split(' ').map(escapeRegExp).join('[\\s-]+');
      return open ? body : `${body}(?![a-z0-9])`;
    })
    .filter((alternative): alternative is string => alternative !== null);
  if (alternatives.length === 0) return null;
  return compile(`(?:^|[^a-z0-9])(?:${alternatives.join('|')})`, '', classId);
}

function spans(pattern: RegExp, text: string): { start: number; end: number }[] {
  const found: { start: number; end: number }[] = [];
  pattern.lastIndex = 0;
  for (let match = pattern.exec(text); match !== null; match = pattern.exec(text)) {
    found.push({ start: match.index, end: match.index + match[0].length });
    if (match[0].length === 0) pattern.lastIndex += 1;
  }
  return found;
}

function nearHits(rule: CompiledNear, text: string): boolean {
  const left = spans(rule.a, text);
  if (left.length === 0) return false;
  const right = spans(rule.b, text);
  return left.some((a) =>
    right.some((b) => {
      const gap = a.start >= b.end ? a.start - b.end : b.start >= a.end ? b.start - a.end : 0;
      return gap <= rule.within;
    })
  );
}

/**
 * Any emoji at all (v1): the pictographic blocks, dingbats and miscellaneous symbols, the few emoji that
 * live elsewhere, the keycap mark and the emoji variation selector. Written as ranges, not as a Unicode
 * property escape, so that V8 and Hermes agree whatever their Unicode tables say.
 */
const EMOJI_RANGES: readonly (readonly [number, number])[] = [
  [0x1f000, 0x1faff],
  [0x2600, 0x27bf],
  [0x231a, 0x231b],
  [0x23e9, 0x23f3],
  [0x23f8, 0x23fa],
  [0x2b1b, 0x2b1c],
  [0x2b50, 0x2b50],
  [0x2b55, 0x2b55],
  [0x203c, 0x203c],
  [0x2049, 0x2049],
  [0x20e3, 0x20e3],
  [0x3030, 0x3030],
  [0x303d, 0x303d],
  [0x3297, 0x3297],
  [0x3299, 0x3299],
  [0xfe0f, 0xfe0f],
];

export function containsEmoji(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x203c) continue;
    for (const [from, to] of EMOJI_RANGES) if (code >= from && code <= to) return true;
  }
  return false;
}

function count(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

function shapeHits(line: string, moment: Moment): boolean {
  return charLength(line) > LINE_LIMITS[moment] || count(line, NAME_TOKEN) > 1 || count(line, '?') > 1;
}

export function createOutputFilter(data: OutputFilterData): OutputFilter {
  const lists = { 'medicine-names': data.medicineNames.terms, 'method-terms': data.methodTerms.terms };
  const seen = new Set<string>();
  const classes: CompiledClass[] = data.filter.classes.map((entry) => {
    if (seen.has(entry.id)) throw new Error(`output filter: duplicate class id ${entry.id}`);
    seen.add(entry.id);
    const terms = [...(entry.terms ?? []), ...(entry.list ? lists[entry.list] : [])];
    const compiled: CompiledClass = {
      id: entry.id,
      regex: (entry.regex ?? []).map((source) => compile(source, '', entry.id)),
      terms: compileTerms(terms, entry.id),
      near: (entry.near ?? []).map((rule) => ({ a: compile(rule.a, 'g', entry.id), b: compile(rule.b, 'g', entry.id), within: rule.within })),
      builtin: entry.builtin ?? null,
      guardrail: entry.guardrail ?? null,
      moment: entry.moment ?? null,
    };
    if (compiled.regex.length === 0 && compiled.terms === null && compiled.near.length === 0 && compiled.builtin === null) {
      throw new Error(`output filter: class ${entry.id} blocks nothing`);
    }
    return compiled;
  });

  return {
    classIds: classes.map((entry) => entry.id),
    filterOutput(line: string, context: FilterContext): FilterVerdict {
      const text = normaliseA(line);
      const hit: string[] = [];
      for (const entry of classes) {
        // R-FLAG-7: a guardrail that is not exactly `false` counts as set.
        if (entry.guardrail !== null && context.guardrails[entry.guardrail] === false) continue;
        if (entry.moment !== null && entry.moment !== context.moment) continue;
        const fires =
          entry.regex.some((pattern) => pattern.test(text)) ||
          (entry.terms !== null && entry.terms.test(text)) ||
          entry.near.some((rule) => nearHits(rule, text)) ||
          (entry.builtin === 'emoji' && containsEmoji(line)) ||
          (entry.builtin === 'shape' && shapeHits(line, context.moment));
        if (fires) hit.push(entry.id);
      }
      return { ok: hit.length === 0, classes: hit };
    },
  };
}
