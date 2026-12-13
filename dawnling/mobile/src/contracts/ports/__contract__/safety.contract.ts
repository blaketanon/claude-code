// Contract suites for placeholder resolution (spec 10.11) and for the bound `SafetyKit`. What a card shows
// when a number exists, when it does not, and what a button is called must be the same against the fake and
// against the real rules, or a screen test proves nothing about the app.
//
//   resolveResourceContract('domain-safety', safetyRules.resolveResource);
//   safetyKitContract('services', { create: () => createServicePorts(deps).safety });
import { FIRST_LINE_ID_BY_CATEGORY, GENERIC_SAFE_LINE_ID, MEDICAL_ROUTING_LINE_ID, RISK_CATEGORIES } from '../../generated/protocol/safety';
import { SAFETY_TEMPLATE_IDS, STOPPING_NOW_GENERIC_ID } from '../../safetyCards';
import { FIXTURE_SUPPORTER, TEST_REGISTRY, testId } from '../../testing/fixtures';
import type { Registry, Supporter } from '../../types';
import type { ResolveContext, ResolveResource } from '../rules';
import type { Region, SafetyKit } from '../safety';

const region = (country: Region['country'], subRegion: string | null = null): Region => ({ country, subRegion });
const context = (where: Region, extra: Partial<ResolveContext> = {}): ResolveContext => ({
  registry: TEST_REGISTRY,
  region: where,
  supporters: [],
  surface: 'card',
  ...extra,
});

/** The fallback words of the 10.11 table: what replaces a placeholder when nothing resolves. */
export const PLACEHOLDER_FALLBACK_WORDS = {
  emergency: 'your local emergency number',
  crisis_line: 'a crisis line',
  youth: 'a crisis line',
  alcohol_helpline: 'a local alcohol service',
  urgent_advice: 'your doctor or local urgent care',
  violence: 'a helpline',
  support_person: 'someone you trust',
} as const;

export function resolveResourceContract(name: string, resolve: ResolveResource): void {
  describe(`ResolveResource contract (10.11): ${name}`, () => {
    it('emergency resolves to the NUMBER; every other registry kind to the entry NAME, with the number to dial beside it', () => {
      expect(resolve('emergency', context(region('GB')))).toMatchObject({ kind: 'emergency', text: '555-0110', call: '555-0110', fallback: null, entry: { id: 'gb-emergency' } });
      expect(resolve('crisis_line', context(region('GB')))).toMatchObject({ text: 'Test crisis line (GB)', call: '555-0111', sms: null, fallback: null });
      expect(resolve('crisis_line', context(region('AU')))).toMatchObject({ text: 'Test crisis line (AU)', call: '555-0131', sms: '555-0132' });
      expect(resolve('urgent_advice', context(region('GB')))).toMatchObject({ text: 'Test urgent advice (GB)', call: '555-0114' });
      expect(resolve('violence', context(region('US')))).toMatchObject({ text: 'Test violence line (US)', call: '555-0103' });
      expect(resolve('youth', context(region('GB')))).toMatchObject({ kind: 'youth', text: 'Test youth line (GB)', entry: { kind: 'youth' } });
    });

    it('uses the entry of the declared sub-region first, and never an entry limited to another sub-region', () => {
      expect(resolve('alcohol_helpline', context(region('GB', 'GB-SCT')))).toMatchObject({ call: '555-0113', entry: { id: 'gb-alcohol-sct' } });
      expect(resolve('alcohol_helpline', context(region('GB', 'GB-WLS')))).toMatchObject({ call: '555-0112', entry: { id: 'gb-alcohol' } });
      expect(resolve('alcohol_helpline', context(region('CA', 'CA-ON')))).toMatchObject({ call: '555-0122' });
      expect(resolve('alcohol_helpline', context(region('CA', 'CA-BC')))).toMatchObject({
        text: PLACEHOLDER_FALLBACK_WORDS.alcohol_helpline, entry: null, call: null, fallback: { type: 'find_service', url: 'https://example.invalid/helplines' },
      });
    });

    it('a region with no youth entry shows its crisis line on the under-18 card (kind stays youth)', () => {
      const resolved = resolve('youth', context(region('CA')));
      expect(resolved).toMatchObject({ kind: 'youth', text: 'Test crisis line (CA)', call: '555-0121', sms: '555-0121', fallback: null });
      expect(resolved.entry?.kind).toBe('crisis_line');
      expect(resolve('youth', context(region('ZZ')))).toMatchObject({
        text: PLACEHOLDER_FALLBACK_WORDS.youth, entry: null, call: null, sms: null, fallback: { type: 'find_helpline', url: 'https://example.invalid/helplines' },
      });
    });

    it('a missing target is replaced or hidden, never dead: the fallbacks of the 10.11 table', () => {
      expect(resolve('emergency', context(region('ZZ')))).toMatchObject({ text: PLACEHOLDER_FALLBACK_WORDS.emergency, call: null, fallback: { type: 'dial_local_emergency_text' } });
      expect(resolve('crisis_line', context(region('ZZ')))).toMatchObject({ text: PLACEHOLDER_FALLBACK_WORDS.crisis_line, fallback: { type: 'find_helpline', url: 'https://example.invalid/helplines' } });
      expect(resolve('alcohol_helpline', context(region('ZZ')))).toMatchObject({ fallback: { type: 'find_service', url: 'https://example.invalid/helplines' } });
      expect(resolve('urgent_advice', context(region('US')))).toMatchObject({ text: PLACEHOLDER_FALLBACK_WORDS.urgent_advice, fallback: { type: 'hidden' } });
      expect(resolve('violence', context(region('CA')))).toMatchObject({ text: PLACEHOLDER_FALLBACK_WORDS.violence, fallback: { type: 'hidden' } });
      // The treatment finder is preferred for [Find a service] where the region has one.
      const us = context(region('US'), { registry: { ...TEST_REGISTRY, regions: { ...TEST_REGISTRY.regions, US: TEST_REGISTRY.regions.US.filter((entry) => entry.kind !== 'alcohol_helpline') } } });
      expect(resolve('alcohol_helpline', us)).toMatchObject({ fallback: { type: 'find_service', url: 'https://example.invalid/us/treatment' } });
    });

    it('a region without a directory of its own borrows the international one for [Find a helpline]', () => {
      const bare: Registry = {
        ...TEST_REGISTRY,
        regions: { ...TEST_REGISTRY.regions, AU: TEST_REGISTRY.regions.AU.filter((entry) => entry.kind === 'emergency') },
      };
      expect(resolve('crisis_line', context(region('AU'), { registry: bare }))).toMatchObject({ call: null, fallback: { type: 'find_helpline', url: 'https://example.invalid/helplines' } });
      const none: Registry = { ...bare, regions: { ...bare.regions, ZZ: [] } };
      expect(resolve('crisis_line', context(region('AU'), { registry: none }))).toMatchObject({ fallback: { type: 'find_helpline', url: null } });
    });

    it('the support person is the first supporter with a phone; a missing one is hidden on a card and [Add a person] in SOS', () => {
      const noPhone: Supporter = { id: testId(7001), label: 'my neighbour', phone: null, prefers: 'call' };
      const supporters = [noPhone, FIXTURE_SUPPORTER];
      expect(resolve('support_person', context(region('GB'), { supporters }))).toMatchObject({
        text: 'my sister', call: '555-0142', sms: '555-0142', fallback: null, entry: null, supporter: { id: FIXTURE_SUPPORTER.id },
      });
      expect(resolve('support_person', context(region('GB'), { supporters: [noPhone] }))).toMatchObject({ text: PLACEHOLDER_FALLBACK_WORDS.support_person, call: null, fallback: { type: 'hidden' } });
      expect(resolve('support_person', context(region('GB'), { supporters: [], surface: 'sos' }))).toMatchObject({ call: null, fallback: { type: 'add_person' } });
    });
  });
}

export interface SafetyKitContractOptions {
  /** A kit whose declared region is GB or any other; the assertions below use only what every registry and region share. */
  create: () => SafetyKit | Promise<SafetyKit>;
}

export function safetyKitContract(name: string, options: SafetyKitContractOptions): void {
  describe(`SafetyKit contract (10.6, 10.11): ${name}`, () => {
    it('knows every plain-voice line the protocol names, and answers null for any other id', async () => {
      const kit = await options.create();
      for (const category of RISK_CATEGORIES) expect(kit.plainLine(FIRST_LINE_ID_BY_CATEGORY[category])).toMatchObject({ id: FIRST_LINE_ID_BY_CATEGORY[category] });
      expect(kit.plainLine(GENERIC_SAFE_LINE_ID)).not.toBeNull();
      expect(kit.plainLine(MEDICAL_ROUTING_LINE_ID)).not.toBeNull();
      expect(kit.plainLine('self_harm.follow.1')).not.toBeNull();
      expect(kit.plainLine('no.such.line')).toBeNull();
      expect(kit.plainLine('cairnlet.arrival.1')).toBeNull();
    });

    it('resolves every template id and nothing else (the bare safety.stopping_now is not a template)', async () => {
      const kit = await options.create();
      for (const id of SAFETY_TEMPLATE_IDS) expect(kit.template(id)).toMatchObject({ id });
      expect(kit.template(STOPPING_NOW_GENERIC_ID)).toBeNull();
      expect(kit.template('no.such.template')).toBeNull();
    });

    it('renders wire text for another region when asked, with the same words `resolve` gives for it', async () => {
      const kit = await options.create();
      const zz: Region = { country: 'ZZ', subRegion: null };
      const emergency = kit.resolve('emergency', { region: zz });
      expect(emergency.fallback).toEqual({ type: 'dial_local_emergency_text' });
      expect(kit.renderLine('Please call {emergency}.', {}, { region: zz })).toBe(`Please call ${emergency.text}.`);
      expect(kit.renderLine('Please call {emergency}.')).toBe(`Please call ${kit.resolve('emergency').text}.`);
    });

    it('drops the nickname slot with its comma when there is no nickname to show, and never leaves a raw slot', async () => {
      const kit = await options.create();
      const rendered = kit.renderLine('I am here, {{name}}. You said: {reason}.', { reason: 'my mornings' });
      expect(rendered).not.toMatch(/[{}]/);
      expect(rendered).toContain('"my mornings"');
    });
  });
}
