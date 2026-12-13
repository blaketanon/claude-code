// In-memory Store for tests and for the stub server of the web end-to-end run. Nothing survives a restart.
// Every method does its work synchronously before it returns its promise, so `incr` is atomic.
import { REPORT_RETENTION_DAYS } from '../generated/protocol/report.ts';
import { StoreError } from './types.ts';
import type { JsonValue, Store, StoredReport, WriteOptions } from './types.ts';
import { assertKey, assertWholeNumber, cleanReport, encodeValue, expiryFor, isOlderThan, REPORT_ID_PATTERN, utcDayOf } from './validate.ts';

interface Entry {
  value: JsonValue;
  /** Absolute expiry in ms, or null. */
  expiresAt: number | null;
}

export interface MemoryStoreOptions {
  /** Milliseconds since the epoch. Tests pass a fake clock. */
  now?: () => number;
}

export class MemoryStore implements Store {
  readonly #now: () => number;
  readonly #entries = new Map<string, Entry>();
  readonly #reports = new Map<string, StoredReport>();
  readonly #aggregates = new Map<string, number>();
  #aggregateWrites = 0;
  #writesSinceSweep = 0;
  #lastPruneDay = '';

  constructor(options: MemoryStoreOptions = {}) {
    this.#now = options.now ?? (() => Date.now());
  }

  #live(key: string): Entry | null {
    const entry = this.#entries.get(key);
    if (entry === undefined) return null;
    if (entry.expiresAt !== null && entry.expiresAt <= this.#now()) {
      this.#entries.delete(key);
      return null;
    }
    return entry;
  }

  /** Expired keys that are never read again would otherwise stay for the life of the process. */
  #sweepIfDue(): void {
    this.#writesSinceSweep += 1;
    if (this.#writesSinceSweep < 1000) return;
    this.#writesSinceSweep = 0;
    const now = this.#now();
    for (const [key, entry] of this.#entries) {
      if (entry.expiresAt !== null && entry.expiresAt <= now) this.#entries.delete(key);
    }
  }

  async incr(key: string, by = 1, options: WriteOptions = {}): Promise<number> {
    assertKey(key);
    assertWholeNumber(by, true);
    this.#sweepIfDue();
    this.#pruneReports();
    const entry = this.#live(key);
    if (entry === null) {
      this.#entries.set(key, { value: by, expiresAt: expiryFor(options.ttlSec, this.#now()) });
      return by;
    }
    if (typeof entry.value !== 'number') throw new StoreError('not_a_counter', 'incr on a key that does not hold a number');
    entry.value += by;
    return entry.value;
  }

  async get(key: string): Promise<JsonValue | null> {
    assertKey(key);
    const entry = this.#live(key);
    return entry === null ? null : (JSON.parse(JSON.stringify(entry.value)) as JsonValue);
  }

  async put(key: string, value: JsonValue, options: WriteOptions = {}): Promise<void> {
    assertKey(key);
    const text = encodeValue(value);
    this.#sweepIfDue();
    this.#entries.set(key, { value: JSON.parse(text) as JsonValue, expiresAt: expiryFor(options.ttlSec, this.#now()) });
  }

  async del(keys: string | readonly string[]): Promise<void> {
    const list = typeof keys === 'string' ? [keys] : keys;
    for (const key of list) assertKey(key);
    for (const key of list) this.#entries.delete(key);
  }

  async appendReport(report: StoredReport): Promise<void> {
    const clean = cleanReport(report);
    this.#pruneReports();
    if (this.#reports.has(clean.reportId)) throw new StoreError('bad_value', 'a report with this id already exists');
    this.#reports.set(clean.reportId, clean);
  }

  async deleteReports(reportIds: readonly string[]): Promise<number> {
    let removed = 0;
    for (const reportId of reportIds) {
      if (typeof reportId !== 'string' || !REPORT_ID_PATTERN.test(reportId)) continue;
      if (this.#reports.delete(reportId)) removed += 1;
    }
    return removed;
  }

  async bumpAggregate(name: string, by = 1): Promise<void> {
    assertKey(name);
    assertWholeNumber(by, false);
    this.#aggregates.set(name, (this.#aggregates.get(name) ?? 0) + by);
    this.#aggregateWrites += 1;
  }

  /** 90-day retention, checked once per UTC day (and from `incr`, so it does not wait for the next report). */
  #pruneReports(): void {
    const now = this.#now();
    const today = utcDayOf(now);
    if (today === this.#lastPruneDay) return;
    this.#lastPruneDay = today;
    for (const [reportId, report] of this.#reports) {
      if (isOlderThan(report.day, REPORT_RETENTION_DAYS, now)) this.#reports.delete(reportId);
    }
  }

  // ---- inspection (tests and operator tools; not part of `Store`) ----

  /** Entries held in memory, expired ones included until they are swept. */
  size(): number {
    return this.#entries.size;
  }

  /** Live keys, sorted. */
  keys(): string[] {
    return [...this.#entries.keys()].filter((key) => this.#live(key) !== null).sort();
  }

  /** Stored reports, oldest first. */
  reports(): StoredReport[] {
    this.#pruneReports();
    return [...this.#reports.values()].map((report) => cleanReport(report));
  }

  aggregates(): Record<string, number> {
    return Object.fromEntries([...this.#aggregates.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  }

  /** How many times `bumpAggregate` wrote, zero bumps included. */
  aggregateWrites(): number {
    return this.#aggregateWrites;
  }
}
