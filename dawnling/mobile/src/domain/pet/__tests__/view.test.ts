// `buildView` and the generated accessible label (spec 4.1 "Accessibility").
import { PET_MOODS, PET_MOOD_WORDS, SPECIES, SPECIES_ORDER, STAGE_NAMES, STAGES, WEARABLE_LIMIT } from '@/contracts/constants';
import { createFakePetRules } from '@/contracts/ports/fakes';
import { FIXTURE_PET } from '@/contracts/testing/fixtures';
import type { PetMood, SpeciesId, Stage } from '@/contracts/types';

import labels from '../content/labels.json';
import { buildPetDrawing } from '../drawing';
import { petRules } from '../index';
import { petLabel, podLabel, wearableLabel } from '../view';
import { isWearableId, WEARABLE_IDS, WEARABLE_SLOT } from '../wardrobe';

const pet = (species: SpeciesId, wearing: string[] = [], name = SPECIES[species].defaultPetName): { species: SpeciesId; name: string; seed: number; wearing: string[] } => ({
  species, name, seed: 123456789, wearing,
});

describe('buildView and the accessible label', () => {
  it('4.1 accessibility: every species x stage x mood has the label "{name} the {species}, stage {n} of 5 ({stage name}), looking {mood word}"', () => {
    const seen = new Set<string>();
    for (const species of SPECIES_ORDER) {
      for (const stage of STAGES) {
        for (const mood of PET_MOODS) {
          const view = petRules.buildView({ pet: pet(species), stage, marks: 3, mood, theme: 'light', reducedMotion: false });
          expect(view.a11yLabel).toBe(`${SPECIES[species].defaultPetName} the ${SPECIES[species].name}, stage ${stage} of 5 (${STAGE_NAMES[stage]}), looking ${PET_MOOD_WORDS[mood]}`);
          expect(view.a11yLabel).not.toMatch(/[{}]|undefined|null/);
          seen.add(view.a11yLabel);
        }
      }
    }
    // 135 combinations, 135 different labels: the label alone tells them apart.
    expect(seen.size).toBe(3 * 5 * 9);
  });

  it('4.1 accessibility: the mood words are the spec\'s (concerned_loving reads "attentive", calm_breathing "breathing slowly")', () => {
    const word = (mood: PetMood): string => petRules.buildView({ pet: pet('lullmere'), stage: 2, marks: 0, mood, theme: 'dark', reducedMotion: true }).a11yLabel.split('looking ')[1];
    expect(PET_MOODS.map(word)).toEqual(['content', 'joyful', 'sleepy', 'attentive', 'proud', 'playful', 'listening', 'breathing slowly', 'celebrating']);
    expect(petRules.buildView({ pet: pet('cairnlet'), stage: 1, marks: 0, mood: 'content', theme: 'light', reducedMotion: true }).a11yLabel).toBe(
      'Pebb the Cairnlet, stage 1 of 5 (Hatchling), looking content'
    );
    expect(petRules.buildView({ pet: pet('duskloaf', [], 'Moth'), stage: 5, marks: 9, mood: 'calm_breathing', theme: 'dark', reducedMotion: true }).a11yLabel).toBe(
      'Moth the Duskloaf, stage 5 of 5 (Luminary), looking breathing slowly'
    );
  });

  it('4.1 accessibility: worn items are named at the end ("..., wearing a plain scarf and a knitted hat")', () => {
    const label = (species: SpeciesId, stage: Stage, wearing: string[]): string =>
      petRules.buildView({ pet: pet(species, wearing), stage, marks: 0, mood: 'content', theme: 'light', reducedMotion: true }).a11yLabel;
    expect(label('cairnlet', 2, ['scarf_teal'])).toBe('Pebb the Cairnlet, stage 2 of 5 (Sprout), looking content, wearing a plain scarf');
    expect(label('lullmere', 4, ['scarf_plum', 'knitted_hat'])).toBe('Sola the Lullmere, stage 4 of 5 (Keeper), looking content, wearing a plum scarf and a knitted hat');
    expect(label('duskloaf', 5, ['leaf_cap', 'carried_object'])).toBe('Brindle the Duskloaf, stage 5 of 5 (Luminary), looking content, wearing a leaf cap and a star pin');
    expect(label('cairnlet', 5, ['carried_object', 'scarf_sun'])).toBe('Pebb the Cairnlet, stage 5 of 5 (Luminary), looking content, wearing a tiny lantern and a sun scarf');
    expect(label('lullmere', 5, ['carried_object'])).toMatch(/wearing a ribbon of kelp$/);
    // Nothing is worn at stage 1, and the Dawn palette is a colour, not a worn item.
    expect(label('cairnlet', 1, ['scarf_teal'])).toBe('Pebb the Cairnlet, stage 1 of 5 (Hatchling), looking content');
    expect(label('cairnlet', 5, ['palette_dawn'])).toBe('Pebb the Cairnlet, stage 5 of 5 (Luminary), looking content');
    expect(label('cairnlet', 3, ['nonsense'])).toBe('Pebb the Cairnlet, stage 3 of 5 (Finder), looking content');
  });

  it('every wearable has words for every species, and the label names exactly what the drawing draws', () => {
    for (const species of SPECIES_ORDER) {
      for (const id of WEARABLE_IDS) expect(wearableLabel(id, species)).toMatch(/^an? [a-z ]+$/);
      for (const stage of STAGES) {
        const view = petRules.buildView({ pet: pet(species, ['scarf_teal', 'scarf_plum', 'knitted_hat', 'carried_object', 'palette_dawn']), stage, marks: 12, mood: 'proud', theme: 'light', reducedMotion: true });
        const drawing = buildPetDrawing(view);
        expect(view.wearing.filter((id) => id !== 'palette_dawn')).toEqual(drawing.worn);
        expect(drawing.worn.length).toBeLessThanOrEqual(WEARABLE_LIMIT[stage]);
        expect(view.a11yLabel.includes('wearing')).toBe(drawing.worn.length > 0);
        expect(view.wearing.includes('palette_dawn')).toBe(true);
        expect(view.marks).toBe(9);
      }
    }
    expect(petLabel({ name: 'Pebb', species: 'cairnlet', stage: 4, mood: 'joyful', worn: ['scarf_teal', 'knitted_hat', 'carried_object'] })).toBe(
      'Pebb the Cairnlet, stage 4 of 5 (Keeper), looking joyful, wearing a plain scarf, a knitted hat and a tiny lantern'
    );
  });

  it('4.9, and one rule beyond it: `wearing` in the view is what is actually worn (stage limit, then one item per place), and the label names only that', () => {
    const built = (stage: Stage, wearing: string[]): { wearing: string[]; label: string } => {
      const view = petRules.buildView({ pet: pet('cairnlet', wearing), stage, marks: 0, mood: 'content', theme: 'light', reducedMotion: true });
      return { wearing: view.wearing, label: view.a11yLabel.split('looking content')[1] };
    };
    // The stage limit of 4.9: none, one, one, two, two.
    expect(STAGES.map((stage) => built(stage, ['scarf_teal', 'knitted_hat', 'carried_object']).wearing.length)).toEqual([0, 1, 1, 2, 2]);
    // Beyond 4.9: two items for the same place are not both worn; the first chosen stays, and the label says so.
    expect(built(4, ['scarf_teal', 'scarf_plum'])).toEqual({ wearing: ['scarf_teal'], label: ', wearing a plain scarf' });
    expect(built(5, ['leaf_cap', 'knitted_hat'])).toEqual({ wearing: ['leaf_cap'], label: ', wearing a leaf cap' });
    expect(built(5, ['scarf_plum', 'scarf_sun', 'knitted_hat'])).toEqual({ wearing: ['scarf_plum', 'knitted_hat'], label: ', wearing a plum scarf and a knitted hat' });
    // The places are data a wardrobe screen can read: every wearable has exactly one.
    expect(WEARABLE_SLOT).toEqual({ scarf_teal: 'neck', scarf_plum: 'neck', scarf_sun: 'neck', leaf_cap: 'head', knitted_hat: 'head', carried_object: 'hand' });
    // Nothing the view lists is ever undrawn, and nothing drawn is unlisted.
    for (const species of SPECIES_ORDER) {
      for (const stage of STAGES) {
        for (const wearing of [['scarf_teal', 'scarf_plum'], ['leaf_cap', 'knitted_hat', 'scarf_sun'], ['carried_object', 'carried_object', 'scarf_teal']]) {
          const view = petRules.buildView({ pet: pet(species, wearing), stage, marks: 0, mood: 'content', theme: 'light', reducedMotion: true });
          expect(buildPetDrawing(view).worn).toEqual(view.wearing);
          expect(new Set(view.wearing.filter(isWearableId).map((id) => WEARABLE_SLOT[id])).size).toBe(view.wearing.length);
        }
      }
    }
  });

  it('buildView copies species, stage, mood, seed, theme and reducedMotion, and clamps marks to 0..9', () => {
    const view = petRules.buildView({ pet: { species: 'duskloaf', name: 'Brindle', seed: 42, wearing: [] }, stage: 3, marks: 4, mood: 'listening', theme: 'dark', reducedMotion: true });
    expect(view).toEqual({
      species: 'duskloaf', stage: 3, mood: 'listening', marks: 4, seed: 42, wearing: [], theme: 'dark', reducedMotion: true,
      a11yLabel: 'Brindle the Duskloaf, stage 3 of 5 (Finder), looking listening',
    });
    expect(petRules.buildView({ pet: pet('cairnlet'), stage: 1, marks: -2, mood: 'content', theme: 'light', reducedMotion: false }).marks).toBe(0);
    expect(petRules.buildView({ pet: pet('cairnlet'), stage: 1, marks: 3.9, mood: 'content', theme: 'light', reducedMotion: false }).marks).toBe(3);
  });

  it('agrees with the contract fake wherever nothing is worn (what feature tests were written against)', () => {
    const fake = createFakePetRules();
    for (const species of SPECIES_ORDER) {
      for (const stage of STAGES) {
        for (const mood of PET_MOODS) {
          const input = { pet: { ...FIXTURE_PET, species, name: SPECIES[species].defaultPetName }, stage, marks: 2, mood, theme: 'light' as const, reducedMotion: true };
          expect(petRules.buildView(input)).toEqual(fake.buildView(input));
        }
      }
    }
  });

  it('the words live in content, not in logic', () => {
    expect(labels.petLabel).toBe('{name} the {species}, stage {stage} of {stages} ({stageName}), looking {mood}{wearing}');
    expect(Object.keys(labels.wearables).sort()).toEqual(WEARABLE_IDS.filter((id) => id !== 'carried_object').sort());
    expect(Object.keys(labels.carriedObject).sort()).toEqual([...SPECIES_ORDER].sort());
    for (const species of [null, ...SPECIES_ORDER]) expect(podLabel(species).length).toBeGreaterThan(5);
  });
});
