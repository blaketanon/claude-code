// Spec 12.8: the theme provider (light, dark, system) over the contract tokens, and the one calm switch:
// OS reduce-motion, the in-app "calm visuals" setting, or an E2E build.
import { act, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Text, useColorScheme } from 'react-native';
import type { ReactElement } from 'react';

import { renderWithPorts } from '@/contracts/testing/renderWithPorts';
import { colors, radii, spacing, themes } from '@/contracts/theme/tokens';

import { ThemeProvider, resolveThemeName, useCalm, useTheme } from '../theme/ThemeProvider';
import { kitThemes } from '../theme/kitTheme';
import { Themed } from './testkit';

function Probe(): ReactElement {
  const theme = useTheme();
  const calm = useCalm();
  return <Text testID="probe">{`${theme.name}|${theme.colors.bg}|${calm ? 'calm' : 'moving'}`}</Text>;
}

describe('ThemeProvider', () => {
  afterEach(() => {
    (AccessibilityInfo.isReduceMotionEnabled as jest.Mock).mockImplementation(() => Promise.resolve(false));
    (useColorScheme as jest.Mock).mockReturnValue('light');
  });

  it('gives the contract tokens unchanged', () => {
    for (const name of ['light', 'dark'] as const) {
      expect(kitThemes[name].colors).toBe(colors[name]);
      expect(kitThemes[name].spacing).toBe(spacing);
      expect(kitThemes[name].radii).toBe(radii);
      expect(kitThemes[name].typeScale).toBe(themes[name].typeScale);
      expect(kitThemes[name].minTarget).toBe(48);
    }
  });

  it('resolveThemeName: an explicit setting wins; system follows the device; unknown is light', () => {
    expect(resolveThemeName('light', 'dark')).toBe('light');
    expect(resolveThemeName('dark', 'light')).toBe('dark');
    expect(resolveThemeName('system', 'dark')).toBe('dark');
    expect(resolveThemeName('system', 'light')).toBe('light');
    expect(resolveThemeName('system', null)).toBe('light');
    expect(resolveThemeName('system', undefined)).toBe('light');
  });

  it('follows the theme setting, live', async () => {
    const { ports } = await renderWithPorts(<Probe />, { wrapper: Themed, settings: { theme: 'light' } });
    expect(screen.getByTestId('probe')).toHaveTextContent('light|#FBF6EE|moving');
    await act(async () => {
      await ports.stores.settings.update((settings) => ({ ...settings, theme: 'dark' }));
    });
    expect(screen.getByTestId('probe')).toHaveTextContent('dark|#1E2233|moving');
  });

  it("'system' follows the device colour scheme", async () => {
    const first = await renderWithPorts(<Probe />, { wrapper: Themed, settings: { theme: 'system' } });
    expect(screen.getByTestId('probe')).toHaveTextContent(/^light/);
    await first.unmount();

    // Jest's React Native preset replaces useColorScheme with a mock that answers 'light'.
    (useColorScheme as jest.Mock).mockReturnValue('dark');
    const second = await renderWithPorts(<Probe />, { wrapper: Themed, settings: { theme: 'system' } });
    expect(screen.getByTestId('probe')).toHaveTextContent('dark|#1E2233|moving');
    await second.unmount();

    // An explicit setting is not moved by the device.
    await renderWithPorts(<Probe />, { wrapper: Themed, settings: { theme: 'light' } });
    expect(screen.getByTestId('probe')).toHaveTextContent(/^light/);
  });

  it('12.8 rule 2: the "calm visuals" setting calms motion, live', async () => {
    const { ports } = await renderWithPorts(<Probe />, { wrapper: Themed });
    expect(screen.getByTestId('probe')).toHaveTextContent(/moving$/);
    await act(async () => {
      await ports.stores.settings.update((settings) => ({ ...settings, calmVisuals: true }));
    });
    expect(screen.getByTestId('probe')).toHaveTextContent(/calm$/);
  });

  it('12.8 rule 2: OS reduce-motion calms motion, and a change of the OS setting is followed', async () => {
    (AccessibilityInfo.isReduceMotionEnabled as jest.Mock).mockImplementation(() => Promise.resolve(true));
    await renderWithPorts(<Probe />, { wrapper: Themed });
    expect(screen.getByTestId('probe')).toHaveTextContent(/calm$/);

    const listeners = (AccessibilityInfo.addEventListener as jest.Mock).mock.calls.filter(([name]) => name === 'reduceMotionChanged');
    expect(listeners.length).toBeGreaterThan(0);
    const latest = listeners[listeners.length - 1][1] as (enabled: boolean) => void;
    await act(async () => latest(false));
    expect(screen.getByTestId('probe')).toHaveTextContent(/moving$/);
  });

  it('is calm until the platform has answered: nothing moves on a guess', async () => {
    let answer: (enabled: boolean) => void = () => {};
    (AccessibilityInfo.isReduceMotionEnabled as jest.Mock).mockImplementation(() => new Promise<boolean>((resolve) => (answer = resolve)));
    await renderWithPorts(<Probe />, { wrapper: Themed });
    expect(screen.getByTestId('probe')).toHaveTextContent(/calm$/);
    await act(async () => answer(false));
    expect(screen.getByTestId('probe')).toHaveTextContent(/moving$/);
  });

  it('without a provider a component still works: light and calm', async () => {
    await renderWithPorts(<Probe />);
    expect(screen.getByTestId('probe')).toHaveTextContent('light|#FBF6EE|calm');
  });

  it('can be forced for a gallery or a screenshot', async () => {
    await renderWithPorts(
      <ThemeProvider force="dark" forceCalm>
        <Probe />
      </ThemeProvider>,
      { settings: { theme: 'light' } }
    );
    expect(screen.getByTestId('probe')).toHaveTextContent('dark|#1E2233|calm');
  });
});
