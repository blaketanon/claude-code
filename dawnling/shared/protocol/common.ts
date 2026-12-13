// Wire protocol, part 1 of 7: vocabulary shared by every route (spec 9.6).
//
// shared/protocol/ is the single source for the mobile <-> server contract. `node shared/sync.mjs` copies
// these files into mobile/src/contracts/generated/protocol/ and server/src/generated/protocol/.
// Rules for every file here (they must compile and run in BOTH projects):
//   - import only 'zod' and sibling files, with an explicit `.ts` extension;
//   - `import type` for type-only imports; erasable syntax only (no enum, namespace, parameter property);
//   - schemas are named `XSchema`, the inferred type is `X`.
// Requests (device -> server) are strict objects: an unknown key is a `bad_request` (9.8 step 1).
// Responses (server -> device) strip unknown keys, so a newer server never breaks an older app.
import { z } from 'zod';

/** `v` on every versioned body. */
export const PROTOCOL_VERSION = 1 as const;

// ---------------------------------------------------------------------------------------------------
// Enumerations that appear on the wire. The app's own copies live in mobile/src/contracts/types and a
// compile-time check there (types/wire.ts) keeps the two in step.
// ---------------------------------------------------------------------------------------------------

export const SPECIES_IDS = ['cairnlet', 'lullmere', 'duskloaf'] as const;
export const SpeciesIdSchema = z.enum(SPECIES_IDS);
export type SpeciesId = z.infer<typeof SpeciesIdSchema>;

export const GOAL_MODES = ['getting_ready', 'alcohol_free', 'break', 'cut_back', 'tracking'] as const;
export const GoalModeSchema = z.enum(GOAL_MODES);
export type GoalMode = z.infer<typeof GoalModeSchema>;

export const MOOD_REPORTS = ['stormy', 'cloudy', 'okay', 'bright', 'glowing'] as const;
export const MoodReportSchema = z.enum(MOOD_REPORTS);
export type MoodReport = z.infer<typeof MoodReportSchema>;

export const CRAVINGS = ['none', 'some', 'strong'] as const;
export const CravingSchema = z.enum(CRAVINGS);
export type Craving = z.infer<typeof CravingSchema>;

/** ZZ = unknown / international fallback. */
export const COUNTRY_CODES = ['US', 'GB', 'CA', 'AU', 'ZZ'] as const;
export const CountryCodeSchema = z.enum(COUNTRY_CODES);
export type CountryCode = z.infer<typeof CountryCodeSchema>;

export const FACT_CATEGORIES = ['trigger', 'what_helps', 'win', 'goal', 'preference', 'person_role', 'open_thread'] as const;
export const FactCategorySchema = z.enum(FACT_CATEGORIES);
export type FactCategory = z.infer<typeof FactCategorySchema>;

/** The model's only "tools" (9.4). Every intent only renders a chip; nothing happens until the user taps it. */
export const UI_INTENTS = [
  'none',
  'offer_breathing',
  'offer_sos',
  'offer_reasons',
  'offer_reach_out',
  'offer_plan',
  'offer_checkin',
  'offer_safety_plan',
] as const;
export const UiIntentSchema = z.enum(UI_INTENTS);
export type UiIntent = z.infer<typeof UiIntentSchema>;

/** R-T6, local clock: morning 05:00-10:59, afternoon 11:00-16:59, evening 17:00-20:59, night 21:00-04:59. */
export const TIME_BUCKETS = ['morning', 'afternoon', 'evening', 'night'] as const;
export const TimeBucketSchema = z.enum(TIME_BUCKETS);
export type TimeBucket = z.infer<typeof TimeBucketSchema>;

// ---------------------------------------------------------------------------------------------------
// Primitive string formats
// ---------------------------------------------------------------------------------------------------

/** UTC instant exactly as `Date.prototype.toISOString()` writes it, so string order is time order. */
export const ISO_INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
export const IsoInstantStringSchema = z.string().regex(ISO_INSTANT_PATTERN);

/** 'YYYY-MM-DD'. */
export const LOCAL_DAY_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/** 'YYYY-MM'. */
export const YEAR_MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
export const YearMonthStringSchema = z.string().regex(YEAR_MONTH_PATTERN);

// ---------------------------------------------------------------------------------------------------
// Regions (9.6 RequestRegion, 10.11, 13.4)
// ---------------------------------------------------------------------------------------------------

/**
 * Sub-regions are FULL ISO 3166-2 codes ('US-TX', 'CA-ON', 'GB-SCT'), everywhere: `Settings.subRegion`,
 * `RequestRegion.subRegion`, `ResourceEntry.subRegions` and `RemoteConfig.clearedJurisdictions` all hold
 * the same strings, so matching is plain equality. The picker is required for US and CA only (3.1 step 2).
 */
export const SUB_REGION_CODES = {
  US: [
    'US-AL', 'US-AK', 'US-AZ', 'US-AR', 'US-CA', 'US-CO', 'US-CT', 'US-DE', 'US-DC', 'US-FL', 'US-GA', 'US-HI', 'US-ID',
    'US-IL', 'US-IN', 'US-IA', 'US-KS', 'US-KY', 'US-LA', 'US-ME', 'US-MD', 'US-MA', 'US-MI', 'US-MN', 'US-MS', 'US-MO',
    'US-MT', 'US-NE', 'US-NV', 'US-NH', 'US-NJ', 'US-NM', 'US-NY', 'US-NC', 'US-ND', 'US-OH', 'US-OK', 'US-OR', 'US-PA',
    'US-RI', 'US-SC', 'US-SD', 'US-TN', 'US-TX', 'US-UT', 'US-VT', 'US-VA', 'US-WA', 'US-WV', 'US-WI', 'US-WY',
  ],
  GB: ['GB-ENG', 'GB-NIR', 'GB-SCT', 'GB-WLS'],
  CA: ['CA-AB', 'CA-BC', 'CA-MB', 'CA-NB', 'CA-NL', 'CA-NS', 'CA-NT', 'CA-NU', 'CA-ON', 'CA-PE', 'CA-QC', 'CA-SK', 'CA-YT'],
  AU: ['AU-ACT', 'AU-NSW', 'AU-NT', 'AU-QLD', 'AU-SA', 'AU-TAS', 'AU-VIC', 'AU-WA'],
  ZZ: [],
} as const satisfies Record<CountryCode, readonly string[]>;

/** Countries whose sub-region must be chosen at the age gate (3.1 step 2: US state, CA province). */
export const SUB_REGION_REQUIRED_COUNTRIES: readonly CountryCode[] = ['US', 'CA'];

export function isSubRegionOf(country: CountryCode, subRegion: string): boolean {
  return (SUB_REGION_CODES[country] as readonly string[]).includes(subRegion);
}

/** A country code or a full ISO 3166-2 code, as listed in `RemoteConfig.clearedJurisdictions` (e.g. "US-TX"). */
export const JURISDICTION_PATTERN = /^[A-Z]{2}(-[A-Z0-9]{1,3})?$/;

// ---------------------------------------------------------------------------------------------------
// Routes, limits and timeouts (9.6, 9.8, 9.9)
// ---------------------------------------------------------------------------------------------------

/**
 * Where the model-backed route is mounted, and the path of its one route below that mount. server-core mounts
 * the injected companion route at COMPANION_MOUNT_PATH (after `requireSession`); server-claude registers its
 * handler at COMPANION_REPLY_SUBPATH. `API_PATHS.companionReply` is the two joined.
 */
export const COMPANION_MOUNT_PATH = '/v1/companion';
export const COMPANION_REPLY_SUBPATH = '/reply';

export const API_PATHS = {
  health: '/health',
  config: '/v1/config',
  /** Answers 503 `unconfigured` while nothing is hosted; `RemoteConfig.registryVersion` is then 0, so the app does not ask. */
  registry: '/v1/registry',
  challenge: '/v1/challenge',
  session: '/v1/session',
  companionReply: `${COMPANION_MOUNT_PATH}${COMPANION_REPLY_SUBPATH}`,
  report: '/v1/report',
  metricsCrisis: '/v1/metrics/crisis',
  metricsOutcome: '/v1/metrics/outcome',
  device: '/v1/device',
} as const;

/** All bodies are JSON; a larger body is rejected with 413 `payload_too_large` (9.6). Bytes of the UTF-8 JSON text. */
export const BODY_LIMIT_BYTES = 32 * 1024;
/** `Cache-Control` on every response (9.6). */
export const CACHE_CONTROL = 'no-store';
/** Client timeout for `POST /v1/companion/reply` (9.6 device behaviour 2; 9.8 deadlines). */
export const CLIENT_TIMEOUT_MS = 12_000;

export const WIRE_LIMITS = {
  /** `CompanionRequest.text` (9.6). */
  textMaxChars: 2000,
  /** Replay window: at most 16 prior turns, none older than 72 hours (9.2 item 3). */
  maxTurns: 16,
  replayWindowHours: 72,
  /** Reasons: up to 5 x 280 characters (9.5). */
  maxReasons: 5,
  reasonMaxChars: 280,
  /** Pinned facts: up to 20 x 160 characters (9.5). */
  maxFacts: 20,
  factMaxChars: 160,
  /** Ids and signatures are short opaque strings; the caps only bound the body. */
  idMaxChars: 128,
  sigMaxChars: 256,
  maxCardIds: 8,
} as const;

/** Number of Unicode code points: the one definition of "characters" used for every length limit. */
export function charLength(text: string): number {
  let n = 0;
  for (const _ of text) n += 1;
  return n;
}

/** Bytes of `text` as UTF-8: what BODY_LIMIT_BYTES counts. No TextEncoder, so it runs unchanged on Hermes and Node. */
export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (const character of text) {
    const codePoint = character.codePointAt(0) ?? 0;
    bytes += codePoint < 0x80 ? 1 : codePoint < 0x800 ? 2 : codePoint < 0x10000 ? 3 : 4;
  }
  return bytes;
}

/**
 * The characters of an id that is part of a signed turn (`replyId`, each of `cardIds`). The turn signature
 * joins its fields with '|' and the card ids with ',' (`turnSignatureInput`), so neither character may occur
 * in an id or two different turns could sign the same string. Server-made reply ids (a uuid, base64url) and
 * every card and line id of the protocol fit this pattern.
 */
export const WIRE_ID_PATTERN = /^[A-Za-z0-9._:-]+$/;

/** `GET /health` (liveness). */
export const HealthResponseSchema = z.object({ ok: z.literal(true) });
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

/** Body of a successful request that returns nothing else (`/v1/metrics/crisis`, `DELETE /v1/device`). */
export const AckResponseSchema = z.object({ ok: z.literal(true) });
export type AckResponse = z.infer<typeof AckResponseSchema>;
