// Environment (spec 12.7). Every variable is parsed with zod; nothing else in the server reads the process
// environment. `loadEnv` is pure and throws `EnvError`; `loadEnvOrExit` is what the composition root calls.
//
// The server refuses to start when NODE_ENV=production and any of these holds (each has a test in
// test/core/env.production.test.ts):
//   - DEV_ALLOW_UNATTESTED is set                                        (9.9 "Production bypass")
//   - MOCK_CLAUDE is set
//   - TOKEN_SIGNING_KEY, TURN_SIGNING_KEY or INSTALL_HMAC_KEY is missing, shorter than 32 bytes, a
//     placeholder, or shared with another of the three
//   - AI_ENABLED is set while ANTHROPIC_RETENTION_MODE is missing        (gate G5)
//   - ANTHROPIC_RETENTION_MODE=scheduled_expiry without ANTHROPIC_EXPIRY_ACCEPTED=1   (decision D21)
//   - ANTHROPIC_RETENTION_MODE=provider_delete: 12.7 says that mode cannot be configured until a provider
//     deletion mechanism is documented and tested, and none is
//   - DAILY_CHAT_TURNS is below the public floor of 10                   (9.9, 13.5)
//   - TRUSTED_PROXY_HOPS is not set. The assumed hosting ends TLS at the host (decision D9), so the socket
//     peer is the host's proxy; left at a silent default of 0, every client would share one per-IP bucket
//     (9.9) and the eleventh weekly crisis count of the day would be refused for the whole user base. The
//     operator has to say how many proxies are in front; an explicit 0 is valid for a directly exposed server
// A value that cannot be parsed at all (an unknown mode, a non-numeric limit, a short key) stops the
// server in every environment: it is a mistake, never a setting.
//
// Messages name the variable and the rule. They never repeat a value: three of the variables are secrets.
import { z } from 'zod';

import { base64ToBytes, bytesToBase64, randomBytes } from './auth/encoding.ts';
import { COUNTRY_CODES, JURISDICTION_PATTERN, SUB_REGION_CODES } from './generated/protocol/common.ts';
import { APP_VERSION_PATTERN, RETENTION_MODES } from './generated/protocol/config.ts';
import type { AnthropicRetention } from './generated/protocol/config.ts';
import { SESSION_MAX_HOURS } from './generated/protocol/session.ts';

// ---------------------------------------------------------------------------------------------------
// Result type
// ---------------------------------------------------------------------------------------------------

export const NODE_ENVS = ['development', 'test', 'production'] as const;
export type NodeEnv = (typeof NODE_ENVS)[number];

export const SIGNING_KEY_NAMES = ['TOKEN_SIGNING_KEY', 'TURN_SIGNING_KEY', 'INSTALL_HMAC_KEY'] as const;
export type SigningKeyName = (typeof SIGNING_KEY_NAMES)[number];

/** Signing keys are at least 32 random bytes each (12.7). */
export const SIGNING_KEY_MIN_BYTES = 32;
/** The free allowance never drops below 10 chat turns a day (9.9, 13.5). */
export const PUBLIC_CHAT_TURN_FLOOR = 10;

/** 9.9, all env-configurable; the defaults are the spec values. Money is in US dollars. */
export interface LimitsConfig {
  /** Token bucket per install: ordinary requests per minute. `RATE_PER_MINUTE` */
  ratePerMinute: number;
  /** Token bucket per install: crisis requests per minute. `CRISIS_RATE_PER_MINUTE` */
  crisisRatePerMinute: number;
  /** Daily AI turns per install. `DAILY_CHAT_TURNS`, `DAILY_ARRIVAL_NOTES`, `DAILY_WEEKLY_POSTCARDS` */
  dailyTurns: { chat: number; arrival_note: number; weekly_postcard: number };
  /** Per-install spend cap for ordinary requests. `INSTALL_DAILY_USD_CAP` */
  installDailyUsdCap: number;
  /** Crisis request ceiling per install per day. `CRISIS_DAILY_REQUEST_CAP` */
  crisisDailyRequestCap: number;
  /** Crisis spend ceiling per install per day. `CRISIS_DAILY_USD_CAP` */
  crisisDailyUsdCap: number;
  /** Global circuit breaker for ordinary requests. `GLOBAL_DAILY_USD_CAP` */
  globalDailyUsdCap: number;
  /** Reserve only crisis requests may draw on once the global cap is reached. `GLOBAL_CRISIS_RESERVE_USD` */
  globalCrisisReserveUsd: number;
  /** Per-IP limits. `IP_CHALLENGE_PER_HOUR`, `IP_SESSION_PER_HOUR`, `IP_SESSION_PER_DAY`, `IP_REPORT_PER_DAY`, `IP_METRICS_PER_DAY` */
  ip: { challengePerHour: number; sessionPerHour: number; sessionPerDay: number; reportPerDay: number; metricsPerDay: number };
}

/** 9.8 deadlines in milliseconds. `CLASSIFIER_DEADLINE_MS`, `REPLY_DEADLINE_MS`, `AUDIT_DEADLINE_MS`, `REQUEST_DEADLINE_MS` */
export interface DeadlinesConfig {
  classifierMs: number;
  replyMs: number;
  auditMs: number;
  requestMs: number;
}

export interface Env {
  nodeEnv: NodeEnv;
  port: number;

  /**
   * `ANTHROPIC_API_KEY`, or null. null does NOT mean "no credentials": the SDK's zero-argument client also
   * picks up `ant auth login`. Whether the companion route is `unconfigured` is decided where the client is built.
   */
  anthropicApiKey: string | null;
  replyModel: string;
  classifierModel: string;
  auditModel: string;

  /** Signs session tokens (JWT, HS256) and challenges. */
  tokenSigningKey: Uint8Array;
  /** Signs companion turns. */
  turnSigningKey: Uint8Array;
  /** Keys the HMAC that turns an install id into the install hash. */
  installHmacKey: Uint8Array;
  /** Keys that were not configured and were generated for this process (never in production). */
  ephemeralKeys: readonly SigningKeyName[];

  /** The remote off switch as it is in force: AI_ENABLED and a usable retention mode. */
  aiEnabled: boolean;
  clearedJurisdictions: readonly string[];
  /** null: AI cannot be enabled (13.2, gate G5). */
  anthropicRetention: AnthropicRetention | null;
  outcomePingEnabled: boolean;
  /** `MIN_APP_VERSION` (R-VER-1). */
  minAppVersion: string;
  /** `HEAVY_DAILY_GRAMS`: may only tighten the bundled threshold (R-TRI-7). */
  heavyDailyGrams: number | null;

  limits: LimitsConfig;
  deadlines: DeadlinesConfig;
  /** `SESSION_TTL_SEC`: at most 24 hours. */
  sessionTtlSec: number;
  /** `CHALLENGE_TTL_SEC`. */
  challengeTtlSec: number;

  allowedOrigins: readonly string[];
  /**
   * `TRUSTED_PROXY_HOPS`: how many reverse proxies in front of the server append to X-Forwarded-For.
   * 0 = use the socket address. Per-IP limits are wrong behind a proxy unless this is set, so production
   * refuses to start without it; elsewhere it defaults to 0.
   */
  trustedProxyHops: number;

  dataDir: string;
  /** `REGISTRY_FILE`: the offline-signed registry to host. Default `<DATA_DIR>/registry.signed.json`. */
  registryFile: string;
  /** `REGISTRY_PUBLIC_KEYS` (`keyId=key` pairs, key as base64 or hex): when set, a hosted registry must verify against one of them. Held as base64. */
  registryPublicKeys: Readonly<Record<string, string>>;

  devAllowUnattested: boolean;
  mockClaude: boolean;

  /** Settings that are accepted but worth an operator's attention. Variable names and rules only. */
  warnings: readonly string[];
}

export class EnvError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(`The environment is not safe to start with:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
    this.name = 'EnvError';
    this.problems = problems;
  }
}

// ---------------------------------------------------------------------------------------------------
// zod schema over the raw variables
// ---------------------------------------------------------------------------------------------------

/** "An empty value means not set" (.env.example). */
const blankToUndefined = (value: unknown): unknown => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
};

const optionalText = (max: number) => z.preprocess(blankToUndefined, z.string().max(max).optional());
const textWithDefault = (fallback: string, max: number) => z.preprocess(blankToUndefined, z.string().max(max).default(fallback));
/** "Set to 1 to enable; empty means off." Any other value is refused rather than guessed at. */
const flag = z.preprocess(blankToUndefined, z.literal('1').optional()).transform((value) => value === '1');

const wholeNumber = (min: number, max: number) =>
  z.string().regex(/^\d{1,9}$/).transform(Number).pipe(z.number().int().min(min).max(max));
const intWithDefault = (fallback: number, min: number, max: number) =>
  z.preprocess(blankToUndefined, wholeNumber(min, max).default(fallback));
const optionalInt = (min: number, max: number) => z.preprocess(blankToUndefined, wholeNumber(min, max).optional());

const decimal = (min: number, max: number) =>
  z.string().regex(/^\d{1,7}(\.\d{1,6})?$/).transform(Number).pipe(z.number().min(min).max(max));
const usdWithDefault = (fallback: number, max: number) => z.preprocess(blankToUndefined, decimal(0, max).default(fallback));

const commaList = z.preprocess(blankToUndefined, z.string().max(4000).optional()).transform((value) =>
  value === undefined
    ? []
    : value
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item !== '')
);

/** Model ids are opaque here (pinned and evaluated elsewhere: 9.2, gate G4); only their shape is checked. */
const modelId = (fallback: string) => z.preprocess(blankToUndefined, z.string().regex(/^[A-Za-z0-9._:@-]{1,128}$/).default(fallback));

const ENV_SCHEMA = z.object({
  NODE_ENV: z.preprocess(blankToUndefined, z.enum(NODE_ENVS).optional()),
  PORT: intWithDefault(8787, 0, 65_535),

  ANTHROPIC_API_KEY: optionalText(512),
  REPLY_MODEL: modelId('claude-opus-5-5'),
  CLASSIFIER_MODEL: modelId('claude-haiku-5-5'),
  AUDIT_MODEL: modelId('claude-haiku-5-5'),

  TOKEN_SIGNING_KEY: optionalText(1024),
  TURN_SIGNING_KEY: optionalText(1024),
  INSTALL_HMAC_KEY: optionalText(1024),

  AI_ENABLED: flag,
  CLEARED_JURISDICTIONS: commaList,
  ANTHROPIC_RETENTION_MODE: z.preprocess(blankToUndefined, z.enum(RETENTION_MODES).optional()),
  ANTHROPIC_RETENTION_DAYS: optionalInt(1, 3650),
  ANTHROPIC_EXPIRY_ACCEPTED: flag,
  OUTCOME_PING_ENABLED: flag,
  MIN_APP_VERSION: z.preprocess(blankToUndefined, z.string().regex(APP_VERSION_PATTERN).default('0.0.0')),
  HEAVY_DAILY_GRAMS: z.preprocess(blankToUndefined, decimal(0.000001, 1000).optional()),

  RATE_PER_MINUTE: intWithDefault(6, 1, 600),
  CRISIS_RATE_PER_MINUTE: intWithDefault(12, 1, 600),
  DAILY_CHAT_TURNS: intWithDefault(30, 0, 10_000),
  DAILY_ARRIVAL_NOTES: intWithDefault(2, 0, 100),
  DAILY_WEEKLY_POSTCARDS: intWithDefault(1, 0, 100),
  INSTALL_DAILY_USD_CAP: usdWithDefault(0.75, 1000),
  CRISIS_DAILY_REQUEST_CAP: intWithDefault(200, 1, 100_000),
  CRISIS_DAILY_USD_CAP: usdWithDefault(3, 1000),
  GLOBAL_DAILY_USD_CAP: usdWithDefault(50, 1_000_000),
  GLOBAL_CRISIS_RESERVE_USD: usdWithDefault(25, 1_000_000),
  IP_CHALLENGE_PER_HOUR: intWithDefault(20, 1, 100_000),
  IP_SESSION_PER_HOUR: intWithDefault(10, 1, 100_000),
  IP_SESSION_PER_DAY: intWithDefault(30, 1, 100_000),
  IP_REPORT_PER_DAY: intWithDefault(5, 1, 100_000),
  IP_METRICS_PER_DAY: intWithDefault(10, 1, 100_000),

  CLASSIFIER_DEADLINE_MS: intWithDefault(3000, 1, 120_000),
  REPLY_DEADLINE_MS: intWithDefault(7000, 1, 120_000),
  AUDIT_DEADLINE_MS: intWithDefault(2500, 1, 120_000),
  REQUEST_DEADLINE_MS: intWithDefault(10_000, 1, 120_000),
  SESSION_TTL_SEC: intWithDefault(SESSION_MAX_HOURS * 3600, 60, SESSION_MAX_HOURS * 3600),
  CHALLENGE_TTL_SEC: intWithDefault(300, 30, 900),

  ALLOWED_ORIGINS: commaList,
  TRUSTED_PROXY_HOPS: optionalInt(0, 8),

  DATA_DIR: textWithDefault('./data', 1024),
  REGISTRY_FILE: optionalText(1024),
  REGISTRY_PUBLIC_KEYS: commaList,

  DEV_ALLOW_UNATTESTED: flag,
  MOCK_CLAUDE: flag,
});

type EnvVarName = keyof z.infer<typeof ENV_SCHEMA>;

/** Every variable the server reads. `.env.example` documents exactly these (test `env.production`). */
export const ENV_VAR_NAMES: readonly string[] = Object.keys(ENV_SCHEMA.shape);

/** What a valid value looks like, for the error message. Never the value itself. */
const EXPECTED: Record<EnvVarName, string> = {
  NODE_ENV: 'must be development, test or production',
  PORT: 'must be a port number (0-65535)',
  ANTHROPIC_API_KEY: 'is too long',
  REPLY_MODEL: 'must be a model id',
  CLASSIFIER_MODEL: 'must be a model id',
  AUDIT_MODEL: 'must be a model id',
  TOKEN_SIGNING_KEY: 'is too long',
  TURN_SIGNING_KEY: 'is too long',
  INSTALL_HMAC_KEY: 'is too long',
  AI_ENABLED: 'must be 1 or empty',
  CLEARED_JURISDICTIONS: 'must be a comma-separated list of regions such as US-TX',
  ANTHROPIC_RETENTION_MODE: 'must be zdr, provider_delete or scheduled_expiry',
  ANTHROPIC_RETENTION_DAYS: 'must be a whole number of days (1-3650)',
  ANTHROPIC_EXPIRY_ACCEPTED: 'must be 1 or empty',
  OUTCOME_PING_ENABLED: 'must be 1 or empty',
  MIN_APP_VERSION: 'must look like 1.2.3',
  HEAVY_DAILY_GRAMS: 'must be a positive number',
  RATE_PER_MINUTE: 'must be a whole number (1-600)',
  CRISIS_RATE_PER_MINUTE: 'must be a whole number (1-600)',
  DAILY_CHAT_TURNS: 'must be a whole number (0-10000)',
  DAILY_ARRIVAL_NOTES: 'must be a whole number (0-100)',
  DAILY_WEEKLY_POSTCARDS: 'must be a whole number (0-100)',
  INSTALL_DAILY_USD_CAP: 'must be an amount in US dollars such as 0.75',
  CRISIS_DAILY_REQUEST_CAP: 'must be a whole number (1-100000)',
  CRISIS_DAILY_USD_CAP: 'must be an amount in US dollars such as 3.00',
  GLOBAL_DAILY_USD_CAP: 'must be an amount in US dollars such as 50',
  GLOBAL_CRISIS_RESERVE_USD: 'must be an amount in US dollars such as 25',
  IP_CHALLENGE_PER_HOUR: 'must be a whole number (1-100000)',
  IP_SESSION_PER_HOUR: 'must be a whole number (1-100000)',
  IP_SESSION_PER_DAY: 'must be a whole number (1-100000)',
  IP_REPORT_PER_DAY: 'must be a whole number (1-100000)',
  IP_METRICS_PER_DAY: 'must be a whole number (1-100000)',
  CLASSIFIER_DEADLINE_MS: 'must be a whole number of milliseconds (1-120000)',
  REPLY_DEADLINE_MS: 'must be a whole number of milliseconds (1-120000)',
  AUDIT_DEADLINE_MS: 'must be a whole number of milliseconds (1-120000)',
  REQUEST_DEADLINE_MS: 'must be a whole number of milliseconds (1-120000)',
  SESSION_TTL_SEC: `must be a whole number of seconds (60-${SESSION_MAX_HOURS * 3600}: a session lasts at most ${SESSION_MAX_HOURS} hours)`,
  CHALLENGE_TTL_SEC: 'must be a whole number of seconds (30-900)',
  ALLOWED_ORIGINS: 'must be a comma-separated list of origins such as http://localhost:8081',
  TRUSTED_PROXY_HOPS: 'must be a whole number (0-8)',
  DATA_DIR: 'is too long',
  REGISTRY_FILE: 'is too long',
  REGISTRY_PUBLIC_KEYS: 'must be a comma-separated list of keyId=key pairs (32-byte Ed25519 public keys, base64 or hex)',
  DEV_ALLOW_UNATTESTED: 'must be 1 or empty',
  MOCK_CLAUDE: 'must be 1 or empty',
};

// ---------------------------------------------------------------------------------------------------
// Checks that zod does not express
// ---------------------------------------------------------------------------------------------------

type KeyReading = { state: 'missing' } | { state: 'malformed' } | { state: 'short' } | { state: 'ok'; bytes: Uint8Array };

/** A key is the base64url (or base64) text of at least 32 bytes, as the generator in .env.example prints it. */
function readSigningKey(value: string | undefined): KeyReading {
  if (value === undefined) return { state: 'missing' };
  const bytes = base64ToBytes(value);
  if (bytes === null) return { state: 'malformed' };
  if (bytes.length < SIGNING_KEY_MIN_BYTES) return { state: 'short' };
  return { state: 'ok', bytes };
}

/** 32 random bytes hold about 30 distinct values; a repeated character or a counting pattern holds far fewer. */
function looksLikePlaceholder(bytes: Uint8Array): boolean {
  return new Set(bytes).size < 12;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

function isKnownJurisdiction(code: string): boolean {
  if (!JURISDICTION_PATTERN.test(code)) return false;
  const country = COUNTRY_CODES.find((candidate) => candidate === code.slice(0, 2));
  // ZZ is "unknown / international": nobody can clear an unknown place.
  if (country === undefined || country === 'ZZ') return false;
  if (code.length === 2) return true;
  return (SUB_REGION_CODES[country] as readonly string[]).includes(code);
}

function isOrigin(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === value;
}

/**
 * `keyId=key` pairs. A key is the 32-byte Ed25519 public key as base64 or as 64 hex characters (the form
 * the app bundles). The result holds base64.
 */
function parsePublicKeys(pairs: readonly string[]): Record<string, string> | null {
  const keys: Record<string, string> = {};
  for (const pair of pairs) {
    const at = pair.indexOf('=');
    if (at <= 0) return null;
    const keyId = pair.slice(0, at).trim();
    const encoded = pair.slice(at + 1).trim();
    let bytes: Uint8Array | null;
    if (/^[0-9a-fA-F]{64}$/.test(encoded)) {
      bytes = new Uint8Array(32);
      for (let i = 0; i < 32; i += 1) bytes[i] = Number.parseInt(encoded.slice(i * 2, i * 2 + 2), 16);
    } else {
      bytes = base64ToBytes(encoded);
    }
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(keyId) || bytes === null || bytes.length !== 32) return null;
    keys[keyId] = bytesToBase64(bytes);
  }
  return keys;
}

function joinPath(dir: string, file: string): string {
  return dir.endsWith('/') ? `${dir}${file}` : `${dir}/${file}`;
}

// ---------------------------------------------------------------------------------------------------
// Loader
// ---------------------------------------------------------------------------------------------------

export type EnvSource = Readonly<Record<string, string | undefined>>;

/**
 * Parses the environment. Throws `EnvError` listing every problem at once.
 *
 * NODE_ENV defaults to `production`: a deployment that forgets to set it gets the strict checks, not the
 * development leniency. Local development sets it in `server/.env` (see .env.example).
 */
export function loadEnv(source: EnvSource): Env {
  const parsed = ENV_SCHEMA.safeParse(source);
  if (!parsed.success) {
    const names = new Set<string>();
    for (const issue of parsed.error.issues) {
      const name = issue.path[0];
      if (typeof name === 'string') names.add(name);
    }
    throw new EnvError([...names].sort().map((name) => `${name} ${EXPECTED[name as EnvVarName] ?? 'is not valid'}`));
  }
  const raw = parsed.data;
  const nodeEnv: NodeEnv = raw.NODE_ENV ?? 'production';
  const production = nodeEnv === 'production';
  const problems: string[] = [];
  const warnings: string[] = [];

  // --- development and test switches -----------------------------------------------------------------
  if (production && raw.DEV_ALLOW_UNATTESTED) problems.push('DEV_ALLOW_UNATTESTED must not be set when NODE_ENV=production');
  if (production && raw.MOCK_CLAUDE) problems.push('MOCK_CLAUDE must not be set when NODE_ENV=production');

  // --- signing keys ------------------------------------------------------------------------------------
  const keys = new Map<SigningKeyName, Uint8Array>();
  const ephemeralKeys: SigningKeyName[] = [];
  for (const name of SIGNING_KEY_NAMES) {
    const reading = readSigningKey(raw[name]);
    if (reading.state === 'ok') {
      if (production && looksLikePlaceholder(reading.bytes)) {
        problems.push(`${name} looks like a placeholder; generate ${SIGNING_KEY_MIN_BYTES} random bytes`);
      }
      keys.set(name, reading.bytes);
    } else if (reading.state === 'missing') {
      if (production) {
        problems.push(`${name} is required when NODE_ENV=production (at least ${SIGNING_KEY_MIN_BYTES} random bytes, base64url)`);
      } else {
        // Local development works with no setup; tokens and turn signatures then last until the process ends.
        keys.set(name, randomBytes(SIGNING_KEY_MIN_BYTES));
        ephemeralKeys.push(name);
      }
    } else if (reading.state === 'short') {
      problems.push(`${name} is too short: at least ${SIGNING_KEY_MIN_BYTES} random bytes are required`);
    } else {
      problems.push(`${name} must be base64url text of at least ${SIGNING_KEY_MIN_BYTES} random bytes`);
    }
  }
  for (let i = 0; i < SIGNING_KEY_NAMES.length; i += 1) {
    for (let j = i + 1; j < SIGNING_KEY_NAMES.length; j += 1) {
      const first = SIGNING_KEY_NAMES[i];
      const second = SIGNING_KEY_NAMES[j];
      if (first === undefined || second === undefined) continue;
      const a = keys.get(first);
      const b = keys.get(second);
      if (a === undefined || b === undefined || !sameBytes(a, b)) continue;
      const message = `${first} and ${second} must be different keys`;
      if (production) problems.push(message);
      else warnings.push(message);
    }
  }
  if (ephemeralKeys.length > 0) {
    warnings.push(`${ephemeralKeys.join(', ')} not set: using keys generated for this process only`);
  }

  // --- retention (13.2, gate G5, decision D21) ---------------------------------------------------------
  let anthropicRetention: AnthropicRetention | null = null;
  const mode = raw.ANTHROPIC_RETENTION_MODE;
  const days = raw.ANTHROPIC_RETENTION_DAYS ?? null;
  if (mode === 'zdr') {
    if (days !== null) problems.push('ANTHROPIC_RETENTION_DAYS must be empty when ANTHROPIC_RETENTION_MODE=zdr');
    else anthropicRetention = { mode, days: null };
  } else if (mode === 'provider_delete') {
    if (production) {
      problems.push(
        'ANTHROPIC_RETENTION_MODE=provider_delete cannot be used when NODE_ENV=production: no provider deletion mechanism is documented and tested'
      );
    } else if (days === null) {
      problems.push('ANTHROPIC_RETENTION_DAYS is required when ANTHROPIC_RETENTION_MODE=provider_delete');
    } else {
      anthropicRetention = { mode, days };
      warnings.push('ANTHROPIC_RETENTION_MODE=provider_delete is for development only: nothing is deleted at the provider');
    }
  } else if (mode === 'scheduled_expiry') {
    if (!raw.ANTHROPIC_EXPIRY_ACCEPTED) {
      const message = 'ANTHROPIC_RETENTION_MODE=scheduled_expiry needs ANTHROPIC_EXPIRY_ACCEPTED=1 (decision D21)';
      // In production the server does not start. Elsewhere the mode is simply not accepted, so AI stays off.
      if (production) problems.push(message);
      else warnings.push(`${message}; retention is treated as not configured`);
    } else if (days === null) {
      problems.push('ANTHROPIC_RETENTION_DAYS is required when ANTHROPIC_RETENTION_MODE=scheduled_expiry');
    } else {
      anthropicRetention = { mode, days };
    }
  } else if (days !== null) {
    problems.push('ANTHROPIC_RETENTION_DAYS is set but ANTHROPIC_RETENTION_MODE is empty');
  }

  if (raw.AI_ENABLED && mode === undefined) {
    const message = 'AI_ENABLED needs ANTHROPIC_RETENTION_MODE (gate G5)';
    if (production) problems.push(message);
    else warnings.push(`${message}; AI replies stay off`);
  }
  const aiEnabled = raw.AI_ENABLED && anthropicRetention !== null;

  // --- regions -------------------------------------------------------------------------------------------
  const unknownRegions = raw.CLEARED_JURISDICTIONS.filter((code) => !isKnownJurisdiction(code));
  if (unknownRegions.length > 0) {
    problems.push('CLEARED_JURISDICTIONS holds a code that is not US, GB, CA, AU or one of their ISO 3166-2 sub-regions');
  }
  const clearedJurisdictions = [...new Set(raw.CLEARED_JURISDICTIONS)];

  // --- limits --------------------------------------------------------------------------------------------
  if (production && raw.DAILY_CHAT_TURNS < PUBLIC_CHAT_TURN_FLOOR) {
    problems.push(`DAILY_CHAT_TURNS must be at least ${PUBLIC_CHAT_TURN_FLOOR} when NODE_ENV=production (the public free allowance)`);
  }
  if (raw.REQUEST_DEADLINE_MS < Math.max(raw.CLASSIFIER_DEADLINE_MS, raw.REPLY_DEADLINE_MS, raw.AUDIT_DEADLINE_MS)) {
    problems.push('REQUEST_DEADLINE_MS must not be shorter than the classifier, reply or audit deadline');
  }

  // --- HTTP ----------------------------------------------------------------------------------------------
  if (raw.ALLOWED_ORIGINS.some((origin) => !isOrigin(origin))) problems.push(`ALLOWED_ORIGINS ${EXPECTED.ALLOWED_ORIGINS}`);
  if (production && raw.ALLOWED_ORIGINS.length > 0) {
    warnings.push('ALLOWED_ORIGINS is set in production: the web build is a verification target, not a shipped product');
  }
  if (production && raw.TRUSTED_PROXY_HOPS === undefined) {
    problems.push(
      'TRUSTED_PROXY_HOPS is required when NODE_ENV=production: the number of reverse proxies in front of the server that append to X-Forwarded-For (1 when TLS ends at the host; 0 only when clients connect to the server directly)'
    );
  } else if (production && raw.TRUSTED_PROXY_HOPS === 0) {
    warnings.push('TRUSTED_PROXY_HOPS=0: per-IP limits use the socket address, which is right only when no proxy is in front of the server');
  }

  // --- registry ------------------------------------------------------------------------------------------
  const registryPublicKeys = parsePublicKeys(raw.REGISTRY_PUBLIC_KEYS);
  if (registryPublicKeys === null) problems.push(`REGISTRY_PUBLIC_KEYS ${EXPECTED.REGISTRY_PUBLIC_KEYS}`);

  if (problems.length > 0) throw new EnvError(problems);

  const key = (name: SigningKeyName): Uint8Array => {
    const bytes = keys.get(name);
    if (bytes === undefined) throw new EnvError([`${name} is required`]);
    return bytes;
  };

  return {
    nodeEnv,
    port: raw.PORT,
    anthropicApiKey: raw.ANTHROPIC_API_KEY ?? null,
    replyModel: raw.REPLY_MODEL,
    classifierModel: raw.CLASSIFIER_MODEL,
    auditModel: raw.AUDIT_MODEL,
    tokenSigningKey: key('TOKEN_SIGNING_KEY'),
    turnSigningKey: key('TURN_SIGNING_KEY'),
    installHmacKey: key('INSTALL_HMAC_KEY'),
    ephemeralKeys,
    aiEnabled,
    clearedJurisdictions,
    anthropicRetention,
    outcomePingEnabled: raw.OUTCOME_PING_ENABLED,
    minAppVersion: raw.MIN_APP_VERSION,
    heavyDailyGrams: raw.HEAVY_DAILY_GRAMS ?? null,
    limits: {
      ratePerMinute: raw.RATE_PER_MINUTE,
      crisisRatePerMinute: raw.CRISIS_RATE_PER_MINUTE,
      dailyTurns: { chat: raw.DAILY_CHAT_TURNS, arrival_note: raw.DAILY_ARRIVAL_NOTES, weekly_postcard: raw.DAILY_WEEKLY_POSTCARDS },
      installDailyUsdCap: raw.INSTALL_DAILY_USD_CAP,
      crisisDailyRequestCap: raw.CRISIS_DAILY_REQUEST_CAP,
      crisisDailyUsdCap: raw.CRISIS_DAILY_USD_CAP,
      globalDailyUsdCap: raw.GLOBAL_DAILY_USD_CAP,
      globalCrisisReserveUsd: raw.GLOBAL_CRISIS_RESERVE_USD,
      ip: {
        challengePerHour: raw.IP_CHALLENGE_PER_HOUR,
        sessionPerHour: raw.IP_SESSION_PER_HOUR,
        sessionPerDay: raw.IP_SESSION_PER_DAY,
        reportPerDay: raw.IP_REPORT_PER_DAY,
        metricsPerDay: raw.IP_METRICS_PER_DAY,
      },
    },
    deadlines: {
      classifierMs: raw.CLASSIFIER_DEADLINE_MS,
      replyMs: raw.REPLY_DEADLINE_MS,
      auditMs: raw.AUDIT_DEADLINE_MS,
      requestMs: raw.REQUEST_DEADLINE_MS,
    },
    sessionTtlSec: raw.SESSION_TTL_SEC,
    challengeTtlSec: raw.CHALLENGE_TTL_SEC,
    allowedOrigins: [...new Set(raw.ALLOWED_ORIGINS)],
    trustedProxyHops: raw.TRUSTED_PROXY_HOPS ?? 0,
    dataDir: raw.DATA_DIR,
    registryFile: raw.REGISTRY_FILE ?? joinPath(raw.DATA_DIR, 'registry.signed.json'),
    registryPublicKeys: registryPublicKeys ?? {},
    devAllowUnattested: raw.DEV_ALLOW_UNATTESTED,
    mockClaude: raw.MOCK_CLAUDE,
    warnings,
  };
}

export interface ExitHooks {
  /** Receives the message for the operator. Default: standard error. */
  report: (message: string) => void;
  /** Ends the process. Default: `process.exit`. */
  exit: (code: number) => never;
}

/**
 * For the composition root: returns the parsed environment, or reports every problem and exits with
 * status 1 before anything listens (12.7; 9.9 "Production bypass").
 */
export function loadEnvOrExit(source: EnvSource = process.env, hooks: Partial<ExitHooks> = {}): Env {
  const report = hooks.report ?? ((message: string) => process.stderr.write(`${message}\n`));
  const exit = hooks.exit ?? ((code: number) => process.exit(code));
  try {
    const env = loadEnv(source);
    for (const warning of env.warnings) report(`warning: ${warning}`);
    return env;
  } catch (error) {
    if (error instanceof EnvError) {
      report(error.message);
      return exit(1);
    }
    throw error;
  }
}
