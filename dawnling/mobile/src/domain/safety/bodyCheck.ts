// Body-check rules (spec 10.5): R-BC-1 (before the 1-day and 3-day ceremonies), R-BC-2 (the stop moment and
// the watch for withdrawal-risk users in every goal mode) and R-BC-3 (always reachable from Help).
// `flags.bodyCheckWatch` and `flags.stopStart` come from domain-journey's derive (R-FLAG-5); this file only
// decides what is owed right now.
// Pure: no react, react-native or expo import.
import { BODY_CHECK_BEFORE_CEREMONY_THRESHOLDS, BODY_CHECK_MIN_GAP_HOURS, STOPPING_NOW_REPEAT_DAYS, ceremonyId } from '@/contracts/constants';
import type { BodyCheckDue } from '@/contracts/ports/rules';
import { BODY_CHECK_EMERGENCY_SIGNS, BODY_CHECK_MILDER_SIGNS } from '@/contracts/safetyCards';
import type { BodyCheckEmergencySign, BodyCheckMilderSign, BodyCheckOutcome } from '@/contracts/safetyCards';
import type { EventOf, JourneyEvent, LocalDay } from '@/contracts/types';

type StoppingNowContext = Exclude<EventOf<'stopping_now_seen'>['context'], 'onboarding'>;

const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;
const NOTHING_DUE: ReturnType<BodyCheckDue> = { due: null, showStoppingNowScreen: false, stoppingNowContext: null };

const isBodyCheck = (event: JourneyEvent): event is EventOf<'body_check'> => event.type === 'body_check';
const isStoppingNowSeen = (event: JourneyEvent): event is EventOf<'stopping_now_seen'> => event.type === 'stopping_now_seen';

/**
 * The day the withdrawal-risk flag was last switched on: a safety check whose outcome has the flag, or a
 * latched `risk_flag_set`, after a time at which the flag was off (R-TRI-13). null when the log never set it.
 */
function flagSetDay(events: readonly JourneyEvent[]): LocalDay | null {
  let on = false;
  let since: LocalDay | null = null;
  for (const event of events) {
    const next: boolean = event.type === 'safety_check_completed' ? event.outcome.withdrawalRisk : event.type === 'risk_flag_set' ? true : on;
    if (next && !on) since = event.day;
    if (!next) since = null;
    on = next;
  }
  return since;
}

/** The context of the "If you're stopping now" screen for the current stop (10.4). */
function stoppingContext(events: readonly JourneyEvent[], stopStart: LocalDay): StoppingNowContext {
  let choice: EventOf<'stopping_choice'> | null = null;
  for (const event of events) if (event.type === 'stopping_choice' && event.day === stopStart) choice = event;
  if (choice?.choice === 'already_spoke') return 'clinician_plan';
  if (choice?.choice === 'stopping_anyway') return 'chose_to_stop';
  const setOn = flagSetDay(events);
  // R-FLAG-8: the flag arrived after the stop had begun.
  if (setOn !== null && setOn > stopStart) return 'flag_set_while_stopped';
  return 'logged_no_alcohol';
}

/**
 * R-BC-2.
 *   (a) Stop moment: while `bodyCheckWatch` holds and no `body_check {context: 'stop_moment'}` exists since
 *       the current `stopStart`, the "If you're stopping now" screen and then the check are owed. The full
 *       screen is skipped only for the `logged_no_alcohol` context when it was shown for that context in the
 *       last 7 days; the check itself is never skipped.
 *   (b) Watch: on every later day of the watch, at the first open at least 6 hours after the previous check
 *       (of any context), one check with context `watch`. The screen is repeated once, with the first of
 *       these (10.4, "Quiet window"): only if it was shown at the stop moment, and never as a second
 *       `logged_no_alcohol` showing inside 7 days.
 *   (c) No mode and no clinician-contact term appears anywhere in this function.
 */
export const bodyCheckDue: BodyCheckDue = ({ state, events, now }) => {
  const stopStart = state.flags.stopStart;
  if (!state.flags.bodyCheckWatch || stopStart === null) return NOTHING_DUE;

  const nowMs = Date.parse(now);
  const checks = events.filter(isBodyCheck);
  const context = stoppingContext(events, stopStart);
  const screensSinceStop = events.filter(isStoppingNowSeen).filter((event) => event.day >= stopStart);

  // (a) "at most once in 7 days for the `logged_no_alcohol` context"; every other context always shows it.
  const mayShow = (shown: StoppingNowContext): boolean =>
    shown !== 'logged_no_alcohol' ||
    !events.some(
      (event) => isStoppingNowSeen(event) && event.context === 'logged_no_alcohol' && nowMs - Date.parse(event.at) < STOPPING_NOW_REPEAT_DAYS * MS_PER_DAY
    );

  const stopMomentDone = checks.some((check) => check.context === 'stop_moment' && check.day >= stopStart);
  if (!stopMomentDone) return { due: 'stop_moment', showStoppingNowScreen: mayShow(context), stoppingNowContext: context };

  if (state.today <= stopStart) return NOTHING_DUE;
  if (checks.some((check) => check.day === state.today)) return NOTHING_DUE;
  const previous = checks.length > 0 ? checks[checks.length - 1] : null;
  if (previous !== null && nowMs - Date.parse(previous.at) < BODY_CHECK_MIN_GAP_HOURS * MS_PER_HOUR) return NOTHING_DUE;
  // The one repeat shows the screen the stop moment showed (the onboarding wording is the `logged_no_alcohol` one).
  const shownAtStop = screensSinceStop.length === 1 ? screensSinceStop[0].context : null;
  const repeatContext: StoppingNowContext | null = shownAtStop === null ? null : shownAtStop === 'onboarding' ? 'logged_no_alcohol' : shownAtStop;
  const repeatScreen = repeatContext !== null && mayShow(repeatContext);
  return { due: 'watch', showStoppingNowScreen: repeatScreen, stoppingNowContext: repeatScreen ? repeatContext : null };
};

/**
 * R-BC-1: the body check that comes immediately before the 1-day and 3-day ceremonies, for every user who
 * receives them. Returns its context ('h24' for the 1-day ceremony, 'd3' for the 3-day one), or null when
 * the ceremony is another one or the check was already done on or after the day the ceremony became pending.
 */
export function bodyCheckBeforeCeremony(input: {
  ceremony: string;
  events: readonly JourneyEvent[];
  /** `JourneyState.today`. */
  today: LocalDay;
}): 'h24' | 'd3' | null {
  const ref = ceremonyId.parse(input.ceremony);
  if (ref === null || ref.kind !== 'stretch' || !BODY_CHECK_BEFORE_CEREMONY_THRESHOLDS.includes(ref.days)) return null;
  const context = ref.days === 1 ? 'h24' : 'd3';
  const done = input.events.some((event) => isBodyCheck(event) && event.context === context && event.day >= ref.chapterStart && event.day <= input.today);
  return done ? null : context;
}

/** 10.5 outcome table: any emergency sign wins; otherwise any milder sign; otherwise none. */
export function bodyCheckOutcome(ticked: readonly (BodyCheckEmergencySign | BodyCheckMilderSign)[]): BodyCheckOutcome {
  if (ticked.some((sign) => (BODY_CHECK_EMERGENCY_SIGNS as readonly string[]).includes(sign))) return 'emergency';
  if (ticked.some((sign) => (BODY_CHECK_MILDER_SIGNS as readonly string[]).includes(sign))) return 'milder';
  return 'none';
}

/** The two booleans a `body_check` event records for a set of ticked signs. */
export function bodyCheckEventFlags(ticked: readonly (BodyCheckEmergencySign | BodyCheckMilderSign)[]): { emergencySign: boolean; milderSign: boolean } {
  return {
    emergencySign: ticked.some((sign) => (BODY_CHECK_EMERGENCY_SIGNS as readonly string[]).includes(sign)),
    milderSign: ticked.some((sign) => (BODY_CHECK_MILDER_SIGNS as readonly string[]).includes(sign)),
  };
}
