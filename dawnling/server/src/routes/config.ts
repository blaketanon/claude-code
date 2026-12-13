// `GET /v1/config`: `RemoteConfig` (spec 9.6). No auth: a plain GET that carries nothing about the user
// (13.1), fetched by every install with a backend.
import { Hono } from 'hono';

import type { AppEnv } from '../config/context.ts';
import type { RegistrySource } from '../config/registry.ts';
import { buildRemoteConfig } from '../config/remoteConfig.ts';
import { API_PATHS } from '../generated/protocol/common.ts';

export function configRoute(deps: { registry: RegistrySource }): Hono<AppEnv> {
  const route = new Hono<AppEnv>();
  route.get(API_PATHS.config, async (c) => {
    const hosted = await deps.registry();
    return c.json(buildRemoteConfig(c.get('core').env, hosted?.version ?? 0));
  });
  return route;
}
