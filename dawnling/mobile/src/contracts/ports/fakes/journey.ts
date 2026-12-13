// In-memory fakes for the event log, the journey store and the commands.
//
// The fake journey store accepts appended events and lets a test set the JourneyState directly. It does NOT
// derive state: unless a `derive` function is given, appending changes the events and leaves the state as
// the test set it (`refresh()` then only lets the `*Until` flags expire, as the contract of
// `DeriveJourneyState` says they do). The fake commands record every call and append only the action's own
// events (no grants, keepsakes or high-water marks): those come from the real rules.
import {
  CRISIS_COUNT_GROUP_BY_RISK, FIRST_SEQ, KEEPSAKE_TITLES, LOGGED_CATEGORY_BY_RISK, MIN_AGE, UNIT_SYSTEMS, keepsakeRef,
} from '../../constants';
import { newConsents, openCrisisWith } from '../../defaults';
import { isEmergencyCategory } from '../../generated/protocol/safety';
import { EventDraftSchema, JourneyEventSchema } from '../../schemas/events';
import { addDays, instantMs, isoInstant } from '../../schemas/primitives';
import { DRAFT_TRIAGE_CONFIG, GREEN_NEW_USER, GREEN_OUTCOME } from '../../testing/fixtures';
import { journeyDayForTests } from '../../testing/time';
import type { EventDraft, Goal, Id, JourneyEvent, JourneyState, LocalDay, SafetyFlags, TriageOutcome } from '../../types';
import type { Clock, IdGenerator, TimeZoneReader } from '../clock';
import type { DeriveInput } from '../rules';
import { LogSequenceError } from '../journey';
import type {
  AgeGateResult, AppendResult, EventLog, GateCommands, GoalInput, JourneyCommandName, JourneyCommands, JourneyStore,
} from '../journey';
import type { AgeSignal } from '../platform';
import type { FakeStores } from './stores';

// ---------------------------------------------------------------------------------------------------
// EventLog
// ---------------------------------------------------------------------------------------------------

export interface FakeEventLog extends EventLog {
  /** A new log object over the same backing array: what re-opening the store after a restart looks like. */
  reopen(): FakeEventLog;
}

/** R-LOG-1..3 in memory: gap-free `seq`, atomic batches, no update and no delete. */
export function createFakeEventLog(backing: JourneyEvent[] = []): FakeEventLog {
  return {
    async appendBatch(events) {
      let expected = backing.length === 0 ? FIRST_SEQ : backing[backing.length - 1].seq + 1;
      const ids = new Set(backing.map((event) => event.id));
      const keys = new Set(backing.flatMap((event) => (event.type === 'grant' ? [event.key] : [])));
      for (const event of events) {
        JourneyEventSchema.parse(event);
        if (event.seq !== expected) throw new LogSequenceError(`expected seq ${expected}, got ${event.seq}`);
        if (ids.has(event.id)) throw new LogSequenceError(`duplicate id ${event.id}`);
        if (event.type === 'grant') {
          if (keys.has(event.key)) throw new LogSequenceError(`duplicate grant key ${event.key}`);
          keys.add(event.key);
        }
        ids.add(event.id);
        expected += 1;
      }
      backing.push(...events);
    },
    async readAll() {
      return [...backing];
    },
    async eraseAll() {
      backing.length = 0;
    },
    reopen: () => createFakeEventLog(backing),
  };
}

// ---------------------------------------------------------------------------------------------------
// JourneyStore
// ---------------------------------------------------------------------------------------------------

export interface FakeJourneyStoreOptions {
  clock: Clock;
  ids: IdGenerator;
  /** Zone and offset stamped on events. */
  timeZone: TimeZoneReader;
  /** Default 4. */
  rolloverHour?: number;
  /** The state `getState()` returns until a test changes it. Default: the green new user fixture. */
  state?: JourneyState;
  /** Events already in the log. */
  events?: readonly JourneyEvent[];
  /**
   * When given, the state is re-derived from the log after every append and on `refresh()`. Plug the real
   * rules straight in: `{ derive: journeyRules.derive, dueEvents: journeyRules.dueEvents }`.
   */
  derive?: (input: DeriveInput) => JourneyState;
  /** When given, its result is appended after each batch, as `journeyRules.dueEvents` would be. */
  dueEvents?: (input: DeriveInput, ids: IdGenerator) => EventDraft[];
  /** Overrides for what `getDeriveInput()` returns besides events, time and rollover (default: the draft triage config, no high water, not below purchase age). */
  deriveInput?: Partial<Pick<DeriveInput, 'highWater' | 'triageConfig' | 'belowPurchaseAge' | 'integrityDegraded'>>;
}

export interface FakeJourneyStore extends JourneyStore {
  /** Sets the derived state directly (a whole state, or a function of the current one). Listeners run. */
  setState(next: JourneyState | ((current: JourneyState) => JourneyState)): void;
  /** Shallow-merges top-level fields of the state. */
  patchState(changes: Partial<JourneyState>): void;
  /** Merges into `state.flags`. */
  patchFlags(changes: Partial<SafetyFlags>): void;
  /** Replaces the raw log with already-stamped events. */
  setEvents(events: readonly JourneyEvent[]): void;
  /** Every draft passed to `appendBatch`, in order, including dropped duplicate grants. */
  readonly drafts: EventDraft[];
  /** The next `appendBatch` rejects with this error and writes nothing. */
  failNextAppend(error: Error): void;
  /** How many times listeners were notified. */
  notifications(): number;
}

export function createFakeJourneyStore(options: FakeJourneyStoreOptions): FakeJourneyStore {
  const rolloverHour = options.rolloverHour ?? 4;
  let events: readonly JourneyEvent[] = [...(options.events ?? [])];
  let state: JourneyState = GREEN_NEW_USER;
  let failure: Error | null = null;
  let notified = 0;
  let cachedInput: DeriveInput | null = null;
  const drafts: EventDraft[] = [];
  const listeners = new Set<() => void>();
  const notify = (): void => {
    notified += 1;
    cachedInput = null;
    for (const listener of [...listeners]) listener();
  };
  const inputFor = (log: readonly JourneyEvent[]): DeriveInput => {
    const now = options.clock.now();
    return {
      events: log,
      now,
      tzOffsetMin: options.timeZone.offsetMinutes(now),
      rolloverHour,
      highWater: null,
      triageConfig: DRAFT_TRIAGE_CONFIG,
      belowPurchaseAge: false,
      integrityDegraded: false,
      ...options.deriveInput,
    };
  };
  /** Without real rules the only thing time can do to a state a test set is end a flag (see DeriveJourneyState). */
  const expireFlags = (current: JourneyState): JourneyState => {
    const nowMs = instantMs(options.clock.now());
    const over = (until: SafetyFlags['softLandingUntil']): boolean => until !== null && instantMs(until) <= nowMs;
    const flags = current.flags;
    const pauseOver = flags.paused && over(flags.pausedUntil);
    if (!over(flags.softLandingUntil) && !over(flags.gentleDayUntil) && !over(flags.intoxicatedUntil) && !over(flags.crisisActiveUntil) && !pauseOver) return current;
    return {
      ...current,
      flags: {
        ...flags,
        softLandingUntil: over(flags.softLandingUntil) ? null : flags.softLandingUntil,
        gentleDayUntil: over(flags.gentleDayUntil) ? null : flags.gentleDayUntil,
        intoxicatedUntil: over(flags.intoxicatedUntil) ? null : flags.intoxicatedUntil,
        crisisActiveUntil: over(flags.crisisActiveUntil) ? null : flags.crisisActiveUntil,
        paused: pauseOver ? false : flags.paused,
        pausedUntil: pauseOver ? null : flags.pausedUntil,
      },
    };
  };

  const stamp = (accepted: readonly EventDraft[], startSeq: number): JourneyEvent[] => {
    const at = options.clock.now();
    const tzOffsetMin = options.timeZone.offsetMinutes(at);
    const base = { at, tz: options.timeZone.zone(), tzOffsetMin, day: journeyDayForTests(at, tzOffsetMin, rolloverHour), v: 1 as const };
    return accepted.map((draft, index) => ({ ...draft, ...base, id: options.ids.next(), seq: startSeq + index }) as JourneyEvent);
  };
  const withoutKnownGrants = (batch: readonly EventDraft[], existing: readonly JourneyEvent[]): EventDraft[] => {
    const keys = new Set(existing.flatMap((event) => (event.type === 'grant' ? [event.key] : [])));
    return batch.filter((draft) => {
      if (draft.type !== 'grant') return true;
      if (keys.has(draft.key)) return false;
      keys.add(draft.key);
      return true;
    });
  };

  state = options.state ?? (options.derive ? options.derive(inputFor(events)) : GREEN_NEW_USER);

  return {
    getState: () => state,
    getEvents: () => events,
    getDeriveInput() {
      cachedInput ??= inputFor(events);
      return cachedInput;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async appendBatch(batch) {
      if (failure !== null) {
        const error = failure;
        failure = null;
        throw error;
      }
      for (const draft of batch) EventDraftSchema.parse(draft);
      drafts.push(...batch);
      let next = [...events];
      const appended: JourneyEvent[] = [];
      let pending = withoutKnownGrants(batch, next);
      // The follow-up loop of the real store, bounded so a faulty `dueEvents` cannot spin a test for ever.
      for (let round = 0; pending.length > 0 && round < 20; round += 1) {
        const stamped = stamp(pending, next.length === 0 ? FIRST_SEQ : next[next.length - 1].seq + 1);
        next = [...next, ...stamped];
        appended.push(...stamped);
        pending = options.dueEvents ? withoutKnownGrants(options.dueEvents(inputFor(next), options.ids), next) : [];
      }
      if (appended.length > 0) {
        events = next;
        if (options.derive) state = options.derive(inputFor(events));
        notify();
      }
      return { appended, state };
    },
    refresh() {
      const next = options.derive ? options.derive(inputFor(events)) : expireFlags(state);
      if (!options.derive && next === state) return;
      state = next;
      notify();
    },
    setState(next) {
      state = typeof next === 'function' ? next(state) : next;
      notify();
    },
    patchState(changes) {
      state = { ...state, ...changes };
      notify();
    },
    patchFlags(changes) {
      state = { ...state, flags: { ...state.flags, ...changes } };
      notify();
    },
    setEvents(next) {
      events = [...next];
      notify();
    },
    drafts,
    failNextAppend(error) {
      failure = error;
    },
    notifications: () => notified,
  };
}

// ---------------------------------------------------------------------------------------------------
// JourneyCommands
// ---------------------------------------------------------------------------------------------------

export type RecordedCommand = { [K in JourneyCommandName]: { name: K; args: Parameters<JourneyCommands[K]> } }[JourneyCommandName];
type CommandOverrides = { [K in JourneyCommandName]?: JourneyCommands[K] };

export interface FakeJourneyCommands extends JourneyCommands {
  /** Every call, in order. */
  readonly calls: RecordedCommand[];
  /** The calls of one command. */
  callsOf<K extends JourneyCommandName>(name: K): Parameters<JourneyCommands[K]>[];
  /** Replaces one command's behaviour (the call is still recorded). */
  override<K extends JourneyCommandName>(name: K, implementation: JourneyCommands[K]): void;
  /** What `completeSafetyCheck` returns as its outcome. Default: the green outcome fixture. */
  setTriageOutcome(outcome: TriageOutcome): void;
  /** What `setGoal` returns instead of succeeding (e.g. R-CB-1's above_baseline). null restores success. */
  setGoalRefusal(result: Extract<Awaited<ReturnType<JourneyCommands['setGoal']>>, { ok: false }> | null): void;
}

export interface FakeCommandsDeps {
  journey: JourneyStore;
  stores: FakeStores;
  clock: Clock;
  ids: IdGenerator;
  /** The zone events are stamped with: the `provisional` rule compares `forDay` with the event's own journey day. */
  timeZone: TimeZoneReader;
}

function goalFromInput(input: GoalInput, today: JourneyState['today']): Goal {
  if (input.mode === 'break') return { mode: 'break', lengthDays: input.lengthDays, startDay: today, endsOn: addDays(today, input.lengthDays - 1) };
  return input;
}

export function createFakeJourneyCommands(deps: FakeCommandsDeps): FakeJourneyCommands {
  const { journey, stores, clock, ids, timeZone } = deps;
  const calls: RecordedCommand[] = [];
  const overrides: CommandOverrides = {};
  let triageOutcome: TriageOutcome = GREEN_OUTCOME;
  let goalRefusal: Extract<Awaited<ReturnType<JourneyCommands['setGoal']>>, { ok: false }> | null = null;
  const append = (...drafts: EventDraft[]): Promise<AppendResult> => journey.appendBatch(drafts);
  const today = (): JourneyState['today'] => journey.getState().today;
  /** R-T1 of the instant the next event will be stamped with: its own `day`, which `today` may be held ahead of (R-T4). */
  const stampedDay = (): LocalDay => {
    const at = clock.now();
    return journeyDayForTests(at, timeZone.offsetMinutes(at), stores.settings.get().rolloverHour);
  };
  /** The `provisional` rule of `DayAnswer` (R-DAY-7). */
  const isProvisional = (status: 'af' | 'drank', forDay: LocalDay): boolean => status === 'af' && forDay >= stampedDay();

  const base: JourneyCommands = {
    async completeSafetyCheck(answers) {
      const result = await append({ type: 'safety_check_completed', answers, outcome: triageOutcome });
      if (stores.ui.get().safetyCheckDueAfterImport) await stores.ui.update((ui) => ({ ...ui, safetyCheckDueAfterImport: false }));
      return { ...result, outcome: triageOutcome };
    },
    async recordStoppingChoice({ choice, chosenGoal }) {
      const goal = choice === 'talk_first' ? ({ mode: 'getting_ready' } as const) : goalFromInput(chosenGoal, today());
      const drafts: EventDraft[] = [{ type: 'stopping_choice', choice }];
      if (choice === 'talk_first') drafts.push({ type: 'clinician_contact', status: 'planned' });
      if (choice === 'already_spoke') drafts.push({ type: 'clinician_contact', status: 'done' });
      drafts.push({ type: 'goal_set', goal });
      return { ...(await append(...drafts)), goal };
    },
    async setGoal(input) {
      if (goalRefusal !== null) return goalRefusal;
      const goal = goalFromInput(input, today());
      return { ...(await append({ type: 'goal_set', goal })), ok: true, goal, heavyBudgetFlagged: false, aboveHeavyReference: null };
    },
    async startJourney({ lastDrink }) {
      const drafts: EventDraft[] = [{ type: 'journey_started', lastDrink }];
      if (lastDrink.kind === 'today') {
        drafts.push({
          type: 'day_reported', forDay: today(), status: 'drank', grams: null, planned: null, drinkingNow: true,
          approximate: false, provisional: false, source: 'check_in',
        });
      }
      return append(...drafts);
    },
    async hatch({ species, name }) {
      await stores.pet.set({ species, name, seed: 123456789, hatchedAt: clock.now(), wearing: [], display: [null, null, null], lastChangedOn: null });
      return append({
        type: 'keepsake_added',
        keepsake: { id: ids.next(), kind: 'day_we_met', ref: keepsakeRef.day_we_met(), title: KEEPSAKE_TITLES.day_we_met, day: today(), tally: 1 },
      });
    },
    async checkIn({ forDay, answer, mood, craving, note }) {
      const drafts: EventDraft[] = [];
      if (answer !== null) {
        const drank = answer.status === 'drank';
        drafts.push({
          type: 'day_reported',
          forDay,
          status: answer.status,
          grams: drank ? answer.grams : null,
          planned: drank ? answer.planned : null,
          drinkingNow: drank ? answer.drinkingNow : false,
          approximate: false,
          provisional: isProvisional(answer.status, forDay),
          source: 'check_in',
        });
      }
      let noteId: Id | null = null;
      if (note !== null && note !== '') {
        noteId = ids.next();
        const saved = { id: noteId, at: clock.now(), text: note };
        await stores.content.update((content) => ({ ...content, notes: [...content.notes, saved] }));
      }
      drafts.push({ type: 'check_in', forDay, mood, craving, noteId });
      return { ...(await append(...drafts)), noteId, rootsGranted: 0, bondGranted: 0 };
    },
    async reportDay({ forDay, answer, source, approximate }) {
      const drank = answer.status === 'drank';
      return append({
        type: 'day_reported',
        forDay,
        status: answer.status,
        grams: drank ? answer.grams : null,
        planned: drank ? answer.planned : null,
        drinkingNow: drank ? answer.drinkingNow : false,
        approximate: approximate ?? false,
        provisional: isProvisional(answer.status, forDay),
        source,
      });
    },
    async confirmStretch({ fromDay, throughDay }) {
      // The three conditions on `ConfirmStretchResult` (R-STR-9), read from the state the test set.
      const chapters = journey.getState().chapters;
      const chapterStart = chapters.length > 0 ? chapters[chapters.length - 1].startDay : null;
      const valid = fromDay <= throughDay && (chapterStart === null || fromDay >= chapterStart) && throughDay < today();
      if (!valid) return { ok: false, reason: 'invalid_range' };
      return { ...(await append({ type: 'stretch_confirmed', fromDay, throughDay })), ok: true };
    },
    recordLapseFlow: ({ forDay, step }) => append({ type: 'lapse_flow', forDay, step }),
    recordRecoveryAction: ({ action, refId }) => append({ type: 'recovery_action', action, refId }),
    async completeSosSession({ before, after, tools, trigger }) {
      const drafts: EventDraft[] = [{ type: 'sos_session', before, after, tools, trigger }];
      if (tools.length > 0) drafts.push({ type: 'recovery_action', action: 'sos_tool', refId: null });
      return append(...drafts);
    },
    answerPlanFollowUp: ({ planId, outcome }) => append({ type: 'plan_followup', planId, outcome }),
    async completeReflection({ weekOf, helped, hard, tryNext, summary }) {
      const reflectionId = ids.next();
      const postcardKeepsakeId = ids.next();
      const reflection = { id: reflectionId, weekOf, helped, hard, tryNext, postcardKeepsakeId, summary };
      await stores.content.update((content) => ({ ...content, reflections: [...content.reflections, reflection] }));
      const result = await append(
        { type: 'keepsake_added', keepsake: { id: postcardKeepsakeId, kind: 'postcard', ref: keepsakeRef.postcard(weekOf), title: KEEPSAKE_TITLES.postcard, day: today(), tally: 1 } },
        { type: 'reflection_done', weekOf, reflectionId },
        { type: 'recovery_action', action: 'reflection', refId: reflectionId }
      );
      return { ...result, reflectionId, postcardKeepsakeId };
    },
    recordPetting: () => append(),
    recordClinicianContact: (status) => append({ type: 'clinician_contact', status }),
    recordStoppingNowSeen: (context) => append({ type: 'stopping_now_seen', context }),
    recordBodyCheck: ({ context, emergencySign, milderSign }) => append({ type: 'body_check', context, emergencySign, milderSign }),
    async recordCrisisCard({ category, layer }) {
      const group = CRISIS_COUNT_GROUP_BY_RISK[category];
      const country = stores.settings.get().country;
      const month = clock.now().slice(0, 7);
      await stores.outbox.update((outbox) => {
        const existing = outbox.counts.find((count) => count.group === group && count.country === country && count.month === month);
        const counts = existing
          ? outbox.counts.map((count) => (count === existing ? { ...count, n: Math.min(count.n + 1, 50) } : count))
          : [...outbox.counts, { group, country, month, n: 1 }];
        return { ...outbox, counts };
      });
      if (category === 'minor_signal') {
        const now = clock.now();
        await stores.gate.update((gate) => {
          if (gate === null) return gate;
          const minorSignalAt = [...gate.minorSignalAt, now];
          const windowStart = isoInstant(Date.parse(now) - 30 * 86_400_000);
          const recent = minorSignalAt.filter((at) => at >= windowStart).length;
          return { ...gate, minorSignalAt, recheckPending: true, aiPermanentlyOff: gate.aiPermanentlyOff || recent >= 2 };
        });
      }
      // The specific category of the open crisis lives in memory only (`OpenCrisis`, ../stores.ts).
      if (isEmergencyCategory(category)) await stores.session.update((session) => openCrisisWith(session, category, clock.now()));
      const drafts: EventDraft[] = [{ type: 'crisis_card_shown', category: LOGGED_CATEGORY_BY_RISK[category], layer }];
      if (category === 'self_harm') drafts.push({ type: 'crisis_follow_up', action: 'scheduled' });
      return append(...drafts);
    },
    requestCrisisFollowUp: () => append({ type: 'crisis_follow_up', action: 'scheduled' }),
    async answerCrisisFollowUp(answer) {
      const drafts: EventDraft[] = [{ type: 'crisis_follow_up', action: answer }];
      if (answer === 'answered_ok') {
        drafts.push({ type: 'flag_cleared', flag: 'crisis' });
        await stores.session.update((session) => ({ ...session, openCrisis: null }));
      }
      return append(...drafts);
    },
    async clearFlag(flag) {
      if (flag === 'crisis') await stores.session.update((session) => ({ ...session, openCrisis: null }));
      return append({ type: 'flag_cleared', flag });
    },
    pause: ({ until }) => append({ type: 'pause_set', until }),
    resume: () => append({ type: 'pause_ended' }),
    async logUserWin({ words }) {
      const keepsakeId = ids.next();
      await stores.content.update((content) => ({
        ...content,
        keepsakeTexts: { ...content.keepsakeTexts, [keepsakeId]: { userWords: words, caption: null } },
      }));
      const result = await append({
        type: 'keepsake_added',
        keepsake: { id: keepsakeId, kind: 'user_win', ref: keepsakeRef.user_win(today(), 1), title: KEEPSAKE_TITLES.user_win, day: today(), tally: 1 },
      });
      return { ...result, keepsakeId };
    },
    async setKeepsakeHidden({ keepsakeId, hidden }) {
      if (hidden) {
        await stores.content.update((content) => {
          const { [keepsakeId]: _removed, ...keepsakeTexts } = content.keepsakeTexts;
          return { ...content, keepsakeTexts };
        });
      }
      return append({ type: 'keepsake_hidden', keepsakeId, hidden });
    },
    markCeremonySeen: (ceremonyId) => append({ type: 'ceremony_seen', ceremonyId }),
    async changeCompanion({ species, name }) {
      const pet = stores.pet.get();
      if (pet === null) return { ...(await append()), ok: true };
      await stores.pet.set({ ...pet, species, name, lastChangedOn: today() });
      return { ...(await append({ type: 'pet_changed', from: pet.species, to: species })), ok: true };
    },
    async recordBackupExported(kind) {
      await stores.settings.update((settings) => ({ ...settings, lastBackupAt: clock.now() }));
      return append({ type: 'backup_exported', kind });
    },
    confirmClock: () => append({ type: 'clock_confirmed' }),
    async noteAppOpened() {
      const now = clock.now();
      const previous = stores.session.get().previousOpenedAt ?? stores.settings.get().lastOpenedAt;
      const hoursAway = Math.floor((Date.parse(now) - Date.parse(previous)) / 3_600_000);
      const napping = hoursAway >= 72;
      // The open crisis is carried over while its flag still holds (the fake reads the state the test set).
      const openCrisis = journey.getState().flags.crisisActiveUntil !== null ? stores.session.get().openCrisis : null;
      await stores.session.set({ openedAt: now, previousOpenedAt: previous, hoursAway, nappingUntilTapped: napping, welcomeBackPending: hoursAway >= 7 * 24, openCrisis });
      await stores.settings.update((settings) => ({ ...settings, lastOpenedAt: now }));
      return { hoursAway, napping, welcomeBack: hoursAway >= 7 * 24 };
    },
  };

  const recorded = {} as Record<JourneyCommandName, (...args: never[]) => unknown>;
  for (const name of Object.keys(base) as JourneyCommandName[]) {
    recorded[name] = (...args: never[]) => {
      calls.push({ name, args } as unknown as RecordedCommand);
      const implementation = (overrides[name] ?? base[name]) as (...inner: never[]) => unknown;
      return implementation(...args);
    };
  }

  return {
    ...(recorded as unknown as JourneyCommands),
    calls,
    callsOf: (name) => calls.filter((call) => call.name === name).map((call) => call.args) as never,
    override(name, implementation) {
      overrides[name] = implementation as never;
    },
    setTriageOutcome(outcome) {
      triageOutcome = outcome;
    },
    setGoalRefusal(result) {
      goalRefusal = result;
    },
  };
}

// ---------------------------------------------------------------------------------------------------
// GateCommands
// ---------------------------------------------------------------------------------------------------

export interface FakeGateCommands extends GateCommands {
  readonly calls: { name: keyof GateCommands; args: unknown[] }[];
  /** What a blocked result runs to erase local data (R-AGE-2, R-AGE-3). `createFakePorts` wires it to the data fake. */
  onErase(handler: () => Promise<void> | void): void;
}

/**
 * The age gate with the simplest faithful behaviour: 18 or over on the fake clock passes unless the
 * AgeSignal fake says 'under_18' (R-AGE-2). It never stores the date of birth.
 */
export function createFakeGateCommands(deps: { stores: FakeStores; clock: Clock; ageSignal: AgeSignal; journey: JourneyStore }): FakeGateCommands {
  const { stores, clock, ageSignal, journey } = deps;
  const calls: { name: keyof GateCommands; args: unknown[] }[] = [];
  let erase: () => Promise<void> | void = () => {};

  const isAdult = (birth: { year: number; month: number; day: number }): boolean | null => {
    const born = Date.UTC(birth.year, birth.month - 1, birth.day);
    const check = new Date(born);
    if (check.getUTCFullYear() !== birth.year || check.getUTCMonth() !== birth.month - 1 || check.getUTCDate() !== birth.day) return null;
    const now = new Date(clock.now());
    if (born > now.getTime()) return null;
    let age = now.getUTCFullYear() - birth.year;
    if (now.getUTCMonth() < birth.month - 1 || (now.getUTCMonth() === birth.month - 1 && now.getUTCDate() < birth.day)) age -= 1;
    return age >= MIN_AGE;
  };
  const block = async (signal: Awaited<ReturnType<AgeSignal['read']>>): Promise<AgeGateResult> => {
    const kept = stores.gate.get();
    await erase();
    await stores.gate.set({
      ageGate: 'blocked',
      at: clock.now(),
      recheckPending: false,
      minorSignalAt: kept?.minorSignalAt ?? [],
      aiPermanentlyOff: kept?.aiPermanentlyOff ?? false,
      platformSignal: signal,
    });
    return { result: 'blocked' };
  };

  return {
    calls,
    onErase(handler) {
      erase = handler;
    },
    async submitAgeGate(input) {
      calls.push({ name: 'submitAgeGate', args: [{ country: input.country, subRegion: input.subRegion }] });
      const adult = isAdult(input.birth);
      if (adult === null) return { result: 'invalid' };
      const signal = await ageSignal.read();
      if (!adult || signal === 'under_18') return block(signal);
      const now = clock.now();
      const kept = stores.gate.get();
      await stores.gate.set({
        ageGate: 'passed',
        at: now,
        recheckPending: kept?.recheckPending ?? false,
        minorSignalAt: kept?.minorSignalAt ?? [],
        aiPermanentlyOff: kept?.aiPermanentlyOff ?? false,
        platformSignal: signal,
      });
      await stores.consents.set(newConsents(now, { p19: null, p21: null }));
      await stores.settings.update((settings) => ({ ...settings, country: input.country, subRegion: input.subRegion, units: UNIT_SYSTEMS[input.country] }));
      return { result: 'passed' };
    },
    async submitAgeRecheck(input) {
      calls.push({ name: 'submitAgeRecheck', args: ['refused' in input ? { refused: true } : {}] });
      const signal = await ageSignal.read();
      if ('refused' in input) return block(signal);
      const adult = isAdult(input.birth);
      if (adult === null) return { result: 'invalid' };
      if (!adult || signal === 'under_18') return block(signal);
      await stores.gate.update((gate) => (gate === null ? gate : { ...gate, recheckPending: false, platformSignal: signal }));
      await journey.appendBatch([{ type: 'flag_cleared', flag: 'minor_signal' }]);
      return { result: 'passed' };
    },
    async refreshPlatformSignal() {
      calls.push({ name: 'refreshPlatformSignal', args: [] });
      const signal = await ageSignal.read();
      if (signal === 'under_18' && stores.gate.get()?.ageGate === 'passed') await block(signal);
      else await stores.gate.update((gate) => (gate === null ? gate : { ...gate, platformSignal: signal }));
      return { signal, gate: stores.gate.get() };
    },
    async changeRegion(input) {
      calls.push({ name: 'changeRegion', args: [input] });
      await stores.settings.update((settings) => ({ ...settings, country: input.country, subRegion: input.subRegion, units: UNIT_SYSTEMS[input.country] }));
    },
  };
}
