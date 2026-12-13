// `GET /v1/registry`: the offline-signed crisis-resource registry (spec 9.6, 10.11). Static: the server
// hosts the signed file and cannot sign one. With nothing hosted it answers 503 `unconfigured` and the app
// keeps its bundled registry.
import { Hono } from 'hono';

import type { AppEnv } from '../config/context.ts';
import { apiError } from '../config/http.ts';
import type { RegistrySource } from '../config/registry.ts';
import { API_PATHS } from '../generated/protocol/common.ts';
import type { SignedRegistry } from '../generated/protocol/registry.ts';

export function registryRoute(deps: { registry: RegistrySource }): Hono<AppEnv> {
  const route = new Hono<AppEnv>();
  route.get(API_PATHS.registry, async (c) => {
    const hosted = await deps.registry();
    if (hosted === null) return apiError(c, 'unconfigured');
    const body: SignedRegistry = hosted.signed;
    return c.json(body);
  });
  return route;
}
