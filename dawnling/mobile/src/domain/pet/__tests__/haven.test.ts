// The Haven (spec 4.5): `buildHavenView` and the layout the scene draws from. Trail structures only ever
// fill in (R-TRAIL-1), lanterns aggregate (R-TRAIL-2), display slots (4.9), wildflowers, sky and season.
import * as fc from 'fast-check';

import {
  FOUND_OBJECTS, foundObjectId, HAVEN_DISPLAY_SLOTS, LANTERNS, SPECIES_ORDER, TRAIL_STRUCTURES, TRAIL_THRESHOLDS, VIGNETTE_SPOT_COUNT, yearRingId,
} from '@/contracts/constants';
import { createFakePetRules } from '@/contracts/ports/fakes';
import type { Vignette } from '@/contracts/ports/pet';
import type { BuildHavenViewInput } from '@/contracts/ports/rules';
import { asIsoInstant } from '@/contracts/schemas/primitives';
import { FIXTURE_PET, GREEN_NEW_USER, PAUSED, T0, journeyState } from '@/contracts/testing/fixtures';
import type { CountryCode, JourneyState } from '@/contracts/types';

import {
  buildHavenLayout, displayItem, displaySlots, groundY, HAVEN, lanternCounts, mergeStructures, seasonAt, structuresFor, timeBucketAt, yearRingNumber,
} from '../haven';
import { petRules } from '../index';

function havenInput(changes: Partial<BuildHavenViewInput> = {}): BuildHavenViewInput {
  return {
    pet: FIXTURE_PET, journey: GREEN_NEW_USER, now: T0, tzOffsetMin: 0, country: 'GB', daysAway: null, wayBackLanterns: 0, newDot: false, vignette: null,
    theme: 'light', reducedMotion: false, ...changes,
  };
}
const withDays = (showUpDays: number, changes: Partial<JourneyState> = {}): JourneyState => journeyState(GREEN_NEW_USER, { showUpDays, trailStructures: [], ...changes });
const VIGNETTE: Vignette = { id: 'cairnlet.sweeping', pose: 'content', spot: 2, prop: 'broom', caption: 'Sweeping the ledge.' };

describe('buildHavenView (4.5)', () => {
  it('R-TRAIL-1: structures are the thresholds 1, 3, 7, 14, 21, 30, 45, 60, 90, 120, 150, 180, 240, 300 at or below showUpDays, then a year ring per 365', () => {
    expect(TRAIL_STRUCTURES.map((structure) => structure.showUpDays)).toEqual(TRAIL_THRESHOLDS.slice(0, 14));
    expect(structuresFor(0)).toEqual([]);
    expect(structuresFor(1)).toEqual(['door_lantern']);
    expect(structuresFor(2)).toEqual(['door_lantern']);
    expect(structuresFor(21)).toEqual(['door_lantern', 'sprouting_planter', 'sunrise_window', 'hammock_corner', 'stepping_stones']);
    expect(structuresFor(300)).toEqual(TRAIL_STRUCTURES.map((structure) => structure.id));
    expect(structuresFor(364)).toHaveLength(14);
    expect(structuresFor(365)).toEqual([...TRAIL_STRUCTURES.map((structure) => structure.id), 'year_ring:1']);
    expect(structuresFor(730)).toEqual([...TRAIL_STRUCTURES.map((structure) => structure.id), yearRingId(1), yearRingId(2)]);
    for (const structure of TRAIL_STRUCTURES) {
      expect(structuresFor(structure.showUpDays)).toContain(structure.id);
      expect(structuresFor(structure.showUpDays - 1)).not.toContain(structure.id);
    }
  });

  it('R-TRAIL-1 / 4.5 "it only ever fills in": more show-up days never remove a structure', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1500 }), fc.integer({ min: 0, max: 800 }), (days, more) => {
        const before = petRules.buildHavenView(havenInput({ journey: withDays(days) })).structures;
        const after = petRules.buildHavenView(havenInput({ journey: withDays(days + more) })).structures;
        for (const id of before) expect(after).toContain(id);
        expect(after.length).toBeGreaterThanOrEqual(before.length);
        // No structure appears twice, and the order is the order of arrival.
        expect(new Set(after).size).toBe(after.length);
        expect(after).toEqual(structuresFor(days + more));
      }),
      { numRuns: 300 }
    );
  });

  it('4.5 "it only ever fills in": nothing the journey lists is ever dropped, even an id this version cannot draw', () => {
    const listed = ['hammock_corner', 'door_lantern', 'year_ring:2', 'crystal_fountain', 'door_lantern'];
    const view = petRules.buildHavenView(havenInput({ journey: withDays(3, { trailStructures: listed }) }));
    for (const id of listed) expect(view.structures).toContain(id);
    expect(view.structures).toEqual(['door_lantern', 'sprouting_planter', 'hammock_corner', 'year_ring:2', 'crystal_fountain']);
    fc.assert(
      fc.property(
        fc.subarray([...TRAIL_STRUCTURES.map((structure) => structure.id), 'year_ring:1', 'year_ring:3', 'later_thing']), fc.integer({ min: 0, max: 900 }),
        (some, days) => {
          const merged = mergeStructures(some, days);
          for (const id of some) expect(merged).toContain(id);
          for (const id of structuresFor(days)) expect(merged).toContain(id);
          expect(new Set(merged).size).toBe(merged.length);
        }
      ),
      { numRuns: 200 }
    );
    expect(yearRingNumber('year_ring:12')).toBe(12);
    expect(yearRingNumber('year_ring:0')).toBeNull();
    expect(yearRingNumber('door_lantern')).toBeNull();
  });

  it('R-TRAIL-2: with n = showUpDays mod 365, floor(n/28) moon-lamps, floor((n mod 28)/7) week-lamps and n mod 7 lanterns', () => {
    expect(lanternCounts(0)).toEqual({ moonLamps: 0, weekLamps: 0, lanterns: 0 });
    expect(lanternCounts(1)).toEqual({ moonLamps: 0, weekLamps: 0, lanterns: 1 });
    expect(lanternCounts(6)).toEqual({ moonLamps: 0, weekLamps: 0, lanterns: 6 });
    expect(lanternCounts(7)).toEqual({ moonLamps: 0, weekLamps: 1, lanterns: 0 });
    expect(lanternCounts(27)).toEqual({ moonLamps: 0, weekLamps: 3, lanterns: 6 });
    expect(lanternCounts(28)).toEqual({ moonLamps: 1, weekLamps: 0, lanterns: 0 });
    expect(lanternCounts(300)).toEqual({ moonLamps: 10, weekLamps: 2, lanterns: 6 });
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 5000 }), (days) => {
        const n = days % 365;
        const counts = lanternCounts(days);
        expect(counts).toEqual({ moonLamps: Math.floor(n / 28), weekLamps: Math.floor((n % 28) / 7), lanterns: n % 7 });
        // At most 6 lanterns + 3 week-lamps + 13 moon-lamps are ever drawn, and together they stand for n days.
        expect(counts.lanterns).toBeLessThanOrEqual(LANTERNS.maxLanterns);
        expect(counts.weekLamps).toBeLessThanOrEqual(LANTERNS.maxWeekLamps);
        expect(counts.moonLamps).toBeLessThanOrEqual(LANTERNS.maxMoonLamps);
        expect(counts.moonLamps * 28 + counts.weekLamps * 7 + counts.lanterns).toBe(n);
      }),
      { numRuns: 500 }
    );
  });

  it('R-TRAIL-2: day 364 shows 13 moon-lamps and day 365 shows the new ring with an empty string; there is no day with neither', () => {
    const day364 = petRules.buildHavenView(havenInput({ journey: withDays(364) }));
    expect(day364.lanterns).toEqual({ moonLamps: 13, weekLamps: 0, lanterns: 0 });
    expect(day364.structures).not.toContain('year_ring:1');
    const day365 = petRules.buildHavenView(havenInput({ journey: withDays(365) }));
    expect(day365.lanterns).toEqual({ moonLamps: 0, weekLamps: 0, lanterns: 0 });
    expect(day365.structures).toContain('year_ring:1');
    for (let days = 1; days <= 1100; days += 1) {
      const view = petRules.buildHavenView(havenInput({ journey: withDays(days) }));
      const lamps = view.lanterns.moonLamps + view.lanterns.weekLamps + view.lanterns.lanterns;
      const ringToday = days % 365 === 0 && view.structures.includes(yearRingId(days / 365));
      expect(lamps > 0 || ringToday).toBe(true);
    }
  });

  it('4.9 display slots: found objects (from stage 3) and unlocked decor stay; anything else is emptied; nothing shows twice', () => {
    const finder = { stage: 3, bondLevel: 1 };
    expect(displaySlots(['found:1', null, 'found:24'], finder)).toEqual(['found:1', null, 'found:24']);
    expect(displaySlots(['found:1', 'found:1', 'found:2'], finder)).toEqual(['found:1', null, 'found:2']);
    expect(displaySlots(['found:0', 'found:25', 'found:01'], finder)).toEqual([null, null, null]);
    expect(displaySlots(['found:3', null, null], { stage: 2, bondLevel: 10 })).toEqual([null, null, null]);
    // Decor by Bond level: wind chime at 6, reading rug at 9.
    expect(displaySlots(['decor_wind_chime', 'decor_reading_rug', 'scarf_teal'], { stage: 1, bondLevel: 5 })).toEqual([null, null, null]);
    expect(displaySlots(['decor_wind_chime', 'decor_reading_rug', 'scarf_teal'], { stage: 1, bondLevel: 6 })).toEqual(['decor_wind_chime', null, null]);
    expect(displaySlots(['decor_wind_chime', 'decor_reading_rug', 'scarf_teal'], { stage: 1, bondLevel: 9 })).toEqual(['decor_wind_chime', 'decor_reading_rug', null]);
    expect(displayItem(foundObjectId(4), finder)).toEqual({ kind: 'found', position: 4, name: FOUND_OBJECTS[3] });
    expect(displayItem('decor_wind_chime', { stage: 1, bondLevel: 6 })).toEqual({ kind: 'decor', id: 'decor_wind_chime', name: 'Wind chime' });
    const view = petRules.buildHavenView(
      havenInput({ pet: { ...FIXTURE_PET, display: ['found:2', 'decor_reading_rug', 'found:2'] }, journey: journeyState(GREEN_NEW_USER, { stage: 4, bondLevel: 9 }) })
    );
    expect(view.display).toEqual(['found:2', 'decor_reading_rug', null]);
    expect(view.bondLevel).toBe(9);
  });

  it('4.5 wildflowers: after 30+ days away the ground has gained wildflowers; never before, never on a first open', () => {
    expect(petRules.buildHavenView(havenInput({ daysAway: null })).wildflowers).toBe(false);
    expect(petRules.buildHavenView(havenInput({ daysAway: 0 })).wildflowers).toBe(false);
    expect(petRules.buildHavenView(havenInput({ daysAway: 29 })).wildflowers).toBe(false);
    expect(petRules.buildHavenView(havenInput({ daysAway: 30 })).wildflowers).toBe(true);
    expect(petRules.buildHavenView(havenInput({ daysAway: 400 })).wildflowers).toBe(true);
  });

  it('R-T6 / 4.5 sky: the time bucket is read on the local clock (morning 05-10:59, afternoon 11-16:59, evening 17-20:59, night 21-04:59)', () => {
    const at = (time: string): ReturnType<typeof asIsoInstant> => asIsoInstant(`2027-03-06T${time}:00.000Z`);
    expect(timeBucketAt(at('04:59'), 0)).toBe('night');
    expect(timeBucketAt(at('05:00'), 0)).toBe('morning');
    expect(timeBucketAt(at('10:59'), 0)).toBe('morning');
    expect(timeBucketAt(at('11:00'), 0)).toBe('afternoon');
    expect(timeBucketAt(at('16:59'), 0)).toBe('afternoon');
    expect(timeBucketAt(at('17:00'), 0)).toBe('evening');
    expect(timeBucketAt(at('20:59'), 0)).toBe('evening');
    expect(timeBucketAt(at('21:00'), 0)).toBe('night');
    expect(timeBucketAt(at('00:00'), 0)).toBe('night');
    // The same instant in other zones: 20:00 UTC is 15:00 in New York (-300) and 07:00 next day in Sydney (+660).
    expect(timeBucketAt(T0, 0)).toBe('evening');
    expect(timeBucketAt(T0, -300)).toBe('afternoon');
    expect(timeBucketAt(T0, 660)).toBe('morning');
    expect(petRules.buildHavenView(havenInput({ now: T0, tzOffsetMin: 660 })).timeBucket).toBe('morning');
  });

  it('4.5 season: by local month and hemisphere; AU is southern', () => {
    const month = (m: number): ReturnType<typeof asIsoInstant> => asIsoInstant(`2027-${String(m).padStart(2, '0')}-15T12:00:00.000Z`);
    const north = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => seasonAt(month(m), 0, 'GB'));
    expect(north).toEqual(['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter']);
    const south = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => seasonAt(month(m), 600, 'AU'));
    expect(south).toEqual(['summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter', 'winter', 'winter', 'spring', 'spring', 'spring', 'summer']);
    for (const country of ['US', 'GB', 'CA', 'ZZ'] as CountryCode[]) expect(seasonAt(month(7), 0, country)).toBe('summer');
    // The month is the local one: 31 May 23:30 UTC is already June in Sydney.
    expect(seasonAt(asIsoInstant('2027-05-31T23:30:00.000Z'), 0, 'GB')).toBe('spring');
    expect(seasonAt(asIsoInstant('2027-05-31T23:30:00.000Z'), 600, 'AU')).toBe('winter');
    expect(petRules.buildHavenView(havenInput({ country: 'AU' })).season).toBe('autumn');
    expect(petRules.buildHavenView(havenInput({ country: 'GB' })).season).toBe('spring');
  });

  it('copies the species, seed, theme, reducedMotion, the Way Back lanterns, the new dot, the vignette and the Bond level through', () => {
    const view = petRules.buildHavenView(
      havenInput({ pet: { species: 'duskloaf', seed: 77, display: [null, null, null] }, wayBackLanterns: 2, newDot: true, vignette: VIGNETTE, theme: 'dark', reducedMotion: true, journey: PAUSED })
    );
    expect(view).toMatchObject({ species: 'duskloaf', seed: 77, theme: 'dark', reducedMotion: true, wayBackLanterns: 2, newDot: true, vignette: VIGNETTE, bondLevel: PAUSED.bondLevel });
    expect(petRules.buildHavenView(havenInput({ wayBackLanterns: -1 })).wayBackLanterns).toBe(0);
  });

  it('agrees with the contract fake on lanterns, wildflowers, display and the data passed through', () => {
    const fake = createFakePetRules();
    for (const showUpDays of [0, 1, 6, 7, 27, 28, 100, 364, 365, 400, 731]) {
      for (const daysAway of [null, 3, 30, 45]) {
        const input = havenInput({ journey: withDays(showUpDays, { trailStructures: structuresFor(showUpDays) }), daysAway, wayBackLanterns: 1, newDot: true, vignette: VIGNETTE });
        const real = petRules.buildHavenView(input);
        const pretend = fake.buildHavenView(input);
        for (const key of ['species', 'structures', 'lanterns', 'display', 'wildflowers', 'wayBackLanterns', 'newDot', 'vignette', 'bondLevel', 'seed', 'theme', 'reducedMotion'] as const) {
          expect(real[key]).toEqual(pretend[key]);
        }
      }
    }
  });
});

describe('buildHavenLayout', () => {
  const layoutFor = (changes: Partial<BuildHavenViewInput> = {}): ReturnType<typeof buildHavenLayout> => buildHavenLayout(petRules.buildHavenView(havenInput(changes)));

  it('4.5 scene constants: viewBox 360 x 240, the ground path, ground by species, sky by bucket, foliage by season', () => {
    expect(HAVEN.viewBox).toEqual({ width: 360, height: 240 });
    expect(HAVEN.groundPath).toBe('M0 200 Q180 170 360 200 L360 240 L0 240 Z');
    expect(HAVEN.ground).toEqual({ cairnlet: '#C9CFB8', lullmere: '#D9E6E0', duskloaf: '#D8D2E6' });
    expect(HAVEN.sky).toEqual({ morning: ['#FCE8C8', '#FBF6EE'], afternoon: ['#DCEFF5', '#FBF6EE'], evening: ['#F6C9A8', '#E9D5E6'], night: ['#1E2233', '#2E3560'] });
    expect(HAVEN.foliage).toEqual({ spring: '#8DB86B', summer: '#4E7A3C', autumn: '#D9A441', winter: '#A9BFC9' });
    expect(groundY(0)).toBe(200);
    expect(groundY(180)).toBe(185);
    expect(groundY(360)).toBe(200);
    for (const species of SPECIES_ORDER) {
      const layout = layoutFor({ pet: { ...FIXTURE_PET, species } });
      expect(layout.ground).toEqual({ path: HAVEN.groundPath, colour: HAVEN.ground[species] });
      expect(layout.sky).toEqual({ from: '#F6C9A8', to: '#E9D5E6' });
      expect(layout.foliage).toBe('#8DB86B');
    }
  });

  it('4.5 night: 12 seeded star dots, only at night, the same every time for one seed', () => {
    const night = asIsoInstant('2027-03-06T23:00:00.000Z');
    expect(layoutFor().stars).toEqual([]);
    const stars = layoutFor({ now: night }).stars;
    expect(stars).toHaveLength(12);
    expect(layoutFor({ now: night }).stars).toEqual(stars);
    expect(layoutFor({ now: night, pet: { ...FIXTURE_PET, seed: 5 } }).stars).not.toEqual(stars);
    for (const star of stars) expect(star.y).toBeLessThan(groundY(star.x) - 40);
  });

  it('4.5 structures stand on their slot centres; year rings are constellations of 5 stars; unknown ids are kept aside', () => {
    const layout = layoutFor({ journey: withDays(800, { trailStructures: ['later_thing'] }) });
    expect(layout.structures.map((structure) => structure.id)).toEqual(TRAIL_STRUCTURES.map((structure) => structure.id));
    for (const placed of layout.structures) {
      const structure = TRAIL_STRUCTURES.find((candidate) => candidate.id === placed.id);
      expect({ x: placed.x, y: placed.y }).toEqual(structure?.slot);
    }
    expect(layout.yearRings.map((ring) => ring.id)).toEqual(['year_ring:1', 'year_ring:2']);
    for (const ring of layout.yearRings) {
      expect(ring.stars).toHaveLength(5);
      for (const star of ring.stars) {
        expect(star.x).toBeGreaterThan(0);
        expect(star.x).toBeLessThan(360);
        expect(star.y).toBeGreaterThan(0);
        expect(star.y).toBeLessThan(110);
      }
    }
    expect(layout.yearRings[0].stars).not.toEqual(layout.yearRings[1].stars);
    expect(layout.unknownStructures).toEqual(['later_thing']);
  });

  it('R-TRAIL-2 layout: one lamp per count on the string, oldest first, never more than 22, all inside the scene', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1200 }), fc.integer({ min: 0, max: 0xffffffff }), (days, seed) => {
        const view = petRules.buildHavenView(havenInput({ journey: withDays(days), pet: { ...FIXTURE_PET, seed }, daysAway: 40 }));
        const layout = buildHavenLayout(view);
        const kinds = layout.string.lamps.map((lamp) => lamp.kind);
        expect(kinds.filter((kind) => kind === 'moon_lamp')).toHaveLength(view.lanterns.moonLamps);
        expect(kinds.filter((kind) => kind === 'week_lamp')).toHaveLength(view.lanterns.weekLamps);
        expect(kinds.filter((kind) => kind === 'lantern')).toHaveLength(view.lanterns.lanterns);
        expect(kinds).toEqual([...kinds].sort((a, b) => ['moon_lamp', 'week_lamp', 'lantern'].indexOf(a) - ['moon_lamp', 'week_lamp', 'lantern'].indexOf(b)));
        expect(kinds.length).toBeLessThanOrEqual(22);
        for (const lamp of layout.string.lamps) {
          expect(lamp.x).toBeGreaterThan(HAVEN.string.from.x);
          expect(lamp.x).toBeLessThan(HAVEN.string.to.x);
          expect(lamp.y).toBeLessThan(groundY(lamp.x));
        }
        // 4.5: nine seeded wildflower dots, on the ground.
        expect(layout.wildflowers).toHaveLength(9);
        for (const flower of layout.wildflowers) {
          expect(flower.y).toBeGreaterThan(groundY(flower.x));
          expect(flower.y).toBeLessThan(240);
        }
        expect(buildHavenLayout(view)).toEqual(layout);
      }),
      { numRuns: 200 }
    );
    expect(layoutFor({ daysAway: 10 }).wildflowers).toEqual([]);
  });

  it('4.9 display slots sit at (140,150), (200,146), (232,152)', () => {
    const layout = layoutFor({ pet: { ...FIXTURE_PET, display: ['found:1', 'decor_wind_chime', 'found:9'] }, journey: journeyState(GREEN_NEW_USER, { stage: 3, bondLevel: 6 }) });
    expect(layout.display.map((slot) => ({ x: slot.x, y: slot.y, id: slot.id }))).toEqual([
      { ...HAVEN_DISPLAY_SLOTS[0], id: 'found:1' }, { ...HAVEN_DISPLAY_SLOTS[1], id: 'decor_wind_chime' }, { ...HAVEN_DISPLAY_SLOTS[2], id: 'found:9' },
    ]);
    expect(layout.display[0].item).toEqual({ kind: 'found', position: 1, name: 'smooth grey stone' });
  });

  it('4.10 spots: five spots on the ground; a vignette moves the pet to its spot and puts its prop beside it', () => {
    expect(HAVEN.spots).toHaveLength(VIGNETTE_SPOT_COUNT);
    for (const spot of HAVEN.spots) {
      expect(spot.y).toBeGreaterThanOrEqual(groundY(spot.x));
      expect(spot.y).toBeLessThan(230);
    }
    expect(layoutFor().pet).toEqual({ x: HAVEN.spots[0].x, y: HAVEN.spots[0].y, spot: 0 });
    expect(layoutFor().prop).toBeNull();
    const withVignette = layoutFor({ vignette: VIGNETTE });
    expect(withVignette.pet).toEqual({ x: HAVEN.spots[2].x, y: HAVEN.spots[2].y, spot: 2 });
    expect(withVignette.prop).toEqual({ kind: 'broom', ...HAVEN.spots[2].prop });
    expect(layoutFor({ vignette: { ...VIGNETTE, prop: null } }).prop).toBeNull();
  });

  it('5.5 beat 2 and R-SL-5: Way Back lanterns hang beside the door lantern; the new dot shows only when asked', () => {
    const door = TRAIL_STRUCTURES[0].slot;
    const layout = layoutFor({ wayBackLanterns: 3, newDot: true });
    expect(layout.wayBackLanterns).toHaveLength(3);
    for (const lantern of layout.wayBackLanterns) {
      expect(Math.abs(lantern.x - door.x)).toBeLessThan(60);
      expect(Math.abs(lantern.y - door.y)).toBeLessThan(10);
    }
    expect(layout.newDot).toEqual(HAVEN.newDot);
    expect(layoutFor().newDot).toBeNull();
    expect(layoutFor({ wayBackLanterns: 40 }).wayBackLanterns).toHaveLength(HAVEN.wayBack.maxDrawn);
  });
});
