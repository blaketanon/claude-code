// `GET /v1/challenge` (spec 9.6): `{ challengeId, nonce, expiresAt }`. No token; per-IP limit (9.9: 20 an
// hour). The device calls it only after AI consent has been granted.
import { Hono } from 'hono';

import { issueChallenge } from '../auth/challenge.ts';
import type { AppEnv } from '../config/context.ts';
import { enforceIpLimit } from '../config/http.ts';
import type { ClientIpResolver } from '../config/http.ts';
import { API_PATHS } from '../generated/protocol/common.ts';
import type { ChallengeResponse } from '../generated/protocol/session.ts';
import { ipRules } from '../limits/ipLimits.ts';

export function challengeRoute(deps: { clientIp: ClientIpResolver }): Hono<AppEnv> {
  const route = new Hono<AppEnv>();
  route.get(API_PATHS.challenge, async (c) => {
    const { env, now } = c.get('core');
    const limited = await enforceIpLimit(c, ipRules(env.limits.ip).challenge, deps.clientIp);
    if (limited !== null) return limited;
    const body: ChallengeResponse = await issueChallenge({ key: env.tokenSigningKey, now }, env.challengeTtlSec);
    return c.json(body);
  });
  return route;
}
