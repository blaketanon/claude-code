// Spec 8.4 and 5.7: goal days, the parity rule, cut-back evaluation and guardrails, and what the app may offer.
// R-OFFER-1 lives here once (`filterOffers`); every surface that offers anything calls it.
export { CUT_BACK_OFFERS, STOP_OR_CUT_BACK_OFFERS, filterOffers } from './offers';
export { checkGoal } from './checkGoal';
export { escalationFor, heavyReferenceGrams } from './escalation';
export { buildGoalModel, currentWeek } from './goalDays';
export type { CutBackGoal, GoalModel } from './goalDays';
