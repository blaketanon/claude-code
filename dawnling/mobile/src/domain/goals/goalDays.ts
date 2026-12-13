// Spec 8.4 (goal days and the parity rule, revision 2) and the cut-back evaluation of 5.7 / R-T7. Pure.
//
// R-GOAL-1: parity(d) <=> withdrawalRisk(d) AND mode(d) in {alcohol_free, break, cut_back}. Nothing else
// enters it: not the value of any day report, not a run of alcohol-free days, not clinician contact.
// `withdrawalRisk(d)` comes from flag events and `mode(d)` from `goal_set` events, so flipping a report
// between 'af' and 'drank' can never change it (I-HONEST, I-PARITY).
import { ABSTINENCE_MODES, EVERY_LOGGED_DAY_MODES, PARITY_MODES } from '@/contracts/constants';
import type { Goal, Grams } from '@/contracts/types';

import type { DayModel } from '../journey/dayModel';
import { weekStartIndex } from '../time';
import { roundGrams } from '../units';

export type CutBackGoal = Extract<Goal, { mode: 'cut_back' }>;

export interface GoalModel {
  /** R-GOAL-1. */
  parity(day: number): boolean;
  /** R-CB-4: cut-back mode on a day without the withdrawal-risk flag. */
  evaluatedCutBack(day: number): boolean;
  /** R-GOAL-3: true / false for an evaluated day; null when the day is not evaluated. */
  onPlan(day: number): boolean | null;
  /** Grams logged on evaluated cut-back days from the start of `day`'s week through `day` (R-T7). */
  weekTotalThrough(day: number): Grams;
  /** R-GOAL-1..4 for one day, whether or not it is complete. */
  isGoalDay(day: number): boolean;
  /** R-KEEP-4: a drinking-day report in alcohol-free or break mode without parity, or an over-plan day in evaluated cut-back. */
  isLapse(day: number): boolean;
  /** R-GOAL-5: the evaluated goal days (complete, on or after the onboarding day), ascending. */
  readonly goalDays: readonly number[];
  readonly goalDaySet: ReadonlySet<number>;
  /** Evaluated goal days + honoured pre-install days, from the log alone. */
  readonly derivedGoalDaysTotal: number;
  /** R-STR-6: maximal runs of consecutive evaluated on-plan days (unknown days skipped), oldest first. */
  readonly onPlanRuns: readonly (readonly number[])[];
  /** The run that ends at the latest evaluated day; empty when that day was over plan or there is none. */
  readonly openRun: readonly number[];
  readonly derivedLongestOnPlanRun: number;
}

export function buildGoalModel(days: DayModel): GoalModel {
  const { view } = days;

  const parity = (day: number): boolean => view.withdrawalRiskAt(day) && PARITY_MODES.includes(view.modeAt(day));
  const evaluatedCutBack = (day: number): boolean => view.modeAt(day) === 'cut_back' && !view.withdrawalRiskAt(day);

  /** Grams of an evaluated drinking day; null when it is not one or no amount was given. */
  const evaluatedGrams = (day: number): Grams | null => {
    if (!evaluatedCutBack(day) || days.statusOf(day) !== 'drank') return null;
    const report = days.reportOf(day);
    return report === undefined || report.status !== 'drank' ? null : report.grams;
  };
  const weekTotalThrough = (day: number): Grams => {
    const goal = view.goalAt(day);
    const weekStartsOn = goal.mode === 'cut_back' ? goal.weekStartsOn : 1;
    let total = 0;
    for (let d = weekStartIndex(day, weekStartsOn); d <= day; d += 1) total += evaluatedGrams(d) ?? 0;
    return roundGrams(total);
  };

  const planCache = new Map<number, boolean | null>();
  const onPlan = (day: number): boolean | null => {
    const known = planCache.get(day);
    if (known !== undefined) return known;
    let result: boolean | null = null;
    const goal = view.goalAt(day);
    if (goal.mode === 'cut_back' && evaluatedCutBack(day)) {
      const status = days.statusOf(day);
      if (status === 'af') result = true;
      else if (status === 'drank') {
        const grams = evaluatedGrams(day);
        if (grams !== null) {
          const withinCap = goal.perOccasionCapGrams === null || grams <= goal.perOccasionCapGrams;
          result = withinCap && weekTotalThrough(day) <= goal.weeklyBudgetGrams;
        }
      }
    }
    planCache.set(day, result);
    return result;
  };

  const isGoalDay = (day: number): boolean => {
    const mode = view.modeAt(day);
    if (parity(day)) return days.reported(day);
    if (ABSTINENCE_MODES.includes(mode)) return days.statusOf(day) === 'af';
    // R-GOAL-3. A "0 so far" answer is not yet an evaluated on-plan day (R-DAY-7), but it is credited as a
    // goal day once the day is complete: a drinking report made the same evening is taken at its word then,
    // and a dry day must never earn less than that (I-HONEST).
    if (mode === 'cut_back') return onPlan(day) === true || (evaluatedCutBack(day) && days.soFar(day));
    return EVERY_LOGGED_DAY_MODES.includes(mode) && days.reported(day);
  };

  const isLapse = (day: number): boolean => {
    const report = days.reportOf(day);
    if (report === undefined || report.status !== 'drank' || days.statusOf(day) !== 'drank') return false;
    if (ABSTINENCE_MODES.includes(view.modeAt(day))) return !parity(day);
    return evaluatedCutBack(day) && onPlan(day) === false;
  };

  // ---- R-GOAL-5: complete days only, never while the clock is suspect beyond the last trusted day ----
  const goalDays: number[] = [];
  const onPlanRuns: number[][] = [];
  let run: number[] = [];
  for (let day = view.onboardingDay; day < view.horizon; day += 1) {
    if (isGoalDay(day)) goalDays.push(day);
    if (!evaluatedCutBack(day)) continue;
    const plan = onPlan(day);
    if (plan === true) run.push(day);
    else if (plan === false && run.length > 0) {
      onPlanRuns.push(run);
      run = [];
    }
  }
  // An over-plan report for today ends the run at once: waiting for the rollover would only make the number
  // drop later with nothing new said (I-ABSENCE). Today's own on-plan day is counted once it is complete.
  if (!view.clockSuspect && run.length > 0 && evaluatedCutBack(view.today) && onPlan(view.today) === false) {
    onPlanRuns.push(run);
    run = [];
  }
  const openRun = run;
  if (run.length > 0) onPlanRuns.push(run);
  let derivedLongestOnPlanRun = 0;
  for (const candidate of onPlanRuns) if (candidate.length > derivedLongestOnPlanRun) derivedLongestOnPlanRun = candidate.length;

  return {
    parity,
    evaluatedCutBack,
    onPlan,
    weekTotalThrough,
    isGoalDay,
    isLapse,
    goalDays,
    goalDaySet: new Set(goalDays),
    derivedGoalDaysTotal: goalDays.length + days.preInstallDays,
    onPlanRuns,
    openRun,
    derivedLongestOnPlanRun,
  };
}

/** The cut-back week that contains `today`, for `JourneyState.week`: plain facts, evaluated or not (R-CB-4). */
export function currentWeek(days: DayModel, goals: GoalModel, goal: CutBackGoal): { usedGrams: Grams; dryDays: number; evaluated: boolean } {
  const { view } = days;
  const evaluated = goals.evaluatedCutBack(view.today);
  let used = 0;
  let dryDays = 0;
  for (let day = weekStartIndex(view.today, goal.weekStartsOn); day <= view.today; day += 1) {
    const status = days.statusOf(day);
    if (status === 'af') dryDays += 1;
    if (status !== 'drank' || view.modeAt(day) !== 'cut_back') continue;
    // An evaluated week is measured exactly as R-GOAL-3 measures it; an unevaluated one shows what was logged.
    if (evaluated && !goals.evaluatedCutBack(day)) continue;
    const report = days.reportOf(day);
    used += report !== undefined && report.status === 'drank' ? (report.grams ?? 0) : 0;
  }
  return { usedGrams: roundGrams(used), dryDays, evaluated };
}
