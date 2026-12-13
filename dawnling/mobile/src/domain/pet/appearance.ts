// Appearance from seed (spec 4.1 "Seed"): what makes each creature the user's own. Everything here is a pure
// function of `pet.seed`, so the same seed always gives the same freckles, tint, width and blink rhythm.
// Pure: no react, react-native or expo import.
import { POSES } from './rig';
import { between, pickDistinct, rngFor, SEED_SALT, toUint32 } from './prng';
import { FRECKLE_ANCHOR_COUNT, FRECKLES_PER_CREATURE } from './species/shared';

/** (2) accent hue shifted by a seeded -8 to +8 degrees. */
export const ACCENT_HUE_SHIFT_MAX = 8;
/** (3) body width scaled by a seeded 0.96 to 1.04. */
export const BODY_WIDTH_SCALE = { min: 0.96, max: 1.04 } as const;
/** How many seeded gaps between blinks are handed out; the renderer cycles through them. */
export const BLINK_GAPS = 8;

export interface Appearance {
  seed: number;
  /** (1) three of the species' twelve freckle anchors, ascending. */
  freckles: number[];
  /** (2) degrees, -8 to +8. */
  accentHueShift: number;
  /** (3) 0.96 to 1.04. */
  bodyWidthScale: number;
  /** (5) blink timing: milliseconds to wait before each blink (3 to 6 s), cycled; each blink closes the eyes for `closedMs`. */
  blink: { gapsMs: number[]; closedMs: number };
}

export function appearanceFromSeed(seedValue: number): Appearance {
  const seed = toUint32(seedValue);
  const blinkRng = rngFor(seed, SEED_SALT.blink);
  const contentMotion = POSES.content.motion;
  const blinkSpec = contentMotion.kind === 'bob' && contentMotion.blink !== null ? contentMotion.blink : { closedMs: 180, everyMs: [3000, 6000] as const };
  return {
    seed,
    freckles: pickDistinct(rngFor(seed, SEED_SALT.freckles), FRECKLE_ANCHOR_COUNT, FRECKLES_PER_CREATURE),
    accentHueShift: Math.round(between(rngFor(seed, SEED_SALT.accentHue), -ACCENT_HUE_SHIFT_MAX, ACCENT_HUE_SHIFT_MAX) * 10) / 10,
    bodyWidthScale: Math.round(between(rngFor(seed, SEED_SALT.bodyWidth), BODY_WIDTH_SCALE.min, BODY_WIDTH_SCALE.max) * 1000) / 1000,
    blink: {
      gapsMs: Array.from({ length: BLINK_GAPS }, () => Math.round(between(blinkRng, blinkSpec.everyMs[0], blinkSpec.everyMs[1]))),
      closedMs: blinkSpec.closedMs,
    },
  };
}
