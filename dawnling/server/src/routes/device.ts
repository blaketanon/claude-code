// `DELETE /v1/device` (spec 9.6, 12.7 "Deletion at the processor", R-ERASE-1): body `{ reportIds }`.
// Drops the install's counters, its session state and the listed reports. Token required.
//
// Reports hold no install hash, so the server cannot find "this install's reports": the device names them
// by the random ids it kept, and an id that matches nothing is ignored.
//
// After the call the token is dead (its live record is gone), no key that holds the install hash is left,
// and no stored value names it either: every attested-key record that pointed at the install is deleted,
// also when the install id was attested under more than one key over time (auth/sessions.ts). A device
// that wants AI replies again opens a new session.
//
// What is NOT forgotten for the rest of the UTC day, for an attested install: how much of the day's
// allowance the device has used. Those numbers move to a record keyed by the hashed attested key, with no
// install hash, and the next session of that key starts from them (auth/sessions.ts `erase`). Otherwise
// every erase would hand the same device a fresh allowance, the crisis ceilings included (9.9 "Install
// rotation", decision D24). The record expires an hour after the day ends.
//
// At the processor: under `zdr` there is nothing to delete; under `scheduled_expiry` nothing can be
// deleted sooner and the app says so. `provider_delete` promises a deletion at the provider, so the
// handler calls the injected `providerDelete`; when none is wired it still deletes everything local and
// then answers 503 rather than acknowledge a deletion that did not happen. (`env.ts` refuses that mode in
// production: no provider deletion mechanism is documented and tested.)
import { Hono } from 'hono';

import { requireSession, sessionOf } from '../auth/middleware.ts';
import type { AppEnv } from '../config/context.ts';
import { apiError, readJsonBody } from '../config/http.ts';
import { API_PATHS } from '../generated/protocol/common.ts';
import type { AckResponse } from '../generated/protocol/common.ts';
import { DeviceDeleteRequestSchema } from '../generated/protocol/report.ts';

/** Asks the AI provider to delete what it holds for an install. Rejects when it could not. */
export type ProviderDelete = (installHash: string) => Promise<void>;

export function deviceRoute(deps: { providerDelete?: ProviderDelete }): Hono<AppEnv> {
  const route = new Hono<AppEnv>();
  route.delete(API_PATHS.device, requireSession, async (c) => {
    const { env, store, sessions } = c.get('core');
    const { installHash } = sessionOf(c);
    const body = await readJsonBody(c, DeviceDeleteRequestSchema);
    if (!body.ok) return apiError(c, 'bad_request');

    await store.deleteReports(body.data.reportIds);
    await sessions.erase(installHash);

    if (env.anthropicRetention?.mode === 'provider_delete') {
      if (deps.providerDelete === undefined) return apiError(c, 'unavailable');
      try {
        await deps.providerDelete(installHash);
      } catch {
        return apiError(c, 'unavailable');
      }
    }

    const ack: AckResponse = { ok: true };
    return c.json(ack);
  });
  return route;
}
