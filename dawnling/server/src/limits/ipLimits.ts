// Per-IP limits (spec 9.9): /v1/challenge 20 an hour; /v1/session 10 an hour and 30 a day; /v1/report 5 a
// day; /v1/metrics/* 10 a day. Fixed windows counted with `Store.incr`.
//
// No IP address is ever stored or logged (12.7). The counter key holds a keyed hash of the address AND
// the window, so the same address gets an unrelated key in the next window and the keys cannot be
// reversed without INSTALL_HMAC_KEY. IPv6 addresses are counted per /64.
import type { LimitsConfig } from '../env.ts';
import { bytesToBase64Url, hmacSha256 } from '../auth/encoding.ts';
import type { Store } from '../store/types.ts';

export interface IpRule {
  /** Short name of the limited thing; part of the key. */
  scope: string;
  limit: number;
  windowSec: number;
}

export type IpDecision = { allowed: true } | { allowed: false; retryAfterSec: number };

export interface IpLimiter {
  /**
   * Counts one request against every rule and refuses when any is exceeded. `ip` null (the runtime gave no
   * address) shares one bucket: a deployment that hides addresses is limited as a single client rather
   * than not at all.
   */
  check(ip: string | null, rules: readonly IpRule[]): Promise<IpDecision>;
}

const HOUR_SEC = 60 * 60;
const DAY_SEC = 24 * HOUR_SEC;

/** The rule sets of 9.9, from the configured numbers. `/v1/metrics/*` shares one counter. */
export function ipRules(config: LimitsConfig['ip']): Record<'challenge' | 'session' | 'report' | 'metrics', readonly IpRule[]> {
  return {
    challenge: [{ scope: 'challenge.h', limit: config.challengePerHour, windowSec: HOUR_SEC }],
    session: [
      { scope: 'session.h', limit: config.sessionPerHour, windowSec: HOUR_SEC },
      { scope: 'session.d', limit: config.sessionPerDay, windowSec: DAY_SEC },
    ],
    report: [{ scope: 'report.d', limit: config.reportPerDay, windowSec: DAY_SEC }],
    metrics: [{ scope: 'metrics.d', limit: config.metricsPerDay, windowSec: DAY_SEC }],
  };
}

function expandIpv6(address: string): string[] | null {
  const halves = address.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] === undefined || halves[0] === '' ? [] : halves[0].split(':');
  const tail = halves[1] === undefined || halves[1] === '' ? [] : halves[1].split(':');
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...head, ...new Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...tail];
  if (groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) return null;
  return groups.map((group) => group.replace(/^0+(?=.)/, ''));
}

/**
 * The form of an address that limits are counted on: IPv4 as written, IPv4-mapped IPv6 as IPv4, other
 * IPv6 as its /64 prefix. null when the text is not an address.
 */
export function normalizeIp(raw: string): string | null {
  let text = raw.trim().toLowerCase();
  if (text === '' || text.length > 64) return null;
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(text);
  if (bracketed?.[1] !== undefined) text = bracketed[1];
  const zone = text.indexOf('%');
  if (zone !== -1) text = text.slice(0, zone);
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(text);
  if (mapped?.[1] !== undefined) text = mapped[1];
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?::\d+)?$/.exec(text);
  if (v4 !== null) {
    const parts = v4.slice(1, 5).map(Number);
    return parts.every((part) => part <= 255) ? parts.join('.') : null;
  }
  if (!text.includes(':')) return null;
  const groups = expandIpv6(text);
  return groups === null ? null : `${groups.slice(0, 4).join(':')}::/64`;
}

export interface IpLimiterDeps {
  store: Store;
  /** Keys the address hash (INSTALL_HMAC_KEY). */
  hmacKey: Uint8Array;
  now?: () => number;
}

export function createIpLimiter(deps: IpLimiterDeps): IpLimiter {
  const now = deps.now ?? (() => Date.now());
  return {
    async check(ip, rules) {
      const at = now();
      const address = ip === null ? null : normalizeIp(ip);
      let retryAfterSec = 0;
      for (const rule of rules) {
        const windowMs = rule.windowSec * 1000;
        const window = Math.floor(at / windowMs);
        const windowEndsInSec = Math.max(1, Math.ceil(((window + 1) * windowMs - at) / 1000));
        const digest = await hmacSha256(deps.hmacKey, `dawnling/ip/v1|${rule.scope}|${window}|${address ?? 'unknown'}`);
        const key = `ip:${rule.scope}:${window}:${bytesToBase64Url(digest.subarray(0, 16))}`;
        const count = await deps.store.incr(key, 1, { ttlSec: windowEndsInSec + 60 });
        if (count > rule.limit) retryAfterSec = Math.max(retryAfterSec, windowEndsInSec);
      }
      return retryAfterSec > 0 ? { allowed: false, retryAfterSec } : { allowed: true };
    },
  };
}

/** What the server can see of the connection, independent of the runtime. */
export interface ConnectionInfo {
  /** The peer address of the socket, when the runtime exposes one. */
  remoteAddress: string | null;
  /** The X-Forwarded-For header, when present. */
  forwardedFor: string | null;
}

/**
 * The client address for per-IP limits. With `trustedProxyHops` = 0 it is the socket address. With N > 0
 * it is the N-th entry from the right of X-Forwarded-For (the one the outermost trusted proxy appended);
 * entries further left are client-supplied and are never trusted.
 */
export function clientAddress(info: ConnectionInfo, trustedProxyHops: number): string | null {
  if (trustedProxyHops > 0 && info.forwardedFor !== null) {
    const entries = info.forwardedFor
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry !== '');
    const entry = entries[entries.length - trustedProxyHops];
    if (entry !== undefined && normalizeIp(entry) !== null) return entry;
  }
  return info.remoteAddress !== null && normalizeIp(info.remoteAddress) !== null ? info.remoteAddress : null;
}
