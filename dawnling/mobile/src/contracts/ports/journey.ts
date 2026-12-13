// The log-backed journey as features see it, and the command set that turns a user action into events.
// Implemented by the state module (mobile/src/state); faked in ./fakes. Pure: no react, react-native or expo import.
//
// WHERE THINGS LIVE (so no feature re-implements a rule):
//   - A feature never builds a `grant`, `keepsake_*`, `high_water` or `risk_flag_set` event and never
//     decides a day's status. It calls one command per user action (JourneyCommands below).
//   - The state module implements each command: it builds the action's own events, stamps and appends them
//     in ONE batch (R-LOG-1/2), then appends whatever `journeyRules.dueEvents` says is now owed (grants,
//     keepsakes, high-water marks, latched risk flags) until it returns nothing (R-GROW-1, I-IDEMP).
//   - The rules themselves are pure functions in mobile/src/domain (see ./rules.ts).
//
// WHO RECORDS THE TONIGHT CARD (so the card is counted once and the intoxicated flag is always set):
//   The Tonight card is reached from the check-in's "I'm drinking right now" link, SOS's "I've already had a
//   drink", the last-drink and first-check-in steps of onboarding, the lapse flow's step 2 and Talk's chip.
//   WHOEVER NAVIGATES TO `ROUTES.tonight` (or opens the card as an overlay) RECORDS FIRST, exactly once:
//     await commands.recordCrisisCard({ category: 'drinking_now', layer });   // layer 'device', or 'server' for a server reply
//   and, where the caller knows the day and it is not yet reported as such, also the day itself:
//     await commands.reportDay({ forDay: today, answer: { status: 'drank', grams: null, planned: null, drinkingNow: true }, source });
//   (`startJourney({ lastDrink: { kind: 'today' } })` and a `checkIn` with `drinkingNow: true` already write
//   that report.) The `/tonight` screen and `/help/drinking-now` never record: they only draw the template.
//   Talk records when the reply with `cardIds: ['safety.tonight']` arrives (as for every card id); tapping its
//   dismissible Tonight chip afterwards navigates WITHOUT recording again.
import type {
  ClinicianContact, Craving, EventDraft, EventOf, GateState, Goal, Grams, Id, IsoInstant, JourneyEvent, JourneyState, LastDrink,
  LocalDay, MoodReport, RecoveryAction, RiskCategory, SafetyAnswers, SosTool, SpeciesId, StoppingChoice, TriageOutcome, TriggerTag,
  CountryCode,
} from '../types';
import type { AgeSignalValue, Unsubscribe } from './platform';
import type { DeriveInput } from './rules';

// ---------------------------------------------------------------------------------------------------
// EventLog: the append-only chunked store (R-LOG-1..6). Internal to the state module, specified here so
// its contract suite (./__contract__/eventLog.contract.ts) is shared by the fake and the real repository.
// ---------------------------------------------------------------------------------------------------

/** `appendBatch` was given events whose `seq` does not continue the log, or an id that already exists. */
export class LogSequenceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LogSequenceError';
  }
}

/** R-LOG-1: the log API is `appendBatch(events)`, `readAll()`, `eraseAll()`. There is no update and no delete. */
export interface EventLog {
  /**
   * Appends fully stamped events atomically: all of them or none. `seq` must continue the log without a gap
   * (R-LOG-2), otherwise it rejects with `LogSequenceError` and writes nothing. A `grant` whose `key` already
   * exists in the log makes the whole call reject too: the caller filters duplicates first.
   */
  appendBatch(events: readonly JourneyEvent[]): Promise<void>;
  /** Every event in `seq` order. After a re-open over the same storage it returns the same events (R-LOG-3). */
  readAll(): Promise<JourneyEvent[]>;
  /** Removes the manifest and every chunk. */
  eraseAll(): Promise<void>;
}

// ---------------------------------------------------------------------------------------------------
// JourneyStore
// ---------------------------------------------------------------------------------------------------

export interface AppendResult {
  /** The stamped events that were written, in `seq` order: the drafts first, then everything `dueEvents` added. */
  appended: JourneyEvent[];
  /** The derived state after the append. */
  state: JourneyState;
}

/**
 * The journey: the current derived `JourneyState`, the raw events, and the only way to add to them.
 *
 * Before any event exists the state is that of an empty log (see `DeriveJourneyState`).
 * `getState()` and `getEvents()` return the same reference until something changes, so they can feed
 * `useSyncExternalStore`. State changes when events are appended and when time moves it (rollover, a flag
 * expiring): the implementation re-derives on a timer while the app is open and on `refresh()`.
 */
export interface JourneyStore {
  getState(): JourneyState;
  /** The whole log in `seq` order (calendar, day detail, "Date unsure" list). Never mutate it. */
  getEvents(): readonly JourneyEvent[];
  /**
   * The exact input of the derive that produced `getState()`: the same events, `now`, offset, rollover hour,
   * high-water mirror, EFFECTIVE triage config, purchase-age result and integrity flag. Same reference until
   * the state changes. It is what every other `JourneyRules` function takes (`logRisk`, `weekSummary`,
   * `checkInQuestion`, `confirmableRange`, `lapseContext`, ...), so no module rebuilds it and two modules
   * can never derive from different inputs.
   */
  getDeriveInput(): DeriveInput;
  subscribe(listener: () => void): Unsubscribe;
  /**
   * Stamps the drafts (id, gap-free `seq`, `at` = Clock.now(), zone, offset, `day` = journeyDay(at) by R-T1,
   * `v`: 1) and writes them as one batch, then appends the follow-up events the rules owe. A `grant` draft
   * whose `key` already exists is dropped silently (grants are idempotent by key). Rejects, having written
   * nothing, when a draft fails EventDraftSchema or the write fails (`KvError`).
   *
   * Features do not call this directly: they call a command. It is on the port for the commands, the
   * services and tests.
   */
  appendBatch(drafts: readonly EventDraft[]): Promise<AppendResult>;
  /** Re-derives the state from the log and the current clock, and notifies listeners if it changed. */
  refresh(): void;
}

// ---------------------------------------------------------------------------------------------------
// Command inputs and results
// ---------------------------------------------------------------------------------------------------

/**
 * What the user said about one day (3.2 tap 1). `approximate` and `provisional` are decided by the command,
 * not the caller.
 *
 * THE `provisional` RULE (R-DAY-7), the same in `checkIn`, `reportDay`, the fakes and the test arbitraries:
 *   provisional = status is 'af'  &&  forDay >= journeyDay(at, tzOffsetMin, rolloverHour)
 * where `at`, `tzOffsetMin` are what the event is stamped with: the reported day had not ended on the local
 * clock when the report was written. A `drank` report is never provisional. The comparison is with the
 * event's own `day` (R-T1 of its `at`), NOT with `JourneyState.today`: when `today` is held ahead of the
 * local date (R-T4: westward travel, a clock set back), an alcohol-free report for the held today, or for any
 * day after the event's own day, is still "so far", so it can never start a ceremony before it is confirmed
 * (R-CER-1).
 */
export type DayAnswer =
  /** "Alcohol-free" / "No alcohol so far" / a stepper at 0. */
  | { status: 'af' }
  /** "I drank" / a stepper above 0. `grams` null = no amount given; `planned` only in cut-back mode. */
  | { status: 'drank'; grams: Grams | null; planned: boolean | null; drinkingNow: boolean };

export interface CheckInInput {
  /** The day the check-in is about (R-T3 `primaryDay`): today or yesterday. */
  forDay: LocalDay;
  /** null = "Skip for now" / "Rather not say", or the day already has a report (3.1 step 13). */
  answer: DayAnswer | null;
  mood: MoodReport | null;
  craving: Craving | null;
  /**
   * The optional note (<= 280 characters), ALREADY passed through the lexicon by the caller. null or '' = no
   * note; pass null when the not-saved rule applies and the user did not tap "Keep this message" (10.6 item 8).
   */
  note: string | null;
}
export interface CheckInResult extends AppendResult {
  /** Id of the JournalNote written to UserContent.notes, when a note was saved. */
  noteId: Id | null;
  /** Roots and Bond granted by this check-in (already in `state`). */
  rootsGranted: number;
  bondGranted: number;
}

export interface ReportDayInput {
  forDay: LocalDay;
  answer: DayAnswer;
  /** Where the report came from. 'check_in' is reserved for `checkIn`. */
  source: Exclude<EventOf<'day_reported'>['source'], 'check_in'>;
  /** true for "Start fresh from today" (3.5), which records an approximate drinking day. Default false. */
  approximate?: boolean;
}

/** A goal as the user enters it. For a break the command computes `startDay` (today) and `endsOn`. */
export type GoalInput =
  | { mode: 'getting_ready' }
  | { mode: 'alcohol_free' }
  | { mode: 'break'; lengthDays: 7 | 14 | 30 | 90 }
  | { mode: 'cut_back'; weeklyBudgetGrams: Grams; dryDaysPerWeek: number; perOccasionCapGrams: Grams | null; weekStartsOn: 0 | 1 }
  | { mode: 'tracking' };

export type SetGoalResult =
  | (AppendResult & {
      ok: true;
      goal: Goal;
      /** R-CB-2: the budget set the withdrawal-risk flag (a `risk_flag_set` was appended): show the clinician-first card. */
      heavyBudgetFlagged: boolean;
      /** R-CB-3: the budget is above the country's heavy weekly reference: show the note with this label. */
      aboveHeavyReference: { label: string } | null;
    })
  /** R-CB-1: a budget above the user's own baseline cannot be saved as a cut-back plan. Nothing was written. */
  | { ok: false; reason: 'above_baseline'; baselineGrams: Grams }
  /** R-TRI-6 / R-CB-5: the mode is not in `allowedModes`. Nothing was written. */
  | { ok: false; reason: 'mode_not_allowed' }
  /** R-FLAG-2: no goal-setting while the intoxicated flag is active. Nothing was written. */
  | { ok: false; reason: 'intoxicated' };

export type ConfirmStretchResult =
  | (AppendResult & { ok: true })
  /**
   * R-STR-9. A range is VALID when all three hold, and is rejected with nothing written otherwise:
   *   1. fromDay <= throughDay;
   *   2. fromDay is on or after the start of the current chapter (`state.chapters` last entry);
   *   3. throughDay is before `state.today`: a day that has not ended cannot be confirmed "to the end".
   * Inside a valid range, days that are already alcohol-free are left as they are. Callers pass only the
   * single day of the one-tap row (`CheckInQuestion.confirmDay`) or `journeyRules.confirmableRange(...)`,
   * which is how the range comes to cover only presumed, "so far" and paused-unknown days.
   * When the one-tap day is no longer in the current chapter (a drink was reported for a later day first),
   * the result is 'invalid_range' and the caller confirms it with a later non-provisional report instead
   * (R-DAY-7): `reportDay({ forDay, answer: { status: 'af' }, source: 'correction' })`.
   */
  | { ok: false; reason: 'invalid_range' };

export type ChangeCompanionResult =
  | (AppendResult & { ok: true })
  /** 4.11: at most once every 30 days. */
  | { ok: false; reason: 'too_soon'; allowedFrom: LocalDay };

export interface ReflectionInput {
  /** First day of the reflected week. */
  weekOf: LocalDay;
  /** The three skippable answers, already passed through the lexicon. */
  helped: string | null;
  hard: string | null;
  tryNext: string | null;
  summary: { text: string; origin: 'scripted' | 'ai'; replyId: string | null };
}

export interface AppOpenedResult {
  hoursAway: number | null;
  /** First open after 72 h away (3.5): the pet naps until tapped. */
  napping: boolean;
  /** 7+ days away in alcohol-free or break mode, or returning from a pause (R-PAUSE-4): show /welcome-back. */
  welcomeBack: boolean;
}

// ---------------------------------------------------------------------------------------------------
// JourneyCommands: one command per user action (spec sections 3, 5 and 8)
// ---------------------------------------------------------------------------------------------------

/**
 * Every command resolves after its events are durably appended and the state is re-derived. A storage
 * failure rejects with `KvError` and writes nothing. Comments name the events a command is expected to
 * produce; the implementing module (state) owns the exact mapping and its tests.
 */
export interface JourneyCommands {
  // ---- onboarding (3.1) ----
  /**
   * The safety check is done (onboarding step 6, or a retake). Runs triage at write time (R-TRI-1..13) and
   * appends `safety_check_completed`. At onboarding the first win (+2 Roots, key `first_win`) follows; any
   * "yes" also earns Brave Telling (R-KEEP-3). Clears `UiMemory.safetyCheckDueAfterImport`.
   */
  completeSafetyCheck(answers: SafetyAnswers): Promise<AppendResult & { outcome: TriageOutcome }>;
  /**
   * One of the three unblocked choices (10.4). Appends `stopping_choice`, `clinician_contact` ('planned' for
   * talk_first, 'done' for already_spoke) and `goal_set` (getting_ready for talk_first, otherwise `chosenGoal`).
   */
  recordStoppingChoice(input: { choice: StoppingChoice; chosenGoal: GoalInput }): Promise<AppendResult & { goal: Goal }>;
  /** A goal is chosen or changed (onboarding step 7, You, the weekly review, break-complete). Appends `goal_set`. Switching never costs progress. */
  setGoal(goal: GoalInput): Promise<SetGoalResult>;
  /**
   * "When did you last have a drink?" (step 8, 5.6). Appends `journey_started`; for 'today' also the explicit
   * drinking-day report with `drinkingNow` (R-DAY-3). Pre-install Roots, "Arrived With {n} Days" and quiet
   * stretch keepsakes follow by rule.
   * RE-CALLABLE: correcting the start later in Journey (5.6) calls it again. The LATEST `journey_started`
   * is the one in force (`journeyStart(events)`); the onboarding day stays the day of the FIRST one. Grants
   * already issued are never revoked, and high-water marks keep every shown number from dropping.
   */
  startJourney(input: { lastDrink: LastDrink }): Promise<AppendResult>;
  /** The companion hatches (step 11): writes the Pet store (new seed) and appends the "The Day We Met" keepsake. */
  hatch(input: { species: SpeciesId; name: string }): Promise<AppendResult>;

  // ---- daily loop (3.2, 5.2) ----
  /**
   * The check-in is submitted (tap 3). Appends, atomically: `day_reported` (when `answer` is given;
   * `provisional` by the rule on `DayAnswer`), `check_in`, and the grants that are due. Saves the note to
   * UserContent.notes.
   */
  checkIn(input: CheckInInput): Promise<CheckInResult>;
  /**
   * A day is reported or corrected outside the check-in: the lapse flow's amount row, the catch-up
   * calendar, a correction in Journey, "Start fresh from today", SOS "I've already had a drink", or
   * "That was today" (R-T5). Appends `day_reported` (`provisional` by the rule on `DayAnswer`). Nothing is
   * edited or deleted: the highest `seq` wins (R-DAY-1).
   */
  reportDay(input: ReportDayInput): Promise<AppendResult>;
  /**
   * The user's explicit tap that turns presumed, "so far" or paused days into alcohol-free ones: the one-tap
   * "Yesterday - alcohol-free to the end?" row, "+{p} days to confirm", welcome-back [Yes, all alcohol-free],
   * catch-up [All alcohol-free]. Appends one `stretch_confirmed` range when the range is valid (the three
   * conditions on `ConfirmStretchResult`).
   */
  confirmStretch(input: { fromDay: LocalDay; throughDay: LocalDay }): Promise<ConfirmStretchResult>;
  /** A step of the lapse flow (5.3): 'opened', 'debrief_done', 'debrief_deferred', 'closed'. Appends `lapse_flow`. */
  recordLapseFlow(input: { forDay: LocalDay; step: EventOf<'lapse_flow'>['step'] }): Promise<AppendResult>;
  /**
   * A recovery action is completed (4.3 list): coping exercise, journal note, reason added or edited, reached
   * out, plan written, lapse debrief, safety plan written, one small kind thing. Appends `recovery_action`.
   * `refId` is the id of the content item it produced, if any. (An SOS session and a weekly reflection
   * record their own action: do not call this for them.)
   */
  recordRecoveryAction(input: { action: Exclude<RecoveryAction, 'sos_tool' | 'reflection'>; refId: Id | null }): Promise<AppendResult>;
  /** An SOS session closes (3.3 step 6). Appends `sos_session` and, when a tool was completed, `recovery_action` (sos_tool); a wave stone and Bond follow by rule. */
  completeSosSession(input: { before: number; after: number | null; tools: SosTool[]; trigger: TriggerTag | null }): Promise<AppendResult>;
  /** The tonight-plan follow-up is answered (5.7). Appends `plan_followup`. */
  answerPlanFollowUp(input: { planId: Id; outcome: EventOf<'plan_followup'>['outcome'] }): Promise<AppendResult>;
  /**
   * The weekly reflection is finished (3.4). Writes the Reflection to UserContent, appends the postcard
   * keepsake, `reflection_done` and `recovery_action` (reflection). Returns the new ids.
   */
  completeReflection(input: ReflectionInput): Promise<AppendResult & { reflectionId: Id; postcardKeepsakeId: Id }>;
  /** The user taps or strokes the pet (4.8: Bond +1, up to 3 a day). Appends the Bond grant when one is still available today. */
  recordPetting(): Promise<AppendResult>;

  // ---- safety pathway (10.4, 10.5) ----
  /** "I've done this" / follow-up answers (10.4). Appends `clinician_contact`. Changes copy and one Bond grant only (I-ATTEST). */
  recordClinicianContact(status: ClinicianContact): Promise<AppendResult>;
  /**
   * A RULE-DRIVEN showing of the "If you're stopping now" screen: `/stopping-now` with a context (R-BC-2, the
   * 10.4 repeat, after stopping choice 2 or 3) or onboarding step 9 ('onboarding'). Appends
   * `stopping_now_seen`. Never called for a reference view (Help, `/help/stopping-now`): a showing counts
   * towards the 7-day rule and the one repeat, a reference view must not.
   */
  recordStoppingNowSeen(context: EventOf<'stopping_now_seen'>['context']): Promise<AppendResult>;
  /** The body check was answered (10.5). Appends `body_check`. The caller shows the outcome card. */
  recordBodyCheck(input: { context: EventOf<'body_check'>['context']; emergencySign: boolean; milderSign: boolean }): Promise<AppendResult>;

  // ---- crisis lifecycle (10.6, R-FLAG-3, R-FLAG-4) ----
  /**
   * A safety card was shown, from any layer. Appends `crisis_card_shown` with the GENERIC category
   * (LOGGED_CATEGORY_BY_RISK), adds 1 to the outbox count of the card's group, and for `self_harm` appends
   * `crisis_follow_up` ('scheduled'). For `minor_signal` it also updates `dl/gate`: the time is added to
   * `minorSignalAt`, `recheckPending` is set, and a second signal within 30 days sets `aiPermanentlyOff` (R-AGE-3/4).
   * Call it once per card shown; for `drinking_now` see "Who records the Tonight card" at the top of this file.
   * The automatic `scheduled` event is written in the SAME batch as the `crisis_card_shown` (that is what
   * marks it as automatic: `crisisFollowUpKind`, ../selectors.ts).
   * For one of the five emergency categories it also sets the in-memory `stores.session` `openCrisis`
   * (`openCrisisWith(session, category, now)`, ../defaults.ts): the ONLY place the specific category of an
   * open crisis is held, and never on disk (see `OpenCrisis`, ./stores.ts). That is what lets scripted Talk
   * continue with the right follow-up deck when the card was shown outside Talk.
   */
  recordCrisisCard(input: { category: RiskCategory; layer: EventOf<'crisis_card_shown'>['layer'] }): Promise<AppendResult>;
  /**
   * "Check in with me later" on the `crisis.unsafe` card: the only thing that schedules a follow-up after
   * violence. Appends `crisis_follow_up` ('scheduled') in a batch of its own, which marks it as REQUESTED:
   * its card opens with "Checking in, as you asked." (R-FLAG-4; `crisisFollowUpKind`).
   */
  requestCrisisFollowUp(): Promise<AppendResult>;
  /**
   * The follow-up card is answered or put away. Appends `crisis_follow_up`.
   *   'answered_ok' ("I'm okay for now") also appends `flag_cleared {flag: 'crisis'}` in the same batch
   *     (R-FLAG-3) and sets `session.openCrisis` to null;
   *   'answered_struggling' ends the follow-up; the card's resources stay on screen;
   *   'dismissed' ([Not now]) is a DEFERRAL, not an answer: `flags.crisisFollowUpDue` goes false and turns
   *     true again CRISIS_FOLLOW_UP.dueAfterHours later, until 72 h after the follow-up first became due
   *     (R-FLAG-4 "until answered"). `crisisFollowUpKind` still gives the right opening line.
   */
  answerCrisisFollowUp(answer: 'answered_ok' | 'answered_struggling' | 'dismissed'): Promise<AppendResult>;
  /**
   * "I'm okay - this isn't about me right now" (flag 'crisis'), "Ready for the usual again" (flag
   * 'soft_landing'), or dismissing the Tonight state (flag 'intoxicated'). Appends `flag_cleared`.
   * Clearing 'crisis' also sets `session.openCrisis` to null.
   * The minor-signal flag is cleared only by `GateCommands.submitAgeRecheck`.
   */
  clearFlag(flag: 'soft_landing' | 'crisis' | 'intoxicated'): Promise<AppendResult>;

  // ---- pause (R-PAUSE-1..5) ----
  /** Pause for 7, 30 or 90 days (`until` = the instant it ends) or until I return (`until: null`). Appends `pause_set`. */
  pause(input: { until: IsoInstant | null }): Promise<AppendResult>;
  /** [Resume]. Appends `pause_ended`. No ceremony fires on resume. */
  resume(): Promise<AppendResult>;

  // ---- keepsakes and ceremonies (4.6, 8.6) ----
  /** The user logs a win in their own words. Appends `keepsake_added` (kind user_win, no text) and stores the words in UserContent.keepsakeTexts. */
  logUserWin(input: { words: string }): Promise<AppendResult & { keepsakeId: Id }>;
  /** [Hide this keepsake] / unhide (R-KEEP-5). Appends `keepsake_hidden`; hiding also deletes the keepsake's stored words. */
  setKeepsakeHidden(input: { keepsakeId: Id; hidden: boolean }): Promise<AppendResult>;
  /**
   * A ceremony (or its quiet form) has been shown. Appends `ceremony_seen`.
   * `trail:1` (the door lantern) is owed as soon as the first check-in exists: onboarding's first-check-in
   * step IS that moment (3.1 step 13 "lights the door lantern"), so feature-onboarding calls
   * `markCeremonySeen(ceremonyId.trail(1))` right after its `checkIn`, and Home never offers it again
   * (ONBOARDED_EVENTS ends with that event).
   */
  markCeremonySeen(ceremonyId: string): Promise<AppendResult>;

  // ---- companion (4.11) ----
  /** "Meet a different companion". Appends `pet_changed`, updates the Pet store (species, name, lastChangedOn) and adds the "Trail friends" keepsake. */
  changeCompanion(input: { species: SpeciesId; name: string }): Promise<ChangeCompanionResult>;

  // ---- housekeeping ----
  /** A backup file was saved. Appends `backup_exported` and sets `Settings.lastBackupAt`. Called by `DataService`, not by features. */
  recordBackupExported(kind: 'encrypted' | 'readable'): Promise<AppendResult>;
  /** "Is today {date}?" [Yes] (R-T5). Appends `clock_confirmed`, which re-bases `today`. */
  confirmClock(): Promise<AppendResult>;
  /**
   * The app came to the foreground. Fills the session store, updates `Settings.lastOpenedAt`, grants
   * "return after 3+ days" Bond when due, and appends whatever the rules owe at this moment (R-GROW-1).
   * `session.openCrisis` is carried over while `flags.crisisActiveUntil` is still set and dropped otherwise.
   * Called by the shell on every open; features do not call it.
   */
  noteAppOpened(): Promise<AppOpenedResult>;
}
export type JourneyCommandName = keyof JourneyCommands;

// ---------------------------------------------------------------------------------------------------
// GateCommands: the age gate (10.10). The date of birth is used once, in memory, and never stored.
// ---------------------------------------------------------------------------------------------------

/** A typed date of birth. It exists only as an argument; no implementation may persist or log it. */
export interface DateOfBirth { year: number; month: number; day: number }

export type AgeGateResult =
  | { result: 'passed' }
  /** A typed date under 18, or a platform signal of under 18 (R-AGE-2). `blocked` is set and local data is erased. */
  | { result: 'blocked' }
  /** The typed date is not a real date or is in the future: nothing was stored, ask again. */
  | { result: 'invalid' };

export interface GateCommands {
  /**
   * The age gate is submitted (3.1 step 2). Reads `AgeSignal` ONLY when the jurisdiction is on the list
   * (`safetyRules.ageSignalRequired(region) || e2eAgeSignalRequired(region)`, R-AGE-1) and records
   * 'not_required' without calling the port otherwise; the stricter source wins (R-AGE-2):
   * `safetyRules.evaluateAgeGate({ birth, today, platformSignal, onUnknown: safetyRules.ageSignalUnknownRule(region) })`.
   * A signal of 'unknown' in a listed jurisdiction is stored in `dl/gate.platformSignal`; where counsel's rule
   * for that jurisdiction is 'block' the result is 'blocked', exactly as for a typed date under 18.
   * On 'passed': writes `dl/gate`, `Consents.ageGate` (with the per-band `eligibleFrom` months only) and the
   * region and units in Settings.
   */
  submitAgeGate(input: { birth: DateOfBirth; country: CountryCode; subRegion: string | null }): Promise<AgeGateResult>;
  /**
   * The age re-check gate is answered (R-AGE-3). An adult date clears `recheckPending` and appends
   * `flag_cleared` (minor_signal). A date under 18, or `refused` ([I'd rather not say]), erases all local
   * data and server counters (R-ERASE-1) and sets `blocked`.
   */
  submitAgeRecheck(input: { birth: DateOfBirth } | { refused: true }): Promise<AgeGateResult>;
  /**
   * App start: re-reads the platform signal where required (the same list test as `submitAgeGate`) and acts
   * on 'under_18' as R-AGE-2 says (blocked, local data erased). An 'unknown' reading at app start is only
   * RECORDED in `dl/gate.platformSignal`: it never blocks or erases an install that has already passed the
   * gate, whatever the jurisdiction's `onUnknown` rule (a platform that cannot answer is not evidence of age).
   */
  refreshPlatformSignal(): Promise<{ signal: AgeSignalValue; gate: GateState | null }>;
  /**
   * The user changes country or state (the change-region screen in You; the Help sheet's region switcher is
   * display-only and does not call this). Updates Settings (region, units); the purchase-age rule is
   * recomputed for the new region (R-TRI-10) and feeds `DeriveInput.belowPurchaseAge`. It writes NO event:
   * the rule is read as it stands NOW for the whole log, so while it holds no day of a cut-back plan is
   * evaluated, and when it stops holding (a region change, or the month after the stored one) the plan's
   * logged days inside the 30-day back-credit window are evaluated again.
   */
  changeRegion(input: { country: CountryCode; subRegion: string | null }): Promise<void>;
}
