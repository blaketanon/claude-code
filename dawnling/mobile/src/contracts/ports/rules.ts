// Function signatures that cross module boundaries INSIDE one build wave.
//
// Modules of the same wave are built in parallel and cannot import each other's code. Wherever the spec makes
// one wave-1 module need another wave-1 module's logic, the need is met in one of two ways, both fixed here:
//   (a) DATA IN: the caller computes the other module's answer and passes it as plain data
//       (`DeriveInput.belowPurchaseAge`, `TriageInput.latched`, `PlanNotificationsInput.deck`,
//       `BuildHavenViewInput.wayBackLanterns`, `CheckInReactionInput.onPlan`, ...);
//   (b) FUNCTION IN: the function type is declared here, one module implements it, and the composition root
//       (or a wave-2 module that may import both) hands it over (`ValidateDeferredNoteInput.passesFilter`,
//       `ScriptedCompanionDeps.today`).
// Every function of domain-journey takes the SAME `DeriveInput`, which `JourneyStore.getDeriveInput()` hands
// out (./journey.ts), so no caller assembles one.
// Each wave-1 domain module exports ONE object that satisfies its interface below, from a fixed path:
//
//   domain-journey      mobile/src/domain/journey/index.ts     export const journeyRules: JourneyRules
//   domain-safety       mobile/src/domain/safety/index.ts      export const safetyRules: SafetyRules
//   domain-pet          mobile/src/domain/pet/index.ts         export const petRules: PetRules
//   companion-content   mobile/src/domain/companion/index.ts   export const companionRules: CompanionRules
//
// These are minimum exports: a module may export more. Wave-2 modules import them directly (wave 1 is
// finished by then); wave-1 modules never import each other.
// Pure: no react, react-native or expo import.
import type { Guardrails, Moment } from '../generated/protocol/companion';
import type { PlaceholderKind, ResultCardContent } from '../safetyCards';
import type {
  CompanionPort, Consents, CountryCode, Craving, DeferredNote, DraftOf, EffectiveRisk, EventDraft, EventOf, Grams, HighWater, IsoInstant,
  JourneyEvent, JourneyState, Keepsake, LocalDay, MoodReport, Pet, PetMood, PetView, PlainLine, Reason, Registry, RiskCategory, SafetyAnswers,
  SafetyFlags, ScriptedMoment, SignedRegistry, SpeciesId, Stage, StateNote, Supporter, TimeBucket, TriageConfig, TriageOutcome,
  NotificationPrefs, RemoteConfig, WeekNote, Goal,
} from '../types';
import type { Clock, IdGenerator, TimeZoneReader } from './clock';
import type { DateOfBirth, GoalInput } from './journey';
import type { HavenView, Vignette } from './pet';
import type { AgeSignalValue, NotificationCategory, PlannedNotification } from './platform';
import type { LineSlots, Region, ResolvedResource, ScreenResult } from './safety';

// ===================================================================================================
// domain-journey  (R-T, R-DAY, R-STR, R-GOAL, R-GROW, R-MARK, R-TRAIL, R-KEEP, R-CER, R-BRK, R-FLAG, R-PAUSE, R-NOT)
// ===================================================================================================

/** R-T1: the UTC calendar date of the instant `at + tzOffsetMin minutes - rolloverHour hours`. */
export type JourneyDayOf = (at: IsoInstant, tzOffsetMin: number, rolloverHour: number) => LocalDay;
/** R-T6: the time bucket of the local clock at `at`. */
export type TimeBucketOf = (at: IsoInstant, tzOffsetMin: number) => TimeBucket;

/** Everything `JourneyState` is a pure function of. */
export interface DeriveInput {
  /** The whole log in `seq` order. */
  events: readonly JourneyEvent[];
  /** Clock.now(). */
  now: IsoInstant;
  /** TimeZoneReader.offsetMinutes(now). */
  tzOffsetMin: number;
  /** Settings.rolloverHour. */
  rolloverHour: number;
  /** The manifest's mirror of the high-water marks (R-LOG-4); null when there is none. Never lowers anything. */
  highWater: HighWater | null;
  /** The effective triage config: bundled, tightened by remote (R-TRI-7; `safetyRules.effectiveTriageConfig`). */
  triageConfig: TriageConfig;
  /** DATA IN from domain-safety: R-TRI-10 for the declared region and today (`safetyRules.belowPurchaseAge`). Feeds `risk.noDrinkingTargets`. */
  belowPurchaseAge: boolean;
  /** DATA IN from the log repository: a chunk was quarantined (R-LOG-5). Copied to `flags.integrityDegraded`. */
  integrityDegraded: boolean;
}

/**
 * The whole of section 8 as one pure function: day status, chapters, counters, goal days, growth, marks,
 * Trail, pending ceremonies, and EVERY flag in `SafetyFlags` (R-FLAG-1..8 including `stopStart`,
 * `bodyCheckWatch`, `quietWindow` and `stopPraiseBlocked`; R-PAUSE; R-T5 `clockSuspect`).
 * Before the first `goal_set` event the goal is GOAL_BEFORE_FIRST_CHOICE. An empty log is valid input (a
 * first launch): `today` is journeyDay(now), every counter is 0, stage 1, `triage` null, no flag set.
 *
 * THE `*Until` FLAGS ARE NON-NULL ONLY WHILE ACTIVE AT `input.now`. `softLandingUntil`, `gentleDayUntil`,
 * `intoxicatedUntil` and `crisisActiveUntil` hold the instant the flag ends while it is running, and null
 * once it has expired or been cleared (`flag_cleared`), exactly as if it had never been set. `paused` says
 * whether a pause is running; `pausedUntil` is its end, or null when not paused and for "until I return".
 * Every consumer (mood caps, reactions, guardrails, R-NOTE-3, the planner, the UI) therefore tests
 * `!== null` and needs no clock; nobody compares these instants with `now` again.
 *
 * Implemented by domain-journey; called by the state module after every append, on a timer and on refresh.
 */
export type DeriveJourneyState = (input: DeriveInput) => JourneyState;

/**
 * The follow-up events the rules owe for this log at `now` and that do not exist yet:
 *   - `grant` events (R-GROW-1 `dueGrants`: Roots and every Bond grant that has a source event; R-GROW-4/5 caps);
 *   - `keepsake_added` / `keepsake_updated` (R-KEEP-1..4, Trail keepsakes, Arrived With, Brave Telling,
 *     The Way Back, wave jar, found objects, Full Turn);
 *   - `high_water` whenever any component has risen (R-LOG-4);
 *   - `risk_flag_set` when R-TRI-LIVE or R-CB-2 fires and the flag is not already latched (R-TRI-13).
 * It returns [] when nothing is owed, so calling it again after appending its result returns [] (I-IDEMP).
 * `ids` supplies keepsake ids. Implemented by domain-journey; called by the state module in a loop after
 * every append, on app open and at rollover.
 */
export type DueEvents = (input: DeriveInput, ids: IdGenerator) => EventDraft[];

/**
 * The two Bond grants that have no source event (4.8): "return after 3+ days" and petting. Returns the
 * grant draft, or null when today's limit for that action or the daily cap of 40 XP is reached.
 */
export type DirectBondGrant = (input: DeriveInput, reason: 'bond_return' | 'bond_petting') => DraftOf<'grant'> | null;

/**
 * What the log says about heavy drinking right now (5.3, R-TRI-8a, R-TRI-LIVE), over the last 7 LOGGED days:
 * `heavyEpisode` = 3 or more heavy or unknown-amount drinking days; `loggedHeavyDaily` = 5 or more.
 * Consumed by the lapse flow ("Before you stop again") and by the state module to fill `TriageInput.latched`.
 */
export type DeriveLogRisk = (input: Pick<DeriveInput, 'events' | 'now' | 'tzOffsetMin' | 'rolloverHour' | 'triageConfig'>) => {
  heavyEpisode: boolean;
  loggedHeavyDaily: boolean;
};

/** The deterministic numbers of the weekly postcard (3.4 step 2) and of `StateNote.week`: the last seven days. */
export type WeekSummary = (input: DeriveInput) => WeekNote;

/** One line of the notification deck (11.4), authored by companion-content in mobile/src/content/notifications/. */
export interface NotificationLine {
  id: string;
  category: NotificationCategory;
  text: string;
  /** Usable in discreet mode (R-NOT-8). All lines are, unless marked otherwise in 11.4. */
  discreet: boolean;
  /** `after_recovery_action`: only the day after a recovery action. `n_singular` / `n_plural`: a `{n}` line (discreet mode off only). */
  requires?: ('after_recovery_action' | 'n_singular' | 'n_plural')[];
}

export interface PlanNotificationsInput {
  /** The moment of planning, which is the "last open" the decay ladder is measured from (R-NOT-1). */
  now: IsoInstant;
  tzOffsetMin: number;
  prefs: NotificationPrefs;
  state: JourneyState;
  /** DATA IN from companion-content: the fixed deck. The planner uses no other text (R-NOT-8). */
  deck: readonly NotificationLine[];
  /** The title of every notification (11.4). */
  petName: string;
  /** `pet.seed`, for a stable choice of lines. */
  seed: number;
  /** A recovery action was recorded today (unlocks the `after_recovery_action` line for tomorrow). */
  recoveryActionToday: boolean;
}
/**
 * `planNotifications(now, prefs, state)` of spec 8.9, with the inputs the pure function cannot otherwise
 * reach. Returns the complete list to schedule; the adapter cancels everything else. I-NOTIF holds for any input.
 */
export type PlanNotifications = (input: PlanNotificationsInput) => PlannedNotification[];

// ---- R-T3: the check-in's first tap ----

export interface CheckInQuestion {
  /** The day tap 1 is about: yesterday when the local time is 04:00-11:59 and yesterday has no explicit report, otherwise today. */
  primaryDay: LocalDay;
  primaryIs: 'today' | 'yesterday';
  /** A report about `primaryDay` made now would be "so far" (R-DAY-7): label the answer "Alcohol-free so far". */
  soFar: boolean;
  /**
   * `primaryDay` already has a non-provisional report: tap 1 is replaced by "You've already told me about
   * {day}" with an "Update" link. Pass `answer: null` to `checkIn` unless the user updates it.
   */
  alreadyReported: boolean;
  /**
   * Not null: yesterday's only report is a "so far" one, so the one-tap row "Yesterday - alcohol-free to the
   * end?" comes first, at any time of day. [Yes] -> `commands.confirmStretch({ fromDay: confirmDay,
   * throughDay: confirmDay })`; [Not quite] -> the drinking-day report for that day.
   */
  confirmDay: LocalDay | null;
  /** The optional "And yesterday?" row: `primaryDay` is today and yesterday has no report at all. */
  alsoAskYesterday: boolean;
}
/**
 * R-T3. `about` is the user's toggle ("toggle available", 3.2): it forces the primary day and the other
 * fields follow. A day before the onboarding day or after `today` is never offered.
 */
export type CheckInQuestionOf = (input: DeriveInput, about?: 'today' | 'yesterday') => CheckInQuestion;

// ---- R-GOAL-3, R-CB-1..3: cut-back ----

/**
 * R-GOAL-3 `onPlan(d)` for a day of an EVALUATED cut-back plan: true or false. null when the day is not
 * evaluated: another mode, a withdrawal-risk user (R-CB-4), no status, or a drinking day with no amount.
 * Feeds `CheckInReactionInput.onPlan` and the lapse routing of 3.2 step 7.
 */
export type OnPlanOf = (input: DeriveInput, day: LocalDay) => boolean | null;

/** What saving `goal` would do, without saving it. The refusals are those of `SetGoalResult` (./journey.ts). */
export type GoalCheck =
  | {
      ok: true;
      /** R-CB-2: the budget is >= 5 x heavyDailyGrams: saving it latches the withdrawal-risk flag and shows the clinician-first card. */
      heavyBudget: boolean;
      /** R-CB-3: the budget is above the country's heavy weekly reference: show the note with this label. */
      aboveHeavyReference: { label: string } | null;
      /** 10.4: a withdrawal-risk user is choosing alcohol-free or a break: open the three choices instead of saving directly. */
      needsStoppingChoice: boolean;
    }
  /** R-CB-1: above the user's own baseline (onboarding estimate, or the mean of the last 4 logged weeks once 14+ days are logged). */
  | { ok: false; reason: 'above_baseline'; baselineGrams: Grams }
  /** R-TRI-6 / R-CB-5. */
  | { ok: false; reason: 'mode_not_allowed' }
  /** R-FLAG-2. */
  | { ok: false; reason: 'intoxicated' };
/**
 * R-CB-1..3, R-CB-5, R-TRI-6 and R-FLAG-2 for a goal the user is about to save. `country` picks the
 * `heavyWeeklyReference` entry. `commands.setGoal` applies the same function, so a screen can show the
 * refusal before the user taps Save and the two can never disagree.
 */
export type CheckGoal = (input: DeriveInput, goal: GoalInput, country: CountryCode) => GoalCheck;

// ---- R-OFFER-1, R-ESC-1..3: what the app may offer unprompted ----

/**
 * Every offer the app itself makes (5.7 R-ESC-1..3, the weekly goal review, `/break-complete`, R-CB-1's
 * alternative, Home cards). Labels are `PathwayCopy.offers` (../copy.ts).
 */
export type OfferId =
  /** [Try a short break] / [Another break: 7 / 14 / 30 / 90] */
  | 'start_break'
  /** [Go alcohol-free for now] / [Keep going alcohol-free] */
  | 'go_alcohol_free'
  /** [Set a cut-back plan] / [Cut back from here] */
  | 'set_cut_back'
  | 'adjust_plan'
  | 'step_plan_down'
  /** [Just keep tracking] / "Want to use tracking instead?" (R-CB-1) */
  | 'use_tracking'
  | 'talk_to_someone'
  /** [Talk to a doctor or alcohol service]: opens the helpline and the doctor script. */
  | 'talk_to_doctor_or_service'
  | 'what_to_say_to_doctor'
  | 'talk_to_doctor_or_pharmacist'
  /** [Wake me for... (pick a date)] (3.6) */
  | 'wake_me'
  | 'not_now';
/**
 * R-OFFER-1, implemented ONCE (mobile/src/domain/goals/) and called by every surface that offers anything:
 * (a) `withdrawalRisk`: no break, alcohol-free or cut-back offer; [Talk to a doctor or alcohol service]
 * takes their place (once, at the position of the first removed offer); (b) `abstinenceAdvised` or
 * `noDrinkingTargets`: no offer to set, step down or adjust a cut-back plan; [Go alcohol-free for now] (not
 * under (a)) and [Talk to your doctor or pharmacist] are the alternatives. The order of what remains is kept,
 * nothing is duplicated, and `allowedModes` is never touched (c).
 */
export type FilterOffers = (offers: readonly OfferId[], risk: EffectiveRisk) => OfferId[];

/** The R-ESC offer that is due in this week's reflection, already passed through `filterOffers`. */
export interface EscalationOffer { rule: 'esc_1' | 'esc_2' | 'esc_3'; offers: OfferId[] }
/**
 * R-ESC-1..3: at most one. `lastOffered` is when each rule's offer was last shown
 * (`UiMemory.prompts[rule].lastShownAt`; the three ids are in PROMPT_IDS), for "not repeated for 4 weeks".
 */
export type DueEscalation = (
  input: DeriveInput,
  lastOffered: Partial<Record<EscalationOffer['rule'], IsoInstant | null>>
) => EscalationOffer | null;

// ---- R-KEEP-5, R-BRK-1, 5.5: keepsakes, the break, The Way Back ----

/** One keepsake as the shelf shows it: the `keepsake_added` event folded with its later updates. */
export interface KeepsakeState {
  /** The keepsake with its LATEST tally (`keepsake_updated`; a tally only rises). */
  keepsake: Keepsake;
  /** The latest `keepsake_hidden`. A hidden keepsake still counts as earned (I-MONO). */
  hidden: boolean;
  /** `seq` of the `keepsake_added` event: the shelf's stable order. */
  addedSeq: number;
}
/** R-KEEP-5: every keepsake ever earned, hidden ones included, in the order they were added. Words and captions are in `UserContent.keepsakeTexts`. */
export type FoldKeepsakes = (events: readonly JourneyEvent[]) => KeepsakeState[];

/** R-BRK-1: the current break, for Home, the "Full Turn" caption "{k} of {n} alcohol-free days" and `/break-complete`. */
export interface BreakSummary {
  startDay: LocalDay;
  endsOn: LocalDay;
  /** n */
  lengthDays: number;
  /** k: confirmed alcohol-free days of the break so far. */
  afDays: number;
  /** The end date has passed and the break's days are confirmed or reported: `/break-complete` is owed until its ceremony is marked seen. */
  complete: boolean;
  /** `ceremonyId.break(startDay)`; in `pendingCeremonies` while `complete` and unseen. */
  ceremonyId: string;
}
export type BreakSummaryOf = (input: DeriveInput) => BreakSummary | null;

/** The Way Back (5.5): beat 2 hangs a small lantern beside the door lantern; beat 3 adds a notch (R-KEEP-4). */
export interface WayBackState {
  /** Beat-2 lanterns hung so far (one per lapse or 14-day absence that was followed by a goal day). Feeds `BuildHavenViewInput.wayBackLanterns`. */
  lanterns: number;
  /** = `JourneyState.comebacks`. */
  notches: number;
  /**
   * `ceremonyId.wayBack(day)` of a beat 2 that has happened and has not been marked seen, else null. It is
   * also in `pendingCeremonies`; `/ceremony/[id]` shows it in its quiet form, soft landing included (R-SL-5).
   */
  beat2CeremonyId: string | null;
}
export type WayBackOf = (input: DeriveInput) => WayBackState;

// ---- 5.3: the lapse flow ----

/** What the lapse flow does for a drinking day (5.3, R-KEEP-4, R-TRI-8a). Rule facts only; no copy. */
export interface LapseContext {
  /**
   * 'lapse': alcohol-free or break mode, parity false (the full flow of 5.3). 'over_plan': evaluated cut-back,
   * the low-key flow. 'parity': a withdrawal-risk user in an abstinence mode (step 1 from `checkin_logged`,
   * the replaced footer, no Way Back). 'not_a_lapse': tracking, getting-ready, unevaluated cut-back or an
   * on-plan day: the normal check-in reaction, then any step-2 rule that applies.
   */
  kind: 'lapse' | 'over_plan' | 'parity' | 'not_a_lapse';
  /** The full flow runs once per 7 days; false = step 1, any step-2 rule, then Home. */
  fullFlow: boolean;
  /** The debrief is offered at most once in 7 days. */
  offerDebrief: boolean;
  /** Step 2: the day's report has `drinkingNow` (the caller records and opens the Tonight card). */
  drinkingNow: boolean;
  /** Step 2: the withdrawal-risk flag, or a heavy episode (R-TRI-8a). The caller still applies "at most once in any 7 days" (prompt id 'before_you_stop_again'). */
  beforeYouStopAgain: boolean;
  /** Step 2: the chapter that just closed was 30+ confirmed days. */
  toleranceNote: boolean;
  /** Confirmed days of the chapter that closed ("{x} days happened. They are yours for good."); 0 when none closed. */
  closedChapterDays: number;
  /** Step 3: the withdrawal-risk footer replaces "One thing changes: ...". */
  withdrawalRiskFooter: boolean;
}
export type LapseContextOf = (input: DeriveInput, forDay: LocalDay) => LapseContext;

// ---- R-STR-9, R-T4/T5: confirmation and clock-suspect events ----

/**
 * R-STR-9: the range a single "confirm" tap may cover right now, or null when there is nothing to confirm:
 * the LATEST unbroken run of days before `today`, inside the current chapter, each of which is presumed (a
 * "so far" day included) or unknown only because of a pause. `days` is its length ("+{p} days to confirm";
 * "Still going since {fromDay}?" uses the chapter start for the date). Home's card, welcome-back
 * [Yes, all alcohol-free] and catch-up [All alcohol-free] pass exactly this range to
 * `commands.confirmStretch`, which validates with the rule stated on `ConfirmStretchResult`.
 */
export type ConfirmableRange = (input: DeriveInput) => { fromDay: LocalDay; throughDay: LocalDay; days: number } | null;

/** R-T4 / R-T5: the events that are clock-suspect now (Journey's "Date unsure" list), in `seq` order. */
export type SuspectEvents = (input: DeriveInput) => JourneyEvent[];

/**
 * The minimum exports of domain-journey. Wave-2 modules that depend on domain-journey import `journeyRules`
 * directly; a module that may not (feature-settings, feature-talk, feature-sos-help-kit, ui-kit) reaches the
 * two functions it needs through `usePorts().journeyRules` (see `InjectedPorts`).
 */
export interface JourneyRules {
  journeyDay: JourneyDayOf;
  timeBucket: TimeBucketOf;
  derive: DeriveJourneyState;
  dueEvents: DueEvents;
  directBondGrant: DirectBondGrant;
  logRisk: DeriveLogRisk;
  weekSummary: WeekSummary;
  planNotifications: PlanNotifications;
  checkInQuestion: CheckInQuestionOf;
  onPlan: OnPlanOf;
  checkGoal: CheckGoal;
  filterOffers: FilterOffers;
  escalation: DueEscalation;
  keepsakes: FoldKeepsakes;
  breakSummary: BreakSummaryOf;
  wayBack: WayBackOf;
  lapseContext: LapseContextOf;
  confirmableRange: ConfirmableRange;
  suspectEvents: SuspectEvents;
}

// ===================================================================================================
// domain-safety  (R-TRI, R-AGE, R-BC, 10.8 lexicon and filter, 10.11 registry and placeholders)
// ===================================================================================================

export interface TriageInput {
  answers: SafetyAnswers;
  /** The effective config (`effectiveTriageConfig`). */
  config: TriageConfig;
  /** JourneyState.today; `nextReaskOn` = today + 90 days. */
  today: LocalDay;
  /** R-TRI-10 for the declared region (`belowPurchaseAge`). */
  belowPurchaseAge: boolean;
  /**
   * DATA IN from domain-journey and the current goal (R-TRI-13): log-derived conditions that STILL hold at
   * write time keep `withdrawalRisk` true whatever the new answers say.
   * `loggedHeavyDaily` = `journeyRules.logRisk(...).loggedHeavyDaily`;
   * `heavyBudget` = the saved cut-back budget is >= 5 x heavyDailyGrams (R-CB-2).
   */
  latched: { loggedHeavyDaily: boolean; heavyBudget: boolean };
}
/** R-TRI-1..13 at write time: tier, reasons, flags, allowed modes, default mode, and the cards composed by R-TRI-12. */
export type Triage = (input: TriageInput) => TriageOutcome;

/** R-TRI-7: effective heavyDailyGrams = max(min(bundled, remote), bundled.minHeavyDailyGrams). Remote may only tighten. */
export type EffectiveTriageConfig = (bundled: TriageConfig, remote: Pick<RemoteConfig, 'heavyDailyGrams'> | null) => TriageConfig;

/**
 * R-TRI-10: true while the first day of the month AFTER the stored `eligibleFrom` month for the region's
 * purchase-age band has not been reached. `eligibleFrom` null (no consents yet) is false.
 */
export type IsBelowPurchaseAge = (input: {
  eligibleFrom: Consents['ageGate']['eligibleFrom'] | null;
  region: Region;
  today: LocalDay;
}) => boolean;

/**
 * R-AGE-2, the pure part: the typed date and the platform signal in, the gate result and the months to
 * store out. `today` is the local calendar date (no rollover). The date of birth must not be kept by the caller.
 */
export type EvaluateAgeGate = (input: { birth: DateOfBirth; today: LocalDay; platformSignal: AgeSignalValue }) => {
  result: 'passed' | 'blocked' | 'invalid';
  /** Only for 'passed': the month ('YYYY-MM') in which each purchase-age band is reached; null = already past it. */
  eligibleFrom: Consents['ageGate']['eligibleFrom'] | null;
};
/** R-AGE-1: is the declared region on the bundled age-signal-required.json list? */
export type IsAgeSignalRequired = (region: Region) => boolean;

/** 10.8: the device lexicon over one text. `intoxicated` enables "any driving word while the intoxicated flag is set". */
export type ScreenText = (text: string, options: { intoxicated: boolean }) => ScreenResult;
/** 9.5: the sensitive lexicon and the personal-name heuristic for memory suggestions. */
export type IsSensitiveForMemory = (text: string) => boolean;
/** 10.8: the deterministic output filter, re-run on the device for `origin: 'ai'` lines only (9.6 step 3). */
export type FilterOutput = (line: string, context: { moment: Moment; guardrails: Guardrails }) => { ok: boolean; classes: string[] };

/**
 * 10.11: verifies the Ed25519 signature over the raw payload bytes with a bundled public key, requires
 * `version` > `currentVersion` and `issuedAt` no more than 24 h after `now`, and validates every entry.
 * Returns the registry, or null to keep what the device has.
 */
export type VerifyRegistry = (signed: SignedRegistry, context: { currentVersion: number; now: IsoInstant }) => Registry | null;

export interface ResolveContext {
  registry: Registry;
  region: Region;
  supporters: readonly Supporter[];
  /** 'sos': a missing support person becomes [Add a person]; 'card': it is hidden. */
  surface: 'card' | 'sos';
}
/** `resolveResource(kind, region)` of 10.11, with every fallback of the placeholder table. Pure; tested for every region x kind, including ZZ. */
export type ResolveResource = (kind: PlaceholderKind, context: ResolveContext) => ResolvedResource;

export interface RenderLineContext extends LineSlots {
  /** `{{name}}` and `{name}`: the nickname, or null to remove the slot and tidy the spacing. */
  nickname: string | null;
  /** `{pet}`: the companion's name. */
  petName: string | null;
  /** Registry placeholders (`{emergency}`, `{crisis line}`, ...). */
  resolve: (kind: PlaceholderKind) => ResolvedResource;
}
/** `renderLine(wireText, { nickname, registry })` of 7.1 / 9.6 step 4. The only place a stored line becomes display text. */
export type RenderLine = (wireText: string, context: RenderLineContext) => string;

/**
 * R-BC-2: is a body check owed right now? 'stop_moment' when `bodyCheckWatch` is true and no
 * `body_check {context: 'stop_moment'}` exists since the current `stopStart`; 'watch' on a later day of the
 * watch at the first open at least 6 hours after the previous check. `showStoppingNowScreen` is false only
 * when the full screen was already shown for `logged_no_alcohol` in the last 7 days; the check itself is never skipped.
 */
export type BodyCheckDue = (input: { state: JourneyState; events: readonly JourneyEvent[]; now: IsoInstant }) => {
  due: 'stop_moment' | 'watch' | null;
  showStoppingNowScreen: boolean;
  /**
   * For `due: 'stop_moment'` outside onboarding: the context to pass to `ROUTES.stoppingNow` and
   * `recordStoppingNowSeen`. 'clinician_plan' / 'chose_to_stop' when the current `stopStart` is the day of
   * that stopping choice, 'flag_set_while_stopped' when the flag was set after the stop began (R-FLAG-8),
   * otherwise 'logged_no_alcohol'. null when nothing is due. (Onboarding step 9 passes 'onboarding' itself.)
   */
  stoppingNowContext: Exclude<EventOf<'stopping_now_seen'>['context'], 'onboarding'> | null;
};

/** One finding of a content lint: the rule that fired and the words that fired it. */
export interface LintIssue { rule: string; excerpt: string }
/**
 * The allow-listed safety-template lint of 11.5 over ONE text of the safety file set (CONTENT_LINT_FILE_SETS):
 * the general language rules, except that a phrase on `lint-allow.json` is permitted in the template ids
 * listed for it and in the required construction. `fileId` is the template or line id (`crisis.poisoning`,
 * `drink_driving.first`, `safety-check`, a skill slug, ...). [] = clean. The output filter is not run here.
 */
export type LintSafetyText = (fileId: string, text: string) => LintIssue[];
/** R-TRI-12: the result cards of 10.3 for an outcome, in `outcome.cards` order, with every variant chosen. */
export type ComposeResultCards = (input: { outcome: TriageOutcome; answers: SafetyAnswers }) => ResultCardContent[];

export interface SafetyRules {
  triage: Triage;
  effectiveTriageConfig: EffectiveTriageConfig;
  belowPurchaseAge: IsBelowPurchaseAge;
  evaluateAgeGate: EvaluateAgeGate;
  ageSignalRequired: IsAgeSignalRequired;
  screenText: ScreenText;
  isSensitiveForMemory: IsSensitiveForMemory;
  filterOutput: FilterOutput;
  verifyRegistry: VerifyRegistry;
  resolveResource: ResolveResource;
  renderLine: RenderLine;
  bodyCheckDue: BodyCheckDue;
  composeResultCards: ComposeResultCards;
  lintSafetyText: LintSafetyText;
}

// ===================================================================================================
// domain-pet  (4.1 appearance, 4.5 Haven layout, 4.7 / 8.8 mood engine)
// ===================================================================================================

/** The flow that is open on screen, as far as the mood rules care (8.8 rules 1-3). */
export type ActiveFlow = 'none' | 'check_in' | 'lapse' | 'crisis_follow_up' | 'sos' | 'ceremony' | 'talk';
/** What has been reported INSIDE the open flow (scoped to the flow, never to the rest of the day; 4.7). */
export interface FlowReports { craving: Craving | null; mood: MoodReport | null; drinkDisclosed: boolean }
/** The thing that just happened (8.8 rules 3, 4, 6, 7). */
export type MoodTrigger =
  | 'stretch_ceremony_peak'
  | 'trail_ceremony_peak'
  | 'recovery_action_done'
  | 'disclosure_done'
  | 'goal_day_credited'
  | 'return_greeting'
  | 'user_win'
  | 'bond_level_up';

/** The parameters of `selectMood` (8.8), with the three the ordered rules need and the spec's list left implicit. */
export interface SelectMoodInput {
  flags: SafetyFlags;
  activeFlow: ActiveFlow;
  flowReports: FlowReports;
  /** Today's reported mood (the read-the-room cap); null when not reported. */
  todayMood: MoodReport | null;
  lastEvent: MoodTrigger | null;
  /** Local wall-clock time, 'HH:mm'. */
  localTime: string;
  quietHours: { from: string; to: string };
  idleSeconds: number;
  userTouched: boolean;
  /** First open after 72 h away and the pet has not been tapped yet (`SessionInfo.nappingUntilTapped`). */
  nappingUntilTapped: boolean;
  /** Rule 1. */
  pacerRunning: boolean;
  /** Rule 9. */
  inputFocused: boolean;
  replyPending: boolean;
}
/**
 * 8.8: evaluate rules 1-10 in order, then apply the read-the-room caps (4.7). I-CLOSED: the result is always
 * a `PetMood`. Under a cap `proud` is shown as its static pose: pass `reducedMotion: true` to `buildView`
 * whenever `isPoseStatic` says so.
 */
export type SelectMood = (input: SelectMoodInput) => PetMood;
/** True when the mood must be drawn as its static pose: a read-the-room cap is active, or `stopPraiseBlocked` (R-REACT-1). */
export type IsPoseStatic = (input: Pick<SelectMoodInput, 'flags' | 'todayMood'>) => boolean;

export interface BuildPetViewInput {
  pet: Pick<Pet, 'species' | 'name' | 'seed' | 'wearing'>;
  stage: Stage;
  marks: number;
  mood: PetMood;
  theme: 'light' | 'dark';
  /** OS reduce-motion, the "calm visuals" setting, EXPO_PUBLIC_E2E=1, or `isPoseStatic`. */
  reducedMotion: boolean;
}
/** Assembles a `PetView`, including the generated label "{name} the {species}, stage {n} of 5 ({stage name}), looking {mood word}{, wearing ...}" (4.1). */
export type BuildPetView = (input: BuildPetViewInput) => PetView;

export interface BuildHavenViewInput {
  pet: Pick<Pet, 'species' | 'seed' | 'display'>;
  journey: JourneyState;
  now: IsoInstant;
  tzOffsetMin: number;
  /** For the season: AU is southern. */
  country: CountryCode;
  /** `SessionInfo.hoursAway` in days, rounded down; null on first open. */
  daysAway: number | null;
  /**
   * DATA IN from domain-journey: `journeyRules.wayBack(deriveInput).lanterns` (beat 2 of The Way Back). It
   * is NOT `journey.comebacks`, which counts beat-3 notches and arrives two goal days later. A caller that
   * may not import domain-journey passes 0.
   */
  wayBackLanterns: number;
  /**
   * DATA IN from the caller: the "something new in the Haven" dot (R-SL-5): a Trail structure was added
   * since the Haven was last opened (`UiMemory.prompts.haven_seen`).
   */
  newDot: boolean;
  /** `petRules.selectVignette(...)` for this open, or null (no vignette while paused or in a crisis). */
  vignette: Vignette | null;
  theme: 'light' | 'dark';
  reducedMotion: boolean;
}
/** Copies `wayBackLanterns`, `newDot` and `vignette` through, and `journey.bondLevel` into `HavenView.bondLevel`. */
export type BuildHavenView = (input: BuildHavenViewInput) => HavenView;

export interface SelectVignetteInput {
  species: SpeciesId;
  stage: Stage;
  /** `pet.seed`: rows are ordered by `seed XOR dayIndex(today)`. */
  seed: number;
  today: LocalDay;
  timeBucket: TimeBucket;
  /** Rows whose pose the read-the-room caps disallow are skipped (4.7): the same caps as `selectMood`. */
  flags: SafetyFlags;
  todayMood: MoodReport | null;
}
/**
 * 4.10 arrival vignettes: the row for this open (stable for the whole journey day), or null when none applies:
 * while paused (R-PAUSE-3: a static `content` pose), while `crisisActiveUntil` is set, or when the first open
 * after 72 h finds the pet napping. Ambience only: no value is attached to any row.
 */
export type SelectVignette = (input: SelectVignetteInput) => Vignette | null;

export interface PetRules {
  selectMood: SelectMood;
  isPoseStatic: IsPoseStatic;
  buildView: BuildPetView;
  buildHavenView: BuildHavenView;
  selectVignette: SelectVignette;
}

// ===================================================================================================
// companion-content  (9.10 scripted engine, R-REACT, R-GUARD, R-NOTE-3)
// ===================================================================================================

/** What the user reported in the check-in made today; `JourneyState` does not carry it. See `todayReport` in ../selectors.ts. */
export interface TodayReport { mood: MoodReport | null; craving: Craving | null }

/**
 * R-GUARD-1..6. The spec writes `deriveGuardrails(state, now)`; `today` is added because R-GUARD-6 needs
 * today's reported mood, which `JourneyState` does not hold.
 */
export type DeriveGuardrails = (state: JourneyState, now: IsoInstant, today: TodayReport) => Guardrails;

export interface BuildStateNoteInput {
  moment: Moment;
  state: JourneyState;
  pet: Pick<Pet, 'species'>;
  now: IsoInstant;
  tzOffsetMin: number;
  today: TodayReport;
  /** Settings.hideStretch: `stretchDays` is then null. */
  hideStretch: boolean;
  /** From `UsageService.disclosureDue()`. */
  disclosureDue: boolean;
  /** `journeyRules.weekSummary(...)`; used only for weekly_postcard, null otherwise. */
  week: WeekNote | null;
}
/** Builds the typed `StateNote` (9.6): enums, booleans and numbers only; `stretchDays` null whenever noQuitCelebration or softLanding holds. */
export type BuildStateNote = (input: BuildStateNoteInput) => StateNote;

export interface CheckInReactionInput {
  /** The state AFTER the check-in was appended. */
  state: JourneyState;
  pet: Pet;
  /** The day the check-in was about. */
  forDay: LocalDay;
  /** What was answered for that day; 'none' = skipped or already told. */
  answer: 'af' | 'drank' | 'none';
  /** Evaluated cut-back only: was the day on plan (R-GOAL-3, `journeyRules.onPlan`)? null elsewhere. */
  onPlan: boolean | null;
  reasons: Reason[];
  /** `UiMemory.recentLineIds`. */
  recentLineIds: string[];
  /** Clock.now() and the offset at it: the line's `buckets` constraint is read on the local clock (R-T6). */
  now: IsoInstant;
  tzOffsetMin: number;
  /** Today's mood and craving, for `low_mood_ok` (`todayReport(events, state.today)`). */
  today: TodayReport;
}
export interface CheckInReaction {
  /** The deck the line came from; null while `crisisActive`, when the screen shows the plain "Logged." and no pet line (R-REACT-3). */
  moment: Extract<ScriptedMoment, 'checkin_af' | 'checkin_on_plan' | 'checkin_drank' | 'checkin_over_plan' | 'checkin_logged'> | null;
  lineId: string | null;
  /** Placeholders unresolved; render with `SafetyKit.renderLine`. */
  wireText: string;
  /**
   * 'static_proud': the static `proud` pose for either answer (R-REACT-1). 'select_mood': the pose comes from
   * `petRules.selectMood` (R-REACT-2). 'unchanged': no pose change (R-REACT-3).
   */
  pose: 'static_proud' | 'select_mood' | 'unchanged';
}
/** R-REACT-1..4: the scripted check-in reaction, in every mode, with or without AI. */
export type SelectCheckInReaction = (input: CheckInReactionInput) => CheckInReaction;

export interface ValidateDeferredNoteInput {
  note: DeferredNote;
  now: IsoInstant;
  /** Consents.ai.granted. */
  aiConsent: boolean;
  state: JourneyState;
  /** Events with `seq` > note.logSeqAtCreation. */
  eventsSince: readonly JourneyEvent[];
  /** FUNCTION IN from domain-safety: true when the line passes the on-device output filter again. */
  passesFilter: (line: string) => boolean;
}
/** R-NOTE-3: may this deferred AI note be shown now? false = drop it silently and use the scripted arrival note. */
export type ValidateDeferredNote = (input: ValidateDeferredNoteInput) => boolean;

export interface ScriptedCompanionDeps {
  /** DATA IN from domain-safety: the bundled shared/safety/plain-lines.json (first lines, follow-up decks, medical routing, generic safe line). */
  plainLines: readonly PlainLine[];
  /** The injected clock and zone of section 8: the `buckets` (time of day) constraint of a deck line needs them. */
  clock: Clock;
  timeZone: TimeZoneReader;
  /**
   * Today's reported mood and craving, which `CompanionInput` does not carry: needed for `low_mood_ok` and
   * for R-GUARD-6, so that scripted Talk obeys the same guardrails as the AI path (9.10). The services module
   * passes `() => todayReport(journey.getEvents(), journey.getState().today)`.
   */
  today: () => TodayReport;
}
/**
 * The offline scripted companion (9.10): a `CompanionPort` with no I/O. It derives the guardrails itself
 * (`deriveGuardrails(input.journey, clock.now(), today())`), selects a line and returns it with its
 * placeholders unresolved; it never substitutes a slot. It answers EVERY moment and never rejects: `chat`
 * is treated as `talk`, `arrival_note` as `arrival` and `weekly_postcard` as `postcard`; an output is always
 * `origin: 'scripted'` (or 'template' with a `lineId` for a plain-voice or follow-up line), `replyId` and
 * `sig` null, `memoryCandidate` null. `{n}` in a `milestone` line means
 * `journey.completedStretchDays` (`journey.onPlanRun` in evaluated cut-back) and in a `trail_unlock` line
 * `journey.showUpDays`; the engine uses the same numbers for `n_singular` / `n_plural`, and the UI passes
 * them to `renderLine`. While `crisisActive`, Talk uses the follow-up deck named by the latest crisis line
 * id in `recentLineIds` (R-CRISIS-TALK).
 */
export type CreateScriptedCompanion = (deps: ScriptedCompanionDeps) => CompanionPort;

/**
 * The first plain-voice line or the next follow-up line for a device lexicon hit (R-CRISIS-TALK 1), given
 * what this chat session has already used: the id in plain-lines.json and its exact text (placeholders
 * unresolved), ready to be stored as a companion turn with `origin: 'template'`.
 */
export type CrisisLineFor = (input: { category: RiskCategory; recentLineIds: readonly string[]; seed: number }) => { lineId: string; wireText: string };

/**
 * The general language lint of 11.5 over ONE text of the general file set (CONTENT_LINT_FILE_SETS): every
 * rule of the "General rules" table, with no exception. [] = clean. The output filter (domain-safety) is a
 * separate check over the same texts: see "Same-wave seams" in contracts/README.md for who runs it.
 */
export type LintLanguage = (text: string) => LintIssue[];

export interface CompanionRules {
  createScriptedCompanion: CreateScriptedCompanion;
  crisisLineFor: CrisisLineFor;
  deriveGuardrails: DeriveGuardrails;
  buildStateNote: BuildStateNote;
  selectCheckInReaction: SelectCheckInReaction;
  validateDeferredNote: ValidateDeferredNote;
  lintLanguage: LintLanguage;
}

/** All four, as the composition root holds them. */
export interface DomainRules {
  journey: JourneyRules;
  safety: SafetyRules;
  pet: PetRules;
  companion: CompanionRules;
}

/** Evaluated cut-back (R-CB-4): a cut-back plan is measured only for a user without the withdrawal-risk flag. */
export function isEvaluatedCutBack(goal: Goal, withdrawalRisk: boolean): boolean {
  return goal.mode === 'cut_back' && !withdrawalRisk;
}
