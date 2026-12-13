// SafetyCard and SafetyTemplateView (spec 10.6, 10.7, 10.11): the safety surface, a template's exact words
// with placeholders resolved, helpline rows from the registry, and its buttons through
// `isCardActionAvailable` and the dialler port, never dead.
import { router } from 'expo-router';
import { act as routerAct, screen as routerScreen } from 'expo-router/testing-library';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { Text } from 'react-native';
import { useState } from 'react';
import type { ReactElement } from 'react';

import type { FixedCardAction } from '@/contracts/copy';
import { ROUTES } from '@/contracts/routes';
import {
  ADD_PERSON_TEMPLATES, CARDS_WITHOUT_LAST_LINE, SAFETY_CARD_ACTIONS, SAFETY_TEMPLATE_IDS, isCardActionAvailable,
} from '@/contracts/safetyCards';
import type { SafetyTemplateId } from '@/contracts/safetyCards';
import { TEST_IDS } from '@/contracts/testIds';
import { CRISIS_ACTIVE, FIXTURE_SUPPORTER, GREEN_OUTCOME, RED_ANSWERS, RED_OUTCOME, RED_TIER_QUIET_WINDOW } from '@/contracts/testing/fixtures';
import { renderRouteWithPorts } from '@/contracts/testing/renderRouteWithPorts';
import { renderWithPorts } from '@/contracts/testing/renderWithPorts';
import { SAFETY_BAR_WIDTH } from '@/contracts/theme/tokens';
import type { CountryCode, SafetyTemplate } from '@/contracts/types';

import { NotSavedChip } from '../safety/NotSavedChip';
import { SafetyCard } from '../safety/SafetyCard';
import { ResultCardView, SafetyTemplateView } from '../safety/SafetyTemplateView';
import { ALL_GATES, Dark, Themed, portsAtGate, styleOf } from './testkit';

const LAST_LINE = "No person is reading this, and this app can't send help.";
const COUNTRIES: CountryCode[] = ['US', 'GB', 'CA', 'AU', 'ZZ'];
const FIXED: FixedCardAction[] = [
  'open_safety_plan', 'im_okay', 'show_someone', 'leave_screen', 'check_in_later', 'done', 'continue', 'emergency_signs', 'doctor_script',
  'retake_safety_check', 'understand', 'add_person',
];
const actionIds = (): string[] => screen.queryAllByTestId(/^card-action-/).map((element) => element.props.testID as string);

describe('SafetyCard: the safety surface (10.6 item 1)', () => {
  it('is a plain panel with a 6 px bar on the left, in the safety colours, and ends with the fixed last line', async () => {
    await renderWithPorts(
      <SafetyCard testID="card" title="Your safety comes first.">
        <Text>words</Text>
      </SafetyCard>,
      { wrapper: Themed }
    );
    const card = screen.getByTestId('card');
    expect(styleOf(card).backgroundColor).toBe('#FFFFFF');
    const bar = card.children[0];
    expect(typeof bar).not.toBe('string');
    if (typeof bar === 'string') return;
    expect(styleOf(bar)).toMatchObject({ width: SAFETY_BAR_WIDTH, backgroundColor: '#2A2D3A' });
    expect(SAFETY_BAR_WIDTH).toBe(6);
    expect(within(card).getByRole('header', { name: 'Your safety comes first.' })).toBeTruthy();
    expect(within(card).getByTestId(TEST_IDS.safety.lastLine)).toHaveTextContent(LAST_LINE);
  });

  it('is near-black with a light bar in the dark theme', async () => {
    await renderWithPorts(
      <SafetyCard testID="card">
        <Text>words</Text>
      </SafetyCard>,
      { wrapper: Dark }
    );
    const card = screen.getByTestId('card');
    expect(styleOf(card).backgroundColor).toBe('#11131F');
    const bar = card.children[0];
    if (typeof bar === 'string') throw new Error('expected the bar');
    expect(styleOf(bar).backgroundColor).toBe('#F4F1EA');
  });

  it('can be dismissed with one tap when a handler is given', async () => {
    const onDismiss = jest.fn();
    await renderWithPorts(
      <SafetyCard onDismiss={onDismiss} lastLine={false}>
        <Text>words</Text>
      </SafetyCard>,
      { wrapper: Themed }
    );
    expect(screen.queryByTestId(TEST_IDS.safety.lastLine)).toBeNull();
    const dismiss = screen.getByTestId(TEST_IDS.safety.dismiss);
    expect(dismiss.props.accessibilityLabel).toBe('Close');
    await fireEvent.press(dismiss);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

describe('SafetyTemplateView', () => {
  it('draws the title and body exactly, with placeholders resolved for the declared region', async () => {
    await renderWithPorts(<SafetyTemplateView cardId="crisis.poisoning" />, { wrapper: Themed });
    const card = screen.getByTestId(TEST_IDS.safety.card('crisis.poisoning'));
    expect(card.props.testID).toBe('safety-card-crisis-poisoning');
    expect(within(card).getByRole('header', { name: '[crisis.poisoning]' })).toBeTruthy();
    expect(within(card).getByText('[crisis.poisoning line 1] 555-0110')).toBeTruthy();
    expect(within(card).getByText('[crisis.poisoning line 2]')).toBeTruthy();
    expect(within(card).queryByText(/[{}]/)).toBeNull();
  });

  it('draws nothing for an id that has no bundled template', async () => {
    await renderWithPorts(<SafetyTemplateView cardId="crisis.unknown" />, { wrapper: Themed });
    expect(screen.queryByTestId(/^safety-card-/)).toBeNull();
    expect(screen.queryByTestId(/^card-action-/)).toBeNull();
  });

  it.each(SAFETY_TEMPLATE_IDS)('%s: ends with the fixed last line unless the contract says it is not a card', async (templateId) => {
    await renderWithPorts(<SafetyTemplateView cardId={templateId} />, { wrapper: Themed });
    const lastLine = screen.queryByTestId(TEST_IDS.safety.lastLine);
    if (CARDS_WITHOUT_LAST_LINE.includes(templateId)) expect(lastLine).toBeNull();
    else expect(lastLine).toHaveTextContent(LAST_LINE);
  });

  it('turns a helpline-row placeholder into a row rendered from the registry entry', async () => {
    const { ports } = await renderWithPorts(<SafetyTemplateView cardId="crisis.self_harm" />, { wrapper: Themed });
    const template: SafetyTemplate = {
      id: 'crisis.self_harm', version: 1, locale: 'en', category: 'self_harm', title: "You don't have to carry this alone.",
      body: ['Please reach a person now.', '{crisis line row}', "If you're in immediate danger, call {emergency} now."],
      actions: ['crisis_line', 'emergency'], clinicalSignOff: null,
    };
    const original = ports.safety.template;
    ports.safety.template = (id) => (id === 'crisis.self_harm' ? template : original(id));
    await act(async () => ports.safety.setRegistry(ports.safety.registry()));

    const card = screen.getByTestId(TEST_IDS.safety.card('crisis.self_harm'));
    expect(within(card).getByRole('header', { name: "You don't have to carry this alone." })).toBeTruthy();
    expect(within(card).getByTestId(TEST_IDS.safety.helplineRow('crisis_line'))).toHaveTextContent('Test crisis line (GB): Call 555-0111 · Free · Open any time');
    expect(within(card).getByText("If you're in immediate danger, call 555-0110 now.")).toBeTruthy();
    // Order on screen is the order of the body; the row (with the number) comes before the button that names the line.
    const texts = within(card).getAllByText(/reach a person|Test crisis line|immediate danger/).map((node) => String(node.props.children));
    expect(texts).toEqual([
      'Please reach a person now.', 'Test crisis line (GB): Call 555-0111 · Free · Open any time', "If you're in immediate danger, call 555-0110 now.",
      'Call Test crisis line (GB)',
    ]);
  });

  it('a helpline name in running copy and on its button is the same word (ResolvedResource.text), and the row carries the number', async () => {
    const { ports } = await renderWithPorts(<SafetyTemplateView cardId="crisis.self_harm" />, { wrapper: Themed, settings: { country: 'AU', subRegion: null } });
    const original = ports.safety.template;
    ports.safety.template = (id) => {
      const template = original(id);
      return template !== null && id === 'crisis.self_harm' ? { ...template, body: ['You can reach {crisis line} at any hour.', '{crisis line row}'] } : template;
    };
    await act(async () => ports.safety.setRegistry(ports.safety.registry()));
    const card = screen.getByTestId(TEST_IDS.safety.card('crisis.self_harm'));
    expect(within(card).getByText('You can reach Test crisis line (AU) at any hour.')).toBeTruthy();
    expect(within(card).getByTestId('card-action-call-crisis-line')).toHaveTextContent('Call Test crisis line (AU)');
    expect(within(card).getByTestId('card-action-text-crisis-line')).toHaveTextContent('Text Test crisis line (AU)');
    expect(within(card).getByTestId(TEST_IDS.safety.helplineRow('crisis_line'))).toHaveTextContent('Test crisis line (AU): Call 555-0131 / Text 555-0132 · Open any time');
    await fireEvent.press(within(card).getByTestId('card-action-call-crisis-line'));
    await fireEvent.press(within(card).getByTestId('card-action-text-crisis-line'));
    expect(ports.dialer.links()).toEqual(['tel:5550131', 'sms:5550132']);
  });

  it('drawn for another region (the Help sheet\'s switcher), its words come from renderLine(text, slots, { region }) and its buttons from that region', async () => {
    const region = { country: 'US' as const, subRegion: null };
    const { ports } = await renderWithPorts(<SafetyTemplateView cardId="crisis.self_harm" region={region} />, {
      wrapper: Themed, settings: { country: 'GB', subRegion: null, nickname: 'Sam' },
    });
    const original = ports.safety.template;
    ports.safety.template = (id) => {
      const template = original(id);
      return template !== null && id === 'crisis.self_harm'
        ? { ...template, title: 'You matter, {name}.', body: ['Call {emergency} now, or reach {crisis line}.', '{crisis line row}'] }
        : template;
    };
    const rendered = jest.spyOn(ports.safety, 'renderLine');
    await act(async () => ports.safety.setRegistry(ports.safety.registry()));

    const card = screen.getByTestId(TEST_IDS.safety.card('crisis.self_harm'));
    // Every wire slot is filled by the one renderer, the nickname included, with the OTHER country's resources.
    expect(within(card).getByRole('header', { name: 'You matter, Sam.' })).toBeTruthy();
    expect(within(card).getByText('Call 555-0100 now, or reach Test crisis line (US).')).toBeTruthy();
    expect(within(card).getByTestId(TEST_IDS.safety.helplineRow('crisis_line'))).toHaveTextContent(/Test crisis line \(US\): Call 555-0101/);
    expect(within(card).getByTestId('card-action-call-crisis-line')).toHaveTextContent('Call Test crisis line (US)');
    expect(within(card).getByTestId('card-action-call-emergency')).toHaveTextContent('Call 555-0100');
    expect(within(card).queryByText(/[{}]/)).toBeNull();
    expect(rendered.mock.calls.length).toBeGreaterThan(0);
    for (const call of rendered.mock.calls) expect(call[2]).toEqual({ region });
    // The declared region is not touched.
    expect(ports.safety.region().country).toBe('GB');
  });

  it('omits the helpline row when the region has no entry of that kind (10.11 violence line)', async () => {
    const { ports } = await renderWithPorts(<SafetyTemplateView cardId="crisis.unsafe" />, { wrapper: Themed, settings: { country: 'CA', subRegion: null } });
    const original = ports.safety.template;
    ports.safety.template = (id) => {
      const template = original(id);
      return template !== null && id === 'crisis.unsafe' ? { ...template, body: ['Your safety comes first.', '{violence line row}', 'It is not your fault.'] } : template;
    };
    await act(async () => ports.safety.setRegistry(ports.safety.registry()));
    expect(screen.queryByTestId(TEST_IDS.safety.helplineRow('violence'))).toBeNull();
    expect(screen.getByText('It is not your fault.')).toBeTruthy();
    expect(screen.queryByText(/violence line row/)).toBeNull();
    // [Call {emergency}] remains; the violence call button is hidden, not dead.
    expect(actionIds()).toEqual(['card-action-call-emergency', 'card-action-leave-screen', 'card-action-check-in-later', 'card-action-im-okay']);
  });

  it('shows the buttons of SAFETY_CARD_ACTIONS in the spec order, and calls go to the dialler port', async () => {
    const { ports } = await renderWithPorts(<SafetyTemplateView cardId="crisis.self_harm" />, { wrapper: Themed, content: { supporters: [FIXTURE_SUPPORTER] } });
    expect(actionIds()).toEqual([
      'card-action-call-crisis-line', 'card-action-call-emergency', 'card-action-call-support-person', 'card-action-open-safety-plan', 'card-action-im-okay',
    ]);
    expect(screen.getByTestId('card-action-call-crisis-line')).toHaveTextContent('Call Test crisis line (GB)');
    expect(screen.getByTestId('card-action-call-emergency')).toHaveTextContent('Call 555-0110');
    expect(screen.getByTestId('card-action-call-support-person')).toHaveTextContent('Call my sister');
    expect(screen.getByTestId('card-action-im-okay')).toHaveTextContent("I'm okay — this isn't about me right now");
    await fireEvent.press(screen.getByTestId('card-action-call-crisis-line'));
    await fireEvent.press(screen.getByTestId('card-action-call-emergency'));
    await fireEvent.press(screen.getByTestId('card-action-call-support-person'));
    expect(ports.dialer.links()).toEqual(['tel:5550111', 'tel:5550110', 'tel:5550142']);
    // The app sends nothing itself.
    expect(ports.companion.calls).toHaveLength(0);
    expect(ports.reports.sent).toHaveLength(0);
  });

  it('paints only the emergency call button red', async () => {
    await renderWithPorts(<SafetyTemplateView cardId="crisis.self_harm" />, { wrapper: Themed, content: { supporters: [FIXTURE_SUPPORTER] } });
    expect(styleOf(screen.getByTestId('card-action-call-emergency')).backgroundColor).toBe('#B3261E');
    for (const id of actionIds().filter((testId) => testId !== 'card-action-call-emergency')) {
      expect(JSON.stringify(styleOf(screen.getByTestId(id)))).not.toContain('#B3261E');
    }
  });

  it('texts where the entry has a text route (US crisis line)', async () => {
    const { ports } = await renderWithPorts(<SafetyTemplateView cardId="crisis.self_harm" />, { wrapper: Themed, settings: { country: 'US', subRegion: null } });
    expect(actionIds().slice(0, 3)).toEqual(['card-action-call-crisis-line', 'card-action-text-crisis-line', 'card-action-call-emergency']);
    expect(screen.getByTestId('card-action-text-crisis-line')).toHaveTextContent('Text Test crisis line (US)');
    await fireEvent.press(screen.getByTestId('card-action-text-crisis-line'));
    expect(ports.dialer.links()).toEqual(['sms:5550101']);
  });

  it.each([
    ['CA', '555-0121', '555-0121'],
    ['AU', '555-0131', '555-0132'],
  ] as const)('the under-18 card in %s, which has no youth line: the crisis line stands in, with its row, its call and its text button', async (country, call, sms) => {
    const { ports } = await renderWithPorts(<SafetyTemplateView cardId="crisis.minor" onClose={() => {}} />, { wrapper: Themed, settings: { country, subRegion: null } });
    const original = ports.safety.template;
    ports.safety.template = (id) => {
      const template = original(id);
      return template !== null && id === 'crisis.minor' ? { ...template, body: ['You can talk to {youth line}.', '{youth line row}'] } : template;
    };
    await act(async () => ports.safety.setRegistry(ports.safety.registry()));

    expect(actionIds()).toEqual(['card-action-call-youth', 'card-action-text-youth', 'card-action-call-emergency', 'card-action-continue']);
    expect(screen.getByTestId('card-action-call-youth')).toHaveTextContent(`Call Test crisis line (${country})`);
    expect(screen.getByTestId('card-action-text-youth')).toHaveTextContent(`Text Test crisis line (${country})`);
    expect(screen.getByText(`You can talk to Test crisis line (${country}).`)).toBeTruthy();
    // The row is the stand-in line's own registry row: its name and both numbers.
    expect(screen.getByTestId(TEST_IDS.safety.helplineRow('youth'))).toHaveTextContent(new RegExp(`^Test crisis line \\(${country}\\): Call ${call} / Text ${sms}`));
    // No dead button and nothing that points nowhere.
    expect(screen.queryByTestId('card-action-find-helpline')).toBeNull();
    await fireEvent.press(screen.getByTestId('card-action-call-youth'));
    await fireEvent.press(screen.getByTestId('card-action-text-youth'));
    expect(ports.dialer.opened).toEqual([
      { kind: 'call', number: call },
      { kind: 'text', number: sms, body: null },
    ]);
  });

  it('the under-18 card where the region has a youth line names and dials that line', async () => {
    const { ports } = await renderWithPorts(<SafetyTemplateView cardId="crisis.minor" onClose={() => {}} />, { wrapper: Themed });
    expect(actionIds()).toEqual(['card-action-call-youth', 'card-action-call-emergency', 'card-action-continue']);
    expect(screen.getByTestId('card-action-call-youth')).toHaveTextContent('Call Test youth line (GB)');
    await fireEvent.press(screen.getByTestId('card-action-call-youth'));
    expect(ports.dialer.links()).toEqual(['tel:5550116']);
  });

  it.each(COUNTRIES)('every template renders under %s with no dead button and no leftover placeholder', async (country) => {
    for (const templateId of SAFETY_TEMPLATE_IDS) {
      const view = await renderWithPorts(<SafetyTemplateView cardId={templateId} />, { wrapper: Themed, settings: { country, subRegion: null } });
      expect(screen.getByTestId(TEST_IDS.safety.card(templateId))).toBeTruthy();
      expect(screen.queryByText(/\{[a-z ]+\}/)).toBeNull();
      for (const button of screen.queryAllByRole('button')) expect(button).toBeEnabled();
      for (const link of screen.queryAllByRole('link')) expect(link).toBeEnabled();
      // Every call button in the contract either shows, or its 10.11 fallback does, or it is one that hides.
      if (SAFETY_CARD_ACTIONS[templateId].includes('call:emergency')) {
        const shown = actionIds();
        expect(shown.includes('card-action-call-emergency') || shown.includes('card-action-dial-local-emergency')).toBe(true);
      }
      await view.unmount();
    }
  });

  it('ZZ: the self-harm card offers [Find a helpline] next to the emergency words, and opens the directory', async () => {
    const { ports } = await renderWithPorts(<SafetyTemplateView cardId="crisis.self_harm" />, { wrapper: Themed, settings: { country: 'ZZ', subRegion: null } });
    expect(actionIds()).toEqual(['card-action-find-helpline', 'card-action-dial-local-emergency', 'card-action-open-safety-plan', 'card-action-im-okay']);
    expect(screen.getByTestId('card-action-dial-local-emergency')).toHaveTextContent('Dial your local emergency number');
    await fireEvent.press(screen.getByTestId('card-action-find-helpline'));
    expect(ports.dialer.opened).toEqual([{ kind: 'url', url: 'https://example.invalid/helplines' }]);
  });

  it('offline, a link-out that cannot open is answered with "Dial your local emergency number" (10.11)', async () => {
    const { ports } = await renderWithPorts(<SafetyTemplateView cardId="safety.before_you_stop" />, { wrapper: Themed, settings: { country: 'CA', subRegion: null } });
    ports.dialer.setCanOpen(false);
    expect(screen.queryByText('Dial your local emergency number')).toBeNull();
    await fireEvent.press(screen.getByTestId('card-action-find-service'));
    expect(screen.getByText('Dial your local emergency number')).toBeTruthy();
  });
});

describe('template actions are gated by isCardActionAvailable (6.1 root gates)', () => {
  it.each(ALL_GATES)('%s gate: every template shows exactly the fixed actions the gate allows', async (gate) => {
    for (const templateId of SAFETY_TEMPLATE_IDS) {
      const ports = await portsAtGate(gate, { content: { supporters: [FIXTURE_SUPPORTER] } });
      const view = await renderWithPorts(<SafetyTemplateView cardId={templateId} />, { with: ports, wrapper: Themed });
      const shown = actionIds();
      for (const action of FIXED) {
        const inContract = (SAFETY_CARD_ACTIONS[templateId] as readonly string[]).includes(action);
        const visible = shown.includes(TEST_IDS.safety.action(action)) || (action === 'understand' && screen.queryByTestId(TEST_IDS.safety.stoppingNowUnderstand) !== null);
        expect([templateId, action, visible]).toEqual([templateId, action, inContract && isCardActionAvailable(action, gate)]);
      }
      // Calls are never taken away by a gate.
      for (const action of SAFETY_CARD_ACTIONS[templateId].filter((candidate) => candidate.startsWith('call:'))) {
        const resolved = ports.safety.resolve(action.slice(5) as Parameters<typeof ports.safety.resolve>[0]);
        if (resolved.call !== null) expect(shown).toContain(TEST_IDS.safety.action(action));
      }
      await view.unmount();
    }
  });

  it('R-AGE-3: on the age re-check gate the minor card keeps its calls and [Continue] and offers nothing that logs', async () => {
    const ports = await portsAtGate('age_recheck');
    await renderWithPorts(<SafetyTemplateView cardId="crisis.minor" onClose={() => {}} />, { with: ports, wrapper: Themed });
    expect(actionIds()).toEqual(['card-action-call-youth', 'card-action-call-emergency', 'card-action-continue']);
    for (const id of actionIds()) await fireEvent.press(screen.getByTestId(id));
    expect(ports.commands.calls).toHaveLength(0);
    expect(ports.journey.drafts).toHaveLength(0);
  });

  it('R-AGE-3: a crisis card drawn under the age re-check gate has no [I\'m okay] (it would write to the log)', async () => {
    const ports = await portsAtGate('age_recheck');
    await renderWithPorts(<SafetyTemplateView cardId="crisis.self_harm" />, { with: ports, wrapper: Themed });
    expect(actionIds()).toEqual(['card-action-call-crisis-line', 'card-action-call-emergency']);
  });
});

describe('variants and the support person', () => {
  it('safety.tonight becomes the withdrawal-risk variant for a withdrawal-risk user, under the same test id', async () => {
    const standard = await renderWithPorts(<SafetyTemplateView cardId="safety.tonight" />, { wrapper: Themed });
    expect(screen.getByTestId(TEST_IDS.lapse.tonightCard)).toBeTruthy();
    expect(screen.getByRole('header', { name: '[safety.tonight]' })).toBeTruthy();
    expect(actionIds()).toEqual(['card-action-call-emergency', 'card-action-emergency-signs', 'card-action-add-person', 'card-action-done']);
    await standard.unmount();

    await renderWithPorts(<SafetyTemplateView cardId="safety.tonight" />, { wrapper: Themed, journey: RED_TIER_QUIET_WINDOW });
    expect(screen.getByTestId(TEST_IDS.lapse.tonightCard)).toBeTruthy();
    expect(screen.getByRole('header', { name: '[safety.tonight.withdrawal_risk]' })).toBeTruthy();
    expect(actionIds()).toEqual([
      'card-action-call-emergency', 'card-action-emergency-signs', 'card-action-add-person', 'card-action-call-alcohol-helpline', 'card-action-done',
    ]);
  });

  it("safety.stopping_now resolves to the clinician-plan wording once clinician contact is 'done'", async () => {
    const first = await renderWithPorts(<SafetyTemplateView cardId="safety.stopping_now" />, { wrapper: Themed });
    expect(screen.getByRole('header', { name: '[safety.stopping_now.logged_no_alcohol]' })).toBeTruthy();
    await first.unmount();
    await renderWithPorts(<SafetyTemplateView cardId="safety.stopping_now" />, { wrapper: Themed, journey: { ...RED_TIER_QUIET_WINDOW, clinicianContact: 'done' } });
    expect(screen.getByRole('header', { name: '[safety.stopping_now.clinician_plan]' })).toBeTruthy();
    expect(actionIds()).toEqual(['card-action-show-someone', 'card-action-call-alcohol-helpline']);
    expect(screen.getByTestId(TEST_IDS.safety.stoppingNowUnderstand)).toHaveTextContent('I understand');
  });

  it('a missing support person is [Add a person] only on the templates the contract names; elsewhere the button is hidden', async () => {
    for (const templateId of SAFETY_TEMPLATE_IDS.filter((id) => SAFETY_CARD_ACTIONS[id].includes('call:support_person'))) {
      const view = await renderWithPorts(<SafetyTemplateView cardId={templateId} />, { wrapper: Themed });
      expect(actionIds()).not.toContain('card-action-call-support-person');
      expect([templateId, actionIds().includes('card-action-add-person')]).toEqual([templateId, ADD_PERSON_TEMPLATES.includes(templateId)]);
      await view.unmount();
    }
  });

  it('the drink-driving card hides [Call {support person}] when none is set and keeps [Done]', async () => {
    await renderWithPorts(<SafetyTemplateView cardId="crisis.drink_driving" onClose={() => {}} />, { wrapper: Themed });
    expect(actionIds()).toEqual(['card-action-done']);
  });

  it('the bystander card is drawn in very large type and has no buttons', async () => {
    await renderWithPorts(<SafetyTemplateView cardId="safety.bystander" size="large" />, { wrapper: Themed });
    expect(styleOf(screen.getByText('[safety.bystander line 2]')).fontSize).toBe(32);
    expect(actionIds()).toEqual([]);
    expect(screen.queryByTestId(TEST_IDS.safety.lastLine)).toBeNull();
  });
});

describe('what the buttons do', () => {
  it("R-FLAG-3: [I'm okay — this isn't about me right now] clears the crisis flag at once and closes the card", async () => {
    const onClose = jest.fn();
    const { ports } = await renderWithPorts(<SafetyTemplateView cardId="crisis.self_harm" onClose={onClose} />, { wrapper: Themed, journey: CRISIS_ACTIVE });
    expect(ports.journey.getState().flags.crisisActiveUntil).not.toBeNull();
    await fireEvent.press(screen.getByTestId(TEST_IDS.safety.action('im_okay')));
    expect(ports.commands.callsOf('clearFlag')).toEqual([['crisis']]);
    expect(onClose).toHaveBeenCalledWith('im_okay');
    // One tap, one event: nothing else was written.
    expect(ports.commands.calls).toHaveLength(1);
  });

  it.each(['crisis.self_harm', 'crisis.withdrawal_emergency', 'crisis.poisoning', 'crisis.someone_else', 'crisis.unsafe'] as SafetyTemplateId[])(
    'R-FLAG-3: %s carries the [I\'m okay] button (every card in the five emergency categories)',
    async (templateId) => {
      await renderWithPorts(<SafetyTemplateView cardId={templateId} />, { wrapper: Themed });
      expect(screen.getByTestId(TEST_IDS.safety.action('im_okay'))).toBeEnabled();
    }
  );

  it('R-FLAG-4: [Check in with me later] is the only thing that schedules a follow-up after the violence card', async () => {
    const { ports } = await renderWithPorts(<SafetyTemplateView cardId="crisis.unsafe" />, { wrapper: Themed });
    expect(ports.commands.callsOf('requestCrisisFollowUp')).toHaveLength(0);
    const later = screen.getByTestId(TEST_IDS.safety.action('check_in_later'));
    expect(later.props.accessibilityState.selected).toBeUndefined();
    await fireEvent.press(later);
    expect(ports.commands.callsOf('requestCrisisFollowUp')).toHaveLength(1);
    // The card stays; the button shows that it has been asked for (a tick, and "selected" for a screen reader).
    expect(screen.getByTestId(TEST_IDS.safety.action('check_in_later')).props.accessibilityState.selected).toBe(true);
    expect(screen.getByTestId(TEST_IDS.safety.card('crisis.unsafe'))).toBeTruthy();
  });

  it('a screen can replace the behaviour of a button and learn why the card closed', async () => {
    const done = jest.fn();
    const onClose = jest.fn();
    const first = await renderWithPorts(<SafetyTemplateView cardId="safety.tonight" handlers={{ done }} onClose={onClose} dismissible />, { wrapper: Themed });
    await fireEvent.press(screen.getByTestId(TEST_IDS.safety.action('done')));
    expect(done).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId(TEST_IDS.safety.dismiss));
    expect(onClose).toHaveBeenCalledWith('dismiss');
    await first.unmount();

    await renderWithPorts(<SafetyTemplateView cardId="safety.stopping_now" onClose={onClose} />, { wrapper: Themed });
    // [I understand] carries the stopping-now screen's own fixed test id.
    expect(TEST_IDS.safety.stoppingNowUnderstand).toBe('stopping-now-understand');
    await fireEvent.press(screen.getByTestId(TEST_IDS.safety.stoppingNowUnderstand));
    expect(onClose).toHaveBeenLastCalledWith('understand');
  });

  const stub = (label: string) =>
    function Stub(): ReactElement {
      return <Text testID={`stub-${label}`}>{label}</Text>;
    };
  const routes = (card: ReactElement) => ({
    index: stub('home-index'),
    '(tabs)/index': stub('home'),
    card: () => card,
    'kit/safety-plan': stub('safety-plan'),
    'kit/people': stub('people'),
    'kit/learn/[topic]': stub('learn'),
    'help/signs': stub('signs'),
    'help/show-someone': stub('show-someone'),
    'settings/safety-check': stub('safety-check'),
  });

  it.each([
    ['crisis.self_harm', 'open_safety_plan', ROUTES.kitSafetyPlan],
    ['crisis.withdrawal_emergency', 'show_someone', ROUTES.helpShowSomeone],
    ['help.pregnancy', 'emergency_signs', ROUTES.helpSigns],
    ['help.pregnancy', 'doctor_script', ROUTES.kitLearn('talking-to-a-doctor')],
    ['safety.before_you_stop', 'retake_safety_check', ROUTES.settings.safetyCheck],
    ['safety.tonight', 'add_person', '/kit/people'],
  ] as const)('%s: [%s] navigates to %s', async (templateId, action, target) => {
    const app = await renderRouteWithPorts(routes(<SafetyTemplateView cardId={templateId} />), { initialUrl: '/card', wrapper: Themed });
    await fireEvent.press(routerScreen.getByTestId(TEST_IDS.safety.action(action)));
    expect(app.getPathname()).toBe(target);
  });

  it('[Leave this screen] forgets the unsaved message and replaces the screen with Home', async () => {
    const app = await renderRouteWithPorts(routes(<SafetyTemplateView cardId="crisis.unsafe" />), { initialUrl: '/card', wrapper: Themed });
    const discard = jest.spyOn(app.ports.chat, 'discardHeld');
    await fireEvent.press(routerScreen.getByTestId(TEST_IDS.safety.action('leave_screen')));
    expect(discard).toHaveBeenCalledTimes(1);
    expect(app.getSegments()).toEqual(['(tabs)']);
    expect(routerScreen.getByTestId('stub-home')).toBeTruthy();
    // Replaced, not pushed: the card is not one "back" away.
    expect(router.canGoBack()).toBe(false);
    // Nothing about this card is scheduled unless the user asked for it (R-FLAG-4).
    expect(app.ports.commands.callsOf('requestCrisisFollowUp')).toHaveLength(0);
  });

  it('[Done] with no handler goes back rather than doing nothing', async () => {
    const app = await renderRouteWithPorts(routes(<SafetyTemplateView cardId="crisis.drink_driving" />), { initialUrl: '/', wrapper: Themed });
    await routerAct(async () => router.push('/card'));
    expect(app.getPathname()).toBe('/card');
    await fireEvent.press(routerScreen.getByTestId(TEST_IDS.safety.action('done')));
    expect(app.getPathname()).toBe('/');
  });
});

describe('a helpline button names the line: its number, cost and hours are on the card too (10.11)', () => {
  const rowIds = (): string[] => screen.queryAllByTestId(/^helpline-row-/).map((element) => element.props.testID as string);

  it.each([
    'safety.stopping_now.chose_to_stop', 'safety.stopping_now.clinician_plan', 'safety.stopping_now.logged_no_alcohol', 'safety.before_you_stop',
    'learn.if_seeing_a_doctor_is_hard',
  ] as const)('%s: the alcohol helpline row stands directly above [Call {alcohol helpline}], with the number, the cost and the hours', async (templateId) => {
    await renderWithPorts(<SafetyTemplateView cardId={templateId} />, { wrapper: Themed });
    const card = screen.getByTestId(TEST_IDS.safety.card(templateId));
    expect(rowIds()).toEqual(['helpline-row-alcohol-helpline']);
    expect(within(card).getByTestId(TEST_IDS.safety.helplineRow('alcohol_helpline'))).toHaveTextContent(
      'Test alcohol helpline (GB): Call 555-0112 · Charges may apply · Weekdays 9am-8pm, weekends 11am-4pm'
    );
    expect(within(card).getByTestId('card-action-call-alcohol-helpline')).toHaveTextContent('Call Test alcohol helpline (GB)');
    const order = within(card).getAllByTestId(/^(helpline-row-|card-action-)/).map((element) => element.props.testID as string);
    expect(order.indexOf('helpline-row-alcohol-helpline')).toBe(order.indexOf('card-action-call-alcohol-helpline') - 1);
  });

  it('the withdrawal-risk Tonight card: one row, for the alcohol helpline; the emergency number is in its button and the support person has no row', async () => {
    await renderWithPorts(<SafetyTemplateView cardId="safety.tonight" />, { wrapper: Themed, journey: RED_TIER_QUIET_WINDOW, content: { supporters: [FIXTURE_SUPPORTER] } });
    expect(actionIds()).toEqual([
      'card-action-call-emergency', 'card-action-emergency-signs', 'card-action-call-support-person', 'card-action-call-alcohol-helpline', 'card-action-done',
    ]);
    expect(rowIds()).toEqual(['helpline-row-alcohol-helpline']);
    expect(screen.getByTestId('card-action-call-emergency')).toHaveTextContent('Call 555-0110');
  });

  it('the declared sub-region decides which line the row and the button are for', async () => {
    await renderWithPorts(<SafetyTemplateView cardId="safety.before_you_stop" />, { wrapper: Themed, settings: { country: 'GB', subRegion: 'GB-SCT' } });
    expect(screen.getByTestId(TEST_IDS.safety.helplineRow('alcohol_helpline'))).toHaveTextContent('Test alcohol helpline (Scotland): Call 555-0113 · Free · Every day 8am-11pm');
    expect(screen.getByTestId('card-action-call-alcohol-helpline')).toHaveTextContent('Call Test alcohol helpline (Scotland)');
  });

  it('no entry, no row: the fallback button stands alone (ZZ: [Find a service])', async () => {
    await renderWithPorts(<SafetyTemplateView cardId="safety.before_you_stop" />, { wrapper: Themed, settings: { country: 'ZZ', subRegion: null } });
    expect(rowIds()).toEqual([]);
    expect(actionIds()).toContain('card-action-find-service');
    expect(screen.queryByTestId('card-action-call-alcohol-helpline')).toBeNull();
  });

  it('a row the card\'s own words place is not drawn a second time above the button', async () => {
    const { ports } = await renderWithPorts(<SafetyTemplateView cardId="crisis.self_harm" />, { wrapper: Themed, settings: { country: 'AU', subRegion: null } });
    const original = ports.safety.template;
    const template: SafetyTemplate = {
      id: 'crisis.self_harm', version: 1, locale: 'en', category: 'self_harm', title: 'Title', body: ['Words.', '{crisis line row}'], actions: ['crisis_line', 'emergency'], clinicalSignOff: null,
    };
    ports.safety.template = (id) => (id === 'crisis.self_harm' ? template : original(id));
    await act(async () => ports.safety.setRegistry(ports.safety.registry()));
    expect(actionIds().slice(0, 2)).toEqual(['card-action-call-crisis-line', 'card-action-text-crisis-line']);
    expect(rowIds()).toEqual(['helpline-row-crisis-line']);
  });

  it('a result card: the row for [Call {alcohol helpline}] is drawn above the button', async () => {
    const ports = await portsAtGate('onboarding');
    const [card] = ports.safety.resultCards({ outcome: RED_OUTCOME, answers: RED_ANSWERS });
    await renderWithPorts(<ResultCardView card={card} />, { with: ports, wrapper: Themed });
    const view = screen.getByTestId(TEST_IDS.onboarding.resultCard(card.id));
    expect(within(view).getByTestId(TEST_IDS.safety.helplineRow('alcohol_helpline'))).toHaveTextContent(/Test alcohol helpline \(GB\): Call 555-0112/);
    const order = within(view).getAllByTestId(/^(helpline-row-|card-action-)/).map((element) => element.props.testID as string);
    expect(order.slice(0, 2)).toEqual(['helpline-row-alcohol-helpline', 'card-action-call-alcohol-helpline']);
  });
});

describe('ResultCardView (10.3 result cards on the safety surface)', () => {
  it('draws a composed result card with its own last line and gated buttons', async () => {
    const ports = await portsAtGate('onboarding');
    const [card] = ports.safety.resultCards({ outcome: RED_OUTCOME, answers: RED_ANSWERS });
    await renderWithPorts(<ResultCardView card={card} />, { with: ports, wrapper: Themed });
    const view = screen.getByTestId(TEST_IDS.onboarding.resultCard(card.id));
    expect(within(view).getByRole('header', { name: `[result:${card.id}]` })).toBeTruthy();
    // A helpline in running copy is named, never given as a bare number.
    expect(within(view).getByText(`[result:${card.id} body] Test alcohol helpline (GB)`)).toBeTruthy();
    expect(within(view).getByTestId('card-action-call-alcohol-helpline')).toHaveTextContent('Call Test alcohol helpline (GB)');
    expect(within(view).getByText('[result last line]')).toBeTruthy();
    // Not a crisis card: it does not carry the crisis last line.
    expect(within(view).queryByTestId(TEST_IDS.safety.lastLine)).toBeNull();
    expect(actionIds()).toEqual(['card-action-call-alcohol-helpline', 'card-action-doctor-script', 'card-action-emergency-signs', 'card-action-show-someone']);
  });

  it('draws a one-line card with no title and no buttons', async () => {
    const ports = await portsAtGate('onboarding');
    const [card] = ports.safety.resultCards({ outcome: { ...GREEN_OUTCOME, cards: ['undisclosed_line'] }, answers: RED_ANSWERS });
    await renderWithPorts(<ResultCardView card={card} />, { with: ports, wrapper: Themed });
    expect(card.title).toBeNull();
    expect(screen.queryByRole('header')).toBeNull();
    expect(screen.getByText('[result:undisclosed_line body]')).toBeTruthy();
    expect(actionIds()).toEqual([]);
  });
});

describe("a card that folds to its heading (R-CRISIS-TALK 5: Talk's pinned crisis card, collapsed, one tap to expand)", () => {
  function Pinned({ cardId = 'crisis.self_harm', start = true }: { cardId?: string; start?: boolean }): ReactElement {
    const [collapsed, setCollapsed] = useState(start);
    return (
      <SafetyTemplateView
        cardId={cardId}
        testID={TEST_IDS.talk.crisisCard}
        collapsed={collapsed}
        onToggle={() => setCollapsed(!collapsed)}
        toggleTestID={TEST_IDS.talk.crisisCardExpand}
      />
    );
  }

  it('collapsed: the heading is a 48 dp control that says it is collapsed; the words and buttons are not drawn; the last line still is', async () => {
    const { ports } = await renderWithPorts(<Pinned />, { wrapper: Themed, content: { supporters: [FIXTURE_SUPPORTER] } });
    const title = ports.safety.template('crisis.self_harm')?.title ?? '';
    expect(title).not.toBe('');
    const card = screen.getByTestId(TEST_IDS.talk.crisisCard);
    const toggle = within(card).getByTestId(TEST_IDS.talk.crisisCardExpand);
    expect(toggle.props.accessibilityRole).toBe('button');
    expect(toggle.props.accessibilityLabel).toBe(title);
    expect(toggle).toBeCollapsed();
    expect(styleOf(toggle).minHeight).toBeGreaterThanOrEqual(48);
    expect(within(toggle).getByText(title)).toBeTruthy();

    expect(actionIds()).toEqual([]);
    expect(within(card).queryByTestId(TEST_IDS.safety.helplineRow('crisis_line'))).toBeNull();
    // Every safety card ends with the fixed line, folded or not (10.6 item 9).
    expect(within(card).getByTestId(TEST_IDS.safety.lastLine)).toHaveTextContent(LAST_LINE);
    // It is still the safety surface, with its bar.
    expect(styleOf(card).backgroundColor).toBe('#FFFFFF');
  });

  it('one tap opens the whole card, exactly as it is drawn unfolded; another folds it again', async () => {
    const full = await renderWithPorts(<SafetyTemplateView cardId="crisis.self_harm" />, { wrapper: Themed, content: { supporters: [FIXTURE_SUPPORTER] } });
    const fullActions = actionIds();
    const fullTexts = screen.getAllByText(/./).map((node) => String(node.props.children));
    expect(fullActions.length).toBeGreaterThan(3);
    await full.unmount();

    await renderWithPorts(<Pinned />, { wrapper: Themed, content: { supporters: [FIXTURE_SUPPORTER] } });
    await fireEvent.press(screen.getByTestId(TEST_IDS.talk.crisisCardExpand));
    expect(screen.getByTestId(TEST_IDS.talk.crisisCardExpand)).toBeExpanded();
    expect(actionIds()).toEqual(fullActions);
    expect(screen.getAllByText(/./).map((node) => String(node.props.children))).toEqual(fullTexts);
    expect(screen.getByTestId(TEST_IDS.safety.action('im_okay'))).toBeEnabled();

    await fireEvent.press(screen.getByTestId(TEST_IDS.talk.crisisCardExpand));
    expect(screen.getByTestId(TEST_IDS.talk.crisisCardExpand)).toBeCollapsed();
    expect(actionIds()).toEqual([]);
  });

  it('never hides a card it cannot give a handle to: no heading, or no way to open it, draws the card in full', async () => {
    // A one-line card has no heading (10.7 `safety.tolerance`).
    const ports = await portsAtGate('app');
    const original = ports.safety.template;
    ports.safety.template = (id) => {
      const template = original(id);
      return template !== null && id === 'safety.tolerance' ? { ...template, title: '', body: ['Please go carefully.'] } : template;
    };
    const first = await renderWithPorts(<Pinned cardId="safety.tolerance" />, { with: ports, wrapper: Themed });
    expect(screen.queryByTestId(TEST_IDS.talk.crisisCardExpand)).toBeNull();
    expect(within(screen.getByTestId(TEST_IDS.talk.crisisCard)).getByText('Please go carefully.')).toBeTruthy();
    await first.unmount();

    await renderWithPorts(<SafetyTemplateView cardId="crisis.poisoning" testID="no-toggle" collapsed />, { wrapper: Themed });
    expect(within(screen.getByTestId('no-toggle')).getByTestId(TEST_IDS.safety.action('im_okay'))).toBeTruthy();
  });

  it('an ordinary card has no fold control and keeps its heading a heading', async () => {
    const { ports } = await renderWithPorts(<SafetyTemplateView cardId="crisis.self_harm" />, { wrapper: Themed });
    const title = ports.safety.template('crisis.self_harm')?.title ?? '';
    expect(screen.getByRole('header', { name: title })).toBeTruthy();
    expect(screen.queryByTestId(TEST_IDS.talk.crisisCardExpand)).toBeNull();
  });
});

describe('NotSavedChip (10.6 item 8: "Not saved. [Keep this message]")', () => {
  it('draws the two contract strings with their contract test ids, and only the tap keeps the message', async () => {
    const onKeep = jest.fn();
    const { ports } = await renderWithPorts(<NotSavedChip onKeep={onKeep} />, { wrapper: Themed });
    const chip = screen.getByTestId(TEST_IDS.safety.notSavedChip);
    expect(within(chip).getByText(ports.copy.safetyCard.notSaved)).toBeTruthy();
    const keep = within(chip).getByTestId(TEST_IDS.safety.keepMessage);
    expect(keep).toHaveTextContent(ports.copy.safetyCard.keepMessage);
    // It saves here and leads nowhere: a button, 48 dp, with a word.
    expect(keep.props.accessibilityRole).toBe('button');
    expect(styleOf(keep).minHeight).toBeGreaterThanOrEqual(48);
    expect(onKeep).not.toHaveBeenCalled();
    await fireEvent.press(keep);
    expect(onKeep).toHaveBeenCalledTimes(1);
    // The chip itself writes nothing anywhere.
    expect(ports.commands.calls).toHaveLength(0);
    expect(ports.journey.drafts).toHaveLength(0);
  });

  it('wraps at large text instead of running off the row', async () => {
    await renderWithPorts(<NotSavedChip onKeep={() => {}} />, { wrapper: Themed });
    expect(styleOf(screen.getByTestId(TEST_IDS.safety.notSavedChip))).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
  });
});
