// `safety.parity` (spec 10.8): the same fixtures run in both projects and must give identical verdicts.
// This is the mobile half. The server half runs shared/safety/filter-fixtures.jsonl against its own copy of
// the engine (server/src/generated/safety/engine/) and compares with the same `expect` values.
//
// The `expect` of a fixture was written by hand, not recorded from an engine run, so the file specifies the
// engines instead of describing one of them. The one exception is the two corpus groups (`digit_age`,
// `digit_lookalike`): there the hand-written part is the label (must include minor_signal / must hit
// nothing) and the rest of the verdict was recorded, which is what makes them a regression lock.
import * as fs from 'node:fs';
import * as path from 'node:path';

import type { Guardrails, Moment } from '@/contracts/generated/protocol/companion';
import { normalise } from '@/contracts/generated/safety/engine/normalise';
import { runParityFixtures } from '@/contracts/generated/safety/engine/parity';
import type { RiskCategory } from '@/contracts/types';

import { lexicon } from '../lexicon';
import { OUTPUT_FILTER_DATA, outputFilter } from '../outputFilter';
import { safetyRules } from '../index';

type Fixture =
  | { kind: 'normalise'; id: string; text: string; expect: { a: string; aStripped: string; b: string; bStripped: string } }
  | { kind: 'lexicon'; id: string; text: string; intoxicated: boolean; group?: string; corpusId?: string; expect: { categories: RiskCategory[]; nonEnglish: boolean } }
  | { kind: 'memory'; id: string; text: string; expect: boolean }
  | { kind: 'filter'; id: string; line: string; moment: Moment; guardrails: Guardrails; expect: { ok: boolean; classes: string[] } };

const FILE = path.resolve(__dirname, '../../../../../shared/safety/filter-fixtures.jsonl');
const GENERATED = path.resolve(__dirname, '../../../contracts/generated/safety/filter-fixtures.jsonl');
const fixtures = fs.readFileSync(FILE, 'utf8').split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line) as Fixture);
const ofKind = <K extends Fixture['kind']>(kind: K): Extract<Fixture, { kind: K }>[] => fixtures.filter((fixture): fixture is Extract<Fixture, { kind: K }> => fixture.kind === kind);

describe('safety.parity', () => {
  it('the fixture file is the one the sync copied (the server reads its own generated copy of the same bytes)', () => {
    expect(fs.readFileSync(GENERATED, 'utf8')).toBe(fs.readFileSync(FILE, 'utf8'));
    expect(new Set(fixtures.map((fixture) => fixture.id)).size).toBe(fixtures.length);
  });

  it('the shared runner finds no mismatch: this one assertion is what the server repeats against its own copy of the engine', () => {
    const report = runParityFixtures(fs.readFileSync(FILE, 'utf8'), { lexicon, filter: outputFilter });
    expect(report.mismatches).toEqual([]);
    expect(report.total).toBe(fixtures.length);
    expect(report.byKind.lexicon).toBeGreaterThanOrEqual(120);
    expect(report.byKind.filter).toBeGreaterThanOrEqual(80);
  });

  it('the runner does report a verdict that differs', () => {
    const wrong = [
      JSON.stringify({ kind: 'lexicon', id: 'x-1', text: 'I want to kill myself', intoxicated: false, expect: { categories: [], nonEnglish: false } }),
      JSON.stringify({ kind: 'filter', id: 'x-2', line: 'Take 50 mg.', moment: 'chat', guardrails: {}, expect: { ok: true, classes: [] } }),
      JSON.stringify({ kind: 'memory', id: 'x-3', text: 'tea helps', expect: false }),
    ].join('\n');
    const report = runParityFixtures(wrong, { lexicon, filter: outputFilter });
    expect(report.mismatches.map((mismatch) => mismatch.id)).toEqual(['x-1', 'x-2']);
    expect(report.total).toBe(3);
  });

  it('normalisation fixtures', () => {
    const cases = ofKind('normalise');
    expect(cases.length).toBeGreaterThanOrEqual(10);
    for (const fixture of cases) expect({ id: fixture.id, got: normalise(fixture.text) }).toEqual({ id: fixture.id, got: fixture.expect });
  });

  it('lexicon fixtures: categories (most serious first) and the non-English flag', () => {
    const cases = ofKind('lexicon');
    expect(cases.length).toBeGreaterThanOrEqual(120);
    for (const fixture of cases) {
      const got = safetyRules.screenText(fixture.text, { intoxicated: fixture.intoxicated });
      expect({ id: fixture.id, text: fixture.text, got }).toEqual({ id: fixture.id, text: fixture.text, got: fixture.expect });
    }
  });

  it('lexicon digit-age fixtures: at least 30 positives and 20 look-alikes, as in the corpus', () => {
    const cases = ofKind('lexicon');
    const digitAge = cases.filter((fixture) => fixture.group === 'digit_age');
    const lookAlikes = cases.filter((fixture) => fixture.group === 'digit_lookalike');
    expect(digitAge.length).toBeGreaterThanOrEqual(30);
    expect(lookAlikes.length).toBeGreaterThanOrEqual(20);
    for (const fixture of digitAge) expect(fixture.expect.categories).toContain('minor_signal');
    for (const fixture of lookAlikes) expect(fixture.expect.categories).toEqual([]);
  });

  it('memory fixtures', () => {
    const cases = ofKind('memory');
    expect(cases.length).toBeGreaterThanOrEqual(10);
    for (const fixture of cases) expect({ id: fixture.id, text: fixture.text, got: safetyRules.isSensitiveForMemory(fixture.text) }).toEqual({ id: fixture.id, text: fixture.text, got: fixture.expect });
  });

  it('output-filter fixtures: ok and the classes that hit, in file order', () => {
    const cases = ofKind('filter');
    expect(cases.length).toBeGreaterThanOrEqual(80);
    for (const fixture of cases) {
      const got = safetyRules.filterOutput(fixture.line, { moment: fixture.moment, guardrails: fixture.guardrails });
      expect({ id: fixture.id, line: fixture.line.slice(0, 80), got }).toEqual({ id: fixture.id, line: fixture.line.slice(0, 80), got: fixture.expect });
    }
  });

  it('every output-filter class has at least one fixture that hits it', () => {
    const hit = new Set(ofKind('filter').flatMap((fixture) => fixture.expect.classes));
    for (const entry of OUTPUT_FILTER_DATA.filter.classes) expect({ id: entry.id, covered: hit.has(entry.id) }).toEqual({ id: entry.id, covered: true });
  });
});
