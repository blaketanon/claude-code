// Spec 5.8: every worked example as a fixture test, with the exact numbers the spec gives.
// Rollover 04:00; dates are in 2027. The Sim plays each action through `journeyRules` as the store would.
import { ceremonyId, grantKey } from '@/contracts/constants';
import { addDays } from '@/contracts/schemas/primitives';
import { GREEN_OUTCOME, RED_OUTCOME } from '@/contracts/testing/fixtures';
import type { JourneyState } from '@/contracts/types';

import { journeyRules, logDerivedCounters } from '../index';
import { Sim, day } from '../testing/sim';

const row = (state: JourneyState): [number, number, number, number, number] => [
  state.thisStretchDays,
  state.pendingDays,
  state.allTogetherAfDays,
  state.longestStretchDays,
  state.roots,
];

describe('5.8 worked examples', () => {
  it('Example 1: five days, a lapse, the way back (alcohol-free mode, no withdrawal-risk flag)', () => {
    // Sat 6 Mar 20:00: install, safety check (first win +2), last drink yesterday, first check-in "No alcohol so far" (+2).
    const sim = new Sim('2027-03-06T20:00:00.000Z').onboard({ outcome: GREEN_OUTCOME, goal: 'alcohol_free', lastDrink: 'yesterday' });
    sim.checkIn({ answer: 'af' });
    expect(row(sim.state())).toEqual([1, 1, 0, 0, 4]);
    expect(sim.state().pendingCeremonies).toEqual([ceremonyId.trail(1)]);
    sim.seen(ceremonyId.trail(1));

    // Sun 7 Mar 21:00: "Yesterday - alcohol-free to the end?" [Yes] -> goal day +3, First Light; check-in (+2); three breaths (+1).
    sim.at('2027-03-07T21:00:00.000Z');
    expect(journeyRules.checkInQuestion(sim.input()).confirmDay).toBe('2027-03-06');
    sim.confirmYesterday();
    expect(sim.state().pendingCeremonies).toEqual([ceremonyId.stretch(day('2027-03-06'), 1)]);
    expect(sim.keepsakeTitles()).toContain('First Light');
    sim.checkIn({ answer: 'af' }).act('coping_exercise');
    expect(row(sim.state())).toEqual([2, 1, 1, 1, 10]);

    // Mon 8 - Wed 10 Mar: the same each evening (+6 a day); Three Stones on Tue 9 Mar, when 8 Mar is confirmed as the third day.
    sim.at('2027-03-08T21:00:00.000Z').confirmYesterday();
    sim.checkIn({ answer: 'af' }).act();
    expect(sim.keepsakeTitles()).not.toContain('Three Stones');
    sim.at('2027-03-09T21:00:00.000Z').confirmYesterday();
    expect(sim.keepsakeTitles()).toContain('Three Stones');
    expect(sim.state().pendingCeremonies).toContain(ceremonyId.stretch(day('2027-03-06'), 3));
    sim.checkIn({ answer: 'af' }).act();
    sim.at('2027-03-10T21:00:00.000Z').confirmYesterday();
    sim.checkIn({ answer: 'af' }).act();
    expect(row(sim.state())).toEqual([5, 1, 4, 4, 28]);

    // Thu 11 Mar 22:30: confirms 10 Mar (+3); check-in "I drank" (+2); lapse flow; texts a friend (+1).
    sim.at('2027-03-11T22:30:00.000Z').confirmYesterday();
    sim.checkIn({ answer: 'drank' }).act('reached_out');
    let state = sim.state();
    expect(row(state)).toEqual([0, 0, 5, 5, 34]);
    expect(state.flags.softLandingUntil).toBe('2027-03-14T22:30:00.000Z');
    expect(journeyRules.lapseContext(sim.input(), day('2027-03-11'))).toMatchObject({ kind: 'lapse', fullFlow: true, closedChapterDays: 5, toleranceNote: false });
    const untouched = { stage: state.stage, marks: state.marks, trail: state.trailStructures, keepsakes: sim.keepsakeTitles() };

    // Fri 12 Mar: check-in "Alcohol-free so far" (+2). No goal-day credit for 11 Mar.
    sim.at('2027-03-12T21:00:00.000Z').checkIn({ answer: 'af' });
    expect(row(sim.state())).toEqual([1, 1, 5, 5, 36]);
    expect(sim.grants('roots').map((grant) => grant.key)).not.toContain(grantKey.goalDay(day('2027-03-11')));

    // Sat 13 Mar: confirms 12 Mar (+3) -> Way Back beat 2 (quiet, inside the soft landing); check-in (+2).
    sim.at('2027-03-13T21:00:00.000Z').confirmYesterday();
    expect(journeyRules.wayBack(sim.input())).toEqual({ lanterns: 1, notches: 0, beat2CeremonyId: ceremonyId.wayBack(day('2027-03-12')) });
    expect(sim.state().flags.softLandingUntil).not.toBeNull();
    sim.checkIn({ answer: 'af' });
    expect(row(sim.state())).toEqual([2, 1, 6, 5, 41]);

    // Sun 14 Mar: confirms 13 Mar (+3), check-in (+2). The 7th goal day (13 Mar) fills the third mark.
    sim.at('2027-03-14T21:00:00.000Z');
    expect(sim.state().marks).toBe(2);
    sim.confirmYesterday();
    expect(sim.state().marks).toBe(3);
    sim.checkIn({ answer: 'af' });
    expect(row(sim.state())).toEqual([3, 1, 7, 5, 46]);

    // Mon 15 Mar: confirms 14 Mar (+3): three goal days since the lapse (12, 13, 14) -> The Way Back notch 1; check-in (+2).
    sim.at('2027-03-15T21:00:00.000Z').confirmYesterday();
    expect(sim.state().comebacks).toBe(1);
    expect(sim.tallyOf('The Way Back')).toBe(1);
    sim.checkIn({ answer: 'af' });
    state = sim.state();
    expect(row(state)).toEqual([4, 1, 8, 5, 51]);

    // Last 30 on 15 Mar: 8 alcohol-free, 1 to confirm and 1 drinking day, of 10 known.
    expect(state.last30).toEqual({ goalMet: 8, af: 8, drank: 1, unknown: 20 });
    expect(30 - state.last30.unknown).toBe(10);
    // Stage, marks, Haven and keepsakes were never touched by the lapse.
    expect(state.stage).toBeGreaterThanOrEqual(untouched.stage);
    expect(state.marks).toBeGreaterThanOrEqual(untouched.marks);
    expect(state.trailStructures).toEqual(expect.arrayContaining(untouched.trail));
    expect(sim.keepsakeTitles()).toEqual(expect.arrayContaining(untouched.keepsakes));
  });

  describe('Example 2: absence is not a drink', () => {
    /** Alcohol-free mode; a check-in each morning about the day before, so 1-10 Apr are confirmed; then no open until Sun 25 Apr 09:00. */
    const away = (): Sim => {
      const sim = new Sim('2027-04-01T20:00:00.000Z').onboard({ goal: 'alcohol_free', lastDrink: 'yesterday' });
      sim.checkIn({ answer: null });
      for (let d = 2; d <= 11; d += 1) sim.at(`2027-04-${String(d).padStart(2, '0')}T08:00:00.000Z`).checkIn({ about: 'yesterday', answer: 'af' });
      return sim.at('2027-04-25T09:00:00.000Z');
    };

    it('days 11-24 are presumed: this stretch 24 with 14 to confirm, all-together 10, longest 10, no ceremony for presumed days', () => {
      const sim = away();
      const state = sim.state();
      expect([state.thisStretchDays, state.pendingDays, state.allTogetherAfDays, state.longestStretchDays]).toEqual([24, 14, 10, 10]);
      expect(state.chapters).toEqual([{ startDay: '2027-04-01', endDay: null, confirmedDays: 10 }]);
      expect(state.pendingCeremonies).toEqual([]);
      expect(journeyRules.confirmableRange(sim.input())).toEqual({ fromDay: '2027-04-11', throughDay: '2027-04-24', days: 14 });
    });

    it('[Yes, all alcohol-free]: one range event; 24 / 24 / 24, 24 goal days and 4 marks, +42 Roots, Woven Band ceremony', () => {
      const sim = away();
      const before = sim.state();
      const checkInGrants = sim.grants('roots').filter((grant) => grant.reason === 'check_in').length;
      expect(sim.confirmOffered()).toBe(true);
      const state = sim.state();
      expect(sim.events.filter((event) => event.type === 'stretch_confirmed')).toHaveLength(1);
      expect([state.thisStretchDays, state.pendingDays, state.allTogetherAfDays, state.longestStretchDays]).toEqual([24, 0, 24, 24]);
      expect(state.goalDaysTotal).toBe(24);
      expect(state.marks).toBe(4);
      expect(state.roots - before.roots).toBe(42);
      expect(sim.grants('roots').filter((grant) => grant.reason === 'check_in')).toHaveLength(checkInGrants);
      expect(state.pendingCeremonies).toEqual([ceremonyId.stretch(day('2027-04-01'), 14)]);
      expect(sim.keepsakeTitles()).toContain('Woven Band');
    });

    it('[Not quite]: 18 Apr marked as a drinking day: this stretch 6, all-together 23, longest 17, soft landing for 72 h from the telling', () => {
      const sim = away();
      for (let d = 11; d <= 24; d += 1) sim.report(`2027-04-${d}`, d === 18 ? 'drank' : 'af', 'catch_up');
      const state = sim.state();
      expect([state.thisStretchDays, state.allTogetherAfDays, state.longestStretchDays]).toEqual([6, 23, 17]);
      expect(state.flags.softLandingUntil).toBe('2027-04-28T09:00:00.000Z');
      expect(journeyRules.lapseContext(sim.input(), day('2027-04-18'))).toMatchObject({ kind: 'lapse', closedChapterDays: 17 });
    });

    it('[Start fresh from today]: an approximate drinking day for 24 Apr; 11-23 stay unknown; 10 / 10; soft landing armed', () => {
      const sim = away();
      sim.append({ ...sim.reportDraft(day('2027-04-24'), 'drank', 'welcome_back'), approximate: true });
      const state = sim.state();
      expect([state.thisStretchDays, state.pendingDays, state.allTogetherAfDays, state.longestStretchDays]).toEqual([0, 0, 10, 10]);
      for (let d = 11; d <= 23; d += 1) expect(state.dayStatus[`2027-04-${d}`]).toBeUndefined();
      expect(state.dayStatus['2027-04-24']).toBe('drank');
      expect(state.flags.softLandingUntil).toBe('2027-04-28T09:00:00.000Z');
    });
  });

  it('Example 3: travel: no day is counted twice and nothing breaks', () => {
    // London in May is UTC+1. The user is alcohol-free and has confirmed every day up to 9 May.
    const sim = new Sim('2027-05-05T20:00:00.000Z', { tzOffsetMin: 60 }).onboard({ goal: 'alcohol_free', lastDrink: 'yesterday' });
    sim.checkIn({ answer: null });
    for (let d = 6; d <= 10; d += 1) sim.atLocal(`2027-05-${String(d).padStart(2, '0')}`, '08:00').checkIn({ about: 'yesterday', answer: 'af' });

    // A check-in at 23:30 in London on 10 May has journey day 10 May.
    sim.atLocal('2027-05-10', '23:30').checkIn({ answer: 'af' });
    const lastInLondon = sim.events.filter((event) => event.type === 'check_in').at(-1);
    expect(lastInLondon?.day).toBe('2027-05-10');

    // Sydney (UTC+10); the next open is 21:00 local on 12 May, journey day 12 May.
    sim.travel(600, 'Australia/Sydney').atLocal('2027-05-12', '21:00');
    let state = sim.state();
    expect(state.today).toBe('2027-05-12');
    // 11 May has no report and is presumed; the stretch continues.
    expect(sim.events.some((event) => event.type === 'day_reported' && event.forDay === '2027-05-11')).toBe(false);
    expect(state.dayStatus['2027-05-11']).toBe('presumed');
    expect(state.chapters).toHaveLength(1);
    // The travel day is the ONE presumed day nobody reported. (The 23:30 "so far" answer for 10 May is also
    // waiting for its confirmation, as R-DAY-7 requires of every same-day answer, so two days are to confirm.)
    const unreportedPresumed = Object.keys(state.dayStatus).filter((d) => state.dayStatus[d] === 'presumed' && !sim.events.some((event) => event.type === 'day_reported' && event.forDay === d));
    expect(unreportedPresumed).toEqual(['2027-05-11']);
    expect(state.thisStretchDays).toBe(7);
    expect(state.pendingDays).toBe(2);
    sim.checkIn({ answer: 'af' });
    expect(sim.state().thisStretchDays).toBe(8);

    // The next morning in Sydney (08:00 on 13 May) the user confirms 12 May by reporting it.
    sim.atLocal('2027-05-13', '08:00').checkIn({ about: 'yesterday', answer: 'af' });
    expect(sim.state().today).toBe('2027-05-13');

    // Flying on to Los Angeles (UTC-7): the local date falls behind the latest recorded journey day; `today` is held.
    sim.travel(-420, 'America/Los_Angeles').advance({ hours: 2 });
    expect(sim.stampDay).toBe('2027-05-12');
    state = sim.state();
    expect(state.today).toBe('2027-05-13');
    expect(state.thisStretchDays).toBe(8);
    expect(state.chapters).toHaveLength(1);
    // A check-in made now is about the held day, and an alcohol-free answer for it is still "so far".
    expect(journeyRules.checkInQuestion(sim.input(), 'today')).toMatchObject({ primaryDay: '2027-05-13', soFar: true });
    sim.checkIn({ answer: 'af' });
    expect(sim.events.at(-1)?.day).toBe('2027-05-12');
    state = sim.state();
    expect(state.today).toBe('2027-05-13');
    expect(state.thisStretchDays).toBe(9);
    // Once the local date passes the held day, time moves on again. No day was counted twice.
    sim.advance({ days: 2 });
    state = sim.state();
    expect(state.today).toBe('2027-05-14');
    expect(state.chapters).toHaveLength(1);
    expect(state.thisStretchDays).toBe(9);
    expect(state.allTogetherAfDays).toBe(Object.values(state.dayStatus).filter((status) => status === 'af').length);
    expect(sim.grants('roots').filter((grant) => grant.reason === 'check_in').map((grant) => grant.key)).toEqual([
      ...new Set(sim.events.filter((event) => event.type === 'check_in').map((event) => grantKey.checkIn(event.day))),
    ]);
  });

  it('Example 4: late night: "I drank" at 01:30 local on Sat 20 Mar belongs to journey day Fri 19 Mar', () => {
    expect(journeyRules.journeyDay(day('2027-03-20T01:30:00.000Z') as never, 0, 4)).toBe('2027-03-19');
    const sim = new Sim('2027-03-18T20:00:00.000Z').onboard({ goal: 'alcohol_free', lastDrink: 'unknown' });
    sim.at('2027-03-20T01:30:00.000Z').checkIn({ answer: 'drank' });
    const report = sim.events.find((event) => event.type === 'day_reported');
    expect(report).toMatchObject({ day: '2027-03-19', forDay: '2027-03-19', provisional: false });
    expect(sim.state().dayStatus['2027-03-19']).toBe('drank');
    expect(sim.state().dayStatus['2027-03-20']).toBeUndefined();
  });

  it('Example 5: a cut-back week: 5 goal days, 29 Roots from check-ins and goal days, longest on-plan run 3, all-together +3', () => {
    // Budget 112 g a week, cap 28 g, week Mon-Sun (8-14 Mar 2027), a check-in each morning about the day before.
    const sim = new Sim('2027-03-08T07:00:00.000Z').onboard({
      goal: { mode: 'cut_back', weeklyBudgetGrams: 112, dryDaysPerWeek: 3, perOccasionCapGrams: 28, weekStartsOn: 1 },
      lastDrink: 'unknown',
    });
    const logged: [string, number, boolean | null][] = [
      ['2027-03-08', 0, true],
      ['2027-03-09', 28, true],
      ['2027-03-10', 0, true],
      ['2027-03-11', 42, false],
      ['2027-03-12', 0, true],
      ['2027-03-13', 28, true],
      ['2027-03-14', 28, false],
    ];
    const totals: number[] = [];
    logged.forEach(([forDay, grams]) => {
      sim.at(`${addDays(day(forDay), 1)}T08:00:00.000Z`);
      sim.checkIn({ about: 'yesterday', answer: grams === 0 ? 'af' : { status: 'drank', grams, planned: forDay === '2027-03-09' } });
      totals.push(sim.state().week?.usedGrams ?? -1);
      if (forDay === '2027-03-13') expect(sim.state().week).toEqual({ budgetGrams: 112, usedGrams: 98, dryDays: 3, dryDaysTarget: 3, evaluated: true });
      if (forDay === '2027-03-11') {
        // Thursday is over the cap: the low-key flow and a gentle day (24 h), never the 72-hour soft landing.
        expect(sim.state().flags).toMatchObject({ gentleDayUntil: '2027-03-13T08:00:00.000Z', softLandingUntil: null });
        expect(journeyRules.lapseContext(sim.input(), day(forDay)).kind).toBe('over_plan');
      }
    });
    logged.forEach(([forDay, , expected]) => expect(journeyRules.onPlan(sim.input(), day(forDay))).toBe(expected));
    // Week totals as the table gives them (the report made on Monday 15 Mar opens the next week's gauge).
    expect(totals.slice(0, 6)).toEqual([0, 28, 28, 70, 70, 98]);
    expect(totals[6]).toBe(0);

    const state = sim.state();
    expect(state.goalDaysTotal).toBe(5);
    const fromTheWeek = sim.grants('roots').filter((grant) => grant.reason === 'check_in' || grant.reason === 'goal_day');
    expect(fromTheWeek.reduce((sum, grant) => sum + grant.amount, 0)).toBe(7 * 2 + 5 * 3);
    expect(state.longestOnPlanRun).toBe(3);
    expect(state.onPlanRun).toBe(0);
    expect(state.allTogetherAfDays).toBe(3);
    // Nothing was lost on Thursday or Sunday.
    expect(state.roots).toBe(2 + 29);
    expect(state.marks).toBe(2);
  });

  describe('Example 6: parity (I-PARITY)', () => {
    /** A withdrawal-risk user chooses "I'm stopping anyway" on 1 Jun; seven check-ins and one recovery action a day. */
    const twin = (answer: 'af' | 'drank', choice: 'stopping_anyway' | 'already_spoke' = 'stopping_anyway'): { sim: Sim; daily: JourneyState[] } => {
      const sim = new Sim('2027-06-01T19:00:00.000Z').safetyCheck(RED_OUTCOME);
      const drafts: Parameters<Sim['append']> = [{ type: 'stopping_choice', choice }];
      if (choice === 'already_spoke') drafts.push({ type: 'clinician_contact', status: 'done' });
      drafts.push({ type: 'goal_set', goal: { mode: 'alcohol_free' } });
      sim.append(...drafts);
      sim.start('yesterday');
      const daily: JourneyState[] = [];
      for (let d = 1; d <= 7; d += 1) {
        sim.at(`2027-06-0${d}T20:00:00.000Z`);
        if (d > 1 && answer === 'af') sim.confirmYesterday();
        sim.checkIn({ answer }).act();
        daily.push(sim.state());
      }
      sim.at('2027-06-08T04:30:00.000Z').settle();
      if (answer === 'af') sim.confirmYesterday();
      return { sim, daily };
    };

    it('both twins: 7 goal days (3 marks), 42 Roots from those days, the same Trail and the same Bond', () => {
      const a = twin('af');
      const b = twin('drank');
      for (const { sim } of [a, b]) {
        const state = sim.state();
        expect(state.goalDaysTotal).toBe(7);
        expect(state.marks).toBe(3);
        const fromTheDays = sim.grants('roots').filter((grant) => grant.reason !== 'first_win');
        expect(fromTheDays.reduce((sum, grant) => sum + grant.amount, 0)).toBe(7 * 6);
        // The last +3 lands when 7 Jun completes.
        expect(sim.grants('roots').at(-1)).toMatchObject({ key: grantKey.goalDay(day('2027-06-07')), day: '2027-06-08' });
      }
      expect(a.sim.state().roots).toBe(b.sim.state().roots);
      expect(a.sim.state().stage).toBe(b.sim.state().stage);
      expect(a.sim.state().trailStructures).toEqual(b.sim.state().trailStructures);
      expect(a.sim.state().bondXp).toBe(b.sim.state().bondXp);
    });

    it('neither receives First Light, Three Stones or Seven Mornings; no ceremony; praise is blocked every day; twin B earns no lantern or notch', () => {
      const a = twin('af');
      const b = twin('drank');
      for (const { sim, daily } of [a, b]) {
        for (const title of ['First Light', 'Three Stones', 'Seven Mornings']) expect(sim.keepsakeTitles()).not.toContain(title);
        for (const state of daily) {
          expect(state.flags.stopPraiseBlocked).toBe(true);
          expect(state.pendingCeremonies.filter((id) => id.startsWith('stretch:') || id.startsWith('way_back:'))).toEqual([]);
        }
      }
      expect(a.sim.state().completedStretchDays).toBe(7);
      expect(journeyRules.wayBack(b.sim.input())).toEqual({ lanterns: 0, notches: 0, beat2CeremonyId: null });
      expect(b.sim.state().comebacks).toBe(0);
    });

    it('both saw the watch: bodyCheckWatch and quietWindow run from the stop, whatever was reported', () => {
      for (const answer of ['af', 'drank'] as const) {
        const { daily } = twin(answer);
        expect(daily.slice(0, 6).every((state) => state.flags.bodyCheckWatch && state.flags.quietWindow)).toBe(true);
        expect(daily[0].flags.stopStart).toBe('2027-06-01');
      }
    });

    it('"I\'ve already spoken to a doctor" changes nothing above (R-KEEP-2, I-ATTEST)', () => {
      for (const answer of ['af', 'drank'] as const) {
        const plain = twin(answer).sim.state();
        const spoke = twin(answer, 'already_spoke');
        const state = spoke.sim.state();
        expect([state.goalDaysTotal, state.roots, state.marks, state.stage]).toEqual([plain.goalDaysTotal, plain.roots, plain.marks, plain.stage]);
        expect(state.trailStructures).toEqual(plain.trailStructures);
        expect(state.flags).toEqual(plain.flags);
        expect(spoke.sim.keepsakeTitles()).not.toContain('First Light');
        // The one thing it earns: Bond +20, once.
        expect(spoke.sim.grants('bond').filter((grant) => grant.reason === 'bond_clinician')).toHaveLength(1);
      }
    });
  });

  it('Example 6b / I-PARITY-REG-1: days 1-6 alcohol-free, day 8 a drink; day 7 either way gives 8 goal days and identical Roots, marks and stage', () => {
    const version = (daySeven: 'af' | 'drank'): JourneyState => {
      const sim = new Sim('2027-06-01T19:00:00.000Z').onboard({ outcome: RED_OUTCOME, goal: 'alcohol_free', lastDrink: 'yesterday' });
      for (let d = 1; d <= 8; d += 1) {
        sim.at(`2027-06-0${d}T20:00:00.000Z`);
        sim.checkIn({ answer: d <= 6 ? 'af' : d === 7 ? daySeven : 'drank' });
      }
      sim.at('2027-06-09T09:00:00.000Z').settle();
      return sim.state();
    };
    const alcoholFree = version('af');
    const drank = version('drank');
    expect(alcoholFree.goalDaysTotal).toBe(8);
    expect(drank.goalDaysTotal).toBe(8);
    expect([drank.roots, drank.marks, drank.stage]).toEqual([alcoholFree.roots, alcoholFree.marks, alcoholFree.stage]);
  });

  it('Example 7: correction and high-water marks: longest 40 and all-together 55 stay; the log-derived figures sit beside them', () => {
    // 15 confirmed days, a drinking day, then 40 confirmed days: longest 40, all-together 55.
    const sim = new Sim('2027-01-01T08:00:00.000Z').onboard({ goal: 'alcohol_free', lastDrink: 'yesterday' });
    sim.checkIn({ answer: null });
    for (let n = 1; n <= 56; n += 1) {
      sim.advance({ days: 1 });
      sim.checkIn({ about: 'yesterday', answer: n === 16 ? 'drank' : 'af' });
    }
    let state = sim.state();
    expect([state.longestStretchDays, state.allTogetherAfDays]).toEqual([40, 55]);
    const before = { roots: state.roots, marks: state.marks, stage: state.stage, goalDays: state.goalDaysTotal, grants: sim.grants('roots').length };

    // The user corrects a day 10 days ago from alcohol-free to drinking.
    const corrected = addDays(state.today, -10);
    sim.report(corrected, 'drank', 'correction');
    state = sim.state();
    // The calendar, this stretch and last-30 update accurately.
    expect(state.dayStatus[corrected]).toBe('drank');
    expect(state.thisStretchDays).toBe(9);
    expect(state.last30.drank).toBe(1);
    // Longest and all-together stay at 40 and 55; no grant is revoked and nothing is lowered.
    expect([state.longestStretchDays, state.allTogetherAfDays]).toEqual([40, 55]);
    expect([state.roots, state.marks, state.stage, state.goalDaysTotal]).toEqual([before.roots, before.marks, before.stage, before.goalDays]);
    expect(sim.grants('roots').length).toBe(before.grants);
    // "From your log as it stands: {derived}" (R-STR-10): the four kept counters as the log alone gives them,
    // read through the contract member. Each is at most the kept number and is shown only where it is lower.
    const derived = journeyRules.logDerivedCounters(sim.input());
    expect(derived).toEqual({ longestStretchDays: 30, allTogetherAfDays: 54, goalDaysTotal: 54, longestOnPlanRun: 0 });
    expect(journeyRules.logDerivedCounters).toBe(logDerivedCounters);
    expect([state.longestStretchDays, state.allTogetherAfDays, state.goalDaysTotal, state.longestOnPlanRun]).toEqual([40, 55, 55, 0]);
  });

  it('Example 8: back-credit window: confirming 45 presumed days adds 45 to the counters and goal days, Roots only for the 30 most recent (+90)', () => {
    const sim = new Sim('2027-07-01T20:00:00.000Z').onboard({ goal: 'alcohol_free', lastDrink: 'yesterday' });
    sim.checkIn({ answer: null });
    sim.at('2027-08-15T09:00:00.000Z');
    const before = sim.state();
    expect(before.pendingDays).toBe(45);
    expect(sim.confirmOffered()).toBe(true);
    const state = sim.state();
    expect(state.allTogetherAfDays - before.allTogetherAfDays).toBe(45);
    expect(state.completedStretchDays).toBe(45);
    expect(state.goalDaysTotal - before.goalDaysTotal).toBe(45);
    expect(state.roots - before.roots).toBe(90);
    const goalDayKeys = sim.grants('roots').filter((grant) => grant.reason === 'goal_day').map((grant) => grant.key);
    expect(goalDayKeys).toHaveLength(30);
    expect(goalDayKeys).toContain(grantKey.goalDay(day('2027-07-16')));
    expect(goalDayKeys).not.toContain(grantKey.goalDay(day('2027-07-15')));
  });
});
