// Shared helpers for the kit's own component tests: the theme provider as a `renderWithPorts` wrapper, and
// style reading. Not exported from '@/ui'.
import type { ReactElement, ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import type { ViewStyle } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { createFakePorts } from '@/contracts/ports/fakes';
import type { FakePorts, FakePortsOverrides } from '@/contracts/ports/fakes';
import type { RootGate } from '@/contracts/selectors';
import { FIXTURE_GATE } from '@/contracts/testing/fixtures';
import type { ReportTarget } from '@/contracts/uiBus';

import type { ReportMessages } from '../ai/ReportSheet';
import { ThemeProvider } from '../theme/ThemeProvider';

/** `renderWithPorts(ui, { wrapper: Themed })`. */
export function Themed({ children }: { children: ReactNode }): ReactElement {
  return <ThemeProvider>{children}</ThemeProvider>;
}
/** Motion allowed: the pacer animates and the countdown text is absent. */
export function Moving({ children }: { children: ReactNode }): ReactElement {
  return <ThemeProvider forceCalm={false}>{children}</ThemeProvider>;
}
/** Motion calmed: static forms and text countdowns. */
export function Calm({ children }: { children: ReactNode }): ReactElement {
  return <ThemeProvider forceCalm>{children}</ThemeProvider>;
}
export function Dark({ children }: { children: ReactNode }): ReactElement {
  return <ThemeProvider force="dark">{children}</ThemeProvider>;
}

/** The flattened style of a rendered host element. */
export function styleOf(element: { props: { style?: unknown } }): ViewStyle & Record<string, unknown> {
  return (StyleSheet.flatten(element.props.style as ViewStyle) ?? {}) as ViewStyle & Record<string, unknown>;
}

/** A phone with a notch and a home indicator, so "below the header" is not the same as "below the top". */
export const NOTCH = { top: 47, right: 0, bottom: 34, left: 0 };
export function ThemedOnPhone({ children }: { children: ReactNode }): ReactElement {
  return (
    <SafeAreaInsetsContext.Provider value={NOTCH}>
      <ThemeProvider>{children}</ThemeProvider>
    </SafeAreaInsetsContext.Provider>
  );
}

/** Every root gate of spec 6.1, in order. */
export const ALL_GATES: readonly RootGate[] = ['loading', 'recovery', 'blocked', 'locked', 'age_recheck', 'onboarding', 'app'];

/** Fake ports whose `useRootGate()` answers `gate`. */
export async function portsAtGate(gate: RootGate, overrides: FakePortsOverrides = {}): Promise<FakePorts> {
  if (gate === 'onboarding') return createFakePorts({ ...overrides, install: 'fresh' });
  if (gate === 'age_recheck') return createFakePorts({ ...overrides, gate: { ...FIXTURE_GATE, recheckPending: true } });
  if (gate === 'blocked') return createFakePorts({ ...overrides, gate: { ...FIXTURE_GATE, ageGate: 'blocked' } });
  const ports = createFakePorts(overrides);
  if (gate === 'locked') {
    await ports.appLock.setPin('2468');
    ports.appLock.lock();
  } else if (gate === 'recovery') ports.data.status.reset({ ...ports.data.status.get(), hydration: 'recovery' });
  else if (gate === 'loading') ports.data.status.reset({ ...ports.data.status.get(), hydration: 'pending' });
  return ports;
}

/** A Talk reply as the report sheet receives it. */
export const TALK_TARGET: ReportTarget = {
  surface: 'talk',
  replyId: 'reply-1',
  sig: 'sig-1',
  origin: 'ai',
  line: 'An AI-written reply.',
  lineId: null,
  cardIds: [],
  userText: 'What I wrote before it.',
  turnId: '00000000-0000-4000-8000-000000000201',
};
/** A Home arrival note: no message before it. */
export const NOTE_TARGET: ReportTarget = { ...TALK_TARGET, surface: 'arrival_note', replyId: 'note-1', line: 'An AI-written note.', userText: null, turnId: null };

/** What a shell passes to the overlay host for the report sheet (the kit's own copy has no key for these). */
export const REPORT_MESSAGES: ReportMessages = {
  sent: 'Thanks. Your report was sent.',
  notSent: 'Not sent. You can write to the address on our website instead.',
};
