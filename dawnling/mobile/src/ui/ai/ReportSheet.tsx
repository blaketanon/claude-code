// The report sheet (spec 10.9): four reason chips, the exact explanation of what is sent, [Send report] and
// [Cancel]. A Talk reply sends "this one reply, and your message before it"; an arrival note or a postcard
// line has no message before it and says "this one note" (R-NOTE-5).
import { useState } from 'react';
import type { ReactElement } from 'react';
import { View } from 'react-native';

import { REPORT_REASONS } from '@/contracts/generated/protocol/report';
import type { ReportReason } from '@/contracts/generated/protocol/report';
import { usePorts } from '@/contracts/ports/react';
import { TEST_IDS } from '@/contracts/testIds';
import type { Id } from '@/contracts/types';
import type { ReportTarget } from '@/contracts/uiBus';

import { useCloseOverlay } from '../navigation';
import { Sheet } from '../overlay/Sheet';
import { AppText } from '../primitives/AppText';
import { Button } from '../primitives/Button';
import { Chip } from '../primitives/choices';
import { useTheme } from '../theme/ThemeProvider';

/**
 * What the sheet says after [Send report]. Both are required: a report on the safety-report control must
 * never succeed or fail without a word. The kit's own copy (`UiKitCopy`) has no key for either, so the shell
 * passes them to the overlay host from its copy file.
 */
export interface ReportMessages {
  /** Shown as a toast once a report has been accepted. */
  sent: string;
  /**
   * Shown in the sheet whenever nothing was sent (no backend, not signed in, offline, rate limited, rejected,
   * or an error): the published contact address, as `ReportOutcome` requires. Never an error bubble.
   */
  notSent: string;
}

export interface ReportSheetProps {
  target: ReportTarget;
  messages: ReportMessages;
}

/** The line that appears in the sheet when nothing was sent. */
export const REPORT_NOT_SENT_TEST_ID = `${TEST_IDS.ai.reportSheet}-not-sent`;

/** Which of the two bodies applies: only a Talk reply has "your message before it". */
export function reportBodyKind(target: Pick<ReportTarget, 'surface'>): 'reply' | 'note' {
  return target.surface === 'talk' ? 'reply' : 'note';
}

export function ReportSheet({ target, messages }: ReportSheetProps): ReactElement {
  const theme = useTheme();
  const { copy, reports, chat, ui, diagnostics } = usePorts();
  const close = useCloseOverlay();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);

  const send = async (chosen: ReportReason): Promise<void> => {
    setSending(true);
    setFailed(false);
    try {
      const outcome = await reports.reportAiLine({
        surface: target.surface,
        reason: chosen,
        replyId: target.replyId,
        sig: target.sig,
        origin: target.origin,
        line: target.line,
        lineId: target.lineId,
        cardIds: target.cardIds,
        // Only a Talk report carries the message before the reply (the wire schema refuses it elsewhere).
        userText: target.surface === 'talk' ? target.userText : null,
      });
      if (!outcome.ok) {
        setFailed(true);
        return;
      }
      // `ReportTarget.turnId` is a plain string in the bus contract; the chat store wants the branded id it
      // handed out. It is the same value (Talk put it there), and an unknown id is a no-op in the store.
      // The report HAS been sent by now: a failure to note that locally must not make the sheet say otherwise.
      if (target.turnId !== null) {
        try {
          await chat.markReported(target.turnId as Id);
        } catch (error) {
          diagnostics.record(error, null);
        }
      }
      close();
      ui.toast(messages.sent, 'success');
    } catch (error) {
      diagnostics.record(error, null);
      setFailed(true);
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet kind="report" title={copy.ai.reportControl} onClose={close}>
      <View accessibilityRole="radiogroup" accessibilityLabel={copy.ai.reportControl} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        {REPORT_REASONS.map((option) => (
          <Chip
            key={option}
            testID={TEST_IDS.ai.reportReason(option)}
            role="radio"
            label={copy.ai.reportReasons[option]}
            selected={reason === option}
            onPress={() => setReason(option)}
          />
        ))}
      </View>
      <AppText>{reportBodyKind(target) === 'reply' ? copy.ai.reportBodyReply : copy.ai.reportBodyNote}</AppText>
      {failed ? (
        <AppText testID={REPORT_NOT_SENT_TEST_ID} weight="medium" role="status" accessibilityLiveRegion="polite">
          {messages.notSent}
        </AppText>
      ) : null}
      <Button
        testID={TEST_IDS.ai.reportSend}
        label={copy.ai.reportSend}
        disabled={reason === null || sending}
        onPress={() => {
          if (reason !== null) void send(reason);
        }}
      />
      <Button testID={TEST_IDS.ai.reportCancel} variant="secondary" label={copy.ai.reportCancel} onPress={close} />
    </Sheet>
  );
}
