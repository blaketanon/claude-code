// R-CB-1..3, R-CB-5, R-TRI-6, R-FLAG-2 and 10.4: what saving a goal would do, without saving it. The screen
// and `commands.setGoal` call the same function, so the two can never disagree. The app never proposes a
// number: this only answers about the number the user entered. Pure.
import { ABSTINENCE_MODES, CUT_BACK_BASELINE, GOAL_MODE_ORDER } from '@/contracts/constants';
import type { GoalInput } from '@/contracts/ports/journey';
import type { DeriveInput, GoalCheck } from '@/contracts/ports/rules';
import { isHeavyBudget } from '@/contracts/selectors';
import type { CountryCode, Grams } from '@/contracts/types';

import { analyse } from '../journey/analysis';
import type { Analysis } from '../journey/analysis';
import { effectiveRisk } from '../journey/derive';
import { roundGrams, weeklyEstimateGrams } from '../units';

/**
 * R-CB-1: the user's own baseline in grams a week. The mean of the last 4 logged weeks once 14+ of those 28
 * days are logged with a known amount (a drinking day with no amount cannot be averaged and is left out);
 * otherwise the estimate from the latest safety check (days-per-week midpoint x typical-day grams). null
 * when neither exists (the amount was not disclosed): no budget can then be called "more than you drink now".
 */
export function baselineGrams(analysis: Analysis): Grams | null {
  const { view, days } = analysis;
  let logged = 0;
  let grams = 0;
  for (let day = view.today - CUT_BACK_BASELINE.weeks * 7; day < view.today; day += 1) {
    const status = days.statusOf(day);
    if (status === 'af') logged += 1;
    else if (status === 'drank') {
      const report = days.reportOf(day);
      if (report === undefined || report.grams === null) continue;
      logged += 1;
      grams += report.grams;
    }
  }
  if (logged >= CUT_BACK_BASELINE.minLoggedDays) return roundGrams((grams / logged) * 7);
  return view.latestSafetyCheck === null ? null : weeklyEstimateGrams(view.latestSafetyCheck.answers);
}

export function checkGoal(input: DeriveInput, goal: GoalInput, country: CountryCode): GoalCheck {
  const analysis = analyse(input);
  const { view } = analysis;
  const risk = effectiveRisk(analysis);

  // R-FLAG-2: no goal-setting while the intoxicated flag is active.
  if (analysis.flags.intoxicatedUntil !== null) return { ok: false, reason: 'intoxicated' };

  // R-TRI-6 / R-CB-5: an honest answer removes nothing except cut-back when no drinking target may be shown.
  const allowed = view.triage === null ? GOAL_MODE_ORDER : view.triage.allowedModes;
  if (!allowed.includes(goal.mode) || (goal.mode === 'cut_back' && risk.noDrinkingTargets)) return { ok: false, reason: 'mode_not_allowed' };

  if (goal.mode !== 'cut_back') {
    // 10.4: a withdrawal-risk user choosing alcohol-free or a break sees the three choices first.
    return { ok: true, heavyBudget: false, aboveHeavyReference: null, needsStoppingChoice: risk.withdrawalRisk && ABSTINENCE_MODES.includes(goal.mode) };
  }

  // R-CB-1: a cut-back plan has to sit below the user's current level.
  const baseline = baselineGrams(analysis);
  if (baseline !== null && goal.weeklyBudgetGrams > baseline) return { ok: false, reason: 'above_baseline', baselineGrams: baseline };

  const reference = input.triageConfig.heavyWeeklyReference[country];
  return {
    ok: true,
    // R-CB-2: saving it latches the withdrawal-risk flag (`dueEvents` appends the `risk_flag_set`). One
    // definition, shared with `dueEvents` and with the triage latch (`TriageInput.latched.heavyBudget`).
    heavyBudget: isHeavyBudget(goal.weeklyBudgetGrams, input.triageConfig),
    // R-CB-3: the label comes from the same config entry, so the note never claims more than the local source says.
    aboveHeavyReference: goal.weeklyBudgetGrams > reference.grams ? { label: reference.label } : null,
    needsStoppingChoice: false,
  };
}
