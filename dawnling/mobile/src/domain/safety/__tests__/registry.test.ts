// Registry verification (spec 10.11): Ed25519 over the raw payload bytes, a strictly rising version (rollback
// refused), `issuedAt` at most 24 hours ahead, every entry validated. Tests sign with throw-away keys; the
// development private key is never needed here.
import * as fs from 'node:fs';
import * as path from 'node:path';

import { ed25519 } from '@noble/curves/ed25519.js';

import { BUNDLED_REGISTRY_ENVELOPE, DEV_REGISTRY_UPDATE_ENVELOPE } from '@/content/safety/registry.signed';
import { fromBase64, toBase64, toHex, utf8Decode, utf8Encode } from '@/contracts/bytes';
import { COUNTRY_CODES } from '@/contracts/generated/protocol/common';
import { RegistrySchema, registryProblems as protocolRegistryProblems } from '@/contracts/generated/protocol/registry';
import { asIsoInstant, asLocalDay } from '@/contracts/schemas';
import { TEST_REGISTRY } from '@/contracts/testing/fixtures';
import type { Registry, ResourceEntry, SignedRegistry } from '@/contracts/types';

import {
  BUNDLED_REGISTRY, DEV_KEY_ID_PREFIX, REGISTRY_PUBLIC_KEYS, createVerifyRegistry, parseRegistry, registryProblems, registryReleaseProblems, safetyRules,
} from '../index';

const NOW = asIsoInstant('2027-03-06T20:00:00.000Z');
// Throw-away key pairs from fixed seeds: nothing here is a real key.
const KEY_A = ed25519.keygen(new Uint8Array(32).fill(7));
const KEY_B = ed25519.keygen(new Uint8Array(32).fill(9));
const STRANGER = ed25519.keygen(new Uint8Array(32).fill(11));
const TEST_KEYS = { 'test-key-a': toHex(KEY_A.publicKey), 'test-key-b': toHex(KEY_B.publicKey) };
const verify = createVerifyRegistry(TEST_KEYS);

function sign(payload: unknown, keyId = 'test-key-a', secretKey: Uint8Array = KEY_A.secretKey): SignedRegistry {
  const bytes = utf8Encode(typeof payload === 'string' ? payload : JSON.stringify(payload));
  return { payloadB64: toBase64(bytes), sigB64: toBase64(ed25519.sign(bytes, secretKey)), keyId };
}
const registry = (changes: Partial<Registry> = {}): Registry => ({ ...TEST_REGISTRY, version: 5, issuedAt: asIsoInstant('2027-03-01T00:00:00.000Z'), ...changes });
const withEntry = (change: Partial<ResourceEntry>): Registry => {
  const base = registry();
  return { ...base, regions: { ...base.regions, GB: base.regions.GB.map((entry, index) => (index === 1 ? { ...entry, ...change } : entry)) } };
};

describe('verifyRegistry: the signature (10.11)', () => {
  it('accepts a registry signed by either bundled key, and returns exactly the signed payload', () => {
    expect(verify(sign(registry()), { currentVersion: 4, now: NOW })).toEqual(registry());
    expect(verify(sign(registry(), 'test-key-b', KEY_B.secretKey), { currentVersion: 4, now: NOW })).toEqual(registry());
  });

  it('refuses a payload that was changed after signing, even by one byte', () => {
    const signed = sign(registry());
    const bytes = fromBase64(signed.payloadB64);
    const tampered = utf8Encode(utf8Decode(bytes).replace('555-0111', '555-0999'));
    expect(tampered.length).toBe(bytes.length);
    expect(verify({ ...signed, payloadB64: toBase64(tampered) }, { currentVersion: 4, now: NOW })).toBeNull();
    const flipped = Uint8Array.from(bytes);
    flipped[flipped.length - 2] ^= 1;
    expect(verify({ ...signed, payloadB64: toBase64(flipped) }, { currentVersion: 4, now: NOW })).toBeNull();
  });

  it('refuses a signature that was changed, a signature of the wrong length and one from another payload', () => {
    const signed = sign(registry());
    const sig = fromBase64(signed.sigB64);
    const altered = Uint8Array.from(sig);
    altered[0] ^= 0xff;
    expect(verify({ ...signed, sigB64: toBase64(altered) }, { currentVersion: 4, now: NOW })).toBeNull();
    expect(verify({ ...signed, sigB64: toBase64(sig.slice(0, 63)) }, { currentVersion: 4, now: NOW })).toBeNull();
    expect(verify({ ...signed, sigB64: sign(registry({ version: 6 })).sigB64 }, { currentVersion: 4, now: NOW })).toBeNull();
  });

  it('refuses a key that is not bundled, and a bundled key id on a signature made with another key', () => {
    expect(verify(sign(registry(), 'stranger', STRANGER.secretKey), { currentVersion: 4, now: NOW })).toBeNull();
    expect(verify(sign(registry(), 'test-key-a', STRANGER.secretKey), { currentVersion: 4, now: NOW })).toBeNull();
    expect(verify(sign(registry(), 'test-key-b', KEY_A.secretKey), { currentVersion: 4, now: NOW })).toBeNull();
    expect(verify(sign(registry(), 'constructor', KEY_A.secretKey), { currentVersion: 4, now: NOW })).toBeNull();
  });

  it('the signature covers the raw bytes: the same registry re-serialised with other whitespace does not verify under the old signature', () => {
    const signed = sign(registry());
    const pretty = toBase64(utf8Encode(JSON.stringify(registry(), null, 2)));
    expect(verify({ ...signed, payloadB64: pretty }, { currentVersion: 4, now: NOW })).toBeNull();
    // while a pretty-printed payload that was signed as such is fine
    expect(verify(sign(JSON.stringify(registry(), null, 2)), { currentVersion: 4, now: NOW })).toEqual(registry());
  });

  it('refuses malformed envelopes without throwing', () => {
    const signed = sign(registry());
    for (const bad of [
      { ...signed, payloadB64: '' }, { ...signed, payloadB64: 'not base64 !!' }, { ...signed, sigB64: '***' }, { ...signed, keyId: '' },
      { ...signed, payloadB64: signed.payloadB64.slice(0, -3) }, {} as SignedRegistry, null as unknown as SignedRegistry,
      { payloadB64: 5, sigB64: [], keyId: {} } as unknown as SignedRegistry,
    ]) {
      expect(verify(bad, { currentVersion: 0, now: NOW })).toBeNull();
    }
    expect(verify(sign('{"version": 5, "issuedAt": '), { currentVersion: 0, now: NOW })).toBeNull();
    expect(verify(sign('[]'), { currentVersion: 0, now: NOW })).toBeNull();
    expect(verify(sign('\u0000\u0001'), { currentVersion: 0, now: NOW })).toBeNull();
  });
});

describe('verifyRegistry: monotonic version, rollback refused', () => {
  it('accepts only a version greater than the current one', () => {
    const signed = sign(registry({ version: 5 }));
    expect(verify(signed, { currentVersion: 4, now: NOW })?.version).toBe(5);
    expect(verify(signed, { currentVersion: 0, now: NOW })?.version).toBe(5);
    // the same version again is a replay
    expect(verify(signed, { currentVersion: 5, now: NOW })).toBeNull();
    // an older, perfectly signed registry is a rollback
    expect(verify(signed, { currentVersion: 6, now: NOW })).toBeNull();
    expect(verify(sign(registry({ version: 1 })), { currentVersion: 5, now: NOW })).toBeNull();
  });

  it('a device that has applied an update refuses to go back to the one before it', () => {
    const v6 = sign(registry({ version: 6 }));
    const v7 = sign(registry({ version: 7 }));
    let current = 5;
    for (const [signed, expected] of [[v6, 6], [v7, 7], [v6, 7], [v7, 7]] as const) {
      const accepted = verify(signed, { currentVersion: current, now: NOW });
      if (accepted !== null) current = accepted.version;
      expect(current).toBe(expected);
    }
  });

  it('refuses a version that is not a whole number of 1 or more', () => {
    for (const version of [0, -1, 5.5]) expect(verify(sign({ ...registry(), version }), { currentVersion: -10, now: NOW })).toBeNull();
  });
});

describe('verifyRegistry: issuedAt no more than 24 hours in the future', () => {
  it('accepts up to 24 hours ahead and refuses anything later', () => {
    const at = (iso: string) => verify(sign(registry({ issuedAt: asIsoInstant(iso) })), { currentVersion: 4, now: NOW });
    expect(at('2020-01-01T00:00:00.000Z')).not.toBeNull();
    expect(at('2027-03-06T20:00:00.000Z')).not.toBeNull();
    expect(at('2027-03-07T20:00:00.000Z')).not.toBeNull();
    expect(at('2027-03-07T20:00:00.001Z')).toBeNull();
    expect(at('2028-01-01T00:00:00.000Z')).toBeNull();
  });

  it('refuses when the clock it is given is not a time', () => {
    expect(verify(sign(registry()), { currentVersion: 4, now: 'yesterday' as typeof NOW })).toBeNull();
  });

  it('refuses an issuedAt that has the right shape but is not a real instant (it must not fail open on NaN)', () => {
    for (const issuedAt of ['2027-13-45T99:99:99.000Z', '2027-02-30T25:00:00.000Z', '0000-00-00T00:00:00.000Z']) {
      const signed = sign({ ...registry({ version: 7 }), issuedAt });
      // the payload is correctly signed by a bundled key and its version is newer: only the date is wrong
      expect({ issuedAt, got: verify(signed, { currentVersion: 6, now: NOW }) }).toEqual({ issuedAt, got: null });
    }
    expect(verify(sign(registry({ version: 7 })), { currentVersion: 6, now: NOW })).not.toBeNull();
  });
});

describe('verifyRegistry: every entry is validated', () => {
  const refused = (payload: unknown): boolean => verify(sign(payload), { currentVersion: 4, now: NOW }) === null;

  it('refuses a registry with a country missing, an unknown kind or a missing field', () => {
    const base = registry();
    const { ZZ: _dropped, ...withoutZz } = base.regions;
    expect(refused({ ...base, regions: withoutZz })).toBe(true);
    expect(refused(withEntry({ kind: 'hotline' as ResourceEntry['kind'] }))).toBe(true);
    const { hours: _hours, ...noHours } = base.regions.GB[0];
    expect(refused({ ...base, regions: { ...base.regions, GB: [noHours] } })).toBe(true);
    expect(refused({ ...base, issuedAt: '2027-03-01' })).toBe(true);
  });

  it('refuses a number that could not be dialled, a link that is not https, and an entry with nothing to reach', () => {
    for (const change of [
      { call: 'tel:999' }, { call: '0800-CALL-NOW' }, { sms: 'javascript:alert(1)' }, { textRelay: '18000;rm' }, { url: 'http://example.invalid/' },
      { url: 'javascript:void(0)' }, { call: null, sms: null, url: null },
    ] as Partial<ResourceEntry>[]) {
      expect({ change, refused: refused(withEntry(change)) }).toEqual({ change, refused: true });
    }
    expect(refused(withEntry({ call: '+44 (0)20 7946 0000' }))).toBe(false);
  });

  it('refuses duplicate ids, a sub-region of another country and an emergency entry without a number', () => {
    const base = registry();
    expect(refused({ ...base, regions: { ...base.regions, AU: [...base.regions.AU, base.regions.AU[0]] } })).toBe(true);
    expect(refused(withEntry({ subRegions: ['US-TX'] }))).toBe(true);
    expect(refused(withEntry({ subRegions: ['GB-SCT'] }))).toBe(false);
    const noNumber = { ...base, regions: { ...base.regions, GB: base.regions.GB.map((entry) => (entry.kind === 'emergency' ? { ...entry, call: null, url: 'https://example.invalid/' } : entry)) } };
    expect(refused(noNumber)).toBe(true);
  });

  it('parseRegistry is the same validation without a signature', () => {
    expect(parseRegistry(registry())).toEqual(registry());
    expect(parseRegistry(withEntry({ call: 'tel:999' }))).toBeNull();
    expect(parseRegistry({})).toBeNull();
    expect(registryProblems(registry())).toEqual([]);
  });

  it('the rules are the protocol\'s own (shared with the offline signing tool), with ids unique within a country', () => {
    expect(registryProblems(withEntry({ call: 'tel:999' }))).toEqual(protocolRegistryProblems(withEntry({ call: 'tel:999' })));
    expect(registryProblems(withEntry({ call: 'tel:999' }))).toHaveLength(1);
    const base = registry();
    const again = base.regions.AU.find((entry) => entry.kind !== 'emergency');
    expect(again).toBeDefined();
    if (again === undefined) return;
    const twiceInOneCountry = { ...base, regions: { ...base.regions, AU: [...base.regions.AU, again] } };
    expect(registryProblems(twiceInOneCountry)).toEqual([`duplicate entry id "${again.id}" in AU`]);
    // the same link-out entry listed under two countries is accepted by the app; only the signing tool asks for more
    const directory = base.regions.ZZ.find((entry) => entry.kind === 'directory');
    expect(directory).toBeDefined();
    if (directory === undefined) return;
    const listedTwice = { ...base, regions: { ...base.regions, AU: [...base.regions.AU, directory] } };
    expect(registryProblems(listedTwice)).toEqual([]);
    expect(parseRegistry(listedTwice)).toEqual(listedTwice);
    expect(protocolRegistryProblems(listedTwice, { idsUniqueAcrossRegions: true })).toEqual([`duplicate entry id "${directory.id}"`]);
  });
});

describe('the bundled registry and its keys', () => {
  it('registry.json is a valid registry', () => {
    expect(RegistrySchema.safeParse(BUNDLED_REGISTRY).success).toBe(true);
    expect(registryProblems(BUNDLED_REGISTRY)).toEqual([]);
    expect(parseRegistry(JSON.parse(JSON.stringify(BUNDLED_REGISTRY)))).toEqual(BUNDLED_REGISTRY);
    expect(Object.keys(BUNDLED_REGISTRY.regions).sort()).toEqual([...COUNTRY_CODES].sort());
  });

  it('two public keys are bundled for rotation, both 32 bytes, both plainly development keys', () => {
    const ids = Object.keys(REGISTRY_PUBLIC_KEYS);
    expect(ids).toHaveLength(2);
    for (const id of ids) {
      expect(id.startsWith(DEV_KEY_ID_PREFIX)).toBe(true);
      expect(REGISTRY_PUBLIC_KEYS[id]).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(new Set(Object.values(REGISTRY_PUBLIC_KEYS)).size).toBe(2);
  });

  it('the development signing tool keeps its private key outside server/ and mobile/, in a git-ignored directory (10.11)', () => {
    const projectRoot = path.resolve(__dirname, '../../../../..');
    const tool = fs.readFileSync(path.join(projectRoot, 'mobile/src/content/safety/tools/sign-registry.mjs'), 'utf8');
    const keyFile = /const DEFAULT_KEY_FILE = resolve\(PROJECT_ROOT, '([^']+)'\);/.exec(tool)?.[1] ?? '';
    expect(keyFile).not.toBe('');
    // "The private key is never on the server": not in the proxy's tree (its data/ directory is DATA_DIR), nor in the app's.
    expect(keyFile.startsWith('server/')).toBe(false);
    expect(keyFile.startsWith('mobile/')).toBe(false);
    expect(path.isAbsolute(keyFile) || keyFile.startsWith('..')).toBe(false);
    const ignored = fs.readFileSync(path.join(projectRoot, '.gitignore'), 'utf8').split('\n').map((line) => line.trim());
    expect(ignored).toContain(`${keyFile.split('/')[0]}/`);
    // Nothing that looks like a signing key is left where the server keeps its data.
    const dataDir = path.join(projectRoot, 'server/data');
    const left = fs.existsSync(dataDir) ? fs.readdirSync(dataDir).filter((name) => /key/i.test(name)) : [];
    expect(left).toEqual([]);
  });

  it('the signed envelope of registry.json verifies with the bundled keys and carries exactly the bundled registry', () => {
    const verified = safetyRules.verifyRegistry(BUNDLED_REGISTRY_ENVELOPE, { currentVersion: BUNDLED_REGISTRY.version - 1, now: NOW });
    expect(verified).toEqual(BUNDLED_REGISTRY);
    expect(JSON.parse(utf8Decode(fromBase64(BUNDLED_REGISTRY_ENVELOPE.payloadB64)))).toEqual(JSON.parse(JSON.stringify(BUNDLED_REGISTRY)));
  });

  it('the bundled registry served back to the device is not an update: the same version is refused', () => {
    expect(safetyRules.verifyRegistry(BUNDLED_REGISTRY_ENVELOPE, { currentVersion: BUNDLED_REGISTRY.version, now: NOW })).toBeNull();
  });

  it('the development update envelope is a valid next version, and a registry signed by anyone else is refused', () => {
    const update = safetyRules.verifyRegistry(DEV_REGISTRY_UPDATE_ENVELOPE, { currentVersion: BUNDLED_REGISTRY.version, now: NOW });
    expect(update?.version).toBe(BUNDLED_REGISTRY.version + 1);
    expect(update?.regions).toEqual(BUNDLED_REGISTRY.regions);
    expect(safetyRules.verifyRegistry(sign({ ...BUNDLED_REGISTRY, version: 99 }), { currentVersion: 1, now: NOW })).toBeNull();
    expect(safetyRules.verifyRegistry(sign({ ...BUNDLED_REGISTRY, version: 99 }, Object.keys(REGISTRY_PUBLIC_KEYS)[0]), { currentVersion: 1, now: NOW })).toBeNull();
  });

  it('holds exactly the entries the specification gives, with no number of its own', () => {
    const numbers = (country: (typeof COUNTRY_CODES)[number]): Record<string, string | null> =>
      Object.fromEntries(BUNDLED_REGISTRY.regions[country].map((entry) => [`${entry.kind}:${entry.name}`, entry.call ?? entry.url]));
    expect(numbers('US')).toEqual({
      'emergency:Emergency services': '911',
      'crisis_line:988 Suicide and Crisis Lifeline': '988',
      'alcohol_helpline:SAMHSA National Helpline': '1-800-662-4357',
      'poison:Poison Help': '1-800-222-1222',
      'violence:National Domestic Violence Hotline': '1-800-799-7233',
      'treatment_finder:FindTreatment.gov': 'https://findtreatment.gov/',
      'treatment_finder:NIAAA Alcohol Treatment Navigator': 'https://alcoholtreatment.niaaa.nih.gov/',
    });
    expect(numbers('GB')).toEqual({
      'emergency:Emergency services': '999',
      'crisis_line:Samaritans': '116 123',
      'alcohol_helpline:Drinkline': '0300 123 1110',
      'alcohol_helpline:Drinkline Scotland': '0800 7314 314',
      'alcohol_helpline:DAN 24/7 Wales Drug and Alcohol Helpline': '0808 808 2234',
      'urgent_advice:NHS 111': '111',
      'violence:National Domestic Abuse Helpline': '0808 2000 247',
    });
    expect(numbers('CA')).toEqual({ 'emergency:Emergency services': '911', 'crisis_line:9-8-8 Suicide Crisis Helpline': '988' });
    expect(numbers('AU')).toEqual({
      'emergency:Emergency services': '000',
      'crisis_line:Lifeline': '13 11 14',
      'alcohol_helpline:National Alcohol and Other Drug Hotline': '1800 250 015',
      'urgent_advice:healthdirect': '1800 022 222',
    });
    expect(numbers('ZZ')).toEqual({ 'directory:Find A Helpline': 'https://findahelpline.com/' });
    const all = COUNTRY_CODES.flatMap((country) => BUNDLED_REGISTRY.regions[country]);
    expect(all.filter((entry) => entry.sms !== null).map((entry) => [entry.id, entry.sms])).toEqual([
      ['us-crisis-988', '988'], ['ca-crisis-988', '988'], ['au-crisis-lifeline', '0477 13 11 14'],
    ]);
    expect(all.filter((entry) => entry.textRelay !== null).map((entry) => [entry.id, entry.textRelay])).toEqual([['us-alcohol-samhsa', '1-800-487-4889']]);
  });

  it('cost and hours come from the entry: Drinkline is a charged number with limited hours', () => {
    const drinkline = BUNDLED_REGISTRY.regions.GB.find((entry) => entry.id === 'gb-alcohol-drinkline');
    expect(drinkline).toMatchObject({ free: false, alwaysOpen: false, hours: 'Weekdays 9am\u20138pm, weekends 11am\u20134pm', subRegions: null });
    expect(BUNDLED_REGISTRY.regions.GB.find((entry) => entry.id === 'gb-alcohol-drinkline-scotland')).toMatchObject({ free: null, alwaysOpen: false, hours: '', subRegions: ['GB-SCT'] });
    expect(BUNDLED_REGISTRY.regions.GB.find((entry) => entry.id === 'gb-alcohol-dan247')).toMatchObject({ alwaysOpen: true, subRegions: ['GB-WLS'] });
  });

  it('nothing unverified is claimed free: no entry renders "Free", and the only cost stated is the one the specification states', () => {
    const all = COUNTRY_CODES.flatMap((country) => BUNDLED_REGISTRY.regions[country]);
    // `free: true` renders "Free". No entry has been verified by a person, and the specification states no line's cost
    // except Drinkline's ("a charged 0300 number"), so every other entry is null: nothing is claimed.
    expect(all.filter((entry) => entry.free === true).map((entry) => entry.id)).toEqual([]);
    expect(all.filter((entry) => entry.free === false).map((entry) => entry.id)).toEqual(['gb-alcohol-drinkline']);
    for (const entry of all) if (entry.free !== null) expect({ id: entry.id, statedBySpec: entry.id === 'gb-alcohol-drinkline' }).toEqual({ id: entry.id, statedBySpec: true });
  });

  it('"Open any time" is claimed only for the emergency numbers and the rows the seed table does not mark [UNVERIFIED]', () => {
    const all = COUNTRY_CODES.flatMap((country) => BUNDLED_REGISTRY.regions[country]);
    // exactly these entries may carry alwaysOpen: true (10.11 seed table: the emergency numbers, and the search-verified lines)
    expect(all.filter((entry) => entry.alwaysOpen).map((entry) => entry.id)).toEqual([
      'us-emergency', 'us-crisis-988', 'us-alcohol-samhsa',
      'gb-emergency', 'gb-crisis-samaritans', 'gb-alcohol-dan247',
      'ca-emergency', 'ca-crisis-988',
      'au-emergency', 'au-crisis-lifeline', 'au-alcohol-hotline',
    ]);
    // the helpline rows the seed table marks [UNVERIFIED] claim neither cost nor hours until a named person verifies them (gate G3)
    for (const id of ['us-poison-help', 'us-violence-ndvh', 'gb-urgent-nhs111', 'gb-violence-ndah', 'au-urgent-healthdirect']) {
      const entry = all.find((candidate) => candidate.id === id);
      expect({ id, free: entry?.free, alwaysOpen: entry?.alwaysOpen, hours: entry?.hours, lastVerifiedOn: entry?.lastVerifiedOn }).toEqual({ id, free: null, alwaysOpen: false, hours: '', lastVerifiedOn: null });
    }
    // hours text is given only where the specification gives it
    expect(all.filter((entry) => entry.hours !== '').map((entry) => entry.id)).toEqual(['gb-alcohol-drinkline']);
  });

  it('every verification field is empty: verifying an entry is a named person\'s job (gate G3), not the build\'s', () => {
    for (const country of COUNTRY_CODES) {
      for (const entry of BUNDLED_REGISTRY.regions[country]) {
        expect({ id: entry.id, lastVerifiedOn: entry.lastVerifiedOn, verifiedBy: entry.verifiedBy }).toEqual({ id: entry.id, lastVerifiedOn: null, verifiedBy: null });
        expect(entry.source.length).toBeGreaterThan(0);
      }
    }
  });
});

describe('release gate G3', () => {
  const TODAY = asLocalDay('2027-03-06');
  const verifiedOn = (day: string): Registry => ({
    ...TEST_REGISTRY,
    regions: Object.fromEntries(
      COUNTRY_CODES.map((country) => [country, TEST_REGISTRY.regions[country].map((entry) => ({ ...entry, verifiedBy: 'A. Person', lastVerifiedOn: day }))])
    ) as Registry['regions'],
  });

  /** `verifiedOn` with a verified youth line in every country that lacks one in the contracts test registry. */
  const withYouthEverywhere = (day: string): Registry => {
    const base = verifiedOn(day);
    const youth = (country: string): ResourceEntry => ({ ...base.regions.US.filter((entry) => entry.kind === 'youth')[0], id: `${country.toLowerCase()}-youth-test` });
    return {
      ...base,
      regions: Object.fromEntries(
        COUNTRY_CODES.map((country) => [country, country === 'ZZ' || base.regions[country].some((entry) => entry.kind === 'youth') ? base.regions[country] : [...base.regions[country], youth(country)]])
      ) as Registry['regions'],
    };
  };
  const NO_YOUTH = /no verified youth entry/;

  it('what ships today is not releasable: no entry is verified and the signing keys are development keys', () => {
    const problems = registryReleaseProblems(BUNDLED_REGISTRY, TODAY);
    const entries = COUNTRY_CODES.flatMap((country) => BUNDLED_REGISTRY.regions[country]);
    for (const entry of entries) expect(problems).toContain(`${entry.id}: not verified by a named person`);
    expect(problems.filter((problem) => problem.includes('development signing key'))).toHaveLength(2);
  });

  it('a release waits for a verified youth entry in every country but ZZ: the minor card says "The card has people who are there for under-18s"', () => {
    // the bundled registry has no youth entry anywhere
    expect(registryReleaseProblems(BUNDLED_REGISTRY, TODAY).filter((problem) => NO_YOUTH.test(problem)).map((problem) => problem.slice(0, 2))).toEqual(['US', 'GB', 'CA', 'AU']);
    // the contracts test registry has one for the US and GB only
    expect(registryReleaseProblems(verifiedOn('2027-01-10'), TODAY, TEST_KEYS).map((problem) => problem.slice(0, 2))).toEqual(['CA', 'AU']);
    // a youth entry that nobody verified does not count
    const unverified: Registry = {
      ...withYouthEverywhere('2027-01-10'),
      regions: { ...withYouthEverywhere('2027-01-10').regions, US: withYouthEverywhere('2027-01-10').regions.US.map((entry) => (entry.kind === 'youth' ? { ...entry, verifiedBy: null, lastVerifiedOn: null } : entry)) },
    };
    expect(registryReleaseProblems(unverified, TODAY, TEST_KEYS).some((problem) => problem.startsWith('US: no verified youth entry'))).toBe(true);
    expect(registryReleaseProblems(withYouthEverywhere('2027-01-10'), TODAY, TEST_KEYS).filter((problem) => NO_YOUTH.test(problem))).toEqual([]);
  });

  it('passes only when every entry was verified within 120 days, every country has a youth line and no development key is bundled', () => {
    expect(registryReleaseProblems(withYouthEverywhere('2027-01-10'), TODAY, TEST_KEYS)).toEqual([]);
    expect(registryReleaseProblems(withYouthEverywhere('2026-11-06'), TODAY, TEST_KEYS)).toEqual([]);
    expect(registryReleaseProblems(withYouthEverywhere('2026-11-05'), TODAY, TEST_KEYS).length).toBeGreaterThan(0);
    expect(registryReleaseProblems(withYouthEverywhere('2027-01-10'), TODAY)).toHaveLength(2);
  });
});
