// Spec 8.7 and 5.5: every flag in `SafetyFlags`, derived from the log and `now`. Pure.
//
// Each `*Until` is non-null ONLY while the flag is active at `now`: expired or cleared reads exactly as if
// it had never been set, so no consumer compares an instant with a clock again.
import {
  ABSTINENCE_MODES, BODY_CHECK_WATCH_DAYS, CRISIS_ACTIVE_HOURS, CRISIS_FOLLOW_UP, EVERY_LOGGED_DAY_MODES, GENTLE_DAY_HOURS, HEAVY_EPISODE,
  INTOXICATED_HOURS, LOGGED_HEAVY_DAILY, QUIET_WINDOW_AF_RUN_DAYS, SOFT_LANDING_HOURS,
} from '@/contracts/constants';
import type { IsoInstant, SafetyFlags, TriageConfig } from '@/contracts/types';

import type { GoalModel } from '../goals/goalDays';
import type { DayModel } from '../journey/dayModel';
import type { LogView } from '../journey/logView';
import { MS_PER_HOUR, dayFromIndex, dayIndex, isoInstant } from '../time';

/** Every flag off: the state of an empty log (a first launch). */
export const NO_FLAGS_SET: SafetyFlags = {
  softLandingUntil: null,
  gentleDayUntil: null,
  intoxicatedUntil: null,
  crisisActiveUntil: null,
  crisisFollowUpDue: false,
  stopStart: null,
  bodyCheckWatch: false,
  quietWindow: false,
  stopPraiseBlocked: false,
  paused: false,
  pausedUntil: null,
  minorSignal: false,
  clockSuspect: false,
  integrityDegraded: false,
};

/** A timed flag: the instant it ends when it is running at `now`, else null. */
function runningUntil(view: LogView, armedAtMs: number | null, hours: number): IsoInstant | null {
  if (armedAtMs === null) return null;
  const untilMs = armedAtMs + hours * MS_PER_HOUR;
  return view.nowMs < untilMs ? isoInstant(untilMs) : null;
}

/**
 * R-FLAG-1 / R-SL-1..3 (soft landing, gentle day), R-FLAG-2 (intoxicated), R-FLAG-3 (crisis), R-FLAG-4
 * (follow-up), R-FLAG-6 (minor signal). A later event of the same kind re-arms or extends; `flag_cleared`
 * ends what was armed before it and nothing armed after it.
 *
 * R-FLAG-4: the follow-up is due "until answered, for at most 72 h". Only the two answers end it. [Not now]
 * (`dismissed`) is a non-answer, and a non-answer never routes to the less careful outcome (10.2): it puts
 * the card away for `dueAfterHours` and the card returns at a later open inside the same 72 hours, so one
 * deferring tap cannot remove the only follow-through after a self-harm card (15.2 R6, D25).
 */
function timedFlags(view: LogView, days: DayModel, goals: GoalModel): Pick<SafetyFlags, 'softLandingUntil' | 'gentleDayUntil' | 'intoxicatedUntil' | 'crisisActiveUntil' | 'crisisFollowUpDue' | 'minorSignal'> {
  let softAt: number | null = null;
  let gentleAt: number | null = null;
  let intoxicatedAt: number | null = null;
  let crisisAt: number | null = null;
  let followUpAt: number | null = null;
  let followUpSnoozedAt: number | null = null;
  let minorSignal = false;
  for (let i = 0; i < view.events.length; i += 1) {
    const event = view.events[i];
    const at = view.effAtMs[i];
    switch (event.type) {
      case 'day_reported': {
        if (event.status !== 'drank') break;
        if (event.drinkingNow) intoxicatedAt = at;
        // R-SL-1: the mode is the one the report was made in. Once armed, only expiry or `flag_cleared`
        // ends it (R-FLAG-1): a goal change afterwards does not. Parity days are included.
        if (ABSTINENCE_MODES.includes(view.modeWhenWritten(event.seq))) softAt = at;
        else if (!view.suspect[i]) {
          // R-SL-2: an over-plan day in evaluated cut-back arms only the gentle day, for as long as the log says it is over plan.
          const forDay = dayIndex(event.forDay);
          if (days.reportOf(forDay) === event && goals.onPlan(forDay) === false) gentleAt = at;
        }
        break;
      }
      case 'crisis_card_shown':
        if (event.category === 'crisis') crisisAt = at;
        else if (event.category === 'drinking_now') intoxicatedAt = at;
        else if (event.category === 'minor_signal') minorSignal = true;
        break;
      case 'crisis_follow_up':
        if (event.action === 'scheduled') {
          followUpAt = at;
          followUpSnoozedAt = null;
        } else if (event.action === 'dismissed') {
          // [Not now]: put away, not answered. Nothing to put away when no follow-up is scheduled.
          if (followUpAt !== null) followUpSnoozedAt = at;
        } else {
          followUpAt = null;
          followUpSnoozedAt = null;
          if (event.action === 'answered_ok') crisisAt = null; // "I'm okay for now" (R-FLAG-3)
        }
        break;
      case 'flag_cleared':
        if (event.flag === 'soft_landing') {
          softAt = null;
          gentleAt = null;
        } else if (event.flag === 'crisis') crisisAt = null;
        else if (event.flag === 'intoxicated') intoxicatedAt = null;
        else minorSignal = false;
        break;
      default:
        break;
    }
  }
  const followUpWaitMs = CRISIS_FOLLOW_UP.dueAfterHours * MS_PER_HOUR;
  const followUpFromMs = followUpAt === null ? null : followUpAt + followUpWaitMs;
  const followUpBackMs = followUpFromMs === null ? null : Math.max(followUpFromMs, followUpSnoozedAt === null ? -Infinity : followUpSnoozedAt + followUpWaitMs);
  return {
    softLandingUntil: runningUntil(view, softAt, SOFT_LANDING_HOURS),
    gentleDayUntil: runningUntil(view, gentleAt, GENTLE_DAY_HOURS),
    intoxicatedUntil: runningUntil(view, intoxicatedAt, INTOXICATED_HOURS),
    crisisActiveUntil: runningUntil(view, crisisAt, CRISIS_ACTIVE_HOURS),
    crisisFollowUpDue:
      followUpFromMs !== null &&
      followUpBackMs !== null &&
      view.nowMs >= followUpBackMs &&
      view.nowMs < followUpFromMs + CRISIS_FOLLOW_UP.maxHours * MS_PER_HOUR,
    minorSignal,
  };
}

/**
 * R-FLAG-5: the first day of the most recent possible stop, read from what the user reports and never from
 * the goal mode. The latest day <= today among:
 *   (i)   a day reported alcohol-free or zero whose previous day was not, with at least `stopWatchPriorDays`
 *         of the 7 days before it drinking or unreported;
 *   (ii)  the day after the last drink given at onboarding, or the onboarding day when it was not given;
 *   (iii) the day of a stopping choice of "already spoke" or "stopping anyway".
 * A `journey_started` that `clock_confirmed` made suspect gave its answer against a wrong clock: it counts as
 * "not given" from the day it is re-based to, like every other setting of a suspect event (R-T4 / R-T5), so
 * a running watch is not lost on the confirm tap.
 */
export function stopStartDay(view: LogView, days: DayModel, stopWatchPriorDays: number): number | null {
  const candidates: number[] = [];
  if (view.start !== null) {
    const lastDrink = view.start.event.lastDrink;
    if (lastDrink.kind === 'day' && view.start.lastDrinkDay !== null) candidates.push(view.start.lastDrinkDay + 1);
    else if (lastDrink.kind === 'unknown' || lastDrink.kind === 'undisclosed') candidates.push(view.onboardingDay);
  }
  if (view.suspectStartDay !== null) candidates.push(view.suspectStartDay);
  view.each(
    'stopping_choice',
    (event, index) => {
      if (event.choice === 'already_spoke' || event.choice === 'stopping_anyway') candidates.push(view.effDay[index]);
    },
    true
  );
  let latest: number | null = null;
  for (const day of candidates) if (day <= view.today && (latest === null || day > latest)) latest = day;
  // (i): only a day later than the other two candidates can change the answer.
  const floor = latest === null ? view.onboardingDay : Math.max(latest + 1, view.onboardingDay);
  for (let day = view.today; day >= floor; day -= 1) {
    if (!days.reportedAlcoholFree(day) || days.knownAlcoholFree(day - 1)) continue;
    let notAlcoholFree = 0;
    for (let back = 1; back <= 7; back += 1) if (!days.knownAlcoholFree(day - back)) notAlcoholFree += 1;
    if (notAlcoholFree >= stopWatchPriorDays) return day;
  }
  return latest;
}

export function deriveFlags(input: { view: LogView; days: DayModel; goals: GoalModel; triageConfig: TriageConfig; integrityDegraded: boolean }): SafetyFlags {
  const { view, days, goals } = input;
  // The contract of `DeriveJourneyState`: an empty log (a first launch) has no flag set.
  if (view.events.length === 0) return { ...NO_FLAGS_SET, integrityDegraded: input.integrityDegraded };

  const today = view.today;
  const mode = view.modeAt(today);
  const withdrawalRisk = view.withdrawalRiskAt(today);
  const stopStart = stopStartDay(view, days, input.triageConfig.stopWatchPriorDays);
  // In EVERY goal mode, and whatever `clinician_contact` says (I-ATTEST): no such event is read anywhere in this file.
  const bodyCheckWatch = withdrawalRisk && stopStart !== null && today - stopStart <= BODY_CHECK_WATCH_DAYS;
  const quietWindow =
    withdrawalRisk &&
    (bodyCheckWatch || (ABSTINENCE_MODES.includes(mode) && days.afRunBefore(today, QUIET_WINDOW_AF_RUN_DAYS) < QUIET_WINDOW_AF_RUN_DAYS));
  // R-REACT-1.
  const stopPraiseBlocked = goals.parity(today) || quietWindow || EVERY_LOGGED_DAY_MODES.includes(mode);

  return {
    ...timedFlags(view, days, goals),
    stopStart: stopStart === null ? null : dayFromIndex(stopStart),
    bodyCheckWatch,
    quietWindow,
    stopPraiseBlocked,
    paused: view.paused,
    pausedUntil: view.pausedUntilMs === null ? null : isoInstant(view.pausedUntilMs),
    clockSuspect: view.clockSuspect,
    integrityDegraded: input.integrityDegraded,
  };
}

/**
 * 5.3 / R-TRI-8a / R-TRI-LIVE, over the last 7 LOGGED days (days on or after onboarding that have a report
 * or lie in a confirmed range): a heavy day is a drinking day with grams >= heavyDailyGrams, and a drinking
 * day with no amount counts too (over-inclusive on purpose). 3 or more = heavy episode; 5 or more = the
 * condition that latches the withdrawal-risk flag.
 */
export function logRiskOf(view: LogView, days: DayModel, heavyDailyGrams: number): { heavyEpisode: boolean; loggedHeavyDaily: boolean } {
  let logged = 0;
  let heavyOrUnknown = 0;
  for (let day = view.today; day >= view.onboardingDay && logged < HEAVY_EPISODE.windowLoggedDays; day -= 1) {
    if (!days.reported(day)) continue;
    logged += 1;
    if (days.statusOf(day) !== 'drank') continue;
    const report = days.reportOf(day);
    const grams = report !== undefined && report.status === 'drank' ? report.grams : null;
    if (grams === null || grams >= heavyDailyGrams) heavyOrUnknown += 1;
  }
  return { heavyEpisode: heavyOrUnknown >= HEAVY_EPISODE.minDays, loggedHeavyDaily: heavyOrUnknown >= LOGGED_HEAVY_DAILY.minDays };
}
