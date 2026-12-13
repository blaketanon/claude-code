// `GET /health`: liveness (spec 9.6). It touches no store and says nothing about configuration.
import { Hono } from 'hono';

import type { AppEnv } from '../config/context.ts';
import { API_PATHS } from '../generated/protocol/common.ts';
import type { HealthResponse } from '../generated/protocol/common.ts';

export function healthRoute(): Hono<AppEnv> {
  const route = new Hono<AppEnv>();
  route.get(API_PATHS.health, (c) => {
    const body: HealthResponse = { ok: true };
    return c.json(body);
  });
  return route;
}
