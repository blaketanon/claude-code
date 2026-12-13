// Theme provider (spec 12.8): light, dark or system over the contract tokens, plus the one "calm" switch that
// every moving thing in the kit obeys (OS reduce-motion, the in-app "calm visuals" setting, an E2E build).
//
// It reads the user's settings, so it sits INSIDE the PortsProvider:
//   <PortsProvider ports={ports} slots={petSlots}><ThemeProvider>...</ThemeProvider></PortsProvider>
// A component rendered without it still works: it gets the light theme and static (calm) motion.
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { AccessibilityInfo, useColorScheme } from 'react-native';

import { IS_E2E } from '@/contracts/env';
import { useSettings } from '@/contracts/ports/react';
import type { ThemeName } from '@/contracts/theme/tokens';
import type { Settings } from '@/contracts/types';

import { kitThemes } from './kitTheme';
import type { KitTheme } from './kitTheme';

interface ThemeContextValue {
  theme: KitTheme;
  /** true: draw static poses, text countdowns and plain swaps; start no animation (12.8 rule 2). */
  calm: boolean;
}

// Without a provider: light and calm. Calm is the safe default (nothing moves until we know it may).
const ThemeContext = createContext<ThemeContextValue>({ theme: kitThemes.light, calm: true });

const selectTheme = (settings: Settings): Settings['theme'] => settings.theme;
const selectCalm = (settings: Settings): boolean => settings.calmVisuals;

/** The theme a setting resolves to: 'system' follows the device, and an unknown device scheme is light. */
export function resolveThemeName(setting: Settings['theme'], deviceScheme: string | null | undefined): ThemeName {
  if (setting === 'light' || setting === 'dark') return setting;
  return deviceScheme === 'dark' ? 'dark' : 'light';
}

type ReduceMotion = 'unknown' | 'on' | 'off';

/** What the browser says at load, so the first frame on web is already right. null off the web. */
function reduceMotionAtLoad(): ReduceMotion {
  const media = (globalThis as { matchMedia?: (query: string) => { matches: boolean } }).matchMedia;
  if (typeof media !== 'function') return 'unknown';
  try {
    return media('(prefers-reduced-motion: reduce)').matches ? 'on' : 'off';
  } catch {
    return 'unknown';
  }
}

/** OS reduce-motion, live. 'unknown' until the platform has answered; callers treat that as reduced. */
function useOsReduceMotion(): ReduceMotion {
  const [state, setState] = useState<ReduceMotion>(reduceMotionAtLoad);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (live) setState(enabled ? 'on' : 'off');
      })
      .catch(() => {
        if (live) setState('on');
      });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => setState(enabled ? 'on' : 'off'));
    return () => {
      live = false;
      subscription?.remove?.();
    };
  }, []);
  return state;
}

export interface ThemeProviderProps {
  children: ReactNode;
  /** Forces a theme whatever the setting says (a gallery, a screenshot test). */
  force?: ThemeName;
  /** Forces calm (true) or moving (false) whatever the device and the setting say. For galleries and tests. */
  forceCalm?: boolean;
}

export function ThemeProvider({ children, force, forceCalm }: ThemeProviderProps): ReactElement {
  const setting = useSettings(selectTheme);
  const calmVisuals = useSettings(selectCalm);
  const deviceScheme = useColorScheme();
  const reduceMotion = useOsReduceMotion();

  const name = force ?? resolveThemeName(setting, deviceScheme);
  const calm = forceCalm ?? (IS_E2E || calmVisuals || reduceMotion !== 'off');
  const value = useMemo<ThemeContextValue>(() => ({ theme: kitThemes[name], calm }), [name, calm]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/** Tokens, spacing, radii, type scale and the derived colours of the theme in force. */
export function useTheme(): KitTheme {
  return useContext(ThemeContext).theme;
}

/**
 * true when nothing may move: OS reduce-motion is on (or not known yet), the "calm visuals" setting is on, or
 * the build is an E2E build. Components then show their static form: a text countdown instead of the pacer
 * disc, an instant swap instead of a fade (12.8 rule 2).
 */
export function useCalm(): boolean {
  return useContext(ThemeContext).calm;
}
