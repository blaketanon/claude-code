// The seams the pure domain is written against (spec 8: "pure TypeScript with an injected clock (Clock.now()),
// injected time-zone reader and seeded PRNG"). Pure: no react, react-native or expo import.
import type { Id, IsoInstant } from '../types';

/** The only source of "now". Domain code never calls `Date.now()` or `new Date()` with no argument. */
export interface Clock {
  now(): IsoInstant;
}

/** The device's zone and its UTC offset at a given instant (R-T1, R-T2). Implemented by the `Locale` port. */
export interface TimeZoneReader {
  /** IANA zone, e.g. 'Europe/London'. Stored on every event as `tz`. */
  zone(): string;
  /** Minutes to ADD to UTC to get local time at `at` (London in summer: 60; Los Angeles in winter: -480). */
  offsetMinutes(at: IsoInstant): number;
}

/** The device clock, for the composition root only. Everything else receives a `Clock`. */
export const systemClock: Clock = { now: () => new Date().toISOString() as IsoInstant };

/** Source of event, keepsake and content ids (uuid v4). */
export interface IdGenerator {
  next(): Id;
}

/** An `IdGenerator` over a uuid source, for the composition root: `idGeneratorFrom(() => crypto.randomUuid())`. */
export function idGeneratorFrom(randomUuid: () => string): IdGenerator {
  return { next: () => randomUuid().toLowerCase() as Id };
}

/** A seeded pseudo-random number generator. Same seed, same sequence, on every platform. */
export interface Prng {
  /** A float in [0, 1). */
  next(): number;
  /** An integer in [0, maxExclusive). */
  int(maxExclusive: number): number;
  /** One element of a non-empty list. */
  pick<T>(items: readonly T[]): T;
  /** A new list in a random order; the input is not changed. */
  shuffle<T>(items: readonly T[]): T[];
}

/**
 * `mulberry32` (spec 4.1 "Seed"): the one PRNG of the app. `seed` is read as a uint32, so `pet.seed`,
 * `seed XOR dayIndex` and similar values can be passed directly.
 */
export function mulberry32(seed: number): Prng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (maxExclusive: number): number => {
    if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) throw new RangeError('maxExclusive must be a whole number above 0');
    return Math.floor(next() * maxExclusive);
  };
  return {
    next,
    int,
    pick<T>(items: readonly T[]): T {
      if (items.length === 0) throw new RangeError('cannot pick from an empty list');
      return items[int(items.length)];
    },
    shuffle<T>(items: readonly T[]): T[] {
      const out = [...items];
      for (let i = out.length - 1; i > 0; i -= 1) {
        const j = int(i + 1);
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
  };
}

/** `a XOR b` as a uint32: how seeds are combined ("ordered by `seed XOR dayIndex`", 4.10). */
export function xorSeed(a: number, b: number): number {
  return ((a >>> 0) ^ (b >>> 0)) >>> 0;
}
