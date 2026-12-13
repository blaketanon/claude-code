// `POST /v1/session` (spec 9.6, 12.7 Auth): `{ installId, platform, challengeId, attestation }` ->
// `{ token, expiresAt }`. No token; per-IP limits (9.9: 10 an hour and 30 a day). A challenge that is
// unknown, expired or already used, an attestation that fails, and an install revoked by rotation all get
// the same 401.
import { Hono } from 'hono';

import type { AppEnv } from '../config/context.ts';
import { apiError, enforceIpLimit, readJsonBody } from '../config/http.ts';
import type { ClientIpResolver } from '../config/http.ts';
import { API_PATHS } from '../generated/protocol/common.ts';
import { SessionRequestSchema } from '../generated/protocol/session.ts';
import type { SessionResponse } from '../generated/protocol/session.ts';
import { ipRules } from '../limits/ipLimits.ts';

export function sessionRoute(deps: { clientIp: ClientIpResolver }): Hono<AppEnv> {
  const route = new Hono<AppEnv>();
  route.post(API_PATHS.session, async (c) => {
    const { env, sessions } = c.get('core');
    const limited = await enforceIpLimit(c, ipRules(env.limits.ip).session, deps.clientIp);
    if (limited !== null) return limited;
    const body = await readJsonBody(c, SessionRequestSchema);
    if (!body.ok) return apiError(c, 'bad_request');
    const opened = await sessions.open(body.data);
    if (!opened.ok) return apiError(c, 'unauthenticated');
    c.set('logInstallHash', opened.session.installHash);
    const response: SessionResponse = { token: opened.token, expiresAt: opened.expiresAt };
    return c.json(response);
  });
  return route;
}
