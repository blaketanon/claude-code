// What `@/domain/pet` exports for the modules built after it. The contracts name these exports (ports/pet.ts,
// constants.ts, contracts/README.md "Wave 1 as built"), so a rename or a move here breaks a later wave without
// a compile error in this module: this file is where that shows up first.
import { PET_MOODS, SPECIES_ORDER, STAGES, VIGNETTE_SPOT_COUNT } from '@/contracts/constants';
import { slotsOf } from '@/contracts/copy';
import type { PodProps } from '@/contracts/ports/pet';
import type { BuildHavenViewInput, PetRules } from '@/contracts/ports/rules';
import { FIXTURE_PET, GREEN_NEW_USER, T0 } from '@/contracts/testing/fixtures';

import { buildPetDrawing, portraitViewBox } from '../drawing';
import { buildHavenLayout, buildHavenView, HAVEN } from '../haven';
import * as pet from '../index';
import { isPoseStatic, selectMood } from '../mood';
import { PET_CONTENT_TEXTS } from '../texts';
import { buildView, podLabel } from '../view';
import { selectVignette, VIGNETTE_ROWS } from '../vignettes';

describe('@/domain/pet: the exports the contracts name', () => {
  it('petRules is the whole of PetRules: selectMood, the per-mood isPoseStatic, buildView, buildHavenView, selectVignette', () => {
    const members: Record<keyof PetRules, unknown> = { selectMood, isPoseStatic, buildView, buildHavenView, selectVignette };
    expect(Object.keys(pet.petRules).sort()).toEqual(Object.keys(members).sort());
    for (const [name, fn] of Object.entries(members)) expect(pet.petRules[name as keyof PetRules]).toBe(fn);
    // The static-pose rule takes the mood about to be drawn: one argument object, and `mood` changes the answer.
    const blocked = { ...GREEN_NEW_USER.flags, stopPraiseBlocked: true };
    expect(pet.petRules.isPoseStatic({ mood: 'proud', flags: blocked, todayMood: null })).toBe(true);
    expect(pet.petRules.isPoseStatic({ mood: 'calm_breathing', flags: blocked, todayMood: null })).toBe(false);
  });

  it('every name the contracts and "Wave 1 as built" list is exported from the index', () => {
    const functions = [
      'buildPetDrawing', 'portraitViewBox', 'buildConfetti', 'buildPetSilhouette', 'buildPodDrawing', 'podLabel', 'buildHavenLayout', 'restTransform', 'markPart',
      'buildWidgetGlyph', 'widgetPoseFor', 'wornItems', 'isPoseStatic', 'isPoseStaticForMood', 'selectMood', 'selectVignette', 'buildView',
    ] as const;
    const data = ['petRules', 'HAVEN', 'TOUCH_RESPONSES', 'IDLE_CLIPS', 'GOODBYE_CLIP', 'PET_CONTENT_TEXTS', 'WEARABLE_SLOT', 'PALETTE_DAWN_ID'] as const;
    const exported: Record<string, unknown> = { ...pet };
    for (const name of functions) expect({ name, type: typeof exported[name] }).toEqual({ name, type: 'function' });
    for (const name of data) expect({ name, defined: exported[name] !== undefined && exported[name] !== null }).toEqual({ name, defined: true });
    // The same objects as the files behind the index, not copies.
    expect(pet.PET_CONTENT_TEXTS).toBe(PET_CONTENT_TEXTS);
    expect(pet.portraitViewBox).toBe(portraitViewBox);
    expect(pet.podLabel).toBe(podLabel);
    expect(pet.buildHavenLayout).toBe(buildHavenLayout);
    expect(pet.HAVEN).toBe(HAVEN);
    expect(pet.isPoseStaticForMood).toBe(pet.petRules.isPoseStatic);
  });

  it('PET_CONTENT_TEXTS (cross-module content lint): `{ id, kind, text }` for every string, and `label:petLabel` is the one template with slots', () => {
    expect(pet.PET_CONTENT_TEXTS.length).toBeGreaterThan(100);
    for (const entry of pet.PET_CONTENT_TEXTS) {
      expect(Object.keys(entry).sort()).toEqual(['id', 'kind', 'text']);
      expect(entry.id).toMatch(/^(vignette|label):[A-Za-z0-9_.]+$/);
      expect(['vignette_caption', 'label']).toContain(entry.kind);
      expect(typeof entry.text).toBe('string');
    }
    expect(pet.PET_CONTENT_TEXTS.filter((entry) => slotsOf(entry.text).length > 0).map((entry) => entry.id)).toEqual(['label:petLabel']);
  });

  it('podLabel (the default of PodProps.a11yLabel): words for the neutral pod and for each species, all different', () => {
    const species: PodProps['species'][] = [null, ...SPECIES_ORDER];
    const labels = species.map((id) => pet.podLabel(id));
    for (const label of labels) expect(label).toMatch(/^[A-Z][A-Za-z ,]+$/);
    expect(new Set(labels).size).toBe(species.length);
  });

  it("portraitViewBox (PetRendererProps.framing 'portrait'): a square `viewBox` inside the canvas that holds the whole creature at every stage and mood", () => {
    for (const id of SPECIES_ORDER) {
      for (const stage of STAGES) {
        for (const mood of PET_MOODS) {
          const drawing = buildPetDrawing(pet.petRules.buildView({ pet: { ...FIXTURE_PET, species: id }, stage, marks: 9, mood, theme: 'light', reducedMotion: true }));
          const frame = pet.portraitViewBox(drawing.bounds);
          expect(frame).toMatch(/^-?\d+(\.\d+)? -?\d+(\.\d+)? \d+(\.\d+)? \d+(\.\d+)?$/);
          const [x, y, width, height] = frame.split(' ').map(Number);
          expect(width).toBe(height);
          expect(x).toBeGreaterThanOrEqual(0);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(x + width).toBeLessThanOrEqual(200);
          expect(y + height).toBeLessThanOrEqual(200);
          // Never wider than the canvas, and a real close-up for the small stages.
          if (stage === 1) expect(width).toBeLessThan(140);
        }
      }
    }
  });

  it('buildHavenLayout and HAVEN.spots: five spots, and every vignette row puts the pet and its prop exactly where its spot says', () => {
    expect(pet.HAVEN.spots).toHaveLength(VIGNETTE_SPOT_COUNT);
    const input = (changes: Partial<BuildHavenViewInput>): BuildHavenViewInput => ({
      pet: FIXTURE_PET, journey: GREEN_NEW_USER, now: T0, tzOffsetMin: 0, country: 'GB', daysAway: null, wayBackLanterns: 0, newDot: false, vignette: null,
      theme: 'light', reducedMotion: false, ...changes,
    });
    // No vignette: the default spot and no prop.
    const plain = pet.buildHavenLayout(pet.petRules.buildHavenView(input({})));
    expect(plain.pet).toEqual({ x: pet.HAVEN.spots[0].x, y: pet.HAVEN.spots[0].y, spot: 0 });
    expect(plain.prop).toBeNull();
    let rows = 0;
    for (const id of SPECIES_ORDER) {
      for (const row of VIGNETTE_ROWS[id]) {
        const vignette = { id: row.id, pose: row.pose, spot: row.spot, prop: row.prop, caption: row.caption };
        const layout = pet.buildHavenLayout(pet.petRules.buildHavenView(input({ pet: { ...FIXTURE_PET, species: id }, vignette })));
        const spot = pet.HAVEN.spots[row.spot];
        expect({ row: row.id, pet: layout.pet }).toEqual({ row: row.id, pet: { x: spot.x, y: spot.y, spot: row.spot } });
        expect({ row: row.id, prop: layout.prop }).toEqual({ row: row.id, prop: row.prop === null ? null : { kind: row.prop, x: spot.prop.x, y: spot.prop.y } });
        rows += 1;
      }
    }
    expect(rows).toBeGreaterThanOrEqual(90);
  });
});
