// The log as the rules read it (spec 8.1, R-TRI-13, R-DAY-4, R-PAUSE-1): events in `seq` order, which of them
// are clock-suspect, what `today` is, and the three timelines that come from "configuration" events (goal,
// withdrawal-risk flag, pauses). Everything else in mobile/src/domain is built on this view.
//
// Clock-suspect events (R-T4 / R-T5). An event is suspect when a LATER `clock_confirmed` event's own journey
// day is earlier than the day the event is dated to. "Dated to" is the event's `day`, or the day it reports
// about when that is later (a report made while `today` was held ahead of the device clock). A suspect event
// is never deleted; what the rules do with it:
//   - its day statuses, check-in day and range are ignored (day status, counters, goal days, flags);
//   - a setting it made (goal, safety check, risk flag, stopping choice, pause) still stands, re-based to the
//     day and instant of the `clock_confirmed` that made it suspect, so a goal chosen with the clock a year
//     ahead does not wait a year to apply and a safety card does not keep its flag running for a year;
//   - a suspect `journey_started` keeps the journey started, but its last-drink answer was dated by the wrong
//     clock: it is read as "not given" from the re-based day, so a body-check watch does not end on the
//     confirm tap (R-FLAG-5 (ii));
//   - grants, keepsakes, ceremony marks and high-water marks stay exactly as they are.
import { CLOCK_SUSPECT_BACKWARD_HOURS, CLOCK_SUSPECT_FORWARD_DAYS, GOAL_BEFORE_FIRST_CHOICE, MAX_BACKDATED_DAYS } from '@/contracts/constants';
import type { DeriveInput } from '@/contracts/ports/rules';
import type { EventOf, Goal, GoalMode, JourneyEvent, TriageOutcome } from '@/contracts/types';

import { MS_PER_HOUR, dayIndex, instantMs, journeyDayIndexOfMs } from '../time';

/**
 * The part of `DeriveInput` the view needs. `belowPurchaseAge` (R-TRI-10, data from domain-safety) is read
 * when it is there; a caller that holds only the log (`logRisk`) leaves it out and it counts as false.
 */
export type LogInput = Pick<DeriveInput, 'events' | 'now' | 'tzOffsetMin' | 'rolloverHour'> & Partial<Pick<DeriveInput, 'belowPurchaseAge'>>;

export interface PauseInterval {
  /** First paused day. */
  from: number;
  /** Last paused day (inclusive); Infinity while an "until I return" pause is running. */
  to: number;
}

export interface JourneyStartInfo {
  event: EventOf<'journey_started'>;
  /** The implicit drinking day (R-DAY-3), clamped to MAX_BACKDATED_DAYS before onboarding; null for today / unknown / undisclosed. */
  lastDrinkDay: number | null;
}

export interface LogView {
  /** Deduplicated by id (lowest `seq` kept, R-LOG-3) and in `seq` order. */
  readonly events: readonly JourneyEvent[];
  /** Day index of each event's own `day` (R-T2), by position. */
  readonly dayOf: readonly number[];
  readonly atMs: readonly number[];
  readonly suspect: readonly boolean[];
  /** The event's day, or the day of the `clock_confirmed` that re-based it. */
  readonly effDay: readonly number[];
  readonly effAtMs: readonly number[];
  /** `today` as it stood when the event was written: the running maximum of non-suspect days (R-T4). */
  readonly heldDay: readonly number[];
  readonly indexOfSeq: ReadonlyMap<number, number>;

  readonly nowMs: number;
  readonly tzOffsetMin: number;
  readonly rolloverHour: number;
  /** R-T1 of `now`: the day an event written now would be stamped with. */
  readonly stampDay: number;
  /** R-T4: max(journeyDay(now), latest non-suspect event day). */
  readonly today: number;
  /** Latest non-suspect event day, or null for a log with none. */
  readonly latestDay: number | null;
  /** R-T5. */
  readonly clockSuspect: boolean;
  /**
   * R-GOAL-5: a day is evaluated only when it is before this day: today, or, while clockSuspect, the last
   * trusted day. That day itself had not ended when the last trusted event was written, so it waits for
   * `clock_confirmed` like every later day.
   */
  readonly horizon: number;

  /** The day of the first `journey_started`; before one exists, the day of the first event (today for an empty log). */
  readonly onboardingDay: number;
  /** The `journey_started` in force (the latest non-suspect one), with its implicit drinking day. */
  readonly start: JourneyStartInfo | null;
  /**
   * Not null when the LATEST `journey_started` is clock-suspect: the day it is re-based to (the day of the
   * `clock_confirmed` that made it suspect). Its last-drink answer is dated by a clock that was wrong, so it
   * is read as "not given" from that day (R-FLAG-5 (ii)). An answer of "today" stays what it was: nothing in
   * it suggests a stop, so it gives no day here either.
   */
  readonly suspectStartDay: number | null;
  /** First day the journey knows anything about: the day after the last drink when that is before onboarding, else the onboarding day. */
  readonly firstDay: number;

  /** The goal in force now (the latest `goal_set`), or GOAL_BEFORE_FIRST_CHOICE. */
  readonly goal: Goal;
  /** R-DAY-4: the goal of the latest `goal_set` whose day <= d. */
  goalAt(day: number): Goal;
  modeAt(day: number): GoalMode;
  /** The goal mode in force when the event with this `seq` was written (the latest `goal_set` before it). */
  modeWhenWritten(seq: number): GoalMode;
  /** The `goal_set` events with the day each applies from, in `seq` order. */
  readonly goalChanges: readonly { seq: number; effDay: number; goal: Goal }[];

  /** The latest safety check's outcome, or null. */
  readonly triage: TriageOutcome | null;
  readonly latestSafetyCheck: EventOf<'safety_check_completed'> | null;
  /** R-TRI-13: read from flag events only (safety checks and `risk_flag_set`). */
  withdrawalRiskAt(day: number): boolean;
  /**
   * R-CB-5: no drinking target may be shown on this day. Read like R-TRI-13: the latest safety check on or
   * before the day has `outcome.noDrinkingTargets`; or the purchase-age rule holds now (`belowPurchaseAge`
   * carries no date, so while it holds it covers every day).
   */
  noDrinkingTargetsAt(day: number): boolean;

  readonly pauses: readonly PauseInterval[];
  pausedOn(day: number): boolean;
  /** R-PAUSE-1 at `now`. */
  readonly paused: boolean;
  readonly pausedUntilMs: number | null;

  /** Non-suspect events of one type, in `seq` order, with their positions. */
  each<T extends JourneyEvent['type']>(type: T, visit: (event: EventOf<T>, index: number) => void, includeSuspect?: boolean): void;
}

function datedDay(event: JourneyEvent, ownDay: number): number {
  if (event.type === 'day_reported' || event.type === 'check_in' || event.type === 'lapse_flow') return Math.max(ownDay, dayIndex(event.forDay));
  if (event.type === 'stretch_confirmed') return Math.max(ownDay, dayIndex(event.throughDay));
  return ownDay;
}

function normalise(events: readonly JourneyEvent[]): readonly JourneyEvent[] {
  let ordered = true;
  for (let i = 1; i < events.length; i += 1) {
    if (events[i].seq <= events[i - 1].seq) {
      ordered = false;
      break;
    }
  }
  const sorted = ordered ? events : [...events].sort((a, b) => a.seq - b.seq);
  const seen = new Set<string>();
  let duplicate = false;
  for (const event of sorted) {
    if (seen.has(event.id)) {
      duplicate = true;
      break;
    }
    seen.add(event.id);
  }
  if (!duplicate) return sorted;
  seen.clear();
  return sorted.filter((event) => {
    if (seen.has(event.id)) return false;
    seen.add(event.id);
    return true;
  });
}

export function buildLogView(input: LogInput): LogView {
  const events = normalise(input.events);
  const count = events.length;
  const dayOf: number[] = new Array<number>(count);
  const atMs: number[] = new Array<number>(count);
  const dated: number[] = new Array<number>(count);
  const indexOfSeq = new Map<number, number>();
  for (let i = 0; i < count; i += 1) {
    const event = events[i];
    dayOf[i] = dayIndex(event.day);
    atMs[i] = instantMs(event.at);
    dated[i] = datedDay(event, dayOf[i]);
    indexOfSeq.set(event.seq, i);
  }

  // ---- R-T4: suspect events, re-based day and instant ----
  const suspect: boolean[] = new Array<boolean>(count).fill(false);
  const effDay: number[] = dayOf.slice();
  const effAtMs: number[] = atMs.slice();
  const confirmations: number[] = [];
  let minConfirmedAfter = Infinity;
  for (let i = count - 1; i >= 0; i -= 1) {
    if (minConfirmedAfter < dated[i]) {
      suspect[i] = true;
      // The earliest later confirmation that contradicts this event is the one that re-based it.
      for (let k = confirmations.length - 1; k >= 0; k -= 1) {
        const j = confirmations[k];
        if (dayOf[j] < dated[i]) {
          effDay[i] = effDay[j];
          effAtMs[i] = effAtMs[j];
          break;
        }
      }
    }
    if (events[i].type === 'clock_confirmed') {
      confirmations.push(i);
      if (dayOf[i] < minConfirmedAfter) minConfirmedAfter = dayOf[i];
    }
  }

  // ---- R-T4: today; R-T5: clockSuspect ----
  const nowMs = instantMs(input.now);
  const stampDay = journeyDayIndexOfMs(nowMs, input.tzOffsetMin, input.rolloverHour);
  const heldDay: number[] = new Array<number>(count);
  let latestDay: number | null = null;
  let latestAtMs: number | null = null;
  for (let i = 0; i < count; i += 1) {
    if (!suspect[i]) {
      if (latestDay === null || dayOf[i] > latestDay) latestDay = dayOf[i];
      if (latestAtMs === null || atMs[i] > latestAtMs) latestAtMs = atMs[i];
    }
    heldDay[i] = latestDay === null ? effDay[i] : Math.max(latestDay, effDay[i]);
  }
  const today = latestDay === null ? stampDay : Math.max(stampDay, latestDay);
  const clockSuspect =
    latestDay !== null &&
    latestAtMs !== null &&
    (stampDay - latestDay > CLOCK_SUSPECT_FORWARD_DAYS || nowMs < latestAtMs - CLOCK_SUSPECT_BACKWARD_HOURS * MS_PER_HOUR);
  const horizon = clockSuspect && latestDay !== null ? Math.min(today, latestDay) : today;

  // ---- the journey start (5.6, R-DAY-3) ----
  let firstStart = -1;
  let latestStart = -1;
  let firstTrustedStart = -1;
  let latestTrustedStart = -1;
  for (let i = 0; i < count; i += 1) {
    if (events[i].type !== 'journey_started') continue;
    if (firstStart < 0) firstStart = i;
    latestStart = i;
    if (!suspect[i]) {
      if (firstTrustedStart < 0) firstTrustedStart = i;
      latestTrustedStart = i;
    }
  }
  const onboardingDay =
    firstTrustedStart >= 0 ? dayOf[firstTrustedStart] : firstStart >= 0 ? effDay[firstStart] : count > 0 ? Math.min(effDay[0], today) : today;
  let start: JourneyStartInfo | null = null;
  if (latestTrustedStart >= 0) {
    const event = events[latestTrustedStart] as EventOf<'journey_started'>;
    let lastDrinkDay: number | null = null;
    if (event.lastDrink.kind === 'day') {
      // Nobody can have had their last drink after the moment they said so; at most 3,650 days are backdated.
      lastDrinkDay = Math.min(dayIndex(event.lastDrink.day), dayOf[latestTrustedStart]);
      lastDrinkDay = Math.max(lastDrinkDay, onboardingDay - MAX_BACKDATED_DAYS - 1);
    }
    start = { event, lastDrinkDay };
  }
  const firstDay = start !== null && start.lastDrinkDay !== null && start.lastDrinkDay < onboardingDay ? start.lastDrinkDay + 1 : onboardingDay;
  const lastStart = latestStart >= 0 ? (events[latestStart] as EventOf<'journey_started'>) : null;
  const suspectStartDay = lastStart !== null && suspect[latestStart] && lastStart.lastDrink.kind !== 'today' ? effDay[latestStart] : null;

  // ---- R-DAY-4: goal timeline ----
  const goalChanges: { seq: number; effDay: number; goal: Goal }[] = [];
  // ---- R-TRI-13: flag timeline ----
  const riskEntries: { effDay: number; check: boolean; withdrawalRisk: boolean }[] = [];
  // ---- R-CB-5: "no drinking targets" timeline (safety checks only) ----
  const targetEntries: { effDay: number; noDrinkingTargets: boolean }[] = [];
  let latestSafetyCheck: EventOf<'safety_check_completed'> | null = null;
  // ---- R-PAUSE-1: pause intervals ----
  const pauses: PauseInterval[] = [];
  let open: { from: number; naturalEnd: number; untilMs: number | null } | null = null;
  const closeOpen = (endedOn: number | null): void => {
    if (open === null) return;
    const to = endedOn === null ? open.naturalEnd : Math.min(open.naturalEnd, endedOn - 1);
    if (to >= open.from) pauses.push({ from: open.from, to });
    open = null;
  };
  for (let i = 0; i < count; i += 1) {
    const event = events[i];
    if (event.type === 'goal_set') goalChanges.push({ seq: event.seq, effDay: effDay[i], goal: event.goal });
    else if (event.type === 'safety_check_completed') {
      latestSafetyCheck = event;
      riskEntries.push({ effDay: effDay[i], check: true, withdrawalRisk: event.outcome.withdrawalRisk });
      targetEntries.push({ effDay: effDay[i], noDrinkingTargets: event.outcome.noDrinkingTargets });
    } else if (event.type === 'risk_flag_set') riskEntries.push({ effDay: effDay[i], check: false, withdrawalRisk: true });
    else if (event.type === 'pause_set') {
      closeOpen(heldDay[i]);
      const untilMs = event.until === null ? null : instantMs(event.until);
      const naturalEnd = untilMs === null ? Infinity : journeyDayIndexOfMs(untilMs, event.tzOffsetMin, input.rolloverHour) - 1;
      open = { from: heldDay[i], naturalEnd, untilMs };
    } else if (event.type === 'pause_ended') closeOpen(heldDay[i]);
  }
  const stillOpen = open as { from: number; naturalEnd: number; untilMs: number | null } | null;
  const paused = stillOpen !== null && (stillOpen.untilMs === null || stillOpen.untilMs > nowMs);
  const pausedUntilMs = paused && stillOpen !== null ? stillOpen.untilMs : null;
  closeOpen(null);

  const goal: Goal = goalChanges.length > 0 ? goalChanges[goalChanges.length - 1].goal : GOAL_BEFORE_FIRST_CHOICE;
  const goalAt = (day: number): Goal => {
    for (let i = goalChanges.length - 1; i >= 0; i -= 1) if (goalChanges[i].effDay <= day) return goalChanges[i].goal;
    return GOAL_BEFORE_FIRST_CHOICE;
  };
  const riskCache = new Map<number, boolean>();
  const withdrawalRiskAt = (day: number): boolean => {
    const known = riskCache.get(day);
    if (known !== undefined) return known;
    let result = false;
    for (let i = riskEntries.length - 1; i >= 0; i -= 1) {
      const entry = riskEntries[i];
      if (entry.effDay > day) continue;
      result = entry.withdrawalRisk;
      break;
    }
    riskCache.set(day, result);
    return result;
  };
  const belowPurchaseAge = input.belowPurchaseAge === true;
  const noDrinkingTargetsAt = (day: number): boolean => {
    if (belowPurchaseAge) return true;
    for (let i = targetEntries.length - 1; i >= 0; i -= 1) if (targetEntries[i].effDay <= day) return targetEntries[i].noDrinkingTargets;
    return false;
  };
  const pausedOn = (day: number): boolean => {
    for (const pause of pauses) if (pause.from <= day && day <= pause.to) return true;
    return false;
  };

  return {
    events,
    dayOf,
    atMs,
    suspect,
    effDay,
    effAtMs,
    heldDay,
    indexOfSeq,
    nowMs,
    tzOffsetMin: input.tzOffsetMin,
    rolloverHour: input.rolloverHour,
    stampDay,
    today,
    latestDay,
    clockSuspect,
    horizon,
    onboardingDay,
    start,
    suspectStartDay,
    firstDay,
    goal,
    goalAt,
    modeAt: (day) => goalAt(day).mode,
    modeWhenWritten(seq) {
      for (let i = goalChanges.length - 1; i >= 0; i -= 1) if (goalChanges[i].seq < seq) return goalChanges[i].goal.mode;
      return GOAL_BEFORE_FIRST_CHOICE.mode;
    },
    goalChanges,
    triage: latestSafetyCheck === null ? null : (latestSafetyCheck as EventOf<'safety_check_completed'>).outcome,
    latestSafetyCheck,
    withdrawalRiskAt,
    noDrinkingTargetsAt,
    pauses,
    pausedOn,
    paused,
    pausedUntilMs,
    each(type, visit, includeSuspect = false) {
      for (let i = 0; i < count; i += 1) {
        const event = events[i];
        if (event.type === type && (includeSuspect || !suspect[i])) visit(event as EventOf<typeof type>, i);
      }
    },
  };
}
