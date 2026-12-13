// The body check (spec 10.5): "Quick body check. Any of these right now?" as a two-tier tick list (emergency
// signs, milder signs) and [None of these], then the response to what was ticked. The words are domain-safety's
// `body-check.json`, reached through the safety kit; the form records nothing itself: the screen that shows
// it calls `commands.recordBodyCheck` with the answer.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { View } from 'react-native';

import { usePorts, useSafetyKit } from '@/contracts/ports/react';
import { BODY_CHECK_MILDER_ACTIONS } from '@/contracts/safetyCards';
import type { BodyCheckEmergencySign, BodyCheckMilderSign, BodyCheckOutcome } from '@/contracts/safetyCards';
import { TEST_IDS } from '@/contracts/testIds';

import { AppText } from '../primitives/AppText';
import { Button } from '../primitives/Button';
import { CheckRow } from '../primitives/choices';
import { Divider } from '../primitives/layout';
import { useTheme } from '../theme/ThemeProvider';
import { SafetyCard } from './SafetyCard';
import { SafetyContent } from './SafetyContent';
import type { CardBehaviourProps } from './SafetyContent';
import { SafetyTemplateView } from './SafetyTemplateView';

export type BodyCheckSign = BodyCheckEmergencySign | BodyCheckMilderSign;

export interface BodyCheckAnswer {
  /** Exactly the two facts `commands.recordBodyCheck` takes. */
  emergencySign: boolean;
  milderSign: boolean;
  /** Any emergency sign wins over any milder sign (10.5). */
  outcome: BodyCheckOutcome;
}

/** The response a set of ticks leads to: any emergency sign, else any milder sign, else none. */
export function bodyCheckOutcome(emergencySign: boolean, milderSign: boolean): BodyCheckOutcome {
  if (emergencySign) return 'emergency';
  return milderSign ? 'milder' : 'none';
}

export interface BodyCheckFormProps {
  /** Called once, with the answer, when the user continues. */
  onSubmit: (answer: BodyCheckAnswer) => void;
}

export function BodyCheckForm({ onSubmit }: BodyCheckFormProps): ReactElement {
  const theme = useTheme();
  const { copy } = usePorts();
  const content = useSafetyKit().bodyCheck();
  const [ticked, setTicked] = useState<readonly BodyCheckSign[]>([]);
  const [none, setNone] = useState(false);

  const toggle = (sign: BodyCheckSign): void => {
    setNone(false);
    setTicked(ticked.includes(sign) ? ticked.filter((other) => other !== sign) : [...ticked, sign]);
  };
  const chooseNone = (): void => {
    setTicked([]);
    setNone(!none);
  };
  const submit = (): void => {
    const emergencySign = content.emergencySigns.some((sign) => ticked.includes(sign.id));
    const milderSign = content.milderSigns.some((sign) => ticked.includes(sign.id));
    onSubmit({ emergencySign, milderSign, outcome: bodyCheckOutcome(emergencySign, milderSign) });
  };

  return (
    <SafetyCard testID={TEST_IDS.safety.bodyCheckForm} title={content.question} lastLine={false}>
      <View style={{ gap: theme.spacing.sm }}>
        {content.emergencySigns.map((sign) => (
          <CheckRow key={sign.id} testID={TEST_IDS.safety.bodyCheckSign(sign.id)} label={sign.label} selected={ticked.includes(sign.id)} onPress={() => toggle(sign.id)} />
        ))}
      </View>
      <Divider />
      <View style={{ gap: theme.spacing.sm }}>
        {content.milderSigns.map((sign) => (
          <CheckRow key={sign.id} testID={TEST_IDS.safety.bodyCheckSign(sign.id)} label={sign.label} selected={ticked.includes(sign.id)} onPress={() => toggle(sign.id)} />
        ))}
      </View>
      <Divider />
      <CheckRow testID={TEST_IDS.safety.bodyCheckNone} label={content.noneLabel} selected={none} onPress={chooseNone} />
      <Button testID={TEST_IDS.safety.bodyCheckSubmit} label={copy.actions.continue} disabled={!none && ticked.length === 0} onPress={submit} />
    </SafetyCard>
  );
}

export interface BodyCheckResultProps extends CardBehaviourProps {
  outcome: BodyCheckOutcome;
}

/**
 * The response to a body check (10.5): the withdrawal-emergency card, the "contact {urgent advice} today"
 * message with its two buttons, or the thanks line. The app never says "you're fine": the words are the
 * content's, drawn as they are.
 */
export function BodyCheckResult({ outcome, ...behaviour }: BodyCheckResultProps): ReactElement {
  const safety = useSafetyKit();
  const content = safety.bodyCheck();
  return (
    <View testID={TEST_IDS.safety.bodyCheckResult} accessibilityLiveRegion="polite">
      {outcome === 'emergency' ? (
        <SafetyTemplateView {...behaviour} cardId={content.outcomes.emergencyTemplateId} />
      ) : outcome === 'milder' ? (
        <SafetyContent {...behaviour} title={null} body={[content.outcomes.milder]} actions={BODY_CHECK_MILDER_ACTIONS} lastLine />
      ) : (
        <SafetyCard lastLine={false}>
          <AppText>{safety.renderLine(content.outcomes.none)}</AppText>
        </SafetyCard>
      )}
    </View>
  );
}
