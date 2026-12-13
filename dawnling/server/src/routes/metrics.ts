// `POST /v1/metrics/crisis` and `POST /v1/metrics/outcome` (spec 9.6, 12.7 "Crisis-referral counts").
//
// Crisis counts are content-free: no token, no install id, a per-IP limit (9.9: 10 a day across
// /v1/metrics/*), bounded integers (0-50 per group). Every install sends them weekly with all four groups
// present and zeros when there is nothing to report, so the request looks the same whether or not a card
// was ever shown. The server keeps that property on its side: every entry is written as an aggregate
// bump, a zero included, so the work done and the files touched do not depend on the counts; and only
// totals are kept, never a per-request record.
//
// The outcome route answers 403 `outcome_disabled` unless OUTCOME_PING_ENABLED is set (gate G9). The
// protocol defines no outcome payload in v1, so even when enabled it accepts only an empty object and
// stores nothing.
import { Hono } from 'hono';
import { z } from 'zod';

import type { AppEnv } from '../config/context.ts';
import { apiError, enforceIpLimit, readJsonBody } from '../config/http.ts';
import type { ClientIpResolver } from '../config/http.ts';
import { API_PATHS } from '../generated/protocol/common.ts';
import type { AckResponse } from '../generated/protocol/common.ts';
import { CrisisMetricsRequestSchema } from '../generated/protocol/metrics.ts';
import type { CrisisCount } from '../generated/protocol/metrics.ts';
import { ipRules } from '../limits/ipLimits.ts';

const ACK: AckResponse = { ok: true };
const OutcomeRequestSchema = z.strictObject({});

/** How far back a count's month may lie before it is filed under `other`, and how far ahead (clock skew). */
const MONTHS_BACK = 12;
const MONTHS_AHEAD = 1;

function monthIndex(month: string): number {
  return Number(month.slice(0, 4)) * 12 + (Number(month.slice(5, 7)) - 1);
}

/**
 * The aggregate a count is added to: `crisis:{month}:{country}:{group}`. A month outside the plausible
 * window is filed under `other`, so a client cannot create an unbounded number of totals.
 */
export function crisisAggregateName(count: Pick<CrisisCount, 'group' | 'country' | 'month'>, nowMs: number): string {
  const current = monthIndex(new Date(nowMs).toISOString().slice(0, 7));
  const index = monthIndex(count.month);
  const month = index >= current - MONTHS_BACK && index <= current + MONTHS_AHEAD ? count.month : 'other';
  return `crisis:${month}:${count.country}:${count.group}`;
}

export function metricsRoute(deps: { clientIp: ClientIpResolver }): Hono<AppEnv> {
  const route = new Hono<AppEnv>();

  route.post(API_PATHS.metricsCrisis, async (c) => {
    const { env, store, now } = c.get('core');
    const limited = await enforceIpLimit(c, ipRules(env.limits.ip).metrics, deps.clientIp);
    if (limited !== null) return limited;
    const body = await readJsonBody(c, CrisisMetricsRequestSchema);
    if (!body.ok) return apiError(c, 'bad_request');
    const at = now();
    for (const count of body.data.counts) {
      // Zero counts are written too: see the header.
      await store.bumpAggregate(crisisAggregateName(count, at), count.n);
    }
    return c.json(ACK);
  });

  route.post(API_PATHS.metricsOutcome, async (c) => {
    const { env } = c.get('core');
    if (!env.outcomePingEnabled) return apiError(c, 'outcome_disabled');
    const limited = await enforceIpLimit(c, ipRules(env.limits.ip).metrics, deps.clientIp);
    if (limited !== null) return limited;
    const body = await readJsonBody(c, OutcomeRequestSchema);
    if (!body.ok) return apiError(c, 'bad_request');
    return c.json(ACK);
  });

  return route;
}
