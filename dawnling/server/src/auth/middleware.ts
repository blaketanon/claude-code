// `requireSession`: the middleware every model-backed route sits behind (spec 12.7 Auth), and the token
// routes `/v1/report` and `DELETE /v1/device` as well.
//
// It needs `Authorization: Bearer <token>`, verifies the token (auth/token.ts), requires the attestation
// claim to be acceptable for the environment, and requires the token to be the live, unrevoked token of
// its install (auth/sessions.ts). Any failure is 401 `unauthenticated` with no detail.
import type { Context, MiddlewareHandler } from 'hono';

import type { AppEnv } from '../config/context.ts';
import { apiError } from '../config/http.ts';
import type { VerifiedSession } from './token.ts';

const BEARER_PATTERN = /^Bearer ([A-Za-z0-9._~+/=-]+)$/;

export function bearerToken(authorization: string | undefined): string | null {
  if (authorization === undefined) return null;
  return BEARER_PATTERN.exec(authorization)?.[1] ?? null;
}

export const requireSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = bearerToken(c.req.header('authorization'));
  const session = token === null ? null : await c.get('core').sessions.authenticate(token);
  if (session === null) return apiError(c, 'unauthenticated');
  c.set('session', session);
  c.set('logInstallHash', session.installHash);
  await next();
};

/** The verified session of a request behind `requireSession`. */
export function sessionOf(c: Context<AppEnv>): VerifiedSession {
  return c.get('session');
}
