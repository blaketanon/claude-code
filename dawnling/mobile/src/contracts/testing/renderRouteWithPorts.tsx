// Component-test helper for anything that NAVIGATES: renders a small route tree inside a real expo-router
// root and a PortsProvider backed by fakes, so `router.push(ROUTES.x)`, `<Redirect>`, `useLocalSearchParams()`
// and `usePathname()` behave as they do in the app. (`renderWithPorts` mounts no router: `router.push` there
// throws "Attempted to navigate from a component rendered outside the Expo Router root".)
//
//   const app = await renderRouteWithPorts(
//     { 'check-in': CheckInScreen, 'sos/index': () => <Text testID="sos-stub">sos</Text> },
//     { initialUrl: ROUTES.checkIn, journey: RED_TIER_QUIET_WINDOW }
//   );
//   await user.press(screen.getByTestId(TEST_IDS.home.sos));
//   expect(app.getPathname()).toBe('/sos');                    // also getSegments(), getSearchParams()
//   expect(app.ports.commands.callsOf('checkIn')).toHaveLength(0);
//
// Keys of the route map are file paths under mobile/src/app/ without the extension, exactly as in ROUTE_TABLE
// ('(tabs)/index', 'kit/plans/[id]', 'onboarding/safety/[step]'); other features' screens are one-line stubs.
// Without a '_layout' entry the root is a plain <Slot />-like stack, which is enough for push / replace / back.
//
// Things to know (verified with expo-router 58.1.0 and React Native Testing Library 14.1.1):
//   - `renderRouter` switches Jest to FAKE TIMERS: drive time with `jest.advanceTimersByTime`, and create
//     `userEvent.setup({ advanceTimers: jest.advanceTimersByTime })`;
//   - import `screen`, `act`, `waitFor` from 'expo-router/testing-library' (it re-exports the test library);
//     the router getters `getPathname()`, `getSegments()`, `getSearchParams()` are on the RETURNED object;
//   - a group index is addressed as '/(tabs)'; '/(tabs)/index' is an unmatched route;
//   - a `(tabs)/_layout` that renders <Tabs> must declare each screen (<Tabs.Screen name="index" />), or the
//     navigator draws nothing;
//   - only for files in the `ui` Jest project (name the file *.ui.test.tsx when it lives under src/contracts,
//     src/domain or src/content).
import { renderRouter } from 'expo-router/testing-library';
import type { ComponentType, ReactElement, ReactNode } from 'react';

import { createFakePorts } from '../ports/fakes';
import type { FakePorts } from '../ports/fakes';
import { PortsProvider } from '../ports/react/context';
import { FakeSlots } from '../ports/react/fakeSlots';
import type { RenderWithPortsOptions } from './renderWithPorts';

/** Route file path under app/ (no extension) -> the screen or layout component exported by that file. */
export type RouteMap = Record<string, ComponentType>;

export interface RenderRouteOptions extends RenderWithPortsOptions {
  /** Where the app opens. A ROUTES value or builder result. Default '/'. */
  initialUrl?: string;
}

export type RenderRouteResult = Awaited<ReturnType<typeof renderRouter>> & { ports: FakePorts };

export async function renderRouteWithPorts(routes: RouteMap, options: RenderRouteOptions = {}): Promise<RenderRouteResult> {
  const { with: existing, slots, wrapper: Inner, initialUrl, ...overrides } = options;
  const ports = existing ?? createFakePorts(overrides);
  const wrapper = ({ children }: { children: ReactNode }): ReactElement => (
    <PortsProvider ports={ports} slots={slots ?? FakeSlots}>
      {Inner ? <Inner>{children}</Inner> : children}
    </PortsProvider>
  );
  const context = Object.fromEntries(Object.entries(routes).map(([file, component]) => [file, { default: component }]));
  const result = await renderRouter(context, { initialUrl: initialUrl ?? '/', wrapper });
  return Object.assign(result, { ports });
}
