// Test support for server-core: a fake clock, a known-good environment, an app built on MemoryStore with
// a STUB companion route, and request helpers. Nothing here calls a model.
//
// The stub route stands in for routes/companion.ts (server-claude, next wave). It does only what the core
// needs exercised: strict request parsing, the crisis decision, `limits.admit`, a pretend model reply with
// a fixed cost, `limits.recordSpend`, the turn signature, the `templated` log flag and one aggregate sample.
import { Hono } from 'hono';

import { COMPANION_REPLY_SUBPATH, createApp } from '../../src/app.ts';
import type { AppDeps, AppEnv } from '../../src/app.ts';
import { signTurn, verifyTurn } from '../../src/auth/turnSignature.ts';
import { apiError, readJsonBody } from '../../src/config/http.ts';
import { loadEnv } from '../../src/env.ts';
import type { Env, EnvSource } from '../../src/env.ts';
import { API_PATHS } from '../../src/generated/protocol/common.ts';
import { CompanionRequestInboundSchema } from '../../src/generated/protocol/companion.ts';
import type { CompanionReply, CompanionRequest } from '../../src/generated/protocol/companion.ts';
import { GENERIC_SAFE_LINE_ID } from '../../src/generated/protocol/safety.ts';
import type { SessionResponse } from '../../src/generated/protocol/session.ts';
import { isCrisisRequest } from '../../src/limits/crisis.ts';
import type { VerifiedCompanionTurn } from '../../src/limits/crisis.ts';
import { createLogger } from '../../src/log.ts';
import { MemoryStore } from '../../src/store/memoryStore.ts';
import type { Store } from '../../src/store/types.ts';

// Fixed test keys: base64url of 32 bytes each (generated once with node:crypto.randomBytes; not secrets).
export const TEST_TOKEN_KEY = 'Qm9mY2tWc2x4dU5ZcVJ0ZzdwM2hLd0xhOXpFajJNeDU';
export const TEST_TURN_KEY = 'eFA0bVR2OGNMMnFXNnpSMWtCN25ZM2hKNXNEOWZHMHU';
export const TEST_INSTALL_KEY = 'SzlqWDJwTDV2UjhuUTFtQzR0WTd3QjN6RjZoRDBnU2E';
export const OTHER_KEY = 'TjNiVjZjWDl6TDJrSjVoRzhmRDFzQTRwTzd1STB5VHI';

/** 2026-12-13T12:00:00.000Z */
export const T0 = Date.UTC(2026, 11, 13, 12, 0, 0);

export class FakeClock {
  ms: number;

  constructor(startMs: number = T0) {
    this.ms = startMs;
  }

  now = (): number => this.ms;

  advance(ms: number): void {
    this.ms += ms;
  }

  advanceSeconds(seconds: number): void {
    this.ms += seconds * 1000;
  }
}

/** A development-style environment for tests: explicit keys, the attestation bypass on. */
export function testSource(overrides: EnvSource = {}): Record<string, string | undefined> {
  return {
    NODE_ENV: 'test',
    TOKEN_SIGNING_KEY: TEST_TOKEN_KEY,
    TURN_SIGNING_KEY: TEST_TURN_KEY,
    INSTALL_HMAC_KEY: TEST_INSTALL_KEY,
    DEV_ALLOW_UNATTESTED: '1',
    ...overrides,
  };
}

export function testEnv(overrides: EnvSource = {}): Env {
  return loadEnv(testSource(overrides));
}

/** An environment a production server would start with (TLS ends at the host: one proxy in front). */
export function productionSource(overrides: EnvSource = {}): Record<string, string | undefined> {
  return {
    NODE_ENV: 'production',
    TOKEN_SIGNING_KEY: TEST_TOKEN_KEY,
    TURN_SIGNING_KEY: TEST_TURN_KEY,
    INSTALL_HMAC_KEY: TEST_INSTALL_KEY,
    TRUSTED_PROXY_HOPS: '1',
    ...overrides,
  };
}

/** A well-formed install id (43 base64url characters) that differs per `n`. */
export function installId(n = 0): string {
  return `install${String(n).padStart(4, '0')}`.padEnd(43, 'A');
}

export const AI_LINE = 'That sounds like a lot to carry. What would help right now?';
export const SAFE_LINE = 'stub: the bundled generic safe line';

export interface StubOptions {
  /** Cost of one pretend model reply, in US dollars. */
  costUsd?: number;
  /** Called for every request that reaches the pretend model. */
  onModelCall?: () => void;
}

export function stubCompanionRoute(options: StubOptions = {}): Hono<AppEnv> {
  const route = new Hono<AppEnv>();
  let replies = 0;
  route.post(COMPANION_REPLY_SUBPATH, async (c) => {
    const { env, limits, logger } = c.get('core');
    const session = c.get('session');
    const body = await readJsonBody(c, CompanionRequestInboundSchema);
    if (!body.ok) return apiError(c, 'bad_request');
    const request = body.data;

    const verifiedTurns: VerifiedCompanionTurn[] = [];
    for (const turn of request.turns) {
      if (turn.role !== 'companion') continue;
      const signed = { installHash: session.installHash, replyId: turn.replyId, line: turn.wireText, origin: turn.origin, cardIds: turn.cardIds };
      if (await verifyTurn(env.turnSigningKey, signed, turn.sig)) verifiedTurns.push({ origin: turn.origin, cardIds: turn.cardIds });
    }
    const crisis = isCrisisRequest({ moment: request.moment, crisisActive: request.state.guardrails.crisisActive, verifiedTurns });

    const admission = await limits.admit({ installHash: session.installHash, moment: request.moment, crisis });
    if (admission.outcome === 'reject') return apiError(c, admission.code, { retryAfterSec: admission.retryAfterSec });

    replies += 1;
    const replyId = `stub-reply-${replies}`;
    const templated = admission.outcome === 'template';
    if (!templated) {
      options.onModelCall?.();
      await limits.recordSpend({ installHash: session.installHash, crisis: admission.crisis, usd: options.costUsd ?? 0.013 });
    }
    const line = templated ? SAFE_LINE : AI_LINE;
    const origin = templated ? 'template' : 'ai';
    const reply: CompanionReply = {
      v: 1,
      replyId,
      sig: await signTurn(env.turnSigningKey, { installHash: session.installHash, replyId, line, origin, cardIds: [] }),
      origin,
      line,
      lineId: templated ? GENERIC_SAFE_LINE_ID : null,
      intent: 'none',
      memoryCandidate: null,
      cardIds: [],
      fallbackReason: templated ? 'breaker' : null,
      turnsLeftToday: admission.turnsLeftToday,
    };
    c.set('templated', templated);
    logger.aggregate({ fallbackReason: reply.fallbackReason, templateCategory: templated ? 'generic' : null });
    return c.json(reply);
  });
  return route;
}

export interface TestApp {
  app: ReturnType<typeof createApp>;
  env: Env;
  store: MemoryStore;
  clock: FakeClock;
  /** Per-install log lines, parsed. */
  logLines: Record<string, unknown>[];
  /** Closed aggregate buckets, parsed. */
  aggregateLines: Record<string, unknown>[];
  /** Requests that reached the stub's pretend model. */
  modelCalls: () => number;
  /** Sends a request from `ip` (default 203.0.113.10). */
  request: (path: string, init?: RequestInit, ip?: string | null) => Promise<Response>;
}

export interface TestAppOptions extends StubOptions {
  /** The route to mount at the companion path. Default: the stub above. (test/claude can pass the real route.) */
  companionRoute?: Hono<AppEnv>;
  env?: EnvSource;
  clock?: FakeClock;
  store?: Store & MemoryStore;
  deps?: Partial<Pick<AppDeps, 'registry' | 'attestationVerifiers' | 'providerDelete' | 'clientIp'>>;
}

function parseLine(line: string): Record<string, unknown> {
  const value: unknown = JSON.parse(line);
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('a log line must be a JSON object');
  return value as Record<string, unknown>;
}

export const DEFAULT_IP = '203.0.113.10';

export function makeApp(options: TestAppOptions = {}): TestApp {
  const clock = options.clock ?? new FakeClock();
  const env = testEnv(options.env);
  const store = options.store ?? new MemoryStore({ now: clock.now });
  const logLines: Record<string, unknown>[] = [];
  const aggregateLines: Record<string, unknown>[] = [];
  let modelCalls = 0;
  const logger = createLogger({
    now: clock.now,
    sink: (line) => logLines.push(parseLine(line)),
    aggregateSink: (line) => aggregateLines.push(parseLine(line)),
    models: [env.replyModel, env.classifierModel, env.auditModel],
  });
  const app = createApp({
    companionRoute:
      options.companionRoute ??
      stubCompanionRoute({
        costUsd: options.costUsd,
        onModelCall: () => {
          modelCalls += 1;
          options.onModelCall?.();
        },
      }),
    store,
    env,
    now: clock.now,
    logger,
    registry: options.deps?.registry ?? (async () => null),
    attestationVerifiers: options.deps?.attestationVerifiers,
    providerDelete: options.deps?.providerDelete,
    clientIp: options.deps?.clientIp,
  });
  const request = (path: string, init?: RequestInit, ip: string | null = DEFAULT_IP): Promise<Response> =>
    Promise.resolve(app.request(path, init, ip === null ? undefined : { incoming: { socket: { remoteAddress: ip } } }));
  return { app, env, store, clock, logLines, aggregateLines, modelCalls: () => modelCalls, request };
}

export function jsonInit(method: string, body: unknown, token?: string): RequestInit {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  return { method, headers, body: JSON.stringify(body) };
}

export async function readJson(response: Response): Promise<unknown> {
  return (await response.json()) as unknown;
}

export interface OpenedTestSession {
  token: string;
  expiresAt: string;
  installId: string;
}

/** Challenge -> session through the HTTP routes, with the development bypass. */
export async function openSession(
  t: TestApp,
  options: { installId?: string; platform?: 'ios' | 'android' | 'web'; attestation?: string | null; ip?: string } = {}
): Promise<OpenedTestSession> {
  const id = options.installId ?? installId();
  const challengeResponse = await t.request(API_PATHS.challenge, undefined, options.ip);
  if (challengeResponse.status !== 200) throw new Error(`challenge failed with ${challengeResponse.status}`);
  const challenge = (await challengeResponse.json()) as { challengeId: string };
  const sessionResponse = await t.request(
    API_PATHS.session,
    jsonInit('POST', {
      installId: id,
      platform: options.platform ?? 'web',
      challengeId: challenge.challengeId,
      attestation: options.attestation ?? null,
    }),
    options.ip
  );
  if (sessionResponse.status !== 200) throw new Error(`session failed with ${sessionResponse.status}`);
  const session = (await sessionResponse.json()) as SessionResponse;
  return { token: session.token, expiresAt: session.expiresAt, installId: id };
}

/** A valid `chat` request. Guardrails are all false unless overridden. */
export function chatRequest(overrides: { crisisActive?: boolean; text?: string; turns?: CompanionRequest['turns'] } = {}): CompanionRequest {
  return {
    v: 1,
    moment: 'chat',
    text: overrides.text ?? 'hello there',
    turns: overrides.turns ?? [],
    memory: { reasons: [], facts: [] },
    state: {
      species: 'cairnlet',
      goalMode: 'tracking',
      timeBucket: 'afternoon',
      guardrails: {
        noModerationTalk: false,
        noQuitCelebration: false,
        softLanding: false,
        intoxicated: false,
        crisisActive: overrides.crisisActive ?? false,
        lowMoodCap: false,
      },
      moodToday: null,
      cravingToday: null,
      showUpDays: 3,
      stretchDays: null,
      disclosureDue: false,
      week: null,
    },
    region: { country: 'US', subRegion: 'US-TX' },
  };
}

export function noteRequest(moment: 'arrival_note' | 'weekly_postcard'): CompanionRequest {
  const base = chatRequest();
  return {
    ...base,
    moment,
    text: '',
    turns: [],
    state: { ...base.state, week: moment === 'weekly_postcard' ? { goalDays: 4, checkIns: 6, sosUses: 1, moodTrend: 'flat' } : null },
  };
}

export async function sendReply(t: TestApp, token: string, body: unknown, ip?: string): Promise<Response> {
  return t.request(API_PATHS.companionReply, jsonInit('POST', body, token), ip);
}
