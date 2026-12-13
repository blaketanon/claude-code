// What `createApp` puts on the Hono context, and the types a route needs to read it.
//
// A route handed to `createApp` (the companion route) is a `Hono<AppEnv>`; inside its handlers:
//
//   const { limits, logger, env, store, now } = c.get('core');   // the services of this app instance
//   const session = c.get('session');                            // set by `requireSession`; see auth/middleware.ts
//   c.set('templated', reply.origin === 'template');             // the one fact the per-install log line records
//
// `createApp` applies `requireSession` to everything under the companion mount path, so `session` is
// always present there.
import type { Env } from '../env.ts';
import type { Sessions } from '../auth/sessions.ts';
import type { VerifiedSession } from '../auth/token.ts';
import type { Limits } from '../limits/installLimits.ts';
import type { IpLimiter } from '../limits/ipLimits.ts';
import type { Logger } from '../log.ts';
import type { Store } from '../store/types.ts';

export interface CoreServices {
  env: Env;
  store: Store;
  limits: Limits;
  ipLimiter: IpLimiter;
  sessions: Sessions;
  logger: Logger;
  /** Milliseconds since the epoch. The only clock the server reads. */
  now: () => number;
}

export interface AppVariables {
  core: CoreServices;
  requestId: string;
  /** The verified session. Present after `requireSession`. */
  session: VerifiedSession;
  /**
   * The install hash for the per-install log line, or null. `requireSession` sets it; `/v1/report` clears
   * it so a report cannot be linked to an install through the log.
   */
  logInstallHash: string | null;
  /** Whether the reply's origin was `template` (12.7). Only the companion route sets it. */
  templated: boolean;
}

/** `Bindings` are whatever the runtime adapter passes to `app.fetch` (for @hono/node-server: `{ incoming, outgoing }`). */
export interface AppEnv {
  Variables: AppVariables;
  Bindings: Record<string, unknown> | undefined;
}
