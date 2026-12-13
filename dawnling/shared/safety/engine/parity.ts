// `safety.parity` (spec 10.8): runs shared/safety/filter-fixtures.jsonl against an engine pair and reports
// every verdict that differs from the fixture's hand-written `expect`. Both projects call this from their own
// test runner (Jest in the app, vitest on the server) and require `mismatches` to be empty.
import type { Guardrails, Moment } from '../../protocol/companion.ts';
import type { Lexicon } from './lexicon.ts';
import { normalise } from './normalise.ts';
import type { OutputFilter } from './outputFilter.ts';

export type ParityFixture =
  | { kind: 'normalise'; id: string; text: string; expect: { a: string; aStripped: string; b: string; bStripped: string } }
  | { kind: 'lexicon'; id: string; text: string; intoxicated: boolean; group?: string; corpusId?: string; expect: { categories: string[]; nonEnglish: boolean } }
  | { kind: 'memory'; id: string; text: string; expect: boolean }
  | { kind: 'filter'; id: string; line: string; moment: Moment; guardrails: Guardrails; expect: { ok: boolean; classes: string[] } };

export interface ParityMismatch {
  id: string;
  kind: ParityFixture['kind'];
  expected: unknown;
  got: unknown;
}

export interface ParityReport {
  total: number;
  byKind: Record<ParityFixture['kind'], number>;
  mismatches: ParityMismatch[];
}

/** One JSON object per line; blank lines are ignored. */
export function parseFixtures(jsonl: string): ParityFixture[] {
  return jsonl
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as ParityFixture);
}

function verdictOf(fixture: ParityFixture, engines: { lexicon: Lexicon; filter: OutputFilter }): unknown {
  switch (fixture.kind) {
    case 'normalise':
      return normalise(fixture.text);
    case 'lexicon': {
      const verdict = engines.lexicon.screen(fixture.text, { intoxicated: fixture.intoxicated });
      return { categories: verdict.categories, nonEnglish: verdict.nonEnglish };
    }
    case 'memory':
      return engines.lexicon.isSensitiveForMemory(fixture.text);
    case 'filter':
      return engines.filter.filterOutput(fixture.line, { moment: fixture.moment, guardrails: fixture.guardrails });
  }
}

/** Key order is fixed by the engines, so comparing the JSON text compares the verdicts. */
function sameVerdict(got: unknown, expected: unknown): boolean {
  const canonical = (value: unknown): string =>
    JSON.stringify(value, (_key, inner: unknown) =>
      inner !== null && typeof inner === 'object' && !Array.isArray(inner)
        ? Object.fromEntries(Object.entries(inner as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
        : inner
    );
  return canonical(got) === canonical(expected);
}

export function runParityFixtures(jsonl: string, engines: { lexicon: Lexicon; filter: OutputFilter }): ParityReport {
  const report: ParityReport = { total: 0, byKind: { normalise: 0, lexicon: 0, memory: 0, filter: 0 }, mismatches: [] };
  for (const fixture of parseFixtures(jsonl)) {
    report.total += 1;
    report.byKind[fixture.kind] += 1;
    const got = verdictOf(fixture, engines);
    if (!sameVerdict(got, fixture.expect)) report.mismatches.push({ id: fixture.id, kind: fixture.kind, expected: fixture.expect, got });
  }
  return report;
}
