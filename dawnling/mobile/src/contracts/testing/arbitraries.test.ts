// The generated logs are only useful if every one of them is a log the app could really have written.
import * as fc from 'fast-check';

import { ABSTINENCE_MODES, BREAK_LENGTHS, DEFAULT_ROLLOVER_HOUR } from '../constants';
import { EventDraftSchema, JourneyEventsSchema, TriageOutcomeSchema, SafetyAnswersSchema, GoalSchema, HighWaterSchema, findLogIssue } from '../schemas';
import { addDays, asIsoInstant, asLocalDay, daysBetween, isIsoInstant, isLocalDay } from '../schemas/primitives';
import type { GoalMode, JourneyEvent, LocalDay } from '../types';
import {
  appendDrafts, arbEventLog, arbFlippedPair, arbGeneratedLog, arbGoal, arbHighWater, arbIsoInstant, arbLocalDay, arbLocalDayRange,
  arbLogWithPrefix, arbSafetyAnswers, arbSafetyAnswersAnyPair, arbTriageOutcome, arbTzOffsetMin, buildLog, flipDayReport, triageOutcomeFor,
} from './arbitraries';
import type { GeneratedLog, LogPlan, PlannedDay } from './arbitraries';
import { DAY0, GREEN_ANSWERS } from './fixtures';
import { journeyDayForTests } from './time';

const RUNS = { numRuns: 150 };

/** An independent replay of the rules a generated log must satisfy. */
function checkLog(log: GeneratedLog): void {
  const { events, onboardingDay } = log;
  expect(JourneyEventsSchema.safeParse(events).error?.issues ?? []).toEqual([]);
  expect(findLogIssue(events)).toBeNull();

  const explicit = new Map<string, { status: 'af' | 'drank'; provisional: boolean }>();
  const confirmed = new Set<string>();
  const goals: { day: LocalDay; mode: GoalMode }[] = [];
  const pausedDays = new Set<string>();
  let implicitDrank: LocalDay | null = null;
  let pause: { from: LocalDay; untilDay: LocalDay | null; until: string | null } | null = null;
  let previousAt = '';
  let latestDay = '' as LocalDay;

  const modeOn = (day: LocalDay): GoalMode | null => goals.reduce<GoalMode | null>((mode, change) => (change.day <= day ? change.mode : mode), null);
  const markPaused = (from: LocalDay, through: LocalDay): void => {
    for (let d = from; d <= through; d = addDays(d, 1)) pausedDays.add(d);
  };

  for (const event of events) {
    // Strictly increasing instants, and `day` is R-T1 of `at`.
    expect(event.at > previousAt).toBe(true);
    previousAt = event.at;
    expect(event.day).toBe(journeyDayForTests(event.at, event.tzOffsetMin, DEFAULT_ROLLOVER_HOUR));
    if (event.day > latestDay) latestDay = event.day;
    const today = latestDay;
    // A timed pause that has run out counts as paused up to the day before it ended. It runs out at its
    // INSTANT (R-PAUSE-1) and at nothing else. The journey day of an event says nothing about it either way:
    // after westward travel an event can be stamped at or after `until` and still carry the pause's last
    // journey day, and an event stamped BEFORE `until` can already carry the journey day `until` falls on
    // (a pause set at 04:14 runs out at 04:14 seven days later: at 04:07 that morning it is still running,
    // and [Resume] is still a valid tap). Deciding by the day here once made this checker call a valid
    // `pause_ended` invalid, about once in a few hundred generated logs.
    if (pause !== null && pause.until !== null && event.at >= pause.until) {
      if (pause.untilDay !== null) markPaused(pause.from, pause.untilDay);
      pause = null;
    }

    switch (event.type) {
      case 'journey_started':
        if (event.lastDrink.kind === 'day') {
          expect(event.lastDrink.day < onboardingDay).toBe(true);
          implicitDrank = event.lastDrink.day;
        }
        break;
      case 'goal_set':
        if (event.goal.mode === 'break') {
          expect(BREAK_LENGTHS).toContain(event.goal.lengthDays);
          expect(daysBetween(event.goal.startDay, event.goal.endsOn)).toBe(event.goal.lengthDays - 1);
        }
        goals.push({ day: today, mode: event.goal.mode });
        break;
      case 'day_reported': {
        expect(event.forDay >= onboardingDay).toBe(true);
        expect(event.forDay <= today).toBe(true);
        // R-DAY-7: a 'drank' report is never provisional; an 'af' report about the day it is written on is.
        if (event.status === 'drank') expect(event.provisional).toBe(false);
        else expect(event.provisional).toBe(event.forDay >= event.day);
        if (event.status === 'af') expect(event.grams).toBeNull();
        if (event.planned !== null) expect(modeOn(event.forDay)).toBe('cut_back');
        if (event.drinkingNow) expect(event.forDay).toBe(today);
        expect(pause).toBeNull();
        explicit.set(event.forDay, { status: event.status, provisional: event.provisional });
        confirmed.delete(event.forDay);
        break;
      }
      case 'check_in':
        expect(event.forDay <= today).toBe(true);
        expect(pause).toBeNull();
        break;
      case 'stretch_confirmed': {
        // R-STR-9: only days of the current chapter that are presumed, "so far" or unknown because of a pause.
        let lastDrank: LocalDay | null = implicitDrank;
        for (const [day, report] of explicit) if (report.status === 'drank' && (lastDrank === null || day > lastDrank)) lastDrank = day as LocalDay;
        const chapterStart = lastDrank === null ? onboardingDay : addDays(lastDrank, 1);
        expect(event.fromDay >= chapterStart).toBe(true);
        expect(event.throughDay < today).toBe(true);
        for (let d = event.fromDay; d <= event.throughDay; d = addDays(d, 1)) {
          expect(confirmed.has(d)).toBe(false);
          const known = explicit.get(d);
          if (known) expect(known).toEqual({ status: 'af', provisional: true });
          else {
            const mode = modeOn(d);
            expect(pausedDays.has(d) || (mode !== null && ABSTINENCE_MODES.includes(mode))).toBe(true);
          }
          confirmed.add(d);
        }
        break;
      }
      case 'pause_set': {
        expect(pause).toBeNull();
        const untilDay = event.until === null ? null : addDays(journeyDayForTests(event.until, event.tzOffsetMin, DEFAULT_ROLLOVER_HOUR), -1);
        if (event.until !== null) expect(event.until > event.at).toBe(true);
        pause = { from: event.day, untilDay, until: event.until };
        break;
      }
      case 'pause_ended':
        expect(pause).not.toBeNull();
        if (pause !== null) {
          // Paused through the day before the resume, and never past the last day the pause itself covers.
          const dayBefore = addDays(event.day, -1);
          markPaused(pause.from, pause.untilDay !== null && pause.untilDay < dayBefore ? pause.untilDay : dayBefore);
        }
        pause = null;
        break;
      case 'lapse_flow':
        expect(event.forDay <= today).toBe(true);
        break;
      case 'grant':
      case 'keepsake_added':
      case 'keepsake_updated':
      case 'keepsake_hidden':
      case 'high_water':
      case 'ceremony_seen':
        throw new Error(`a user log must not contain ${event.type}`);
      default:
        break;
    }
    // While an open-ended pause is running the days are paused as they pass.
    if (pause !== null) markPaused(pause.from, pause.untilDay !== null && pause.untilDay < event.day ? pause.untilDay : event.day);
  }

  // Onboarding order (3.1): safety check, then a goal, then the last-drink answer, then the first check-in.
  const order = events.map((event) => event.type);
  expect(order[0]).toBe('safety_check_completed');
  expect(order.indexOf('goal_set')).toBeLessThan(order.indexOf('journey_started'));
  expect(order.indexOf('journey_started')).toBeLessThan(order.indexOf('check_in'));
  expect(log.end.now > events[events.length - 1].at).toBe(true);
}

describe('primitive arbitraries', () => {
  it('the any-pair answers are storable and do reach the pair a screen never produces', () => {
    const stale = fc.sample(arbSafetyAnswersAnyPair, { numRuns: 400, seed: 7 }).filter((answers) => answers.typicalDayGrams === 'not_asked' && answers.daysPerWeek !== '0');
    expect(stale.length).toBeGreaterThan(0);
    fc.assert(fc.property(arbSafetyAnswersAnyPair, (answers) => SafetyAnswersSchema.safeParse(answers).success), RUNS);
  });

  it('produce valid days, instants, offsets, answers, goals, outcomes and high-water marks', () => {
    fc.assert(
      fc.property(arbLocalDay, arbIsoInstant, arbTzOffsetMin, arbSafetyAnswers, arbHighWater, (day, at, offset, answers, hw) => {
        expect(isLocalDay(day)).toBe(true);
        expect(isIsoInstant(at)).toBe(true);
        expect(Math.abs(offset % 15)).toBe(0);
        expect(Math.abs(offset)).toBeLessThanOrEqual(840);
        expect(SafetyAnswersSchema.safeParse(answers).success).toBe(true);
        expect(answers.typicalDayGrams === 'not_asked').toBe(answers.daysPerWeek === '0');
        expect(HighWaterSchema.safeParse(hw).success).toBe(true);
      }),
      RUNS
    );
    fc.assert(
      fc.property(arbLocalDay.chain((day) => fc.tuple(fc.constant(day), arbGoal(day), arbTriageOutcome(day))), ([day, goal, outcome]) => {
        expect(GoalSchema.safeParse(goal).success).toBe(true);
        if (goal.mode === 'break') expect(goal.startDay).toBe(day);
        expect(TriageOutcomeSchema.safeParse(outcome).success).toBe(true);
      }),
      RUNS
    );
    fc.assert(fc.property(arbLocalDayRange(10), ({ from, through }) => expect(from <= through && daysBetween(from, through) <= 10).toBe(true)), RUNS);
  });

  it('triage outcomes agree with themselves (R-TRI-2..6)', () => {
    fc.assert(
      fc.property(arbTriageOutcome(DAY0), (outcome) => {
        if (outcome.withdrawalRisk) expect(outcome.abstinenceAdvised).toBe(true);
        expect(outcome.tier === 'red').toBe(outcome.abstinenceAdvised);
        expect(outcome.urgentSameDay).toBe(outcome.withdrawalRisk && outcome.noDrinkingTargets);
        expect(outcome.allowedModes.includes('cut_back')).toBe(!outcome.noDrinkingTargets);
        expect(outcome.allowedModes).toHaveLength(outcome.noDrinkingTargets ? 4 : 5);
        expect(outcome.defaultMode).toBe(outcome.withdrawalRisk ? 'getting_ready' : outcome.abstinenceAdvised ? 'alcohol_free' : null);
        expect(daysBetween(DAY0, outcome.nextReaskOn)).toBe(90);
      }),
      RUNS
    );
    expect(triageOutcomeFor('withdrawal', DAY0, true)).toMatchObject({ urgentSameDay: true, cards: ['urgent_same_day'] });
    expect(triageOutcomeFor('green', DAY0)).toMatchObject({ tier: 'green', cards: ['green'], defaultMode: null });
  });
});

describe('generated logs', () => {
  it('every log is valid: schema, seq, time, day status rules, R-STR-9, pauses', () => {
    fc.assert(fc.property(arbGeneratedLog(), checkLog), { numRuns: 300 });
  });

  // Two plans fast-check found (seeds 1486685879 and -1721325150): [Resume] tapped a few minutes before a timed
  // pause would have run out by itself, on the journey day its `until` falls on. Both are logs the app can
  // write; the checker used to end the pause when that day began and then called the `pause_ended` invalid.
  it('a pause resumed minutes before it would have run out, on the journey day of its `until`, is a valid log (with and without travel)', () => {
    const onboarding: LogPlan['onboarding'] = {
      answers: { ...GREEN_ANSWERS, daysPerWeek: '0', typicalDayGrams: 'not_asked' },
      profile: 'green', goalSeed: 0, stoppingChoice: null, lastDrink: { kind: 'undisclosed' }, firstCheckIn: 'af', startMinute: 0,
    };
    const quiet = (gapDays: number, actions: PlannedDay['actions'] = [], newOffsetMin: number | null = null): PlannedDay => ({ gapDays, newOffsetMin, startMinute: 0, actions });
    const sameZone = buildLog({
      startDay: asLocalDay('2026-06-01'), tzOffsetMin: 0, onboarding,
      days: [quiet(0, [{ kind: 'recovery_action', action: 'coping_exercise' }, { kind: 'pause', days: 7 }]), quiet(4), quiet(0), quiet(0, [{ kind: 'resume' }])],
    });
    const travelled = buildLog({
      startDay: asLocalDay('2026-06-01'), tzOffsetMin: 0, onboarding: { ...onboarding, lastDrink: { kind: 'days_ago', days: 1 } },
      days: [quiet(0, [{ kind: 'pause', days: 30 }]), quiet(0), quiet(0), quiet(7), quiet(0), quiet(18, [{ kind: 'resume' }], 15)],
    });
    for (const log of [sameZone, travelled]) {
      const set = log.events.find((event) => event.type === 'pause_set');
      const ended = log.events.find((event) => event.type === 'pause_ended');
      if (set?.type !== 'pause_set' || ended === undefined || set.until === null) throw new Error('the plan must pause and resume');
      // the case itself: resumed before `until`, on the journey day `until` falls on
      expect(ended.at < set.until).toBe(true);
      expect(ended.day).toBe(journeyDayForTests(set.until, ended.tzOffsetMin, DEFAULT_ROLLOVER_HOUR));
      checkLog(log);
    }
    expect(travelled.events[travelled.events.length - 1].tzOffsetMin).toBe(15);
  });

  it('the checker still refuses a resume after the pause has run out, and a check-in while it runs', () => {
    const log = buildLog({
      startDay: asLocalDay('2026-06-01'), tzOffsetMin: 0,
      onboarding: { answers: GREEN_ANSWERS, profile: 'green', goalSeed: 1, stoppingChoice: null, lastDrink: { kind: 'undisclosed' }, firstCheckIn: 'af', startMinute: 0 },
      days: [{ gapDays: 0, newOffsetMin: null, startMinute: 0, actions: [{ kind: 'pause', days: 7 }] }],
    });
    checkLog(log);
    const set = log.events[log.events.length - 1];
    if (set.type !== 'pause_set' || set.until === null) throw new Error('the plan must end with a timed pause');
    const untilMs = Date.parse(set.until);
    const minutesAfterUntil = (minutes: number) => ({ at: asIsoInstant(new Date(untilMs + minutes * 60_000).toISOString()), tzOffsetMin: 0 });
    const later = { ...log.end, now: minutesAfterUntil(5).at };
    const endedLate = appendDrafts(log.events, [EventDraftSchema.parse({ type: 'pause_ended' })], minutesAfterUntil(1));
    expect(() => checkLog({ ...log, events: endedLate, end: later })).toThrow();
    const checkInDraft = EventDraftSchema.parse({ type: 'check_in', forDay: set.day, mood: null, craving: null, noteId: null });
    const duringPause = appendDrafts(log.events, [checkInDraft], { at: asIsoInstant(new Date(Date.parse(set.at) + 60_000).toISOString()), tzOffsetMin: 0 });
    expect(() => checkLog({ ...log, events: duringPause, end: later })).toThrow();
    // one minute before it runs out the resume is fine, and so is a check-in at the instant it has run out
    const endedInTime = appendDrafts(log.events, [EventDraftSchema.parse({ type: 'pause_ended' })], minutesAfterUntil(-1));
    expect(() => checkLog({ ...log, events: endedInTime, end: later })).not.toThrow();
    const afterDay = journeyDayForTests(minutesAfterUntil(0).at, 0, DEFAULT_ROLLOVER_HOUR);
    const afterIt = appendDrafts(log.events, [EventDraftSchema.parse({ type: 'check_in', forDay: afterDay, mood: null, craving: null, noteId: null })], minutesAfterUntil(0));
    expect(() => checkLog({ ...log, events: afterIt, end: later })).not.toThrow();
  });

  it('stays valid with travel between time zones (I-TZ inputs)', () => {
    fc.assert(fc.property(arbGeneratedLog({ travel: true, maxDays: 20 }), checkLog), { numRuns: 300 });
  });

  it('respects the options: profile, modes, no pauses, no corrections, no gaps', () => {
    fc.assert(
      fc.property(arbGeneratedLog({ profile: 'withdrawal', modes: ['alcohol_free', 'tracking'], pauses: false, corrections: false, maxGapDays: 0, maxDays: 10 }), (log) => {
        checkLog(log);
        for (const event of log.events) {
          if (event.type === 'safety_check_completed') expect(event.outcome.withdrawalRisk).toBe(true);
          if (event.type === 'goal_set') expect(['alcohol_free', 'tracking']).toContain(event.goal.mode);
          expect(['pause_set', 'pause_ended']).not.toContain(event.type);
          if (event.type === 'day_reported') expect(['check_in']).toContain(event.source);
        }
      }),
      RUNS
    );
  });

  it('is deterministic: the same plan builds the same log', () => {
    fc.assert(
      fc.property(arbGeneratedLog({ maxDays: 8 }), (log) => {
        expect(buildLog(log.plan).events).toEqual(log.events);
      }),
      { numRuns: 50 }
    );
  });

  it('covers what the invariants need: drinking days, presumed days, confirmations, pauses and risk flags all occur', () => {
    const logs = fc.sample(arbEventLog(), { numRuns: 300, seed: 20270306 });
    const count = (test: (event: JourneyEvent) => boolean): number => logs.filter((events) => events.some(test)).length;
    expect(count((e) => e.type === 'day_reported' && e.status === 'drank')).toBeGreaterThan(100);
    expect(count((e) => e.type === 'day_reported' && e.status === 'drank' && e.grams !== null && e.grams >= 80)).toBeGreaterThan(20);
    expect(count((e) => e.type === 'day_reported' && e.provisional)).toBeGreaterThan(100);
    expect(count((e) => e.type === 'day_reported' && e.status === 'af' && !e.provisional)).toBeGreaterThan(20);
    expect(count((e) => e.type === 'stretch_confirmed')).toBeGreaterThan(40);
    expect(count((e) => e.type === 'stretch_confirmed' && e.fromDay !== e.throughDay)).toBeGreaterThan(5);
    expect(count((e) => e.type === 'pause_set')).toBeGreaterThan(20);
    expect(count((e) => e.type === 'pause_ended')).toBeGreaterThan(5);
    expect(count((e) => e.type === 'risk_flag_set')).toBeGreaterThan(5);
    expect(count((e) => e.type === 'safety_check_completed' && e.outcome.withdrawalRisk)).toBeGreaterThan(30);
    expect(count((e) => e.type === 'clinician_contact')).toBeGreaterThan(20);
    for (const mode of ['getting_ready', 'alcohol_free', 'break', 'cut_back', 'tracking']) {
      expect(count((e) => e.type === 'goal_set' && e.goal.mode === mode)).toBeGreaterThan(10);
    }
  });

  it('a prefix of a log is itself a well-formed log', () => {
    fc.assert(
      fc.property(arbLogWithPrefix({ maxDays: 12 }), ({ log, prefixLength }) => {
        expect(prefixLength).toBeGreaterThanOrEqual(1);
        expect(prefixLength).toBeLessThanOrEqual(log.events.length);
        expect(findLogIssue(log.events.slice(0, prefixLength))).toBeNull();
      }),
      RUNS
    );
  });
});

describe('paired logs and folding', () => {
  it('flipDayReport changes one report and nothing else (the pair of I-HONEST and I-PARITY)', () => {
    fc.assert(
      fc.property(arbFlippedPair({ maxDays: 12 }), ({ original, flipped, seq }) => {
        expect(flipped).toHaveLength(original.length);
        expect(JourneyEventsSchema.safeParse(flipped).success).toBe(true);
        expect(findLogIssue(flipped)).toBeNull();
        for (let i = 0; i < original.length; i += 1) {
          const before = original[i];
          const after = flipped[i];
          if (before.seq !== seq) {
            expect(after).toBe(before);
            continue;
          }
          if (before.type !== 'day_reported' || after.type !== 'day_reported') throw new Error('the flipped event must be a day report');
          expect(after.status).toBe(before.status === 'af' ? 'drank' : 'af');
          expect({ ...after, status: before.status, grams: before.grams, planned: before.planned, drinkingNow: before.drinkingNow, provisional: before.provisional }).toEqual(before);
          if (after.status === 'drank') expect(after.provisional).toBe(false);
          // Flipping twice gives a report of the original status again.
          expect(flipDayReport(flipped, seq)?.[i]).toMatchObject({ status: before.status, forDay: before.forDay });
        }
      }),
      RUNS
    );
    expect(flipDayReport([], 1)).toBeNull();
  });

  it('appendDrafts continues a log the way the store would', () => {
    fc.assert(
      fc.property(arbGeneratedLog({ maxDays: 6 }), (log) => {
        const drafts = [
          { type: 'grant', ledger: 'roots', amount: 2, reason: 'first_win', key: 'first_win' },
          { type: 'high_water', hw: { longestStretchDays: 0, allTogetherAfDays: 0, longestOnPlanRun: 0, goalDaysTotal: 0, showUpDays: 1, roots: 2, bondXp: 0, stage: 1, marks: 0 } },
        ].map((draft) => EventDraftSchema.parse(draft));
        const longer = appendDrafts(log.events, drafts, { at: log.end.now, tzOffsetMin: log.end.tzOffsetMin });
        expect(longer).toHaveLength(log.events.length + 2);
        expect(JourneyEventsSchema.safeParse(longer).success).toBe(true);
        expect(findLogIssue(longer)).toBeNull();
        expect(longer[longer.length - 2].at).toBe(log.end.now);
        expect(longer.slice(0, log.events.length)).toEqual(log.events);
      }),
      { numRuns: 50 }
    );
  });
});
