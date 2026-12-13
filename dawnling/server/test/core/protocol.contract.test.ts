// Protocol contract (spec 9.6, 9.8 step 1): every route validates its input with the generated zod
// schemas and rejects unknown and removed fields; every body is JSON of at most 32 KB; every response is
// `no-store`; every error has the one error shape and the status the protocol fixes for its code.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

import { COMPANION_MOUNT_PATH, COMPANION_REPLY_SUBPATH, createApp } from '../../src/app.ts';
import { AckResponseSchema, API_PATHS, BODY_LIMIT_BYTES, HealthResponseSchema } from '../../src/generated/protocol/common.ts';
import { API_ERROR_HTTP_STATUS, ApiErrorBodySchema, CompanionReplySchema, CompanionRequestInboundSchema, STRICTEST_GUARDRAILS } from '../../src/generated/protocol/companion.ts';
import { RemoteConfigSchema } from '../../src/generated/protocol/config.ts';
import { ReportRequestSchema, ReportResponseSchema } from '../../src/generated/protocol/report.ts';
import { ChallengeResponseSchema, SessionResponseSchema } from '../../src/generated/protocol/session.ts';
import { MemoryStore } from '../../src/store/memoryStore.ts';
import { chatRequest, installId, jsonInit, makeApp, noteRequest, openSession, readJson, sendReply, stubCompanionRoute, testEnv } from './helpers.ts';
import type { TestApp } from './helpers.ts';

const SRC = join(import.meta.dirname, '..', '..', 'src');

async function expectBadRequest(response: Response): Promise<void> {
  expect(response.status).toBe(400);
  expect(ApiErrorBodySchema.parse(await readJson(response))).toEqual({ error: { code: 'bad_request' } });
}

const CRISIS_COUNTS = (['self_harm', 'medical_emergency', 'violence', 'other'] as const).map((group) => ({ group, country: 'US', month: '2026-12', n: 0 }));

async function challengeId(t: TestApp): Promise<string> {
  return ChallengeResponseSchema.parse(await readJson(await t.request(API_PATHS.challenge))).challengeId;
}

describe('removed and unknown fields are rejected (9.6 revision 2, 9.8 step 1)', () => {
  it('R-USE-5: a companion request carrying the removed `sessionMinutes` or `deviceRisk` is bad_request', async () => {
    const t = makeApp({ env: { RATE_PER_MINUTE: '600' } });
    const { token } = await openSession(t);
    expect((await sendReply(t, token, chatRequest())).status).toBe(200);
    await expectBadRequest(await sendReply(t, token, { ...chatRequest(), sessionMinutes: 42 }));
    await expectBadRequest(await sendReply(t, token, { ...chatRequest(), deviceRisk: 'self_harm' }));
    await expectBadRequest(await sendReply(t, token, { ...chatRequest(), deviceRisk: null }));
    // A rejected request reaches neither the limits nor the model.
    expect(t.modelCalls()).toBe(1);
  });

  it('country and subRegion inside `state` (removed) and any other unknown key are bad_request', async () => {
    const t = makeApp({ env: { RATE_PER_MINUTE: '600' } });
    const { token } = await openSession(t);
    const base = chatRequest();
    await expectBadRequest(await sendReply(t, token, { ...base, state: { ...base.state, country: 'US' } }));
    await expectBadRequest(await sendReply(t, token, { ...base, state: { ...base.state, subRegion: 'US-TX' } }));
    await expectBadRequest(await sendReply(t, token, { ...base, state: { ...base.state, nickname: 'Sam' } }));
    await expectBadRequest(await sendReply(t, token, { ...base, state: { ...base.state, guardrails: { ...base.state.guardrails, extra: true } } }));
    await expectBadRequest(await sendReply(t, token, { ...base, memory: { ...base.memory, drinkLog: [] } }));
    await expectBadRequest(await sendReply(t, token, { ...base, region: { ...base.region, city: 'Austin' } }));
    await expectBadRequest(await sendReply(t, token, { ...base, turns: [{ role: 'user', text: 'hi', at: '2026-12-13T10:00:00.000Z' }] }));
    await expectBadRequest(await sendReply(t, token, { ...base, installId: installId() }));
    await expectBadRequest(await sendReply(t, token, { ...base, v: 2 }));
  });

  it('text and turns must be empty unless the moment is chat; the sub-region must belong to the country', async () => {
    const t = makeApp();
    const { token } = await openSession(t);
    expect((await sendReply(t, token, noteRequest('arrival_note'))).status).toBe(200);
    await expectBadRequest(await sendReply(t, token, { ...noteRequest('arrival_note'), text: 'hello' }));
    await expectBadRequest(await sendReply(t, token, { ...noteRequest('weekly_postcard'), turns: [{ role: 'user', text: 'hi' }] }));
    await expectBadRequest(await sendReply(t, token, { ...chatRequest(), region: { country: 'GB', subRegion: 'US-TX' } }));
    await expectBadRequest(await sendReply(t, token, { ...chatRequest(), text: 'x'.repeat(2001) }));
  });

  it('R-FLAG-7: the server reads a missing or malformed guardrail as its strictest value, and still rejects an unknown one', () => {
    const base = chatRequest();
    const { guardrails: _dropped, ...stateWithout } = base.state;
    const missingObject = CompanionRequestInboundSchema.parse({ ...base, state: stateWithout });
    expect(missingObject.state.guardrails).toEqual(STRICTEST_GUARDRAILS);
    const partly = CompanionRequestInboundSchema.parse({ ...base, state: { ...base.state, guardrails: { noModerationTalk: false, softLanding: 'false', intoxicated: null } } });
    expect(partly.state.guardrails).toEqual({ noModerationTalk: false, noQuitCelebration: true, softLanding: true, intoxicated: true, crisisActive: true, lowMoodCap: true });
    expect(CompanionRequestInboundSchema.safeParse({ ...base, state: { ...base.state, guardrails: 'none' } }).data?.state.guardrails).toEqual(STRICTEST_GUARDRAILS);
    expect(CompanionRequestInboundSchema.safeParse({ ...base, state: { ...base.state, guardrails: { ...base.state.guardrails, relaxEverything: true } } }).success).toBe(false);
  });

  it('POST /v1/session rejects unknown fields and malformed values', async () => {
    const t = makeApp({ env: { IP_SESSION_PER_HOUR: '1000', IP_SESSION_PER_DAY: '1000', IP_CHALLENGE_PER_HOUR: '1000' } });
    const valid = async () => ({ installId: installId(), platform: 'web', challengeId: await challengeId(t), attestation: null });
    expect((await t.request(API_PATHS.session, jsonInit('POST', await valid()))).status).toBe(200);
    await expectBadRequest(await t.request(API_PATHS.session, jsonInit('POST', { ...(await valid()), deviceName: 'my phone' })));
    await expectBadRequest(await t.request(API_PATHS.session, jsonInit('POST', { ...(await valid()), installId: 'too-short' })));
    await expectBadRequest(await t.request(API_PATHS.session, jsonInit('POST', { ...(await valid()), installId: `${'A'.repeat(42)}!` })));
    await expectBadRequest(await t.request(API_PATHS.session, jsonInit('POST', { ...(await valid()), platform: 'windows' })));
    await expectBadRequest(await t.request(API_PATHS.session, jsonInit('POST', { ...(await valid()), attestation: '' })));
    await expectBadRequest(await t.request(API_PATHS.session, jsonInit('POST', { ...(await valid()), attestation: 'x'.repeat(16_385) })));
    const { attestation: _dropped, ...withoutAttestation } = await valid();
    await expectBadRequest(await t.request(API_PATHS.session, jsonInit('POST', withoutAttestation)));
    await expectBadRequest(await t.request(API_PATHS.session, jsonInit('POST', [await valid()])));
    await expectBadRequest(await t.request(API_PATHS.session, jsonInit('POST', null)));
  });

  it('POST /v1/metrics/crisis: bounded integers 0-50, all four groups, no identifier of any kind', async () => {
    const t = makeApp({ env: { IP_METRICS_PER_DAY: '1000' } });
    const send = (body: unknown) => t.request(API_PATHS.metricsCrisis, jsonInit('POST', body));
    const withN = (n: unknown) => ({ v: 1, counts: CRISIS_COUNTS.map((count, i) => (i === 0 ? { ...count, n } : count)) });
    expect((await send({ v: 1, counts: CRISIS_COUNTS })).status).toBe(200);
    expect((await send(withN(50))).status).toBe(200);
    await expectBadRequest(await send(withN(51)));
    await expectBadRequest(await send(withN(-1)));
    await expectBadRequest(await send(withN(1.5)));
    await expectBadRequest(await send(withN('3')));
    await expectBadRequest(await send(withN(1e9)));
    await expectBadRequest(await send({ v: 1, counts: CRISIS_COUNTS.slice(0, 3) }));
    await expectBadRequest(await send({ v: 1, counts: [...CRISIS_COUNTS.slice(0, 3), CRISIS_COUNTS[0]] }));
    await expectBadRequest(await send({ v: 1, counts: Array.from({ length: 17 }, (_, i) => CRISIS_COUNTS[i % 4]) }));
    await expectBadRequest(await send({ v: 1, counts: CRISIS_COUNTS, installId: installId() }));
    await expectBadRequest(await send({ v: 1, counts: CRISIS_COUNTS.map((count) => ({ ...count, installHash: 'abc' })) }));
    await expectBadRequest(await send({ v: 1, counts: CRISIS_COUNTS.map((count) => ({ ...count, category: 'self_harm_explicit' })) }));
    await expectBadRequest(await send({ v: 1, counts: CRISIS_COUNTS.map((count) => ({ ...count, month: '2026-13' })) }));
    await expectBadRequest(await send({ v: 1, counts: CRISIS_COUNTS.map((count) => ({ ...count, country: 'FR' })) }));
    await expectBadRequest(await send({ v: 1, counts: CRISIS_COUNTS.map((count) => ({ ...count, group: 'withdrawal' })) }));
    await expectBadRequest(await send({ counts: CRISIS_COUNTS }));
  });

  it('POST /v1/report and DELETE /v1/device reject unknown fields and malformed values', async () => {
    const t = makeApp({ env: { IP_REPORT_PER_DAY: '1000' } });
    const { token } = await openSession(t);
    const report = (body: unknown) => t.request(API_PATHS.report, jsonInit('POST', body, token));
    const aiLine = { v: 1, kind: 'ai_line', surface: 'talk', reason: 'felt_judged', replyId: 'r1', sig: 'c2ln', origin: 'ai', line: 'A line.', lineId: null, cardIds: [], userText: null };
    expect((await report(aiLine)).status).toBe(200);
    await expectBadRequest(await report({ ...aiLine, installId: installId() }));
    await expectBadRequest(await report({ ...aiLine, reason: 'spam' }));
    await expectBadRequest(await report({ ...aiLine, surface: 'arrival_note', userText: 'my message' }));
    await expectBadRequest(await report({ ...aiLine, sig: null }));
    await expectBadRequest(await report({ ...aiLine, kind: 'complaint' }));
    await expectBadRequest(await report({ v: 1, kind: 'adverse_event', text: '   ' }));
    await expectBadRequest(await report({ v: 1, kind: 'adverse_event', text: 'x', contact: 'me@example.org' }));
    await expectBadRequest(await report({ v: 1, kind: 'diagnostics', records: [] }));
    await expectBadRequest(await report({ v: 1, kind: 'diagnostics', records: [{ name: 'E', frames: [], appVersion: '1.0.0', route: null, state: { goal: 'x' } }] }));
    expect(t.store.reports()).toHaveLength(1);

    const del = (body: unknown) => t.request(API_PATHS.device, jsonInit('DELETE', body, token));
    await expectBadRequest(await del({ reportIds: [], installId: installId() }));
    await expectBadRequest(await del({ reportIds: Array.from({ length: 501 }, (_, i) => `id-${i}`) }));
    await expectBadRequest(await del({ reportIds: [''] }));
    await expectBadRequest(await del({}));
    // None of the rejected deletes deleted anything.
    expect(t.store.reports()).toHaveLength(1);
    expect((await del({ reportIds: [] })).status).toBe(200);
  });
});

describe('bodies (9.6: JSON, at most 32 KB)', () => {
  it('rejects a body that is not JSON or not declared as JSON', async () => {
    const t = makeApp({ env: { IP_METRICS_PER_DAY: '1000' } });
    const body = JSON.stringify({ v: 1, counts: CRISIS_COUNTS });
    await expectBadRequest(await t.request(API_PATHS.metricsCrisis, { method: 'POST', body }));
    await expectBadRequest(await t.request(API_PATHS.metricsCrisis, { method: 'POST', headers: { 'content-type': 'text/plain' }, body }));
    await expectBadRequest(await t.request(API_PATHS.metricsCrisis, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"v":1,' }));
    await expectBadRequest(await t.request(API_PATHS.metricsCrisis, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '' }));
    await expectBadRequest(await t.request(API_PATHS.metricsCrisis, { method: 'POST', headers: { 'content-type': 'application/jsonp' }, body }));
    expect((await t.request(API_PATHS.metricsCrisis, { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body })).status).toBe(200);
    expect(t.store.aggregateWrites()).toBe(4);
  });

  it('rejects a body over 32 KB, with or without a Content-Length', async () => {
    const t = makeApp({ env: { IP_REPORT_PER_DAY: '1000' } });
    const { token } = await openSession(t);
    const headers = { 'content-type': 'application/json', authorization: `Bearer ${token}` };
    // Valid by its schema (50 records of 2 frames of 500 characters), so only its size can be the reason.
    const diagnostics = (frames: number) => ({
      v: 1,
      kind: 'diagnostics',
      records: Array.from({ length: 50 }, () => ({ name: 'E', frames: Array.from({ length: frames }, () => 'f'.repeat(500)), appVersion: '1.0.0', route: '/x' })),
    });
    const big = JSON.stringify(diagnostics(2));
    expect(ReportRequestSchema.safeParse(diagnostics(2)).success).toBe(true);
    expect(big.length).toBeGreaterThan(BODY_LIMIT_BYTES);
    await expectBadRequest(await t.request(API_PATHS.report, { method: 'POST', headers: { ...headers, 'content-length': String(big.length) }, body: big }));
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(big));
        controller.close();
      },
    });
    const streamed = await t.request(API_PATHS.report, { method: 'POST', headers, body: stream, duplex: 'half' } as RequestInit);
    await expectBadRequest(streamed);
    expect(t.store.reports()).toEqual([]);

    // The same report with half the frames is under the limit and is accepted.
    const fits = JSON.stringify(diagnostics(1));
    expect(fits.length).toBeLessThan(BODY_LIMIT_BYTES);
    expect((await t.request(API_PATHS.report, { method: 'POST', headers, body: fits })).status).toBe(200);
  });
});

describe('responses', () => {
  it('every response carries Cache-Control: no-store, whatever its status', async () => {
    const t = makeApp({ env: { ALLOWED_ORIGINS: 'http://localhost:8081' } });
    const { token } = await openSession(t);
    const responses = [
      await t.request(API_PATHS.health),
      await t.request(API_PATHS.config),
      await t.request(API_PATHS.registry),
      await t.request(API_PATHS.challenge),
      await t.request(API_PATHS.session, jsonInit('POST', {})),
      await sendReply(t, token, chatRequest()),
      await sendReply(t, 'bad-token', chatRequest()),
      await t.request(API_PATHS.report, jsonInit('POST', { v: 1, kind: 'adverse_event', text: 'x' }, token)),
      await t.request(API_PATHS.metricsCrisis, jsonInit('POST', { v: 1, counts: CRISIS_COUNTS })),
      await t.request(API_PATHS.metricsOutcome, jsonInit('POST', {})),
      await t.request(API_PATHS.device, jsonInit('DELETE', { reportIds: [] }, token)),
      await t.request('/nowhere'),
      await t.request(API_PATHS.config, { method: 'OPTIONS', headers: { origin: 'http://localhost:8081', 'access-control-request-method': 'GET' } }),
    ];
    expect(responses.map((response) => response.status)).toEqual([200, 200, 503, 200, 400, 200, 401, 200, 200, 403, 200, 404, 204]);
    for (const response of responses) {
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    }
  });

  it('every error is { error: { code, retryAfterSec? } } with the status the protocol fixes for the code', async () => {
    const t = makeApp({ env: { IP_CHALLENGE_PER_HOUR: '1' } });
    const { token } = await openSession(t);
    const errors = [
      await t.request(API_PATHS.registry),
      await t.request(API_PATHS.challenge),
      await t.request(API_PATHS.session, jsonInit('POST', {})),
      await sendReply(t, 'bad-token', chatRequest()),
      await t.request(API_PATHS.metricsOutcome, jsonInit('POST', {})),
      await sendReply(t, token, { nonsense: true }),
    ];
    const seen: string[] = [];
    for (const response of errors) {
      expect(response.headers.get('content-type')).toContain('application/json');
      const body = ApiErrorBodySchema.parse(await readJson(response));
      expect(Object.keys(body)).toEqual(['error']);
      expect(response.status).toBe(API_ERROR_HTTP_STATUS[body.error.code]);
      seen.push(body.error.code);
    }
    expect(seen).toEqual(['unconfigured', 'rate_limited', 'bad_request', 'unauthenticated', 'outcome_disabled', 'bad_request']);
    // An unknown path is 404 with the same body shape.
    const missing = await t.request('/v1/nothing-here');
    expect(missing.status).toBe(404);
    expect(ApiErrorBodySchema.safeParse(await readJson(missing)).success).toBe(true);
    // A known path with the wrong method is not served either.
    expect((await t.request(API_PATHS.session)).status).toBe(404);
    expect((await t.request(API_PATHS.config, { method: 'POST' })).status).toBe(404);
  });

  it('successful bodies satisfy the generated response schemas', async () => {
    const t = makeApp();
    expect(HealthResponseSchema.parse(await readJson(await t.request(API_PATHS.health)))).toEqual({ ok: true });
    RemoteConfigSchema.parse(await readJson(await t.request(API_PATHS.config)));
    const challenge = ChallengeResponseSchema.parse(await readJson(await t.request(API_PATHS.challenge)));
    const session = SessionResponseSchema.parse(
      await readJson(await t.request(API_PATHS.session, jsonInit('POST', { installId: installId(), platform: 'web', challengeId: challenge.challengeId, attestation: null })))
    );
    CompanionReplySchema.parse(await readJson(await sendReply(t, session.token, chatRequest())));
    ReportResponseSchema.parse(await readJson(await t.request(API_PATHS.report, jsonInit('POST', { v: 1, kind: 'adverse_event', text: 'x' }, session.token))));
    expect(AckResponseSchema.parse(await readJson(await t.request(API_PATHS.metricsCrisis, jsonInit('POST', { v: 1, counts: CRISIS_COUNTS }))))).toEqual({ ok: true });
    expect(AckResponseSchema.parse(await readJson(await t.request(API_PATHS.device, jsonInit('DELETE', { reportIds: [] }, session.token))))).toEqual({ ok: true });
  });
});

describe('the app factory (12.7 "Shape")', () => {
  it('mounts every path of API_PATHS, and the injected route at the companion path', async () => {
    expect(COMPANION_MOUNT_PATH).toBe('/v1/companion');
    expect(`${COMPANION_MOUNT_PATH}${COMPANION_REPLY_SUBPATH}`).toBe(API_PATHS.companionReply);
    const t = makeApp();
    const methods: Record<keyof typeof API_PATHS, string> = {
      health: 'GET',
      config: 'GET',
      registry: 'GET',
      challenge: 'GET',
      session: 'POST',
      companionReply: 'POST',
      report: 'POST',
      metricsCrisis: 'POST',
      metricsOutcome: 'POST',
      device: 'DELETE',
    };
    for (const [name, path] of Object.entries(API_PATHS)) {
      const response = await t.request(path, { method: methods[name as keyof typeof API_PATHS] });
      expect(response.status, path).not.toBe(404);
    }
  });

  it('is called with exactly { companionRoute, store, env } and works without any optional seam', async () => {
    const app = createApp({ companionRoute: stubCompanionRoute(), store: new MemoryStore(), env: { ...testEnv(), registryFile: '/nonexistent/registry.signed.json' } });
    const lines: string[] = [];
    const original = console.log;
    console.log = (line: string) => lines.push(line);
    try {
      expect((await app.request(API_PATHS.health)).status).toBe(200);
      expect((await app.request(API_PATHS.config)).status).toBe(200);
      expect((await app.request(API_PATHS.registry)).status).toBe(503);
      expect((await app.request(API_PATHS.challenge)).status).toBe(200);
    } finally {
      console.log = original;
    }
    // The default sink is standard output, one JSON line per request (the health probe is not logged).
    expect(lines).toHaveLength(3);
    expect(Object.keys(JSON.parse(lines[0] ?? '{}') as object).sort()).toEqual(['installHash', 'latencyMs', 'requestId', 'route', 'status', 'templated', 'ts']);
  });

  it('accepts a route typed for a plain Hono app as well as one typed for AppEnv', async () => {
    const { Hono } = await import('hono');
    const plain = new Hono();
    plain.post(COMPANION_REPLY_SUBPATH, (c) => c.json({ plain: true }));
    const t = makeApp();
    const app = createApp({ companionRoute: plain, store: t.store, env: t.env, now: t.clock.now, registry: async () => null, logger: { request: () => {}, aggregate: () => {}, fault: () => {}, pendingRequests: () => 0 } });
    const { token } = await openSession(t);
    // The session guard is applied by the factory, not by the route that was passed in.
    expect((await app.request(API_PATHS.companionReply, { method: 'POST' })).status).toBe(401);
    const response = await app.request(API_PATHS.companionReply, { method: 'POST', headers: { authorization: `Bearer ${token}` } });
    expect(await response.json()).toEqual({ plain: true });
  });
});

describe('module boundaries (12.7, 14.2)', () => {
  function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return name === 'generated' || name === 'claude' || name === 'safety' ? [] : sourceFiles(path);
      return name.endsWith('.ts') ? [path] : [];
    });
  }
  const OWNED = sourceFiles(SRC).filter((path) => {
    const rel = relative(SRC, path);
    return rel !== 'node.ts' && rel !== join('routes', 'companion.ts');
  });
  /** The file without its comment lines: the checks below are about code, not about what a comment mentions. */
  const code = (path: string): string =>
    readFileSync(path, 'utf8')
      .split('\n')
      .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
      .join('\n');

  it('server-core holds no Claude code: nothing imports claude/, routes/companion.ts or the Anthropic SDK', () => {
    expect(OWNED.length).toBeGreaterThan(25);
    for (const path of OWNED) {
      const text = code(path);
      const imports = [...text.matchAll(/(?:from|import\()\s*['"]([^'"]+)['"]/g)].map((match) => match[1] ?? '');
      for (const specifier of imports) {
        expect(specifier, `${relative(SRC, path)} imports ${specifier}`).not.toMatch(/claude\/|routes\/companion|@anthropic-ai|\/safety\/|node\.ts$/);
      }
    }
  });

  it('the app is runtime-agnostic: only the file store imports a Node module statically', () => {
    const offenders = OWNED.filter((path) => /^import[^;]*from\s+['"]node:/m.test(code(path))).map((path) => relative(SRC, path));
    expect(offenders).toEqual([join('store', 'jsonFileStore.ts')]);
    // And nothing reachable from app.ts imports the file store.
    for (const path of OWNED) {
      if (relative(SRC, path) === join('store', 'jsonFileStore.ts')) continue;
      expect(code(path), relative(SRC, path)).not.toMatch(/from\s+['"][^'"]*jsonFileStore\.ts['"]/);
    }
  });

  it('server code is erasable TypeScript with explicit .ts import extensions', () => {
    for (const path of OWNED) {
      const text = code(path);
      const relativeImports = [...text.matchAll(/from\s+['"](\.{1,2}\/[^'"]+)['"]/g)].map((match) => match[1] ?? '');
      for (const specifier of relativeImports) expect(specifier, relative(SRC, path)).toMatch(/\.ts$/);
      expect(text, relative(SRC, path)).not.toMatch(/^\s*(export\s+)?(enum|namespace)\s/m);
      // A parameter property: a modifier directly in front of a constructor parameter's name.
      expect(text, relative(SRC, path)).not.toMatch(/constructor\((?:[^)]*,)?\s*(?:private|public|protected|readonly)\s+\w+\s*[?:]/);
      expect(text, relative(SRC, path)).not.toMatch(/:\s*any\b|<any>|as any\b|@ts-ignore|@ts-expect-error/);
    }
  });
});
