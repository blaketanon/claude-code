// Per-install and global limits for the model-backed route (spec 9.9, decision D24).
//
// The companion route calls, in this order (9.8):
//   1. its own deterministic screen. A hit is answered at once and never reaches `admit`:
//      "before any limit is checked, because it costs nothing and must never be refused";
//   2. `admit({ installHash, moment, crisis })`;
//   3. on `outcome: 'model'`, the model calls, then `recordSpend(...)` with the cost of every call;
//      on `outcome: 'template'`, HTTP 200 with the generic safe line and `fallbackReason: 'breaker'`;
//      on `outcome: 'reject'`, HTTP 429 with the code and `retryAfterSec`.
//
// What `admit` applies:
//   - the token bucket: ONE bucket per install that holds a minute of allowance. A crisis request takes
//     1/12 of it and an ordinary request 1/6, so an install gets 6 requests a minute, 12 when they are
//     crisis requests, and never more than 12 of any mix. A burst beyond it is `rate_limited` for crisis
//     requests too; the device answers that turn itself. The bucket lives in memory only (tokenBucket.ts);
//   - the install's total for the day, ordinary and crisis together: 200 requests and $3.00
//     (`CRISIS_DAILY_REQUEST_CAP`, `CRISIS_DAILY_USD_CAP`). This is the bound D24 states for one attested
//     install, so it is applied to everything the install was answered by the model, not to the crisis
//     requests alone. Past it a crisis request gets a template and an ordinary request `budget_exhausted`.
//     (Should the crisis ceilings be configured below the ordinary allowance, the total is the ordinary
//     allowance and crisis requests are held to their own ceilings inside it);
//   - ordinary requests: the per-install spend cap ($0.75 a day), the global breaker, then the daily turn
//     cap of the moment (30 chat, 2 arrival notes, 1 weekly postcard). A request the breaker turns into a
//     template does not use up a turn;
//   - crisis requests: NEITHER the daily turn cap NOR the per-install spend cap; only the day's total
//     above and a global ceiling of cap + crisis reserve. Past any of them the answer is a template, never
//     an error. Crisis requests and crisis spend have their own counters, so a crisis conversation does
//     not use up the 30 turns or the $0.75 of the ordinary allowance.
//
// `crisis` is decided by the caller from the request (`isCrisisRequest`): the client declares it, and the
// bounded cost of trusting that is accepted (D24).
//
// Erasing does not mint allowance. `DELETE /v1/device` deletes everything keyed to the install hash; for
// an attested install the day's numbers first move to a tombstone under the hashed attested key
// (`retireInstall`), and the next session that key opens today starts from them (`resumeInstall`).
import type { LimitsConfig } from '../env.ts';
import type { Moment } from '../generated/protocol/companion.ts';
import { readCounter } from '../store/types.ts';
import type { Store } from '../store/types.ts';
import {
  allErasedKeyKeys,
  allInstallKeys,
  dailyInstallKeys,
  dailyTtlSec,
  erasedKeyKeys,
  limitKeys,
  microsToUsd,
  secondsUntilUtcMidnight,
  usdToMicros,
  utcDay,
} from './keys.ts';
import { KeyedMutex } from './mutex.ts';
import { BucketTable, perMinuteBucket } from './tokenBucket.ts';

export interface AdmitInput {
  /** The token's `sub`. */
  installHash: string;
  moment: Moment;
  /** 9.9 "Crisis exemption". Ignored (treated as false) unless `moment` is 'chat'. */
  crisis: boolean;
}

export type Admission =
  /** Run the pipeline. `turnsLeftToday` is null while the crisis exemption applies. */
  | { outcome: 'model'; crisis: boolean; turnsLeftToday: number | null }
  /** The breaker is open for this request, or a crisis bound is passed: HTTP 200, generic safe line, `fallbackReason: 'breaker'`. No model call. */
  | { outcome: 'template'; reason: 'breaker'; crisis: boolean; turnsLeftToday: number | null }
  /** HTTP 429. Never returned for a crisis request except `rate_limited`. */
  | { outcome: 'reject'; code: 'rate_limited' | 'budget_exhausted'; retryAfterSec: number };

export interface SpendInput {
  installHash: string;
  /** The same value that was passed to `admit` for this request. */
  crisis: boolean;
  /** Cost of every model call of the request, in US dollars. */
  usd: number;
}

export interface InstallUsage {
  day: string;
  turns: Record<Moment, number>;
  spendUsd: number;
  /** Crisis requests that were answered by the model. */
  crisisRequests: number;
  crisisSpendUsd: number;
}

export interface Limits {
  admit(input: AdmitInput): Promise<Admission>;
  /** Adds the cost of a request to the install's counter and to the global counter. */
  recordSpend(input: SpendInput): Promise<void>;
  /** Today's counters of an install (numbers only). */
  usage(installHash: string): Promise<InstallUsage>;
  /** Everybody's spend today, in US dollars. */
  globalSpendUsd(): Promise<number>;
  /** Drops every counter of the install and its bucket. Nothing is kept. */
  dropInstall(installHash: string): Promise<void>;
  /**
   * Install rotation (9.9): moves today's counters from one install to another, so a new install id on the
   * same attested key starts where the old one stopped instead of with a fresh allowance.
   */
  transferInstall(fromInstallHash: string, toInstallHash: string): Promise<void>;
  /**
   * `DELETE /v1/device` of an attested install: like `dropInstall`, except that today's numbers first move
   * to a tombstone under `keyHash` (the hashed attested key). The tombstone holds no install hash and
   * expires with the day.
   */
  retireInstall(installHash: string, keyHash: string): Promise<void>;
  /**
   * An attested key opens a session: if a tombstone of today exists for it, the install starts from those
   * numbers (never from less than it already has) and the tombstone is removed.
   */
  resumeInstall(keyHash: string, installHash: string): Promise<void>;
}

export interface LimitsDeps {
  store: Store;
  config: LimitsConfig;
  /** Milliseconds since the epoch. */
  now?: () => number;
}

interface DayCounters {
  turns: Record<Moment, number>;
  /** Micro-dollars. */
  spend: number;
  crisisRequests: number;
  /** Micro-dollars. */
  crisisSpend: number;
}

/** Everything the model answered for the install today, whatever the moment. */
function requestsOf(counters: DayCounters): number {
  return counters.turns.chat + counters.turns.arrival_note + counters.turns.weekly_postcard + counters.crisisRequests;
}

export function createLimits(deps: LimitsDeps): Limits {
  const { store, config } = deps;
  const now = deps.now ?? (() => Date.now());

  // One bucket per install. Its capacity is the larger of the two per-minute rates; a request costs the
  // share of it that its own rate allows (with the defaults: capacity 12, crisis 1, ordinary 2).
  const bucketCapacity = Math.max(config.ratePerMinute, config.crisisRatePerMinute);
  const buckets = new BucketTable(perMinuteBucket(bucketCapacity));
  const bucketCost = {
    ordinary: bucketCapacity / config.ratePerMinute,
    crisis: bucketCapacity / config.crisisRatePerMinute,
  } as const;

  // The counters of one install are read, checked and counted under a lock, so two requests arriving
  // together (an ordinary one and a crisis one, say) cannot both take the last place under a ceiling.
  const installLock = new KeyedMutex();

  const ordinaryTurns = config.dailyTurns.chat + config.dailyTurns.arrival_note + config.dailyTurns.weekly_postcard;
  const caps = {
    installSpend: usdToMicros(config.installDailyUsdCap),
    crisisRequests: config.crisisDailyRequestCap,
    crisisSpend: usdToMicros(config.crisisDailyUsdCap),
    global: usdToMicros(config.globalDailyUsdCap),
    globalWithReserve: usdToMicros(config.globalDailyUsdCap) + usdToMicros(config.globalCrisisReserveUsd),
    // The install's total for the day (D24): the crisis ceilings, applied to everything. Never below the
    // ordinary allowance itself, so a small crisis ceiling cannot refuse turns the free allowance promises.
    totalRequests: Math.max(config.crisisDailyRequestCap, ordinaryTurns),
    totalSpend: Math.max(usdToMicros(config.crisisDailyUsdCap), usdToMicros(config.installDailyUsdCap)),
  };

  async function readDay(day: string, installHash: string): Promise<DayCounters> {
    return {
      turns: {
        chat: await readCounter(store, limitKeys.turns(day, installHash, 'chat')),
        arrival_note: await readCounter(store, limitKeys.turns(day, installHash, 'arrival_note')),
        weekly_postcard: await readCounter(store, limitKeys.turns(day, installHash, 'weekly_postcard')),
      },
      spend: await readCounter(store, limitKeys.spend(day, installHash)),
      crisisRequests: await readCounter(store, limitKeys.crisisRequests(day, installHash)),
      crisisSpend: await readCounter(store, limitKeys.crisisSpend(day, installHash)),
    };
  }

  /** Chat turns the install can still be given today: its own cap, inside the day's total. */
  function chatTurnsLeft(counters: DayCounters): number {
    return Math.max(0, Math.min(config.dailyTurns.chat - counters.turns.chat, caps.totalRequests - requestsOf(counters)));
  }

  /**
   * Moves counters from `fromKeys` to the keys at the same positions of `toKeys`. A target that already
   * holds more keeps its own number: the result is never less than either side had, and never their sum.
   */
  async function carryOver(fromKeys: readonly string[], toKeys: readonly string[], at: number): Promise<void> {
    for (let i = 0; i < fromKeys.length; i += 1) {
      const fromKey = fromKeys[i];
      const toKey = toKeys[i];
      if (fromKey === undefined || toKey === undefined) continue;
      const carried = await readCounter(store, fromKey);
      if (carried <= 0) continue;
      const existing = await readCounter(store, toKey);
      if (carried > existing) await store.incr(toKey, carried - existing, { ttlSec: dailyTtlSec(at) });
    }
  }

  async function decide(installHash: string, moment: Moment, crisis: boolean, at: number): Promise<Admission> {
    const day = utcDay(at);
    const globalSpend = await readCounter(store, limitKeys.globalSpend(day));
    const counters = await readDay(day, installHash);
    const requestsSoFar = requestsOf(counters);
    const spentSoFar = counters.spend + counters.crisisSpend;
    const pastDayTotal = requestsSoFar >= caps.totalRequests || spentSoFar >= caps.totalSpend;

    if (crisis) {
      const pastCrisisCeiling = counters.crisisRequests >= caps.crisisRequests || counters.crisisSpend >= caps.crisisSpend;
      if (pastDayTotal || pastCrisisCeiling || globalSpend >= caps.globalWithReserve) {
        return { outcome: 'template', reason: 'breaker', crisis: true, turnsLeftToday: null };
      }
      // Counted only now, so requests that were answered by a template do not keep the counter growing.
      const crisisRequests = await store.incr(limitKeys.crisisRequests(day, installHash), 1, { ttlSec: dailyTtlSec(at) });
      if (crisisRequests > caps.crisisRequests || requestsSoFar - counters.crisisRequests + crisisRequests > caps.totalRequests) {
        // Another process counted the last one first (the lock covers this process only).
        return { outcome: 'template', reason: 'breaker', crisis: true, turnsLeftToday: null };
      }
      return { outcome: 'model', crisis: true, turnsLeftToday: null };
    }

    if (counters.spend >= caps.installSpend || pastDayTotal) {
      return { outcome: 'reject', code: 'budget_exhausted', retryAfterSec: secondsUntilUtcMidnight(at) };
    }
    if (globalSpend >= caps.global) {
      return { outcome: 'template', reason: 'breaker', crisis: false, turnsLeftToday: chatTurnsLeft(counters) };
    }
    const cap = config.dailyTurns[moment];
    // Read before counting, so attempts past the cap do not keep the counter growing.
    if (counters.turns[moment] >= cap) {
      return { outcome: 'reject', code: 'budget_exhausted', retryAfterSec: secondsUntilUtcMidnight(at) };
    }
    const used = await store.incr(limitKeys.turns(day, installHash, moment), 1, { ttlSec: dailyTtlSec(at) });
    if (used > cap) {
      // Another process took the last turn first.
      return { outcome: 'reject', code: 'budget_exhausted', retryAfterSec: secondsUntilUtcMidnight(at) };
    }
    const turnsLeftToday = chatTurnsLeft({ ...counters, turns: { ...counters.turns, [moment]: used } });
    return { outcome: 'model', crisis: false, turnsLeftToday };
  }

  return {
    async admit(input) {
      const at = now();
      const { installHash, moment } = input;
      const crisis = input.crisis && moment === 'chat';

      const bucket = buckets.take(installHash, at, crisis ? bucketCost.crisis : bucketCost.ordinary);
      if (!bucket.allowed) {
        return { outcome: 'reject', code: 'rate_limited', retryAfterSec: Math.max(1, Math.ceil(bucket.retryAfterMs / 1000)) };
      }
      return installLock.run(installHash, () => decide(installHash, moment, crisis, at));
    },

    async recordSpend(input) {
      const micros = usdToMicros(input.usd);
      if (micros === 0) return;
      const at = now();
      const day = utcDay(at);
      const ttlSec = dailyTtlSec(at);
      const installKey = input.crisis ? limitKeys.crisisSpend(day, input.installHash) : limitKeys.spend(day, input.installHash);
      await store.incr(installKey, micros, { ttlSec });
      await store.incr(limitKeys.globalSpend(day), micros, { ttlSec });
    },

    async usage(installHash) {
      const day = utcDay(now());
      const counters = await readDay(day, installHash);
      return {
        day,
        turns: counters.turns,
        spendUsd: microsToUsd(counters.spend),
        crisisRequests: counters.crisisRequests,
        crisisSpendUsd: microsToUsd(counters.crisisSpend),
      };
    },

    async globalSpendUsd() {
      return microsToUsd(await readCounter(store, limitKeys.globalSpend(utcDay(now()))));
    },

    async dropInstall(installHash) {
      buckets.drop(installHash);
      await store.del(allInstallKeys(installHash, now()));
    },

    async transferInstall(fromInstallHash, toInstallHash) {
      if (fromInstallHash === toInstallHash) return;
      const at = now();
      const day = utcDay(at);
      await carryOver(dailyInstallKeys(day, fromInstallHash), dailyInstallKeys(day, toInstallHash), at);
      buckets.move(fromInstallHash, toInstallHash);
      await store.del(allInstallKeys(fromInstallHash, at));
    },

    async retireInstall(installHash, keyHash) {
      const at = now();
      const day = utcDay(at);
      await carryOver(dailyInstallKeys(day, installHash), erasedKeyKeys(day, keyHash), at);
      buckets.drop(installHash);
      await store.del(allInstallKeys(installHash, at));
    },

    async resumeInstall(keyHash, installHash) {
      const at = now();
      const day = utcDay(at);
      await carryOver(erasedKeyKeys(day, keyHash), dailyInstallKeys(day, installHash), at);
      await store.del(allErasedKeyKeys(keyHash, at));
    },
  };
}
