// The router harness works, and the two navigation facts the contracts rely on hold in expo-router 58.1.0:
// a bare '/' resolves to the shell's root index, while ROUTES.tabs.home always reaches Home.
import { Redirect, Slot, router, useLocalSearchParams, usePathname } from 'expo-router';
import { act, screen } from 'expo-router/testing-library';
import { useEffect } from 'react';
import type { ReactElement } from 'react';
import { Text } from 'react-native';

import { usePorts, useRootGate } from '../ports/react';
import { ROUTES, gateRedirect, isRouteAllowedAtGate } from '../routes';
import { renderRouteWithPorts } from './renderRouteWithPorts';

const stub = (label: string) =>
  function Stub(): ReactElement {
    return <Text testID={`stub-${label}`}>{label}</Text>;
  };

/** What the shell's app/index.tsx does: send '/' to wherever the gate says. */
function GateIndex(): ReactElement | null {
  const { gate, stage } = useRootGate();
  const target = gateRedirect(gate, stage);
  return target === null ? null : <Redirect href={target} />;
}

/**
 * What the shell's root layout does for every other route: when the gate in force does not allow the current
 * path, replace it with the gate's own route. (The real layout renders the root <Stack> instead of <Slot>.)
 */
function GateLayout(): ReactElement {
  const { gate, stage } = useRootGate();
  const pathname = usePathname();
  const target = gateRedirect(gate, stage);
  const allowed = isRouteAllowedAtGate(gate, pathname);
  useEffect(() => {
    if (!allowed && target !== null) router.replace(target);
  }, [allowed, target, pathname]);
  return <Slot />;
}

function ParamsProbe(): ReactElement {
  const params = useLocalSearchParams<{ context?: string; returnTo?: string }>();
  const pathname = usePathname();
  const { clock } = usePorts();
  return <Text testID="probe">{`${pathname}|${params.context ?? ''}|${params.returnTo ?? ''}|${clock.now()}`}</Text>;
}

describe('renderRouteWithPorts', () => {
  it('mounts a route inside a real router with fake ports, and navigation by ROUTES works', async () => {
    const app = await renderRouteWithPorts({ 'check-in': stub('check-in'), 'sos/index': stub('sos'), 'stopping-now': ParamsProbe }, { initialUrl: ROUTES.checkIn });
    expect(screen.getByTestId('stub-check-in')).toBeTruthy();
    expect(app.getPathname()).toBe('/check-in');

    await act(async () => router.push(ROUTES.sos));
    expect(app.getPathname()).toBe('/sos');
    expect(screen.getByTestId('stub-sos')).toBeTruthy();

    await act(async () => router.push(ROUTES.stoppingNow('clinician_plan', { returnTo: ROUTES.settings.goal })));
    expect(app.getPathname()).toBe('/stopping-now');
    expect(app.getSearchParams()).toEqual({ context: 'clinician_plan', returnTo: '/settings/goal' });
    expect(screen.getByTestId('probe').props.children).toBe(`/stopping-now|clinician_plan|/settings/goal|${app.ports.clock.now()}`);

    await act(async () => router.back());
    expect(app.getPathname()).toBe('/sos');
  });

  it("ROUTES.tabs.home reaches Home from a flow screen; a bare '/' lands on the shell's root index instead", async () => {
    const app = await renderRouteWithPorts(
      { index: stub('root-index'), '(tabs)/index': stub('home'), '(tabs)/journey': stub('journey'), lapse: stub('lapse') },
      { initialUrl: ROUTES.lapse() }
    );
    expect(screen.getByTestId('stub-lapse')).toBeTruthy();

    await act(async () => router.replace(ROUTES.tabs.home));
    expect(screen.getByTestId('stub-home')).toBeTruthy();
    expect(screen.queryByTestId('stub-root-index')).toBeNull();
    expect(app.getSegments()).toEqual(['(tabs)']);

    await act(async () => router.push(ROUTES.lapse()));
    await act(async () => router.replace('/'));
    expect(screen.getByTestId('stub-root-index')).toBeTruthy();
  });

  it('a shell index that redirects by gate lands on Home for an onboarded user and on Welcome for a fresh install', async () => {
    const routes = { index: GateIndex, '(tabs)/index': stub('home'), 'onboarding/welcome': stub('welcome'), lock: stub('lock') };
    const onboarded = await renderRouteWithPorts(routes, { initialUrl: '/' });
    expect(screen.getByTestId('stub-home')).toBeTruthy();
    expect(onboarded.getSegments()).toEqual(['(tabs)']);
    await onboarded.unmount();

    const fresh = await renderRouteWithPorts(routes, { initialUrl: '/', install: 'fresh' });
    expect(screen.getByTestId('stub-welcome')).toBeTruthy();
    expect(fresh.getPathname()).toBe('/onboarding/welcome');
    expect(isRouteAllowedAtGate('onboarding', fresh.getPathname())).toBe(true);
  });

  it('a gate guard in the root layout sends a locked app to /lock and back to Home on unlock', async () => {
    const routes = { _layout: GateLayout, index: GateIndex, '(tabs)/index': stub('home'), lock: stub('lock'), 'help/index': stub('help') };
    const app = await renderRouteWithPorts(routes, { initialUrl: '/' });
    expect(screen.getByTestId('stub-home')).toBeTruthy();

    await act(async () => {
      await app.ports.appLock.setPin('2468');
      app.ports.appLock.lock();
    });
    expect(screen.getByTestId('stub-lock')).toBeTruthy();
    expect(app.getPathname()).toBe('/lock');

    // Help stays reachable under the lock (6.1); nothing else does.
    await act(async () => router.push(ROUTES.help));
    expect(screen.getByTestId('stub-help')).toBeTruthy();
    await act(async () => router.replace(ROUTES.tabs.home));
    expect(app.getPathname()).toBe('/lock');

    await act(async () => {
      await app.ports.appLock.unlockWithPin('2468');
    });
    expect(screen.getByTestId('stub-home')).toBeTruthy();
    expect(app.getSegments()).toEqual(['(tabs)']);
  });
});
