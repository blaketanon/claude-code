// Auth (spec 12.7): install id -> challenge -> attestation -> session JWT (HS256, at most 24 h, sub = HMAC
// of the install id, claims plat and att); forged, expired and wrong-key tokens; the development bypass;
// one live token and install rotation (9.9); turn signatures (9.6).
import { createHash, createHmac } from 'node:crypto';

import { decodeJwt, decodeProtectedHeader, SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';

import { createAttestationPolicy, devBypassAllowed, isAttestationAcceptable } from '../../src/auth/attestation.ts';
import type { AttestationEvidence, AttestationVerifier } from '../../src/auth/attestation.ts';
import { issueChallenge, redeemChallenge } from '../../src/auth/challenge.ts';
import { bearerToken } from '../../src/auth/middleware.ts';
import { installHashOf } from '../../src/auth/sessions.ts';
import { issueSessionToken, SESSION_AUDIENCE, SESSION_ISSUER, verifySessionToken } from '../../src/auth/token.ts';
import { hasSignableIds, signTurn, verifyTurn } from '../../src/auth/turnSignature.ts';
import { createApp } from '../../src/app.ts';
import type { Env } from '../../src/env.ts';
import { API_PATHS, WIRE_ID_PATTERN, WIRE_LIMITS } from '../../src/generated/protocol/common.ts';
import { ApiErrorBodySchema, CompanionReplySchema, turnSignatureInput, WireTurnSchema } from '../../src/generated/protocol/companion.ts';
import { ChallengeResponseSchema, SessionClaimsSchema, SessionResponseSchema } from '../../src/generated/protocol/session.ts';
import { MemoryStore } from '../../src/store/memoryStore.ts';
import {
  chatRequest,
  FakeClock,
  installId,
  jsonInit,
  makeApp,
  openSession,
  OTHER_KEY,
  readJson,
  sendReply,
  stubCompanionRoute,
  T0,
  TEST_INSTALL_KEY,
  TEST_TOKEN_KEY,
  testEnv,
} from './helpers.ts';
import type { TestApp } from './helpers.ts';

const HOUR = 60 * 60 * 1000;
const tokenKey = new Uint8Array(Buffer.from(TEST_TOKEN_KEY, 'base64url'));
const otherKey = new Uint8Array(Buffer.from(OTHER_KEY, 'base64url'));

async function expectUnauthenticated(response: Response): Promise<void> {
  expect(response.status).toBe(401);
  expect(response.headers.get('www-authenticate')).toBe('Bearer');
  const body = ApiErrorBodySchema.parse(await readJson(response));
  expect(body).toEqual({ error: { code: 'unauthenticated' } });
}

/** A token with the right shape; individual tests break one thing at a time. */
function craft(sub: string, options: { key?: Uint8Array; alg?: string; iat?: number; exp?: number; jti?: string | null; iss?: string; aud?: string; att?: string } = {}) {
  const iat = options.iat ?? Math.floor(T0 / 1000);
  const jwt = new SignJWT({ plat: 'web', att: options.att ?? 'none' })
    .setProtectedHeader({ alg: options.alg ?? 'HS256', typ: 'JWT' })
    .setSubject(sub)
    .setIssuer(options.iss ?? SESSION_ISSUER)
    .setAudience(options.aud ?? SESSION_AUDIENCE)
    .setIssuedAt(iat)
    .setExpirationTime(options.exp ?? iat + 3600);
  if (options.jti !== null) jwt.setJti(options.jti ?? 'crafted-token-id');
  return jwt.sign(options.key ?? tokenKey);
}

describe('session flow (12.7 Auth)', () => {
  it('challenge -> session -> JWT: HS256, at most 24 h, sub = HMAC of the install id, claims plat and att', async () => {
    const t = makeApp();
    const challengeResponse = await t.request(API_PATHS.challenge);
    expect(challengeResponse.status).toBe(200);
    const challenge = ChallengeResponseSchema.parse(await readJson(challengeResponse));
    expect(Date.parse(challenge.expiresAt)).toBe(T0 + 300_000);

    const id = installId(1);
    const sessionResponse = await t.request(
      API_PATHS.session,
      jsonInit('POST', { installId: id, platform: 'web', challengeId: challenge.challengeId, attestation: null })
    );
    expect(sessionResponse.status).toBe(200);
    const session = SessionResponseSchema.parse(await readJson(sessionResponse));
    expect(Date.parse(session.expiresAt)).toBe(T0 + 24 * HOUR);

    expect(decodeProtectedHeader(session.token)).toEqual({ alg: 'HS256', typ: 'JWT' });
    const payload = decodeJwt(session.token);
    const claims = SessionClaimsSchema.parse(payload);
    const expectedSub = createHmac('sha256', Buffer.from(TEST_INSTALL_KEY, 'base64url')).update(`dawnling/install/v1|${id}`).digest('base64url');
    expect(claims).toEqual({ sub: expectedSub, plat: 'web', att: 'none' });
    expect(payload.exp).toBeDefined();
    expect(payload.iat).toBeDefined();
    expect((payload.exp ?? 0) - (payload.iat ?? 0)).toBe(24 * 60 * 60);
    expect(typeof payload.jti).toBe('string');
    // The install id itself is nowhere in the token.
    expect(Buffer.from(session.token.split('.')[1] ?? '', 'base64url').toString('utf8')).not.toContain(id);

    const reply = await sendReply(t, session.token, chatRequest());
    expect(reply.status).toBe(200);
  });

  it('SESSION_TTL_SEC shortens a session but never past 24 h', async () => {
    const t = makeApp({ env: { SESSION_TTL_SEC: '600' } });
    const session = await openSession(t);
    expect(Date.parse(session.expiresAt)).toBe(T0 + 600_000);
    const issued = await issueSessionToken({ key: tokenKey, now: () => T0 }, { installHash: 'h'.repeat(43), platform: 'ios', att: 'app_attest' }, 999_999);
    expect(issued.expiresAt - issued.issuedAt).toBe(24 * 60 * 60);
  });

  it('every model-backed route requires the token: none, malformed, wrong scheme', async () => {
    const t = makeApp();
    await expectUnauthenticated(await t.request(API_PATHS.companionReply, jsonInit('POST', chatRequest())));
    await expectUnauthenticated(await sendReply(t, 'not-a-jwt', chatRequest()));
    await expectUnauthenticated(
      await t.request(API_PATHS.companionReply, { method: 'POST', headers: { authorization: 'Basic abc', 'content-type': 'application/json' }, body: '{}' })
    );
    // Any path under the companion mount is behind the token, whatever the injected route registers.
    await expectUnauthenticated(await t.request('/v1/companion/anything-else', { method: 'POST' }));
    expect(t.modelCalls()).toBe(0);
  });

  it('bearerToken accepts exactly "Bearer <token>"', () => {
    expect(bearerToken('Bearer abc.def-ghi_jkl')).toBe('abc.def-ghi_jkl');
    expect(bearerToken('bearer abc')).toBeNull();
    expect(bearerToken('Bearer abc def')).toBeNull();
    expect(bearerToken('Bearer ')).toBeNull();
    expect(bearerToken(undefined)).toBeNull();
  });
});

describe('forged, expired and wrong-key tokens', () => {
  async function liveSub(t: TestApp): Promise<{ token: string; sub: string }> {
    const session = await openSession(t);
    const sub = decodeJwt(session.token).sub ?? '';
    return { token: session.token, sub };
  }

  it('rejects a token signed with another key', async () => {
    const t = makeApp();
    const { sub, token } = await liveSub(t);
    const jti = decodeJwt(token).jti ?? '';
    await expectUnauthenticated(await sendReply(t, await craft(sub, { key: otherKey, jti }), chatRequest()));
  });

  it('rejects an unsigned token (alg none) and a token with its signature stripped', async () => {
    const t = makeApp();
    const { sub, token } = await liveSub(t);
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = token.split('.')[1] ?? '';
    await expectUnauthenticated(await sendReply(t, `${header}.${payload}.`, chatRequest()));
    await expectUnauthenticated(await sendReply(t, `${token.split('.').slice(0, 2).join('.')}.`, chatRequest()));
    expect(sub).not.toBe('');
  });

  it('rejects a token whose payload was changed after signing', async () => {
    const t = makeApp();
    const { token } = await liveSub(t);
    const [header, payload, signature] = token.split('.');
    const claims = JSON.parse(Buffer.from(payload ?? '', 'base64url').toString('utf8')) as Record<string, unknown>;
    const forged = Buffer.from(JSON.stringify({ ...claims, sub: 'someone-else', att: 'app_attest' })).toString('base64url');
    await expectUnauthenticated(await sendReply(t, `${header}.${forged}.${signature}`, chatRequest()));
  });

  it('rejects a token signed with the right key but another algorithm', async () => {
    const t = makeApp();
    const { sub, token } = await liveSub(t);
    const jti = decodeJwt(token).jti ?? '';
    const key64 = new Uint8Array(64).fill(9);
    expect(await verifySessionToken({ key: key64, now: () => T0 }, await craft(sub, { key: key64, alg: 'HS512', jti }))).toBeNull();
    expect(await verifySessionToken({ key: key64, now: () => T0 }, await craft(sub, { key: key64, alg: 'HS256', jti }))).not.toBeNull();
  });

  it('rejects an expired token', async () => {
    const t = makeApp();
    const { token } = await liveSub(t);
    expect((await sendReply(t, token, chatRequest())).status).toBe(200);
    t.clock.advance(24 * HOUR - 1000);
    expect((await sendReply(t, token, chatRequest())).status).toBe(200);
    t.clock.advance(1000);
    await expectUnauthenticated(await sendReply(t, token, chatRequest()));
  });

  it('rejects a correctly signed token that claims more than 24 hours, or is older than 24 hours', async () => {
    const now = () => T0;
    const iat = Math.floor(T0 / 1000);
    const deps = { key: tokenKey, now };
    expect(await verifySessionToken(deps, await craft('sub', { iat, exp: iat + 24 * 3600 }))).not.toBeNull();
    expect(await verifySessionToken(deps, await craft('sub', { iat, exp: iat + 24 * 3600 + 1 }))).toBeNull();
    expect(await verifySessionToken(deps, await craft('sub', { iat: iat - 25 * 3600, exp: iat + 3600 }))).toBeNull();
    expect(await verifySessionToken(deps, await craft('sub', { iat: iat + 7200, exp: iat + 10_800 }))).toBeNull();
  });

  it('rejects a correctly signed token with a missing or wrong claim', async () => {
    const deps = { key: tokenKey, now: () => T0 };
    expect(await verifySessionToken(deps, await craft('sub'))).not.toBeNull();
    expect(await verifySessionToken(deps, await craft('sub', { jti: null }))).toBeNull();
    expect(await verifySessionToken(deps, await craft('sub', { iss: 'someone-else' }))).toBeNull();
    expect(await verifySessionToken(deps, await craft('sub', { aud: 'another-app' }))).toBeNull();
    expect(await verifySessionToken(deps, await craft('sub', { att: 'trust-me' }))).toBeNull();
    expect(await verifySessionToken(deps, await craft('', {}))).toBeNull();
    const noExp = await new SignJWT({ plat: 'web', att: 'none' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('sub')
      .setIssuer(SESSION_ISSUER)
      .setAudience(SESSION_AUDIENCE)
      .setJti('x')
      .setIssuedAt(Math.floor(T0 / 1000))
      .sign(tokenKey);
    expect(await verifySessionToken(deps, noExp)).toBeNull();
    expect(await verifySessionToken(deps, '')).toBeNull();
    expect(await verifySessionToken(deps, 'a.b.c')).toBeNull();
    expect(await verifySessionToken(deps, 'x'.repeat(5000))).toBeNull();
  });

  it('rejects a correctly signed token that is not the live token of its install', async () => {
    const t = makeApp();
    const { sub } = await liveSub(t);
    // Right key, right claims, right install - but this token id was never issued by POST /v1/session.
    await expectUnauthenticated(await sendReply(t, await craft(sub, { jti: 'never-issued' }), chatRequest()));
    // And an install that never opened a session at all.
    await expectUnauthenticated(await sendReply(t, await craft(await installHashOf(t.env.installHmacKey, installId(77))), chatRequest()));
  });

  it('one live token per install: a new session ends the previous token', async () => {
    const t = makeApp();
    const first = await openSession(t, { installId: installId(3) });
    const second = await openSession(t, { installId: installId(3) });
    await expectUnauthenticated(await sendReply(t, first.token, chatRequest()));
    expect((await sendReply(t, second.token, chatRequest())).status).toBe(200);
  });
});

describe('challenge', () => {
  const deps = () => {
    const clock = new FakeClock();
    return { clock, store: new MemoryStore({ now: clock.now }), key: tokenKey, now: clock.now };
  };

  it('is single-use', async () => {
    const d = deps();
    const challenge = await issueChallenge(d, 300);
    expect(await redeemChallenge(d, challenge.challengeId)).toEqual({ ok: true, nonce: challenge.nonce });
    expect(await redeemChallenge(d, challenge.challengeId)).toEqual({ ok: false });
  });

  it('expires', async () => {
    const d = deps();
    const challenge = await issueChallenge(d, 300);
    d.clock.advanceSeconds(300);
    expect(await redeemChallenge(d, challenge.challengeId)).toEqual({ ok: false });
  });

  it('cannot be forged, extended or redeemed under another key', async () => {
    const d = deps();
    const challenge = await issueChallenge(d, 300);
    const [random, exp, mac] = challenge.challengeId.split('.');
    const later = String(Number(exp) + 3600).padStart(10, '0');
    expect(await redeemChallenge(d, `${random}.${later}.${mac}`)).toEqual({ ok: false });
    expect(await redeemChallenge(d, `${'A'.repeat(22)}.${exp}.${mac}`)).toEqual({ ok: false });
    expect(await redeemChallenge(d, `${random}.${exp}.${'A'.repeat(43)}`)).toEqual({ ok: false });
    expect(await redeemChallenge(d, 'nonsense')).toEqual({ ok: false });
    expect(await redeemChallenge({ ...d, key: otherKey }, challenge.challengeId)).toEqual({ ok: false });
    // None of the failed attempts used the real challenge up.
    expect(await redeemChallenge(d, challenge.challengeId)).toEqual({ ok: true, nonce: challenge.nonce });
  });

  it('issuing a challenge writes nothing to the store', async () => {
    const t = makeApp();
    await t.request(API_PATHS.challenge);
    expect(t.store.keys().filter((key) => !key.startsWith('ip:'))).toEqual([]);
  });

  it('POST /v1/session answers 401 for an unknown, reused or expired challenge', async () => {
    const t = makeApp();
    const body = (challengeId: string) => jsonInit('POST', { installId: installId(), platform: 'web', challengeId, attestation: null });
    await expectUnauthenticated(await t.request(API_PATHS.session, body('made-up')));
    const challenge = ChallengeResponseSchema.parse(await readJson(await t.request(API_PATHS.challenge)));
    expect((await t.request(API_PATHS.session, body(challenge.challengeId))).status).toBe(200);
    await expectUnauthenticated(await t.request(API_PATHS.session, body(challenge.challengeId)));
    const stale = ChallengeResponseSchema.parse(await readJson(await t.request(API_PATHS.challenge)));
    t.clock.advanceSeconds(301);
    await expectUnauthenticated(await t.request(API_PATHS.session, body(stale.challengeId)));
  });
});

describe('attestation and the development bypass (9.9 "Production bypass")', () => {
  const accepting = (keyId: string, seen: AttestationEvidence[] = []): AttestationVerifier => ({
    verify: async (evidence) => {
      seen.push(evidence);
      return { ok: true, att: evidence.platform === 'ios' ? 'app_attest' : 'play_integrity', keyId };
    },
  });

  it('without DEV_ALLOW_UNATTESTED an unattested request gets no session', async () => {
    const t = makeApp({ env: { DEV_ALLOW_UNATTESTED: '' } });
    for (const platform of ['web', 'ios', 'android'] as const) {
      const challenge = ChallengeResponseSchema.parse(await readJson(await t.request(API_PATHS.challenge)));
      const response = await t.request(
        API_PATHS.session,
        jsonInit('POST', { installId: installId(), platform, challengeId: challenge.challengeId, attestation: platform === 'web' ? null : 'opaque-statement' })
      );
      await expectUnauthenticated(response);
    }
  });

  it('the bypass never works in production, even with an Env built by hand', async () => {
    const forged: Env = { ...testEnv(), nodeEnv: 'production', devAllowUnattested: true };
    expect(devBypassAllowed(forged)).toBe(false);
    expect(isAttestationAcceptable('none', forged)).toBe(false);
    expect(isAttestationAcceptable('app_attest', forged)).toBe(true);
    expect(await createAttestationPolicy({ env: forged }).decide({ platform: 'web', attestation: null, nonce: 'n' })).toEqual({ ok: false });

    const clock = new FakeClock();
    const app = createApp({ companionRoute: stubCompanionRoute(), store: new MemoryStore({ now: clock.now }), env: forged, now: clock.now, registry: async () => null });
    const challenge = ChallengeResponseSchema.parse(await readJson(await app.request(API_PATHS.challenge)));
    const response = await app.request(
      API_PATHS.session,
      jsonInit('POST', { installId: installId(), platform: 'web', challengeId: challenge.challengeId, attestation: null })
    );
    expect(response.status).toBe(401);
  });

  it('a token minted under the bypass is refused where the bypass is not allowed', async () => {
    const dev = makeApp();
    const session = await openSession(dev);
    // Same keys and the same store, but the bypass is off: the `att: none` claim is not acceptable.
    const strict = makeApp({ env: { DEV_ALLOW_UNATTESTED: '' }, store: dev.store, clock: dev.clock });
    await expectUnauthenticated(await sendReply(strict, session.token, chatRequest()));
    expect((await sendReply(dev, session.token, chatRequest())).status).toBe(200);
  });

  it('a registered verifier attests the challenge nonce and sets the att claim', async () => {
    const seen: AttestationEvidence[] = [];
    const t = makeApp({ env: { DEV_ALLOW_UNATTESTED: '' }, deps: { attestationVerifiers: { ios: accepting('key-1', seen), android: accepting('key-2') } } });
    const challenge = ChallengeResponseSchema.parse(await readJson(await t.request(API_PATHS.challenge)));
    const response = await t.request(
      API_PATHS.session,
      jsonInit('POST', { installId: installId(5), platform: 'ios', challengeId: challenge.challengeId, attestation: 'opaque-statement' })
    );
    expect(response.status).toBe(200);
    const session = SessionResponseSchema.parse(await readJson(response));
    expect(SessionClaimsSchema.parse(decodeJwt(session.token)).att).toBe('app_attest');
    expect(seen).toEqual([{ platform: 'ios', attestation: 'opaque-statement', nonce: challenge.nonce }]);
    expect((await sendReply(t, session.token, chatRequest())).status).toBe(200);

    const android = await openSession(t, { installId: installId(6), platform: 'android', attestation: 'opaque' });
    expect(SessionClaimsSchema.parse(decodeJwt(android.token)).att).toBe('play_integrity');
  });

  it('a failed, throwing or mismatched verification is never rescued by the bypass', async () => {
    const rejecting: AttestationVerifier = { verify: async () => ({ ok: false }) };
    const throwing: AttestationVerifier = {
      verify: async () => {
        throw new Error('verifier down');
      },
    };
    const wrongKind: AttestationVerifier = { verify: async () => ({ ok: true, att: 'play_integrity', keyId: 'k' }) };
    const emptyKey: AttestationVerifier = { verify: async () => ({ ok: true, att: 'app_attest', keyId: '' }) };
    for (const verifier of [rejecting, throwing, wrongKind, emptyKey]) {
      const policy = createAttestationPolicy({ env: { devAllowUnattested: true, nodeEnv: 'development' }, verifiers: { ios: verifier } });
      expect(await policy.decide({ platform: 'ios', attestation: 'statement', nonce: 'n' })).toEqual({ ok: false });
      // No attestation at all is the development case the bypass exists for.
      expect(await policy.decide({ platform: 'ios', attestation: null, nonce: 'n' })).toEqual({ ok: true, att: 'none', keyId: null });
    }
  });
});

describe('install rotation (9.9)', () => {
  it('a new install id on the same attested key revokes the old install for 24 h and inherits its counters', async () => {
    const keyOf = new Map<string, string>([
      ['statement-device-1', 'device-1'],
      ['statement-device-2', 'device-2'],
    ]);
    const verifier: AttestationVerifier = {
      verify: async ({ attestation }) => {
        const keyId = keyOf.get(attestation);
        return keyId === undefined ? { ok: false } : { ok: true, att: 'app_attest', keyId };
      },
    };
    const t = makeApp({ env: { DEV_ALLOW_UNATTESTED: '' }, deps: { attestationVerifiers: { ios: verifier } } });
    const open = (n: number, statement: string) => openSession(t, { installId: installId(n), platform: 'ios', attestation: statement });

    const old = await open(1, 'statement-device-1');
    for (let i = 0; i < 5; i += 1) {
      expect((await sendReply(t, old.token, chatRequest())).status).toBe(200);
      t.clock.advanceSeconds(11);
    }

    // Another device is not affected by any of this.
    const bystander = await open(9, 'statement-device-2');

    const rotated = await open(2, 'statement-device-1');
    await expectUnauthenticated(await sendReply(t, old.token, chatRequest()));
    await expect(open(1, 'statement-device-1')).rejects.toThrow('session failed with 401');

    // The new install continues from the old one's five turns instead of from zero.
    const reply = (await readJson(await sendReply(t, rotated.token, chatRequest()))) as { turnsLeftToday: number };
    expect(reply.turnsLeftToday).toBe(30 - 5 - 1);
    const bystanderReply = (await readJson(await sendReply(t, bystander.token, chatRequest()))) as { turnsLeftToday: number };
    expect(bystanderReply.turnsLeftToday).toBe(29);

    // The old install hash holds no counters any more.
    const oldHash = decodeJwt(old.token).sub ?? '';
    expect(t.store.keys().filter((key) => key.includes(oldHash))).toEqual([`rev:${oldHash}`]);

    // After 24 hours the revocation has run out.
    t.clock.advance(24 * HOUR + 1000);
    const again = await open(1, 'statement-device-1');
    expect((await sendReply(t, again.token, chatRequest())).status).toBe(200);
  });
});

describe('install rotation under concurrency (9.9: one live token per attested key id)', () => {
  const verifier: AttestationVerifier = { verify: async () => ({ ok: true, att: 'app_attest', keyId: 'device-1' }) };

  /** Makes the window between "read which install the key belongs to" and "write the new one" wide open. */
  class SlowKeyLookupStore extends MemoryStore {
    override async get(key: string) {
      const value = await super.get(key);
      // The answer is on its way while everybody else gets to ask the same question.
      if (key.startsWith('att:')) await new Promise((resolve) => setTimeout(resolve, 5));
      return value;
    }
  }

  it('session requests of one attested key arriving together leave one live token, and it carries the old usage', async () => {
    const clock = new FakeClock();
    const t = makeApp({ clock, store: new SlowKeyLookupStore({ now: clock.now }), env: { DEV_ALLOW_UNATTESTED: '' }, deps: { attestationVerifiers: { ios: verifier } } });
    const open = (n: number) => openSession(t, { installId: installId(n), platform: 'ios', attestation: 'statement' });
    const old = await open(1);
    for (let i = 0; i < 5; i += 1) {
      expect((await sendReply(t, old.token, chatRequest())).status).toBe(200);
      t.clock.advanceSeconds(11);
    }

    // Three new install ids at once. Without the per-key lock each of them reads install 1 as "the
    // previous install" before any of them writes: all three keep a live token, and two start from zero.
    const rotated = await Promise.all([open(2), open(3), open(4)]);
    const replies = [];
    for (const session of rotated) replies.push(await sendReply(t, session.token, chatRequest()));
    expect(replies.map((reply) => reply.status).sort()).toEqual([200, 401, 401]);
    const live = replies.find((reply) => reply.status === 200);
    expect(((await live?.json()) as { turnsLeftToday: number }).turnsLeftToday).toBe(30 - 5 - 1);
    await expectUnauthenticated(await sendReply(t, old.token, chatRequest()));
    // One install holds every counter of the day and the one live record.
    const counterOwners = new Set(t.store.keys().filter((key) => key.startsWith('t:')).map((key) => key.split(':')[2]));
    expect(counterOwners.size).toBe(1);
    expect(t.store.keys().filter((key) => key.startsWith('live:'))).toHaveLength(1);
  });
});

describe('turn signature (9.6)', () => {
  const key = new Uint8Array(Buffer.from(OTHER_KEY, 'base64url'));
  const turn = { installHash: 'install-hash', replyId: 'reply-1', line: 'Hello {{name}}, call {crisis line}.', origin: 'template' as const, cardIds: ['crisis.self_harm', 'crisis.minor'] };

  it('is base64url HMAC-SHA256 over installHash | replyId | sha256(line) | origin | cardIds', async () => {
    const sig = await signTurn(key, turn);
    const lineSha256Hex = createHash('sha256').update(turn.line, 'utf8').digest('hex');
    const expected = createHmac('sha256', key).update(turnSignatureInput({ ...turn, lineSha256Hex }), 'utf8').digest('base64url');
    expect(sig).toBe(expected);
    expect(await verifyTurn(key, turn, sig)).toBe(true);
  });

  it('fails for any change to the line, the cards, the origin, the reply id or the install', async () => {
    const sig = await signTurn(key, turn);
    expect(await verifyTurn(key, { ...turn, line: `${turn.line} ` }, sig)).toBe(false);
    expect(await verifyTurn(key, { ...turn, cardIds: ['crisis.self_harm'] }, sig)).toBe(false);
    expect(await verifyTurn(key, { ...turn, origin: 'ai' }, sig)).toBe(false);
    expect(await verifyTurn(key, { ...turn, replyId: 'reply-2' }, sig)).toBe(false);
    expect(await verifyTurn(key, { ...turn, installHash: 'another-install' }, sig)).toBe(false);
    expect(await verifyTurn(tokenKey, turn, sig)).toBe(false);
    expect(await verifyTurn(key, turn, 'not base64url!')).toBe(false);
    expect(await verifyTurn(key, turn, sig.slice(0, 20))).toBe(false);
  });

  // The signed string joins its fields with '|' and the card ids with ','. An id that held either character
  // (or was empty) would let two different turns sign the same string.
  const AMBIGUOUS_IDS = ['', 'a,b', 'a|b', 'reply 1', 'reply\n1', 'reply-1\n', 'crisis.self_harm,crisis.minor', 'r|ai|', 'ré'];

  it('signTurn refuses a reply id or a card id outside WIRE_ID_PATTERN, so no signer can produce an ambiguous signed string', async () => {
    for (const id of AMBIGUOUS_IDS) {
      expect(WIRE_ID_PATTERN.test(id), JSON.stringify(id)).toBe(false);
      await expect(signTurn(key, { ...turn, replyId: id }), JSON.stringify(id)).rejects.toThrow(TypeError);
      await expect(signTurn(key, { ...turn, cardIds: [id] }), JSON.stringify(id)).rejects.toThrow(TypeError);
      await expect(signTurn(key, { ...turn, cardIds: ['crisis.self_harm', id] }), JSON.stringify(id)).rejects.toThrow(TypeError);
      expect(hasSignableIds({ replyId: id, cardIds: [] })).toBe(false);
      expect(hasSignableIds({ replyId: 'reply-1', cardIds: [id] })).toBe(false);
    }
    // The refusal names the rule and never repeats the id it was given.
    const refusal = await signTurn(key, { ...turn, replyId: 'secret|value' }).then(
      () => null,
      (error: unknown) => error
    );
    expect(refusal).toBeInstanceOf(TypeError);
    expect(String(refusal)).toContain('WIRE_ID_PATTERN');
    expect(String(refusal)).not.toContain('secret');
  });

  it('the pairs of turns that used to share one signed string can no longer both be signed', async () => {
    // cards ['a,b'] and ['a', 'b']; no cards and one empty card; a '|' moved between the reply id and the next field.
    expect(turnSignatureInput({ ...turn, lineSha256Hex: 'x', cardIds: ['a,b'] })).toBe(turnSignatureInput({ ...turn, lineSha256Hex: 'x', cardIds: ['a', 'b'] }));
    expect(turnSignatureInput({ ...turn, lineSha256Hex: 'x', cardIds: [''] })).toBe(turnSignatureInput({ ...turn, lineSha256Hex: 'x', cardIds: [] }));
    await expect(signTurn(key, { ...turn, cardIds: ['a,b'] })).rejects.toThrow(TypeError);
    await expect(signTurn(key, { ...turn, cardIds: [''] })).rejects.toThrow(TypeError);
    expect(typeof (await signTurn(key, { ...turn, cardIds: ['a', 'b'] }))).toBe('string');
    expect(typeof (await signTurn(key, { ...turn, cardIds: [] }))).toBe('string');
  });

  it('signTurn refuses what the reply schema would reject for size: an over-long id, or more cards than a reply may carry', async () => {
    const longest = 'r'.repeat(WIRE_LIMITS.idMaxChars);
    const tooLong = 'r'.repeat(WIRE_LIMITS.idMaxChars + 1);
    const mostCards = Array.from({ length: WIRE_LIMITS.maxCardIds }, (_, index) => `card.${index}`);
    const tooManyCards = [...mostCards, 'card.extra'];
    const reply = (replyId: string, cardIds: readonly string[], sig: string) =>
      ({ v: 1, replyId, sig, origin: 'template', line: turn.line, lineId: 'self_harm.first', intent: 'none', memoryCandidate: null, cardIds, fallbackReason: 'lexicon', turnsLeftToday: null });

    // At the bounds: signed, verified, and a reply the device's schema accepts.
    const atBounds = { ...turn, replyId: longest, cardIds: [...mostCards.slice(0, -1), longest] };
    const sig = await signTurn(key, atBounds);
    expect(await verifyTurn(key, atBounds, sig)).toBe(true);
    expect(CompanionReplySchema.safeParse(reply(atBounds.replyId, atBounds.cardIds, sig)).success).toBe(true);

    // One past each bound: the schema rejects the reply, so the signer refuses to produce it and no signature verifies.
    for (const beyond of [{ ...turn, replyId: tooLong }, { ...turn, cardIds: [tooLong] }, { ...turn, cardIds: tooManyCards }]) {
      expect(CompanionReplySchema.safeParse(reply(beyond.replyId, beyond.cardIds, sig)).success).toBe(false);
      expect(hasSignableIds(beyond)).toBe(false);
      await expect(signTurn(key, beyond)).rejects.toThrow(TypeError);
      expect(await verifyTurn(key, beyond, sig)).toBe(false);
    }
    const refusal = await signTurn(key, { ...turn, replyId: tooLong }).then(
      () => null,
      (error: unknown) => error
    );
    expect(String(refusal)).toContain(String(WIRE_LIMITS.idMaxChars));
    expect(String(refusal)).toContain(String(WIRE_LIMITS.maxCardIds));
    expect(String(refusal)).not.toContain(tooLong);
  });

  it('verifyTurn answers false for such ids, even with the signature of the turn they collide with', async () => {
    const honest = await signTurn(key, { ...turn, cardIds: ['a', 'b'] });
    expect(await verifyTurn(key, { ...turn, cardIds: ['a', 'b'] }, honest)).toBe(true);
    // The same signed string, but not a turn this server could have signed.
    expect(await verifyTurn(key, { ...turn, cardIds: ['a,b'] }, honest)).toBe(false);
    const noCards = await signTurn(key, { ...turn, cardIds: [] });
    expect(await verifyTurn(key, { ...turn, cardIds: [''] }, noCards)).toBe(false);
    expect(await verifyTurn(key, { ...turn, replyId: 'reply|1' }, honest)).toBe(false);
  });

  it('every id the server signs with today fits the pattern, and the wire schemas apply the same rule', async () => {
    // Reply ids of the stub route, a uuid, base64url; the protocol's card and line ids.
    for (const id of ['stub-reply-1', '0b8f6a2e-6f0c-4c1f-9d0e-2f1c1a9b7e55', 'aW5zdGFsbC1oYXNo_-09', 'crisis.self_harm', 'safety.tonight', 'safety.stopping_now.clinician_plan', 'way_back:12']) {
      expect(hasSignableIds({ replyId: id, cardIds: [id] }), id).toBe(true);
    }
    const sig = await signTurn(key, turn);
    const companionTurn = { role: 'companion', wireText: turn.line, replyId: turn.replyId, sig, origin: turn.origin, cardIds: turn.cardIds };
    expect(WireTurnSchema.safeParse(companionTurn).success).toBe(true);
    const reply = { v: 1, replyId: turn.replyId, sig, origin: 'template', line: turn.line, lineId: 'self_harm.first', intent: 'none', memoryCandidate: null, cardIds: turn.cardIds, fallbackReason: 'lexicon', turnsLeftToday: null };
    expect(CompanionReplySchema.safeParse(reply).success).toBe(true);
    for (const id of AMBIGUOUS_IDS) {
      expect(WireTurnSchema.safeParse({ ...companionTurn, replyId: id }).success, JSON.stringify(id)).toBe(false);
      expect(WireTurnSchema.safeParse({ ...companionTurn, cardIds: [id] }).success, JSON.stringify(id)).toBe(false);
      expect(CompanionReplySchema.safeParse({ ...reply, replyId: id }).success, JSON.stringify(id)).toBe(false);
      expect(CompanionReplySchema.safeParse({ ...reply, cardIds: [id] }).success, JSON.stringify(id)).toBe(false);
    }
  });
});
