// R-REACT-1..4 (spec 8.8): the check-in reaction. Rule-selected and scripted in every mode, with or without
// AI. It never praises, counts or celebrates an alcohol-free answer while `stopPraiseBlocked` holds. Pure.
import { SHARED_DECKS, SPECIES_DECKS } from '@/content/lines';
import { isCutBackEvaluated } from '@/contracts/ports/rules';
import type { CheckInReaction, CheckInReactionInput, SelectCheckInReaction } from '@/contracts/ports/rules';
import type { DeckLine, JourneyState } from '@/contracts/types';

import { hasUsableReason, isStopPraiseBlocked, pickLine, selectionSeed, stateContext } from './select';
import type { LineContext } from './select';
import { deriveGuardrails, timeBucketAt } from './stateNote';

type ReactionMoment = NonNullable<CheckInReaction['moment']>;

/** The goal modes in which an alcohol-free day is the goal and a drink is a lapse (R-REACT-2). */
const isAbstinenceMode = (state: JourneyState): boolean => state.goal.mode === 'alcohol_free' || state.goal.mode === 'break';

/**
 * R-REACT-2: the deck for an answer when praise is not blocked. Alcohol-free and break: `checkin_af` or
 * `checkin_drank`. Evaluated cut-back: `checkin_on_plan` or `checkin_over_plan`, by `onPlan`. Everything
 * else (a skipped answer, a day the plan does not evaluate, a plan that is not measured at all) gets the
 * honest-logging deck: "is the plan measured" is `isCutBackEvaluated(state)` and nothing else, so a plan under
 * `noDrinkingTargets` is never told it is on or over plan, whatever `onPlan` holds.
 */
export function reactionMomentFor(state: JourneyState, answer: CheckInReactionInput['answer'], onPlan: boolean | null): ReactionMoment {
  if (isStopPraiseBlocked(state)) return 'checkin_logged';
  if (isAbstinenceMode(state)) {
    if (answer === 'af') return 'checkin_af';
    if (answer === 'drank') return 'checkin_drank';
    return 'checkin_logged';
  }
  if (isCutBackEvaluated(state) && answer !== 'none') {
    if (onPlan === true) return 'checkin_on_plan';
    if (onPlan === false) return 'checkin_over_plan';
  }
  return 'checkin_logged';
}

/** The plain acknowledgement shown instead of a pet line while a crisis card is active (R-REACT-3, R-FLAG-3). */
export function crisisAcknowledgement(): DeckLine {
  return SHARED_DECKS.logged[0];
}

export const selectCheckInReaction: SelectCheckInReaction = (input) => {
  const { state } = input;
  // R-REACT-3: no pet line and no pose change; the screen shows the plain "Logged.". This shape is the
  // documented contract (`CheckInReaction.wireText`): `moment` and `lineId` null, the acknowledgement as `wireText`.
  if (state.flags.crisisActiveUntil !== null) {
    return { moment: null, lineId: null, wireText: crisisAcknowledgement().text, pose: 'unchanged' };
  }

  const blocked = isStopPraiseBlocked(state);
  const guardrails = deriveGuardrails(state, input.now, input.today);
  const context: LineContext = {
    ...stateContext(state, guardrails),
    bucket: timeBucketAt(input.now, input.tzOffsetMin),
    hasReason: hasUsableReason(input.reasons),
    n: null,
  };
  // R-REACT-1: both answers get the same honest-logging line and the static `proud` pose.
  // R-REACT-2: otherwise the deck follows the answer and the pose comes from `selectMood`.
  const wanted = reactionMomentFor(state, input.answer, input.onPlan);
  const pose: CheckInReaction['pose'] = blocked ? 'static_proud' : 'select_mood';
  const decks = SPECIES_DECKS[input.pet.species];
  // R-REACT-4: every line of the praise decks carries `not_quiet_window`, so even a deck chosen by mistake
  // yields nothing here; the honest-logging deck is always the fallback.
  const order: ReactionMoment[] = wanted === 'checkin_logged' ? ['checkin_logged'] : [wanted, 'checkin_logged'];
  for (const moment of order) {
    const seed = selectionSeed(input.pet.seed, [moment, input.forDay, input.recentLineIds.length, input.recentLineIds[input.recentLineIds.length - 1] ?? '']);
    const line = pickLine(decks[moment], context, input.recentLineIds, seed);
    if (line !== null) return { moment, lineId: line.id, wireText: line.text, pose };
  }
  // Unreachable while the decks pass their content tests: the honest-logging deck has a line for every context.
  const plain = crisisAcknowledgement();
  return { moment: 'checkin_logged', lineId: plain.id, wireText: plain.text, pose };
};
