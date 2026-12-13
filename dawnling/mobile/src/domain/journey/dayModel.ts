// Spec 8.2 (day status) and 8.3 (stretches, chapters, counters), over a LogView. Pure.
//
//   S(d)   explicit or range status: 'af' | 'drank' | undefined            (R-DAY-1..3)
//   E(d)   effective status: 'af' | 'drank' | 'presumed' | undefined       (R-DAY-6, R-DAY-7)
//   reported(d)   a day report of either value exists, or the day is in a confirmed range   (R-GOAL-1)
import { ABSTINENCE_MODES } from '@/contracts/constants';
import type { EventOf } from '@/contracts/types';

import { dayIndex } from '../time';
import type { LogView } from './logView';

export type ExplicitStatus = 'af' | 'drank';
export type EffectiveStatus = 'af' | 'drank' | 'presumed';

export interface ChapterModel {
  start: number;
  /** The drinking day that closed the chapter; null for the current one. */
  end: number | null;
  /** Confirmed alcohol-free days in the chapter. */
  confirmed: number;
  /** Confirmed alcohol-free days in a row from the chapter's first day (what R-STR-2 counts). */
  run: number;
}

export interface DayModel {
  readonly view: LogView;
  /** The latest non-suspect report for a day (R-DAY-1: the highest `seq` wins). */
  reportOf(day: number): EventOf<'day_reported'> | undefined;
  /** S(d). */
  statusOf(day: number): ExplicitStatus | undefined;
  /** E(d), for d <= today. */
  effectiveOf(day: number): EffectiveStatus | undefined;
  /** `reported(d)` of R-GOAL-1. */
  reported(day: number): boolean;
  /** The day's latest report is an unconfirmed "so far" one (R-DAY-7). */
  soFar(day: number): boolean;
  /** Reported alcohol-free or zero in any way (confirmed, range-confirmed, "so far"), or an honoured pre-install day (R-FLAG-5). */
  knownAlcoholFree(day: number): boolean;
  /** The day has an alcohol-free report or lies in a confirmed range, with no later drinking report (R-FLAG-5 (i)). */
  reportedAlcoholFree(day: number): boolean;
  /** `seq` of the event that decides S(d) (a report, a range, or `journey_started` for pre-install days); 0 when S(d) is undefined. */
  statusSeqOf(day: number): number;
  /** `seq` of the latest thing said about the day: what decides S(d), else its report or range; 0 when nothing was said. */
  evidenceSeqOf(day: number): number;
  /** The day on which the latest thing about `day` was said (re-based if clock-suspect); `day` itself when nothing was. */
  evidenceDayOf(day: number): number;
  /** Every day with S = 'drank' that is <= today, ascending. */
  readonly drankDays: readonly number[];
  /** R-DAY-5: L, or null. */
  readonly lastDrankDay: number | null;
  /** R-DAY-5. */
  readonly chapterStart: number;
  readonly chapters: readonly ChapterModel[];
  /** R-STR-1. */
  readonly thisStretchDays: number;
  readonly pendingDays: number;
  /** R-STR-2. */
  readonly completedStretchDays: number;
  /** R-STR-4, from the log alone (no high water). */
  readonly derivedLongestStretch: number;
  readonly derivedAllTogether: number;
  /** Honoured pre-install days: confirmed alcohol-free days before the onboarding day (5.6). */
  readonly preInstallDays: number;
  /** Distinct `day` values of non-suspect check-ins, in the order they first appear (R-STR-8). */
  readonly showUpDayList: readonly number[];
  /** R-GOAL-6: consecutive days with S = 'af' immediately before `day`. */
  afRunBefore(day: number, cap: number): number;
}

/** Longest range a single `stretch_confirmed` is read for (ten years): a malformed event cannot stall a derive. */
const MAX_RANGE_DAYS = 3660;

export function buildDayModel(view: LogView): DayModel {
  const { today, start, onboardingDay, firstDay } = view;

  const reports = new Map<number, EventOf<'day_reported'>>();
  view.each('day_reported', (event) => {
    reports.set(dayIndex(event.forDay), event);
  });
  /** Highest `seq` of a confirmed range covering each day. */
  const rangeSeq = new Map<number, number>();
  view.each('stretch_confirmed', (event) => {
    const from = dayIndex(event.fromDay);
    const through = Math.min(dayIndex(event.throughDay), from + MAX_RANGE_DAYS);
    for (let day = from; day <= through; day += 1) rangeSeq.set(day, event.seq);
  });
  const implicitDrinkDay = start === null ? null : start.lastDrinkDay;
  const startSeq = start === null ? 0 : start.event.seq;

  const statusCache = new Map<number, { status: ExplicitStatus | undefined; seq: number; soFar: boolean }>();
  const resolve = (day: number): { status: ExplicitStatus | undefined; seq: number; soFar: boolean } => {
    const known = statusCache.get(day);
    if (known !== undefined) return known;
    const report = reports.get(day);
    let result: { status: ExplicitStatus | undefined; seq: number; soFar: boolean };
    if (implicitDrinkDay === day && (report === undefined || startSeq > report.seq)) {
      // R-DAY-3: the last-drink day itself is a drinking day; the latest statement about a day wins.
      result = { status: 'drank', seq: startSeq, soFar: false };
    } else if (report !== undefined) {
      if (report.status === 'drank') result = { status: 'drank', seq: report.seq, soFar: false };
      else if (!report.provisional) result = { status: 'af', seq: report.seq, soFar: false };
      else {
        // R-DAY-7: a "so far" report is confirmed by a range written after it (R-DAY-2).
        const range = rangeSeq.get(day);
        result = range !== undefined && range > report.seq ? { status: 'af', seq: range, soFar: false } : { status: undefined, seq: 0, soFar: true };
      }
    } else {
      const range = rangeSeq.get(day);
      if (range !== undefined) result = { status: 'af', seq: range, soFar: false };
      else if (implicitDrinkDay !== null && day > implicitDrinkDay && day < onboardingDay) result = { status: 'af', seq: startSeq, soFar: false };
      else result = { status: undefined, seq: 0, soFar: false };
    }
    statusCache.set(day, result);
    return result;
  };
  const statusOf = (day: number): ExplicitStatus | undefined => resolve(day).status;
  const reported = (day: number): boolean => reports.has(day) || rangeSeq.has(day);
  const reportedAlcoholFree = (day: number): boolean => {
    const resolved = resolve(day);
    if (resolved.soFar) return true;
    // An honoured pre-install day is alcohol-free without having been reported: R-FLAG-5 (ii) covers those.
    return resolved.status === 'af' && (reports.has(day) || rangeSeq.has(day));
  };
  const knownAlcoholFree = (day: number): boolean => resolve(day).status === 'af' || resolve(day).soFar;

  const evidenceSeqOf = (day: number): number => {
    const resolved = resolve(day);
    if (resolved.seq > 0) return resolved.seq;
    return Math.max(reports.get(day)?.seq ?? 0, rangeSeq.get(day) ?? 0);
  };

  // ---- R-DAY-5: drinking days, L and the chapters ----
  const drankSet = new Set<number>();
  for (const [day, report] of reports) if (report.status === 'drank' && day <= today && resolve(day).status === 'drank') drankSet.add(day);
  if (implicitDrinkDay !== null && implicitDrinkDay <= today && resolve(implicitDrinkDay).status === 'drank') drankSet.add(implicitDrinkDay);
  const drankDays = [...drankSet].sort((a, b) => a - b);
  const lastDrankDay = drankDays.length > 0 ? drankDays[drankDays.length - 1] : null;
  const chapterStart = lastDrankDay === null ? onboardingDay : lastDrankDay + 1;

  const effectiveOf = (day: number): EffectiveStatus | undefined => {
    if (day > today) return undefined;
    const resolved = resolve(day);
    if (resolved.status !== undefined) return resolved.status;
    if (resolved.soFar) return 'presumed';
    if (day >= chapterStart && day < today && ABSTINENCE_MODES.includes(view.modeAt(day)) && !view.pausedOn(day)) return 'presumed';
    return undefined;
  };

  // ---- chapters (5.2 step 2): each reported drinking day closes one ----
  const chapters: ChapterModel[] = [];
  const measure = (from: number, end: number | null): ChapterModel => {
    const last = end === null ? today : Math.min(end, today);
    let confirmed = 0;
    let run = 0;
    let unbroken = true;
    for (let day = from; day <= last; day += 1) {
      if (resolve(day).status === 'af') {
        confirmed += 1;
        // R-STR-2: only days before today count toward the run (today can still change).
        if (unbroken && day < today) run += 1;
      } else unbroken = false;
    }
    return { start: from, end, confirmed, run };
  };
  let cursor = firstDay;
  for (const day of drankDays) {
    if (day < cursor) continue;
    chapters.push(measure(cursor, day));
    cursor = day + 1;
  }
  chapters.push(measure(cursor, null));
  // R-DAY-5 puts the current chapter at L + 1 (or the onboarding day): the same day as `cursor` in every valid log.
  const current = chapters[chapters.length - 1];

  // ---- R-STR-1, R-STR-2 ----
  let thisStretchDays = 0;
  let pendingDays = 0;
  for (let day = chapterStart; day <= today; day += 1) {
    const status = effectiveOf(day);
    if (status === 'af') thisStretchDays += 1;
    else if (status === 'presumed') {
      thisStretchDays += 1;
      pendingDays += 1;
    }
  }
  const completedStretchDays = current.start === chapterStart ? current.run : measure(chapterStart, null).run;

  let derivedLongestStretch = 0;
  let derivedAllTogether = 0;
  for (const chapter of chapters) {
    if (chapter.run > derivedLongestStretch) derivedLongestStretch = chapter.run;
    derivedAllTogether += chapter.confirmed;
  }
  let preInstallDays = 0;
  for (let day = firstDay; day < onboardingDay; day += 1) if (resolve(day).status === 'af') preInstallDays += 1;

  const showUpDayList: number[] = [];
  const showUpSeen = new Set<number>();
  view.each('check_in', (_event, index) => {
    const day = view.dayOf[index];
    if (!showUpSeen.has(day)) {
      showUpSeen.add(day);
      showUpDayList.push(day);
    }
  });

  return {
    view,
    reportOf: (day) => reports.get(day),
    statusOf,
    effectiveOf,
    reported,
    soFar: (day) => resolve(day).soFar,
    knownAlcoholFree,
    reportedAlcoholFree,
    statusSeqOf: (day) => resolve(day).seq,
    evidenceSeqOf,
    evidenceDayOf(day) {
      const index = view.indexOfSeq.get(evidenceSeqOf(day));
      return index === undefined ? day : view.effDay[index];
    },
    drankDays,
    lastDrankDay,
    chapterStart,
    chapters,
    thisStretchDays,
    pendingDays,
    completedStretchDays,
    derivedLongestStretch,
    derivedAllTogether,
    preInstallDays,
    showUpDayList,
    afRunBefore(day, cap) {
      let run = 0;
      for (let d = day - 1; run < cap && resolve(d).status === 'af'; d -= 1) run += 1;
      return run;
    },
  };
}
