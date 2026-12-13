// Spec 4.3, 4.8, 4.12 and 8.5: Roots, stages, Bond and grants. One test per rule id; the property versions of
// the named invariants are in journey/__tests__/invariants.property.test.ts.
import { BOND_ACTIONS, BOND_DAILY_CAP, BOND_LEVEL_THRESHOLDS, ROOTS, STAGE_THRESHOLDS, UNLOCK_LIST, grantKey } from '@/contracts/constants';
import { EMPTY_HIGH_WATER } from '@/contracts/defaults';
import { EventDraftSchema } from '@/contracts/schemas/events';
import { addDays } from '@/contracts/schemas/primitives';
import { RED_OUTCOME } from '@/contracts/testing/fixtures';
import type { EventDraft } from '@/contracts/types';

import { journeyRules } from '../../journey';
import { Sim, day, greenUser, redUser } from '../../journey/testing/sim';
import { bondLevelForXp, stageForRoots, unlockedItemIds } from '../index';

const sum = (grants: { amount: number }[]): number => grants.reduce((total, grant) => total + grant.amount, 0);

describe('4.3 Roots sources', () => {
  it('first win +2 once; check-in +2 once per journey day, whatever the answer; recovery action +1 once per day', () => {
    const sim = greenUser();
    expect(sim.grants('roots')).toMatchObject([{ reason: 'first_win', amount: 2, key: 'first_win' }]);
    sim.checkIn({ answer: 'drank' }).checkIn({ answer: null }).act('journal').act('self_care').sos();
    expect(sim.grants('roots').map((grant) => [grant.key, grant.amount])).toEqual([
      ['first_win', 2],
      ['2027-03-06:check_in', 2],
      ['2027-03-06:recovery_action', 1],
    ]);
    // A retaken safety check is not a second first win.
    sim.safetyCheck();
    expect(sim.grants('roots').filter((grant) => grant.reason === 'first_win')).toHaveLength(1);
  });

  it('every recovery action on the 4.3 list earns the day\'s +1; recording clinician contact does not (I-ATTEST)', () => {
    for (const action of ['sos_tool', 'coping_exercise', 'journal', 'reason_edit', 'reached_out', 'plan', 'lapse_debrief', 'reflection', 'safety_plan', 'self_care'] as const) {
      const sim = greenUser();
      sim.act(action);
      expect(sim.grants('roots').filter((grant) => grant.reason === 'recovery_action')).toHaveLength(1);
    }
    const sim = greenUser();
    sim.append({ type: 'clinician_contact', status: 'done' });
    expect(sim.grants('roots').filter((grant) => grant.reason === 'recovery_action')).toHaveLength(0);
  });

  it('pre-install alcohol-free days: +3 per day, capped at 60 Roots in total, one grant', () => {
    const cases: [number, number][] = [[1, 0], [2, 3], [5, 12], [21, 60], [400, 60]];
    for (const [daysAgo, expected] of cases) {
      const sim = new Sim('2027-03-06T20:00:00.000Z').onboard({ lastDrink: { daysAgo } });
      expect(sum(sim.grants('roots').filter((grant) => grant.reason === 'pre_install'))).toBe(expected);
      expect(sim.grants('roots').filter((grant) => grant.reason === 'pre_install').length).toBe(expected === 0 ? 0 : 1);
    }
  });
});

describe('8.5 growth and grants', () => {
  it('R-GROW-1 / I-IDEMP: dueEvents is pure and returns only what should exist and does not; running it twice appends nothing', () => {
    const sim = greenUser({ follow: false });
    sim.checkIn({ answer: 'af' }).act();
    const input = sim.input();
    const first = journeyRules.dueEvents(input, sim.ids);
    // Pure: the same input gives the same grants and marks (keepsake ids aside), and the input is untouched.
    const again = journeyRules.dueEvents(input, sim.ids);
    const strip = (drafts: EventDraft[]): unknown[] => drafts.map((draft) => (draft.type === 'keepsake_added' ? { ...draft, keepsake: { ...draft.keepsake, id: null } } : draft));
    expect(strip(again)).toEqual(strip(first));
    expect(first.filter((draft) => draft.type === 'grant').map((draft) => (draft.type === 'grant' ? draft.key : ''))).toEqual([
      'first_win', '2027-03-06:check_in', '2027-03-06:recovery_action', '2027-03-06:bond_check_in',
    ]);
    for (const draft of first) expect(() => EventDraftSchema.parse(draft)).not.toThrow();
    // Everything owed came back in one call: after appending it nothing more is owed.
    sim.append(...first);
    expect(journeyRules.dueEvents(sim.input(), sim.ids)).toEqual([]);
    // Replaying the batch changes nothing: a grant whose key exists is counted once.
    const before = sim.state();
    const replayed = journeyRules.derive(sim.input({ events: [...sim.events, ...sim.events.slice(-first.length).map((event, index) => ({ ...event, seq: sim.events.length + index + 1 }))] }));
    expect([replayed.roots, replayed.bondXp, replayed.stage, replayed.marks]).toEqual([before.roots, before.bondXp, before.stage, before.marks]);
  });

  it('R-GROW-1: it runs on app open and at rollover: a goal day that completed while the app was closed is credited at the next look', () => {
    const sim = new Sim('2027-03-06T20:00:00.000Z').onboard({ goal: 'tracking' });
    sim.checkIn({ answer: 'af' });
    expect(journeyRules.dueEvents(sim.input(), sim.ids)).toEqual([]);
    sim.at('2027-03-07T04:00:00.000Z');
    const owed = journeyRules.dueEvents(sim.input(), sim.ids);
    expect(owed).toMatchObject([{ type: 'grant', reason: 'goal_day', key: '2027-03-06:goal_day', amount: 3 }, { type: 'high_water' }]);
    expect(journeyRules.dueEvents(new Sim('2027-03-06T20:00:00.000Z').input(), sim.ids)).toEqual([]);
  });

  it('R-GROW-2: a grant amount is a whole number above 0; no negative grant and no spend exists', () => {
    for (const amount of [0, -3, 1.5]) {
      expect(EventDraftSchema.safeParse({ type: 'grant', ledger: 'roots', amount, reason: 'check_in', key: 'x:check_in' }).success).toBe(false);
    }
    for (const draft of journeyRules.dueEvents(greenUser({ follow: false }).checkIn().input(), greenUser().ids)) {
      if (draft.type === 'grant') expect(Number.isInteger(draft.amount) && draft.amount > 0).toBe(true);
    }
    // Even a malformed grant that reached the log cannot lower anything.
    const sim = greenUser();
    const before = sim.state().roots;
    const bad = { ...sim.grants('roots')[0], seq: sim.events.length + 1, amount: -50, key: 'bad:negative' };
    expect(journeyRules.derive(sim.input({ events: [...sim.events, bad] })).roots).toBe(before);
  });

  it('R-GROW-3 / I-HONEST: the same log with one day reported "af" or "drank": Bond identical, Roots for "af" >= Roots for "drank"', () => {
    const play = (answer: 'af' | 'drank'): Sim => {
      const sim = greenUser();
      for (let d = 6; d <= 9; d += 1) {
        sim.at(`2027-03-0${d}T20:00:00.000Z`).checkIn({ answer: d === 8 ? answer : 'af' }).act();
        sim.at(`2027-03-${String(d + 1).padStart(2, '0')}T08:00:00.000Z`).confirmOffered();
      }
      return sim;
    };
    const af = play('af').state();
    const drank = play('drank').state();
    expect(af.bondXp).toBe(drank.bondXp);
    expect(af.roots).toBeGreaterThanOrEqual(drank.roots);
    // Only the goal-day credit of that one day differs: check-in and recovery-action grants never depend on the answer.
    expect(af.roots - drank.roots).toBe(ROOTS.goalDay);
  });

  it('R-GROW-4: a goal-day grant is issued only for a day at most 30 days back and on or after the onboarding day', () => {
    const sim = new Sim('2027-03-06T20:00:00.000Z').onboard({ lastDrink: { daysAgo: 3 } });
    sim.at('2027-04-20T09:00:00.000Z').confirmOffered(); // 45 presumed days: 6 Mar - 19 Apr
    const keys = sim.grants('roots').filter((grant) => grant.reason === 'goal_day').map((grant) => grant.key);
    expect(keys[0]).toBe(grantKey.goalDay(day('2027-03-21')));
    expect(keys).toHaveLength(30);
    // The honoured pre-install days were credited once through `pre_install`, never as goal-day grants.
    expect(keys.some((key) => key < '2027-03-06')).toBe(false);
    // Older confirmed days still count for counters and marks.
    expect(sim.state().goalDaysTotal).toBe(2 + 45);
    expect(sim.state().marks).toBe(5);
  });

  it('R-GROW-5 / I-CAP: a journey day carries at most 6 Roots and 40 Bond; then the day is done', () => {
    const sim = greenUser();
    sim.checkIn({ answer: 'af' });
    sim.at('2027-03-07T09:00:00.000Z').confirmYesterday();
    expect(sim.state().earned).toEqual({ rootsForToday: 3, cap: 6, doneForToday: false });
    sim.checkIn({ answer: 'af', note: true });
    expect(sim.state().earned).toEqual({ rootsForToday: 5, cap: 6, doneForToday: false });
    // Everything a day can hold, twice over.
    for (let round = 0; round < 2; round += 1) {
      sim.act('reason_edit').act('reached_out').act('plan').act('lapse_debrief').act('safety_plan').sos().reflect(day('2027-03-01'));
      sim.append({ type: 'plan_followup', planId: sim.ids.next(), outcome: 'kept' }, { type: 'clinician_contact', status: 'done' });
      sim.checkIn({ answer: null });
    }
    expect(sim.state().earned).toEqual({ rootsForToday: 6, cap: 6, doneForToday: true });
    const rootsToday = sim.grants('roots').filter((grant) => grant.key.startsWith('2027-03-07:'));
    expect(sum(rootsToday)).toBe(3);
    expect(sum(sim.grants('roots').filter((grant) => grant.key.startsWith('2027-03-06:')))).toBe(2 + 3);
    expect(sum(sim.grants('bond').filter((grant) => grant.day === '2027-03-07'))).toBe(BOND_DAILY_CAP);
    // The next day the cap is fresh. What yesterday's cap turned away is not paid late, except the two
    // grants that exist once ever (safety plan, clinician contact): those are still owed.
    sim.at('2027-03-08T09:00:00.000Z').checkIn({ answer: null });
    expect(sim.grants('bond').filter((grant) => grant.day === '2027-03-08').map((grant) => grant.reason)).toEqual(['bond_safety_plan', 'bond_clinician', 'bond_check_in']);
    expect(sum(sim.grants('bond').filter((grant) => grant.day === '2027-03-08'))).toBeLessThanOrEqual(BOND_DAILY_CAP);
  });

  it('R-GROW-6: the stage is the highest whose threshold <= Roots (18 / 84 / 360 / 1080); Roots, stage and marks are high-water protected', () => {
    expect(STAGE_THRESHOLDS).toEqual([0, 18, 84, 360, 1080]);
    expect([0, 17, 18, 83, 84, 359, 360, 1079, 1080, 50000].map(stageForRoots)).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
    const sim = greenUser();
    expect(sim.state()).toMatchObject({ roots: 2, stage: 1, marks: 0 });
    const kept = journeyRules.derive(sim.input({ highWater: { ...EMPTY_HIGH_WATER, roots: 400, stage: 4, marks: 5, goalDaysTotal: 30 } }));
    expect(kept).toMatchObject({ roots: 400, stage: 4, marks: 5, goalDaysTotal: 30 });
    // A mirror with a stage above what its Roots give still stands: nothing shown is ever lowered.
    expect(journeyRules.derive(sim.input({ highWater: { ...EMPTY_HIGH_WATER, stage: 3 } })).stage).toBe(3);
  });

  it('R-GROW-7 / I-MONO: a lapse, a correction, a goal change and a pause leave every earned number where it was', () => {
    const sim = greenUser();
    for (let i = 1; i <= 10; i += 1) sim.at(`${addDays(day('2027-03-06'), i)}T08:00:00.000Z`).checkIn({ about: 'yesterday', answer: 'af' }).act();
    const earned = (): number[] => {
      const state = sim.state();
      return [state.roots, state.bondXp, state.stage, state.marks, state.goalDaysTotal, state.showUpDays, state.trailStructures.length, state.longestStretchDays, state.allTogetherAfDays, journeyRules.keepsakes(sim.events).length];
    };
    let previous = earned();
    const steps: (() => void)[] = [
      () => sim.checkIn({ answer: 'drank' }),
      () => sim.report('2027-03-09', 'drank'),
      () => sim.setGoal('tracking'),
      () => sim.pause(30),
      () => sim.advance({ days: 12 }).resume(),
      () => sim.safetyCheck(RED_OUTCOME),
      () => sim.append({ type: 'keepsake_hidden', keepsakeId: journeyRules.keepsakes(sim.events)[0].keepsake.id, hidden: true }),
    ];
    for (const step of steps) {
      step();
      const next = earned();
      next.forEach((value, index) => expect(value).toBeGreaterThanOrEqual(previous[index]));
      previous = next;
    }
  });

  it('R-GROW-8 / I-LAPSE: a drinking-day report decreases nothing; it earns goal-day credit only where parity or R-GOAL-4 applies, exactly as "af" would', () => {
    // No parity: the honest-report grants and nothing else.
    const plain = greenUser();
    plain.at('2027-03-07T09:00:00.000Z');
    const before = plain.state();
    plain.checkIn({ about: 'yesterday', answer: 'drank' });
    const after = plain.state();
    expect(after.roots - before.roots).toBe(ROOTS.checkIn);
    expect(after.goalDaysTotal).toBe(before.goalDaysTotal);
    for (const key of ['stage', 'marks', 'bondXp', 'showUpDays', 'longestStretchDays', 'allTogetherAfDays'] as const) expect(after[key]).toBeGreaterThanOrEqual(before[key]);
    expect(plain.keepsakeTitles()).toContain('Brave Telling');

    // Parity and R-GOAL-4: the same goal-day credit as the alcohol-free answer.
    const twins = (make: () => Sim): void => {
      const credit = (['af', 'drank'] as const).map((answer) => {
        const sim = make();
        sim.at('2027-03-07T09:00:00.000Z').checkIn({ about: 'yesterday', answer });
        const state = sim.state();
        return [state.roots, state.goalDaysTotal, state.marks, state.stage];
      });
      expect(credit[1]).toEqual(credit[0]);
      expect(credit[0][1]).toBe(1);
    };
    twins(() => redUser('alcohol_free', { lastDrink: 'unknown' }));
    twins(() => new Sim('2027-03-06T20:00:00.000Z').onboard({ goal: 'tracking', lastDrink: 'unknown' }));
    twins(() => new Sim('2027-03-06T20:00:00.000Z').onboard({ goal: 'getting_ready', lastDrink: 'unknown' }));
  });

  it('R-GROW-9 / I-PARITY: flipping a report on a parity day changes none of Roots, stage, marks, goal days, Bond and the Trail', () => {
    const play = (flip: boolean): Sim => {
      const sim = redUser({ mode: 'cut_back', weeklyBudgetGrams: 50, dryDaysPerWeek: 3, perOccasionCapGrams: 20, weekStartsOn: 1 });
      const answers = ['af', 'drank', 'af', 'af', 'drank'] as const;
      answers.forEach((answer, index) => {
        const reported = flip && index === 2 ? 'drank' : answer;
        sim.at(`${addDays(day('2027-03-06'), index)}T20:00:00.000Z`).checkIn({ answer: reported === 'drank' ? { status: 'drank', grams: 90 } : 'af' }).act();
      });
      sim.at('2027-03-11T09:00:00.000Z').settle();
      return sim;
    };
    const a = play(false).state();
    const b = play(true).state();
    expect([b.roots, b.stage, b.marks, b.goalDaysTotal, b.bondXp]).toEqual([a.roots, a.stage, a.marks, a.goalDaysTotal, a.bondXp]);
    expect(b.trailStructures).toEqual(a.trailStructures);
    expect(a.goalDaysTotal).toBe(5);
  });

  it('R-GROW-10 / I-ATTEST: recording clinician contact changes copy and one Bond +20, and nothing that can be earned', () => {
    const play = (status: 'not_yet' | 'planned' | 'done' | null): Sim => {
      const sim = redUser('alcohol_free');
      if (status !== null) sim.append({ type: 'clinician_contact', status });
      for (let i = 0; i < 9; i += 1) {
        sim.at(`${addDays(day('2027-03-06'), i)}T20:00:00.000Z`).checkIn({ answer: i === 4 ? 'drank' : 'af' });
        sim.at(`${addDays(day('2027-03-07'), i)}T08:00:00.000Z`).confirmOffered();
      }
      return sim;
    };
    const base = play(null);
    const baseState = base.state();
    for (const status of ['not_yet', 'planned', 'done'] as const) {
      const sim = play(status);
      const state = sim.state();
      expect([state.goalDaysTotal, state.roots, state.stage, state.marks]).toEqual([baseState.goalDaysTotal, baseState.roots, baseState.stage, baseState.marks]);
      expect(state.trailStructures).toEqual(baseState.trailStructures);
      expect(state.pendingCeremonies).toEqual(baseState.pendingCeremonies);
      expect(sim.keepsakeTitles()).toEqual(base.keepsakeTitles());
      expect(state.flags).toEqual(baseState.flags);
      expect(state.clinicianContact).toBe(status);
      // Bond +20 once for 'done'; 'planned' and 'not_yet' are not contact.
      expect(state.bondXp - baseState.bondXp).toBe(status === 'done' ? 20 : 0);
      expect(sim.grants('roots').some((grant) => grant.reason === 'recovery_action')).toBe(false);
    }
    // Recorded twice, it is still granted once.
    const twice = play('done');
    twice.append({ type: 'clinician_contact', status: 'done' });
    expect(twice.grants('bond').filter((grant) => grant.reason === 'bond_clinician')).toHaveLength(1);
  });
});

describe('R-LOG-4: high-water marks and a lost chunk', () => {
  it('R-LOG-4: a high_water event follows every rise; after a lost chunk nothing shown drops and growth carries on from the kept marks', () => {
    const sim = greenUser();
    sim.checkIn({ answer: null });
    for (let i = 1; i <= 12; i += 1) sim.at(`${addDays(day('2027-03-06'), i)}T08:00:00.000Z`).checkIn({ about: 'yesterday', answer: 'af' }).act();
    const whole = sim.state();
    // The latest high-water event mirrors the state exactly.
    const marks = sim.events.filter((event) => event.type === 'high_water').at(-1);
    expect(marks?.type === 'high_water' ? marks.hw : null).toEqual({
      longestStretchDays: whole.longestStretchDays, allTogetherAfDays: whole.allTogetherAfDays, longestOnPlanRun: whole.longestOnPlanRun,
      goalDaysTotal: whole.goalDaysTotal, showUpDays: whole.showUpDays, roots: whole.roots, bondXp: whole.bondXp, stage: whole.stage, marks: whole.marks,
    });
    // The first chunk is lost (quarantined): only the last ten events survive, with the manifest's mirror.
    const survivors = sim.events.slice(-10);
    const mirror = marks?.type === 'high_water' ? marks.hw : null;
    const damaged = journeyRules.derive(sim.input({ events: survivors, highWater: mirror, integrityDegraded: true }));
    for (const key of ['roots', 'bondXp', 'stage', 'marks', 'goalDaysTotal', 'showUpDays', 'longestStretchDays', 'allTogetherAfDays'] as const) expect(damaged[key]).toBe(whole[key]);
    expect(damaged.flags.integrityDegraded).toBe(true);
    // Even without the mirror, the surviving high-water event holds the numbers.
    expect(journeyRules.derive(sim.input({ events: survivors })).roots).toBe(whole.roots);
    // The next day's check-in still moves Roots and Bond forward, on top of the kept marks.
    sim.events = survivors;
    sim.highWater = mirror;
    sim.at('2027-03-19T08:00:00.000Z').checkIn({ answer: null }).act();
    const after = sim;
    expect(after.state().roots).toBe(whole.roots + ROOTS.checkIn + ROOTS.recoveryAction);
    expect(after.state().bondXp).toBe(whole.bondXp + 5);
  });
});

describe('4.8 Bond', () => {
  it('each action earns its XP within its own limit: daily, weekly or once', () => {
    const sim = greenUser();
    sim.checkIn({ answer: 'af', note: true }).checkIn({ answer: null, note: true });
    sim.act('reason_edit').act('reason_edit');
    sim.at('2027-03-07T09:00:00.000Z').sos().sos().sos();
    sim.at('2027-03-08T09:00:00.000Z').act('reached_out').act('plan').append({ type: 'plan_followup', planId: sim.ids.next(), outcome: 'not_this_time' });
    sim.at('2027-03-09T09:00:00.000Z').act('lapse_debrief').append({ type: 'lapse_flow', forDay: day('2027-03-08'), step: 'debrief_done' });
    sim.at('2027-03-10T09:00:00.000Z').reflect(day('2027-03-04')).act('safety_plan');
    sim.at('2027-03-11T09:00:00.000Z').reflect(day('2027-03-04')).act('safety_plan');
    const byReason = new Map<string, number[]>();
    for (const grant of sim.grants('bond')) byReason.set(grant.reason, [...(byReason.get(grant.reason) ?? []), grant.amount]);
    expect(Object.fromEntries(byReason)).toEqual({
      bond_check_in: [5],
      bond_note: [2],
      bond_reason: [10],
      bond_sos: [10, 10],
      bond_reached_out: [10],
      bond_plan: [10],
      bond_plan_followup: [5],
      bond_debrief: [10],
      bond_reflection: [20],
      bond_safety_plan: [10],
    });
    for (const [reason, amounts] of byReason) expect(amounts.every((amount) => amount === BOND_ACTIONS[reason as keyof typeof BOND_ACTIONS].xp)).toBe(true);
    // Chatting earns nothing: there is no event for it and no reason for it.
    expect(Object.keys(BOND_ACTIONS).some((reason) => reason.includes('chat') || reason.includes('talk'))).toBe(false);
  });

  it('petting earns 1 XP up to 3 a day and a return 5 XP once a day, inside the daily cap', () => {
    const sim = greenUser();
    const granted: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const draft = journeyRules.directBondGrant(sim.input(), 'bond_petting');
      if (draft === null) break;
      granted.push(draft.amount);
      sim.append(draft);
    }
    expect(granted).toEqual([1, 1, 1]);
    expect(sim.grants('bond').map((grant) => grant.key)).toEqual(['2027-03-06:bond_petting:1', '2027-03-06:bond_petting:2', '2027-03-06:bond_petting:3']);
    const back = journeyRules.directBondGrant(sim.input(), 'bond_return');
    expect(back).toMatchObject({ amount: 5, key: '2027-03-06:bond_return' });
    sim.append(back as EventDraft);
    expect(journeyRules.directBondGrant(sim.input(), 'bond_return')).toBeNull();
    // A new day, a new allowance.
    expect(journeyRules.directBondGrant(sim.at('2027-03-07T09:00:00.000Z').input(), 'bond_petting')).toMatchObject({ key: '2027-03-07:bond_petting:1' });
    // At the cap nothing more is granted, and the last grant before it is cut to fit.
    const full = greenUser();
    full.checkIn({ note: true }).act('reason_edit').act('reached_out').act('plan');
    expect(full.state().bondXp).toBe(37);
    full.act('lapse_debrief');
    expect(full.state().bondXp).toBe(BOND_DAILY_CAP);
    expect(full.grants('bond').at(-1)).toMatchObject({ reason: 'bond_debrief', amount: 3 });
    expect(journeyRules.directBondGrant(full.input(), 'bond_petting')).toBeNull();
    expect(journeyRules.directBondGrant(full.input(), 'bond_return')).toBeNull();
  });

  it('levels 1-10 at cumulative 0, 40, 120, 260, 480, 800, 1250, 1850, 2600, 3500 XP', () => {
    expect(BOND_LEVEL_THRESHOLDS).toEqual([0, 40, 120, 260, 480, 800, 1250, 1850, 2600, 3500]);
    expect([0, 39, 40, 119, 120, 3499, 3500, 99999].map(bondLevelForXp)).toEqual([1, 1, 2, 2, 3, 9, 10, 10]);
    const sim = greenUser();
    expect(journeyRules.derive(sim.input({ highWater: { ...EMPTY_HIGH_WATER, bondXp: 300 } }))).toMatchObject({ bondXp: 300, bondLevel: 4 });
  });

  it('4.9: the unlock list is fixed and unlock-only: more progress never removes an item', () => {
    expect(unlockedItemIds({ stage: 1, showUpDays: 0, bondLevel: 1 })).toEqual([]);
    expect(unlockedItemIds({ stage: 2, showUpDays: 21, bondLevel: 3 })).toEqual(['scarf_teal', 'leaf_cap', 'idle_stretch', 'scarf_plum', 'scarf_sun']);
    expect(unlockedItemIds({ stage: 5, showUpDays: 400, bondLevel: 10 })).toHaveLength(UNLOCK_LIST.length);
    let previous: string[] = [];
    for (let level = 1; level <= 10; level += 1) {
      const now = unlockedItemIds({ stage: stageForRoots(level * 120), showUpDays: level * 3, bondLevel: level });
      expect(now).toEqual(expect.arrayContaining(previous));
      previous = now;
    }
  });
});
