// `buildPetDrawing(view)`: everything the rig draws for one `PetView`, as plain data.
//
// The result holds the static content of the five rig layers (spec 4.1: back, body, signature, face, fx), in
// FULL-SIZE coordinates, plus the one `transform` that shrinks them to the stage (and applies the seeded body
// width). The renderer wraps each layer's shapes in `<G transform={drawing.transform}>` inside that layer's
// `<Svg viewBox="0 0 200 200">`, and animates only `transform` and `opacity` of the layer wrappers, starting
// from `drawing.rest`. It never computes a coordinate or a colour.
// Pure: no react, react-native or expo import.
import { PET_CANVAS, PET_LAYERS, STAGE_SCALE } from '@/contracts/constants';
import type { PetLayer } from '@/contracts/constants';
import type { PetMood, PetView, SpeciesId, Stage } from '@/contracts/types';

import type { Appearance } from './appearance';
import { appearanceFromSeed } from './appearance';
import { mix, shiftHue } from './colour';
import { drawFace, drawFx } from './face';
import type { Box, GradientDef, LayerArt, PivotScale, Shape } from './geometry';
import { ellipse, path, pivotScaleAttribute, rotatedRectPath, scaleBox, shapeBox, unionBox } from './geometry';
import { between, intBelow, rngFor, SEED_SALT, toUint32 } from './prng';
import type { PoseSpec, RestTransform, SpeciesMotion } from './rig';
import { POSES, restTransform, SPECIES_MOTION } from './rig';
import { SPECIES_DATA } from './species';
import { MARK_COUNT } from './species/shared';
import type { DrawContext, SpeciesDef, StageGeometry } from './species/types';
import type { WearableId } from './wardrobe';
import { drawWardrobe, wearsDawnPalette, wornItems } from './wardrobe';

/** The backgrounds a creature is drawn on (12.8 `bg`). */
export const PET_BACKGROUND = { light: '#FBF6EE', dark: '#1E2233' } as const;

export interface PetDrawing {
  species: SpeciesId;
  stage: Stage;
  mood: PetMood;
  theme: 'light' | 'dark';
  /** Always 200 x 200 (4.1 "Canvas"). */
  viewBox: { width: number; height: number };
  /** The static content of each layer, back to front, in full-size coordinates. */
  layers: Record<PetLayer, LayerArt>;
  /** The `transform` attribute of the <G> that wraps the shapes of EVERY layer: stage scale and seeded width about the ground centre. */
  transform: string;
  /** The same transform as numbers. */
  scale: PivotScale;
  /** The pose of this mood: face variants, and the motion to run when motion is allowed. */
  pose: PoseSpec;
  /** The static pose: the rest transform of each layer wrapper about the pivot, in viewBox units and degrees. */
  rest: Record<PetLayer, RestTransform>;
  /** The species' flourish, breathing and joyful override. */
  speciesMotion: SpeciesMotion;
  /** The seeded traits this drawing used. */
  appearance: Appearance;
  /** What is drawn as worn, after the stage limit (4.9). */
  worn: WearableId[];
  /** How many of the nine marks are filled. */
  marksFilled: number;
  /** The box the drawing paints at rest, strokes included, in viewBox units. */
  bounds: Box;
}

export interface PetDrawingOptions {
  /** The blink frame: open eyes are swapped for `sleep` (4.1 `content`: for 180 ms every 3-6 s, seeded). */
  blink?: boolean;
}

/** A stroke that should read as `finalWidth` after the stage transform: younger, smaller creatures keep a sturdy line. */
function lineFor(stage: Stage): (finalWidth: number) => number {
  const s = STAGE_SCALE[stage];
  return (finalWidth) => Math.round((finalWidth / s ** 0.72) * 100) / 100;
}

function contextFor(species: SpeciesDef, view: Pick<PetView, 'stage' | 'theme' | 'marks' | 'seed' | 'species' | 'wearing'>, appearance: Appearance, geometry: StageGeometry): DrawContext {
  const dawn = wearsDawnPalette(view.wearing);
  const base = species.palette.accent;
  const tint = (hex: string): string => {
    // The Dawn palette swaps the accent family for a dawn hue; the creature's own seeded shift stays on top.
    const family = dawn ? mix(hex, species.palette.dawnAccent, 0.72) : hex;
    return shiftHue(family, appearance.accentHueShift);
  };
  const id = `dl-${view.species}-${view.stage}-${view.theme}-${appearance.seed.toString(36)}${dawn ? '-dawn' : ''}`;
  return {
    stage: view.stage,
    theme: view.theme,
    outline: view.theme === 'light' ? species.palette.outlineLight : species.palette.outlineDark,
    line: lineFor(view.stage),
    tint,
    accent: tint(base),
    marks: Math.max(0, Math.min(MARK_COUNT, Math.trunc(Number.isFinite(view.marks) ? view.marks : 0))),
    freckles: appearance.freckles,
    gradientId: (name) => `${id}-${name}`,
    geometry,
  };
}

function boundsOf(layers: Record<PetLayer, LayerArt>, scale: PivotScale): Box {
  let box: Box | null = null;
  for (const layer of PET_LAYERS) {
    for (const shape of layers[layer].shapes) box = unionBox(box, scaleBox(shapeBox(shape), scale));
  }
  return box ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 };
}

export function buildPetDrawing(view: PetView, options: PetDrawingOptions = {}): PetDrawing {
  const species = SPECIES_DATA[view.species];
  const appearance = appearanceFromSeed(view.seed);
  const geometry = species.geometry(view.stage);
  const ctx = contextFor(species, view, appearance, geometry);
  const worn = wornItems(view.wearing, view.stage);

  const art = species.draw(ctx);
  const wardrobe = drawWardrobe(view.species, worn, geometry.wardrobe, ctx);
  const pose = POSES[view.mood];
  const shadow = ellipse('shadow', 'shadow', geometry.shadow.cx, geometry.shadow.cy, geometry.shadow.rx, geometry.shadow.ry, { fill: '#000000', fillOpacity: 0.12 });
  const defs = (list: GradientDef[] | undefined): GradientDef[] => list ?? [];

  const layers: Record<PetLayer, LayerArt> = {
    back: { defs: defs(art.defs.back), shapes: [shadow, ...art.back] },
    body: { defs: defs(art.defs.body), shapes: [...art.body, ...wardrobe.body] },
    signature: { defs: defs(art.defs.signature), shapes: [...wardrobe.signatureUnder, ...art.signature, ...wardrobe.signatureOver] },
    face: { defs: [], shapes: drawFace(species.face(ctx), species.faceExtras(ctx), view.mood, ctx, options.blink === true) },
    fx: { defs: [], shapes: drawFx(pose.fx, geometry, species.palette.sparkle, ctx) },
  };

  const s = STAGE_SCALE[view.stage];
  const scale: PivotScale = { pivot: PET_CANVAS.pivot, scaleX: s * appearance.bodyWidthScale, scaleY: s };
  return {
    species: view.species,
    stage: view.stage,
    mood: view.mood,
    theme: view.theme,
    viewBox: { width: PET_CANVAS.viewBox, height: PET_CANVAS.viewBox },
    layers,
    transform: pivotScaleAttribute(scale),
    scale,
    pose,
    rest: {
      back: restTransform(view.mood, 'back'),
      body: restTransform(view.mood, 'body'),
      signature: restTransform(view.mood, 'signature'),
      face: restTransform(view.mood, 'face'),
      fx: restTransform(view.mood, 'fx'),
    },
    speciesMotion: SPECIES_MOTION[view.species],
    appearance,
    worn,
    marksFilled: ctx.marks,
    bounds: boundsOf(layers, scale),
  };
}

/**
 * A square viewBox that frames the creature itself instead of the whole 200 x 200 canvas: for small sizes
 * (a list row, the chooser's five stage silhouettes), where a hatchling at stage scale 0.62 would otherwise be
 * a quarter of the picture. The ground shadow is kept in frame. Returns the `viewBox` attribute.
 * This is the frame of `PetRendererProps.framing: 'portrait'` (contracts, ports/pet.ts): the renderer passes
 * `drawing.bounds` and changes nothing else.
 */
export function portraitViewBox(bounds: Box, padding = 8): string {
  const side = Math.min(PET_CANVAS.viewBox, Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) + padding * 2);
  const clamp = (start: number): number => Math.max(0, Math.min(PET_CANVAS.viewBox - side, start));
  const x = clamp((bounds.minX + bounds.maxX) / 2 - side / 2);
  const y = clamp(bounds.maxY + padding - side);
  const r = (value: number): number => Math.round(value * 100) / 100;
  return `${r(x)} ${r(y)} ${r(side)} ${r(side)}`;
}

/**
 * The sixteen confetti rectangles of `celebrating` (4.1), in full-size coordinates, for the `fx` layer in
 * motion mode only: under reduced motion the three still sparkles of the static pose are shown instead.
 * Colours come from the species' palette; positions are seeded, so a creature's confetti is its own.
 */
export function buildConfetti(view: Pick<PetView, 'species' | 'seed' | 'stage'>): Shape[] {
  const species = SPECIES_DATA[view.species];
  const geometry = species.geometry(view.stage);
  const rng = rngFor(toUint32(view.seed), SEED_SALT.confetti);
  const colours = [species.palette.accent, species.palette.sparkle, species.palette.belly, ...Object.values(species.palette.named)].filter((colour) => colour.startsWith('#'));
  const count = POSES.celebrating.motion.kind === 'jump' ? POSES.celebrating.motion.confetti.count : 16;
  const top = geometry.body.cy - geometry.body.ry;
  const out: Shape[] = [];
  for (let i = 0; i < count; i += 1) {
    const x = between(rng, geometry.body.cx - geometry.body.rx * 1.1, geometry.body.cx + geometry.body.rx * 1.1);
    const y = between(rng, Math.max(34, top - 52), top + 6);
    out.push(path(`confetti-${i + 1}`, 'fx', rotatedRectPath(x, y, 6, 3.2, 0.8, Math.round(between(rng, 0, 180))), { fill: colours[intBelow(rng, colours.length)] }));
  }
  return out;
}

/**
 * The creature as a one-colour silhouette (3.1 step 10: "tapping a pod shows its five stage silhouettes").
 * Body and signature shapes only (no face, marks, freckles, shadow or fx), every fill and stroke replaced by `colour`.
 */
export function buildPetSilhouette(input: { species: SpeciesId; stage: Stage; seed: number }, colour: string): { transform: string; shapes: Shape[]; bounds: Box } {
  const drawing = buildPetDrawing({
    species: input.species, stage: input.stage, mood: 'content', marks: 0, seed: input.seed, wearing: [], theme: 'light', reducedMotion: true, a11yLabel: '',
  });
  const flat = (shape: Shape): Shape => {
    const { fillOpacity: _fillOpacity, strokeOpacity: _strokeOpacity, opacity: _opacity, ...rest } = shape;
    return { ...rest, ...(shape.fill !== undefined ? { fill: colour } : {}), ...(shape.stroke !== undefined ? { stroke: colour } : {}) };
  };
  const shapes = [...drawing.layers.body.shapes, ...drawing.layers.signature.shapes]
    .filter((shape) => shape.role === 'silhouette' || shape.role === 'surface' || shape.role === 'detail')
    .map(flat);
  let bounds: Box | null = null;
  for (const shape of shapes) bounds = unionBox(bounds, scaleBox(shapeBox(shape), drawing.scale));
  return { transform: drawing.transform, shapes, bounds: bounds ?? drawing.bounds };
}
