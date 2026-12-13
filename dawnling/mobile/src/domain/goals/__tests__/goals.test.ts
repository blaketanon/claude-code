// Spec 8.4 (goal days and the parity rule), 5.7 (cut-back guardrails, offers, escalation): one test per rule id.
import { DEFAULT_NOTIFICATION_PREFS } from '@/contracts/defaults';
import { addDays } from '@/contracts/schemas/primitives';
import type { OfferId } from '@/contracts/ports/rules';
import { isHeavyBudget } from '@/contracts/selectors';
import { DRAFT_TRIAGE_CONFIG, GREEN_ANSWERS, GREEN_OUTCOME, PREGNANCY_OUTCOME, RED_OUTCOME } from '@/contracts/testing/fixtures';
import type { CountryCode, EffectiveRisk, Goal, IsoInstant, TriageOutcome } from '@/contracts/types';

import { escalationFor, journeyRules } from '../../journey';
import { Sim, day, greenUser, redUser } from '../../journey/testing/sim';
import { CUT_BACK_OFFERS, STOP_OR_CUT_BACK_OFFERS, filterOffers } from '../offers';

const cutBack = (weeklyBudgetGrams: number, perOccasionCapGrams: number | null = null, weekStartsOn: 0 | 1 = 1): Goal => ({
  mode: 'cut_back', weeklyBudgetGrams, dryDaysPerWeek: 2, perOccasionCapGrams, weekStartsOn,
});
const ABSTINENCE_ADVISED: TriageOutcome = { ...GREEN_OUTCOME, tier: 'red', reasons: ['liver'], abstinenceAdvised: true, defaultMode: 'alcohol_free', cards: ['abstinence_only'] };

/** Reports `answers` for consecutive days starting on the onboarding day, each the next morning. */
function logDays(sim: Sim, first: string, answers: ('af' | 'drank' | number | null)[]): Sim {
  answers.forEach((answer, index) => {
    sim.at(`${addDays(day(first), index + 1)}T08:00:00.000Z`);
    if (answer === null) return;
    sim.checkIn({ about: 'yesterday', answer: typeof answer === 'number' ? { status: 'drank', grams: answer } : answer });
  });
  return sim;
}

describe('8.4 goal days', () => {
  it('R-GOAL-1: under parity a day is a goal day exactly when it was reported, whatever the report says', () => {
    for (const goal of ['alcohol_free', { breakDays: 30 }, cutBack(100, 20)] as const) {
      const sim = redUser(goal);
      // 6 Mar: a drink; 7 Mar: alcohol-free; 8 Mar: nothing; 9 Mar: a heavy amount, far over any plan.
      logDays(sim, '2027-03-06', ['drank', 'af', null, 150]);
      const state = sim.state();
      expect(state.goalDaysTotal).toBe(3);
      expect(sim.grants('roots').filter((grant) => grant.reason === 'goal_day').map((grant) => grant.key)).toEqual([
        '2027-03-06:goal_day', '2027-03-07:goal_day', '2027-03-09:goal_day',
      ]);
    }
  });

  it('R-GOAL-1: a "so far" report and a confirmed range both count as reported', () => {
    const soFar = redUser('alcohol_free');
    soFar.checkIn({ answer: 'af' });
    soFar.at('2027-03-07T04:30:00.000Z').settle();
    // Never confirmed, and still a goal day: nothing is earned by the confirmation or lost without it.
    expect(soFar.state().dayStatus['2027-03-06']).toBe('presumed');
    expect(soFar.state().goalDaysTotal).toBe(1);

    const ranged = redUser('alcohol_free');
    ranged.at('2027-03-10T09:00:00.000Z').confirm('2027-03-06', '2027-03-09');
    const marked = redUser('alcohol_free');
    marked.at('2027-03-10T09:00:00.000Z');
    for (let d = 6; d <= 9; d += 1) marked.report(`2027-03-0${d}`, 'drank', 'catch_up');
    // Confirming a run on the welcome-back screen is credited exactly like marking each day as a drinking day.
    expect(ranged.state().goalDaysTotal).toBe(4);
    expect(marked.state().goalDaysTotal).toBe(4);
    expect(ranged.state().roots).toBe(marked.state().roots);
  });

  it('R-GOAL-1: parity reads the flag and the mode only: not clinician contact, not a run of alcohol-free days, and it ends with the mode', () => {
    const sim = redUser('alcohol_free');
    logDays(sim, '2027-03-06', ['af', 'af', 'af', 'af', 'af', 'af', 'af', 'af', 'drank']);
    // Eight alcohol-free days in a row did not end parity: the drinking day on 14 Mar is still a goal day.
    expect(sim.state().goalDaysTotal).toBe(9);
    sim.append({ type: 'clinician_contact', status: 'done' });
    sim.at('2027-03-16T08:00:00.000Z').checkIn({ about: 'yesterday', answer: 'drank' });
    expect(sim.state().goalDaysTotal).toBe(10);
    // A retake that clears the flag ends parity from that day on, and changes nothing earned before it.
    sim.safetyCheck(GREEN_OUTCOME);
    sim.at('2027-03-17T08:00:00.000Z').checkIn({ about: 'yesterday', answer: 'drank' });
    sim.at('2027-03-18T08:00:00.000Z').settle();
    expect(sim.state().goalDaysTotal).toBe(10);
  });

  it('R-GOAL-2: otherwise, in alcohol-free and break modes, a goal day is a CONFIRMED alcohol-free day', () => {
    const sim = greenUser();
    sim.checkIn({ answer: 'af' }); // 6 Mar, "so far"
    sim.at('2027-03-07T20:00:00.000Z');
    expect(sim.state().goalDaysTotal).toBe(0);
    sim.confirmYesterday();
    expect(sim.state().goalDaysTotal).toBe(1);
    sim.checkIn({ answer: 'drank' });
    sim.at('2027-03-08T20:00:00.000Z').settle();
    expect(sim.state().goalDaysTotal).toBe(1);
    // A presumed day is not a goal day until it is confirmed.
    sim.at('2027-03-12T09:00:00.000Z').settle();
    expect(sim.state().goalDaysTotal).toBe(1);
    sim.confirmOffered();
    expect(sim.state().goalDaysTotal).toBe(1 + 4);
  });

  it('R-GOAL-3: in evaluated cut-back a goal day is an on-plan day: dry, or a logged amount within the cap and the weekly budget', () => {
    const sim = new Sim('2027-03-08T07:00:00.000Z').onboard({ goal: cutBack(60, 30), lastDrink: 'unknown' });
    // Mon dry; Tue 30 (at the cap); Wed 31 (over the cap); Thu a drink with no amount; Fri 30 (60 in all: at the budget, cap included 31);
    logDays(sim, '2027-03-08', ['af', 30, 31, 'drank', 20, 10]);
    const onPlan = (d: string): boolean | null => journeyRules.onPlan(sim.input(), day(d));
    expect(onPlan('2027-03-08')).toBe(true);
    expect(onPlan('2027-03-09')).toBe(true);
    expect(onPlan('2027-03-10')).toBe(false);
    // Honest, but it cannot be evaluated as on plan.
    expect(onPlan('2027-03-11')).toBeNull();
    // Week total through Friday is 30 + 31 + 20 = 81 > 60: within the cap, over the budget.
    expect(onPlan('2027-03-12')).toBe(false);
    expect(onPlan('2027-03-13')).toBe(false);
    // An unlogged day is neither on plan nor off plan.
    expect(onPlan('2027-03-14')).toBeNull();
    expect(sim.state().goalDaysTotal).toBe(2);
    // Outside evaluated cut-back the question has no answer.
    expect(journeyRules.onPlan(greenUser().input(), day('2027-03-06'))).toBeNull();
  });

  it('R-GOAL-3 / I-HONEST: a "0 so far" day is not yet an evaluated on-plan day, but once complete it earns the same credit a same-evening drink within plan does', () => {
    const play = (answer: 'af' | number): Sim => {
      const sim = new Sim('2027-03-08T19:00:00.000Z').onboard({ goal: cutBack(60, 30), lastDrink: 'unknown' });
      sim.checkIn({ answer: answer === 'af' ? 'af' : { status: 'drank', grams: answer } });
      return sim.at('2027-03-09T04:30:00.000Z');
    };
    const dry = play('af');
    const oneDrink = play(10);
    dry.settle();
    oneDrink.settle();
    // The drinking report is taken at its word at rollover (a drinking report is never provisional) ...
    expect(journeyRules.onPlan(oneDrink.input(), day('2027-03-08'))).toBe(true);
    expect(oneDrink.state().goalDaysTotal).toBe(1);
    // ... so the dry answer must not earn less: it is credited too, while staying "to confirm" everywhere else (R-DAY-7).
    expect(journeyRules.onPlan(dry.input(), day('2027-03-08'))).toBeNull();
    expect(dry.state()).toMatchObject({ goalDaysTotal: 1, onPlanRun: 0, allTogetherAfDays: 0, completedStretchDays: 0 });
    expect(dry.state().dayStatus['2027-03-08']).toBe('presumed');
    expect(dry.state().roots).toBe(oneDrink.state().roots);
    expect(dry.keepsakeTitles()).not.toContain('First Light');
    // Over the cap, the drinking day earns nothing and the dry day is ahead.
    const over = play(45);
    over.settle();
    expect(over.state().goalDaysTotal).toBe(0);
    expect(dry.state().roots).toBeGreaterThan(over.state().roots);
  });

  it('R-DAY-7 in evaluated cut-back (the chosen reading, pending the owner): the +3 for a "0 so far" day lands at rollover, the one-tap confirmation adds no second credit, and a later "Not quite" takes nothing back', () => {
    // R-DAY-7 and 3.2 step 6 read literally would hold this +3 until the confirmation, and would then pay a
    // same-evening drink within plan 3 Roots more than a same-evening zero until the user came back: the
    // release-gating invariant I-HONEST (R-GROW-3) would fail for that pair. This module keeps I-HONEST.
    const sim = new Sim('2027-03-08T19:00:00.000Z').onboard({ goal: cutBack(112, 28), lastDrink: 'unknown' });
    sim.checkIn({ answer: 'af' }); // Mon 8 Mar, "0 so far"
    const goalDayGrants = (): string[] => sim.grants('roots').filter((grant) => grant.reason === 'goal_day').map((grant) => grant.key);
    // Not before the day is complete (R-GOAL-5).
    expect(goalDayGrants()).toEqual([]);
    expect(sim.state().goalDaysTotal).toBe(0);
    // At rollover, with nothing confirmed: the credit lands, and the day still reads "to confirm" everywhere else.
    sim.at('2027-03-09T04:00:00.000Z').settle();
    expect(goalDayGrants()).toEqual(['2027-03-08:goal_day']);
    const landed = sim.state();
    expect(landed).toMatchObject({ goalDaysTotal: 1, marks: 1, onPlanRun: 0, allTogetherAfDays: 0, completedStretchDays: 0, pendingDays: 1 });
    expect(landed.dayStatus['2027-03-08']).toBe('presumed');
    expect(journeyRules.onPlan(sim.input(), day('2027-03-08'))).toBeNull();
    expect(journeyRules.checkInQuestion(sim.input()).confirmDay).toBe('2027-03-08');
    expect(sim.keepsakeTitles()).not.toContain('First Light');
    // The confirmation makes it an evaluated on-plan day (run, keepsake, ceremony) and earns no second +3.
    const confirmed = new Sim('2027-03-08T19:00:00.000Z').onboard({ goal: cutBack(112, 28), lastDrink: 'unknown' });
    confirmed.checkIn({ answer: 'af' });
    confirmed.at('2027-03-09T08:00:00.000Z').confirmYesterday();
    expect(confirmed.grants('roots').filter((grant) => grant.reason === 'goal_day')).toHaveLength(1);
    expect(confirmed.state()).toMatchObject({ goalDaysTotal: 1, onPlanRun: 1, roots: landed.roots });
    expect(journeyRules.onPlan(confirmed.input(), day('2027-03-08'))).toBe(true);
    expect(confirmed.keepsakeTitles()).toContain('First Light');
    // "Not quite, 60 g" instead: the day is over plan from now on; the grant and the mark stay (grants are never revoked, I-MONO).
    sim.at('2027-03-09T08:00:00.000Z').report('2027-03-08', { status: 'drank', grams: 60 }, 'correction');
    expect(journeyRules.onPlan(sim.input(), day('2027-03-08'))).toBe(false);
    expect(sim.state()).toMatchObject({ goalDaysTotal: 1, marks: 1, roots: landed.roots, onPlanRun: 0 });
    expect(goalDayGrants()).toEqual(['2027-03-08:goal_day']);
  });

  it('R-GOAL-3 / R-T7: the weekly budget is counted over the 7 journey days from weekStartsOn', () => {
    for (const weekStartsOn of [0, 1] as const) {
      // Sat 13 Mar, Sun 14 Mar, Mon 15 Mar: 40 g each against a budget of 80.
      const sim = new Sim('2027-03-13T07:00:00.000Z').onboard({ goal: cutBack(80, null, weekStartsOn), lastDrink: 'unknown' });
      logDays(sim, '2027-03-13', [40, 40, 40]);
      const onPlan = ['2027-03-13', '2027-03-14', '2027-03-15'].map((d) => journeyRules.onPlan(sim.input(), day(d)));
      // Sunday start: Sat | Sun Mon. Monday start: Sat Sun | Mon. Never more than 80 in a week either way.
      expect(onPlan).toEqual([true, true, true]);
      sim.at('2027-03-17T08:00:00.000Z').checkIn({ about: 'yesterday', answer: { status: 'drank', grams: 40 } });
      // Tue 16 Mar: with a Sunday start the week holds Sun + Mon + Tue = 120; with a Monday start Mon + Tue = 80.
      expect(journeyRules.onPlan(sim.input(), day('2027-03-16'))).toBe(weekStartsOn === 1);
    }
  });

  it('R-GOAL-4: in tracking and getting-ready modes any honestly logged day is a goal day', () => {
    for (const goal of ['tracking', 'getting_ready'] as const) {
      for (const outcome of [GREEN_OUTCOME, RED_OUTCOME]) {
        const sim = new Sim('2027-03-06T07:00:00.000Z').onboard({ outcome, goal, lastDrink: 'unknown' });
        logDays(sim, '2027-03-06', ['drank', 'af', 200, null, 'af']);
        expect(sim.state().goalDaysTotal).toBe(4);
        expect(sim.state().marks).toBe(2);
      }
    }
  });

  it('R-GOAL-5: a day is evaluated only once it is complete; goal days include honoured pre-install days and never go down', () => {
    const sim = new Sim('2027-03-06T20:00:00.000Z').onboard({ goal: 'tracking', lastDrink: { daysAgo: 4 } });
    expect(sim.state().goalDaysTotal).toBe(3); // the honoured pre-install days
    sim.checkIn({ answer: 'drank' });
    expect(sim.state().goalDaysTotal).toBe(3); // today is not complete
    expect(sim.grants('roots').some((grant) => grant.reason === 'goal_day')).toBe(false);
    sim.at('2027-03-07T04:00:00.000Z').settle();
    expect(sim.state().goalDaysTotal).toBe(4);
    // High-water protected: nothing can take a goal day away again.
    sim.append({ type: 'clock_confirmed' });
    sim.setGoal('alcohol_free');
    expect(sim.state().goalDaysTotal).toBe(4);
  });

  it('R-GOAL-6: the run of alcohol-free days before a day is used by the quiet window only, never by goal days, grants or marks', () => {
    const quiet = redUser('alcohol_free');
    logDays(quiet, '2027-03-06', ['af', 'af', 'af', 'af', 'af', 'af']);
    // Six confirmed days: still inside the quiet window (fewer than 7 in a row).
    expect(quiet.state().flags.quietWindow).toBe(true);
    quiet.at('2027-03-13T08:00:00.000Z').checkIn({ about: 'yesterday', answer: 'af' });
    expect(quiet.state().flags).toMatchObject({ quietWindow: false, bodyCheckWatch: false });
    // Parity (and so every goal day) is exactly what it was: the run changed the window and nothing else.
    expect(quiet.state().flags.stopPraiseBlocked).toBe(true);
    const drank = redUser('alcohol_free');
    logDays(drank, '2027-03-06', ['af', 'drank', 'af', 'drank', 'af', 'drank', 'af']);
    expect(drank.state().goalDaysTotal).toBe(quiet.state().goalDaysTotal);
    expect(drank.state().roots).toBe(quiet.state().roots);
    expect(drank.state().marks).toBe(quiet.state().marks);
  });
});

describe('5.7 cut-back guardrails', () => {
  it('R-CB-1: a budget above the user\'s own baseline cannot be saved as a cut-back plan', () => {
    // Onboarding estimate: 1-2 days a week x 28 g = 42 g a week.
    const sim = greenUser();
    expect(journeyRules.checkGoal(sim.input(), cutBack(50), 'GB')).toEqual({ ok: false, reason: 'above_baseline', baselineGrams: 42 });
    expect(journeyRules.checkGoal(sim.input(), cutBack(42), 'GB')).toMatchObject({ ok: true });
    expect(journeyRules.checkGoal(sim.input(), cutBack(0), 'GB')).toMatchObject({ ok: true });
    // An undisclosed amount gives no baseline, so nothing can be called "more than you drink now".
    const undisclosed = new Sim('2027-03-06T20:00:00.000Z').safetyCheck(GREEN_OUTCOME, { ...GREEN_ANSWERS, typicalDayGrams: 'undisclosed' }).setGoal('tracking').start('unknown');
    expect(journeyRules.checkGoal(undisclosed.input(), cutBack(300), 'GB')).toMatchObject({ ok: true });
  });

  it('R-CB-1: once 14+ days are logged the baseline is the mean of the last 4 logged weeks', () => {
    const sim = new Sim('2027-03-01T07:00:00.000Z').onboard({ goal: 'tracking', lastDrink: 'unknown' });
    // 14 logged days: 20 g on every second day = 140 g over 14 days = 70 g a week.
    logDays(sim, '2027-03-01', Array.from({ length: 14 }, (_, index) => (index % 2 === 0 ? 20 : 'af')));
    expect(journeyRules.checkGoal(sim.input(), cutBack(71), 'GB')).toEqual({ ok: false, reason: 'above_baseline', baselineGrams: 70 });
    expect(journeyRules.checkGoal(sim.input(), cutBack(70), 'GB')).toMatchObject({ ok: true });
  });

  it('R-CB-2: a weekly budget of 5 x heavyDailyGrams or more latches the withdrawal-risk flag when it is saved', () => {
    const heavy = 5 * DRAFT_TRIAGE_CONFIG.heavyDailyGrams;
    const sim = new Sim('2027-03-06T20:00:00.000Z').safetyCheck(GREEN_OUTCOME, { ...GREEN_ANSWERS, daysPerWeek: '5_7', typicalDayGrams: 79 }).setGoal('tracking').start('unknown');
    expect(journeyRules.checkGoal(sim.input(), cutBack(heavy - 1), 'GB')).toMatchObject({ ok: true, heavyBudget: false });
    expect(journeyRules.checkGoal(sim.input(), cutBack(heavy), 'GB')).toMatchObject({ ok: true, heavyBudget: true });
    expect(sim.state().risk.withdrawalRisk).toBe(false);
    sim.setGoal(cutBack(heavy));
    expect(sim.events.filter((event) => event.type === 'risk_flag_set')).toMatchObject([{ reason: 'heavy_budget' }]);
    expect(sim.state().risk).toMatchObject({ withdrawalRisk: true, abstinenceAdvised: true });
    // Latched once: saving the plan again adds no second event.
    sim.setGoal(cutBack(heavy + 10));
    expect(sim.events.filter((event) => event.type === 'risk_flag_set')).toHaveLength(1);
    // Lowering the budget later does not clear it (R-TRI-13: only a retake can).
    sim.setGoal(cutBack(50));
    expect(sim.state().risk.withdrawalRisk).toBe(true);
  });

  it('R-CB-2: checkGoal and the latch share the triage definition (`isHeavyBudget`), under the effective config', () => {
    // A remote config that lowers the heavy daily amount moves the boundary for the screen, the latch and triage together.
    for (const triageConfig of [DRAFT_TRIAGE_CONFIG, { ...DRAFT_TRIAGE_CONFIG, heavyDailyGrams: 40 }]) {
      const boundary = 5 * triageConfig.heavyDailyGrams;
      for (const budget of [boundary - 1, boundary, boundary + 1]) {
        const sim = new Sim('2027-03-06T20:00:00.000Z', { triageConfig })
          .safetyCheck(GREEN_OUTCOME, { ...GREEN_ANSWERS, daysPerWeek: '5_7', typicalDayGrams: 79 }).setGoal('tracking').start('unknown');
        const heavy = isHeavyBudget(budget, triageConfig);
        expect(heavy).toBe(budget >= boundary);
        expect(journeyRules.checkGoal(sim.input(), cutBack(budget), 'GB')).toMatchObject({ ok: true, heavyBudget: heavy });
        sim.setGoal(cutBack(budget));
        expect(sim.events.filter((event) => event.type === 'risk_flag_set').map((event) => event.reason)).toEqual(heavy ? ['heavy_budget'] : []);
        expect(sim.state().risk.withdrawalRisk).toBe(heavy);
      }
    }
  });

  it('R-CB-3: a budget above the country\'s heavy weekly reference saves, with the label of that country\'s own entry', () => {
    const sim = new Sim('2027-03-06T20:00:00.000Z').safetyCheck(GREEN_OUTCOME, { ...GREEN_ANSWERS, daysPerWeek: '5_7', typicalDayGrams: 60 }).setGoal('tracking').start('unknown');
    const expectations: [CountryCode, number][] = [['US', 112], ['GB', 280], ['CA', 94], ['AU', 200], ['ZZ', 112]];
    for (const [country, grams] of expectations) {
      expect(DRAFT_TRIAGE_CONFIG.heavyWeeklyReference[country].grams).toBe(grams);
      expect(journeyRules.checkGoal(sim.input(), cutBack(grams), country)).toMatchObject({ ok: true, aboveHeavyReference: null });
      expect(journeyRules.checkGoal(sim.input(), cutBack(grams + 1), country)).toMatchObject({
        ok: true,
        aboveHeavyReference: { label: DRAFT_TRIAGE_CONFIG.heavyWeeklyReference[country].label },
      });
    }
  });

  it('R-CB-4: a withdrawal-risk user\'s cut-back plan is never evaluated, whatever they record about seeing a clinician', () => {
    for (const contact of [false, true]) {
      const sim = redUser(cutBack(60, 20));
      if (contact) sim.append({ type: 'clinician_contact', status: 'done' });
      logDays(sim, '2027-03-06', ['af', 100, 'drank', 'af']);
      const state = sim.state();
      // No on-plan / over-plan label, no gauge fill.
      for (let d = 6; d <= 9; d += 1) expect(journeyRules.onPlan(sim.input(), day(`2027-03-0${d}`))).toBeNull();
      expect(state.week).toMatchObject({ budgetGrams: 60, evaluated: false });
      expect([state.onPlanRun, state.longestOnPlanRun]).toEqual([0, 0]);
      // No low-key lapse flow, no gentle day, no on-plan stretch keepsake.
      expect(journeyRules.lapseContext(sim.input(), day('2027-03-07')).kind).toBe('not_a_lapse');
      expect(state.flags.gentleDayUntil).toBeNull();
      expect(sim.keepsakeTitles()).not.toContain('First Light');
      // A goal day is any honestly logged day; the week's logged total is shown as a plain fact.
      expect(state.goalDaysTotal).toBe(4);
      expect(journeyRules.derive(sim.input({ now: '2027-03-07T12:00:00.000Z' as IsoInstant })).week).toBeDefined();
    }
  });

  it('R-CB-5: cut-back is not available at all when no drinking target may be shown', () => {
    const pregnant = new Sim('2027-03-06T20:00:00.000Z').onboard({ outcome: PREGNANCY_OUTCOME, goal: 'alcohol_free' });
    expect(journeyRules.checkGoal(pregnant.input(), cutBack(10), 'GB')).toEqual({ ok: false, reason: 'mode_not_allowed' });
    // Below the local purchase age (R-TRI-10 arrives as data): the same, even when the stored outcome predates it.
    const young = greenUser();
    young.belowPurchaseAge = true;
    expect(young.state().risk.noDrinkingTargets).toBe(true);
    expect(journeyRules.checkGoal(young.input(), cutBack(10), 'US')).toEqual({ ok: false, reason: 'mode_not_allowed' });
    // Every other mode stays open: an honest answer never removes any other option (R-TRI-6).
    for (const goal of [{ mode: 'alcohol_free' }, { mode: 'break', lengthDays: 7 }, { mode: 'tracking' }, { mode: 'getting_ready' }] as const) {
      expect(journeyRules.checkGoal(pregnant.input(), goal, 'GB')).toMatchObject({ ok: true });
    }
  });

  it('R-CB-5: a cut-back plan that already exists when noDrinkingTargets is set is no longer evaluated, rewarded or celebrated anywhere', () => {
    const PLAN = cutBack(112, 28);
    const deck = [
      { id: 'daily.1', category: 'daily_note' as const, text: 'daily', discreet: true },
      { id: 'milestone.1', category: 'milestone' as const, text: 'milestone', discreet: true },
    ];
    const prefs = { ...DEFAULT_NOTIFICATION_PREFS, permission: 'granted' as const, dailyNoteAt: '09:00', categories: { dailyNote: true, trickyTime: false, milestones: true, weeklyReflection: false } };
    const planned = (sim: Sim): string[] =>
      journeyRules.planNotifications({ now: sim.now, tzOffsetMin: 0, prefs, state: sim.state(), deck, petName: 'Pebb', seed: 3, recoveryActionToday: false }).map((note) => note.category);
    const goalDayKeys = (sim: Sim): string[] => sim.grants('roots').filter((grant) => grant.reason === 'goal_day').map((grant) => grant.key);
    /** A green user on an evaluated plan from Sun 7 Mar: 7 Mar dry, 8 Mar 14 g, each told the next morning. */
    const onPlanUser = (): Sim => {
      const sim = new Sim('2027-03-07T07:00:00.000Z').safetyCheck(GREEN_OUTCOME, { ...GREEN_ANSWERS, daysPerWeek: '5_7', typicalDayGrams: 60 }).setGoal(PLAN).start('unknown');
      return logDays(sim, '2027-03-07', ['af', 14]);
    };

    // Before the retake the plan is evaluated: two on-plan days, the gauge, First Light, a milestone note on the way.
    const sim = onPlanUser(); // now 9 Mar 08:00
    const before = sim.state();
    expect(before.week).toMatchObject({ budgetGrams: 112, usedGrams: 14, evaluated: true });
    expect([before.onPlanRun, before.goalDaysTotal]).toEqual([2, 2]);
    expect(sim.tallyOf('First Light')).toBe(1);
    expect(before.pendingCeremonies).toContain('stretch:2027-03-07:1');
    expect(planned(sim)).toContain('milestone');

    // A retake with "pregnant or trying" (S8 = yes), or a non-answer on it: "We won't show drinking targets."
    sim.safetyCheck(PREGNANCY_OUTCOME);
    let state = sim.state();
    expect(state.risk).toEqual({ withdrawalRisk: false, abstinenceAdvised: true, noDrinkingTargets: true });
    // The log is not rewritten: the plan is still the goal in force. Nothing measures it any more.
    expect(state.goal).toEqual(PLAN);
    expect(state.week).toBeNull();
    expect(state.onPlanRun).toBe(0);
    expect(state.pendingCeremonies.filter((id) => id.startsWith('stretch:'))).toEqual([]);
    expect(planned(sim)).not.toContain('milestone');
    expect(journeyRules.checkGoal(sim.input(), cutBack(100), 'GB')).toEqual({ ok: false, reason: 'mode_not_allowed' });
    // Nothing already earned changes (R-FLAG-8's rule for a flag set mid-journey).
    for (const key of ['roots', 'stage', 'marks', 'goalDaysTotal', 'longestOnPlanRun', 'allTogetherAfDays', 'showUpDays', 'bondXp'] as const) expect(state[key]).toBe(before[key]);
    expect(sim.tallyOf('First Light')).toBe(1);

    // Eight more days: 9 Mar 14 g, 10 Mar dry, 11 Mar 45 g (over the old cap), 12-16 Mar 14 g or dry, all "within budget".
    const later: ('af' | number)[] = [14, 'af', 45, 14, 'af', 14, 14, 'af'];
    logDays(sim, '2027-03-09', later); // now 17 Mar 08:00
    state = sim.state();
    expect(state.week).toBeNull();
    expect([state.onPlanRun, state.longestOnPlanRun]).toEqual([0, 2]);
    for (let d = 9; d <= 16; d += 1) expect(journeyRules.onPlan(sim.input(), day(`2027-03-${String(d).padStart(2, '0')}`))).toBeNull();
    // A drinking day is never credited as "on plan": only the confirmed alcohol-free days earn the goal-day
    // credit, as in alcohol-free mode (the guidance for this user is not to drink at all).
    expect(goalDayKeys(sim)).toEqual(['2027-03-07:goal_day', '2027-03-08:goal_day', '2027-03-10:goal_day', '2027-03-13:goal_day', '2027-03-16:goal_day']);
    expect(state.goalDaysTotal).toBe(5);
    // No on-plan keepsake, tally or ceremony; no low-key lapse flow and no gentle day for the "over plan" day.
    expect(sim.keepsakeTitles()).not.toEqual(expect.arrayContaining(['Three Stones']));
    expect(sim.keepsakeTitles()).not.toContain('Seven Mornings');
    expect(sim.tallyOf('First Light')).toBe(1);
    expect(sim.events.filter((event) => event.type === 'keepsake_updated')).toEqual([]);
    expect(state.pendingCeremonies.filter((id) => id.startsWith('stretch:'))).toEqual([]);
    expect(journeyRules.lapseContext(sim.input(), day('2027-03-11')).kind).toBe('not_a_lapse');
    expect(sim.events.some((event) => event.type === 'day_reported' && event.forDay === '2027-03-11')).toBe(true);
    expect(journeyRules.derive(sim.input({ now: '2027-03-12T09:00:00.000Z' as IsoInstant })).flags.gentleDayUntil).toBeNull();
    expect(journeyRules.wayBack(sim.input())).toEqual({ lanterns: 0, notches: 0, beat2CeremonyId: null });
    expect(planned(sim)).not.toContain('milestone');
    // The one offer the reflection may add is never about the plan's numbers.
    expect(journeyRules.escalation(sim.input(), {})?.offers ?? []).not.toEqual(expect.arrayContaining(['adjust_plan']));
    for (const banned of CUT_BACK_OFFERS) expect(journeyRules.escalation(sim.input(), {})?.offers ?? []).not.toContain(banned);
    // I-HONEST holds in this state too: the same day told as alcohol-free never earns less than told as a drink.
    const flip = (answer: 'af' | number): number => {
      const twin = onPlanUser();
      twin.safetyCheck(PREGNANCY_OUTCOME);
      logDays(twin, '2027-03-09', [answer, 'af']);
      return twin.state().roots;
    };
    expect(flip('af')).toBe(flip(14) + 3);

    // The purchase-age rule after a region change does the same: it arrives as data and covers the whole plan.
    const young = onPlanUser();
    expect(young.state().onPlanRun).toBe(2);
    young.belowPurchaseAge = true;
    const youngState = young.state();
    expect(youngState.risk.noDrinkingTargets).toBe(true);
    expect(youngState.week).toBeNull();
    expect(youngState.onPlanRun).toBe(0);
    expect(youngState.pendingCeremonies.filter((id) => id.startsWith('stretch:'))).toEqual([]);
    expect(journeyRules.onPlan(young.input(), day('2027-03-08'))).toBeNull();
    expect(planned(young)).not.toContain('milestone');
    // Kept numbers stay (high water); nothing is taken back.
    expect([youngState.goalDaysTotal, youngState.longestOnPlanRun, youngState.roots]).toEqual([2, 2, before.roots]);

    // With withdrawal risk as well (the urgent same-day card), parity decides goal days (R-GOAL-1) and still no target is carried.
    const urgent = onPlanUser();
    urgent.safetyCheck({ ...RED_OUTCOME, noDrinkingTargets: true, urgentSameDay: true });
    logDays(urgent, '2027-03-09', [14, 'af']);
    expect(urgent.state().week).toBeNull();
    expect(goalDayKeys(urgent).slice(-2)).toEqual(['2027-03-09:goal_day', '2027-03-10:goal_day']);
    // A withdrawal-risk user WITHOUT that flag keeps the plain facts of R-CB-4 (their own numbers, never measured).
    expect(redUser(PLAN).state().week).toMatchObject({ budgetGrams: 112, evaluated: false });
  });

  it('R-FLAG-2 / 10.4: no goal-setting while intoxicated; a withdrawal-risk user choosing to stop sees the three choices first', () => {
    const sim = greenUser();
    sim.checkIn({ answer: { status: 'drank', grams: null, drinkingNow: true } });
    expect(journeyRules.checkGoal(sim.input(), { mode: 'tracking' }, 'GB')).toEqual({ ok: false, reason: 'intoxicated' });
    expect(journeyRules.checkGoal(sim.at('2027-03-07T08:01:00.000Z').input(), { mode: 'tracking' }, 'GB')).toMatchObject({ ok: true });

    const red = redUser('getting_ready');
    expect(journeyRules.checkGoal(red.input(), { mode: 'alcohol_free' }, 'GB')).toMatchObject({ ok: true, needsStoppingChoice: true });
    expect(journeyRules.checkGoal(red.input(), { mode: 'break', lengthDays: 14 }, 'GB')).toMatchObject({ ok: true, needsStoppingChoice: true });
    expect(journeyRules.checkGoal(red.input(), { mode: 'tracking' }, 'GB')).toMatchObject({ ok: true, needsStoppingChoice: false });
    expect(journeyRules.checkGoal(greenUser().input(), { mode: 'alcohol_free' }, 'GB')).toMatchObject({ ok: true, needsStoppingChoice: false });
  });
});

describe('R-OFFER-1: what the app may offer', () => {
  const ALL: OfferId[] = [
    'start_break', 'go_alcohol_free', 'set_cut_back', 'adjust_plan', 'step_plan_down', 'use_tracking', 'talk_to_someone', 'talk_to_doctor_or_service',
    'what_to_say_to_doctor', 'talk_to_doctor_or_pharmacist', 'wake_me', 'not_now',
  ];
  const risks: EffectiveRisk[] = [];
  for (const withdrawalRisk of [false, true]) {
    for (const abstinenceAdvised of [false, true]) {
      for (const noDrinkingTargets of [false, true]) risks.push({ withdrawalRisk, abstinenceAdvised, noDrinkingTargets });
    }
  }

  it('R-OFFER-1: for every flag combination, no offer list contains a filtered item', () => {
    const lists: OfferId[][] = [
      ALL,
      [...ALL].reverse(),
      ['adjust_plan', 'start_break', 'talk_to_someone', 'not_now'],
      ['step_plan_down', 'talk_to_someone', 'not_now'],
      ['set_cut_back', 'start_break', 'talk_to_someone', 'not_now'],
      ['go_alcohol_free', 'start_break', 'set_cut_back', 'use_tracking', 'wake_me'],
      [],
    ];
    for (const risk of risks) {
      for (const list of lists) {
        const out = journeyRules.filterOffers(list, risk);
        expect(new Set(out).size).toBe(out.length);
        if (risk.withdrawalRisk) for (const banned of STOP_OR_CUT_BACK_OFFERS) expect(out).not.toContain(banned);
        if (risk.withdrawalRisk || risk.abstinenceAdvised || risk.noDrinkingTargets) for (const banned of CUT_BACK_OFFERS) expect(out).not.toContain(banned);
        // Everything that is not filtered survives, in its original order.
        const survivors = list.filter((offer) => out.includes(offer) && !['talk_to_doctor_or_service', 'talk_to_doctor_or_pharmacist', 'go_alcohol_free'].includes(offer));
        expect(out.filter((offer) => survivors.includes(offer))).toEqual(survivors);
        // Filtering what is already filtered changes nothing.
        expect(journeyRules.filterOffers(out, risk)).toEqual(out);
      }
    }
  });

  it('R-OFFER-1 (a): with withdrawal risk, a doctor or alcohol service takes the place of the first removed offer, once', () => {
    const risk = { withdrawalRisk: true, abstinenceAdvised: true, noDrinkingTargets: false };
    expect(filterOffers(['set_cut_back', 'start_break', 'talk_to_someone', 'not_now'], risk)).toEqual(['talk_to_doctor_or_service', 'talk_to_someone', 'not_now']);
    expect(filterOffers(['go_alcohol_free', 'start_break', 'set_cut_back', 'use_tracking', 'wake_me'], risk)).toEqual(['talk_to_doctor_or_service', 'use_tracking', 'wake_me']);
    expect(filterOffers(['use_tracking', 'step_plan_down', 'not_now'], risk)).toEqual(['use_tracking', 'talk_to_doctor_or_service', 'not_now']);
  });

  it('R-OFFER-1 (b): abstinence advised or no drinking targets removes every cut-back offer and gives the two alternatives', () => {
    for (const risk of [{ withdrawalRisk: false, abstinenceAdvised: true, noDrinkingTargets: false }, { withdrawalRisk: false, abstinenceAdvised: false, noDrinkingTargets: true }]) {
      expect(filterOffers(['adjust_plan', 'start_break', 'talk_to_someone', 'not_now'], risk)).toEqual(['go_alcohol_free', 'talk_to_doctor_or_pharmacist', 'start_break', 'talk_to_someone', 'not_now']);
      expect(filterOffers(['set_cut_back', 'step_plan_down'], risk)).toEqual(['go_alcohol_free', 'talk_to_doctor_or_pharmacist']);
    }
  });

  it('R-OFFER-1 (c): no flag changes nothing, and the filter never touches allowedModes', () => {
    expect(filterOffers(ALL, { withdrawalRisk: false, abstinenceAdvised: false, noDrinkingTargets: false })).toEqual(ALL);
    const sim = redUser('getting_ready');
    journeyRules.filterOffers(ALL, sim.state().risk);
    expect(sim.state().triage?.allowedModes).toEqual(RED_OUTCOME.allowedModes);
    // The user may still CHOOSE what the app will not offer.
    expect(journeyRules.checkGoal(sim.input(), { mode: 'break', lengthDays: 7 }, 'GB')).toMatchObject({ ok: true });
  });
});

describe('R-ESC: the one offer the weekly reflection may add', () => {
  const NEVER = {};
  /** An evaluated cut-back user with `weeks` full weeks logged from Mon 1 Mar 2027; `over` picks the weeks with an over-cap day. */
  function cutBackWeeks(weeks: number, over: (week: number) => boolean, outcome: TriageOutcome = GREEN_OUTCOME, budget = 90): Sim {
    const sim = new Sim('2027-03-01T07:00:00.000Z').safetyCheck(outcome, { ...GREEN_ANSWERS, daysPerWeek: '5_7', typicalDayGrams: 79 }).setGoal(cutBack(budget, 30)).start('unknown');
    const answers: ('af' | number)[] = [];
    for (let week = 0; week < weeks; week += 1) for (let d = 0; d < 7; d += 1) answers.push(d === 2 ? (over(week) ? 45 : 20) : 'af');
    return logDays(sim, '2027-03-01', answers);
  }

  it('R-ESC-1: over plan in 3 of the last 4 completed weeks offers once, and not again for 4 weeks', () => {
    const sim = cutBackWeeks(4, (week) => week !== 1);
    expect(journeyRules.escalation(sim.input(), NEVER)).toEqual({ rule: 'esc_1', offers: ['adjust_plan', 'start_break', 'talk_to_someone', 'not_now'] });
    expect(journeyRules.escalation(sim.input(), { esc_1: null })).toMatchObject({ rule: 'esc_1' });
    const shown = sim.now;
    expect(journeyRules.escalation(sim.input(), { esc_1: shown })).toBeNull();
    expect(journeyRules.escalation(sim.advance({ days: 27 }).input(), { esc_1: shown })).toBeNull();
    // Two over-plan weeks of four are not enough.
    expect(journeyRules.escalation(cutBackWeeks(4, (week) => week < 2).input(), NEVER)).toBeNull();
  });

  it('R-ESC-1: with abstinence advised the offers are go alcohol-free and a doctor or pharmacist; never for an unevaluated plan', () => {
    const advised = cutBackWeeks(4, () => true, ABSTINENCE_ADVISED);
    expect(journeyRules.escalation(advised.input(), NEVER)).toEqual({ rule: 'esc_1', offers: ['go_alcohol_free', 'talk_to_doctor_or_pharmacist', 'not_now'] });
    // A withdrawal-risk user's plan is never evaluated, so R-ESC-1 can never fire for them.
    expect(journeyRules.escalation(cutBackWeeks(4, () => true, RED_OUTCOME).input(), NEVER)).toBeNull();
  });

  it('R-ESC-2: a budget above the heavy reference offers stepping down every 4 weeks, with the variants for flagged users', () => {
    const plain = cutBackWeeks(1, () => false, GREEN_OUTCOME, 300);
    expect(escalationFor(plain.input(), NEVER, 'GB')).toEqual({ rule: 'esc_2', offers: ['step_plan_down', 'talk_to_someone', 'not_now'] });
    expect(escalationFor(plain.input(), { esc_2: plain.now }, 'GB')).toBeNull();
    expect(escalationFor(plain.advance({ days: 28 }).input(), { esc_2: new Sim(plain.now).advance({ days: -28 }).now }, 'GB')).toMatchObject({ rule: 'esc_2' });
    // Not above the reference of the user's own country: nothing.
    expect(escalationFor(cutBackWeeks(1, () => false, GREEN_OUTCOME, 280).input(), NEVER, 'GB')).toBeNull();
    expect(escalationFor(cutBackWeeks(1, () => false, GREEN_OUTCOME, 113).input(), NEVER, 'US')).toMatchObject({ rule: 'esc_2' });

    const flagged = cutBackWeeks(1, () => false, RED_OUTCOME, 300);
    expect(escalationFor(flagged.input(), NEVER, 'GB')).toEqual({ rule: 'esc_2', offers: ['talk_to_doctor_or_service', 'what_to_say_to_doctor', 'not_now'] });
    const advised = cutBackWeeks(1, () => false, ABSTINENCE_ADVISED, 300);
    expect(escalationFor(advised.input(), NEVER, 'GB')).toEqual({ rule: 'esc_2', offers: ['go_alcohol_free', 'talk_to_doctor_or_pharmacist', 'not_now'] });
  });

  it('R-ESC-2: a budget equal to the reference of the user\'s own country yields no offer; one gram above it does (every country)', () => {
    const references: [CountryCode, number][] = [['US', 112], ['GB', 280], ['CA', 94], ['AU', 200], ['ZZ', 112]];
    for (const [country, grams] of references) {
      expect(DRAFT_TRIAGE_CONFIG.heavyWeeklyReference[country].grams).toBe(grams);
      const at = cutBackWeeks(1, () => false, GREEN_OUTCOME, grams);
      expect(escalationFor(at.input(), NEVER, country)).toBeNull();
      // The same figure checkGoal uses for the R-CB-3 note: the two can never disagree.
      expect(journeyRules.checkGoal(at.input(), cutBack(grams), country)).toMatchObject({ ok: true, aboveHeavyReference: null });
      const above = cutBackWeeks(1, () => false, GREEN_OUTCOME, grams + 1);
      expect(escalationFor(above.input(), NEVER, country)).toEqual({ rule: 'esc_2', offers: ['step_plan_down', 'talk_to_someone', 'not_now'] });
      expect(journeyRules.checkGoal(above.input(), cutBack(grams + 1), country)).toMatchObject({ ok: true, aboveHeavyReference: { label: DRAFT_TRIAGE_CONFIG.heavyWeeklyReference[country].label } });
    }
    // Spec 5.8, Example 5: a US plan of 112 g is not above the US reference.
    expect(escalationFor(cutBackWeeks(1, () => false, GREEN_OUTCOME, 112).input(), NEVER, 'US')).toBeNull();
  });

  it('R-ESC-2: without a country (a rule test only) the comparison uses the lowest bundled reference (errs towards offering)', () => {
    const lowest = Math.min(...Object.values(DRAFT_TRIAGE_CONFIG.heavyWeeklyReference).map((entry) => entry.grams));
    expect(lowest).toBe(94);
    expect(journeyRules.escalation(cutBackWeeks(1, () => false, GREEN_OUTCOME, 95).input(), NEVER)).toMatchObject({ rule: 'esc_2' });
    expect(journeyRules.escalation(cutBackWeeks(1, () => false, GREEN_OUTCOME, 94).input(), NEVER)).toBeNull();
  });

  it('R-ESC-2: the contract member takes the country, so a plan between the lowest reference and the GB one gets no offer', () => {
    const lowest = Math.min(...Object.values(DRAFT_TRIAGE_CONFIG.heavyWeeklyReference).map((entry) => entry.grams));
    const gb = DRAFT_TRIAGE_CONFIG.heavyWeeklyReference.GB.grams;
    const between = cutBackWeeks(1, () => false, GREEN_OUTCOME, 200);
    expect(lowest).toBeLessThan(200);
    expect(gb).toBeGreaterThan(200);
    // What every product caller writes: `journeyRules.escalation(input, lastOffered, settings.country)`.
    expect(journeyRules.escalation(between.input(), NEVER, 'GB')).toBeNull();
    // The same plan is above the Canadian reference, and without a country it would be over-offered.
    expect(journeyRules.escalation(between.input(), NEVER, 'CA')).toEqual({ rule: 'esc_2', offers: ['step_plan_down', 'talk_to_someone', 'not_now'] });
    expect(journeyRules.escalation(between.input(), NEVER)).toMatchObject({ rule: 'esc_2' });
    // Exact at the boundary through the member, for every country (the extra export is the same function).
    expect(journeyRules.escalation).toBe(escalationFor);
    for (const country of Object.keys(DRAFT_TRIAGE_CONFIG.heavyWeeklyReference) as CountryCode[]) {
      const grams = DRAFT_TRIAGE_CONFIG.heavyWeeklyReference[country].grams;
      expect(journeyRules.escalation(cutBackWeeks(1, () => false, GREEN_OUTCOME, grams).input(), NEVER, country)).toBeNull();
      expect(journeyRules.escalation(cutBackWeeks(1, () => false, GREEN_OUTCOME, grams + 1).input(), NEVER, country)).toMatchObject({ rule: 'esc_2' });
    }
  });

  it('R-ESC-3: tracking with 60 g or more on 4+ days a week for 4 consecutive weeks offers once per 4 weeks; never a break or a plan for a flagged user', () => {
    const heavyTracker = (outcome: TriageOutcome, weeks = 4, heavyDays = 4): Sim => {
      const sim = new Sim('2027-03-01T07:00:00.000Z', { withoutRiskFlags: true }).onboard({ outcome, goal: 'tracking', lastDrink: 'unknown' });
      const answers: ('af' | number)[] = [];
      for (let week = 0; week < weeks; week += 1) for (let d = 0; d < 7; d += 1) answers.push(d < heavyDays ? 60 : 'af');
      return logDays(sim, '2027-03-01', answers);
    };
    const plain = heavyTracker(GREEN_OUTCOME);
    expect(journeyRules.escalation(plain.input(), NEVER)).toEqual({ rule: 'esc_3', offers: ['set_cut_back', 'start_break', 'talk_to_someone', 'not_now'] });
    expect(journeyRules.escalation(plain.input(), { esc_3: plain.now })).toBeNull();
    expect(journeyRules.escalation(heavyTracker(GREEN_OUTCOME, 3).input(), NEVER)).toBeNull();
    expect(journeyRules.escalation(heavyTracker(GREEN_OUTCOME, 4, 3).input(), NEVER)).toBeNull();

    const flagged = journeyRules.escalation(heavyTracker(RED_OUTCOME).input(), NEVER);
    expect(flagged).toEqual({ rule: 'esc_3', offers: ['talk_to_doctor_or_service', 'what_to_say_to_doctor', 'not_now'] });
    for (const outcome of [ABSTINENCE_ADVISED, PREGNANCY_OUTCOME]) {
      expect(journeyRules.escalation(heavyTracker(outcome).input(), NEVER)).toEqual({ rule: 'esc_3', offers: ['start_break', 'talk_to_doctor_or_pharmacist', 'not_now'] });
    }
    // Other modes get no tracking prompt.
    expect(journeyRules.escalation(greenUser().input(), NEVER)).toBeNull();
  });
});
