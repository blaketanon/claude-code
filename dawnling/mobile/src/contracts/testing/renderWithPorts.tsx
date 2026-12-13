// Component-test helper: renders `ui` inside a PortsProvider backed by fakes.
// React Native Testing Library 14 is async, so `await` it:
//
//   const { ports } = await renderWithPorts(<CheckInScreen />, { journey: RED_TIER_QUIET_WINDOW });
//   await userEvent.press(screen.getByTestId(TEST_IDS.checkIn.dayAf));
//   expect(ports.commands.callsOf('checkIn')).toHaveLength(1);
//
// Only for files in the `ui` Jest project (name the file *.ui.test.tsx when it lives under src/contracts,
// src/domain or src/content).
import { render } from '@testing-library/react-native';
import type { ReactElement, ReactNode } from 'react';

import { createFakePorts } from '../ports/fakes';
import type { FakePorts, FakePortsOverrides } from '../ports/fakes';
import { PortsProvider } from '../ports/react/context';
import { FakeSlots } from '../ports/react/fakeSlots';
import type { UiSlots } from '../ports/react/slots';

export interface RenderWithPortsOptions extends FakePortsOverrides {
  /** Use these ports instead of building new fakes (to render twice over the same state). */
  with?: FakePorts;
  /** Replace the fake pet renderer components. */
  slots?: UiSlots;
  /** Wraps the tree INSIDE the PortsProvider (for example the ui-kit theme provider). */
  wrapper?: (props: { children: ReactNode }) => ReactElement;
}

export type RenderWithPortsResult = Awaited<ReturnType<typeof render>> & { ports: FakePorts };

export async function renderWithPorts(ui: ReactElement, options: RenderWithPortsOptions = {}): Promise<RenderWithPortsResult> {
  const { with: existing, slots, wrapper: Wrapper, ...overrides } = options;
  const ports = existing ?? createFakePorts(overrides);
  const tree = (
    <PortsProvider ports={ports} slots={slots ?? FakeSlots}>
      {Wrapper ? <Wrapper>{ui}</Wrapper> : ui}
    </PortsProvider>
  );
  const result = await render(tree);
  return Object.assign(result, { ports });
}
