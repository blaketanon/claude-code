// Small pure readers over the raw log that more than one module needs and that involve no rule of section 8.
// Anything that decides a day's status, a counter or a flag belongs to domain-journey, not here.
// Pure: no react, react-native or expo import.
import type { EventOf, JourneyEvent, JourneyEventType, LocalDay } from './types';
import type { TodayReport } from './ports/rules';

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
