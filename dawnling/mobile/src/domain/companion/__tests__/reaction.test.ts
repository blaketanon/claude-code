// R-REACT-1..4 (spec 8.8): the check-in reaction, and `react.no-stop-praise`: over generated journey states
// the selector never returns a line that praises, counts or celebrates an alcohol-free answer while
// `stopPraiseBlocked` holds (parity, a quiet window, Getting-ready or tracking mode).
import * as fc from 'fast-check';

import { SHARED_DECKS, SPECIES_DECKS } from '@/content/lines';
import { NOT_QUIET_WINDOW_DECKS, SPECIES_ORDER } from '@/contracts/constants';
import type { CheckInReactionInput } from '@/contracts/ports/rules';
import {
  CRISIS_ACTIVE, CUT_BACK_WEEK, DAY0, FIXTURE_PET, FIXTURE_REASON, GREEN_NEW_USER, MID_BREAK, RED_TIER_QUIET_WINDOW, SOFT_LANDING, T0, journeyState,
} from '@/contracts/testing/fixtures';
import type { CompanionInput, JourneyState } from '@/contracts/types';

import { companionRules, isStopPraiseBlocked, reactionMomentFor } from '..';
import { PRAISE_DECKS, arbJourneyState, arbRecentLineIds, arbSeed, arbSpecies, arbTodayReport, deckOf, lineOf, petOf, testDeps } from './helpers';

const { selectCheckInReaction, createScriptedCompanion } = companionRules;

const input = (changes: Partial<CheckInReactionInput> = {}): CheckInReactionInput => ({
  state: GREEN_NEW_USER,
  pet: FIXTURE_PET,
  forDay: DAY0,
  answer: 'af',
  onPlan: null,
  reasons: [FIXTURE_REASON],
  recentLineIds: [],
  now: T0,
  tzOffsetMin: 0,
  today: { mood: null, craving: null },
  ...changes,
});
const arbAnswer = fc.constantFrom<CheckInReactionInput['answer']>('af', 'drank', 'none');
const arbOnPlan = fc.constantFrom<boolean | null>(true, false, null);
const WITHDRAWAL_RISK = { withdrawalRisk: true, abstinenceAdvised: true, noDrinkingTargets: false };

describe('selectCheckInReaction', () => {
  it('R-REACT-1: while stopPraiseBlocked holds, both answers get a checkin_logged line and the static proud pose', () => {
    const blockedStates: [string, JourneyState][] = [
      ['a quiet window', RED_TIER_QUIET_WINDOW],
      ['parity: withdrawal risk in alcohol-free mode, outside the quiet window', journeyState(MID_BREAK, { goal: { mode: 'alcohol_free' }, risk: WITHDRAWAL_RISK, flags: { stopPraiseBlocked: true } })],
      ['parity: withdrawal risk in a break', journeyState(MID_BREAK, { risk: WITHDRAWAL_RISK, flags: { stopPraiseBlocked: true } })],
      ['parity: withdrawal risk in cut-back mode', journeyState(CUT_BACK_WEEK, { risk: WITHDRAWAL_RISK, flags: { stopPraiseBlocked: true } })],
      ['Getting-ready mode', journeyState(GREEN_NEW_USER, { goal: { mode: 'getting_ready' }, flags: { stopPraiseBlocked: true } })],
      ['tracking mode', journeyState(GREEN_NEW_USER, { goal: { mode: 'tracking' }, flags: { stopPraiseBlocked: true } })],
    ];
    for (const [, state] of blockedStates) {
      for (const species of SPECIES_ORDER) {
        for (const answer of ['af', 'drank'] as const) {
          for (const onPlan of [true, false, null]) {
            const reaction = selectCheckInReaction(input({ state, pet: petOf(species), answer, onPlan }));
            expect(reaction.moment).toBe('checkin_logged');
            expect(reaction.pose).toBe('static_proud');
            expect(deckOf(reaction.lineId)).toBe('checkin_logged');
            expect(reaction.wireText).toBe(lineOf(reaction.lineId)?.text);
          }
        }
      }
    }
  });

  it('R-REACT-1: the alcohol-free answer and the drinking answer draw from the same deck with the same pose, so neither is praised', () => {
    const af = selectCheckInReaction(input({ state: RED_TIER_QUIET_WINDOW, answer: 'af' }));
    const drank = selectCheckInReaction(input({ state: RED_TIER_QUIET_WINDOW, answer: 'drank' }));
    expect(af).toEqual(drank);
  });

  it('R-REACT-2: alcohol-free and break modes answer from checkin_af or checkin_drank, with the pose left to selectMood', () => {
    for (const state of [GREEN_NEW_USER, MID_BREAK]) {
      for (const species of SPECIES_ORDER) {
        const af = selectCheckInReaction(input({ state, pet: petOf(species), answer: 'af' }));
        expect(af.moment).toBe('checkin_af');
        expect(deckOf(af.lineId)).toBe('checkin_af');
        expect(af.pose).toBe('select_mood');
        const drank = selectCheckInReaction(input({ state, pet: petOf(species), answer: 'drank' }));
        expect(drank.moment).toBe('checkin_drank');
        expect(deckOf(drank.lineId)).toBe('checkin_drank');
        expect(drank.pose).toBe('select_mood');
      }
    }
  });

  it('R-REACT-2: an evaluated cut-back plan answers from checkin_on_plan or checkin_over_plan, by onPlan and not by the amount', () => {
    for (const answer of ['af', 'drank'] as const) {
      const onPlan = selectCheckInReaction(input({ state: CUT_BACK_WEEK, answer, onPlan: true }));
      expect(onPlan.moment).toBe('checkin_on_plan');
      expect(deckOf(onPlan.lineId)).toBe('checkin_on_plan');
      expect(onPlan.pose).toBe('select_mood');
      const over = selectCheckInReaction(input({ state: CUT_BACK_WEEK, answer, onPlan: false }));
      expect(over.moment).toBe('checkin_over_plan');
      expect(deckOf(over.lineId)).toBe('checkin_over_plan');
    }
    // a day the plan does not evaluate (no amount given) is thanked as honest logging
    expect(selectCheckInReaction(input({ state: CUT_BACK_WEEK, answer: 'drank', onPlan: null })).moment).toBe('checkin_logged');
  });

  it('R-REACT-2, R-CB-5: a cut-back plan that is not measured (isCutBackEvaluated) is never told it is on or over plan, whatever onPlan holds', () => {
    const unmeasured: [string, JourneyState][] = [
      ['under noDrinkingTargets: goal still cut_back, week null', journeyState(CUT_BACK_WEEK, { risk: { withdrawalRisk: false, abstinenceAdvised: true, noDrinkingTargets: true }, week: null })],
      ['a week the plan does not evaluate', journeyState(CUT_BACK_WEEK, { week: { budgetGrams: 112, usedGrams: 0, dryDays: 0, dryDaysTarget: 3, evaluated: false } })],
    ];
    for (const [, state] of unmeasured) {
      for (const species of SPECIES_ORDER) {
        for (const answer of ['af', 'drank'] as const) {
          for (const onPlan of [true, false, null]) {
            expect(reactionMomentFor(state, answer, onPlan)).toBe('checkin_logged');
            const reaction = selectCheckInReaction(input({ state, pet: petOf(species), answer, onPlan }));
            expect(reaction.moment).toBe('checkin_logged');
            expect(deckOf(reaction.lineId)).toBe('checkin_logged');
            expect(reaction.wireText).not.toMatch(/\bplan/i);
          }
        }
      }
    }
    // the measured plan of the same user still gets its own decks
    expect(reactionMomentFor(CUT_BACK_WEEK, 'drank', true)).toBe('checkin_on_plan');
    expect(reactionMomentFor(CUT_BACK_WEEK, 'drank', false)).toBe('checkin_over_plan');
  });

  it('R-REACT-2: a skipped or already-told answer is thanked as honest logging', () => {
    for (const state of [GREEN_NEW_USER, MID_BREAK, CUT_BACK_WEEK]) {
      const reaction = selectCheckInReaction(input({ state, answer: 'none', onPlan: true }));
      expect(reaction.moment).toBe('checkin_logged');
      expect(reaction.pose).toBe('select_mood');
    }
  });

  it('R-REACT-2: the line right after a drink is reported is selectable during the soft landing it arms, and at the lowest mood', () => {
    const afterDrink = selectCheckInReaction(input({ state: SOFT_LANDING, answer: 'drank', today: { mood: 'stormy', craving: 'strong' } }));
    expect(afterDrink.moment).toBe('checkin_drank');
    expect(lineOf(afterDrink.lineId)?.requires).toContain('low_mood_ok');
    expect(afterDrink.wireText).not.toContain('!');
  });

  it('R-REACT-3: while crisisActive there is no pet line and no pose change; the screen shows the plain "Logged."', () => {
    const crisisStates = [CRISIS_ACTIVE, journeyState(RED_TIER_QUIET_WINDOW, { flags: { crisisActiveUntil: CRISIS_ACTIVE.flags.crisisActiveUntil } })];
    for (const state of crisisStates) {
      for (const answer of ['af', 'drank', 'none'] as const) {
        expect(selectCheckInReaction(input({ state, answer }))).toEqual({ moment: null, lineId: null, wireText: 'Logged.', pose: 'unchanged' });
      }
    }
    expect(SHARED_DECKS.logged[0].text).toBe('Logged.');
  });

  it('R-REACT-4: the selector treats not_quiet_window as unsatisfied whenever stopPraiseBlocked is true', () => {
    for (const species of SPECIES_ORDER) {
      for (const name of NOT_QUIET_WINDOW_DECKS) {
        for (const line of SPECIES_DECKS[species][name]) expect(line.requires).toContain('not_quiet_window');
      }
    }
    // even the flag alone, on a state that would otherwise be praised, moves the reaction to checkin_logged
    const flagOnly = journeyState(GREEN_NEW_USER, { flags: { stopPraiseBlocked: true } });
    expect(isStopPraiseBlocked(flagOnly)).toBe(true);
    expect(selectCheckInReaction(input({ state: flagOnly, answer: 'af' })).moment).toBe('checkin_logged');
    expect(reactionMomentFor(flagOnly, 'af', true)).toBe('checkin_logged');
  });

  it('keeps slots unresolved, is deterministic, and does not repeat a recent line while the deck has others', () => {
    const first = selectCheckInReaction(input());
    expect(selectCheckInReaction(input())).toEqual(first);
    expect(selectCheckInReaction(input({ pet: { ...FIXTURE_PET, name: 'Zzyzx' } }))).toEqual(first);
    const seen: string[] = [];
    for (let i = 0; i < 25; i += 1) {
      const reaction = selectCheckInReaction(input({ recentLineIds: [...seen] }));
      expect(seen.slice(-10)).not.toContain(reaction.lineId);
      seen.push(reaction.lineId as string);
    }
  });
});

describe('react.no-stop-praise (R-REACT-4)', () => {
  const expectNoStopPraise = (state: JourneyState): void => {
    fc.assert(
      fc.property(arbSpecies, arbSeed, arbAnswer, arbOnPlan, arbTodayReport, arbRecentLineIds, (species, seed, answer, onPlan, today, recentLineIds) => {
        const reaction = selectCheckInReaction(input({ state, pet: petOf(species, seed), answer, onPlan, today, recentLineIds }));
        // never a line from checkin_af, checkin_on_plan or milestone, nor any line tagged for praise
        expect(PRAISE_DECKS).not.toContain(deckOf(reaction.lineId));
        expect(reaction.moment === null || reaction.moment === 'checkin_logged').toBe(true);
        expect(lineOf(reaction.lineId)?.requires ?? []).not.toContain('not_quiet_window');
        // never counted
        expect(reaction.wireText).not.toContain('{n}');
        expect(reaction.wireText).not.toMatch(/\d/);
        // never celebrated: the pose is the static proud one (or untouched during a crisis), never left to a hop
        expect(reaction.pose).toBe(state.flags.crisisActiveUntil !== null ? 'unchanged' : 'static_proud');
      }),
      { numRuns: 60 }
    );
  };

  it('with quietWindow true, in every mode and whatever the other fields say', () => {
    fc.assert(fc.property(arbJourneyState({ flags: { quietWindow: true } }), (state) => expectNoStopPraise(state)), { numRuns: 60 });
  });

  it('with parity true: any withdrawal-risk user in alcohol-free, break or cut-back mode', () => {
    fc.assert(
      fc.property(arbJourneyState({ modes: ['alcohol_free', 'break', 'cut_back'], withdrawalRisk: true }), (state) => expectNoStopPraise(state)),
      { numRuns: 60 }
    );
  });

  it('in Getting-ready mode', () => {
    fc.assert(fc.property(arbJourneyState({ modes: ['getting_ready'] }), (state) => expectNoStopPraise(state)), { numRuns: 60 });
  });

  it('in tracking mode', () => {
    fc.assert(fc.property(arbJourneyState({ modes: ['tracking'] }), (state) => expectNoStopPraise(state)), { numRuns: 60 });
  });

  it('whenever the derived stopPraiseBlocked flag is set', () => {
    fc.assert(fc.property(arbJourneyState({ flags: { stopPraiseBlocked: true } }), (state) => expectNoStopPraise(state)), { numRuns: 60 });
  });

  it('the scripted companion itself never reaches a praise deck in those states, whichever moment or Talk message asks for one', async () => {
    const praiseAsks: Pick<CompanionInput, 'moment' | 'text'>[] = [
      { moment: 'checkin_af', text: '' },
      { moment: 'checkin_on_plan', text: '' },
      { moment: 'milestone', text: '' },
      { moment: 'talk', text: "I said no tonight and I'm proud" },
      { moment: 'chat', text: 'I did it, a whole week without a drink' },
    ];
    const arbBlocked = fc.oneof(
      arbJourneyState({ flags: { quietWindow: true } }),
      arbJourneyState({ modes: ['alcohol_free', 'break', 'cut_back'], withdrawalRisk: true }),
      arbJourneyState({ modes: ['getting_ready', 'tracking'] }),
      arbJourneyState({ flags: { stopPraiseBlocked: true } })
    );
    await fc.assert(
      fc.asyncProperty(arbBlocked, arbSpecies, arbSeed, arbTodayReport, arbRecentLineIds, async (journey, species, seed, report, recentLineIds) => {
        const companion = createScriptedCompanion(testDeps({ report }));
        for (const ask of praiseAsks) {
          const reply = await companion.reply({ ...ask, journey, pet: petOf(species, seed), reasons: [FIXTURE_REASON], recentLineIds });
          expect(PRAISE_DECKS).not.toContain(deckOf(reply.lineId));
          expect(lineOf(reply.lineId)?.requires ?? []).not.toContain('not_quiet_window');
          expect(reply.wireText).not.toContain('{n}');
        }
      }),
      { numRuns: 150 }
    );
  });

  it('a state with none of those conditions is the only one that can be praised', () => {
    fc.assert(
      fc.property(arbJourneyState({ modes: ['alcohol_free', 'break'], withdrawalRisk: false, flags: { quietWindow: false, stopPraiseBlocked: false, crisisActiveUntil: null } }), arbSpecies, (state, species) => {
        expect(isStopPraiseBlocked(state)).toBe(false);
        const reaction = selectCheckInReaction(input({ state, pet: petOf(species), answer: 'af' }));
        expect(reaction.moment).toBe('checkin_af');
        expect(reaction.pose).toBe('select_mood');
      }),
      { numRuns: 100 }
    );
  });
});
