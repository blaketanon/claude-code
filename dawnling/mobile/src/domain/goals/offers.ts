// R-OFFER-1 (spec 5.7): every offer the app itself makes is filtered by flags, wherever it appears. This is
// the ONE implementation; every surface that offers anything calls it (R-ESC-1..3, the weekly goal review,
// /break-complete, R-CB-1's alternative, Home cards). Pure.
import type { OfferId } from '@/contracts/ports/rules';
import type { EffectiveRisk } from '@/contracts/types';

/** (a) Never offered to a withdrawal-risk user: a break, going alcohol-free, a cut-back plan. */
export const STOP_OR_CUT_BACK_OFFERS: readonly OfferId[] = ['start_break', 'go_alcohol_free', 'set_cut_back'];
/** (b) Never offered with `abstinenceAdvised` or `noDrinkingTargets`: setting, stepping down or adjusting a cut-back plan. */
export const CUT_BACK_OFFERS: readonly OfferId[] = ['set_cut_back', 'adjust_plan', 'step_plan_down'];

/**
 * (a) `withdrawalRisk`: no break, alcohol-free or cut-back offer of any kind; [Talk to a doctor or alcohol
 *     service] takes their place, once, at the position of the first removed offer.
 * (b) `abstinenceAdvised` or `noDrinkingTargets` (without withdrawal risk): no cut-back offer; [Go
 *     alcohol-free for now] and [Talk to your doctor or pharmacist] take its place.
 * (c) The order of what remains is kept, nothing is duplicated, and `allowedModes` is never touched: this
 *     filters what the app OFFERS, never what the user may choose (R-TRI-6).
 */
export function filterOffers(offers: readonly OfferId[], risk: EffectiveRisk): OfferId[] {
  const out: OfferId[] = [];
  const push = (offer: OfferId): void => {
    if (!out.includes(offer)) out.push(offer);
  };
  for (const offer of offers) {
    if (risk.withdrawalRisk && (STOP_OR_CUT_BACK_OFFERS.includes(offer) || CUT_BACK_OFFERS.includes(offer))) push('talk_to_doctor_or_service');
    else if ((risk.abstinenceAdvised || risk.noDrinkingTargets) && CUT_BACK_OFFERS.includes(offer)) {
      // Reached only without withdrawal risk: under (a) "go alcohol-free" is itself never offered.
      push('go_alcohol_free');
      push('talk_to_doctor_or_pharmacist');
    } else push(offer);
  }
  return out;
}
