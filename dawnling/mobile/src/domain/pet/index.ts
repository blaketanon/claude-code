// domain-pet: species geometry, appearance from seed, the mood engine, vignettes and the Haven layout.
//
// `petRules` is the object the contracts assign to this module (ports/rules.ts): mood selection, the static
// pose rule, view building and vignette selection. Everything else exported here is what the renderer
// (mobile/src/pet) draws from: `buildPetDrawing(view)` gives the five rig layers as plain shapes,
// `buildHavenLayout(view)` gives every position in the Haven, and the rest are the typed data behind them.
//
// `petRules.isPoseStatic` is the per-mood rule of the contracts (STATIC_POSE_RULE): a screen passes
// `reducedMotion: calm || ports.pet.isPoseStatic({ mood, flags, todayMood })` with the mood it is about to
// draw. `isPoseStaticForMood` is the same function under its wave-1 name.
//
// Exports the contracts name, so they stay where they are (index.exports.test.ts pins them):
//   `PET_CONTENT_TEXTS`    every caption and label string of ./content, for the cross-module content lint
//                          (11.5, contracts/__integration__/content.lint.test.ts; the files are in the general lint set)
//   `podLabel`             the default of `PodProps.a11yLabel`
//   `portraitViewBox`      the frame of `PetRendererProps.framing: 'portrait'`
//   `buildHavenLayout`, `HAVEN.spots`
//                          every Haven coordinate, the five vignette spots included
// Pure: no react, react-native or expo import.
import type { PetRules } from '@/contracts/ports/rules';

import { buildHavenView } from './haven';
import { isPoseStatic, selectMood } from './mood';
import { buildView } from './view';
import { selectVignette } from './vignettes';

export const petRules: PetRules = { selectMood, isPoseStatic, buildView, buildHavenView, selectVignette };

export { appearanceFromSeed, ACCENT_HUE_SHIFT_MAX, BLINK_GAPS, BODY_WIDTH_SCALE } from './appearance';
export type { Appearance } from './appearance';
export { contrastRatio, hueOf, isHexColour, mix, relativeLuminance, shiftHue } from './colour';
export { buildConfetti, buildPetDrawing, buildPetSilhouette, PET_BACKGROUND, portraitViewBox } from './drawing';
export type { PetDrawing, PetDrawingOptions } from './drawing';
export { applyPivotScale, pathPoints, pivotScaleAttribute, scaleBox, shapeBox } from './geometry';
export type {
  Box, CircleShape, EllipseShape, GradientDef, GradientStop, LayerArt, PathShape, PivotScale, Point, RectShape, Shape, ShapeRole, ShapeStyle,
} from './geometry';
export {
  buildHavenLayout, displayItem, displaySlots, groundY, HAVEN, lanternCounts, mergeStructures, seasonAt, SOUTHERN_COUNTRIES, structuresFor,
  timeBucketAt, yearRingNumber,
} from './haven';
export type { DisplayItem, HavenLamp, HavenLayout } from './haven';
export {
  automaticPoseAllowed, energyCapped, IDLE_PLAYFUL_AFTER_SECONDS, inQuietHours, isPoseStatic, isPoseStaticForMood, quietFlagActive, selectMood,
} from './mood';
export { buildPodDrawing, clampWarmth, POD_COLOURS, podOutline } from './pod';
export type { PodDrawing } from './pod';
export { mulberry32 } from './prng';
export {
  FACE_KIT, GOODBYE_CLIP, IDENTITY, IDLE_CLIPS, MAX_FLASHES_PER_SECOND, OUTLINE_WIDTH, POSES, restTransform, restTransformAttribute, SPECIES_MOTION,
  TOUCH_RESPONSES,
} from './rig';
export type { ClipStep, EyeVariant, FxKind, MouthVariant, PoseMotion, PoseSpec, RestTransform, RigClip, SpeciesMotion } from './rig';
export { FRECKLE_ANCHOR_COUNT, FRECKLES_PER_CREATURE, MARK_COUNT, markPart, SPECIES_DATA } from './species';
export type { FaceSpec, GlyphShape, PodSpec, SpeciesDef, SpeciesPalette, StageGeometry, WardrobeAnchors } from './species';
export { PET_CONTENT_TEXTS } from './texts';
export type { PetContentText } from './texts';
export { buildView, petLabel, podLabel, wearableLabel } from './view';
export { selectVignette, VIGNETTE_ROWS, vignetteOrder } from './vignettes';
export type { VignetteRow } from './vignettes';
// `PALETTE_DAWN_ID` and the place table (WEARABLE_PLACE) are the contracts' now: import them from `@/contracts`.
// The two names below are kept for code written against wave 1; `WEARABLE_SLOT` IS `WEARABLE_PLACE`.
export { PALETTE_DAWN_ID } from '@/contracts/constants';
export { isWearableId, WEARABLE_IDS, WEARABLE_SLOT, wearsDawnPalette, wornItems } from './wardrobe';
export type { WearableId } from './wardrobe';
export { buildWidgetGlyph, WIDGET_GLYPH_SHAPES, widgetPoseFor } from './widget';
export type { WidgetGlyph, WidgetPose } from './widget';
