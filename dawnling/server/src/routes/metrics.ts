// `POST /v1/metrics/crisis` and `POST /v1/metrics/outcome` (spec 9.6, 12.7 "Crisis-referral counts").
//
// Crisis counts are content-free: no token, no install id, a per-IP limit (9.9: 10 a day across
// /v1/metrics/*), bounded integers (0-50 per group). Every install sends them weekly with all four groups
// present and zeros when there is nothing to report, so the request looks the same whether or not a card
// was ever shown. The server keeps that property on its side: every entry is written as an aggregate
// bump, a zero included, so the work done and the files touched do not depend on the counts; and only
// totals are kept, never a per-request record.
//
// Which month a count is filed under is the protocol's rule, shared with the device
// (`isCrisisMonthInWindow`, `CRISIS_MONTH_OTHER`): a month inside the window (12 back, 1 ahead of the
// server's UTC month) keeps its own total, anything else is pooled, so a client cannot mint totals.
//
// The outcome route answers 403 `outcome_disabled` unless OUTCOME_PING_ENABLED is set (gate G9). The
// protocol defines no outcome payload in v1 (`OutcomeMetricsRequestSchema` is the strict empty object), so
// even when enabled it accepts only `{}` and stores nothing.
import { Hono } from 'hono';

import type { AppEnv } from '../config/context.ts';
import { apiError, enforceIpLimit, readJsonBody } from '../config/http.ts';
import type { ClientIpResolver } from '../config/http.ts';
import { API_PATHS } from '../generated/protocol/common.ts';
import type { AckResponse } from '../generated/protocol/common.ts';
import { CRISIS_MONTH_OTHER, CrisisMetricsRequestSchema, isCrisisMonthInWindow, OutcomeMetricsRequestSchema } from '../generated/protocol/metrics.ts';
import type { CrisisCount } from '../generated/protocol/metrics.ts';
import { ipRules } from '../limits/ipLimits.ts';

const ACK: AckResponse = { ok: true };

/**
 * The aggregate a count is added to: `crisis:{month}:{country}:{group}`. A month outside the protocol's
 * window around the server's UTC month is filed under `CRISIS_MONTH_OTHER` of the same country and group.
 */
export function crisisAggregateName(count: Pick<CrisisCount, 'group' | 'country' | 'month'>, nowMs: number): string {
  const month = isCrisisMonthInWindow(count.month, new Date(nowMs).toISOString()) ? count.month : CRISIS_MONTH_OTHER;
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
    const body = await readJsonBody(c, OutcomeMetricsRequestSchema);
    if (!body.ok) return apiError(c, 'bad_request');
    return c.json(ACK);
  });

  return route;
}
