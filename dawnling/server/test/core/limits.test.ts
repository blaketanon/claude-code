// Limits (spec 9.9): the token bucket, daily turns, the per-install spend cap, the global breaker and the
// per-IP limits. The crisis exemption has its own suite (crisis-budget.test.ts).
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { API_PATHS } from '../../src/generated/protocol/common.ts';
import { ApiErrorBodySchema, CompanionReplySchema } from '../../src/generated/protocol/companion.ts';
import { clientAddress, createIpLimiter, ipRules, normalizeIp } from '../../src/limits/ipLimits.ts';
import { createLimits } from '../../src/limits/installLimits.ts';
import { allErasedKeyKeys, allInstallKeys, dailyInstallKeys, erasedKeyKeys, limitKeys, secondsUntilUtcMidnight, usdToMicros, utcDay } from '../../src/limits/keys.ts';
import { KeyedMutex } from '../../src/limits/mutex.ts';
import { BucketTable, fullRefillMs, perMinuteBucket, takeToken } from '../../src/limits/tokenBucket.ts';
import type { BucketState } from '../../src/limits/tokenBucket.ts';
import { JsonFileStore } from '../../src/store/jsonFileStore.ts';
import { MemoryStore } from '../../src/store/memoryStore.ts';
import { chatRequest, FakeClock, installId, jsonInit, makeApp, noteRequest, openSession, readJson, sendReply, T0, testEnv } from './helpers.ts';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const tempDirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'dawnling-limits-'));
  tempDirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function setup(envOverrides: Record<string, string> = {}) {
  const clock = new FakeClock();
  const store = new MemoryStore({ now: clock.now });
  const env = testEnv(envOverrides);
  const limits = createLimits({ store, config: env.limits, now: clock.now });
  return { clock, store, env, limits };
}

/** Deterministic pseudo-random numbers in [0, 1). */
function prng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

describe('token bucket (hand-written; 6 a minute, 12 for crisis requests)', () => {
  const six = perMinuteBucket(6);

  it('allows a burst of the capacity, then refuses and says when to retry', () => {
    let state: BucketState | null = null;
    for (let i = 0; i < 6; i += 1) {
      const decision = takeToken(state, T0, six);
      expect(decision.allowed).toBe(true);
      state = decision.state;
    }
    const refused = takeToken(state, T0, six);
    expect(refused.allowed).toBe(false);
    expect(refused.retryAfterMs).toBe(10_000);
    expect(takeToken(refused.state, T0 + 9_999, six).allowed).toBe(false);
    expect(takeToken(refused.state, T0 + 10_000, six).allowed).toBe(true);
  });

  it('refills continuously and never beyond its capacity', () => {
    const empty: BucketState = { tokens: 0, at: T0 };
    expect(takeToken(empty, T0 + 30_000, six).state.tokens).toBeCloseTo(2, 9);
    expect(takeToken(empty, T0 + 10 * HOUR, six).state.tokens).toBe(5);
    expect(fullRefillMs(six)).toBe(60_000);
  });

  it('a clock that goes backwards adds nothing and takes nothing away', () => {
    const state: BucketState = { tokens: 2, at: T0 };
    const decision = takeToken(state, T0 - 5 * HOUR, six);
    expect(decision.allowed).toBe(true);
    expect(decision.state.tokens).toBe(1);
  });

  it('treats a damaged state as a full bucket and a zero-rate bucket as closed', () => {
    expect(takeToken({ tokens: Number.NaN, at: T0 }, T0, six).state.tokens).toBe(5);
    expect(takeToken(null, T0, { capacity: 0, refillPerMs: 0 }).allowed).toBe(false);
  });

  it('property: over any stretch of time, no more than capacity + rate x time requests are allowed', () => {
    let checked = 0;
    const violations: string[] = [];
    for (const perMinute of [6, 12, 1, 30]) {
      const config = perMinuteBucket(perMinute);
      for (let seed = 1; seed <= 25; seed += 1) {
        const random = prng(seed * 7919 + perMinute);
        let state: BucketState | null = null;
        let now = T0;
        const allowedAt: number[] = [];
        for (let i = 0; i < 200; i += 1) {
          // A mix of bursts (0 ms apart) and pauses of up to 30 s.
          now += random() < 0.5 ? 0 : Math.floor(random() * 30_000);
          const decision = takeToken(state, now, config);
          state = decision.state;
          if (state.tokens < 0 || state.tokens > config.capacity) violations.push(`tokens out of range: ${state.tokens}`);
          if (decision.allowed) allowedAt.push(now);
          else if (decision.retryAfterMs <= 0) violations.push('a refusal without a retry time');
        }
        for (let from = 0; from < allowedAt.length; from += 1) {
          for (let to = from; to < allowedAt.length; to += 1) {
            const span = (allowedAt[to] ?? 0) - (allowedAt[from] ?? 0);
            checked += 1;
            if (to - from + 1 > config.capacity + config.refillPerMs * span + 1e-6) {
              violations.push(`${to - from + 1} requests in ${span} ms at ${perMinute} a minute (seed ${seed})`);
            }
          }
        }
      }
    }
    expect(violations).toEqual([]);
    expect(checked).toBeGreaterThan(100_000);
  });

  it('property: a refused request is allowed once its retry time has passed, and not noticeably sooner', () => {
    const random = prng(42);
    let state: BucketState | null = null;
    let now = T0;
    let refusals = 0;
    for (let i = 0; i < 500; i += 1) {
      now += Math.floor(random() * 4_000);
      const decision = takeToken(state, now, six);
      state = decision.state;
      if (!decision.allowed) {
        refusals += 1;
        expect(takeToken(state, now + decision.retryAfterMs, six).allowed).toBe(true);
        // The retry time is rounded up to a whole millisecond, so 2 ms earlier is always too soon.
        if (decision.retryAfterMs > 2) expect(takeToken(state, now + decision.retryAfterMs - 2, six).allowed).toBe(false);
      }
    }
    expect(refusals).toBeGreaterThan(50);
  });
});

describe('token bucket: one bucket, two prices (6 a minute, 12 for crisis requests, never more than 12 of any mix)', () => {
  // The bucket `createLimits` builds from the default rates: 12 tokens a minute, a crisis request costs 1
  // and an ordinary request 2.
  const twelve = perMinuteBucket(12);

  it('a request takes its cost, and a refused request takes nothing and says how long its cost needs', () => {
    let state: BucketState | null = null;
    for (let i = 0; i < 6; i += 1) {
      const decision = takeToken(state, T0, twelve, 2);
      expect(decision.allowed).toBe(true);
      state = decision.state;
    }
    expect(state?.tokens).toBe(0);
    const ordinary = takeToken(state, T0, twelve, 2);
    expect(ordinary).toEqual({ allowed: false, state: { tokens: 0, at: T0 }, retryAfterMs: 10_000 });
    const crisis = takeToken(state, T0, twelve, 1);
    expect(crisis).toMatchObject({ allowed: false, retryAfterMs: 5_000 });
    // Five seconds later there is one token: enough for a crisis request, not for an ordinary one.
    expect(takeToken(state, T0 + 5_000, twelve, 2).allowed).toBe(false);
    expect(takeToken(state, T0 + 5_000, twelve, 1).allowed).toBe(true);
    expect(takeToken(state, T0 + 10_000, twelve, 2).allowed).toBe(true);
  });

  it('fractional costs do not lose a request to rounding', () => {
    // 5 ordinary requests a minute against 12: each costs 2.4 tokens, and five of them are the whole bucket.
    let state: BucketState | null = null;
    const allowed: boolean[] = [];
    for (let i = 0; i < 6; i += 1) {
      const decision = takeToken(state, T0, twelve, 12 / 5);
      allowed.push(decision.allowed);
      state = decision.state;
    }
    expect(allowed).toEqual([true, true, true, true, true, false]);
    // 7 a minute against 12: cost 12/7; exactly seven fit, and the eighth is told a whole number of milliseconds.
    state = null;
    let count = 0;
    let last = takeToken(state, T0, twelve, 12 / 7);
    while (last.allowed) {
      count += 1;
      state = last.state;
      last = takeToken(state, T0, twelve, 12 / 7);
    }
    expect(count).toBe(7);
    expect(last.retryAfterMs).toBe(Math.ceil(60_000 / 7));
    expect(takeToken(last.state, T0 + last.retryAfterMs, twelve, 12 / 7).allowed).toBe(true);
  });

  it('a cost the bucket can never hold is refused for good, and a nonsense cost counts as one token', () => {
    expect(takeToken(null, T0, twelve, 13)).toMatchObject({ allowed: false, retryAfterMs: Number.MAX_SAFE_INTEGER });
    expect(takeToken(null, T0, twelve, 12).allowed).toBe(true);
    for (const cost of [0, -3, Number.NaN, Number.POSITIVE_INFINITY]) expect(takeToken(null, T0, twelve, cost).state.tokens).toBe(11);
  });

  it('property: whatever the mix, the tokens handed out never exceed capacity + rate x time', () => {
    const violations: string[] = [];
    for (let seed = 1; seed <= 40; seed += 1) {
      const random = prng(seed * 104_729);
      let state: BucketState | null = null;
      let now = T0;
      const taken: { at: number; cost: number }[] = [];
      for (let i = 0; i < 150; i += 1) {
        now += random() < 0.5 ? 0 : Math.floor(random() * 20_000);
        const cost = random() < 0.5 ? 1 : 2;
        const decision = takeToken(state, now, twelve, cost);
        state = decision.state;
        if (decision.allowed) taken.push({ at: now, cost });
      }
      for (let from = 0; from < taken.length; from += 1) {
        let spent = 0;
        for (let to = from; to < taken.length; to += 1) {
          spent += taken[to]?.cost ?? 0;
          const span = (taken[to]?.at ?? 0) - (taken[from]?.at ?? 0);
          if (spent > twelve.capacity + twelve.refillPerMs * span + 1e-3) violations.push(`${spent} tokens in ${span} ms (seed ${seed})`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});

describe('BucketTable (bucket states live in memory, never in the Store)', () => {
  it('keeps one bucket per key and lets no two takes spend the same token', () => {
    const table = new BucketTable(perMinuteBucket(6));
    const outcomes = Array.from({ length: 10 }, () => table.take('install-a', T0).allowed);
    expect(outcomes.filter(Boolean)).toHaveLength(6);
    expect(table.take('install-a', T0)).toEqual({ allowed: false, retryAfterMs: 10_000 });
    expect(table.take('install-b', T0)).toEqual({ allowed: true, retryAfterMs: 0 });
    expect(table.size()).toBe(2);
  });

  it('forgets a state once it is a full bucket again, so the table does not grow with every install ever seen', () => {
    const table = new BucketTable(perMinuteBucket(6));
    for (let i = 0; i < 500; i += 1) table.take(`install-${i}`, T0 + i);
    expect(table.size()).toBe(500);
    // A minute after the last of them: every state is a full bucket; the next take sweeps them.
    expect(table.take('install-late', T0 + 500 + 60_000).allowed).toBe(true);
    expect(table.size()).toBe(1);
    // A state that is still worth something is kept until it is not.
    table.take('install-busy', T0 + 600_000);
    expect(table.size()).toBe(1);
    table.take('install-other', T0 + 600_000 + 59_999);
    expect(table.size()).toBe(2);
    table.take('install-other', T0 + 600_000 + 120_000);
    expect(table.size()).toBe(1);
  });

  it('drop forgets a key; move hands a bucket on (install rotation) instead of a full one', () => {
    const table = new BucketTable(perMinuteBucket(6));
    for (let i = 0; i < 6; i += 1) table.take('old', T0);
    table.move('old', 'new');
    expect(table.take('new', T0).allowed).toBe(false);
    expect(table.take('old', T0).allowed).toBe(true);
    table.move('never-seen', 'other');
    expect(table.take('other', T0).allowed).toBe(true);
    table.drop('new');
    expect(table.take('new', T0).allowed).toBe(true);
  });
});

describe('KeyedMutex', () => {
  it('runs tasks for one key one after another, and different keys independently', async () => {
    const mutex = new KeyedMutex();
    const order: string[] = [];
    const task = (name: string, waitMs: number) => async () => {
      order.push(`start ${name}`);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      order.push(`end ${name}`);
      return name;
    };
    const results = await Promise.all([mutex.run('a', task('a1', 20)), mutex.run('a', task('a2', 1)), mutex.run('b', task('b1', 5))]);
    expect(results).toEqual(['a1', 'a2', 'b1']);
    expect(order.indexOf('end a1')).toBeLessThan(order.indexOf('start a2'));
    expect(order.indexOf('start b1')).toBeLessThan(order.indexOf('end a1'));
    expect(mutex.size()).toBe(0);
  });

  it('a failing task releases the key', async () => {
    const mutex = new KeyedMutex();
    await expect(
      mutex.run('k', async () => {
        throw new Error('boom');
      })
    ).rejects.toThrow('boom');
    expect(await mutex.run('k', async () => 'next')).toBe('next');
  });
});

describe('per-install rate (9.9: 6 requests a minute)', () => {
  it('the 7th request of a burst is rate_limited with a retry time; ten seconds later one more is allowed', async () => {
    const { limits, clock } = setup();
    const install = 'install-a';
    for (let i = 0; i < 6; i += 1) expect((await limits.admit({ installHash: install, moment: 'chat', crisis: false })).outcome).toBe('model');
    expect(await limits.admit({ installHash: install, moment: 'chat', crisis: false })).toEqual({ outcome: 'reject', code: 'rate_limited', retryAfterSec: 10 });
    // A refused request does not use up a daily turn.
    expect((await limits.usage(install)).turns.chat).toBe(6);
    clock.advanceSeconds(10);
    expect((await limits.admit({ installHash: install, moment: 'chat', crisis: false })).outcome).toBe('model');
    // Another install has its own bucket.
    expect((await limits.admit({ installHash: 'install-b', moment: 'chat', crisis: false })).outcome).toBe('model');
  });

  it('concurrent requests never spend the same token', async () => {
    const { limits } = setup();
    const outcomes = await Promise.all(Array.from({ length: 20 }, () => limits.admit({ installHash: 'install-a', moment: 'chat', crisis: false })));
    expect(outcomes.filter((admission) => admission.outcome === 'model')).toHaveLength(6);
    expect(outcomes.filter((admission) => admission.outcome === 'reject' && admission.code === 'rate_limited')).toHaveLength(14);
  });

  it('one bucket for both kinds of request: a mixed burst is never more than 12, not 6 + 12', async () => {
    const mixed = setup();
    const outcomes: string[] = [];
    for (let i = 0; i < 40; i += 1) {
      outcomes.push((await mixed.limits.admit({ installHash: 'install-a', moment: 'chat', crisis: i % 2 === 0 })).outcome);
    }
    // 12 tokens: four crisis requests (1 each) and four ordinary ones (2 each) fit; the ninth request does not.
    expect(outcomes.filter((outcome) => outcome === 'model')).toHaveLength(8);
    expect(outcomes.slice(8).every((outcome) => outcome === 'reject')).toBe(true);

    // Twelve crisis requests empty it for ordinary requests too, and the other way round.
    const crisisFirst = setup();
    for (let i = 0; i < 12; i += 1) expect((await crisisFirst.limits.admit({ installHash: 'install-a', moment: 'chat', crisis: true })).outcome).toBe('model');
    expect(await crisisFirst.limits.admit({ installHash: 'install-a', moment: 'chat', crisis: false })).toEqual({ outcome: 'reject', code: 'rate_limited', retryAfterSec: 10 });
    const ordinaryFirst = setup();
    for (let i = 0; i < 6; i += 1) expect((await ordinaryFirst.limits.admit({ installHash: 'install-a', moment: 'chat', crisis: false })).outcome).toBe('model');
    expect(await ordinaryFirst.limits.admit({ installHash: 'install-a', moment: 'chat', crisis: true })).toEqual({ outcome: 'reject', code: 'rate_limited', retryAfterSec: 5 });
    // Whatever the mix, a minute never holds more than 12 model replies for one install.
    const busy = setup();
    let admitted = 0;
    for (let second = 0; second < 60; second += 1) {
      for (const crisis of [true, false, true]) {
        if ((await busy.limits.admit({ installHash: 'install-a', moment: 'chat', crisis })).outcome === 'model') admitted += 1;
      }
      busy.clock.advanceSeconds(1);
    }
    // The burst the bucket held at the start, plus what a minute refills.
    expect(admitted).toBeLessThanOrEqual(24);
  });

  it('the configured rates set the prices: any RATE_PER_MINUTE and CRISIS_RATE_PER_MINUTE give exactly that many of each in a burst', async () => {
    for (const [ordinary, crisis] of [
      [6, 12],
      [5, 12],
      [7, 30],
      [20, 12],
      [9, 9],
    ] as const) {
      for (const kind of ['ordinary', 'crisis'] as const) {
        const { limits } = setup({ RATE_PER_MINUTE: String(ordinary), CRISIS_RATE_PER_MINUTE: String(crisis), DAILY_CHAT_TURNS: '1000' });
        let admitted = 0;
        for (let i = 0; i < 40; i += 1) {
          if ((await limits.admit({ installHash: 'install-a', moment: 'chat', crisis: kind === 'crisis' })).outcome === 'model') admitted += 1;
        }
        expect(admitted, `${kind} at ${ordinary}/${crisis}`).toBe(kind === 'crisis' ? crisis : ordinary);
      }
    }
  });

  it('the bucket never reaches the Store: no request time is written to disk (12.7)', async () => {
    const clock = new FakeClock();
    const dir = tempDir();
    const store = new JsonFileStore(dir, { now: clock.now, sweepEveryMs: 0 });
    const limits = createLimits({ store, config: testEnv().limits, now: clock.now });
    const install = 'InstallHashAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    const requestTimes: number[] = [];
    for (const crisis of [true, false, true, true, false]) {
      requestTimes.push(clock.now());
      expect((await limits.admit({ installHash: install, moment: 'chat', crisis })).outcome).toBe('model');
      await limits.recordSpend({ installHash: install, crisis, usd: 0.013 });
      clock.advanceSeconds(7);
    }
    // Rate-limited requests leave nothing behind either.
    for (let i = 0; i < 20; i += 1) await limits.admit({ installHash: install, moment: 'chat', crisis: true });
    requestTimes.push(clock.now());

    const journal = readFileSync(join(dir, 'kv.jsonl'), 'utf8');
    const lines = journal.trim().split('\n').map((line) => JSON.parse(line) as { k: string; v: unknown; e: number | null });
    expect(lines.length).toBeGreaterThan(5);
    for (const line of lines) {
      // Numbers only, under the four counter families and the global total.
      expect(line.k).toMatch(/^(t|s|cr|cs|g):2026-12-13(:|$)/);
      expect(typeof line.v).toBe('number');
      // The only time on a line is the counter's expiry: an hour after the UTC day ends, the same for every request.
      expect(line.e).toBe(Date.UTC(2026, 11, 14, 1, 0, 0));
    }
    expect(journal).not.toContain('"at"');
    expect(journal).not.toContain('tokens');
    for (const time of requestTimes) expect(journal).not.toContain(String(time));
    store.close();
  });

  it('a quiet server keeps no trace of an install’s crisis requests: 45 days on, without a restart or a delete, the journal does not name it', async () => {
    const clock = new FakeClock();
    const dir = tempDir();
    const store = new JsonFileStore(dir, { now: clock.now, sweepEveryMs: 0 });
    const limits = createLimits({ store, config: testEnv().limits, now: clock.now });
    const install = 'InstallHashBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
    for (let i = 0; i < 3; i += 1) {
      expect((await limits.admit({ installHash: install, moment: 'chat', crisis: true })).outcome).toBe('model');
      await limits.recordSpend({ installHash: install, crisis: true, usd: 0.013 });
      clock.advanceSeconds(30);
    }
    expect(readFileSync(join(dir, 'kv.jsonl'), 'utf8')).toContain(install);
    let largest = 0;
    for (let day = 1; day <= 45; day += 1) {
      clock.ms = T0 + day * DAY;
      for (let n = 0; n < 20; n += 1) {
        await limits.admit({ installHash: `OtherInstall${n}`, moment: 'chat', crisis: n % 5 === 0 });
        await limits.recordSpend({ installHash: `OtherInstall${n}`, crisis: n % 5 === 0, usd: 0.013 });
        clock.advanceSeconds(90);
      }
      const journal = readFileSync(join(dir, 'kv.jsonl'), 'utf8');
      // From the first write after its counters ran out, and on every day after that.
      expect(journal).not.toContain(install);
      largest = Math.max(largest, journal.length);
    }
    expect(await store.get(limitKeys.crisisRequests('2026-12-13', install))).toBeNull();
    // The journal stays the size of a day's live keys; it does not grow with the days.
    expect(largest).toBeLessThan(20_000);
    store.close();
  });

  it('over HTTP: 429 rate_limited with retryAfterSec and a Retry-After header', async () => {
    const t = makeApp();
    const session = await openSession(t);
    for (let i = 0; i < 6; i += 1) expect((await sendReply(t, session.token, chatRequest())).status).toBe(200);
    const refused = await sendReply(t, session.token, chatRequest());
    expect(refused.status).toBe(429);
    expect(refused.headers.get('retry-after')).toBe('10');
    expect(ApiErrorBodySchema.parse(await readJson(refused))).toEqual({ error: { code: 'rate_limited', retryAfterSec: 10 } });
  });
});

describe('daily AI turns (9.9: 30 chat + 2 arrival notes + 1 weekly postcard)', () => {
  it('30 chat turns, then budget_exhausted until the next UTC day', async () => {
    const t = makeApp();
    const session = await openSession(t);
    for (let turn = 1; turn <= 30; turn += 1) {
      const response = await sendReply(t, session.token, chatRequest());
      expect(response.status).toBe(200);
      const reply = CompanionReplySchema.parse(await readJson(response));
      expect(reply.origin).toBe('ai');
      expect(reply.turnsLeftToday).toBe(30 - turn);
      t.clock.advanceSeconds(10);
    }
    const refused = await sendReply(t, session.token, chatRequest());
    expect(refused.status).toBe(429);
    const expectedRetry = secondsUntilUtcMidnight(t.clock.now());
    expect(ApiErrorBodySchema.parse(await readJson(refused))).toEqual({ error: { code: 'budget_exhausted', retryAfterSec: expectedRetry } });
    expect(t.modelCalls()).toBe(30);

    // Repeated attempts do not push the counter past the cap.
    t.clock.advanceSeconds(10);
    await sendReply(t, session.token, chatRequest());
    const limits = createLimits({ store: t.store, config: t.env.limits, now: t.clock.now });
    const sub = JSON.parse(Buffer.from(session.token.split('.')[1] ?? '', 'base64url').toString('utf8')) as { sub: string };
    expect((await limits.usage(sub.sub)).turns.chat).toBe(30);
  });

  it('the allowance comes back at 00:00 UTC', async () => {
    const { limits, clock } = setup({ DAILY_CHAT_TURNS: '2' });
    const admit = () => limits.admit({ installHash: 'install-a', moment: 'chat', crisis: false });
    expect((await admit()).outcome).toBe('model');
    expect((await admit()).outcome).toBe('model');
    expect(await admit()).toEqual({ outcome: 'reject', code: 'budget_exhausted', retryAfterSec: 12 * 60 * 60 });
    clock.advance(12 * HOUR - 1000);
    expect((await admit()).outcome).toBe('reject');
    clock.advance(1000);
    expect(await admit()).toEqual({ outcome: 'model', crisis: false, turnsLeftToday: 1 });
  });

  it('arrival notes and the weekly postcard have their own counters', async () => {
    const { limits, clock } = setup();
    const admit = (moment: 'chat' | 'arrival_note' | 'weekly_postcard') => limits.admit({ installHash: 'install-a', moment, crisis: false });
    expect(await admit('arrival_note')).toEqual({ outcome: 'model', crisis: false, turnsLeftToday: 30 });
    expect((await admit('arrival_note')).outcome).toBe('model');
    expect((await admit('arrival_note')).outcome).toBe('reject');
    expect((await admit('weekly_postcard')).outcome).toBe('model');
    expect(await admit('weekly_postcard')).toMatchObject({ outcome: 'reject', code: 'budget_exhausted' });
    clock.advanceSeconds(60);
    // Chat is untouched by the other moments.
    expect(await admit('chat')).toEqual({ outcome: 'model', crisis: false, turnsLeftToday: 29 });
    expect(await limits.usage('install-a')).toMatchObject({ turns: { chat: 1, arrival_note: 2, weekly_postcard: 1 } });
  });

  it('over HTTP an arrival note carries no crisis exemption even if the client claims a crisis', async () => {
    const t = makeApp();
    const session = await openSession(t);
    const claimed = noteRequest('arrival_note');
    claimed.state.guardrails.crisisActive = true;
    for (let i = 0; i < 2; i += 1) expect((await sendReply(t, session.token, claimed)).status).toBe(200);
    expect((await sendReply(t, session.token, claimed)).status).toBe(429);
  });

  it('concurrent requests for the last turn: exactly one gets it', async () => {
    const { limits } = setup({ DAILY_CHAT_TURNS: '1', RATE_PER_MINUTE: '60' });
    const outcomes = await Promise.all(Array.from({ length: 5 }, () => limits.admit({ installHash: 'install-a', moment: 'chat', crisis: false })));
    expect(outcomes.filter((admission) => admission.outcome === 'model')).toHaveLength(1);
  });
});

describe('per-install spend cap (9.9: $0.75 a day) and the global breaker', () => {
  it('counts spend in whole micro-dollars and refuses ordinary requests at the cap', async () => {
    const { limits, clock } = setup();
    const install = 'install-a';
    for (let i = 0; i < 57; i += 1) await limits.recordSpend({ installHash: install, crisis: false, usd: 0.013 });
    expect((await limits.usage(install)).spendUsd).toBeCloseTo(0.741, 9);
    expect((await limits.admit({ installHash: install, moment: 'chat', crisis: false })).outcome).toBe('model');
    await limits.recordSpend({ installHash: install, crisis: false, usd: 0.013 });
    clock.advanceSeconds(10);
    expect(await limits.admit({ installHash: install, moment: 'chat', crisis: false })).toEqual({
      outcome: 'reject',
      code: 'budget_exhausted',
      retryAfterSec: secondsUntilUtcMidnight(clock.now()),
    });
    expect(await limits.globalSpendUsd()).toBeCloseTo(0.754, 9);
    // Tomorrow the install starts from zero.
    clock.advance(DAY);
    expect((await limits.admit({ installHash: install, moment: 'chat', crisis: false })).outcome).toBe('model');
  });

  it('usdToMicros never loses a fraction of a cent and ignores nonsense', () => {
    expect(usdToMicros(0.75)).toBe(750_000);
    expect(usdToMicros(0.1 + 0.2)).toBe(300_000);
    expect(usdToMicros(0.0000004)).toBe(1);
    expect(usdToMicros(0)).toBe(0);
    expect(usdToMicros(-5)).toBe(0);
    expect(usdToMicros(Number.NaN)).toBe(0);
  });

  it('with the global cap reached an ordinary request gets the breaker template: no error, no model call, no turn used', async () => {
    const t = makeApp();
    const session = await openSession(t);
    await t.store.incr(limitKeys.globalSpend(utcDay(t.clock.now())), usdToMicros(50));
    const response = await sendReply(t, session.token, chatRequest());
    expect(response.status).toBe(200);
    const reply = CompanionReplySchema.parse(await readJson(response));
    expect(reply).toMatchObject({ origin: 'template', lineId: 'generic.safe', fallbackReason: 'breaker', turnsLeftToday: 30 });
    expect(t.modelCalls()).toBe(0);
    // The next day the breaker is closed again.
    t.clock.advance(DAY);
    const next = await openSession(t);
    expect(CompanionReplySchema.parse(await readJson(await sendReply(t, next.token, chatRequest()))).origin).toBe('ai');
  });

  it('dropInstall removes every counter and the bucket of the install and nobody else’s', async () => {
    const { limits, store, clock } = setup();
    for (const install of ['install-a', 'install-b']) {
      await limits.admit({ installHash: install, moment: 'chat', crisis: false });
      await limits.admit({ installHash: install, moment: 'chat', crisis: true });
      await limits.admit({ installHash: install, moment: 'arrival_note', crisis: false });
      await limits.recordSpend({ installHash: install, crisis: false, usd: 0.02 });
      await limits.recordSpend({ installHash: install, crisis: true, usd: 0.02 });
    }
    expect(store.keys().filter((key) => key.includes('install-a'))).toHaveLength(5);
    // Empty the bucket of install-a, so that a forgotten bucket shows.
    while ((await limits.admit({ installHash: 'install-a', moment: 'chat', crisis: true })).outcome !== 'reject') {
      // keep taking
    }
    await limits.dropInstall('install-a');
    expect(store.keys().filter((key) => key.includes('install-a'))).toEqual([]);
    expect(store.keys().filter((key) => key.includes('install-b'))).toHaveLength(5);
    expect((await limits.admit({ installHash: 'install-a', moment: 'chat', crisis: false })).outcome).toBe('model');
    // Yesterday, today and tomorrow, six counters each; there is no bucket key any more.
    expect(allInstallKeys('install-a', clock.now())).toHaveLength(3 * 6);
    expect(allInstallKeys('install-a', clock.now()).some((key) => key.startsWith('b:'))).toBe(false);
    // The global total is not an install counter and stays.
    expect(await limits.globalSpendUsd()).toBeCloseTo(0.08, 9);
  });

  it('per-install state is numbers only and expires after the day', async () => {
    const { limits, store, clock } = setup();
    await limits.admit({ installHash: 'install-a', moment: 'chat', crisis: false });
    await limits.admit({ installHash: 'install-a', moment: 'chat', crisis: true });
    await limits.recordSpend({ installHash: 'install-a', crisis: false, usd: 0.02 });
    const keys = store.keys().filter((k) => k.includes('install-a'));
    expect(keys).toHaveLength(3);
    for (const key of keys) expect(typeof (await store.get(key))).toBe('number');
    // Nothing but numbers anywhere in the store: no bucket state.
    for (const key of store.keys()) expect(typeof (await store.get(key))).toBe('number');
    clock.advance(DAY + 2 * HOUR);
    expect(store.keys()).toEqual([]);
  });
});

describe('the install’s total for the day (decision D24: at most 200 replies or $3.00 a day per install)', () => {
  /** Sends `attempts` requests of one kind, paced inside the bucket; resolves how many the model answered. */
  async function run(s: ReturnType<typeof setup>, attempts: number, kind: 'chat' | 'crisis' | 'arrival_note' | 'weekly_postcard', costUsd: number): Promise<number> {
    let answered = 0;
    for (let i = 0; i < attempts; i += 1) {
      const crisis = kind === 'crisis';
      const admission = await s.limits.admit({ installHash: 'install-a', moment: crisis ? 'chat' : kind, crisis });
      expect(admission.outcome === 'reject' && admission.code === 'rate_limited').toBe(false);
      if (admission.outcome === 'model') {
        answered += 1;
        await s.limits.recordSpend({ installHash: 'install-a', crisis: admission.crisis, usd: costUsd });
      }
      s.clock.advanceSeconds(10);
    }
    return answered;
  }

  it('spend: ordinary requests first, then a client that claims a crisis for the rest of the day: $3.00 all told, not $3.75', async () => {
    const s = setup();
    const ordinary = (await run(s, 40, 'chat', 0.025)) + (await run(s, 3, 'arrival_note', 0.025)) + (await run(s, 2, 'weekly_postcard', 0.025));
    // $0.75 is thirty replies at this price; the notes come after the cap.
    expect(ordinary).toBe(30);
    const crisis = await run(s, 150, 'crisis', 0.025);
    expect(crisis).toBe(90);
    expect(await s.limits.globalSpendUsd()).toBeCloseTo(3, 9);
    expect(await s.limits.usage('install-a')).toMatchObject({ spendUsd: 0.75, crisisSpendUsd: 2.25 });
    // Past the total a crisis request is answered with a template, never an error.
    expect(await s.limits.admit({ installHash: 'install-a', moment: 'chat', crisis: true })).toEqual({ outcome: 'template', reason: 'breaker', crisis: true, turnsLeftToday: null });
  });

  it('spend: the same in the other order: the crisis ceiling first, then nothing more for ordinary requests either', async () => {
    const s = setup();
    expect(await run(s, 150, 'crisis', 0.025)).toBe(120);
    expect(await run(s, 40, 'chat', 0.025)).toBe(0);
    expect(await run(s, 2, 'arrival_note', 0.025)).toBe(0);
    expect(await s.limits.globalSpendUsd()).toBeCloseTo(3, 9);
    expect(await s.limits.admit({ installHash: 'install-a', moment: 'chat', crisis: false })).toEqual({
      outcome: 'reject',
      code: 'budget_exhausted',
      retryAfterSec: secondsUntilUtcMidnight(s.clock.now()),
    });
  });

  it('requests: 200 model replies a day all told, in either order', async () => {
    const ordinaryFirst = setup();
    const ordinary = (await run(ordinaryFirst, 40, 'chat', 0.001)) + (await run(ordinaryFirst, 3, 'arrival_note', 0.001)) + (await run(ordinaryFirst, 2, 'weekly_postcard', 0.001));
    expect(ordinary).toBe(33);
    expect(await run(ordinaryFirst, 260, 'crisis', 0.001)).toBe(167);
    expect(await ordinaryFirst.limits.usage('install-a')).toMatchObject({ turns: { chat: 30, arrival_note: 2, weekly_postcard: 1 }, crisisRequests: 167 });

    const crisisFirst = setup();
    expect(await run(crisisFirst, 260, 'crisis', 0.001)).toBe(200);
    expect(await run(crisisFirst, 40, 'chat', 0.001)).toBe(0);
    // Requests answered by a template did not keep the counter growing.
    expect((await crisisFirst.limits.usage('install-a')).crisisRequests).toBe(200);
  });

  it('a real crisis conversation after an ordinary day still has room: the ordinary allowance is not what it runs on', async () => {
    const s = setup();
    expect(await run(s, 30, 'chat', 0.013)).toBe(30);
    expect(await run(s, 120, 'crisis', 0.013)).toBe(120);
    // And the ordinary turns were not used up by the crisis conversation the other way round.
    const other = setup();
    expect(await run(other, 60, 'crisis', 0.013)).toBe(60);
    const admission = await other.limits.admit({ installHash: 'install-a', moment: 'chat', crisis: false });
    expect(admission).toEqual({ outcome: 'model', crisis: false, turnsLeftToday: 29 });
  });

  it('turnsLeftToday never promises more than the day’s total still allows', async () => {
    const s = setup({ CRISIS_DAILY_REQUEST_CAP: '40' });
    expect(await run(s, 36, 'crisis', 0.001)).toBe(36);
    expect(await s.limits.admit({ installHash: 'install-a', moment: 'chat', crisis: false })).toEqual({ outcome: 'model', crisis: false, turnsLeftToday: 3 });
  });

  it('crisis ceilings configured below the ordinary allowance: crisis requests keep to their own ceiling and the free turns are not refused', async () => {
    const s = setup({ CRISIS_DAILY_REQUEST_CAP: '3', CRISIS_DAILY_USD_CAP: '0.10' });
    expect(await run(s, 10, 'crisis', 0.001)).toBe(3);
    expect(await run(s, 40, 'chat', 0.001)).toBe(30);
    const costly = setup({ CRISIS_DAILY_USD_CAP: '0.10' });
    expect(await run(costly, 10, 'crisis', 0.04)).toBe(3);
    expect(await run(costly, 5, 'chat', 0.04)).toBe(5);
  });

  it('an ordinary and a crisis request arriving together cannot both take the last place under the day’s total', async () => {
    const { limits, store } = setup({ RATE_PER_MINUTE: '60', CRISIS_RATE_PER_MINUTE: '60' });
    await store.incr(limitKeys.crisisRequests(utcDay(T0), 'install-a'), 199);
    const outcomes = await Promise.all(
      [false, true, false, true, false, true].map((crisis) => limits.admit({ installHash: 'install-a', moment: 'chat', crisis }))
    );
    expect(outcomes.filter((admission) => admission.outcome === 'model')).toHaveLength(1);
    const usage = await limits.usage('install-a');
    expect(usage.turns.chat + usage.crisisRequests).toBe(200);
  });

  it('concurrent crisis requests for the last one: exactly one is answered by the model', async () => {
    const { limits, store } = setup({ CRISIS_DAILY_REQUEST_CAP: '34', CRISIS_RATE_PER_MINUTE: '60' });
    await store.incr(limitKeys.crisisRequests(utcDay(T0), 'install-a'), 33);
    const outcomes = await Promise.all(Array.from({ length: 5 }, () => limits.admit({ installHash: 'install-a', moment: 'chat', crisis: true })));
    expect(outcomes.filter((admission) => admission.outcome === 'model')).toHaveLength(1);
    expect(outcomes.filter((admission) => admission.outcome === 'template')).toHaveLength(4);
  });
});

describe('erasing does not mint allowance: the tombstone of an attested install (9.9 "Install rotation", D24)', () => {
  const KEY = 'KeyHashAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

  async function used(s: ReturnType<typeof setup>, install: string) {
    for (let i = 0; i < 4; i += 1) {
      await s.limits.admit({ installHash: install, moment: 'chat', crisis: false });
      s.clock.advanceSeconds(10);
    }
    await s.limits.admit({ installHash: install, moment: 'arrival_note', crisis: false });
    for (let i = 0; i < 7; i += 1) {
      await s.limits.admit({ installHash: install, moment: 'chat', crisis: true });
      s.clock.advanceSeconds(10);
    }
    await s.limits.recordSpend({ installHash: install, crisis: false, usd: 0.21 });
    await s.limits.recordSpend({ installHash: install, crisis: true, usd: 0.5 });
  }

  it('retireInstall deletes everything under the install hash and keeps the day’s numbers under the attested key', async () => {
    const s = setup();
    await used(s, 'install-old');
    const before = await s.limits.usage('install-old');
    expect(before).toMatchObject({ turns: { chat: 4, arrival_note: 1, weekly_postcard: 0 }, spendUsd: 0.21, crisisRequests: 7, crisisSpendUsd: 0.5 });

    await s.limits.retireInstall('install-old', KEY);
    expect(s.store.keys().filter((key) => key.includes('install-old'))).toEqual([]);
    expect(await s.limits.usage('install-old')).toMatchObject({ turns: { chat: 0 }, spendUsd: 0, crisisRequests: 0, crisisSpendUsd: 0 });
    const tombstone = s.store.keys().filter((key) => key.startsWith('e:'));
    // Five counters were above zero; a zero is not written.
    expect(tombstone.sort()).toEqual(erasedKeyKeys('2026-12-13', KEY).filter((key) => !key.endsWith(':weekly_postcard')).sort());
    for (const key of tombstone) expect(typeof (await s.store.get(key))).toBe('number');
    // The global total is untouched by an erase.
    expect(await s.limits.globalSpendUsd()).toBeCloseTo(0.71, 9);

    await s.limits.resumeInstall(KEY, 'install-new');
    expect(await s.limits.usage('install-new')).toEqual({ ...before });
    expect(s.store.keys().filter((key) => key.startsWith('e:'))).toEqual([]);
    // Resuming twice adds nothing; a key with no tombstone changes nothing.
    await s.limits.resumeInstall(KEY, 'install-new');
    await s.limits.resumeInstall('AnotherKeyHash', 'install-new');
    expect(await s.limits.usage('install-new')).toEqual({ ...before });
  });

  it('never less than either side had, and never their sum', async () => {
    const s = setup();
    await used(s, 'install-old');
    await s.limits.retireInstall('install-old', KEY);
    // The new install already has some usage of its own before the key's tombstone reaches it.
    for (let i = 0; i < 6; i += 1) {
      await s.limits.admit({ installHash: 'install-new', moment: 'chat', crisis: false });
      s.clock.advanceSeconds(10);
    }
    await s.limits.resumeInstall(KEY, 'install-new');
    expect(await s.limits.usage('install-new')).toMatchObject({ turns: { chat: 6, arrival_note: 1 }, spendUsd: 0.21, crisisRequests: 7, crisisSpendUsd: 0.5 });

    // Erased twice before the key comes back: the tombstone keeps the larger numbers.
    await s.limits.retireInstall('install-new', KEY);
    await s.limits.admit({ installHash: 'install-third', moment: 'chat', crisis: false });
    await s.limits.retireInstall('install-third', KEY);
    await s.limits.resumeInstall(KEY, 'install-fourth');
    expect(await s.limits.usage('install-fourth')).toMatchObject({ turns: { chat: 6, arrival_note: 1 }, crisisRequests: 7 });
  });

  it('the tombstone holds no install hash, expires with the day, and yesterday’s is not carried into today', async () => {
    const s = setup();
    await used(s, 'install-old');
    await s.limits.retireInstall('install-old', KEY);
    expect(allErasedKeyKeys(KEY, s.clock.now())).toHaveLength(3 * 6);
    expect(erasedKeyKeys('2026-12-13', KEY)).toHaveLength(dailyInstallKeys('2026-12-13', 'x').length);
    expect(JSON.stringify(s.store.keys())).not.toContain('install-old');

    s.clock.ms = Date.UTC(2026, 11, 14, 0, 0, 1);
    // 00:00:01 UTC the next day: yesterday's tombstone is still in the store for an hour, and is ignored.
    expect(s.store.keys().some((key) => key.startsWith('e:2026-12-13:'))).toBe(true);
    await s.limits.resumeInstall(KEY, 'install-new');
    expect(await s.limits.usage('install-new')).toMatchObject({ turns: { chat: 0 }, spendUsd: 0, crisisRequests: 0 });
    // Opening the session removed it early; without that it would have expired by itself.
    expect(s.store.keys().filter((key) => key.startsWith('e:'))).toEqual([]);

    const other = setup();
    await used(other, 'install-old');
    await other.limits.retireInstall('install-old', KEY);
    // Never resumed: an hour after the day ends it is gone, like the counters it came from.
    other.clock.ms = Date.UTC(2026, 11, 14, 1, 0, 0) - 1000;
    expect(other.store.keys().filter((key) => key.startsWith('e:'))).toHaveLength(5);
    other.clock.advance(1000);
    expect(other.store.keys()).toEqual([]);
  });

  it('transferInstall (rotation) carries the bucket along with the counters', async () => {
    const s = setup();
    for (let i = 0; i < 6; i += 1) await s.limits.admit({ installHash: 'install-old', moment: 'chat', crisis: false });
    await s.limits.transferInstall('install-old', 'install-new');
    expect(await s.limits.admit({ installHash: 'install-new', moment: 'chat', crisis: false })).toMatchObject({ outcome: 'reject', code: 'rate_limited' });
    expect((await s.limits.usage('install-new')).turns.chat).toBe(6);
    expect(s.store.keys().filter((key) => key.includes('install-old'))).toEqual([]);
  });
});

describe('per-IP limits (9.9)', () => {
  it('/v1/challenge: 20 an hour per address, then 429; other addresses and the next hour are unaffected', async () => {
    const t = makeApp();
    for (let i = 0; i < 20; i += 1) expect((await t.request(API_PATHS.challenge, undefined, '198.51.100.7')).status).toBe(200);
    const refused = await t.request(API_PATHS.challenge, undefined, '198.51.100.7');
    expect(refused.status).toBe(429);
    const body = ApiErrorBodySchema.parse(await readJson(refused));
    expect(body.error.code).toBe('rate_limited');
    expect(body.error.retryAfterSec).toBe(60 * 60);
    expect(refused.headers.get('retry-after')).toBe('3600');
    expect((await t.request(API_PATHS.challenge, undefined, '198.51.100.8')).status).toBe(200);
    t.clock.advance(HOUR);
    expect((await t.request(API_PATHS.challenge, undefined, '198.51.100.7')).status).toBe(200);
  });

  it('/v1/session: 10 an hour and 30 a day (refused attempts count too)', async () => {
    const t = makeApp();
    const attempt = async () =>
      (await t.request(API_PATHS.session, jsonInit('POST', { installId: installId(), platform: 'web', challengeId: 'x', attestation: null }))).status;
    // Hours one and two: ten attempts get through to the handler (401: the challenge is made up), the eleventh is limited.
    for (let hour = 0; hour < 2; hour += 1) {
      for (let i = 0; i < 10; i += 1) expect(await attempt()).toBe(401);
      expect(await attempt()).toBe(429);
      t.clock.advance(HOUR);
    }
    // 22 attempts so far today. Eight more reach the daily limit of 30, inside the third hour's own limit of 10.
    for (let i = 0; i < 8; i += 1) expect(await attempt()).toBe(401);
    const refused = await t.request(API_PATHS.session, jsonInit('POST', { installId: installId(), platform: 'web', challengeId: 'x', attestation: null }));
    expect(refused.status).toBe(429);
    // It is 14:00 UTC: the daily window ends in ten hours.
    expect(ApiErrorBodySchema.parse(await readJson(refused)).error.retryAfterSec).toBe(10 * 60 * 60);
    t.clock.advance(HOUR);
    expect(await attempt()).toBe(429);
    t.clock.advance(9 * HOUR);
    expect(await attempt()).toBe(401);
  });

  it('/v1/metrics/*: 10 a day shared by both metrics routes', async () => {
    const t = makeApp({ env: { OUTCOME_PING_ENABLED: '1' } });
    const counts = (['self_harm', 'medical_emergency', 'violence', 'other'] as const).map((group) => ({ group, country: 'US', month: '2026-12', n: 0 }));
    for (let i = 0; i < 6; i += 1) expect((await t.request(API_PATHS.metricsCrisis, jsonInit('POST', { v: 1, counts }))).status).toBe(200);
    for (let i = 0; i < 4; i += 1) expect((await t.request(API_PATHS.metricsOutcome, jsonInit('POST', {}))).status).toBe(200);
    expect((await t.request(API_PATHS.metricsCrisis, jsonInit('POST', { v: 1, counts }))).status).toBe(429);
    expect((await t.request(API_PATHS.metricsOutcome, jsonInit('POST', {}))).status).toBe(429);
  });

  it('/v1/report: 5 a day', async () => {
    const t = makeApp();
    const session = await openSession(t);
    const report = { v: 1, kind: 'adverse_event', text: 'The reply told me something unsafe.' };
    for (let i = 0; i < 5; i += 1) expect((await t.request(API_PATHS.report, jsonInit('POST', report, session.token))).status).toBe(200);
    expect((await t.request(API_PATHS.report, jsonInit('POST', report, session.token))).status).toBe(429);
    expect(t.store.reports()).toHaveLength(5);
  });

  it('never stores an address: keys hold a keyed hash that changes with the window', async () => {
    const clock = new FakeClock();
    const store = new MemoryStore({ now: clock.now });
    const env = testEnv();
    const limiter = createIpLimiter({ store, hmacKey: env.installHmacKey, now: clock.now });
    const rules = ipRules(env.limits.ip);
    await limiter.check('198.51.100.7', rules.challenge);
    await limiter.check('2001:db8:1:2:3:4:5:6', rules.session);
    const firstHour = store.keys();
    for (const key of firstHour) {
      expect(key).toMatch(/^ip:[a-z.]+:\d+:[A-Za-z0-9_-]{22}$/);
      expect(key).not.toContain('198.51');
      expect(key).not.toContain('2001');
    }
    clock.advance(HOUR);
    await limiter.check('198.51.100.7', rules.challenge);
    const hashes = store.keys().filter((key) => key.startsWith('ip:challenge.h:')).map((key) => key.split(':')[3]);
    expect(new Set([...hashes, ...firstHour.filter((key) => key.startsWith('ip:challenge.h:')).map((key) => key.split(':')[3])]).size).toBe(2);
    // A different HMAC key gives unrelated hashes.
    const other = new MemoryStore({ now: clock.now });
    await createIpLimiter({ store: other, hmacKey: env.tokenSigningKey, now: clock.now }).check('198.51.100.7', rules.challenge);
    expect(store.keys()).not.toContain(other.keys()[0]);
  });

  it('counts IPv6 per /64, treats IPv4-mapped addresses as IPv4, and gives unknown addresses one shared bucket', async () => {
    expect(normalizeIp('2001:DB8:0:1::5')).toBe('2001:db8:0:1::/64');
    expect(normalizeIp('2001:db8:0:1:ffff:ffff:ffff:ffff')).toBe('2001:db8:0:1::/64');
    expect(normalizeIp('[2001:db8::1]:443')).toBe('2001:db8:0:0::/64');
    expect(normalizeIp('fe80::1%eth0')).toBe('fe80:0:0:0::/64');
    expect(normalizeIp('::ffff:198.51.100.7')).toBe('198.51.100.7');
    expect(normalizeIp('198.51.100.7:51234')).toBe('198.51.100.7');
    expect(normalizeIp('198.51.100.999')).toBeNull();
    expect(normalizeIp('not an address')).toBeNull();
    expect(normalizeIp('1:2:3')).toBeNull();
    expect(normalizeIp('')).toBeNull();

    const t = makeApp({ env: { IP_CHALLENGE_PER_HOUR: '2' } });
    expect((await t.request(API_PATHS.challenge, undefined, '2001:db8:0:1::5')).status).toBe(200);
    expect((await t.request(API_PATHS.challenge, undefined, '2001:db8:0:1::6')).status).toBe(200);
    expect((await t.request(API_PATHS.challenge, undefined, '2001:db8:0:1::7')).status).toBe(429);
    expect((await t.request(API_PATHS.challenge, undefined, '2001:db8:0:2::7')).status).toBe(200);
    // No address from the runtime: everyone shares one bucket rather than being unlimited.
    expect((await t.request(API_PATHS.challenge, undefined, null)).status).toBe(200);
    expect((await t.request(API_PATHS.challenge, undefined, null)).status).toBe(200);
    expect((await t.request(API_PATHS.challenge, undefined, null)).status).toBe(429);
  });

  it('X-Forwarded-For is used only for the configured number of trusted proxies', async () => {
    const info = { remoteAddress: '10.0.0.1', forwardedFor: '203.0.113.99, 198.51.100.7, 10.0.0.9' };
    expect(clientAddress(info, 0)).toBe('10.0.0.1');
    expect(clientAddress(info, 1)).toBe('10.0.0.9');
    expect(clientAddress(info, 2)).toBe('198.51.100.7');
    expect(clientAddress(info, 5)).toBe('10.0.0.1');
    expect(clientAddress({ remoteAddress: '10.0.0.1', forwardedFor: 'garbage' }, 1)).toBe('10.0.0.1');
    expect(clientAddress({ remoteAddress: null, forwardedFor: null }, 1)).toBeNull();

    // TRUSTED_PROXY_HOPS=0: a client cannot dodge its limit by sending the header.
    const direct = makeApp({ env: { IP_CHALLENGE_PER_HOUR: '1' } });
    const spoof = (app: ReturnType<typeof makeApp>, forwarded: string) => app.request(API_PATHS.challenge, { headers: { 'x-forwarded-for': forwarded } }, '10.0.0.1');
    expect((await spoof(direct, '1.1.1.1')).status).toBe(200);
    expect((await spoof(direct, '2.2.2.2')).status).toBe(429);

    // TRUSTED_PROXY_HOPS=1: the entry the proxy appended is the client; anything left of it is ignored.
    const proxied = makeApp({ env: { IP_CHALLENGE_PER_HOUR: '1', TRUSTED_PROXY_HOPS: '1' } });
    expect((await spoof(proxied, '9.9.9.9, 198.51.100.7')).status).toBe(200);
    expect((await spoof(proxied, '8.8.8.8, 198.51.100.7')).status).toBe(429);
    expect((await spoof(proxied, '9.9.9.9, 198.51.100.8')).status).toBe(200);
  });
});
