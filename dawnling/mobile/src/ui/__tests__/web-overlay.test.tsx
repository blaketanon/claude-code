// The overlay host as the WEB build delivers it (spec 6.1, 12.4: the web export is the verification target
// and where Playwright runs). Rendered with react-native-web into a jsdom page by `./web/harness`.
//
// These are the checks a native-tree test cannot make: react-native-web silently drops `pointerEvents` from
// an inline style and drops `accessibilityState`, so a tree that looks right under React Native Testing
// Library can still swallow every click, or hide nothing from the keyboard, in a browser.
// Must stay the first import: it puts a browser page in place before react-native-web is loaded.
import { cleanupWeb, click, doc, getId, getIdIn, isAriaHidden, isInert, page, pressKey, queryId, renderWeb, takesPointer } from './web/harness';

import { act, useState } from 'react';
import type { ReactElement } from 'react';
import { Text, View } from 'react-native';

import { TEST_IDS } from '@/contracts/testIds';
import type { OverlayRequest } from '@/contracts/uiBus';

import { ScreenFrame } from '../frame/ScreenFrame';
import { OverlayHost } from '../overlay/OverlayHost';
import { useOverlayOpen } from '../overlay/overlayPresence';
import { Button } from '../primitives/Button';
import { REPORT_MESSAGES, TALK_TARGET } from './testkit';

const onScreenBack = jest.fn();

function App(): ReactElement {
  const [count, setCount] = useState(0);
  const overlayOpen = useOverlayOpen();
  return (
    <View style={{ flex: 1 }}>
      <ScreenFrame name="probe" title="Probe" back={onScreenBack} footer={<Button testID="footer-action" label="Footer" onPress={() => setCount(count + 100)} />}>
        <Button testID="under-action" label="Under" onPress={() => setCount(count + 1)} />
        <Text testID="under-count">{String(count)}</Text>
        <Text testID="tab-bar-probe">{overlayOpen ? 'covered' : 'clear'}</Text>
      </ScreenFrame>
      <OverlayHost reportMessages={REPORT_MESSAGES} />
    </View>
  );
}

const CONFIRM: OverlayRequest = {
  kind: 'confirm', id: 'confirm-web', title: 'Erase everything?', body: 'This cannot be undone.', confirmLabel: 'Erase', cancelLabel: 'Keep it', tone: 'destructive',
};
const TWO_CARDS: OverlayRequest = { kind: 'safety_cards', cardIds: ['crisis.self_harm', 'crisis.unsafe'], layer: 'device' };

const open = async (ports: { ui: { emit(event: { type: 'overlay/open'; overlay: OverlayRequest }): void } }, overlay: OverlayRequest): Promise<void> => {
  await act(async () => {
    ports.ui.emit({ type: 'overlay/open', overlay });
  });
};

/** The boxes of the overlay host that lie over the whole screen below the header while a sheet is open, top one last. */
function coveringBoxes(): { host: HTMLElement; scrim: HTMLElement; panelWrap: HTMLElement; panel: HTMLElement } {
  const host = getId(TEST_IDS.overlayHost);
  const scrim = getId(TEST_IDS.overlayScrim);
  const panel = doc.querySelector<HTMLElement>('[role="dialog"]:not([aria-hidden="true"] *)');
  if (panel === null || panel.parentElement === null) throw new Error('no open sheet');
  return { host, scrim, panelWrap: panel.parentElement, panel };
}

let errors: jest.SpyInstance;
beforeEach(() => {
  onScreenBack.mockClear();
  errors = jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  await cleanupWeb();
  errors.mockRestore();
});

describe('overlay host on the web: pointer events (6.1)', () => {
  it('with nothing open, the host box lets every click through to the screen under it', async () => {
    await renderWeb(<App />);
    const host = getId(TEST_IDS.overlayHost);
    // The box covers everything below the header, so it must not take the pointer itself...
    expect(takesPointer(host)).toBe(false);
    // ...and nothing inside the idle host may take it either.
    expect([...host.querySelectorAll('*')].filter(takesPointer)).toEqual([]);

    // The screen's controls are then reachable: body and pinned footer both answer a click.
    expect(isInert(getId('under-action'))).toBe(false);
    await click(getId('under-action'));
    await click(getId('footer-action'));
    expect(getId('under-count').textContent).toBe('101');
  });

  it('a toast does not block the screen: only the toast itself takes the pointer', async () => {
    const { ports } = await renderWeb(<App />);
    await act(async () => ports.ui.toast('Saved.', 'success'));
    const host = getId(TEST_IDS.overlayHost);
    const toast = getId(TEST_IDS.toast);
    expect(takesPointer(host)).toBe(false);
    expect(toast.parentElement === null ? null : takesPointer(toast.parentElement)).toBe(false);
    expect(takesPointer(toast)).toBe(true);
    await click(getId('under-action'));
    expect(getId('under-count').textContent).toBe('1');
    await click(toast);
    expect(queryId(TEST_IDS.toast)).toBeNull();
  });

  it('with a sheet open, a click on the dimmed area reaches the scrim and closes the sheet', async () => {
    const { ports } = await renderWeb(<App />);
    await open(ports, { kind: 'break_card' });
    const { host, scrim, panelWrap, panel } = coveringBoxes();
    expect(panel.getAttribute('data-testid')).toBe(TEST_IDS.sheet('break_card'));
    // The host now blocks the screen below the header.
    expect(takesPointer(host)).toBe(true);
    // The wrapper that positions the sheet lies over the whole scrim. It must let the click fall through to
    // the scrim; the sheet itself takes its own clicks.
    expect(takesPointer(panelWrap)).toBe(false);
    expect(takesPointer(panel)).toBe(true);
    expect(takesPointer(scrim)).toBe(true);

    await click(scrim);
    expect(queryId(TEST_IDS.sheet('break_card'))).toBeNull();
    expect(queryId(TEST_IDS.overlayScrim)).toBeNull();
    expect(takesPointer(getId(TEST_IDS.overlayHost))).toBe(false);
  });

  it('opening a sheet logs no error in the browser (no native-only API is called on the web)', async () => {
    const { ports } = await renderWeb(<App />);
    await open(ports, { kind: 'help' });
    await open(ports, { kind: 'report', target: TALK_TARGET });
    await act(async () => ports.ui.closeOverlay());
    expect(errors).not.toHaveBeenCalled();
  });
});

describe('overlay host on the web: a sheet is modal for everything but the header (12.8, WCAG 2.4.11)', () => {
  it('takes the screen body out of the focus order and the accessibility tree, and leaves the header reachable', async () => {
    const { ports } = await renderWeb(<App />);
    const body = getId(TEST_IDS.screen('probe'));
    expect(body.hasAttribute('inert')).toBe(false);
    expect(isAriaHidden(body)).toBe(false);
    expect(getId('tab-bar-probe').textContent).toBe('clear');

    await open(ports, CONFIRM);
    expect(body.hasAttribute('inert')).toBe(true);
    expect(body.getAttribute('aria-hidden')).toBe('true');
    for (const id of ['under-action', 'footer-action']) {
      expect(isInert(getId(id))).toBe(true);
      expect(isAriaHidden(getId(id))).toBe(true);
    }
    // The shell reads the same flag for its tab bar.
    expect(getId('tab-bar-probe').textContent).toBe('covered');
    // Help and the back control stay in reach, and so does the sheet.
    for (const id of [TEST_IDS.helpButton, TEST_IDS.backButton, TEST_IDS.confirmOk, TEST_IDS.confirmCancel, TEST_IDS.sheetClose]) {
      expect(isInert(getId(id))).toBe(false);
      expect(isAriaHidden(getId(id))).toBe(false);
    }

    await click(getId(TEST_IDS.confirmCancel));
    expect(body.hasAttribute('inert')).toBe(false);
    expect(isAriaHidden(getId('under-action'))).toBe(false);
    expect(getId('tab-bar-probe').textContent).toBe('clear');
  });

  it('stays modal while a second sheet is open over the first, and until the last one closes', async () => {
    const { ports } = await renderWeb(<App />);
    const body = getId(TEST_IDS.screen('probe'));
    await open(ports, { kind: 'reach_person' });
    await click(getId(TEST_IDS.helpButton));
    expect(body.hasAttribute('inert')).toBe(true);
    await click(getIdIn(getId(TEST_IDS.help.sheet), TEST_IDS.sheetClose));
    expect(queryId(TEST_IDS.help.sheet)).toBeNull();
    expect(body.hasAttribute('inert')).toBe(true);
    await act(async () => ports.ui.closeOverlay());
    expect(body.hasAttribute('inert')).toBe(false);
  });

  it('moves focus into the sheet, closes it on Escape, and gives focus back to the control that opened it', async () => {
    await renderWeb(<App />);
    const help = getId(TEST_IDS.helpButton);
    help.focus();
    expect(doc.activeElement).toBe(help);
    await click(help);
    const sheet = getId(TEST_IDS.help.sheet);
    expect(doc.activeElement).toBe(sheet);

    const notCancelled = await pressKey(doc.activeElement ?? doc.body, 'Escape');
    expect(notCancelled).toBe(false);
    expect(queryId(TEST_IDS.help.sheet)).toBeNull();
    expect(doc.activeElement).toBe(help);
  });

  it('gives focus back to a control in the body too, once the body is reachable again', async () => {
    const { ports } = await renderWeb(<App />);
    const under = getId('under-action');
    under.focus();
    await open(ports, CONFIRM);
    expect(doc.activeElement).toBe(getId(TEST_IDS.sheet('confirm')));
    await pressKey(getId(TEST_IDS.sheet('confirm')), 'Escape');
    expect(queryId(TEST_IDS.sheet('confirm'))).toBeNull();
    expect(isInert(under)).toBe(false);
    expect(doc.activeElement).toBe(under);
    // Escape answered the confirmation "no", exactly as the close control does.
    expect(ports.ui.events.at(-1)).toEqual({ type: 'overlay/result', id: 'confirm-web', confirmed: false });
  });

  it('Help asked for again from inside Help still gives focus back to where the first one was opened from', async () => {
    const { ports } = await renderWeb(<App />);
    const under = getId('under-action');
    under.focus();
    await act(async () => ports.ui.openHelp());
    // The region switcher re-opens Help on its list of countries: same kind, so it replaces the open sheet.
    await act(async () => ports.ui.openHelp('regions'));
    expect(doc.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    expect(doc.activeElement).toBe(getId(TEST_IDS.help.sheet));
    await pressKey(doc.body, 'Escape');
    expect(queryId(TEST_IDS.help.sheet)).toBeNull();
    expect(doc.activeElement).toBe(under);
  });

  it('Escape closes only the top sheet, and does nothing when no sheet is open', async () => {
    const { ports } = await renderWeb(<App />);
    expect(await pressKey(doc.body, 'Escape')).toBe(true);
    await open(ports, { kind: 'reach_person' });
    await open(ports, { kind: 'help' });
    await pressKey(doc.body, 'Escape');
    expect(queryId(TEST_IDS.help.sheet)).toBeNull();
    expect(getId(TEST_IDS.sheet('reach_person'))).toBeTruthy();
    await pressKey(doc.body, 'Escape');
    expect(queryId(TEST_IDS.sheet('reach_person'))).toBeNull();
  });

  it('the header back control closes the open sheet instead of leaving the screen behind it', async () => {
    await renderWeb(<App />);
    await click(getId(TEST_IDS.helpButton));
    expect(getId(TEST_IDS.help.sheet)).toBeTruthy();
    await click(getId(TEST_IDS.backButton));
    expect(queryId(TEST_IDS.help.sheet)).toBeNull();
    expect(onScreenBack).not.toHaveBeenCalled();
    await click(getId(TEST_IDS.backButton));
    expect(onScreenBack).toHaveBeenCalledTimes(1);
  });
});

describe('overlay host on the web: sheets as dialogs', () => {
  it('every sheet is a named dialog, including the ones that show no title of their own', async () => {
    const { ports } = await renderWeb(<App />);
    const name = (kind: string): string | null => getId(TEST_IDS.sheet(kind)).getAttribute('aria-label');

    await open(ports, { kind: 'help' });
    expect(getId(TEST_IDS.help.sheet).getAttribute('role')).toBe('dialog');
    expect(name('help')).toBe('Get help now');
    await act(async () => ports.ui.closeOverlay());

    await open(ports, { kind: 'break_card' });
    expect(name('break_card')).toBe("We've been at this a while. I'm an AI, not a person. A good moment for a stretch, some water, or a real voice. I'll be here later.");
    await act(async () => ports.ui.closeOverlay());

    // The cards: named after the first (most serious) card on show.
    await open(ports, TWO_CARDS);
    const firstTitle = getId(TEST_IDS.safety.card('crisis.self_harm')).querySelector('[role="heading"]')?.textContent;
    expect(firstTitle).toBeTruthy();
    expect(name('safety_cards')).toBe(firstTitle);
    // It never claims to be modal to assistive technology: that would hide the header's Help button from it.
    expect(getId(TEST_IDS.sheet('safety_cards')).getAttribute('aria-modal')).toBeNull();
    expect(isAriaHidden(getId(TEST_IDS.helpButton))).toBe(false);
  });

  it('a covered sheet keeps its state, is not displayed and is hidden from assistive technology', async () => {
    const { ports } = await renderWeb(<App />);
    await open(ports, TWO_CARDS);
    await click(doc.querySelectorAll<HTMLElement>(`[data-testid="${TEST_IDS.safety.dismiss}"]`)[0]);
    expect(queryId(TEST_IDS.safety.card('crisis.self_harm'))).toBeNull();

    await click(getId(TEST_IDS.helpButton));
    const covered = getId(TEST_IDS.sheet('safety_cards'));
    expect(isAriaHidden(covered)).toBe(true);
    expect(isInert(covered)).toBe(true);
    expect(page.getComputedStyle(covered.closest('[aria-hidden="true"]') ?? covered).display).toBe('none');
    expect(isAriaHidden(getId(TEST_IDS.help.sheet))).toBe(false);
    expect(isInert(getId(TEST_IDS.help.sheet))).toBe(false);

    await click(getIdIn(getId(TEST_IDS.help.sheet), TEST_IDS.sheetClose));
    expect(queryId(TEST_IDS.help.sheet)).toBeNull();
    // The card the user dismissed has not come back.
    expect(queryId(TEST_IDS.safety.card('crisis.self_harm'))).toBeNull();
    expect(getId(TEST_IDS.safety.card('crisis.unsafe'))).toBeTruthy();
    expect(isAriaHidden(getId(TEST_IDS.sheet('safety_cards')))).toBe(false);
    expect(isInert(getId(TEST_IDS.sheet('safety_cards')))).toBe(false);
  });
});
