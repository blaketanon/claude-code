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
 * Time since a stamped event. A stamp that lies AHEAD of `now` (written while the device clock was ahead,
 * then corrected) is treated as long ago: waiting for the clock to catch up would withhold a check or a
 * screen for as long as the clock was wrong, which is the less careful reading. Bounded by R-T5's 48 hours.
 */
function elapsedMs(nowMs: number, at: string): number {
  const gap = nowMs - Date.parse(at);
  return gap < 0 ? Number.POSITIVE_INFINITY : gap;
}

/**
 * R-BC-2 and the quiet-window repeat of 10.4.
 *   (a) Stop moment: while `bodyCheckWatch` holds and no `body_check {context: 'stop_moment'}` exists since
 *       the current `stopStart`, the "If you're stopping now" screen and then the check are owed. The full
 *       screen is skipped only for the `logged_no_alcohol` context when it was shown for that context in the
 *       last 7 days; the check itself is never skipped.
 *   (b) Watch: on every later day of the watch, at the first open at least 6 hours after the previous check
 *       (of any context), one check with context `watch`.
 *   (c) No mode and no clinician-contact term appears anywhere in this function.
 *   (d) The repeat (10.4, "Quiet window": "the screen above repeated once at the first open at least 6 hours
 *       later"). Once the stop-moment check is done, and while exactly ONE showing of the screen is recorded
 *       since `stopStart`, the screen is owed once more from 6 hours after that showing: with its context
 *       (the onboarding wording is the `logged_no_alcohol` one), in every context, on the stop day as well
 *       as later. It is decided on its own, so `showStoppingNowScreen` can be true while `due` is null (a
 *       repeat with no check owed) or 'watch' (the repeat, then the watch check). Recording the repeat
 *       (`recordStoppingNowSeen`) makes it two showings, which ends it. The 7-day limit of (a) is a limit on
 *       opening the screen for a NEW stop; it does not cancel the repeat of a screen this stop did show.
 */
export const bodyCheckDue: BodyCheckDue = ({ state, events, now }) => {
  const stopStart = state.flags.stopStart;
  if (!state.flags.bodyCheckWatch || stopStart === null) return NOTHING_DUE;

  const nowMs = Date.parse(now);
  const checks = events.filter(isBodyCheck);
  const context = stoppingContext(events, stopStart);
  const screens = events.filter(isStoppingNowSeen);

  // (a) "at most once in 7 days for the `logged_no_alcohol` context"; every other context always shows it.
  const mayShow = (shown: StoppingNowContext): boolean =>
    shown !== 'logged_no_alcohol' ||
    !screens.some((event) => event.context === 'logged_no_alcohol' && elapsedMs(nowMs, event.at) < STOPPING_NOW_REPEAT_DAYS * MS_PER_DAY);

  const stopMomentDone = checks.some((check) => check.context === 'stop_moment' && check.day >= stopStart);
  if (!stopMomentDone) return { due: 'stop_moment', showStoppingNowScreen: mayShow(context), stoppingNowContext: context };

  // (d) the one repeat of the screen this stop showed
  const screensSinceStop = screens.filter((event) => event.day >= stopStart);
  const shown = screensSinceStop.length === 1 ? screensSinceStop[0] : null;
  const repeatContext: StoppingNowContext | null =
    shown !== null && elapsedMs(nowMs, shown.at) >= BODY_CHECK_MIN_GAP_HOURS * MS_PER_HOUR
      ? shown.context === 'onboarding'
        ? 'logged_no_alcohol'
        : shown.context
      : null;

  // (b) one watch check on each later day, not within 6 hours of the previous check
  const previous = checks.length > 0 ? checks[checks.length - 1] : null;
  const watchDue =
    state.today > stopStart &&
    !checks.some((check) => check.day === state.today) &&
    (previous === null || elapsedMs(nowMs, previous.at) >= BODY_CHECK_MIN_GAP_HOURS * MS_PER_HOUR);

  return { due: watchDue ? 'watch' : null, showStoppingNowScreen: repeatContext !== null, stoppingNowContext: repeatContext };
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
