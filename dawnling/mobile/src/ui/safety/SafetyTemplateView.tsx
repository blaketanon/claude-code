// Draws one bundled safety template (spec 10.6, 10.7) on the safety surface: its exact words with the
// placeholders resolved for the user's region, its helpline rows from the registry, and its buttons in the
// spec's order, each either working or absent (10.11 fallbacks, root-gate rules).
import type { ReactElement } from 'react';

import { useJourney, useSafetyKit } from '@/contracts/ports/react';
import { ADD_PERSON_TEMPLATES, CARDS_WITHOUT_LAST_LINE, RESULT_CARD_ACTIONS, SAFETY_CARD_ACTIONS, templateIdForCard } from '@/contracts/safetyCards';
import type { ResultCardContent, SafetyTemplateId } from '@/contracts/safetyCards';
import { TEST_IDS } from '@/contracts/testIds';
import type { JourneyState } from '@/contracts/types';

import type { CardFoldProps } from './SafetyCard';
import { SafetyContent } from './SafetyContent';
import type { CardBehaviourProps } from './SafetyContent';

const selectWithdrawalRisk = (state: JourneyState): boolean => state.risk.withdrawalRisk;
const selectClinicianContact = (state: JourneyState): JourneyState['clinicianContact'] => state.clinicianContact;

export interface SafetyTemplateViewProps extends CardBehaviourProps, CardFoldProps {
  /**
   * A template id, or a card id as the wire and the spec write it: `safety.tonight` and `safety.stopping_now`
   * are turned into their variant for this user here (`templateIdForCard`). An unknown id draws nothing.
   */
  cardId: string;
  /** 'large': very large type, for `safety.bystander` on /help/show-someone. */
  size?: 'normal' | 'large';
  /** Default `TEST_IDS.safety.card(<the id as given>)`, e.g. 'safety-card-safety-tonight' for either Tonight variant. */
  testID?: string;
}

export function SafetyTemplateView({ cardId, size = 'normal', testID, surface, ...behaviour }: SafetyTemplateViewProps): ReactElement | null {
  const safety = useSafetyKit();
  const withdrawalRisk = useJourney(selectWithdrawalRisk);
  const clinicianContact = useJourney(selectClinicianContact);

  const templateId = templateIdForCard(cardId, { withdrawalRisk, clinicianContact });
  const template = safety.template(templateId);
  if (template === null) return null;

  const known = templateId as SafetyTemplateId;
  const actions = SAFETY_CARD_ACTIONS[known] ?? [];
  return (
    <SafetyContent
      {...behaviour}
      testID={testID ?? TEST_IDS.safety.card(cardId)}
      title={template.title === '' ? null : template.title}
      body={template.body}
      actions={actions}
      lastLine={!CARDS_WITHOUT_LAST_LINE.includes(known)}
      size={size}
      surface={surface ?? (ADD_PERSON_TEMPLATES.includes(known) ? 'sos' : 'card')}
    />
  );
}

export interface ResultCardViewProps extends Omit<CardBehaviourProps, 'surface'> {
  /** One card of `SafetyKit.resultCards(...)`, drawn exactly as composed (R-TRI-12). */
  card: ResultCardContent;
  testID?: string;
}

/** A result card of the safety check (10.3) on the safety surface. It carries its own last line, not the crisis one. */
export function ResultCardView({ card, testID, ...behaviour }: ResultCardViewProps): ReactElement {
  return (
    <SafetyContent
      {...behaviour}
      testID={testID ?? TEST_IDS.onboarding.resultCard(card.id)}
      title={card.title}
      body={card.body}
      actions={card.actions ?? RESULT_CARD_ACTIONS[card.id]}
      lastLine={card.lastLine ?? false}
    />
  );
}
