// The proxy's app factory (spec 12.7 "Shape"): a stateless Hono app on Web-standard Request / Response.
//
// `createApp({ companionRoute, store, env })` mounts the core routes and mounts the route it is handed at
// the companion path. It imports nothing from claude/ or routes/companion.ts, and nothing Node-specific:
// the composition root (src/node.ts, owned by server-claude) builds the companion route, picks the Store
// and serves `app.fetch`.
//
// What every request gets, in this order:
//   1. the services of this app instance on the context (`c.get('core')`), a request id, and - after the
//      handler - `Cache-Control: no-store` and the per-install log line (12.7; log.ts);
//   2. CORS for the origins in ALLOWED_ORIGINS (none when the list is empty);
//   3. the 32 KB body limit (9.6): a larger body is 413 `payload_too_large`;
//   4. under the companion path only: `requireSession`. Every model-backed route requires a token, and it
//      is enforced here rather than left to the route that is passed in.
//
// A path or method the server does not serve is 404 `not_found`.
//
// The companion route is a `Hono<AppEnv>` with its routes relative to the mount path (`POST /reply`). See
// config/context.ts for what it reads from the context.
import { Hono } from 'hono';
import type { Env as HonoEnv, Schema } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';

import type { AttestationVerifiers } from './auth/attestation.ts';
import { randomId } from './auth/encoding.ts';
import { requireSession } from './auth/middleware.ts';
import { createSessions } from './auth/sessions.ts';
import type { AppEnv, CoreServices } from './config/context.ts';
import { apiError, defaultClientIp } from './config/http.ts';
import type { ClientIpResolver } from './config/http.ts';
import { defaultRegistrySource } from './config/registry.ts';
import type { RegistrySource } from './config/registry.ts';
import type { Env } from './env.ts';
import { API_PATHS, BODY_LIMIT_BYTES, CACHE_CONTROL, COMPANION_MOUNT_PATH } from './generated/protocol/common.ts';
import { createLimits } from './limits/installLimits.ts';
import { createIpLimiter } from './limits/ipLimits.ts';
import { createLogger } from './log.ts';
import type { Logger } from './log.ts';
import { challengeRoute } from './routes/challenge.ts';
import { configRoute } from './routes/config.ts';
import { deviceRoute } from './routes/device.ts';
import type { ProviderDelete } from './routes/device.ts';
import { healthRoute } from './routes/health.ts';
import { metricsRoute } from './routes/metrics.ts';
import { registryRoute } from './routes/registry.ts';
import { reportRoute } from './routes/report.ts';
import { sessionRoute } from './routes/session.ts';
import type { Store } from './store/types.ts';

export type { AppEnv, AppVariables, CoreServices } from './config/context.ts';
// Where the companion route is mounted ('/v1/companion') and the path it registers for the reply ('/reply').
// The protocol defines both; they are re-exported so the composition root and the companion route can keep
// taking them from the app factory they are used with.
export { COMPANION_MOUNT_PATH, COMPANION_REPLY_SUBPATH } from './generated/protocol/common.ts';

/** The type to build the companion route as: `const route: CompanionRoute = new Hono<AppEnv>()`. */
export type CompanionRoute = Hono<AppEnv>;

export interface AppDeps<E extends HonoEnv = AppEnv, S extends Schema = Schema, B extends string = string> {
  /** The model-backed route, with paths relative to `COMPANION_MOUNT_PATH`. A stub in server-core's tests. */
  companionRoute: Hono<E, S, B>;
  store: Store;
  env: Env;

  // ---- optional seams: tests and the composition root ----
  /** Milliseconds since the epoch. Default `Date.now`. */
  now?: () => number;
  /** Default: JSON lines on standard output. Pass the logger the companion route was built with, if any. */
  logger?: Logger;
  /** What `GET /v1/registry` serves. Default: the file named by `env.registryFile`. */
  registry?: RegistrySource;
  /** Real attestation verifiers (native track). Without one, only the development bypass opens a session. */
  attestationVerifiers?: AttestationVerifiers;
  /** The client address for per-IP limits. Default: the socket address or the trusted X-Forwarded-For entry. */
  clientIp?: ClientIpResolver;
  /** Provider-side deletion for `DELETE /v1/device` under `provider_delete`. */
  providerDelete?: ProviderDelete;
}

/** Builds the services every route shares. Exposed so a route can be exercised without the whole app. */
export function createCore(deps: Pick<AppDeps, 'store' | 'env' | 'now' | 'logger' | 'attestationVerifiers'>): CoreServices {
  const { store, env } = deps;
  const now = deps.now ?? (() => Date.now());
  const limits = createLimits({ store, config: env.limits, now });
  return {
    env,
    store,
    now,
    limits,
    ipLimiter: createIpLimiter({ store, hmacKey: env.installHmacKey, now }),
    sessions: createSessions({ env, store, limits, verifiers: deps.attestationVerifiers, now }),
    logger: deps.logger ?? createLogger({ now, models: [env.replyModel, env.classifierModel, env.auditModel] }),
  };
}

export function createApp<E extends HonoEnv, S extends Schema, B extends string>(deps: AppDeps<E, S, B>): Hono<AppEnv> {
  const core = createCore(deps);
  const { env, logger, now } = core;
  const clientIp = deps.clientIp ?? defaultClientIp;
  const registry = deps.registry ?? defaultRegistrySource(env);

  const app = new Hono<AppEnv>();

  // 1. Context, no-store, and the per-install log line.
  app.use('*', async (c, next) => {
    const startedAt = now();
    c.set('core', core);
    c.set('requestId', randomId(12));
    c.set('logInstallHash', null);
    c.set('templated', false);
    await next();
    c.header('Cache-Control', CACHE_CONTROL);
    c.header('X-Content-Type-Options', 'nosniff');
    // Liveness probes and CORS preflights are not requests of an install; they are not logged.
    if (c.req.method === 'OPTIONS' || c.req.path === API_PATHS.health) return;
    try {
      logger.request({
        requestId: c.get('requestId'),
        ts: new Date(startedAt).toISOString(),
        route: c.req.path,
        installHash: c.get('logInstallHash'),
        status: c.res.status,
        latencyMs: now() - startedAt,
        templated: c.get('templated'),
      });
    } catch {
      // A failing log sink never fails a request.
    }
  });

  // 2. CORS. Empty in production: the web build is a verification target, not a shipped product.
  if (env.allowedOrigins.length > 0) {
    const allowed = new Set(env.allowedOrigins);
    app.use(
      '*',
      cors({
        origin: (origin) => (allowed.has(origin) ? origin : null),
        allowMethods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
        allowHeaders: ['Authorization', 'Content-Type'],
        maxAge: 600,
        credentials: false,
      })
    );
  }

  // 3. All bodies are JSON of at most 32 KB (bytes, whether or not a Content-Length says so).
  app.use('*', bodyLimit({ maxSize: BODY_LIMIT_BYTES, onError: (c) => apiError(c, 'payload_too_large') }));

  // 4. Every model-backed route requires a session token.
  app.use(`${COMPANION_MOUNT_PATH}/*`, requireSession);

  app.route('/', healthRoute());
  app.route('/', configRoute({ registry }));
  app.route('/', registryRoute({ registry }));
  app.route('/', challengeRoute({ clientIp }));
  app.route('/', sessionRoute({ clientIp }));
  app.route('/', reportRoute({ clientIp }));
  app.route('/', metricsRoute({ clientIp }));
  app.route('/', deviceRoute({ providerDelete: deps.providerDelete }));
  app.route(COMPANION_MOUNT_PATH, deps.companionRoute);

  // A path or a method the server does not serve.
  app.notFound((c) => apiError(c, 'not_found'));

  app.onError((error, c) => {
    if (error instanceof HTTPException) {
      // A middleware or the injected route may throw one; it still gets the one error shape.
      if (error.status === 401) return apiError(c, 'unauthenticated');
      if (error.status === 404) return apiError(c, 'not_found');
      if (error.status === 413) return apiError(c, 'payload_too_large');
      if (error.status >= 400 && error.status < 500) return apiError(c, 'bad_request');
    }
    // The class name only: an error message can quote the request.
    logger.fault(c.req.path, error instanceof Error ? error.constructor.name : 'Error');
    // A developer's own machine is the one place the full error may be shown.
    if (env.nodeEnv === 'development') console.error(error);
    return apiError(c, 'unavailable');
  });

  return app;
}
