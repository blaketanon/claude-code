// The unhatched pod of onboarding (spec 3.1 steps 4 and 10): a silhouette that warms slightly with each
// answer, so the creature is present before it hatches. One outline per species, plus a neutral one for the
// safety screens before a species is chosen.
// Pure: no react, react-native or expo import.
import { PET_CANVAS } from '@/contracts/constants';
import type { PodProps } from '@/contracts/ports/pet';
import type { SpeciesId } from '@/contracts/types';

import { mix } from './colour';
import type { Box, GradientDef, Shape } from './geometry';
import { ellipse, path, shapeBox, softGlow, unionBox } from './geometry';
import { OUTLINE_WIDTH } from './rig';
import { SPECIES_DATA } from './species';

/** The pod before a species is chosen: a plain seed shape. */
const NEUTRAL_POD = 'M100 108 C124 108 136 130 136 148 C136 163 122 170 100 170 C78 170 64 163 64 148 C64 130 76 108 100 108 Z';

/** Cool and warm ends of the pod's colour on each background; every step between them keeps 3:1 against it. */
export const POD_COLOURS = {
  light: { cool: '#5A5F6E', warm: '#A8643A', glow: '#FFE08A', core: '#FFD9B8' },
  dark: { cool: '#9AA0B4', warm: '#FFD0A6', glow: '#FFE08A', core: '#FFF3E0' },
} as const;

export interface PodDrawing {
  viewBox: { width: number; height: number };
  defs: GradientDef[];
  /** Back to front, in viewBox units (no transform needed). */
  shapes: Shape[];
  /** The silhouette colour at this warmth. */
  colour: string;
  bounds: Box;
}

/** Warmth as the renderer may pass it, kept to 0..1. */
export function clampWarmth(warmth: number): number {
  return Number.isFinite(warmth) ? Math.max(0, Math.min(1, warmth)) : 0;
}

export function podOutline(species: SpeciesId | null): { outline: string; hint: string | null } {
  if (species === null) return { outline: NEUTRAL_POD, hint: null };
  return SPECIES_DATA[species].pod;
}

/** The pod for `PodProps`: a ground shadow, a glow that grows with warmth, the silhouette and a warm core. */
export function buildPodDrawing({ species, warmth, theme }: Pick<PodProps, 'species' | 'warmth' | 'theme'>): PodDrawing {
  const w = clampWarmth(warmth);
  const tones = POD_COLOURS[theme];
  const colour = mix(tones.cool, tones.warm, w);
  const { outline, hint } = podOutline(species);
  const id = `dl-pod-${species ?? 'neutral'}-${theme}-${Math.round(w * 100)}`;
  const glow = softGlow('pod-glow', `${id}-glow`, 100, 138, 44 + 12 * w, tones.glow, 0.5 * w);
  const core = softGlow('pod-core', `${id}-core`, 100, 146, 22, tones.core, 0.2 + 0.55 * w);
  const shapes: Shape[] = [
    ellipse('pod-shadow', 'shadow', 100, 176, 36, 6, { fill: '#000000', fillOpacity: 0.12 }),
    ...(w > 0 ? [glow.shape] : []),
    ...(hint !== null ? [path('pod-hint', 'silhouette', hint, { fill: colour, stroke: colour, strokeWidth: OUTLINE_WIDTH, strokeLinejoin: 'round' })] : []),
    path('pod', 'silhouette', outline, { fill: colour, stroke: colour, strokeWidth: OUTLINE_WIDTH, strokeLinejoin: 'round' }),
    { ...core.shape, role: 'detail' },
  ];
  let bounds: Box | null = null;
  for (const shape of shapes) bounds = unionBox(bounds, shapeBox(shape));
  return {
    viewBox: { width: PET_CANVAS.viewBox, height: PET_CANVAS.viewBox },
    defs: [...(w > 0 ? [glow.def] : []), core.def],
    shapes,
    colour,
    bounds: bounds ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 },
  };
}
