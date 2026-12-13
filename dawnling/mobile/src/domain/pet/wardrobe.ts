// Wardrobe (spec 4.9): unlock-only, no currency, no rarity. What is worn is drawn from the species' anchor
// points, so one scarf or hat fits all three creatures at every stage. No alcohol imagery or drink-themed
// item exists anywhere.
// Pure: no react, react-native or expo import.
import { PALETTE_DAWN_ID, UNLOCK_LIST, WEARABLE_LIMIT, WEARABLE_PLACE } from '@/contracts/constants';
import type { SpeciesId, Stage } from '@/contracts/types';

import { mix } from './colour';
import type { Point, Shape } from './geometry';
import { circle, fourPointStarPath, num, path, rect, rotatedRectPath } from './geometry';
import type { DrawContext, WardrobeAnchors } from './species/types';

/** A wearable id (4.8, 4.9): a key of the contracts' WEARABLE_PLACE, which lists every wearable of UNLOCK_LIST. */
export type WearableId = keyof typeof WEARABLE_PLACE;
/** Every wearable id, in the order of the contracts' table. */
export const WEARABLE_IDS: readonly WearableId[] = Object.keys(WEARABLE_PLACE) as WearableId[];

/**
 * Where an item sits: the contracts' WEARABLE_PLACE under the name this module gave it in wave 1. Two items
 * in one place cannot be DRAWN together (both scarves hang from the same neck anchors and both hats from the
 * same hat anchor, so the second would be painted exactly over the first). See `wornItems`.
 */
export const WEARABLE_SLOT: Record<WearableId, 'neck' | 'head' | 'hand'> = WEARABLE_PLACE;

const KNIT = { wool: '#C9704A', trim: '#FFF3E0' } as const;
const LEAF = { blade: '#8DB86B', vein: '#4E7A3C' } as const;
const LANTERN = { glass: '#FFE08A', frame: '#5C6672' } as const;
const KELP = { blade: '#4E7A3C', light: '#8DB86B' } as const;
const STAR_PIN = { star: '#FFE9A8', edge: '#B8923A' } as const;
const INK = '#1E2233';

export function isWearableId(id: string): id is WearableId {
  return (WEARABLE_IDS as readonly string[]).includes(id);
}

/**
 * What is actually worn, in the order chosen: known items only, each once, and no more than the stage allows
 * (4.9: none at stage 1, one until stage 4, two after), with at most one item per place (neck / head / hand).
 *
 * The one-item-per-place rule is the contracts' (WEARABLE_PLACE, the `BuildPetView` comment, decision 26 of
 * contracts/README.md; `petRulesContract` checks it): when `wearing` holds two items for one place, the first
 * is kept and the later one is left out, without an error. The art has one anchor per place; without the
 * rule the label would name an item nobody can see. The drawing and the accessible label both use this
 * list, so they always agree. The Dawn palette (PALETTE_DAWN_ID) is not an item and is never in this list.
 */
export function wornItems(wearing: readonly string[], stage: Stage): WearableId[] {
  const limit = WEARABLE_LIMIT[stage];
  const worn: WearableId[] = [];
  const used = new Set<string>();
  for (const id of wearing) {
    if (worn.length >= limit) break;
    if (!isWearableId(id) || used.has(WEARABLE_PLACE[id])) continue;
    used.add(WEARABLE_PLACE[id]);
    worn.push(id);
  }
  return worn;
}

export function wearsDawnPalette(wearing: readonly string[]): boolean {
  return wearing.includes(PALETTE_DAWN_ID);
}

function unlockColour(id: WearableId): string {
  return UNLOCK_LIST.find((item) => item.id === id)?.colour ?? KNIT.wool;
}

const pt = (point: Point): string => `${num(point.x)} ${num(point.y)}`;

function scarf(id: WearableId, anchors: WardrobeAnchors['scarf'], ctx: DrawContext): Shape[] {
  const colour = unlockColour(id);
  const edge = mix(colour, INK, 0.5);
  const { left, right, dip, width, knot } = anchors;
  const control = { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 + dip * 2 };
  const band = `M${pt(left)} Q${pt(control)} ${pt(right)}`;
  const rim = ctx.line(1.4);
  const tail = (dx: number, tilt: number, length: number, part: string): Shape =>
    path(part, 'wardrobe', rotatedRectPath(knot.x + dx, knot.y + length / 2 + 1, width * 0.72, length, 2, tilt), { fill: colour, stroke: edge, strokeWidth: rim, strokeLinejoin: 'round' });
  return [
    tail(-1.5, 14, width * 1.55, 'scarf-tail-1'),
    tail(3, -16, width * 1.25, 'scarf-tail-2'),
    path('scarf-edge', 'wardrobe', band, { stroke: edge, strokeWidth: width + rim * 2 }),
    path('scarf', 'wardrobe', band, { stroke: colour, strokeWidth: width }),
    path('scarf-stripe', 'wardrobe', `M${num(left.x + 3)} ${num(left.y + 0.5)} Q${num(control.x)} ${num(control.y + 0.5)} ${num(right.x - 3)} ${num(right.y + 0.5)}`, {
      stroke: mix(colour, '#FFFFFF', 0.35), strokeWidth: ctx.line(1.1), strokeOpacity: 0.7, strokeLinecap: 'round',
    }),
    circle('scarf-knot', 'wardrobe', knot.x, knot.y, width * 0.62, { fill: colour, stroke: edge, strokeWidth: rim }),
  ];
}

function knittedHat(anchors: WardrobeAnchors['hat'], ctx: DrawContext): Shape[] {
  const { at, width, under } = anchors;
  const half = width / 2;
  const height = width * 0.6;
  const edge = mix(KNIT.wool, INK, 0.5);
  const rim = ctx.line(1.5);
  // Under a stack the bobble sits to one side, where it can be seen.
  const bobble = under ? { x: at.x - half * 0.86, y: at.y - height * 0.58 } : { x: at.x, y: at.y - height * 0.98 };
  return [
    path('hat-crown', 'wardrobe', `M${num(at.x - half)} ${num(at.y)} C${num(at.x - half)} ${num(at.y - height * 1.28)} ${num(at.x + half)} ${num(at.y - height * 1.28)} ${num(at.x + half)} ${num(at.y)} Z`, {
      fill: KNIT.wool, stroke: edge, strokeWidth: rim, strokeLinejoin: 'round',
    }),
    path('hat-rib-1', 'wardrobe', `M${num(at.x - half * 0.36)} ${num(at.y - 3)} Q${num(at.x - half * 0.36)} ${num(at.y - height * 0.6)} ${num(at.x - half * 0.16)} ${num(at.y - height * 0.86)}`, { stroke: edge, strokeWidth: ctx.line(1), strokeOpacity: 0.55, strokeLinecap: 'round' }),
    path('hat-rib-2', 'wardrobe', `M${num(at.x + half * 0.36)} ${num(at.y - 3)} Q${num(at.x + half * 0.36)} ${num(at.y - height * 0.6)} ${num(at.x + half * 0.16)} ${num(at.y - height * 0.86)}`, { stroke: edge, strokeWidth: ctx.line(1), strokeOpacity: 0.55, strokeLinecap: 'round' }),
    rect('hat-brim', 'wardrobe', at.x - half - 1.5, at.y - 3.5, width + 3, 7, 3.5, { fill: KNIT.trim, stroke: edge, strokeWidth: rim }),
    circle('hat-bobble', 'wardrobe', bobble.x, bobble.y, width * 0.12, { fill: KNIT.trim, stroke: edge, strokeWidth: rim }),
  ];
}

function leafCap(anchors: WardrobeAnchors['hat'], ctx: DrawContext): Shape[] {
  const { at, width } = anchors;
  const stem = { x: at.x - width * 0.56, y: at.y + 1.5 };
  const tip = { x: at.x + width * 0.62, y: at.y - width * 0.1 };
  const blade =
    `M${pt(stem)} C${num(at.x - width * 0.4)} ${num(at.y - width * 0.5)} ${num(at.x + width * 0.24)} ${num(at.y - width * 0.56)} ${pt(tip)} ` +
    `C${num(at.x + width * 0.3)} ${num(at.y + width * 0.1)} ${num(at.x - width * 0.22)} ${num(at.y + width * 0.12)} ${pt(stem)} Z`;
  return [
    path('leaf-cap', 'wardrobe', blade, { fill: LEAF.blade, stroke: LEAF.vein, strokeWidth: ctx.line(1.6), strokeLinejoin: 'round' }),
    path('leaf-cap-vein', 'wardrobe', `M${pt(stem)} Q${num(at.x)} ${num(at.y - width * 0.3)} ${num(tip.x - 3)} ${num(tip.y - 0.5)}`, { stroke: LEAF.vein, strokeWidth: ctx.line(1.2), strokeLinecap: 'round' }),
    path('leaf-cap-stem', 'wardrobe', `M${pt(stem)} L${num(stem.x - 4.5)} ${num(stem.y - 3)}`, { stroke: LEAF.vein, strokeWidth: ctx.line(2), strokeLinecap: 'round' }),
  ];
}

/** 4.8 level 8, by species: a tiny lantern, a ribbon of kelp, a star pin. */
function carriedObject(species: SpeciesId, at: Point, ctx: DrawContext): Shape[] {
  if (species === 'cairnlet') {
    return [
      path('lantern-handle', 'wardrobe', `M${num(at.x - 3.5)} ${num(at.y - 5)} Q${num(at.x)} ${num(at.y - 12)} ${num(at.x + 3.5)} ${num(at.y - 5)}`, { stroke: LANTERN.frame, strokeWidth: ctx.line(1.4), strokeLinecap: 'round' }),
      circle('lantern-glow', 'wardrobe', at.x, at.y + 1, 9, { fill: LANTERN.glass, fillOpacity: 0.3 }),
      rect('lantern', 'wardrobe', at.x - 4.5, at.y - 5, 9, 12, 2.5, { fill: LANTERN.glass, stroke: LANTERN.frame, strokeWidth: ctx.line(1.4) }),
      rect('lantern-cap', 'wardrobe', at.x - 5.5, at.y - 6.5, 11, 3, 1.5, { fill: LANTERN.frame }),
    ];
  }
  if (species === 'lullmere') {
    const wave = `M${num(at.x)} ${num(at.y - 13)} Q${num(at.x - 6)} ${num(at.y - 8)} ${num(at.x)} ${num(at.y - 3)} Q${num(at.x + 6)} ${num(at.y + 2)} ${num(at.x)} ${num(at.y + 7)} Q${num(at.x - 5)} ${num(at.y + 11)} ${num(at.x - 1)} ${num(at.y + 15)}`;
    return [
      path('kelp', 'wardrobe', wave, { stroke: KELP.blade, strokeWidth: ctx.line(4.2), strokeLinecap: 'round', strokeLinejoin: 'round' }),
      path('kelp-light', 'wardrobe', wave, { stroke: KELP.light, strokeWidth: ctx.line(1.3), strokeLinecap: 'round', strokeLinejoin: 'round' }),
    ];
  }
  return [path('star-pin', 'wardrobe', fourPointStarPath(at.x, at.y, 5.5, 0.26), { fill: STAR_PIN.star, stroke: STAR_PIN.edge, strokeWidth: ctx.line(1), strokeLinejoin: 'round' })];
}

export interface WardrobeArt {
  /** Appended to the `body` layer. */
  body: Shape[];
  /** Placed in the `signature` layer, before its shapes. */
  signatureUnder: Shape[];
  /** Placed in the `signature` layer, after its shapes. */
  signatureOver: Shape[];
}

/**
 * The worn items as shapes. Scarves and the carried object lie on the body (4.1: the `body` layer holds the
 * wardrobe); a hat has to sit with the ears and the stack, so it goes into `signature`.
 */
export function drawWardrobe(species: SpeciesId, worn: readonly WearableId[], anchors: WardrobeAnchors, ctx: DrawContext): WardrobeArt {
  const art: WardrobeArt = { body: [], signatureUnder: [], signatureOver: [] };
  for (const id of worn) {
    const place = WEARABLE_PLACE[id];
    if (place === 'neck') art.body.push(...scarf(id, anchors.scarf, ctx));
    else if (place === 'hand') art.body.push(...carriedObject(species, anchors.carry, ctx));
    else (anchors.hat.under ? art.signatureUnder : art.signatureOver).push(...(id === 'leaf_cap' ? leafCap(anchors.hat, ctx) : knittedHat(anchors.hat, ctx)));
  }
  return art;
}
