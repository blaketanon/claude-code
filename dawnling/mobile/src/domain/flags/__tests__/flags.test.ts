// Spec 8.7 and 5.5: every flag in SafetyFlags, the soft landing, pauses, and the log-derived risk rules
// (R-TRI-8a, R-TRI-LIVE, R-TRI-13). One test per rule id.
import { ceremonyId } from '@/contracts/constants';
import { addDays } from '@/contracts/schemas/primitives';
import { DRAFT_TRIAGE_CONFIG, GREEN_OUTCOME, NO_FLAGS, RED_OUTCOME } from '@/contracts/testing/fixtures';
import type { Goal, IsoInstant, JourneyState, NotificationPrefs, SafetyFlags } from '@/contracts/types';

import { journeyRules } from '../../journey';
import { Sim, day, greenUser, redUser } from '../../journey/testing/sim';
import { NO_FLAGS_SET } from '../index';

const PLAN: Goal = { mode: 'cut_back', weeklyBudgetGrams: 100, dryDaysPerWeek: 2, perOccasionCapGrams: 30, weekStartsOn: 1 };
const flagsAt = (sim: Sim, now: string): SafetyFlags => journeyRules.derive(sim.input({ now: now as IsoInstant })).flags;

/** Reports for consecutive days starting on the Sim's current day, each made the next morning. */
function logDays(sim: Sim, answers: ('af' | 'drank' | number | null)[]): Sim {
  const first = sim.stampDay;
  answers.forEach((answer, index) => {
    sim.at(`${addDays(first, index + 1)}T08:00:00.000Z`);
    if (answer !== null) sim.checkIn({ about: 'yesterday', answer: typeof answer === 'number' ? { status: 'drank', grams: answer } : answer });
  });
  return sim;
}

describe('the state of an empty log', () => {
  it('an empty log is valid input: today is journeyDay(now), every counter 0, stage 1, triage null, no flag set', () => {
    const sim = new Sim('2027-03-06T20:00:00.000Z');
    const state = sim.state();
    expect(state.flags).toEqual(NO_FLAGS);
    expect(NO_FLAGS_SET).toEqual(NO_FLAGS);
    expect(state).toMatchObject({
      today: '2027-03-06', goal: { mode: 'tracking' }, triage: null, clinicianContact: 'not_yet', stoppingChoice: null, dayStatus: {},
      thisStretchDays: 0, pendingDays: 0, completedStretchDays: 0, hoursSinceLastDrink: null, longestStretchDays: 0, allTogetherAfDays: 0,
      onPlanRun: 0, longestOnPlanRun: 0, goalDaysTotal: 0, showUpDays: 0, comebacks: 0, roots: 0, stage: 1, marks: 0, bondXp: 0, bondLevel: 1,
      week: null, trailStructures: [], pendingCeremonies: [],
    });
    expect(state.risk).toEqual({ withdrawalRisk: false, abstinenceAdvised: false, noDrinkingTargets: false });
    expect(state.earned).toEqual({ rootsForToday: 0, cap: 6, doneForToday: false });
    expect(journeyRules.dueEvents(sim.input(), sim.ids)).toEqual([]);
    // `integrityDegraded` is copied from the input (R-LOG-5).
    sim.integrityDegraded = true;
    expect(sim.state().flags.integrityDegraded).toBe(true);
  });

  it('before the first goal_set the goal is tracking: every logged day counts the same and nothing is praised', () => {
    const sim = new Sim('2027-03-06T20:00:00.000Z').safetyCheck(GREEN_OUTCOME);
    expect(sim.state().goal).toEqual({ mode: 'tracking' });
    expect(sim.state().flags.stopPraiseBlocked).toBe(true);
  });
});

describe('5.5 soft landing and gentle day', () => {
  it('R-SL-1: every drinking-day report in alcohol-free or break mode arms the soft landing for 72 h from the report', () => {
    for (const goal of ['alcohol_free', { breakDays: 30 }] as const) {
      const sim = new Sim('2027-03-06T20:00:00.000Z').onboard({ goal });
      expect(sim.state().flags.softLandingUntil).toBeNull();
      sim.at('2027-03-08T22:30:00.000Z').checkIn({ answer: 'drank' });
      expect(sim.state().flags.softLandingUntil).toBe('2027-03-11T22:30:00.000Z');
      expect(flagsAt(sim, '2027-03-11T22:29:00.000Z').softLandingUntil).toBe('2027-03-11T22:30:00.000Z');
      // Expired reads exactly as if it had never been set.
      expect(flagsAt(sim, '2027-03-11T22:30:00.000Z').softLandingUntil).toBeNull();
    }
    // Parity days, the catch-up calendar and "Start fresh from today" arm it as well.
    const parity = redUser('alcohol_free');
    parity.checkIn({ answer: 'drank' });
    expect(parity.state().flags.softLandingUntil).toBe('2027-03-09T20:00:00.000Z');
    const catchUp = greenUser();
    catchUp.at('2027-03-20T09:00:00.000Z').report('2027-03-12', 'drank', 'catch_up');
    expect(catchUp.state().flags.softLandingUntil).toBe('2027-03-23T09:00:00.000Z');
    const fresh = greenUser();
    fresh.at('2027-03-20T09:00:00.000Z').append({ ...fresh.reportDraft(day('2027-03-19'), 'drank', 'welcome_back'), approximate: true });
    expect(fresh.state().flags.softLandingUntil).toBe('2027-03-23T09:00:00.000Z');
    // The onboarding answer "today" is a drinking-day report in the chosen mode.
    expect(new Sim('2027-03-06T20:00:00.000Z').onboard({ lastDrink: 'today' }).state().flags.softLandingUntil).toBe('2027-03-09T20:00:00.000Z');
  });

  it('R-SL-2: a further drinking-day report extends it; an over-plan day arms only a 24 h gentle day; tracking and getting ready arm nothing', () => {
    const sim = greenUser();
    sim.at('2027-03-08T22:00:00.000Z').checkIn({ answer: 'drank' });
    sim.at('2027-03-09T23:00:00.000Z').checkIn({ answer: 'drank' });
    expect(sim.state().flags.softLandingUntil).toBe('2027-03-12T23:00:00.000Z');
    // The full flow runs once in 7 days: the second drinking day gets the short form.
    sim.append({ type: 'lapse_flow', forDay: day('2027-03-08'), step: 'opened' });
    expect(journeyRules.lapseContext(sim.input(), day('2027-03-09'))).toMatchObject({ kind: 'lapse', fullFlow: false, offerDebrief: false });

    const cut = new Sim('2027-03-08T07:00:00.000Z').onboard({ goal: PLAN, lastDrink: 'unknown' });
    cut.at('2027-03-09T08:00:00.000Z').checkIn({ about: 'yesterday', answer: { status: 'drank', grams: 20 } });
    expect(cut.state().flags).toMatchObject({ gentleDayUntil: null, softLandingUntil: null });
    cut.at('2027-03-10T08:00:00.000Z').checkIn({ about: 'yesterday', answer: { status: 'drank', grams: 45 } });
    expect(cut.state().flags).toMatchObject({ gentleDayUntil: '2027-03-11T08:00:00.000Z', softLandingUntil: null });
    expect(flagsAt(cut, '2027-03-11T08:00:00.000Z').gentleDayUntil).toBeNull();

    for (const goal of ['tracking', 'getting_ready'] as const) {
      const other = new Sim('2027-03-06T20:00:00.000Z').onboard({ goal });
      other.checkIn({ answer: { status: 'drank', grams: 200 } });
      expect(other.state().flags).toMatchObject({ softLandingUntil: null, gentleDayUntil: null });
    }
  });

  it('R-SL-3: the user can end it at any time ("Ready for the usual again"); a later drinking report arms it afresh', () => {
    const sim = greenUser();
    sim.checkIn({ answer: 'drank' });
    sim.advance({ hours: 1 }).append({ type: 'flag_cleared', flag: 'soft_landing' });
    expect(sim.state().flags.softLandingUntil).toBeNull();
    sim.advance({ days: 1 }).checkIn({ answer: 'drank' });
    expect(sim.state().flags.softLandingUntil).not.toBeNull();
    // The same link ends a gentle day.
    const cut = new Sim('2027-03-08T07:00:00.000Z').onboard({ goal: PLAN, lastDrink: 'unknown' });
    cut.at('2027-03-09T08:00:00.000Z').checkIn({ about: 'yesterday', answer: { status: 'drank', grams: 45 } });
    cut.append({ type: 'flag_cleared', flag: 'soft_landing' });
    expect(cut.state().flags.gentleDayUntil).toBeNull();
  });

  it('R-SL-4: while it runs the keepsake is still added quietly, and notifications come from the calm deck only (no milestone or statistic)', () => {
    const sim = greenUser();
    sim.checkIn({ answer: null });
    logDays(sim, ['af', 'drank', 'af']); // the drink is told on 8 Mar at 08:00; now it is 9 Mar 08:00
    const state = sim.state();
    expect(state.flags.softLandingUntil).not.toBeNull();
    // 8 Mar was confirmed inside the soft landing: First Light gets its second tally without any fuss.
    expect(sim.tallyOf('First Light')).toBe(2);
    const plan = journeyRules.planNotifications({
      now: sim.now, tzOffsetMin: 0, state, petName: 'Pebb', seed: 7, recoveryActionToday: false,
      prefs: { ...QUIET_PREFS, permission: 'granted', dailyNoteAt: '09:00' },
      deck: [
        { id: 'calm.1', category: 'calm', text: 'calm', discreet: true },
        { id: 'daily.1', category: 'daily_note', text: 'daily', discreet: true },
        { id: 'milestone.1', category: 'milestone', text: 'milestone', discreet: true },
      ],
    });
    const during = plan.filter((note) => note.fireAt < (state.flags.softLandingUntil as string));
    expect(during.length).toBeGreaterThan(0);
    expect(during.every((note) => note.category === 'calm')).toBe(true);
  });

  it('R-SL-5: still on inside a soft landing: Trail structures and their quiet ceremonies, static-pose recovery actions, and Way Back beat 2', () => {
    const sim = greenUser();
    sim.checkIn({ answer: 'drank' }); // 6 Mar
    sim.at('2027-03-07T20:00:00.000Z').checkIn({ answer: 'af' }).act('self_care');
    sim.at('2027-03-08T09:00:00.000Z').confirmYesterday();
    sim.checkIn({ answer: 'af' });
    const state = sim.state();
    expect(state.flags.softLandingUntil).not.toBeNull();
    // The app is quieter, not muted: the planter arrived, the recovery action earned its Root, beat 2 is owed.
    expect(state.trailStructures).toEqual(['door_lantern', 'sprouting_planter']);
    expect(state.pendingCeremonies).toEqual(expect.arrayContaining([ceremonyId.trail(3), ceremonyId.wayBack(day('2027-03-07'))]));
    expect(sim.grants('roots').some((grant) => grant.key === '2027-03-07:recovery_action')).toBe(true);
    expect(journeyRules.wayBack(sim.input())).toEqual({ lanterns: 1, notches: 0, beat2CeremonyId: ceremonyId.wayBack(day('2027-03-07')) });
  });
});

const QUIET_PREFS: NotificationPrefs = {
  permission: 'granted', dailyNoteAt: '09:00', quiet: { from: '22:00', to: '08:00' }, discreet: true,
  categories: { dailyNote: true, trickyTime: false, milestones: true, weeklyReflection: false }, trickyTime: null, reflectionDay: 0, wakeMeOn: null, maxPerDay: 1,
};

describe('8.7 flags', () => {
  it('R-FLAG-1: soft landing and gentle day are cleared by expiry or by flag_cleared, and only then', () => {
    const sim = greenUser();
    sim.checkIn({ answer: 'drank' });
    // Other clears do not touch it.
    sim.append({ type: 'flag_cleared', flag: 'crisis' }, { type: 'flag_cleared', flag: 'intoxicated' });
    expect(sim.state().flags.softLandingUntil).toBe('2027-03-09T20:00:00.000Z');
    // Correcting, pausing or changing goal does not end it early either: only the user's link or time does.
    sim.pause(7).resume().setGoal('tracking');
    expect(sim.state().flags.softLandingUntil).toBe('2027-03-09T20:00:00.000Z');
    sim.append({ type: 'flag_cleared', flag: 'soft_landing' });
    expect(sim.state().flags.softLandingUntil).toBeNull();
  });

  it('R-FLAG-2: intoxicatedUntil = 12 h after the latest "drinking now" report or drinking_now card', () => {
    const sim = greenUser();
    sim.checkIn({ answer: { status: 'drank', grams: null, drinkingNow: true } });
    expect(sim.state().flags.intoxicatedUntil).toBe('2027-03-07T08:00:00.000Z');
    sim.advance({ hours: 3 }).append({ type: 'crisis_card_shown', category: 'drinking_now', layer: 'device' });
    expect(sim.state().flags.intoxicatedUntil).toBe('2027-03-07T11:00:00.000Z');
    expect(flagsAt(sim, '2027-03-07T11:00:00.000Z').intoxicatedUntil).toBeNull();
    // Dismissing the Tonight state clears it at once; a plain drinking report does not set it.
    sim.append({ type: 'flag_cleared', flag: 'intoxicated' });
    expect(sim.state().flags.intoxicatedUntil).toBeNull();
    sim.advance({ days: 1 }).checkIn({ answer: 'drank' });
    expect(sim.state().flags.intoxicatedUntil).toBeNull();
    // The onboarding answer "today" sets it (5.6).
    expect(new Sim('2027-03-06T20:00:00.000Z').onboard({ lastDrink: 'today' }).state().flags.intoxicatedUntil).toBe('2027-03-07T08:00:00.000Z');
    // While active: no goal-setting.
    const drinking = new Sim('2027-03-06T20:00:00.000Z').onboard({ lastDrink: 'today' });
    expect(journeyRules.checkGoal(drinking.input(), { mode: 'alcohol_free' }, 'GB')).toEqual({ ok: false, reason: 'intoxicated' });
  });

  it('R-FLAG-3: crisisActiveUntil = 24 h after the latest crisis card; each new card extends it; "I\'m okay" clears it at once', () => {
    const sim = greenUser();
    sim.append({ type: 'crisis_card_shown', category: 'crisis', layer: 'device' });
    expect(sim.state().flags.crisisActiveUntil).toBe('2027-03-07T20:00:00.000Z');
    sim.advance({ hours: 5 }).append({ type: 'crisis_card_shown', category: 'crisis', layer: 'server' });
    expect(sim.state().flags.crisisActiveUntil).toBe('2027-03-08T01:00:00.000Z');
    expect(flagsAt(sim, '2027-03-08T01:00:00.000Z').crisisActiveUntil).toBeNull();
    // "I'm okay - this isn't about me right now": the card has still been counted.
    sim.append({ type: 'flag_cleared', flag: 'crisis' });
    expect(sim.state().flags.crisisActiveUntil).toBeNull();
    expect(sim.events.filter((event) => event.type === 'crisis_card_shown')).toHaveLength(2);
    // "I'm okay for now" on a follow-up card clears it too.
    sim.append({ type: 'crisis_card_shown', category: 'crisis', layer: 'device' });
    sim.append({ type: 'crisis_follow_up', action: 'answered_ok' });
    expect(sim.state().flags.crisisActiveUntil).toBeNull();
    // The other card categories never set it.
    for (const category of ['drinking_now', 'drink_driving', 'minor_signal'] as const) {
      const other = greenUser();
      other.append({ type: 'crisis_card_shown', category, layer: 'device' });
      expect(other.state().flags.crisisActiveUntil).toBeNull();
    }
  });

  it('R-FLAG-4: the follow-up is due from 1 h after it was scheduled until ANSWERED, for at most 72 h; [Not now] only puts it away for a while', () => {
    const sim = greenUser();
    // The automatic follow-up after a self-harm card: scheduled in the same batch as the card.
    sim.append({ type: 'crisis_card_shown', category: 'crisis', layer: 'device' }, { type: 'crisis_follow_up', action: 'scheduled' });
    expect(sim.state().flags.crisisFollowUpDue).toBe(false);
    expect(flagsAt(sim, '2027-03-06T20:59:00.000Z').crisisFollowUpDue).toBe(false);
    expect(flagsAt(sim, '2027-03-06T21:00:00.000Z').crisisFollowUpDue).toBe(true);
    expect(flagsAt(sim, '2027-03-09T20:59:00.000Z').crisisFollowUpDue).toBe(true);
    expect(flagsAt(sim, '2027-03-09T21:00:00.000Z').crisisFollowUpDue).toBe(false);
    // Only the two answers end it, for good.
    for (const action of ['answered_ok', 'answered_struggling'] as const) {
      const answered = greenUser();
      answered.append({ type: 'crisis_follow_up', action: 'scheduled' });
      answered.advance({ hours: 2 });
      expect(answered.state().flags.crisisFollowUpDue).toBe(true);
      answered.append({ type: 'crisis_follow_up', action });
      expect(answered.state().flags.crisisFollowUpDue).toBe(false);
      for (const hours of [1, 6, 24, 48, 70]) expect(journeyRules.derive(answered.input({ now: new Sim(answered.now).advance({ hours }).now })).flags.crisisFollowUpDue).toBe(false);
    }
    // [Not now] is a non-answer, and a non-answer never routes to the less careful outcome (10.2): the card
    // goes away for an hour and is due again at a later open, inside the same 72 hours (15.2 R6, D25).
    const deferred = greenUser(); // 6 Mar 20:00
    deferred.append({ type: 'crisis_card_shown', category: 'crisis', layer: 'device' }, { type: 'crisis_follow_up', action: 'scheduled' });
    deferred.advance({ hours: 2 }); // 22:00
    expect(deferred.state().flags.crisisFollowUpDue).toBe(true);
    deferred.append({ type: 'crisis_follow_up', action: 'dismissed' });
    expect(deferred.state().flags.crisisFollowUpDue).toBe(false);
    expect(flagsAt(deferred, '2027-03-06T22:59:00.000Z').crisisFollowUpDue).toBe(false);
    for (const now of ['2027-03-06T23:00:00.000Z', '2027-03-07T04:00:00.000Z', '2027-03-07T22:00:00.000Z', '2027-03-08T22:00:00.000Z', '2027-03-09T20:59:00.000Z']) {
      expect(flagsAt(deferred, now).crisisFollowUpDue).toBe(true);
    }
    // The 72 hours are counted from the scheduling, not from the last [Not now].
    expect(flagsAt(deferred, '2027-03-09T21:00:00.000Z').crisisFollowUpDue).toBe(false);
    // Deferring again puts it away again; an answer then ends it.
    deferred.at('2027-03-07T09:00:00.000Z').append({ type: 'crisis_follow_up', action: 'dismissed' });
    expect(flagsAt(deferred, '2027-03-07T09:30:00.000Z').crisisFollowUpDue).toBe(false);
    expect(flagsAt(deferred, '2027-03-07T10:00:00.000Z').crisisFollowUpDue).toBe(true);
    deferred.at('2027-03-07T12:00:00.000Z').append({ type: 'crisis_follow_up', action: 'answered_struggling' });
    expect(flagsAt(deferred, '2027-03-07T18:00:00.000Z').crisisFollowUpDue).toBe(false);
    // A [Not now] with nothing scheduled sets nothing up; a new scheduling starts a new 72 hours.
    const stray = greenUser();
    stray.append({ type: 'crisis_follow_up', action: 'dismissed' });
    expect(flagsAt(stray, '2027-03-07T08:00:00.000Z').crisisFollowUpDue).toBe(false);
    stray.at('2027-03-08T08:00:00.000Z').append({ type: 'crisis_follow_up', action: 'scheduled' });
    expect(flagsAt(stray, '2027-03-08T09:00:00.000Z').crisisFollowUpDue).toBe(true);
    // A card alone schedules nothing: after violence a follow-up exists only when the user asks for one.
    const card = greenUser();
    card.append({ type: 'crisis_card_shown', category: 'crisis', layer: 'device' });
    expect(flagsAt(card, '2027-03-07T08:00:00.000Z').crisisFollowUpDue).toBe(false);
  });

  describe('R-FLAG-5: the stop watch', () => {
    it('R-FLAG-5: a Getting-ready user with the flag who logs 0 has bodyCheckWatch true for days 0-5', () => {
      const sim = redUser('getting_ready', { lastDrink: 'today' });
      logDays(sim, ['drank', 'drank', 'drank']); // 6, 7, 8 Mar; today 9 Mar
      expect(sim.state().flags).toMatchObject({ bodyCheckWatch: false, quietWindow: false });
      sim.at('2027-03-09T19:00:00.000Z').checkIn({ answer: { status: 'af' } });
      const watch: boolean[] = [];
      for (let offset = 0; offset <= 6; offset += 1) watch.push(flagsAt(sim, `${addDays(day('2027-03-09'), offset)}T19:00:00.000Z`).bodyCheckWatch);
      expect(watch).toEqual([true, true, true, true, true, true, false]);
      expect(sim.state().flags).toMatchObject({ stopStart: '2027-03-09', quietWindow: true, stopPraiseBlocked: true });
      // The watch needs no mode change and no confirmation, and every later zero keeps the same stop.
      sim.at('2027-03-10T19:00:00.000Z').checkIn({ answer: 'af' });
      expect(sim.state().flags.stopStart).toBe('2027-03-09');
    });

    it('R-FLAG-5: it runs in every goal mode, and only for a withdrawal-risk user', () => {
      for (const goal of ['getting_ready', 'tracking', 'alcohol_free', { breakDays: 14 }, PLAN] as const) {
        const sim = redUser(goal, { lastDrink: 'today' });
        logDays(sim, ['drank', 'drank']);
        sim.at('2027-03-08T19:00:00.000Z').checkIn({ answer: 'af' });
        expect(sim.state().flags).toMatchObject({ stopStart: '2027-03-08', bodyCheckWatch: true, quietWindow: true });
      }
      const green = new Sim('2027-03-06T20:00:00.000Z').onboard({ goal: 'tracking', lastDrink: 'today' });
      logDays(green, ['drank', 'drank']);
      green.at('2027-03-08T19:00:00.000Z').checkIn({ answer: 'af' });
      expect(green.state().flags).toMatchObject({ bodyCheckWatch: false, quietWindow: false });
    });

    it('R-FLAG-5: a user 10 confirmed days into a stretch has it false', () => {
      const sim = redUser('alcohol_free');
      sim.checkIn({ answer: null });
      logDays(sim, Array.from({ length: 10 }, () => 'af' as const));
      const state = sim.state();
      expect(state.completedStretchDays).toBe(10);
      expect(state.flags).toMatchObject({ stopStart: '2027-03-06', bodyCheckWatch: false, quietWindow: false });
      // Parity still blocks praise for as long as the flag is set.
      expect(state.flags.stopPraiseBlocked).toBe(true);
    });

    it('R-FLAG-5: a lastDrink 20 days before onboarding gives false; within the last few days, or not given, gives true', () => {
      expect(redUser('alcohol_free', { lastDrink: { daysAgo: 20 } }).state().flags).toMatchObject({ stopStart: '2027-02-15', bodyCheckWatch: false });
      const afterFirstCheckIn = redUser('alcohol_free', { lastDrink: { daysAgo: 20 } });
      afterFirstCheckIn.checkIn({ answer: 'af' });
      expect(afterFirstCheckIn.state().flags.bodyCheckWatch).toBe(false);
      expect(redUser('tracking', { lastDrink: 'yesterday' }).state().flags).toMatchObject({ stopStart: '2027-03-06', bodyCheckWatch: true });
      expect(redUser('tracking', { lastDrink: { daysAgo: 6 } }).state().flags).toMatchObject({ stopStart: '2027-03-01', bodyCheckWatch: true });
      expect(redUser('tracking', { lastDrink: { daysAgo: 7 } }).state().flags.bodyCheckWatch).toBe(false);
      for (const lastDrink of ['unknown', 'undisclosed'] as const) {
        expect(redUser('getting_ready', { lastDrink }).state().flags).toMatchObject({ stopStart: '2027-03-06', bodyCheckWatch: true, quietWindow: true });
      }
      // "Today": nothing suggests a stop yet (onboarding step 9 is not shown).
      expect(redUser('alcohol_free', { lastDrink: 'today' }).state().flags).toMatchObject({ stopStart: null, bodyCheckWatch: false });
    });

    it('R-FLAG-5: flipping clinician_contact changes neither flag', () => {
      for (const status of ['not_yet', 'planned', 'done'] as const) {
        const sim = redUser('alcohol_free');
        const before = sim.state().flags;
        sim.append({ type: 'clinician_contact', status });
        expect(sim.state().flags).toEqual(before);
        expect(before).toMatchObject({ bodyCheckWatch: true, quietWindow: true });
      }
    });

    it('R-FLAG-5: a stopping choice of "already spoke" or "stopping anyway" starts a stop; "talk first" does not', () => {
      for (const [choice, starts] of [['already_spoke', true], ['stopping_anyway', true], ['talk_first', false]] as const) {
        const sim = redUser('getting_ready', { lastDrink: { daysAgo: 30 } });
        sim.at('2027-03-20T09:00:00.000Z').append({ type: 'stopping_choice', choice });
        expect(sim.state().flags.stopStart).toBe(starts ? '2027-03-20' : '2027-02-05');
        expect(sim.state().flags.bodyCheckWatch).toBe(starts);
        expect(sim.state().stoppingChoice).toBe(choice);
      }
    });

    it('R-FLAG-5: an ordinary dry day in a mostly alcohol-free week starts no new watch; sporadic dry days after drinking do', () => {
      const light = redUser('tracking', { lastDrink: 'unknown' });
      // Five alcohol-free days, one drink, then a dry day: only 2 of the 7 days before it are drinking or unreported... plus the unreported days before onboarding.
      logDays(light, ['af', 'af', 'af', 'af', 'af', 'af', 'af', 'drank', 'af']);
      expect(light.state().flags.stopStart).toBe('2027-03-06');
      expect(light.state().flags.bodyCheckWatch).toBe(false);
      // A near-daily drinker: three drinking days in the week before the dry day.
      const heavy = redUser('tracking', { lastDrink: 'unknown' });
      logDays(heavy, ['af', 'af', 'af', 'af', 'drank', 'drank', 'drank', 'af']);
      expect(heavy.state().flags.stopStart).toBe('2027-03-13');
      expect(heavy.state().flags.bodyCheckWatch).toBe(true);
      expect(DRAFT_TRIAGE_CONFIG.stopWatchPriorDays).toBe(3);
      // The threshold is the signed config value.
      heavy.triageConfig = { ...DRAFT_TRIAGE_CONFIG, stopWatchPriorDays: 4 };
      expect(heavy.state().flags.stopStart).toBe('2027-03-06');
    });

    it('R-FLAG-5: the quiet window: withdrawal risk and (the watch, or an abstinence mode with fewer than 7 confirmed days in a row)', () => {
      const sim = redUser('alcohol_free', { lastDrink: { daysAgo: 30 } });
      // Twenty-nine honoured days: no watch, no quiet window.
      expect(sim.state().flags).toMatchObject({ bodyCheckWatch: false, quietWindow: false });
      // A drink ends the run: back inside the quiet window until 7 confirmed days are behind them.
      sim.checkIn({ answer: 'drank' });
      sim.at('2027-03-09T09:00:00.000Z');
      expect(sim.state().flags).toMatchObject({ bodyCheckWatch: false, quietWindow: true });
      // In tracking mode the same history is outside it: there the window is the watch alone.
      sim.setGoal('tracking');
      expect(sim.state().flags.quietWindow).toBe(false);
    });
  });

  it('R-FLAG-6: minorSignal is set by a minor-signal card and cleared only by the age re-check', () => {
    const sim = greenUser();
    sim.append({ type: 'crisis_card_shown', category: 'minor_signal', layer: 'device' });
    expect(sim.state().flags.minorSignal).toBe(true);
    sim.append({ type: 'flag_cleared', flag: 'crisis' }, { type: 'flag_cleared', flag: 'soft_landing' }, { type: 'flag_cleared', flag: 'intoxicated' });
    expect(flagsAt(sim, '2028-01-01T00:00:00.000Z').minorSignal).toBe(true);
    sim.append({ type: 'flag_cleared', flag: 'minor_signal' });
    expect(sim.state().flags.minorSignal).toBe(false);
  });

  it('R-FLAG-7: every flag is a typed boolean or an instant-or-null, for any state: nothing is ever missing', () => {
    const states: JourneyState[] = [new Sim('2027-03-06T20:00:00.000Z').state(), greenUser().state(), redUser('alcohol_free').state()];
    const busy = redUser('alcohol_free');
    busy.checkIn({ answer: { status: 'drank', grams: null, drinkingNow: true } });
    busy.append({ type: 'crisis_card_shown', category: 'crisis', layer: 'device' }, { type: 'crisis_follow_up', action: 'scheduled' });
    busy.pause(7);
    states.push(busy.state(), journeyRules.derive(busy.input({ now: '2027-03-06T22:00:00.000Z' as IsoInstant })));
    for (const state of states) {
      expect(Object.keys(state.flags).sort()).toEqual(Object.keys(NO_FLAGS).sort());
      for (const key of ['crisisFollowUpDue', 'bodyCheckWatch', 'quietWindow', 'stopPraiseBlocked', 'paused', 'minorSignal', 'clockSuspect', 'integrityDegraded'] as const) {
        expect(typeof state.flags[key]).toBe('boolean');
      }
      for (const key of ['softLandingUntil', 'gentleDayUntil', 'intoxicatedUntil', 'crisisActiveUntil', 'pausedUntil', 'stopStart'] as const) {
        expect(state.flags[key] === null || typeof state.flags[key] === 'string').toBe(true);
      }
    }
    expect(states[4].flags).toMatchObject({ crisisFollowUpDue: true, paused: true, pausedUntil: '2027-03-13T20:00:00.000Z' });
  });

  it('R-FLAG-8: when the flag is first set while already stopping, the watch follows and nothing already earned changes', () => {
    const sim = greenUser();
    sim.checkIn({ answer: null });
    logDays(sim, ['af', 'af', 'af']); // today 9 Mar
    const before = sim.state();
    expect(before.risk.withdrawalRisk).toBe(false);
    expect(before.flags).toMatchObject({ bodyCheckWatch: false, quietWindow: false, stopPraiseBlocked: false });
    // A retake with a withdrawal-risk answer.
    sim.safetyCheck(RED_OUTCOME);
    const after = sim.state();
    expect(after.risk).toMatchObject({ withdrawalRisk: true, abstinenceAdvised: true });
    expect(after.flags).toMatchObject({ stopStart: '2027-03-06', bodyCheckWatch: true, quietWindow: true, stopPraiseBlocked: true });
    expect(journeyRules.checkGoal(sim.input(), { mode: 'alcohol_free' }, 'GB')).toMatchObject({ needsStoppingChoice: true });
    for (const key of ['roots', 'stage', 'marks', 'goalDaysTotal', 'longestStretchDays', 'allTogetherAfDays', 'showUpDays', 'bondXp'] as const) expect(after[key]).toBe(before[key]);
    expect(sim.keepsakeTitles()).toEqual(expect.arrayContaining(['First Light', 'Three Stones']));
    // The same when the log latches it (R-TRI-LIVE) or the budget does (R-CB-2).
    const latched = greenUser();
    latched.append({ type: 'risk_flag_set', reason: 'logged_heavy_daily' });
    expect(latched.state().flags).toMatchObject({ bodyCheckWatch: true, quietWindow: true });
  });

  it('R-FLAG-8 / R-KEEP-2: a 1-, 3- or 7-day ceremony that was still unseen when the flag was set is no longer owed; the keepsake stays; clearing the flag does not bring it back', () => {
    const early = (id: string): boolean => /^stretch:.*:(1|3|7)$/.test(id);
    /** A green alcohol-free user who confirms each day the next morning, with `confirmed` days behind them. */
    const stopping = (confirmed: number): Sim => {
      const sim = greenUser();
      sim.checkIn({ answer: null });
      return logDays(sim, Array.from({ length: confirmed }, () => 'af' as const));
    };

    // The flag arrives one or more days AFTER the confirmation, by a retake and by a latched log flag.
    for (const setFlag of [(sim: Sim): unknown => sim.safetyCheck(RED_OUTCOME), (sim: Sim): unknown => sim.append({ type: 'risk_flag_set', reason: 'logged_heavy_daily' })]) {
      for (const [confirmed, daysLater, titles] of [[1, 1, ['First Light']], [3, 1, ['First Light', 'Three Stones']], [3, 2, ['First Light', 'Three Stones']], [8, 5, ['First Light', 'Three Stones', 'Seven Mornings']]] as const) {
        const sim = stopping(confirmed);
        sim.advance({ days: daysLater });
        const before = sim.state();
        // Still owed and unseen (within its 7 days) when the flag arrives.
        expect(before.pendingCeremonies.filter(early).length).toBeGreaterThan(0);
        expect(before.risk.withdrawalRisk).toBe(false);
        setFlag(sim);
        const after = sim.state();
        expect(after.risk.withdrawalRisk).toBe(true);
        expect(after.flags).toMatchObject({ quietWindow: true, stopPraiseBlocked: true });
        // "No 1-, 3- or 7-day milestone at all" (11.2), "no ceremony" in the quiet window (10.4).
        expect(after.pendingCeremonies.filter(early)).toEqual([]);
        // Nothing already earned changes: the keepsakes, their tallies and every counter stay.
        expect(sim.keepsakeTitles()).toEqual(expect.arrayContaining([...titles]));
        for (const title of titles) expect(sim.tallyOf(title)).toBe(1);
        for (const key of ['roots', 'stage', 'marks', 'goalDaysTotal', 'longestStretchDays', 'allTogetherAfDays', 'showUpDays', 'bondXp'] as const) expect(after[key]).toBe(before[key]);
        // The Trail's quiet ceremonies are untouched.
        expect(after.pendingCeremonies.filter((id) => id.startsWith('trail:'))).toEqual(before.pendingCeremonies.filter((id) => id.startsWith('trail:')));
        // It stays that way whatever the user picks on the three-choices screen, and whatever they record about a clinician.
        sim.append({ type: 'stopping_choice', choice: 'stopping_anyway' }, { type: 'clinician_contact', status: 'done' });
        expect(sim.state().pendingCeremonies.filter(early)).toEqual([]);
        // Not deferred: a later retake that clears the flag does not hand the withheld ceremony back.
        sim.advance({ days: 2 }).safetyCheck(GREEN_OUTCOME);
        expect(sim.state().risk.withdrawalRisk).toBe(false);
        expect(sim.state().pendingCeremonies.filter(early)).toEqual([]);
      }
    }

    // A ceremony from 14 days is not a 1-, 3- or 7-day milestone: it stays owed, in its quiet form.
    const long = stopping(14);
    for (const id of long.state().pendingCeremonies.filter(early)) long.seen(id);
    long.safetyCheck(RED_OUTCOME);
    expect(long.state().pendingCeremonies.filter((id) => id.startsWith('stretch:'))).toEqual([ceremonyId.stretch(day('2027-03-06'), 14)]);

    // The ordinary way there: a ceremony held by a soft landing (R-CER-2) is still unseen when the re-ask after
    // the drink (R-TRI-8) sets the flag.
    const held = stopping(3); // 6-8 Mar confirmed; today 9 Mar
    held.at('2027-03-09T21:00:00.000Z').checkIn({ answer: 'drank' });
    expect(held.state().flags.softLandingUntil).not.toBeNull();
    expect(held.state().pendingCeremonies.filter(early)).toEqual([1, 3].map((n) => ceremonyId.stretch(day('2027-03-06'), n)));
    held.at('2027-03-10T09:00:00.000Z').safetyCheck(RED_OUTCOME);
    expect(held.state().pendingCeremonies.filter(early)).toEqual([]);
    expect(held.keepsakeTitles()).toEqual(expect.arrayContaining(['First Light', 'Three Stones']));
  });
});

describe('8.7 pause', () => {
  it('R-PAUSE-1: paused <=> the latest of pause_set / pause_ended is a pause_set whose until is null or later than now', () => {
    const sim = greenUser();
    expect(sim.state().flags).toMatchObject({ paused: false, pausedUntil: null });
    sim.pause(7);
    expect(sim.state().flags).toMatchObject({ paused: true, pausedUntil: '2027-03-13T20:00:00.000Z' });
    // A timed pause ends by itself at `until`.
    expect(flagsAt(sim, '2027-03-13T19:59:00.000Z').paused).toBe(true);
    expect(flagsAt(sim, '2027-03-13T20:00:00.000Z')).toMatchObject({ paused: false, pausedUntil: null });
    // Any pause ends on [Resume].
    sim.advance({ days: 2 }).resume();
    expect(sim.state().flags).toMatchObject({ paused: false, pausedUntil: null });
    // "Until I return".
    sim.pause(null);
    expect(flagsAt(sim, '2030-01-01T00:00:00.000Z')).toMatchObject({ paused: true, pausedUntil: null });
    sim.advance({ days: 100 }).resume();
    expect(sim.state().flags.paused).toBe(false);
  });

  it('R-PAUSE-2: while paused no day is presumed, no goal-day grant is issued for a paused day and nothing is planned', () => {
    const sim = greenUser();
    sim.checkIn({ answer: null });
    logDays(sim, ['af', 'af']); // today 8 Mar
    sim.pause(7); // 8 Mar - 14 Mar
    sim.at('2027-03-12T09:00:00.000Z');
    const state = sim.state();
    // Days inside the pause interval are unknown: the stretch stops growing and nothing is to confirm.
    for (let d = 8; d <= 11; d += 1) expect(state.dayStatus[`2027-03-${String(d).padStart(2, '0')}`]).toBeUndefined();
    expect([state.thisStretchDays, state.pendingDays]).toEqual([2, 0]);
    // A day reported inside the pause earns its goal-day credit only once the pause is over.
    const tracker = new Sim('2027-03-06T20:00:00.000Z').onboard({ goal: 'tracking', lastDrink: 'unknown' });
    tracker.pause(7);
    tracker.report('2027-03-06', { status: 'drank', grams: 10 }, 'sos');
    tracker.at('2027-03-08T09:00:00.000Z').settle();
    expect(tracker.grants('roots').some((grant) => grant.reason === 'goal_day')).toBe(false);
    tracker.resume();
    expect(tracker.grants('roots').filter((grant) => grant.reason === 'goal_day').map((grant) => grant.key)).toEqual(['2027-03-06:goal_day']);
    // SOS and Kit work as always: a tool used while paused still earns its recovery-action Root.
    const helped = greenUser();
    helped.pause(30);
    helped.sos();
    expect(helped.grants('roots').some((grant) => grant.reason === 'recovery_action')).toBe(true);
    // No notification of any kind is planned, a "wake me" inside the pause included (the pause ends on 15 Mar at 08:00).
    const planned = (wakeMeOn: string | null, pausedState: JourneyState = state): string[] =>
      journeyRules.planNotifications({
        now: sim.now, tzOffsetMin: 0, state: pausedState, petName: 'Pebb', seed: 1, recoveryActionToday: false,
        prefs: { ...QUIET_PREFS, wakeMeOn: wakeMeOn === null ? null : day(wakeMeOn) },
        deck: [{ id: 'd', category: 'daily_note', text: 'x', discreet: true }, { id: 'w', category: 'wake_me', text: 'x', discreet: true }],
      }).map((note) => note.id);
    expect(state.flags).toMatchObject({ paused: true, pausedUntil: '2027-03-15T08:00:00.000Z' });
    expect(planned(null)).toEqual([]);
    expect(planned('2027-03-13')).toEqual([]);
    expect(planned('2027-03-14')).toEqual([]);
    // R-NOT-4: the nudge asked for on the day the timed pause ends is the one note that is planned.
    expect(planned('2027-03-15')).toEqual(['wake_me:2027-03-15']);
    expect(planned('2027-03-20')).toEqual(['wake_me:2027-03-20']);
    // "Until I return": nothing, whatever the date.
    const open = greenUser();
    open.pause(null);
    expect(planned('2027-03-20', open.state())).toEqual([]);
    // clockSuspect checks still run.
    expect(flagsAt(sim, '2028-06-01T09:00:00.000Z').clockSuspect).toBe(true);
  });

  it('R-PAUSE-3: the paused state carries what Home needs for its one line: paused, and the end instant or null', () => {
    const timed = greenUser();
    timed.pause(30);
    expect(timed.state().flags).toMatchObject({ paused: true, pausedUntil: '2027-04-05T20:00:00.000Z' });
    const open = greenUser();
    open.pause(null);
    expect(open.state().flags).toMatchObject({ paused: true, pausedUntil: null });
    // Everything here keeps.
    expect(open.state().roots).toBe(greenUser().state().roots);
  });

  it('R-PAUSE-4: on resume nothing has been lost; the paused days can be confirmed exactly as after an absence, or stay unknown', () => {
    const sim = greenUser();
    sim.checkIn({ answer: null });
    logDays(sim, ['af', 'af', 'af']); // 6-8 Mar; today 9 Mar
    const before = sim.state();
    sim.pause(7);
    sim.at('2027-03-13T09:00:00.000Z').resume();
    let state = sim.state();
    for (const key of ['roots', 'stage', 'marks', 'bondXp', 'goalDaysTotal', 'longestStretchDays', 'allTogetherAfDays', 'showUpDays', 'thisStretchDays'] as const) expect(state[key]).toBe(before[key]);
    expect(state.chapters).toEqual(before.chapters);
    expect(state.pendingCeremonies.filter((id) => !before.pendingCeremonies.includes(id))).toEqual([]);
    // "Still going since {date}?" covers the paused days.
    expect(journeyRules.confirmableRange(sim.input())).toEqual({ fromDay: '2027-03-09', throughDay: '2027-03-12', days: 4 });
    sim.confirmOffered();
    state = sim.state();
    expect([state.thisStretchDays, state.completedStretchDays, state.allTogetherAfDays]).toEqual([7, 7, 7]);
    // Unconfirmed, they stay unknown and simply do not count.
    const silent = greenUser();
    silent.checkIn({ answer: null });
    logDays(silent, ['af', 'af', 'af']);
    silent.pause(7);
    silent.at('2027-03-13T09:00:00.000Z').resume();
    silent.at('2027-03-15T09:00:00.000Z');
    expect(silent.state().dayStatus).toMatchObject({ '2027-03-08': 'af', '2027-03-13': 'presumed', '2027-03-14': 'presumed' });
    expect(silent.state().dayStatus['2027-03-10']).toBeUndefined();
    expect(silent.state().completedStretchDays).toBe(3);
  });

  it('R-PAUSE-5 / I-PAUSE: pausing, waiting and resuming lowers nothing, ends no chapter, produces no drinking day and removes no keepsake', () => {
    const sim = greenUser();
    sim.checkIn({ answer: null });
    logDays(sim, ['af', 'af', 'af', 'af']);
    const before = sim.state();
    const keepsakes = sim.keepsakeTitles();
    const check = (state: JourneyState): void => {
      for (const key of ['roots', 'stage', 'marks', 'bondXp', 'goalDaysTotal', 'longestStretchDays', 'allTogetherAfDays', 'showUpDays', 'thisStretchDays'] as const) {
        expect(state[key]).toBeGreaterThanOrEqual(before[key]);
      }
      expect(state.chapters).toHaveLength(before.chapters.length);
      expect(Object.values(state.dayStatus).filter((status) => status === 'drank')).toHaveLength(1);
      expect(sim.keepsakeTitles()).toEqual(expect.arrayContaining(keepsakes));
    };
    sim.pause(null);
    check(sim.state());
    for (const days of [1, 10, 100, 390]) check(journeyRules.derive(sim.input({ now: new Sim(sim.now).advance({ days }).now })));
    sim.advance({ days: 50 }).resume();
    check(sim.state());
    // thisStretchDays stopped growing while paused, and grows again afterwards.
    expect(sim.state().thisStretchDays).toBe(before.thisStretchDays);
    expect(journeyRules.derive(sim.input({ now: new Sim(sim.now).advance({ days: 3 }).now })).thisStretchDays).toBe(before.thisStretchDays + 3);
  });
});

describe('log-derived risk (5.3, 5.7, 10.3)', () => {
  const risk = (sim: Sim): { heavyEpisode: boolean; loggedHeavyDaily: boolean } => journeyRules.logRisk(sim.input());

  it('R-TRI-8a: a heavy episode is 3 or more heavy days among the last 7 logged days: three logged heavy amounts', () => {
    const sim = new Sim('2027-03-06T07:00:00.000Z', { withoutRiskFlags: true }).onboard({ goal: 'tracking', lastDrink: 'unknown' });
    logDays(sim, [80, 'af', 79, 100]);
    expect(risk(sim)).toEqual({ heavyEpisode: false, loggedHeavyDaily: false });
    logDays(sim, [80]);
    expect(risk(sim)).toEqual({ heavyEpisode: true, loggedHeavyDaily: false });
    // "Before you stop again" in the lapse flow.
    expect(journeyRules.lapseContext(sim.input(), day('2027-03-10'))).toMatchObject({ kind: 'not_a_lapse', beforeYouStopAgain: true, withdrawalRiskFooter: false });
    // The window is the last 7 LOGGED days: unlogged days in between do not push a heavy day out.
    sim.advance({ days: 20 });
    expect(risk(sim).heavyEpisode).toBe(true);
    logDays(sim, ['af', 'af', 'af', 'af', 'af']);
    expect(risk(sim).heavyEpisode).toBe(false);
  });

  it('R-TRI-8a: three one-tap "I drank" days with no amount count too (unknown amounts are included on purpose)', () => {
    const sim = new Sim('2027-03-06T07:00:00.000Z').onboard({ goal: 'alcohol_free', lastDrink: 'unknown' });
    logDays(sim, ['drank', 'af', 'drank']);
    expect(risk(sim).heavyEpisode).toBe(false);
    logDays(sim, ['drank']);
    expect(risk(sim)).toEqual({ heavyEpisode: true, loggedHeavyDaily: false });
    expect(journeyRules.lapseContext(sim.input(), day('2027-03-09'))).toMatchObject({ kind: 'lapse', beforeYouStopAgain: true });
    // The heavy threshold is the effective config value (remote may only tighten it).
    const lighter = new Sim('2027-03-06T07:00:00.000Z', { withoutRiskFlags: true, triageConfig: { ...DRAFT_TRIAGE_CONFIG, heavyDailyGrams: 40 } }).onboard({ goal: 'tracking', lastDrink: 'unknown' });
    logDays(lighter, [40, 45, 50]);
    expect(risk(lighter).heavyEpisode).toBe(true);
  });

  it('R-TRI-LIVE: 5 or more heavy or unknown-amount drinking days among the last 7 logged days latch the flag, in any mode', () => {
    for (const goal of ['tracking', 'alcohol_free', 'getting_ready', PLAN] as const) {
      const sim = new Sim('2027-03-06T07:00:00.000Z').onboard({ goal, lastDrink: 'unknown' });
      logDays(sim, ['drank', 90, 'af', 'drank', 120]);
      expect(sim.events.some((event) => event.type === 'risk_flag_set')).toBe(false);
      expect(sim.state().risk.withdrawalRisk).toBe(false);
      logDays(sim, ['drank']);
      expect(sim.events.filter((event) => event.type === 'risk_flag_set')).toMatchObject([{ reason: 'logged_heavy_daily' }]);
      expect(sim.state().risk).toMatchObject({ withdrawalRisk: true, abstinenceAdvised: true });
      expect(risk(sim)).toEqual({ heavyEpisode: true, loggedHeavyDaily: true });
      // Latched once: more heavy days add no second event.
      logDays(sim, ['drank', 'drank']);
      expect(sim.events.filter((event) => event.type === 'risk_flag_set')).toHaveLength(1);
    }
  });

  it('R-TRI-13: withdrawalRisk(d) is read from flag events only: the latest safety check on or before d, or a risk_flag_set after it', () => {
    const sim = greenUser();
    sim.checkIn({ answer: null });
    logDays(sim, ['drank', 'drank']); // 6, 7 Mar: ordinary lapses (no parity)
    sim.append({ type: 'risk_flag_set', reason: 'logged_heavy_daily' }); // 8 Mar
    logDays(sim, ['drank', 'drank']); // 8, 9 Mar: parity days
    sim.at('2027-03-10T09:00:00.000Z').settle();
    // Nothing earned before the flag changed; from the flag day on every reported day is a goal day.
    expect(sim.grants('roots').filter((grant) => grant.reason === 'goal_day').map((grant) => grant.key)).toEqual(['2027-03-08:goal_day', '2027-03-09:goal_day']);
    expect(journeyRules.lapseContext(sim.input(), day('2027-03-07')).kind).toBe('lapse');
    expect(journeyRules.lapseContext(sim.input(), day('2027-03-09'))).toMatchObject({ kind: 'parity', withdrawalRiskFooter: true, beforeYouStopAgain: true });
    // A retake that keeps the flag (the condition still holds at write time) keeps it; a later one without it clears it.
    sim.safetyCheck(RED_OUTCOME);
    expect(sim.state().risk.withdrawalRisk).toBe(true);
    sim.at('2027-03-20T09:00:00.000Z').safetyCheck(GREEN_OUTCOME);
    expect(sim.state().risk.withdrawalRisk).toBe(false);
    // An older risk_flag_set does not outlive a later safety check.
    expect(sim.events.filter((event) => event.type === 'risk_flag_set')).toHaveLength(1);
    // The value of a day report never enters it: the same log with every answer flipped has the same flag on every day.
    const flipped = greenUser({ withoutRiskFlags: true });
    flipped.checkIn({ answer: null });
    logDays(flipped, ['af', 'af']);
    flipped.append({ type: 'risk_flag_set', reason: 'logged_heavy_daily' });
    logDays(flipped, ['af', 'af']);
    flipped.at('2027-03-10T09:00:00.000Z').settle();
    expect(flipped.state().risk.withdrawalRisk).toBe(true);
    expect(flipped.grants('roots').filter((grant) => grant.reason === 'goal_day').map((grant) => grant.key).slice(-2)).toEqual(['2027-03-08:goal_day', '2027-03-09:goal_day']);
  });

  it('5.3: the lapse flow\'s rule facts: tolerance note after a long chapter, the debrief at most once in 7 days, drinking now', () => {
    const sim = greenUser();
    sim.checkIn({ answer: null });
    logDays(sim, Array.from({ length: 30 }, () => 'af' as const)); // 6 Mar - 4 Apr
    sim.checkIn({ answer: { status: 'drank', grams: null, drinkingNow: true } }); // 5 Apr
    const today = sim.today;
    expect(journeyRules.lapseContext(sim.input(), today)).toEqual({
      kind: 'lapse', fullFlow: true, offerDebrief: true, drinkingNow: true, beforeYouStopAgain: false, toleranceNote: true, closedChapterDays: 30, withdrawalRiskFooter: false,
    });
    sim.append({ type: 'lapse_flow', forDay: today, step: 'opened' }, { type: 'lapse_flow', forDay: today, step: 'debrief_deferred' });
    // Reopening the flow for the same day is still the full flow, without a second debrief offer.
    expect(journeyRules.lapseContext(sim.input(), today)).toMatchObject({ fullFlow: true, offerDebrief: false });
    // A second drinking day inside 7 days: step 1 and any step-2 rule, then Home.
    sim.advance({ days: 1 }).checkIn({ answer: 'drank' });
    expect(journeyRules.lapseContext(sim.input(), sim.today)).toMatchObject({ kind: 'lapse', fullFlow: false, offerDebrief: false, toleranceNote: false, closedChapterDays: 0, drinkingNow: false });
    // After 7 days the full flow may run again.
    sim.advance({ days: 7 }).checkIn({ answer: 'drank' });
    expect(journeyRules.lapseContext(sim.input(), sim.today)).toMatchObject({ fullFlow: true, offerDebrief: true });
    // A day that was not a drinking day is not a lapse.
    expect(journeyRules.lapseContext(sim.input(), day('2027-03-10'))).toMatchObject({ kind: 'not_a_lapse', fullFlow: false, closedChapterDays: 0 });
  });

  it('3.4: the weekly postcard\'s numbers are deterministic: goal days, check-in days, SOS sessions, mood trend', () => {
    const sim = greenUser();
    sim.checkIn({ answer: null, mood: 'stormy' });
    const moods = ['cloudy', 'cloudy', 'okay', 'bright', 'glowing', 'glowing'] as const;
    moods.forEach((mood, index) => {
      sim.at(`${addDays(day('2027-03-07'), index)}T08:00:00.000Z`).checkIn({ about: 'yesterday', answer: 'af', mood });
    });
    sim.sos().sos();
    expect(journeyRules.weekSummary(sim.input())).toEqual({ goalDays: 6, checkIns: 7, sosUses: 2, moodTrend: 'up' });
    expect(journeyRules.weekSummary(sim.input())).toEqual(journeyRules.weekSummary(sim.input()));
    // A week later with nothing logged: the old week has rolled out.
    sim.advance({ days: 8 });
    expect(journeyRules.weekSummary(sim.input())).toEqual({ goalDays: 0, checkIns: 0, sosUses: 0, moodTrend: 'flat' });
    // A perfect week shows 7: goal days are counted over the seven COMPLETE days before today (a day is only a
    // goal day once it is over), check-ins over the seven days ending today.
    const perfect = new Sim('2027-03-01T20:00:00.000Z').onboard({ goal: 'tracking', lastDrink: 'unknown' }); // Mon 1 Mar
    for (let d = 1; d <= 14; d += 1) perfect.at(`2027-03-${String(d).padStart(2, '0')}T20:00:00.000Z`).checkIn({ answer: 'af' });
    // Sun 14 Mar 20:00, the reflection evening of the second week: Sun 7 - Sat 13 are complete goal days.
    expect(journeyRules.weekSummary(perfect.input())).toMatchObject({ goalDays: 7, checkIns: 7 });
    expect(journeyRules.weekSummary(perfect.at('2027-03-15T08:00:00.000Z').input())).toMatchObject({ goalDays: 7, checkIns: 6 });
    // In the very first week there are only as many complete days as the journey has had.
    expect(journeyRules.weekSummary(perfect.input({ events: perfect.events.filter((event) => event.day <= '2027-03-07'), now: '2027-03-07T20:00:00.000Z' as IsoInstant }))).toMatchObject({ goalDays: 6, checkIns: 7 });
    // An alcohol-free user who confirms each morning: seven confirmed days, seven goal days.
    const steady = new Sim('2027-03-01T20:00:00.000Z').onboard({ lastDrink: 'unknown' });
    steady.checkIn({ answer: null });
    logDays(steady, Array.from({ length: 9 }, () => 'af' as const)); // 1-9 Mar confirmed; now 10 Mar 08:00
    expect(journeyRules.weekSummary(steady.input())).toMatchObject({ goalDays: 7 });
    expect(journeyRules.weekSummary(steady.input()).goalDays).toBeLessThanOrEqual(7);
    const down = greenUser();
    (['glowing', 'bright', 'cloudy', 'stormy'] as const).forEach((mood, index) => down.at(`${addDays(day('2027-03-06'), index)}T21:00:00.000Z`).checkIn({ answer: null, mood }));
    expect(journeyRules.weekSummary(down.input()).moodTrend).toBe('down');
    const mixed = greenUser();
    (['stormy', 'glowing', 'glowing', 'stormy'] as const).forEach((mood, index) => mixed.at(`${addDays(day('2027-03-06'), index)}T21:00:00.000Z`).checkIn({ answer: null, mood }));
    expect(journeyRules.weekSummary(mixed.input()).moodTrend).toBe('mixed');
  });
});
