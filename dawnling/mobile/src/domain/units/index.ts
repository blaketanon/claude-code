// Spec 7.1 units: amounts are entered in the user's local unit and stored in grams of pure alcohol.
// Pure arithmetic; the app never proposes, pre-fills or suggests a number (5.7), so nothing here does either.
import { ETHANOL_GRAMS_PER_ML, UNIT_SYSTEMS } from '@/contracts/constants';
import type { CountryCode, Grams, SafetyAnswers, UnitSystem } from '@/contracts/types';

/** The unit system of a country: US 14 g, GB 8 g, CA 13.45 g, AU 10 g, ZZ 10 g. */
export function unitSystemFor(country: CountryCode): UnitSystem {
  return UNIT_SYSTEMS[country];
}

/** Grams of pure alcohol in a drink: ml x ABV x 0.789 (`abvPercent` is 5 for a 5% drink). */
export function gramsFromVolume(ml: number, abvPercent: number): Grams {
  if (!(ml >= 0) || !(abvPercent >= 0)) return 0;
  return roundGrams(ml * (abvPercent / 100) * ETHANOL_GRAMS_PER_ML);
}

/** Local units (standard drinks / UK units) to grams. A negative or non-finite count is 0. */
export function gramsFromUnits(units: number, system: UnitSystem): Grams {
  if (!Number.isFinite(units) || units <= 0) return 0;
  return roundGrams(units * system.gramsPerUnit);
}

/** Grams to local units, to one decimal place (for "{used} of {budget} {units}"). */
export function unitsFromGrams(grams: Grams, system: UnitSystem): number {
  if (!Number.isFinite(grams) || grams <= 0) return 0;
  return Math.round((grams / system.gramsPerUnit) * 10) / 10;
}

/** Grams are kept to two decimal places so that 13.45 g units add up without float noise. */
export function roundGrams(grams: number): Grams {
  return Math.round(grams * 100) / 100;
}

/** S1 midpoints in drinking days per week (R-CB-1): a non-answer routes as 5-7 days (10.2). */
export const DAYS_PER_WEEK_MIDPOINT: Record<SafetyAnswers['daysPerWeek'], number> = {
  '0': 0,
  '1_2': 1.5,
  '3_4': 3.5,
  '5_7': 6,
  prefer_not_to_say: 6,
};

/**
 * R-CB-1 "onboarding estimate": days-per-week midpoint x typical-day grams. null when the amount was not
 * disclosed (no estimate can be made, so no budget can be refused on it).
 */
export function weeklyEstimateGrams(answers: Pick<SafetyAnswers, 'daysPerWeek' | 'typicalDayGrams'>): Grams | null {
  if (answers.typicalDayGrams === 'undisclosed') return null;
  const perDay = answers.typicalDayGrams === 'not_asked' ? 0 : answers.typicalDayGrams;
  return roundGrams(DAYS_PER_WEEK_MIDPOINT[answers.daysPerWeek] * perDay);
}
