// HTTP plumbing shared by the routes: the error body of every route, strict JSON body parsing, the
// per-IP limit and the client address.
import type { Context } from 'hono';
import type { z } from 'zod';

import { API_ERROR_HTTP_STATUS } from '../generated/protocol/companion.ts';
import type { ApiErrorBody, ApiErrorCode } from '../generated/protocol/companion.ts';
import { clientAddress } from '../limits/ipLimits.ts';
import type { IpRule } from '../limits/ipLimits.ts';
import type { AppEnv } from './context.ts';

/**
 * The error answer of every route: `{ error: { code, retryAfterSec? } }` with the status the protocol
 * fixes for the code (`API_ERROR_HTTP_STATUS`). There is no way to send a code under another status.
 */
export function apiError(c: Context<AppEnv>, code: ApiErrorCode, options: { retryAfterSec?: number } = {}): Response {
  const body: ApiErrorBody = { error: options.retryAfterSec === undefined ? { code } : { code, retryAfterSec: options.retryAfterSec } };
  if (options.retryAfterSec !== undefined) c.header('Retry-After', String(options.retryAfterSec));
  if (code === 'unauthenticated') c.header('WWW-Authenticate', 'Bearer');
  return c.json(body, API_ERROR_HTTP_STATUS[code]);
}

export type ParsedBody<T> = { ok: true; data: T } | { ok: false };

/**
 * Reads a JSON body and validates it with a generated protocol schema. Request schemas are strict
 * objects, so an unknown or removed field fails here (9.8 step 1). Anything that is not JSON, not
 * `application/json` or not valid is the same `bad_request`; nothing of the body is echoed. A body over
 * BODY_LIMIT_BYTES never gets here: the app answers it with 413 `payload_too_large` first (app.ts).
 */
export async function readJsonBody<S extends z.ZodType>(c: Context<AppEnv>, schema: S): Promise<ParsedBody<z.output<S>>> {
  const contentType = c.req.header('content-type') ?? '';
  if (!/^application\/json\s*(;|$)/i.test(contentType)) return { ok: false };
  let value: unknown;
  try {
    value = JSON.parse(await c.req.text()) as unknown;
  } catch {
    return { ok: false };
  }
  const parsed = schema.safeParse(value);
  return parsed.success ? { ok: true, data: parsed.data } : { ok: false };
}

function socketAddress(bindings: unknown): string | null {
  // @hono/node-server passes `{ incoming, outgoing }`; read it structurally so this file imports no adapter.
  if (bindings === null || typeof bindings !== 'object' || !('incoming' in bindings)) return null;
  const incoming = bindings.incoming;
  if (incoming === null || typeof incoming !== 'object' || !('socket' in incoming)) return null;
  const socket = incoming.socket;
  if (socket === null || typeof socket !== 'object' || !('remoteAddress' in socket)) return null;
  return typeof socket.remoteAddress === 'string' ? socket.remoteAddress : null;
}

export type ClientIpResolver = (c: Context<AppEnv>) => string | null;

/** The default resolver: the socket address, or the trusted X-Forwarded-For entry (`TRUSTED_PROXY_HOPS`). */
export const defaultClientIp: ClientIpResolver = (c) =>
  clientAddress(
    { remoteAddress: socketAddress(c.env), forwardedFor: c.req.header('x-forwarded-for') ?? null },
    c.get('core').env.trustedProxyHops
  );

/**
 * Applies per-IP rules. Returns the 429 to send, or null to carry on. The address itself goes no further
 * than the limiter, which hashes it.
 */
export async function enforceIpLimit(c: Context<AppEnv>, rules: readonly IpRule[], resolve: ClientIpResolver): Promise<Response | null> {
  const decision = await c.get('core').ipLimiter.check(resolve(c), rules);
  return decision.allowed ? null : apiError(c, 'rate_limited', { retryAfterSec: decision.retryAfterSec });
}
