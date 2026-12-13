#!/usr/bin/env node
// Offline signing of the crisis-resource registry (spec 10.11). Plain Node 22, no dependencies.
//
//   node mobile/src/content/safety/tools/sign-registry.mjs keygen [--key-file <path>] [--force]
//       Generates two DEVELOPMENT Ed25519 key pairs (two public keys are bundled, for rotation), writes
//       the private keys to the key file and prints the public keys to paste into
//       mobile/src/domain/safety/registryKeys.ts.
//
//   node mobile/src/content/safety/tools/sign-registry.mjs sign [--registry <path>] [--key-file <path>]
//        [--key-id <id>] [--out <path>]
//       Signs the registry file and writes the envelope. With no --out it rewrites
//       mobile/src/content/safety/registry.signed.ts (the bundled registry and, for tests of the update
//       path, the same registry with `version` + 1). With --out <file>.json it writes one `SignedRegistry`
//       JSON document, which is what `GET /v1/registry` serves; add --version <n> to set its version.
//
//   node mobile/src/content/safety/tools/sign-registry.mjs verify --envelope <file>.json [--key-file <path>]
//
// THE PRIVATE KEY NEVER GOES IN GIT AND NEVER ON THE SERVER. The default key file is
// .dev-keys/registry-signing-key.json at the project root, which is git-ignored and lies outside both
// server/ (whose data/ directory is the proxy's DATA_DIR and may be copied to a host) and mobile/ (which is
// bundled). The keys this tool generates are development keys: their ids say so, and a release build must
// bundle production public keys instead (gate G3). A production key is generated and kept offline by its
// owner, not by this tool.
import { Buffer } from 'node:buffer';
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SAFETY_CONTENT = resolve(HERE, '..');
const PROJECT_ROOT = resolve(HERE, '../../../../..');
const DEFAULT_KEY_FILE = resolve(PROJECT_ROOT, '.dev-keys/registry-signing-key.json');
const DEFAULT_REGISTRY = resolve(SAFETY_CONTENT, 'registry.json');
const DEFAULT_OUT = resolve(SAFETY_CONTENT, 'registry.signed.ts');
const DEV_KEY_IDS = ['DEV-ONLY-registry-key-1', 'DEV-ONLY-registry-key-2'];

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const options = {};
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (!arg.startsWith('--')) throw new Error(`unexpected argument ${arg}`);
    const name = arg.slice(2);
    if (name === 'force') options.force = true;
    else {
      if (i + 1 >= rest.length) throw new Error(`--${name} needs a value`);
      options[name] = rest[i + 1];
      i += 1;
    }
  }
  return { command, options };
}

const publicKeyHex = (publicKey) => Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('hex');

function keygen(options) {
  const keyFile = resolve(options['key-file'] ?? DEFAULT_KEY_FILE);
  if (existsSync(keyFile) && !options.force) throw new Error(`${keyFile} exists. Pass --force to replace it (the bundled public keys must then change too).`);
  const keys = DEV_KEY_IDS.map((keyId) => {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    return {
      keyId,
      privateKeyPkcs8B64: privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
      publicKeyHex: publicKeyHex(publicKey),
    };
  });
  mkdirSync(dirname(keyFile), { recursive: true });
  writeFileSync(
    keyFile,
    `${JSON.stringify({ warning: 'DEVELOPMENT registry signing keys. Never commit this file. Never use these keys for a release.', createdAt: new Date().toISOString(), keys }, null, 2)}\n`,
    { mode: 0o600 }
  );
  console.log(`wrote ${keyFile}`);
  for (const key of keys) console.log(`${key.keyId}  public key (hex): ${key.publicKeyHex}`);
}

function loadKey(options) {
  const keyFile = resolve(options['key-file'] ?? DEFAULT_KEY_FILE);
  if (!existsSync(keyFile)) throw new Error(`no key file at ${keyFile}. Run "keygen" first (development only).`);
  const { keys } = JSON.parse(readFileSync(keyFile, 'utf8'));
  const keyId = options['key-id'] ?? keys[0].keyId;
  const key = keys.find((candidate) => candidate.keyId === keyId);
  if (!key) throw new Error(`key id ${keyId} is not in ${keyFile}`);
  const privateKey = createPrivateKey({ key: Buffer.from(key.privateKeyPkcs8B64, 'base64'), format: 'der', type: 'pkcs8' });
  return { keyId, privateKey, publicKey: createPublicKey(privateKey) };
}

/** Ed25519 over the raw payload bytes: `payloadB64` holds exactly the bytes that were signed. */
function envelope(registry, key) {
  const payload = Buffer.from(JSON.stringify(registry), 'utf8');
  return { payloadB64: payload.toString('base64'), sigB64: sign(null, payload, key.privateKey).toString('base64'), keyId: key.keyId };
}

function tsModule(bundled, update) {
  const literal = (value) => JSON.stringify(value, null, 2).replace(/"([A-Za-z0-9]+)":/g, '$1:').replace(/"/g, "'");
  return [
    '// GENERATED by tools/sign-registry.mjs from registry.json. Do not edit: change registry.json and sign again.',
    '// Signed with a DEVELOPMENT key (its id says so). Not imported by app code: tests and the e2e mock server use it.',
    "import type { SignedRegistry } from '@/contracts/types';",
    '',
    '/** registry.json exactly as bundled, as the `SignedRegistry` that `GET /v1/registry` would serve for it. */',
    `export const BUNDLED_REGISTRY_ENVELOPE: SignedRegistry = ${literal(bundled)};`,
    '',
    '/** The same entries with `version` raised by one: a valid update for tests of the refresh path (10.11). */',
    `export const DEV_REGISTRY_UPDATE_ENVELOPE: SignedRegistry = ${literal(update)};`,
    '',
  ].join('\n');
}

function signCommand(options) {
  const key = loadKey(options);
  const registry = JSON.parse(readFileSync(resolve(options.registry ?? DEFAULT_REGISTRY), 'utf8'));
  const out = resolve(options.out ?? DEFAULT_OUT);
  if (out.endsWith('.json')) {
    const version = options.version === undefined ? registry.version : Number(options.version);
    if (!Number.isInteger(version) || version < 1) throw new Error('--version must be a whole number >= 1');
    writeFileSync(out, `${JSON.stringify(envelope({ ...registry, version }, key), null, 2)}\n`);
  } else {
    writeFileSync(out, tsModule(envelope(registry, key), envelope({ ...registry, version: registry.version + 1 }, key)));
  }
  console.log(`signed registry version ${registry.version} with ${key.keyId} -> ${out}`);
}

function verifyCommand(options) {
  if (!options.envelope) throw new Error('verify needs --envelope <file>.json');
  const signed = JSON.parse(readFileSync(resolve(options.envelope), 'utf8'));
  const key = loadKey({ ...options, 'key-id': signed.keyId });
  const ok = verify(null, Buffer.from(signed.payloadB64, 'base64'), key.publicKey, Buffer.from(signed.sigB64, 'base64'));
  console.log(ok ? `signature ok (${signed.keyId})` : 'SIGNATURE DOES NOT VERIFY');
  if (!ok) process.exitCode = 1;
}

try {
  const { command, options } = parseArgs(process.argv.slice(2));
  if (command === 'keygen') keygen(options);
  else if (command === 'sign') signCommand(options);
  else if (command === 'verify') verifyCommand(options);
  else {
    console.error('Usage: sign-registry.mjs keygen | sign | verify   (see the header of this file)');
    process.exitCode = 2;
  }
} catch (error) {
  console.error(`sign-registry: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
