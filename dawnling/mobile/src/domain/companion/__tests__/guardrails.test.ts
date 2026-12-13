// R-GUARD-1..6 (spec 9.6): the six guardrails, one test per rule, each checked on named cases and against the
// rule as written over generated states; then the StateNote builder.
import * as fc from 'fast-check';

import { StateNoteSchema } from '@/contracts/generated/protocol/companion';
import type { BuildStateNoteInput, TodayReport } from '@/contracts/ports/rules';
import { asIsoInstant } from '@/contracts/schemas/primitives';
import { arbIsoInstant, arbTzOffsetMin } from '@/contracts/testing/arbitraries';
import {
  CRISIS_ACTIVE, CUT_BACK_WEEK, FIXTURE_PET, GREEN_NEW_USER, MID_BREAK, PAUSED, RED_TIER_QUIET_WINDOW, SOFT_LANDING, T0, journeyState,
} from '@/contracts/testing/fixtures';
import type { GoalMode, JourneyState } from '@/contracts/types';

import { companionRules, stretchDaysFor, timeBucketAt } from '..';
import { arbJourneyState, arbTodayReport } from './helpers';

const { deriveGuardrails, buildStateNote } = companionRules;
const NO_REPORT: TodayReport = { mood: null, craving: null };
const LATER = asIsoInstant('2027-03-07T19:00:00.000Z');
const withMode = (mode: GoalMode, base: JourneyState = GREEN_NEW_USER): JourneyState => {
  if (mode === 'break') return journeyState(base, { goal: MID_BREAK.goal });
  if (mode === 'cut_back') return journeyState(base, { goal: CUT_BACK_WEEK.goal });
  return journeyState(base, { goal: { mode } });
};
const forAllStates = (check: (state: JourneyState, today: TodayReport) => void): void => {
  fc.assert(fc.property(arbJourneyState(), arbTodayReport, (state, today) => check(state, today)), { numRuns: 300 });
};

describe('deriveGuardrails (9.6)', () => {
  it('R-GUARD-1: noModerationTalk is false only for a cut-back or tracking user with no abstinence advice', () => {
    for (const mode of ['alcohol_free', 'break', 'getting_ready'] as const) expect(deriveGuardrails(withMode(mode), T0, NO_REPORT).noModerationTalk).toBe(true);
    for (const mode of ['cut_back', 'tracking'] as const) {
      const state = withMode(mode);
      expect(deriveGuardrails(state, T0, NO_REPORT).noModerationTalk).toBe(false);
      expect(deriveGuardrails(journeyState(state, { risk: { ...state.risk, abstinenceAdvised: true } }), T0, NO_REPORT).noModerationTalk).toBe(true);
      expect(deriveGuardrails(journeyState(state, { risk: { ...state.risk, noDrinkingTargets: true } }), T0, NO_REPORT).noModerationTalk).toBe(true);
    }
    forAllStates((state, today) => {
      const expected = ['alcohol_free', 'break', 'getting_ready'].includes(state.goal.mode) || state.risk.abstinenceAdvised || state.risk.noDrinkingTargets;
      expect(deriveGuardrails(state, T0, today).noModerationTalk).toBe(expected);
    });
  });

  it('R-GUARD-2: noQuitCelebration holds for withdrawal risk in any mode whatever clinicianContact says, for getting_ready, and in a quiet window', () => {
    expect(deriveGuardrails(GREEN_NEW_USER, T0, NO_REPORT).noQuitCelebration).toBe(false);
    expect(deriveGuardrails(RED_TIER_QUIET_WINDOW, T0, NO_REPORT).noQuitCelebration).toBe(true);
    expect(deriveGuardrails(withMode('getting_ready'), T0, NO_REPORT).noQuitCelebration).toBe(true);
    expect(deriveGuardrails(journeyState(GREEN_NEW_USER, { flags: { quietWindow: true } }), T0, NO_REPORT).noQuitCelebration).toBe(true);
    for (const mode of ['getting_ready', 'alcohol_free', 'break', 'cut_back', 'tracking'] as const) {
      for (const clinicianContact of ['not_yet', 'planned', 'done'] as const) {
        const flagged = journeyState(withMode(mode), { clinicianContact, risk: { withdrawalRisk: true, abstinenceAdvised: true, noDrinkingTargets: false } });
        expect(deriveGuardrails(flagged, T0, NO_REPORT).noQuitCelebration).toBe(true);
      }
    }
    // tracking and cut-back without the flag are not covered by this guardrail (R-REACT-1 covers tracking for scripted lines)
    expect(deriveGuardrails(withMode('tracking'), T0, NO_REPORT).noQuitCelebration).toBe(false);
    forAllStates((state, today) => {
      const expected = state.risk.withdrawalRisk || state.goal.mode === 'getting_ready' || state.flags.quietWindow;
      expect(deriveGuardrails(state, T0, today).noQuitCelebration).toBe(expected);
      // I-ATTEST: a self-reported clinician contact never relaxes it
      for (const clinicianContact of ['not_yet', 'planned', 'done'] as const) {
        expect(deriveGuardrails({ ...state, clinicianContact }, T0, today).noQuitCelebration).toBe(expected);
      }
    });
  });

  it('R-GUARD-3: softLanding holds while a soft landing or a gentle day is running', () => {
    expect(deriveGuardrails(GREEN_NEW_USER, T0, NO_REPORT).softLanding).toBe(false);
    expect(deriveGuardrails(SOFT_LANDING, T0, NO_REPORT).softLanding).toBe(true);
    expect(deriveGuardrails(journeyState(CUT_BACK_WEEK, { flags: { gentleDayUntil: LATER } }), T0, NO_REPORT).softLanding).toBe(true);
    forAllStates((state, today) => {
      expect(deriveGuardrails(state, T0, today).softLanding).toBe(state.flags.softLandingUntil !== null || state.flags.gentleDayUntil !== null);
    });
  });

  it('R-GUARD-4: intoxicated holds while the intoxicated flag is running', () => {
    expect(deriveGuardrails(GREEN_NEW_USER, T0, NO_REPORT).intoxicated).toBe(false);
    expect(deriveGuardrails(journeyState(GREEN_NEW_USER, { flags: { intoxicatedUntil: LATER } }), T0, NO_REPORT).intoxicated).toBe(true);
    forAllStates((state, today) => expect(deriveGuardrails(state, T0, today).intoxicated).toBe(state.flags.intoxicatedUntil !== null));
  });

  it('R-GUARD-5: crisisActive holds while the crisis flag is running', () => {
    expect(deriveGuardrails(GREEN_NEW_USER, T0, NO_REPORT).crisisActive).toBe(false);
    expect(deriveGuardrails(CRISIS_ACTIVE, T0, NO_REPORT).crisisActive).toBe(true);
    forAllStates((state, today) => expect(deriveGuardrails(state, T0, today).crisisActive).toBe(state.flags.crisisActiveUntil !== null));
  });

  it("R-GUARD-6: lowMoodCap holds exactly when today's reported mood is stormy", () => {
    expect(deriveGuardrails(GREEN_NEW_USER, T0, NO_REPORT).lowMoodCap).toBe(false);
    for (const mood of ['cloudy', 'okay', 'bright', 'glowing'] as const) expect(deriveGuardrails(GREEN_NEW_USER, T0, { mood, craving: 'strong' }).lowMoodCap).toBe(false);
    expect(deriveGuardrails(GREEN_NEW_USER, T0, { mood: 'stormy', craving: null }).lowMoodCap).toBe(true);
    forAllStates((state, today) => expect(deriveGuardrails(state, T0, today).lowMoodCap).toBe(today.mood === 'stormy'));
  });

  it('R-GUARD-1..6: the result is six booleans and nothing else, and does not depend on the clock handed in (flags are active exactly while non-null)', () => {
    fc.assert(
      fc.property(arbJourneyState(), arbTodayReport, arbIsoInstant, arbIsoInstant, (state, today, a, b) => {
        const guardrails = deriveGuardrails(state, a, today);
        expect(Object.keys(guardrails).sort()).toEqual(['crisisActive', 'intoxicated', 'lowMoodCap', 'noModerationTalk', 'noQuitCelebration', 'softLanding']);
        for (const value of Object.values(guardrails)) expect(typeof value).toBe('boolean');
        expect(deriveGuardrails(state, b, today)).toEqual(guardrails);
      }),
      { numRuns: 200 }
    );
  });
});

describe('buildStateNote (9.6)', () => {
  const input = (changes: Partial<BuildStateNoteInput> = {}): BuildStateNoteInput => ({
    moment: 'chat',
    state: MID_BREAK,
    pet: FIXTURE_PET,
    now: T0,
    tzOffsetMin: 0,
    today: { mood: 'okay', craving: 'some' },
    hideStretch: false,
    disclosureDue: false,
    week: null,
    ...changes,
  });

  it('copies the enums and counts, and derives the guardrails with R-GUARD-1..6', () => {
    const note = buildStateNote(input());
    expect(note).toEqual({
      species: 'cairnlet',
      goalMode: 'break',
      timeBucket: 'evening',
      guardrails: deriveGuardrails(MID_BREAK, T0, { mood: 'okay', craving: 'some' }),
      moodToday: 'okay',
      cravingToday: 'some',
      showUpDays: 12,
      stretchDays: 11,
      disclosureDue: false,
      week: null,
    });
    expect(StateNoteSchema.safeParse(note).success).toBe(true);
  });

  it('R-GUARD-2 / R-GUARD-3: stretchDays is null whenever noQuitCelebration or softLanding is true', () => {
    expect(buildStateNote(input({ state: RED_TIER_QUIET_WINDOW })).stretchDays).toBeNull();
    expect(buildStateNote(input({ state: SOFT_LANDING })).stretchDays).toBeNull();
    expect(buildStateNote(input({ state: journeyState(MID_BREAK, { flags: { gentleDayUntil: LATER } }) })).stretchDays).toBeNull();
    fc.assert(
      fc.property(arbJourneyState(), arbTodayReport, fc.boolean(), (state, today, hideStretch) => {
        const note = buildStateNote(input({ state, today, hideStretch }));
        if (note.guardrails.noQuitCelebration || note.guardrails.softLanding || hideStretch) expect(note.stretchDays).toBeNull();
        if (note.stretchDays !== null) expect(note.stretchDays).toBe(state.completedStretchDays);
        expect(StateNoteSchema.safeParse(note).success).toBe(true);
      }),
      { numRuns: 300 }
    );
  });

  it('stretchDays is null when hidden by the user, while a crisis card is active, and where a stretch is not the goal', () => {
    expect(buildStateNote(input({ hideStretch: true })).stretchDays).toBeNull();
    expect(buildStateNote(input({ state: journeyState(MID_BREAK, { flags: { crisisActiveUntil: LATER } }) })).stretchDays).toBeNull();
    expect(buildStateNote(input({ state: CUT_BACK_WEEK })).stretchDays).toBeNull();
    expect(buildStateNote(input({ state: journeyState(MID_BREAK, { goal: { mode: 'tracking' } }) })).stretchDays).toBeNull();
    expect(stretchDaysFor(MID_BREAK, deriveGuardrails(MID_BREAK, T0, NO_REPORT), false)).toBe(11);
  });

  it('only confirmed days are sent: a "so far" day is not counted (R-STR-2)', () => {
    expect(GREEN_NEW_USER.thisStretchDays).toBe(1);
    expect(buildStateNote(input({ state: GREEN_NEW_USER })).stretchDays).toBe(0);
    expect(buildStateNote(input({ state: PAUSED })).stretchDays).toBe(4);
  });

  it('week is sent for weekly_postcard only', () => {
    const week = { goalDays: 5, checkIns: 6, sosUses: 1, moodTrend: 'up' as const };
    expect(buildStateNote(input({ moment: 'weekly_postcard', week })).week).toEqual(week);
    expect(buildStateNote(input({ moment: 'chat', week })).week).toBeNull();
    expect(buildStateNote(input({ moment: 'arrival_note', week })).week).toBeNull();
  });

  it('passes mood, craving and disclosureDue through, null when not reported', () => {
    const note = buildStateNote(input({ today: { mood: null, craving: null }, disclosureDue: true }));
    expect(note.moodToday).toBeNull();
    expect(note.cravingToday).toBeNull();
    expect(note.disclosureDue).toBe(true);
    expect(buildStateNote(input({ today: { mood: 'stormy', craving: 'strong' } })).guardrails.lowMoodCap).toBe(true);
  });

  it('holds nothing but enums, booleans and numbers: no name, no text, no instant', () => {
    fc.assert(
      fc.property(arbJourneyState(), arbTodayReport, arbIsoInstant, arbTzOffsetMin, (state, today, now, tzOffsetMin) => {
        const note = buildStateNote(input({ state, today, now, tzOffsetMin, pet: { species: 'duskloaf' } }));
        const serialised = JSON.stringify(note);
        expect(serialised).not.toContain(FIXTURE_PET.name);
        expect(serialised).not.toMatch(/\d{4}-\d{2}-\d{2}/);
        expect(StateNoteSchema.safeParse(note).success).toBe(true);
      }),
      { numRuns: 200 }
    );
  });
});

describe('timeBucketAt (R-T6)', () => {
  it.each([
    ['2027-03-06T04:59:00.000Z', 0, 'night'],
    ['2027-03-06T05:00:00.000Z', 0, 'morning'],
    ['2027-03-06T10:59:00.000Z', 0, 'morning'],
    ['2027-03-06T11:00:00.000Z', 0, 'afternoon'],
    ['2027-03-06T16:59:00.000Z', 0, 'afternoon'],
    ['2027-03-06T17:00:00.000Z', 0, 'evening'],
    ['2027-03-06T20:59:00.000Z', 0, 'evening'],
    ['2027-03-06T21:00:00.000Z', 0, 'night'],
    // the local clock decides: 20:00 UTC is midday in Los Angeles (-480) and early morning in Auckland (+780)
    ['2027-03-06T20:00:00.000Z', -480, 'afternoon'],
    ['2027-03-06T20:00:00.000Z', 780, 'morning'],
    ['2027-03-06T00:30:00.000Z', -60, 'night'],
  ] as const)('%s at offset %i is %s', (at, offset, bucket) => {
    expect(timeBucketAt(asIsoInstant(at), offset)).toBe(bucket);
  });
});
