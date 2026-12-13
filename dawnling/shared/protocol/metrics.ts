// Wire protocol, part 6 of 7: `POST /v1/metrics/crisis` (spec 7.2 outbox, 12.7 crisis-referral counts).
// Content-free, no token, no install id. Sent by EVERY install with a backend, once every 7 days at a time
// fixed at install, with all four groups present and zero counts when there is nothing to report, so the
// request looks the same whether or not a card was ever shown.
import { z } from 'zod';

import { CountryCodeSchema, PROTOCOL_VERSION, YearMonthStringSchema } from './common.ts';

export const CRISIS_COUNT_GROUPS = ['self_harm', 'medical_emergency', 'violence', 'other'] as const;
export const CrisisCountGroupSchema = z.enum(CRISIS_COUNT_GROUPS);
export type CrisisCountGroup = z.infer<typeof CrisisCountGroupSchema>;

/** Bounded integers, 0-50 per group (12.7). The device clamps before sending. */
export const CRISIS_COUNT_MAX = 50;
/** Days between sends (12.7). */
export const CRISIS_METRICS_CADENCE_DAYS = 7;
/** A send normally carries exactly four entries; more appear only when the week spans two months or countries. */
export const CRISIS_METRICS_MAX_ENTRIES = 16;

/** The one shape used in the device outbox and on the wire. */
export const CrisisCountSchema = z.strictObject({
  group: CrisisCountGroupSchema,
  country: CountryCodeSchema,
  month: YearMonthStringSchema,
  n: z.number().int().min(0).max(CRISIS_COUNT_MAX),
});
export type CrisisCount = z.infer<typeof CrisisCountSchema>;

export const CrisisMetricsRequestSchema = z
  .strictObject({
    v: z.literal(PROTOCOL_VERSION),
    counts: z.array(CrisisCountSchema).min(CRISIS_COUNT_GROUPS.length).max(CRISIS_METRICS_MAX_ENTRIES),
  })
  .refine((body) => CRISIS_COUNT_GROUPS.every((group) => body.counts.some((count) => count.group === group)), {
    message: 'every group must be present, with n = 0 when there is nothing to report',
    path: ['counts'],
  });
export type CrisisMetricsRequest = z.infer<typeof CrisisMetricsRequestSchema>;

/**
 * `CrisisCount.month` is any well-formed 'YYYY-MM': a schema cannot know the date. Both sides use this window
 * instead. The device sends a count only for a month inside it; the server adds a count outside it to the
 * month 'other' of the same country and group rather than creating a new total (12.7: content-free, bounded).
 */
export const CRISIS_MONTH_WINDOW = { monthsBack: 12, monthsAhead: 1 } as const;
/** The month a server total is kept under for a count outside CRISIS_MONTH_WINDOW. Never sent by a device. */
export const CRISIS_MONTH_OTHER = 'other';

/** Is `month` ('YYYY-MM') inside CRISIS_MONTH_WINDOW around the UTC month of `now` (an ISO instant)? */
export function isCrisisMonthInWindow(month: string, now: string): boolean {
  const index = (yearMonth: string): number => Number(yearMonth.slice(0, 4)) * 12 + Number(yearMonth.slice(5, 7)) - 1;
  const distance = index(month) - index(now.slice(0, 7));
  return Number.isFinite(distance) && distance >= -CRISIS_MONTH_WINDOW.monthsBack && distance <= CRISIS_MONTH_WINDOW.monthsAhead;
}

/**
 * `POST /v1/metrics/outcome`. The route answers 403 `outcome_disabled` (ApiErrorBody) unless
 * RemoteConfig.outcomePingEnabled, which stays false until gate G9. Version 1 defines NO outcome payload: what
 * may be sent is decided by the ethics review, not here. Until then the only valid body is the empty object,
 * the enabled route stores nothing, and the device never calls it.
 */
export const OutcomeMetricsRequestSchema = z.strictObject({});
export type OutcomeMetricsRequest = z.infer<typeof OutcomeMetricsRequestSchema>;
