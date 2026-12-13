// Spec 6.1 HelpSheet and 10.11: the first view (call the emergency number, the seven emergency signs, the
// crisis line, the alcohol helpline, the support person or [Add a person]) works with no network and at
// every root gate; rows beyond it are gated by HELP_ROW_GATES; helpline words come from the registry entry.
import { router } from 'expo-router';
import { act as routerAct, screen as routerScreen } from 'expo-router/testing-library';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { Text, View } from 'react-native';
import type { ReactElement } from 'react';

import { ROUTES } from '@/contracts/routes';
import { HELP_ROW_GATES, isAvailableAtGate } from '@/contracts/safetyCards';
import { TEST_IDS } from '@/contracts/testIds';
import { FIXTURE_SUPPORTER } from '@/contracts/testing/fixtures';
import { renderRouteWithPorts } from '@/contracts/testing/renderRouteWithPorts';
import { renderWithPorts } from '@/contracts/testing/renderWithPorts';

import { ScreenFrame } from '../frame/ScreenFrame';
import { HelpContent } from '../help/HelpContent';
import { OverlayHost } from '../overlay/OverlayHost';
import { helplineRowText } from '../safety/SafetyCard';
import { ALL_GATES, Themed, portsAtGate, styleOf } from './testkit';

function App(): ReactElement {
  return (
    <View style={{ flex: 1 }}>
      <ScreenFrame name="under">
        <Text>body</Text>
      </ScreenFrame>
      <OverlayHost />
    </View>
  );
}
const stub = (label: string) =>
  function Stub(): ReactElement {
    return <Text testID={`stub-${label}`}>{label}</Text>;
  };

const helpIds = (): string[] =>
  screen
    .getAllByTestId(/^(help-|helpline-row-)/)
    .map((element) => element.props.testID as string)
    .filter((id) => id !== TEST_IDS.helpButton);

describe('HelpSheet first view (6.1)', () => {
  it('opens from the header button and shows, in order: emergency call, the emergency signs, crisis line, alcohol helpline, [Add a person]', async () => {
    await renderWithPorts(<App />, { wrapper: Themed });
    await fireEvent.press(screen.getByTestId(TEST_IDS.helpButton));

    const sheet = screen.getByTestId(TEST_IDS.help.sheet);
    expect(within(sheet).getByRole('header', { name: 'Get help now' })).toBeTruthy();
    expect(helpIds()).toEqual([
      TEST_IDS.help.callEmergency,
      TEST_IDS.help.emergencySigns,
      TEST_IDS.safety.helplineRow('crisis_line'),
      TEST_IDS.help.crisisLine,
      TEST_IDS.safety.helplineRow('alcohol_helpline'),
      TEST_IDS.help.alcoholHelpline,
      TEST_IDS.help.addPerson,
      TEST_IDS.help.anywhereLine,
      TEST_IDS.help.regionSwitcher,
      TEST_IDS.help.bodyCheck,
      TEST_IDS.help.retakeSafetyCheck,
      TEST_IDS.help.reportProblem,
    ]);
    // The emergency button carries the number; a helpline button carries the line's name, and the row above
    // it shows the number that button dials.
    expect(screen.getByTestId(TEST_IDS.help.callEmergency)).toHaveTextContent('Call 555-0110');
    expect(screen.getByTestId(TEST_IDS.help.crisisLine)).toHaveTextContent('Call Test crisis line (GB)');
    expect(screen.getByTestId(TEST_IDS.safety.helplineRow('crisis_line'))).toHaveTextContent(/Call 555-0111/);
    expect(screen.getByTestId(TEST_IDS.help.alcoholHelpline)).toHaveTextContent('Call Test alcohol helpline (GB)');
    expect(screen.getByTestId(TEST_IDS.safety.helplineRow('alcohol_helpline'))).toHaveTextContent(/Call 555-0112/);
    expect(screen.getByTestId(TEST_IDS.help.addPerson)).toHaveTextContent('Add a person');
    expect(screen.getByTestId(TEST_IDS.help.anywhereLine)).toHaveTextContent('Anywhere: dial your local emergency number.');
    expect(within(sheet).getByText("No person is reading this, and this app can't send help.")).toBeTruthy();
    // The cards' own test id is not reused here: a card may be on screen under the sheet.
    expect(within(sheet).queryByTestId(TEST_IDS.safety.lastLine)).toBeNull();
  });

  it('draws the emergency signs from the bundled help.signs template, with its placeholders resolved', async () => {
    await renderWithPorts(<HelpContent />, { wrapper: Themed });
    const signs = screen.getByTestId(TEST_IDS.help.emergencySigns);
    expect(within(signs).getByRole('header', { name: '[help.signs]' })).toBeTruthy();
    expect(within(signs).getByText('[help.signs line 1] 555-0110')).toBeTruthy();
    expect(within(signs).getByText('[help.signs line 2]')).toBeTruthy();
  });

  it('only the emergency call button is red', async () => {
    await renderWithPorts(<HelpContent />, { wrapper: Themed });
    expect(styleOf(screen.getByTestId(TEST_IDS.help.callEmergency)).backgroundColor).toBe('#B3261E');
    for (const id of [TEST_IDS.help.crisisLine, TEST_IDS.help.alcoholHelpline, TEST_IDS.help.addPerson]) {
      expect(JSON.stringify(styleOf(screen.getByTestId(id)))).not.toContain('#B3261E');
    }
  });

  it('hands calls to the dialler and sends nothing anywhere itself: it works with no network', async () => {
    const { ports } = await renderWithPorts(<HelpContent />, { wrapper: Themed });
    await fireEvent.press(screen.getByTestId(TEST_IDS.help.callEmergency));
    await fireEvent.press(screen.getByTestId(TEST_IDS.help.crisisLine));
    await fireEvent.press(screen.getByTestId(TEST_IDS.help.alcoholHelpline));
    expect(ports.dialer.links()).toEqual(['tel:5550110', 'tel:5550111', 'tel:5550112']);
    expect(ports.remote.refreshCount()).toBe(0);
    expect(ports.companion.calls).toHaveLength(0);
    expect(ports.reports.sent).toHaveLength(0);
    expect(ports.commands.calls).toHaveLength(0);
  });

  it('shows [Call {support person}] and a text button instead of [Add a person] once there is one', async () => {
    const { ports } = await renderWithPorts(<HelpContent />, { wrapper: Themed, content: { supporters: [FIXTURE_SUPPORTER] } });
    expect(screen.queryByTestId(TEST_IDS.help.addPerson)).toBeNull();
    const call = screen.getByTestId(TEST_IDS.help.supportPerson);
    expect(call).toHaveTextContent('Call my sister');
    await fireEvent.press(call);
    await fireEvent.press(screen.getByText('Text my sister'));
    expect(ports.dialer.opened).toEqual([
      { kind: 'call', number: '555-0142' },
      { kind: 'text', number: '555-0142', body: null },
    ]);
  });

  it('adds a person appearing while the sheet is open (the kit follows the safety kit)', async () => {
    const { ports } = await renderWithPorts(<HelpContent />, { wrapper: Themed });
    expect(screen.getByTestId(TEST_IDS.help.addPerson)).toBeTruthy();
    await act(async () => {
      await ports.stores.content.update((content) => ({ ...content, supporters: [FIXTURE_SUPPORTER] }));
    });
    expect(screen.getByTestId(TEST_IDS.help.supportPerson)).toHaveTextContent('Call my sister');
  });
});

describe('helpline rows come from the registry entry, never from copy (10.11)', () => {
  it('GB: free and always open for the crisis line; charges and hours for the alcohol helpline', async () => {
    await renderWithPorts(<HelpContent />, { wrapper: Themed });
    expect(screen.getByTestId(TEST_IDS.safety.helplineRow('crisis_line'))).toHaveTextContent('Test crisis line (GB): Call 555-0111 · Free · Open any time');
    expect(screen.getByTestId(TEST_IDS.safety.helplineRow('alcohol_helpline'))).toHaveTextContent(
      'Test alcohol helpline (GB): Call 555-0112 · Charges may apply · Weekdays 9am-8pm, weekends 11am-4pm'
    );
  });

  it('uses a sub-region entry when the declared sub-region matches', async () => {
    await renderWithPorts(<HelpContent />, { wrapper: Themed, settings: { country: 'GB', subRegion: 'GB-SCT' } });
    expect(screen.getByTestId(TEST_IDS.safety.helplineRow('alcohol_helpline'))).toHaveTextContent(
      'Test alcohol helpline (Scotland): Call 555-0113 · Free · Every day 8am-11pm'
    );
  });

  it('claims nothing about cost when the entry is unverified, and shows the text route beside the call', async () => {
    const { ports } = await renderWithPorts(<HelpContent />, { wrapper: Themed, settings: { country: 'AU', subRegion: null } });
    // AU crisis line in the test registry: free is null, always open, a different number for texts.
    expect(screen.getByTestId(TEST_IDS.safety.helplineRow('crisis_line'))).toHaveTextContent(
      'Test crisis line (AU): Call 555-0131 / Text 555-0132 · Open any time'
    );
    // The text button names the line, as the call button does, and opens the composer for the entry's text number.
    await fireEvent.press(screen.getByText('Text Test crisis line (AU)'));
    expect(ports.dialer.opened).toEqual([{ kind: 'text', number: '555-0132', body: null }]);
  });

  it('lists a text-relay route with the other routes when the entry has one, and nothing about relay when it has none', async () => {
    const { ports } = await renderWithPorts(<HelpContent />, { wrapper: Themed });
    expect(screen.getByTestId(TEST_IDS.safety.helplineRow('crisis_line'))).not.toHaveTextContent(/relay/);

    const registry = ports.safety.registry();
    await act(async () =>
      ports.safety.setRegistry({
        ...registry,
        regions: { ...registry.regions, GB: registry.regions.GB.map((entry) => (entry.id === 'gb-crisis' ? { ...entry, textRelay: '555-0191' } : entry)) },
      })
    );
    expect(screen.getByTestId(TEST_IDS.safety.helplineRow('crisis_line'))).toHaveTextContent(
      'Test crisis line (GB): Call 555-0111 / [text relay] 555-0191 · Free · Open any time'
    );
    // The label is the kit's copy with its {number} slot filled; no slot is left on screen.
    expect(helplineRowText({ ...registry.regions.GB[1], call: null, textRelay: '555-0191' }, ports.copy)).toBe(
      'Test crisis line (GB): [text relay] 555-0191 · Free · Open any time'
    );
    expect(screen.queryByText(/[{}]/)).toBeNull();
    expect(screen.getByTestId(TEST_IDS.safety.helplineRow('alcohol_helpline'))).not.toHaveTextContent(/relay/);
  });
});

describe('placeholder fallbacks on the Help sheet (10.11)', () => {
  it('ZZ: words instead of an emergency call button, [Find a helpline] and [Find a service] instead of dead buttons', async () => {
    const { ports } = await renderWithPorts(<HelpContent />, { wrapper: Themed, settings: { country: 'ZZ', subRegion: null } });
    const emergency = screen.getByTestId(TEST_IDS.help.callEmergency);
    expect(emergency).toHaveTextContent('Dial your local emergency number');
    expect(emergency.props.accessibilityRole).toBeUndefined();
    expect(screen.queryByTestId(TEST_IDS.help.crisisLine)).toBeNull();
    expect(screen.queryByTestId(TEST_IDS.help.alcoholHelpline)).toBeNull();
    expect(screen.queryByTestId(/^helpline-row-/)).toBeNull();
    expect(screen.getByTestId(TEST_IDS.help.anywhereLine)).toBeTruthy();

    await fireEvent.press(screen.getByTestId(TEST_IDS.help.findHelpline));
    await fireEvent.press(screen.getByTestId(TEST_IDS.help.findService));
    expect(ports.dialer.opened.map((opened) => opened.kind)).toEqual(['url', 'url']);
    // The emergency signs still read sensibly: the placeholder became the fallback words.
    expect(screen.getByText('[help.signs line 1] your local emergency number')).toBeTruthy();
  });

  it('offline, a link-out that cannot open is answered with "Dial your local emergency number"', async () => {
    const { ports } = await renderWithPorts(<HelpContent />, { wrapper: Themed, settings: { country: 'ZZ', subRegion: null } });
    ports.dialer.setCanOpen(false);
    expect(screen.getAllByText('Dial your local emergency number')).toHaveLength(1);
    await fireEvent.press(screen.getByTestId(TEST_IDS.help.findHelpline));
    expect(screen.getAllByText('Dial your local emergency number')).toHaveLength(2);
  });

  it('CA without a provincial entry: [Find a service] for the alcohol helpline, the crisis line as usual', async () => {
    await renderWithPorts(<HelpContent />, { wrapper: Themed, settings: { country: 'CA', subRegion: null } });
    expect(screen.getByTestId(TEST_IDS.help.crisisLine)).toHaveTextContent('Call Test crisis line (CA)');
    expect(screen.queryByTestId(TEST_IDS.help.alcoholHelpline)).toBeNull();
    expect(screen.getByTestId(TEST_IDS.help.findService)).toHaveTextContent('Find a service');
  });
});

describe('Help rows are gated by HELP_ROW_GATES (6.1 root gates)', () => {
  it.each(ALL_GATES)('%s gate: emergency help is always there; the other rows follow the gate', async (gate) => {
    const ports = await portsAtGate(gate);
    await renderWithPorts(<HelpContent />, { with: ports, wrapper: Themed });

    // Always: the emergency number, the signs, the anywhere line and the region switcher.
    expect(screen.getByTestId(TEST_IDS.help.callEmergency)).toBeEnabled();
    expect(screen.getByTestId(TEST_IDS.help.emergencySigns)).toBeTruthy();
    expect(screen.getByTestId(TEST_IDS.help.crisisLine)).toBeEnabled();
    expect(screen.getByTestId(TEST_IDS.help.anywhereLine)).toBeTruthy();
    expect(isAvailableAtGate(HELP_ROW_GATES.regionSwitcher, gate)).toBe(true);
    expect(screen.getByTestId(TEST_IDS.help.regionSwitcher)).toBeTruthy();

    const shown = (id: string): boolean => screen.queryByTestId(id) !== null;
    expect(shown(TEST_IDS.help.bodyCheck)).toBe(isAvailableAtGate(HELP_ROW_GATES.bodyCheck, gate));
    expect(shown(TEST_IDS.help.reportProblem)).toBe(isAvailableAtGate(HELP_ROW_GATES.reportProblem, gate));
    expect(shown(TEST_IDS.help.retakeSafetyCheck)).toBe(isAvailableAtGate(HELP_ROW_GATES.retakeSafetyCheck, gate));
    expect(shown(TEST_IDS.help.addPerson)).toBe(gate === 'app' || gate === 'onboarding');
  });

  it('R-AGE-3: on the age re-check gate nothing on the Help sheet can log, type or send', async () => {
    const ports = await portsAtGate('age_recheck');
    await renderWithPorts(<HelpContent />, { with: ports, wrapper: Themed });
    for (const id of [TEST_IDS.help.bodyCheck, TEST_IDS.help.reportProblem, TEST_IDS.help.retakeSafetyCheck, TEST_IDS.help.addPerson]) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
    // What is left only dials, links out or switches the displayed region.
    const buttons = screen.getAllByRole('button').map((button) => button.props.testID as string | undefined);
    expect(buttons).toEqual([TEST_IDS.help.callEmergency, TEST_IDS.help.crisisLine, TEST_IDS.help.alcoholHelpline, TEST_IDS.help.regionSwitcher]);
    for (const id of buttons) if (id && id !== TEST_IDS.help.regionSwitcher) await fireEvent.press(screen.getByTestId(id));
    expect(ports.commands.calls).toHaveLength(0);
    expect(ports.journey.drafts).toHaveLength(0);
    expect(ports.reports.sent).toHaveLength(0);
  });
});

describe('Help sheet navigation', () => {
  const routes = {
    index: App,
    'body-check': stub('body-check'),
    'kit/people': stub('people'),
    'settings/safety-check': stub('safety-check'),
    'settings/about': stub('about'),
  };

  it('R-BC-3: the body check is always reachable from the Help sheet, with context help', async () => {
    const app = await renderRouteWithPorts(routes, { initialUrl: '/', wrapper: Themed });
    await routerAct(async () => app.ports.ui.openHelp());
    await fireEvent.press(routerScreen.getByTestId(TEST_IDS.help.bodyCheck));
    expect(app.getPathname()).toBe('/body-check');
    expect(app.getSearchParams()).toEqual({ context: 'help' });
    expect(ROUTES.bodyCheck('help')).toBe('/body-check?context=help');
    // The sheet closed before navigating, so it is not left on top of the new screen.
    expect(routerScreen.queryByTestId(TEST_IDS.help.sheet)).toBeNull();
    expect(routerScreen.getByTestId('stub-body-check')).toBeTruthy();
  });

  it('R-BC-3: also during onboarding', async () => {
    const app = await renderRouteWithPorts(routes, { initialUrl: '/', wrapper: Themed, install: 'fresh' });
    await routerAct(async () => app.ports.ui.openHelp());
    await fireEvent.press(routerScreen.getByTestId(TEST_IDS.help.bodyCheck));
    expect(app.getPathname()).toBe('/body-check');
  });

  it.each([
    [TEST_IDS.help.addPerson, '/kit/people', {}],
    [TEST_IDS.help.retakeSafetyCheck, '/settings/safety-check', {}],
    [TEST_IDS.help.reportProblem, '/settings/about', { report: '1' }],
  ])('%s leads to %s and closes the sheet', async (testId, pathname, params) => {
    const app = await renderRouteWithPorts(routes, { initialUrl: '/', wrapper: Themed });
    await routerAct(async () => app.ports.ui.openHelp());
    await fireEvent.press(routerScreen.getByTestId(testId));
    expect(app.getPathname()).toBe(pathname);
    expect(app.getSearchParams()).toEqual(params);
    expect(routerScreen.queryByTestId(TEST_IDS.help.sheet)).toBeNull();
    await routerAct(async () => router.back());
    expect(app.getPathname()).toBe('/');
  });
});

describe('region switcher and travellers (10.11)', () => {
  it('lists every bundled region, switches the numbers shown, and never changes the declared region', async () => {
    const { ports } = await renderWithPorts(<HelpContent />, { wrapper: Themed });
    await fireEvent.press(screen.getByTestId(TEST_IDS.help.regionSwitcher));
    for (const code of ['US', 'GB', 'CA', 'AU', 'ZZ']) expect(screen.getByTestId(TEST_IDS.help.region(code))).toBeTruthy();
    expect(screen.getByTestId(TEST_IDS.help.region('GB'))).toBeChecked();
    expect(screen.getByTestId(TEST_IDS.help.anywhereLine)).toBeTruthy();

    await fireEvent.press(screen.getByTestId(TEST_IDS.help.region('US')));
    expect(screen.getByTestId(TEST_IDS.help.callEmergency)).toHaveTextContent('Call 555-0100');
    expect(screen.getByTestId(TEST_IDS.help.crisisLine)).toHaveTextContent('Call Test crisis line (US)');
    expect(screen.getByTestId(TEST_IDS.safety.helplineRow('crisis_line'))).toHaveTextContent(/Test crisis line \(US\): Call 555-0101 \/ Text 555-0101/);
    expect(screen.getByText('[help.signs line 1] 555-0100')).toBeTruthy();
    expect(screen.getByTestId(TEST_IDS.help.regionSwitcher)).toHaveTextContent(/United States/);

    expect(ports.stores.settings.get().country).toBe('GB');
    expect(ports.ageGate.calls).toHaveLength(0);
    expect(ports.safety.region().country).toBe('GB');
  });

  it("the switched region's words come from SafetyKit.renderLine(text, slots, { region }): every wire slot is filled, not only the registry ones", async () => {
    const { ports } = await renderWithPorts(<HelpContent />, { wrapper: Themed, settings: { country: 'GB', subRegion: null, nickname: 'Sam' } });
    const original = ports.safety.template;
    ports.safety.template = (id) => {
      const template = original(id);
      return template !== null && id === 'help.signs'
        ? { ...template, title: 'Signs to act on, {name}', body: ['Call {emergency} now.', 'Or contact {urgent advice} today, {{name}}.'] }
        : template;
    };
    const rendered = jest.spyOn(ports.safety, 'renderLine');
    await act(async () => ports.safety.setRegistry(ports.safety.registry()));
    // Declared region: the kit's renderer speaks for GB, with no region named.
    expect(screen.getByRole('header', { name: 'Signs to act on, Sam' })).toBeTruthy();
    expect(screen.getByText('Call 555-0110 now.')).toBeTruthy();
    expect(screen.getByText('Or contact Test urgent advice (GB) today, Sam.')).toBeTruthy();
    expect(rendered.mock.calls.every((call) => call[2] === undefined)).toBe(true);

    rendered.mockClear();
    await fireEvent.press(screen.getByTestId(TEST_IDS.help.regionSwitcher));
    await fireEvent.press(screen.getByTestId(TEST_IDS.help.region('US')));
    // Switched: the same renderer, told the region. US has no urgent-advice entry, so the 10.11 fallback words stand in.
    expect(screen.getByRole('header', { name: 'Signs to act on, Sam' })).toBeTruthy();
    expect(screen.getByText('Call 555-0100 now.')).toBeTruthy();
    expect(screen.getByText('Or contact your doctor or local urgent care today, Sam.')).toBeTruthy();
    expect(screen.queryByText(/[{}]/)).toBeNull();
    expect(rendered).toHaveBeenCalledWith('Call {emergency} now.', {}, { region: { country: 'US', subRegion: null } });
    expect(rendered.mock.calls.every((call) => call[2]?.region?.country === 'US')).toBe(true);
  });

  it("opens straight on the country list when asked ({ kind: 'help', view: 'regions' })", async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: Themed });
    await act(async () => ports.ui.openHelp('regions'));
    expect(screen.getByTestId(TEST_IDS.help.region('AU'))).toBeTruthy();
    await fireEvent.press(screen.getByText('Back'));
    expect(screen.getByTestId(TEST_IDS.help.callEmergency)).toBeTruthy();
  });

  it('offers "Show numbers for {country}?" when the device is in another supported country, and not otherwise', async () => {
    const ports = await portsAtGate('app');
    ports.locale.setRegion('US');
    await renderWithPorts(<HelpContent />, { with: ports, wrapper: Themed });
    const banner = screen.getByTestId(TEST_IDS.help.travelBanner);
    expect(within(banner).getByText('Show numbers for United States?')).toBeTruthy();
    // Two answers in words, each with its own contract id and its own label (not the generic OK / Close).
    const accept = within(banner).getByTestId(TEST_IDS.help.travelBannerAccept);
    const dismiss = within(banner).getByTestId(TEST_IDS.help.travelBannerDismiss);
    expect(accept).toHaveTextContent(ports.copy.help.travelBannerAccept);
    expect(dismiss).toHaveTextContent(ports.copy.help.travelBannerDismiss);
    expect(within(banner).getAllByRole('button').map((button) => button.props.testID)).toEqual([TEST_IDS.help.travelBannerAccept, TEST_IDS.help.travelBannerDismiss]);
    for (const button of [accept, dismiss]) expect(styleOf(button).minHeight).toBeGreaterThanOrEqual(48);
    expect(within(banner).queryByText(ports.copy.common.ok)).toBeNull();
    expect(within(banner).queryByLabelText(ports.copy.common.close)).toBeNull();

    await fireEvent.press(accept);
    expect(screen.getByTestId(TEST_IDS.help.callEmergency)).toHaveTextContent('Call 555-0100');
    expect(screen.queryByTestId(TEST_IDS.help.travelBanner)).toBeNull();
    // Display only: the declared region is untouched (10.11 travellers).
    expect(ports.stores.settings.get().country).toBe('GB');
    expect(ports.ageGate.calls).toHaveLength(0);
  });

  it('the banner\'s other answer keeps the declared region\'s numbers and puts the banner away', async () => {
    const ports = await portsAtGate('app');
    ports.locale.setRegion('US');
    await renderWithPorts(<HelpContent />, { with: ports, wrapper: Themed });
    await fireEvent.press(screen.getByTestId(TEST_IDS.help.travelBannerDismiss));
    expect(screen.queryByTestId(TEST_IDS.help.travelBanner)).toBeNull();
    expect(screen.getByTestId(TEST_IDS.help.callEmergency)).toHaveTextContent('Call 555-0110');
    expect(screen.getByTestId(TEST_IDS.help.regionSwitcher)).toHaveTextContent(/United Kingdom/);
    expect(ports.stores.settings.get().country).toBe('GB');
  });

  it.each([['GB'], ['FR'], [null]])('shows no travel banner when the device region is %s', async (regionCode) => {
    const ports = await portsAtGate('app');
    ports.locale.setRegion(regionCode);
    await renderWithPorts(<HelpContent />, { with: ports, wrapper: Themed });
    expect(screen.queryByTestId(TEST_IDS.help.travelBanner)).toBeNull();
  });
});
