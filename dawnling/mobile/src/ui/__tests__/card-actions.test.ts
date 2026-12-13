// From a template's action list to drawable buttons (spec 10.6, 10.11 placeholder table, 6.1 gates): a call
// or text whose target is missing becomes its stated fallback or disappears; a gated action is left out;
// nothing is ever returned that would be a dead button.
import * as fc from 'fast-check';

import { createFakePorts } from '@/contracts/ports/fakes';
import { CARD_ACTION_GATES, RESULT_CARD_ACTIONS, ROW_TOKENS, SAFETY_CARD_ACTIONS, SAFETY_TEMPLATE_IDS, isCardActionAvailable } from '@/contracts/safetyCards';
import type { CardActionId } from '@/contracts/safetyCards';
import type { RootGate } from '@/contracts/selectors';
import { FIXTURE_SUPPORTER, TEST_REGISTRY } from '@/contracts/testing/fixtures';
import type { CountryCode } from '@/contracts/types';

import { buildCardButtons, fillTarget, findEntry, helplineRowsAboveButtons, regionLinks, splitRows } from '../safety/actions';
import type { CardButton } from '../safety/actions';

const GATES: RootGate[] = ['loading', 'recovery', 'blocked', 'locked', 'age_recheck', 'onboarding', 'app'];
const COUNTRIES: CountryCode[] = ['US', 'GB', 'CA', 'AU', 'ZZ'];
const ALL_ACTIONS: CardActionId[] = [...new Set([...Object.values(SAFETY_CARD_ACTIONS).flat(), ...Object.values(RESULT_CARD_ACTIONS).flat(), 'add_person' as const])];

function build(actions: readonly CardActionId[], options: { country?: CountryCode; gate?: RootGate; surface?: 'card' | 'sos'; supporter?: boolean; smsDraft?: string } = {}): CardButton[] {
  const ports = createFakePorts({
    settings: { country: options.country ?? 'GB', subRegion: null },
    content: { supporters: options.supporter ? [FIXTURE_SUPPORTER] : [] },
  });
  const region = ports.safety.region();
  return buildCardButtons({
    actions,
    gate: options.gate ?? 'app',
    copy: ports.copy,
    resolve: (kind) => ports.safety.resolve(kind, { surface: options.surface ?? 'card' }),
    links: regionLinks(ports.safety.registry(), region),
    smsDraft: options.smsDraft,
  });
}
const ids = (buttons: CardButton[]): string[] => buttons.map((button) => button.id);

describe('buildCardButtons', () => {
  it('keeps the spec order and labels each call with ResolvedResource.text: the emergency NUMBER, a helpline\'s NAME, the supporter\'s label', () => {
    const buttons = build(SAFETY_CARD_ACTIONS['crisis.self_harm'], { supporter: true });
    expect(ids(buttons)).toEqual(['call:crisis_line', 'call:emergency', 'call:support_person', 'open_safety_plan', 'im_okay']);
    // The label names the line; the number it dials is `number` (and is shown in the helpline row).
    expect(buttons[0]).toEqual({ type: 'call', id: 'call:crisis_line', kind: 'crisis_line', label: 'Call Test crisis line (GB)', number: '555-0111' });
    expect(buttons[1]).toEqual({ type: 'call', id: 'call:emergency', kind: 'emergency', label: 'Call 555-0110', number: '555-0110' });
    expect(buttons[2]).toMatchObject({ type: 'call', label: 'Call my sister', number: '555-0142' });
    expect(buttons[4]).toEqual({ type: 'fixed', id: 'im_okay', label: "I'm okay — this isn't about me right now" });
  });

  it('adds a text button only where the entry has a text route, labelled with the same name as the call button', () => {
    expect(ids(build(['call:crisis_line', 'text:crisis_line'], { country: 'GB' }))).toEqual(['call:crisis_line']);
    const australian = build(['call:crisis_line', 'text:crisis_line'], { country: 'AU' });
    expect(australian).toEqual([
      { type: 'call', id: 'call:crisis_line', kind: 'crisis_line', label: 'Call Test crisis line (AU)', number: '555-0131' },
      { type: 'text', id: 'text:crisis_line', kind: 'crisis_line', label: 'Text Test crisis line (AU)', number: '555-0132', body: null },
    ]);
  });

  it('every call and text label is "Call / Text {ResolvedResource.text}", in every region, and never holds a helpline\'s number', () => {
    const kinds = ['crisis_line', 'alcohol_helpline', 'urgent_advice', 'violence', 'youth'] as const;
    for (const country of COUNTRIES) {
      const ports = createFakePorts({ settings: { country, subRegion: null } });
      const buttons = build([...kinds.map((kind) => `call:${kind}` as const), 'text:crisis_line', 'text:youth'], { country });
      for (const button of buttons) {
        if (button.type !== 'call' && button.type !== 'text') continue;
        const resolved = ports.safety.resolve(button.kind);
        expect([country, button.id, button.label]).toEqual([country, button.id, `${button.type === 'call' ? 'Call' : 'Text'} ${resolved.text}`]);
        expect(button.label).toContain(resolved.entry?.name);
        expect(button.label).not.toContain(button.number);
        expect(button.number).toBe(button.type === 'call' ? resolved.call : resolved.sms);
      }
    }
  });

  it('{youth line} in a region with no youth entry (CA, AU): the crisis line stands in, with its call and text buttons', () => {
    for (const [country, call, sms] of [['CA', '555-0121', '555-0121'], ['AU', '555-0131', '555-0132']] as const) {
      expect(build(['call:youth', 'text:youth'], { country })).toEqual([
        { type: 'call', id: 'call:youth', kind: 'youth', label: `Call Test crisis line (${country})`, number: call },
        { type: 'text', id: 'text:youth', kind: 'youth', label: `Text Test crisis line (${country})`, number: sms, body: null },
      ]);
    }
    // Where the region has a youth line, that line is the one named and dialled.
    expect(build(['call:youth', 'text:youth'], { country: 'US' })).toEqual([
      { type: 'call', id: 'call:youth', kind: 'youth', label: 'Call Test youth line (US)', number: '555-0104' },
      { type: 'text', id: 'text:youth', kind: 'youth', label: 'Text Test youth line (US)', number: '555-0104', body: null },
    ]);
  });

  it('{emergency} with no entry: the words "Dial your local emergency number" in place of the button, once', () => {
    const buttons = build(['call:emergency', 'call:emergency'], { country: 'ZZ' });
    expect(buttons).toEqual([{ type: 'note', id: 'dial_local_emergency', text: 'Dial your local emergency number' }]);
  });

  it('{crisis line} and {youth line} with no entry: one [Find a helpline] for call and text together', () => {
    const buttons = build(['call:crisis_line', 'text:crisis_line', 'call:youth', 'text:youth'], { country: 'ZZ' });
    expect(buttons).toEqual([{ type: 'link', id: 'find_helpline', label: 'Find a helpline', url: 'https://example.invalid/helplines' }]);
  });

  it('{alcohol helpline} with no entry: [Find a service] (treatment finder, else the directory)', () => {
    expect(build(['call:alcohol_helpline'], { country: 'CA' })).toEqual([
      { type: 'link', id: 'find_service', label: 'Find a service', url: findEntry(TEST_REGISTRY, { country: 'CA', subRegion: null }, 'directory')?.url },
    ]);
    expect(regionLinks(TEST_REGISTRY, { country: 'US', subRegion: null }).service).toBe('https://example.invalid/us/treatment');
  });

  it('{urgent advice} and {violence line} with no entry: the button is hidden', () => {
    expect(build(['call:urgent_advice', 'call:violence'], { country: 'US' }).map((button) => button.id)).toEqual(['call:violence']);
    expect(build(['call:urgent_advice', 'call:violence'], { country: 'ZZ' })).toEqual([]);
  });

  it('{support person} with nobody set: hidden on a card, [Add a person] on the SOS surface', () => {
    expect(build(['call:support_person', 'text:support_person', 'done'])).toEqual([{ type: 'fixed', id: 'done', label: 'Done' }]);
    expect(ids(build(['call:support_person', 'text:support_person', 'done'], { surface: 'sos' }))).toEqual(['add_person', 'done']);
    // ... and not even there where the gate forbids the People screen.
    expect(ids(build(['call:support_person', 'done'], { surface: 'sos', gate: 'age_recheck' }))).toEqual(['done']);
  });

  it('gives the text to the support person its editable draft, and no other text one', () => {
    const buttons = build(['text:support_person', 'text:crisis_line'], { supporter: true, country: 'US', smsDraft: 'Hey — having a rough moment. Got a few minutes to talk?' });
    expect(buttons[0]).toMatchObject({ type: 'text', label: 'Text my sister', body: 'Hey — having a rough moment. Got a few minutes to talk?' });
    expect(buttons[1]).toMatchObject({ type: 'text', id: 'text:crisis_line', label: 'Text Test crisis line (US)', number: '555-0101', body: null });
  });

  it.each(GATES)('at the %s gate keeps exactly the fixed actions isCardActionAvailable allows', (gate) => {
    const fixed = (Object.keys(CARD_ACTION_GATES) as (keyof typeof CARD_ACTION_GATES)[]).filter((action) => action !== 'find_helpline' && action !== 'find_service');
    const shown = ids(build(fixed, { gate }));
    expect(shown).toEqual(fixed.filter((action) => isCardActionAvailable(action, gate)));
  });

  it('never drops a call or text because of the gate (R-AGE-3 leaves Help working)', () => {
    for (const gate of GATES) {
      expect(ids(build(['call:emergency', 'call:crisis_line', 'call:alcohol_helpline'], { gate }))).toEqual(['call:emergency', 'call:crisis_line', 'call:alcohol_helpline']);
    }
  });

  it('property: for any actions, region, gate and surface, every button can act and none repeats', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...ALL_ACTIONS), { maxLength: 12 }),
        fc.constantFrom(...COUNTRIES),
        fc.constantFrom(...GATES),
        fc.constantFrom('card' as const, 'sos' as const),
        fc.boolean(),
        (actions, country, gate, surface, supporter) => {
          const buttons = build(actions, { country, gate, surface, supporter });
          expect(new Set(ids(buttons)).size).toBe(buttons.length);
          for (const button of buttons) {
            if (button.type === 'call' || button.type === 'text') expect(button.number).not.toBe('');
            if (button.type === 'link') expect(button.url).toMatch(/^https:\/\//);
            if (button.type === 'fixed') expect(isCardActionAvailable(button.id, gate)).toBe(true);
            if (button.type !== 'note') expect(button.label).not.toMatch(/[{}]/);
          }
        }
      ),
      { numRuns: 300 }
    );
  });

  it('every template, under every region, yields buttons without a leftover placeholder', () => {
    for (const templateId of SAFETY_TEMPLATE_IDS) {
      for (const country of COUNTRIES) {
        for (const button of build(SAFETY_CARD_ACTIONS[templateId], { country })) {
          expect('label' in button ? button.label : button.text).not.toMatch(/[{}]/);
        }
      }
    }
  });
});

describe('placeholders and helpline rows in running copy', () => {
  it('fillTarget fills the one slot, once: braces in a supporter\'s own label are shown as typed', () => {
    expect(fillTarget('Call {target}', '999')).toBe('Call 999');
    expect(fillTarget('Done', '999')).toBe('Done');
    expect(fillTarget('Call {target}', 'my {target} sister')).toBe('Call my {target} sister');
  });

  it('splitRows turns a row token into a row and keeps the words around it', () => {
    expect(splitRows('{crisis line row}', ROW_TOKENS)).toEqual([{ row: 'crisis_line' }]);
    expect(splitRows('Plain words.', ROW_TOKENS)).toEqual([{ text: 'Plain words.' }]);
    expect(splitRows('Before {violence line row} after', ROW_TOKENS)).toEqual([{ text: 'Before ' }, { row: 'violence' }, { text: ' after' }]);
    expect(splitRows('{youth line row}{crisis line row}', ROW_TOKENS)).toEqual([{ row: 'youth' }, { row: 'crisis_line' }]);
    // The inline number placeholder is not a row.
    expect(splitRows('Call {crisis line} now.', ROW_TOKENS)).toEqual([{ text: 'Call {crisis line} now.' }]);
  });

  it('findEntry prefers the sub-region entry and falls back to the country-wide one', () => {
    expect(findEntry(TEST_REGISTRY, { country: 'GB', subRegion: 'GB-SCT' }, 'alcohol_helpline')?.id).toBe('gb-alcohol-sct');
    expect(findEntry(TEST_REGISTRY, { country: 'GB', subRegion: 'GB-WLS' }, 'alcohol_helpline')?.id).toBe('gb-alcohol');
    expect(findEntry(TEST_REGISTRY, { country: 'CA', subRegion: null }, 'alcohol_helpline')).toBeNull();
    expect(findEntry(TEST_REGISTRY, { country: 'CA', subRegion: 'CA-ON' }, 'alcohol_helpline')?.id).toBe('ca-alcohol-on');
  });
});

describe('helplineRowsAboveButtons: a helpline button names the line, so its registry row must be on the card (10.11)', () => {
  const HELPLINE_KINDS = ['crisis_line', 'alcohol_helpline', 'urgent_advice', 'violence', 'youth'] as const;
  type RowKind = (typeof HELPLINE_KINDS)[number];
  /** The kinds whose row token a real template places in its own words (10.6): the three of ROW_TOKENS. */
  const rowKinds = Object.keys(ROW_TOKENS) as RowKind[];

  it('a kind whose row the card does not place gets it above its first button; the emergency number and the support person never do', () => {
    const ports = createFakePorts({ settings: { country: 'GB', subRegion: null }, content: { supporters: [FIXTURE_SUPPORTER] } });
    const resolve = (kind: Parameters<typeof ports.safety.resolve>[0]) => ports.safety.resolve(kind);
    const buttons = build(['call:emergency', 'call:support_person', 'call:alcohol_helpline', 'call:urgent_advice', 'call:crisis_line', 'done'], { supporter: true });
    const rows = helplineRowsAboveButtons(buttons, new Set(), resolve);
    expect([...rows.keys()]).toEqual(['call:alcohol_helpline', 'call:urgent_advice', 'call:crisis_line']);
    expect(rows.get('call:alcohol_helpline')?.call).toBe('555-0112');
    expect(rows.get('call:urgent_advice')?.name).toBe('Test urgent advice (GB)');
    // the card's own words already place the crisis-line row: it is not drawn a second time
    expect([...helplineRowsAboveButtons(buttons, new Set(['crisis_line']), resolve).keys()]).toEqual(['call:alcohol_helpline', 'call:urgent_advice']);
  });

  it('one row per line: a call and a text button of the same kind share the row above the first of them', () => {
    const ports = createFakePorts({ settings: { country: 'AU', subRegion: null } });
    const buttons = build(['call:crisis_line', 'text:crisis_line'], { country: 'AU' });
    expect(ids(buttons)).toEqual(['call:crisis_line', 'text:crisis_line']);
    expect([...helplineRowsAboveButtons(buttons, new Set(), (kind) => ports.safety.resolve(kind)).keys()]).toEqual(['call:crisis_line']);
  });

  it('for every template and result card, in every region: each helpline that has a button has exactly one row, in the body or above the button', () => {
    const cards: [string, readonly CardActionId[]][] = [...Object.entries(SAFETY_CARD_ACTIONS), ...Object.entries(RESULT_CARD_ACTIONS).map(([id, actions]): [string, readonly CardActionId[]] => [`result.${id}`, actions])];
    for (const country of COUNTRIES) {
      const ports = createFakePorts({ settings: { country, subRegion: null } });
      const resolve = (kind: Parameters<typeof ports.safety.resolve>[0]) => ports.safety.resolve(kind);
      for (const [cardId, actions] of cards) {
        const buttons = build(actions, { country });
        // As a real template is written: the row tokens of the kinds this card has a button for stand in its body.
        const inBody = new Set(rowKinds.filter((kind) => actions.includes(`call:${kind}`)));
        const rows = helplineRowsAboveButtons(buttons, inBody, resolve);
        for (const kind of HELPLINE_KINDS) {
          const hasButton = buttons.some((button) => (button.type === 'call' || button.type === 'text') && button.kind === kind);
          const above = [...rows.keys()].filter((id) => id.endsWith(`:${kind}`));
          const expected = hasButton && !inBody.has(kind) ? 1 : 0;
          expect([country, cardId, kind, above.length]).toEqual([country, cardId, kind, expected]);
          for (const id of above) expect(rows.get(id)).toBe(resolve(kind).entry);
        }
        expect([...rows.keys()].some((id) => id.endsWith(':emergency') || id.endsWith(':support_person'))).toBe(false);
      }
    }
  });
});
