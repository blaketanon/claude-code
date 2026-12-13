// The Haven (spec 4.5): one procedural scene, viewBox 0 0 360 240, drawn behind the pet. It only ever fills in.
//
// Two things live here. `buildHavenView` turns the journey into the `HavenView` a feature hands to the scene
// (R-TRAIL-1, R-TRAIL-2, the display slots of 4.9, wildflowers after 30+ days away). `buildHavenLayout` turns a
// `HavenView` into positions and colours, so the scene component (mobile/src/pet) only draws: where each
// structure, lamp, star and flower goes is decided once, here, deterministically from the seed.
// Pure: no react, react-native or expo import.
import {
  FOUND_OBJECTS, FOUND_OBJECTS_FROM_STAGE, foundObjectId, HAVEN_DISPLAY_SLOTS, LANTERNS, TIME_BUCKET_HOURS, TRAIL_STRUCTURES, UNLOCK_LIST,
  VIGNETTE_SPOT_COUNT, WILDFLOWERS, YEAR_RING_EVERY_DAYS, yearRingId,
} from '@/contracts/constants';
import type { TrailStructureId, VignetteProp } from '@/contracts/constants';
import type { HavenView, Season } from '@/contracts/ports/pet';
import type { BuildHavenView } from '@/contracts/ports/rules';
import type { CountryCode, IsoInstant, SpeciesId, TimeBucket } from '@/contracts/types';

import type { Point } from './geometry';
import { between, rngFor, SEED_SALT, toUint32 } from './prng';

// ---------------------------------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------------------------------

/** R-T6 on the local clock: morning 05:00-10:59, afternoon 11:00-16:59, evening 17:00-20:59, night 21:00-04:59. */
export function timeBucketAt(now: IsoInstant, tzOffsetMin: number): TimeBucket {
  const hour = new Date(Date.parse(now) + tzOffsetMin * 60_000).getUTCHours();
  for (const bucket of ['morning', 'afternoon', 'evening'] as const) {
    const [first, last] = TIME_BUCKET_HOURS[bucket];
    if (hour >= first && hour <= last) return bucket;
  }
  return 'night';
}

/** Countries of the southern hemisphere among the launch regions (4.5: "AU is southern"). */
export const SOUTHERN_COUNTRIES: readonly CountryCode[] = ['AU'];
const NORTHERN_SEASONS: readonly Season[] = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'];

/** Season by local month and hemisphere: spring is March to May in the north and September to November in the south. */
export function seasonAt(now: IsoInstant, tzOffsetMin: number, country: CountryCode): Season {
  const month = new Date(Date.parse(now) + tzOffsetMin * 60_000).getUTCMonth();
  return NORTHERN_SEASONS[SOUTHERN_COUNTRIES.includes(country) ? (month + 6) % 12 : month];
}

/** R-TRAIL-2: with n = showUpDays mod 365, floor(n / 28) moon-lamps, floor((n mod 28) / 7) week-lamps, n mod 7 lanterns. */
export function lanternCounts(showUpDays: number): HavenView['lanterns'] {
  const days = Math.max(0, Math.trunc(Number.isFinite(showUpDays) ? showUpDays : 0));
  const n = days % LANTERNS.yearDays;
  return {
    moonLamps: Math.min(LANTERNS.maxMoonLamps, Math.floor(n / LANTERNS.daysPerMoonLamp)),
    weekLamps: Math.min(LANTERNS.maxWeekLamps, Math.floor((n % LANTERNS.daysPerMoonLamp) / LANTERNS.perWeekLamp)),
    lanterns: Math.min(LANTERNS.maxLanterns, n % LANTERNS.perWeekLamp),
  };
}

const YEAR_RING_PATTERN = /^year_ring:(\d{1,4})$/;

/** The number of a year-ring id, or null. */
export function yearRingNumber(id: string): number | null {
  const match = YEAR_RING_PATTERN.exec(id);
  if (match === null) return null;
  const n = Number(match[1]);
  return n >= 1 ? n : null;
}

/** R-TRAIL-1: the structures owed by a number of show-up days, in the order they arrive, with one ring per full year. */
export function structuresFor(showUpDays: number): string[] {
  const days = Math.max(0, Math.trunc(Number.isFinite(showUpDays) ? showUpDays : 0));
  const out: string[] = TRAIL_STRUCTURES.filter((structure) => structure.showUpDays <= days).map((structure) => structure.id);
  const rings = Math.floor(days / YEAR_RING_EVERY_DAYS);
  for (let n = 1; n <= rings; n += 1) out.push(yearRingId(n));
  return out;
}

/**
 * The scene's structures: everything the journey lists, joined with everything its show-up days owe
 * (R-TRAIL-1), in arrival order. Nothing passed in is ever dropped, so the scene can only fill in (4.5);
 * an id this version does not know is kept at the end for a later version to draw.
 */
export function mergeStructures(listed: readonly string[], showUpDays: number): string[] {
  const have = new Set<string>([...listed, ...structuresFor(showUpDays)]);
  const out: string[] = TRAIL_STRUCTURES.filter((structure) => have.has(structure.id)).map((structure) => structure.id);
  const rings = [...have].map(yearRingNumber).filter((n): n is number => n !== null).sort((a, b) => a - b);
  for (const n of rings) out.push(yearRingId(n));
  const known = new Set(out);
  for (const id of listed) {
    if (!known.has(id) && yearRingNumber(id) === null) {
      known.add(id);
      out.push(id);
    }
  }
  return out;
}

export type DisplayItem = { kind: 'found'; position: number; name: string } | { kind: 'decor'; id: string; name: string };

/**
 * What a display-slot id stands for (4.9): one of the 24 found objects, which turn up from stage 3 (4.3), or
 * a decor piece whose Bond level has been reached (4.8: wind chime at 6, reading rug at 9). Anything else is null.
 */
export function displayItem(id: string | null, journey: { stage: number; bondLevel: number }): DisplayItem | null {
  if (id === null) return null;
  const found = /^found:(\d{1,2})$/.exec(id);
  if (found !== null) {
    const position = Number(found[1]);
    if (position < 1 || position > FOUND_OBJECTS.length || foundObjectId(position) !== id || journey.stage < FOUND_OBJECTS_FROM_STAGE) return null;
    return { kind: 'found', position, name: FOUND_OBJECTS[position - 1] };
  }
  const decor = UNLOCK_LIST.find((item) => item.kind === 'decor' && item.id === id);
  if (decor === undefined) return null;
  if ('bondLevel' in decor.condition && journey.bondLevel < decor.condition.bondLevel) return null;
  return { kind: 'decor', id: decor.id, name: decor.name };
}

/** The three display slots with anything that cannot be shown emptied, and nothing shown twice. */
export function displaySlots(display: readonly [string | null, string | null, string | null], journey: { stage: number; bondLevel: number }): HavenView['display'] {
  const seen = new Set<string>();
  const slot = (id: string | null): string | null => {
    if (id === null || seen.has(id) || displayItem(id, journey) === null) return null;
    seen.add(id);
    return id;
  };
  return [slot(display[0]), slot(display[1]), slot(display[2])];
}

export const buildHavenView: BuildHavenView = ({ pet, journey, now, tzOffsetMin, country, daysAway, wayBackLanterns, newDot, vignette, theme, reducedMotion }) => ({
  species: pet.species,
  timeBucket: timeBucketAt(now, tzOffsetMin),
  season: seasonAt(now, tzOffsetMin, country),
  structures: mergeStructures(journey.trailStructures, journey.showUpDays),
  lanterns: lanternCounts(journey.showUpDays),
  display: displaySlots(pet.display, journey),
  // After 30+ days away the ground has gained wildflowers. Nothing ever looks neglected.
  wildflowers: daysAway !== null && daysAway >= WILDFLOWERS.afterDaysAway,
  wayBackLanterns: Math.max(0, Math.trunc(Number.isFinite(wayBackLanterns) ? wayBackLanterns : 0)),
  newDot,
  vignette,
  bondLevel: journey.bondLevel,
  seed: toUint32(pet.seed),
  theme,
  reducedMotion,
});

// ---------------------------------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------------------------------

/** 4.5: viewBox 0 0 360 240, the ground curve, and the fixed colours of the scene. */
export const HAVEN = {
  viewBox: { width: 360, height: 240 },
  /** Ground: `M0 200 Q180 170 360 200 L360 240 L0 240 Z`. */
  groundPath: 'M0 200 Q180 170 360 200 L360 240 L0 240 Z',
  /** Theme by species: Mossy Ledge, Tide Shelf, Lantern Loft. */
  ground: { cairnlet: '#C9CFB8', lullmere: '#D9E6E0', duskloaf: '#D8D2E6' } as Record<SpeciesId, string>,
  /** Sky gradient by local time bucket, top to bottom. */
  sky: {
    morning: ['#FCE8C8', '#FBF6EE'],
    afternoon: ['#DCEFF5', '#FBF6EE'],
    evening: ['#F6C9A8', '#E9D5E6'],
    night: ['#1E2233', '#2E3560'],
  } as Record<TimeBucket, readonly [string, string]>,
  /** Foliage tint by season. */
  foliage: { spring: '#8DB86B', summer: '#4E7A3C', autumn: '#D9A441', winter: '#A9BFC9' } as Record<Season, string>,
  lanternGlow: '#FFE08A',
  /** The night sky carries 12 seeded star dots; a year ring is a constellation of 5 stars. */
  nightStars: 12,
  yearRingStars: 5,
  /**
   * The five spots a vignette can put the pet on (`Vignette.spot`), as the point its ground centre stands on.
   * 0 is the default spot. Each has a place beside it for the vignette's prop. The contracts give every Haven
   * coordinate to this module (VIGNETTE_SPOT_COUNT, ports/pet.ts): the scene reads `buildHavenLayout(view)`
   * and never places anything itself, so a vignette row and the scene cannot disagree.
   */
  spots: [
    { x: 180, y: 190, prop: { x: 214, y: 192 } },
    { x: 92, y: 196, prop: { x: 122, y: 198 } },
    { x: 262, y: 195, prop: { x: 232, y: 197 } },
    { x: 136, y: 192, prop: { x: 106, y: 195 } },
    { x: 224, y: 191, prop: { x: 254, y: 194 } },
  ] as readonly { x: number; y: number; prop: Point }[],
  /** The lantern string hangs between these two points and sags by `sag` at its middle. */
  string: { from: { x: 60, y: 136 }, to: { x: 304, y: 128 }, sag: 22 },
  /** The Way Back lanterns hang in a short row beside the door lantern (5.5 beat 2), at most this many drawn. */
  wayBack: { first: { x: 66, y: 150 }, stepX: 9, maxDrawn: 6 },
  /** Where the "something new in the Haven" dot sits (R-SL-5). */
  newDot: { x: 338, y: 22 },
} as const;

/** The y of the ground's top edge at x (the quadratic of `HAVEN.groundPath`). */
export function groundY(x: number): number {
  const t = Math.max(0, Math.min(1, x / HAVEN.viewBox.width));
  return (1 - t) * (1 - t) * 200 + 2 * (1 - t) * t * 170 + t * t * 200;
}

export interface HavenLamp {
  kind: 'moon_lamp' | 'week_lamp' | 'lantern';
  x: number;
  y: number;
}

export interface HavenLayout {
  viewBox: { width: number; height: number };
  sky: { from: string; to: string };
  ground: { path: string; colour: string };
  foliage: string;
  /** Night only: 12 seeded star dots. */
  stars: { x: number; y: number; r: number }[];
  /** Trail structures present, each at its slot centre (4.5 table), in arrival order. */
  structures: { id: TrailStructureId; name: string; x: number; y: number }[];
  /** One constellation of five stars per year ring; the user names it (`yearRingId(n)`). */
  yearRings: { id: string; n: number; stars: Point[] }[];
  /** Structure ids this version has no drawing for (kept, never dropped). */
  unknownStructures: string[];
  /** The lantern string's two ends and its lamps, oldest (moon-lamps) first. */
  string: { from: Point; to: Point; sag: number; lamps: HavenLamp[] };
  wayBackLanterns: Point[];
  /** The three display slots at (140,150), (200,146), (232,152). */
  display: { x: number; y: number; id: string; item: DisplayItem }[];
  /** After 30+ days away: 9 seeded wildflower dots on the ground. */
  wildflowers: { x: number; y: number; r: number }[];
  /** Where the pet stands: its ground centre (pivot 100,170 of its own viewBox) goes here. */
  pet: { x: number; y: number; spot: number };
  /** The vignette's prop beside the pet, or null. */
  prop: { kind: VignetteProp; x: number; y: number } | null;
  newDot: Point | null;
}

function stringPoint(t: number): Point {
  const { from, to, sag } = HAVEN.string;
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t + sag * 4 * t * (1 - t) };
}

/** Positions for everything in the scene. Deterministic: the same view always gives the same layout. */
export function buildHavenLayout(view: HavenView): HavenLayout {
  const seed = toUint32(view.seed);
  const [skyFrom, skyTo] = HAVEN.sky[view.timeBucket];

  const stars: HavenLayout['stars'] = [];
  if (view.timeBucket === 'night') {
    const rng = rngFor(seed, SEED_SALT.nightStars);
    for (let i = 0; i < HAVEN.nightStars; i += 1) {
      stars.push({ x: Math.round(between(rng, 10, 350)), y: Math.round(between(rng, 8, 118)), r: Math.round(between(rng, 0.8, 1.7) * 10) / 10 });
    }
  }

  const structures: HavenLayout['structures'] = [];
  const yearRings: HavenLayout['yearRings'] = [];
  const unknownStructures: string[] = [];
  for (const id of view.structures) {
    const structure = TRAIL_STRUCTURES.find((candidate) => candidate.id === id);
    const ring = yearRingNumber(id);
    if (structure !== undefined) {
      structures.push({ id: structure.id, name: structure.name, x: structure.slot.x, y: structure.slot.y });
    } else if (ring !== null) {
      // Each ring has its own patch of sky, so a tenth year is as legible as the first.
      const rng = rngFor(seed, (SEED_SALT.yearRing + ring * 7919) >>> 0);
      const column = (ring - 1) % 6;
      const row = Math.floor((ring - 1) / 6) % 2;
      const centre = { x: 40 + column * 56, y: 26 + row * 30 };
      const ringStars: Point[] = [];
      for (let i = 0; i < HAVEN.yearRingStars; i += 1) {
        const angle = (i / HAVEN.yearRingStars) * Math.PI * 2 + between(rng, -0.4, 0.4);
        const reach = between(rng, 7, 15);
        ringStars.push({ x: Math.round((centre.x + Math.cos(angle) * reach) * 10) / 10, y: Math.round((centre.y + Math.sin(angle) * reach * 0.7) * 10) / 10 });
      }
      yearRings.push({ id, n: ring, stars: ringStars });
    } else {
      unknownStructures.push(id);
    }
  }

  const kinds: HavenLamp['kind'][] = [
    ...Array.from({ length: view.lanterns.moonLamps }, () => 'moon_lamp' as const),
    ...Array.from({ length: view.lanterns.weekLamps }, () => 'week_lamp' as const),
    ...Array.from({ length: view.lanterns.lanterns }, () => 'lantern' as const),
  ];
  // The string has room for the fullest day (13 + 3 + 6); lamps keep their place as the string fills.
  const places = LANTERNS.maxMoonLamps + LANTERNS.maxWeekLamps + LANTERNS.maxLanterns;
  const lamps: HavenLamp[] = kinds.map((kind, index) => {
    const at = stringPoint((index + 1) / (places + 1));
    return { kind, x: Math.round(at.x * 10) / 10, y: Math.round(at.y * 10) / 10 };
  });

  const wayBackLanterns: Point[] = [];
  for (let i = 0; i < Math.min(view.wayBackLanterns, HAVEN.wayBack.maxDrawn); i += 1) {
    wayBackLanterns.push({ x: HAVEN.wayBack.first.x + i * HAVEN.wayBack.stepX, y: HAVEN.wayBack.first.y + (i % 2) * 3 });
  }

  const display: HavenLayout['display'] = [];
  view.display.forEach((id, index) => {
    // The view was already filtered by `displaySlots`; the stage and level gates were applied there.
    const item = displayItem(id, { stage: 5, bondLevel: Math.max(view.bondLevel, 0) });
    if (id !== null && item !== null) display.push({ x: HAVEN_DISPLAY_SLOTS[index].x, y: HAVEN_DISPLAY_SLOTS[index].y, id, item });
  });

  const wildflowers: HavenLayout['wildflowers'] = [];
  if (view.wildflowers) {
    const rng = rngFor(seed, SEED_SALT.wildflowers);
    for (let i = 0; i < WILDFLOWERS.count; i += 1) {
      const x = Math.round(between(rng, 14, 346));
      wildflowers.push({ x, y: Math.round(groundY(x) + between(rng, 8, 30)), r: Math.round(between(rng, 1.6, 2.6) * 10) / 10 });
    }
  }

  const spotIndex = view.vignette !== null && view.vignette.spot >= 0 && view.vignette.spot < VIGNETTE_SPOT_COUNT ? view.vignette.spot : 0;
  const spot = HAVEN.spots[spotIndex];
  return {
    viewBox: { ...HAVEN.viewBox },
    sky: { from: skyFrom, to: skyTo },
    ground: { path: HAVEN.groundPath, colour: HAVEN.ground[view.species] },
    foliage: HAVEN.foliage[view.season],
    stars,
    structures,
    yearRings,
    unknownStructures,
    string: { from: HAVEN.string.from, to: HAVEN.string.to, sag: HAVEN.string.sag, lamps },
    wayBackLanterns,
    display,
    wildflowers,
    pet: { x: spot.x, y: spot.y, spot: spotIndex },
    prop: view.vignette !== null && view.vignette.prop !== null ? { kind: view.vignette.prop, x: spot.prop.x, y: spot.prop.y } : null,
    newDot: view.newDot ? { ...HAVEN.newDot } : null,
  };
}
