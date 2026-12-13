// The three species of v1 (spec 4.2), keyed by the closed `SpeciesId` set.
// Pure: no react, react-native or expo import.
import type { SpeciesId } from '@/contracts/types';

import { cairnlet } from './cairnlet';
import { duskloaf } from './duskloaf';
import { lullmere } from './lullmere';
import type { SpeciesDef } from './types';

export const SPECIES_DATA: Record<SpeciesId, SpeciesDef> = { cairnlet, lullmere, duskloaf };

export { FRECKLE_ANCHOR_COUNT, FRECKLES_PER_CREATURE, MARK_COUNT, markPart } from './shared';
export type { DrawContext, FaceSpec, GlyphShape, PodSpec, SpeciesArt, SpeciesDef, SpeciesPalette, StageGeometry, WardrobeAnchors } from './types';
