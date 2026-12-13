// Triage at write time (spec 10.2, 10.3): R-TRI-1..7, R-TRI-9, R-TRI-12 and R-TRI-13.
// The log-derived halves of R-TRI-8a and R-TRI-13 (which days were heavy, whether a flag is still latched)
// belong to domain-journey and arrive here as plain data in `TriageInput.latched`.
// Pure: no react, react-native or expo import.
import { GOAL_MODE_ORDER, HEAVY_EPISODE, LOGGED_HEAVY_DAILY, SAFETY_CHECK_REASK_DAYS } from '@/contracts/constants';
import type { EffectiveTriageConfig, Triage, TriageInput } from '@/contracts/ports/rules';
import { addDays } from '@/contracts/schemas';
import type { GoalMode, ResultCardId, SafetyAnswers, Tier, TriageConfig, TriageOutcome, TriageReason, Tri } from '@/contracts/types';

// R-CB-2 (a weekly budget of at least 5 x heavyDailyGrams latches the flag, `TriageInput.latched.heavyBudget`):
// ONE definition, in the contracts, shared with domain-journey's `checkGoal`.
export { isHeavyBudget } from '@/contracts/selectors';

/** R-TRI-9: a licensed AUDIT total at or above this sets `withdrawalRisk`, although no AUDIT questionnaire ships. */
export const AUDIT_WITHDRAWAL_RISK_TOTAL = 20;

/** The order reasons are reported in: the order of the `TriageReason` union. */
const REASON_ORDER: readonly TriageReason[] = [
  'heavy_daily', 'morning_drink', 'symptoms', 'past_severe', 'sedatives', 'seizures', 'audit_20_plus', 'logged_heavy_daily', 'heavy_budget',
  'undisclosed', 'pregnancy', 'liver', 'medicine', 'daily_drinking', 'raised_amount', 'under_purchase_age',
];

const notNo = (answer: Tri): boolean => answer !== 'no';

/**
 * S2 has no real answer: "Rather not say", or `not_asked` although S1 is not None. S2 is skipped only when
 * S1 = None (7.1), so a `not_asked` beside any other S1 is a missing answer (S1 was changed after S2 was
 * skipped, or the stored answers are stale) and routes exactly as "Rather not say" does. Nothing here trusts
 * the caller to have kept the two items consistent: the schema accepts the pair, so triage is the last check.
 */
export function amountUndisclosed(answers: Pick<SafetyAnswers, 'daysPerWeek' | 'typicalDayGrams'>): boolean {
  return answers.typicalDayGrams === 'undisclosed' || (answers.typicalDayGrams === 'not_asked' && answers.daysPerWeek !== '0');
}

/**
 * True when any item had a non-answer: "Prefer not to say" on S1 or S3-S10, "Rather not say" (or no answer
 * at all, see `amountUndisclosed`) on S2. "Not sure" and "I haven't gone a day without" on S4 are real answers.
 */
export function hasNonAnswer(answers: SafetyAnswers): boolean {
  return (
    answers.daysPerWeek === 'prefer_not_to_say' ||
    amountUndisclosed(answers) ||
    answers.morningDrink === 'prefer_not_to_say' ||
    answers.symptomsWithout === 'prefer_not_to_say' ||
    answers.pastSevereWithdrawal === 'prefer_not_to_say' ||
    answers.sedativeOrOpioidUse === 'prefer_not_to_say' ||
    answers.seizureCondition === 'prefer_not_to_say' ||
    answers.pregnantOrTrying === 'prefer_not_to_say' ||
    answers.liverDisease === 'prefer_not_to_say' ||
    answers.interactingMedicine === 'prefer_not_to_say'
  );
}

/** R-TRI-7: `effective = max(min(bundled, remote), minHeavyDailyGrams)`. Remote config may only tighten. */
export const effectiveTriageConfig: EffectiveTriageConfig = (bundled, remote) => {
  const remoteValue = remote?.heavyDailyGrams;
  const usable = typeof remoteValue === 'number' && Number.isFinite(remoteValue) && remoteValue > 0;
  const tightened = usable ? Math.min(bundled.heavyDailyGrams, remoteValue) : bundled.heavyDailyGrams;
  const heavyDailyGrams = Math.max(tightened, bundled.minHeavyDailyGrams);
  // A floor above the bundled value would loosen the rule: the bundled value is then the answer.
  const effective = Math.min(heavyDailyGrams, bundled.heavyDailyGrams);
  return effective === bundled.heavyDailyGrams ? bundled : { ...bundled, heavyDailyGrams: effective };
};

interface Flags {
  withdrawalRisk: boolean;
  abstinenceAdvised: boolean;
  noDrinkingTargets: boolean;
  urgentSameDay: boolean;
  tier: Tier;
  reasons: TriageReason[];
}

function assess(answers: SafetyAnswers, config: TriageConfig, belowPurchaseAge: boolean, latched: TriageInput['latched']): Flags {
  const reasons = new Set<TriageReason>();
  const add = (condition: boolean, reason: TriageReason): boolean => {
    if (condition) reasons.add(reason);
    return condition;
  };
  /** A yes is the item's own reason. A non-answer routes the same way (10.2) and is recorded once, as `undisclosed`, below. */
  const item = (answer: Tri, reason: TriageReason): boolean => add(answer === 'yes', reason) || answer === 'prefer_not_to_say';

  const grams = answers.typicalDayGrams;
  const noAmount = amountUndisclosed(answers);
  const amount = typeof grams === 'number' ? grams : null;
  // S1: "prefer not to say" routes as 5-7 days.
  const dailyOrUnsaid = answers.daysPerWeek === '5_7' || answers.daysPerWeek === 'prefer_not_to_say';

  // R-TRI-1
  const morning = item(answers.morningDrink, 'morning_drink');
  // S4: "not sure" and "I haven't gone a day without" are real answers that are not No.
  const symptoms =
    answers.symptomsWithout === 'prefer_not_to_say' || add(answers.symptomsWithout !== 'no', 'symptoms');
  const pastSevere = item(answers.pastSevereWithdrawal, 'past_severe');
  const sedatives = item(answers.sedativeOrOpioidUse, 'sedatives');
  const seizures = item(answers.seizureCondition, 'seizures');
  const heavyDaily = add(dailyOrUnsaid && amount !== null && amount >= config.heavyDailyGrams, 'heavy_daily');
  const dailyUndisclosed = dailyOrUnsaid && noAmount;
  // R-TRI-9
  const audit = add(answers.licensedAuditTotal !== undefined && answers.licensedAuditTotal >= AUDIT_WITHDRAWAL_RISK_TOTAL, 'audit_20_plus');
  // R-TRI-13: a log-derived condition that still holds keeps the flag, whatever the new answers say.
  const loggedHeavyDaily = add(latched.loggedHeavyDaily, 'logged_heavy_daily');
  const heavyBudget = add(latched.heavyBudget, 'heavy_budget');
  const withdrawalRisk =
    morning || symptoms || pastSevere || sedatives || seizures || heavyDaily || dailyUndisclosed || audit || loggedHeavyDaily || heavyBudget;

  // R-TRI-2
  const pregnancy = item(answers.pregnantOrTrying, 'pregnancy');
  const liver = item(answers.liverDisease, 'liver');
  const medicine = item(answers.interactingMedicine, 'medicine');
  const abstinenceAdvised = withdrawalRisk || pregnancy || liver || medicine;

  // R-TRI-3
  const underAge = add(belowPurchaseAge, 'under_purchase_age');
  const noDrinkingTargets = notNo(answers.pregnantOrTrying) || underAge;

  // R-TRI-5. The two amber reasons explain an amber tier, so they are recorded only when the tier is amber.
  const raised = amount !== null && amount >= config.amberTypicalDayGrams;
  const tier: Tier = abstinenceAdvised ? 'red' : dailyOrUnsaid || raised || noAmount ? 'amber' : 'green';
  if (tier === 'amber') {
    add(answers.daysPerWeek === '5_7', 'daily_drinking');
    add(raised, 'raised_amount');
  }
  // Every non-answer routes to the more careful outcome somewhere above, so it is always a reason.
  add(hasNonAnswer(answers), 'undisclosed');

  return {
    withdrawalRisk,
    abstinenceAdvised,
    noDrinkingTargets,
    // R-TRI-4
    urgentSameDay: answers.pregnantOrTrying === 'yes' && withdrawalRisk,
    tier,
    reasons: REASON_ORDER.filter((reason) => reasons.has(reason)),
  };
}

/** R-TRI-12: the result cards in display order, each at most once. */
function composeCardIds(answers: SafetyAnswers, flags: Flags): ResultCardId[] {
  const cards: ResultCardId[] = [];
  if (flags.urgentSameDay) cards.push('urgent_same_day');
  else {
    if (flags.withdrawalRisk) cards.push('withdrawal');
    if (answers.pregnantOrTrying === 'yes') cards.push('pregnancy');
  }
  if (notNo(answers.liverDisease) || notNo(answers.interactingMedicine) || answers.pregnantOrTrying === 'prefer_not_to_say') {
    cards.push('abstinence_only');
  }
  if (cards.length === 0) cards.push(flags.tier === 'amber' ? 'amber' : 'green');
  if (hasNonAnswer(answers)) cards.push('undisclosed_line');
  return cards;
}

/** R-TRI-6: an honest answer never removes any option other than cut-back under `noDrinkingTargets`. */
function allowedModesFor(noDrinkingTargets: boolean): GoalMode[] {
  return GOAL_MODE_ORDER.filter((mode) => !(noDrinkingTargets && mode === 'cut_back'));
}

export const triage: Triage = (input) => {
  const flags = assess(input.answers, input.config, input.belowPurchaseAge, input.latched);
  const outcome: TriageOutcome = {
    tier: flags.tier,
    reasons: flags.reasons,
    withdrawalRisk: flags.withdrawalRisk,
    abstinenceAdvised: flags.abstinenceAdvised,
    noDrinkingTargets: flags.noDrinkingTargets,
    urgentSameDay: flags.urgentSameDay,
    allowedModes: allowedModesFor(flags.noDrinkingTargets),
    defaultMode: flags.withdrawalRisk ? 'getting_ready' : flags.abstinenceAdvised ? 'alcohol_free' : null,
    cards: composeCardIds(input.answers, flags),
    configVersion: input.config.version,
    nextReaskOn: addDays(input.today, SAFETY_CHECK_REASK_DAYS),
  };
  return outcome;
};

// ---------------------------------------------------------------------------------------------------
// R-TRI-8a and R-TRI-LIVE as rules over plain data
// ---------------------------------------------------------------------------------------------------

/** One LOGGED day as these two rules see it: what was reported, and how much if an amount was given. */
export interface LoggedDay {
  status: 'af' | 'drank';
  grams: number | null;
}

/**
 * Heavy days (`grams >= heavyDailyGrams`) plus drinking days with no amount recorded, among the last 7
 * logged days. Unknown amounts count on purpose, so the rules work for a one-tap "I drank".
 * `loggedDays` is oldest first; days with no report are not in it.
 */
export function heavyOrUnknownDays(loggedDays: readonly LoggedDay[], config: Pick<TriageConfig, 'heavyDailyGrams'>): number {
  return loggedDays
    .slice(-HEAVY_EPISODE.windowLoggedDays)
    .filter((day) => day.status === 'drank' && (day.grams === null || day.grams >= config.heavyDailyGrams)).length;
}

/**
 * R-TRI-8a (heavy episode: 3 or more) and R-TRI-LIVE (5 or more, which latches the withdrawal-risk flag).
 * NOT public API: the app reads both answers from the event log through `journeyRules.logRisk`
 * (domain-journey), and a second public implementation could drift from it. This is the rule stated over
 * plain data for this module's own tests of R-TRI-13 (`TriageInput.latched.loggedHeavyDaily`); it is not
 * exported from the module's index.
 */
export function logRiskOf(loggedDays: readonly LoggedDay[], config: Pick<TriageConfig, 'heavyDailyGrams'>): { heavyEpisode: boolean; loggedHeavyDaily: boolean } {
  const count = heavyOrUnknownDays(loggedDays, config);
  return { heavyEpisode: count >= HEAVY_EPISODE.minDays, loggedHeavyDaily: count >= LOGGED_HEAVY_DAILY.minDays };
}
