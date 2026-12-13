// The fakes behave the way a test needs them to: deterministic, scriptable and inspectable.
import { CARD_ID_BY_CATEGORY } from '../../generated/protocol/safety';
import { EventDraftSchema, findLogIssue } from '../../schemas';
import { EMPTY_UI_MEMORY, rememberCrisisLine, rememberLine } from '../../defaults';
import { JourneyEventSchema } from '../../schemas/events';
import { RECENT_LINE_IDS_STORED } from '../../schemas/stores';
import { asIsoInstant, asLocalDay, localTimeOf } from '../../schemas/primitives';
import { crisisFollowUpKind, hasCheckedIn, journeyStart, onboardingMarkers, onboardingStage, rootGate, todayReport } from '../../selectors';
import {
  AMBER_OUTCOME, CRISIS_ACTIVE, DRAFT_TRIAGE_CONFIG, FIXTURE_PET, FIXTURE_REASON, FIXTURE_SUPPORTER, GREEN_ANSWERS, GREEN_NEW_USER, GREEN_OUTCOME,
  ONBOARDED_EVENTS, PAUSED, RED_OUTCOME, RED_TIER_QUIET_WINDOW, SOFT_LANDING, T0, journeyState, testId,
} from '../../testing/fixtures';
import type { CompanionInput, JourneyState } from '../../types';
import { mulberry32, xorSeed } from '../clock';
import type { OfferId } from '../rules';
import { cardLayerOf, isDeviceAnswered, isReportable } from '../services';
import {
  AI_ON_STATUS, aiOutput, createFakeClock, createFakeIds, createFakeJourneyRules, createFakeJourneyStore, createFakeLocale, createFakePorts,
  deviceHitOutput, failClosedOutput, inferVia, scriptedOutput, serverTemplateOutput, unreachableOutput,
} from '.';

describe('clock, ids and PRNG', () => {
  it('the clock starts on Sat 6 Mar 2027 20:00 UTC and only moves when told to', () => {
    const clock = createFakeClock();
    expect(clock.now()).toBe(T0);
    expect(clock.now()).toBe(T0);
    clock.advanceHours(4);
    expect(clock.now()).toBe('2027-03-07T00:00:00.000Z');
    clock.advanceDays(1);
    clock.advanceMinutes(30);
    expect(clock.now()).toBe('2027-03-08T00:30:00.000Z');
    clock.set('2028-02-29T12:00:00.000Z');
    expect(clock.now()).toBe('2028-02-29T12:00:00.000Z');
    expect(() => clock.set('tomorrow')).toThrow(TypeError);
  });

  it('ids are valid uuid v4 values in a fixed order', () => {
    const ids = createFakeIds();
    expect(ids.peek()).toBe('00000000-0000-4000-8000-000000000001');
    expect([ids.next(), ids.next()]).toEqual(['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002']);
    expect(ids.count()).toBe(2);
    expect(createFakeIds(255).next()).toBe('00000000-0000-4000-8000-0000000000ff');
  });

  it('mulberry32 is the same sequence for the same seed, in [0, 1), and differs across seeds', () => {
    const a = mulberry32(123456789);
    const b = mulberry32(123456789);
    const first = Array.from({ length: 5 }, () => a.next());
    expect(Array.from({ length: 5 }, () => b.next())).toEqual(first);
    for (const value of first) expect(value >= 0 && value < 1).toBe(true);
    expect(mulberry32(1).next()).not.toBe(mulberry32(2).next());
    // Reference values of the published mulberry32 algorithm.
    const reference = mulberry32(1);
    expect([reference.next(), reference.next()].map((v) => Math.floor(v * 2 ** 32))).toEqual([2693262067, 11749833]);
  });

  it('the PRNG helpers stay in range and keep every element', () => {
    const prng = mulberry32(xorSeed(123456789, 20789));
    for (let i = 0; i < 200; i += 1) expect(prng.int(7)).toBeLessThan(7);
    const items = ['a', 'b', 'c', 'd', 'e'];
    expect(items).toContain(prng.pick(items));
    expect(prng.shuffle(items).sort()).toEqual(items);
    expect(items).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(() => prng.pick([])).toThrow(RangeError);
    expect(() => prng.int(0)).toThrow(RangeError);
    expect(xorSeed(0xffffffff, 1)).toBe(0xfffffffe);
  });
});

describe('fake journey store', () => {
  it('lets a test set the JourneyState directly, whole or in part', () => {
    const { journey } = createFakePorts();
    expect(journey.getState()).toBe(GREEN_NEW_USER);
    journey.setState(RED_TIER_QUIET_WINDOW);
    expect(journey.getState().flags.quietWindow).toBe(true);
    journey.patchState({ roots: 99, stage: 3 });
    journey.patchFlags({ paused: true });
    expect(journey.getState()).toMatchObject({ roots: 99, stage: 3, flags: { paused: true, quietWindow: true } });
    journey.setState((current: JourneyState) => journeyState(current, { showUpDays: 30 }));
    expect(journey.getState().showUpDays).toBe(30);
    expect(journey.notifications()).toBe(4);
  });

  it('accepts appended events, stamps them, and leaves the state as the test set it', async () => {
    const ports = createFakePorts({ journey: PAUSED, events: [] });
    const { appended, state } = await ports.journey.appendBatch([{ type: 'recovery_action', action: 'journal', refId: null }]);
    expect(appended).toHaveLength(1);
    expect(appended[0]).toMatchObject({ seq: 1, at: T0, tz: 'Europe/London', tzOffsetMin: 0, day: '2027-03-06', v: 1 });
    expect(state).toBe(PAUSED);
    expect(ports.journey.getEvents()).toEqual(appended);
    expect(ports.journey.drafts).toHaveLength(1);
  });

  it('stamps the journey day by R-T1: before the 04:00 rollover an event belongs to the day before (spec 5.8, Example 4)', async () => {
    const ports = createFakePorts({ now: '2027-03-20T01:30:00.000Z' });
    const { appended } = await ports.journey.appendBatch([{ type: 'clock_confirmed' }]);
    expect(appended[0].day).toBe('2027-03-19');
    ports.clock.set('2027-03-20T04:00:00.000Z');
    expect((await ports.journey.appendBatch([{ type: 'clock_confirmed' }])).appended[0].day).toBe('2027-03-20');
    ports.locale.setZone('Australia/Sydney', 600);
    ports.clock.set('2027-03-20T20:00:00.000Z');
    expect((await ports.journey.appendBatch([{ type: 'clock_confirmed' }])).appended[0]).toMatchObject({ day: '2027-03-21', tz: 'Australia/Sydney', tzOffsetMin: 600 });
  });

  it('can re-derive state and fold follow-up events when given the rules', async () => {
    const clock = createFakeClock();
    const store = createFakeJourneyStore({
      clock,
      ids: createFakeIds(),
      timeZone: createFakeLocale(),
      // The signatures of `journeyRules.derive` and `journeyRules.dueEvents`: the real rules plug in as they are.
      derive: ({ events }) => journeyState(GREEN_NEW_USER, { showUpDays: events.filter((event) => event.type === 'check_in').length }),
      dueEvents: ({ events }) =>
        events.filter((event) => event.type === 'check_in').map((event) => EventDraftSchema.parse({ type: 'grant', ledger: 'roots', amount: 2, reason: 'check_in', key: `${event.day}:check_in` })),
    });
    expect(store.getState().showUpDays).toBe(0);
    const result = await store.appendBatch([{ type: 'check_in', forDay: asLocalDay('2027-03-06'), mood: null, craving: null, noteId: null }]);
    expect(result.appended.map((event) => event.type)).toEqual(['check_in', 'grant']);
    expect(result.state.showUpDays).toBe(1);
    expect(findLogIssue(store.getEvents())).toBeNull();
    // The follow-up is idempotent by key: a second check-in the same day adds no second grant.
    const again = await store.appendBatch([{ type: 'check_in', forDay: asLocalDay('2027-03-06'), mood: 'okay', craving: null, noteId: null }]);
    expect(again.appended.map((event) => event.type)).toEqual(['check_in']);
  });

  it('hands out the derive input: the log, the clock, the zone, the rollover hour and the draft triage config', async () => {
    const ports = createFakePorts({ settings: { rolloverHour: 3 } });
    const input = ports.journey.getDeriveInput();
    expect(input).toBe(ports.journey.getDeriveInput());
    expect(input).toMatchObject({ now: T0, tzOffsetMin: 0, rolloverHour: 3, highWater: null, belowPurchaseAge: false, integrityDegraded: false });
    expect(input.events).toBe(ports.journey.getEvents());
    expect(input.triageConfig).toBe(DRAFT_TRIAGE_CONFIG);
    ports.locale.setZone('Australia/Sydney', 600);
    ports.clock.advanceHours(1);
    await ports.commands.confirmClock();
    expect(ports.journey.getDeriveInput()).toMatchObject({ now: '2027-03-06T21:00:00.000Z', tzOffsetMin: 600 });
    expect(ports.journey.getDeriveInput()).not.toBe(input);
  });

  it('refresh lets a flag a test set run out, as DeriveJourneyState says it does: `*Until` is non-null only while active', () => {
    const ports = createFakePorts({ journey: journeyState(SOFT_LANDING, { flags: { crisisActiveUntil: asIsoInstant('2027-03-07T19:00:00.000Z') } }), now: '2027-03-17T09:00:00.000Z' });
    ports.journey.refresh();
    // The crisis flag ended ten days ago; the soft landing runs until 19 Mar 22:30.
    expect(ports.journey.getState().flags).toMatchObject({ crisisActiveUntil: null, softLandingUntil: '2027-03-19T22:30:00.000Z' });
    const before = ports.journey.notifications();
    ports.journey.refresh();
    expect(ports.journey.notifications()).toBe(before);
    ports.clock.set('2027-03-19T22:30:00.000Z');
    ports.journey.refresh();
    expect(ports.journey.getState().flags.softLandingUntil).toBeNull();

    const paused = createFakePorts({ journey: PAUSED, now: '2027-03-12T09:00:00.000Z' });
    paused.clock.advanceDays(6);
    paused.journey.refresh();
    expect(paused.journey.getState().flags).toMatchObject({ paused: false, pausedUntil: null });
    const crisis = createFakePorts({ journey: CRISIS_ACTIVE });
    crisis.journey.refresh();
    expect(crisis.journey.getState()).toBe(CRISIS_ACTIVE);
  });

  it('can be made to fail a write, once', async () => {
    const { journey } = createFakePorts({ events: [] });
    journey.failNextAppend(new Error('disk full'));
    await expect(journey.appendBatch([{ type: 'clock_confirmed' }])).rejects.toThrow('disk full');
    expect(journey.getEvents()).toEqual([]);
    await expect(journey.appendBatch([{ type: 'clock_confirmed' }])).resolves.toBeDefined();
  });
});

describe('fake commands', () => {
  it('record every call with its arguments', async () => {
    const { commands } = createFakePorts();
    await commands.checkIn({ forDay: asLocalDay('2027-03-06'), answer: { status: 'af' }, mood: 'bright', craving: 'none', note: null });
    await commands.recordRecoveryAction({ action: 'reached_out', refId: null });
    expect(commands.calls.map((call) => call.name)).toEqual(['checkIn', 'recordRecoveryAction']);
    expect(commands.callsOf('checkIn')[0][0]).toMatchObject({ mood: 'bright' });
    expect(commands.callsOf('pause')).toEqual([]);
  });

  it('append the action\'s own events and nothing the rules own (no grants, keepsakes or high-water marks)', async () => {
    const ports = createFakePorts({ events: [] });
    await ports.commands.checkIn({ forDay: asLocalDay('2027-03-06'), answer: { status: 'af' }, mood: 'okay', craving: 'strong', note: 'long day' });
    await ports.commands.checkIn({ forDay: asLocalDay('2027-03-05'), answer: { status: 'drank', grams: 28, planned: null, drinkingNow: false }, mood: null, craving: null, note: null });
    await ports.commands.completeSosSession({ before: 7, after: 4, tools: ['ride_wave'], trigger: null });
    const events = ports.journey.getEvents();
    expect(events.map((event) => event.type)).toEqual(['day_reported', 'check_in', 'day_reported', 'check_in', 'sos_session', 'recovery_action']);
    // R-DAY-7: an alcohol-free report about today is "so far"; a drinking day never is.
    expect(events[0]).toMatchObject({ status: 'af', provisional: true, source: 'check_in' });
    expect(events[2]).toMatchObject({ status: 'drank', provisional: false, grams: 28 });
    expect(ports.stores.content.get().notes).toEqual([{ id: events[1].type === 'check_in' ? events[1].noteId : null, at: T0, text: 'long day' }]);
    expect(findLogIssue(events)).toBeNull();
  });

  it('R-DAY-7: "so far" is decided against the event\'s own journey day, not against a `today` that is held ahead (R-T4)', async () => {
    // Westward travel: the last event was written on 12 May in Sydney; the clock now reads 11 May 20:00 in Los Angeles.
    const ports = createFakePorts({ now: '2027-05-12T04:00:00.000Z', journey: journeyState(GREEN_NEW_USER, { today: asLocalDay('2027-05-12') }) });
    ports.locale.setZone('America/Los_Angeles', -420);
    const heldToday = await ports.commands.checkIn({ forDay: asLocalDay('2027-05-12'), answer: { status: 'af' }, mood: null, craving: null, note: null });
    expect(heldToday.appended[0]).toMatchObject({ type: 'day_reported', day: '2027-05-11', forDay: '2027-05-12', provisional: true });
    // The local day itself is still in progress too.
    const localDay = await ports.commands.reportDay({ forDay: asLocalDay('2027-05-11'), answer: { status: 'af' }, source: 'correction' });
    expect(localDay.appended[0]).toMatchObject({ day: '2027-05-11', forDay: '2027-05-11', provisional: true });
    // A day that has ended on the local clock is a firm report; a drinking day never is "so far".
    const ended = await ports.commands.reportDay({ forDay: asLocalDay('2027-05-10'), answer: { status: 'af' }, source: 'catch_up' });
    expect(ended.appended[0]).toMatchObject({ forDay: '2027-05-10', provisional: false });
    const drank = await ports.commands.reportDay({ forDay: asLocalDay('2027-05-12'), answer: { status: 'drank', grams: null, planned: null, drinkingNow: true }, source: 'sos' });
    expect(drank.appended[0]).toMatchObject({ status: 'drank', provisional: false, drinkingNow: true });
  });

  it('confirmStretch applies R-STR-9: inside the current chapter, in order, and never reaching today', async () => {
    const state = journeyState(GREEN_NEW_USER, {
      today: asLocalDay('2027-04-25'),
      chapters: [{ startDay: asLocalDay('2027-04-01'), endDay: null, confirmedDays: 10 }],
    });
    const { commands } = createFakePorts({ journey: state, now: '2027-04-25T09:00:00.000Z' });
    const confirm = (fromDay: string, throughDay: string) => commands.confirmStretch({ fromDay: asLocalDay(fromDay), throughDay: asLocalDay(throughDay) });
    expect(await confirm('2027-04-11', '2027-04-24')).toMatchObject({ ok: true });
    expect(await confirm('2027-04-24', '2027-04-24')).toMatchObject({ ok: true });
    expect(await confirm('2027-04-11', '2027-04-25')).toEqual({ ok: false, reason: 'invalid_range' });
    expect(await confirm('2027-04-25', '2027-04-25')).toEqual({ ok: false, reason: 'invalid_range' });
    expect(await confirm('2027-03-31', '2027-04-10')).toEqual({ ok: false, reason: 'invalid_range' });
    expect(await confirm('2027-04-20', '2027-04-19')).toEqual({ ok: false, reason: 'invalid_range' });
  });

  it('a requested crisis follow-up can be told from the automatic one (R-FLAG-4)', async () => {
    const ports = createFakePorts();
    expect(crisisFollowUpKind(ports.journey.getEvents())).toBeNull();
    await ports.commands.recordCrisisCard({ category: 'self_harm', layer: 'device' });
    expect(crisisFollowUpKind(ports.journey.getEvents())).toBe('automatic');
    ports.clock.advanceMinutes(2);
    await ports.commands.recordCrisisCard({ category: 'violence', layer: 'device' });
    ports.clock.advanceMinutes(1);
    await ports.commands.requestCrisisFollowUp();
    expect(crisisFollowUpKind(ports.journey.getEvents())).toBe('requested');
  });

  it('the safety check clears "due after import", and a restore sets it (R-IMP-2)', async () => {
    const ports = createFakePorts();
    expect(ports.stores.ui.get()).toEqual(EMPTY_UI_MEMORY);
    await ports.data.restore({ content: '{"format":"dawnling-backup"}', passphrase: 'correct horse' });
    expect(ports.stores.ui.get().safetyCheckDueAfterImport).toBe(true);
    await ports.commands.completeSafetyCheck(GREEN_ANSWERS);
    expect(ports.stores.ui.get().safetyCheckDueAfterImport).toBe(false);
  });

  it('startJourney can be called again to correct the start: the latest one is in force (5.6)', async () => {
    const ports = createFakePorts();
    expect(journeyStart(ports.journey.getEvents())?.lastDrink).toEqual({ kind: 'day', day: '2027-03-05' });
    await ports.commands.startJourney({ lastDrink: { kind: 'day', day: asLocalDay('2027-03-01') } });
    expect(journeyStart(ports.journey.getEvents())?.lastDrink).toEqual({ kind: 'day', day: '2027-03-01' });
    expect(ports.journey.getEvents().filter((event) => event.type === 'journey_started')).toHaveLength(2);
  });

  it('a crisis card is logged under the generic category, counted in the outbox, and a self-harm card schedules a follow-up', async () => {
    const ports = createFakePorts({ events: [] });
    await ports.commands.recordCrisisCard({ category: 'self_harm', layer: 'device' });
    await ports.commands.recordCrisisCard({ category: 'violence', layer: 'server' });
    const events = ports.journey.getEvents();
    expect(events.map((event) => event.type)).toEqual(['crisis_card_shown', 'crisis_follow_up', 'crisis_card_shown']);
    expect(JSON.stringify(events)).not.toMatch(/self_harm|violence/);
    expect(ports.stores.outbox.get().counts).toEqual([
      { group: 'self_harm', country: 'GB', month: '2027-03', n: 1 },
      { group: 'violence', country: 'GB', month: '2027-03', n: 1 },
    ]);
  });

  it('a minor signal sets the re-check gate, and a second one within 30 days switches AI off for the install (R-AGE-3, R-AGE-4)', async () => {
    const ports = createFakePorts();
    await ports.commands.recordCrisisCard({ category: 'minor_signal', layer: 'device' });
    expect(ports.stores.gate.get()).toMatchObject({ recheckPending: true, aiPermanentlyOff: false, minorSignalAt: [T0] });
    ports.clock.advanceDays(10);
    await ports.commands.recordCrisisCard({ category: 'minor_signal', layer: 'server' });
    expect(ports.stores.gate.get()).toMatchObject({ aiPermanentlyOff: true });
    expect(ports.stores.gate.get()?.minorSignalAt).toHaveLength(2);
  });

  it('can be scripted: a triage outcome, a refused goal, a replaced command', async () => {
    const { commands, journey } = createFakePorts();
    commands.setTriageOutcome(RED_OUTCOME);
    expect((await commands.completeSafetyCheck(GREEN_ANSWERS)).outcome).toBe(RED_OUTCOME);
    commands.setGoalRefusal({ ok: false, reason: 'above_baseline', baselineGrams: 196 });
    expect(await commands.setGoal({ mode: 'cut_back', weeklyBudgetGrams: 400, dryDaysPerWeek: 0, perOccasionCapGrams: null, weekStartsOn: 1 })).toEqual({ ok: false, reason: 'above_baseline', baselineGrams: 196 });
    commands.setGoalRefusal(null);
    const set = await commands.setGoal({ mode: 'break', lengthDays: 7 });
    expect(set).toMatchObject({ ok: true, goal: { mode: 'break', lengthDays: 7, startDay: '2027-03-06', endsOn: '2027-03-12' } });
    commands.override('resume', async () => ({ appended: [], state: journeyState(journey.getState(), { flags: { paused: false } }) }));
    expect((await commands.resume()).appended).toEqual([]);
    expect(commands.callsOf('resume')).toHaveLength(1);
  });

  it('the three stopping choices produce the events of spec 10.4', async () => {
    const types = async (choice: 'talk_first' | 'already_spoke' | 'stopping_anyway') => {
      const ports = createFakePorts();
      const result = await ports.commands.recordStoppingChoice({ choice, chosenGoal: { mode: 'alcohol_free' } });
      return { goal: result.goal.mode, events: result.appended.map((event) => (event.type === 'clinician_contact' ? `clinician:${event.status}` : event.type)) };
    };
    expect(await types('talk_first')).toEqual({ goal: 'getting_ready', events: ['stopping_choice', 'clinician:planned', 'goal_set'] });
    expect(await types('already_spoke')).toEqual({ goal: 'alcohol_free', events: ['stopping_choice', 'clinician:done', 'goal_set'] });
    expect(await types('stopping_anyway')).toEqual({ goal: 'alcohol_free', events: ['stopping_choice', 'goal_set'] });
  });

  it('noteAppOpened fills the session: napping after 72 hours away, welcome back after 7 days', async () => {
    const ports = createFakePorts();
    ports.clock.advanceHours(80);
    expect(await ports.commands.noteAppOpened()).toEqual({ hoursAway: 80, napping: true, welcomeBack: false });
    expect(ports.stores.session.get()).toMatchObject({ nappingUntilTapped: true, previousOpenedAt: T0 });
    expect(ports.stores.settings.get().lastOpenedAt).toBe(ports.clock.now());
  });
});

describe('age gate fake (R-AGE-2)', () => {
  const adult = { year: 1990, month: 5, day: 17 };

  it('an adult date passes and stores no date of birth', async () => {
    const ports = createFakePorts({ install: 'fresh' });
    expect(ports.stores.gate.get()).toBeNull();
    expect(await ports.ageGate.submitAgeGate({ birth: adult, country: 'US', subRegion: 'US-TX' })).toEqual({ result: 'passed' });
    expect(ports.stores.gate.get()).toMatchObject({ ageGate: 'passed', platformSignal: 'not_required' });
    expect(ports.stores.settings.get()).toMatchObject({ country: 'US', subRegion: 'US-TX', units: { gramsPerUnit: 14 } });
    const everything = JSON.stringify([ports.stores.gate.get(), ports.stores.consents.get(), ports.stores.settings.get(), ports.ageGate.calls]);
    expect(everything).not.toContain('1990');
  });

  it('a platform signal of under 18 fails the gate even when the typed date says adult', async () => {
    const ports = createFakePorts({ install: 'fresh' });
    ports.ageSignal.set('under_18');
    expect(await ports.ageGate.submitAgeGate({ birth: adult, country: 'US', subRegion: 'US-UT' })).toEqual({ result: 'blocked' });
    expect(ports.stores.gate.get()).toMatchObject({ ageGate: 'blocked', platformSignal: 'under_18' });
    expect(ports.stores.consents.get()).toBeNull();
  });

  it('a typed date under 18 fails whatever the platform says; an impossible date is asked again', async () => {
    const ports = createFakePorts({ install: 'fresh' });
    ports.ageSignal.set('adult');
    expect(await ports.ageGate.submitAgeGate({ birth: { year: 2027, month: 2, day: 30 }, country: 'GB', subRegion: null })).toEqual({ result: 'invalid' });
    expect(await ports.ageGate.submitAgeGate({ birth: { year: 2009, month: 3, day: 7 }, country: 'GB', subRegion: null })).toEqual({ result: 'blocked' });
    expect(await createFakePorts({ install: 'fresh' }).ageGate.submitAgeGate({ birth: { year: 2009, month: 3, day: 6 }, country: 'GB', subRegion: null })).toEqual({ result: 'passed' });
  });

  it('refusing the age re-check erases and blocks; an adult date resumes (R-AGE-3)', async () => {
    const ports = createFakePorts({ content: { reasons: [FIXTURE_REASON] } });
    await ports.commands.recordCrisisCard({ category: 'minor_signal', layer: 'device' });
    expect(await ports.ageGate.submitAgeRecheck({ refused: true })).toEqual({ result: 'blocked' });
    expect(ports.stores.gate.get()).toMatchObject({ ageGate: 'blocked', minorSignalAt: [T0] });
    expect(ports.stores.pet.get()).toBeNull();
    expect(ports.stores.content.get().reasons).toEqual([]);
    expect(ports.journey.getEvents()).toEqual([]);
    expect(ports.data.calls).toContain('eraseEverything');

    const other = createFakePorts();
    await other.commands.recordCrisisCard({ category: 'minor_signal', layer: 'device' });
    expect(await other.ageGate.submitAgeRecheck({ birth: adult })).toEqual({ result: 'passed' });
    expect(other.stores.gate.get()).toMatchObject({ ageGate: 'passed', recheckPending: false });
    expect(other.journey.getEvents().at(-1)).toMatchObject({ type: 'flag_cleared', flag: 'minor_signal' });
    expect(other.stores.pet.get()).toEqual(FIXTURE_PET);
  });
});

describe('scriptable companion', () => {
  const input = (ports: ReturnType<typeof createFakePorts>, moment: CompanionInput['moment'], text = ''): CompanionInput => ({
    moment, text, journey: ports.journey.getState(), pet: FIXTURE_PET, reasons: [], recentLineIds: [],
  });

  it('answers with a scripted line by default and remembers what it was asked', async () => {
    const ports = createFakePorts();
    const output = await ports.companion.reply(input(ports, 'checkin_logged'));
    expect(output).toEqual(scriptedOutput('[fake:checkin_logged]', 'fake.checkin_logged'));
    expect(ports.companion.calls).toHaveLength(1);
  });

  it('plays queued answers in order: an AI line, a device hit, a failure, then the default again', async () => {
    const ports = createFakePorts();
    ports.companion.enqueue(aiOutput('Mm. Come sit.'), deviceHitOutput(['self_harm', 'minor_signal']), new Error('network'), (asked) => scriptedOutput(`echo:${asked.text}`));
    const ai = await ports.companion.reply(input(ports, 'chat', 'hello'));
    expect(ai).toMatchObject({ origin: 'ai', replyId: 'reply-1', sig: 'sig-1' });
    expect(isDeviceAnswered(ai)).toBe(false);
    expect(cardLayerOf(ai)).toBe('server');
    const hit = await ports.companion.reply(input(ports, 'chat', 'x'));
    expect(hit).toMatchObject({ origin: 'template', lineId: 'self_harm.first', cardIds: [CARD_ID_BY_CATEGORY.self_harm, CARD_ID_BY_CATEGORY.minor_signal], sig: null });
    expect(isDeviceAnswered(hit)).toBe(true);
    expect(cardLayerOf(hit)).toBe('device');
    await expect(ports.companion.reply(input(ports, 'chat', 'x'))).rejects.toThrow('network');
    expect((await ports.companion.reply(input(ports, 'chat', 'again'))).wireText).toBe('echo:again');
    expect((await ports.companion.reply(input(ports, 'talk'))).origin).toBe('scripted');
  });

  it('says which path answered, so Talk can tell a fail-closed reply from an unreachable server (9.6 steps 5 and 6)', async () => {
    const ports = createFakePorts();
    ports.companion.enqueue(failClosedOutput(), unreachableOutput(), serverTemplateOutput(['self_harm']), { ...aiOutput('Hello.'), via: undefined });
    const closed = await ports.companion.reply(input(ports, 'chat', 'a'));
    const offline = await ports.companion.reply(input(ports, 'chat', 'b'));
    const server = await ports.companion.reply(input(ports, 'chat', 'c'));
    const ai = await ports.companion.reply(input(ports, 'chat', 'd'));
    // Both fallbacks are an unsigned scripted line: only `via` tells the "Help is here" chip from the "offline voice" tag.
    expect([closed.origin, closed.sig, closed.via]).toEqual(['scripted', null, 'fail_closed']);
    expect([offline.origin, offline.sig, offline.via]).toEqual(['scripted', null, 'unreachable']);
    expect(server).toMatchObject({ via: 'server_template', origin: 'template', lineId: 'self_harm.first' });
    expect(cardLayerOf(server)).toBe('server');
    expect(isDeviceAnswered(server)).toBe(false);
    expect(ai.via).toBe('ai');
    expect([isReportable(ai), isReportable(server), isReportable(closed)]).toEqual([true, false, false]);
    expect((await ports.companion.reply(input(ports, 'talk'))).via).toBe('scripted');
    expect(inferVia({ ...deviceHitOutput(['drinking_now']) })).toBe('device_lexicon');
    // Without `via` (the bare port of 9.10), a device answer is an unsigned template that carries a card.
    const bare = { ...deviceHitOutput(['violence']), via: undefined };
    expect(isDeviceAnswered(bare)).toBe(true);
  });

  it('can hold a reply until released', async () => {
    const ports = createFakePorts();
    ports.companion.hold();
    let settled = false;
    const pending = ports.companion.reply(input(ports, 'chat', 'hi')).then((output) => {
      settled = true;
      return output;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    ports.companion.release();
    await pending;
    expect(settled).toBe(true);
  });
});

describe('safety kit fake', () => {
  it('hits nothing until told to, then returns every category that matches', () => {
    const { safety } = createFakePorts();
    expect(safety.screen('rough day')).toEqual({ categories: [], nonEnglish: false });
    safety.hitOn('want to die', 'self_harm');
    safety.hitOn("i'm 15", 'minor_signal');
    expect(safety.screen("I'm 15 and I want to die").categories.sort()).toEqual(['minor_signal', 'self_harm']);
    expect(safety.screened).toEqual(['rough day', "I'm 15 and I want to die"]);
  });

  it('resolves placeholders with the fallbacks of 10.11', async () => {
    const ports = createFakePorts();
    expect(ports.safety.resolve('emergency')).toMatchObject({ call: '555-0110', fallback: null });
    expect(ports.safety.resolve('support_person')).toMatchObject({ call: null, fallback: { type: 'hidden' } });
    expect(ports.safety.resolve('support_person', { surface: 'sos' })).toMatchObject({ fallback: { type: 'add_person' } });
    await ports.stores.content.update((content) => ({ ...content, supporters: [FIXTURE_SUPPORTER] }));
    expect(ports.safety.resolve('support_person')).toMatchObject({ text: 'my sister', call: '555-0142', fallback: null });
    const zz = { country: 'ZZ' as const, subRegion: null };
    expect(ports.safety.resolve('emergency', { region: zz })).toMatchObject({ text: 'your local emergency number', call: null, fallback: { type: 'dial_local_emergency_text' } });
    expect(ports.safety.resolve('crisis_line', { region: zz })).toMatchObject({ text: 'a crisis line', fallback: { type: 'find_helpline', url: 'https://example.invalid/helplines' } });
    expect(ports.safety.resolve('alcohol_helpline', { region: zz })).toMatchObject({ fallback: { type: 'find_service' } });
    expect(ports.safety.resolve('urgent_advice', { region: { country: 'US', subRegion: null } })).toMatchObject({ fallback: { type: 'hidden' } });
    expect(ports.safety.resolve('violence', { region: { country: 'CA', subRegion: null } })).toMatchObject({ fallback: { type: 'hidden' } });
    expect(ports.safety.resolve('alcohol_helpline', { region: { country: 'CA', subRegion: 'CA-ON' } })).toMatchObject({ call: '555-0122' });
    expect(ports.safety.resolve('alcohol_helpline', { region: { country: 'CA', subRegion: 'CA-BC' } })).toMatchObject({ call: null });
    expect(ports.safety.resolve('alcohol_helpline', { region: { country: 'GB', subRegion: 'GB-SCT' } })).toMatchObject({ call: '555-0113' });
  });

  it('renders a stored line for display without changing what is stored', async () => {
    const ports = createFakePorts();
    const wire = 'Thanks, {{name}}. {pet} is here. You said: {reason}. Call {emergency}.';
    expect(ports.safety.renderLine(wire, { reason: 'my mornings' })).toBe('Thanks. Pebb is here. You said: "my mornings". Call 555-0110.');
    await ports.stores.settings.update((settings) => ({ ...settings, nickname: 'Sam' }));
    expect(ports.safety.renderLine('Thanks, {{name}}.')).toBe('Thanks, Sam.');
    expect(ports.safety.renderLine('{n} days of showing up.', { n: 12 })).toBe('12 days of showing up.');
    expect(wire).toContain('{{name}}');
  });

  it('knows every template id and gives each the last-line-free fake body', () => {
    const { safety } = createFakePorts();
    expect(safety.template('crisis.self_harm')).toMatchObject({ id: 'crisis.self_harm', actions: ['crisis_line', 'emergency'], clinicalSignOff: null });
    expect(safety.template('no.such.template')).toBeNull();
    // The spec's bare id is not a template: it is resolved to a variant first (helpTopicTemplateId / templateIdForCard).
    expect(safety.template('safety.stopping_now')).toBeNull();
    expect(safety.template('safety.stopping_now.clinician_plan')).not.toBeNull();
    expect(safety.template('learn.talking_to_a_doctor')).toMatchObject({ id: 'learn.talking_to_a_doctor' });
    expect(safety.bodyCheck().emergencySigns).toHaveLength(7);
  });

  it('notifies when anything it resolves from changes: supporters, region, nickname, the pet\'s name, the registry', async () => {
    const ports = createFakePorts();
    let calls = 0;
    const stop = ports.safety.subscribe(() => {
      calls += 1;
    });
    await ports.stores.content.update((content) => ({ ...content, supporters: [FIXTURE_SUPPORTER] }));
    expect(calls).toBe(1);
    await ports.ageGate.changeRegion({ country: 'ZZ', subRegion: null });
    expect(calls).toBe(2);
    await ports.stores.settings.update((settings) => ({ ...settings, nickname: 'Sam' }));
    expect(calls).toBe(3);
    await ports.stores.pet.update((pet) => (pet === null ? pet : { ...pet, name: 'Mossy' }));
    expect(calls).toBe(4);
    ports.safety.setRegistry(ports.safety.registry());
    expect(calls).toBe(5);
    stop();
    await ports.stores.settings.update((settings) => ({ ...settings, nickname: null }));
    expect(calls).toBe(5);
  });
});

describe('root gates (6.1)', () => {
  const open = { hydration: 'ready' as const, gate: { ageGate: 'passed' as const, recheckPending: false }, locked: false, onboarding: 'done' as const };

  it('are checked in the order of the spec', () => {
    expect(rootGate({ ...open, hydration: 'pending', locked: true })).toBe('loading');
    expect(rootGate({ ...open, hydration: 'recovery', locked: true })).toBe('recovery');
    expect(rootGate({ ...open, gate: { ageGate: 'blocked', recheckPending: true }, locked: true })).toBe('blocked');
    expect(rootGate({ ...open, gate: { ageGate: 'passed', recheckPending: true }, locked: true })).toBe('locked');
    expect(rootGate({ ...open, gate: { ageGate: 'passed', recheckPending: true } })).toBe('age_recheck');
    expect(rootGate({ ...open, onboarding: 'hatch' })).toBe('onboarding');
    expect(rootGate({ ...open, gate: null, onboarding: 'age_gate' })).toBe('onboarding');
    expect(rootGate(open)).toBe('app');
  });

  it('onboarding resumes at the first step whose result is missing', async () => {
    const ports = createFakePorts({ install: 'fresh' });
    const stage = () => onboardingStage({ ageGatePassed: ports.stores.consents.get() !== null, petHatched: ports.stores.pet.get() !== null, events: ports.journey.getEvents() });
    expect(stage()).toBe('age_gate');
    await ports.ageGate.submitAgeGate({ birth: { year: 1990, month: 1, day: 1 }, country: 'GB', subRegion: null });
    expect(stage()).toBe('safety_check');
    await ports.commands.completeSafetyCheck(GREEN_ANSWERS);
    expect(stage()).toBe('goal');
    await ports.commands.setGoal({ mode: 'alcohol_free' });
    expect(stage()).toBe('last_drink');
    await ports.commands.startJourney({ lastDrink: { kind: 'unknown' } });
    expect(stage()).toBe('hatch');
    await ports.commands.hatch({ species: 'lullmere', name: 'Sola' });
    expect(stage()).toBe('first_check_in');
    await ports.commands.checkIn({ forDay: asLocalDay('2027-03-06'), answer: { status: 'af' }, mood: null, craving: null, note: null });
    expect(stage()).toBe('done');
    expect(ports.journey.getEvents().map((event) => event.type)).toEqual(['safety_check_completed', 'goal_set', 'journey_started', 'keepsake_added', 'day_reported', 'check_in']);
  });

  it('local time follows the offset', () => {
    expect(localTimeOf(T0, 0)).toBe('20:00');
    expect(localTimeOf(T0, 600)).toBe('06:00');
    expect(localTimeOf(T0, -480)).toBe('12:00');
  });
});

describe('createFakePorts', () => {
  it('builds an onboarded green user by default, and a first launch on request', () => {
    const ports = createFakePorts();
    expect(ports.stores.pet.get()).toEqual(FIXTURE_PET);
    expect(ports.stores.gate.get()?.ageGate).toBe('passed');
    expect(ports.data.status.get().hydration).toBe('ready');
    expect(ports.ai.getStatus()).toMatchObject({ available: false, reason: 'no_backend' });
    expect(ports.copy.help.button).toBe('Help');
    const fresh = createFakePorts({ install: 'fresh' });
    expect([fresh.stores.pet.get(), fresh.stores.consents.get(), fresh.stores.gate.get()]).toEqual([null, null, null]);
    expect(onboardingStage({ ageGatePassed: fresh.stores.consents.get() !== null, petHatched: false, events: [] })).toBe('age_gate');
  });

  it('takes overrides for state, stores and whole ports', async () => {
    const companion = { reply: jest.fn(async () => scriptedOutput('custom')) };
    const ports = createFakePorts({ journey: PAUSED, settings: { country: 'US', theme: 'dark' }, content: { reasons: [FIXTURE_REASON] }, ports: { companion } });
    expect(ports.journey.getState()).toBe(PAUSED);
    expect(ports.stores.settings.get()).toMatchObject({ country: 'US', theme: 'dark', rolloverHour: 4 });
    expect(ports.stores.content.get().reasons).toEqual([FIXTURE_REASON]);
    expect(ports.companion.reply).toBe(companion.reply);
  });

  it('an onboarded fake is onboarded by every measure: its log holds the onboarding events', () => {
    const ports = createFakePorts();
    const events = ports.journey.getEvents();
    expect(events).toEqual(ONBOARDED_EVENTS);
    expect(findLogIssue(events)).toBeNull();
    for (const event of events) expect(JourneyEventSchema.safeParse(event).success).toBe(true);
    expect(events.map((event) => event.type)).toEqual([
      'safety_check_completed', 'grant', 'goal_set', 'journey_started', 'keepsake_added', 'day_reported', 'check_in', 'grant', 'grant',
      // onboarding's first-check-in step lit the door lantern and marked its ceremony as seen
      'ceremony_seen',
    ]);
    expect(events[events.length - 1]).toMatchObject({ type: 'ceremony_seen', ceremonyId: 'trail:1' });
    expect(GREEN_NEW_USER.pendingCeremonies).toEqual([]);
    // The numbers of GREEN_NEW_USER (5.8, Example 1): Roots 4, Bond 5, one show-up day.
    const sum = (ledger: 'roots' | 'bond') => events.reduce((total, event) => total + (event.type === 'grant' && event.ledger === ledger ? event.amount : 0), 0);
    expect([sum('roots'), sum('bond')]).toEqual([GREEN_NEW_USER.roots, GREEN_NEW_USER.bondXp]);
    expect(onboardingMarkers(events)).toEqual({ safetyCheck: true, goal: true, started: true, checkedIn: true });
    expect(onboardingStage({ ageGatePassed: ports.stores.consents.get() !== null, petHatched: ports.stores.pet.get() !== null, events })).toBe('done');
    expect(onboardingStage({ ageGatePassed: true, petHatched: true, events: onboardingMarkers(events) })).toBe('done');
    expect(createFakePorts({ install: 'fresh' }).journey.getEvents()).toEqual([]);
    expect(createFakePorts({ events: [] }).journey.getEvents()).toEqual([]);
  });

  it('two sets of fakes share nothing', async () => {
    const a = createFakePorts();
    const b = createFakePorts();
    await a.commands.pause({ until: null });
    a.clock.advanceDays(3);
    expect(b.journey.getEvents()).toEqual(ONBOARDED_EVENTS);
    expect(b.clock.now()).toBe(T0);
    expect(b.commands.calls).toEqual([]);
  });

  it('erase empties everything but keeps the gate fields that must survive (7.2, R-ERASE-1)', async () => {
    const ports = createFakePorts({ content: { reasons: [FIXTURE_REASON], reportIds: ['report-9'] } });
    await ports.appLock.setPin('2468');
    await ports.commands.recordCrisisCard({ category: 'minor_signal', layer: 'device' });
    await ports.chat.append({ id: ports.ids.next(), at: ports.clock.now(), role: 'user', text: 'hello', localOnly: false, kept: true });
    await ports.data.eraseEverything();
    expect(ports.remote.deleted).toEqual([['report-9']]);
    expect(ports.stores.pet.get()).toBeNull();
    expect(ports.stores.consents.get()).toBeNull();
    expect(ports.stores.content.get().reasons).toEqual([]);
    expect(ports.stores.outbox.get().counts).toEqual([]);
    expect(ports.journey.getEvents()).toEqual([]);
    expect(ports.chat.getTurns()).toEqual([]);
    expect(ports.appLock.getState().enabled).toBe(false);
    expect(ports.stores.gate.get()).toMatchObject({ recheckPending: true, minorSignalAt: [T0] });
  });

  it('the AI service, reports and notifications are scriptable', async () => {
    const ports = createFakePorts();
    let notified = 0;
    ports.ai.subscribe(() => {
      notified += 1;
    });
    ports.ai.setStatus(AI_ON_STATUS);
    expect(ports.ai.getStatus().available).toBe(true);
    expect(notified).toBe(1);
    await ports.ai.grantConsent();
    expect(ports.stores.consents.get()?.ai).toMatchObject({ granted: true, at: T0 });
    ports.ai.setArrivalNote({ wireText: 'Hello, you.', replyId: 'r1', sig: 's1', createdAt: T0, validUntil: asIsoInstant('2027-03-08T08:00:00.000Z'), logSeqAtCreation: 0 });
    expect((await ports.ai.takeArrivalNote())?.wireText).toBe('Hello, you.');
    expect(await ports.ai.takeArrivalNote()).toBeNull();

    expect(await ports.reports.reportSafetyProblem('something went wrong')).toEqual({ ok: true, reportId: 'report-1' });
    expect(ports.stores.content.get().reportIds).toEqual(['report-1']);
    ports.reports.setOutcome({ ok: false, reason: 'not_signed_in' });
    expect(await ports.reports.sendDiagnostics()).toEqual({ ok: false, reason: 'not_signed_in' });
    expect(ports.reports.sent).toHaveLength(1);

    ports.notificationsScheduler.setSupported(false);
    expect(await ports.notifications.requestPermission()).toBe('unsupported');
    await expect(ports.notificationsScheduler.replaceAll([])).rejects.toThrow();
    ports.notificationsScheduler.setSupported(true);
    ports.notificationsScheduler.answerPromptWith('denied');
    expect(await ports.notifications.requestPermission()).toBe('denied');
    expect(ports.stores.settings.get().notifications.permission).toBe('denied');
  });

  it('the selectors read the fake log', async () => {
    const ports = createFakePorts({ events: [] });
    expect(hasCheckedIn(ports.journey.getEvents())).toBe(false);
    await ports.commands.checkIn({ forDay: asLocalDay('2027-03-06'), answer: null, mood: 'stormy', craving: 'some', note: null });
    expect(hasCheckedIn(ports.journey.getEvents())).toBe(true);
    expect(todayReport(ports.journey.getEvents(), asLocalDay('2027-03-06'))).toEqual({ mood: 'stormy', craving: 'some' });
    expect(todayReport(ports.journey.getEvents(), asLocalDay('2027-03-07'))).toEqual({ mood: null, craving: null });
    expect(onboardingStage({ ageGatePassed: true, petHatched: true, events: ports.journey.getEvents() })).toBe('safety_check');
  });
});

describe('injected journey rules (fake)', () => {
  const rules = createFakeJourneyRules();
  const none = { withdrawalRisk: false, abstinenceAdvised: false, noDrinkingTargets: false };

  it('R-OFFER-1: no flag changes nothing', () => {
    const offers: OfferId[] = ['set_cut_back', 'start_break', 'talk_to_someone', 'not_now'];
    expect(rules.filterOffers(offers, none)).toEqual(offers);
  });

  it('R-OFFER-1 (a): a withdrawal-risk user is never offered a break, an alcohol-free start or a cut-back plan', () => {
    const risk = { withdrawalRisk: true, abstinenceAdvised: true, noDrinkingTargets: false };
    expect(rules.filterOffers(['set_cut_back', 'start_break', 'talk_to_someone', 'not_now'], risk)).toEqual(['talk_to_doctor_or_service', 'talk_to_someone', 'not_now']);
    expect(rules.filterOffers(['go_alcohol_free', 'start_break', 'set_cut_back', 'use_tracking', 'wake_me'], risk)).toEqual(['talk_to_doctor_or_service', 'use_tracking', 'wake_me']);
    expect(rules.filterOffers(['step_plan_down', 'talk_to_someone', 'not_now'], risk)).toEqual(['talk_to_doctor_or_service', 'talk_to_someone', 'not_now']);
  });

  it('R-OFFER-1 (b): abstinence advised or no drinking targets removes every cut-back offer and gives the alternatives', () => {
    for (const risk of [
      { withdrawalRisk: false, abstinenceAdvised: true, noDrinkingTargets: false },
      { withdrawalRisk: false, abstinenceAdvised: false, noDrinkingTargets: true },
    ]) {
      const filtered = rules.filterOffers(['adjust_plan', 'start_break', 'talk_to_someone', 'not_now'], risk);
      expect(filtered).toEqual(['go_alcohol_free', 'talk_to_doctor_or_pharmacist', 'start_break', 'talk_to_someone', 'not_now']);
      expect(rules.filterOffers(['set_cut_back', 'step_plan_down'], risk)).toEqual(['go_alcohol_free', 'talk_to_doctor_or_pharmacist']);
    }
  });

  it('R-OFFER-1 holds for every flag combination: no filtered offer survives', () => {
    const all: OfferId[] = [
      'start_break', 'go_alcohol_free', 'set_cut_back', 'adjust_plan', 'step_plan_down', 'use_tracking', 'talk_to_someone', 'talk_to_doctor_or_service',
      'what_to_say_to_doctor', 'talk_to_doctor_or_pharmacist', 'wake_me', 'not_now',
    ];
    for (const withdrawalRisk of [false, true]) {
      for (const abstinenceAdvised of [false, true]) {
        for (const noDrinkingTargets of [false, true]) {
          const out = rules.filterOffers(all, { withdrawalRisk, abstinenceAdvised, noDrinkingTargets });
          expect(new Set(out).size).toBe(out.length);
          if (withdrawalRisk) for (const banned of ['start_break', 'go_alcohol_free', 'set_cut_back'] as const) expect(out).not.toContain(banned);
          if (withdrawalRisk || abstinenceAdvised || noDrinkingTargets) for (const banned of ['set_cut_back', 'adjust_plan', 'step_plan_down'] as const) expect(out).not.toContain(banned);
          expect(out).toContain('not_now');
        }
      }
    }
  });

  it('R-KEEP-5: folds added, updated and hidden keepsakes; a tally only rises and a hidden keepsake stays earned', async () => {
    const ports = createFakePorts();
    const win = await ports.commands.logUserWin({ words: 'first easy Friday' });
    await ports.commands.setKeepsakeHidden({ keepsakeId: win.keepsakeId, hidden: true });
    const dayWeMet = testId(9100);
    await ports.journey.appendBatch([
      { type: 'keepsake_updated', keepsakeId: dayWeMet, tally: 3 },
      { type: 'keepsake_updated', keepsakeId: dayWeMet, tally: 2 },
    ]);
    const folded = ports.journeyRules.keepsakes(ports.journey.getEvents());
    expect(folded.map((entry) => [entry.keepsake.kind, entry.keepsake.tally, entry.hidden])).toEqual([['day_we_met', 3, false], ['user_win', 1, true]]);
    expect(folded[0].addedSeq).toBeLessThan(folded[1].addedSeq);
  });
});

describe('device-only UI memory', () => {
  it('rememberLine keeps the newest ids, most recent last, without repeats', () => {
    let ui = EMPTY_UI_MEMORY;
    ui = rememberLine(ui, 'cairnlet.arrival.1');
    ui = rememberLine(ui, null);
    ui = rememberLine(ui, 'cairnlet.arrival.2');
    ui = rememberLine(ui, 'cairnlet.arrival.1');
    expect(ui.recentLineIds).toEqual(['cairnlet.arrival.2', 'cairnlet.arrival.1']);
    for (let i = 0; i < 60; i += 1) ui = rememberLine(ui, `deck.${i}`);
    expect(ui.recentLineIds).toHaveLength(RECENT_LINE_IDS_STORED);
    expect(ui.recentLineIds[ui.recentLineIds.length - 1]).toBe('deck.59');
    expect(EMPTY_UI_MEMORY.recentLineIds).toEqual([]);
  });
});

describe('triage fixtures', () => {
  it('give the fake kit result cards in the order of R-TRI-12', () => {
    const { safety } = createFakePorts();
    const cards = (outcome: typeof GREEN_OUTCOME) => safety.resultCards({ outcome, answers: GREEN_ANSWERS });
    expect(cards(GREEN_OUTCOME).map((card) => card.id)).toEqual(GREEN_OUTCOME.cards);
    expect(cards(AMBER_OUTCOME).map((card) => [card.id, card.title === null])).toEqual([['amber', false], ['undisclosed_line', true]]);
    const red = cards(RED_OUTCOME);
    expect(red.map((card) => card.id)).toEqual(RED_OUTCOME.cards);
    expect(red[0]).toMatchObject({ id: 'withdrawal', actions: ['call:alcohol_helpline', 'doctor_script', 'emergency_signs', 'show_someone'] });
    expect(red[0].lastLine).not.toBeNull();
  });
});

describe('the open crisis lives in memory, and only there', () => {
  it('an emergency card names the open crisis in the session store; the log and the outbox stay generic', async () => {
    const ports = createFakePorts();
    expect(ports.stores.session.get().openCrisis).toBeNull();
    await ports.commands.recordCrisisCard({ category: 'violence', layer: 'device' });
    expect(ports.stores.session.get().openCrisis).toEqual({ category: 'violence', at: T0, lineIds: [] });
    const logged = ports.journey.getEvents().filter((event) => event.type === 'crisis_card_shown');
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ category: 'crisis' });
    expect(JSON.stringify(ports.journey.getEvents())).not.toContain('violence');
    expect(ports.stores.outbox.get().counts).toEqual([{ group: 'violence', country: 'GB', month: '2027-03', n: 1 }]);
  });

  it('a later card of another category takes over and keeps the lines already shown; the three other categories open nothing', async () => {
    const ports = createFakePorts();
    await ports.commands.recordCrisisCard({ category: 'drinking_now', layer: 'device' });
    await ports.commands.recordCrisisCard({ category: 'drink_driving', layer: 'device' });
    await ports.commands.recordCrisisCard({ category: 'minor_signal', layer: 'device' });
    expect(ports.stores.session.get().openCrisis).toBeNull();
    await ports.commands.recordCrisisCard({ category: 'self_harm', layer: 'device' });
    await ports.stores.session.update((session) => rememberCrisisLine(session, 'self_harm.first'));
    await ports.stores.session.update((session) => rememberCrisisLine(session, 'self_harm.follow.1'));
    ports.clock.advanceMinutes(5);
    await ports.commands.recordCrisisCard({ category: 'poisoning', layer: 'server' });
    expect(ports.stores.session.get().openCrisis).toEqual({ category: 'poisoning', at: ports.clock.now(), lineIds: ['self_harm.first', 'self_harm.follow.1'] });
  });

  it('clearing the crisis flag, or answering "I\'m okay for now", forgets it; putting the follow-up away does not', async () => {
    const ports = createFakePorts();
    await ports.commands.recordCrisisCard({ category: 'self_harm', layer: 'device' });
    await ports.commands.answerCrisisFollowUp('dismissed');
    expect(ports.stores.session.get().openCrisis).not.toBeNull();
    await ports.commands.answerCrisisFollowUp('answered_ok');
    expect(ports.stores.session.get().openCrisis).toBeNull();
    await ports.commands.recordCrisisCard({ category: 'withdrawal_emergency', layer: 'body_check' });
    await ports.commands.clearFlag('soft_landing');
    expect(ports.stores.session.get().openCrisis).not.toBeNull();
    await ports.commands.clearFlag('crisis');
    expect(ports.stores.session.get().openCrisis).toBeNull();
  });

  it('coming back to the foreground keeps it while the crisis flag still holds, and drops it once the flag is gone', async () => {
    const ports = createFakePorts({ journey: CRISIS_ACTIVE });
    await ports.commands.recordCrisisCard({ category: 'self_harm', layer: 'device' });
    await ports.commands.noteAppOpened();
    expect(ports.stores.session.get().openCrisis).toMatchObject({ category: 'self_harm' });
    ports.journey.patchFlags({ crisisActiveUntil: null });
    await ports.commands.noteAppOpened();
    expect(ports.stores.session.get().openCrisis).toBeNull();
  });
});

describe('the fake safety kit and pet rules answer as the documented rules do', () => {
  it('a placeholder becomes the entry name, except the emergency number; a button label uses the same text', () => {
    const { safety } = createFakePorts();
    expect(safety.resolve('emergency').text).toBe('555-0110');
    expect(safety.resolve('crisis_line')).toMatchObject({ text: 'Test crisis line (GB)', call: '555-0111' });
    expect(safety.renderLine('Please call {crisis line} or {emergency}.')).toBe('Please call Test crisis line (GB) or 555-0110.');
    expect(safety.renderLine('Call {emergency}.', {}, { region: { country: 'US', subRegion: null } })).toBe('Call 555-0100.');
  });

  it('the under-18 card shows the crisis line where a region has no youth line', () => {
    const { safety } = createFakePorts();
    const ca = { country: 'CA' as const, subRegion: null };
    expect(safety.resolve('youth', { region: ca })).toMatchObject({ kind: 'youth', text: 'Test crisis line (CA)', call: '555-0121', sms: '555-0121', fallback: null });
    expect(safety.resolve('youth', { region: ca }).entry?.kind).toBe('crisis_line');
  });

  it('answers null for a plain-voice line id the bundled file does not hold', () => {
    const { safety } = createFakePorts();
    expect(safety.plainLine('self_harm.first')).toMatchObject({ id: 'self_harm.first', role: 'first' });
    expect(safety.plainLine('emergency.follow.4')).toMatchObject({ role: 'follow_up' });
    expect(safety.plainLine('fake.line')).toBeNull();
  });

  it('a withdrawal-risk user keeps a moving pacer and companion: only the proud pose is still', () => {
    const { pet } = createFakePorts();
    const flags = RED_TIER_QUIET_WINDOW.flags;
    expect(pet.isPoseStatic({ mood: 'calm_breathing', flags, todayMood: null })).toBe(false);
    expect(pet.isPoseStatic({ mood: 'content', flags, todayMood: null })).toBe(false);
    expect(pet.isPoseStatic({ mood: 'proud', flags, todayMood: null })).toBe(true);
    expect(pet.isPoseStatic({ mood: 'content', flags: PAUSED.flags, todayMood: null })).toBe(true);
    expect(pet.isPoseStatic({ mood: 'calm_breathing', flags: PAUSED.flags, todayMood: 'stormy' })).toBe(false);
  });

  it('gives no vignette while the pet naps', () => {
    const { pet } = createFakePorts();
    pet.setVignette({ id: 'cairnlet.sweeping', pose: 'content', spot: 2, prop: 'broom', caption: null });
    const input = { species: 'cairnlet', stage: 1, seed: 1, today: GREEN_NEW_USER.today, timeBucket: 'evening', flags: GREEN_NEW_USER.flags, todayMood: null } as const;
    expect(pet.selectVignette({ ...input, nappingUntilTapped: false })).not.toBeNull();
    expect(pet.selectVignette({ ...input, nappingUntilTapped: true })).toBeNull();
  });
});
