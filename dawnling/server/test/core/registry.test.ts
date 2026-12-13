// Registry signature round trip (spec 10.11): sign offline with tools/sign-registry.ts, host through
// GET /v1/registry, verify the way the device does (Ed25519 over the raw payload bytes), and the release
// gate G3 checks of the signing tool.
import { spawnSync } from 'node:child_process';
import { createPublicKey, verify } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { createApp } from '../../src/app.ts';
import { fileRegistrySource, hostableRegistry, parseSignedRegistry, staticRegistrySource, verifySignedRegistry } from '../../src/config/registry.ts';
import { API_PATHS } from '../../src/generated/protocol/common.ts';
import { RemoteConfigSchema } from '../../src/generated/protocol/config.ts';
import {
  DIALABLE_PATTERN as PROTOCOL_DIALABLE_PATTERN,
  HTTPS_URL_PATTERN as PROTOCOL_HTTPS_URL_PATTERN,
  RegistrySchema,
  registryProblems,
  resourceEntryProblems,
  SignedRegistrySchema,
} from '../../src/generated/protocol/registry.ts';
import type { Registry, ResourceEntry, SignedRegistry } from '../../src/generated/protocol/registry.ts';
import { MemoryStore } from '../../src/store/memoryStore.ts';
import {
  checkRegistry,
  checkRegistryForRelease,
  DEV_KEY_ID_PREFIX,
  DIALABLE_PATTERN,
  generateRegistryKeyPair,
  HTTPS_URL_PATTERN,
  isEntryPoint,
  main,
  publicKeyOf,
  signRegistry,
  signRegistryBytes,
  verifySignedRegistryFile,
} from '../../tools/sign-registry.ts';
import { FakeClock, makeApp, readJson, stubCompanionRoute, T0, testEnv } from './helpers.ts';

const tempDirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'dawnling-registry-'));
  tempDirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

// Test entries only: no real service and no real phone number (where a test needs a dialable value it is
// a run of zeros). Links use a reserved example domain.
function entry(id: string, overrides: Partial<ResourceEntry> = {}): ResourceEntry {
  return {
    id,
    kind: 'directory',
    name: `Test entry ${id}`,
    call: null,
    sms: null,
    textRelay: null,
    url: `https://example.invalid/${id}`,
    free: null,
    alwaysOpen: false,
    hours: 'test hours',
    subRegions: null,
    note: null,
    lastVerifiedOn: '2026-12-01',
    verifiedBy: 'Test Verifier',
    source: 'test fixture',
    ...overrides,
  };
}

function registry(version = 7, overrides: Partial<Registry> = {}): Registry {
  return {
    version,
    issuedAt: new Date(T0).toISOString(),
    regions: {
      US: [entry('us-directory'), entry('us-tx-only', { subRegions: ['US-TX'] })],
      GB: [entry('gb-directory')],
      CA: [entry('ca-on-only', { subRegions: ['CA-ON'] })],
      AU: [entry('au-directory')],
      ZZ: [entry('zz-directory')],
    },
    ...overrides,
  };
}

function signed(reg: Registry = registry(), keyId = 'registry-2026a') {
  const pair = generateRegistryKeyPair();
  const result = signRegistry(reg, pair.privateKeyPem, keyId, { nowMs: T0 });
  if (!result.ok) throw new Error(`test registry did not sign: ${result.problems.join('; ')}`);
  return { pair, signed: result.signed, keyId };
}

/** What the device does with `@noble/curves`: Ed25519 over the raw payload bytes with a bundled 32-byte key. */
function deviceVerifies(doc: SignedRegistry, publicKeyBase64: string): boolean {
  const spki = Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(publicKeyBase64, 'base64')]);
  const key = createPublicKey({ key: spki, format: 'der', type: 'spki' });
  return verify(null, Buffer.from(doc.payloadB64, 'base64'), key, Buffer.from(doc.sigB64, 'base64'));
}

describe('registry signature round trip (10.11)', () => {
  it('signed offline -> hosted by GET /v1/registry -> verifies over the raw payload bytes -> parses to the same registry', async () => {
    const source = registry(7);
    const { pair, signed: doc, keyId } = signed(source);
    const hosted = await hostableRegistry(doc, {});
    expect(hosted).not.toBeNull();
    const t = makeApp({ deps: { registry: staticRegistrySource(hosted) } });

    const response = await t.request(API_PATHS.registry);
    expect(response.status).toBe(200);
    const served = SignedRegistrySchema.parse(await readJson(response));
    expect(served).toEqual(doc);
    expect(served.keyId).toBe(keyId);

    // Byte for byte what was signed, and it verifies with the bundled-style public key.
    expect(Buffer.from(pair.publicKeyBase64, 'base64')).toHaveLength(32);
    expect(Buffer.from(served.sigB64, 'base64')).toHaveLength(64);
    expect(deviceVerifies(served, pair.publicKeyBase64)).toBe(true);
    const payload = Buffer.from(served.payloadB64, 'base64').toString('utf8');
    expect(RegistrySchema.parse(JSON.parse(payload))).toEqual(source);

    // The server's own WebCrypto check agrees.
    const parsed = parseSignedRegistry(served);
    expect(parsed).not.toBeNull();
    if (parsed !== null) expect(await verifySignedRegistry(parsed, { [keyId]: pair.publicKeyBase64 })).toBe(true);

    // And the config tells the app which version is on offer.
    expect(RemoteConfigSchema.parse(await readJson(await t.request(API_PATHS.config))).registryVersion).toBe(7);
  });

  it('any change to the payload, the signature or the key fails verification', async () => {
    const { pair, signed: doc, keyId } = signed();
    const other = generateRegistryKeyPair();
    const payload = Buffer.from(doc.payloadB64, 'base64');
    const flipped = Buffer.from(payload);
    flipped[10] = (flipped[10] ?? 0) ^ 1;
    const reversioned = Buffer.from(payload.toString('utf8').replace('"version":7', '"version":8'), 'utf8');
    const sig = Buffer.from(doc.sigB64, 'base64');
    const badSig = Buffer.from(sig);
    badSig[0] = (badSig[0] ?? 0) ^ 1;

    const cases: SignedRegistry[] = [
      { ...doc, payloadB64: flipped.toString('base64') },
      { ...doc, payloadB64: reversioned.toString('base64') },
      { ...doc, sigB64: badSig.toString('base64') },
    ];
    for (const tampered of cases) {
      expect(deviceVerifies(tampered, pair.publicKeyBase64)).toBe(false);
      expect(verifySignedRegistryFile(tampered, pair.publicKeyBase64).ok).toBe(false);
      const parsed = parseSignedRegistry(tampered);
      if (parsed !== null) expect(await verifySignedRegistry(parsed, { [keyId]: pair.publicKeyBase64 })).toBe(false);
    }
    expect(deviceVerifies(doc, other.publicKeyBase64)).toBe(false);
    expect(verifySignedRegistryFile(doc, other.publicKeyBase64).ok).toBe(false);
    const parsed = parseSignedRegistry(doc);
    expect(parsed).not.toBeNull();
    if (parsed !== null) {
      expect(await verifySignedRegistry(parsed, { [keyId]: other.publicKeyBase64 })).toBe(false);
      expect(await verifySignedRegistry(parsed, { 'another-key': pair.publicKeyBase64 })).toBe(false);
      expect(await verifySignedRegistry(parsed, {})).toBe(false);
      expect(await verifySignedRegistry(parsed, { [keyId]: 'not-a-key' })).toBe(false);
    }
  });

  it('two keys can be bundled for rotation: each verifies only its own signatures', async () => {
    const first = signed(registry(7), 'registry-2026a');
    const second = signed(registry(8), 'registry-2027a');
    const bundled = { 'registry-2026a': first.pair.publicKeyBase64, 'registry-2027a': second.pair.publicKeyBase64 };
    expect((await hostableRegistry(first.signed, bundled))?.version).toBe(7);
    expect((await hostableRegistry(second.signed, bundled))?.version).toBe(8);
    expect(await hostableRegistry({ ...first.signed, keyId: 'registry-2027a' }, bundled)).toBeNull();
  });

  it('with nothing hosted the route answers 503 unconfigured and the config says version 0', async () => {
    const t = makeApp();
    const response = await t.request(API_PATHS.registry);
    expect(response.status).toBe(503);
    expect(await readJson(response)).toEqual({ error: { code: 'unconfigured' } });
    expect(RemoteConfigSchema.parse(await readJson(await t.request(API_PATHS.config))).registryVersion).toBe(0);
  });

  it('a malformed file is never served', async () => {
    const { signed: doc } = signed();
    const bad: unknown[] = [
      null,
      'text',
      {},
      { ...doc, payloadB64: '' },
      { ...doc, payloadB64: 'not base64 at all!' },
      { ...doc, payloadB64: Buffer.from('{"version":1}').toString('base64') },
      { ...doc, payloadB64: Buffer.from('not json').toString('base64') },
      { ...doc, payloadB64: Buffer.from([0xff, 0xfe, 0xfd]).toString('base64') },
      { ...doc, sigB64: Buffer.alloc(63).toString('base64') },
      { payloadB64: doc.payloadB64, sigB64: doc.sigB64 },
    ];
    for (const value of bad) expect(await hostableRegistry(value, {})).toBeNull();
    // A registry missing a country is not a registry.
    const { ZZ: _dropped, ...withoutZz } = registry().regions;
    const pair = generateRegistryKeyPair();
    const partial = signRegistryBytes(Buffer.from(JSON.stringify({ ...registry(), regions: withoutZz })), pair.privateKeyPem, 'k');
    expect(await hostableRegistry(partial, {})).toBeNull();
  });
});

describe('hosting from a file (REGISTRY_FILE, REGISTRY_PUBLIC_KEYS)', () => {
  it('createApp({ companionRoute, store, env }) alone serves the file named by the environment, verified against the configured keys', async () => {
    const dir = tempDir();
    const { pair, signed: doc, keyId } = signed(registry(12));
    writeFileSync(join(dir, 'registry.signed.json'), JSON.stringify(doc));
    const env = testEnv({ DATA_DIR: dir, REGISTRY_PUBLIC_KEYS: `${keyId}=${pair.publicKeyBase64}` });
    const app = createApp({ companionRoute: stubCompanionRoute(), store: new MemoryStore(), env, logger: { request: () => {}, aggregate: () => {}, fault: () => {}, pendingRequests: () => 0 } });
    const response = await app.request(API_PATHS.registry);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(doc);
    expect(RemoteConfigSchema.parse(await (await app.request(API_PATHS.config)).json()).registryVersion).toBe(12);

    // The same file under keys that did not sign it is not served.
    const stranger = generateRegistryKeyPair();
    const strict = createApp({
      companionRoute: stubCompanionRoute(),
      store: new MemoryStore(),
      env: testEnv({ DATA_DIR: dir, REGISTRY_PUBLIC_KEYS: `${keyId}=${stranger.publicKeyBase64}` }),
      logger: { request: () => {}, aggregate: () => {}, fault: () => {}, pendingRequests: () => 0 },
    });
    expect((await strict.request(API_PATHS.registry)).status).toBe(503);
  });

  it('a missing, unreadable or oversized file serves nothing; a replaced file is picked up after the recheck time', async () => {
    const dir = tempDir();
    const file = join(dir, 'registry.signed.json');
    const clock = new FakeClock();
    const source = fileRegistrySource(file, { now: clock.now, recheckMs: 60_000 });
    expect(await source()).toBeNull();

    const first = signed(registry(3));
    writeFileSync(file, JSON.stringify(first.signed));
    // Within the recheck time the earlier answer is reused.
    expect(await source()).toBeNull();
    clock.advanceSeconds(60);
    expect((await source())?.version).toBe(3);

    const second = signed(registry(4));
    writeFileSync(file, JSON.stringify(second.signed));
    utimesSync(file, new Date(T0 + 5000), new Date(T0 + 5000));
    clock.advanceSeconds(60);
    expect((await source())?.version).toBe(4);

    writeFileSync(file, '{ not json');
    utimesSync(file, new Date(T0 + 9000), new Date(T0 + 9000));
    clock.advanceSeconds(60);
    expect(await source()).toBeNull();

    writeFileSync(file, 'x'.repeat(3 * 1024 * 1024));
    clock.advanceSeconds(60);
    expect(await source()).toBeNull();

    rmSync(file);
    clock.advanceSeconds(60);
    expect(await source()).toBeNull();
  });
});

describe('tools/sign-registry.ts', () => {
  function cli(args: string[], nowMs = T0) {
    const out: string[] = [];
    const err: string[] = [];
    const status = main(args, { out: (line) => out.push(line), err: (line) => err.push(line), nowMs: () => nowMs });
    return { status, out: out.join('\n'), err: err.join('\n') };
  }

  it('keygen -> sign -> verify, on files', () => {
    const dir = tempDir();
    const keyFile = join(dir, 'registry.key.pem');
    const input = join(dir, 'registry.json');
    const output = join(dir, 'registry.signed.json');
    writeFileSync(input, JSON.stringify(registry(21), null, 2));

    const keygen = cli(['keygen', '--key-id', 'registry-2026a', '--private-key-out', keyFile]);
    expect(keygen.status).toBe(0);
    expect(statSync(keyFile).mode & 0o077).toBe(0);
    const publicKey = /public key base64:\s+(\S+)/.exec(keygen.out)?.[1] ?? '';
    expect(Buffer.from(publicKey, 'base64')).toHaveLength(32);
    expect(publicKeyOf(readFileSync(keyFile, 'utf8'))).toBe(publicKey);
    // The private key is printed nowhere.
    expect(keygen.out).not.toContain('PRIVATE KEY');

    const sign = cli(['sign', '--in', input, '--private-key', keyFile, '--key-id', 'registry-2026a', '--out', output, '--release']);
    expect(sign.err).toBe('');
    expect(sign.status).toBe(0);
    expect(sign.out).toContain('signed registry version 21 (6 entries');
    const doc = SignedRegistrySchema.parse(JSON.parse(readFileSync(output, 'utf8')));
    expect(doc.keyId).toBe('registry-2026a');
    expect(deviceVerifies(doc, publicKey)).toBe(true);

    const verified = cli(['verify', '--in', output, '--public-key', publicKey]);
    expect(verified.status).toBe(0);
    expect(verified.out).toContain('valid: registry version 21');
    const wrongKey = cli(['verify', '--in', output, '--public-key', generateRegistryKeyPair().publicKeyBase64]);
    expect(wrongKey.status).toBe(1);
    expect(wrongKey.err).toContain('does not verify');
  });

  it('keygen refuses to overwrite a key without --force', () => {
    const dir = tempDir();
    const keyFile = join(dir, 'registry.key.pem');
    expect(cli(['keygen', '--key-id', 'k', '--private-key-out', keyFile]).status).toBe(0);
    const before = readFileSync(keyFile, 'utf8');
    expect(cli(['keygen', '--key-id', 'k', '--private-key-out', keyFile]).status).toBe(1);
    expect(readFileSync(keyFile, 'utf8')).toBe(before);
    expect(cli(['keygen', '--key-id', 'k', '--private-key-out', keyFile, '--force']).status).toBe(0);
    expect(readFileSync(keyFile, 'utf8')).not.toBe(before);
  });

  it('gate G3: --release refuses an entry without verifiedBy or lastVerifiedOn, or verified more than 120 days ago', () => {
    const dir = tempDir();
    const keyFile = join(dir, 'k.pem');
    cli(['keygen', '--key-id', 'k', '--private-key-out', keyFile]);
    const input = join(dir, 'registry.json');
    const output = join(dir, 'out.json');
    const stale = registry(5, {
      regions: {
        ...registry().regions,
        US: [entry('us-unverified', { verifiedBy: null }), entry('us-undated', { lastVerifiedOn: null }), entry('us-stale', { lastVerifiedOn: '2026-08-14' }), entry('us-fresh', { lastVerifiedOn: '2026-08-15' })],
      },
    });
    writeFileSync(input, JSON.stringify(stale));
    const refused = cli(['sign', '--in', input, '--private-key', keyFile, '--key-id', 'k', '--out', output, '--release']);
    expect(refused.status).toBe(1);
    expect(refused.err).toContain('entry "us-unverified" (US) lacks verifiedBy or lastVerifiedOn');
    expect(refused.err).toContain('entry "us-undated" (US) lacks verifiedBy or lastVerifiedOn');
    expect(refused.err).toContain('entry "us-stale" (US) was last verified on 2026-08-14, more than 120 days ago');
    expect(refused.err).not.toContain('us-fresh');
    expect(existsSync(output)).toBe(false);
    expect(checkRegistryForRelease(stale, T0)).toHaveLength(3);
    expect(checkRegistryForRelease(registry(), T0)).toEqual([]);

    // Without --release the same file signs (for development), and the tool says the gate was not checked.
    const dev = cli(['sign', '--in', input, '--private-key', keyFile, '--key-id', 'k', '--out', output]);
    expect(dev.status).toBe(0);
    expect(dev.out).toContain('gate G3');
  });

  it('gate G3: --release refuses a verification date in the future, which the 120-day rule alone would pass for as long as it lies ahead', () => {
    const pair = generateRegistryKeyPair();
    const dated = (lastVerifiedOn: string) => registry(5, { regions: { ...registry().regions, US: [entry('us-dated', { lastVerifiedOn })] } });
    const release = (lastVerifiedOn: string) => {
      const result = signRegistry(dated(lastVerifiedOn), pair.privateKeyPem, 'registry-2026a', { nowMs: T0, release: true });
      return result.ok ? [] : result.problems;
    };
    // T0 is 2026-12-13 12:00 UTC. A mistyped year and plainly bogus dates:
    for (const future of ['2026-12-15', '2027-12-01', '2099-01-01', '9999-12-31']) {
      expect(release(future)).toEqual([`entry "us-dated" (US) has lastVerifiedOn ${future}, which is in the future`]);
    }
    // Today passes; so does the 14th, which has already begun east of UTC+12 (the verifier writes a local date).
    for (const fine of ['2026-12-13', '2026-12-14', '2026-12-01', '2026-08-15']) expect(release(fine)).toEqual([]);
    // Just before UTC midnight the calendar furthest ahead is still on the 14th.
    const late = Date.UTC(2026, 11, 13, 23, 59, 59);
    expect(checkRegistryForRelease(dated('2026-12-14'), late)).toEqual([]);
    expect(checkRegistryForRelease(dated('2026-12-15'), late)).toHaveLength(1);
    // The old rule still holds at the other end.
    expect(release('2026-08-14')).toEqual(['entry "us-dated" (US) was last verified on 2026-08-14, more than 120 days ago']);

    // A date the calendar does not have says nothing about when the entry was checked.
    for (const bogus of ['2026-11-31', '2026-02-30', '2025-02-29']) {
      expect(release(bogus)).toEqual([`entry "us-dated" (US) has lastVerifiedOn ${bogus}, which is not a calendar date`]);
    }

    // Over the command line: refused, with nothing written.
    const dir = tempDir();
    const keyFile = join(dir, 'k.pem');
    writeFileSync(keyFile, pair.privateKeyPem);
    writeFileSync(join(dir, 'registry.json'), JSON.stringify(dated('2027-12-01')));
    const refused = cli(['sign', '--in', join(dir, 'registry.json'), '--private-key', keyFile, '--key-id', 'registry-2026a', '--out', join(dir, 'out.json'), '--release']);
    expect(refused.status).toBe(1);
    expect(refused.err).toContain('which is in the future');
    expect(existsSync(join(dir, 'out.json'))).toBe(false);
    // The gate is the release gate: a development signing does not apply it.
    expect(signRegistry(dated('2027-12-01'), pair.privateKeyPem, 'k', { nowMs: T0 }).ok).toBe(true);
  });

  it('runs as a command on every Node the package allows (engines ^22.18): the entry check does not depend on import.meta.main', () => {
    const tool = join(import.meta.dirname, '..', '..', 'tools', 'sign-registry.ts');
    // The range the guard has to work in is the one the package declares; Node 22.13 to 22.17 are outside it.
    const engines = (JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'package.json'), 'utf8')) as { engines?: { node?: string } }).engines?.node ?? '';
    const floor = /^\^22\.(\d+)/.exec(engines)?.[1];
    expect(floor === undefined ? Number.NaN : Number(floor)).toBeGreaterThanOrEqual(18);
    // The check itself: the started script, symbolic links resolved, is this module.
    expect(isEntryPoint(tool, tool)).toBe(true);
    const dir = tempDir();
    const link = join(dir, 'sign-registry-link.ts');
    symlinkSync(tool, link);
    expect(isEntryPoint(link, tool)).toBe(true);
    expect(isEntryPoint(join(import.meta.dirname, 'registry.test.ts'), tool)).toBe(false);
    expect(isEntryPoint(join(dir, 'missing.ts'), tool)).toBe(false);
    expect(isEntryPoint(undefined, tool)).toBe(false);
    expect(isEntryPoint('', tool)).toBe(false);
    // Where import.meta.main is undefined a guard built on it makes the tool do nothing and exit 0; the path check cannot.
    expect(readFileSync(tool, 'utf8')).not.toMatch(/if \(import\.meta\.main\)/);

    // Started as a script it really runs: usage and status 2 with no arguments, a key file with keygen.
    // Plain `node <file>.ts`, as the package scripts and the tool's own usage text have it: from 22.18 Node
    // strips types without a flag.
    const run = (args: string[]) => spawnSync(process.execPath, [tool, ...args], { encoding: 'utf8', timeout: 30_000 });
    const usage = run([]);
    expect(usage.status).toBe(2);
    expect(usage.stderr).toContain('Usage:');
    expect(usage.stdout).toBe('');
    const keyFile = join(dir, 'registry.key.pem');
    const keygen = run(['keygen', '--key-id', 'registry-2026a', '--private-key-out', keyFile]);
    expect(keygen.status).toBe(0);
    expect(keygen.stdout).toContain('public key base64:');
    expect(readFileSync(keyFile, 'utf8')).toContain('BEGIN PRIVATE KEY');
    // Imported (as this test file does), it runs nothing: importing it printed no usage and set no exit status.
    expect(process.exitCode ?? 0).toBe(0);
  });

  it('refuses a registry the app would reject or that is internally wrong', () => {
    const pair = generateRegistryKeyPair();
    const problems = (reg: unknown): string[] => {
      const result = signRegistry(reg, pair.privateKeyPem, 'k', { nowMs: T0 });
      return result.ok ? [] : result.problems;
    };
    expect(problems(registry())).toEqual([]);
    expect(problems({ ...registry(), version: 0 })[0]).toContain('version');
    const { ZZ: _dropped, ...withoutZz } = registry().regions;
    expect(problems({ ...registry(), regions: withoutZz }).length).toBeGreaterThan(0);
    expect(problems(registry(1, { issuedAt: new Date(T0 + 25 * 60 * 60 * 1000).toISOString() }))[0]).toContain('24 hours in the future');
    expect(problems(registry(1, { issuedAt: new Date(T0 + 23 * 60 * 60 * 1000).toISOString() }))).toEqual([]);
    expect(checkRegistry(registry(1, { regions: { ...registry().regions, GB: [entry('gb-x', { subRegions: ['US-TX'] })] } }), T0)).toEqual([
      'entry "gb-x": US-TX is not a sub-region of GB',
    ]);
    expect(checkRegistry(registry(1, { regions: { ...registry().regions, GB: [entry('us-directory')] } }), T0)).toEqual(['duplicate entry id "us-directory"']);
    expect(checkRegistry(registry(1, { regions: { ...registry().regions, AU: [entry('au-dead', { kind: 'crisis_line', url: null })] } }), T0)).toEqual([
      'entry "au-dead" has no way to be reached (call, sms and url are all null)',
    ]);
  });

  it('refuses entries the app itself would reject: undialable values, non-https links, an emergency entry without a number', () => {
    const inAu = (...entries: ResourceEntry[]) => checkRegistry(registry(1, { regions: { ...registry().regions, AU: entries } }), T0);
    expect(inAu(entry('au-ok', { kind: 'crisis_line', call: '+00 (00) 00-00', sms: '00 00 00', url: null }))).toEqual([]);
    expect(inAu(entry('au-letters', { kind: 'crisis_line', call: 'CALL-NOW' }))).toEqual(['entry "au-letters": "CALL-NOW" is not a dialable value']);
    expect(inAu(entry('au-scheme', { kind: 'crisis_line', sms: 'sms:00 00 00' }))).toEqual(['entry "au-scheme": "sms:00 00 00" is not a dialable value']);
    expect(inAu(entry('au-http', { url: 'http://example.invalid/au' }))).toEqual(['entry "au-http": the url must be an https link']);
    expect(inAu(entry('au-script', { url: 'javascript:alert(1)' }))).toEqual(['entry "au-script": the url must be an https link']);
    expect(inAu(entry('au-emergency', { kind: 'emergency' }))).toEqual(['entry "au-emergency": an emergency entry needs a number']);
    expect(inAu(entry('au-finder', { kind: 'treatment_finder', call: '00 00 00', url: null }))).toEqual(['entry "au-finder": a treatment_finder entry needs a url']);
    expect(inAu(entry('au-e1', { kind: 'emergency', call: '00 00 00' }), entry('au-e2', { kind: 'emergency', call: '00 00 00' }))).toEqual([
      'AU: more than one country-wide emergency entry',
    ]);
  });

  // The entry rules are the protocol's (shared/protocol/registry.ts), applied by the app before it accepts an
  // update and by this tool before it signs: one function, so the tool cannot sign what every device ignores.
  it('the entry rules are the protocol’s own: the tool adds only whole-file id uniqueness and the issuedAt bound', () => {
    expect(DIALABLE_PATTERN).toBe(PROTOCOL_DIALABLE_PATTERN);
    expect(HTTPS_URL_PATTERN).toBe(PROTOCOL_HTTPS_URL_PATTERN);
    const everyRefusal = registry(1, {
      regions: {
        ...registry().regions,
        AU: [
          entry('au-sub', { subRegions: ['US-TX'] }),
          entry('au-letters', { kind: 'crisis_line', call: 'CALL-NOW' }),
          entry('au-http', { url: 'http://example.invalid/au' }),
          entry('au-dead', { kind: 'crisis_line', url: null }),
          entry('au-emergency', { kind: 'emergency' }),
          entry('au-finder', { kind: 'treatment_finder', call: '00 00 00', url: null }),
          entry('au-twice'),
          entry('au-twice'),
        ],
      },
    });
    const refusals = registryProblems(everyRefusal);
    expect(refusals).toEqual([
      'entry "au-sub": US-TX is not a sub-region of AU',
      'entry "au-letters": "CALL-NOW" is not a dialable value',
      'entry "au-http": the url must be an https link',
      'entry "au-dead" has no way to be reached (call, sms and url are all null)',
      'entry "au-emergency": an emergency entry needs a number',
      'entry "au-finder": a treatment_finder entry needs a url',
      'duplicate entry id "au-twice" in AU',
    ]);
    // one entry at a time, the same reasons
    expect(resourceEntryProblems(entry('x', { kind: 'emergency', url: null }), 'AU')).toEqual([
      'entry "x" has no way to be reached (call, sms and url are all null)',
      'entry "x": an emergency entry needs a number',
    ]);
    expect(resourceEntryProblems(entry('x', { subRegions: ['AU-NSW'] }), 'AU')).toEqual([]);
    // the tool refuses everything the app's rule refuses...
    const toolRefusals = checkRegistry(everyRefusal, T0);
    expect(toolRefusals).toEqual([...refusals.slice(0, -1), 'duplicate entry id "au-twice"']);
    // ...and one thing more: the same id under two countries, which the app's rule (unique within a country) lets through
    const sharedId = registry(1, { regions: { ...registry().regions, GB: [entry('us-directory')] } });
    expect(registryProblems(sharedId)).toEqual([]);
    expect(registryProblems(sharedId, { idsUniqueAcrossRegions: true })).toEqual(['duplicate entry id "us-directory"']);
    expect(checkRegistry(sharedId, T0)).toEqual(['duplicate entry id "us-directory"']);
    // a clean registry is clean under both
    expect(registryProblems(registry())).toEqual([]);
    expect(checkRegistry(registry(), T0)).toEqual([]);
  });

  // Where the app is checked out next to the server: it applies the same protocol function and keeps no
  // pattern of its own, and the development key prefix is the same word on both sides. A server-only
  // checkout has nothing to compare with and skips this.
  const appSafety = join(import.meta.dirname, '..', '..', '..', 'mobile', 'src', 'domain', 'safety');
  it.skipIf(!existsSync(join(appSafety, 'registry.ts')))('the app accepts a registry with the same protocol rules, not with a copy (mobile/src/domain/safety/registry.ts)', () => {
    const rules = readFileSync(join(appSafety, 'registry.ts'), 'utf8');
    expect(rules).toMatch(/registryProblems as protocolRegistryProblems,?\s*\} from '@\/contracts\/generated\/protocol\/registry'/);
    expect(rules).toMatch(/return protocolRegistryProblems\(registry\);/);
    // no rule of its own is left behind: no dialable or link pattern, no per-entry refusal text
    expect(rules).not.toMatch(/https:\\\/\\\//);
    expect(rules).not.toMatch(/\[0-9 \(\)-\]/);
    expect(rules).not.toMatch(/is not a dialable value|must be https|needs a number|needs a url/);
    const keys = readFileSync(join(appSafety, 'registryKeys.ts'), 'utf8');
    expect(/export const DEV_KEY_ID_PREFIX = '([^']+)';/.exec(keys)?.[1]).toBe(DEV_KEY_ID_PREFIX);
  });

  it('gate G3: --release refuses a development key id', () => {
    const pair = generateRegistryKeyPair();
    const dev = signRegistry(registry(), pair.privateKeyPem, 'DEV-ONLY-registry-key-1', { nowMs: T0, release: true });
    expect(dev.ok).toBe(false);
    if (!dev.ok) expect(dev.problems).toEqual(['key id "DEV-ONLY-registry-key-1" is a development key; a release is signed with a production key kept offline']);
    expect(signRegistry(registry(), pair.privateKeyPem, 'DEV-ONLY-registry-key-1', { nowMs: T0 }).ok).toBe(true);
    expect(signRegistry(registry(), pair.privateKeyPem, 'registry-2026a', { nowMs: T0, release: true }).ok).toBe(true);
  });

  it('--stamp sets issuedAt to the signing time; unknown fields are not shipped', () => {
    const pair = generateRegistryKeyPair();
    const withExtras = { ...registry(9), internalNote: 'do not ship', regions: { ...registry().regions, ZZ: [{ ...entry('zz-directory'), reviewerEmail: 'someone@example.invalid' }] } };
    const result = signRegistry(withExtras, pair.privateKeyPem, 'k', { nowMs: T0 + 1234, stamp: true });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const payload = Buffer.from(result.signed.payloadB64, 'base64').toString('utf8');
    expect(payload).not.toContain('do not ship');
    expect(payload).not.toContain('reviewerEmail');
    expect((JSON.parse(payload) as Registry).issuedAt).toBe(new Date(T0 + 1234).toISOString());
    expect(deviceVerifies(result.signed, pair.publicKeyBase64)).toBe(true);
  });

  it('only signs with an Ed25519 key and a plain key id, and reports bad usage with status 2', async () => {
    const pair = generateRegistryKeyPair();
    const bytes = Buffer.from(JSON.stringify(registry()));
    expect(() => signRegistryBytes(bytes, pair.privateKeyPem, 'has spaces')).toThrow('key id');
    const { generateKeyPairSync } = await import('node:crypto');
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
    expect(() => signRegistryBytes(bytes, rsa, 'k')).toThrow('not an Ed25519 key');

    expect(cli([]).status).toBe(2);
    expect(cli(['sign', '--in']).status).toBe(2);
    expect(cli(['sign', '--in', 'a.json']).status).toBe(2);
    expect(cli(['publish']).status).toBe(2);
    expect(cli(['sign', '--bogus', 'x']).status).toBe(2);
    const missing = cli(['sign', '--in', '/nonexistent/registry.json', '--private-key', '/nonexistent/key', '--key-id', 'k', '--out', '/nonexistent/out.json']);
    expect(missing.status).toBe(1);
    expect(missing.err).toContain('Failed');
  });

  it('the private key never reaches the server: nothing under src/ can sign', () => {
    const src = join(import.meta.dirname, '..', '..', 'src');
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? (name === 'generated' ? [] : files(path)) : [path];
      });
    for (const path of files(src)) {
      // Code only: comments may say where signing happens.
      const text = readFileSync(path, 'utf8')
        .split('\n')
        .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
        .join('\n');
      expect(text, path).not.toMatch(/createPrivateKey|generateKeyPair|sign-registry|PRIVATE KEY/);
      expect(text, path).not.toMatch(/subtle\.sign\(\s*['"{][^)]*Ed25519/);
    }
  });
});
