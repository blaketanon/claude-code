// Wire protocol, part 5 of 7: `GET /v1/registry` and the registry payload (spec 7.1, 10.11).
import { z } from 'zod';

import { COUNTRY_CODES, CountryCodeSchema, IsoInstantStringSchema, JURISDICTION_PATTERN, LOCAL_DAY_PATTERN, isSubRegionOf } from './common.ts';
import type { CountryCode } from './common.ts';

export const RESOURCE_KINDS = [
  'emergency',
  'crisis_line',
  'alcohol_helpline',
  'urgent_advice',
  'poison',
  'violence',
  'youth',
  'treatment_finder',
  'directory',
] as const;
export const ResourceKindSchema = z.enum(RESOURCE_KINDS);
export type ResourceKind = z.infer<typeof ResourceKindSchema>;

export const ResourceEntrySchema = z.object({
  id: z.string().min(1),
  kind: ResourceKindSchema,
  name: z.string().min(1),
  call: z.string().min(1).nullable(),
  sms: z.string().min(1).nullable(),
  textRelay: z.string().min(1).nullable(),
  url: z.string().min(1).nullable(),
  // true = free to call; false = charges may apply; null = not verified (nothing is claimed)
  free: z.boolean().nullable(),
  alwaysOpen: z.boolean(),
  // hours is shown when alwaysOpen is false
  hours: z.string(),
  // ISO 3166-2 codes this entry is limited to (e.g. a provincial line); null = whole country
  subRegions: z.array(z.string().regex(JURISDICTION_PATTERN)).min(1).nullable(),
  note: z.string().nullable(),
  lastVerifiedOn: z.string().regex(LOCAL_DAY_PATTERN).nullable(),
  verifiedBy: z.string().min(1).nullable(),
  source: z.string(),
});
export type ResourceEntry = z.infer<typeof ResourceEntrySchema>;

/** The signed payload. `version` must rise with every issue; every country key must be present. */
export const RegistrySchema = z.object({
  version: z.number().int().min(1),
  issuedAt: IsoInstantStringSchema,
  regions: z.record(CountryCodeSchema, z.array(ResourceEntrySchema)),
});
export type Registry = z.infer<typeof RegistrySchema>;

/**
 * `GET /v1/registry`. Ed25519 over the raw payload bytes: `payloadB64` is standard base64 of the UTF-8 JSON
 * bytes of a `Registry`, `sigB64` is standard base64 of the 64-byte signature over those same bytes, and
 * `keyId` names one of the two public keys bundled in the app (rotation).
 */
export const SignedRegistrySchema = z.object({
  payloadB64: z.string().min(1),
  sigB64: z.string().min(1),
  keyId: z.string().min(1),
});
export type SignedRegistry = z.infer<typeof SignedRegistrySchema>;

/** The device rejects a registry whose `issuedAt` is more than this far in the future (10.11). */
export const REGISTRY_MAX_FUTURE_ISSUE_HOURS = 24;

// ---------------------------------------------------------------------------------------------------
// What a registry must satisfy beyond its schema (10.11). ONE definition for both sides: the app applies it
// before it accepts a signed update (mobile/src/domain/safety/registry.ts), and the offline signing tool
// applies it before it signs (server/tools/sign-registry.ts), so the tool can never sign a registry that
// every device would then ignore.
// ---------------------------------------------------------------------------------------------------

/** What a dialable value (`call`, `sms`, `textRelay`) may hold: digits, spaces and the usual separators. Never letters, never a scheme. */
export const DIALABLE_PATTERN = /^\+?[0-9][0-9 ()-]{1,24}$/;
/** A link-out is an https link to a named host: no other scheme, no user name in front of the host, no numeric address. */
export const HTTPS_URL_PATTERN = /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?:[/?#][^\s]*)?$/i;

/** Every reason ONE entry listed under `country` is not acceptable; [] = acceptable. The schema has already checked the shape. */
export function resourceEntryProblems(entry: ResourceEntry, country: CountryCode): string[] {
  const problems: string[] = [];
  for (const subRegion of entry.subRegions ?? []) {
    if (!isSubRegionOf(country, subRegion)) problems.push(`entry "${entry.id}": ${subRegion} is not a sub-region of ${country}`);
  }
  for (const value of [entry.call, entry.sms, entry.textRelay]) {
    if (value !== null && !DIALABLE_PATTERN.test(value)) problems.push(`entry "${entry.id}": "${value}" is not a dialable value`);
  }
  if (entry.url !== null && !HTTPS_URL_PATTERN.test(entry.url)) problems.push(`entry "${entry.id}": the url must be an https link`);
  if (entry.call === null && entry.sms === null && entry.url === null) {
    problems.push(`entry "${entry.id}" has no way to be reached (call, sms and url are all null)`);
  }
  if (entry.kind === 'emergency' && entry.call === null) problems.push(`entry "${entry.id}": an emergency entry needs a number`);
  if ((entry.kind === 'treatment_finder' || entry.kind === 'directory') && entry.url === null) {
    problems.push(`entry "${entry.id}": a ${entry.kind} entry needs a url`);
  }
  return problems;
}

export interface RegistryProblemOptions {
  /**
   * false (default): an entry id is unique within its country. That is the app's acceptance rule: entries are
   * only ever looked up inside one region. true: an id is unique in the whole file. The signing tool asks for
   * this, so that an id in a verifier's record names exactly one entry; being the stricter side, it still
   * never signs what the app refuses.
   */
  idsUniqueAcrossRegions?: boolean;
}

/**
 * Every problem that makes a registry unusable beyond its schema; [] = valid. At most one country-wide
 * emergency entry per country, unique entry ids (see `RegistryProblemOptions`), and every entry acceptable
 * (`resourceEntryProblems`). A country the payload lacks has no entries here: whether every country must be
 * present is the caller's check.
 */
export function registryProblems(registry: Registry, options: RegistryProblemOptions = {}): string[] {
  const problems: string[] = [];
  const everywhere = new Set<string>();
  for (const country of COUNTRY_CODES) {
    const entries: readonly ResourceEntry[] = registry.regions[country] ?? [];
    if (entries.filter((entry) => entry.kind === 'emergency' && entry.subRegions === null).length > 1) {
      problems.push(`${country}: more than one country-wide emergency entry`);
    }
    const here = new Set<string>();
    for (const entry of entries) {
      if (options.idsUniqueAcrossRegions === true ? everywhere.has(entry.id) : here.has(entry.id)) {
        problems.push(options.idsUniqueAcrossRegions === true ? `duplicate entry id "${entry.id}"` : `duplicate entry id "${entry.id}" in ${country}`);
      }
      everywhere.add(entry.id);
      here.add(entry.id);
      problems.push(...resourceEntryProblems(entry, country));
    }
  }
  return problems;
}
