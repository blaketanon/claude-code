// Age rules: the pure part of the age gate (R-AGE-1, R-AGE-2), the purchase-age rule (R-TRI-10) and the
// counting behind R-AGE-3 / R-AGE-4. The date of birth is an argument and nothing else: nothing here keeps it.
// Pure: no react, react-native or expo import.
import { LEGAL_PURCHASE_AGE, MINOR_SIGNAL, MIN_AGE } from '@/contracts/constants';
import type { AgeSignalUnknownRule, EvaluateAgeGate, IsAgeSignalRequired, IsBelowPurchaseAge, MinorSignalCount, OnMinorSignal } from '@/contracts/ports/rules';
import type { Region } from '@/contracts/ports/safety';
import { isLocalDay } from '@/contracts/schemas';
import type { LocalDay } from '@/contracts/types';

import { AGE_SIGNAL_REQUIRED } from './content';
import type { AgeSignalJurisdiction } from './content';

const OLDEST_PLAUSIBLE_YEARS = 120;
const MS_PER_DAY = 86_400_000;

interface Ymd {
  year: number;
  month: number;
  day: number;
}

function parseDay(day: LocalDay): Ymd {
  return { year: Number(day.slice(0, 4)), month: Number(day.slice(5, 7)), day: Number(day.slice(8, 10)) };
}

const pad = (value: number, width: number): string => String(value).padStart(width, '0');

function isRealDate(date: Ymd): boolean {
  if (![date.year, date.month, date.day].every(Number.isInteger)) return false;
  if (date.year < 1 || date.year > 9999) return false;
  return isLocalDay(`${pad(date.year, 4)}-${pad(date.month, 2)}-${pad(date.day, 2)}`);
}

/** Whole years lived on `today`. Someone born on 29 February has their birthday on 1 March in other years. */
function ageOn(birth: Ymd, today: Ymd): number {
  const hadBirthday = today.month > birth.month || (today.month === birth.month && today.day >= birth.day);
  return today.year - birth.year - (hadBirthday ? 0 : 1);
}

/** 10.10: only the MONTH in which a purchase-age band is reached is kept ('YYYY-MM'); null = already past it. */
function monthReached(birth: Ymd, band: number, age: number): string | null {
  return age >= band ? null : `${pad(birth.year + band, 4)}-${pad(birth.month, 2)}`;
}

/**
 * R-AGE-2: the stricter source wins. A platform signal of `under_18` fails the gate whatever was typed; a
 * typed date under 18 fails it whatever the platform says; `adult` or `unknown` never rescues a failed date.
 * In order:
 *   1. a platform signal of `under_18`                         -> blocked (even beside a date that is no date)
 *   2. a date that is not a date, is in the future or is over 120 years back -> invalid (asked again)
 *   3. a typed age under 18                                    -> blocked
 *   4. a platform signal of `unknown` where counsel's rule for the region is `block` (`onUnknown`, data in
 *      from `ageSignalUnknownRule(region)`)                    -> blocked
 *   5. otherwise                                               -> passed, with the months to store
 * `onUnknown` of 'allow_with_typed_gate', null or left out lets the typed date decide. It is read only beside
 * a signal of `unknown`: it never blocks an `adult` or `not_required` reading. A mistyped date stays
 * `invalid` under rule 4 too, so the person is asked again before anything is decided.
 */
export const evaluateAgeGate: EvaluateAgeGate = ({ birth, today, platformSignal, onUnknown }) => {
  if (platformSignal === 'under_18') return { result: 'blocked', eligibleFrom: null };
  const now = parseDay(today);
  if (!isRealDate(birth)) return { result: 'invalid', eligibleFrom: null };
  const age = ageOn(birth, now);
  // A date in the future, or one nobody alive could have, is a typing mistake rather than an answer.
  if (age < 0 || age > OLDEST_PLAUSIBLE_YEARS) return { result: 'invalid', eligibleFrom: null };
  if (age < MIN_AGE) return { result: 'blocked', eligibleFrom: null };
  if (platformSignal === 'unknown' && onUnknown === 'block') return { result: 'blocked', eligibleFrom: null };
  return { result: 'passed', eligibleFrom: { p19: monthReached(birth, 19, age), p21: monthReached(birth, 21, age) } };
};

/** The legal purchase age for a declared region (R-TRI-10; counsel to confirm). */
export function purchaseAgeFor(region: Region): 18 | 19 | 21 {
  const rule = LEGAL_PURCHASE_AGE[region.country];
  if (region.subRegion !== null && Object.hasOwn(rule.bySubRegion, region.subRegion)) return rule.bySubRegion[region.subRegion];
  return rule.default;
}

/** The first day of the month after 'YYYY-MM'. */
function firstDayOfNextMonth(yearMonth: string): string {
  const year = Number(yearMonth.slice(0, 4));
  const month = Number(yearMonth.slice(5, 7));
  return month === 12 ? `${pad(year + 1, 4)}-01-01` : `${pad(year, 4)}-${pad(month + 1, 2)}-01`;
}

/**
 * R-TRI-10: below the purchase age while the first day of the month AFTER the stored month has not been
 * reached. Month granularity errs on the careful side by at most a month. Recomputed for whatever region is
 * declared, because the stored values are per band, not per region.
 */
export const belowPurchaseAge: IsBelowPurchaseAge = ({ eligibleFrom, region, today }) => {
  if (eligibleFrom === null) return false;
  const band = purchaseAgeFor(region);
  const month = band === 21 ? eligibleFrom.p21 : band === 19 ? eligibleFrom.p19 : null;
  if (month === null) return false;
  return today < firstDayOfNextMonth(month);
};

function jurisdictionFor(region: Region, list: readonly AgeSignalJurisdiction[]): AgeSignalJurisdiction | null {
  return (
    (region.subRegion !== null ? list.find((entry) => entry.code === region.subRegion) : undefined) ??
    list.find((entry) => entry.code === region.country) ??
    null
  );
}

/** R-AGE-1 against a given list (the bundled one in production; a list of their own in tests). */
export function createAgeSignalRequired(list: readonly AgeSignalJurisdiction[]): IsAgeSignalRequired {
  return (region) => jurisdictionFor(region, list) !== null;
}
export const ageSignalRequired: IsAgeSignalRequired = createAgeSignalRequired(AGE_SIGNAL_REQUIRED);

/**
 * R-AGE-2: counsel's rule for a platform signal of `unknown` in a listed jurisdiction. null when the region
 * is not on the list (the typed gate alone decides).
 */
export function ageSignalUnknownRule(region: Region, list: readonly AgeSignalJurisdiction[] = AGE_SIGNAL_REQUIRED): AgeSignalUnknownRule | null {
  return jurisdictionFor(region, list)?.onUnknown ?? null;
}

/**
 * R-AGE-4: the number of minor signals within the last 30 days. An entry stamped LATER than `now` (written
 * while the device clock was ahead, then corrected) still counts: dropping it would let a second signal pass
 * as a first one, which is the less careful reading of a clock nobody can vouch for.
 */
export const minorSignalCount: MinorSignalCount = (minorSignalAt, now) => {
  const from = Date.parse(now) - MINOR_SIGNAL.windowDays * MS_PER_DAY;
  return minorSignalAt.filter((at) => Date.parse(at) > from).length;
};

/**
 * R-AGE-3 and R-AGE-4 for a signal arriving at `now`: its time is appended, the re-check gate is set, and
 * when the count within 30 days reaches 2 generative chat is switched off for this install for good.
 */
export const onMinorSignal: OnMinorSignal = (input) => {
  const minorSignalAt = [...input.minorSignalAt, input.now];
  return {
    minorSignalAt,
    recheckPending: true,
    aiPermanentlyOff: input.aiPermanentlyOff || minorSignalCount(minorSignalAt, input.now) >= MINOR_SIGNAL.permanentOffAtCount,
  };
};
