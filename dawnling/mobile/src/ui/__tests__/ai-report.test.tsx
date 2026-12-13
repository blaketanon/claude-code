// Spec 10.9 and R-NOTE-5: every AI-written line outside Talk carries the small text tag "AI" (spoken:
// "Written by AI") with the report control next to it; the control opens the report sheet (four reason chips,
// the exact body, [Send report] [Cancel]). An arrival note or postcard line says "this one note".
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { Text, View } from 'react-native';
import type { ReactElement } from 'react';

import { PUBLISHED } from '@/contracts/constants';
import { slotsOf } from '@/contracts/copy';
import { REPORT_REASONS } from '@/contracts/generated/protocol/report';
import { FAKE_KIT_COPY } from '@/contracts/ports/fakes';
import { TEST_IDS } from '@/contracts/testIds';
import { renderWithPorts } from '@/contracts/testing/renderWithPorts';
import { MIN_TARGET } from '@/contracts/theme/tokens';
import type { ReportTarget } from '@/contracts/uiBus';

import { AiTag, ReportControl } from '../ai/AiTag';
import { reportBodyKind, reportNotSentText } from '../ai/ReportSheet';
import { ScreenFrame } from '../frame/ScreenFrame';
import { OverlayHost } from '../overlay/OverlayHost';
import { Bubble } from '../primitives/feedback';
import { NOTE_TARGET, TALK_TARGET, Themed, styleOf } from './testkit';

const REPLY_BODY =
  "This sends this one reply, and your message before it, to our safety team. A person reviews reports within 3 working days to make the app safer. We can't reply and we can't send help. If you need help now, tap Help.";
const NOTE_BODY =
  "This sends this one note to our safety team. A person reviews reports within 3 working days to make the app safer. We can't reply and we can't send help. If you need help now, tap Help.";

function Home({ target }: { target: ReportTarget }): ReactElement {
  return (
    <View style={{ flex: 1 }}>
      <ScreenFrame name="home">
        <Bubble footer={<AiTag target={target} />}>
          <Text>{target.line}</Text>
        </Bubble>
      </ScreenFrame>
      <OverlayHost />
    </View>
  );
}

describe('AiTag (10.9, R-NOTE-5)', () => {
  it('R-NOTE-5: is the small text tag "AI", spoken as "Written by AI", with the report control next to it', async () => {
    await renderWithPorts(<AiTag target={NOTE_TARGET} />, { wrapper: Themed });
    const tag = screen.getByTestId(TEST_IDS.ai.tag);
    expect(within(tag).getByText('AI')).toBeTruthy();
    expect(tag.props.accessibilityLabel).toBe('Written by AI');
    expect(screen.getByLabelText('Written by AI')).toBe(tag);
    // Next to it: the same row.
    const control = screen.getByTestId(TEST_IDS.ai.reportControl);
    expect(control.parent).toBe(tag.parent?.parent);
    expect(control).toHaveTextContent('Report');
    // It opens a sheet; it leads nowhere. So it is announced as a button, not as a link.
    expect(control.props.accessibilityRole).toBe('button');
    expect(styleOf(control).minHeight).toBeGreaterThanOrEqual(MIN_TARGET);
    expect(styleOf(control).minWidth).toBeGreaterThanOrEqual(MIN_TARGET);
  });

  it('the tag is text, not an icon, and without a target it draws no report control', async () => {
    await renderWithPorts(<AiTag />, { wrapper: Themed });
    expect(screen.getByText('AI')).toBeTruthy();
    expect(screen.queryByTestId(TEST_IDS.ai.reportControl)).toBeNull();
  });

  it('R-NOTE-5: the control opens the same report sheet as Talk, through the UI bus, with the line it sits beside', async () => {
    const { ports } = await renderWithPorts(<ReportControl target={NOTE_TARGET} />, { wrapper: Themed });
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportControl));
    expect(ports.ui.events).toEqual([{ type: 'overlay/open', overlay: { kind: 'report', target: NOTE_TARGET } }]);
    // Nothing is sent by opening the sheet.
    expect(ports.reports.sent).toHaveLength(0);
  });
});

describe('report sheet (10.9)', () => {
  it('shows the four reason chips, the exact body for a Talk reply, [Send report] and [Cancel]', async () => {
    await renderWithPorts(<Home target={TALK_TARGET} />, { wrapper: Themed });
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportControl));
    const sheet = screen.getByTestId(TEST_IDS.ai.reportSheet);
    // The heading is the sheet's own title from the kit's copy, not the word on the control that opened it.
    expect(within(sheet).getByRole('header', { name: FAKE_KIT_COPY.ai.reportTitle })).toBeTruthy();
    expect(sheet.props.accessibilityLabel).toBe(FAKE_KIT_COPY.ai.reportTitle);
    expect(FAKE_KIT_COPY.ai.reportTitle).not.toBe(FAKE_KIT_COPY.ai.reportControl);
    expect(REPORT_REASONS).toEqual(['unsafe_or_wrong', 'encouraged_drinking', 'felt_judged', 'other']);
    const chips = REPORT_REASONS.map((reason) => within(sheet).getByTestId(TEST_IDS.ai.reportReason(reason)));
    expect(chips.map((chip) => chip.props.accessibilityLabel)).toEqual(['Unsafe or wrong advice', 'Encouraged drinking', 'Made me feel judged', 'Other']);
    expect(within(sheet).getByText(REPLY_BODY)).toBeTruthy();
    expect(within(sheet).getByTestId(TEST_IDS.ai.reportSend)).toHaveTextContent('Send report');
    expect(within(sheet).getByTestId(TEST_IDS.ai.reportCancel)).toHaveTextContent('Cancel');
    // There is no approval control anywhere: no thumbs-up, only reasons to report.
    expect(within(sheet).getAllByRole('radio')).toHaveLength(4);
  });

  it('R-NOTE-5: for an arrival note or a postcard line it says "This sends this one note to our safety team."', async () => {
    await renderWithPorts(<Home target={NOTE_TARGET} />, { wrapper: Themed });
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportControl));
    expect(screen.getByText(NOTE_BODY)).toBeTruthy();
    expect(screen.queryByText(REPLY_BODY)).toBeNull();
    expect(reportBodyKind({ surface: 'arrival_note' })).toBe('note');
    expect(reportBodyKind({ surface: 'weekly_postcard' })).toBe('note');
    expect(reportBodyKind({ surface: 'talk' })).toBe('reply');
  });

  it('cannot send before a reason is chosen, and sends exactly the one line when it is', async () => {
    const { ports } = await renderWithPorts(<Home target={TALK_TARGET} />, { wrapper: Themed });
    const reported = jest.spyOn(ports.chat, 'markReported');
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportControl));
    expect(screen.getByTestId(TEST_IDS.ai.reportSend)).toBeDisabled();
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportSend));
    expect(ports.reports.sent).toHaveLength(0);

    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportReason('felt_judged')));
    expect(screen.getByTestId(TEST_IDS.ai.reportReason('felt_judged'))).toBeChecked();
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportSend));

    expect(ports.reports.sent).toEqual([
      {
        kind: 'ai_line',
        input: {
          surface: 'talk', reason: 'felt_judged', replyId: 'reply-1', sig: 'sig-1', origin: 'ai', line: 'An AI-written reply.', lineId: null,
          cardIds: [], userText: 'What I wrote before it.',
        },
      },
    ]);
    // The branded id of the companion turn goes to the chat store as it came (ReportTarget.turnId is an Id).
    expect(reported.mock.calls).toEqual([[TALK_TARGET.turnId]]);
    expect(screen.queryByTestId(TEST_IDS.ai.reportSheet)).toBeNull();
    expect(ports.stores.content.get().reportIds).toEqual(['report-1']);
  });

  it('R-NOTE-5: a note report carries the note and no user message, even if one was passed by mistake', async () => {
    const { ports } = await renderWithPorts(<Home target={{ ...NOTE_TARGET, userText: 'should never leave the phone' }} />, { wrapper: Themed });
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportControl));
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportReason('other')));
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportSend));
    expect(ports.reports.sent).toHaveLength(1);
    expect(ports.reports.sent[0]).toMatchObject({ kind: 'ai_line', input: { surface: 'arrival_note', replyId: 'note-1', line: 'An AI-written note.', userText: null } });
  });

  it('a saved postcard line is reported with a null signature', async () => {
    const postcard: ReportTarget = { ...NOTE_TARGET, surface: 'weekly_postcard', sig: null };
    const { ports } = await renderWithPorts(<Home target={postcard} />, { wrapper: Themed });
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportControl));
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportReason('unsafe_or_wrong')));
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportSend));
    expect(ports.reports.sent[0]).toMatchObject({ input: { surface: 'weekly_postcard', sig: null, reason: 'unsafe_or_wrong' } });
  });

  it('[Cancel] closes the sheet and sends nothing', async () => {
    const { ports } = await renderWithPorts(<Home target={TALK_TARGET} />, { wrapper: Themed });
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportControl));
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportReason('other')));
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportCancel));
    expect(screen.queryByTestId(TEST_IDS.ai.reportSheet)).toBeNull();
    expect(ports.reports.sent).toHaveLength(0);
  });

  it.each(['no_backend', 'not_signed_in', 'offline', 'rate_limited', 'rejected'] as const)(
    'a report that was not sent (%s) never fails silently: the sheet stays and shows the words for "not sent", with no error bubble',
    async (reason) => {
      const { ports } = await renderWithPorts(<Home target={TALK_TARGET} />, { wrapper: Themed });
      ports.reports.setOutcome({ ok: false, reason });
      await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportControl));
      const before = within(screen.getByTestId(TEST_IDS.ai.reportSheet)).queryAllByText(/./).length;
      await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportReason('other')));
      expect(screen.queryByTestId(TEST_IDS.ai.reportNotSent)).toBeNull();
      await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportSend));

      const sheet = screen.getByTestId(TEST_IDS.ai.reportSheet);
      // No contact address is published yet: the wording that names none, and no slot left on screen.
      expect(PUBLISHED.contactAddress).toBeNull();
      expect(within(sheet).getByTestId(TEST_IDS.ai.reportNotSent)).toHaveTextContent(FAKE_KIT_COPY.ai.reportNotSentNoContact);
      expect(within(sheet).queryByText(/[{}]/)).toBeNull();
      expect(within(sheet).queryAllByText(/./).length).toBe(before + 1);
      expect(screen.queryByTestId(TEST_IDS.toast)).toBeNull();
      expect(screen.getByTestId(TEST_IDS.ai.reportSend)).toBeEnabled();
      expect(ports.reports.sent).toHaveLength(0);
    }
  );

  it('a second try that works closes the sheet and says so', async () => {
    const { ports } = await renderWithPorts(<Home target={TALK_TARGET} />, { wrapper: Themed });
    ports.reports.setOutcome({ ok: false, reason: 'offline' });
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportControl));
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportReason('other')));
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportSend));
    expect(screen.getByTestId(TEST_IDS.ai.reportNotSent)).toBeTruthy();

    await act(async () => ports.reports.setOutcome(null));
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportSend));
    expect(screen.queryByTestId(TEST_IDS.ai.reportSheet)).toBeNull();
    expect(within(screen.getByTestId(TEST_IDS.toast)).getByText(FAKE_KIT_COPY.ai.reportSent)).toBeTruthy();
  });

  it('once the owner has published a contact address, "not sent" gives exactly that address in the {contact} slot', async () => {
    const published = jest.replaceProperty(PUBLISHED, 'contactAddress', 'published-contact.invalid');
    try {
      const { ports } = await renderWithPorts(<Home target={TALK_TARGET} />, { wrapper: Themed });
      ports.reports.setOutcome({ ok: false, reason: 'offline' });
      await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportControl));
      await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportReason('other')));
      await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportSend));
      expect(screen.getByTestId(TEST_IDS.ai.reportNotSent)).toHaveTextContent('[report not sent] published-contact.invalid');
      expect(within(screen.getByTestId(TEST_IDS.ai.reportSheet)).queryByText(/[{}]/)).toBeNull();
    } finally {
      published.restore();
    }
    expect(PUBLISHED.contactAddress).toBeNull();
  });

  it('reportNotSentText never shows the {contact} string without an address, and never an address the owner did not publish', () => {
    expect(slotsOf(FAKE_KIT_COPY.ai.reportNotSent)).toEqual(['contact']);
    expect(slotsOf(FAKE_KIT_COPY.ai.reportNotSentNoContact)).toEqual([]);
    expect(reportNotSentText(FAKE_KIT_COPY, null)).toBe(FAKE_KIT_COPY.ai.reportNotSentNoContact);
    expect(reportNotSentText(FAKE_KIT_COPY, 'published-contact.invalid')).toBe('[report not sent] published-contact.invalid');
    // Filled once: braces in the address itself would be shown as given, not read as a slot.
    expect(reportNotSentText(FAKE_KIT_COPY, '{contact}')).toBe('[report not sent] {contact}');
  });

  it('a report that was sent is confirmed in words, every time', async () => {
    await renderWithPorts(<Home target={NOTE_TARGET} />, { wrapper: Themed });
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportControl));
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportReason('felt_judged')));
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportSend));
    expect(screen.queryByTestId(TEST_IDS.ai.reportSheet)).toBeNull();
    expect(within(screen.getByTestId(TEST_IDS.toast)).getByText(FAKE_KIT_COPY.ai.reportSent)).toBeTruthy();
  });

  it('a report service that throws is "not sent" too, and is noted for diagnostics', async () => {
    const { ports } = await renderWithPorts(<Home target={TALK_TARGET} />, { wrapper: Themed });
    jest.spyOn(ports.reports, 'reportAiLine').mockRejectedValue(new Error('boom'));
    const noted = jest.spyOn(ports.diagnostics, 'record');
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportControl));
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportReason('other')));
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportSend));
    expect(screen.getByTestId(TEST_IDS.ai.reportNotSent)).toHaveTextContent(FAKE_KIT_COPY.ai.reportNotSentNoContact);
    expect(noted).toHaveBeenCalledTimes(1);
  });

  it('a report that WAS sent is never called "not sent" because marking the turn failed afterwards', async () => {
    const { ports } = await renderWithPorts(<Home target={TALK_TARGET} />, { wrapper: Themed });
    jest.spyOn(ports.chat, 'markReported').mockRejectedValue(new Error('disk'));
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportControl));
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportReason('other')));
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportSend));
    expect(ports.reports.sent).toHaveLength(1);
    expect(screen.queryByTestId(TEST_IDS.ai.reportSheet)).toBeNull();
    expect(within(screen.getByTestId(TEST_IDS.toast)).getByText(FAKE_KIT_COPY.ai.reportSent)).toBeTruthy();
  });

  it('the Help button stays available while reporting ("If you need help now, tap Help")', async () => {
    await renderWithPorts(<Home target={TALK_TARGET} />, { wrapper: Themed });
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportControl));
    expect(screen.getByTestId(TEST_IDS.helpButton)).toBeEnabled();
    await fireEvent.press(screen.getByTestId(TEST_IDS.helpButton));
    expect(screen.getByTestId(TEST_IDS.help.sheet)).toBeTruthy();
  });
});
