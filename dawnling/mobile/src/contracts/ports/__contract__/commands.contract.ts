// Contract suite for `JourneyCommands`: each command writes its OWN events, in order, in one batch, and
// returns the state after it. The real state module also appends what the rules owe (grants, keepsakes,
// high-water marks), so every check here is "these event types appear in this order within what was
// appended", never "exactly these events". The fake runs it in fakes.contract.test.ts; the state module runs
// it against `createStatePorts(...)` with the real rules.
import { asIsoInstant } from '../../schemas/primitives';
import { eventsOfType, latestOfType } from '../../selectors';
import { GREEN_ANSWERS } from '../../testing/fixtures';
import type { JourneyEventType } from '../../types';
import type { AppendResult, JourneyCommands, JourneyStore } from '../journey';
import type { Stores } from '../stores';

export interface CommandsContractOptions {
  /**
   * A FRESH INSTALL whose age gate has been passed (consents exist, settings for GB) and whose clock starts
   * at 2027-03-06T20:00:00.000Z with offset 0 and rollover 04:00, so that journey day is 2027-03-06.
   * `advanceClock` moves that clock forward by the given minutes.
   */
  create: () =>
    | { commands: JourneyCommands; journey: JourneyStore; stores: Stores; advanceClock: (minutes: number) => void }
    | Promise<{ commands: JourneyCommands; journey: JourneyStore; stores: Stores; advanceClock: (minutes: number) => void }>;
}

/** `wanted` appears in `appended` as a subsequence. */
function expectOwnEvents(result: AppendResult, wanted: readonly JourneyEventType[]): void {
  const types = result.appended.map((event) => event.type);
  let from = 0;
  for (const type of wanted) {
    const at = types.indexOf(type, from);
    expect({ wanted: type, appended: types, found: at >= 0 }).toEqual({ wanted: type, appended: types, found: true });
    from = at + 1;
  }
}
const ofType = eventsOfType;

export function commandsContract(name: string, options: CommandsContractOptions): void {
  describe(`JourneyCommands contract: ${name}`, () => {
    /** Onboarding steps 6-11 for a green user in alcohol-free mode who was not sure when they last drank (so no pre-install days exist). */
    const onboard = async () => {
      const made = await options.create();
      const { commands, advanceClock } = made;
      const safety = await commands.completeSafetyCheck(GREEN_ANSWERS);
      advanceClock(1);
      const goal = await commands.setGoal({ mode: 'alcohol_free' });
      advanceClock(1);
      const started = await commands.startJourney({ lastDrink: { kind: 'unknown' } });
      advanceClock(1);
      const hatched = await commands.hatch({ species: 'cairnlet', name: 'Pebb' });
      advanceClock(1);
      return { ...made, safety, goal, started, hatched };
    };

    it('onboarding: safety check, goal, journey start and hatch each write their own event', async () => {
      const { journey, stores, safety, goal, started, hatched } = await onboard();
      expectOwnEvents(safety, ['safety_check_completed']);
      expect(safety.outcome).toEqual(latestOfType(journey.getEvents(), 'safety_check_completed')?.outcome);
      expect(goal.ok).toBe(true);
      if (goal.ok) {
        expectOwnEvents(goal, ['goal_set']);
        expect(goal.goal).toEqual({ mode: 'alcohol_free' });
      }
      expectOwnEvents(started, ['journey_started']);
      expectOwnEvents(hatched, ['keepsake_added']);
      expect(stores.pet.get()).toMatchObject({ species: 'cairnlet', name: 'Pebb' });
      expect(hatched.state).toBe(journey.getState());
    });

    it('checkIn writes the day report and the check-in in one batch; an alcohol-free report about today is "so far"', async () => {
      const { commands, journey } = await onboard();
      const today = journey.getState().today;
      const result = await commands.checkIn({ forDay: today, answer: { status: 'af' }, mood: 'okay', craving: 'none', note: null });
      expectOwnEvents(result, ['day_reported', 'check_in']);
      const report = ofType(result.appended, 'day_reported')[0];
      expect(report).toMatchObject({ forDay: today, status: 'af', provisional: true, source: 'check_in', grams: null, drinkingNow: false });
      expect(ofType(result.appended, 'check_in')[0].at).toBe(report.at);
      expect(result.noteId).toBeNull();
      expect(result.state).toBe(journey.getState());
    });

    it('a drinking-day report is never provisional, and a skipped day writes only the check-in', async () => {
      const { commands, journey } = await onboard();
      const today = journey.getState().today;
      const drank = await commands.checkIn({ forDay: today, answer: { status: 'drank', grams: 28, planned: null, drinkingNow: false }, mood: null, craving: null, note: null });
      expect(ofType(drank.appended, 'day_reported')[0]).toMatchObject({ status: 'drank', provisional: false, grams: 28 });
      const skipped = await commands.checkIn({ forDay: today, answer: null, mood: 'cloudy', craving: 'some', note: null });
      expectOwnEvents(skipped, ['check_in']);
      expect(ofType(skipped.appended, 'day_reported')).toEqual([]);
    });

    it('a check-in note is saved to the content store and referenced by id, never written into the log', async () => {
      const { commands, journey, stores } = await onboard();
      const result = await commands.checkIn({ forDay: journey.getState().today, answer: { status: 'af' }, mood: null, craving: null, note: 'a quiet evening' });
      expect(result.noteId).not.toBeNull();
      expect(stores.content.get().notes.map((saved) => saved.text)).toEqual(['a quiet evening']);
      expect(ofType(result.appended, 'check_in')[0].noteId).toBe(result.noteId);
      expect(JSON.stringify(journey.getEvents())).not.toContain('a quiet evening');
    });

    it('reportDay about a day that has ended is a firm report', async () => {
      const { commands, journey, advanceClock } = await onboard();
      const first = journey.getState().today;
      advanceClock(24 * 60);
      journey.refresh();
      const result = await commands.reportDay({ forDay: first, answer: { status: 'af' }, source: 'correction' });
      expectOwnEvents(result, ['day_reported']);
      expect(ofType(result.appended, 'day_reported')[0]).toMatchObject({ forDay: first, status: 'af', provisional: false, source: 'correction', approximate: false });
    });

    it('confirmStretch refuses a range that is reversed or reaches today, and writes nothing', async () => {
      const { commands, journey } = await onboard();
      const today = journey.getState().today;
      const before = journey.getEvents().length;
      expect(await commands.confirmStretch({ fromDay: today, throughDay: today })).toEqual({ ok: false, reason: 'invalid_range' });
      expect(journey.getEvents().length).toBe(before);
    });

    it('the daily-loop commands write their own events', async () => {
      const { commands } = await onboard();
      expectOwnEvents(await commands.recordRecoveryAction({ action: 'journal', refId: null }), ['recovery_action']);
      expectOwnEvents(await commands.completeSosSession({ before: 7, after: 4, tools: ['ride_wave'], trigger: 'stress' }), ['sos_session', 'recovery_action']);
      const noTool = await commands.completeSosSession({ before: 5, after: null, tools: [], trigger: null });
      expectOwnEvents(noTool, ['sos_session']);
      expect(ofType(noTool.appended, 'recovery_action')).toEqual([]);
      expectOwnEvents(await commands.recordClinicianContact('planned'), ['clinician_contact']);
      expectOwnEvents(await commands.recordStoppingNowSeen('logged_no_alcohol'), ['stopping_now_seen']);
      expectOwnEvents(await commands.recordBodyCheck({ context: 'help', emergencySign: false, milderSign: true }), ['body_check']);
      expectOwnEvents(await commands.markCeremonySeen('trail:1'), ['ceremony_seen']);
      expectOwnEvents(await commands.confirmClock(), ['clock_confirmed']);
    });

    it('a self-harm card logs only the generic category, counts it, and schedules the automatic follow-up in the same batch', async () => {
      const { commands, journey, stores } = await onboard();
      const result = await commands.recordCrisisCard({ category: 'self_harm', layer: 'device' });
      expectOwnEvents(result, ['crisis_card_shown', 'crisis_follow_up']);
      const shown = ofType(result.appended, 'crisis_card_shown')[0];
      const scheduled = ofType(result.appended, 'crisis_follow_up')[0];
      expect(shown).toMatchObject({ category: 'crisis', layer: 'device' });
      expect(scheduled).toMatchObject({ action: 'scheduled', seq: shown.seq + 1, at: shown.at });
      expect(JSON.stringify(journey.getEvents())).not.toContain('self_harm');
      expect(stores.outbox.get().counts).toEqual([expect.objectContaining({ group: 'self_harm', n: 1 })]);
    });

    it('a violence card schedules nothing by itself; "Check in with me later" does, in a batch of its own', async () => {
      const { commands, advanceClock } = await onboard();
      const card = await commands.recordCrisisCard({ category: 'violence', layer: 'device' });
      expect(ofType(card.appended, 'crisis_follow_up')).toEqual([]);
      advanceClock(1);
      const requested = await commands.requestCrisisFollowUp();
      expectOwnEvents(requested, ['crisis_follow_up']);
      expect(ofType(requested.appended, 'crisis_card_shown')).toEqual([]);
      expectOwnEvents(await commands.answerCrisisFollowUp('answered_ok'), ['crisis_follow_up', 'flag_cleared']);
    });

    it('the Tonight card is recorded as drinking_now and sets no crisis flag event', async () => {
      const { commands } = await onboard();
      const result = await commands.recordCrisisCard({ category: 'drinking_now', layer: 'device' });
      expect(ofType(result.appended, 'crisis_card_shown')[0]).toMatchObject({ category: 'drinking_now' });
      expect(ofType(result.appended, 'crisis_follow_up')).toEqual([]);
    });

    it('an emergency card names the open crisis in the session store only: never in the log, and cleared with the flag', async () => {
      const { commands, journey, stores } = await onboard();
      expect(stores.session.get().openCrisis).toBeNull();
      await commands.recordCrisisCard({ category: 'drink_driving', layer: 'device' });
      expect(stores.session.get().openCrisis).toBeNull();
      await commands.recordCrisisCard({ category: 'violence', layer: 'device' });
      expect(stores.session.get().openCrisis).toMatchObject({ category: 'violence', lineIds: [] });
      // The log and everything derived from it stay generic (10.6 item 5).
      expect(JSON.stringify(journey.getEvents())).not.toContain('violence');
      await commands.recordCrisisCard({ category: 'poisoning', layer: 'server' });
      expect(stores.session.get().openCrisis).toMatchObject({ category: 'poisoning' });
      await commands.clearFlag('crisis');
      expect(stores.session.get().openCrisis).toBeNull();
      await commands.recordCrisisCard({ category: 'self_harm', layer: 'device' });
      await commands.answerCrisisFollowUp('dismissed');
      expect(stores.session.get().openCrisis).toMatchObject({ category: 'self_harm' });
      await commands.answerCrisisFollowUp('answered_ok');
      expect(stores.session.get().openCrisis).toBeNull();
    });

    it('pause and resume, flag clearing and keepsake hiding write their own events', async () => {
      const { commands, stores } = await onboard();
      expectOwnEvents(await commands.pause({ until: asIsoInstant('2027-03-13T20:00:00.000Z') }), ['pause_set']);
      expectOwnEvents(await commands.resume(), ['pause_ended']);
      expectOwnEvents(await commands.clearFlag('soft_landing'), ['flag_cleared']);
      const win = await commands.logUserWin({ words: 'first easy Friday' });
      expectOwnEvents(win, ['keepsake_added']);
      expect(stores.content.get().keepsakeTexts[win.keepsakeId]).toMatchObject({ userWords: 'first easy Friday' });
      expect(JSON.stringify(win.appended)).not.toContain('first easy Friday');
      expectOwnEvents(await commands.setKeepsakeHidden({ keepsakeId: win.keepsakeId, hidden: true }), ['keepsake_hidden']);
      expect(stores.content.get().keepsakeTexts[win.keepsakeId]).toBeUndefined();
    });

    it('the weekly reflection writes the postcard keepsake, the reflection event and its recovery action', async () => {
      const { commands, journey, stores } = await onboard();
      const result = await commands.completeReflection({
        weekOf: journey.getState().today,
        helped: 'walks',
        hard: null,
        tryNext: null,
        summary: { text: 'A steady week.', origin: 'scripted', replyId: null },
      });
      expectOwnEvents(result, ['keepsake_added', 'reflection_done', 'recovery_action']);
      expect(stores.content.get().reflections.map((reflection) => reflection.id)).toEqual([result.reflectionId]);
      expect(ofType(result.appended, 'reflection_done')[0].reflectionId).toBe(result.reflectionId);
    });
  });
}
