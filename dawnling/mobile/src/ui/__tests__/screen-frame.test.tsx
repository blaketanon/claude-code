// Spec 6.1 "Get help now on every screen": every screen renders ScreenFrame, whose header holds HelpButton
// (testID 'help-button', label "Get help now", 48 dp, visible text "Help"). It is there at every root gate.
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { DeviceEventEmitter, Dimensions, Text } from 'react-native';
import { useState } from 'react';
import type { ReactElement } from 'react';

import { useRootGate } from '@/contracts/ports/react';
import { TEST_IDS } from '@/contracts/testIds';
import { renderWithPorts } from '@/contracts/testing/renderWithPorts';
import { PAUSED } from '@/contracts/testing/fixtures';
import { HEADER_HEIGHT, MIN_TARGET, lineHeight, typeScale } from '@/contracts/theme/tokens';

import { HEADER_TITLE_MIN_FONT_SCALE, ScreenFrame, headerTitleLines } from '../frame/ScreenFrame';
import { Button } from '../primitives/Button';
import { TextField } from '../primitives/fields';
import { ALL_GATES, NOTCH, Themed, ThemedOnPhone, portsAtGate, styleOf } from './testkit';

const setFontScale = async (fontScale: number): Promise<void> => {
  await act(async () => {
    Dimensions.set({ window: { width: 360, height: 760, scale: 2, fontScale }, screen: { width: 360, height: 760, scale: 2, fontScale } });
  });
};

function GateProbe(): ReactElement {
  return <Text testID="gate">{useRootGate().gate}</Text>;
}

describe('ScreenFrame (6.1)', () => {
  it('always renders the Help button in its header: test id, spoken label, visible word and a 48 dp target', async () => {
    await renderWithPorts(
      <ScreenFrame name="check-in">
        <Text>body</Text>
      </ScreenFrame>,
      { wrapper: Themed }
    );
    const help = screen.getByTestId(TEST_IDS.helpButton);
    expect(help.props.accessibilityLabel).toBe('Get help now');
    expect(help.props.accessibilityRole).toBe('button');
    expect(within(help).getByText('Help')).toBeTruthy();
    expect(help).toBeEnabled();
    expect(styleOf(help).minHeight).toBeGreaterThanOrEqual(MIN_TARGET);
    expect(styleOf(help).minWidth).toBeGreaterThanOrEqual(MIN_TARGET);
    expect(screen.getByLabelText('Get help now')).toBe(help);
  });

  it('is found by the spec id on the frame and by the route name on the screen root', async () => {
    await renderWithPorts(
      <ScreenFrame name="kit/plans/[id]" title="Plan">
        <Text testID="child">body</Text>
      </ScreenFrame>,
      { wrapper: Themed }
    );
    const frame = screen.getByTestId(TEST_IDS.screenFrame);
    expect(within(frame).getByTestId(TEST_IDS.helpButton)).toBeTruthy();
    const root = within(frame).getByTestId(TEST_IDS.screen('kit/plans/[id]'));
    expect(within(root).getByTestId('child')).toBeTruthy();
    // The header is outside the screen's own root: the Help button is not part of the scrolling body.
    expect(within(root).queryByTestId(TEST_IDS.helpButton)).toBeNull();
    expect(screen.getByRole('header', { name: 'Plan' })).toBeTruthy();
  });

  it('keeps the header row exactly HEADER_HEIGHT tall, directly under the top safe-area inset', async () => {
    await renderWithPorts(
      <ScreenFrame name="home">
        <Text>body</Text>
      </ScreenFrame>,
      { wrapper: ThemedOnPhone }
    );
    const row = screen.getByTestId(TEST_IDS.helpButton).parent;
    expect(row).not.toBeNull();
    if (row === null) return;
    expect(styleOf(row).height).toBe(HEADER_HEIGHT);
    const inset = row.parent;
    expect(inset).not.toBeNull();
    if (inset === null) return;
    expect(styleOf(inset).paddingTop).toBe(NOTCH.top);
    // The Help button with its border fits the row even when its text is doubled (it is allowed to double, no more).
    const word = within(screen.getByTestId(TEST_IDS.helpButton)).getByText('Help');
    expect(word.props.maxFontSizeMultiplier).toBe(2);
    expect(Math.round(17 * 1.4) * 2 + 2 * 2).toBeLessThanOrEqual(HEADER_HEIGHT);
  });

  it('opens the Help sheet through the UI bus when pressed', async () => {
    const { ports } = await renderWithPorts(
      <ScreenFrame name="home">
        <Text>body</Text>
      </ScreenFrame>,
      { wrapper: Themed }
    );
    await fireEvent.press(screen.getByTestId(TEST_IDS.helpButton));
    expect(ports.ui.events).toEqual([{ type: 'overlay/open', overlay: { kind: 'help', view: 'main' } }]);
  });

  it.each(ALL_GATES)('shows an enabled Help button at the %s gate', async (gate) => {
    const ports = await portsAtGate(gate);
    await renderWithPorts(
      <ScreenFrame name="any">
        <GateProbe />
      </ScreenFrame>,
      { with: ports, wrapper: Themed }
    );
    expect(screen.getByTestId('gate')).toHaveTextContent(gate);
    expect(screen.getByTestId(TEST_IDS.helpButton)).toBeEnabled();
    await fireEvent.press(screen.getByTestId(TEST_IDS.helpButton));
    expect(ports.ui.events.at(-1)).toEqual({ type: 'overlay/open', overlay: { kind: 'help', view: 'main' } });
  });

  it('shows the Help button while paused', async () => {
    await renderWithPorts(
      <ScreenFrame name="home">
        <Text>body</Text>
      </ScreenFrame>,
      { journey: PAUSED, wrapper: Themed }
    );
    expect(screen.getByTestId(TEST_IDS.helpButton)).toBeEnabled();
  });

  it('has no back control unless asked, and calls the given handler when it has one', async () => {
    const onBack = jest.fn();
    const first = await renderWithPorts(
      <ScreenFrame name="home">
        <Text>body</Text>
      </ScreenFrame>,
      { wrapper: Themed }
    );
    expect(screen.queryByTestId(TEST_IDS.backButton)).toBeNull();
    await first.unmount();

    await renderWithPorts(
      <ScreenFrame name="lapse" back={onBack} backStyle="close">
        <Text>body</Text>
      </ScreenFrame>,
      { wrapper: Themed }
    );
    const back = screen.getByTestId(TEST_IDS.backButton);
    expect(back.props.accessibilityLabel).toBe('Close');
    expect(styleOf(back).width).toBe(MIN_TARGET);
    expect(styleOf(back).height).toBe(MIN_TARGET);
    await fireEvent.press(back);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('pins a footer under the body, clear of the bottom inset', async () => {
    await renderWithPorts(
      <ScreenFrame name="check-in" footer={<Button testID="next" label="Next" onPress={() => {}} />}>
        <Text>body</Text>
      </ScreenFrame>,
      { wrapper: ThemedOnPhone }
    );
    const footer = screen.getByTestId('next').parent;
    expect(footer).not.toBeNull();
    if (footer === null) return;
    expect(styleOf(footer).paddingBottom).toBeGreaterThanOrEqual(NOTCH.bottom);
    expect(within(screen.getByTestId(TEST_IDS.screen('check-in'))).getByTestId('next')).toBeTruthy();
  });

  it('paints the safety surface behind a safety screen', async () => {
    await renderWithPorts(
      <ScreenFrame name="tonight" surface="safety">
        <Text>body</Text>
      </ScreenFrame>,
      { wrapper: Themed }
    );
    expect(styleOf(screen.getByTestId(TEST_IDS.screenFrame)).backgroundColor).toBe('#FFFFFF');
  });

  describe('header title (12.8 rule 5)', () => {
    afterEach(async () => setFontScale(1));

    it('gets two lines at normal text size, and never shrinks below the smallest size of the type scale', async () => {
      await setFontScale(1);
      await renderWithPorts(
        <ScreenFrame name="you/appearance" title="Appearance and accessibility" back>
          <Text>body</Text>
        </ScreenFrame>,
        { wrapper: Themed }
      );
      const title = screen.getByRole('header', { name: 'Appearance and accessibility' });
      expect(title.props.numberOfLines).toBe(2);
      // Two lines of body text fit the fixed row.
      expect(2 * lineHeight(typeScale.body)).toBeLessThanOrEqual(HEADER_HEIGHT);
      expect(title.props.adjustsFontSizeToFit).toBe(true);
      expect(title.props.minimumFontScale).toBe(HEADER_TITLE_MIN_FONT_SCALE);
      expect(Math.round(title.props.minimumFontScale * typeScale.body)).toBeGreaterThanOrEqual(typeScale.small);
      // Whatever the text does, it cannot push the row taller or spill over the body.
      expect(title.parent === null ? null : styleOf(title.parent)).toMatchObject({ flex: 1, maxHeight: HEADER_HEIGHT, overflow: 'hidden' });
    });

    it('falls back to one line once two lines of the scaled text no longer fit the row', async () => {
      expect(headerTitleLines(1)).toBe(2);
      expect(headerTitleLines(1.15)).toBe(2);
      expect(headerTitleLines(1.3)).toBe(1);
      expect(headerTitleLines(2)).toBe(1);
      expect(headerTitleLines(3.1)).toBe(1);
      expect(headerTitleLines(Number.NaN)).toBe(2);
      // Whichever it is, the lines fit the row at that scale (text is allowed to double, no more).
      for (const scale of [1, 1.15, 1.3, 1.5, 2, 3]) {
        expect(headerTitleLines(scale) * lineHeight(typeScale.body) * Math.min(2, scale)).toBeLessThanOrEqual(Math.max(HEADER_HEIGHT, lineHeight(typeScale.body) * 2));
      }

      await setFontScale(2);
      await renderWithPorts(
        <ScreenFrame name="you/appearance" title="Appearance and accessibility">
          <Text>body</Text>
        </ScreenFrame>,
        { wrapper: Themed }
      );
      const title = screen.getByRole('header', { name: 'Appearance and accessibility' });
      expect(title.props.numberOfLines).toBe(1);
      expect(title.props.maxFontSizeMultiplier).toBe(2);
    });
  });

  describe('header title that turns out taller than the row (text-only zoom in a browser)', () => {
    it('goes back to one line rather than being sliced by the fixed row, and plans afresh for another title', async () => {
      await setFontScale(1);
      function Retitled(): ReactElement {
        const [name, setName] = useState('Appearance and accessibility');
        return (
          <ScreenFrame name="you/appearance" title={name}>
            <Text testID="retitle" onPress={() => setName('Plan')}>
              body
            </Text>
          </ScreenFrame>
        );
      }
      await renderWithPorts(<Retitled />, { wrapper: Themed });
      const title = (name: string): ReturnType<typeof screen.getByRole> => screen.getByRole('header', { name });
      expect(title('Appearance and accessibility').props.numberOfLines).toBe(2);
      // Two lines that fit change nothing.
      await fireEvent(title('Appearance and accessibility'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 182, height: 48 } } });
      expect(title('Appearance and accessibility').props.numberOfLines).toBe(2);
      // Two lines that came out 96 dp tall in the 56 dp row do.
      await fireEvent(title('Appearance and accessibility'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 182, height: 96 } } });
      expect(title('Appearance and accessibility').props.numberOfLines).toBe(1);

      await fireEvent.press(screen.getByTestId('retitle'));
      expect(title('Plan').props.numberOfLines).toBe(2);
    });
  });

  describe('room for the on-screen keyboard', () => {
    const SCREEN_HEIGHT = 760;
    /** What iOS sends when the keyboard comes up to `screenY`, or goes away (null). */
    const keyboard = async (screenY: number | null): Promise<void> => {
      const top = screenY ?? SCREEN_HEIGHT;
      const coordinates = { screenX: 0, screenY: top, width: 360, height: SCREEN_HEIGHT - top };
      await act(async () => {
        DeviceEventEmitter.emit(screenY === null ? 'keyboardWillHide' : 'keyboardWillShow', {
          startCoordinates: coordinates, endCoordinates: coordinates, duration: 0, easing: 'keyboard', isEventFromThisApp: true,
        });
        // The avoiding view works out its padding asynchronously.
        await Promise.resolve();
        await Promise.resolve();
      });
    };

    it('iOS: the frame pads its bottom by the keyboard overlap, so the pinned footer and a low field stay above it', async () => {
      await renderWithPorts(
        <ScreenFrame name="check-in" footer={<Button testID="next" label="Next" onPress={() => {}} />}>
          <TextField testID="note" label="Note" value="" onChangeText={() => {}} multiline />
        </ScreenFrame>,
        { wrapper: ThemedOnPhone }
      );
      const frame = screen.getByTestId(TEST_IDS.screenFrame);
      expect(styleOf(frame).paddingBottom ?? 0).toBe(0);
      // The frame fills a 360 x 760 screen from the very top, which is what the overlap is measured against.
      await fireEvent(frame, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 360, height: SCREEN_HEIGHT } }, persist: () => {} });

      await keyboard(460);
      expect(styleOf(screen.getByTestId(TEST_IDS.screenFrame)).paddingBottom).toBe(300);
      // Header, body and footer are all inside the padded frame: the header keeps its place, the rest moves up.
      expect(within(screen.getByTestId(TEST_IDS.screenFrame)).getByTestId(TEST_IDS.helpButton)).toBeTruthy();
      expect(within(screen.getByTestId(TEST_IDS.screenFrame)).getByTestId('next')).toBeTruthy();

      await keyboard(null);
      expect(styleOf(screen.getByTestId(TEST_IDS.screenFrame)).paddingBottom).toBe(0);
    });

    it('the scrolling body makes room for the keyboard itself and keeps taps working while it is up', async () => {
      await renderWithPorts(
        <ScreenFrame name="kit/safety-plan">
          <TextField testID="field" label="My warning signs" value="" onChangeText={() => {}} multiline />
        </ScreenFrame>,
        { wrapper: Themed }
      );
      let node = screen.getByTestId('field').parent;
      while (node !== null && node.props.automaticallyAdjustKeyboardInsets === undefined) node = node.parent;
      expect(node).not.toBeNull();
      expect(node?.props.automaticallyAdjustKeyboardInsets).toBe(true);
      expect(node?.props.keyboardShouldPersistTaps).toBe('handled');
    });
  });

  it('a screen rendered without an overlay host is never hidden by an overlay request nobody draws', async () => {
    const { ports } = await renderWithPorts(
      <ScreenFrame name="alone">
        <Text testID="child">body</Text>
      </ScreenFrame>,
      { wrapper: Themed }
    );
    await act(async () => ports.ui.openHelp());
    expect(screen.getByTestId('child')).toBeTruthy();
    expect(screen.getByTestId(TEST_IDS.screen('alone')).props.accessibilityElementsHidden).toBe(false);
  });
});
