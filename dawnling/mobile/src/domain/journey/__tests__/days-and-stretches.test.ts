// Spec 8.2 (day status) and 8.3 (stretches and counters): one test per rule id.
import { ceremonyId } from '@/contracts/constants';
import { addDays } from '@/contracts/schemas/primitives';
import { EMPTY_HIGH_WATER } from '@/contracts/defaults';
import { RED_OUTCOME } from '@/contracts/testing/fixtures';

import { journeyRules, logDerivedCounters } from '../index';
import { Sim, day, greenUser } from '../testing/sim';

/** A green alcohol-free user who checks in each morning about the day before for `n` days after 6 Mar. */
function morningUser(n: number): Sim {
  const sim = greenUser();
  sim.checkIn({ answer: null });
  for (let i = 1; i <= n; i += 1) sim.at(`${addDays(day('2027-03-06'), i)}T08:00:00.000Z`).checkIn({ about: 'yesterday', answer: 'af' });
  return sim;
}

describe('8.2 day status', () => {
  it('R-DAY-1: the explicit status of a day is its report with the highest seq; a firm report beats any range', () => {
    const sim = greenUser();
    sim.at('2027-03-07T09:00:00.000Z').report('2027-03-06', 'af');
    expect(sim.state().dayStatus['2027-03-06']).toBe('af');
    sim.report('2027-03-06', 'drank');
    expect(sim.state().dayStatus['2027-03-06']).toBe('drank');
    sim.report('2027-03-06', { status: 'drank', grams: 30 });
    expect(sim.state().dayStatus['2027-03-06']).toBe('drank');
    // Nothing was edited or deleted: the three reports are all still in the log.
    expect(sim.events.filter((event) => event.type === 'day_reported' && event.forDay === '2027-03-06')).toHaveLength(3);
    // A range written afterwards does not override the firm drinking report.
    sim.at('2027-03-08T09:00:00.000Z').confirm('2027-03-06', '2027-03-07');
    const state = sim.state();
    expect(state.dayStatus['2027-03-06']).toBe('drank');
    expect(state.dayStatus['2027-03-07']).toBe('af');
  });

  it('R-DAY-1: order is always by seq, whatever order the events arrive in', () => {
    const sim = greenUser();
    sim.at('2027-03-07T09:00:00.000Z').report('2027-03-06', 'af').report('2027-03-06', 'drank');
    const shuffled = [...sim.events].reverse();
    expect(journeyRules.derive(sim.input({ events: shuffled }))).toEqual(sim.state());
  });

  it('R-DAY-2: a confirmed range makes an unreported day alcohol-free, and confirms a "so far" report written before it', () => {
    const sim = greenUser();
    sim.checkIn({ answer: 'af' }); // "so far" for 6 Mar
    sim.at('2027-03-09T09:00:00.000Z');
    expect(sim.state().dayStatus).toMatchObject({ '2027-03-06': 'presumed', '2027-03-07': 'presumed', '2027-03-08': 'presumed' });
    sim.confirm('2027-03-06', '2027-03-08');
    expect(sim.state().dayStatus).toMatchObject({ '2027-03-06': 'af', '2027-03-07': 'af', '2027-03-08': 'af' });
  });

  it('R-DAY-2: with no report, every day strictly between the last drink and the onboarding day is alcohol-free', () => {
    const sim = new Sim('2027-03-06T20:00:00.000Z').onboard({ lastDrink: { daysAgo: 5 } });
    const state = sim.state();
    expect(state.dayStatus).toEqual({ '2027-03-01': 'drank', '2027-03-02': 'af', '2027-03-03': 'af', '2027-03-04': 'af', '2027-03-05': 'af' });
    expect(state.allTogetherAfDays).toBe(4);
    expect(state.completedStretchDays).toBe(4);
    expect(state.goalDaysTotal).toBe(4);
  });

  it('R-DAY-3: the last-drink day itself is a drinking day; "today" is written as an explicit report for the onboarding day', () => {
    const yesterday = greenUser();
    expect(yesterday.state().dayStatus['2027-03-05']).toBe('drank');
    expect(yesterday.events.some((event) => event.type === 'day_reported')).toBe(false);

    const today = new Sim('2027-03-06T20:00:00.000Z').onboard({ lastDrink: 'today' });
    const report = today.events.find((event) => event.type === 'day_reported');
    expect(report).toMatchObject({ forDay: '2027-03-06', status: 'drank', drinkingNow: true, provisional: false });
    expect(today.state().dayStatus).toEqual({ '2027-03-06': 'drank' });

    for (const kind of ['unknown', 'undisclosed'] as const) {
      const sim = new Sim('2027-03-06T20:00:00.000Z').onboard({ lastDrink: kind });
      // Nothing is presumed about earlier days; the stretch starts counting from the onboarding day.
      expect(sim.state().dayStatus).toEqual({});
      expect(sim.state().chapters).toEqual([{ startDay: '2027-03-06', endDay: null, confirmedDays: 0 }]);
    }
  });

  it('R-DAY-3: at most 3,650 days are backdated', () => {
    const sim = new Sim('2027-03-06T20:00:00.000Z').onboard({ lastDrink: { daysAgo: 5000 } });
    const state = sim.state();
    expect(state.allTogetherAfDays).toBe(3650);
    expect(state.completedStretchDays).toBe(3650);
    // Roots credit is 3 per day capped at 60, so nobody starts above stage 2 (4.3).
    expect(state.roots).toBe(2 + 60);
    expect(state.stage).toBe(2);
  });

  it('R-DAY-3 / 5.6: the start can be corrected later: the latest journey_started is in force, the onboarding day stays, grants are never revoked', () => {
    const sim = new Sim('2027-03-06T20:00:00.000Z').onboard({ lastDrink: { daysAgo: 11 } });
    let state = sim.state();
    expect([state.allTogetherAfDays, state.roots]).toEqual([10, 2 + 30]);
    expect(sim.keepsakeTitles()).toEqual(['First Light', 'Three Stones', 'Seven Mornings', 'Arrived With 10 Days']);
    // Three days later the user corrects it: the last drink was on 4 Mar.
    sim.at('2027-03-09T09:00:00.000Z').start({ kind: 'day', day: day('2027-03-04') });
    state = sim.state();
    expect(state.dayStatus).toMatchObject({ '2027-03-04': 'drank', '2027-03-05': 'af', '2027-03-06': 'presumed' });
    expect(state.dayStatus['2027-03-01']).toBeUndefined();
    expect(state.chapters.at(-1)?.startDay).toBe('2027-03-05');
    // Nothing already earned is taken back, and the kept numbers stay.
    expect(state.roots).toBe(2 + 30);
    expect(state.allTogetherAfDays).toBe(10);
    expect(logDerivedCounters(sim.input()).allTogetherAfDays).toBe(1);
    expect(sim.keepsakeTitles()).toContain('Arrived With 10 Days');
    // A correction to a day AFTER onboarding makes that day the implicit drinking day.
    sim.at('2027-03-10T09:00:00.000Z').start({ kind: 'day', day: day('2027-03-08') });
    state = sim.state();
    expect(state.dayStatus['2027-03-08']).toBe('drank');
    expect(state.chapters.map((chapter) => [chapter.startDay, chapter.endDay])).toEqual([['2027-03-06', '2027-03-08'], ['2027-03-09', null]]);
    // An explicit report made after the correction is the latest word about that day.
    sim.report('2027-03-08', 'af');
    expect(sim.state().dayStatus['2027-03-08']).toBe('af');
  });

  it('R-DAY-4: mode(d) is the goal mode of the latest goal_set whose day <= d', () => {
    const sim = greenUser(); // alcohol-free from 6 Mar
    sim.at('2027-03-09T09:00:00.000Z').setGoal('tracking');
    sim.at('2027-03-12T09:00:00.000Z');
    const state = sim.state();
    // 6-8 Mar were alcohol-free-mode days: unreported, they are presumed. 9-11 Mar were tracking days: unknown.
    expect(state.dayStatus).toMatchObject({ '2027-03-06': 'presumed', '2027-03-07': 'presumed', '2027-03-08': 'presumed' });
    expect(state.dayStatus['2027-03-09']).toBeUndefined();
    expect(state.dayStatus['2027-03-11']).toBeUndefined();
    expect(state.goal).toEqual({ mode: 'tracking' });
  });

  it('R-DAY-5: L is the latest drinking day; the chapter starts the day after, or on the onboarding day when there is none', () => {
    const none = new Sim('2027-03-06T20:00:00.000Z').onboard({ lastDrink: 'unknown' });
    expect(none.state().chapters.at(-1)?.startDay).toBe('2027-03-06');
    const implicit = greenUser();
    expect(implicit.state().chapters.at(-1)?.startDay).toBe('2027-03-06');
    const sim = morningUser(4);
    sim.report('2027-03-08', 'drank');
    expect(sim.state().chapters).toEqual([
      { startDay: '2027-03-06', endDay: '2027-03-08', confirmedDays: 2 },
      { startDay: '2027-03-09', endDay: null, confirmedDays: 1 },
    ]);
    // A later drinking day moves L forward; an earlier one closes its own chapter and leaves L alone.
    sim.report('2027-03-07', 'drank');
    expect(sim.state().chapters.map((chapter) => chapter.startDay)).toEqual(['2027-03-06', '2027-03-08', '2027-03-09']);
  });

  it('R-DAY-6: an unlogged day is presumed only in alcohol-free and break modes, only in the current chapter and only before today', () => {
    const alcoholFree = greenUser();
    alcoholFree.at('2027-03-09T09:00:00.000Z');
    expect(alcoholFree.state().dayStatus).toEqual({ '2027-03-05': 'drank', '2027-03-06': 'presumed', '2027-03-07': 'presumed', '2027-03-08': 'presumed' });
    // Today is never presumed.
    expect(alcoholFree.state().dayStatus['2027-03-09']).toBeUndefined();
    // A drinking report closes the chapter: the unlogged days before it are no longer presumed.
    alcoholFree.report('2027-03-08', 'drank');
    expect(alcoholFree.state().dayStatus).toEqual({ '2027-03-05': 'drank', '2027-03-08': 'drank' });

    const onBreak = new Sim('2027-03-06T20:00:00.000Z').onboard({ goal: { breakDays: 30 } });
    expect(onBreak.at('2027-03-08T09:00:00.000Z').state().dayStatus['2027-03-07']).toBe('presumed');

    for (const goal of ['tracking', 'getting_ready', { mode: 'cut_back', weeklyBudgetGrams: 10, dryDaysPerWeek: 0, perOccasionCapGrams: null, weekStartsOn: 1 }] as const) {
      const sim = new Sim('2027-03-06T20:00:00.000Z').onboard({ goal });
      const state = sim.at('2027-03-09T09:00:00.000Z').state();
      // Unknown: it neither extends nor ends anything.
      expect(state.dayStatus).toEqual({ '2027-03-05': 'drank' });
      expect(state.thisStretchDays).toBe(0);
      expect(state.chapters).toHaveLength(1);
    }
  });

  it('R-DAY-7: an "Alcohol-free" tap at midday followed by rollover fires no ceremony until the next-day confirmation', () => {
    const sim = greenUser();
    sim.at('2027-03-07T12:00:00.000Z').checkIn({ answer: 'af' });
    expect(sim.events.find((event) => event.type === 'day_reported')).toMatchObject({ forDay: '2027-03-07', provisional: true });
    // It counts as an honest report (the check-in grant) but reads as "to confirm".
    expect(sim.grants('roots').some((grant) => grant.reason === 'check_in')).toBe(true);
    sim.at('2027-03-08T04:01:00.000Z').settle();
    let state = sim.state();
    expect(state.dayStatus['2027-03-07']).toBe('presumed');
    expect(state.completedStretchDays).toBe(0);
    expect(state.allTogetherAfDays).toBe(0);
    expect(state.pendingCeremonies.filter((id) => id.startsWith('stretch:'))).toEqual([]);
    expect(sim.keepsakeTitles()).not.toContain('First Light');
    // The one-tap confirmation is what turns it into a confirmed day.
    expect(sim.confirmOffered()).toBe(true);
    state = sim.state();
    expect(state.dayStatus['2027-03-07']).toBe('af');
    expect(state.completedStretchDays).toBe(2);
    expect(state.pendingCeremonies).toContain(ceremonyId.stretch(day('2027-03-06'), 1));
  });

  it('R-DAY-7: a later firm report for the same day also confirms it; a drinking report is never provisional', () => {
    const sim = greenUser();
    sim.checkIn({ answer: 'af' });
    sim.at('2027-03-07T09:00:00.000Z').report('2027-03-06', 'af');
    expect(sim.events.filter((event) => event.type === 'day_reported').map((event) => event.provisional)).toEqual([true, false]);
    expect(sim.state().dayStatus['2027-03-06']).toBe('af');
    sim.checkIn({ answer: 'drank' });
    expect(sim.events.filter((event) => event.type === 'day_reported').at(-1)).toMatchObject({ forDay: '2027-03-07', status: 'drank', provisional: false });
    expect(sim.state().dayStatus['2027-03-07']).toBe('drank');
  });
});

describe('8.3 stretches and counters', () => {
  it('R-STR-1: this stretch counts alcohol-free and presumed days of the current chapter; pending are the presumed ones', () => {
    const sim = morningUser(3); // 6, 7, 8 Mar confirmed; today 9 Mar
    sim.at('2027-03-12T20:00:00.000Z').checkIn({ answer: 'af' });
    const state = sim.state();
    // 6-8 confirmed, 9-11 presumed, 12 "so far".
    expect([state.thisStretchDays, state.pendingDays]).toEqual([7, 4]);
  });

  it('R-STR-1: when a drink is reported for today the stretch reads 0 ("This stretch starts today"), never a negative or stale number', () => {
    const sim = morningUser(3);
    sim.checkIn({ answer: 'drank' });
    expect(sim.state()).toMatchObject({ thisStretchDays: 0, pendingDays: 0, completedStretchDays: 0 });
  });

  it('R-STR-2: completed stretch days are the confirmed days before the first presumed or unknown day, and never include today', () => {
    const sim = morningUser(3);
    expect(sim.state().completedStretchDays).toBe(3);
    // 9 and 10 Mar go unreported, 11 Mar is reported firmly: the run still stops at the first presumed day.
    sim.at('2027-03-12T08:00:00.000Z').checkIn({ about: 'yesterday', answer: 'af' });
    let state = sim.state();
    expect(state.dayStatus).toMatchObject({ '2027-03-09': 'presumed', '2027-03-10': 'presumed', '2027-03-11': 'af' });
    expect(state.completedStretchDays).toBe(3);
    sim.confirm('2027-03-09', '2027-03-10');
    state = sim.state();
    expect(state.completedStretchDays).toBe(6);
    // A "so far" answer for today is not counted.
    sim.at('2027-03-12T20:00:00.000Z').checkIn({ answer: 'af' });
    expect(sim.state().completedStretchDays).toBe(6);
  });

  it('R-STR-3 / I-ABSENCE: only a user-reported drinking day changes L; time alone never ends a chapter', () => {
    const sim = morningUser(5);
    const before = sim.state();
    for (const days of [1, 13, 40, 399]) {
      const later = journeyRules.derive(sim.input({ now: new Sim(sim.now).advance({ days }).now }));
      expect(later.chapters).toHaveLength(before.chapters.length);
      expect(Object.values(later.dayStatus).filter((status) => status === 'drank')).toHaveLength(1);
      expect(later.thisStretchDays).toBeGreaterThanOrEqual(before.thisStretchDays);
      expect(later.completedStretchDays).toBe(before.completedStretchDays);
      expect(later.longestStretchDays).toBe(before.longestStretchDays);
      expect(later.allTogetherAfDays).toBe(before.allTogetherAfDays);
    }
  });

  it('R-STR-4: longest = max(high water, best confirmed run of any chapter); all-together = max(high water, confirmed days)', () => {
    const sim = morningUser(6); // 6-11 Mar
    sim.report('2027-03-10', 'drank'); // chapters: 6-9 (4 days), 11 (1 day)
    expect(logDerivedCounters(sim.input())).toMatchObject({ longestStretchDays: 4, allTogetherAfDays: 5 });
    // The high-water marks written before the correction keep the shown numbers.
    expect(sim.state()).toMatchObject({ longestStretchDays: 6, allTogetherAfDays: 6 });
    // The manifest's mirror counts as well.
    const mirrored = journeyRules.derive(sim.input({ highWater: { ...EMPTY_HIGH_WATER, longestStretchDays: 40, allTogetherAfDays: 55 } }));
    expect(mirrored).toMatchObject({ longestStretchDays: 40, allTogetherAfDays: 55 });
  });

  it('R-STR-5: hours since the last drink: exact from a "drinking now" report, approximate from the rollover that ended day L, shown under 72 h', () => {
    // Approximate: last drink 5 Mar, so the clock runs from 04:00 on 6 Mar.
    const approx = greenUser();
    expect(approx.state().hoursSinceLastDrink).toEqual({ hours: 16, approximate: true });
    expect(approx.at('2027-03-09T03:59:00.000Z').state().hoursSinceLastDrink).toEqual({ hours: 71, approximate: true });
    expect(approx.at('2027-03-09T04:00:00.000Z').state().hoursSinceLastDrink).toBeNull();
    // Exact: the onboarding "today" answer, or any report with drinkingNow.
    const exact = new Sim('2027-03-06T20:00:00.000Z').onboard({ lastDrink: 'today' });
    expect(exact.at('2027-03-07T01:30:00.000Z').state().hoursSinceLastDrink).toEqual({ hours: 5, approximate: false });
    const later = greenUser();
    later.at('2027-03-08T22:15:00.000Z').checkIn({ answer: { status: 'drank', grams: null, drinkingNow: true } });
    expect(later.at('2027-03-09T08:15:00.000Z').state().hoursSinceLastDrink).toEqual({ hours: 10, approximate: false });
    // No drinking day known: nothing to show.
    expect(new Sim('2027-03-06T20:00:00.000Z').onboard({ lastDrink: 'unknown' }).state().hoursSinceLastDrink).toBeNull();
  });

  it('R-STR-6: the on-plan run counts consecutive evaluated on-plan days up to the latest evaluated day, skipping unknown days', () => {
    const sim = new Sim('2027-03-08T07:00:00.000Z').onboard({
      goal: { mode: 'cut_back', weeklyBudgetGrams: 200, dryDaysPerWeek: 2, perOccasionCapGrams: 30, weekStartsOn: 1 },
      lastDrink: 'unknown',
    });
    const plan: [string, 'af' | number | null][] = [
      ['2027-03-08', 'af'], ['2027-03-09', 20], ['2027-03-10', null], ['2027-03-11', 30], ['2027-03-12', 45], ['2027-03-13', 'af'], ['2027-03-14', 10],
    ];
    const runs: number[] = [];
    for (const [forDay, logged] of plan) {
      sim.at(`${addDays(day(forDay), 1)}T08:00:00.000Z`);
      if (logged !== null) sim.checkIn({ about: 'yesterday', answer: logged === 'af' ? 'af' : { status: 'drank', grams: logged } });
      runs.push(sim.state().onPlanRun);
    }
    // 10 Mar was never logged: it is skipped, so the run carries on through it. 12 Mar is over the cap.
    expect(runs).toEqual([1, 2, 2, 3, 0, 1, 2]);
    expect(sim.state().longestOnPlanRun).toBe(3);
    // A drinking day with no amount cannot be evaluated: it neither extends nor ends the run.
    sim.at('2027-03-16T08:00:00.000Z').checkIn({ about: 'yesterday', answer: 'drank' });
    expect(sim.state().onPlanRun).toBe(2);
    // Outside evaluated cut-back there is no run to show.
    expect(greenUser().state().onPlanRun).toBe(0);
  });

  it('R-STR-7: the last 30 days: alcohol-free, drinking and unknown counts and goal days; a lapse makes 29 of 30, not zero', () => {
    const sim = morningUser(30); // 6 Mar - 4 Apr confirmed; today 5 Apr
    sim.report('2027-03-20', 'drank');
    const state = sim.state();
    // The window is 7 Mar - 5 Apr: 28 alcohol-free days, 1 drinking day, and today (not yet reported).
    expect(state.last30).toEqual({ goalMet: 28, af: 28, drank: 1, unknown: 1 });
    expect(state.last30.af + state.last30.drank + state.last30.unknown).toBe(30);
  });

  it('R-STR-8: show-up days are the distinct journey days on which a check-in was made', () => {
    const sim = greenUser();
    sim.checkIn({ answer: 'af' }).checkIn({ answer: null, mood: 'okay' });
    expect(sim.state().showUpDays).toBe(1);
    // A check-in ABOUT yesterday still shows up today.
    sim.at('2027-03-08T09:00:00.000Z').checkIn({ about: 'yesterday', answer: 'af' });
    expect(sim.state().showUpDays).toBe(2);
    // A report without a check-in is not a show-up.
    sim.at('2027-03-09T09:00:00.000Z').report('2027-03-08', 'af', 'catch_up');
    expect(sim.state().showUpDays).toBe(2);
    expect(sim.state().trailStructures).toEqual(['door_lantern']);
  });

  describe('R-STR-9: what a confirm tap may cover', () => {
    it('R-STR-9: the latest unbroken run of presumed days before today, inside the current chapter', () => {
      const sim = morningUser(2); // 6, 7 Mar confirmed; today 8 Mar
      expect(journeyRules.confirmableRange(sim.input())).toBeNull();
      sim.at('2027-03-08T20:00:00.000Z').checkIn({ answer: 'af' });
      // Today can never be confirmed "to the end".
      expect(journeyRules.confirmableRange(sim.input())).toBeNull();
      sim.at('2027-03-12T09:00:00.000Z');
      expect(journeyRules.confirmableRange(sim.input())).toEqual({ fromDay: '2027-03-08', throughDay: '2027-03-11', days: 4 });
      // A firm report in the middle splits the run: the LATEST part is offered first.
      sim.report('2027-03-10', 'af');
      expect(journeyRules.confirmableRange(sim.input())).toEqual({ fromDay: '2027-03-11', throughDay: '2027-03-11', days: 1 });
      sim.confirmOffered();
      expect(journeyRules.confirmableRange(sim.input())).toEqual({ fromDay: '2027-03-08', throughDay: '2027-03-09', days: 2 });
      sim.confirmOffered();
      expect(journeyRules.confirmableRange(sim.input())).toBeNull();
      expect(sim.state().pendingDays).toBe(0);
    });

    it('R-STR-9: never reaches into a closed chapter, and covers days that are unknown only because of a pause', () => {
      const sim = morningUser(2);
      sim.at('2027-03-12T09:00:00.000Z').report('2027-03-10', 'drank');
      // 8 and 9 Mar are in the closed chapter now: only 11 Mar can be confirmed.
      expect(journeyRules.confirmableRange(sim.input())).toEqual({ fromDay: '2027-03-11', throughDay: '2027-03-11', days: 1 });

      const paused = morningUser(2);
      paused.at('2027-03-08T09:00:00.000Z').pause(7);
      paused.at('2027-03-12T09:00:00.000Z').resume();
      expect(paused.state().dayStatus['2027-03-09']).toBeUndefined();
      expect(journeyRules.confirmableRange(paused.input())).toEqual({ fromDay: '2027-03-08', throughDay: '2027-03-11', days: 4 });
      paused.confirmOffered();
      expect(paused.state().completedStretchDays).toBe(6);
    });

    it('R-STR-9: in tracking mode a "so far" zero can be confirmed, an unlogged day cannot', () => {
      const sim = new Sim('2027-03-06T20:00:00.000Z').onboard({ goal: 'tracking' });
      sim.checkIn({ answer: 'af' });
      sim.at('2027-03-09T09:00:00.000Z');
      expect(journeyRules.confirmableRange(sim.input())).toEqual({ fromDay: '2027-03-06', throughDay: '2027-03-06', days: 1 });
    });
  });

  it('R-STR-10: nothing lowers the longest stretch or the all-together days: there is no exception and no event type that can', () => {
    const sim = morningUser(20);
    const top = sim.state();
    expect([top.longestStretchDays, top.allTogetherAfDays]).toEqual([20, 20]);
    // Corrections, a pause, a goal change, a retaken safety check, a clock confirmation: none of them lowers either.
    sim.report('2027-03-15', 'drank').report('2027-03-10', 'drank');
    sim.pause(7).resume().setGoal('tracking').safetyCheck(RED_OUTCOME);
    sim.append({ type: 'clock_confirmed' }, { type: 'flag_cleared', flag: 'soft_landing' });
    const state = sim.state();
    expect([state.longestStretchDays, state.allTogetherAfDays]).toEqual([20, 20]);
    // The record stays honest beside them: "From your log as it stands: {derived}".
    expect(logDerivedCounters(sim.input())).toMatchObject({ longestStretchDays: 10, allTogetherAfDays: 18 });
    // A high-water event with lower numbers changes nothing either.
    sim.append({ type: 'high_water', hw: EMPTY_HIGH_WATER });
    expect([sim.state().longestStretchDays, sim.state().allTogetherAfDays]).toEqual([20, 20]);
  });
});
