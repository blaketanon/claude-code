// Appearance from seed (spec 4.1 "Seed"): freckles, accent hue, body width and blink timing are pure
// functions of `pet.seed`, inside the ranges the spec gives.
import * as fc from 'fast-check';

import { PET_LAYERS, PET_MOODS, SPECIES_ORDER, STAGES } from '@/contracts/constants';
import { mulberry32 as contractMulberry32 } from '@/contracts/ports/clock';
import type { PetView, SpeciesId, Stage } from '@/contracts/types';

import { ACCENT_HUE_SHIFT_MAX, appearanceFromSeed, BLINK_GAPS, BODY_WIDTH_SCALE } from '../appearance';
import { hueOf, mix, shiftHue } from '../colour';
import { buildPetDrawing } from '../drawing';
import { mulberry32, toUint32 } from '../prng';
import { FRECKLE_ANCHOR_COUNT, FRECKLES_PER_CREATURE, SPECIES_DATA } from '../species';

const arbSeed = fc.integer({ min: 0, max: 0xffffffff });

function view(species: SpeciesId, stage: Stage, seed: number, wearing: string[] = []): PetView {
  return { species, stage, mood: 'content', marks: 0, seed, wearing, theme: 'light', reducedMotion: true, a11yLabel: '' };
}

describe('appearance from seed (4.1 "Seed")', () => {
  it('mulberry32 is the contracts\' generator: same seed, same stream; the stream is uniform in [0, 1)', () => {
    const mine = mulberry32(123456789);
    const theirs = contractMulberry32(123456789);
    for (let i = 0; i < 50; i += 1) expect(mine()).toBe(theirs.next());
    const rng = mulberry32(1);
    const values = Array.from({ length: 5000 }, () => rng());
    expect(values.every((value) => value >= 0 && value < 1)).toBe(true);
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    expect(mean).toBeGreaterThan(0.47);
    expect(mean).toBeLessThan(0.53);
    // A seed is read as a uint32.
    expect(toUint32(-1)).toBe(0xffffffff);
    expect(toUint32(Number.NaN)).toBe(0);
    expect(mulberry32(2 ** 32 + 5)()).toBe(mulberry32(5)());
  });

  it('determinism: the same seed always gives the same appearance, whatever else is in the view', () => {
    fc.assert(
      fc.property(arbSeed, (seed) => {
        expect(appearanceFromSeed(seed)).toEqual(appearanceFromSeed(seed));
        for (const species of SPECIES_ORDER) {
          expect(buildPetDrawing(view(species, 3, seed)).appearance).toEqual(appearanceFromSeed(seed));
        }
      }),
      { numRuns: 300 }
    );
  });

  it('(1) three freckles, distinct, chosen from the twelve anchors', () => {
    // The spec's own numbers, written out: the module's constants are checked against them, not against themselves.
    expect(FRECKLES_PER_CREATURE).toBe(3);
    expect(FRECKLE_ANCHOR_COUNT).toBe(12);
    fc.assert(
      fc.property(arbSeed, (seed) => {
        const { freckles } = appearanceFromSeed(seed);
        expect(freckles).toHaveLength(3);
        expect(new Set(freckles).size).toBe(3);
        for (const index of freckles) {
          expect(Number.isInteger(index)).toBe(true);
          expect(index).toBeGreaterThanOrEqual(0);
          expect(index).toBeLessThan(12);
        }
      }),
      { numRuns: 1000 }
    );
  });

  it('(1) exactly three freckle shapes are drawn, for every species, stage, theme and mood, whatever the seed', () => {
    fc.assert(
      fc.property(arbSeed, fc.constantFrom(...SPECIES_ORDER), fc.constantFrom(...STAGES), fc.constantFrom('light' as const, 'dark' as const), fc.constantFrom(...PET_MOODS), (seed, species, stage, theme, mood) => {
        const drawing = buildPetDrawing({ ...view(species, stage, seed), theme, mood });
        const drawn = PET_LAYERS.flatMap((layer) => drawing.layers[layer].shapes).filter((shape) => shape.role === 'freckle');
        expect(drawn).toHaveLength(3);
        expect(drawn.map((shape) => shape.part)).toEqual(['freckle-1', 'freckle-2', 'freckle-3']);
        // Three different places, each one of the species' twelve anchors.
        const anchors = SPECIES_DATA[species].geometry(stage).freckles.map((anchor) => `${Math.round(anchor.x * 100) / 100},${Math.round(anchor.y * 100) / 100}`);
        expect(anchors).toHaveLength(12);
        const places = drawn.map((shape) => (shape.kind === 'circle' ? `${shape.cx},${shape.cy}` : shape.kind));
        expect(new Set(places).size).toBe(3);
        for (const place of places) expect(anchors).toContain(place);
        // No other shape is named like a freckle of the seed (the Lullmere's cheek freckles are `cheek-freckle-*` details).
        expect(PET_LAYERS.flatMap((layer) => drawing.layers[layer].shapes).filter((shape) => /^freckle-/.test(shape.part))).toHaveLength(3);
      }),
      { numRuns: 400 }
    );
  });

  it('(1) the twelve anchors lie on the lower body at 70% of the body radius, 200 to 340 degrees in equal steps', () => {
    for (const species of SPECIES_ORDER) {
      for (const stage of STAGES) {
        const { body, freckles } = SPECIES_DATA[species].geometry(stage);
        expect(freckles).toHaveLength(12);
        freckles.forEach((anchor, i) => {
          const nx = (anchor.x - body.cx) / body.rx;
          const ny = (anchor.y - body.cy) / body.ry;
          expect(Math.hypot(nx, ny)).toBeCloseTo(0.7, 6);
          // Lower body: below the centre line.
          expect(anchor.y).toBeGreaterThan(body.cy);
          // Counter-clockwise from the right with y up, as the spec measures it.
          const degrees = ((Math.atan2(-ny, nx) * 180) / Math.PI + 360) % 360;
          expect(degrees).toBeCloseTo(200 + (140 * i) / 11, 6);
        });
        // The three chosen ones are drawn, exactly on their anchors.
        const drawing = buildPetDrawing(view(species, stage, 777));
        const drawn = drawing.layers.body.shapes.filter((shape) => shape.role === 'freckle');
        expect(drawn).toHaveLength(3);
        drawn.forEach((shape, n) => {
          const anchor = freckles[drawing.appearance.freckles[n]];
          expect(shape).toMatchObject({ kind: 'circle', cx: Math.round(anchor.x * 100) / 100, cy: Math.round(anchor.y * 100) / 100 });
        });
      }
    }
  });

  it('(2) accent hue shifted by -8 to +8 degrees, and (3) body width scaled by 0.96 to 1.04', () => {
    const hues = new Set<number>();
    const widths = new Set<number>();
    fc.assert(
      fc.property(arbSeed, (seed) => {
        const appearance = appearanceFromSeed(seed);
        expect(appearance.accentHueShift).toBeGreaterThanOrEqual(-ACCENT_HUE_SHIFT_MAX);
        expect(appearance.accentHueShift).toBeLessThanOrEqual(ACCENT_HUE_SHIFT_MAX);
        expect(appearance.bodyWidthScale).toBeGreaterThanOrEqual(BODY_WIDTH_SCALE.min);
        expect(appearance.bodyWidthScale).toBeLessThanOrEqual(BODY_WIDTH_SCALE.max);
        hues.add(appearance.accentHueShift);
        widths.add(appearance.bodyWidthScale);
      }),
      { numRuns: 1000 }
    );
    // The whole range is used, on both sides of zero.
    expect(Math.min(...hues)).toBeLessThan(-6);
    expect(Math.max(...hues)).toBeGreaterThan(6);
    expect(Math.min(...widths)).toBeLessThan(0.97);
    expect(Math.max(...widths)).toBeGreaterThan(1.03);
    expect(ACCENT_HUE_SHIFT_MAX).toBe(8);
    expect(BODY_WIDTH_SCALE).toEqual({ min: 0.96, max: 1.04 });
  });

  it('(2) the hue shift turns the accent family only: outline, body and features keep the spec colours', () => {
    for (const species of SPECIES_ORDER) {
      const { palette } = SPECIES_DATA[species];
      for (const seed of [3, 99999, 4000000000]) {
        const drawing = buildPetDrawing({ ...view(species, 5, seed), marks: 9 });
        const colours = new Set<string>();
        for (const layer of Object.values(drawing.layers)) {
          for (const shape of layer.shapes) for (const colour of [shape.fill, shape.stroke]) if (colour !== undefined) colours.add(colour);
          for (const def of layer.defs) for (const stop of def.stops) colours.add(stop.color);
        }
        expect(colours.has(palette.body)).toBe(true);
        expect(colours.has(palette.outlineLight)).toBe(true);
        const shifted = shiftHue(palette.accent, drawing.appearance.accentHueShift);
        expect(colours.has(shifted)).toBe(true);
        // The shift is a turn of hue of at most 8 degrees.
        const turn = Math.abs(((hueOf(shifted) - hueOf(palette.accent) + 540) % 360) - 180);
        expect(turn).toBeLessThanOrEqual(ACCENT_HUE_SHIFT_MAX + 1.5);
      }
    }
  });

  it('(2) different seeds give visibly different creatures: tint, width or freckles differ', () => {
    fc.assert(
      fc.property(arbSeed, arbSeed, fc.constantFrom(...SPECIES_ORDER), (a, b, species) => {
        fc.pre(a !== b);
        const first = appearanceFromSeed(a);
        const second = appearanceFromSeed(b);
        const same = first.accentHueShift === second.accentHueShift && first.bodyWidthScale === second.bodyWidthScale && first.freckles.join() === second.freckles.join();
        if (!same) expect(JSON.stringify(buildPetDrawing(view(species, 3, a)))).not.toBe(JSON.stringify(buildPetDrawing(view(species, 3, b))));
      }),
      { numRuns: 100 }
    );
    // Across many seeds the 220 freckle triples are well spread.
    const triples = new Set(Array.from({ length: 600 }, (_, seed) => appearanceFromSeed(seed * 7919 + 1).freckles.join()));
    expect(triples.size).toBeGreaterThan(150);
  });

  it('(5) blink timing: seeded gaps of 3 to 6 seconds, eyes closed for 180 ms', () => {
    fc.assert(
      fc.property(arbSeed, (seed) => {
        const { blink } = appearanceFromSeed(seed);
        expect(blink.closedMs).toBe(180);
        expect(blink.gapsMs).toHaveLength(BLINK_GAPS);
        for (const gap of blink.gapsMs) {
          expect(gap).toBeGreaterThanOrEqual(3000);
          expect(gap).toBeLessThanOrEqual(6000);
        }
      }),
      { numRuns: 300 }
    );
    expect(appearanceFromSeed(1).blink.gapsMs).not.toEqual(appearanceFromSeed(2).blink.gapsMs);
  });

  it('4.8 level 10: the Dawn palette replaces the accent family and leaves everything else alone', () => {
    for (const species of SPECIES_ORDER) {
      const { palette } = SPECIES_DATA[species];
      const plain = buildPetDrawing({ ...view(species, 5, 42), marks: 9 });
      const dawn = buildPetDrawing({ ...view(species, 5, 42, ['palette_dawn']), marks: 9 });
      expect(dawn.worn).toEqual([]);
      expect(JSON.stringify(dawn.layers)).not.toBe(JSON.stringify(plain.layers));
      const expected = shiftHue(mix(palette.accent, palette.dawnAccent, 0.72), dawn.appearance.accentHueShift);
      const all = JSON.stringify([dawn.layers.body, dawn.layers.signature, dawn.layers.face]);
      expect(all).toContain(expected);
      expect(dawn.layers.back.shapes[0]).toEqual(plain.layers.back.shapes[0]);
    }
  });
});
