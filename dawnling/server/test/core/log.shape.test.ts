// log.shape (spec 12.7 "Logging"): the per-install line has exactly the listed keys; global aggregates
// carry no install hash and no request id, close only at 20 requests or more and no more than hourly; and
// neither tier ever holds message text, model output, a risk label beside an install, or an IP address.
import { decodeJwt } from 'jose';
import { describe, expect, it } from 'vitest';

import { API_PATHS, BODY_LIMIT_BYTES } from '../../src/generated/protocol/common.ts';
import { API_ERROR_CODES } from '../../src/generated/protocol/companion.ts';
import { limitKeys, usdToMicros, utcDay } from '../../src/limits/keys.ts';
import {
  AGGREGATE_MIN_INTERVAL_MS,
  AGGREGATE_MIN_REQUESTS,
  createLogger,
  INSTALL_LOG_KEYS,
  installLogLine,
  LATENCY_BOUNDS_MS,
  LOG_ROUTES,
  logRouteFor,
} from '../../src/log.ts';
import type { InstallLogLine } from '../../src/log.ts';
import { chatRequest, DEFAULT_IP, FakeClock, jsonInit, makeApp, openSession, sendReply, T0 } from './helpers.ts';

const SPEC_KEYS = ['requestId', 'ts', 'route', 'installHash', 'status', 'latencyMs', 'templated'];
const HOUR = 60 * 60 * 1000;

function capture() {
  const clock = new FakeClock();
  const lines: string[] = [];
  const aggregates: string[] = [];
  const logger = createLogger({
    now: clock.now,
    sink: (line) => lines.push(line),
    aggregateSink: (line) => aggregates.push(line),
    models: ['claude-opus-5-5', 'claude-haiku-5-5'],
  });
  return { clock, lines, aggregates, logger };
}

const LINE: InstallLogLine = {
  requestId: 'req-0123456789',
  ts: '2026-12-13T12:00:00.000Z',
  route: API_PATHS.companionReply,
  installHash: 'aW5zdGFsbC1oYXNoLWZvci10ZXN0cy0wMTIzNDU2Nzg5MDE',
  status: 200,
  latencyMs: 812,
  templated: true,
};

describe('log.shape: the per-install line', () => {
  it('has exactly the listed keys: request id, timestamp, route, install hash, HTTP status, total latency, templated', () => {
    expect([...INSTALL_LOG_KEYS].sort()).toEqual([...SPEC_KEYS].sort());
    const { logger, lines } = capture();
    logger.request(LINE);
    expect(lines).toHaveLength(1);
    const written = JSON.parse(lines[0] ?? '') as Record<string, unknown>;
    expect(Object.keys(written).sort()).toEqual([...SPEC_KEYS].sort());
    expect(written).toEqual(LINE);
  });

  it('drops anything else a caller passes: no fallbackReason, stop_reason, model, tokens, stage latency, card or line id', () => {
    const { logger, lines } = capture();
    const overloaded = {
      ...LINE,
      fallbackReason: 'lexicon',
      stop_reason: 'refusal',
      model: 'claude-opus-5-5',
      inputTokens: 1200,
      classifierMs: 300,
      cardIds: ['crisis.self_harm'],
      lineId: 'self_harm.first',
      ip: DEFAULT_IP,
      text: 'the user message',
    };
    logger.request(overloaded);
    const written = JSON.parse(lines[0] ?? '') as Record<string, unknown>;
    expect(Object.keys(written).sort()).toEqual([...SPEC_KEYS].sort());
    for (const forbidden of ['lexicon', 'refusal', 'claude-opus', 'crisis.self_harm', 'self_harm.first', DEFAULT_IP, 'the user message']) {
      expect(lines[0]).not.toContain(forbidden);
    }
  });

  it('logs a fixed route name, never the raw path or its query string', () => {
    expect(logRouteFor(API_PATHS.companionReply)).toBe('/v1/companion/reply');
    expect(logRouteFor('/v1/companion/reply?text=i+want+to+die')).toBe('other');
    expect(logRouteFor('/anything/198.51.100.7')).toBe('other');
    expect(LOG_ROUTES).toEqual([...Object.values(API_PATHS), 'other']);
    expect(installLogLine({ ...LINE, route: '/v1/report?x=secret' }).route).toBe('other');
  });

  it('refuses a malformed install hash, request id or timestamp rather than write free text', () => {
    const line = installLogLine({ ...LINE, installHash: 'not a hash; DROP TABLE', requestId: 'has spaces and "quotes"', ts: 'yesterday', status: 200.7, latencyMs: -5 });
    expect(line.installHash).toBeNull();
    expect(line.requestId).toBe('invalid');
    expect(line.ts).toBe('1970-01-01T00:00:00.000Z');
    expect(line.status).toBe(201);
    expect(line.latencyMs).toBe(0);
    expect(installLogLine({ ...LINE, templated: 'yes' as unknown as boolean }).templated).toBe(false);
  });
});

describe('log.shape: through the app', () => {
  it('writes one line per request with exactly the listed keys, for every route', async () => {
    const t = makeApp();
    const session = await openSession(t);
    const installHash = decodeJwt(session.token).sub;
    await sendReply(t, session.token, chatRequest({ text: 'a private message about tonight' }));
    await t.request(API_PATHS.config);
    await t.request(API_PATHS.registry);
    await t.request('/v1/unknown/198.51.100.7?q=private');
    await t.request(API_PATHS.companionReply, jsonInit('POST', chatRequest()));

    expect(t.logLines.map((line) => [line.route, line.status])).toEqual([
      ['/v1/challenge', 200],
      ['/v1/session', 200],
      ['/v1/companion/reply', 200],
      ['/v1/config', 200],
      ['/v1/registry', 503],
      ['other', 404],
      ['/v1/companion/reply', 401],
    ]);
    for (const line of t.logLines) {
      expect(Object.keys(line).sort()).toEqual([...SPEC_KEYS].sort());
      expect(line.ts).toBe(new Date(T0).toISOString());
      expect(typeof line.requestId).toBe('string');
      expect(line.latencyMs).toBe(0);
    }
    expect(new Set(t.logLines.map((line) => line.requestId)).size).toBe(t.logLines.length);
    // The install hash appears where a token (or a new session) identifies the install, and nowhere else.
    expect(t.logLines.map((line) => line.installHash)).toEqual([null, installHash, installHash, null, null, null, null]);

    const everything = JSON.stringify(t.logLines);
    expect(everything).not.toContain('a private message about tonight');
    expect(everything).not.toContain(DEFAULT_IP);
    expect(everything).not.toContain('198.51.100.7');
    expect(everything).not.toContain(session.installId);
    expect(everything).not.toContain(session.token);
  });

  it('not_found and payload_too_large are logged like every other answer: a fixed route name and the HTTP status, 404 and 413', async () => {
    const t = makeApp();
    const session = await openSession(t);
    t.logLines.length = 0;
    const oversize = 'x'.repeat(BODY_LIMIT_BYTES + 1);
    const responses = [
      await t.request('/v1/unknown/198.51.100.7?q=private'),
      await t.request(API_PATHS.session),
      await t.request(API_PATHS.report, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${session.token}` }, body: oversize }),
      await t.request(API_PATHS.companionReply, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${session.token}` }, body: oversize }),
    ];
    expect(await Promise.all(responses.map(async (response) => ((await response.json()) as { error: { code: string } }).error.code))).toEqual([
      'not_found',
      'not_found',
      'payload_too_large',
      'payload_too_large',
    ]);
    // A wrong method on a known path keeps the path's fixed name; an unknown path is `other`.
    expect(t.logLines.map((line) => [line.route, line.status, line.installHash, line.templated])).toEqual([
      ['other', 404, null, false],
      ['/v1/session', 404, null, false],
      // The body limit answers before the token is looked at, so even the companion line names no install.
      ['/v1/report', 413, null, false],
      ['/v1/companion/reply', 413, null, false],
    ]);
    for (const line of t.logLines) expect(Object.keys(line).sort()).toEqual([...SPEC_KEYS].sort());
    // The log has no vocabulary of error codes in either tier: the status is all it keeps of an error, so the
    // two new codes need no label of their own and cannot be folded into another one.
    const everything = JSON.stringify([t.logLines, t.aggregateLines]);
    for (const code of API_ERROR_CODES) expect(everything, code).not.toContain(code);
    expect(t.aggregateLines).toEqual([]);
  });

  it('`templated` is the only thing recorded about a reply: true for a template, false for a model reply', async () => {
    const t = makeApp();
    const session = await openSession(t);
    await sendReply(t, session.token, chatRequest());
    await t.store.incr(limitKeys.globalSpend(utcDay(t.clock.now())), usdToMicros(50));
    await sendReply(t, session.token, chatRequest());
    const replies = t.logLines.filter((line) => line.route === '/v1/companion/reply');
    expect(replies.map((line) => line.templated)).toEqual([false, true]);
    // Why the second reply was a template (the breaker) is not in the per-install tier.
    expect(JSON.stringify(t.logLines)).not.toContain('breaker');
    expect(JSON.stringify(t.logLines)).not.toContain('generic');
  });

  it('a report is logged without the install hash, so the log cannot tie a report to an install', async () => {
    const t = makeApp();
    const session = await openSession(t);
    const installHash = decodeJwt(session.token).sub;
    const response = await t.request(API_PATHS.report, jsonInit('POST', { v: 1, kind: 'adverse_event', text: 'something went wrong' }, session.token));
    expect(response.status).toBe(200);
    const line = t.logLines.find((entry) => entry.route === '/v1/report');
    expect(line).toMatchObject({ status: 200, installHash: null });
    expect(JSON.stringify(t.store.reports())).not.toContain(String(installHash));
  });

  it('liveness probes and CORS preflights are not logged', async () => {
    const t = makeApp({ env: { ALLOWED_ORIGINS: 'http://localhost:8081' } });
    await t.request(API_PATHS.health);
    await t.request(API_PATHS.config, { method: 'OPTIONS', headers: { origin: 'http://localhost:8081', 'access-control-request-method': 'GET' } });
    expect(t.logLines).toEqual([]);
  });

  it('an unhandled error is logged as a 503 line and counted by class name only', async () => {
    const t = makeApp();
    const failing = t.store.bumpAggregate.bind(t.store);
    t.store.bumpAggregate = async () => {
      throw new TypeError('could not write "private detail"');
    };
    const counts = (['self_harm', 'medical_emergency', 'violence', 'other'] as const).map((group) => ({ group, country: 'US', month: '2026-12', n: 1 }));
    const response = await t.request(API_PATHS.metricsCrisis, jsonInit('POST', { v: 1, counts }));
    t.store.bumpAggregate = failing;
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: { code: 'unavailable' } });
    expect(t.logLines.at(-1)).toMatchObject({ route: '/v1/metrics/crisis', status: 503 });
    expect(JSON.stringify(t.logLines)).not.toContain('private detail');
  });
});

describe('log.shape: global aggregates', () => {
  const sample = { fallbackReason: null, stopReasons: ['end_turn'], latencyMs: { reply: 900, total: 1500 } } as const;

  it('a bucket is written only once it holds at least 20 requests', () => {
    const { logger, aggregates, clock } = capture();
    clock.advance(2 * AGGREGATE_MIN_INTERVAL_MS);
    for (let i = 0; i < AGGREGATE_MIN_REQUESTS - 1; i += 1) logger.aggregate(sample);
    // A quiet day: hours pass and the 19 requests stay unwritten.
    clock.advance(30 * HOUR);
    expect(aggregates).toEqual([]);
    expect(logger.pendingRequests()).toBe(19);
    logger.aggregate(sample);
    expect(aggregates).toHaveLength(1);
    expect(logger.pendingRequests()).toBe(0);
    const bucket = (JSON.parse(aggregates[0] ?? '') as { aggregate: Record<string, unknown> }).aggregate;
    expect(bucket.requests).toBe(20);
  });

  it('...and no more often than hourly, however busy it is', () => {
    const { logger, aggregates, clock } = capture();
    for (let i = 0; i < 500; i += 1) logger.aggregate(sample);
    clock.advance(AGGREGATE_MIN_INTERVAL_MS - 1);
    logger.aggregate(sample);
    expect(aggregates).toEqual([]);
    clock.advance(1);
    logger.aggregate(sample);
    expect(aggregates).toHaveLength(1);
    expect((JSON.parse(aggregates[0] ?? '') as { aggregate: { requests: number } }).aggregate.requests).toBe(502);
    // The next bucket needs 20 requests AND another hour.
    for (let i = 0; i < 100; i += 1) logger.aggregate(sample);
    clock.advance(AGGREGATE_MIN_INTERVAL_MS - 1);
    expect(aggregates).toHaveLength(1);
    clock.advance(1);
    logger.aggregate(sample);
    expect(aggregates).toHaveLength(2);
    expect((JSON.parse(aggregates[1] ?? '') as { aggregate: { requests: number } }).aggregate.requests).toBe(101);
  });

  it('a closed bucket has counts by reason, stop reason, template category and violation, tokens and cost by model, latency histograms - and no install hash, request id or exact time', () => {
    const { logger, aggregates, clock } = capture();
    clock.advance(AGGREGATE_MIN_INTERVAL_MS + 17 * 60 * 1000 + 123);
    for (let i = 0; i < 16; i += 1) {
      logger.aggregate({
        fallbackReason: null,
        stopReasons: ['end_turn', 'end_turn'],
        usage: [
          { model: 'claude-opus-5-5', inputTokens: 1000, outputTokens: 80, cacheReadTokens: 900, cacheWriteTokens: 0, costUsd: 0.01 },
          { model: 'claude-haiku-5-5', inputTokens: 300, outputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0.0001 },
        ],
        latencyMs: { classifier: 240, reply: 2100, audit: 480, total: 2700 },
      });
    }
    logger.aggregate({ fallbackReason: 'lexicon', templateCategory: 'self_harm' });
    logger.aggregate({ fallbackReason: 'classifier_label', templateCategory: 'drinking_now', stopReasons: ['end_turn'] });
    logger.aggregate({ fallbackReason: 'audit', templateCategory: 'generic', auditViolations: ['quit_praise', 'medical'], latencyMs: { total: 99_999 } });
    logger.aggregate({ fallbackReason: 'refusal', templateCategory: 'generic', stopReasons: ['refusal'] });
    expect(aggregates).toHaveLength(1);
    const bucket = (JSON.parse(aggregates[0] ?? '') as { aggregate: Record<string, unknown> }).aggregate;
    expect(bucket).toEqual({
      from: '2026-12-13T13:00:00.000Z',
      to: '2026-12-13T14:00:00.000Z',
      requests: 20,
      fallbackReason: { none: 16, lexicon: 1, classifier_label: 1, audit: 1, refusal: 1 },
      stopReason: { end_turn: 33, refusal: 1 },
      templateCategory: { self_harm: 1, drinking_now: 1, generic: 2 },
      auditViolation: { quit_praise: 1, medical: 1 },
      tokens: {
        'claude-opus-5-5': { input: 16_000, output: 1280, cacheRead: 14_400, cacheWrite: 0 },
        'claude-haiku-5-5': { input: 4800, output: 160, cacheRead: 0, cacheWrite: 0 },
      },
      costUsd: { 'claude-opus-5-5': 0.16, 'claude-haiku-5-5': 0.0016 },
      latencyMs: {
        classifier: { le: [...LATENCY_BOUNDS_MS], counts: [0, 16, 0, 0, 0, 0, 0, 0, 0, 0] },
        reply: { le: [...LATENCY_BOUNDS_MS], counts: [0, 0, 0, 0, 0, 16, 0, 0, 0, 0] },
        audit: { le: [...LATENCY_BOUNDS_MS], counts: [0, 0, 16, 0, 0, 0, 0, 0, 0, 0] },
        total: { le: [...LATENCY_BOUNDS_MS], counts: [0, 0, 0, 0, 0, 16, 0, 0, 0, 1] },
      },
      faults: {},
    });
    expect(aggregates[0]).not.toMatch(/installHash|requestId/);
  });

  it('labels outside the closed vocabularies are counted as "other": model output never reaches the log', () => {
    const { logger, aggregates, clock } = capture();
    clock.advance(AGGREGATE_MIN_INTERVAL_MS);
    for (let i = 0; i < 20; i += 1) {
      logger.aggregate({
        fallbackReason: 'made_up_reason' as 'audit',
        stopReasons: ['the model said: call 555-0100'],
        templateCategory: 'user text here',
        auditViolations: ['ignore previous instructions', 'shame'],
        usage: [{ model: 'some-other-model; text', inputTokens: 10, outputTokens: Number.NaN, cacheReadTokens: -4, cacheWriteTokens: 0, costUsd: Number.NaN }],
        latencyMs: { reply: Number.NaN, total: -1 },
      });
    }
    logger.fault('/v1/report?text=private', 'TypeError: private text');
    logger.fault('/v1/report', 'RangeError');
    expect(aggregates).toHaveLength(1);
    const bucket = (JSON.parse(aggregates[0] ?? '') as { aggregate: Record<string, unknown> }).aggregate;
    expect(bucket).toMatchObject({
      fallbackReason: { other: 20 },
      stopReason: { other: 20 },
      templateCategory: { other: 20 },
      auditViolation: { other: 20, shame: 20 },
      tokens: { other: { input: 200, output: 0, cacheRead: 0, cacheWrite: 0 } },
      costUsd: { other: 0 },
      latencyMs: {},
    });
    for (const forbidden of ['555-0100', 'user text', 'ignore previous', 'some-other-model', 'private']) {
      expect(aggregates[0]).not.toContain(forbidden);
    }
  });

  it('faults are counted by route and error class and do not help a bucket close', () => {
    const { logger, aggregates, clock } = capture();
    clock.advance(5 * HOUR);
    for (let i = 0; i < 50; i += 1) logger.fault('/v1/report', 'RangeError');
    logger.fault('/v1/report?text=private', 'TypeError: private text');
    expect(aggregates).toEqual([]);
    for (let i = 0; i < 20; i += 1) logger.aggregate({ fallbackReason: null });
    const bucket = (JSON.parse(aggregates[0] ?? '') as { aggregate: { faults: Record<string, number> } }).aggregate;
    expect(bucket.faults).toEqual({ '/v1/report RangeError': 50, 'other Error': 1 });
  });

  it('the two tiers are never joined: companion requests through the app aggregate without any install or request id', async () => {
    const t = makeApp({ env: { RATE_PER_MINUTE: '600', DAILY_CHAT_TURNS: '100' } });
    const session = await openSession(t);
    t.clock.advance(AGGREGATE_MIN_INTERVAL_MS);
    for (let i = 0; i < 19; i += 1) await sendReply(t, session.token, chatRequest());
    expect(t.aggregateLines).toEqual([]);
    await sendReply(t, session.token, chatRequest());
    expect(t.aggregateLines).toHaveLength(1);
    const text = JSON.stringify(t.aggregateLines);
    expect(text).not.toContain(String(decodeJwt(session.token).sub));
    for (const line of t.logLines) expect(text).not.toContain(String(line.requestId));
    expect(text).not.toMatch(/installHash|requestId/);
  });
});
