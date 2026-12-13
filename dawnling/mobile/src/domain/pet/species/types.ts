// What a species is, as data: palette, full-size geometry per stage, anchors, and the art of the back, body
// and signature layers. Coordinates are FULL-SIZE (spec 4.2: "stage 5, before stage scale") in the 200 x 200
// viewBox; `buildPetDrawing` supplies the transform that shrinks them to a stage.
// Pure: no react, react-native or expo import.
import type { PetMood, SpeciesId, Stage } from '@/contracts/types';

import type { GradientDef, Point, Shape } from '../geometry';
import type { EyeVariant, MouthVariant } from '../rig';

/** The spec's hex colours of one species (4.2 "Palette"). */
export interface SpeciesPalette {
  body: string;
  belly: string;
  /** Outline on the light background (12.8 `bg` light). */
  outlineLight: string;
  /** Outline on the dark background. */
  outlineDark: string;
  /** Eyes, mouth and other face lines. */
  features: string;
  /** null: this species has no cheek blush. */
  cheeks: string | null;
  /** The colour family the seeded hue shift turns (4.1 "Seed" (2)). */
  accent: string;
  /** The level-10 "Dawn" accent that replaces `accent` when `palette_dawn` is worn (4.8). */
  dawnAccent: string;
  /** Fill of the sparkles in the `fx` layer. */
  sparkle: string;
  /** Every fill a face feature can sit on: each must reach 3:1 against the feature drawn there. */
  faceSurfaces: readonly { feature: string; surface: string }[];
  /** The rest of the species' named colours, exactly as the spec lists them. */
  named: Readonly<Record<string, string>>;
}

export interface WardrobeAnchors {
  /** The scarf band runs from `left` to `right`, sagging to `dip` below their line at the middle; the knot hangs at `knot`. */
  scarf: { left: Point; right: Point; dip: number; width: number; knot: Point };
  /** Hats sit with the middle of their brim on `at`, `width` wide. `under`: drawn beneath the signature shapes (the Cairnlet's stack balances on its hat). */
  hat: { at: Point; width: number; under: boolean };
  /** Where the carried object is held (4.8 level 8). */
  carry: Point;
}

/** Full-size measurements of one stage: what the shared kit, the tests and the renderer place things by. */
export interface StageGeometry {
  /** Centre and radii of the body (the "body radius" of the freckle rule; for the loaf, half its width and height). */
  body: { cx: number; cy: number; rx: number; ry: number };
  /** The ground shadow (4.1: an ellipse at (100,176), ry 7, black at 12%). */
  shadow: { cx: number; cy: number; rx: number; ry: number };
  /** The nine mark anchors (4.4), in fill order. */
  marks: readonly Point[];
  markRadius: number;
  /** The twelve freckle anchors (4.1 "Seed" (1)). */
  freckles: readonly Point[];
  /** Where the static fx sit: the "z", the single sparkle near the signature feature, the three still sparkles. */
  fx: { z: Point; sparkle: Point; sparkles: readonly [Point, Point, Point] };
  wardrobe: WardrobeAnchors;
}

/** How one species' face is drawn at one stage. */
export interface FaceSpec {
  /** The point midway between the eyes. */
  centre: Point;
  /** Distance between the eye centres. */
  eyeGap: number;
  /** Radii of an open eye, stage eye scale included. */
  eyeRx: number;
  eyeRy: number;
  /** Scale of the eye arcs and the brow (stage eye scale). */
  eyeScale: number;
  /** 'dot': a dark eye with a white highlight. 'cat': a bright eye with a vertical pupil. */
  eyeStyle: 'dot' | 'cat';
  eyeColour: string;
  /** 'cat' only. */
  pupil: { rx: number; ry: number; colour: string } | null;
  highlight: string;
  /** Colour of the `happy` and `sleep` arcs and of the brow: must reach 3:1 on the surface around the eyes. */
  lineColour: string;
  /** Fill of the `half` lid and, when not null, its edge line. */
  lidColour: string;
  lidLine: string | null;
  /**
   * The `half` lid: the fraction of the eye it covers (4.1: the top 40%) and how its edge bends. `arch` above 0
   * lifts the middle of the edge (a relaxed, open look); below 0 it dips (a peaceful crescent). A dead-flat edge
   * is avoided on purpose: it reads as stern, and no pose of this creature may.
   */
  lid: { cover: number; arch: number };
  lidByMood: Partial<Record<PetMood, { cover: number; arch: number }>>;
  /** A slight lid kept on `soft` eyes (0 = none), so attentive never reads as startled. */
  softLidCover: number;
  mouth: Point;
  mouthScale: number;
  mouthColour: string;
  /** Inside of the `big` mouth; null = none. */
  tongue: string | null;
  cheeks: { colour: string; dx: number; dy: number; rx: number; ry: number } | null;
  /** Species substitutions over the pose table (the Duskloaf's neutral look is the half lid and a wavy mouth). */
  eyesByMood: Partial<Record<PetMood, EyeVariant>>;
  mouthByMood: Partial<Record<PetMood, MouthVariant>>;
}

/** What a species' drawing functions are handed. */
export interface DrawContext {
  stage: Stage;
  theme: 'light' | 'dark';
  /** The outline colour for this theme. */
  outline: string;
  /** A stroke width in final viewBox units, as the full-size width that draws it at this stage. */
  line: (finalWidth: number) => number;
  /** A colour of the accent family with the creature's seeded hue shift (and the Dawn palette) applied. */
  tint: (hex: string) => string;
  /** The accent colour itself, tinted. */
  accent: string;
  /** How many of the nine marks are filled. */
  marks: number;
  /** Indices of the three freckle anchors this creature has. */
  freckles: readonly number[];
  /** A gradient id that is unique to this drawing. */
  gradientId: (name: string) => string;
  geometry: StageGeometry;
}

export interface SpeciesArt {
  back: Shape[];
  body: Shape[];
  signature: Shape[];
  defs: { back?: GradientDef[]; body?: GradientDef[]; signature?: GradientDef[] };
}

/** One simple shape of a widget glyph (12.10): only what a home-screen widget can draw without SVG. */
export type GlyphShape =
  | { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number; rotate: number; fill: string }
  | { kind: 'roundedRect'; cx: number; cy: number; width: number; height: number; radius: number; rotate: number; fill: string };

/** The unhatched pod (3.1): one silhouette outline per species, full-size, standing on the ground line. */
export interface PodSpec {
  /** Closed outline. */
  outline: string;
  /** A small closed shape that hints at the signature feature (stone, fan bud, ear tips). */
  hint: string;
}

export interface SpeciesDef {
  id: SpeciesId;
  palette: SpeciesPalette;
  geometry: (stage: Stage) => StageGeometry;
  face: (ctx: DrawContext) => FaceSpec;
  /** Nose, whiskers and anything else on the face layer besides eyes, cheeks and mouth (drawn first). */
  faceExtras: (ctx: DrawContext) => Shape[];
  draw: (ctx: DrawContext) => SpeciesArt;
  /** Three to six shapes, full-size coordinates, back to front. `asleep` closes the eyes. */
  glyph: (stage: Stage, theme: 'light' | 'dark', asleep: boolean) => GlyphShape[];
  pod: PodSpec;
}
