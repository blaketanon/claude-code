// Small pure readers over the raw log that more than one module needs and that involve no rule of section 8.
// Anything that decides a day's status, a counter or a flag belongs to domain-journey, not here.
// Pure: no react, react-native or expo import.
import { HEAVY_BUDGET_DAILY_MULTIPLE } from './constants';
import { CARD_ID_BY_CATEGORY, FIRST_LINE_ID_BY_CATEGORY } from './generated/protocol/safety';
import type { CardId } from './generated/protocol/safety';
import { isCutBackEvaluated } from './ports/rules';
import type { TodayReport } from './ports/rules';
import type { LineSlots } from './ports/safety';
import type { OpenCrisis } from './ports/stores';
import type { CompanionInput, EventOf, Grams, JourneyEvent, JourneyEventType, JourneyState, LocalDay, Reason, TriageConfig } from './types';

/** Events of one type, in `seq` order. */
export function eventsOfType<T extends JourneyEventType>(events: readonly JourneyEvent[], type: T): EventOf<T>[] {
  return events.filter((event): event is EventOf<T> => event.type === type);
}

/** The latest event of one type, or null. */
export function latestOfType<T extends JourneyEventType>(events: readonly JourneyEvent[], type: T): EventOf<T> | null {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i];
    if (event.type === type) return event as EventOf<T>;
  }
  return null;
}

/**
 * Mood and craving from the latest check-in made on `today` or about `today` (for `StateNote.moodToday`,
 * `cravingToday`, the read-the-room cap and R-GUARD-6). Both null when there is none.
 */
export function todayReport(events: readonly JourneyEvent[], today: LocalDay): TodayReport {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i];
    if (event.type === 'check_in' && (event.day === today || event.forDay === today)) {
      return { mood: event.mood, craving: event.craving };
    }
  }
  return { mood: null, craving: null };
}

/** True once at least one check-in exists: together with a hatched pet it means onboarding is complete (see README). */
export function hasCheckedIn(events: readonly JourneyEvent[]): boolean {
  return events.some((event) => event.type === 'check_in');
}

/**
 * Where onboarding resumes after the app was closed part-way (3.1). Derived from what exists, so no
 * progress flag is stored: the first step whose result is missing.
 */
export type OnboardingStage = 'age_gate' | 'safety_check' | 'goal' | 'last_drink' | 'hatch' | 'first_check_in' | 'done';
/** Which onboarding results exist in the log. A flat object of booleans, so a hook can select it with `shallowEqual`. */
export interface OnboardingMarkers { safetyCheck: boolean; goal: boolean; started: boolean; checkedIn: boolean }
export function onboardingMarkers(events: readonly JourneyEvent[]): OnboardingMarkers {
  const has = (type: JourneyEventType): boolean => events.some((event) => event.type === type);
  return { safetyCheck: has('safety_check_completed'), goal: has('goal_set'), started: has('journey_started'), checkedIn: has('check_in') };
}
export function onboardingStage(input: {
  ageGatePassed: boolean;
  petHatched: boolean;
  events: readonly JourneyEvent[] | OnboardingMarkers;
}): OnboardingStage {
  if (!input.ageGatePassed) return 'age_gate';
  const markers = Array.isArray(input.events) ? onboardingMarkers(input.events as readonly JourneyEvent[]) : (input.events as OnboardingMarkers);
  if (!markers.safetyCheck) return 'safety_check';
  if (!markers.goal) return 'goal';
  if (!markers.started) return 'last_drink';
  if (!input.petHatched) return 'hatch';
  if (!markers.checkedIn) return 'first_check_in';
  return 'done';
}

/**
 * The root gates of spec 6.1, in order: hydration, storage recovery, the age-gate block, the app lock, a
 * pending age re-check, then onboarding or the tabs. Help stays reachable at every one of them. A build
 * below `minAppVersion` is NOT a gate (R-VER-1). What each gate leaves reachable and where it redirects is in
 * ./routes.ts (`isRouteAllowedAtGate`, `gateRedirect`); components read the current gate with `useRootGate()`.
 */
export type RootGate = 'loading' | 'recovery' | 'blocked' | 'locked' | 'age_recheck' | 'onboarding' | 'app';
export function rootGate(input: {
  hydration: 'pending' | 'ready' | 'recovery';
  gate: { ageGate: 'passed' | 'blocked'; recheckPending: boolean } | null;
  locked: boolean;
  onboarding: OnboardingStage;
}): RootGate {
  if (input.hydration === 'pending') return 'loading';
  if (input.hydration === 'recovery') return 'recovery';
  if (input.gate?.ageGate === 'blocked') return 'blocked';
  if (input.locked) return 'locked';
  if (input.gate?.recheckPending) return 'age_recheck';
  return input.onboarding === 'done' ? 'app' : 'onboarding';
}

/**
 * R-FLAG-4: how the latest scheduled crisis follow-up came about, so the card can open with "How are you
 * doing now?" ('automatic': after a self-harm card) or "Checking in, as you asked." ('requested': the user
 * tapped "Check in with me later"). null when none was ever scheduled; whether one is DUE is
 * `flags.crisisFollowUpDue`.
 *
 * The log never says which card it was (`LoggedCardCategory` is generic on purpose), so the two are told
 * apart by position: `recordCrisisCard` writes `crisis_card_shown` and the automatic `scheduled` event in ONE
 * batch (adjacent `seq`, same `at`), while `requestCrisisFollowUp` writes its `scheduled` event alone, later.
 */
export function crisisFollowUpKind(events: readonly JourneyEvent[]): 'automatic' | 'requested' | null {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i];
    if (event.type !== 'crisis_follow_up' || event.action !== 'scheduled') continue;
    const previous = i > 0 ? events[i - 1] : null;
    const sameBatch = previous !== null && previous.type === 'crisis_card_shown' && previous.seq === event.seq - 1 && previous.at === event.at;
    return sameBatch ? 'automatic' : 'requested';
  }
  return null;
}

/** The `journey_started` event in force: the latest one (5.6: the start can be corrected later; grants are never revoked). */
export function journeyStart(events: readonly JourneyEvent[]): EventOf<'journey_started'> | null {
  return latestOfType(events, 'journey_started');
}

// ---------------------------------------------------------------------------------------------------
// Slots of wire text: which number and which reason a line shows
// ---------------------------------------------------------------------------------------------------

/**
 * The number a `{n}` line shows, and the number the scripted engine tests `n_singular` / `n_plural` with
 * (9.10): for `milestone` the confirmed days of this stretch (`completedStretchDays`), or the on-plan run
 * while a cut-back plan is evaluated (`isCutBackEvaluated`); for `trail_unlock` the show-up days; null for
 * every other moment. One function, so the line that was selected for "1" is never rendered with "2".
 */
export function lineNumberFor(moment: CompanionInput['moment'], journey: Pick<JourneyState, 'goal' | 'week' | 'onPlanRun' | 'completedStretchDays' | 'showUpDays'>): number | null {
  if (moment === 'milestone') return isCutBackEvaluated(journey) ? journey.onPlanRun : journey.completedStretchDays;
  if (moment === 'trail_unlock') return journey.showUpDays;
  return null;
}

/** FNV-1a over UTF-16 code units: a small stable hash for choices that must come out the same on every render. */
function stableHash(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

/**
 * Which of the user's reasons a `{reason}` line quotes (11.1: "one of the user's reasons, verbatim"): a
 * stable choice by `key`, so the same turn shows the same reason on every render while the reasons are
 * unchanged. Reasons with no text are skipped; null when there is none.
 */
export function reasonForLine(reasons: readonly Reason[], key: string): Reason | null {
  const usable = reasons.filter((reason) => reason.text.trim() !== '');
  return usable.length === 0 ? null : usable[stableHash(key) % usable.length];
}

/**
 * THE values to pass to `SafetyKit.renderLine(wireText, slots)` for a companion line: `n` when the text has
 * a `{n}` slot (`lineNumberFor`), `reason` when it has a `{reason}` slot (`reasonForLine`). A slot the line
 * does not have is left out, so the same call works for every line. `key` identifies the showing: the chat
 * turn's id in Talk, otherwise `${lineId}:${journey.today}`.
 *   safety.renderLine(reply.wireText, lineSlotsFor({ wireText: reply.wireText, moment, journey, reasons, key }))
 */
export function lineSlotsFor(input: {
  wireText: string;
  moment: CompanionInput['moment'];
  journey: Pick<JourneyState, 'goal' | 'week' | 'onPlanRun' | 'completedStretchDays' | 'showUpDays'>;
  reasons: readonly Reason[];
  key: string;
}): LineSlots {
  const slots: LineSlots = {};
  if (input.wireText.includes('{n}')) slots.n = lineNumberFor(input.moment, input.journey);
  if (input.wireText.includes('{reason}')) slots.reason = reasonForLine(input.reasons, input.key)?.text ?? null;
  return slots;
}

// ---------------------------------------------------------------------------------------------------
// The open crisis (R-CRISIS-TALK): see `OpenCrisis` in ./ports/stores.ts
// ---------------------------------------------------------------------------------------------------

/**
 * The 'crisis' scope of `recentLineIds` (RECENT_LINE_SCOPES): the opening category's `.first` line id, then
 * the crisis line ids shown since, most recent last. [] when the category is not known: the engine then
 * answers from its neutral lines. Built by the selector only, and only while `flags.crisisActiveUntil !== null`.
 */
export function crisisScopeLineIds(openCrisis: OpenCrisis | null): string[] {
  if (openCrisis === null) return [];
  const first = FIRST_LINE_ID_BY_CATEGORY[openCrisis.category];
  return [first, ...openCrisis.lineIds.filter((id) => id !== first)];
}

/**
 * The card Talk keeps pinned (collapsed) while a crisis is active (R-CRISIS-TALK 5), or null when the
 * category is not known to this process: nothing is pinned then, and the header Help button and the
 * "Help is one tap away" chip are what remain.
 */
export function pinnedCrisisCardId(openCrisis: OpenCrisis | null): CardId | null {
  return openCrisis === null ? null : CARD_ID_BY_CATEGORY[openCrisis.category];
}

// ---------------------------------------------------------------------------------------------------
// R-CB-2: one definition for domain-journey (`checkGoal`) and for `TriageInput.latched.heavyBudget`
// ---------------------------------------------------------------------------------------------------

/** R-CB-2: a weekly cut-back budget of at least 5 x `heavyDailyGrams` (the EFFECTIVE config) latches the withdrawal-risk flag. */
export function isHeavyBudget(weeklyBudgetGrams: Grams, config: Pick<TriageConfig, 'heavyDailyGrams'>): boolean {
  return weeklyBudgetGrams >= HEAVY_BUDGET_DAILY_MULTIPLE * config.heavyDailyGrams;
}
