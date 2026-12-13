// Store behaviour (spec 12.7): one contract that MemoryStore and JsonFileStore both pass, then what only
// the file store has: persistence, real deletion from disk, compaction, and safety against path tricks.
import { existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { JSON_FILE_STORE_FILES, JsonFileStore } from '../../src/store/jsonFileStore.ts';
import { MemoryStore } from '../../src/store/memoryStore.ts';
import { readCounter, StoreError } from '../../src/store/types.ts';
import type { Store, StoredReport } from '../../src/store/types.ts';
import { FakeClock, T0 } from './helpers.ts';

const DAY = 24 * 60 * 60 * 1000;

const tempDirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'dawnling-store-'));
  tempDirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function report(reportId: string, overrides: Partial<StoredReport> = {}): StoredReport {
  return { reportId, day: '2026-12-13', kind: 'adverse_event', verified: null, body: { text: `report ${reportId}` }, ...overrides };
}

interface Inspectable extends Store {
  keys(): string[];
  reports(): StoredReport[];
  aggregates(): Record<string, number>;
}

async function errorCode(run: () => Promise<unknown>): Promise<string | null> {
  try {
    await run();
  } catch (error) {
    return error instanceof StoreError ? error.code : 'not-a-store-error';
  }
  return null;
}

function storeContract(name: string, create: (clock: FakeClock) => Inspectable): void {
  describe(`Store contract: ${name}`, () => {
    it('incr counts from zero, by any whole number, and returns the new value', async () => {
      const store = create(new FakeClock());
      expect(await store.incr('c:1')).toBe(1);
      expect(await store.incr('c:1')).toBe(2);
      expect(await store.incr('c:1', 40)).toBe(42);
      expect(await store.incr('c:1', -2)).toBe(40);
      expect(await store.get('c:1')).toBe(40);
      expect(await readCounter(store, 'c:1')).toBe(40);
      expect(await readCounter(store, 'c:missing')).toBe(0);
    });

    it('incr is atomic: concurrent calls never return the same value', async () => {
      const store = create(new FakeClock());
      const values = await Promise.all(Array.from({ length: 50 }, () => store.incr('c:race')));
      expect([...values].sort((a, b) => a - b)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
    });

    it('incr refuses fractions and keys that do not hold a number', async () => {
      const store = create(new FakeClock());
      await store.put('v:text', 'hello');
      expect(await errorCode(() => store.incr('v:text'))).toBe('not_a_counter');
      expect(await errorCode(() => store.incr('c:1', 0.5))).toBe('bad_value');
      expect(await errorCode(() => store.incr('c:1', Number.NaN))).toBe('bad_value');
    });

    it('put / get round-trip JSON values and return copies', async () => {
      const store = create(new FakeClock());
      const value = { tokens: 2.5, at: 123, nested: { list: [1, 'two', null, true] } };
      await store.put('v:1', value);
      const read = await store.get('v:1');
      expect(read).toEqual(value);
      (read as { tokens: number }).tokens = 99;
      value.tokens = 77;
      expect(await store.get('v:1')).toMatchObject({ tokens: 2.5 });
      expect(await store.get('v:missing')).toBeNull();
      await store.put('v:1', null);
      expect(await store.get('v:1')).toBeNull();
    });

    it('a ttl expires a key; a counter keeps the lifetime of its first increment; put replaces it', async () => {
      const clock = new FakeClock();
      const store = create(clock);
      await store.incr('c:ttl', 1, { ttlSec: 60 });
      clock.advanceSeconds(50);
      expect(await store.incr('c:ttl', 1, { ttlSec: 6000 })).toBe(2);
      clock.advanceSeconds(9);
      expect(await store.get('c:ttl')).toBe(2);
      clock.advanceSeconds(1);
      expect(await store.get('c:ttl')).toBeNull();
      expect(await store.incr('c:ttl')).toBe(1);

      await store.put('v:ttl', 'a', { ttlSec: 10 });
      await store.put('v:ttl', 'b');
      clock.advanceSeconds(3600);
      expect(await store.get('v:ttl')).toBe('b');
      expect(await errorCode(() => store.put('v:ttl', 'c', { ttlSec: 0 }))).toBe('bad_value');
      expect(await errorCode(() => store.put('v:ttl', 'c', { ttlSec: Number.POSITIVE_INFINITY }))).toBe('bad_value');
    });

    it('del removes one key or many and ignores missing ones', async () => {
      const store = create(new FakeClock());
      await store.incr('c:1');
      await store.incr('c:2');
      await store.put('v:3', 'x');
      await store.del('c:1');
      await store.del(['c:2', 'c:never']);
      expect(store.keys()).toEqual(['v:3']);
      await store.del([]);
      expect(store.keys()).toEqual(['v:3']);
    });

    it('refuses keys with path separators, traversal, control characters or excessive length', async () => {
      const store = create(new FakeClock());
      const bad = ['', '../etc/passwd', 'a/b', 'a\\b', 'a..b', 'a\nb', 'a\0b', ' a', 'a b', '.hidden', 'x'.repeat(201), 'ключ'];
      for (const key of bad) {
        expect(await errorCode(() => store.incr(key))).toBe('bad_key');
        expect(await errorCode(() => store.get(key))).toBe('bad_key');
        expect(await errorCode(() => store.put(key, 1))).toBe('bad_key');
        expect(await errorCode(() => store.del(key))).toBe('bad_key');
        expect(await errorCode(() => store.bumpAggregate(key))).toBe('bad_key');
      }
      expect(store.keys()).toEqual([]);
    });

    it('refuses values that are not plain JSON or are too large', async () => {
      const store = create(new FakeClock());
      expect(await errorCode(() => store.put('v:big', 'x'.repeat(70_000)))).toBe('bad_value');
      expect(await errorCode(() => store.put('v:undef', undefined as unknown as null))).toBe('bad_value');
    });

    it('appendReport / deleteReports: stored with five fields only, deleted by id, unknown ids ignored', async () => {
      const store = create(new FakeClock());
      const smuggled = { ...report('report-0001'), installHash: 'must-not-be-kept' } as StoredReport;
      await store.appendReport(smuggled);
      await store.appendReport(report('report-0002', { kind: 'ai_line', verified: true, body: { line: 'a line', cardIds: [] } }));
      await store.appendReport(report('report-0003'));
      expect(store.reports().map((r) => Object.keys(r).sort())).toEqual(Array(3).fill(['body', 'day', 'kind', 'reportId', 'verified']));
      expect(JSON.stringify(store.reports())).not.toContain('must-not-be-kept');

      expect(await store.deleteReports(['report-0002', 'report-9999', '../../etc/passwd', ''])).toBe(1);
      expect(store.reports().map((r) => r.reportId)).toEqual(['report-0001', 'report-0003']);
      expect(await store.deleteReports([])).toBe(0);
      expect(await store.deleteReports(['report-0001', 'report-0001', 'report-0003'])).toBe(2);
      expect(store.reports()).toEqual([]);
    });

    it('refuses a malformed report', async () => {
      const store = create(new FakeClock());
      expect(await errorCode(() => store.appendReport(report('../x')))).toBe('bad_value');
      expect(await errorCode(() => store.appendReport(report('report-0001', { day: 'yesterday' })))).toBe('bad_value');
      expect(await errorCode(() => store.appendReport(report('report-0001', { kind: 'gossip' as StoredReport['kind'] })))).toBe('bad_value');
      expect(store.reports()).toEqual([]);
      // An id is used once: a second report under it is refused and the first is kept as it was.
      await store.appendReport(report('report-0001', { body: { text: 'first' } }));
      expect(await errorCode(() => store.appendReport(report('report-0001', { body: { text: 'second' } })))).toBe('bad_value');
      expect(store.reports().map((r) => r.body)).toEqual([{ text: 'first' }]);
    });

    it('reports older than 90 days are dropped', async () => {
      const clock = new FakeClock();
      const store = create(clock);
      await store.appendReport(report('report-old1', { day: '2026-12-13' }));
      clock.advance(60 * DAY);
      await store.appendReport(report('report-mid1', { day: '2027-02-11' }));
      expect(store.reports()).toHaveLength(2);
      clock.advance(31 * DAY);
      await store.appendReport(report('report-new1', { day: '2027-03-14' }));
      expect(store.reports().map((r) => r.reportId)).toEqual(['report-mid1', 'report-new1']);
    });

    it('the 90-day retention does not wait for the next report: any counter write on a later day applies it', async () => {
      const clock = new FakeClock();
      const store = create(clock);
      await store.appendReport(report('report-old1', { day: '2026-12-13' }));
      clock.advance(90 * DAY);
      await store.incr('c:tick');
      expect(store.reports()).toHaveLength(1);
      clock.advance(DAY);
      await store.incr('c:tick');
      expect(store.reports()).toEqual([]);
    });

    it('bumpAggregate keeps totals only; a bump of zero is accepted; a negative one is not', async () => {
      const store = create(new FakeClock());
      await store.bumpAggregate('crisis:2026-12:US:self_harm', 2);
      await store.bumpAggregate('crisis:2026-12:US:self_harm', 0);
      await store.bumpAggregate('crisis:2026-12:US:self_harm');
      await store.bumpAggregate('crisis:2026-12:US:other', 0);
      expect(store.aggregates()).toEqual({ 'crisis:2026-12:US:other': 0, 'crisis:2026-12:US:self_harm': 3 });
      expect(await errorCode(() => store.bumpAggregate('crisis:x', -1))).toBe('bad_value');
      expect(await errorCode(() => store.bumpAggregate('crisis:x', 1.5))).toBe('bad_value');
      // Aggregates are not keys: they cannot be read or deleted through the key-value methods.
      expect(await store.get('crisis:2026-12:US:self_harm')).toBeNull();
    });
  });
}

storeContract('MemoryStore', (clock) => new MemoryStore({ now: clock.now }));
storeContract('JsonFileStore', (clock) => new JsonFileStore(tempDir(), { now: clock.now }));

describe('JsonFileStore: files under DATA_DIR', () => {
  it('keeps exactly its three files, directly inside DATA_DIR, readable by the owner only', async () => {
    const dir = tempDir();
    const store = new JsonFileStore(dir);
    await store.incr('c:1');
    await store.appendReport(report('report-0001'));
    await store.bumpAggregate('crisis:2026-12:US:other', 0);
    expect(readdirSync(dir).sort()).toEqual([...JSON_FILE_STORE_FILES].sort());
    for (const name of JSON_FILE_STORE_FILES) {
      expect(statSync(join(dir, name)).mode & 0o077).toBe(0);
    }
    store.close();
    expect(await errorCode(() => store.incr('c:1'))).toBe('io');
  });

  it('creates a missing DATA_DIR, nested', () => {
    const dir = join(tempDir(), 'a', 'b');
    const store = new JsonFileStore(dir);
    expect(existsSync(dir)).toBe(true);
    store.close();
  });

  it('survives a restart: counters, values, lifetimes, reports and aggregates', async () => {
    const dir = tempDir();
    const clock = new FakeClock();
    const first = new JsonFileStore(dir, { now: clock.now });
    await first.incr('c:1', 5);
    await first.incr('c:1');
    await first.incr('c:short', 1, { ttlSec: 30 });
    await first.put('v:1', { jti: 'abc', exp: 123 }, { ttlSec: 600 });
    await first.put('v:gone', 'x');
    await first.del('v:gone');
    await first.appendReport(report('report-0001'));
    await first.appendReport(report('report-0002'));
    await first.deleteReports(['report-0001']);
    await first.bumpAggregate('crisis:2026-12:GB:violence', 4);
    first.close();

    clock.advanceSeconds(60);
    const second = new JsonFileStore(dir, { now: clock.now });
    expect(await second.get('c:1')).toBe(6);
    expect(await second.incr('c:1')).toBe(7);
    expect(await second.get('c:short')).toBeNull();
    expect(await second.get('v:1')).toEqual({ jti: 'abc', exp: 123 });
    expect(await second.get('v:gone')).toBeNull();
    expect(second.reports().map((r) => r.reportId)).toEqual(['report-0002']);
    expect(second.aggregates()).toEqual({ 'crisis:2026-12:GB:violence': 4 });
    // The lifetime of v:1 survived the restart too.
    clock.advanceSeconds(600);
    expect(await second.get('v:1')).toBeNull();
    second.close();
  });

  it('a delete really removes the data from the files (no tombstone after the record)', async () => {
    const dir = tempDir();
    const store = new JsonFileStore(dir);
    await store.incr('t:2026-12-13:INSTALLHASHAAAA:chat', 3);
    await store.put('live:INSTALLHASHAAAA', { jti: 'token-id' });
    await store.appendReport(report('report-0001', { body: { text: 'PRIVATE WORDS OF THE USER' } }));
    await store.appendReport(report('report-0002'));
    expect(readFileSync(join(dir, 'kv.jsonl'), 'utf8')).toContain('INSTALLHASHAAAA');
    expect(readFileSync(join(dir, 'reports.jsonl'), 'utf8')).toContain('PRIVATE WORDS OF THE USER');

    await store.del(['t:2026-12-13:INSTALLHASHAAAA:chat', 'live:INSTALLHASHAAAA']);
    await store.deleteReports(['report-0001']);
    expect(readFileSync(join(dir, 'kv.jsonl'), 'utf8')).not.toContain('INSTALLHASHAAAA');
    const reports = readFileSync(join(dir, 'reports.jsonl'), 'utf8');
    expect(reports).not.toContain('PRIVATE WORDS OF THE USER');
    expect(reports).toContain('report-0002');
    expect(readdirSync(dir).filter((name) => name.endsWith('.tmp'))).toEqual([]);
    store.close();
  });

  it('the journal is append-only between rewrites and is compacted when it grows', async () => {
    const dir = tempDir();
    const store = new JsonFileStore(dir, { compactAtBytes: 2_000 });
    const sizes: number[] = [];
    for (let i = 0; i < 100; i += 1) {
      await store.incr('c:busy');
      sizes.push(statSync(join(dir, 'kv.jsonl')).size);
    }
    // It grew line by line, then dropped back at least once.
    expect(sizes[1]).toBeGreaterThan(sizes[0] ?? 0);
    expect(sizes.some((size, i) => i > 0 && size < (sizes[i - 1] ?? 0))).toBe(true);
    expect(Math.max(...sizes)).toBeLessThan(2_200);
    expect(await store.get('c:busy')).toBe(100);
    store.close();
    const reopened = new JsonFileStore(dir);
    expect(await reopened.get('c:busy')).toBe(100);
    expect(readFileSync(join(dir, 'kv.jsonl'), 'utf8').trim().split('\n')).toHaveLength(1);
    reopened.close();
  });

  it('an expired key leaves the disk without a restart or a delete: the journal keeps no trace of an install past its counters (12.7)', async () => {
    const dir = tempDir();
    const clock = new FakeClock();
    const store = new JsonFileStore(dir, { now: clock.now, sweepEveryMs: 0 });
    const journal = () => readFileSync(join(dir, 'kv.jsonl'), 'utf8');
    const install = 'InstallHashAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    // T0 is noon UTC: a daily counter lives for the rest of the day and one hour more.
    const dailyTtlSec = 13 * 60 * 60;
    for (let i = 0; i < 3; i += 1) {
      await store.incr(`cr:2026-12-13:${install}`, 1, { ttlSec: dailyTtlSec });
      await store.incr(`cs:2026-12-13:${install}`, 13_000, { ttlSec: dailyTtlSec });
      clock.advanceSeconds(20);
    }
    expect(journal().split('\n').filter((line) => line.includes(install))).toHaveLength(6);

    // 45 days of other installs' traffic follow: no restart, and nobody calls del.
    for (let day = 1; day <= 45; day += 1) {
      clock.ms = T0 + day * DAY;
      const name = new Date(clock.ms).toISOString().slice(0, 10);
      for (let n = 0; n < 4; n += 1) await store.incr(`t:${name}:OtherInstall${n}:chat`, 1, { ttlSec: dailyTtlSec });
      if (day === 1) {
        // The first write of the next day is one tick after the counters' lifetime: they are gone from the disk.
        expect(await store.get(`cr:2026-12-13:${install}`)).toBeNull();
        expect(journal()).not.toContain(install);
      }
    }
    expect(journal()).not.toContain(install);
    expect(journal()).not.toContain('2026-12-13');
    // What is left on disk is what is live, give or take the last hour of writes: not 45 days of lines.
    expect(journal().trim().split('\n').length).toBeLessThanOrEqual(8);
    store.close();
  });

  it('a key that expired and was read while expired still leaves the disk at the next tick', async () => {
    const dir = tempDir();
    const clock = new FakeClock();
    const store = new JsonFileStore(dir, { now: clock.now, sweepEveryMs: 0 });
    const hour = 60 * 60 * 1000;
    await store.put('live:InstallHashBBBB', { jti: 'token-id', exp: 1 }, { ttlSec: 2 * 60 * 60 });
    // A rewrite while the key is live keeps it, as its one line; nothing has been appended since.
    clock.advance(hour);
    store.sweep();
    expect(readFileSync(join(dir, 'kv.jsonl'), 'utf8').trim().split('\n')).toHaveLength(1);
    expect(readFileSync(join(dir, 'kv.jsonl'), 'utf8')).toContain('InstallHashBBBB');
    // It expires. Reading it drops it from memory; the disk must not be forgotten because of that.
    clock.advance(hour);
    expect(await store.get('live:InstallHashBBBB')).toBeNull();
    expect(store.keys()).toEqual([]);
    store.sweep();
    expect(readFileSync(join(dir, 'kv.jsonl'), 'utf8')).toBe('');
    store.close();
  });

  it('superseded lines are gone within the hour, and a rewrite keeps no order of who wrote when', async () => {
    const dir = tempDir();
    const clock = new FakeClock();
    const store = new JsonFileStore(dir, { now: clock.now, sweepEveryMs: 0 });
    const lines = () => readFileSync(join(dir, 'kv.jsonl'), 'utf8').trim().split('\n');
    // Written in the order the requests came: m, then z, then a report's address counter, then a, then m again.
    await store.incr('t:2026-12-13:InstallM:chat');
    await store.incr('t:2026-12-13:InstallZ:chat');
    await store.incr('ip:report.d:20800:AddressHash');
    await store.incr('t:2026-12-13:InstallA:chat');
    await store.incr('t:2026-12-13:InstallM:chat');
    // Between rewrites the journal is append-only: five writes, five lines, in order.
    expect(lines().map((line) => (JSON.parse(line) as { k: string }).k)).toEqual([
      't:2026-12-13:InstallM:chat',
      't:2026-12-13:InstallZ:chat',
      'ip:report.d:20800:AddressHash',
      't:2026-12-13:InstallA:chat',
      't:2026-12-13:InstallM:chat',
    ]);
    // Not yet an hour: nothing is rewritten.
    clock.advance(60 * 60 * 1000 - 1);
    await store.incr('c:tick');
    expect(lines()).toHaveLength(6);
    // The hour is up: the next write leaves one line per key, sorted by key, then its own line.
    clock.advance(1);
    await store.incr('c:tick');
    expect(lines().map((line) => JSON.parse(line) as { k: string; v: number })).toEqual([
      { k: 'c:tick', v: 1, e: null },
      { k: 'ip:report.d:20800:AddressHash', v: 1, e: null },
      { k: 't:2026-12-13:InstallA:chat', v: 1, e: null },
      { k: 't:2026-12-13:InstallM:chat', v: 2, e: null },
      { k: 't:2026-12-13:InstallZ:chat', v: 1, e: null },
      { k: 'c:tick', v: 2, e: null },
    ]);
    expect(await store.get('t:2026-12-13:InstallM:chat')).toBe(2);
    // With nothing new to drop, an idle hour rewrites nothing.
    clock.advance(60 * 60 * 1000);
    store.sweep();
    expect(lines()).toHaveLength(5);
    const before = statSync(join(dir, 'kv.jsonl')).ino;
    clock.advance(60 * 60 * 1000);
    store.sweep();
    expect(statSync(join(dir, 'kv.jsonl')).ino).toBe(before);
    store.close();
  });

  it('storing a report rewrites the journal at once: the order of the writes around it cannot tie the report to an install', async () => {
    const dir = tempDir();
    const clock = new FakeClock();
    const store = new JsonFileStore(dir, { now: clock.now, sweepEveryMs: 0 });
    const keysOnDisk = () =>
      readFileSync(join(dir, 'kv.jsonl'), 'utf8')
        .trim()
        .split('\n')
        .map((line) => (JSON.parse(line) as { k: string }).k);
    // An install chats, then reports: its counters, then the reporter's address counter, in the order they came.
    await store.incr('t:2026-12-13:InstallM:chat');
    await store.incr('s:2026-12-13:InstallM', 13_000);
    await store.incr('t:2026-12-13:InstallA:chat');
    await store.incr('t:2026-12-13:InstallM:chat');
    await store.incr('ip:report.d:20800:AddressHash');
    expect(keysOnDisk()).toEqual(['t:2026-12-13:InstallM:chat', 's:2026-12-13:InstallM', 't:2026-12-13:InstallA:chat', 't:2026-12-13:InstallM:chat', 'ip:report.d:20800:AddressHash']);
    const before = statSync(join(dir, 'kv.jsonl')).ino;

    // No hour has passed. The report is stored, and with it the journal is one line per key, sorted.
    await store.appendReport(report('report-0001'));
    expect(statSync(join(dir, 'kv.jsonl')).ino).not.toBe(before);
    expect(keysOnDisk()).toEqual(['ip:report.d:20800:AddressHash', 's:2026-12-13:InstallM', 't:2026-12-13:InstallA:chat', 't:2026-12-13:InstallM:chat']);
    expect(await store.get('t:2026-12-13:InstallM:chat')).toBe(2);
    expect(store.reports().map((stored) => stored.reportId)).toEqual(['report-0001']);

    // A second report with nothing written in between has no order to remove: the journal is left alone.
    const settled = statSync(join(dir, 'kv.jsonl')).ino;
    await store.appendReport(report('report-0002'));
    expect(statSync(join(dir, 'kv.jsonl')).ino).toBe(settled);

    // A rewrite that fails does not fail the report (a safety report is never thrown away); it stays owed
    // and the next write does it, without waiting for the hour.
    await store.incr('t:2026-12-13:InstallZ:chat');
    await store.incr('ip:report.d:20800:OtherAddress');
    mkdirSync(join(dir, '.kv.jsonl.tmp'));
    await store.appendReport(report('report-0003'));
    expect(store.reports().map((stored) => stored.reportId)).toEqual(['report-0001', 'report-0002', 'report-0003']);
    expect(keysOnDisk().slice(-2)).toEqual(['t:2026-12-13:InstallZ:chat', 'ip:report.d:20800:OtherAddress']);
    rmSync(join(dir, '.kv.jsonl.tmp'), { recursive: true });
    await store.incr('c:tick');
    expect(keysOnDisk()).toEqual([
      'ip:report.d:20800:AddressHash',
      'ip:report.d:20800:OtherAddress',
      's:2026-12-13:InstallM',
      't:2026-12-13:InstallA:chat',
      't:2026-12-13:InstallM:chat',
      't:2026-12-13:InstallZ:chat',
      'c:tick',
    ]);
    store.close();
    // Nothing was lost on the way.
    const reopened = new JsonFileStore(dir, { now: clock.now, sweepEveryMs: 0 });
    expect(await reopened.get('t:2026-12-13:InstallM:chat')).toBe(2);
    expect(await reopened.get('s:2026-12-13:InstallM')).toBe(13_000);
    expect(reopened.reports()).toHaveLength(3);
    reopened.close();
  });

  it('an idle server still lets expired keys leave the disk: the store sweeps on a timer, not only on writes', async () => {
    const dir = tempDir();
    const clock = new FakeClock();
    const store = new JsonFileStore(dir, { now: clock.now, sweepEveryMs: 10 });
    await store.incr('cr:2026-12-13:InstallHashCCCC', 3, { ttlSec: 60 });
    await store.incr('c:forever');
    expect(readFileSync(join(dir, 'kv.jsonl'), 'utf8')).toContain('InstallHashCCCC');
    // Time passes and nobody writes anything.
    clock.advance(2 * 60 * 60 * 1000);
    await new Promise((resolve) => setTimeout(resolve, 80));
    const journal = readFileSync(join(dir, 'kv.jsonl'), 'utf8');
    expect(journal).not.toContain('InstallHashCCCC');
    expect(journal.trim().split('\n')).toEqual(['{"k":"c:forever","v":1,"e":null}']);
    // A closed store has no timer left, and `sweep` on it does nothing.
    store.close();
    store.sweep();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(readFileSync(join(dir, 'kv.jsonl'), 'utf8')).toBe(journal);
  });

  it('a rewrite that fails keeps the journal usable, and a failed delete is finished at the next write', async () => {
    const dir = tempDir();
    const store = new JsonFileStore(dir, { sweepEveryMs: 0 });
    await store.incr('t:2026-12-13:INSTALLHASHDDDD:chat', 3);
    await store.incr('c:other', 1);
    // Something sits where the temporary file of a rewrite goes.
    mkdirSync(join(dir, '.kv.jsonl.tmp'));
    expect(await errorCode(() => store.del('t:2026-12-13:INSTALLHASHDDDD:chat'))).toBe('io');
    // The key is gone for every reader, and the store still takes writes on the journal it had.
    expect(await store.get('t:2026-12-13:INSTALLHASHDDDD:chat')).toBeNull();
    expect(await store.incr('c:other')).toBe(2);
    expect(readFileSync(join(dir, 'kv.jsonl'), 'utf8')).toContain('INSTALLHASHDDDD');
    // Once the obstacle is gone the very next write finishes the delete: it does not wait for the hour.
    rmSync(join(dir, '.kv.jsonl.tmp'), { recursive: true });
    expect(await store.incr('c:other')).toBe(3);
    expect(readFileSync(join(dir, 'kv.jsonl'), 'utf8')).not.toContain('INSTALLHASHDDDD');
    store.close();
    const reopened = new JsonFileStore(dir, { sweepEveryMs: 0 });
    expect(await reopened.get('c:other')).toBe(3);
    expect(await reopened.get('t:2026-12-13:INSTALLHASHDDDD:chat')).toBeNull();
    reopened.close();
  });

  it('aggregates are one object of totals, rewritten on every bump (a zero included), never one line per request', async () => {
    const dir = tempDir();
    const store = new JsonFileStore(dir);
    const file = join(dir, 'aggregates.json');
    await store.bumpAggregate('crisis:2026-12:US:self_harm', 1);
    const first = readFileSync(file, 'utf8');
    writeFileSync(file, first.replace('}', ' }'));
    // A zero bump still rewrites the file: from the outside it is indistinguishable from a non-zero one.
    await store.bumpAggregate('crisis:2026-12:US:violence', 0);
    const second = readFileSync(file, 'utf8');
    expect(second).not.toContain(' }');
    expect(JSON.parse(second)).toEqual({ v: 1, totals: { 'crisis:2026-12:US:self_harm': 1, 'crisis:2026-12:US:violence': 0 } });
    for (let i = 0; i < 20; i += 1) await store.bumpAggregate('crisis:2026-12:US:self_harm', 1);
    expect(readFileSync(file, 'utf8').trim().split('\n')).toHaveLength(1);
    store.close();
  });

  it('a torn last line after a crash is skipped, not fatal', async () => {
    const dir = tempDir();
    const first = new JsonFileStore(dir);
    await first.incr('c:1', 9);
    await first.appendReport(report('report-0001'));
    first.close();
    writeFileSync(join(dir, 'kv.jsonl'), `${readFileSync(join(dir, 'kv.jsonl'), 'utf8')}{"k":"c:2","v":`);
    writeFileSync(join(dir, 'reports.jsonl'), `${readFileSync(join(dir, 'reports.jsonl'), 'utf8')}{"reportId":"report-00`);
    const second = new JsonFileStore(dir);
    expect(await second.get('c:1')).toBe(9);
    expect(await second.get('c:2')).toBeNull();
    expect(second.reports().map((r) => r.reportId)).toEqual(['report-0001']);
    expect(second.skippedLines()).toBeGreaterThanOrEqual(2);
    second.close();
  });
});

describe('JsonFileStore: path tricks', () => {
  function openError(dir: string): string | null {
    try {
      new JsonFileStore(dir).close();
    } catch (error) {
      return error instanceof StoreError ? error.code : 'not-a-store-error';
    }
    return null;
  }

  it('no key, report id or aggregate name ever becomes a path', async () => {
    const dir = tempDir();
    const outside = tempDir();
    const store = new JsonFileStore(dir);
    const tricks = ['../escape', '../../etc/passwd', `${outside}/owned`, '/etc/passwd', 'a/../../b', 'c:\\windows', 'kv.jsonl/../x'];
    for (const trick of tricks) {
      expect(await errorCode(() => store.put(trick, 'owned'))).toBe('bad_key');
      expect(await errorCode(() => store.incr(trick))).toBe('bad_key');
      expect(await errorCode(() => store.bumpAggregate(trick))).toBe('bad_key');
      expect(await errorCode(() => store.appendReport(report(trick)))).toBe('bad_value');
      expect(await store.deleteReports([trick])).toBe(0);
    }
    // Keys that look like file names are just keys.
    await store.put('kv.jsonl', 'a key, not a file');
    await store.put('aggregates.json', 'another key');
    expect(readdirSync(dir).sort()).toEqual(['kv.jsonl', 'reports.jsonl']);
    expect(readdirSync(outside)).toEqual([]);
    store.close();
  });

  it.each(JSON_FILE_STORE_FILES)('refuses to start when %s is a symlink out of DATA_DIR, and writes nothing through it', (name) => {
    const dir = tempDir();
    const outside = tempDir();
    const target = join(outside, 'victim.txt');
    writeFileSync(target, 'untouched');
    symlinkSync(target, join(dir, name));
    expect(openError(dir)).toBe('unsafe_path');
    expect(readFileSync(target, 'utf8')).toBe('untouched');
  });

  it('refuses a store file that is a hard link, a directory or a dangling symlink', () => {
    const hard = tempDir();
    const outside = tempDir();
    writeFileSync(join(outside, 'victim.txt'), 'untouched');
    linkSync(join(outside, 'victim.txt'), join(hard, 'kv.jsonl'));
    expect(openError(hard)).toBe('unsafe_path');
    expect(readFileSync(join(outside, 'victim.txt'), 'utf8')).toBe('untouched');

    const asDir = tempDir();
    mkdirSync(join(asDir, 'reports.jsonl'));
    expect(openError(asDir)).toBe('unsafe_path');

    const dangling = tempDir();
    symlinkSync(join(outside, 'does-not-exist'), join(dangling, 'aggregates.json'));
    expect(openError(dangling)).toBe('unsafe_path');
    expect(existsSync(join(outside, 'does-not-exist'))).toBe(false);
  });

  it('a symlink planted where the temporary file goes is replaced, not followed', async () => {
    const dir = tempDir();
    const outside = tempDir();
    const target = join(outside, 'victim.txt');
    writeFileSync(target, 'untouched');
    const store = new JsonFileStore(dir);
    symlinkSync(target, join(dir, '.aggregates.json.tmp'));
    symlinkSync(target, join(dir, '.kv.jsonl.tmp'));
    await store.bumpAggregate('crisis:2026-12:US:other', 1);
    await store.incr('c:1');
    await store.del('c:1');
    expect(readFileSync(target, 'utf8')).toBe('untouched');
    expect(store.aggregates()).toEqual({ 'crisis:2026-12:US:other': 1 });
    store.close();
  });

  it('a store file swapped for a symlink while running is not written through', async () => {
    const dir = tempDir();
    const outside = tempDir();
    const target = join(outside, 'victim.txt');
    writeFileSync(target, 'untouched');
    const store = new JsonFileStore(dir);
    await store.bumpAggregate('crisis:2026-12:US:other', 1);
    rmSync(join(dir, 'aggregates.json'));
    symlinkSync(target, join(dir, 'aggregates.json'));
    expect(await errorCode(() => store.bumpAggregate('crisis:2026-12:US:other', 1))).toBe('unsafe_path');
    expect(readFileSync(target, 'utf8')).toBe('untouched');
    store.close();
  });

  it('refuses an empty or NUL-carrying DATA_DIR, and a DATA_DIR that is a file', () => {
    expect(openError('')).toBe('unsafe_path');
    expect(openError('data\0dir')).toBe('unsafe_path');
    const file = join(tempDir(), 'not-a-dir');
    writeFileSync(file, 'x');
    expect(openError(file)).toBe('io');
  });

  it('refuses to start over an unreadable aggregates file rather than reset the totals', () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'aggregates.json'), 'not json');
    expect(openError(dir)).toBe('io');
    expect(readFileSync(join(dir, 'aggregates.json'), 'utf8')).toBe('not json');
  });
});

describe('MemoryStore', () => {
  it('holds nothing after its keys expire and counts aggregate writes', async () => {
    const clock = new FakeClock(T0);
    const store = new MemoryStore({ now: clock.now });
    await store.incr('c:1', 1, { ttlSec: 5 });
    await store.bumpAggregate('a:1', 0);
    await store.bumpAggregate('a:1', 0);
    clock.advanceSeconds(5);
    expect(store.keys()).toEqual([]);
    expect(store.aggregateWrites()).toBe(2);
  });

  it('sweeps expired keys that nobody reads again', async () => {
    const clock = new FakeClock(T0);
    const store = new MemoryStore({ now: clock.now });
    for (let i = 0; i < 500; i += 1) await store.incr(`c:${i}`, 1, { ttlSec: 5 });
    expect(store.size()).toBe(500);
    clock.advanceSeconds(6);
    for (let i = 0; i < 600; i += 1) await store.incr('c:busy');
    expect(store.size()).toBe(1);
  });
});
