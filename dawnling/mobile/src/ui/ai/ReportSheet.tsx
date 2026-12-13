// The report sheet (spec 10.9): four reason chips, the exact explanation of what is sent, [Send report] and
// [Cancel]. A Talk reply sends "this one reply, and your message before it"; an arrival note or a postcard
// line has no message before it and says "this one note" (R-NOTE-5).
//
// A report never succeeds or fails without a word, and every word is the kit's copy (`ports.copy.ai`): a
// toast once it was sent; a line in the sheet when it was not, with the published contact address only when
// there is one (`PUBLISHED.contactAddress`), and never an empty or invented address.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { View } from 'react-native';

import { PUBLISHED } from '@/contracts/constants';
import { fillSlots } from '@/contracts/copy';
import type { UiKitCopy } from '@/contracts/copy';
import { REPORT_REASONS } from '@/contracts/generated/protocol/report';
import type { ReportReason } from '@/contracts/generated/protocol/report';
import { usePorts } from '@/contracts/ports/react';
import { TEST_IDS } from '@/contracts/testIds';
import type { ReportTarget } from '@/contracts/uiBus';

import { useCloseOverlay } from '../navigation';
import { Sheet } from '../overlay/Sheet';
import { AppText } from '../primitives/AppText';
import { Button } from '../primitives/Button';
import { Chip } from '../primitives/choices';
import { useTheme } from '../theme/ThemeProvider';

export interface ReportSheetProps {
  target: ReportTarget;
}

/**
 * The words for a report that was not sent (`ReportOutcome.ok === false`, whatever the reason, or an error):
 * with the published contact address when the owner has supplied one, otherwise the wording that names no
 * address. The `{contact}` string is never shown with its slot empty.
 */
export function reportNotSentText(copy: UiKitCopy, contactAddress: string | null): string {
  return contactAddress !== null ? fillSlots(copy.ai.reportNotSent, { contact: contactAddress }) : copy.ai.reportNotSentNoContact;
}

/** Which of the two bodies applies: only a Talk reply has "your message before it". */
export function reportBodyKind(target: Pick<ReportTarget, 'surface'>): 'reply' | 'note' {
  return target.surface === 'talk' ? 'reply' : 'note';
}

export function ReportSheet({ target }: ReportSheetProps): ReactElement {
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
      // The report HAS been sent by now: a failure to note that locally must not make the sheet say otherwise.
      if (target.turnId !== null) {
        try {
          await chat.markReported(target.turnId);
        } catch (error) {
          diagnostics.record(error, null);
        }
      }
      close();
      ui.toast(copy.ai.reportSent, 'success');
    } catch (error) {
      diagnostics.record(error, null);
      setFailed(true);
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet kind="report" title={copy.ai.reportTitle} onClose={close}>
      <View accessibilityRole="radiogroup" accessibilityLabel={copy.ai.reportTitle} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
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
        <AppText testID={TEST_IDS.ai.reportNotSent} weight="medium" role="status" accessibilityLiveRegion="polite">
          {reportNotSentText(copy, PUBLISHED.contactAddress)}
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
