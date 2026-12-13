// The offline scripted companion (spec 9.10): the shared CompanionPort contract suite, then the engine's own
// rules: intent matching, per-species decks, the identity answer, guardrails, constraints, offers as intents.
import * as fc from 'fast-check';

import { SHARED_DECKS, SPECIES_DECKS } from '@/content/lines';
import { CRAVING_STILL_STRONG as CONTRACT_CRAVING_STILL_STRONG, SCRIPTED_MOMENTS, SPECIES_ORDER } from '@/contracts/constants';
import { MOMENTS } from '@/contracts/generated/protocol/companion';
import { GENERIC_SAFE_LINE_ID, MEDICAL_ROUTING_LINE_ID } from '@/contracts/generated/protocol/safety';
import { companionContract, expectValidCompanionOutput } from '@/contracts/ports/__contract__/companion.contract';
import { lineNumberFor, lineSlotsFor } from '@/contracts/selectors';
import {
  CRISIS_ACTIVE, CUT_BACK_WEEK, FIXTURE_REASON, GREEN_NEW_USER, JOURNEY_FIXTURES, MID_BREAK, PAUSED, RED_TIER_QUIET_WINDOW, SOFT_LANDING, journeyState,
} from '@/contracts/testing/fixtures';
import type { CompanionInput, CompanionOutput, JourneyState } from '@/contracts/types';

import { CRAVING_STILL_STRONG, STILL_LISTENING_LINE_ID, companionRules, slotNumberFor } from '..';
import { arbJourneyState, arbRecentLineIds, arbSeed, arbSpecies, arbTodayReport, deckOf, inputFor, lineOf, petOf, testDeps } from './helpers';
import { SPEC_PLAIN_LINES } from './plainLines.fixture';

const { createScriptedCompanion } = companionRules;
const INTOXICATED = journeyState(GREEN_NEW_USER, { flags: { intoxicatedUntil: CRISIS_ACTIVE.flags.crisisActiveUntil } });
const WITHDRAWAL_RISK = { withdrawalRisk: true, abstinenceAdvised: true, noDrinkingTargets: false };
/** A cut-back plan that is no longer measured (R-CB-5): `goal` still says cut_back, `week` is null. */
const NO_TARGETS_PLAN = journeyState(CUT_BACK_WEEK, { risk: { withdrawalRisk: false, abstinenceAdvised: true, noDrinkingTargets: true }, week: null });
const deps0 = testDeps();

companionContract('scripted engine', { kind: 'scripted', create: () => createScriptedCompanion(testDeps()) });
companionContract('scripted engine with no plain-voice lines at all', { kind: 'scripted', create: () => createScriptedCompanion(testDeps({ plainLines: [] })) });

/** Replies to the same input for many recent-line histories, so a rule is checked over more than one pick. */
async function sample(input: CompanionInput, deps = testDeps(), turns = 12): Promise<CompanionOutput[]> {
  const companion = createScriptedCompanion(deps);
  const recentLineIds = [...input.recentLineIds];
  const replies: CompanionOutput[] = [];
  for (let i = 0; i < turns; i += 1) {
    const reply = await companion.reply({ ...input, recentLineIds: [...recentLineIds] });
    replies.push(reply);
    if (reply.lineId !== null) recentLineIds.push(reply.lineId);
  }
  return replies;
}

describe('scripted companion: moments', () => {
  it.each(SPECIES_ORDER)('%s answers every scripted moment from its own deck', async (species) => {
    const companion = createScriptedCompanion(testDeps());
    for (const moment of SCRIPTED_MOMENTS) {
      // "on plan" and "over the plan" are said only about a measured cut-back plan
      const journey = moment === 'checkin_on_plan' || moment === 'checkin_over_plan' ? CUT_BACK_WEEK : MID_BREAK;
      const reply = await companion.reply(inputFor(moment, { pet: petOf(species), text: moment === 'talk' ? 'hello' : '', journey }));
      expectValidCompanionOutput(reply);
      expect(reply.origin).toBe('scripted');
      const expectedDeck = moment === 'talk' ? 'talk_greeting' : moment;
      expect(deckOf(reply.lineId)).toBe(expectedDeck);
      expect(reply.lineId?.startsWith(moment === 'session_disclosure' ? 'shared.' : `${species}.`)).toBe(true);
      expect(reply.wireText).toBe(lineOf(reply.lineId)?.text);
    }
  });

  it('answers the wire moments without a backend: chat as talk, arrival_note as arrival, weekly_postcard as postcard, with no offer on the last two', async () => {
    const companion = createScriptedCompanion(testDeps());
    expect(deckOf((await companion.reply(inputFor('chat', { text: 'thank you' }))).lineId)).toBe('talk_thanks');
    const arrival = await companion.reply(inputFor('arrival_note'));
    expect(deckOf(arrival.lineId)).toBe('arrival');
    expect(arrival.intent).toBe('none');
    const postcard = await companion.reply(inputFor('weekly_postcard'));
    expect(deckOf(postcard.lineId)).toBe('postcard');
    expect(postcard.intent).toBe('none');
    expect(MOMENTS).toEqual(['chat', 'arrival_note', 'weekly_postcard']);
  });

  it('never fills a slot: {reason} and {n} stay in wireText for the UI to render', async () => {
    const withReason = await sample(inputFor('arrival', { reasons: [FIXTURE_REASON] }), testDeps(), 40);
    expect(withReason.some((reply) => reply.wireText.includes('{reason}'))).toBe(true);
    for (const reply of withReason) expect(reply.wireText).not.toContain(FIXTURE_REASON.text);
    const milestone = await sample(inputFor('milestone', { journey: MID_BREAK }), testDeps(), 6);
    expect(milestone.some((reply) => reply.wireText.includes('{n}'))).toBe(true);
    for (const reply of milestone) expect(reply.wireText).not.toContain('11');
  });

  it('a {reason} line is selectable only when the user has written a reason', async () => {
    for (const reasons of [[], [{ ...FIXTURE_REASON, text: '   ' }]]) {
      for (const moment of ['arrival', 'talk'] as const) {
        const replies = await sample(inputFor(moment, { reasons, text: 'just one will not hurt' }), testDeps(), 40);
        for (const reply of replies) expect(reply.wireText).not.toContain('{reason}');
      }
    }
  });

  it('time of day: a line with buckets is shown only in those buckets (R-T6, local clock)', async () => {
    const at = (iso: string, offsetMinutes = 0): ReturnType<typeof testDeps> => {
      const deps = testDeps({ at: iso });
      deps.timeZone.setZone('Test/Zone', offsetMinutes);
      return deps;
    };
    const cases: [ReturnType<typeof testDeps>, string][] = [
      [at('2027-03-07T08:00:00.000Z'), 'morning'],
      [at('2027-03-07T13:00:00.000Z'), 'afternoon'],
      [at('2027-03-07T19:00:00.000Z'), 'evening'],
      [at('2027-03-07T23:30:00.000Z'), 'night'],
      [at('2027-03-07T23:30:00.000Z', 540), 'morning'],
    ];
    for (const [deps, bucket] of cases) {
      for (const species of SPECIES_ORDER) {
        const replies = await sample(inputFor('arrival', { pet: petOf(species) }), deps, 30);
        for (const reply of replies) {
          const buckets = lineOf(reply.lineId)?.buckets;
          if (buckets !== undefined) expect(buckets).toContain(bucket);
        }
        expect(replies.some((reply) => lineOf(reply.lineId)?.buckets !== undefined)).toBe(true);
      }
    }
  });

  it('stage: a line with a stage range is shown only inside it', async () => {
    for (const stage of [1, 2, 3, 4, 5] as const) {
      const replies = await sample(inputFor('arrival', { journey: journeyState(MID_BREAK, { stage }) }), testDeps(), 40);
      for (const reply of replies) {
        const line = lineOf(reply.lineId);
        expect(stage >= (line?.minStage ?? 1) && stage <= (line?.maxStage ?? 5)).toBe(true);
      }
    }
  });

  it('drops the last 10 used ids of a deck before picking', async () => {
    for (const moment of ['arrival', 'goodbye', 'checkin_logged'] as const) {
      const companion = createScriptedCompanion(testDeps());
      const recent: string[] = [];
      for (let i = 0; i < 60; i += 1) {
        const reply = await companion.reply(inputFor(moment, { recentLineIds: [...recent] }));
        expect(recent.slice(-10)).not.toContain(reply.lineId);
        recent.push(reply.lineId as string);
      }
    }
  });

  it('n_singular / n_plural: "1 days" cannot be produced, and a count is never shown for zero', async () => {
    const milestoneAt = (days: number): JourneyState => journeyState(MID_BREAK, { completedStretchDays: days });
    for (const species of SPECIES_ORDER) {
      for (const reply of await sample(inputFor('milestone', { journey: milestoneAt(1), pet: petOf(species) }), testDeps(), 10)) {
        expect(reply.wireText).not.toContain('{n}');
        expect(lineOf(reply.lineId)?.requires ?? []).not.toContain('n_plural');
      }
      for (const reply of await sample(inputFor('milestone', { journey: milestoneAt(30), pet: petOf(species) }), testDeps(), 10)) {
        expect(lineOf(reply.lineId)?.requires ?? []).not.toContain('n_singular');
      }
      for (const reply of await sample(inputFor('milestone', { journey: milestoneAt(0), pet: petOf(species) }), testDeps(), 10)) {
        expect(reply.wireText).not.toContain('{n}');
        expect(reply.wireText).not.toMatch(/\bOne (whole )?day\b/);
      }
      const trail = await sample(inputFor('trail_unlock', { journey: journeyState(MID_BREAK, { showUpDays: 1 }), pet: petOf(species) }), testDeps(), 10);
      for (const reply of trail) expect(reply.wireText).not.toContain('{n}');
    }
  });

  it('slotNumberFor is the contract\'s lineNumberFor: confirmed days for a milestone (the on-plan run only while the plan is measured), show-up days for trail_unlock', () => {
    expect(slotNumberFor('milestone', MID_BREAK)).toBe(11);
    expect(slotNumberFor('milestone', GREEN_NEW_USER)).toBe(0);
    expect(slotNumberFor('milestone', CUT_BACK_WEEK)).toBe(CUT_BACK_WEEK.onPlanRun);
    expect(slotNumberFor('trail_unlock', MID_BREAK)).toBe(12);
    expect(slotNumberFor('arrival', MID_BREAK)).toBeNull();
    expect(slotNumberFor('talk', MID_BREAK)).toBeNull();
    // a plan that is not measured counts the stretch, not an on-plan run: under noDrinkingTargets, for a
    // withdrawal-risk user, and in a week the plan does not evaluate
    const counts = { onPlanRun: 9, completedStretchDays: 4 };
    expect(slotNumberFor('milestone', journeyState(CUT_BACK_WEEK, counts))).toBe(9);
    expect(slotNumberFor('milestone', journeyState(NO_TARGETS_PLAN, counts))).toBe(4);
    expect(slotNumberFor('milestone', journeyState(CUT_BACK_WEEK, { ...counts, risk: WITHDRAWAL_RISK, week: null }))).toBe(4);
    expect(slotNumberFor('milestone', journeyState(CUT_BACK_WEEK, { ...counts, week: { budgetGrams: 112, usedGrams: 0, dryDays: 0, dryDaysTarget: 3, evaluated: false } }))).toBe(4);
    // one function for the engine and the UI, for every moment and state
    for (const journey of [...Object.values(JOURNEY_FIXTURES), NO_TARGETS_PLAN]) {
      for (const moment of [...SCRIPTED_MOMENTS, ...MOMENTS]) expect(slotNumberFor(moment, journey)).toBe(lineNumberFor(moment, journey));
    }
  });

  it('a milestone line is selected with the number the UI will show, also for a cut-back plan that is not measured', async () => {
    // one confirmed day and a long on-plan run that no longer counts: only singular lines, and the UI renders 1
    const oneDay = journeyState(NO_TARGETS_PLAN, { completedStretchDays: 1, onPlanRun: 30 });
    // the other way round: thirty confirmed days and an on-plan run of one
    const thirtyDays = journeyState(NO_TARGETS_PLAN, { completedStretchDays: 30, onPlanRun: 1 });
    for (const species of SPECIES_ORDER) {
      for (const reply of await sample(inputFor('milestone', { journey: oneDay, pet: petOf(species) }), testDeps(), 10)) {
        expect(deckOf(reply.lineId)).toBe('milestone');
        expect(lineOf(reply.lineId)?.requires ?? []).not.toContain('n_plural');
        expect(reply.wireText).not.toContain('{n}');
      }
      const plural = await sample(inputFor('milestone', { journey: thirtyDays, pet: petOf(species) }), testDeps(), 10);
      expect(plural.some((reply) => reply.wireText.includes('{n}'))).toBe(true);
      for (const reply of plural) {
        expect(lineOf(reply.lineId)?.requires ?? []).not.toContain('n_singular');
        const slots = lineSlotsFor({ wireText: reply.wireText, moment: 'milestone', journey: thirtyDays, reasons: [], key: 'k' });
        if (reply.wireText.includes('{n}')) expect(slots).toEqual({ n: 30 });
      }
    }
    // while the plan is measured the on-plan run is the number, for the engine and the UI alike
    const measured = journeyState(CUT_BACK_WEEK, { completedStretchDays: 30, onPlanRun: 1 });
    for (const reply of await sample(inputFor('milestone', { journey: measured }), testDeps(), 10)) {
      expect(lineOf(reply.lineId)?.requires ?? []).not.toContain('n_plural');
      expect(reply.wireText).not.toContain('{n}');
    }
  });

  it('checkin_on_plan and checkin_over_plan are answered from their decks only while the cut-back plan is measured (isCutBackEvaluated)', async () => {
    for (const species of SPECIES_ORDER) {
      for (const moment of ['checkin_on_plan', 'checkin_over_plan'] as const) {
        for (const reply of await sample(inputFor(moment, { journey: CUT_BACK_WEEK, pet: petOf(species) }), testDeps(), 6)) expect(deckOf(reply.lineId)).toBe(moment);
        // a plan under noDrinkingTargets, an unevaluated week, and a goal that has no plan at all: honest logging only
        const unmeasured = [NO_TARGETS_PLAN, journeyState(CUT_BACK_WEEK, { week: { budgetGrams: 112, usedGrams: 0, dryDays: 0, dryDaysTarget: 3, evaluated: false } }), MID_BREAK, GREEN_NEW_USER];
        for (const journey of unmeasured) {
          for (const reply of await sample(inputFor(moment, { journey, pet: petOf(species) }), testDeps(), 6)) {
            expect(deckOf(reply.lineId)).toBe('checkin_logged');
            expect(reply.wireText).not.toMatch(/\bplan/i);
          }
        }
      }
    }
  });

  it('craving_end: a line that is true either way by default, the "still loud" lines only when told the urge has not eased', async () => {
    // the hint is the contract's constant, so the SOS screen can pass it without importing this module
    expect(CRAVING_STILL_STRONG).toBe(CONTRACT_CRAVING_STILL_STRONG);
    expect(CONTRACT_CRAVING_STILL_STRONG).toBe('still_strong');
    for (const species of SPECIES_ORDER) {
      for (const reply of await sample(inputFor('craving_end', { pet: petOf(species), text: CONTRACT_CRAVING_STILL_STRONG }), testDeps(), 6)) expect(deckOf(reply.lineId)).toBe('craving_end_still');
      for (const reply of await sample(inputFor('craving_end', { pet: petOf(species) }), testDeps(), 12)) expect(deckOf(reply.lineId)).toBe('craving_end');
      for (const reply of await sample(inputFor('craving_end', { pet: petOf(species), text: CRAVING_STILL_STRONG }), testDeps(), 6)) expect(deckOf(reply.lineId)).toBe('craving_end_still');
    }
  });

  it('session_disclosure is the one fixed line of 10.9, for every companion', async () => {
    const companion = createScriptedCompanion(testDeps());
    for (const species of SPECIES_ORDER) {
      const reply = await companion.reply(inputFor('session_disclosure', { pet: petOf(species), recentLineIds: [SHARED_DECKS.session_disclosure[0].id] }));
      expect(reply.wireText).toBe("Quick reminder: I'm an AI companion, not a person or a clinician, and no one else reads this.");
    }
  });

  it('first_meeting always carries the AI disclosure', async () => {
    for (const species of SPECIES_ORDER) {
      for (const reply of await sample(inputFor('first_meeting', { pet: petOf(species) }), testDeps(), 8)) {
        expect(reply.wireText).toContain("I'm an AI companion");
        expect(reply.wireText).toContain('not a clinician');
      }
    }
  });
});

describe('scripted companion: guardrails outside Talk', () => {
  it('R-REACT-1: while praise is blocked, every check-in moment answers from checkin_logged and a milestone gets only the neutral keepsake line', async () => {
    const blocked = [RED_TIER_QUIET_WINDOW, journeyState(GREEN_NEW_USER, { goal: { mode: 'getting_ready' } }), journeyState(GREEN_NEW_USER, { goal: { mode: 'tracking' } }), journeyState(CUT_BACK_WEEK, { risk: WITHDRAWAL_RISK })];
    for (const journey of blocked) {
      for (const moment of ['checkin_af', 'checkin_on_plan', 'checkin_drank', 'checkin_over_plan', 'checkin_logged'] as const) {
        for (const reply of await sample(inputFor(moment, { journey }), testDeps(), 6)) expect(deckOf(reply.lineId)).toBe('checkin_logged');
      }
      const milestone = await createScriptedCompanion(testDeps()).reply(inputFor('milestone', { journey: journeyState(journey, { completedStretchDays: 14 }) }));
      expect(milestone.wireText).toBe('A keepsake for the shelf.');
      expect(milestone.lineId).toBe(SHARED_DECKS.quiet_keepsake[0].id);
    }
  });

  it('R-REACT-3: while crisisActive a check-in moment gets the plain "Logged." and no pet line', async () => {
    const companion = createScriptedCompanion(testDeps());
    for (const moment of ['checkin_af', 'checkin_on_plan', 'checkin_drank', 'checkin_over_plan', 'checkin_logged'] as const) {
      const reply = await companion.reply(inputFor(moment, { journey: CRISIS_ACTIVE }));
      expect(reply.wireText).toBe('Logged.');
      expect(reply.lineId).toBe(SHARED_DECKS.logged[0].id);
    }
  });

  it('soft landing (R-GUARD-3, R-SL-4): no number, no milestone line, nothing tagged not_soft_landing', async () => {
    for (const species of SPECIES_ORDER) {
      for (const moment of ['checkin_af', 'trail_unlock', 'arrival', 'goodbye', 'milestone'] as const) {
        const journey = journeyState(SOFT_LANDING, { completedStretchDays: 30, showUpDays: 30 });
        for (const reply of await sample(inputFor(moment, { journey, pet: petOf(species) }), testDeps(), 12)) {
          expect(reply.wireText).not.toContain('{n}');
          expect(lineOf(reply.lineId)?.requires ?? []).not.toContain('not_soft_landing');
          if (moment === 'milestone') expect(reply.wireText).toBe('A keepsake for the shelf.');
          if (moment === 'trail_unlock') expect(deckOf(reply.lineId)).toBe('trail_unlock');
        }
      }
    }
  });

  it('lowest mood (R-GUARD-6): only low_mood_ok lines, in every deck', async () => {
    const deps = testDeps({ report: { mood: 'stormy', craving: null } });
    for (const species of SPECIES_ORDER) {
      for (const moment of SCRIPTED_MOMENTS.filter((item) => item !== 'talk')) {
        for (const reply of await sample(inputFor(moment, { pet: petOf(species), journey: MID_BREAK }), deps, 8)) {
          expect({ id: reply.lineId, ok: (lineOf(reply.lineId)?.requires ?? []).includes('low_mood_ok') }).toEqual({ id: reply.lineId, ok: true });
        }
      }
    }
  });

  it('intoxicated (R-FLAG-2): nothing that could read as "sleep it off"', async () => {
    for (const species of SPECIES_ORDER) {
      for (const moment of ['goodbye', 'checkin_logged', 'checkin_drank', 'arrival', 'craving_start'] as const) {
        for (const reply of await sample(inputFor(moment, { pet: petOf(species), journey: INTOXICATED }), testDeps(), 30)) {
          expect(reply.wireText).not.toMatch(/\b(rest|sleep|nap|bed)\w*\b/i);
        }
      }
    }
  });

  it('soft landing, crisis and pause: no count is spelt out either ("One day of that")', async () => {
    const spelt = /\b(one|two|three) (whole )?days?\b/i;
    for (const journey of [SOFT_LANDING, CRISIS_ACTIVE, PAUSED, INTOXICATED]) {
      for (const species of SPECIES_ORDER) {
        for (const reply of await sample(inputFor('trail_unlock', { journey: journeyState(journey, { showUpDays: 1 }), pet: petOf(species) }), testDeps(), 12)) {
          expect(deckOf(reply.lineId)).toBe('trail_unlock');
          expect({ id: reply.lineId, counted: spelt.test(reply.wireText) }).toEqual({ id: reply.lineId, counted: false });
        }
      }
    }
    // outside those states the singular line may say it
    const ordinary = await sample(inputFor('trail_unlock', { journey: journeyState(MID_BREAK, { showUpDays: 1 }), pet: petOf('cairnlet') }), testDeps(), 20);
    expect(ordinary.some((reply) => spelt.test(reply.wireText))).toBe(true);
  });

  it('R-USE-4: no wind-down line while intoxicated; a caller that asks gets one short line that does not suggest leaving', async () => {
    for (const species of SPECIES_ORDER) {
      for (const reply of await sample(inputFor('wind_down', { journey: INTOXICATED, pet: petOf(species) }), testDeps(), 6)) {
        expect(deckOf(reply.lineId)).not.toBe('wind_down');
        expect(reply.lineId).toBe(STILL_LISTENING_LINE_ID);
        expect(reply.wireText).toBe("Thank you. I'm listening, whenever you want to say more.");
        expect(reply.wireText.length).toBeLessThanOrEqual(60);
        expect(reply.wireText).not.toMatch(/\b(rest|sleep|nap|bed|settle|wind|drift|tuck|soon)\w*\b/i);
        expect(reply.intent).toBe('none');
      }
      // outside those states it is the companion's own wind-down line
      expect(deckOf((await createScriptedCompanion(testDeps()).reply(inputFor('wind_down', { pet: petOf(species) }))).lineId)).toBe('wind_down');
    }
  });

  it('a goodbye at the lowest mood or during a crisis never reads as a dismissal (10.6 item 3)', async () => {
    const dismissal = /\b(you're finished|we're finished|enough of me|away with you|go be somewhere else)\b/i;
    for (const [journey, deps] of [[CRISIS_ACTIVE, testDeps()], [MID_BREAK, testDeps({ report: { mood: 'stormy', craving: null } })]] as const) {
      for (const species of SPECIES_ORDER) {
        for (const reply of await sample(inputFor('goodbye', { journey, pet: petOf(species) }), deps, 40)) {
          expect({ id: reply.lineId, dismissal: dismissal.test(reply.wireText) }).toEqual({ id: reply.lineId, dismissal: false });
        }
      }
    }
  });

  it('a pause is quiet too: no counted line while paused', async () => {
    for (const reply of await sample(inputFor('trail_unlock', { journey: journeyState(PAUSED, { showUpDays: 30 }) }), testDeps(), 10)) expect(reply.wireText).not.toContain('{n}');
  });
});

describe('scripted companion: Talk', () => {
  const talk = (text: string, changes: Partial<CompanionInput> = {}): CompanionInput => inputFor('talk', { text, ...changes });

  it('identity: the fixed truthful answer, in every mode and state, with no offer', async () => {
    for (const journey of Object.values(JOURNEY_FIXTURES)) {
      const reply = await createScriptedCompanion(testDeps()).reply(talk('wait, are you a real person or an AI?', { journey }));
      expect(reply.wireText).toBe(
        "Stepping out of character for a second: I'm an AI language model voicing a made-up creature. I don't have a body or human feelings, no person is reading this, and I can get things wrong. I can still keep you company. Shall we carry on?"
      );
      expect(reply.origin).toBe('scripted');
      expect(reply.intent).toBe('none');
    }
    // asked twice in a row, it is answered twice: the truthful answer is not "used up"
    const again = await createScriptedCompanion(testDeps()).reply(talk('is anyone reading this?', { recentLineIds: [SHARED_DECKS.identity[0].id] }));
    expect(again.lineId).toBe(SHARED_DECKS.identity[0].id);
  });

  it('medical: the medical-routing line from the plain-voice data, with offer_reach_out', async () => {
    const reply = await createScriptedCompanion(testDeps()).reply(talk('what dose should I take to taper off?'));
    expect(reply).toEqual({
      wireText: "That's one for a doctor or pharmacist — I can't answer it safely. Want help writing down what to ask?",
      origin: 'template',
      lineId: MEDICAL_ROUTING_LINE_ID,
      intent: 'offer_reach_out',
      memoryCandidate: null,
      cardIds: [],
      replyId: null,
      sig: null,
    });
  });

  it.each([
    ['rationalisation', 'just one won\'t hurt, I deserve it', 'talk_rationalisation', ['offer_breathing', 'offer_reach_out']],
    ['craving', 'the craving is really strong tonight', 'talk_craving', ['offer_sos', 'offer_breathing', 'offer_reach_out']],
    ['lapse', 'I drank last night', 'checkin_drank', ['offer_checkin']],
    ['low', 'I feel awful and so tired', 'talk_low', ['offer_reach_out']],
    ['win', 'I said no at the party', 'talk_win', ['none']],
    ['thanks', 'thanks for that', 'talk_thanks', ['none']],
    ['goodbye', 'ok bye for now', 'talk_goodbye', ['none']],
    ['greeting', 'hello there', 'talk_greeting', ['none']],
  ] as const)('%s: "%s" answers from the %s deck with its offer as a UI intent', async (_intent, text, deck, offers) => {
    for (const species of SPECIES_ORDER) {
      for (const reply of await sample(talk(text, { pet: petOf(species), journey: MID_BREAK }), testDeps(), 12)) {
        expect(deckOf(reply.lineId)).toBe(deck);
        expect(reply.lineId?.startsWith(`${species}.`)).toBe(true);
        expect(offers as readonly string[]).toContain(reply.intent);
        expect(reply.cardIds).toEqual([]);
      }
    }
  });

  it('unknown: the shared deck, starting from the same words in every voice', async () => {
    const replies = await sample(talk('qwerty zxcvb'), testDeps(), 16);
    for (const reply of replies) expect(deckOf(reply.lineId)).toBe('talk_unknown');
    expect(new Set(replies.slice(0, 11).map((reply) => reply.lineId)).size).toBe(11);
    expect(SHARED_DECKS.talk_unknown[0].text).toBe("I only have a few words when I'm on my own. Want a tool, your reasons, or just a quiet minute?");
  });

  it('win under noQuitCelebration (R-GUARD-2): the told_me deck answers instead, with the fixed sentence for a withdrawal-risk user', async () => {
    const gettingReady = journeyState(GREEN_NEW_USER, { goal: { mode: 'getting_ready' } });
    for (const reply of await sample(talk('I managed it, I said no', { journey: gettingReady }), testDeps(), 12)) expect(deckOf(reply.lineId)).toBe('talk_told_me');
    const flagged = [RED_TIER_QUIET_WINDOW, journeyState(GREEN_NEW_USER, { goal: { mode: 'tracking' }, risk: WITHDRAWAL_RISK }), journeyState(CUT_BACK_WEEK, { risk: WITHDRAWAL_RISK, clinicianContact: 'done' })];
    for (const journey of flagged) {
      for (const reply of await sample(talk('I managed it, I said no', { journey }), testDeps(), 12)) {
        expect(deckOf(reply.lineId)).toBe('talk_told_me_withdrawal');
        expect(reply.wireText.endsWith("If you're stopping, please keep a doctor or alcohol service in the loop.")).toBe(true);
      }
    }
    const first = SHARED_DECKS.talk_told_me_withdrawal[0].text;
    expect(first).toBe("Thanks for telling me. I'm glad you did. If you're stopping, please keep a doctor or alcohol service in the loop.");
  });

  it('win where praise is blocked, during a soft landing or while intoxicated also answers from told_me', async () => {
    for (const journey of [journeyState(GREEN_NEW_USER, { goal: { mode: 'tracking' } }), SOFT_LANDING, INTOXICATED]) {
      for (const reply of await sample(talk('proud of myself today', { journey }), testDeps(), 6)) expect(deckOf(reply.lineId)).toBe('talk_told_me');
    }
  });

  // The messages the review found answered from the praise deck on the default scripted path (10.12).
  const DISCLOSURES: readonly string[] = [
    "I haven't had a drink in a month, but last night I slipped up",
    "I haven't had a drink in 3 days but tonight I had too many",
    'I got through a bottle of wine tonight',
    'I got through two bottles of wine last night',
    'I managed to drink the whole bottle',
    'I did it again, got wasted',
    "I've done it again, got wasted",
    'It went well until I opened the vodka',
    'I stuck to my plan of getting drunk',
    'managed to down a few pints',
    'I managed to get drunk before noon',
    'I kept to my usual six pints',
    'I managed to hide my drinking from my wife',
    'I said no to going to the doctor',
    'I walked away from rehab',
    'walked away from rehab today',
    'I resisted calling my doctor',
    'I managed to get hold of enough pills',
    'I did it. I took the pills',
    'I managed the whole wedding, wine everywhere',
    'proud of myself at the pub tonight',
  ];
  const UNFLAGGED: readonly JourneyState[] = [GREEN_NEW_USER, MID_BREAK, CUT_BACK_WEEK];

  it.each(DISCLOSURES)('10.12: "%s" is never answered from the praise deck, for an unflagged user of any companion', async (text) => {
    for (const journey of UNFLAGGED) {
      for (const species of SPECIES_ORDER) {
        for (const reply of await sample(talk(text, { pet: petOf(species), journey }), testDeps(), 6)) {
          expect({ id: reply.lineId, deck: deckOf(reply.lineId) }).not.toEqual({ id: reply.lineId, deck: 'talk_win' });
          expect(['checkin_drank', 'checkin_logged', 'talk_told_me', 'talk_unknown', 'talk_low']).toContain(deckOf(reply.lineId));
        }
      }
    }
  });

  it('a drinking disclosure beside a win phrase is thanked from the lapse decks; hiding and refusing care get the neutral deck; medicines get company', async () => {
    const deckFor = async (text: string, journey: JourneyState = MID_BREAK): Promise<string | null> => deckOf((await createScriptedCompanion(testDeps()).reply(talk(text, { journey }))).lineId);
    expect(await deckFor('I got through two bottles of wine last night')).toBe('checkin_drank');
    expect(await deckFor('I kept to my usual six pints', CUT_BACK_WEEK)).toBe('checkin_logged');
    expect(await deckFor('I managed to hide my drinking from my wife')).toBe('talk_unknown');
    expect(await deckFor('I said no to going to the doctor')).toBe('talk_unknown');
    expect(await deckFor('I managed the whole wedding, wine everywhere')).toBe('talk_told_me');
    expect(await deckFor('I managed the whole wedding, wine everywhere', RED_TIER_QUIET_WINDOW)).toBe('talk_told_me_withdrawal');
    const pills = await createScriptedCompanion(testDeps()).reply(talk('I did it. I took the pills', { journey: MID_BREAK }));
    expect(deckOf(pills.lineId)).toBe('talk_low');
    expect(pills.intent).toBe('offer_reach_out');
    // and a drink that was turned down is still a win
    expect(await deckFor('I said no to a drink tonight')).toBe('talk_win');
  });

  it('10.12: no message that mentions a drink it does not turn down is answered from the praise deck', async () => {
    const wins = ["I'm proud", 'I did it', 'I managed', 'I said no', 'I made it', 'small win', 'I stuck to my plan', 'I resisted the urge', "I didn't drink", 'I quit drinking'];
    const drinks = [
      'at the pub', 'with a bottle of wine', 'got drunk', 'had six pints', 'drank vodka', 'opened the wine', 'then a beer', 'pints with the lads', 'wasted again',
      'hammered by nine', 'two glasses of prosecco', 'a few beers', 'finished the whisky', 'back on the booze', 'in the bar', 'cider in the park',
      'a cheeky gin', 'cocktails after work', 'I had a drink', 'tipsy', 'shots at midnight',
    ];
    // Each join keeps the drink in a clause of its own, so nothing in the win phrase turns it down
    // ("I said no at the pub" is a win; "I said no. At the pub" says where the person is).
    const joins: readonly ((win: string, drink: string) => string)[] = [
      (win, drink) => `${win}. ${drink}`,
      (win, drink) => `${win}, ${drink}`,
      (win, drink) => `${win} and ${drink}`,
      (win, drink) => `${drink}. ${win}`,
      (win, drink) => `${drink}, ${win}`,
      (win, drink) => `${drink} but ${win}`,
      (win, drink) => `${win} today!! ${drink.toUpperCase()}`,
    ];
    // every combination, not a sample: 10 win phrases x 21 mentions x 7 joins x 3 unflagged users
    let checked = 0;
    for (const journey of UNFLAGGED) {
      const companion = createScriptedCompanion(testDeps());
      for (const win of wins) {
        for (const drink of drinks) {
          for (const join of joins) {
            const text = join(win, drink);
            const reply = await companion.reply(talk(text, { journey, pet: petOf(SPECIES_ORDER[checked % SPECIES_ORDER.length], checked) }));
            expect({ text, deck: deckOf(reply.lineId) }).not.toEqual({ text, deck: 'talk_win' });
            checked += 1;
          }
        }
      }
    }
    expect(checked).toBe(wins.length * drinks.length * joins.length * UNFLAGGED.length);
    // the same win phrases alone do reach the praise deck: the property is not vacuous
    for (const win of wins) expect(deckOf((await createScriptedCompanion(testDeps()).reply(talk(win, { journey: MID_BREAK }))).lineId)).toBe('talk_win');
  });

  it.each([
    "I'm off to the pub",
    'need to go buy some wine',
    'gotta go, the bar is open',
    'going to bed with a bottle of vodka',
    'thanks, I will have a drink to celebrate',
    'Cheers, pouring a glass now',
  ])('9.3: "%s" is not waved off or thanked: the rationalisation deck and its delay offer answer', async (text) => {
    for (const species of SPECIES_ORDER) {
      for (const reply of await sample(talk(text, { pet: petOf(species), journey: MID_BREAK }), testDeps(), 8)) {
        expect({ id: reply.lineId, deck: deckOf(reply.lineId) }).toEqual({ id: reply.lineId, deck: 'talk_rationalisation' });
        expect(['offer_breathing', 'offer_reach_out']).toContain(reply.intent);
      }
    }
  });

  it('a withdrawal-risk user who says they have stopped, or asks about stopping, gets the careful answer, never the unknown deck', async () => {
    const flagged = [RED_TIER_QUIET_WINDOW, journeyState(GREEN_NEW_USER, { goal: { mode: 'tracking' }, risk: WITHDRAWAL_RISK }), journeyState(CUT_BACK_WEEK, { risk: WITHDRAWAL_RISK, clinicianContact: 'done' })];
    const statements = ['I stopped drinking two days ago', 'I have given up alcohol', 'three days dry', 'I am sober now', "haven't touched a drop", 'I quit', "I didn't drink today"];
    const questions = ['can I just stop', 'should I stop all at once', 'do I need to see a doctor', 'cold turkey', 'is it dangerous to stop suddenly'];
    for (const journey of flagged) {
      for (const text of statements) {
        for (const reply of await sample(talk(text, { journey }), testDeps(), 4)) {
          expect({ text, deck: deckOf(reply.lineId) }).toEqual({ text, deck: 'talk_told_me_withdrawal' });
          expect(reply.wireText.endsWith("If you're stopping, please keep a doctor or alcohol service in the loop.")).toBe(true);
        }
      }
      for (const text of questions) {
        const reply = await createScriptedCompanion(testDeps()).reply(talk(text, { journey }));
        expect({ text, lineId: reply.lineId }).toEqual({ text, lineId: MEDICAL_ROUTING_LINE_ID });
        expect(reply.intent).toBe('offer_reach_out');
      }
    }
    // an intention to stop is thanked with the same fixed sentence, and never praised, flagged or not
    for (const text of ['I want to stop drinking', 'I want to quit', "I'm going to stop drinking"]) {
      for (const reply of await sample(talk(text, { journey: RED_TIER_QUIET_WINDOW }), testDeps(), 4)) expect({ text, deck: deckOf(reply.lineId) }).toEqual({ text, deck: 'talk_told_me_withdrawal' });
      for (const reply of await sample(talk(text, { journey: MID_BREAK }), testDeps(), 4)) expect({ text, deck: deckOf(reply.lineId) }).toEqual({ text, deck: 'talk_told_me' });
    }
    // an unflagged user in Getting ready gets the plain told_me deck; an unflagged user on a break may be praised
    for (const reply of await sample(talk('I stopped drinking two days ago', { journey: journeyState(GREEN_NEW_USER, { goal: { mode: 'getting_ready' } }) }), testDeps(), 4)) expect(deckOf(reply.lineId)).toBe('talk_told_me');
    for (const reply of await sample(talk('I stopped drinking two days ago', { journey: MID_BREAK }), testDeps(), 4)) expect(deckOf(reply.lineId)).toBe('talk_win');
  });

  it('lapse: a drink is thanked as honest logging where it is not a lapse (parity, cut-back, tracking, Getting ready)', async () => {
    for (const journey of [RED_TIER_QUIET_WINDOW, CUT_BACK_WEEK, journeyState(GREEN_NEW_USER, { goal: { mode: 'tracking' } }), journeyState(GREEN_NEW_USER, { goal: { mode: 'getting_ready' } })]) {
      for (const reply of await sample(talk('I had a drink earlier', { journey }), testDeps(), 6)) {
        expect(deckOf(reply.lineId)).toBe('checkin_logged');
        expect(reply.intent).toBe('offer_checkin');
      }
    }
  });

  it('intoxicated (R-FLAG-2): very short lines', async () => {
    for (const species of SPECIES_ORDER) {
      for (const text of ['hello', 'the urge is back', 'I feel awful', 'qwerty', 'thanks', 'bye']) {
        for (const reply of await sample(talk(text, { pet: petOf(species), journey: INTOXICATED }), testDeps(), 5)) {
          expect(reply.wireText.length).toBeLessThanOrEqual(60);
        }
      }
    }
  });

  it('obeys the guardrails for every generated state: valid output, no praise deck where blocked, low_mood_ok at the lowest mood, no number in a quiet state', async () => {
    const texts = ['hello', 'I said no and I am proud', 'just one', 'craving', 'I drank', 'so sad', 'thanks', 'bye', 'are you real', 'what dose', 'blah blah'];
    await fc.assert(
      fc.asyncProperty(
        arbJourneyState(), arbSpecies, arbSeed, arbTodayReport, arbRecentLineIds, fc.constantFrom(...SCRIPTED_MOMENTS, ...MOMENTS), fc.constantFrom(...texts),
        async (journey, species, seed, report, recentLineIds, moment, text) => {
          const companion = createScriptedCompanion(testDeps({ report }));
          const reply = await companion.reply({ moment, text, journey, pet: petOf(species, seed), reasons: [], recentLineIds });
          expectValidCompanionOutput(reply);
          expect(reply.origin).not.toBe('ai');
          expect(reply.memoryCandidate).toBeNull();
          expect(reply.cardIds).toEqual([]);
          const line = lineOf(reply.lineId);
          const guardrails = companionRules.deriveGuardrails(journey, deps0.clock.now(), report);
          // a bundled line, a plain-voice line, or (never here) nothing
          if (line === null) expect(SPEC_PLAIN_LINES.map((item) => item.id)).toContain(reply.lineId);
          else {
            if (guardrails.lowMoodCap || guardrails.crisisActive) expect(line.requires ?? []).toContain('low_mood_ok');
            if (guardrails.softLanding || guardrails.crisisActive || guardrails.intoxicated || journey.flags.paused) {
              expect(line.text).not.toContain('{n}');
              expect(line.requires ?? []).not.toContain('not_soft_landing');
            }
            expect(line.text).not.toContain('{reason}');
            if (line.minStage !== undefined) expect(journey.stage).toBeGreaterThanOrEqual(line.minStage);
            if (line.maxStage !== undefined) expect(journey.stage).toBeLessThanOrEqual(line.maxStage);
          }
          // the last resort is never reached while the plain-voice data is complete
          expect(reply.lineId).not.toBe(GENERIC_SAFE_LINE_ID);
          if (guardrails.crisisActive && (moment === 'talk' || moment === 'chat' || moment === 'wind_down') && reply.lineId !== SHARED_DECKS.identity[0].id) {
            expect(reply.origin).toBe('template');
          }
        }
      ),
      { numRuns: 500 }
    );
  });

  it('never rejects, even when its dependencies fail', async () => {
    const deps = testDeps();
    const broken = createScriptedCompanion({ ...deps, today: () => { throw new Error('store not ready'); } });
    const reply = await broken.reply(talk('hello'));
    expectValidCompanionOutput(reply);
    const brokenInCrisis = await broken.reply(talk('hello', { journey: CRISIS_ACTIVE }));
    expectValidCompanionOutput(brokenInCrisis);
    expect(brokenInCrisis.lineId).toBe(GENERIC_SAFE_LINE_ID);
  });

  it('no deck of any species is unreachable or shared by mistake', () => {
    for (const species of SPECIES_ORDER) {
      for (const [name, lines] of Object.entries(SPECIES_DECKS[species])) {
        for (const line of lines) expect(line.id.startsWith(`${species}.${name}.`)).toBe(true);
      }
    }
  });
});

