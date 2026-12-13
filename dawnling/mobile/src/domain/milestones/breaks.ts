// Spec 3.6 and R-BRK-1: breaks and their end. Pure.
import { ceremonyId } from '@/contracts/constants';
import type { Goal } from '@/contracts/types';

import type { DayModel } from '../journey/dayModel';
import { dayFromIndex, dayIndex } from '../time';

export type BreakGoal = Extract<Goal, { mode: 'break' }>;

export interface BreakInfo {
  goal: BreakGoal;
  start: number;
  end: number;
  /** k of "{k} of {n} alcohol-free days": confirmed alcohol-free days of the break so far. */
  afDays: number;
  /**
   * R-BRK-1: the end date has passed and no day of the break is still waiting to be confirmed. A break with a
   * drinking day in it completes like any other; a day that stayed unknown (a pause) simply does not count.
   */
  complete: boolean;
  ceremonyId: string;
}

function measure(days: DayModel, goal: BreakGoal): BreakInfo {
  const { view } = days;
  const start = dayIndex(goal.startDay);
  const end = Math.max(start, dayIndex(goal.endsOn));
  let afDays = 0;
  let waiting = false;
  for (let day = start; day <= Math.min(end, view.today); day += 1) {
    const status = days.effectiveOf(day);
    if (status === 'af') afDays += 1;
    else if (status === 'presumed') waiting = true;
  }
  return { goal, start, end, afDays, complete: view.today > end && !waiting, ceremonyId: ceremonyId.break(dayFromIndex(start)) };
}

/** The break in force now, or null when the current goal is not a break. */
export function currentBreak(days: DayModel): BreakInfo | null {
  const goal = days.view.goal;
  return goal.mode === 'break' ? measure(days, goal) : null;
}

/** Every break that ran to its end date while it was still the goal, oldest first ("Full Turn": a tally per completed break). */
export function completedBreaks(days: DayModel): BreakInfo[] {
  const changes = days.view.goalChanges;
  const out: BreakInfo[] = [];
  changes.forEach((change, index) => {
    if (change.goal.mode !== 'break') return;
    const info = measure(days, change.goal);
    const next = changes[index + 1];
    if (info.complete && (next === undefined || next.effDay > info.end)) out.push(info);
  });
  return out;
}
