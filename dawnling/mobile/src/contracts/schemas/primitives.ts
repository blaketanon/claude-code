// zod schemas for the spec 7.1 primitives, plus the brand constructors and day arithmetic every module shares.
// Pure: imports zod, the wire protocol and the type files only.
import { z } from 'zod';

import { CountryCodeSchema, ISO_INSTANT_PATTERN, LOCAL_DAY_PATTERN, YEAR_MONTH_PATTERN } from '../generated/protocol/common';
import type { Id, IsoInstant, LocalDay, UnitSystem } from '../types';

// ---------- compile-time agreement between a schema and its spec type ----------
/** `true` when A and B are assignable to each other. */
export type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
/**
 * `agrees<Same<z.infer<typeof XSchema>, X>>()` fails to compile when a schema and the spec type it validates
 * drift apart. It does nothing at run time.
 */
export function agrees<T extends true>(_proof?: T): void {}

// ---------- validators ----------
const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MS_PER_DAY = 86_400_000;

export function isId(value: unknown): value is Id {
  return typeof value === 'string' && UUID_V4_PATTERN.test(value);
}
export function isIsoInstant(value: unknown): value is IsoInstant {
  return typeof value === 'string' && ISO_INSTANT_PATTERN.test(value) && !Number.isNaN(Date.parse(value));
}
export function isLocalDay(value: unknown): value is LocalDay {
  if (typeof value !== 'string' || !LOCAL_DAY_PATTERN.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00.000Z`);
  // Rejects dates such as 2027-02-30, which Date.parse would roll over or refuse.
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

// ---------- brand constructors (throw on a malformed value) ----------
export function asId(value: string): Id {
  if (!isId(value)) throw new TypeError(`not a uuid v4: ${JSON.stringify(value)}`);
  return value;
}
export function asIsoInstant(value: string): IsoInstant {
  if (!isIsoInstant(value)) throw new TypeError(`not a UTC instant (YYYY-MM-DDTHH:mm:ss.sssZ): ${JSON.stringify(value)}`);
  return value;
}
export function asLocalDay(value: string): LocalDay {
  if (!isLocalDay(value)) throw new TypeError(`not a day (YYYY-MM-DD): ${JSON.stringify(value)}`);
  return value;
}
/** The instant of a `Date` or of epoch milliseconds, in the one canonical form. */
export function isoInstant(value: Date | number): IsoInstant {
  return new Date(value).toISOString() as IsoInstant;
}
export function instantMs(at: IsoInstant): number {
  return Date.parse(at);
}

// ---------- day arithmetic (R-T2: dayIndex(d) = days since 1970-01-01) ----------
export function dayIndex(day: LocalDay): number {
  return Math.round(Date.parse(`${day}T00:00:00.000Z`) / MS_PER_DAY);
}
export function dayFromIndex(index: number): LocalDay {
  return new Date(index * MS_PER_DAY).toISOString().slice(0, 10) as LocalDay;
}
export function addDays(day: LocalDay, days: number): LocalDay {
  return dayFromIndex(dayIndex(day) + days);
}
/** b - a in days. */
export function daysBetween(a: LocalDay, b: LocalDay): number {
  return dayIndex(b) - dayIndex(a);
}

/** Local wall-clock time 'HH:mm' at `at` for a UTC offset in minutes (for quiet hours and the mood rules). */
export function localTimeOf(at: IsoInstant, tzOffsetMin: number): string {
  return new Date(Date.parse(at) + tzOffsetMin * 60_000).toISOString().slice(11, 16);
}

// ---------- schemas ----------
function brandedString<T extends string>(guard: (value: unknown) => value is T, message: string): z.ZodType<T> {
  return z.string().refine(guard, message) as unknown as z.ZodType<T>;
}

export const IdSchema = brandedString<Id>(isId, 'expected a uuid v4');
export const IsoInstantSchema = brandedString<IsoInstant>(isIsoInstant, 'expected a UTC instant, YYYY-MM-DDTHH:mm:ss.sssZ');
export const LocalDaySchema = brandedString<LocalDay>(isLocalDay, "expected a day, 'YYYY-MM-DD'");
/** Grams of pure alcohol: a finite number >= 0. */
export const GramsSchema = z.number().min(0).max(100_000);
/** 'YYYY-MM'. */
export const YearMonthSchema = z.string().regex(YEAR_MONTH_PATTERN);
/** 'HH:mm', 24-hour local clock. */
export const HhMmSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
/** A whole number >= 0 that fits every counter in the app. */
export const CountSchema = z.number().int().min(0).max(10_000_000);
export { CountryCodeSchema };

export const UnitSystemSchema = z.strictObject({
  country: CountryCodeSchema,
  label: z.enum(['standard drink', 'unit']),
  gramsPerUnit: z.literal([14, 8, 13.45, 10]),
});
agrees<Same<z.infer<typeof UnitSystemSchema>, UnitSystem>>();
