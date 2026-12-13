// R-ESC-1..3 (spec 5.7): the one offer the weekly reflection may add. Rule facts and offer ids only; the
// labels are `PathwayCopy.offers`. Every list is passed through `filterOffers` (R-OFFER-1). Pure.
import { ESCALATION } from '@/contracts/constants';
import type { DeriveInput, EscalationOffer, OfferId } from '@/contracts/ports/rules';
import type { CountryCode, EffectiveRisk, IsoInstant, TriageConfig } from '@/contracts/types';

import { analyse } from '../journey/analysis';
import type { Analysis } from '../journey/analysis';
import { effectiveRisk } from '../journey/derive';
import { MS_PER_DAY, instantMs, weekStartIndex } from '../time';
import { filterOffers } from './offers';

type Rule = EscalationOffer['rule'];

/**
 * The heavy weekly reference the budget is compared with (R-CB-3): the entry of the user's own country, the
 * same one `checkGoal` reads. Every product caller passes the country (`DueEscalation`); with none (a rule
 * test) the LOWEST bundled figure is used, so the offer errs towards being shown.
 */
export function heavyReferenceGrams(config: TriageConfig, country?: CountryCode): number {
  if (country !== undefined) return config.heavyWeeklyReference[country].grams;
  return Math.min(...Object.values(config.heavyWeeklyReference).map((entry) => entry.grams));
}

/** R-ESC-1: over plan in 3 of the last 4 completed weeks (evaluated plans only, so never for a withdrawal-risk user). */
function overPlanWeeks(analysis: Analysis, weekStartsOn: 0 | 1): number {
  const { view, goals } = analysis;
  const thisWeek = weekStartIndex(view.today, weekStartsOn);
  let weeks = 0;
  for (let back = 1; back <= ESCALATION.ofLastWeeks; back += 1) {
    const first = thisWeek - 7 * back;
    let over = false;
    for (let day = first; day < first + 7 && !over; day += 1) over = goals.onPlan(day) === false;
    if (over) weeks += 1;
  }
  return weeks;
}

/** R-ESC-3: logged amounts >= amberTypicalDayGrams on 4+ days a week for 4 consecutive weeks (the 28 days before today). */
function heavyTrackingWeeks(analysis: Analysis): boolean {
  const { view, days, input } = analysis;
  for (let back = 1; back <= ESCALATION.trackingWeeks; back += 1) {
    const first = view.today - 7 * back;
    let heavyDays = 0;
    for (let day = first; day < first + 7; day += 1) {
      const report = days.reportOf(day);
      if (days.statusOf(day) === 'drank' && report !== undefined && report.grams !== null && report.grams >= input.triageConfig.amberTypicalDayGrams) heavyDays += 1;
    }
    if (heavyDays < ESCALATION.trackingHeavyDaysPerWeek) return false;
  }
  return true;
}

function offersFor(rule: Rule, risk: EffectiveRisk): OfferId[] {
  const careful = risk.abstinenceAdvised || risk.noDrinkingTargets;
  if (rule === 'esc_1') return careful ? ['go_alcohol_free', 'talk_to_doctor_or_pharmacist', 'not_now'] : ['adjust_plan', 'start_break', 'talk_to_someone', 'not_now'];
  if (risk.withdrawalRisk) return ['talk_to_doctor_or_service', 'what_to_say_to_doctor', 'not_now'];
  if (rule === 'esc_2') return careful ? ['go_alcohol_free', 'talk_to_doctor_or_pharmacist', 'not_now'] : ['step_plan_down', 'talk_to_someone', 'not_now'];
  return careful ? ['start_break', 'talk_to_doctor_or_pharmacist', 'not_now'] : ['set_cut_back', 'start_break', 'talk_to_someone', 'not_now'];
}

/**
 * R-ESC-1..3: at most one offer, each rule at most once in 4 weeks (`lastOffered`). `country`
 * (`Settings.country`) picks the heavy weekly reference for R-ESC-2; see `heavyReferenceGrams` for what
 * happens without it. This function IS `journeyRules.escalation` (`DueEscalation`).
 */
export function escalationFor(
  input: DeriveInput,
  lastOffered: Partial<Record<Rule, IsoInstant | null>>,
  country?: CountryCode
): EscalationOffer | null {
  const analysis = analyse(input);
  const { view, goals } = analysis;
  const risk = effectiveRisk(analysis);
  const goal = view.goal;
  const restingMs = ESCALATION.repeatAfterWeeks * 7 * MS_PER_DAY;
  const resting = (rule: Rule): boolean => {
    const last = lastOffered[rule];
    return last !== undefined && last !== null && view.nowMs - instantMs(last) < restingMs;
  };
  const offer = (rule: Rule): EscalationOffer => ({ rule, offers: filterOffers(offersFor(rule, risk), risk) });

  if (goal.mode === 'cut_back') {
    if (goals.evaluatedCutBack(view.today) && !resting('esc_1') && overPlanWeeks(analysis, goal.weekStartsOn) >= ESCALATION.overPlanWeeks) return offer('esc_1');
    if (!resting('esc_2') && goal.weeklyBudgetGrams > heavyReferenceGrams(input.triageConfig, country)) return offer('esc_2');
    return null;
  }
  if (goal.mode === 'tracking' && !resting('esc_3') && heavyTrackingWeeks(analysis)) return offer('esc_3');
  return null;
}
