// Spec 6.1 "Overlays never hide Help": the overlay host renders below the ScreenFrame header, so every sheet
// and its scrim start under the header row and the Help button stays visible and tappable while any sheet is
// open. Sheets, confirmations, toasts and announcements are in-tree and driven by ports.ui; no native modal.
import fs from 'node:fs';
import path from 'node:path';

import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { AccessibilityInfo, BackHandler, Keyboard, Text, View } from 'react-native';
import type { ReactElement } from 'react';

import { CHAT_TRIM_KEEP_TURNS } from '@/contracts/constants';
import { FAKE_KIT_COPY } from '@/contracts/ports/fakes';
import { TEST_IDS } from '@/contracts/testIds';
import { renderWithPorts } from '@/contracts/testing/renderWithPorts';
import { HEADER_HEIGHT } from '@/contracts/theme/tokens';
import { OVERLAY_KINDS } from '@/contracts/uiBus';
import type { OverlayKind, OverlayRequest } from '@/contracts/uiBus';

import { ScreenFrame } from '../frame/ScreenFrame';
import { OverlayHost, TOAST_MS, overlayTop } from '../overlay/OverlayHost';
import { isOverlayOpenOn, useOverlayOpen } from '../overlay/overlayPresence';
import { NOTCH, TALK_TARGET, ThemedOnPhone, styleOf } from './testkit';

const onScreenBack = jest.fn();
const onUnderAction = jest.fn();

/** Stands for the shell's tab bar, which reads the same flag as ScreenFrame. */
function TabBarProbe(): ReactElement {
  return <Text testID="tab-bar-probe">{useOverlayOpen() ? 'covered' : 'clear'}</Text>;
}

function App(): ReactElement {
  return (
    <View style={{ flex: 1 }}>
      <ScreenFrame name="under" title="Under" back={onScreenBack}>
        <Text testID="body">body</Text>
        <Text testID="under-action" onPress={onUnderAction}>
          Under
        </Text>
      </ScreenFrame>
      <OverlayHost />
      <TabBarProbe />
    </View>
  );
}

beforeEach(() => {
  onScreenBack.mockClear();
  onUnderAction.mockClear();
});

const REQUESTS: Record<OverlayKind, OverlayRequest> = {
  help: { kind: 'help' },
  report: { kind: 'report', target: TALK_TARGET },
  confirm: { kind: 'confirm', id: 'confirm-test', title: 'Erase everything?', body: 'This cannot be undone.', confirmLabel: 'Erase', cancelLabel: 'Keep it', tone: 'destructive' },
  reach_person: { kind: 'reach_person' },
  safety_cards: { kind: 'safety_cards', cardIds: ['crisis.self_harm', 'crisis.unsafe'], layer: 'device' },
  storage_full: { kind: 'storage_full' },
  break_card: { kind: 'break_card' },
};

// The scrim is a pointer target only: it is hidden from screen readers, so queries must ask for it by name.
const HIDDEN = { includeHiddenElements: true } as const;

const open = async (ports: { ui: { emit(event: { type: 'overlay/open'; overlay: OverlayRequest }): void } }, overlay: OverlayRequest): Promise<void> => {
  await act(async () => {
    ports.ui.emit({ type: 'overlay/open', overlay });
  });
};

describe('OverlayHost (6.1 overlays never hide Help)', () => {
  it('covers every overlay kind of the bus contract in this test', () => {
    expect(Object.keys(REQUESTS).sort()).toEqual([...OVERLAY_KINDS].sort());
  });

  it('starts its box at insets.top + HEADER_HEIGHT and lets touches through while nothing is open', async () => {
    await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    const host = screen.getByTestId(TEST_IDS.overlayHost);
    expect(overlayTop(NOTCH.top)).toBe(NOTCH.top + HEADER_HEIGHT);
    expect(styleOf(host)).toMatchObject({ position: 'absolute', top: NOTCH.top + HEADER_HEIGHT, left: 0, right: 0, bottom: 0, pointerEvents: 'box-none' });
    expect(screen.queryByTestId(TEST_IDS.overlayScrim, HIDDEN)).toBeNull();
  });

  it.each(OVERLAY_KINDS)('%s: the sheet and its scrim are inside the host, and the header Help button stays visible and enabled', async (kind) => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    await open(ports, REQUESTS[kind]);

    const host = screen.getByTestId(TEST_IDS.overlayHost);
    const sheet = within(host).getByTestId(TEST_IDS.sheet(kind));
    const scrim = within(host).getByTestId(TEST_IDS.overlayScrim, HIDDEN);
    expect(sheet).toBeTruthy();
    // The scrim fills the host's box and nothing more: it cannot reach above `top`.
    expect(styleOf(scrim)).toMatchObject({ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 });
    expect(styleOf(host).top).toBe(NOTCH.top + HEADER_HEIGHT);
    expect(styleOf(host).pointerEvents).toBe('auto');

    // Exactly one Help button, in the header, outside the host, and it still works.
    const help = screen.getAllByTestId(TEST_IDS.helpButton);
    expect(help).toHaveLength(1);
    expect(within(host).queryByTestId(TEST_IDS.helpButton)).toBeNull();
    expect(help[0]).toBeEnabled();
    await fireEvent.press(help[0]);
    expect(within(screen.getByTestId(TEST_IDS.overlayHost)).getByTestId(TEST_IDS.help.sheet)).toBeTruthy();
  });

  it('shows only the top overlay and brings back the one under it when the top closes', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    await open(ports, REQUESTS.reach_person);
    await fireEvent.press(screen.getByTestId(TEST_IDS.helpButton));
    expect(screen.getByTestId(TEST_IDS.help.sheet)).toBeTruthy();
    expect(screen.queryByTestId(TEST_IDS.sheet('reach_person'))).toBeNull();

    await fireEvent.press(screen.getByTestId(TEST_IDS.sheetClose));
    expect(screen.queryByTestId(TEST_IDS.help.sheet)).toBeNull();
    expect(screen.getByTestId(TEST_IDS.sheet('reach_person'))).toBeTruthy();

    await fireEvent.press(screen.getByTestId(TEST_IDS.overlayScrim, HIDDEN));
    expect(screen.queryByTestId(TEST_IDS.sheet('reach_person'))).toBeNull();
    expect(screen.queryByTestId(TEST_IDS.overlayScrim, HIDDEN)).toBeNull();
  });

  it('closes on overlay/close from the bus, by kind or the top one', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    await open(ports, REQUESTS.help);
    await open(ports, REQUESTS.break_card);
    await act(async () => ports.ui.closeOverlay('help'));
    expect(screen.getByTestId(TEST_IDS.sheet('break_card'))).toBeTruthy();
    await act(async () => ports.ui.closeOverlay());
    expect(screen.queryByTestId(TEST_IDS.overlayScrim, HIDDEN)).toBeNull();
  });

  it('answers a confirmation with overlay/result: yes from the confirm button', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    let answer: Promise<boolean> | null = null;
    await act(async () => {
      answer = ports.ui.confirm({ title: 'Switch goal?', body: "Nothing you've earned changes.", confirmLabel: 'Switch', cancelLabel: 'Not now', tone: 'neutral' });
    });
    const sheet = screen.getByTestId(TEST_IDS.sheet('confirm'));
    expect(within(sheet).getByText('Switch goal?')).toBeTruthy();
    expect(within(sheet).getByText("Nothing you've earned changes.")).toBeTruthy();
    await fireEvent.press(screen.getByTestId(TEST_IDS.confirmOk));
    await expect(answer).resolves.toBe(true);
    expect(screen.queryByTestId(TEST_IDS.sheet('confirm'))).toBeNull();
  });

  it.each([
    ['the cancel button', TEST_IDS.confirmCancel],
    ['the close control', TEST_IDS.sheetClose],
    ['the scrim', TEST_IDS.overlayScrim],
  ])('answers a confirmation with no from %s', async (_name, testId) => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    let answer: Promise<boolean> | null = null;
    await act(async () => {
      answer = ports.ui.confirm({ title: 'T', body: null, confirmLabel: 'Yes', cancelLabel: 'No', tone: 'neutral' });
    });
    await fireEvent.press(screen.getByTestId(testId, HIDDEN));
    await expect(answer).resolves.toBe(false);
    expect(ports.ui.events.at(-1)).toMatchObject({ type: 'overlay/result', confirmed: false });
    expect(screen.queryByTestId(TEST_IDS.sheet('confirm'))).toBeNull();
  });

  it('a close that names no kind reaches only the top overlay: a confirmation under Help stays, pending, and is answered "no" only when it is the one closed', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    const results = (): unknown[] => ports.ui.events.filter((event) => event.type === 'overlay/result');
    let answered: boolean | null = null;
    await act(async () => {
      void ports.ui.confirm({ title: 'Switch goal?', body: null, confirmLabel: 'Switch', cancelLabel: 'Not now', tone: 'neutral' }).then((confirmed) => {
        answered = confirmed;
      });
    });
    await fireEvent.press(screen.getByTestId(TEST_IDS.helpButton));
    expect(screen.getByTestId(TEST_IDS.help.sheet)).toBeTruthy();

    // Help is on top: the close takes Help away and nothing else.
    await act(async () => ports.ui.closeOverlay());
    expect(screen.queryByTestId(TEST_IDS.help.sheet)).toBeNull();
    expect(screen.getByTestId(TEST_IDS.sheet('confirm'))).toBeTruthy();
    expect(answered).toBeNull();
    expect(results()).toEqual([]);
    // The confirmation that came back is still live: the bus and the host agree that it is open.
    expect(screen.getByTestId(TEST_IDS.confirmOk)).toBeEnabled();

    // Now the confirmation is on top: the same close answers it "no", once, and nothing is left on screen.
    await act(async () => ports.ui.closeOverlay());
    expect(answered).toBe(false);
    expect(screen.queryByTestId(TEST_IDS.sheet('confirm'))).toBeNull();
    expect(screen.queryByTestId(TEST_IDS.overlayScrim, HIDDEN)).toBeNull();
    expect(results()).toEqual([{ type: 'overlay/result', id: 'confirm-1', confirmed: false }]);

    // With nothing open a further close says nothing more.
    await act(async () => ports.ui.closeOverlay());
    expect(results()).toHaveLength(1);
  });

  it('a confirmation left under Help can still be answered "yes" after Help was closed from the bus', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    let answer: Promise<boolean> | null = null;
    await act(async () => {
      answer = ports.ui.confirm({ title: 'Switch goal?', body: null, confirmLabel: 'Switch', cancelLabel: 'Not now', tone: 'neutral' });
    });
    await act(async () => ports.ui.openHelp());
    await act(async () => ports.ui.closeOverlay());
    await fireEvent.press(screen.getByTestId(TEST_IDS.confirmOk));
    await expect(answer).resolves.toBe(true);
    expect(ports.ui.events.filter((event) => event.type === 'overlay/result')).toEqual([{ type: 'overlay/result', id: 'confirm-1', confirmed: true }]);
  });

  it('a close by kind answers "no" to exactly the confirmations it removes: none for another kind, each one for kind confirm', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    const results = (): unknown[] => ports.ui.events.filter((event) => event.type === 'overlay/result');
    await open(ports, REQUESTS.confirm);
    await open(ports, { kind: 'confirm', id: 'confirm-second', title: 'Switch goal?', body: null, confirmLabel: 'Switch', cancelLabel: 'Not now', tone: 'neutral' });
    await open(ports, REQUESTS.help);

    await act(async () => ports.ui.closeOverlay('help'));
    expect(results()).toEqual([]);
    expect(screen.getByTestId(TEST_IDS.sheet('confirm'))).toBeTruthy();

    await act(async () => ports.ui.closeOverlay('confirm'));
    expect(results()).toEqual([
      { type: 'overlay/result', id: 'confirm-test', confirmed: false },
      { type: 'overlay/result', id: 'confirm-second', confirmed: false },
    ]);
    expect(screen.queryByTestId(TEST_IDS.overlayScrim, HIDDEN)).toBeNull();
  });

  it("closeOverlay('confirm') answers a confirmation opened by a raw event too", async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    await open(ports, REQUESTS.confirm);
    await open(ports, REQUESTS.break_card);
    await act(async () => ports.ui.closeOverlay('confirm'));
    expect(ports.ui.events.at(-1)).toEqual({ type: 'overlay/result', id: 'confirm-test', confirmed: false });
    expect(screen.getByTestId(TEST_IDS.sheet('break_card'))).toBeTruthy();
    await act(async () => ports.ui.closeOverlay());
    expect(screen.queryByTestId(TEST_IDS.overlayScrim, HIDDEN)).toBeNull();
  });

  it('never paints a destructive confirmation red: the safe answer is the filled button and comes first', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    await open(ports, REQUESTS.confirm);
    const ok = screen.getByTestId(TEST_IDS.confirmOk);
    const cancel = screen.getByTestId(TEST_IDS.confirmCancel);
    expect(styleOf(ok).backgroundColor).toBe('transparent');
    expect(styleOf(cancel).backgroundColor).toBe('#1F6F6B');
    for (const button of [ok, cancel]) expect(JSON.stringify(styleOf(button))).not.toContain('#B3261E');
    const order = within(screen.getByTestId(TEST_IDS.sheet('confirm'))).getAllByRole('button').map((button) => button.props.testID);
    expect(order.indexOf(TEST_IDS.confirmCancel)).toBeLessThan(order.indexOf(TEST_IDS.confirmOk));
  });

  it('shows a toast inside the host, lets it be tapped away, and removes it by itself', async () => {
    jest.useFakeTimers();
    try {
      const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
      await act(async () => ports.ui.toast('Saved.', 'success'));
      const toast = within(screen.getByTestId(TEST_IDS.overlayHost)).getByTestId(TEST_IDS.toast);
      expect(within(toast).getByText('Saved.')).toBeTruthy();
      expect(toast.props.accessibilityLiveRegion).toBe('polite');
      // It sits at the top of the host's box (under the header), never over a footer button or the tab bar.
      expect(toast.parent === null ? null : styleOf(toast.parent)).toMatchObject({ position: 'absolute', top: 8 });
      expect(toast.parent === null ? null : styleOf(toast.parent).bottom).toBeUndefined();
      // The screen under a toast stays usable: the host still lets touches through.
      expect(styleOf(screen.getByTestId(TEST_IDS.overlayHost)).pointerEvents).toBe('box-none');

      await act(async () => {
        jest.advanceTimersByTime(TOAST_MS + 10);
      });
      expect(screen.queryByTestId(TEST_IDS.toast)).toBeNull();

      await act(async () => ports.ui.toast('Again.'));
      await fireEvent.press(screen.getByTestId(TEST_IDS.toast));
      expect(screen.queryByTestId(TEST_IDS.toast)).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('speaks announcements through the platform (12.8 rule 3)', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    await act(async () => ports.ui.announce('Pebb looks content.'));
    expect(AccessibilityInfo.announceForAccessibilityWithOptions).toHaveBeenCalledWith('Pebb looks content.', { queue: true });
    await act(async () => ports.ui.announce('Now.', 'assertive'));
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith('Now.');
  });

  it('moves the screen reader into a sheet when it opens, without hiding the header from it', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    (AccessibilityInfo.sendAccessibilityEvent as jest.Mock).mockClear();
    await open(ports, REQUESTS.break_card);
    expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledWith(expect.anything(), 'focus');
    const sheet = screen.getByTestId(TEST_IDS.sheet('break_card'));
    expect(sheet.props.accessibilityViewIsModal).toBeUndefined();
    expect(sheet.props['aria-modal']).toBeUndefined();
    expect(screen.getByTestId(TEST_IDS.helpButton).props['aria-hidden']).toBeUndefined();
  });

  it('R-LOG-6: a storage-quota error opens the "Storage is full" sheet with [Save a backup] and [Trim chat history]', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    const trim = jest.spyOn(ports.chat, 'trim');
    await act(async () => {
      ports.data.status.reset({ ...ports.data.status.get(), storageFull: true });
    });
    const sheet = screen.getByTestId(TEST_IDS.sheet('storage_full'));
    expect(within(sheet).getByText('Storage is full')).toBeTruthy();
    expect(within(sheet).getByTestId(TEST_IDS.settings.storageFullBackup)).toHaveTextContent('Save a backup');
    expect(within(sheet).getByTestId(TEST_IDS.settings.storageFullTrimChat)).toHaveTextContent('Trim chat history');
    // Shown means acknowledged: the sheet is owed once per quota error.
    expect(ports.data.status.get().storageFull).toBe(false);

    await fireEvent.press(screen.getByTestId(TEST_IDS.settings.storageFullTrimChat));
    // The number of turns kept is the contract's constant, not the kit's own.
    expect(trim.mock.calls).toEqual([[CHAT_TRIM_KEEP_TURNS]]);
    expect(CHAT_TRIM_KEEP_TURNS).toBe(100);
    expect(screen.queryByTestId(TEST_IDS.sheet('storage_full'))).toBeNull();
    // Journey events are never dropped: trimming chat touches nothing in the log.
    expect(ports.journey.drafts).toHaveLength(0);
  });

  it('R-USE-3: the break card shows the exact reminder, counts as an AI disclosure and closes on OK', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    const noted = jest.spyOn(ports.usage, 'noteDisclosureShown');
    await open(ports, REQUESTS.break_card);
    expect(
      screen.getByText("We've been at this a while. I'm an AI, not a person. A good moment for a stretch, some water, or a real voice. I'll be here later.")
    ).toBeTruthy();
    expect(noted).toHaveBeenCalledTimes(1);
    const ok = screen.getByTestId(TEST_IDS.breakCardOk);
    expect(ok.props.testID).toBe('sheet-break-card-ok');
    expect(ok).toHaveTextContent(FAKE_KIT_COPY.breakCard.ok);
    await fireEvent.press(ok);
    expect(screen.queryByTestId(TEST_IDS.sheet('break_card'))).toBeNull();
  });

  it('draws every safety card it is given, most serious first, and closes when the last one is dismissed', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    await open(ports, REQUESTS.safety_cards);
    const sheet = screen.getByTestId(TEST_IDS.sheet('safety_cards'));
    const cards = within(sheet).getAllByTestId(/^safety-card-crisis-/);
    expect(cards.map((card) => card.props.testID)).toEqual([TEST_IDS.safety.card('crisis.self_harm'), TEST_IDS.safety.card('crisis.unsafe')]);

    const dismiss = screen.getAllByTestId(TEST_IDS.safety.dismiss);
    expect(dismiss).toHaveLength(2);
    await fireEvent.press(dismiss[0]);
    expect(screen.queryByTestId(TEST_IDS.safety.card('crisis.self_harm'))).toBeNull();
    expect(screen.getByTestId(TEST_IDS.safety.card('crisis.unsafe'))).toBeTruthy();
    // The last card is dismissed with the sheet's own close control: one tap, and only one cross on screen.
    expect(screen.queryByTestId(TEST_IDS.safety.dismiss)).toBeNull();
    expect(screen.getByTestId(TEST_IDS.sheetClose).props.accessibilityLabel).toBe('Close');
    await fireEvent.press(screen.getByTestId(TEST_IDS.sheetClose));
    expect(screen.queryByTestId(TEST_IDS.sheet('safety_cards'))).toBeNull();
    expect(screen.queryByTestId(TEST_IDS.overlayScrim, HIDDEN)).toBeNull();
  });

  it('does not keep an empty sheet open for card ids it has no template for', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    await open(ports, { kind: 'safety_cards', cardIds: ['crisis.unknown'], layer: 'server' });
    expect(screen.queryByTestId(TEST_IDS.sheet('safety_cards'))).toBeNull();
    expect(screen.queryByTestId(TEST_IDS.overlayScrim, HIDDEN)).toBeNull();
  });
});

describe('a sheet is modal for everything but the header (12.8, WCAG 2.4.11 Focus Not Obscured)', () => {
  it('hides the screen body under the sheet from the screen reader, and brings it back when the sheet closes', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    const body = (): ReturnType<typeof screen.getByTestId> => screen.getByTestId(TEST_IDS.screen('under'), HIDDEN);
    expect(screen.getByTestId('under-action')).toBeTruthy();
    expect(body().props).toMatchObject({ accessibilityElementsHidden: false, importantForAccessibility: 'auto' });
    expect(isOverlayOpenOn(ports.ui)).toBe(false);
    expect(screen.getByTestId('tab-bar-probe')).toHaveTextContent('clear');

    await open(ports, REQUESTS.confirm);
    // The covered control is out of the accessibility tree (queries skip hidden elements), though still mounted.
    expect(screen.queryByTestId('under-action')).toBeNull();
    expect(screen.queryByTestId('body')).toBeNull();
    expect(screen.getByTestId('under-action', HIDDEN)).toBeTruthy();
    expect(body().props).toMatchObject({ 'aria-hidden': true, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' });
    expect(isOverlayOpenOn(ports.ui)).toBe(true);
    expect(screen.getByTestId('tab-bar-probe')).toHaveTextContent('covered');
    // The header row is not part of what is hidden: Help and the back control stay reachable, and so does the sheet.
    expect(screen.getByTestId(TEST_IDS.helpButton)).toBeEnabled();
    expect(screen.getByTestId(TEST_IDS.backButton)).toBeEnabled();
    expect(screen.getByRole('header', { name: 'Under' })).toBeTruthy();
    expect(screen.getByTestId(TEST_IDS.confirmOk)).toBeTruthy();

    await fireEvent.press(screen.getByTestId(TEST_IDS.confirmCancel));
    expect(screen.getByTestId('under-action')).toBeTruthy();
    expect(body().props).toMatchObject({ accessibilityElementsHidden: false, importantForAccessibility: 'auto' });
    expect(isOverlayOpenOn(ports.ui)).toBe(false);
    expect(screen.getByTestId('tab-bar-probe')).toHaveTextContent('clear');
  });

  it.each(OVERLAY_KINDS)('%s: the body is hidden while it is open', async (kind) => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    await open(ports, REQUESTS[kind]);
    expect(screen.getByTestId(TEST_IDS.sheet(kind))).toBeTruthy();
    expect(screen.queryByTestId('under-action')).toBeNull();
    expect(screen.getByTestId(TEST_IDS.helpButton)).toBeTruthy();
  });

  it('stays hidden while sheets are stacked, until the last one has closed', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    await open(ports, REQUESTS.reach_person);
    await fireEvent.press(screen.getByTestId(TEST_IDS.helpButton));
    await fireEvent.press(screen.getByTestId(TEST_IDS.sheetClose));
    expect(screen.getByTestId(TEST_IDS.sheet('reach_person'))).toBeTruthy();
    expect(screen.queryByTestId('under-action')).toBeNull();
    await fireEvent.press(screen.getByTestId(TEST_IDS.sheetClose));
    expect(screen.getByTestId('under-action')).toBeTruthy();
  });

  it('un-hides the screen if the host itself goes away with a sheet open', async () => {
    const { ports, unmount } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    await open(ports, REQUESTS.help);
    expect(isOverlayOpenOn(ports.ui)).toBe(true);
    await unmount();
    expect(isOverlayOpenOn(ports.ui)).toBe(false);
  });

  it('the header back control closes the open sheet instead of leaving the screen behind it', async () => {
    await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    await fireEvent.press(screen.getByTestId(TEST_IDS.helpButton));
    expect(screen.getByTestId(TEST_IDS.help.sheet)).toBeTruthy();

    await fireEvent.press(screen.getByTestId(TEST_IDS.backButton));
    expect(screen.queryByTestId(TEST_IDS.help.sheet)).toBeNull();
    expect(onScreenBack).not.toHaveBeenCalled();

    // With nothing open it is the screen's own back again.
    await fireEvent.press(screen.getByTestId(TEST_IDS.backButton));
    expect(onScreenBack).toHaveBeenCalledTimes(1);
  });

  it('the header back control answers a pending confirmation "no", like every other way of leaving it', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    let answer: Promise<boolean> | null = null;
    await act(async () => {
      answer = ports.ui.confirm({ title: 'Erase everything?', body: null, confirmLabel: 'Erase', cancelLabel: 'Keep it', tone: 'destructive' });
    });
    await fireEvent.press(screen.getByTestId(TEST_IDS.backButton));
    await expect(answer).resolves.toBe(false);
    expect(screen.queryByTestId(TEST_IDS.sheet('confirm'))).toBeNull();
    expect(onScreenBack).not.toHaveBeenCalled();
  });

  it('the header back control closes only the top sheet: a confirmation under Help stays, still waiting for its answer', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    let answered = false;
    await act(async () => {
      void ports.ui.confirm({ title: 'Switch goal?', body: null, confirmLabel: 'Switch', cancelLabel: 'Not now', tone: 'neutral' }).then(() => {
        answered = true;
      });
    });
    await fireEvent.press(screen.getByTestId(TEST_IDS.helpButton));
    await fireEvent.press(screen.getByTestId(TEST_IDS.backButton));
    expect(screen.queryByTestId(TEST_IDS.help.sheet)).toBeNull();
    expect(screen.getByTestId(TEST_IDS.sheet('confirm'))).toBeTruthy();
    expect(answered).toBe(false);
    expect(onScreenBack).not.toHaveBeenCalled();
  });

  it("the phone's back button closes the top sheet, and is left alone when nothing is open", async () => {
    const listen = jest.spyOn(BackHandler, 'addEventListener');
    try {
      const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
      expect(listen).not.toHaveBeenCalled();
      await open(ports, REQUESTS.reach_person);
      await open(ports, REQUESTS.help);
      const pressBack = listen.mock.calls.at(-1)?.[1];
      expect(pressBack).toBeDefined();
      const backPress = { type: 'hardwareBackPress', timeStamp: 0 };
      let handled: boolean | undefined = false;
      await act(async () => {
        handled = pressBack?.(backPress);
      });
      expect(handled).toBe(true);
      expect(screen.queryByTestId(TEST_IDS.help.sheet)).toBeNull();
      expect(screen.getByTestId(TEST_IDS.sheet('reach_person'))).toBeTruthy();
      await act(async () => {
        pressBack?.(backPress);
      });
      expect(screen.queryByTestId(TEST_IDS.overlayScrim, HIDDEN)).toBeNull();
    } finally {
      listen.mockRestore();
    }
  });

  it('puts the on-screen keyboard away when a sheet opens, so it cannot cover the sheet', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
    try {
      const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
      expect(dismiss).not.toHaveBeenCalled();
      await open(ports, REQUESTS.safety_cards);
      expect(dismiss).toHaveBeenCalledTimes(1);
    } finally {
      dismiss.mockRestore();
    }
  });
});

describe('a covered sheet keeps what the user did in it', () => {
  it('a safety card that was dismissed does not come back after Help was opened over the cards', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    await open(ports, REQUESTS.safety_cards);
    await fireEvent.press(screen.getAllByTestId(TEST_IDS.safety.dismiss)[0]);
    expect(screen.queryByTestId(TEST_IDS.safety.card('crisis.self_harm'))).toBeNull();

    await fireEvent.press(screen.getByTestId(TEST_IDS.helpButton));
    expect(screen.getByTestId(TEST_IDS.help.sheet)).toBeTruthy();
    // Covered: mounted, but neither drawn nor spoken.
    expect(screen.queryByTestId(TEST_IDS.sheet('safety_cards'))).toBeNull();
    const covered = screen.getByTestId(TEST_IDS.sheet('safety_cards'), HIDDEN);
    let layer = covered.parent;
    while (layer !== null && styleOf(layer).display !== 'none') layer = layer.parent;
    expect(layer).not.toBeNull();
    expect(layer?.props).toMatchObject({ 'aria-hidden': true, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' });

    await fireEvent.press(screen.getByTestId(TEST_IDS.sheetClose));
    expect(screen.queryByTestId(TEST_IDS.help.sheet)).toBeNull();
    expect(screen.getByTestId(TEST_IDS.sheet('safety_cards'))).toBeTruthy();
    expect(screen.queryByTestId(TEST_IDS.safety.card('crisis.self_harm'))).toBeNull();
    expect(screen.getByTestId(TEST_IDS.safety.card('crisis.unsafe'))).toBeTruthy();
  });

  it('Reach a person is still at "Did you reach someone?" after Help was opened over it', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    await open(ports, REQUESTS.reach_person);
    await fireEvent.press(screen.getByTestId(TEST_IDS.safety.action('call:crisis_line')));
    expect(screen.getByText('Did you reach someone?')).toBeTruthy();

    await fireEvent.press(screen.getByTestId(TEST_IDS.helpButton));
    expect(screen.queryByText('Did you reach someone?')).toBeNull();
    await fireEvent.press(screen.getByTestId(TEST_IDS.sheetClose));
    expect(screen.getByText('Did you reach someone?')).toBeTruthy();
    expect(screen.getByTestId(TEST_IDS.reachPerson.yes)).toBeTruthy();
  });

  it('a report in progress keeps its reason, and its "not sent" words, while Help is open over it', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    ports.reports.setOutcome({ ok: false, reason: 'offline' });
    await open(ports, REQUESTS.report);
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportReason('felt_judged')));
    await fireEvent.press(screen.getByTestId(TEST_IDS.ai.reportSend));
    expect(screen.getByTestId(TEST_IDS.ai.reportNotSent)).toHaveTextContent(FAKE_KIT_COPY.ai.reportNotSentNoContact);

    await fireEvent.press(screen.getByTestId(TEST_IDS.helpButton));
    await fireEvent.press(screen.getByTestId(TEST_IDS.sheetClose));
    expect(screen.getByTestId(TEST_IDS.ai.reportReason('felt_judged'))).toBeChecked();
    expect(screen.getByTestId(TEST_IDS.ai.reportNotSent)).toHaveTextContent(FAKE_KIT_COPY.ai.reportNotSentNoContact);
  });

  it('the break card counts as one AI disclosure, not one more each time it is uncovered', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    const noted = jest.spyOn(ports.usage, 'noteDisclosureShown');
    await open(ports, REQUESTS.break_card);
    await fireEvent.press(screen.getByTestId(TEST_IDS.helpButton));
    await fireEvent.press(screen.getByTestId(TEST_IDS.sheetClose));
    expect(screen.getByTestId(TEST_IDS.sheet('break_card'))).toBeTruthy();
    expect(noted).toHaveBeenCalledTimes(1);
  });

  it('closing a covered sheet from inside it closes that sheet, not the one on top', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    let finishTrim: () => void = () => {};
    jest.spyOn(ports.chat, 'trim').mockImplementation(() => new Promise<void>((resolve) => { finishTrim = resolve; }));
    await open(ports, REQUESTS.storage_full);
    await fireEvent.press(screen.getByTestId(TEST_IDS.settings.storageFullTrimChat));
    // Help opens while the trim is still running; when the trim ends, the storage sheet closes itself.
    await fireEvent.press(screen.getByTestId(TEST_IDS.helpButton));
    await act(async () => finishTrim());
    expect(screen.getByTestId(TEST_IDS.help.sheet)).toBeTruthy();
    expect(screen.queryByTestId(TEST_IDS.sheet('storage_full'), HIDDEN)).toBeNull();
  });
});

describe('every sheet has a spoken name', () => {
  it('a titled sheet is named by its title', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    await open(ports, REQUESTS.confirm);
    expect(screen.getByTestId(TEST_IDS.sheet('confirm')).props).toMatchObject({ role: 'dialog', accessibilityLabel: 'Erase everything?' });
  });

  it('the safety cards sheet is named after the first card on show, and renamed when that card is dismissed', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    await open(ports, REQUESTS.safety_cards);
    const heading = (cardId: string): string => String(within(screen.getByTestId(TEST_IDS.safety.card(cardId))).getAllByRole('header')[0].props.children);
    const first = heading('crisis.self_harm');
    const second = heading('crisis.unsafe');
    expect(first).not.toBe('');
    expect(first).not.toBe(second);
    expect(screen.getByTestId(TEST_IDS.sheet('safety_cards')).props.accessibilityLabel).toBe(first);
    await fireEvent.press(screen.getAllByTestId(TEST_IDS.safety.dismiss)[0]);
    expect(screen.getByTestId(TEST_IDS.sheet('safety_cards')).props.accessibilityLabel).toBe(second);
  });

  it('a card without a heading names the sheet with its first sentence, never with a helpline-row token', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    const original = ports.safety.template;
    ports.safety.template = (id) => {
      const template = original(id);
      return template !== null && id === 'crisis.unsafe' ? { ...template, title: '', body: ['{violence line row}', 'If you are in danger right now, call {emergency}.'] } : template;
    };
    await open(ports, { kind: 'safety_cards', cardIds: ['crisis.unsafe'], layer: 'device' });
    expect(screen.getByTestId(TEST_IDS.sheet('safety_cards')).props.accessibilityLabel).toBe('If you are in danger right now, call 555-0110.');
  });

  it('the break card sheet is named by the reminder itself', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: ThemedOnPhone });
    await open(ports, REQUESTS.break_card);
    expect(screen.getByTestId(TEST_IDS.sheet('break_card')).props.accessibilityLabel).toBe(
      "We've been at this a while. I'm an AI, not a person. A good moment for a stretch, some water, or a real voice. I'll be here later."
    );
  });
});

describe('no native modal anywhere in the kit (6.1)', () => {
  const root = path.join(__dirname, '..');
  const sources = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(full);
      return /\.tsx?$/.test(entry.name) ? [full] : [];
    });

  it('no source file imports Modal or names a native presentation', () => {
    const files = sources(root);
    expect(files.length).toBeGreaterThan(15);
    for (const file of files) {
      const code = fs.readFileSync(file, 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      expect([path.basename(file), /\bModal\b/.test(code)]).toEqual([path.basename(file), false]);
      expect([path.basename(file), /presentation\s*[:=]/.test(code)]).toEqual([path.basename(file), false]);
    }
  });
});
