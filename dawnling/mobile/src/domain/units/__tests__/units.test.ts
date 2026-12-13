// Spec 7.1 units: grams of pure alcohol = ml x ABV x 0.789; one local unit per country.
import { UNIT_SYSTEMS } from '@/contracts/constants';
import { GREEN_ANSWERS } from '@/contracts/testing/fixtures';

import { gramsFromUnits, gramsFromVolume, roundGrams, unitSystemFor, unitsFromGrams, weeklyEstimateGrams } from '../index';

describe('7.1 units', () => {
  it('unit systems: US 14 g, GB 8 g, CA 13.45 g, AU 10 g, ZZ 10 g', () => {
    expect([unitSystemFor('US'), unitSystemFor('GB'), unitSystemFor('CA'), unitSystemFor('AU'), unitSystemFor('ZZ')].map((system) => [system.label, system.gramsPerUnit])).toEqual([
      ['standard drink', 14], ['unit', 8], ['standard drink', 13.45], ['standard drink', 10], ['standard drink', 10],
    ]);
  });

  it('grams of pure alcohol = ml x ABV x 0.789', () => {
    // 355 ml at 5% is 14.0 g: one US standard drink.
    expect(gramsFromVolume(355, 5)).toBe(14);
    expect(gramsFromVolume(1000, 1)).toBe(7.89);
    expect(gramsFromVolume(-5, 5)).toBe(0);
  });

  it('local units and grams convert both ways without float noise', () => {
    expect(gramsFromUnits(8, UNIT_SYSTEMS.US)).toBe(112);
    expect(gramsFromUnits(35, UNIT_SYSTEMS.GB)).toBe(280);
    expect(gramsFromUnits(7, UNIT_SYSTEMS.CA)).toBe(94.15);
    expect(gramsFromUnits(0, UNIT_SYSTEMS.AU)).toBe(0);
    expect(gramsFromUnits(Number.NaN, UNIT_SYSTEMS.AU)).toBe(0);
    expect(unitsFromGrams(70, UNIT_SYSTEMS.US)).toBe(5);
    expect(unitsFromGrams(94.15, UNIT_SYSTEMS.CA)).toBe(7);
    expect(unitsFromGrams(98, UNIT_SYSTEMS.GB)).toBe(12.3);
    expect(roundGrams(13.45 * 3)).toBe(40.35);
  });

  it('R-CB-1: the onboarding estimate is the days-per-week midpoint x typical-day grams', () => {
    expect(weeklyEstimateGrams({ ...GREEN_ANSWERS, daysPerWeek: '1_2', typicalDayGrams: 28 })).toBe(42);
    expect(weeklyEstimateGrams({ ...GREEN_ANSWERS, daysPerWeek: '3_4', typicalDayGrams: 40 })).toBe(140);
    expect(weeklyEstimateGrams({ ...GREEN_ANSWERS, daysPerWeek: '5_7', typicalDayGrams: 80 })).toBe(480);
    // A non-answer on S1 routes as 5-7 days (10.2); "None" means nothing is drunk; an undisclosed amount gives no estimate.
    expect(weeklyEstimateGrams({ ...GREEN_ANSWERS, daysPerWeek: 'prefer_not_to_say', typicalDayGrams: 80 })).toBe(480);
    expect(weeklyEstimateGrams({ ...GREEN_ANSWERS, daysPerWeek: '0', typicalDayGrams: 'not_asked' })).toBe(0);
    expect(weeklyEstimateGrams({ ...GREEN_ANSWERS, typicalDayGrams: 'undisclosed' })).toBeNull();
  });
});
