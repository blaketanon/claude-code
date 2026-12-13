// R-TRI-12, second half: the result cards of 10.3 with every variant chosen. The ids and their order come
// from `TriageOutcome.cards` (written by `triage`); the wording comes from content/safety/copy/result-cards.json.
// Pure: no react, react-native or expo import.
import type { ComposeResultCards } from '@/contracts/ports/rules';
import { RESULT_CARD_ACTIONS } from '@/contracts/safetyCards';
import type { ResultCardContent } from '@/contracts/safetyCards';
import type { ResultCardId, SafetyAnswers, TriageOutcome, TriageReason } from '@/contracts/types';

import { RESULT_CARDS_COPY } from './content';
import type { ResultCardsCopy } from './content';

/** Reasons that mean "your answers suggest": the first match for the withdrawal card's first sentence (10.3). */
const ANSWER_REASONS: readonly TriageReason[] = [
  'heavy_daily', 'morning_drink', 'symptoms', 'past_severe', 'audit_20_plus', 'logged_heavy_daily', 'heavy_budget',
];
/** The reasons that can make the tier amber (R-TRI-5). */
const AMBER_REASONS: readonly TriageReason[] = ['daily_drinking', 'raised_amount', 'undisclosed'];

function withdrawalFirstSentence(reasons: readonly TriageReason[], copy: ResultCardsCopy): string {
  if (reasons.some((reason) => ANSWER_REASONS.includes(reason))) return copy.withdrawal.firstSentence.answers;
  if (reasons.includes('seizures')) return copy.withdrawal.firstSentence.seizures;
  if (reasons.includes('sedatives')) return copy.withdrawal.firstSentence.sedatives;
  return copy.withdrawal.firstSentence.nonAnswers;
}

function card(id: ResultCardId, title: string | null, body: string[], lastLine: string | null = null): ResultCardContent {
  return { id, title, body, actions: RESULT_CARD_ACTIONS[id], lastLine };
}

function compose(id: ResultCardId, outcome: TriageOutcome, answers: SafetyAnswers, copy: ResultCardsCopy): ResultCardContent {
  switch (id) {
    case 'urgent_same_day':
      return card(id, copy.urgentSameDay.title, [copy.urgentSameDay.body], copy.urgentSameDay.lastLine);
    case 'withdrawal':
      return card(id, copy.withdrawal.title, [withdrawalFirstSentence(outcome.reasons, copy), copy.withdrawal.common], copy.withdrawal.lastLine);
    case 'pregnancy':
      return card(id, null, [copy.pregnancy.body]);
    case 'abstinence_only': {
      // Shown in its one-line form under the urgent or the withdrawal card.
      const oneLine = outcome.cards.includes('urgent_same_day') || outcome.cards.includes('withdrawal');
      // "When S8 was not answered, add: We won't show drinking targets."
      const noTargets = answers.pregnantOrTrying === 'prefer_not_to_say' ? [copy.abstinenceOnly.noTargets] : [];
      return oneLine
        ? card(id, null, [copy.abstinenceOnly.oneLine, ...noTargets])
        : card(id, copy.abstinenceOnly.title, [copy.abstinenceOnly.body, ...noTargets]);
    }
    case 'amber': {
      // The replacement sentence says "You chose not to say how much you usually drink". That is true only of
      // someone who chose "Rather not say" on S2. A non-answer on S1 (which routes as 5-7 days, 10.2) or an S2
      // that was never asked is also recorded as `undisclosed`, and gets the standard lead instead.
      const amberReasons = outcome.reasons.filter((reason) => AMBER_REASONS.includes(reason));
      const onlyUndisclosed = answers.typicalDayGrams === 'undisclosed' && amberReasons.length === 1 && amberReasons[0] === 'undisclosed';
      return card(id, copy.amber.title, [`${onlyUndisclosed ? copy.amber.leadUndisclosedOnly : copy.amber.lead} ${copy.amber.rest}`]);
    }
    case 'green':
      return card(id, copy.green.title, [copy.green.body]);
    case 'undisclosed_line':
      return card(id, null, [copy.undisclosedLine.body]);
  }
}

export const composeResultCards: ComposeResultCards = ({ outcome, answers }) =>
  outcome.cards.map((id) => compose(id, outcome, answers, RESULT_CARDS_COPY));
