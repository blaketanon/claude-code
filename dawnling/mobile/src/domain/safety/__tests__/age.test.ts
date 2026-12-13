// Age rules: R-AGE-1..4 and the purchase-age rule R-TRI-10.
import * as fc from 'fast-check';

import { COUNTRY_CODES, SUB_REGION_CODES } from '@/contracts/generated/protocol/common';
import type { DateOfBirth } from '@/contracts/ports/journey';
import type { AgeSignalValue } from '@/contracts/ports/platform';
import type { AgeSignalUnknownRule } from '@/contracts/ports/rules';
import { asIsoInstant, asLocalDay } from '@/contracts/schemas';
import { E2E_AGE_SIGNAL_REGION } from '@/contracts/env';
import type { IsoInstant } from '@/contracts/types';

import { ageSignalUnknownRule, createAgeSignalRequired, minorSignalCount, onMinorSignal, purchaseAgeFor } from '../age';
import { AGE_SIGNAL_REQUIRED, safetyRules } from '../index';

const TODAY = asLocalDay('2027-03-06');
const gate = (birth: DateOfBirth, platformSignal: AgeSignalValue = 'not_required', today = TODAY) =>
  safetyRules.evaluateAgeGate({ birth, today, platformSignal });
const SIGNALS: readonly AgeSignalValue[] = ['adult', 'under_18', 'unknown', 'not_required'];

describe('R-AGE-1: the platform age signal is consulted only where the bundled list says so', () => {
  it('the bundled list is an empty draft: counsel writes it (gate G2a), so no jurisdiction is listed yet', () => {
    expect(AGE_SIGNAL_REQUIRED).toEqual([]);
    for (const country of COUNTRY_CODES) {
      expect(safetyRules.ageSignalRequired({ country, subRegion: null })).toBe(false);
      for (const subRegion of SUB_REGION_CODES[country]) expect(safetyRules.ageSignalRequired({ country, subRegion })).toBe(false);
    }
    // The one region an E2E build treats as listed is ORed in by the state module, not by this rule.
    expect(safetyRules.ageSignalRequired(E2E_AGE_SIGNAL_REGION)).toBe(false);
  });

  it('a listed state matches that state only; a listed country matches the whole country', () => {
    const required = createAgeSignalRequired([
      { code: 'US-TX', onUnknown: 'allow_with_typed_gate' },
      { code: 'AU', onUnknown: 'block' },
    ]);
    expect(required({ country: 'US', subRegion: 'US-TX' })).toBe(true);
    expect(required({ country: 'US', subRegion: 'US-CA' })).toBe(false);
    expect(required({ country: 'US', subRegion: null })).toBe(false);
    expect(required({ country: 'AU', subRegion: 'AU-NSW' })).toBe(true);
    expect(required({ country: 'AU', subRegion: null })).toBe(true);
    expect(required({ country: 'GB', subRegion: null })).toBe(false);
  });
});

describe('R-AGE-2: the stricter source wins', () => {
  const ADULT: DateOfBirth = { year: 1990, month: 5, day: 17 };
  const CHILD: DateOfBirth = { year: 2012, month: 5, day: 17 };

  it('a platform signal of under_18 fails the gate even when the typed date says adult', () => {
    expect(gate(ADULT, 'under_18')).toEqual({ result: 'blocked', eligibleFrom: null });
    expect(gate(CHILD, 'under_18')).toEqual({ result: 'blocked', eligibleFrom: null });
  });

  it('a typed date under 18 fails the gate whatever the platform says', () => {
    for (const signal of SIGNALS) expect(gate(CHILD, signal).result).toBe('blocked');
  });

  it('adult, unknown and not_required from the platform leave a passing typed date passing', () => {
    for (const signal of ['adult', 'unknown', 'not_required'] as const) expect(gate(ADULT, signal).result).toBe('passed');
  });

  it('the eighteenth birthday is the boundary, to the day', () => {
    expect(gate({ year: 2009, month: 3, day: 6 }).result).toBe('passed');
    expect(gate({ year: 2009, month: 3, day: 7 }).result).toBe('blocked');
    // born on 29 February: not yet 18 on 28 February of a year without one
    expect(gate({ year: 2008, month: 2, day: 29 }, 'not_required', asLocalDay('2026-02-28')).result).toBe('blocked');
    expect(gate({ year: 2008, month: 2, day: 29 }, 'not_required', asLocalDay('2026-03-01')).result).toBe('passed');
  });

  it('a date that is not a date, or that nobody alive could have, is invalid rather than a result', () => {
    for (const birth of [
      { year: 2001, month: 2, day: 30 }, { year: 2001, month: 13, day: 1 }, { year: 2001, month: 0, day: 10 }, { year: 2001, month: 4, day: 0 },
      { year: 2031, month: 1, day: 1 }, { year: 1850, month: 1, day: 1 }, { year: 1990.5, month: 1, day: 1 }, { year: Number.NaN, month: 1, day: 1 },
    ]) {
      expect(gate(birth)).toEqual({ result: 'invalid', eligibleFrom: null });
    }
  });

  it('stores only the month in which each purchase-age band is reached, and nothing once it is past (10.10)', () => {
    expect(gate({ year: 2009, month: 1, day: 20 })).toEqual({ result: 'passed', eligibleFrom: { p19: '2028-01', p21: '2030-01' } });
    expect(gate({ year: 2007, month: 11, day: 2 })).toEqual({ result: 'passed', eligibleFrom: { p19: null, p21: '2028-11' } });
    expect(gate({ year: 2006, month: 3, day: 6 })).toEqual({ result: 'passed', eligibleFrom: { p19: null, p21: null } });
    expect(gate({ year: 1970, month: 7, day: 1 })).toEqual({ result: 'passed', eligibleFrom: { p19: null, p21: null } });
  });

  it('the result never carries the day of birth, and blocked or invalid results carry nothing at all (property)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1900, max: 2030 }), fc.integer({ min: 1, max: 12 }), fc.integer({ min: 1, max: 31 }), fc.constantFrom(...SIGNALS), (year, month, day, signal) => {
        const outcome = gate({ year, month, day }, signal);
        if (outcome.result !== 'passed') return outcome.eligibleFrom === null;
        const months = [outcome.eligibleFrom?.p19, outcome.eligibleFrom?.p21];
        return months.every((value) => value === null || (typeof value === 'string' && /^\d{4}-\d{2}$/.test(value)));
      })
    );
  });

  it("counsel's rule for an unknown signal comes from the same list", () => {
    const list = [{ code: 'US-TX', onUnknown: 'block' as const }, { code: 'US-UT', onUnknown: 'allow_with_typed_gate' as const }];
    expect(ageSignalUnknownRule({ country: 'US', subRegion: 'US-TX' }, list)).toBe('block');
    expect(ageSignalUnknownRule({ country: 'US', subRegion: 'US-UT' }, list)).toBe('allow_with_typed_gate');
    expect(ageSignalUnknownRule({ country: 'US', subRegion: 'US-CA' }, list)).toBeNull();
    expect(ageSignalUnknownRule({ country: 'US', subRegion: 'US-TX' })).toBeNull();
  });
});

describe("R-AGE-2: counsel's rule for a platform signal of 'unknown' (`onUnknown`, data in)", () => {
  const ADULT: DateOfBirth = { year: 1990, month: 5, day: 17 };
  const CHILD: DateOfBirth = { year: 2012, month: 5, day: 17 };
  const NOT_A_DATE: DateOfBirth = { year: 2001, month: 2, day: 30 };
  const evaluate = (birth: DateOfBirth, platformSignal: AgeSignalValue, onUnknown?: AgeSignalUnknownRule | null) =>
    onUnknown === undefined
      ? safetyRules.evaluateAgeGate({ birth, today: TODAY, platformSignal })
      : safetyRules.evaluateAgeGate({ birth, today: TODAY, platformSignal, onUnknown });
  const PASSED = { result: 'passed', eligibleFrom: { p19: null, p21: null } };
  const BLOCKED = { result: 'blocked', eligibleFrom: null };

  it("'block': an unknown signal fails the gate although the typed date says adult", () => {
    expect(evaluate(ADULT, 'unknown', 'block')).toEqual(BLOCKED);
    // nothing about the date is kept for a blocked result, also for an adult still under a purchase age
    expect(evaluate({ year: 2009, month: 1, day: 20 }, 'unknown', 'block')).toEqual(BLOCKED);
  });

  it("'allow_with_typed_gate': an unknown signal leaves the typed date to decide", () => {
    expect(evaluate(ADULT, 'unknown', 'allow_with_typed_gate')).toEqual(PASSED);
    expect(evaluate({ year: 2009, month: 1, day: 20 }, 'unknown', 'allow_with_typed_gate')).toEqual({ result: 'passed', eligibleFrom: { p19: '2028-01', p21: '2030-01' } });
    expect(evaluate(CHILD, 'unknown', 'allow_with_typed_gate')).toEqual(BLOCKED);
  });

  it('null (the region is not on the list) and an omitted rule both leave the typed date to decide', () => {
    expect(evaluate(ADULT, 'unknown', null)).toEqual(PASSED);
    expect(evaluate(ADULT, 'unknown')).toEqual(PASSED);
    expect(evaluate(CHILD, 'unknown', null)).toEqual(BLOCKED);
    expect(evaluate(CHILD, 'unknown')).toEqual(BLOCKED);
  });

  it("the rule is read only beside a signal of 'unknown': 'block' never fails an adult or not_required reading", () => {
    expect(evaluate(ADULT, 'adult', 'block')).toEqual(PASSED);
    expect(evaluate(ADULT, 'not_required', 'block')).toEqual(PASSED);
  });

  it('order: under_18 first, then a date that is no date, then a typed age under 18, then the unknown rule', () => {
    // 1. under_18 wins over everything, even a date that is not a date
    for (const rule of ['block', 'allow_with_typed_gate', null] as const) {
      expect(evaluate(ADULT, 'under_18', rule)).toEqual(BLOCKED);
      expect(evaluate(NOT_A_DATE, 'under_18', rule)).toEqual(BLOCKED);
    }
    // 2. a mistyped, future or over-120 date is asked again before the unknown rule can block anyone
    for (const birth of [NOT_A_DATE, { year: 2031, month: 1, day: 1 }, { year: 1850, month: 1, day: 1 }]) {
      expect(evaluate(birth, 'unknown', 'block')).toEqual({ result: 'invalid', eligibleFrom: null });
    }
    // 3. a typed age under 18 is blocked with or without the rule
    expect(evaluate(CHILD, 'unknown', 'block')).toEqual(BLOCKED);
    // 4. only then the rule
    expect(evaluate(ADULT, 'unknown', 'block')).toEqual(BLOCKED);
  });

  it('the rule can only make the gate stricter, and the two permissive values equal leaving it out (property)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1900, max: 2030 }), fc.integer({ min: 1, max: 12 }), fc.integer({ min: 1, max: 31 }), fc.constantFrom(...SIGNALS),
        (year, month, day, signal) => {
          const birth = { year, month, day };
          const without = evaluate(birth, signal);
          expect(evaluate(birth, signal, 'allow_with_typed_gate')).toEqual(without);
          expect(evaluate(birth, signal, null)).toEqual(without);
          const blocking = evaluate(birth, signal, 'block');
          // 'block' changes exactly one case: a passing typed date beside an unknown signal
          if (signal === 'unknown' && without.result === 'passed') expect(blocking).toEqual(BLOCKED);
          else expect(blocking).toEqual(without);
        }
      )
    );
  });

  it('composes with the bundled list as the state module will call it: no region is listed yet, so nothing is blocked', () => {
    const region = { country: 'US', subRegion: 'US-TX' } as const;
    const onUnknown = safetyRules.ageSignalUnknownRule(region);
    expect(onUnknown).toBeNull();
    expect(safetyRules.evaluateAgeGate({ birth: ADULT, today: TODAY, platformSignal: 'unknown', onUnknown })).toEqual(PASSED);
    // and with a list that does name the region, the rule read from it decides
    const list = [{ code: 'US-TX', onUnknown: 'block' as const }, { code: 'US-UT', onUnknown: 'allow_with_typed_gate' as const }];
    expect(evaluate(ADULT, 'unknown', ageSignalUnknownRule(region, list))).toEqual(BLOCKED);
    expect(evaluate(ADULT, 'unknown', ageSignalUnknownRule({ country: 'US', subRegion: 'US-UT' }, list))).toEqual(PASSED);
    expect(evaluate(ADULT, 'unknown', ageSignalUnknownRule({ country: 'US', subRegion: 'US-CA' }, list))).toEqual(PASSED);
  });
});

describe('R-AGE-3 and R-AGE-4: minor signals', () => {
  const at = (iso: string): IsoInstant => asIsoInstant(iso);
  const NOW = at('2027-03-06T20:00:00.000Z');

  it('R-AGE-3: a signal appends its time and sets the re-check gate', () => {
    expect(onMinorSignal({ minorSignalAt: [], aiPermanentlyOff: false, now: NOW })).toEqual({ minorSignalAt: [NOW], recheckPending: true, aiPermanentlyOff: false });
  });

  it('R-AGE-4: the count is the number of signals within the last 30 days', () => {
    const times = [at('2027-01-01T00:00:00.000Z'), at('2027-02-10T20:00:00.000Z'), at('2027-03-01T08:00:00.000Z')];
    expect(minorSignalCount(times, NOW)).toBe(2);
    expect(minorSignalCount([at('2027-02-04T20:00:00.000Z')], NOW)).toBe(0);
    expect(minorSignalCount([at('2027-02-04T20:00:00.001Z')], NOW)).toBe(1);
    expect(minorSignalCount([], NOW)).toBe(0);
  });

  it('R-AGE-4: a second signal within 30 days switches generative chat off for this install for good', () => {
    const second = onMinorSignal({ minorSignalAt: [at('2027-02-20T09:00:00.000Z')], aiPermanentlyOff: false, now: NOW });
    expect(second).toMatchObject({ aiPermanentlyOff: true, recheckPending: true });
    expect(second.minorSignalAt).toHaveLength(2);
    const farApart = onMinorSignal({ minorSignalAt: [at('2027-01-01T09:00:00.000Z')], aiPermanentlyOff: false, now: NOW });
    expect(farApart.aiPermanentlyOff).toBe(false);
    // once set it is never unset, whatever happens later
    expect(onMinorSignal({ minorSignalAt: [], aiPermanentlyOff: true, now: NOW }).aiPermanentlyOff).toBe(true);
  });

  it('R-AGE-4: a signal stamped ahead of the clock (the clock was set back) still counts, so the second one switches chat off', () => {
    // the first signal was written on "8 March" while the device clock was ahead; the clock now says 6 March
    const ahead = at('2027-03-08T20:00:00.000Z');
    expect(minorSignalCount([ahead], at('2027-03-06T21:00:00.000Z'))).toBe(1);
    const second = onMinorSignal({ minorSignalAt: [ahead], aiPermanentlyOff: false, now: at('2027-03-06T21:00:00.000Z') });
    expect(second).toMatchObject({ aiPermanentlyOff: true, recheckPending: true });
    expect(second.minorSignalAt).toHaveLength(2);
    // far ahead or just ahead makes no difference; only signals older than 30 days drop out
    expect(minorSignalCount([at('2028-01-01T00:00:00.000Z'), at('2027-01-01T00:00:00.000Z')], NOW)).toBe(1);
  });
});

describe('R-TRI-10: legal purchase age', () => {
  it('US 21; CA 18 in AB, MB and QC and 19 elsewhere; GB, AU and ZZ 18', () => {
    expect(purchaseAgeFor({ country: 'US', subRegion: 'US-TX' })).toBe(21);
    expect(purchaseAgeFor({ country: 'US', subRegion: null })).toBe(21);
    for (const subRegion of ['CA-AB', 'CA-MB', 'CA-QC']) expect(purchaseAgeFor({ country: 'CA', subRegion })).toBe(18);
    for (const subRegion of ['CA-ON', 'CA-BC', 'CA-NS', null]) expect(purchaseAgeFor({ country: 'CA', subRegion })).toBe(19);
    for (const country of ['GB', 'AU', 'ZZ'] as const) expect(purchaseAgeFor({ country, subRegion: null })).toBe(18);
  });

  it('below the age until the first day of the month AFTER the stored month', () => {
    const eligibleFrom = { p19: null, p21: '2028-11' };
    const below = (today: string): boolean => safetyRules.belowPurchaseAge({ eligibleFrom, region: { country: 'US', subRegion: 'US-NY' }, today: asLocalDay(today) });
    expect(below('2027-03-06')).toBe(true);
    expect(below('2028-11-02')).toBe(true);
    expect(below('2028-11-30')).toBe(true);
    expect(below('2028-12-01')).toBe(false);
    expect(below('2030-01-01')).toBe(false);
    // December rolls into January of the next year
    expect(safetyRules.belowPurchaseAge({ eligibleFrom: { p19: null, p21: '2028-12' }, region: { country: 'US', subRegion: null }, today: asLocalDay('2028-12-31') })).toBe(true);
    expect(safetyRules.belowPurchaseAge({ eligibleFrom: { p19: null, p21: '2028-12' }, region: { country: 'US', subRegion: null }, today: asLocalDay('2029-01-01') })).toBe(false);
  });

  it('is recomputed for the declared region: the same stored months give a different answer in another country or province', () => {
    const eligibleFrom = { p19: '2028-01', p21: '2030-01' };
    const below = (country: 'US' | 'CA' | 'GB' | 'AU' | 'ZZ', subRegion: string | null): boolean =>
      safetyRules.belowPurchaseAge({ eligibleFrom, region: { country, subRegion }, today: asLocalDay('2029-06-01') });
    expect(below('US', 'US-CA')).toBe(true);
    expect(below('CA', 'CA-ON')).toBe(false);
    expect(safetyRules.belowPurchaseAge({ eligibleFrom, region: { country: 'CA', subRegion: 'CA-ON' }, today: TODAY })).toBe(true);
    expect(safetyRules.belowPurchaseAge({ eligibleFrom, region: { country: 'CA', subRegion: 'CA-QC' }, today: TODAY })).toBe(false);
    expect(below('GB', null)).toBe(false);
    expect(below('AU', 'AU-VIC')).toBe(false);
    expect(below('ZZ', null)).toBe(false);
  });

  it('a null value means already eligible, and no consents yet means not below', () => {
    expect(safetyRules.belowPurchaseAge({ eligibleFrom: { p19: null, p21: null }, region: { country: 'US', subRegion: null }, today: TODAY })).toBe(false);
    expect(safetyRules.belowPurchaseAge({ eligibleFrom: null, region: { country: 'US', subRegion: null }, today: TODAY })).toBe(false);
  });

  it('agrees with the age gate: an 18-year-old in the US is below the age until the month after they turn 21', () => {
    const { eligibleFrom } = gate({ year: 2009, month: 1, day: 20 });
    const below = (today: string): boolean => safetyRules.belowPurchaseAge({ eligibleFrom, region: { country: 'US', subRegion: null }, today: asLocalDay(today) });
    expect(below('2027-03-06')).toBe(true);
    expect(below('2030-01-31')).toBe(true);
    expect(below('2030-02-01')).toBe(false);
  });
});
