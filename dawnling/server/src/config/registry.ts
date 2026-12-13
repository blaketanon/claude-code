// Hosting of the crisis-resource registry (spec 10.11). The registry is signed OFFLINE with Ed25519
// (tools/sign-registry.ts); the private key is never on the server. The server only hosts the signed file
// and can check it, it cannot produce one.
//
// `SignedRegistry` = { payloadB64, sigB64, keyId }: standard base64 of the UTF-8 JSON bytes of a
// `Registry`, standard base64 of the 64-byte signature over exactly those bytes, and the name of the key.
// The device verifies the signature itself against the two public keys bundled in the app; a file that
// fails there is ignored by the device, so nothing here is a trust anchor. Checking on the server only
// stops a damaged or mismatched file from being served at all.
import type { Env } from '../env.ts';
import { RegistrySchema, SignedRegistrySchema } from '../generated/protocol/registry.ts';
import type { Registry, SignedRegistry } from '../generated/protocol/registry.ts';
import { base64ToBytes, utf8Decode } from '../auth/encoding.ts';

export interface HostedRegistry {
  signed: SignedRegistry;
  /** `version` of the payload, for `RemoteConfig.registryVersion`. */
  version: number;
}

/** Resolves what `GET /v1/registry` serves, or null when no valid registry is hosted. Never rejects. */
export type RegistrySource = () => Promise<HostedRegistry | null>;

export interface ParsedSignedRegistry {
  signed: SignedRegistry;
  registry: Registry;
  /** The exact bytes that were signed. */
  payload: Uint8Array<ArrayBuffer>;
  signature: Uint8Array<ArrayBuffer>;
}

const STANDARD_BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** Validates the envelope and the payload inside it. null for anything that is not a well-formed signed registry. */
export function parseSignedRegistry(value: unknown): ParsedSignedRegistry | null {
  const envelope = SignedRegistrySchema.safeParse(value);
  if (!envelope.success) return null;
  const { payloadB64, sigB64, keyId } = envelope.data;
  if (!STANDARD_BASE64.test(payloadB64) || !STANDARD_BASE64.test(sigB64)) return null;
  const payload = base64ToBytes(payloadB64);
  const signature = base64ToBytes(sigB64);
  if (payload === null || signature === null || signature.length !== 64) return null;
  const text = utf8Decode(payload);
  if (text === null) return null;
  let json: unknown;
  try {
    json = JSON.parse(text) as unknown;
  } catch {
    return null;
  }
  const registry = RegistrySchema.safeParse(json);
  if (!registry.success) return null;
  return { signed: { payloadB64, sigB64, keyId }, registry: registry.data, payload, signature };
}

/**
 * Ed25519 verification over the raw payload bytes with WebCrypto. `publicKeys` maps a key id to the
 * base64 of the 32-byte public key. False when the key id is unknown or the signature does not verify.
 */
export async function verifySignedRegistry(parsed: ParsedSignedRegistry, publicKeys: Readonly<Record<string, string>>): Promise<boolean> {
  const encoded = Object.hasOwn(publicKeys, parsed.signed.keyId) ? publicKeys[parsed.signed.keyId] : undefined;
  if (encoded === undefined) return false;
  const raw = base64ToBytes(encoded);
  if (raw === null || raw.length !== 32) return false;
  try {
    const key = await crypto.subtle.importKey('raw', raw, { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'Ed25519' }, key, parsed.signature, parsed.payload);
  } catch {
    return false;
  }
}

/**
 * Checks a candidate for hosting: well-formed, and, when public keys are configured
 * (REGISTRY_PUBLIC_KEYS), signed by one of them.
 */
export async function hostableRegistry(value: unknown, publicKeys: Readonly<Record<string, string>>): Promise<HostedRegistry | null> {
  const parsed = parseSignedRegistry(value);
  if (parsed === null) return null;
  if (Object.keys(publicKeys).length > 0 && !(await verifySignedRegistry(parsed, publicKeys))) return null;
  return { signed: parsed.signed, version: parsed.registry.version };
}

/** A source that always serves the same registry (tests, or a registry loaded by the composition root). */
export function staticRegistrySource(hosted: HostedRegistry | null): RegistrySource {
  return async () => hosted;
}

export interface FileRegistryOptions {
  publicKeys?: Readonly<Record<string, string>>;
  /** How long a read is reused before the file is looked at again. Default 60 s. */
  recheckMs?: number;
  now?: () => number;
}

/** A registry file is a few hundred kilobytes at most; anything larger is not one. */
const MAX_REGISTRY_FILE_BYTES = 2 * 1024 * 1024;

/**
 * Serves the signed registry from a file (`REGISTRY_FILE`, by default `<DATA_DIR>/registry.signed.json`),
 * re-reading it when it changes so an operator can publish a new registry without a restart. A missing,
 * unreadable or invalid file serves nothing: the app keeps its bundled registry.
 *
 * `node:fs` is imported on first use, so importing this module stays runtime-agnostic; on a runtime
 * without it the source resolves null.
 */
export function fileRegistrySource(path: string, options: FileRegistryOptions = {}): RegistrySource {
  const publicKeys = options.publicKeys ?? {};
  const recheckMs = options.recheckMs ?? 60_000;
  const now = options.now ?? (() => Date.now());
  let cached: { stamp: string; hosted: HostedRegistry | null } | null = null;
  let checkedAt = Number.NEGATIVE_INFINITY;

  return async () => {
    const at = now();
    if (cached !== null && at - checkedAt < recheckMs) return cached.hosted;
    checkedAt = at;
    try {
      const { readFile, stat } = await import('node:fs/promises');
      const info = await stat(path);
      const stamp = `${info.size}:${info.mtimeMs}`;
      if (cached !== null && cached.stamp === stamp) return cached.hosted;
      if (!info.isFile() || info.size > MAX_REGISTRY_FILE_BYTES) {
        cached = { stamp, hosted: null };
        return null;
      }
      let json: unknown;
      try {
        json = JSON.parse(await readFile(path, 'utf8')) as unknown;
      } catch {
        json = undefined;
      }
      cached = { stamp, hosted: await hostableRegistry(json, publicKeys) };
      return cached.hosted;
    } catch {
      cached = { stamp: 'missing', hosted: null };
      return null;
    }
  };
}

/** The source `createApp` uses when it is not given one. */
export function defaultRegistrySource(env: Pick<Env, 'registryFile' | 'registryPublicKeys'>): RegistrySource {
  return fileRegistrySource(env.registryFile, { publicKeys: env.registryPublicKeys });
}
