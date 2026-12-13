// The sheets the overlay host draws besides Help and Report: a confirmation, Reach a person, the safety
// cards, "Storage is full" and the break card. Each is one `Sheet`; none is a native modal (spec 6.1).
// A sheet stays mounted while Help is open over it, so what the user did in it is still there afterwards.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { View } from 'react-native';

import { CHAT_HISTORY_CAPS } from '@/contracts/constants';
import { useJourney, usePorts, useRootGate, useSafetyKit } from '@/contracts/ports/react';
import { ROUTES } from '@/contracts/routes';
import { ROW_TOKENS, templateIdForCard } from '@/contracts/safetyCards';
import type { CardActionId, PlaceholderKind } from '@/contracts/safetyCards';
import { TEST_IDS } from '@/contracts/testIds';
import type { JourneyState } from '@/contracts/types';
import type { OverlayRequest } from '@/contracts/uiBus';

import { HelpContent } from '../help/HelpContent';
import { useCloseOverlay, useKitNavigation } from '../navigation';
import { AppText } from '../primitives/AppText';
import { Button } from '../primitives/Button';
import { buildCardButtons, cardActionTestId, regionLinks, splitRows } from '../safety/actions';
import { HelplineRow } from '../safety/SafetyCard';
import { useCardActions } from '../safety/SafetyContent';
import { SafetyTemplateView } from '../safety/SafetyTemplateView';
import { useTheme } from '../theme/ThemeProvider';
import { Sheet } from './Sheet';

type RequestOf<K extends OverlayRequest['kind']> = Extract<OverlayRequest, { kind: K }>;

const selectWithdrawalRisk = (state: JourneyState): boolean => state.risk.withdrawalRisk;
const selectClinicianContact = (state: JourneyState): JourneyState['clinicianContact'] => state.clinicianContact;

// ---------------------------------------------------------------------------------------------------
// Help
// ---------------------------------------------------------------------------------------------------

export function HelpSheet({ view = 'main' }: { view?: 'main' | 'regions' }): ReactElement {
  const { copy } = usePorts();
  const close = useCloseOverlay();
  return (
    <Sheet kind="help" title={copy.help.sheetTitle} onClose={close} surface="safety">
      <HelpContent initialView={view} />
    </Sheet>
  );
}

// ---------------------------------------------------------------------------------------------------
// Confirmation
// ---------------------------------------------------------------------------------------------------

/**
 * A question with two answers. The answer leaves as an `overlay/result` event with the request's id; closing
 * the sheet any other way answers "no". A destructive confirmation is never red (12.8): instead the safe
 * answer is the filled button and comes first.
 */
export function ConfirmSheet({ request }: { request: RequestOf<'confirm'> }): ReactElement {
  const { ui } = usePorts();
  const answer = (confirmed: boolean): void => ui.emit({ type: 'overlay/result', id: request.id, confirmed });
  const destructive = request.tone === 'destructive';
  const confirm = (
    <Button
      key="ok"
      testID={TEST_IDS.confirmOk}
      variant={destructive ? 'secondary' : 'primary'}
      label={request.confirmLabel}
      onPress={() => answer(true)}
    />
  );
  const cancel = (
    <Button
      key="cancel"
      testID={TEST_IDS.confirmCancel}
      variant={destructive ? 'primary' : 'secondary'}
      label={request.cancelLabel}
      onPress={() => answer(false)}
    />
  );
  return (
    <Sheet kind="confirm" title={request.title} onClose={() => answer(false)}>
      {request.body !== null ? <AppText>{request.body}</AppText> : null}
      {destructive ? [cancel, confirm] : [confirm, cancel]}
    </Sheet>
  );
}

// ---------------------------------------------------------------------------------------------------
// Reach a person (9.4 offer_reach_out, 11.3)
// ---------------------------------------------------------------------------------------------------

/** The registry row of a helpline (name, cost, hours), or nothing for the support person or a missing entry. */
function HelplineRowFor({ kind }: { kind: PlaceholderKind }): ReactElement | null {
  const entry = useSafetyKit().resolve(kind).entry;
  return kind === 'support_person' || entry === null ? null : <HelplineRow kind={kind} entry={entry} />;
}

const REACH_ACTIONS: readonly CardActionId[] = ['call:support_person', 'text:support_person', 'call:alcohol_helpline', 'call:crisis_line'];

/**
 * [Call {support person}] [Text {support person}] [Call {alcohol helpline}] [Call {crisis line}], each
 * resolved by 10.11: with no support person the first two become one [Add a person]; a missing helpline
 * becomes [Find a service] / [Find a helpline]. The text button opens the composer with an editable draft.
 * The app never sends anything itself. Afterwards "Did you reach someone?": both answers are thanked with
 * the same words; "Yes" is also the day's "reached out" recovery action.
 */
export function ReachPersonSheet(): ReactElement {
  const theme = useTheme();
  const { copy, commands, diagnostics } = usePorts();
  const safety = useSafetyKit();
  const { gate } = useRootGate();
  const close = useCloseOverlay();
  const { press, linkFailed } = useCardActions({});
  const [stage, setStage] = useState<'choose' | 'asked' | 'thanked'>('choose');

  const resolve = (kind: PlaceholderKind) => safety.resolve(kind, { surface: 'sos' });
  const buttons = buildCardButtons({
    actions: REACH_ACTIONS,
    gate,
    copy,
    resolve,
    links: regionLinks(safety.registry(), safety.region()),
    smsDraft: copy.reachPerson.smsDraft,
  });

  const answer = (reached: boolean): void => {
    // Nothing is logged where the gate forbids it (R-AGE-3); the thanks are the same either way.
    if (reached && (gate === 'app' || gate === 'onboarding')) {
      commands.recordRecoveryAction({ action: 'reached_out', refId: null }).catch((error: unknown) => diagnostics.record(error, null));
    }
    setStage('thanked');
  };

  return (
    <Sheet kind="reach_person" title={copy.reachPerson.title} onClose={close}>
      {stage === 'thanked' ? (
        <>
          <AppText accessibilityLiveRegion="polite">{copy.reachPerson.thanks}</AppText>
          <Button label={copy.common.ok} onPress={close} />
        </>
      ) : (
        <>
          {buttons.map((button, index) =>
            button.type === 'note' ? (
              <AppText key={button.id} testID={cardActionTestId(button.id)} weight="bold">
                {button.text}
              </AppText>
            ) : (
              <View key={button.id} style={{ gap: theme.spacing.sm }}>
                {/* A helpline button shows only a number, so the line's name, cost and hours stand above it. */}
                {button.type === 'call' ? <HelplineRowFor kind={button.kind} /> : null}
                <Button
                  testID={cardActionTestId(button.id)}
                  variant={index === 0 ? 'primary' : 'secondary'}
                  icon={button.type === 'call' ? 'phone' : button.type === 'text' ? 'message' : button.type === 'link' ? 'external' : 'person'}
                  label={button.label}
                  onPress={() => {
                    press(button);
                    if (button.type === 'call' || button.type === 'text') setStage('asked');
                  }}
                />
              </View>
            )
          )}
          {linkFailed ? (
            <AppText weight="bold" accessibilityLiveRegion="polite">
              {copy.help.dialLocalEmergency}
            </AppText>
          ) : null}
          {stage === 'asked' ? (
            <View style={{ gap: theme.spacing.sm, paddingTop: theme.spacing.sm }}>
              <AppText variant="title" header accessibilityLiveRegion="polite">
                {copy.reachPerson.didYouReach}
              </AppText>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
                <View style={{ flexGrow: 1, flexBasis: 0, minWidth: 120 }}>
                  <Button testID={TEST_IDS.sos.reachedYes} variant="secondary" label={copy.reachPerson.yes} onPress={() => answer(true)} />
                </View>
                <View style={{ flexGrow: 1, flexBasis: 0, minWidth: 120 }}>
                  <Button testID={TEST_IDS.sos.reachedNo} variant="secondary" label={copy.reachPerson.notThisTime} onPress={() => answer(false)} />
                </View>
              </View>
            </View>
          ) : null}
        </>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------------------------------------------
// Safety cards (10.6 item 1)
// ---------------------------------------------------------------------------------------------------

/** What a card is called: its heading, or for a card without one its first sentence (never a helpline-row token). */
function cardName(template: { title: string; body: readonly string[] }): string {
  if (template.title !== '') return template.title;
  for (const paragraph of template.body) {
    for (const part of splitRows(paragraph, ROW_TOKENS)) {
      if ('text' in part) return part.text;
    }
  }
  return '';
}

/**
 * One or more safety cards, most serious first, each closed with one tap. The caller has already recorded
 * them (`commands.recordCrisisCard`); this sheet only draws. When the last card is closed the sheet goes.
 */
export function SafetyCardsSheet({ request }: { request: RequestOf<'safety_cards'> }): ReactElement | null {
  const { copy } = usePorts();
  const safety = useSafetyKit();
  const close = useCloseOverlay();
  const withdrawalRisk = useJourney(selectWithdrawalRisk);
  const clinicianContact = useJourney(selectClinicianContact);
  const [closed, setClosed] = useState<readonly string[]>([]);

  const open = request.cardIds.filter((cardId) => !closed.includes(cardId));
  // An id with no bundled template draws nothing, so it must not keep an empty sheet open.
  const drawable = open.filter((cardId) => safety.template(templateIdForCard(cardId, { withdrawalRisk, clinicianContact })) !== null);
  const empty = drawable.length === 0;
  useEffect(() => {
    if (empty) close();
  }, [empty, close]);
  if (empty) return null;

  // The sheet shows no title of its own (each card has one), so a screen reader is told the first card's.
  const first = safety.template(templateIdForCard(drawable[0], { withdrawalRisk, clinicianContact }));
  const spokenName = first === null ? '' : safety.renderLine(cardName(first));

  return (
    <Sheet kind="safety_cards" accessibilityLabel={spokenName === '' ? null : spokenName} onClose={close} closeLabel={copy.safetyCard.dismiss}>
      {drawable.map((cardId) => (
        // One card: the sheet's own close control is its one-tap dismiss. Several: each card closes by itself.
        <SafetyTemplateView key={cardId} cardId={cardId} dismissible={drawable.length > 1} onClose={() => setClosed([...closed, cardId])} />
      ))}
    </Sheet>
  );
}

// ---------------------------------------------------------------------------------------------------
// Storage is full (R-LOG-6)
// ---------------------------------------------------------------------------------------------------

/** How many of the newest chat turns [Trim chat history] keeps: half the cap. Journey events are never dropped. */
export const TRIM_CHAT_KEEP_TURNS = Math.floor(CHAT_HISTORY_CAPS.maxTurns / 2);

export function StorageFullSheet(): ReactElement {
  const { copy, chat, data, diagnostics } = usePorts();
  const { gate } = useRootGate();
  const navigation = useKitNavigation();
  const close = useCloseOverlay();

  // The sheet is owed once per quota error: tell the data service it has been shown.
  useEffect(() => {
    data.acknowledge('storage_full');
  }, [data]);

  const trim = (): void => {
    chat
      .trim(TRIM_CHAT_KEEP_TURNS)
      .catch((error: unknown) => diagnostics.record(error, null))
      .finally(close);
  };

  return (
    <Sheet kind="storage_full" title={copy.storageFull.title} onClose={close}>
      <AppText>{copy.storageFull.body}</AppText>
      {/* The backup screen is one of the app's own routes: not offered where the gate does not allow it. */}
      {gate === 'app' ? (
        <Button testID={TEST_IDS.settings.storageFullBackup} label={copy.storageFull.saveBackup} onPress={() => navigation.push(ROUTES.settings.backup)} />
      ) : null}
      <Button testID={TEST_IDS.settings.storageFullTrimChat} variant="secondary" label={copy.storageFull.trimChat} onPress={trim} />
    </Sheet>
  );
}

// ---------------------------------------------------------------------------------------------------
// Break card (R-USE-3, outside Talk)
// ---------------------------------------------------------------------------------------------------

export const BREAK_CARD_OK_TEST_ID = `${TEST_IDS.sheet('break_card')}-ok`;

/** The break card with the AI reminder, exactly as 10.9 gives it. Showing it counts as an AI disclosure. */
export function BreakCardSheet(): ReactElement {
  const { copy, usage } = usePorts();
  const close = useCloseOverlay();
  useEffect(() => {
    usage.noteDisclosureShown();
  }, [usage]);
  return (
    <Sheet kind="break_card" accessibilityLabel={copy.breakCard.text} onClose={close}>
      <AppText variant="title" weight="regular">
        {copy.breakCard.text}
      </AppText>
      <Button testID={BREAK_CARD_OK_TEST_ID} label={copy.breakCard.ok} onPress={close} />
    </Sheet>
  );
}
