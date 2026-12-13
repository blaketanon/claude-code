// Registry verification (spec 10.11): Ed25519 over the raw payload bytes with a bundled public key, a
// strictly rising version (so a rollback is refused), `issuedAt` no more than 24 hours ahead, and every
// entry validated. Anything else returns null and the device keeps what it has.
// Pure: no react, react-native or expo import.
import { ed25519 } from '@noble/curves/ed25519.js';

import { fromBase64, fromHex, utf8Decode } from '@/contracts/bytes';
import { COUNTRY_CODES } from '@/contracts/generated/protocol/common';
import {
  REGISTRY_MAX_FUTURE_ISSUE_HOURS, RegistrySchema, SignedRegistrySchema, registryProblems as protocolRegistryProblems,
} from '@/contracts/generated/protocol/registry';
import type { VerifyRegistry } from '@/contracts/ports/rules';
import { daysBetween, isLocalDay } from '@/contracts/schemas';
import type { CountryCode, LocalDay, Registry } from '@/contracts/types';

import { DEV_KEY_ID_PREFIX, REGISTRY_PUBLIC_KEYS } from './registryKeys';

const SIGNATURE_BYTES = 64;
const PUBLIC_KEY_BYTES = 32;
const MS_PER_HOUR = 3_600_000;
const STRICT_BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

function decodeBase64(text: string): Uint8Array | null {
  if (text.length === 0 || text.length % 4 !== 0 || !STRICT_BASE64.test(text)) return null;
  try {
    return fromBase64(text);
  } catch {
    return null;
  }
}

/**
 * Every problem that makes a registry unusable (beyond its schema). [] = valid. These are the protocol's own
 * rules (shared/protocol/registry.ts: what a dialable value and a link may look like, what each kind of entry
 * needs, one country-wide emergency entry, ids unique within a country), and the offline signing tool applies
 * the same function before it signs, so the two cannot drift.
 */
export function registryProblems(registry: Registry): string[] {
  return protocolRegistryProblems(registry);
}

/** Parses and validates a registry payload: the schema, every country present, every entry acceptable. */
export function parseRegistry(value: unknown): Registry | null {
  const parsed = RegistrySchema.safeParse(value);
  if (!parsed.success) return null;
  const registry = parsed.data as Registry;
  if (!COUNTRY_CODES.every((country) => Array.isArray(registry.regions[country]))) return null;
  return registryProblems(registry).length === 0 ? registry : null;
}

/**
 * `verifyRegistry` against a given set of public keys (keyId -> 32-byte key as hex). Production uses the
 * bundled keys; a test passes the public half of a throw-away key pair.
 */
export function createVerifyRegistry(publicKeysHex: Readonly<Record<string, string>>): VerifyRegistry {
  return (signed, context) => {
    try {
      const envelope = SignedRegistrySchema.safeParse(signed);
      if (!envelope.success) return null;
      if (!Object.hasOwn(publicKeysHex, envelope.data.keyId)) return null;
      const publicKey = fromHex(publicKeysHex[envelope.data.keyId]);
      const payload = decodeBase64(envelope.data.payloadB64);
      const signature = decodeBase64(envelope.data.sigB64);
      if (payload === null || signature === null) return null;
      if (publicKey.length !== PUBLIC_KEY_BYTES || signature.length !== SIGNATURE_BYTES) return null;
      // The signature covers the raw payload bytes: nothing is parsed before it has verified.
      if (!ed25519.verify(signature, payload, publicKey)) return null;

      const registry = parseRegistry(JSON.parse(utf8Decode(payload)));
      if (registry === null) return null;
      // Monotonic version: an older or equal registry is a rollback (or a replay) and is refused.
      if (!(registry.version > context.currentVersion)) return null;
      // `issuedAt` no more than 24 h ahead. A value that has the right shape but is not a real instant
      // ("2027-13-45T99:99:99.000Z") parses to NaN, and NaN compares false with everything: refuse it outright.
      const issued = Date.parse(registry.issuedAt);
      const latestIssue = Date.parse(context.now) + REGISTRY_MAX_FUTURE_ISSUE_HOURS * MS_PER_HOUR;
      if (!Number.isFinite(issued) || !Number.isFinite(latestIssue) || issued > latestIssue) return null;
      return registry;
    } catch {
      return null;
    }
  };
}

/** 10.11 with the keys bundled in this build. */
export const verifyRegistry: VerifyRegistry = createVerifyRegistry(REGISTRY_PUBLIC_KEYS);

/** The unknown / international region: it has no lines of its own by design (10.11). */
const INTERNATIONAL: CountryCode = 'ZZ';

/** Gate G3: an entry's verification may be at most this old in a release build. */
export const REGISTRY_VERIFICATION_MAX_AGE_DAYS = 120;

/**
 * Release gate G3 as data: every reason this registry and these keys may not ship. A release build fails
 * while this is not empty: an entry without `verifiedBy` and `lastVerifiedOn`, a verification older than 120
 * days, a country (other than ZZ) without a verified `youth` entry, or a development signing key. (`verifiedBy` and `lastVerifiedOn` are filled in by the named person
 * who called or checked the official source, never by a build step.)
 */
export function registryReleaseProblems(
  registry: Registry,
  today: LocalDay,
  publicKeysHex: Readonly<Record<string, string>> = REGISTRY_PUBLIC_KEYS
): string[] {
  const problems = registryProblems(registry);
  for (const keyId of Object.keys(publicKeysHex)) {
    if (keyId.startsWith(DEV_KEY_ID_PREFIX)) problems.push(`${keyId}: a development signing key is bundled`);
  }
  for (const country of COUNTRY_CODES) {
    for (const entry of registry.regions[country]) {
      if (entry.verifiedBy === null || entry.lastVerifiedOn === null) {
        problems.push(`${entry.id}: not verified by a named person`);
      } else if (!isLocalDay(entry.lastVerifiedOn) || daysBetween(entry.lastVerifiedOn, today) > REGISTRY_VERIFICATION_MAX_AGE_DAYS) {
        problems.push(`${entry.id}: last verified more than ${REGISTRY_VERIFICATION_MAX_AGE_DAYS} days ago`);
      }
    }
    // The minor card's fixed reply says "The card has people who are there for under-18s" (10.6). Until a
    // region has a verified youth entry that line rests on the crisis line alone, so the release waits for one.
    if (country !== INTERNATIONAL && !registry.regions[country].some((entry) => entry.kind === 'youth' && entry.verifiedBy !== null && entry.lastVerifiedOn !== null)) {
      problems.push(`${country}: no verified youth entry (the under-18 card and screen have no youth line to show)`);
    }
  }
  return problems;
}
