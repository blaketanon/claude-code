// Contract suite for the parts of `PetRules` that a wrong reading turns into a safety defect: the static-pose
// table (a flag must never freeze the breathing pacer or the everyday `content` pose) and what `buildView`
// reports as worn. The fake and domain-pet's `petRules` must both pass.
//
//   petRulesContract('domain-pet', { create: () => petRules });
import { PALETTE_DAWN_ID, PET_MOODS, SPECIES, STAGE_NAMES, PET_MOOD_WORDS, STATIC_POSE_RULE } from '../../constants';
import type { StaticPoseCondition } from '../../constants';
import { asIsoInstant, asLocalDay } from '../../schemas/primitives';
import { FIXTURE_PET, NO_FLAGS, RED_TIER_QUIET_WINDOW } from '../../testing/fixtures';
import type { MoodReport, PetMood, SafetyFlags } from '../../types';
import type { PetRules } from '../rules';

export interface PetRulesContractOptions {
  create: () => Pick<PetRules, 'isPoseStatic' | 'buildView' | 'selectVignette'>;
}

const LATER = asIsoInstant('2027-03-07T20:00:00.000Z');
const TODAY_MOODS: readonly (MoodReport | null)[] = [null, 'stormy', 'cloudy', 'okay', 'bright', 'glowing'];
const QUIET_FLAGS = ['softLandingUntil', 'gentleDayUntil', 'crisisActiveUntil', 'intoxicatedUntil'] as const;

/** Every combination of the four timed quiet flags, `paused` and `stopPraiseBlocked`: 64 flag sets. */
function allFlagSets(): SafetyFlags[] {
  const sets: SafetyFlags[] = [];
  for (let bits = 0; bits < 64; bits += 1) {
    const flags: SafetyFlags = { ...NO_FLAGS, paused: (bits & 16) !== 0, stopPraiseBlocked: (bits & 32) !== 0 };
    QUIET_FLAGS.forEach((flag, index) => {
      if ((bits & (1 << index)) !== 0) flags[flag] = LATER;
    });
    sets.push(flags);
  }
  return sets;
}

function holds(condition: StaticPoseCondition, flags: SafetyFlags, todayMood: MoodReport | null): boolean {
  const lowest = todayMood === 'stormy';
  switch (condition) {
    case 'cap':
      return QUIET_FLAGS.some((flag) => flags[flag] !== null) || flags.paused || lowest;
    case 'stop_praise_blocked':
      return flags.stopPraiseBlocked;
    case 'lowest_mood':
      return lowest;
    case 'paused':
      return flags.paused;
  }
}

export function petRulesContract(name: string, options: PetRulesContractOptions): void {
  describe(`PetRules contract (4.7, R-REACT-1, R-PAUSE-3): ${name}`, () => {
    it('isPoseStatic follows STATIC_POSE_RULE for every mood, flag set and mood of the day', () => {
      const rules = options.create();
      const wrong: string[] = [];
      for (const mood of PET_MOODS) {
        for (const flags of allFlagSets()) {
          for (const todayMood of TODAY_MOODS) {
            const expected = STATIC_POSE_RULE[mood].some((condition) => holds(condition, flags, todayMood));
            if (rules.isPoseStatic({ mood, flags, todayMood }) !== expected) wrong.push(`${mood} / ${todayMood ?? 'no mood'} / ${JSON.stringify(flags)}`);
          }
        }
      }
      expect(wrong).toEqual([]);
    });

    it('a withdrawal-risk user in the quiet window keeps a moving companion and a moving pacer; only proud is still', () => {
      const rules = options.create();
      const flags = RED_TIER_QUIET_WINDOW.flags;
      expect(flags.stopPraiseBlocked).toBe(true);
      const moving: PetMood[] = ['content', 'sleepy', 'listening', 'concerned_loving', 'calm_breathing', 'playful'];
      for (const mood of moving) expect(rules.isPoseStatic({ mood, flags, todayMood: null })).toBe(false);
      expect(rules.isPoseStatic({ mood: 'proud', flags, todayMood: null })).toBe(true);
    });

    it('no flag and no mood of the day ever stills the breathing pacer, listening or concern', () => {
      const rules = options.create();
      for (const flags of allFlagSets()) {
        for (const todayMood of TODAY_MOODS) {
          for (const mood of ['calm_breathing', 'listening', 'concerned_loving'] as const) expect(rules.isPoseStatic({ mood, flags, todayMood })).toBe(false);
        }
      }
    });

    it('buildView reports what is drawn: one item per place, the stage limit, and the Dawn palette beside them', () => {
      const rules = options.create();
      const view = (wearing: string[], stage: 1 | 2 | 4) =>
        rules.buildView({ pet: { ...FIXTURE_PET, wearing }, stage, marks: 0, mood: 'content', theme: 'light', reducedMotion: false });
      expect(view(['scarf_teal'], 1).wearing).toEqual([]);
      expect(view(['scarf_teal', 'leaf_cap'], 2).wearing).toEqual(['scarf_teal']);
      expect(view(['scarf_teal', 'scarf_plum'], 4).wearing).toEqual(['scarf_teal']);
      expect(view(['scarf_teal', 'scarf_plum', 'knitted_hat'], 4).wearing).toEqual(['scarf_teal', 'knitted_hat']);
      expect(view(['no_such_item', 'leaf_cap', PALETTE_DAWN_ID], 4).wearing).toEqual(['leaf_cap', PALETTE_DAWN_ID]);
      expect(view([PALETTE_DAWN_ID], 1).wearing).toEqual([PALETTE_DAWN_ID]);
      // An id is a wearable only when the place table lists it: a name every object inherits is not one.
      expect(view(['constructor', 'toString', 'hasOwnProperty', '__proto__', 'valueOf'], 4).wearing).toEqual([]);
      expect(view(['constructor', 'knitted_hat', 'toString'], 4).wearing).toEqual(['knitted_hat']);
    });

    it('the label of a dressed pet starts with the 4.1 form; only the ", wearing ..." tail is the implementation\'s own words', () => {
      const rules = options.create();
      const dressed = rules.buildView({ pet: { ...FIXTURE_PET, wearing: ['scarf_teal'] }, stage: 2, marks: 0, mood: 'content', theme: 'light', reducedMotion: false });
      expect(dressed.wearing).toEqual(['scarf_teal']);
      const bare = `${FIXTURE_PET.name} the ${SPECIES[FIXTURE_PET.species].name}, stage 2 of 5 (${STAGE_NAMES[2]}), looking ${PET_MOOD_WORDS.content}`;
      expect(dressed.a11yLabel.startsWith(bare)).toBe(true);
      // Nothing that is not drawn is named: an id the view dropped never reaches the label.
      const dropped = rules.buildView({ pet: { ...FIXTURE_PET, wearing: ['constructor', 'no_such_item'] }, stage: 4, marks: 0, mood: 'content', theme: 'light', reducedMotion: false });
      expect(dropped.a11yLabel).toBe(`${FIXTURE_PET.name} the ${SPECIES[FIXTURE_PET.species].name}, stage 4 of 5 (${STAGE_NAMES[4]}), looking ${PET_MOOD_WORDS.content}`);
    });

    it('buildView passes mood and reducedMotion through and labels a pet that wears nothing in the 4.1 form', () => {
      const rules = options.create();
      const view = rules.buildView({ pet: FIXTURE_PET, stage: 2, marks: 1, mood: 'calm_breathing', theme: 'dark', reducedMotion: true });
      expect(view).toMatchObject({ species: FIXTURE_PET.species, stage: 2, marks: 1, mood: 'calm_breathing', seed: FIXTURE_PET.seed, theme: 'dark', reducedMotion: true });
      expect(view.a11yLabel).toBe(
        `${FIXTURE_PET.name} the ${SPECIES[FIXTURE_PET.species].name}, stage 2 of 5 (${STAGE_NAMES[2]}), looking ${PET_MOOD_WORDS.calm_breathing}`
      );
    });

    it('selectVignette gives no vignette while paused, during a crisis or while the pet naps', () => {
      const rules = options.create();
      const base = { species: 'cairnlet', stage: 2, seed: 42, today: asLocalDay('2027-03-06'), timeBucket: 'evening', todayMood: null } as const;
      expect(rules.selectVignette({ ...base, flags: { ...NO_FLAGS, paused: true }, nappingUntilTapped: false })).toBeNull();
      expect(rules.selectVignette({ ...base, flags: { ...NO_FLAGS, crisisActiveUntil: LATER }, nappingUntilTapped: false })).toBeNull();
      expect(rules.selectVignette({ ...base, flags: NO_FLAGS, nappingUntilTapped: true })).toBeNull();
    });
  });
}
