// Spec R-KEEP-1, R-KEEP-2, R-CER-1: when a run of confirmed days reaches a stretch threshold. Pure.
//
// A "reach" is a fact of the log: in a chapter (alcohol-free / break mode) or an on-plan run (evaluated
// cut-back), the N-th confirmed day in a row exists. Keepsake tallies are the number of eligible reaches, so
// they are the same however often the rules run (I-IDEMP) and re-reporting a day cannot add one.
import { ABSTINENCE_MODES, STRETCH_THRESHOLDS, WITHDRAWAL_RISK_SKIPPED_STRETCH_THRESHOLDS, ceremonyId } from '@/contracts/constants';

import type { GoalModel } from '../goals/goalDays';
import type { ChapterModel, DayModel } from '../journey/dayModel';
import { dayFromIndex } from '../time';

export interface StretchReach {
  threshold: number;
  /** First day of the chapter or on-plan run. */
  runStart: number;
  /** The N-th confirmed day. */
  reachDay: number;
  /** The day the reach is judged on: `reachDay`, or the onboarding day for honoured pre-install days (5.6). */
  evalDay: number;
  /** The day the last of the N days was confirmed in the log. */
  confirmDay: number;
  /** In the current chapter or the open on-plan run. */
  current: boolean;
  /**
   * R-CER-2: the chapter or run has since ended (a reported drinking day; an over-plan day), and all N days
   * had been confirmed BEFORE that was told. The ceremony was already owed at that moment, so it is held
   * (the soft landing or gentle day keeps it behind "I kept something for you") instead of being dropped.
   * A reach that is only confirmed after the end was told is never held.
   */
  heldAfterEnd: boolean;
  /** Reached before the app was installed: the keepsake is added quietly with the arrival date, with no ceremony. */
  preInstall: boolean;
  /** R-KEEP-1. */
  ceremonyId: string;
}

/**
 * Every ELIGIBLE reach in the log, oldest first.
 *   - Alcohol-free and break modes only, and evaluated cut-back runs; never tracking, getting ready or
 *     unevaluated cut-back (R-KEEP-2, R-CB-4, R-CB-5).
 *   - Thresholds 1, 3 and 7 are skipped when the withdrawal-risk flag holds on the day the threshold is
 *     reached or on the day it was confirmed: no keepsake, no ceremony, and never deferred to a later day.
 *     Clinician contact is not consulted (R-KEEP-2b, I-ATTEST). (A flag set AFTER the keepsake was earned
 *     leaves the keepsake alone, R-FLAG-8; its ceremony is withheld in `owedCeremonies`.)
 *   - A threshold counts when it is FIRST reached in a chapter (R-KEEP-1): an on-plan run that starts inside
 *     a chapter does not reach again, while it is still inside it, what that chapter's own alcohol-free count
 *     passes. Changing from alcohol-free to a cut-back plan with no drinking day in between therefore
 *     engraves no "second time".
 *   - An on-plan reach whose last day is confirmed on a day when no drinking target may be shown is skipped
 *     (R-CB-5): nothing about the plan is celebrated once `noDrinkingTargets` holds.
 */
export function stretchReaches(days: DayModel, goals: GoalModel): StretchReach[] {
  const { view } = days;
  const reaches: StretchReach[] = [];
  const skippedForRisk = (threshold: number, evalDay: number, confirmDay: number): boolean =>
    WITHDRAWAL_RISK_SKIPPED_STRETCH_THRESHOLDS.includes(threshold) && (view.withdrawalRiskAt(evalDay) || view.withdrawalRiskAt(confirmDay));

  // ---- chapters: confirmed alcohol-free days in a row from the chapter's first day ----
  const currentMode = view.modeAt(view.today);
  const stoppingNow = ABSTINENCE_MODES.includes(currentMode);
  /** Per chapter: the thresholds its own alcohol-free count passed in an abstinence mode (granted or withheld). */
  const passedInChapter = new Map<ChapterModel, Set<number>>();
  days.chapters.forEach((chapter, index) => {
    const isCurrent = index === days.chapters.length - 1 && stoppingNow;
    const endSeq = chapter.end === null ? null : days.statusSeqOf(chapter.end);
    const passed = new Set<number>();
    passedInChapter.set(chapter, passed);
    let confirmDay = -Infinity;
    let confirmSeq = 0;
    let next = 0;
    for (let n = 1; n <= chapter.run && next < STRETCH_THRESHOLDS.length; n += 1) {
      const day = chapter.start + n - 1;
      confirmDay = Math.max(confirmDay, days.evidenceDayOf(day));
      confirmSeq = Math.max(confirmSeq, days.evidenceSeqOf(day));
      if (n !== STRETCH_THRESHOLDS[next]) continue;
      next += 1;
      const evalDay = Math.max(day, view.onboardingDay);
      if (!ABSTINENCE_MODES.includes(view.modeAt(evalDay))) continue;
      passed.add(n);
      if (skippedForRisk(n, evalDay, confirmDay)) continue;
      reaches.push({
        threshold: n,
        runStart: chapter.start,
        reachDay: day,
        evalDay,
        confirmDay,
        current: isCurrent,
        heldAfterEnd: endSeq !== null && stoppingNow && confirmSeq < endSeq,
        preInstall: day < view.onboardingDay,
        ceremonyId: ceremonyId.stretch(dayFromIndex(chapter.start), n),
      });
    }
  });
  /** The chapter a day lies in as one of its own (alcohol-free) days; a drinking day that closes a chapter lies in none. */
  const chapterHolding = (day: number): ChapterModel | undefined => {
    // Chapters are in ascending order and do not overlap: the last one that starts on or before the day.
    let low = 0;
    let high = days.chapters.length - 1;
    let found: ChapterModel | undefined;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (days.chapters[middle].start <= day) {
        found = days.chapters[middle];
        low = middle + 1;
      } else high = middle - 1;
    }
    return found !== undefined && (found.end === null || day < found.end) ? found : undefined;
  };

  // ---- evaluated cut-back: on-plan days in a row (R-STR-6) ----
  const evaluatedNow = goals.evaluatedCutBack(view.today);
  goals.onPlanRuns.forEach((run, index) => {
    const isCurrent = evaluatedNow && run === goals.openRun;
    const endedBy = goals.onPlanRunEnds[index] ?? null;
    const endSeq = endedBy === null ? null : days.statusSeqOf(endedBy);
    const home = chapterHolding(run[0]);
    const alreadyPassed = home === undefined ? undefined : passedInChapter.get(home);
    let confirmDay = -Infinity;
    let confirmSeq = 0;
    let next = 0;
    for (let n = 1; n <= run.length && next < STRETCH_THRESHOLDS.length; n += 1) {
      const day = run[n - 1];
      confirmDay = Math.max(confirmDay, days.evidenceDayOf(day));
      confirmSeq = Math.max(confirmSeq, days.evidenceSeqOf(day));
      if (n !== STRETCH_THRESHOLDS[next]) continue;
      next += 1;
      // R-KEEP-1: first reached in a chapter. While the run is still inside the chapter it began in, its days
      // are that chapter's own alcohol-free days: the chapter's count got to N first (its N-th day is never
      // later than the run's), and what was withheld there for the flag is not handed out here (R-KEEP-2).
      // Once a drink within the plan has closed that chapter, the run is a stretch of its own and counts.
      const stillHome = home !== undefined && (home.end === null || day < home.end);
      if (stillHome && alreadyPassed !== undefined && alreadyPassed.has(n)) continue;
      if (skippedForRisk(n, day, confirmDay) || view.noDrinkingTargetsAt(confirmDay)) continue;
      reaches.push({
        threshold: n,
        runStart: run[0],
        reachDay: day,
        evalDay: day,
        confirmDay,
        current: isCurrent,
        heldAfterEnd: endSeq !== null && evaluatedNow && confirmSeq < endSeq,
        preInstall: false,
        ceremonyId: ceremonyId.stretch(dayFromIndex(run[0]), n),
      });
    }
  });
  return reaches.sort((a, b) => a.reachDay - b.reachDay || a.threshold - b.threshold);
}
