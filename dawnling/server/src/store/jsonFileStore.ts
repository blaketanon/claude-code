// File-backed Store for the single-instance deployment (spec 12.7, decision D9). Node only: this is the one
// file in server-core that imports `node:fs`, and `app.ts` never imports it.
//
// Three files, always directly inside DATA_DIR and always under these fixed names:
//
//   kv.jsonl          append-only journal of key writes: {"k","v","e"} sets a value (e = expiry in ms or
//                     null), {"k","d":1} deletes. The last line for a key wins. Replayed at start.
//   reports.jsonl     append-only, one stored report per line.
//   aggregates.json   the aggregate totals as one object.
//
// Where "append-only" yields to the purpose of the data:
//   - a delete (`del`, `deleteReports`, the 90-day report retention) REWRITES the file without the removed
//     records, because a tombstone after the data would leave the data on disk. `DELETE /v1/device` must
//     really drop an install's counters and reports;
//   - the journal is a trace: between two rewrites it holds one line per write, in the order the requests
//     came, and a key that has expired is still on disk. Per-install state may live here "as numbers
//     only" (12.7), not as a record of what an install did and when. So the journal is rewritten as one
//     line per live key, sorted by key: at start, when it grows past `compactAtBytes`, and whenever
//     `compactAfterMs` (one hour) has passed since the last rewrite and it holds a superseded or expired
//     line. Every write checks whether that is due, and so does a timer (every 15 minutes), so a server
//     nobody talks to still lets expired keys leave the disk. A line therefore outlives its use by an
//     hour and a quarter at most. Storing a report rewrites the journal at once: reports carry no install
//     hash, and the order of the latest journal lines (the reporter's per-address counter beside an
//     install's counters) must not be what ties one to an install after all;
//   - aggregate totals are rewritten as a whole on every bump, zero bumps included. An appended line per
//     bump would be a per-request record whose position mirrors the host's access log, which is exactly
//     the join the weekly zero-padded crisis count is designed to prevent.
//
// Path safety: no key, report id or aggregate name is ever part of a path. DATA_DIR is resolved once;
// each of the three files must be a regular, singly linked file directly inside it (a symlink, a
// directory or a hard link is refused at start); files are opened with O_NOFOLLOW and created 0600;
// rewrites go through an exclusively created temporary file and a rename.
import { closeSync, constants, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeSync } from 'node:fs';
import { join } from 'node:path';

import { REPORT_RETENTION_DAYS } from '../generated/protocol/report.ts';
import { StoreError } from './types.ts';
import type { JsonValue, Store, StoredReport, WriteOptions } from './types.ts';
import { assertKey, assertWholeNumber, cleanReport, encodeValue, expiryFor, isOlderThan, REPORT_ID_PATTERN, STORE_KEY_PATTERN, utcDayOf } from './validate.ts';

const KV_FILE = 'kv.jsonl';
const REPORTS_FILE = 'reports.jsonl';
const AGGREGATES_FILE = 'aggregates.json';
export const JSON_FILE_STORE_FILES = [KV_FILE, REPORTS_FILE, AGGREGATES_FILE] as const;
type StoreFile = (typeof JSON_FILE_STORE_FILES)[number];

const NOFOLLOW = constants.O_NOFOLLOW ?? 0;
const FILE_MODE = 0o600;
const HOUR_MS = 60 * 60 * 1000;

interface Entry {
  value: JsonValue;
  expiresAt: number | null;
}

export interface JsonFileStoreOptions {
  /** Milliseconds since the epoch. */
  now?: () => number;
  /** The journal is rewritten once this many bytes have been appended since the last rewrite. Default 4 MB. */
  compactAtBytes?: number;
  /**
   * The longest a superseded or expired journal line may stay on disk, in milliseconds: the journal is
   * rewritten once this long has passed since the last rewrite and there is something to drop. Default one hour.
   */
  compactAfterMs?: number;
  /**
   * How often the store checks its own retention when nothing is written, in milliseconds (a timer that
   * does not keep the process alive). 0 turns the timer off; the check then runs on writes only. Default 15 minutes.
   */
  sweepEveryMs?: number;
}

function errnoOf(error: unknown): string {
  if (error !== null && typeof error === 'object' && 'code' in error && typeof error.code === 'string') return error.code;
  return 'UNKNOWN';
}

function ioError(action: string, error: unknown): StoreError {
  if (error instanceof StoreError) return error;
  return new StoreError('io', `store could not ${action} (${errnoOf(error)})`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseLine(line: string): unknown {
  try {
    return JSON.parse(line) as unknown;
  } catch {
    return undefined; // a torn last line after a crash
  }
}

function isStoredReport(value: unknown): value is StoredReport {
  if (!isRecord(value)) return false;
  try {
    cleanReport(value as unknown as StoredReport);
    return true;
  } catch {
    return false;
  }
}

export class JsonFileStore implements Store {
  readonly #root: string;
  readonly #now: () => number;
  readonly #compactAtBytes: number;
  readonly #compactAfterMs: number;
  readonly #entries = new Map<string, Entry>();
  /** reportId -> day. Report bodies stay on disk: user-written text is not held in memory. */
  readonly #reportDays = new Map<string, string>();
  readonly #aggregates = new Map<string, number>();
  #kvFd: number | null = null;
  #reportsFd: number | null = null;
  #appendedBytes = 0;
  #lastCompactAt = 0;
  /** A delete whose rewrite failed: the removed records are still on disk and the next tick must try again. */
  #rewriteOwed = false;
  /** An expired key was dropped from memory by a read; its line is still on disk until the next rewrite. */
  #expiredSinceRewrite = false;
  #sweepTimer: ReturnType<typeof setInterval> | null = null;
  #lastPruneDay = '';
  #skippedLines = 0;
  #closed = false;

  constructor(dataDir: string, options: JsonFileStoreOptions = {}) {
    this.#now = options.now ?? (() => Date.now());
    this.#compactAtBytes = options.compactAtBytes ?? 4 * 1024 * 1024;
    this.#compactAfterMs = Math.max(0, options.compactAfterMs ?? HOUR_MS);
    if (typeof dataDir !== 'string' || dataDir === '' || dataDir.includes('\0')) {
      throw new StoreError('unsafe_path', 'DATA_DIR is empty or not a path');
    }
    try {
      mkdirSync(dataDir, { recursive: true, mode: 0o700 });
      this.#root = realpathSync(dataDir);
      if (!statSync(this.#root).isDirectory()) throw new StoreError('unsafe_path', 'DATA_DIR is not a directory');
      for (const name of JSON_FILE_STORE_FILES) this.#assertSafe(name);
      this.#loadKv();
      this.#loadReports();
      this.#loadAggregates();
    } catch (error) {
      this.close();
      throw ioError('open DATA_DIR', error);
    }
    const sweepEveryMs = options.sweepEveryMs ?? HOUR_MS / 4;
    if (Number.isFinite(sweepEveryMs) && sweepEveryMs > 0) {
      // Never rarer than daily (and inside what a timer can hold).
      this.#sweepTimer = setInterval(() => this.sweep(), Math.min(sweepEveryMs, 24 * HOUR_MS));
      this.#sweepTimer.unref();
    }
  }

  // ---- files ----------------------------------------------------------------------------------------

  #path(name: StoreFile): string {
    return join(this.#root, name);
  }

  /** A store file is absent or a regular, singly linked file whose real location is directly inside DATA_DIR. */
  #assertSafe(name: StoreFile): void {
    const path = this.#path(name);
    let info;
    try {
      info = lstatSync(path);
    } catch (error) {
      if (errnoOf(error) === 'ENOENT') return;
      throw error;
    }
    if (!info.isFile() || info.nlink !== 1) {
      throw new StoreError('unsafe_path', `${name} in DATA_DIR is not a regular file (a link or a directory is refused)`);
    }
    if (realpathSync(path) !== path) throw new StoreError('unsafe_path', `${name} does not resolve inside DATA_DIR`);
  }

  #read(name: StoreFile): string {
    this.#assertSafe(name);
    let fd: number;
    try {
      fd = openSync(this.#path(name), constants.O_RDONLY | NOFOLLOW);
    } catch (error) {
      if (errnoOf(error) === 'ENOENT') return '';
      throw error;
    }
    try {
      if (!fstatSync(fd).isFile()) throw new StoreError('unsafe_path', `${name} in DATA_DIR is not a regular file`);
      return readFileSync(fd, 'utf8');
    } finally {
      closeSync(fd);
    }
  }

  #openAppend(name: StoreFile): number {
    this.#assertSafe(name);
    const fd = openSync(this.#path(name), constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | NOFOLLOW, FILE_MODE);
    if (!fstatSync(fd).isFile()) {
      closeSync(fd);
      throw new StoreError('unsafe_path', `${name} in DATA_DIR is not a regular file`);
    }
    return fd;
  }

  /** Replaces a store file with `content` through an exclusively created temporary file and a rename. */
  #replace(name: StoreFile, content: string): void {
    this.#assertSafe(name);
    const tmp = join(this.#root, `.${name}.tmp`);
    rmSync(tmp, { force: true });
    const fd = openSync(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | NOFOLLOW, FILE_MODE);
    try {
      writeSync(fd, content);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, this.#path(name));
  }

  #assertOpen(): void {
    if (this.#closed) throw new StoreError('io', 'store is closed');
  }

  // ---- key-value journal ----------------------------------------------------------------------------

  #loadKv(): void {
    const now = this.#now();
    for (const line of this.#read(KV_FILE).split('\n')) {
      if (line === '') continue;
      const record = parseLine(line);
      if (!isRecord(record) || typeof record.k !== 'string' || !STORE_KEY_PATTERN.test(record.k)) {
        this.#skippedLines += 1;
        continue;
      }
      if (record.d === 1) {
        this.#entries.delete(record.k);
        continue;
      }
      const expiresAt = typeof record.e === 'number' ? record.e : null;
      if (record.v === undefined || (expiresAt !== null && expiresAt <= now)) {
        this.#entries.delete(record.k);
        continue;
      }
      this.#entries.set(record.k, { value: record.v as JsonValue, expiresAt });
    }
    this.#compactKv();
  }

  /**
   * Rewrites the journal as one line per live key, so deleted, superseded and expired records leave the
   * disk. Lines are written sorted by key: the order in which keys were first written is itself a trace
   * of who asked for what next to whom, and it must not survive a rewrite.
   */
  #compactKv(): void {
    const now = this.#now();
    const lines: string[] = [];
    for (const [key, entry] of this.#entries) {
      if (entry.expiresAt !== null && entry.expiresAt <= now) {
        this.#entries.delete(key);
        continue;
      }
      lines.push(`${JSON.stringify({ k: key, v: entry.value, e: entry.expiresAt })}\n`);
    }
    lines.sort();
    // The new file is complete and in place before the old handle is let go: if writing it fails, the
    // journal on disk and the open handle are both still the old ones.
    this.#replace(KV_FILE, lines.join(''));
    // From here on the rewrite has happened, whatever becomes of the handle.
    this.#appendedBytes = 0;
    this.#lastCompactAt = now;
    this.#rewriteOwed = false;
    this.#expiredSinceRewrite = false;
    const previous = this.#kvFd;
    this.#kvFd = null;
    if (previous !== null) closeSync(previous);
    this.#kvFd = this.#openAppend(KV_FILE);
  }

  /** True when the journal on disk holds a line that a rewrite would drop. */
  #hasDroppableLines(now: number): boolean {
    if (this.#appendedBytes > 0 || this.#expiredSinceRewrite) return true;
    for (const entry of this.#entries.values()) {
      if (entry.expiresAt !== null && entry.expiresAt <= now) return true;
    }
    return false;
  }

  /** The time bound on the journal: at most `compactAfterMs` after the last rewrite, if there is anything to drop. */
  #compactKvIfDue(): void {
    if (this.#kvFd === null) return;
    const now = this.#now();
    // A clock that went backwards must not postpone the rewrite, so the distance counts in both directions.
    if (!this.#rewriteOwed && Math.abs(now - this.#lastCompactAt) < this.#compactAfterMs) return;
    if (this.#rewriteOwed || this.#hasDroppableLines(now)) this.#compactKv();
    else this.#lastCompactAt = now;
  }

  #appendKv(record: { k: string; v: JsonValue; e: number | null }): void {
    if (this.#kvFd === null) {
      if (this.#closed) throw new StoreError('io', 'store is closed');
      // A rewrite put the new journal in place and then could not open it: take a handle now.
      this.#kvFd = this.#openAppend(KV_FILE);
    }
    const line = `${JSON.stringify(record)}\n`;
    writeSync(this.#kvFd, line);
    this.#appendedBytes += line.length;
    if (this.#appendedBytes >= this.#compactAtBytes) this.#compactKv();
  }

  #live(key: string): Entry | null {
    const entry = this.#entries.get(key);
    if (entry === undefined) return null;
    if (entry.expiresAt !== null && entry.expiresAt <= this.#now()) {
      this.#entries.delete(key);
      this.#expiredSinceRewrite = true;
      return null;
    }
    return entry;
  }

  async incr(key: string, by = 1, options: WriteOptions = {}): Promise<number> {
    this.#assertOpen();
    assertKey(key);
    assertWholeNumber(by, true);
    // Counters are written on nearly every request, which makes this the retention tick.
    this.#retentionTick();
    const existing = this.#live(key);
    if (existing !== null && typeof existing.value !== 'number') {
      throw new StoreError('not_a_counter', 'incr on a key that does not hold a number');
    }
    const next: Entry =
      existing === null
        ? { value: by, expiresAt: expiryFor(options.ttlSec, this.#now()) }
        : { value: (existing.value as number) + by, expiresAt: existing.expiresAt };
    try {
      this.#entries.set(key, next);
      this.#appendKv({ k: key, v: next.value, e: next.expiresAt });
    } catch (error) {
      throw ioError('write a counter', error);
    }
    return next.value as number;
  }

  async get(key: string): Promise<JsonValue | null> {
    this.#assertOpen();
    assertKey(key);
    const entry = this.#live(key);
    return entry === null ? null : (JSON.parse(JSON.stringify(entry.value)) as JsonValue);
  }

  async put(key: string, value: JsonValue, options: WriteOptions = {}): Promise<void> {
    this.#assertOpen();
    assertKey(key);
    const entry: Entry = { value: JSON.parse(encodeValue(value)) as JsonValue, expiresAt: expiryFor(options.ttlSec, this.#now()) };
    this.#retentionTick();
    try {
      this.#entries.set(key, entry);
      this.#appendKv({ k: key, v: entry.value, e: entry.expiresAt });
    } catch (error) {
      throw ioError('write a value', error);
    }
  }

  async del(keys: string | readonly string[]): Promise<void> {
    this.#assertOpen();
    const list = typeof keys === 'string' ? [keys] : keys;
    for (const key of list) assertKey(key);
    let removed = false;
    for (const key of list) removed = this.#entries.delete(key) || removed;
    if (!removed) return;
    this.#rewriteOwed = true;
    try {
      this.#compactKv();
    } catch (error) {
      throw ioError('delete keys', error);
    }
  }

  // ---- reports ----------------------------------------------------------------------------------------

  #reportLines(): StoredReport[] {
    const reports: StoredReport[] = [];
    for (const line of this.#read(REPORTS_FILE).split('\n')) {
      if (line === '') continue;
      const record = parseLine(line);
      if (isStoredReport(record)) reports.push(cleanReport(record));
      else this.#skippedLines += 1;
    }
    return reports;
  }

  #rewriteReports(keep: (report: StoredReport) => boolean): number {
    const kept = this.#reportLines().filter(keep);
    const removed = this.#reportDays.size - kept.length;
    if (this.#reportsFd !== null) closeSync(this.#reportsFd);
    this.#reportsFd = null;
    this.#replace(REPORTS_FILE, kept.map((report) => `${JSON.stringify(report)}\n`).join(''));
    this.#reportsFd = this.#openAppend(REPORTS_FILE);
    this.#reportDays.clear();
    for (const report of kept) this.#reportDays.set(report.reportId, report.day);
    return removed;
  }

  #loadReports(): void {
    for (const report of this.#reportLines()) this.#reportDays.set(report.reportId, report.day);
    const now = this.#now();
    this.#lastPruneDay = utcDayOf(now);
    this.#rewriteReports((report) => !isOlderThan(report.day, REPORT_RETENTION_DAYS, now));
  }

  /**
   * Runs both retentions (the journal's time bound and the 90-day report retention) from a write that is
   * about neither, and from the timer. A failure there must not fail the write; the next tick tries again.
   */
  #retentionTick(): void {
    try {
      this.#pruneReportsIfDue();
    } catch {
      this.#lastPruneDay = '';
    }
    try {
      this.#compactKvIfDue();
    } catch {
      // Left as it is: `#lastCompactAt` did not move, so the next tick tries again.
    }
  }

  /** 90-day retention, checked once per UTC day. */
  #pruneReportsIfDue(): void {
    const now = this.#now();
    const today = utcDayOf(now);
    if (today === this.#lastPruneDay) return;
    this.#lastPruneDay = today;
    const expired = [...this.#reportDays.values()].some((day) => isOlderThan(day, REPORT_RETENTION_DAYS, now));
    if (expired) this.#rewriteReports((report) => !isOlderThan(report.day, REPORT_RETENTION_DAYS, now));
  }

  async appendReport(report: StoredReport): Promise<void> {
    this.#assertOpen();
    const clean = cleanReport(report);
    try {
      this.#pruneReportsIfDue();
      if (this.#reportDays.has(clean.reportId)) throw new StoreError('bad_value', 'a report with this id already exists');
      if (this.#reportsFd === null) throw new StoreError('io', 'store is closed');
      writeSync(this.#reportsFd, `${JSON.stringify(clean)}\n`);
      this.#reportDays.set(clean.reportId, clean.day);
    } catch (error) {
      throw ioError('store a report', error);
    }
    // A report must not be linkable to an install (12.7). Until its next rewrite the journal holds the
    // latest writes in the order the requests came, the reporter's per-address counter among them, beside
    // the counters of whichever install was just talking. So that order ends here: the journal is rewritten
    // (one line per live key, sorted) as part of storing the report, instead of up to an hour and a quarter
    // later. A failure there never fails the report: the rewrite stays owed and the next write or timer
    // tick does it.
    if (this.#appendedBytes > 0) {
      try {
        this.#compactKv();
      } catch {
        this.#rewriteOwed = true;
      }
    }
  }

  async deleteReports(reportIds: readonly string[]): Promise<number> {
    this.#assertOpen();
    const doomed = new Set<string>();
    for (const reportId of reportIds) {
      if (typeof reportId === 'string' && REPORT_ID_PATTERN.test(reportId) && this.#reportDays.has(reportId)) doomed.add(reportId);
    }
    if (doomed.size === 0) return 0;
    try {
      this.#rewriteReports((report) => !doomed.has(report.reportId));
    } catch (error) {
      throw ioError('delete reports', error);
    }
    return doomed.size;
  }

  // ---- aggregates -------------------------------------------------------------------------------------

  #loadAggregates(): void {
    const text = this.#read(AGGREGATES_FILE);
    if (text.trim() === '') return;
    const parsed = parseLine(text);
    if (!isRecord(parsed) || !isRecord(parsed.totals)) {
      throw new StoreError('io', 'aggregates.json is not readable; refusing to start over it');
    }
    for (const [name, total] of Object.entries(parsed.totals)) {
      if (STORE_KEY_PATTERN.test(name) && typeof total === 'number' && Number.isSafeInteger(total) && total >= 0) {
        this.#aggregates.set(name, total);
      }
    }
  }

  async bumpAggregate(name: string, by = 1): Promise<void> {
    this.#assertOpen();
    assertKey(name);
    assertWholeNumber(by, false);
    this.#aggregates.set(name, (this.#aggregates.get(name) ?? 0) + by);
    try {
      // Rewritten on every bump, a bump of 0 included: see the header.
      this.#replace(AGGREGATES_FILE, `${JSON.stringify({ v: 1, totals: this.aggregates() })}\n`);
    } catch (error) {
      throw ioError('write aggregates', error);
    }
  }

  // ---- lifecycle and inspection (not part of `Store`) ---------------------------------------------------

  /**
   * Applies the retention rules now, if they are due: what the timer calls. A composition root that turns
   * the timer off (`sweepEveryMs: 0`) calls this on its own schedule.
   */
  sweep(): void {
    if (this.#closed) return;
    this.#retentionTick();
  }

  /** Closes the file handles and stops the timer. The store cannot be used afterwards. */
  close(): void {
    this.#closed = true;
    if (this.#sweepTimer !== null) clearInterval(this.#sweepTimer);
    this.#sweepTimer = null;
    for (const fd of [this.#kvFd, this.#reportsFd]) {
      if (fd === null) continue;
      try {
        closeSync(fd);
      } catch {
        // already closed
      }
    }
    this.#kvFd = null;
    this.#reportsFd = null;
  }

  /** The resolved DATA_DIR. */
  directory(): string {
    return this.#root;
  }

  keys(): string[] {
    return [...this.#entries.keys()].filter((key) => this.#live(key) !== null).sort();
  }

  reports(): StoredReport[] {
    return this.#reportLines();
  }

  aggregates(): Record<string, number> {
    return Object.fromEntries([...this.#aggregates.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  }

  /** Lines that could not be read at start or since (a torn write after a crash). */
  skippedLines(): number {
    return this.#skippedLines;
  }
}
