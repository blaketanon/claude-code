// The server's only persistence seam (spec 12.7): `incr`, `get`, `put`, `del`, `appendReport`,
// `deleteReports`, `bumpAggregate`. `MemoryStore` is used in tests; `JsonFileStore` keeps files under
// DATA_DIR and is for a single instance. Running more than one instance needs a shared implementation of
// this interface first.
//
// What may be stored: numbers and small JSON values under short keys (per-install counters are numbers
// only), reports, and aggregate totals. Never message text outside a report, and never an IP address:
// per-IP limits store a keyed hash (limits/ipLimits.ts).

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export const REPORT_KINDS = ['ai_line', 'adverse_event', 'diagnostics'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

/**
 * A stored report (12.7 "Reports"): a random id and NO install hash. Only the UTC day is kept, not the
 * time, so a report cannot be matched to a request by its timestamp.
 */
export interface StoredReport {
  reportId: string;
  /** 'YYYY-MM-DD' (UTC) of receipt; drives the 90-day retention. */
  day: string;
  kind: ReportKind;
  /**
   * `ai_line` only: whether the reported line carried a signature of this server that checked out.
   * false = stored unverified (a saved postcard has no signature; a wrong one is kept, not rejected).
   */
  verified: boolean | null;
  /** The validated report body, without its signature. */
  body: JsonValue;
}

export interface WriteOptions {
  /**
   * Seconds until the key expires. On `incr` it applies only when the call creates the key (a counter
   * keeps the lifetime of its first increment); on `put` it replaces any earlier lifetime.
   */
  ttlSec?: number;
}

export interface Store {
  /**
   * Adds `by` (a whole number, default 1) to a counter and resolves the new value. A missing or expired
   * key counts from 0. Atomic: two concurrent calls never resolve the same value.
   */
  incr(key: string, by?: number, options?: WriteOptions): Promise<number>;
  /** The stored value, or null when the key is missing or expired. */
  get(key: string): Promise<JsonValue | null>;
  put(key: string, value: JsonValue, options?: WriteOptions): Promise<void>;
  /** Removes keys for good. Missing keys are ignored. */
  del(keys: string | readonly string[]): Promise<void>;
  /** Stores a report. Rejects a malformed report and an id that already exists (ids are random; a repeat is a bug). */
  appendReport(report: StoredReport): Promise<void>;
  /** Removes the reports with these ids, content included. Resolves how many existed. Unknown ids are ignored. */
  deleteReports(reportIds: readonly string[]): Promise<number>;
  /**
   * Adds `by` (a whole number >= 0, default 1) to a long-lived total that is never keyed to an install,
   * a request or a time. A bump of 0 is still a write, so a zero count is indistinguishable from the outside.
   */
  bumpAggregate(name: string, by?: number): Promise<void>;
}

export type StoreErrorCode = 'bad_key' | 'bad_value' | 'not_a_counter' | 'unsafe_path' | 'io';

export class StoreError extends Error {
  readonly code: StoreErrorCode;

  constructor(code: StoreErrorCode, message: string) {
    super(message);
    this.name = 'StoreError';
    this.code = code;
  }
}

/** Reads a counter: 0 when missing, expired or not a number. */
export async function readCounter(store: Store, key: string): Promise<number> {
  const value = await store.get(key);
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}
