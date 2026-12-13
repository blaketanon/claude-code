// Widget glyphs (spec 12.10): a home-screen widget cannot run react-native-svg, so each species defines, per
// stage, a glyph of three to six basic shapes derived from the same geometry as the full drawing. The widget
// shows it over the time-of-day gradient with four timeline entries a day (one per time bucket, pose chosen
// by date seed). Nothing about drinking days is in here: species, stage, seed and palette only.
// Pure: no react, react-native or expo import.
import { PET_CANVAS, STAGE_SCALE } from '@/contracts/constants';
import { xorSeed } from '@/contracts/ports/clock';
import { dayIndex } from '@/contracts/schemas/primitives';
import type { LocalDay, SpeciesId, Stage, TimeBucket } from '@/contracts/types';

import type { Box } from './geometry';
import { rngFor, SEED_SALT, toUint32 } from './prng';
import { SPECIES_DATA } from './species';
import type { GlyphShape } from './species/types';

export const WIDGET_GLYPH_SHAPES = { min: 3, max: 6 } as const;
export type WidgetPose = 'awake' | 'asleep';

export interface WidgetGlyph {
  species: SpeciesId;
  stage: Stage;
  pose: WidgetPose;
  viewBox: { width: number; height: number };
  /** Back to front, already at stage size in viewBox units: ellipses and rounded rectangles with flat fills. */
  shapes: GlyphShape[];
  bounds: Box;
}

function atStage(shape: GlyphShape, stage: Stage): GlyphShape {
  const s = STAGE_SCALE[stage];
  const { x, y } = PET_CANVAS.pivot;
  const cx = Math.round((x + (shape.cx - x) * s) * 100) / 100;
  const cy = Math.round((y + (shape.cy - y) * s) * 100) / 100;
  const k = (value: number): number => Math.round(value * s * 100) / 100;
  if (shape.kind === 'ellipse') return { ...shape, cx, cy, rx: k(shape.rx), ry: k(shape.ry) };
  return { ...shape, cx, cy, width: k(shape.width), height: k(shape.height), radius: k(shape.radius) };
}

function glyphBox(shape: GlyphShape): Box {
  const halfW = shape.kind === 'ellipse' ? shape.rx : shape.width / 2;
  const halfH = shape.kind === 'ellipse' ? shape.ry : shape.height / 2;
  // A turned shape is measured by the circle that holds it.
  const reach = shape.rotate === 0 ? null : Math.hypot(halfW, halfH);
  const rx = reach ?? halfW;
  const ry = reach ?? halfH;
  return { minX: shape.cx - rx, minY: shape.cy - ry, maxX: shape.cx + rx, maxY: shape.cy + ry };
}

export function buildWidgetGlyph(input: { species: SpeciesId; stage: Stage; theme: 'light' | 'dark'; pose: WidgetPose }): WidgetGlyph {
  const shapes = SPECIES_DATA[input.species].glyph(input.stage, input.theme, input.pose === 'asleep').map((shape) => atStage(shape, input.stage));
  const boxes = shapes.map(glyphBox);
  return {
    species: input.species,
    stage: input.stage,
    pose: input.pose,
    viewBox: { width: PET_CANVAS.viewBox, height: PET_CANVAS.viewBox },
    shapes,
    bounds: {
      minX: Math.min(...boxes.map((box) => box.minX)), minY: Math.min(...boxes.map((box) => box.minY)),
      maxX: Math.max(...boxes.map((box) => box.maxX)), maxY: Math.max(...boxes.map((box) => box.maxY)),
    },
  };
}

/**
 * The pose of one timeline entry: asleep at night, and on a seeded one evening in three; awake otherwise.
 * A pure function of the seed and the date, so the widget changes through the day with no background code.
 */
export function widgetPoseFor(input: { seed: number; day: LocalDay; timeBucket: TimeBucket }): WidgetPose {
  if (input.timeBucket === 'night') return 'asleep';
  if (input.timeBucket !== 'evening') return 'awake';
  const rng = rngFor(xorSeed(toUint32(input.seed), toUint32(dayIndex(input.day))), SEED_SALT.widgetPose);
  return rng() < 1 / 3 ? 'asleep' : 'awake';
}
