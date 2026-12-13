// Spec 8.1: time. Pure functions of an instant, a UTC offset and the rollover hour. Nothing here reads a
// clock: `now` always arrives as an argument (the injected Clock of section 8).
import { CHECK_IN_TODAY_FROM_HOUR, TIME_BUCKET_HOURS } from '@/contracts/constants';
import { dayFromIndex, dayIndex, instantMs, isoInstant } from '@/contracts/schemas/primitives';
import type { IsoInstant, LocalDay, TimeBucket } from '@/contracts/types';

export const MS_PER_MINUTE = 60_000;
export const MS_PER_HOUR = 3_600_000;
export const MS_PER_DAY = 86_400_000;

/** R-T1 as a day index (R-T2: days since 1970-01-01): the UTC date of `at + offset - rollover`. */
export function journeyDayIndexOfMs(atMs: number, tzOffsetMin: number, rolloverHour: number): number {
  return Math.floor((atMs + tzOffsetMin * MS_PER_MINUTE - rolloverHour * MS_PER_HOUR) / MS_PER_DAY);
}

/** R-T1: the UTC calendar date of the instant `at + tzOffsetMin minutes - rolloverHour hours`. */
export function journeyDay(at: IsoInstant, tzOffsetMin: number, rolloverHour: number): LocalDay {
  return dayFromIndex(journeyDayIndexOfMs(instantMs(at), tzOffsetMin, rolloverHour));
}

/** Minutes after local midnight at `at` (0..1439). */
export function localMinutesOfMs(atMs: number, tzOffsetMin: number): number {
  const local = atMs + tzOffsetMin * MS_PER_MINUTE;
  return Math.floor((((local % MS_PER_DAY) + MS_PER_DAY) % MS_PER_DAY) / MS_PER_MINUTE);
}

/** The hour of the local clock at `at` (0..23). */
export function localHour(at: IsoInstant, tzOffsetMin: number): number {
  return Math.floor(localMinutesOfMs(instantMs(at), tzOffsetMin) / 60);
}

/** The local CALENDAR date at `at` as a day index (no rollover: used for notifications, never for journey days). */
export function localDateIndexOfMs(atMs: number, tzOffsetMin: number): number {
  return Math.floor((atMs + tzOffsetMin * MS_PER_MINUTE) / MS_PER_DAY);
}

/** R-T6: morning 05:00-10:59, afternoon 11:00-16:59, evening 17:00-20:59, night 21:00-04:59 (local clock). */
export function timeBucket(at: IsoInstant, tzOffsetMin: number): TimeBucket {
  const hour = localHour(at, tzOffsetMin);
  if (hour >= TIME_BUCKET_HOURS.morning[0] && hour <= TIME_BUCKET_HOURS.morning[1]) return 'morning';
  if (hour >= TIME_BUCKET_HOURS.afternoon[0] && hour <= TIME_BUCKET_HOURS.afternoon[1]) return 'afternoon';
  if (hour >= TIME_BUCKET_HOURS.evening[0] && hour <= TIME_BUCKET_HOURS.evening[1]) return 'evening';
  return 'night';
}

/**
 * R-T3, the clock part: between the rollover (04:00 by default) and 11:59 local the check-in asks about
 * yesterday; from 12:00, and in the small hours before the rollover, it asks about today.
 */
export function isYesterdayQuestionHour(at: IsoInstant, tzOffsetMin: number, rolloverHour: number): boolean {
  const hour = localHour(at, tzOffsetMin);
  return hour >= rolloverHour && hour < CHECK_IN_TODAY_FROM_HOUR;
}

/** Day of the week of a day index: 0 = Sunday .. 6 = Saturday (1970-01-01 was a Thursday). */
export function weekdayOfIndex(index: number): number {
  return (((index + 4) % 7) + 7) % 7;
}
export function weekdayOf(day: LocalDay): number {
  return weekdayOfIndex(dayIndex(day));
}

/** R-T7: the first day of the 7-journey-day week that contains `index`, for a week starting on `weekStartsOn`. */
export function weekStartIndex(index: number, weekStartsOn: 0 | 1): number {
  return index - ((weekdayOfIndex(index) - weekStartsOn + 7) % 7);
}
export function weekStartOf(day: LocalDay, weekStartsOn: 0 | 1): LocalDay {
  return dayFromIndex(weekStartIndex(dayIndex(day), weekStartsOn));
}

/** The instant at which journey day `index` ends (the rollover that opens the next day), for a fixed offset. */
export function rolloverEndMs(index: number, tzOffsetMin: number, rolloverHour: number): number {
  return (index + 1) * MS_PER_DAY + rolloverHour * MS_PER_HOUR - tzOffsetMin * MS_PER_MINUTE;
}

/** 'HH:mm' as minutes after midnight; null when the text is not a clock time. */
export function parseClock(text: string | null | undefined): number | null {
  if (typeof text !== 'string') return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** The UTC instant at which the local clock reads `minutes` after midnight on calendar date `dateIndex`. */
export function instantOfLocalMs(dateIndex: number, minutes: number, tzOffsetMin: number): number {
  return dateIndex * MS_PER_DAY + (minutes - tzOffsetMin) * MS_PER_MINUTE;
}

/**
 * R-NOT-3: is local time `minutes` inside the quiet hours `from`..`to`? The window may wrap midnight
 * (22:00-08:00). `from` is inside, `to` is outside; equal ends mean no quiet hours.
 */
export function isInQuietHours(minutes: number, fromMinutes: number, toMinutes: number): boolean {
  if (fromMinutes === toMinutes) return false;
  if (fromMinutes < toMinutes) return minutes >= fromMinutes && minutes < toMinutes;
  return minutes >= fromMinutes || minutes < toMinutes;
}

export function addHoursMs(atMs: number, hours: number): number {
  return atMs + hours * MS_PER_HOUR;
}

export { dayFromIndex, dayIndex, instantMs, isoInstant };
