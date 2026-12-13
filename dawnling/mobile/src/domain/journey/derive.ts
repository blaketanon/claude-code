// `derive`: the whole of section 8 as one pure function of the log and `now` (spec 7.1 "derived state").
// Nothing here is stored; every counter that may never go down is the maximum of the log-derived value and
// the high-water marks (R-STR-10, R-GROW-6, I-MONO).
import { HOURS_SINCE_LAST_DRINK_SHOWN_UNDER, ROOTS_DAILY_CAP } from '@/contracts/constants';
import type { DeriveInput } from '@/contracts/ports/rules';
import type { Chapter, EffectiveRisk, EventOf, HighWater, JourneyState, Stage } from '@/contracts/types';

import { currentWeek } from '../goals/goalDays';
import { bondLevelForXp, earnedToday, stageForRoots } from '../growth';
import { findKeepsake, marksFor, trailStructureIds } from '../milestones';
import { MS_PER_HOUR, dayFromIndex, dayIndex, rolloverEndMs } from '../time';
import { analyse } from './analysis';
import type { Analysis } from './analysis';

/** R-TRI-13 + R-TRI-10: the triage outcome combined with latched log-derived flags and the purchase-age rule. */
export function effectiveRisk(analysis: Analysis): EffectiveRisk {
  const { view, input } = analysis;
  const withdrawalRisk = view.withdrawalRiskAt(view.today);
  return {
    withdrawalRisk,
    abstinenceAdvised: withdrawalRisk || (view.triage?.abstinenceAdvised ?? false),
    noDrinkingTargets: input.belowPurchaseAge || (view.triage?.noDrinkingTargets ?? false),
  };
}

/** R-STR-5. */
function hoursSinceLastDrink(analysis: Analysis): JourneyState['hoursSinceLastDrink'] {
  const { view, days } = analysis;
  const last = days.lastDrankDay;
  if (last === null) return null;
  let exactAtMs: number | null = null;
  view.each('day_reported', (event, index) => {
    if (event.status === 'drank' && event.drinkingNow && dayIndex(event.forDay) === last) exactAtMs = view.atMs[index];
  });
  const report = days.reportOf(last);
  const offset = report !== undefined ? report.tzOffsetMin : view.start !== null ? view.start.event.tzOffsetMin : view.tzOffsetMin;
  const exact = exactAtMs as number | null;
  const fromMs = exact !== null ? exact : rolloverEndMs(last, offset, view.rolloverHour);
  const hours = Math.max(0, Math.floor((view.nowMs - fromMs) / MS_PER_HOUR));
  return hours < HOURS_SINCE_LAST_DRINK_SHOWN_UNDER ? { hours, approximate: exact === null } : null;
}

/** R-STR-7, over the journey's own days: a day before onboarding is unknown here (5.8, Example 1). */
function last30(analysis: Analysis): JourneyState['last30'] {
  const { view, days, goals } = analysis;
  const counts = { goalMet: 0, af: 0, drank: 0, unknown: 0 };
  for (let day = view.today - 29; day <= view.today; day += 1) {
    if (day < view.onboardingDay) {
      counts.unknown += 1;
      continue;
    }
    const status = days.effectiveOf(day);
    if (status === 'af') counts.af += 1;
    else if (status === 'drank') counts.drank += 1;
    else if (status === undefined) counts.unknown += 1;
    if (goals.goalDaySet.has(day)) counts.goalMet += 1;
  }
  return counts;
}

/** The nine high-water components as the log and the marks together give them. */
export function currentHighWater(analysis: Analysis): HighWater {
  const { days, goals, highWater, carried } = analysis;
  const roots = Math.max(highWater.roots, carried.roots);
  const goalDaysTotal = Math.max(highWater.goalDaysTotal, goals.derivedGoalDaysTotal);
  const earnedStage = stageForRoots(roots);
  return {
    longestStretchDays: Math.max(highWater.longestStretchDays, days.derivedLongestStretch),
    allTogetherAfDays: Math.max(highWater.allTogetherAfDays, days.derivedAllTogether),
    longestOnPlanRun: Math.max(highWater.longestOnPlanRun, goals.derivedLongestOnPlanRun),
    goalDaysTotal,
    showUpDays: Math.max(highWater.showUpDays, days.showUpDayList.length),
    roots,
    bondXp: Math.max(highWater.bondXp, carried.bondXp),
    stage: (highWater.stage >= earnedStage ? highWater.stage : earnedStage) as Stage,
    marks: Math.max(highWater.marks, marksFor(goalDaysTotal)),
  };
}

export function deriveFrom(analysis: Analysis): JourneyState {
  const { view, days, goals, ledger } = analysis;
  const marks = currentHighWater(analysis);

  const dayStatus: JourneyState['dayStatus'] = {};
  const firstShown = view.start !== null && view.start.lastDrinkDay !== null ? Math.min(view.start.lastDrinkDay, view.firstDay) : view.firstDay;
  for (let day = firstShown; day <= view.today; day += 1) {
    const status = days.effectiveOf(day);
    if (status !== undefined) dayStatus[dayFromIndex(day)] = status;
  }

  const chapters: Chapter[] = days.chapters.map((chapter) => ({
    startDay: dayFromIndex(chapter.start),
    endDay: chapter.end === null ? null : dayFromIndex(chapter.end),
    confirmedDays: chapter.confirmed,
  }));

  const goal = view.goal;
  const risk = effectiveRisk(analysis);
  // R-CB-5: "no drinking target appears anywhere" for a user with `noDrinkingTargets`. A cut-back plan that
  // was saved before the flag was set stays in `goal` (the log is never rewritten), but the state carries no
  // budget, no gauge and no evaluation for it: `week` is null, exactly as outside cut-back mode.
  const week = goal.mode === 'cut_back' && !risk.noDrinkingTargets ? currentWeek(days, goals, goal) : null;
  const wayBackKeepsake = findKeepsake(analysis.folded, 'way_back');
  const clinician: EventOf<'clinician_contact'> | null = latest(analysis, 'clinician_contact');
  const choice: EventOf<'stopping_choice'> | null = latest(analysis, 'stopping_choice');
  const earned = earnedToday(view, days, goals, ledger);

  return {
    today: dayFromIndex(view.today),
    goal,
    triage: view.triage,
    risk,
    clinicianContact: clinician === null ? 'not_yet' : clinician.status,
    stoppingChoice: choice === null ? null : choice.choice,
    dayStatus,
    chapters,
    thisStretchDays: days.thisStretchDays,
    pendingDays: days.pendingDays,
    completedStretchDays: days.completedStretchDays,
    hoursSinceLastDrink: hoursSinceLastDrink(analysis),
    longestStretchDays: marks.longestStretchDays,
    allTogetherAfDays: marks.allTogetherAfDays,
    onPlanRun: goals.evaluatedCutBack(view.today) ? goals.openRun.length : 0,
    longestOnPlanRun: marks.longestOnPlanRun,
    goalDaysTotal: marks.goalDaysTotal,
    showUpDays: marks.showUpDays,
    last30: last30(analysis),
    comebacks: Math.max(analysis.wayBack.notchDays.length, wayBackKeepsake === null ? 0 : wayBackKeepsake.tally),
    roots: marks.roots,
    stage: marks.stage,
    marks: marks.marks,
    bondXp: marks.bondXp,
    bondLevel: bondLevelForXp(marks.bondXp),
    earned: { rootsForToday: Math.min(ROOTS_DAILY_CAP, earned.rootsForToday), cap: ROOTS_DAILY_CAP, doneForToday: earned.doneForToday },
    week:
      week === null || goal.mode !== 'cut_back'
        ? null
        : { budgetGrams: goal.weeklyBudgetGrams, usedGrams: week.usedGrams, dryDays: week.dryDays, dryDaysTarget: goal.dryDaysPerWeek, evaluated: week.evaluated },
    trailStructures: trailStructureIds(marks.showUpDays),
    pendingCeremonies: analysis.ceremonies.map((ceremony) => ceremony.id),
    flags: analysis.flags,
  };
}

function latest<T extends 'clinician_contact' | 'stopping_choice'>(analysis: Analysis, type: T): EventOf<T> | null {
  const events = analysis.view.events;
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i];
    if (event.type === type) return event as EventOf<T>;
  }
  return null;
}

export function derive(input: DeriveInput): JourneyState {
  return deriveFrom(analyse(input));
}
