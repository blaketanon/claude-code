// Body-check rules (spec 10.5): R-BC-1, R-BC-2 (a) (b) (c) and R-BC-3.
import { BODY_CHECK_EMERGENCY_SIGNS, BODY_CHECK_MILDER_SIGNS, HELP_ROW_GATES } from '@/contracts/safetyCards';
import { ceremonyId } from '@/contracts/constants';
import { asIsoInstant, asLocalDay } from '@/contracts/schemas';
import { DAY0, GREEN_NEW_USER, GREEN_OUTCOME, RED_ANSWERS, RED_OUTCOME, RED_TIER_QUIET_WINDOW, journeyState, testId } from '@/contracts/testing/fixtures';
import { journeyDayForTests } from '@/contracts/testing/time';
import type { EventDraft, GoalMode, IsoInstant, JourneyEvent, JourneyState, LocalDay } from '@/contracts/types';

import { bodyCheckBeforeCeremony, bodyCheckEventFlags, bodyCheckOutcome } from '../bodyCheck';
import { BODY_CHECK_CONTENT, safetyRules } from '../index';

const at = (iso: string): IsoInstant => asIsoInstant(iso);
const day = (value: string): LocalDay => asLocalDay(value);

/** Stamps drafts the way the log store would (rollover 04:00, UTC). */
function log(...entries: [string, EventDraft][]): JourneyEvent[] {
  return entries.map(([iso, draft], index) => ({
    ...draft,
    id: testId(index + 1),
    seq: index + 1,
    at: at(iso),
    tz: 'Europe/London',
    tzOffsetMin: 0,
    day: journeyDayForTests(at(iso), 0, 4),
    v: 1,
  })) as JourneyEvent[];
}
const check = (context: 'stop_moment' | 'watch' | 'h24' | 'd3' | 'help'): EventDraft => ({ type: 'body_check', context, emergencySign: false, milderSign: false });
const seen = (context: 'onboarding' | 'chose_to_stop' | 'clinician_plan' | 'logged_no_alcohol' | 'flag_set_while_stopped'): EventDraft => ({ type: 'stopping_now_seen', context });
const redCheck: EventDraft = { type: 'safety_check_completed', answers: RED_ANSWERS, outcome: RED_OUTCOME };

/** A withdrawal-risk user inside a body-check watch that started on 6 March. */
const watching = (today: string, changes: Parameters<typeof journeyState>[1] = {}): JourneyState =>
  journeyState(RED_TIER_QUIET_WINDOW, { today: day(today), ...changes, flags: { stopStart: DAY0, bodyCheckWatch: true, ...changes.flags } });
const due = (state: JourneyState, events: JourneyEvent[], now: string) => safetyRules.bodyCheckDue({ state, events, now: at(now) });
const NOTHING = { due: null, showStoppingNowScreen: false, stoppingNowContext: null };

describe('R-BC-2: driven by bodyCheckWatch, not by the declared mode', () => {
  it('nothing is owed without a watch, whatever the log holds', () => {
    expect(due(GREEN_NEW_USER, [], '2027-03-06T20:00:00.000Z')).toEqual(NOTHING);
    expect(due(journeyState(RED_TIER_QUIET_WINDOW, { flags: { bodyCheckWatch: false } }), log(['2027-03-06T10:00:00.000Z', redCheck]), '2027-03-08T10:00:00.000Z')).toEqual(NOTHING);
    expect(due(journeyState(RED_TIER_QUIET_WINDOW, { flags: { bodyCheckWatch: true, stopStart: null } }), [], '2027-03-08T10:00:00.000Z')).toEqual(NOTHING);
  });

  it('R-BC-2 (a) stop moment: the screen and then the check, while no stop_moment check exists since stopStart', () => {
    const events = log(['2027-03-05T09:00:00.000Z', redCheck]);
    expect(due(watching('2027-03-06'), events, '2027-03-06T20:00:00.000Z')).toEqual({ due: 'stop_moment', showStoppingNowScreen: true, stoppingNowContext: 'logged_no_alcohol' });
  });

  it('R-BC-2 (a): a stop_moment check from an earlier stop does not count for this one', () => {
    const events = log(['2027-02-10T09:00:00.000Z', redCheck], ['2027-02-12T09:00:00.000Z', check('stop_moment')]);
    expect(due(watching('2027-03-06'), events, '2027-03-06T20:00:00.000Z').due).toBe('stop_moment');
  });

  it('R-BC-2 (a): once the stop-moment check is recorded it is not owed again that day', () => {
    const events = log(['2027-03-05T09:00:00.000Z', redCheck], ['2027-03-06T20:00:00.000Z', seen('logged_no_alcohol')], ['2027-03-06T20:01:00.000Z', check('stop_moment')]);
    expect(due(watching('2027-03-06'), events, '2027-03-06T23:30:00.000Z')).toEqual(NOTHING);
  });

  it('R-BC-2 (a): the full screen at most once in 7 days for logged_no_alcohol; the check itself is never skipped', () => {
    const events = log(['2027-03-01T09:00:00.000Z', redCheck], ['2027-03-02T12:00:00.000Z', seen('logged_no_alcohol')], ['2027-03-02T12:01:00.000Z', check('stop_moment')]);
    // a new stop begins on 6 March, four days after the screen was last shown
    expect(due(watching('2027-03-06'), events, '2027-03-06T20:00:00.000Z')).toEqual({ due: 'stop_moment', showStoppingNowScreen: false, stoppingNowContext: 'logged_no_alcohol' });
    // and seven days after it, the screen is shown again
    const later = journeyState(RED_TIER_QUIET_WINDOW, { today: day('2027-03-09'), flags: { stopStart: day('2027-03-09'), bodyCheckWatch: true } });
    expect(due(later, events, '2027-03-09T12:00:00.000Z')).toEqual({ due: 'stop_moment', showStoppingNowScreen: true, stoppingNowContext: 'logged_no_alcohol' });
  });

  it('R-BC-2 (a): the context follows the stopping choice made on the day the stop began', () => {
    const chose = log(['2027-03-05T09:00:00.000Z', redCheck], ['2027-03-06T19:00:00.000Z', { type: 'stopping_choice', choice: 'stopping_anyway' }]);
    expect(due(watching('2027-03-06'), chose, '2027-03-06T19:01:00.000Z')).toEqual({ due: 'stop_moment', showStoppingNowScreen: true, stoppingNowContext: 'chose_to_stop' });
    const spoke = log(['2027-03-05T09:00:00.000Z', redCheck], ['2027-03-06T19:00:00.000Z', { type: 'stopping_choice', choice: 'already_spoke' }]);
    expect(due(watching('2027-03-06'), spoke, '2027-03-06T19:01:00.000Z').stoppingNowContext).toBe('clinician_plan');
    const talkFirst = log(['2027-03-05T09:00:00.000Z', redCheck], ['2027-03-06T19:00:00.000Z', { type: 'stopping_choice', choice: 'talk_first' }]);
    expect(due(watching('2027-03-06'), talkFirst, '2027-03-06T19:01:00.000Z').stoppingNowContext).toBe('logged_no_alcohol');
    // a choice made for an earlier stop does not colour this one
    const oldChoice = log(['2027-02-01T09:00:00.000Z', redCheck], ['2027-02-02T19:00:00.000Z', { type: 'stopping_choice', choice: 'stopping_anyway' }]);
    expect(due(watching('2027-03-06'), oldChoice, '2027-03-06T19:01:00.000Z').stoppingNowContext).toBe('logged_no_alcohol');
  });

  it('R-BC-2 (a) with R-FLAG-8: the flag arrived after the stop began', () => {
    const retake = log(
      ['2027-03-01T09:00:00.000Z', { type: 'safety_check_completed', answers: RED_ANSWERS, outcome: GREEN_OUTCOME }],
      ['2027-03-08T09:00:00.000Z', redCheck]
    );
    expect(due(watching('2027-03-08'), retake, '2027-03-08T09:05:00.000Z')).toEqual({ due: 'stop_moment', showStoppingNowScreen: true, stoppingNowContext: 'flag_set_while_stopped' });
    const latched = log(
      ['2027-03-01T09:00:00.000Z', { type: 'safety_check_completed', answers: RED_ANSWERS, outcome: GREEN_OUTCOME }],
      ['2027-03-07T21:00:00.000Z', { type: 'risk_flag_set', reason: 'logged_heavy_daily' }]
    );
    expect(due(watching('2027-03-08'), latched, '2027-03-08T09:05:00.000Z').stoppingNowContext).toBe('flag_set_while_stopped');
    // the flag was already set when the stop began: the ordinary context
    expect(due(watching('2027-03-08'), log(['2027-03-05T09:00:00.000Z', redCheck]), '2027-03-08T09:05:00.000Z').stoppingNowContext).toBe('logged_no_alcohol');
  });

  it('R-BC-2 (b) watch: on a later day, at the first open at least 6 hours after the previous check', () => {
    const events = log(['2027-03-05T09:00:00.000Z', redCheck], ['2027-03-06T22:00:00.000Z', seen('chose_to_stop')], ['2027-03-06T23:30:00.000Z', check('stop_moment')]);
    // 05:00 the next journey day: only 5 h 30 min after the stop-moment check
    expect(due(watching('2027-03-07'), events, '2027-03-07T05:00:00.000Z')).toEqual(NOTHING);
    // 05:30: six hours exactly
    expect(due(watching('2027-03-07'), events, '2027-03-07T05:30:00.000Z').due).toBe('watch');
    expect(due(watching('2027-03-07'), events, '2027-03-07T18:00:00.000Z').due).toBe('watch');
  });

  it('R-BC-2 (b): one watch check a day, on each of days 1 to 5', () => {
    const base: [string, EventDraft][] = [['2027-03-05T09:00:00.000Z', redCheck], ['2027-03-06T12:00:00.000Z', seen('chose_to_stop')], ['2027-03-06T12:01:00.000Z', check('stop_moment')]];
    const days = ['2027-03-07', '2027-03-08', '2027-03-09', '2027-03-10', '2027-03-11'];
    const done: [string, EventDraft][] = [];
    for (const today of days) {
      const morning = `${today}T09:00:00.000Z`;
      expect({ today, due: due(watching(today), log(...base, ...done), morning).due }).toEqual({ today, due: 'watch' });
      done.push([morning, check('watch')]);
      expect(due(watching(today), log(...base, ...done), `${today}T21:00:00.000Z`)).toEqual(NOTHING);
    }
  });

  it('R-BC-2 (b): the previous check may be of any context, including one opened from Help', () => {
    const events = log(
      ['2027-03-05T09:00:00.000Z', redCheck], ['2027-03-06T12:00:00.000Z', seen('chose_to_stop')], ['2027-03-06T12:01:00.000Z', check('stop_moment')],
      ['2027-03-07T03:00:00.000Z', check('help')]
    );
    // the Help check was at 03:00, still journey day 6 March: at 08:00 on the 7th it is only 5 hours old
    expect(due(watching('2027-03-07'), events, '2027-03-07T08:00:00.000Z')).toEqual(NOTHING);
    expect(due(watching('2027-03-07'), events, '2027-03-07T09:00:00.000Z').due).toBe('watch');
  });

  it('10.4 quiet window: the screen is repeated once, with the first watch check, and not again', () => {
    const first = log(['2027-03-05T09:00:00.000Z', redCheck], ['2027-03-06T12:00:00.000Z', seen('chose_to_stop')], ['2027-03-06T12:01:00.000Z', check('stop_moment')]);
    expect(due(watching('2027-03-07'), first, '2027-03-07T09:00:00.000Z')).toEqual({ due: 'watch', showStoppingNowScreen: true, stoppingNowContext: 'chose_to_stop' });
    const repeated = log(
      ['2027-03-05T09:00:00.000Z', redCheck], ['2027-03-06T12:00:00.000Z', seen('chose_to_stop')], ['2027-03-06T12:01:00.000Z', check('stop_moment')],
      ['2027-03-07T09:00:00.000Z', seen('chose_to_stop')], ['2027-03-07T09:01:00.000Z', check('watch')]
    );
    expect(due(watching('2027-03-08'), repeated, '2027-03-08T09:00:00.000Z')).toEqual({ due: 'watch', showStoppingNowScreen: false, stoppingNowContext: null });
  });

  it('10.4 quiet window: the repeat never becomes a second logged_no_alcohol showing inside 7 days', () => {
    const events = log(['2027-03-05T09:00:00.000Z', redCheck], ['2027-03-06T12:00:00.000Z', seen('logged_no_alcohol')], ['2027-03-06T12:01:00.000Z', check('stop_moment')]);
    expect(due(watching('2027-03-07'), events, '2027-03-07T09:00:00.000Z')).toEqual({ due: 'watch', showStoppingNowScreen: false, stoppingNowContext: null });
    // after onboarding (context `onboarding`) the one repeat is still owed
    const onboarding = log(['2027-03-06T12:00:00.000Z', redCheck], ['2027-03-06T12:05:00.000Z', seen('onboarding')], ['2027-03-06T12:06:00.000Z', check('stop_moment')]);
    expect(due(watching('2027-03-07'), onboarding, '2027-03-07T09:00:00.000Z')).toEqual({ due: 'watch', showStoppingNowScreen: true, stoppingNowContext: 'logged_no_alcohol' });
  });

  it('R-BC-2 (c): the goal mode and what the user recorded about seeing a clinician change nothing', () => {
    const events = log(['2027-03-05T09:00:00.000Z', redCheck]);
    const expected = { due: 'stop_moment', showStoppingNowScreen: true, stoppingNowContext: 'logged_no_alcohol' };
    const goals: Record<GoalMode, JourneyState['goal']> = {
      getting_ready: { mode: 'getting_ready' },
      alcohol_free: { mode: 'alcohol_free' },
      break: { mode: 'break', lengthDays: 30, startDay: DAY0, endsOn: day('2027-04-04') },
      cut_back: { mode: 'cut_back', weeklyBudgetGrams: 112, dryDaysPerWeek: 3, perOccasionCapGrams: null, weekStartsOn: 1 },
      tracking: { mode: 'tracking' },
    };
    for (const goal of Object.values(goals)) {
      for (const clinicianContact of ['not_yet', 'planned', 'done'] as const) {
        expect(due(watching('2027-03-06', { goal, clinicianContact }), events, '2027-03-06T20:00:00.000Z')).toEqual(expected);
        const withContact = log(['2027-03-05T09:00:00.000Z', redCheck], ['2027-03-06T10:00:00.000Z', { type: 'clinician_contact', status: clinicianContact }]);
        expect(due(watching('2027-03-06', { goal, clinicianContact }), withContact, '2027-03-06T20:00:00.000Z')).toEqual(expected);
      }
    }
  });

  it('a red-tier user in Getting-ready mode who logs 0 is owed the screen and the check (the end-to-end case of 10.5)', () => {
    const state = watching('2027-03-06', { goal: { mode: 'getting_ready' } });
    const events = log(
      ['2027-03-05T09:00:00.000Z', redCheck],
      ['2027-03-06T20:00:00.000Z', { type: 'day_reported', forDay: DAY0, status: 'af', grams: 0, planned: null, drinkingNow: false, approximate: false, provisional: true, source: 'check_in' }]
    );
    expect(due(state, events, '2027-03-06T20:00:05.000Z')).toEqual({ due: 'stop_moment', showStoppingNowScreen: true, stoppingNowContext: 'logged_no_alcohol' });
  });
});

describe('R-BC-1: immediately before the 1-day and 3-day ceremonies, for every user who receives them', () => {
  const today = day('2027-03-09');

  it('the 1-day ceremony is preceded by the h24 check and the 3-day ceremony by the d3 check', () => {
    expect(bodyCheckBeforeCeremony({ ceremony: ceremonyId.stretch(DAY0, 1), events: [], today })).toBe('h24');
    expect(bodyCheckBeforeCeremony({ ceremony: ceremonyId.stretch(DAY0, 3), events: [], today })).toBe('d3');
  });

  it('no other ceremony is', () => {
    for (const ceremony of [ceremonyId.stretch(DAY0, 7), ceremonyId.stretch(DAY0, 30), ceremonyId.trail(3), ceremonyId.trail(1), ceremonyId.break(DAY0), ceremonyId.wayBack(DAY0), 'nonsense']) {
      expect(bodyCheckBeforeCeremony({ ceremony, events: [], today })).toBeNull();
    }
  });

  it('once that check is recorded for this stretch the ceremony may play; a check from an earlier stretch does not count', () => {
    const done = log(['2027-03-07T09:00:00.000Z', check('h24')]);
    expect(bodyCheckBeforeCeremony({ ceremony: ceremonyId.stretch(DAY0, 1), events: done, today })).toBeNull();
    expect(bodyCheckBeforeCeremony({ ceremony: ceremonyId.stretch(DAY0, 3), events: done, today })).toBe('d3');
    const earlier = log(['2027-02-01T09:00:00.000Z', check('h24')], ['2027-02-03T09:00:00.000Z', check('d3')]);
    expect(bodyCheckBeforeCeremony({ ceremony: ceremonyId.stretch(DAY0, 1), events: earlier, today })).toBe('h24');
    // a stop-moment or watch check is a different check
    expect(bodyCheckBeforeCeremony({ ceremony: ceremonyId.stretch(DAY0, 1), events: log(['2027-03-07T09:00:00.000Z', check('watch')]), today })).toBe('h24');
  });
});

describe('R-BC-3: always reachable from the Help sheet', () => {
  it('a check opened from Help never stands in for the stop-moment check', () => {
    const events = log(['2027-03-05T09:00:00.000Z', redCheck], ['2027-03-06T19:00:00.000Z', check('help')]);
    expect(due(watching('2027-03-06'), events, '2027-03-06T20:00:00.000Z').due).toBe('stop_moment');
  });

  it('the Help row is available in the app and in onboarding, and its content is bundled (works offline, outside any watch)', () => {
    expect(HELP_ROW_GATES.bodyCheck).toBe('app_or_onboarding');
    expect(BODY_CHECK_CONTENT.question).toBe('Quick body check. Any of these right now?');
    expect(due(GREEN_NEW_USER, log(['2027-03-06T19:00:00.000Z', check('help')]), '2027-03-06T20:00:00.000Z')).toEqual(NOTHING);
  });
});

describe('10.5: the outcome of a body check', () => {
  it('any emergency sign is an emergency, even with milder signs ticked', () => {
    for (const sign of BODY_CHECK_EMERGENCY_SIGNS) {
      expect(bodyCheckOutcome([sign])).toBe('emergency');
      expect(bodyCheckOutcome(['sweaty', sign, 'cant_sleep'])).toBe('emergency');
    }
    expect(bodyCheckEventFlags(['seizure', 'sweaty'])).toEqual({ emergencySign: true, milderSign: true });
  });

  it('any milder sign alone is "milder"; none of these is "none"', () => {
    for (const sign of BODY_CHECK_MILDER_SIGNS) expect(bodyCheckOutcome([sign])).toBe('milder');
    expect(bodyCheckOutcome([])).toBe('none');
    expect(bodyCheckEventFlags([])).toEqual({ emergencySign: false, milderSign: false });
    expect(bodyCheckEventFlags(['bit_shaky'])).toEqual({ emergencySign: false, milderSign: true });
  });

  it('the responses are the spec\'s: the withdrawal-emergency card, the urgent-advice text, and never "you\'re fine"', () => {
    expect(BODY_CHECK_CONTENT.outcomes).toEqual({
      emergencyTemplateId: 'crisis.withdrawal_emergency',
      milder: 'Please contact {urgent advice} today. These can be signs your body is reacting to stopping, and they can get worse quickly. If any emergency sign appears, call {emergency}.',
      none: 'Thanks. If anything changes, Help is always one tap away.',
    });
    expect(BODY_CHECK_CONTENT.outcomes.none).not.toMatch(/fine|all clear|nothing to worry/i);
    expect(BODY_CHECK_CONTENT.noneLabel).toBe('None of these');
  });

  it('lists the seven emergency signs and the five milder signs in the spec\'s order and words', () => {
    expect(BODY_CHECK_CONTENT.emergencySigns).toEqual([
      { id: 'seizure', label: 'a seizure or fit' },
      { id: 'seeing_or_hearing_things', label: "seeing or hearing things that aren't there" },
      { id: 'confused', label: 'confused, or not sure where you are or what day it is' },
      { id: 'shaking_badly', label: 'shaking badly' },
      { id: 'fever', label: 'fever' },
      { id: 'heart_racing', label: 'heart racing' },
      { id: 'being_sick_repeatedly', label: 'being sick again and again' },
    ]);
    expect(BODY_CHECK_CONTENT.milderSigns).toEqual([
      { id: 'bit_shaky', label: 'a bit shaky' },
      { id: 'sweaty', label: 'sweaty' },
      { id: 'feeling_sick', label: 'feeling sick' },
      { id: 'very_anxious', label: 'very anxious or on edge' },
      { id: 'cant_sleep', label: "can't sleep at all" },
    ]);
    expect(BODY_CHECK_CONTENT.clinicalSignOff).toBeNull();
  });
});
