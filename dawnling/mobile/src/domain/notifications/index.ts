// Spec 8.9: `planNotifications` returns the complete list of local notifications to schedule (R-NOT-1..9).
// Pure: the deck, the clock and the seed all arrive as arguments. The ladder decays to silence: after day 28
// nothing is planned, and no line ever talks about the companion going quiet (11.4).
import {
  ABSTINENCE_MODES, DEFAULT_QUIET_HOURS, MILESTONE_NOTE_WITHIN_DAYS, NOTIFICATION_CAPS, NOTIFICATION_LADDER_DAYS, STRETCH_THRESHOLDS,
  TRICKY_TIME_MAX_DAYS, WAKE_ME_MAX_DAYS_AHEAD,
} from '@/contracts/constants';
import { mulberry32, xorSeed } from '@/contracts/ports/clock';
import type { NotificationCategory, PlannedNotification } from '@/contracts/ports/platform';
import type { NotificationLine, PlanNotificationsInput } from '@/contracts/ports/rules';
import type { JourneyState } from '@/contracts/types';

import {
  MS_PER_DAY, MS_PER_HOUR, dayFromIndex, dayIndex, instantMs, instantOfLocalMs, isInQuietHours, isoInstant, localDateIndexOfMs, parseClock,
  weekdayOfIndex,
} from '../time';

interface Candidate {
  category: NotificationCategory;
  /** Local calendar date (day index). */
  date: number;
  fireMs: number;
  /** Days after the last open (the local date of `now` is day 0). */
  offset: number;
  /** For a `{n}` milestone line. */
  n: number | null;
}

/** Which note keeps its place when the caps cannot fit them all (R-NOT-2): highest first. */
const PRIORITY: Record<NotificationCategory, number> = {
  wake_me: 7,
  milestone: 6,
  weekly_reflection: 5,
  calm: 4,
  daily_note: 3,
  ladder_note: 2,
  // A tricky-time note is the SECOND note of a day (R-NOT-2), so it never displaces the first.
  tricky_time: 1,
};

/**
 * R-NOT-5: the number of days from `state.today` to the first day on which the next stretch ceremony could
 * run if the stretch simply continues, with its threshold; null when none is within reach or praise is
 * blocked (a withdrawal-risk user, getting-ready and tracking modes, any quiet window), and for a cut-back
 * plan that is not evaluated (R-CB-4, R-CB-5: `week` is then unevaluated or null).
 *
 * The N-day ceremony needs N COMPLETE, confirmed days (R-CER-1), so it can first run on the day after the
 * N-th day of the stretch, at the one-tap confirmation. The note lands on that day, never on the N-th day
 * itself: "I made you something" must be true when it is read (5.8, Example 1: Three Stones on the day
 * after the third day).
 */
function upcomingMilestone(state: JourneyState): { inDays: number; threshold: number } | null {
  if (state.flags.stopPraiseBlocked) return null;
  let throughYesterday: number;
  if (ABSTINENCE_MODES.includes(state.goal.mode)) {
    const todayCounted = state.dayStatus[state.today] === 'af' || state.dayStatus[state.today] === 'presumed';
    throughYesterday = state.thisStretchDays - (todayCounted ? 1 : 0);
  } else if (state.goal.mode === 'cut_back' && state.week !== null && state.week.evaluated) throughYesterday = state.onPlanRun;
  else return null;
  for (const threshold of STRETCH_THRESHOLDS) {
    // Through yesterday the stretch holds `throughYesterday` days; its N-th day is complete N - that many days from today.
    const inDays = threshold - throughYesterday;
    if (inDays >= 1 && inDays <= MILESTONE_NOTE_WITHIN_DAYS) return { inDays, threshold };
  }
  return null;
}

/** R-NOT-8: one line of the fixed deck for a candidate, or null when the deck has none that may be used. */
function chooseLine(input: PlanNotificationsInput, candidate: Candidate): NotificationLine | null {
  const eligible = input.deck.filter((line) => {
    if (line.category !== candidate.category) return false;
    if (input.prefs.discreet && !line.discreet) return false;
    for (const need of line.requires ?? []) {
      if (need === 'after_recovery_action' && !(candidate.offset === 1 && input.recoveryActionToday)) return false;
      if (need === 'n_singular' && candidate.n !== 1) return false;
      if (need === 'n_plural' && (candidate.n === null || candidate.n === 1)) return false;
    }
    // No statistic in any note while a soft landing or gentle day runs; a `{n}` line needs its number.
    if (line.text.includes('{n}') && candidate.n === null) return false;
    return true;
  });
  if (eligible.length === 0) return null;
  const ordered = [...eligible].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return mulberry32(xorSeed(input.seed, candidate.date * 8 + PRIORITY[candidate.category])).pick(ordered);
}

export function planNotifications(input: PlanNotificationsInput): PlannedNotification[] {
  const { prefs, state, tzOffsetMin } = input;
  // Without permission nothing can be scheduled.
  if (prefs.permission !== 'granted') return [];
  // R-NOT-4: while paused nothing at all is planned for the days of the pause, a "wake me" dated inside it
  // included. The one note that is planned during a TIMED pause is the nudge the user asked for when setting
  // it ("Nudge me on that day?" sets `wakeMeOn` to the day the pause ends), or a "wake me" for a later date:
  // a pause that runs out by itself triggers no re-plan, so a note for that day has to be planned now or it
  // is never delivered. An "until I return" pause has no such day, and plans nothing.
  const paused = state.flags.paused;
  if (paused && state.flags.pausedUntil === null) return [];

  const nowMs = instantMs(input.now);
  const day0 = localDateIndexOfMs(nowMs, tzOffsetMin);
  /** While paused: the local date the pause ends on. Nothing dated before it is planned. */
  const pauseEndsOn = paused && state.flags.pausedUntil !== null ? localDateIndexOfMs(instantMs(state.flags.pausedUntil), tzOffsetMin) : null;
  const noteAt = parseClock(prefs.dailyNoteAt);
  const quietFrom = parseClock(prefs.quiet.from) ?? parseClock(DEFAULT_QUIET_HOURS.from) ?? 0;
  const quietTo = parseClock(prefs.quiet.to) ?? parseClock(DEFAULT_QUIET_HOURS.to) ?? 0;
  const crisisUntilMs = state.flags.crisisActiveUntil === null ? null : instantMs(state.flags.crisisActiveUntil);
  const calmUntilMs = Math.max(
    state.flags.softLandingUntil === null ? -Infinity : instantMs(state.flags.softLandingUntil),
    state.flags.gentleDayUntil === null ? -Infinity : instantMs(state.flags.gentleDayUntil)
  );
  const calmAt = (fireMs: number): boolean => fireMs < calmUntilMs;
  const todayIndex = dayIndex(state.today);
  const milestone = prefs.categories.milestones ? upcomingMilestone(state) : null;

  const candidates: Candidate[] = [];
  const offer = (category: NotificationCategory, offset: number, minutes: number, n: number | null = null): void => {
    const date = day0 + offset;
    const fireMs = instantOfLocalMs(date, minutes, tzOffsetMin);
    if (fireMs <= nowMs) return;
    if (isInQuietHours(minutes, quietFrom, quietTo)) return; // R-NOT-3: dropped, not shifted
    if (crisisUntilMs !== null && fireMs < crisisUntilMs) return; // R-NOT-4: nothing while a crisis is active
    candidates.push({ category, date, fireMs, offset, n });
  };

  // ---- R-NOT-1: the decay ladder, measured from the last open; each rung holds exactly one note ----
  if (noteAt !== null && !paused) {
    for (const offset of NOTIFICATION_LADDER_DAYS) {
      const date = day0 + offset;
      const fireMs = instantOfLocalMs(date, noteAt, tzOffsetMin);
      if (calmAt(fireMs)) {
        // R-NOT-4: soft landing or gentle day: only the calm deck, no milestone or statistic note.
        if (prefs.categories.dailyNote) offer('calm', offset, noteAt);
      } else if (milestone !== null && date - todayIndex === milestone.inDays && offset <= MILESTONE_NOTE_WITHIN_DAYS) {
        offer('milestone', offset, noteAt, prefs.discreet ? null : milestone.threshold); // R-NOT-5
      } else if (prefs.categories.weeklyReflection && weekdayOfIndex(date) === prefs.reflectionDay) {
        offer('weekly_reflection', offset, noteAt); // R-NOT-6: replaces that day's daily note
      } else if (prefs.categories.dailyNote) offer(offset <= 3 ? 'daily_note' : 'ladder_note', offset, noteAt);
    }
  }

  // ---- R-NOT-6: tricky-time notes, for at most 7 days after the last open ----
  const trickyAt = prefs.trickyTime === null ? null : parseClock(prefs.trickyTime.at);
  if (prefs.categories.trickyTime && prefs.trickyTime !== null && trickyAt !== null && !paused) {
    for (let offset = 0; offset <= TRICKY_TIME_MAX_DAYS; offset += 1) {
      const fireMs = instantOfLocalMs(day0 + offset, trickyAt, tzOffsetMin);
      if (!prefs.trickyTime.days.includes(weekdayOfIndex(day0 + offset)) || fireMs - nowMs > TRICKY_TIME_MAX_DAYS * MS_PER_DAY || calmAt(fireMs)) continue;
      offer('tricky_time', offset, trickyAt);
    }
  }

  // ---- R-NOT-7: "wake me", one note on the user's chosen date, the only item allowed after the ladder ends,
  // and the only item planned during a timed pause (when its date is the day the pause ends or a later one) ----
  if (prefs.wakeMeOn !== null) {
    const offset = dayIndex(prefs.wakeMeOn) - day0;
    const minutes = noteAt ?? quietTo;
    const afterPause = pauseEndsOn === null || day0 + offset >= pauseEndsOn;
    if (offset >= 0 && offset <= WAKE_ME_MAX_DAYS_AHEAD && afterPause && !calmAt(instantOfLocalMs(day0 + offset, minutes, tzOffsetMin))) offer('wake_me', offset, minutes);
  }

  // ---- R-NOT-8: text from the fixed deck only; a candidate with no usable line is not planned ----
  const worded: { candidate: Candidate; line: NotificationLine }[] = [];
  for (const candidate of candidates) {
    const line = chooseLine(input, candidate);
    if (line !== null) worded.push({ candidate, line });
  }

  // ---- R-NOT-2: 1 a day (2 only with a tricky-time note), 8 in any 7 days, at least 4 h apart ----
  const perDay = Math.min(prefs.maxPerDay, NOTIFICATION_CAPS.maxPerDay);
  const kept: { candidate: Candidate; line: NotificationLine }[] = [];
  const byPriority = [...worded].sort((a, b) => PRIORITY[b.candidate.category] - PRIORITY[a.candidate.category] || a.candidate.fireMs - b.candidate.fireMs);
  for (const entry of byPriority) {
    const { date, fireMs, category } = entry.candidate;
    const sameDay = kept.filter((other) => other.candidate.date === date);
    if (sameDay.length >= perDay) continue;
    // The second note of a day may only be a tricky-time note next to one ordinary note.
    if (sameDay.length === 1 && (category === 'tricky_time') === (sameDay[0].candidate.category === 'tricky_time')) continue;
    if (kept.some((other) => Math.abs(other.candidate.fireMs - fireMs) < NOTIFICATION_CAPS.minGapHours * MS_PER_HOUR)) continue;
    let crowded = false;
    for (let first = date - 6; first <= date && !crowded; first += 1) {
      crowded = kept.filter((other) => other.candidate.date >= first && other.candidate.date <= first + 6).length >= NOTIFICATION_CAPS.maxPer7Days;
    }
    if (crowded) continue;
    kept.push(entry);
  }

  return kept
    .sort((a, b) => a.candidate.fireMs - b.candidate.fireMs)
    .map(({ candidate, line }) => ({
      id: `${candidate.category}:${dayFromIndex(candidate.date)}`,
      fireAt: isoInstant(candidate.fireMs),
      category: candidate.category,
      title: input.petName,
      body: candidate.n === null ? line.text : line.text.split('{n}').join(String(candidate.n)),
      lineId: line.id,
    }));
}
