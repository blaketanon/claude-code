// Wire protocol, part 5 of 7: `GET /v1/registry` and the registry payload (spec 7.1, 10.11).
import { z } from 'zod';

import { CountryCodeSchema, IsoInstantStringSchema, JURISDICTION_PATTERN, LOCAL_DAY_PATTERN } from './common.ts';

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
