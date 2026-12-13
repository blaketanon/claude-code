// The reach-a-person sheet (spec 9.4 `offer_reach_out`, 11.3 "Reach a person", 10.11): four resolved buttons,
// an editable draft for the text, nothing sent by the app, and "Did you reach someone?" with both answers
// thanked equally.
import { screen as routerScreen } from 'expo-router/testing-library';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { Text, View } from 'react-native';
import type { ReactElement } from 'react';

import { TEST_IDS } from '@/contracts/testIds';
import { FIXTURE_SUPPORTER } from '@/contracts/testing/fixtures';
import { renderRouteWithPorts } from '@/contracts/testing/renderRouteWithPorts';
import { renderWithPorts } from '@/contracts/testing/renderWithPorts';

import { ScreenFrame } from '../frame/ScreenFrame';
import { OverlayHost } from '../overlay/OverlayHost';
import { Themed, portsAtGate } from './testkit';

function App(): ReactElement {
  return (
    <View style={{ flex: 1 }}>
      <ScreenFrame name="talk">
        <Text>body</Text>
      </ScreenFrame>
      <OverlayHost />
    </View>
  );
}
const actionIds = (): string[] => screen.queryAllByTestId(/^card-action-/).map((element) => element.props.testID as string);

describe('ReachPersonSheet', () => {
  it('with a support person: call, text, the alcohol helpline and the crisis line, each one tap', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: Themed, content: { supporters: [FIXTURE_SUPPORTER] } });
    await act(async () => ports.ui.openReachPerson());
    const sheet = screen.getByTestId(TEST_IDS.sheet('reach_person'));
    expect(within(sheet).getByRole('header', { name: 'Reach a person' })).toBeTruthy();
    expect(actionIds()).toEqual([
      'card-action-call-support-person', 'card-action-text-support-person', 'card-action-call-alcohol-helpline', 'card-action-call-crisis-line',
    ]);
    expect(screen.queryByText('Did you reach someone?')).toBeNull();
    // A helpline button names the line; its registry row (number, cost, hours) stands above it.
    expect(within(sheet).getByTestId(TEST_IDS.safety.helplineRow('alcohol_helpline'))).toHaveTextContent(
      'Test alcohol helpline (GB): Call 555-0112 · Charges may apply · Weekdays 9am-8pm, weekends 11am-4pm'
    );
    expect(within(sheet).getByTestId(TEST_IDS.safety.helplineRow('crisis_line'))).toHaveTextContent('Test crisis line (GB): Call 555-0111 · Free · Open any time');
    expect(screen.getByTestId('card-action-call-support-person')).toHaveTextContent('Call my sister');
    expect(screen.getByTestId('card-action-text-support-person')).toHaveTextContent('Text my sister');
    expect(screen.getByTestId('card-action-call-alcohol-helpline')).toHaveTextContent('Call Test alcohol helpline (GB)');
    expect(screen.getByTestId('card-action-call-crisis-line')).toHaveTextContent('Call Test crisis line (GB)');
    // Each row is drawn before the button it belongs to.
    const order = within(sheet).getAllByTestId(/^(helpline-row-|card-action-call-(alcohol|crisis))/).map((element) => element.props.testID as string);
    expect(order).toEqual(['helpline-row-alcohol-helpline', 'card-action-call-alcohol-helpline', 'helpline-row-crisis-line', 'card-action-call-crisis-line']);
    await fireEvent.press(screen.getByTestId('card-action-call-alcohol-helpline'));
    expect(ports.dialer.links()).toEqual(['tel:5550112']);
  });

  it('the text button opens the composer with the editable draft; the app sends nothing itself', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: Themed, content: { supporters: [FIXTURE_SUPPORTER] } });
    await act(async () => ports.ui.openReachPerson());
    await fireEvent.press(screen.getByTestId('card-action-text-support-person'));
    expect(ports.dialer.opened).toEqual([{ kind: 'text', number: '555-0142', body: 'Hey — having a rough moment. Got a few minutes to talk?' }]);
    expect(ports.companion.calls).toHaveLength(0);
    expect(ports.reports.sent).toHaveLength(0);
  });

  it('with no support person the first two become one [Add a person], which opens the People screen', async () => {
    const stub = (): ReactElement => <Text testID="stub-people">people</Text>;
    const app = await renderRouteWithPorts({ index: App, 'kit/people': stub }, { initialUrl: '/', wrapper: Themed });
    await act(async () => app.ports.ui.openReachPerson());
    expect(routerScreen.getAllByTestId(/^card-action-/).map((element) => element.props.testID)).toEqual([
      'card-action-add-person', 'card-action-call-alcohol-helpline', 'card-action-call-crisis-line',
    ]);
    await fireEvent.press(routerScreen.getByTestId('card-action-add-person'));
    expect(app.getPathname()).toBe('/kit/people');
    expect(routerScreen.queryByTestId(TEST_IDS.sheet('reach_person'))).toBeNull();
  });

  it('a missing helpline kind becomes [Find a service] / [Find a helpline] (ZZ)', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: Themed, settings: { country: 'ZZ', subRegion: null }, content: { supporters: [FIXTURE_SUPPORTER] } });
    await act(async () => ports.ui.openReachPerson());
    expect(actionIds()).toEqual(['card-action-call-support-person', 'card-action-text-support-person', 'card-action-find-service', 'card-action-find-helpline']);
  });

  it('after a call it asks "Did you reach someone?"; Yes is thanked and is the day\'s reached-out action', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: Themed, content: { supporters: [FIXTURE_SUPPORTER] } });
    await act(async () => ports.ui.openReachPerson());
    await fireEvent.press(screen.getByTestId('card-action-call-support-person'));
    expect(ports.dialer.links()).toEqual(['tel:5550142']);
    expect(screen.getByText('Did you reach someone?')).toBeTruthy();
    // The sheet's answers carry the sheet's own ids: it can be open over the SOS tool screen, which owns
    // `sos-reached-yes` / `sos-reached-not-this-time`, and one id must never name two buttons on a page.
    expect(screen.getByTestId(TEST_IDS.reachPerson.yes)).toHaveTextContent('Yes');
    expect(screen.getByTestId(TEST_IDS.reachPerson.notThisTime)).toHaveTextContent('Not this time');
    expect([TEST_IDS.reachPerson.yes, TEST_IDS.reachPerson.notThisTime]).toEqual(['reach-person-yes', 'reach-person-not-this-time']);
    expect(screen.queryByTestId(TEST_IDS.sos.reachedYes)).toBeNull();
    expect(screen.queryByTestId(TEST_IDS.sos.reachedNo)).toBeNull();

    await fireEvent.press(screen.getByTestId(TEST_IDS.reachPerson.yes));
    expect(screen.getByText('Thanks for telling me.')).toBeTruthy();
    expect(ports.commands.callsOf('recordRecoveryAction')).toEqual([[{ action: 'reached_out', refId: null }]]);
    await fireEvent.press(screen.getByText('OK'));
    expect(screen.queryByTestId(TEST_IDS.sheet('reach_person'))).toBeNull();
  });

  it('"Not this time" gets exactly the same thanks and records nothing', async () => {
    const { ports } = await renderWithPorts(<App />, { wrapper: Themed, content: { supporters: [FIXTURE_SUPPORTER] } });
    await act(async () => ports.ui.openReachPerson());
    await fireEvent.press(screen.getByTestId('card-action-call-crisis-line'));
    await fireEvent.press(screen.getByTestId(TEST_IDS.reachPerson.notThisTime));
    expect(screen.getByText('Thanks for telling me.')).toBeTruthy();
    expect(ports.commands.calls).toHaveLength(0);
  });

  it('R-AGE-3: logs nothing where the gate forbids it, and still thanks', async () => {
    const ports = await portsAtGate('age_recheck', { content: { supporters: [FIXTURE_SUPPORTER] } });
    await renderWithPorts(<App />, { with: ports, wrapper: Themed });
    await act(async () => ports.ui.openReachPerson());
    await fireEvent.press(screen.getByTestId('card-action-call-crisis-line'));
    await fireEvent.press(screen.getByTestId(TEST_IDS.reachPerson.yes));
    expect(screen.getByText('Thanks for telling me.')).toBeTruthy();
    expect(ports.commands.calls).toHaveLength(0);
  });
});
