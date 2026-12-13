// Store keys and day arithmetic for the limits. A "day" is a UTC day: the server knows no time zone for
// an install (the wire carries none), so every daily cap resets at 00:00 UTC.
//
// Per-install state is numbers only (12.7), under keys that hold the install hash and the day, and it
// expires a little after the day ends. The token bucket is not here at all: its state carries the time of
// the last request, so it stays in the memory of the process (tokenBucket.ts, `BucketTable`).
//
// One more family of keys holds no install hash: the tombstone of an erased, attested install
// (`e:{day}:{keyHash}:{counter}`). `DELETE /v1/device` moves the day's numbers there so that erasing and
// opening a new session cannot mint a second daily allowance (9.9 "Install rotation", decision D24); it
// expires with the day like the counters it came from.
import type { Moment } from '../generated/protocol/companion.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

/** 'YYYY-MM-DD' (UTC). */
export function utcDay(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function secondsUntilUtcMidnight(nowMs: number): number {
  const next = (Math.floor(nowMs / DAY_MS) + 1) * DAY_MS;
  return Math.max(1, Math.ceil((next - nowMs) / 1000));
}

/** Lifetime of a daily counter created now: the rest of the day plus an hour. */
export function dailyTtlSec(nowMs: number): number {
  return secondsUntilUtcMidnight(nowMs) + 3600;
}

/** US dollars are counted in whole millionths, so counters stay integers. */
export const MICROS_PER_USD = 1_000_000;

export function usdToMicros(usd: number): number {
  if (!Number.isFinite(usd) || usd <= 0) return 0;
  return Math.ceil(usd * MICROS_PER_USD - 1e-6);
}

export function microsToUsd(micros: number): number {
  return micros / MICROS_PER_USD;
}

export const limitKeys = {
  /** Daily AI turns of one moment. */
  turns: (day: string, installHash: string, moment: Moment): string => `t:${day}:${installHash}:${moment}`,
  /** Ordinary spend of the day, in micro-dollars. */
  spend: (day: string, installHash: string): string => `s:${day}:${installHash}`,
  /** Crisis requests of the day. */
  crisisRequests: (day: string, installHash: string): string => `cr:${day}:${installHash}`,
  /** Crisis spend of the day, in micro-dollars. */
  crisisSpend: (day: string, installHash: string): string => `cs:${day}:${installHash}`,
  /** Everybody's spend of the day, in micro-dollars (the global breaker and the crisis reserve). */
  globalSpend: (day: string): string => `g:${day}`,
} as const;

const MOMENTS_FOR_KEYS: readonly Moment[] = ['chat', 'arrival_note', 'weekly_postcard'];

/** The daily counter keys of an install for one day. `erasedKeyKeys` lists the same counters in the same order. */
export function dailyInstallKeys(day: string, installHash: string): string[] {
  return [
    ...MOMENTS_FOR_KEYS.map((moment) => limitKeys.turns(day, installHash, moment)),
    limitKeys.spend(day, installHash),
    limitKeys.crisisRequests(day, installHash),
    limitKeys.crisisSpend(day, installHash),
  ];
}

/** Names of the daily counters, in the order of `dailyInstallKeys`. */
const DAILY_COUNTER_NAMES: readonly string[] = [...MOMENTS_FOR_KEYS, 'spend', 'crisis_requests', 'crisis_spend'];

/**
 * The tombstone of an erased install for one day: the same counters as `dailyInstallKeys`, in the same
 * order, under the hashed attested key instead of an install hash.
 */
export function erasedKeyKeys(day: string, keyHash: string): string[] {
  return DAILY_COUNTER_NAMES.map((name) => `e:${day}:${keyHash}:${name}`);
}

/** Every key the limits may hold for an install around `nowMs` (yesterday, today and tomorrow). */
export function allInstallKeys(installHash: string, nowMs: number): string[] {
  return [utcDay(nowMs - DAY_MS), utcDay(nowMs), utcDay(nowMs + DAY_MS)].flatMap((day) => dailyInstallKeys(day, installHash));
}

/** Every tombstone key that may exist for an attested key around `nowMs`. */
export function allErasedKeyKeys(keyHash: string, nowMs: number): string[] {
  return [utcDay(nowMs - DAY_MS), utcDay(nowMs), utcDay(nowMs + DAY_MS)].flatMap((day) => erasedKeyKeys(day, keyHash));
}
