// The small persisted stores as features see them (spec 7.2). Implemented by the state module
// (mobile/src/state, zustand `persist` over the sealed KV); faked in ./fakes; consumed through usePorts()
// and the hooks in ./react. Pure: no react, react-native or expo import.
import type {
  ChatTurn, ConfigCache, Consents, DeferredNote, DiagRecord, EmergencyCategory, GateState, Id, IsoInstant, MemoryState, Outbox, Pet,
  Settings, UiMemory, UserContent,
} from '../types';
import type { Unsubscribe } from './platform';

/**
 * Read side of a store. `get` returns the same reference until the value changes, so it can feed
 * `useSyncExternalStore`. Methods never depend on `this`: they can be passed around freely.
 */
export interface ReadableStore<T> {
  get(): T;
  /** `listener` runs after every change, synchronously, once per change. Returns the unsubscribe function. */
  subscribe(listener: () => void): Unsubscribe;
}

/**
 * A typed store with exactly one value.
 *
 * Contract (./__contract__/store.contract.ts): `set` and `update` validate the new value with the store's
 * zod schema (STORE_SCHEMAS) and reject without changing anything when it is invalid; otherwise the value
 * changes and listeners run before the call returns, and the promise settles when the value has been
 * written through the KV port (it rejects with `KvError` when the write failed). Values are treated as
 * immutable: change a value by passing a new object, never by mutating the one `get` returned.
 */
export interface Store<T> extends ReadableStore<T> {
  set(value: T): Promise<void>;
  update(updater: (current: T) => T): Promise<void>;
}

/**
 * The crisis that is open right now, for R-CRISIS-TALK and the card pinned in Talk. IN MEMORY ONLY: the log
 * records a generic `crisis_card_shown {category: 'crisis'}` (10.6 item 5) and the specific group survives on
 * disk only as a content-free count in the sealed outbox (7.1), so the category that opened a crisis is never
 * written to any store, export or request. After the app process restarts it is null even while
 * `flags.crisisActiveUntil` is still set: scripted Talk then answers from UNKNOWN_CATEGORY_LINE_IDS and no
 * card is pinned (the Help button and the help chip remain).
 *
 * WHO WRITES IT:
 *   - `JourneyCommands.recordCrisisCard`, for one of the five emergency categories: sets `category` and `at`
 *     and keeps the `lineIds` of a crisis that is already open (a card of another category takes over:
 *     the LATEST card names the deck and is the card Talk pins. The spec says "the category that opened the
 *     crisis", which is the same thing while a crisis has one card; with more than one the deck has to match
 *     the pinned card, because follow-up lines point at it: "the button on the card", "It's on the card",
 *     "show them the card");
 *   - the selector (services), after it returns a plain-voice crisis line while `crisisActive`:
 *     `stores.session.update((s) => rememberCrisisLine(s, lineId))`;
 *   - `clearFlag('crisis')` and `answerCrisisFollowUp('answered_ok')` set it to null; `noteAppOpened` keeps it
 *     while `flags.crisisActiveUntil` is still set and drops it otherwise.
 * WHO READS IT: the selector (`crisisScopeLineIds`) and Talk (`pinnedCrisisCardId`), both in ../selectors.ts,
 * and both only while `flags.crisisActiveUntil !== null`.
 */
export interface OpenCrisis {
  /** The category of the latest emergency card recorded in this crisis. */
  category: EmergencyCategory;
  /** Clock.now() when that card was recorded. */
  at: IsoInstant;
  /** Ids of the plain-voice crisis lines shown since the crisis opened, most recent last (the 'crisis' scope of RECENT_LINE_SCOPES). */
  lineIds: string[];
}

/**
 * Facts about this foreground session that are not persisted. Written by `JourneyCommands.noteAppOpened`
 * and by Home (the wake tap).
 */
export interface SessionInfo {
  /** When the app was last brought to the foreground. */
  openedAt: IsoInstant;
  /** `Settings.lastOpenedAt` as it was before this open; null on the very first open. */
  previousOpenedAt: IsoInstant | null;
  /** Whole hours between `previousOpenedAt` and `openedAt`; null on the very first open. */
  hoursAway: number | null;
  /** First open after 72 h away and the pet has not been tapped awake yet (4.7; 8.8 rule 5). Home sets it false on the tap. */
  nappingUntilTapped: boolean;
  /** The welcome-back screen is still owed for this return (3.5). The returning feature sets it false. */
  welcomeBackPending: boolean;
  /** See `OpenCrisis`: null when no crisis is open or its category is not known to this process. */
  openCrisis: OpenCrisis | null;
}

export interface Stores {
  /** `dl/store/pet`. null until the companion has hatched (3.1 step 11). */
  pet: Store<Pet | null>;
  /** `dl/store/content`. Reasons, plans, supporters, safety plan, notes, reflections, keepsake texts, report ids. */
  content: Store<UserContent>;
  /** `dl/store/memory`. */
  memory: Store<MemoryState>;
  /** `dl/store/settings`. Has a value from first launch (DEFAULT settings for the device region). */
  settings: Store<Settings>;
  /** `dl/store/consents`. null until the age gate has been passed. */
  consents: Store<Consents | null>;
  /**
   * `dl/gate` (plain; read before hydration). null until the age gate has been answered. Features READ it;
   * only `GateCommands` and `JourneyCommands.recordCrisisCard` write it.
   */
  gate: Store<GateState | null>;
  /** `dl/store/deferred-note`. Written and consumed by `AiService`. */
  deferredNote: Store<DeferredNote | null>;
  /** `dl/store/config` (plain). Written by `RemoteService`. */
  config: Store<ConfigCache>;
  /** `dl/store/outbox` (sealed). Written by `JourneyCommands.recordCrisisCard` and `RemoteService`. */
  outbox: Store<Outbox>;
  /** `dl/store/diag` (plain ring buffer, last 50). Written by `DiagnosticsService`. */
  diag: Store<DiagRecord[]>;
  /**
   * `dl/store/ui`: when prompts were last shown or dismissed (PROMPT_IDS), continuous-use time (R-USE-1), the
   * recently used scripted line ids outside Talk (`rememberLine`) and "safety check due after import" (R-IMP-2).
   */
  ui: Store<UiMemory>;
  /** In memory only. */
  session: Store<SessionInfo>;
}
export type StoreName = keyof Stores;

/**
 * Talk history (`dl/chat/{YYYY-MM-DD}`, 7.2). Cap: 200 turns or 30 days in total, oldest day dropped first.
 * Companion turns store `wireText` only.
 *
 * The not-saved rule (10.6 item 8): a user turn with `kept: false` is HELD in memory for the open screen
 * and is never written. Talk appends every user turn held, then calls `setKept(id, true)` once the reply
 * shows that no self-harm or violence card was triggered; for those cards the turn stays held until the
 * user taps "Keep this message".
 *
 * ORDER FOR ONE TALK MESSAGE (so a device-answered message is never replayed to the server, 9.6 step 1):
 *   1. `append(userTurn)` with `localOnly: false, kept: false`;
 *   2. `const reply = await ports.companion.reply(...)`;
 *   3. if `isDeviceAnswered(reply)`: `await markLocalOnly(userTurn.id)`  -- BEFORE any `setKept`;
 *   4. `append(companionTurn)`; then `setKept(userTurn.id, true)` unless a `crisis.self_harm` or
 *      `crisis.unsafe` card is among `reply.cardIds`.
 * The replay window sent to the server is built from turns with `localOnly: false` only.
 */
export interface ChatStore {
  /** Every turn Talk shows, oldest first: persisted turns followed in time order by held ones. Stable reference until a change. */
  getTurns(): readonly ChatTurn[];
  subscribe(listener: () => void): Unsubscribe;
  /** Adds a turn. Persists it unless it is a user turn with `kept: false`. Applies the cap. */
  append(turn: ChatTurn): Promise<void>;
  /** true: persists a held user turn ("Keep this message"). false: removes a persisted user turn from storage and holds it. */
  setKept(turnId: Id, kept: boolean): Promise<void>;
  /**
   * Sets `localOnly: true` on a user turn, held or stored (9.6 step 1: "marks the user turn `localOnly`"):
   * it is then never sent and never replayed. One-way: there is no way to clear it. An unknown id or a
   * companion turn is a no-op.
   */
  markLocalOnly(turnId: Id): Promise<void>;
  /** Marks a companion turn as reported (10.9). */
  markReported(turnId: Id): Promise<void>;
  /** Forgets every held user turn. Called when Talk closes and by the `crisis.unsafe` card's [Leave this screen]. */
  discardHeld(): void;
  /** Clears one stored day ('YYYY-MM-DD') or everything (9.5 "clearable per day or entirely"). */
  clearDay(day: string): Promise<void>;
  clearAll(): Promise<void>;
  /** R-LOG-6 "Trim chat history": drops the oldest stored days until at most `keepTurns` turns remain. */
  trim(keepTurns: number): Promise<void>;
}
