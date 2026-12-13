// The crisis exemption's trigger (spec 9.9, decision D24), in one place so the limits and the operator
// note (9.6 line 9, `crisis_active`) cannot disagree.
//
// A `chat` request is a crisis request when `state.guardrails.crisisActive` is true, or when a
// server-signed crisis-template turn is in the replay window. "Server-signed" is the caller's job: pass
// only the companion turns whose signature verified (auth/turnSignature.ts). "Crisis-template" is a turn
// with origin 'template' that carries the card of one of the five emergency categories, the ones that set
// the crisis flag on the device (R-FLAG-3).
import type { Moment } from '../generated/protocol/companion.ts';
import { CARD_ID_BY_CATEGORY, EMERGENCY_CATEGORIES } from '../generated/protocol/safety.ts';

/** Cards of the five emergency categories. */
export const CRISIS_CARD_IDS: readonly string[] = EMERGENCY_CATEGORIES.map((category) => CARD_ID_BY_CATEGORY[category]);

export interface VerifiedCompanionTurn {
  origin: 'ai' | 'template';
  cardIds: readonly string[];
}

/** True for a signed turn that is a crisis template. */
export function isCrisisTemplateTurn(turn: VerifiedCompanionTurn): boolean {
  return turn.origin === 'template' && turn.cardIds.some((cardId) => CRISIS_CARD_IDS.includes(cardId));
}

export interface CrisisRequestInput {
  moment: Moment;
  /** `state.guardrails.crisisActive` after R-FLAG-7 parsing (missing or malformed is true). */
  crisisActive: boolean;
  /** Companion turns of the replay window whose signature verified. Unverified turns must not be passed. */
  verifiedTurns: readonly VerifiedCompanionTurn[];
}

export function isCrisisRequest(input: CrisisRequestInput): boolean {
  if (input.moment !== 'chat') return false;
  return input.crisisActive || input.verifiedTurns.some(isCrisisTemplateTurn);
}
