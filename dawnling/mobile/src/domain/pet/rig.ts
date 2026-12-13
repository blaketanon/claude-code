// The shared rig of spec 4.1: the face kit, the pose table and the motion of every state, as data.
// The numbers are the spec's. The renderer animates only `transform` and `opacity` of the five layer
// wrappers, so every motion below is written in those terms, in viewBox units (1 unit = size / 200 dp).
// Pure: no react, react-native or expo import.
import { PET_CANVAS } from '@/contracts/constants';
import type { PetLayer } from '@/contracts/constants';
import type { PetMood, SpeciesId, Stage } from '@/contracts/types';

export type EyeVariant = 'open' | 'happy' | 'sleep' | 'half' | 'soft';
export type MouthVariant = 'smile' | 'big' | 'flat' | 'o' | 'wavy';
/** What the `fx` layer holds in a static pose. */
export type FxKind = 'none' | 'z' | 'sparkle' | 'sparkles';

/** 4.1 "Face kit (shared)". Paths are written about the origin; `placePath` moves them to an eye or the mouth. */
export const FACE_KIT = {
  /** Two ellipses rx 6 ry 8, 28 px apart, with a white highlight r 2 at (-2,-3). */
  eye: { rx: 6, ry: 8, gap: 28, highlight: { r: 2, dx: -2, dy: -3 } },
  /** Stroke-only arcs. */
  eyePaths: { happy: 'M-6 0 Q0 -7 6 0', sleep: 'M-6 0 Q0 5 6 0' },
  /** `half`: a body-coloured lid over the top 40% of the open eye. */
  halfLidCover: 0.4,
  /** `soft`: open, plus a 6 px brow stroke whose inner end is raised 3 px. */
  brow: { length: 6, innerRaise: 3 },
  /** Ellipses rx 7 ry 4 at 50% opacity, 4 px below and outside each eye. */
  cheek: { rx: 7, ry: 4, opacity: 0.5, gapBelowEye: 4 },
  /** 2 px round-capped strokes; `big` is filled. */
  mouthPaths: { smile: 'M-6 0 Q0 5 6 0', big: 'M-8 0 Q0 9 8 0 Z', flat: 'M-5 0 L5 0', wavy: 'M-6 0 Q-3 4 0 0 Q3 4 6 0' },
  mouthO: { r: 2.5 },
  strokeWidth: 2,
  /** Relative eye scale by stage. */
  eyeScaleByStage: { 1: 1.15, 2: 1.1, 3: 1.05, 4: 1.02, 5: 1 } as Record<Stage, number>,
} as const;

/** 4.1 "Outline": 3 px, round joins. */
export const OUTLINE_WIDTH = 3;

/** A wrapper's transform at rest, about the rig pivot (the ground centre, 100,170). Degrees turn clockwise. */
export interface RestTransform {
  translateX: number;
  translateY: number;
  rotate: number;
  scaleX: number;
  scaleY: number;
}
export const IDENTITY: RestTransform = { translateX: 0, translateY: 0, rotate: 0, scaleX: 1, scaleY: 1 };

/** The motion column of the pose table, one shape per state. All lengths in viewBox units, all times in ms. */
export type PoseMotion =
  | { kind: 'bob'; amplitude: number; periodMs: number; blink: { closedMs: number; everyMs: readonly [number, number] } | null; zEveryMs: number | null }
  | { kind: 'hops'; count: number; height: number; hopMs: number; squash: { scaleX: number; scaleY: number; ms: number } }
  | { kind: 'lean'; scale: number; rotate: number; bobAmplitude: number; periodMs: number }
  | { kind: 'swell'; bodyScaleX: number; faceRaise: number }
  | { kind: 'wiggle'; rotate: number; stepMs: number; thenFlourish: true }
  | { kind: 'tilt'; rotate: number; signatureRaise: number }
  | { kind: 'breathe'; scaleX: number; scaleY: number; inMs: number; outMs: number }
  | { kind: 'jump'; height: number; wiggleDegrees: number; wiggles: number; durationMs: number; confetti: { count: number; ms: number }; then: PetMood };

export interface PoseSpec {
  eyes: EyeVariant;
  mouth: MouthVariant;
  fx: FxKind;
  /** The static pose: the rest transform of the body, signature, face and fx wrappers (never of `back`). */
  root: RestTransform;
  /** Extra rest transform of single wrappers, applied on top of `root`. */
  layers: Partial<Record<PetLayer, Partial<RestTransform>>>;
  /** What the wrappers do when motion is allowed. Every state also has the static pose above. */
  motion: PoseMotion;
}

const CONTENT_BOB = { amplitude: 2.5, periodMs: 2800 } as const;

/**
 * 4.1 "States (pose table)". The static column is `eyes`, `mouth`, `fx`, `root` and `layers`; the motion
 * column is `motion`. The record is keyed by the closed `PetMood` set, so a mood without a pose cannot compile.
 */
export const POSES: Record<PetMood, PoseSpec> = {
  content: {
    eyes: 'open', mouth: 'smile', fx: 'none', root: IDENTITY, layers: {},
    motion: { kind: 'bob', ...CONTENT_BOB, blink: { closedMs: 180, everyMs: [3000, 6000] }, zEveryMs: null },
  },
  joyful: {
    eyes: 'happy', mouth: 'big', fx: 'none', root: IDENTITY, layers: {},
    motion: { kind: 'hops', count: 2, height: 14, hopMs: 320, squash: { scaleX: 1.08, scaleY: 0.92, ms: 80 } },
  },
  sleepy: {
    eyes: 'sleep', mouth: 'flat', fx: 'z', root: { ...IDENTITY, translateY: 3 }, layers: {},
    motion: { kind: 'bob', amplitude: 1.5, periodMs: 4500, blink: null, zEveryMs: 3000 },
  },
  concerned_loving: {
    eyes: 'soft', mouth: 'o', fx: 'none', root: { ...IDENTITY, rotate: 4, scaleX: 1.03, scaleY: 1.03 }, layers: {},
    motion: { kind: 'lean', scale: 1.03, rotate: 4, bobAmplitude: CONTENT_BOB.amplitude / 2, periodMs: CONTENT_BOB.periodMs },
  },
  proud: {
    eyes: 'happy', mouth: 'smile', fx: 'sparkle', root: IDENTITY, layers: { body: { scaleX: 1.05 }, face: { translateY: -2 } },
    motion: { kind: 'swell', bodyScaleX: 1.05, faceRaise: 2 },
  },
  playful: {
    eyes: 'happy', mouth: 'big', fx: 'none', root: { ...IDENTITY, rotate: -6 }, layers: {},
    motion: { kind: 'wiggle', rotate: 6, stepMs: 400, thenFlourish: true },
  },
  listening: {
    eyes: 'open', mouth: 'flat', fx: 'none', root: { ...IDENTITY, rotate: 8 }, layers: {},
    motion: { kind: 'tilt', rotate: 8, signatureRaise: 3 },
  },
  calm_breathing: {
    eyes: 'half', mouth: 'smile', fx: 'none', root: IDENTITY, layers: {},
    motion: { kind: 'breathe', scaleX: 1.06, scaleY: 1.1, inMs: 4000, outMs: 6000 },
  },
  celebrating: {
    eyes: 'happy', mouth: 'big', fx: 'sparkles', root: IDENTITY, layers: {},
    motion: { kind: 'jump', height: 22, wiggleDegrees: 8, wiggles: 3, durationMs: 720, confetti: { count: 16, ms: 1200 }, then: 'joyful' },
  },
};

/** The rest transform of one wrapper in the static pose of `mood`. `back` (the shadow) never moves. */
export function restTransform(mood: PetMood, layer: PetLayer): RestTransform {
  if (layer === 'back') return IDENTITY;
  const pose = POSES[mood];
  const extra = pose.layers[layer] ?? {};
  return {
    translateX: pose.root.translateX + (extra.translateX ?? 0),
    translateY: pose.root.translateY + (extra.translateY ?? 0),
    rotate: pose.root.rotate + (extra.rotate ?? 0),
    scaleX: pose.root.scaleX * (extra.scaleX ?? 1),
    scaleY: pose.root.scaleY * (extra.scaleY ?? 1),
  };
}

/** A rest transform as an SVG `transform` attribute about the rig pivot (for a static export or a test). */
export function restTransformAttribute(rest: RestTransform): string {
  const { x, y } = PET_CANVAS.pivot;
  return (
    `translate(${rest.translateX} ${rest.translateY}) rotate(${rest.rotate} ${x} ${y}) ` +
    `translate(${x} ${y}) scale(${rest.scaleX} ${rest.scaleY}) translate(${-x} ${-y})`
  );
}

/** What is special about one species' motion (4.2 "Flourish", "Breathing", "Joyful override"). */
export interface SpeciesMotion {
  /** After `playful`: a transform of the `signature` wrapper. */
  flourish:
    | { kind: 'wobble'; rotate: number; times: number }
    | { kind: 'fold'; scaleX: number }
    | { kind: 'thump'; rotate: number; slowBlinkFirst: true };
  /** During the in-breath of `calm_breathing`, on the `signature` wrapper; null = nothing extra. */
  breathing: { signatureRaise: number } | { signatureScaleY: number } | null;
  /** Hops of `joyful` (the Duskloaf's joy is deliberately small). */
  joyfulHops: number;
}

export const SPECIES_MOTION: Record<SpeciesId, SpeciesMotion> = {
  cairnlet: { flourish: { kind: 'wobble', rotate: 5, times: 2 }, breathing: { signatureRaise: 4 }, joyfulHops: 2 },
  lullmere: { flourish: { kind: 'fold', scaleX: 0.6 }, breathing: { signatureScaleY: 1.08 }, joyfulHops: 2 },
  duskloaf: { flourish: { kind: 'thump', rotate: 6, slowBlinkFirst: true }, breathing: null, joyfulHops: 1 },
};

/** 4.1: "Nothing flashes more than 3 times per second." */
export const MAX_FLASHES_PER_SECOND = 3;

// ---------------------------------------------------------------------------------------------------
// Clips: touch responses, Bond idle animations, the goodbye ritual (4.8, 4.10)
// ---------------------------------------------------------------------------------------------------

/**
 * One step of a clip: the whole target reached after `ms`. Each wrapper's transform is measured FROM its rest
 * transform in the current pose, and anything a step does not name is at rest, so `{ ms }` alone means
 * "everything back at rest". `root` moves body, signature, face and fx together. Only transforms: a clip
 * never touches opacity, so nothing in one can flash.
 */
export interface ClipStep {
  ms: number;
  root?: Partial<RestTransform>;
  signature?: Partial<RestTransform>;
  face?: Partial<RestTransform>;
}
/** A short transform-only animation that starts and ends at rest. Under reduced motion clips are not played. */
export interface RigClip {
  id: string;
  steps: readonly ClipStep[];
}

const SETTLE: ClipStep = { ms: 220 };

/**
 * 4.10 "Touch": a tap or stroke gets a species-specific response, two per species; the second unlocks at
 * Bond 4 (BOND_RIG_UNLOCKS.secondTouchResponse). The first is the species' flourish of 4.2.
 */
export const TOUCH_RESPONSES: Record<SpeciesId, readonly [RigClip, RigClip]> = {
  cairnlet: [
    // The stack wobbles (signature rotate +-5 degrees, twice) then steadies.
    { id: 'cairnlet.stack_wobble', steps: [{ ms: 160, signature: { rotate: 5 } }, { ms: 200, signature: { rotate: -5 } }, { ms: 200, signature: { rotate: 5 } }, { ms: 200, signature: { rotate: -5 } }, SETTLE] },
    // A small settle: the pebble squashes and the stack hops once.
    { id: 'cairnlet.settle', steps: [{ ms: 140, root: { scaleX: 1.05, scaleY: 0.94 } }, { ms: 180, signature: { translateY: -6 } }, SETTLE] },
  ],
  lullmere: [
    // Folds the fan (signature scaleX 0.6) and opens it again slowly.
    { id: 'lullmere.fan_fold', steps: [{ ms: 320, signature: { scaleX: 0.6 } }, { ms: 900, signature: { scaleX: 1 } }, SETTLE] },
    // A slow ripple through the pillow, ears lifting with it.
    { id: 'lullmere.ripple', steps: [{ ms: 300, root: { scaleX: 1.05, scaleY: 0.96 }, signature: { translateY: -3 } }, { ms: 360, root: { scaleX: 0.98, scaleY: 1.03 }, signature: { translateY: -3 } }, { ms: 360 }] },
  ],
  duskloaf: [
    // One deliberate tail thump (signature rotate 6 degrees and back), after a slow blink.
    { id: 'duskloaf.tail_thump', steps: [{ ms: 420 }, { ms: 180, signature: { rotate: 6 } }, { ms: 240 }] },
    // Leans into the hand, a little.
    { id: 'duskloaf.lean_in', steps: [{ ms: 320, root: { rotate: -5 } }, { ms: 520, root: { rotate: -5 }, signature: { translateY: -2 } }, { ms: 380 }] },
  ],
};

/** 4.8: the idle animations "stretch" (Bond 2) and "hum" (Bond 7), shared by the three species. */
export const IDLE_CLIPS: { stretch: RigClip; hum: RigClip } = {
  stretch: { id: 'idle.stretch', steps: [{ ms: 600, root: { scaleX: 0.97, scaleY: 1.06 }, signature: { translateY: -2 } }, { ms: 500, root: { scaleX: 1.03, scaleY: 0.98 } }, { ms: 400 }] },
  hum: {
    id: 'idle.hum',
    steps: [{ ms: 800, root: { rotate: 2 }, face: { translateY: -1 } }, { ms: 800, root: { rotate: -2 }, face: { translateY: -1 } }, { ms: 800, root: { rotate: 2 }, face: { translateY: -1 } }, { ms: 800 }],
  },
};

/** 4.10 "Goodbye ritual": at the done state the pet waves and settles. It never asks the user to stay. */
export const GOODBYE_CLIP: RigClip = {
  id: 'goodbye',
  steps: [{ ms: 260, root: { rotate: 5 } }, { ms: 320, root: { rotate: -4 } }, { ms: 320, root: { rotate: 4 } }, { ms: 300 }, { ms: 500, root: { translateY: 1.5 } }, { ms: 500 }],
};
