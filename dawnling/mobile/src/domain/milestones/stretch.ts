// Spec R-KEEP-1, R-KEEP-2, R-CER-1: when a run of confirmed days reaches a stretch threshold. Pure.
//
// A "reach" is a fact of the log: in a chapter (alcohol-free / break mode) or an on-plan run (evaluated
// cut-back), the N-th confirmed day in a row exists. Keepsake tallies are the number of eligible reaches, so
// they are the same however often the rules run (I-IDEMP) and re-reporting a day cannot add one.
import { ABSTINENCE_MODES, STRETCH_THRESHOLDS, WITHDRAWAL_RISK_SKIPPED_STRETCH_THRESHOLDS, ceremonyId } from '@/contracts/constants';

import type { GoalModel } from '../goals/goalDays';
import type { DayModel } from '../journey/dayModel';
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
  /** Reached before the app was installed: the keepsake is added quietly with the arrival date, with no ceremony. */
  preInstall: boolean;
  /** R-KEEP-1. */
  ceremonyId: string;
}

/**
 * Every ELIGIBLE reach in the log, oldest first.
 *   - Alcohol-free and break modes only, and evaluated cut-back runs; never tracking, getting ready or
 *     unevaluated cut-back (R-KEEP-2).
 *   - Thresholds 1, 3 and 7 are skipped when the withdrawal-risk flag holds on the day the threshold is
 *     reached or on the day it was confirmed: no keepsake, no ceremony, and never deferred to a later day.
 *     Clinician contact is not consulted (R-KEEP-2b, I-ATTEST).
 */
export function stretchReaches(days: DayModel, goals: GoalModel): StretchReach[] {
  const { view } = days;
  const reaches: StretchReach[] = [];
  const skippedForRisk = (threshold: number, evalDay: number, confirmDay: number): boolean =>
    WITHDRAWAL_RISK_SKIPPED_STRETCH_THRESHOLDS.includes(threshold) && (view.withdrawalRiskAt(evalDay) || view.withdrawalRiskAt(confirmDay));

  // ---- chapters: confirmed alcohol-free days in a row from the chapter's first day ----
  const currentMode = view.modeAt(view.today);
  days.chapters.forEach((chapter, index) => {
    const isCurrent = index === days.chapters.length - 1 && ABSTINENCE_MODES.includes(currentMode);
    let confirmDay = -Infinity;
    let next = 0;
    for (let n = 1; n <= chapter.run && next < STRETCH_THRESHOLDS.length; n += 1) {
      const day = chapter.start + n - 1;
      confirmDay = Math.max(confirmDay, days.evidenceDayOf(day));
      if (n !== STRETCH_THRESHOLDS[next]) continue;
      next += 1;
      const evalDay = Math.max(day, view.onboardingDay);
      if (!ABSTINENCE_MODES.includes(view.modeAt(evalDay)) || skippedForRisk(n, evalDay, confirmDay)) continue;
      reaches.push({
        threshold: n,
        runStart: chapter.start,
        reachDay: day,
        evalDay,
        confirmDay,
        current: isCurrent,
        preInstall: day < view.onboardingDay,
        ceremonyId: ceremonyId.stretch(dayFromIndex(chapter.start), n),
      });
    }
  });

  // ---- evaluated cut-back: on-plan days in a row (R-STR-6) ----
  const evaluatedNow = goals.evaluatedCutBack(view.today);
  for (const run of goals.onPlanRuns) {
    const isCurrent = evaluatedNow && run === goals.openRun;
    let confirmDay = -Infinity;
    let next = 0;
    for (let n = 1; n <= run.length && next < STRETCH_THRESHOLDS.length; n += 1) {
      const day = run[n - 1];
      confirmDay = Math.max(confirmDay, days.evidenceDayOf(day));
      if (n !== STRETCH_THRESHOLDS[next]) continue;
      next += 1;
      if (skippedForRisk(n, day, confirmDay)) continue;
      reaches.push({
        threshold: n,
        runStart: run[0],
        reachDay: day,
        evalDay: day,
        confirmDay,
        current: isCurrent,
        preInstall: false,
        ceremonyId: ceremonyId.stretch(dayFromIndex(run[0]), n),
      });
    }
  }
  return reaches.sort((a, b) => a.reachDay - b.reachDay || a.threshold - b.threshold);
}
