// INTEGRATION (wave 1, across modules): the kit's safety views drawing the REAL content. Every other test of
// the kit renders stand-in templates and stand-in copy from the contract fakes; here the same components get
// domain-safety's bundled templates, body check, result cards and registry, the real placeholder resolution
// and `renderLine`, and the content pack's real ui.json. What is checked is what a person sees on a safety
// card in each country: the exact words with nothing left unresolved, every button working or absent, and
// the number behind every call button somewhere on the card.
//
// The safety kit itself (the services' binding of these rules) is wave 2; `realPorts` binds the rules to the
// fake stores the same way, with no rule of its own.
import { fireEvent, screen, within } from '@testing-library/react-native';

import { uiCopy } from '@/content/copy';
import type { UiKitCopy } from '@/contracts/copy';
import { createFakePorts } from '@/contracts/ports/fakes';
import type { FakePorts, FakePortsOverrides } from '@/contracts/ports/fakes';
import type { ResolvedResource } from '@/contracts/ports/safety';
import { ROW_TOKENS, SAFETY_CARD_ACTIONS, SAFETY_TEMPLATE_IDS } from '@/contracts/safetyCards';
import type { PlaceholderKind, SafetyTemplateId } from '@/contracts/safetyCards';
import { TEST_IDS } from '@/contracts/testIds';
import { AMBER_UNDISCLOSED_ANSWERS, DAY0, FIXTURE_SUPPORTER, GREEN_ANSWERS, RED_ANSWERS } from '@/contracts/testing/fixtures';
import { renderWithPorts } from '@/contracts/testing/renderWithPorts';
import type { CountryCode, SafetyAnswers } from '@/contracts/types';
import { BODY_CHECK_CONTENT, BUNDLED_REGISTRY, BUNDLED_TRIAGE_CONFIG, plainLine, safetyRules, safetyTemplate } from '@/domain/safety';

import { HelpContent } from '../help/HelpContent';
import { buildCardButtons, regionLinks, splitRows } from '../safety/actions';
import type { CardButton } from '../safety/actions';
import { BodyCheckForm, BodyCheckResult } from '../safety/BodyCheck';
import { ResultCardView, SafetyTemplateView } from '../safety/SafetyTemplateView';
import { Themed } from './testkit';

const COUNTRIES: CountryCode[] = ['US', 'GB', 'CA', 'AU', 'ZZ'];

/** Fake ports whose safety kit answers with the real rules over the real bundled content, and whose copy is ui.json. */
function realPorts(overrides: FakePortsOverrides = {}): FakePorts {
  const copy: UiKitCopy = uiCopy;
  const ports = createFakePorts({ ...overrides, ports: { copy } });
  const kit = ports.safety;
  kit.setRegistry(BUNDLED_REGISTRY);
  kit.template = (id) => safetyTemplate(id);
  kit.bodyCheck = () => BODY_CHECK_CONTENT;
  kit.plainLine = (lineId) => plainLine(lineId);
  kit.resultCards = (input) => safetyRules.composeResultCards(input);
  kit.resolve = (kind, options = {}) =>
    safetyRules.resolveResource(kind, {
      registry: kit.registry(),
      region: options.region ?? kit.region(),
      supporters: ports.stores.content.get().supporters,
      surface: options.surface ?? 'card',
    });
  kit.renderLine = (wireText, slots = {}, options = {}) =>
    safetyRules.renderLine(wireText, {
      nickname: ports.stores.settings.get().nickname,
      petName: ports.stores.pet.get()?.name ?? null,
      resolve: (kind) => kit.resolve(kind, { region: options.region }),
      ...slots,
    });
  return ports;
}

const settingsFor = (country: CountryCode) => ({ country, subRegion: null });
/** `toHaveTextContent` with a string asks for the whole text: this asks for the text to CONTAIN these characters. */
const containing = (text: string): RegExp => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

/** The buttons the card must show for these actions, computed from the real resolution (the pure half of the kit). */
function expectedButtons(ports: FakePorts, templateId: SafetyTemplateId, surface: 'card' | 'sos'): CardButton[] {
  return buildCardButtons({
    actions: SAFETY_CARD_ACTIONS[templateId],
    gate: 'app',
    copy: ports.copy,
    resolve: (kind) => ports.safety.resolve(kind, { surface }),
    links: regionLinks(ports.safety.registry(), ports.safety.region()),
  });
}

describe.each(COUNTRIES)('every bundled safety template, drawn with the real registry for %s', (country) => {
  it.each(SAFETY_TEMPLATE_IDS)('%s: the exact words, nothing unresolved, every button working or absent, every dialled number on the card', async (templateId) => {
    const ports = realPorts({ settings: settingsFor(country), content: { supporters: [FIXTURE_SUPPORTER] } });
    await renderWithPorts(<SafetyTemplateView cardId={templateId} />, { with: ports, wrapper: Themed });
    const card = screen.getByTestId(TEST_IDS.safety.card(templateId));
    const template = safetyTemplate(templateId);
    expect(template).not.toBeNull();
    if (template === null) return;

    // nothing a person could read as broken: no placeholder, no row token, no stray value
    expect(card).not.toHaveTextContent(/[{}]/);
    expect(card).not.toHaveTextContent(/\bundefined\b|\bnull\b|\[object/);
    if (template.title !== '') expect(within(card).getByRole('header', { name: ports.safety.renderLine(template.title) })).toBeTruthy();

    // every paragraph: a helpline row from the registry entry (or nothing where the region has no such line), else the words as written
    const resolve = (kind: PlaceholderKind): ResolvedResource => ports.safety.resolve(kind);
    const rowsInBody = new Set<PlaceholderKind>();
    for (const paragraph of template.body) {
      for (const part of splitRows(paragraph, ROW_TOKENS)) {
        if ('row' in part) {
          rowsInBody.add(part.row);
          const entry = resolve(part.row).entry;
          const row = within(card).queryByTestId(TEST_IDS.safety.helplineRow(part.row));
          if (entry === null) expect(row).toBeNull();
          else expect(row).toHaveTextContent(containing(`${entry.name}`));
        } else {
          const words = ports.safety.renderLine(part.text);
          expect(words).not.toMatch(/[{}]/);
          expect(within(card).getAllByText(words).length).toBeGreaterThan(0);
        }
      }
    }

    // the buttons: exactly those the real resolution gives, in the spec's order
    const surface = templateId === 'safety.tonight' || templateId === 'safety.tonight.withdrawal_risk' ? 'sos' : 'card';
    const buttons = expectedButtons(ports, templateId, surface);
    const drawn = within(card).queryAllByTestId(/^(card-action-|stopping-now-understand$)/).map((element) => element.props.testID as string);
    expect(drawn).toHaveLength(buttons.length);
    for (const button of buttons) {
      if (button.type !== 'call' && button.type !== 'text') continue;
      // a person can read the number a button dials: in the button itself (the emergency number), in the line's
      // registry row (a helpline), or it is their own contact (the support person)
      if (button.kind === 'support_person') continue;
      expect(card).toHaveTextContent(containing(button.number));
      if (button.kind !== 'emergency') {
        const rows = within(card).getAllByTestId(TEST_IDS.safety.helplineRow(button.kind));
        expect(rows).toHaveLength(1);
        expect(rows[0]).toHaveTextContent(containing(button.number));
      }
    }
    // no card has two rows for one line
    const rowIds = within(card).queryAllByTestId(/^helpline-row-/).map((element) => element.props.testID as string);
    expect(new Set(rowIds).size).toBe(rowIds.length);
  });

  it('a call button dials what its card shows: pressing each one hands the dialler that number', async () => {
    const ports = realPorts({ settings: settingsFor(country) });
    await renderWithPorts(<SafetyTemplateView cardId="safety.before_you_stop" />, { with: ports, wrapper: Themed });
    const button = expectedButtons(ports, 'safety.before_you_stop', 'card').find((candidate) => candidate.type === 'call');
    if (button === undefined || button.type !== 'call') {
      // no alcohol helpline in this region: the stated fallback, or nothing, but never a dead call button
      expect(screen.queryByTestId(TEST_IDS.safety.action('call:alcohol_helpline'))).toBeNull();
      return;
    }
    await fireEvent.press(screen.getByTestId(TEST_IDS.safety.action('call:alcohol_helpline')));
    expect(ports.dialer.links()).toEqual([`tel:${button.number.replace(/[^+0-9]/g, '')}`]);
  });
});

describe('the result cards of the safety check, composed by the real triage and drawn by the kit', () => {
  const CASES: [string, SafetyAnswers][] = [
    ['green', GREEN_ANSWERS],
    ['amber (an undisclosed amount)', AMBER_UNDISCLOSED_ANSWERS],
    ['red (withdrawal risk)', RED_ANSWERS],
    ['pregnancy', { ...GREEN_ANSWERS, pregnantOrTrying: 'yes' }],
    ['withdrawal risk and pregnancy', { ...RED_ANSWERS, pregnantOrTrying: 'yes' }],
    ['a seizure condition', { ...GREEN_ANSWERS, seizureCondition: 'yes' }],
  ];

  it.each(CASES)('%s, in every country', async (_name, answers) => {
    for (const country of COUNTRIES) {
      const ports = realPorts({ settings: settingsFor(country), install: 'fresh' });
      const outcome = safetyRules.triage({
        answers,
        config: safetyRules.effectiveTriageConfig(BUNDLED_TRIAGE_CONFIG, null),
        today: DAY0,
        belowPurchaseAge: false,
        latched: { loggedHeavyDaily: false, heavyBudget: false },
      });
      const cards = ports.safety.resultCards({ outcome, answers });
      expect(cards.map((card) => card.id)).toEqual(outcome.cards);
      for (const card of cards) {
        const view = await renderWithPorts(<ResultCardView card={card} />, { with: ports, wrapper: Themed });
        const drawn = screen.getByTestId(TEST_IDS.onboarding.resultCard(card.id));
        expect(drawn).not.toHaveTextContent(/[{}]/);
        expect(drawn).not.toHaveTextContent(/\bundefined\b|\bnull\b/);
        for (const paragraph of card.body) expect(within(drawn).getAllByText(ports.safety.renderLine(paragraph)).length).toBeGreaterThan(0);
        // R-TRI-11: a result card never labels the person
        expect(drawn).not.toHaveTextContent(/you are dependent|you're dependent|addict|alcoholic/i);
        const call = within(drawn).queryByTestId(TEST_IDS.safety.action('call:alcohol_helpline'));
        if (call !== null) {
          const entry = ports.safety.resolve('alcohol_helpline').entry;
          expect(entry).not.toBeNull();
          expect(within(drawn).getByTestId(TEST_IDS.safety.helplineRow('alcohol_helpline'))).toHaveTextContent(containing(entry?.call ?? 'no number'));
        }
        await view.unmount();
      }
    }
  });
});

describe('the body check with the real words (10.5)', () => {
  it('the form asks the real question and lists every sign', async () => {
    const ports = realPorts();
    await renderWithPorts(<BodyCheckForm onSubmit={() => undefined} />, { with: ports, wrapper: Themed });
    const form = screen.getByTestId(TEST_IDS.safety.bodyCheckForm);
    expect(within(form).getByRole('header', { name: BODY_CHECK_CONTENT.question })).toBeTruthy();
    for (const sign of [...BODY_CHECK_CONTENT.emergencySigns, ...BODY_CHECK_CONTENT.milderSigns]) {
      expect(within(form).getByTestId(TEST_IDS.safety.bodyCheckSign(sign.id))).toHaveTextContent(containing(sign.label));
    }
    expect(within(form).getByTestId(TEST_IDS.safety.bodyCheckNone)).toHaveTextContent(containing(BODY_CHECK_CONTENT.noneLabel));
    expect(within(form).getByTestId(TEST_IDS.safety.bodyCheckSubmit)).toHaveTextContent(containing(uiCopy.actions.continue));
  });

  it.each(COUNTRIES)('%s: the three outcomes read as written, with the region\'s own names and numbers', async (country) => {
    for (const outcome of ['emergency', 'milder', 'none'] as const) {
      const ports = realPorts({ settings: settingsFor(country) });
      const view = await renderWithPorts(<BodyCheckResult outcome={outcome} />, { with: ports, wrapper: Themed });
      const result = screen.getByTestId(TEST_IDS.safety.bodyCheckResult);
      expect(result).not.toHaveTextContent(/[{}]/);
      if (outcome === 'emergency') expect(within(result).getByTestId(TEST_IDS.safety.card(BODY_CHECK_CONTENT.outcomes.emergencyTemplateId))).toBeTruthy();
      if (outcome === 'milder') {
        expect(within(result).getByText(ports.safety.renderLine(BODY_CHECK_CONTENT.outcomes.milder))).toBeTruthy();
        const urgent = ports.safety.resolve('urgent_advice');
        // [Call {urgent advice}] with its row where the region has such a line; hidden where it has none (10.11)
        expect(within(result).queryAllByTestId(TEST_IDS.safety.action('call:urgent_advice'))).toHaveLength(urgent.call === null ? 0 : 1);
        expect(within(result).queryAllByTestId(TEST_IDS.safety.helplineRow('urgent_advice'))).toHaveLength(urgent.call === null ? 0 : 1);
        expect(within(result).getByTestId(TEST_IDS.safety.action('emergency_signs'))).toHaveTextContent(containing(uiCopy.actions.emergency_signs));
      }
      if (outcome === 'none') expect(within(result).getByText(ports.safety.renderLine(BODY_CHECK_CONTENT.outcomes.none))).toBeTruthy();
      // the app never says "you're fine"
      expect(result).not.toHaveTextContent(/you're fine|you are fine|nothing to worry/i);
      await view.unmount();
    }
  });
});

describe('"Get help now" with the real copy and the real registry (6.1, 10.11)', () => {
  it.each(COUNTRIES)('%s: every row a person may need is there with its number, or its stated fallback', async (country) => {
    const ports = realPorts({ settings: settingsFor(country) });
    await renderWithPorts(<HelpContent />, { with: ports, wrapper: Themed });
    const emergency = ports.safety.resolve('emergency');
    if (emergency.call !== null) expect(screen.getByTestId(TEST_IDS.help.callEmergency)).toHaveTextContent(containing(`Call ${emergency.call}`));
    else {
      // ZZ: the app cannot know the number, so the words stand where the call button would be (10.11), and nothing is pressable there
      const words = screen.getByTestId(TEST_IDS.help.callEmergency);
      expect(words).toHaveTextContent(uiCopy.help.dialLocalEmergency);
      expect(words.props.accessibilityRole).not.toBe('button');
    }
    // "Anywhere: dial your local emergency number." is always shown
    expect(screen.getByTestId(TEST_IDS.help.anywhereLine)).toHaveTextContent(containing(uiCopy.help.anywhere));
    for (const kind of ['crisis_line', 'alcohol_helpline'] as const) {
      const resolved = ports.safety.resolve(kind);
      const row = screen.queryByTestId(TEST_IDS.safety.helplineRow(kind));
      if (resolved.entry === null) expect(row).toBeNull();
      else {
        expect(row).toHaveTextContent(containing(resolved.entry.name));
        if (resolved.entry.call !== null) expect(row).toHaveTextContent(containing(resolved.entry.call));
        // cost and hours come from the entry, never from copy: unverified cost says nothing
        if (resolved.entry.free === null) expect(row).not.toHaveTextContent(/Free|Charges may apply/);
      }
    }
    expect(screen.queryByText(/[{}]/)).toBeNull();
  });

  it('the copy the kit reads is ui.json itself: the fixed strings of the spec arrive unchanged', async () => {
    const ports = realPorts();
    expect(ports.copy).toBe(uiCopy);
    await renderWithPorts(<SafetyTemplateView cardId="crisis.self_harm" />, { with: ports, wrapper: Themed });
    expect(screen.getByTestId(TEST_IDS.safety.lastLine)).toHaveTextContent("No person is reading this, and this app can't send help.");
  });
});
