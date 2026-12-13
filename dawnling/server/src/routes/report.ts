// `POST /v1/report` (spec 9.6, 10.9, 12.7 "Reports"): a user-initiated report of one AI line, an adverse
// event, or diagnostics -> `{ reportId }`. Token required; per-IP limit (9.9: 5 a day).
//
// A report is stored with a random id and NO install hash, and only the day of receipt. The token is
// used for two things and then let go: to admit the request, and to check an AI line's signature (a turn
// is signed for one install). The per-install log line of this route carries no install hash either, so
// the log cannot tie a report to an install.
//
// A reported line whose signature does not verify, or that has none (a saved postcard), is stored as
// unverified. It is never rejected for that: a safety report is not thrown away.
import { Hono } from 'hono';

import { requireSession, sessionOf } from '../auth/middleware.ts';
import { randomId } from '../auth/encoding.ts';
import { verifyTurn } from '../auth/turnSignature.ts';
import type { AppEnv } from '../config/context.ts';
import { apiError, enforceIpLimit, readJsonBody } from '../config/http.ts';
import type { ClientIpResolver } from '../config/http.ts';
import { API_PATHS } from '../generated/protocol/common.ts';
import { ReportRequestSchema } from '../generated/protocol/report.ts';
import type { ReportRequest, ReportResponse } from '../generated/protocol/report.ts';
import { ipRules } from '../limits/ipLimits.ts';
import { utcDay } from '../limits/keys.ts';
import type { JsonValue } from '../store/types.ts';

/** What is kept of a report: its content, without the protocol version and without the signature. */
function storedBody(report: ReportRequest): JsonValue {
  switch (report.kind) {
    case 'ai_line':
      return {
        surface: report.surface,
        reason: report.reason,
        replyId: report.replyId,
        origin: report.origin,
        line: report.line,
        lineId: report.lineId,
        cardIds: [...report.cardIds],
        userText: report.userText,
      };
    case 'adverse_event':
      return { text: report.text };
    case 'diagnostics':
      return { records: report.records.map((record) => ({ name: record.name, frames: [...record.frames], appVersion: record.appVersion, route: record.route })) };
  }
}

export function reportRoute(deps: { clientIp: ClientIpResolver }): Hono<AppEnv> {
  const route = new Hono<AppEnv>();
  route.post(API_PATHS.report, requireSession, async (c) => {
    const { env, store, now } = c.get('core');
    const session = sessionOf(c);
    // From here on the request is logged without the install hash (see the header).
    c.set('logInstallHash', null);

    const limited = await enforceIpLimit(c, ipRules(env.limits.ip).report, deps.clientIp);
    if (limited !== null) return limited;
    const body = await readJsonBody(c, ReportRequestSchema);
    if (!body.ok) return apiError(c, 'bad_request');
    const report = body.data;

    let verified: boolean | null = null;
    if (report.kind === 'ai_line') {
      verified =
        report.sig !== null &&
        (await verifyTurn(
          env.turnSigningKey,
          { installHash: session.installHash, replyId: report.replyId, line: report.line, origin: report.origin, cardIds: report.cardIds },
          report.sig
        ));
    }

    const reportId = randomId(16);
    await store.appendReport({ reportId, day: utcDay(now()), kind: report.kind, verified, body: storedBody(report) });
    // Counts for "reports per 1,000 AI replies" (13.7): totals only.
    await store.bumpAggregate(`reports:${report.kind}`);
    if (report.kind === 'ai_line') await store.bumpAggregate(`reports:ai_line:${report.surface}:${report.reason}`);

    const response: ReportResponse = { reportId };
    return c.json(response);
  });
  return route;
}
