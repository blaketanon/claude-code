// Offline signing of the crisis-resource registry (spec 10.11, gate G3).
//
// Run this on the machine that holds the private key, never on the server: the server only hosts the
// signed file (GET /v1/registry) and has no way to produce one. Two public keys are bundled in the app
// for rotation; `keyId` says which one signed.
//
//   node tools/sign-registry.ts keygen --key-id <id> --private-key-out <file>
//       Creates an Ed25519 key pair. Writes the private key (PKCS#8 PEM, mode 0600) and prints the public
//       key as base64 and hex of its 32 raw bytes, for bundling in the app.
//
//   node tools/sign-registry.ts sign --in <registry.json> --private-key <file> --key-id <id> --out <signed.json>
//                                    [--stamp] [--release]
//       Validates the registry, signs it and writes { payloadB64, sigB64, keyId }.
//       --stamp     set `issuedAt` to the current time before signing
//       --release   gate G3: refuse if any entry lacks `verifiedBy` or `lastVerifiedOn`, or was verified
//                   more than 120 days ago, or carries a verification date that is not a calendar date or
//                   lies in the future, or if the key id is a development key (DEV-ONLY-...)
//
//   node tools/sign-registry.ts verify --in <signed.json> --public-key <base64>
//       Checks a signed file the way the device does: signature over the raw payload bytes, then the payload.
//
// What is signed is the UTF-8 bytes of the validated registry, re-serialised (so nothing the schema does
// not know is shipped). `payloadB64` holds exactly those bytes; the signature covers exactly those bytes.
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { COUNTRY_CODES, isSubRegionOf } from '../src/generated/protocol/common.ts';
import { REGISTRY_MAX_FUTURE_ISSUE_HOURS, RegistrySchema, SignedRegistrySchema } from '../src/generated/protocol/registry.ts';
import type { Registry, SignedRegistry } from '../src/generated/protocol/registry.ts';

/** Gate G3: an entry must have been verified within this many days. */
export const MAX_VERIFICATION_AGE_DAYS = 120;

const DAY_MS = 24 * 60 * 60 * 1000;
/** The furthest a local calendar is ahead of UTC (UTC+14): a date later than that has not begun anywhere. */
const MAX_AHEAD_OF_UTC_MS = 14 * 60 * 60 * 1000;
/** DER prefix of an Ed25519 SubjectPublicKeyInfo; the 32 raw key bytes follow it. */
const SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

export interface RegistryKeyPair {
  /** PKCS#8 PEM. Stays offline. */
  privateKeyPem: string;
  /** Standard base64 of the 32-byte public key: what the app bundles and what REGISTRY_PUBLIC_KEYS takes. */
  publicKeyBase64: string;
}

function rawPublicKey(key: KeyObject): Buffer {
  const spki = key.export({ format: 'der', type: 'spki' });
  if (spki.length !== SPKI_PREFIX.length + 32 || !spki.subarray(0, SPKI_PREFIX.length).equals(SPKI_PREFIX)) {
    throw new Error('not an Ed25519 public key');
  }
  return spki.subarray(SPKI_PREFIX.length);
}

function publicKeyFromRaw(publicKeyBase64: string): KeyObject {
  const raw = Buffer.from(publicKeyBase64, 'base64');
  if (raw.length !== 32) throw new Error('the public key must be 32 bytes, base64-encoded');
  return createPublicKey({ key: Buffer.concat([SPKI_PREFIX, raw]), format: 'der', type: 'spki' });
}

export function generateRegistryKeyPair(): RegistryKeyPair {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return {
    privateKeyPem: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
    publicKeyBase64: rawPublicKey(publicKey).toString('base64'),
  };
}

/** The public key (base64 of 32 raw bytes) that belongs to a private key. */
export function publicKeyOf(privateKeyPem: string): string {
  return rawPublicKey(createPublicKey(createPrivateKey(privateKeyPem))).toString('base64');
}

/** Development key ids carry this prefix in the app (mobile/src/domain/safety/registryKeys.ts). Never for a release. */
export const DEV_KEY_ID_PREFIX = 'DEV-ONLY-';

// What a dialable value and a link may look like. These mirror the app's own acceptance rules
// (mobile/src/domain/safety/registry.ts), which are the authority: a registry the app would reject is
// refused here, before it is signed, instead of being silently ignored by every device.
const DIALABLE = /^\+?[0-9][0-9 ()-]{1,24}$/;
const HTTPS_URL = /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?:[/?#][^\s]*)?$/i;

/** Problems that make a registry unfit to sign at all. Empty = fine. */
export function checkRegistry(registry: Registry, nowMs: number): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const country of COUNTRY_CODES) {
    const entries = registry.regions[country] ?? [];
    if (entries.filter((entry) => entry.kind === 'emergency' && entry.subRegions === null).length > 1) {
      problems.push(`${country}: more than one country-wide emergency entry`);
    }
    for (const entry of entries) {
      if (seen.has(entry.id)) problems.push(`duplicate entry id "${entry.id}"`);
      seen.add(entry.id);
      for (const subRegion of entry.subRegions ?? []) {
        if (!isSubRegionOf(country, subRegion)) problems.push(`entry "${entry.id}": ${subRegion} is not a sub-region of ${country}`);
      }
      for (const value of [entry.call, entry.sms, entry.textRelay]) {
        if (value !== null && !DIALABLE.test(value)) problems.push(`entry "${entry.id}": "${value}" is not a dialable value`);
      }
      if (entry.url !== null && !HTTPS_URL.test(entry.url)) problems.push(`entry "${entry.id}": the url must be an https link`);
      if (entry.call === null && entry.sms === null && entry.url === null) {
        problems.push(`entry "${entry.id}" has no way to be reached (call, sms and url are all null)`);
      }
      if (entry.kind === 'emergency' && entry.call === null) problems.push(`entry "${entry.id}": an emergency entry needs a number`);
      if ((entry.kind === 'treatment_finder' || entry.kind === 'directory') && entry.url === null) {
        problems.push(`entry "${entry.id}": a ${entry.kind} entry needs a url`);
      }
    }
  }
  if (Date.parse(registry.issuedAt) > nowMs + REGISTRY_MAX_FUTURE_ISSUE_HOURS * 60 * 60 * 1000) {
    problems.push(`issuedAt is more than ${REGISTRY_MAX_FUTURE_ISSUE_HOURS} hours in the future; the app would reject it`);
  }
  return problems;
}

/** True for 'YYYY-MM-DD' that names a day of the calendar (the wire pattern alone lets 2026-02-31 through). */
function isCalendarDay(day: string): boolean {
  const ms = Date.parse(`${day}T00:00:00.000Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === day;
}

/**
 * Gate G3 (10.11): every entry names who verified it and when; the date is a real one, no more than 120
 * days ago and not in the future. A future date is refused because the 120-day rule would otherwise pass
 * it for as long as it lies ahead: a mistyped year would keep an entry "verified" for years. The verifier
 * writes a local date, so "future" means a date that has not begun anywhere on Earth yet. Empty = passes.
 */
export function checkRegistryForRelease(registry: Registry, nowMs: number): string[] {
  const problems: string[] = [];
  const oldest = new Date(nowMs - MAX_VERIFICATION_AGE_DAYS * DAY_MS).toISOString().slice(0, 10);
  const latest = new Date(nowMs + MAX_AHEAD_OF_UTC_MS).toISOString().slice(0, 10);
  for (const country of COUNTRY_CODES) {
    for (const entry of registry.regions[country] ?? []) {
      if (entry.verifiedBy === null || entry.lastVerifiedOn === null) {
        problems.push(`entry "${entry.id}" (${country}) lacks verifiedBy or lastVerifiedOn`);
      } else if (!isCalendarDay(entry.lastVerifiedOn)) {
        problems.push(`entry "${entry.id}" (${country}) has lastVerifiedOn ${entry.lastVerifiedOn}, which is not a calendar date`);
      } else if (entry.lastVerifiedOn > latest) {
        problems.push(`entry "${entry.id}" (${country}) has lastVerifiedOn ${entry.lastVerifiedOn}, which is in the future`);
      } else if (entry.lastVerifiedOn < oldest) {
        problems.push(`entry "${entry.id}" (${country}) was last verified on ${entry.lastVerifiedOn}, more than ${MAX_VERIFICATION_AGE_DAYS} days ago`);
      }
    }
  }
  return problems;
}

/** Signs the given bytes as they are. `payload` must be the UTF-8 JSON of a valid `Registry`. */
export function signRegistryBytes(payload: Uint8Array, privateKeyPem: string, keyId: string): SignedRegistry {
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(keyId)) throw new Error('key id must be 1-64 characters of [A-Za-z0-9._-]');
  const privateKey = createPrivateKey(privateKeyPem);
  if (privateKey.asymmetricKeyType !== 'ed25519') throw new Error('the private key is not an Ed25519 key');
  const signature = sign(null, payload, privateKey);
  return { payloadB64: Buffer.from(payload).toString('base64'), sigB64: signature.toString('base64'), keyId };
}

export interface SignOptions {
  nowMs: number;
  /** Set `issuedAt` to `nowMs`. */
  stamp?: boolean;
  /** Apply gate G3. */
  release?: boolean;
}

export type SignResult = { ok: true; signed: SignedRegistry; registry: Registry } | { ok: false; problems: string[] };

/** Validates, optionally stamps, and signs a registry given as parsed JSON. */
export function signRegistry(input: unknown, privateKeyPem: string, keyId: string, options: SignOptions): SignResult {
  const parsed = RegistrySchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, problems: parsed.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`) };
  }
  const registry: Registry = options.stamp === true ? { ...parsed.data, issuedAt: new Date(options.nowMs).toISOString() } : parsed.data;
  const problems = [...checkRegistry(registry, options.nowMs), ...(options.release === true ? checkRegistryForRelease(registry, options.nowMs) : [])];
  if (options.release === true && keyId.startsWith(DEV_KEY_ID_PREFIX)) {
    problems.push(`key id "${keyId}" is a development key; a release is signed with a production key kept offline`);
  }
  if (problems.length > 0) return { ok: false, problems };
  const payload = Buffer.from(JSON.stringify(registry), 'utf8');
  return { ok: true, signed: signRegistryBytes(payload, privateKeyPem, keyId), registry };
}

export type VerifyResult = { ok: true; registry: Registry } | { ok: false; problem: string };

/** What the device does (10.11): the signature over the raw payload bytes first, then the payload itself. */
export function verifySignedRegistryFile(input: unknown, publicKeyBase64: string): VerifyResult {
  const envelope = SignedRegistrySchema.safeParse(input);
  if (!envelope.success) return { ok: false, problem: 'not a signed registry: expected { payloadB64, sigB64, keyId }' };
  const payload = Buffer.from(envelope.data.payloadB64, 'base64');
  const signature = Buffer.from(envelope.data.sigB64, 'base64');
  let valid = false;
  try {
    valid = signature.length === 64 && verify(null, payload, publicKeyFromRaw(publicKeyBase64), signature);
  } catch {
    valid = false;
  }
  if (!valid) return { ok: false, problem: 'the signature does not verify with this public key' };
  let json: unknown;
  try {
    json = JSON.parse(payload.toString('utf8')) as unknown;
  } catch {
    return { ok: false, problem: 'the payload is not JSON' };
  }
  const registry = RegistrySchema.safeParse(json);
  if (!registry.success) return { ok: false, problem: 'the payload is not a valid registry' };
  return { ok: true, registry: registry.data };
}

// ---------------------------------------------------------------------------------------------------
// Command line
// ---------------------------------------------------------------------------------------------------

export interface CliIo {
  out: (line: string) => void;
  err: (line: string) => void;
  nowMs: () => number;
}

const USAGE = [
  'Usage:',
  '  node tools/sign-registry.ts keygen --key-id <id> --private-key-out <file> [--force]',
  '  node tools/sign-registry.ts sign --in <registry.json> --private-key <file> --key-id <id> --out <signed.json> [--stamp] [--release]',
  '  node tools/sign-registry.ts verify --in <signed.json> --public-key <base64>',
].join('\n');

const VALUE_FLAGS = ['--key-id', '--private-key-out', '--in', '--private-key', '--out', '--public-key'];
const SWITCH_FLAGS = ['--force', '--stamp', '--release'];

function parseArgs(args: readonly string[]): { values: Map<string, string>; switches: Set<string> } | null {
  const values = new Map<string, string>();
  const switches = new Set<string>();
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === undefined) return null;
    if (SWITCH_FLAGS.includes(arg)) {
      switches.add(arg);
    } else if (VALUE_FLAGS.includes(arg)) {
      const value = args[i + 1];
      if (value === undefined || value.startsWith('--')) return null;
      values.set(arg, value);
      i += 1;
    } else {
      return null;
    }
  }
  return { values, switches };
}

function readJsonFile(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8')) as unknown;
}

/** Runs the tool. Returns the process exit status: 0 done, 1 refused, 2 bad usage. */
export function main(argv: readonly string[], io: CliIo): number {
  const [command, ...rest] = argv;
  const args = parseArgs(rest);
  if (command === undefined || args === null) {
    io.err(USAGE);
    return 2;
  }
  const { values, switches } = args;
  try {
    if (command === 'keygen') {
      const keyId = values.get('--key-id');
      const out = values.get('--private-key-out');
      if (keyId === undefined || out === undefined) {
        io.err(USAGE);
        return 2;
      }
      if (existsSync(out) && !switches.has('--force')) {
        io.err(`${out} exists. Pass --force to replace it (the old key can no longer sign).`);
        return 1;
      }
      const pair = generateRegistryKeyPair();
      writeFileSync(out, pair.privateKeyPem, { mode: 0o600 });
      io.out(`key id:             ${keyId}`);
      io.out(`public key base64:  ${pair.publicKeyBase64}`);
      io.out(`public key hex:     ${Buffer.from(pair.publicKeyBase64, 'base64').toString('hex')}`);
      io.out(`private key:        ${out} (keep it offline; it must never be on the server)`);
      return 0;
    }

    if (command === 'sign') {
      const input = values.get('--in');
      const keyFile = values.get('--private-key');
      const keyId = values.get('--key-id');
      const out = values.get('--out');
      if (input === undefined || keyFile === undefined || keyId === undefined || out === undefined) {
        io.err(USAGE);
        return 2;
      }
      const privateKeyPem = readFileSync(keyFile, 'utf8');
      const result = signRegistry(readJsonFile(input), privateKeyPem, keyId, {
        nowMs: io.nowMs(),
        stamp: switches.has('--stamp'),
        release: switches.has('--release'),
      });
      if (!result.ok) {
        io.err('Not signed:');
        for (const problem of result.problems) io.err(`  - ${problem}`);
        return 1;
      }
      // Never ship a file the device would reject: verify with the public half before writing.
      const check = verifySignedRegistryFile(result.signed, publicKeyOf(privateKeyPem));
      if (!check.ok) {
        io.err(`Not signed: ${check.problem}`);
        return 1;
      }
      writeFileSync(out, `${JSON.stringify(result.signed)}\n`);
      const entries = COUNTRY_CODES.reduce((total, country) => total + (result.registry.regions[country]?.length ?? 0), 0);
      io.out(`signed registry version ${result.registry.version} (${entries} entries, issued ${result.registry.issuedAt}) with key "${keyId}" -> ${out}`);
      if (!switches.has('--release')) io.out('note: signed without --release; gate G3 (verifiedBy, lastVerifiedOn within the last 120 days) was not checked');
      return 0;
    }

    if (command === 'verify') {
      const input = values.get('--in');
      const publicKey = values.get('--public-key');
      if (input === undefined || publicKey === undefined) {
        io.err(USAGE);
        return 2;
      }
      const result = verifySignedRegistryFile(readJsonFile(input), publicKey);
      if (!result.ok) {
        io.err(`Invalid: ${result.problem}`);
        return 1;
      }
      io.out(`valid: registry version ${result.registry.version}, issued ${result.registry.issuedAt}`);
      return 0;
    }
  } catch (error) {
    io.err(`Failed: ${error instanceof Error ? error.message : 'unknown error'}`);
    return 1;
  }
  io.err(USAGE);
  return 2;
}

/**
 * True when `moduleFile` is the script the process was started with (`process.argv[1]`), symbolic links
 * resolved. This is what decides whether the command line runs. `import.meta.main` is not used for it:
 * Node 22 has that property only from 22.18, the package allows ^22.13, and where it is missing the tool
 * would print nothing, write nothing and exit 0.
 */
export function isEntryPoint(scriptPath: string | undefined, moduleFile: string): boolean {
  if (scriptPath === undefined || scriptPath === '') return false;
  try {
    return realpathSync(scriptPath) === realpathSync(moduleFile);
  } catch {
    return false;
  }
}

if (isEntryPoint(process.argv[1], fileURLToPath(import.meta.url))) {
  process.exitCode = main(process.argv.slice(2), {
    out: (line) => console.log(line),
    err: (line) => console.error(line),
    nowMs: () => Date.now(),
  });
}
