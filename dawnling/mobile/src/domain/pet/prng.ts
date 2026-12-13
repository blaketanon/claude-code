// Seeded randomness (spec 4.1 "Seed"): `pet.seed` is a uint32 created at hatch and the generator is mulberry32.
// Everything a creature owes to chance comes from here, so the same seed always draws the same creature.
// Pure: no react, react-native or expo import.
import { mulberry32 as contractMulberry32, xorSeed } from '@/contracts/ports/clock';

/** A generator of numbers in [0, 1). */
export type Rng = () => number;

/** Any number as the uint32 it would be stored as. */
export function toUint32(value: number): number {
  return Number.isFinite(value) ? Math.trunc(value) >>> 0 : 0;
}

/**
 * mulberry32, as named by the spec. The implementation is the contracts' (`mulberry32` in ports/clock.ts:
 * "the one PRNG of the app"); this is its plain number stream.
 */
export function mulberry32(seed: number): Rng {
  return contractMulberry32(toUint32(seed)).next;
}

/**
 * One independent stream per use of the seed (freckles, hue, width, blink, confetti...), so adding a
 * use never shifts the others. `salt` is a fixed constant per use.
 */
export function rngFor(seed: number, salt: number): Rng {
  return mulberry32(xorSeed(toUint32(seed), toUint32(salt)));
}

export const SEED_SALT = {
  freckles: 0x0f2ec1e5,
  accentHue: 0x1acce047,
  bodyWidth: 0x2b0d1e5d,
  blink: 0x3b11a4c0,
  confetti: 0x4c0af377,
  nightStars: 0x6a57a125,
  wildflowers: 0x7f10e125,
  yearRing: 0x8e411a90,
  widgetPose: 0x9a1de7b0,
} as const;

/** A number in [min, max). */
export function between(rng: Rng, min: number, max: number): number {
  return min + rng() * (max - min);
}

/** An integer in [0, count). */
export function intBelow(rng: Rng, count: number): number {
  return Math.min(count - 1, Math.floor(rng() * count));
}

/** `take` distinct indices out of 0..count-1, in ascending order. */
export function pickDistinct(rng: Rng, count: number, take: number): number[] {
  const pool = Array.from({ length: count }, (_, index) => index);
  const picked: number[] = [];
  const wanted = Math.min(take, count);
  for (let i = 0; i < wanted; i += 1) {
    const at = intBelow(rng, pool.length);
    picked.push(pool[at]);
    pool.splice(at, 1);
  }
  return picked.sort((a, b) => a - b);
}
