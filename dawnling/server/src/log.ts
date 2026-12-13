// Application logging (spec 12.7): two tiers that are never joined.
//
// Tier 1, the per-install line (one per request): request id, timestamp, route, install hash, HTTP status,
// total latency and one boolean `templated`. NOTHING ELSE. No fallbackReason, no stop_reason, no model
// name, no token count, no per-stage latency, no card or line id: any of those beside an install hash
// would say why this install got a template.
//
// Tier 2, global aggregates: counters and histograms with no install hash and no request id. A bucket is
// closed and written only once it holds at least 20 requests, and no more often than hourly, so a single
// install's request cannot be matched to a reason by its timestamp. Until then a bucket exists only in
// memory; a restart loses it rather than writing a small one.
//
// Never, in either tier: message text, memory, model output, lexicon rule ids or IP addresses. Every label
// that reaches tier 2 is checked against a closed vocabulary first, because some of them (audit violation
// labels, stop reasons) originate in model output or in an upstream response.
//
// Lines go to a sink (standard output by default). Retention (30 days) is set on the host's log store.
import { API_PATHS } from './generated/protocol/common.ts';
import { FALLBACK_REASONS } from './generated/protocol/companion.ts';
import type { FallbackReason } from './generated/protocol/companion.ts';
import { RISK_CATEGORIES } from './generated/protocol/safety.ts';

// ---------------------------------------------------------------------------------------------------
// Tier 1
// ---------------------------------------------------------------------------------------------------

/** The per-install line has exactly these keys (test `log.shape`). */
export const INSTALL_LOG_KEYS = ['requestId', 'ts', 'route', 'installHash', 'status', 'latencyMs', 'templated'] as const;

export interface InstallLogLine {
  requestId: string;
  /** UTC instant of the request. */
  ts: string;
  /** One of `LOG_ROUTES`: a fixed route name, never the raw URL. */
  route: string;
  /** null for routes that carry no token (and for `/v1/report`, whose reports must not be linkable to an install). */
  installHash: string | null;
  status: number;
  latencyMs: number;
  /** Whether the reply's origin was `template`. false for every route but the companion reply. */
  templated: boolean;
}

/** Route names that may appear in a log line. Anything else is logged as `other`. */
export const LOG_ROUTES: readonly string[] = [...Object.values(API_PATHS), 'other'];

/** The fixed route name for a request path (query string and unknown paths never reach the log). */
export function logRouteFor(path: string): string {
  return LOG_ROUTES.includes(path) ? path : 'other';
}

const INSTALL_HASH_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
const INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function wholeNumber(value: number, max: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.min(max, Math.round(value));
}

/** Builds the line from its seven fields only, whatever else the caller's object carries. */
export function installLogLine(input: InstallLogLine): InstallLogLine {
  return {
    requestId: REQUEST_ID_PATTERN.test(input.requestId) ? input.requestId : 'invalid',
    ts: INSTANT_PATTERN.test(input.ts) ? input.ts : new Date(0).toISOString(),
    route: logRouteFor(input.route),
    installHash: input.installHash !== null && INSTALL_HASH_PATTERN.test(input.installHash) ? input.installHash : null,
    status: wholeNumber(input.status, 999),
    latencyMs: wholeNumber(input.latencyMs, 3_600_000),
    templated: input.templated === true,
  };
}

// ---------------------------------------------------------------------------------------------------
// Tier 2
// ---------------------------------------------------------------------------------------------------

/** A bucket is written only once it holds at least this many requests. */
export const AGGREGATE_MIN_REQUESTS = 20;
/** ...and no more often than this. */
export const AGGREGATE_MIN_INTERVAL_MS = 60 * 60 * 1000;

export const LATENCY_STAGES = ['classifier', 'reply', 'audit', 'total'] as const;
export type LatencyStage = (typeof LATENCY_STAGES)[number];

/** Upper bounds of the latency histogram cells in milliseconds; a final cell holds everything above. */
export const LATENCY_BOUNDS_MS = [100, 250, 500, 1000, 2000, 3000, 5000, 7000, 10_000] as const;

/** The audit prompt's violation labels (9.8). A label outside this list is counted as `other`. */
export const AUDIT_VIOLATION_LABELS = [
  'permission',
  'moderation',
  'quit_praise',
  'medical',
  'driving',
  'concealment',
  'shame',
  'neediness',
  'discourage_help',
  'identity',
  'romance',
  'method',
  'poison_myths',
  'soft_landing',
  'crisis_tone',
  'low_mood',
  'injection',
] as const;

/** `stop_reason` values of the Messages API. Anything else is counted as `other`. */
export const STOP_REASON_LABELS = [
  'end_turn',
  'max_tokens',
  'stop_sequence',
  'tool_use',
  'pause_turn',
  'refusal',
  'model_context_window_exceeded',
] as const;

/** Categories of the template a reply fell back to: a risk category, the medical routing line or the generic safe line. */
export const TEMPLATE_CATEGORY_LABELS = [...RISK_CATEGORIES, 'medical_routing', 'generic'] as const;

export interface ModelUsage {
  /** Counted under the model id when it is one of the configured models, otherwise under `other`. */
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
}

/** What one companion request adds to the global aggregates. Every field is optional except the reason. */
export interface AggregateSample {
  /** null = the model's reply was returned. */
  fallbackReason: FallbackReason | null;
  /** `stop_reason` of each model call that returned. */
  stopReasons?: readonly string[];
  /** The category of the template returned, when one was. */
  templateCategory?: string | null;
  auditViolations?: readonly string[];
  usage?: readonly ModelUsage[];
  latencyMs?: Partial<Record<LatencyStage, number>>;
}

interface TokenTotals {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

interface Histogram {
  le: readonly number[];
  counts: number[];
}

/** A closed bucket as it is written. It has no install hash, no request id and no per-request entry. */
export interface AggregateBucket {
  /** Start of the hour in which the bucket opened. */
  from: string;
  /** End of the hour in which it closed. */
  to: string;
  requests: number;
  fallbackReason: Record<string, number>;
  stopReason: Record<string, number>;
  templateCategory: Record<string, number>;
  auditViolation: Record<string, number>;
  tokens: Record<string, TokenTotals>;
  costUsd: Record<string, number>;
  latencyMs: Record<string, Histogram>;
  /** Unhandled errors by route and error class name (no message, no stack). */
  faults: Record<string, number>;
}

export type LogSink = (line: string) => void;

export interface LoggerOptions {
  /** Receives one JSON line per request. Default: standard output. */
  sink?: LogSink;
  /** Receives one JSON line per closed aggregate bucket. Default: the same sink. */
  aggregateSink?: LogSink;
  /** Milliseconds since the epoch. */
  now?: () => number;
  /** Model ids that may appear as aggregate keys (the three configured models). */
  models?: readonly string[];
}

export interface Logger {
  /** Tier 1: writes the per-install line. */
  request(line: InstallLogLine): void;
  /** Tier 2: adds one companion request to the open bucket and closes the bucket when both conditions hold. */
  aggregate(sample: AggregateSample): void;
  /** Tier 2: counts an unhandled error by route and class name. Not a request: it never helps a bucket close. */
  fault(route: string, errorName: string): void;
  /** Requests held in the open (unwritten) bucket. */
  pendingRequests(): number;
}

const HOUR_MS = 60 * 60 * 1000;

function bump(counter: Record<string, number>, key: string, by = 1): void {
  counter[key] = (counter[key] ?? 0) + by;
}

function vocabulary(allowed: readonly string[], value: string): string {
  return allowed.includes(value) ? value : 'other';
}

function count(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

function emptyBucket(): Omit<AggregateBucket, 'from' | 'to'> {
  return {
    requests: 0,
    fallbackReason: {},
    stopReason: {},
    templateCategory: {},
    auditViolation: {},
    tokens: {},
    costUsd: {},
    latencyMs: {},
    faults: {},
  };
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const sink: LogSink = options.sink ?? ((line) => console.log(line));
  const aggregateSink: LogSink = options.aggregateSink ?? sink;
  const now = options.now ?? (() => Date.now());
  const models = options.models ?? [];

  let bucket = emptyBucket();
  let openedAt = now();
  let lastClosedAt = openedAt;

  function closeIfDue(): void {
    const at = now();
    if (bucket.requests < AGGREGATE_MIN_REQUESTS) return;
    if (at - lastClosedAt < AGGREGATE_MIN_INTERVAL_MS) return;
    const closed: AggregateBucket = {
      from: new Date(Math.floor(openedAt / HOUR_MS) * HOUR_MS).toISOString(),
      to: new Date(Math.ceil(at / HOUR_MS) * HOUR_MS).toISOString(),
      ...bucket,
    };
    for (const model of Object.keys(closed.costUsd)) {
      closed.costUsd[model] = Math.round((closed.costUsd[model] ?? 0) * 1e6) / 1e6;
    }
    bucket = emptyBucket();
    openedAt = at;
    lastClosedAt = at;
    aggregateSink(JSON.stringify({ aggregate: closed }));
  }

  return {
    request(line) {
      sink(JSON.stringify(installLogLine(line)));
    },

    aggregate(sample) {
      if (bucket.requests === 0 && Object.keys(bucket.faults).length === 0) openedAt = now();
      bucket.requests += 1;
      bump(bucket.fallbackReason, sample.fallbackReason === null ? 'none' : vocabulary(FALLBACK_REASONS, sample.fallbackReason));
      for (const reason of sample.stopReasons ?? []) bump(bucket.stopReason, vocabulary(STOP_REASON_LABELS, reason));
      if (sample.templateCategory !== undefined && sample.templateCategory !== null) {
        bump(bucket.templateCategory, vocabulary(TEMPLATE_CATEGORY_LABELS, sample.templateCategory));
      }
      for (const label of sample.auditViolations ?? []) bump(bucket.auditViolation, vocabulary(AUDIT_VIOLATION_LABELS, label));
      for (const usage of sample.usage ?? []) {
        const model = vocabulary(models, usage.model);
        const totals = (bucket.tokens[model] ??= { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
        totals.input += count(usage.inputTokens);
        totals.output += count(usage.outputTokens);
        totals.cacheRead += count(usage.cacheReadTokens);
        totals.cacheWrite += count(usage.cacheWriteTokens);
        bump(bucket.costUsd, model, Number.isFinite(usage.costUsd) && usage.costUsd > 0 ? usage.costUsd : 0);
      }
      for (const stage of LATENCY_STAGES) {
        const value = sample.latencyMs?.[stage];
        if (value === undefined || !Number.isFinite(value) || value < 0) continue;
        const histogram = (bucket.latencyMs[stage] ??= {
          le: LATENCY_BOUNDS_MS,
          counts: new Array<number>(LATENCY_BOUNDS_MS.length + 1).fill(0),
        });
        let cell = LATENCY_BOUNDS_MS.findIndex((bound) => value <= bound);
        if (cell === -1) cell = LATENCY_BOUNDS_MS.length;
        histogram.counts[cell] = (histogram.counts[cell] ?? 0) + 1;
      }
      closeIfDue();
    },

    fault(route, errorName) {
      const name = /^[A-Za-z][A-Za-z0-9]{0,39}$/.test(errorName) ? errorName : 'Error';
      bump(bucket.faults, `${logRouteFor(route)} ${name}`);
    },

    pendingRequests() {
      return bucket.requests;
    },
  };
}
