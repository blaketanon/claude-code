// `resolveResource(kind, region)` for EVERY region x kind, including ZZ and every sub-region (spec 10.11).
import { COUNTRY_CODES, SUB_REGION_CODES } from '@/contracts/generated/protocol/common';
import { PLACEHOLDER_FALLBACK_WORDS, resolveResourceContract } from '@/contracts/ports/__contract__';
import type { ResolveContext } from '@/contracts/ports/rules';
import type { Region, ResolvedResource } from '@/contracts/ports/safety';
import { PLACEHOLDER_TOKENS } from '@/contracts/safetyCards';
import type { PlaceholderKind } from '@/contracts/safetyCards';
import { FIXTURE_SUPPORTER, TEST_REGISTRY, testId } from '@/contracts/testing/fixtures';
import type { CountryCode, Registry, Supporter } from '@/contracts/types';

import { BUNDLED_REGISTRY, PLACEHOLDER_FALLBACK_TEXT, safetyRules } from '../index';

const KINDS = Object.keys(PLACEHOLDER_TOKENS) as PlaceholderKind[];
const REGISTRY_KINDS = KINDS.filter((kind) => kind !== 'support_person') as Exclude<PlaceholderKind, 'support_person'>[];
const FINDAHELPLINE = 'https://findahelpline.com/';

/** Every declarable region: each country with no sub-region, and with each of its sub-regions. */
const ALL_REGIONS: Region[] = COUNTRY_CODES.flatMap((country) => [
  { country, subRegion: null },
  ...SUB_REGION_CODES[country].map((subRegion) => ({ country, subRegion })),
]);

const resolve = (kind: PlaceholderKind, region: Region, options: Partial<ResolveContext> = {}): ResolvedResource =>
  safetyRules.resolveResource(kind, { registry: BUNDLED_REGISTRY, region, supporters: [], surface: 'card', ...options });
const at = (country: CountryCode, subRegion: string | null = null): Region => ({ country, subRegion });

/** [text, call, sms, fallback] for each kind in a country with no sub-region chosen, on the bundled registry. */
const EXPECTED: Record<CountryCode, Record<Exclude<PlaceholderKind, 'support_person'>, [string, string | null, string | null, ResolvedResource['fallback']]>> = {
  US: {
    emergency: ['911', '911', null, null],
    crisis_line: ['988 Suicide and Crisis Lifeline', '988', '988', null],
    alcohol_helpline: ['SAMHSA National Helpline', '1-800-662-4357', null, null],
    urgent_advice: ['your doctor or local urgent care', null, null, { type: 'hidden' }],
    violence: ['National Domestic Violence Hotline', '1-800-799-7233', null, null],
    // no youth entry yet: the crisis_line rules apply (10.11), so the under-18 card still shows a number
    youth: ['988 Suicide and Crisis Lifeline', '988', '988', null],
  },
  GB: {
    emergency: ['999', '999', null, null],
    crisis_line: ['Samaritans', '116 123', null, null],
    alcohol_helpline: ['Drinkline', '0300 123 1110', null, null],
    urgent_advice: ['NHS 111', '111', null, null],
    violence: ['National Domestic Abuse Helpline', '0808 2000 247', null, null],
    youth: ['Samaritans', '116 123', null, null],
  },
  CA: {
    emergency: ['911', '911', null, null],
    crisis_line: ['9-8-8 Suicide Crisis Helpline', '988', '988', null],
    alcohol_helpline: ['a local alcohol service', null, null, { type: 'find_service', url: FINDAHELPLINE }],
    urgent_advice: ['your doctor or local urgent care', null, null, { type: 'hidden' }],
    violence: ['a helpline', null, null, { type: 'hidden' }],
    youth: ['9-8-8 Suicide Crisis Helpline', '988', '988', null],
  },
  AU: {
    emergency: ['000', '000', null, null],
    crisis_line: ['Lifeline', '13 11 14', '0477 13 11 14', null],
    alcohol_helpline: ['National Alcohol and Other Drug Hotline', '1800 250 015', null, null],
    urgent_advice: ['healthdirect', '1800 022 222', null, null],
    violence: ['a helpline', null, null, { type: 'hidden' }],
    youth: ['Lifeline', '13 11 14', '0477 13 11 14', null],
  },
  ZZ: {
    emergency: ['your local emergency number', null, null, { type: 'dial_local_emergency_text' }],
    crisis_line: ['a crisis line', null, null, { type: 'find_helpline', url: FINDAHELPLINE }],
    alcohol_helpline: ['a local alcohol service', null, null, { type: 'find_service', url: FINDAHELPLINE }],
    urgent_advice: ['your doctor or local urgent care', null, null, { type: 'hidden' }],
    violence: ['a helpline', null, null, { type: 'hidden' }],
    youth: ['a crisis line', null, null, { type: 'find_helpline', url: FINDAHELPLINE }],
  },
};

describe('resolveResource: every region x kind on the bundled registry', () => {
  it('covers every country, every sub-region and every kind', () => {
    expect(ALL_REGIONS).toHaveLength(5 + 51 + 4 + 13 + 8);
    expect(KINDS).toEqual(['emergency', 'crisis_line', 'alcohol_helpline', 'urgent_advice', 'violence', 'youth', 'support_person']);
  });

  describe.each(COUNTRY_CODES.map((country) => [country] as const))('%s', (country) => {
    it.each(REGISTRY_KINDS.map((kind) => [kind] as const))('%s', (kind) => {
      const [text, call, sms, fallback] = EXPECTED[country][kind];
      const resolved = resolve(kind, at(country));
      expect({ kind: resolved.kind, text: resolved.text, call: resolved.call, sms: resolved.sms, fallback: resolved.fallback }).toEqual({ kind, text, call, sms, fallback });
      expect(resolved.supporter).toBeNull();
      expect(resolved.entry === null).toBe(call === null && sms === null);
    });
  });

  it('a sub-region changes nothing except where the registry has an entry limited to it', () => {
    const limited: Record<string, [string, string]> = {
      'GB-SCT': ['Drinkline Scotland', '0800 7314 314'],
      'GB-WLS': ['DAN 24/7 Wales Drug and Alcohol Helpline', '0808 808 2234'],
    };
    for (const region of ALL_REGIONS) {
      for (const kind of REGISTRY_KINDS) {
        const resolved = resolve(kind, region);
        const special = region.subRegion !== null && kind === 'alcohol_helpline' ? limited[region.subRegion] : undefined;
        const [text, call, sms, fallback] = special !== undefined ? [special[0], special[1], null, null] : EXPECTED[region.country][kind];
        expect({ region, kind, text: resolved.text, call: resolved.call, sms: resolved.sms, fallback: resolved.fallback }).toEqual({ region, kind, text, call, sms, fallback });
      }
    }
  });

  it('for every region x kind: a dialable target or a stated fallback, never both and never neither', () => {
    for (const region of ALL_REGIONS) {
      for (const kind of KINDS) {
        for (const surface of ['card', 'sos'] as const) {
          const resolved = resolve(kind, region, { surface });
          const hasTarget = resolved.call !== null || resolved.sms !== null;
          expect({ region, kind, surface, consistent: hasTarget === (resolved.fallback === null) }).toEqual({ region, kind, surface, consistent: true });
          expect(resolved.text.length).toBeGreaterThan(0);
          expect(resolved.text).not.toMatch(/[{}]/);
        }
      }
    }
  });

  it('the emergency number is always present in some form', () => {
    for (const region of ALL_REGIONS) {
      const emergency = resolve('emergency', region);
      if (region.country === 'ZZ') expect(emergency).toMatchObject({ call: null, text: 'your local emergency number', fallback: { type: 'dial_local_emergency_text' } });
      else expect(emergency.call).toMatch(/^(911|999|000)$/);
    }
  });

  it('an entry limited to other sub-regions is never used', () => {
    expect(resolve('alcohol_helpline', at('GB', 'GB-ENG')).entry?.id).toBe('gb-alcohol-drinkline');
    expect(resolve('alcohol_helpline', at('GB', 'GB-NIR')).entry?.id).toBe('gb-alcohol-drinkline');
    expect(resolve('alcohol_helpline', at('GB')).entry?.id).toBe('gb-alcohol-drinkline');
    expect(resolve('alcohol_helpline', at('GB', 'GB-SCT')).entry?.id).toBe('gb-alcohol-drinkline-scotland');
    expect(resolve('alcohol_helpline', at('GB', 'GB-WLS')).entry?.id).toBe('gb-alcohol-dan247');
  });
});

describe('resolveResource: the fallbacks of the 10.11 table', () => {
  it('{crisis line} and {youth line} without an entry: "a crisis line" and [Find a helpline] with the directory link', () => {
    for (const kind of ['crisis_line', 'youth'] as const) {
      expect(resolve(kind, at('ZZ'))).toEqual({ kind, text: 'a crisis line', entry: null, supporter: null, call: null, sms: null, fallback: { type: 'find_helpline', url: FINDAHELPLINE } });
    }
  });

  it('{youth line} without a youth entry: "the crisis_line rules above apply", so the region\'s crisis line stands in with its call and text routes', () => {
    // No bundled region has a youth entry yet. Wherever there is a crisis line the under-18 card shows it: a number, never only a web link.
    for (const country of ['US', 'GB', 'CA', 'AU'] as const) {
      expect(BUNDLED_REGISTRY.regions[country].some((entry) => entry.kind === 'youth')).toBe(false);
      const crisis = resolve('crisis_line', at(country));
      const youth = resolve('youth', at(country));
      expect(youth).toEqual({ ...crisis, kind: 'youth' });
      expect(youth.entry?.kind).toBe('crisis_line');
      expect(youth.call).not.toBeNull();
      expect(youth.fallback).toBeNull();
    }
    // a real youth entry wins over the crisis line; the crisis line is used only when the youth entry is missing or has no number
    const onTest = (registry: Registry, country: CountryCode): ResolvedResource => safetyRules.resolveResource('youth', { registry, region: at(country), supporters: [], surface: 'card' });
    expect(onTest(TEST_REGISTRY, 'US').entry?.id).toBe('us-youth');
    expect(onTest(TEST_REGISTRY, 'CA')).toMatchObject({ kind: 'youth', text: 'Test crisis line (CA)', call: '555-0121', sms: '555-0121', fallback: null });
    expect(onTest(TEST_REGISTRY, 'AU')).toMatchObject({ kind: 'youth', text: 'Test crisis line (AU)', call: '555-0131', sms: '555-0132', fallback: null });
    const linkOnlyYouth: Registry = {
      ...TEST_REGISTRY,
      regions: { ...TEST_REGISTRY.regions, US: TEST_REGISTRY.regions.US.map((entry) => (entry.kind === 'youth' ? { ...entry, call: null, sms: null, url: 'https://example.invalid/youth' } : entry)) },
    };
    expect(onTest(linkOnlyYouth, 'US').entry?.id).toBe('us-crisis');
    // neither a youth line nor a crisis line: the words and [Find a helpline]
    const neither: Registry = { ...TEST_REGISTRY, regions: { ...TEST_REGISTRY.regions, CA: TEST_REGISTRY.regions.CA.filter((entry) => entry.kind !== 'crisis_line') } };
    expect(onTest(neither, 'CA')).toMatchObject({ text: 'a crisis line', entry: null, call: null, sms: null, fallback: { type: 'find_helpline', url: 'https://example.invalid/helplines' } });
  });

  it('{alcohol helpline} without an entry: "a local alcohol service" and [Find a service] (treatment finder, else directory)', () => {
    expect(resolve('alcohol_helpline', at('CA', 'CA-ON'))).toMatchObject({ text: 'a local alcohol service', fallback: { type: 'find_service', url: FINDAHELPLINE } });
    const usWithoutHelpline: Registry = { ...BUNDLED_REGISTRY, regions: { ...BUNDLED_REGISTRY.regions, US: BUNDLED_REGISTRY.regions.US.filter((entry) => entry.kind !== 'alcohol_helpline') } };
    expect(resolve('alcohol_helpline', at('US', 'US-TX'), { registry: usWithoutHelpline }).fallback).toEqual({ type: 'find_service', url: 'https://findtreatment.gov/' });
  });

  it('{urgent advice} and {violence line} without an entry: the button is hidden', () => {
    expect(resolve('urgent_advice', at('US', 'US-NY'))).toMatchObject({ text: 'your doctor or local urgent care', call: null, fallback: { type: 'hidden' } });
    expect(resolve('urgent_advice', at('CA', 'CA-BC')).fallback).toEqual({ type: 'hidden' });
    for (const country of ['CA', 'AU', 'ZZ'] as const) expect(resolve('violence', at(country)).fallback).toEqual({ type: 'hidden' });
  });

  it('a registry with no directory anywhere: the link is null, and the surface shows "Dial your local emergency number"', () => {
    const empty: Registry = { ...BUNDLED_REGISTRY, regions: { US: [], GB: [], CA: [], AU: [], ZZ: [] } };
    for (const country of COUNTRY_CODES) {
      expect(resolve('crisis_line', at(country), { registry: empty }).fallback).toEqual({ type: 'find_helpline', url: null });
      expect(resolve('alcohol_helpline', at(country), { registry: empty }).fallback).toEqual({ type: 'find_service', url: null });
      expect(resolve('emergency', at(country), { registry: empty }).fallback).toEqual({ type: 'dial_local_emergency_text' });
    }
  });

  it('a country the registry does not hold is treated as ZZ', () => {
    const unknown = { country: 'FR', subRegion: null } as unknown as Region;
    expect(resolve('emergency', unknown)).toMatchObject({ call: null, text: 'your local emergency number', fallback: { type: 'dial_local_emergency_text' } });
    expect(resolve('crisis_line', unknown).fallback).toEqual({ type: 'find_helpline', url: FINDAHELPLINE });
  });

  it('an entry with a text route but no call number still resolves (deaf and speech-impaired users)', () => {
    const textOnly: Registry = {
      ...BUNDLED_REGISTRY,
      regions: { ...BUNDLED_REGISTRY.regions, CA: BUNDLED_REGISTRY.regions.CA.map((entry) => (entry.kind === 'crisis_line' ? { ...entry, call: null } : entry)) },
    };
    expect(resolve('crisis_line', at('CA'), { registry: textOnly })).toMatchObject({ call: null, sms: '988', fallback: null, text: '9-8-8 Suicide Crisis Helpline' });
  });
});

describe('resolveResource: {support person}', () => {
  const noPhone: Supporter = { id: testId(201), label: 'my brother', phone: null, prefers: 'call' };
  const blankPhone: Supporter = { id: testId(202), label: 'my friend', phone: '  ', prefers: 'call' };
  const second: Supporter = { id: testId(203), label: 'my neighbour', phone: '555-0177', prefers: 'call' };

  it('resolves to the first supporter with a phone number, by the user\'s order, in every region', () => {
    for (const region of ALL_REGIONS) {
      const resolved = resolve('support_person', region, { supporters: [noPhone, blankPhone, FIXTURE_SUPPORTER, second] });
      expect(resolved).toEqual({ kind: 'support_person', text: 'my sister', entry: null, supporter: FIXTURE_SUPPORTER, call: '555-0142', sms: '555-0142', fallback: null });
    }
  });

  it('no supporter yet: [Add a person] in SOS, hidden on safety cards and the Help sheet, in every region', () => {
    for (const region of ALL_REGIONS) {
      for (const supporters of [[], [noPhone], [noPhone, blankPhone]]) {
        expect(resolve('support_person', region, { supporters, surface: 'sos' })).toMatchObject({ call: null, sms: null, supporter: null, fallback: { type: 'add_person' } });
        expect(resolve('support_person', region, { supporters, surface: 'card' })).toMatchObject({ call: null, sms: null, supporter: null, fallback: { type: 'hidden' } });
      }
    }
  });
});

describe('resolveResource: on the contracts test registry (the same rules the fake kit follows)', () => {
  const onTest = (kind: PlaceholderKind, region: Region): ResolvedResource =>
    safetyRules.resolveResource(kind, { registry: TEST_REGISTRY, region, supporters: [], surface: 'card' });

  it('the sub-region entry first, then the country-wide one', () => {
    expect(onTest('alcohol_helpline', at('GB', 'GB-SCT')).entry?.id).toBe('gb-alcohol-sct');
    expect(onTest('alcohol_helpline', at('GB', 'GB-ENG')).entry?.id).toBe('gb-alcohol');
    expect(onTest('alcohol_helpline', at('CA', 'CA-ON')).entry?.id).toBe('ca-alcohol-on');
    expect(onTest('alcohol_helpline', at('CA', 'CA-BC'))).toMatchObject({ entry: null, fallback: { type: 'find_service', url: 'https://example.invalid/helplines' } });
    expect(onTest('alcohol_helpline', at('CA'))).toMatchObject({ entry: null, text: 'a local alcohol service' });
  });

  it('the region\'s own treatment finder and directory are preferred to the international ones', () => {
    const usWithout: Registry = { ...TEST_REGISTRY, regions: { ...TEST_REGISTRY.regions, US: TEST_REGISTRY.regions.US.filter((entry) => entry.kind !== 'alcohol_helpline') } };
    expect(safetyRules.resolveResource('alcohol_helpline', { registry: usWithout, region: at('US'), supporters: [], surface: 'card' }).fallback).toEqual({
      type: 'find_service', url: 'https://example.invalid/us/treatment',
    });
    const caWithoutCrisis: Registry = { ...TEST_REGISTRY, regions: { ...TEST_REGISTRY.regions, CA: TEST_REGISTRY.regions.CA.filter((entry) => entry.kind !== 'crisis_line') } };
    expect(safetyRules.resolveResource('youth', { registry: caWithoutCrisis, region: at('CA'), supporters: [], surface: 'card' }).fallback).toEqual({
      type: 'find_helpline', url: 'https://example.invalid/helplines',
    });
  });

  it('every region x kind resolves consistently here too', () => {
    for (const region of ALL_REGIONS) {
      for (const kind of KINDS) {
        const resolved = onTest(kind, region);
        expect((resolved.call !== null || resolved.sms !== null) === (resolved.fallback === null)).toBe(true);
      }
    }
  });
});

// The suite the contracts' fake kit passes too (contracts/ports/__contract__/safety.contract.ts): the entry
// NAME for every kind but emergency, the crisis line for a missing youth entry, the ZZ link fallback. A
// screen test written against the fake therefore sees what this rule gives the app.
resolveResourceContract('domain-safety', safetyRules.resolveResource);

describe('resolveResource: the fallback words are the ones the contract suite pins', () => {
  it('placeholders.json and PLACEHOLDER_FALLBACK_WORDS agree for every kind', () => {
    expect(PLACEHOLDER_FALLBACK_TEXT).toEqual(PLACEHOLDER_FALLBACK_WORDS);
  });

  it('entry ids of the test registry are unique across regions, so an id names one entry', () => {
    const ids = COUNTRY_CODES.flatMap((country) => TEST_REGISTRY.regions[country].map((entry) => entry.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(TEST_REGISTRY.regions.ZZ.map((entry) => entry.id)).toEqual(['zz-directory']);
    // The ZZ link fallback is recognisable by its entry: a region with a directory of its own never borrows it.
    for (const country of ['US', 'GB', 'CA', 'AU'] as const) {
      expect(TEST_REGISTRY.regions[country].filter((entry) => entry.kind === 'directory').map((entry) => entry.id)).toEqual([`${country.toLowerCase()}-directory`]);
    }
  });
});
