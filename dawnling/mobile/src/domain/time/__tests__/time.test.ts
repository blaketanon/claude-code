// Spec 8.1: R-T1, R-T2, R-T6, R-T7 as pure functions of an instant, an offset and the rollover hour.
import * as fc from 'fast-check';

import { DEFAULT_ROLLOVER_HOUR } from '@/contracts/constants';
import { addDays, dayFromIndex, dayIndex } from '@/contracts/schemas/primitives';
import { arbIsoInstant, arbLocalDay, arbTzOffsetMin } from '@/contracts/testing/arbitraries';
import { journeyDayForTests } from '@/contracts/testing/time';
import type { IsoInstant, LocalDay } from '@/contracts/types';

import {
  instantOfLocalMs, isInQuietHours, isYesterdayQuestionHour, journeyDay, localDateIndexOfMs, localHour, parseClock, rolloverEndMs, timeBucket,
  weekStartOf, weekdayOf,
} from '../index';

const at = (text: string): IsoInstant => text as IsoInstant;
const day = (text: string): LocalDay => text as LocalDay;

describe('8.1 time', () => {
  it('R-T1: journeyDay is the UTC date of at + offset - rollover hours (default rollover 04:00)', () => {
    expect(DEFAULT_ROLLOVER_HOUR).toBe(4);
    expect(journeyDay(at('2027-03-06T20:00:00.000Z'), 0, 4)).toBe('2027-03-06');
    // 03:59 local still belongs to the day before; 04:00 opens the new day.
    expect(journeyDay(at('2027-03-07T03:59:00.000Z'), 0, 4)).toBe('2027-03-06');
    expect(journeyDay(at('2027-03-07T04:00:00.000Z'), 0, 4)).toBe('2027-03-07');
    // The offset is added: 23:30 in London in summer (UTC+1), 21:00 in Sydney (UTC+10), 20:00 in Los Angeles (UTC-8).
    expect(journeyDay(at('2027-05-10T22:30:00.000Z'), 60, 4)).toBe('2027-05-10');
    expect(journeyDay(at('2027-05-12T11:00:00.000Z'), 600, 4)).toBe('2027-05-12');
    expect(journeyDay(at('2027-01-10T04:00:00.000Z'), -480, 4)).toBe('2027-01-09');
    // A different rollover hour moves the boundary and nothing else.
    expect(journeyDay(at('2027-03-07T01:00:00.000Z'), 0, 0)).toBe('2027-03-07');
    expect(journeyDay(at('2027-03-07T05:30:00.000Z'), 0, 6)).toBe('2027-03-06');
  });

  it('R-T1: agrees with the contract reference for every instant, offset and rollover hour', () => {
    fc.assert(
      fc.property(arbIsoInstant, arbTzOffsetMin, fc.integer({ min: 0, max: 8 }), (instant, offset, rollover) => {
        expect(journeyDay(instant, offset, rollover)).toBe(journeyDayForTests(instant, offset, rollover));
      })
    );
  });

  it('R-T2: day arithmetic uses dayIndex(d) = days since 1970-01-01', () => {
    expect(dayIndex(day('1970-01-01'))).toBe(0);
    expect(dayIndex(day('2027-03-06'))).toBe(20883);
    expect(dayFromIndex(20883)).toBe('2027-03-06');
    // Month ends, leap days and year ends are plain arithmetic on the index.
    expect(addDays(day('2028-02-28'), 1)).toBe('2028-02-29');
    expect(addDays(day('2027-12-31'), 1)).toBe('2028-01-01');
    fc.assert(
      fc.property(arbLocalDay, fc.integer({ min: -4000, max: 4000 }), (d, n) => {
        expect(dayIndex(addDays(d, n)) - dayIndex(d)).toBe(n);
        expect(dayFromIndex(dayIndex(d))).toBe(d);
      })
    );
  });

  it('R-T6: time buckets on the local clock: morning 05:00-10:59, afternoon 11:00-16:59, evening 17:00-20:59, night 21:00-04:59', () => {
    const bucketAt = (time: string, offset = 0): string => timeBucket(at(`2027-03-06T${time}:00.000Z`), offset);
    expect(['04:59', '05:00', '10:59', '11:00', '16:59', '17:00', '20:59', '21:00', '00:00'].map((time) => bucketAt(time))).toEqual([
      'night', 'morning', 'morning', 'afternoon', 'afternoon', 'evening', 'evening', 'night', 'night',
    ]);
    // The bucket is read on the LOCAL clock: 20:00 UTC is 06:00 the next morning in Sydney.
    expect(bucketAt('20:00', 600)).toBe('morning');
    expect(bucketAt('20:00', -300)).toBe('afternoon');
    fc.assert(
      fc.property(arbIsoInstant, arbTzOffsetMin, (instant, offset) => {
        const hour = localHour(instant, offset);
        const expected = hour >= 5 && hour <= 10 ? 'morning' : hour >= 11 && hour <= 16 ? 'afternoon' : hour >= 17 && hour <= 20 ? 'evening' : 'night';
        expect(timeBucket(instant, offset)).toBe(expected);
      })
    );
  });

  it('R-T7: a cut-back week is 7 journey days starting on weekStartsOn (1 = Monday, 0 = Sunday)', () => {
    // Sat 6 Mar 2027.
    expect(weekdayOf(day('2027-03-06'))).toBe(6);
    expect(weekStartOf(day('2027-03-06'), 1)).toBe('2027-03-01');
    expect(weekStartOf(day('2027-03-06'), 0)).toBe('2027-02-28');
    expect(weekStartOf(day('2027-03-08'), 1)).toBe('2027-03-08');
    expect(weekStartOf(day('2027-03-14'), 1)).toBe('2027-03-08');
    expect(weekStartOf(day('2027-03-14'), 0)).toBe('2027-03-14');
    fc.assert(
      fc.property(arbLocalDay, fc.constantFrom<0 | 1>(0, 1), (d, weekStartsOn) => {
        const start = weekStartOf(d, weekStartsOn);
        expect(weekdayOf(start)).toBe(weekStartsOn);
        const into = dayIndex(d) - dayIndex(start);
        expect(into).toBeGreaterThanOrEqual(0);
        expect(into).toBeLessThan(7);
      })
    );
  });

  it('R-T3 (clock part): the yesterday question runs from the rollover to 11:59 local', () => {
    const asks = (time: string): boolean => isYesterdayQuestionHour(at(`2027-03-06T${time}:00.000Z`), 0, 4);
    expect(['03:59', '04:00', '11:59', '12:00', '23:30'].map(asks)).toEqual([false, true, true, false, false]);
  });

  it('R-STR-5 helper: the rollover instant that ends a journey day', () => {
    // Day 5 Mar ends at 04:00 local on 6 Mar; in Sydney (UTC+10) that is 18:00 UTC on 5 Mar.
    expect(new Date(rolloverEndMs(dayIndex(day('2027-03-05')), 0, 4)).toISOString()).toBe('2027-03-06T04:00:00.000Z');
    expect(new Date(rolloverEndMs(dayIndex(day('2027-03-05')), 600, 4)).toISOString()).toBe('2027-03-05T18:00:00.000Z');
  });

  it('R-NOT-3 helpers: clock parsing, local instants and quiet hours that wrap midnight', () => {
    expect(parseClock('22:00')).toBe(1320);
    expect(parseClock('8:00')).toBeNull();
    expect(parseClock(null)).toBeNull();
    const from = 22 * 60;
    const to = 8 * 60;
    expect([21 * 60 + 59, from, 0, to - 1, to, 12 * 60].map((minutes) => isInQuietHours(minutes, from, to))).toEqual([false, true, true, true, false, false]);
    expect(isInQuietHours(600, 540, 720)).toBe(true);
    expect(isInQuietHours(600, 600, 600)).toBe(false);
    const fireMs = instantOfLocalMs(dayIndex(day('2027-03-07')), 9 * 60, 600);
    expect(new Date(fireMs).toISOString()).toBe('2027-03-06T23:00:00.000Z');
    expect(localDateIndexOfMs(fireMs, 600)).toBe(dayIndex(day('2027-03-07')));
  });
});
