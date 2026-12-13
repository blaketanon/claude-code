// Spec 8.1 over a log: frozen event days (R-T2), the check-in question (R-T3), `today` and clock-suspect
// events (R-T4, R-T5).
import { ceremonyId, grantKey } from '@/contracts/constants';
import { addDays } from '@/contracts/schemas/primitives';
import { RED_OUTCOME } from '@/contracts/testing/fixtures';

import { journeyRules } from '../index';
import { Sim, day, greenUser } from '../testing/sim';

describe('8.1 time, over a log', () => {
  it('R-T2: every event keeps the instant, zone, offset and day it was written with; a later zone or rollover change never re-keys it', () => {
    const sim = greenUser();
    sim.checkIn({ answer: 'af' });
    sim.at('2027-03-07T02:30:00.000Z').checkIn({ answer: 'drank' });
    // 02:30 is before the 04:00 rollover: the report belongs to 6 Mar and stays there.
    const stamped = sim.events.map((event) => [event.at, event.tz, event.tzOffsetMin, event.day]);
    expect(sim.events.at(-1)).toMatchObject({ day: '2027-03-06', tz: 'Europe/London', tzOffsetMin: 0 });
    // The user moves to Sydney and sets the rollover to midnight: the old events read exactly as before.
    sim.travel(600, 'Australia/Sydney');
    sim.rolloverHour = 0;
    const state = sim.state();
    expect(sim.events.map((event) => [event.at, event.tz, event.tzOffsetMin, event.day])).toEqual(stamped);
    expect(state.dayStatus['2027-03-06']).toBe('drank');
    expect(state.dayStatus['2027-03-07']).toBeUndefined();
    expect(state.showUpDays).toBe(1);
    // New events are stamped with the new zone and rollover.
    sim.at('2027-03-07T14:30:00.000Z').checkIn({ answer: 'af' });
    expect(sim.events.at(-1)).toMatchObject({ day: '2027-03-08', tz: 'Australia/Sydney', tzOffsetMin: 600 });
  });

  describe('R-T3: the check-in day question', () => {
    it('R-T3: between 04:00 and 11:59 the question is about yesterday when yesterday has no report; from 12:00 it is about today', () => {
      const sim = greenUser();
      sim.checkIn({ answer: null });
      sim.at('2027-03-08T09:00:00.000Z');
      expect(journeyRules.checkInQuestion(sim.input())).toEqual({
        primaryDay: '2027-03-07', primaryIs: 'yesterday', soFar: false, alreadyReported: false, confirmDay: null, alsoAskYesterday: false,
      });
      sim.at('2027-03-08T12:00:00.000Z');
      expect(journeyRules.checkInQuestion(sim.input())).toEqual({
        primaryDay: '2027-03-08', primaryIs: 'today', soFar: true, alreadyReported: false, confirmDay: null, alsoAskYesterday: true,
      });
      // Before the rollover the journey day is still "today".
      sim.at('2027-03-09T02:00:00.000Z');
      expect(journeyRules.checkInQuestion(sim.input())).toMatchObject({ primaryDay: '2027-03-08', primaryIs: 'today', soFar: true });
    });

    it('R-T3: once yesterday has a firm report the morning question moves to today', () => {
      const sim = greenUser();
      sim.at('2027-03-07T09:00:00.000Z').checkIn({ about: 'yesterday', answer: 'af' });
      expect(journeyRules.checkInQuestion(sim.input())).toMatchObject({ primaryDay: '2027-03-07', primaryIs: 'today', alsoAskYesterday: false, confirmDay: null });
    });

    it('R-T3: a "so far" yesterday puts the one-tap row first, at any time of day; [Yes] is a single-day range', () => {
      const sim = greenUser();
      sim.checkIn({ answer: 'af' });
      for (const now of ['2027-03-07T09:00:00.000Z', '2027-03-07T15:00:00.000Z', '2027-03-07T23:00:00.000Z']) {
        expect(journeyRules.checkInQuestion(sim.at(now).input())).toMatchObject({ confirmDay: '2027-03-06', primaryDay: '2027-03-07', primaryIs: 'today', alsoAskYesterday: false });
      }
      sim.confirm('2027-03-06', '2027-03-06');
      expect(journeyRules.checkInQuestion(sim.input()).confirmDay).toBeNull();
      expect(sim.state().dayStatus['2027-03-06']).toBe('af');
    });

    it('R-T3: a day that already has a firm report is not asked about again; a "so far" day still is', () => {
      const sim = greenUser();
      sim.at('2027-03-07T09:00:00.000Z').checkIn({ about: 'yesterday', answer: 'drank' });
      expect(journeyRules.checkInQuestion(sim.input(), 'yesterday')).toMatchObject({ primaryDay: '2027-03-06', alreadyReported: true });
      sim.at('2027-03-07T13:00:00.000Z').checkIn({ answer: 'af' });
      expect(journeyRules.checkInQuestion(sim.input())).toMatchObject({ primaryDay: '2027-03-07', alreadyReported: false, soFar: true });
      sim.checkIn({ answer: 'drank' });
      expect(journeyRules.checkInQuestion(sim.input())).toMatchObject({ primaryDay: '2027-03-07', alreadyReported: true });
    });

    it('R-T3: the toggle forces the day; a day before onboarding is never offered and a future day can never be reported', () => {
      const sim = greenUser();
      // On the onboarding day there is no yesterday to ask about, whatever the toggle says.
      expect(journeyRules.checkInQuestion(sim.input(), 'yesterday')).toMatchObject({ primaryDay: '2027-03-06', primaryIs: 'today', alsoAskYesterday: false });
      sim.at('2027-03-07T09:00:00.000Z');
      expect(journeyRules.checkInQuestion(sim.input(), 'today')).toMatchObject({ primaryDay: '2027-03-07', primaryIs: 'today', alsoAskYesterday: true });
      sim.at('2027-03-07T15:00:00.000Z');
      expect(journeyRules.checkInQuestion(sim.input(), 'yesterday')).toMatchObject({ primaryDay: '2027-03-06', primaryIs: 'yesterday', soFar: false });
      for (const about of [undefined, 'today', 'yesterday'] as const) {
        expect(journeyRules.checkInQuestion(sim.input(), about).primaryDay <= sim.today).toBe(true);
      }
    });
  });

  describe('R-T4: today never moves backwards', () => {
    it('R-T4: today = max(journeyDay(now), latest non-suspect event day): westward travel and a clock set back hold it', () => {
      // 08:00 on 13 May in Sydney (UTC+10).
      const sim = new Sim('2027-05-12T22:00:00.000Z', { tzOffsetMin: 600 }).onboard();
      sim.checkIn({ answer: 'af' });
      expect(sim.today).toBe('2027-05-13');
      // Los Angeles (UTC-7): the local journey day is 12 May.
      sim.travel(-420).advance({ hours: 1 });
      expect(sim.stampDay).toBe('2027-05-12');
      expect(sim.today).toBe('2027-05-13');
      // The clock is set back a few hours: still held.
      sim.advance({ hours: -6 });
      expect(sim.today).toBe('2027-05-13');
      expect(sim.state().flags.clockSuspect).toBe(false);
    });

    it('R-T4: eastward travel may jump a day forward, leaving it presumed (alcohol-free mode) or unknown (tracking); no chapter ends', () => {
      for (const goal of ['alcohol_free', 'tracking'] as const) {
        const sim = new Sim('2027-05-10T22:30:00.000Z', { tzOffsetMin: 60 }).onboard({ goal });
        sim.checkIn({ answer: 'af' });
        sim.travel(600).at('2027-05-12T11:00:00.000Z');
        const state = sim.state();
        expect(state.today).toBe('2027-05-12');
        expect(state.dayStatus['2027-05-11']).toBe(goal === 'alcohol_free' ? 'presumed' : undefined);
        expect(state.chapters).toHaveLength(1);
        expect(state.dayStatus['2027-05-11']).not.toBe('drank');
      }
    });

    it('R-T4: an event is clock-suspect when a LATER clock_confirmed has an earlier journey day than the event', () => {
      const sim = greenUser();
      sim.checkIn({ answer: 'af' });
      // The device clock jumps a year ahead and a check-in is written.
      sim.at('2028-03-06T20:00:00.000Z').checkIn({ answer: 'af' });
      expect(journeyRules.suspectEvents(sim.input())).toEqual([]);
      // The clock is put right and the user confirms the date.
      sim.at('2027-03-07T20:00:00.000Z').append({ type: 'clock_confirmed' });
      const suspect = journeyRules.suspectEvents(sim.input());
      expect(suspect.length).toBeGreaterThan(0);
      expect(suspect.every((event) => event.day === '2028-03-06')).toBe(true);
      expect(suspect.map((event) => event.seq)).toEqual([...suspect.map((event) => event.seq)].sort((a, b) => a - b));
      // A confirmation BEFORE an event never makes it suspect.
      sim.at('2027-03-08T20:00:00.000Z').checkIn({ answer: 'af' });
      expect(journeyRules.suspectEvents(sim.input()).some((event) => event.day === '2027-03-08')).toBe(false);
    });
  });

  describe('R-T5: clockSuspect', () => {
    it('R-T5: true when journeyDay(now) is more than 400 days after the latest event day', () => {
      const sim = greenUser();
      sim.checkIn({ answer: 'af' });
      expect(sim.at('2028-04-09T20:00:00.000Z').state().flags.clockSuspect).toBe(false); // exactly 400 days (2028 is a leap year)
      expect(sim.at('2028-04-10T20:00:00.000Z').state().flags.clockSuspect).toBe(true);
    });

    it('R-T5: true when now is more than 48 h before the latest event (the clock was ahead when something was written)', () => {
      const sim = greenUser();
      sim.at('2027-03-10T20:00:00.000Z').checkIn({ answer: 'af' });
      expect(sim.at('2027-03-08T20:00:00.000Z').state().flags.clockSuspect).toBe(false); // exactly 48 h
      expect(sim.at('2027-03-08T19:59:00.000Z').state().flags.clockSuspect).toBe(true);
    });

    it('R-T5: while true no ceremony fires and no goal-day grant is issued', () => {
      const sim = greenUser();
      sim.checkIn({ answer: 'af' });
      sim.at('2027-03-07T09:00:00.000Z').confirmYesterday();
      expect(sim.state().pendingCeremonies).toContain(ceremonyId.stretch(day('2027-03-06'), 1));
      // A tracking-style day waiting for its credit: 7 Mar is reported and will be complete tomorrow.
      sim.checkIn({ answer: 'af' });
      sim.at('2028-06-01T09:00:00.000Z');
      const state = sim.state();
      expect(state.flags.clockSuspect).toBe(true);
      expect(state.pendingCeremonies).toEqual([]);
      const before = sim.grants('roots').length;
      sim.confirm('2027-03-07', '2027-03-07');
      expect(sim.grants('roots').filter((grant) => grant.reason === 'goal_day')).toHaveLength(1);
      expect(sim.grants('roots')).toHaveLength(before);
      expect(journeyRules.dueEvents(sim.input(), sim.ids).filter((draft) => draft.type === 'grant')).toEqual([]);
    });

    it('R-T5: an event written with the clock one year ahead, then clock_confirmed, yields today = journeyDay(now) and no future-dated presumption', () => {
      const sim = greenUser();
      sim.checkIn({ answer: 'af' });
      sim.at('2027-03-07T09:00:00.000Z').confirmYesterday();
      const honest = sim.state();
      // One year ahead: a check-in is written.
      sim.at('2028-03-07T09:00:00.000Z').checkIn({ answer: 'af' });
      const ahead = sim.state();
      // Clock restored: today is held in the future and the app asks "Is today {date}?".
      sim.at('2027-03-07T10:00:00.000Z');
      let state = sim.state();
      expect(state.today).toBe('2028-03-07');
      expect(state.flags.clockSuspect).toBe(true);
      // [Yes] appends clock_confirmed, which re-bases time.
      sim.append({ type: 'clock_confirmed' });
      state = sim.state();
      expect(state.today).toBe(journeyRules.journeyDay(sim.now, 0, 4));
      expect(state.today).toBe('2027-03-07');
      expect(state.flags.clockSuspect).toBe(false);
      expect(Object.keys(state.dayStatus).every((d) => d <= '2027-03-07')).toBe(true);
      expect(state.thisStretchDays).toBe(honest.thisStretchDays);
      expect(state.pendingDays).toBe(0);
      // Suspect events are never deleted, but their day statuses are ignored by every rule.
      expect(sim.events.some((event) => event.day === '2028-03-07')).toBe(true);
      expect(state.dayStatus['2028-03-07']).toBeUndefined();
      // Grants already issued stay, and the high-water marks keep every displayed number from dropping.
      expect(state.roots).toBe(ahead.roots);
      expect(state.showUpDays).toBe(ahead.showUpDays);
      expect(state.allTogetherAfDays).toBeGreaterThanOrEqual(ahead.allTogetherAfDays);
      expect(state.goalDaysTotal).toBeGreaterThanOrEqual(ahead.goalDaysTotal);
      // "That was today": a fresh report for today.
      const suspectReport = journeyRules.suspectEvents(sim.input()).find((event) => event.type === 'day_reported');
      expect(suspectReport).toBeDefined();
      sim.report(state.today, 'af', 'correction');
      expect(sim.state().dayStatus[state.today]).toBe('presumed');
    });

    it('R-T5: a goal chosen while the clock was ahead still applies after the confirmation, from the confirmed day', () => {
      const sim = greenUser();
      sim.at('2028-03-07T09:00:00.000Z').setGoal('tracking');
      sim.at('2027-03-07T10:00:00.000Z').append({ type: 'clock_confirmed' });
      const state = sim.state();
      expect(state.goal).toEqual({ mode: 'tracking' });
      expect(state.flags.stopPraiseBlocked).toBe(true);
      expect(addDays(state.today, 0)).toBe('2027-03-07');
    });

    it('R-T5: a safety card shown while the clock was ahead keeps its 24 hours from the confirmation, not for a year and not for nothing', () => {
      const sim = greenUser();
      sim.at('2028-03-07T09:00:00.000Z').append({ type: 'crisis_card_shown', category: 'crisis', layer: 'device' });
      sim.at('2027-03-07T10:00:00.000Z').append({ type: 'clock_confirmed' });
      expect(sim.state().flags.crisisActiveUntil).toBe('2027-03-08T10:00:00.000Z');
      expect(sim.at('2027-03-08T10:00:00.000Z').state().flags.crisisActiveUntil).toBeNull();
    });

    it('R-GOAL-5 / R-T5: while the clock is suspect the last trusted day is not evaluated: no goal day, no mark and no high-water mark is latched for a day that may not have ended', () => {
      // A tracking user: every logged day is a goal day once it is complete.
      const sim = new Sim('2027-03-01T20:00:00.000Z').onboard({ goal: 'tracking', lastDrink: 'unknown' });
      sim.checkIn({ answer: 'af' });
      expect(sim.state()).toMatchObject({ goalDaysTotal: 0, marks: 0 });
      // 402 days later by the device clock, with nothing in between: was the user away, or is the clock wrong?
      sim.at('2028-04-06T20:00:00.000Z');
      const suspect = sim.state();
      expect(suspect.flags.clockSuspect).toBe(true);
      expect(suspect).toMatchObject({ goalDaysTotal: 0, marks: 0 });
      const owed = journeyRules.dueEvents(sim.input(), sim.ids);
      expect(owed.filter((draft) => draft.type === 'grant' && draft.reason === 'goal_day')).toEqual([]);
      expect(owed.filter((draft) => draft.type === 'high_water')).toEqual([]);
      // The clock was simply wrong: back on the same evening nothing was latched, and the day is still open.
      const sameEvening = journeyRules.derive(sim.input({ now: sim.at('2027-03-01T21:00:00.000Z').now }));
      expect(sameEvening).toMatchObject({ goalDaysTotal: 0, marks: 0 });
      expect(sameEvening.flags.clockSuspect).toBe(false);
      // The user really was away: [Yes] re-bases time, the day is complete, and its mark arrives then.
      sim.at('2028-04-06T20:00:00.000Z').append({ type: 'clock_confirmed' });
      expect(sim.state()).toMatchObject({ goalDaysTotal: 1, marks: 1 });
      expect(sim.state().flags.clockSuspect).toBe(false);
      // Days that were already complete at the last trusted event keep counting while the clock is suspect.
      const earlier = new Sim('2027-03-01T20:00:00.000Z').onboard({ goal: 'tracking', lastDrink: 'unknown' });
      earlier.checkIn({ answer: 'af' });
      earlier.at('2027-03-02T20:00:00.000Z').checkIn({ answer: 'af' });
      expect(earlier.state().goalDaysTotal).toBe(1);
      expect(earlier.at('2028-04-08T20:00:00.000Z').state()).toMatchObject({ goalDaysTotal: 1, marks: 1 });
      expect(earlier.state().flags.clockSuspect).toBe(true);
    });

    it('R-T5 / R-FLAG-5: a body-check watch that was running is not lost on the confirm tap: a suspect last-drink answer counts as "not given" from the confirmed day', () => {
      // A withdrawal-risk user onboarded with the device clock a year ahead: last drink "yesterday", watch on.
      for (const lastDrink of ['yesterday', 'unknown', { daysAgo: 3 }] as const) {
        const sim = new Sim('2028-03-06T20:00:00.000Z').onboard({ outcome: RED_OUTCOME, goal: 'alcohol_free', lastDrink });
        expect(sim.state().flags).toMatchObject({ bodyCheckWatch: true, quietWindow: true });
        // The clock is put right and the user confirms the date.
        sim.at('2027-03-06T21:00:00.000Z').append({ type: 'clock_confirmed' });
        const state = sim.state();
        expect(state.today).toBe('2027-03-06');
        expect(state.risk.withdrawalRisk).toBe(true);
        expect(state.goal).toEqual({ mode: 'alcohol_free' });
        // The flag, the goal and the stop all stand from the confirmed day; so does the watch.
        expect(state.flags).toMatchObject({ stopStart: '2027-03-06', bodyCheckWatch: true, quietWindow: true, stopPraiseBlocked: true });
        // It runs its usual days 0-5 from there.
        expect(journeyRules.derive(sim.input({ now: sim.at('2027-03-11T21:00:00.000Z').now })).flags.bodyCheckWatch).toBe(true);
        expect(journeyRules.derive(sim.input({ now: sim.at('2027-03-12T21:00:00.000Z').now })).flags.bodyCheckWatch).toBe(false);
      }
      // "Today" said nothing about a stop before the confirmation, and says nothing after it.
      const drinking = new Sim('2028-03-06T20:00:00.000Z').onboard({ outcome: RED_OUTCOME, goal: 'alcohol_free', lastDrink: 'today' });
      expect(drinking.state().flags).toMatchObject({ stopStart: null, bodyCheckWatch: false });
      drinking.at('2027-03-06T21:00:00.000Z').append({ type: 'clock_confirmed' });
      expect(drinking.state().flags).toMatchObject({ stopStart: null, bodyCheckWatch: false });
      // A trusted onboarding is read exactly as before.
      const trusted = new Sim('2027-03-06T20:00:00.000Z').onboard({ outcome: RED_OUTCOME, goal: 'alcohol_free', lastDrink: 'yesterday' });
      trusted.at('2027-03-06T21:00:00.000Z').append({ type: 'clock_confirmed' });
      expect(trusted.state().flags).toMatchObject({ stopStart: '2027-03-06', bodyCheckWatch: true });
    });

    it('R-T5: a 400-day silence is confirmed with one tap and time carries on from today', () => {
      const sim = greenUser();
      sim.checkIn({ answer: 'af' });
      sim.at('2028-06-01T09:00:00.000Z');
      expect(sim.state().flags.clockSuspect).toBe(true);
      sim.append({ type: 'clock_confirmed' });
      const state = sim.state();
      expect(state.flags.clockSuspect).toBe(false);
      expect(state.today).toBe('2028-06-01');
      expect(journeyRules.suspectEvents(sim.input())).toEqual([]);
      expect(sim.grants('roots').map((grant) => grant.key)).not.toContain(grantKey.goalDay(day('2027-03-06')));
    });
  });
});
