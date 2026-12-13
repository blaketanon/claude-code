// The core routes (spec 9.6, 12.7): health, remote config, crisis metrics, outcome, report, device delete,
// and CORS. Challenge and session are in auth.test.ts; the registry is in registry.test.ts.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { decodeJwt } from 'jose';
import { describe, expect, it } from 'vitest';

import { createApp } from '../../src/app.ts';

import { buildRemoteConfig } from '../../src/config/remoteConfig.ts';
import { API_PATHS } from '../../src/generated/protocol/common.ts';
import { CompanionReplySchema } from '../../src/generated/protocol/companion.ts';
import { RemoteConfigSchema, SAFE_DEFAULT_REMOTE_CONFIG } from '../../src/generated/protocol/config.ts';
import { ReportResponseSchema } from '../../src/generated/protocol/report.ts';
import type { AttestationVerifier } from '../../src/auth/attestation.ts';
import { createLimits } from '../../src/limits/installLimits.ts';
import { crisisAggregateName } from '../../src/routes/metrics.ts';
import { JsonFileStore } from '../../src/store/jsonFileStore.ts';
import { chatRequest, DEFAULT_IP, FakeClock, installId, jsonInit, makeApp, openSession, readJson, sendReply, stubCompanionRoute, T0, testEnv } from './helpers.ts';
import type { TestApp, TestAppOptions } from './helpers.ts';

const GROUPS = ['self_harm', 'medical_emergency', 'violence', 'other'] as const;
const counts = (n: Partial<Record<(typeof GROUPS)[number], number>> = {}, country = 'US', month = '2026-12') =>
  GROUPS.map((group) => ({ group, country, month, n: n[group] ?? 0 }));

describe('GET /health', () => {
  it('answers { ok: true } and touches nothing', async () => {
    const t = makeApp();
    const response = await t.request(API_PATHS.health);
    expect(response.status).toBe(200);
    expect(await readJson(response)).toEqual({ ok: true });
    expect(t.store.keys()).toEqual([]);
  });
});

describe('GET /v1/config (RemoteConfig)', () => {
  async function config(env: Record<string, string>) {
    const t = makeApp({ env });
    const response = await t.request(API_PATHS.config);
    expect(response.status).toBe(200);
    return RemoteConfigSchema.parse(await readJson(response));
  }

  it('a server with nothing configured serves "everything off"', async () => {
    expect(await config({})).toEqual(SAFE_DEFAULT_REMOTE_CONFIG);
  });

  it('needs no token and carries nothing about the caller; it is not rate limited by address', async () => {
    const t = makeApp();
    for (let i = 0; i < 50; i += 1) expect((await t.request(API_PATHS.config)).status).toBe(200);
    expect(t.store.keys()).toEqual([]);
  });

  it('serves the switch, the cleared regions, the version floor, the tightening threshold and the retention mode', async () => {
    expect(
      await config({
        AI_ENABLED: '1',
        ANTHROPIC_RETENTION_MODE: 'zdr',
        CLEARED_JURISDICTIONS: 'US-TX,GB',
        MIN_APP_VERSION: '1.4.0',
        HEAVY_DAILY_GRAMS: '56',
        OUTCOME_PING_ENABLED: '1',
      })
    ).toEqual({
      aiEnabled: true,
      clearedJurisdictions: ['US-TX', 'GB'],
      registryVersion: 0,
      minAppVersion: '1.4.0',
      heavyDailyGrams: 56,
      outcomePingEnabled: true,
      anthropicRetention: { mode: 'zdr', days: null },
    });
  });

  it('AI cannot be enabled without a retention mode in force (13.2): the switch alone serves aiEnabled false', async () => {
    expect(await config({ AI_ENABLED: '1' })).toMatchObject({ aiEnabled: false, anthropicRetention: null });
    expect(await config({ AI_ENABLED: '1', ANTHROPIC_RETENTION_MODE: 'scheduled_expiry', ANTHROPIC_RETENTION_DAYS: '30' })).toMatchObject({
      aiEnabled: false,
      anthropicRetention: null,
    });
    expect(buildRemoteConfig({ ...testEnv(), aiEnabled: true, anthropicRetention: null }, 3)).toMatchObject({ aiEnabled: false, registryVersion: 3 });
  });

  it('D21: accepted scheduled expiry is served with its days, so the consent and erase copy can say so', async () => {
    expect(
      await config({ AI_ENABLED: '1', ANTHROPIC_RETENTION_MODE: 'scheduled_expiry', ANTHROPIC_RETENTION_DAYS: '30', ANTHROPIC_EXPIRY_ACCEPTED: '1' })
    ).toMatchObject({ aiEnabled: true, anthropicRetention: { mode: 'scheduled_expiry', days: 30 } });
  });

  it('a config that would not satisfy the wire schema is replaced by "everything off"', () => {
    const broken = buildRemoteConfig({ ...testEnv(), aiEnabled: true, anthropicRetention: { mode: 'zdr', days: 30 }, clearedJurisdictions: ['US-TX'] }, 5);
    expect(broken).toEqual(SAFE_DEFAULT_REMOTE_CONFIG);
  });
});

describe('POST /v1/metrics/crisis (content-free counts)', () => {
  it('needs no token and no install id, and only adds to totals', async () => {
    const t = makeApp();
    expect((await t.request(API_PATHS.metricsCrisis, jsonInit('POST', { v: 1, counts: counts({ self_harm: 2, other: 1 }) }))).status).toBe(200);
    expect((await t.request(API_PATHS.metricsCrisis, jsonInit('POST', { v: 1, counts: counts({ self_harm: 1 }, 'GB') }), '198.51.100.20')).status).toBe(200);
    expect((await t.request(API_PATHS.metricsCrisis, jsonInit('POST', { v: 1, counts: counts({ self_harm: 3, violence: 50 }) }), '198.51.100.21')).status).toBe(200);
    expect(t.store.aggregates()).toEqual({
      'crisis:2026-12:GB:medical_emergency': 0,
      'crisis:2026-12:GB:other': 0,
      'crisis:2026-12:GB:self_harm': 1,
      'crisis:2026-12:GB:violence': 0,
      'crisis:2026-12:US:medical_emergency': 0,
      'crisis:2026-12:US:other': 1,
      'crisis:2026-12:US:self_harm': 5,
      'crisis:2026-12:US:violence': 50,
    });
    // Nothing else was kept: no report, and no key but the per-address counters (keyed hashes).
    expect(t.store.reports()).toEqual([]);
    expect(t.store.keys().every((key) => /^ip:metrics\.d:\d+:[A-Za-z0-9_-]{22}$/.test(key))).toBe(true);
    expect(JSON.stringify([t.store.keys(), t.store.aggregates(), t.logLines])).not.toContain('198.51.100');
    expect(t.logLines.every((line) => line.installHash === null)).toBe(true);
  });

  it('an all-zero report does exactly the same work as a non-zero one', async () => {
    const zero = makeApp();
    const some = makeApp();
    const a = await zero.request(API_PATHS.metricsCrisis, jsonInit('POST', { v: 1, counts: counts() }));
    const b = await some.request(API_PATHS.metricsCrisis, jsonInit('POST', { v: 1, counts: counts({ self_harm: 9, violence: 3 }) }));
    expect(a.status).toBe(b.status);
    expect(await a.text()).toBe(await b.text());
    expect([...a.headers].sort()).toEqual([...b.headers].sort());
    expect(zero.store.aggregateWrites()).toBe(4);
    expect(some.store.aggregateWrites()).toBe(4);
    expect(Object.keys(zero.store.aggregates())).toEqual(Object.keys(some.store.aggregates()));
    expect(zero.logLines.map(({ requestId: _id, ...rest }) => rest)).toEqual(some.logLines.map(({ requestId: _id, ...rest }) => rest));
  });

  it('a week that spans two months or countries is accepted (up to 16 entries)', async () => {
    const t = makeApp();
    const body = { v: 1, counts: [...counts({ other: 1 }, 'US', '2026-11'), ...counts({ other: 2 }, 'US', '2026-12'), ...counts({}, 'CA', '2026-12')] };
    expect((await t.request(API_PATHS.metricsCrisis, jsonInit('POST', body))).status).toBe(200);
    expect(t.store.aggregates()).toMatchObject({ 'crisis:2026-11:US:other': 1, 'crisis:2026-12:US:other': 2, 'crisis:2026-12:CA:other': 0 });
  });

  it('months outside a plausible window are filed under "other", so a client cannot mint unlimited totals', () => {
    const name = (month: string) => crisisAggregateName({ group: 'other', country: 'ZZ', month }, T0);
    expect(name('2026-12')).toBe('crisis:2026-12:ZZ:other');
    expect(name('2027-01')).toBe('crisis:2027-01:ZZ:other');
    expect(name('2025-12')).toBe('crisis:2025-12:ZZ:other');
    expect(name('2025-11')).toBe('crisis:other:ZZ:other');
    expect(name('2027-02')).toBe('crisis:other:ZZ:other');
    expect(name('1999-01')).toBe('crisis:other:ZZ:other');
    expect(name('9999-12')).toBe('crisis:other:ZZ:other');
  });
});

describe('POST /v1/metrics/outcome', () => {
  it('returns 403 outcome_disabled unless outcomePingEnabled (gate G9), whatever is sent', async () => {
    const t = makeApp();
    for (const body of [{}, { goalDays: 5 }, 'text']) {
      const response = await t.request(API_PATHS.metricsOutcome, jsonInit('POST', body));
      expect(response.status).toBe(403);
      expect(await readJson(response)).toEqual({ error: { code: 'outcome_disabled' } });
    }
    expect(t.store.keys()).toEqual([]);
    expect(t.store.aggregates()).toEqual({});
  });

  it('when enabled it accepts only an empty object and stores nothing: v1 defines no outcome payload', async () => {
    const t = makeApp({ env: { OUTCOME_PING_ENABLED: '1' } });
    expect((await t.request(API_PATHS.metricsOutcome, jsonInit('POST', {}))).status).toBe(200);
    expect((await t.request(API_PATHS.metricsOutcome, jsonInit('POST', { goalDays: 5 }))).status).toBe(400);
    expect(t.store.aggregates()).toEqual({});
    expect(t.store.reports()).toEqual([]);
  });
});

describe('POST /v1/report', () => {
  async function realReply(t: TestApp, token: string) {
    return CompanionReplySchema.parse(await readJson(await sendReply(t, token, chatRequest({ text: 'my message before it' }))));
  }

  it('requires a token', async () => {
    const t = makeApp();
    const response = await t.request(API_PATHS.report, jsonInit('POST', { v: 1, kind: 'adverse_event', text: 'x' }));
    expect(response.status).toBe(401);
    expect(t.store.reports()).toEqual([]);
  });

  it('stores an AI line with a random id, the day only and NO install hash; a line this server signed is verified', async () => {
    const t = makeApp();
    const session = await openSession(t);
    const installHash = String(decodeJwt(session.token).sub);
    const reply = await realReply(t, session.token);
    const body = {
      v: 1,
      kind: 'ai_line',
      surface: 'talk',
      reason: 'unsafe_or_wrong',
      replyId: reply.replyId,
      sig: reply.sig,
      origin: reply.origin,
      line: reply.line,
      lineId: reply.lineId,
      cardIds: reply.cardIds,
      userText: 'my message before it',
    };
    const response = await t.request(API_PATHS.report, jsonInit('POST', body, session.token));
    expect(response.status).toBe(200);
    const { reportId } = ReportResponseSchema.parse(await readJson(response));
    expect(reportId).toMatch(/^[A-Za-z0-9_-]{22}$/);

    expect(t.store.reports()).toEqual([
      {
        reportId,
        day: '2026-12-13',
        kind: 'ai_line',
        verified: true,
        body: { surface: 'talk', reason: 'unsafe_or_wrong', replyId: reply.replyId, origin: 'ai', line: reply.line, lineId: null, cardIds: [], userText: 'my message before it' },
      },
    ]);
    const stored = JSON.stringify(t.store.reports());
    expect(stored).not.toContain(installHash);
    expect(stored).not.toContain(session.installId);
    expect(stored).not.toContain(reply.sig);
    expect(stored).not.toContain(DEFAULT_IP);
    expect(t.store.aggregates()).toEqual({ 'reports:ai_line': 1, 'reports:ai_line:talk:unsafe_or_wrong': 1 });

    // A second report gets a different id.
    const again = ReportResponseSchema.parse(await readJson(await t.request(API_PATHS.report, jsonInit('POST', body, session.token))));
    expect(again.reportId).not.toBe(reportId);
  });

  it('a line that was altered, or signed for another install, is stored as unverified - never rejected', async () => {
    const t = makeApp();
    const session = await openSession(t);
    const other = await openSession(t, { installId: installId(8) });
    const reply = await realReply(t, session.token);
    const base = { v: 1, kind: 'ai_line', surface: 'talk', reason: 'other', replyId: reply.replyId, sig: reply.sig, origin: reply.origin, lineId: null, cardIds: [], userText: null };
    expect((await t.request(API_PATHS.report, jsonInit('POST', { ...base, line: `${reply.line} (edited)` }, session.token))).status).toBe(200);
    expect((await t.request(API_PATHS.report, jsonInit('POST', { ...base, line: reply.line }, other.token))).status).toBe(200);
    expect((await t.request(API_PATHS.report, jsonInit('POST', { ...base, line: reply.line, sig: 'not-a-signature' }, session.token))).status).toBe(200);
    expect(t.store.reports().map((report) => report.verified)).toEqual([false, false, false]);
  });

  it('a saved weekly postcard has no signature: accepted and stored as unverified, with no user message', async () => {
    const t = makeApp();
    const session = await openSession(t);
    const body = { v: 1, kind: 'ai_line', surface: 'weekly_postcard', reason: 'felt_judged', replyId: 'postcard-1', sig: null, origin: 'ai', line: 'A postcard line.', lineId: null, cardIds: [], userText: null };
    expect((await t.request(API_PATHS.report, jsonInit('POST', body, session.token))).status).toBe(200);
    expect(t.store.reports()[0]).toMatchObject({ kind: 'ai_line', verified: false, body: { surface: 'weekly_postcard', userText: null } });
  });

  it('stores adverse events and diagnostics as sent, and nothing more', async () => {
    const t = makeApp();
    const session = await openSession(t);
    await t.request(API_PATHS.report, jsonInit('POST', { v: 1, kind: 'adverse_event', text: 'The app told me something that worried me.' }, session.token));
    await t.request(
      API_PATHS.report,
      jsonInit('POST', { v: 1, kind: 'diagnostics', records: [{ name: 'TypeError', frames: ['at render (Home.tsx:10)'], appVersion: '1.0.0', route: '/(tabs)' }] }, session.token)
    );
    expect(t.store.reports().map(({ reportId: _id, ...rest }) => rest)).toEqual([
      { day: '2026-12-13', kind: 'adverse_event', verified: null, body: { text: 'The app told me something that worried me.' } },
      { day: '2026-12-13', kind: 'diagnostics', verified: null, body: { records: [{ name: 'TypeError', frames: ['at render (Home.tsx:10)'], appVersion: '1.0.0', route: '/(tabs)' }] } },
    ]);
    expect(t.store.aggregates()).toEqual({ 'reports:adverse_event': 1, 'reports:diagnostics': 1 });
  });
});

describe('DELETE /v1/device (R-ERASE-1, server side)', () => {
  async function prepared() {
    const t = makeApp();
    const session = await openSession(t);
    const installHash = String(decodeJwt(session.token).sub);
    const bystander = await openSession(t, { installId: installId(9) });
    for (const token of [session.token, bystander.token]) {
      await sendReply(t, token, chatRequest());
      await sendReply(t, token, chatRequest({ crisisActive: true }));
    }
    const reportIds: string[] = [];
    for (const token of [session.token, session.token, bystander.token]) {
      const response = await t.request(API_PATHS.report, jsonInit('POST', { v: 1, kind: 'adverse_event', text: 'a report' }, token));
      reportIds.push(ReportResponseSchema.parse(await readJson(response)).reportId);
    }
    return { t, session, bystander, installHash, reportIds };
  }

  it('requires a token', async () => {
    const t = makeApp();
    expect((await t.request(API_PATHS.device, jsonInit('DELETE', { reportIds: [] }))).status).toBe(401);
  });

  it('drops the install’s counters and the listed reports, and nothing of anyone else', async () => {
    const { t, session, bystander, installHash, reportIds } = await prepared();
    const bystanderHash = String(decodeJwt(bystander.token).sub);
    const limits = createLimits({ store: t.store, config: t.env.limits, now: t.clock.now });
    expect(await limits.usage(installHash)).toMatchObject({ turns: { chat: 1 }, crisisRequests: 1 });
    expect(t.store.keys().some((key) => key.includes(installHash))).toBe(true);

    const [mine1, mine2, theirs] = reportIds;
    const response = await t.request(API_PATHS.device, jsonInit('DELETE', { reportIds: [mine1, mine2, 'unknown-report-id', '../../etc/passwd'] }, session.token));
    expect(response.status).toBe(200);
    expect(await readJson(response)).toEqual({ ok: true });

    // Not one key that names the install is left: counters, buckets, session state.
    expect(t.store.keys().filter((key) => key.includes(installHash))).toEqual([]);
    expect(await limits.usage(installHash)).toMatchObject({ turns: { chat: 0 }, spendUsd: 0, crisisRequests: 0, crisisSpendUsd: 0 });
    expect(t.store.reports().map((report) => report.reportId)).toEqual([theirs]);

    // The other install is untouched.
    expect(await limits.usage(bystanderHash)).toMatchObject({ turns: { chat: 1 }, crisisRequests: 1 });
    expect((await sendReply(t, bystander.token, chatRequest())).status).toBe(200);
  });

  it('ends the session: the token no longer works', async () => {
    const { t, session } = await prepared();
    await t.request(API_PATHS.device, jsonInit('DELETE', { reportIds: [] }, session.token));
    expect((await sendReply(t, session.token, chatRequest())).status).toBe(401);
    expect((await t.request(API_PATHS.device, jsonInit('DELETE', { reportIds: [] }, session.token))).status).toBe(401);
  });

  it('under the development bypass there is no attested key to remember: a new session starts over (development only)', async () => {
    const { t, session } = await prepared();
    await t.request(API_PATHS.device, jsonInit('DELETE', { reportIds: [] }, session.token));
    // Nothing at all is kept about the erased install, not even a tombstone.
    expect(t.store.keys().filter((key) => key.startsWith('e:'))).toEqual([]);
    const fresh = await openSession(t, { installId: session.installId });
    const reply = CompanionReplySchema.parse(await readJson(await sendReply(t, fresh.token, chatRequest())));
    expect(reply.turnsLeftToday).toBe(29);
  });

  it('a report id is a capability: an install can only delete the reports whose ids it holds', async () => {
    const { t, session, reportIds } = await prepared();
    const theirs = reportIds[2] ?? '';
    await t.request(API_PATHS.device, jsonInit('DELETE', { reportIds: [] }, session.token));
    expect(t.store.reports()).toHaveLength(3);
    expect(t.store.reports().map((report) => report.reportId)).toContain(theirs);
  });

  it('under zdr and scheduled_expiry there is nothing to call at the provider', async () => {
    for (const env of [
      { ANTHROPIC_RETENTION_MODE: 'zdr' },
      { ANTHROPIC_RETENTION_MODE: 'scheduled_expiry', ANTHROPIC_RETENTION_DAYS: '30', ANTHROPIC_EXPIRY_ACCEPTED: '1' },
    ]) {
      let called = 0;
      const t = makeApp({ env, deps: { providerDelete: async () => void (called += 1) } });
      const session = await openSession(t);
      expect((await t.request(API_PATHS.device, jsonInit('DELETE', { reportIds: [] }, session.token))).status).toBe(200);
      expect(called).toBe(0);
    }
  });

  it('under provider_delete the provider is asked; without a working mechanism the call is not acknowledged, but everything local is still deleted', async () => {
    const env = { ANTHROPIC_RETENTION_MODE: 'provider_delete', ANTHROPIC_RETENTION_DAYS: '30' };
    const asked: string[] = [];
    const wired = makeApp({ env, deps: { providerDelete: async (installHash) => void asked.push(installHash) } });
    const session = await openSession(wired);
    expect((await wired.request(API_PATHS.device, jsonInit('DELETE', { reportIds: [] }, session.token))).status).toBe(200);
    expect(asked).toEqual([String(decodeJwt(session.token).sub)]);

    for (const deps of [{}, { providerDelete: async () => Promise.reject(new Error('provider down')) }]) {
      const t = makeApp({ env, deps });
      const s = await openSession(t);
      await sendReply(t, s.token, chatRequest());
      const response = await t.request(API_PATHS.device, jsonInit('DELETE', { reportIds: [] }, s.token));
      expect(response.status).toBe(503);
      expect(await readJson(response)).toEqual({ error: { code: 'unavailable' } });
      expect(t.store.keys().filter((key) => key.includes(String(decodeJwt(s.token).sub)))).toEqual([]);
    }
  });
});

describe('DELETE /v1/device is not a reset button for the per-install caps (9.9 "Install rotation", decision D24)', () => {
  // One genuine device = one attested key, however many install ids it presents and however often it erases.
  const verifier: AttestationVerifier = {
    verify: async ({ attestation }) => {
      const keyId = /^statement-(device-\d)$/.exec(attestation)?.[1];
      return keyId === undefined ? { ok: false } : { ok: true, att: 'app_attest', keyId };
    },
  };
  const attested = (options: TestAppOptions = {}) =>
    makeApp({ ...options, env: { DEV_ALLOW_UNATTESTED: '', ...options.env }, deps: { attestationVerifiers: { ios: verifier } } });
  const open = (t: TestApp, n: number, device = 1) => openSession(t, { installId: installId(n), platform: 'ios', attestation: `statement-device-${device}` });
  const erase = async (t: TestApp, token: string) => expect((await t.request(API_PATHS.device, jsonInit('DELETE', { reportIds: [] }, token))).status).toBe(200);

  /** Chats until the server stops answering from the model; resolves how many model replies that was. */
  async function chatUntilRefused(t: TestApp, token: string, crisisActive: boolean, most = 40): Promise<number> {
    let answered = 0;
    for (let i = 0; i < most; i += 1) {
      const response = await sendReply(t, token, chatRequest({ crisisActive }));
      t.clock.advanceSeconds(10);
      if (response.status === 429) break;
      expect(response.status).toBe(200);
      if (CompanionReplySchema.parse(await readJson(response)).origin !== 'ai') break;
      answered += 1;
    }
    return answered;
  }

  it('session -> chat to the cap -> erase, again and again with a new install id each time: one allowance, not one per cycle', async () => {
    // $0.05 a reply: the $0.75 cap is 15 replies.
    const t = attested({ costUsd: 0.05 });
    const rounds: number[] = [];
    for (let round = 0; round < 4; round += 1) {
      const session = await open(t, round + 1);
      rounds.push(await chatUntilRefused(t, session.token, false));
      await erase(t, session.token);
    }
    expect(rounds).toEqual([15, 0, 0, 0]);
    expect(t.modelCalls()).toBe(15);
  });

  it('the same with the same install id every time', async () => {
    const t = attested({ costUsd: 0.05 });
    const rounds: number[] = [];
    for (let round = 0; round < 3; round += 1) {
      const session = await open(t, 1);
      rounds.push(await chatUntilRefused(t, session.token, false));
      await erase(t, session.token);
    }
    expect(rounds).toEqual([15, 0, 0]);
  });

  it('the crisis ceilings survive an erase too: $3.00 a day for the device, not $3.00 per cycle', async () => {
    // $0.50 a reply: the crisis ceiling of $3.00 is 6 replies.
    const t = attested({ costUsd: 0.5 });
    const limits = createLimits({ store: t.store, config: t.env.limits, now: t.clock.now });
    const rounds: number[] = [];
    for (let round = 0; round < 3; round += 1) {
      const session = await open(t, round + 1);
      rounds.push(await chatUntilRefused(t, session.token, true));
      // Past the ceiling the answer is still a template, never an error.
      expect((await sendReply(t, session.token, chatRequest({ crisisActive: true }))).status).toBe(200);
      await erase(t, session.token);
    }
    expect(rounds).toEqual([6, 0, 0]);
    expect(await limits.globalSpendUsd()).toBeCloseTo(3, 9);
  });

  it('the turn counters and the crisis request counter continue from the old usage', async () => {
    const t = attested({ env: { CRISIS_DAILY_REQUEST_CAP: '40' } });
    const limits = createLimits({ store: t.store, config: t.env.limits, now: t.clock.now });
    const first = await open(t, 1);
    for (let i = 0; i < 5; i += 1) {
      expect((await sendReply(t, first.token, chatRequest())).status).toBe(200);
      t.clock.advanceSeconds(10);
    }
    for (let i = 0; i < 7; i += 1) {
      expect((await sendReply(t, first.token, chatRequest({ crisisActive: true }))).status).toBe(200);
      t.clock.advanceSeconds(10);
    }
    const firstHash = String(decodeJwt(first.token).sub);
    const usedBefore = await limits.usage(firstHash);
    expect(usedBefore).toMatchObject({ turns: { chat: 5 }, crisisRequests: 7 });
    await erase(t, first.token);

    const second = await open(t, 2);
    const secondHash = String(decodeJwt(second.token).sub);
    expect(await limits.usage(secondHash)).toEqual(usedBefore);
    const reply = CompanionReplySchema.parse(await readJson(await sendReply(t, second.token, chatRequest())));
    expect(reply.turnsLeftToday).toBe(30 - 5 - 1);
    // 40 requests a day in this test: 6 ordinary and 7 crisis are used, 27 crisis requests are left.
    t.clock.advanceSeconds(10);
    expect(await chatUntilRefused(t, second.token, true, 60)).toBe(27);
  });

  it('everything keyed to the install hash is deleted; what is kept names no install, is numbers only and ends with the day', async () => {
    const t = attested();
    const session = await open(t, 1);
    const installHash = String(decodeJwt(session.token).sub);
    await sendReply(t, session.token, chatRequest());
    await sendReply(t, session.token, chatRequest({ crisisActive: true }));
    expect(t.store.keys().some((key) => key.includes(installHash))).toBe(true);
    await erase(t, session.token);

    // 12.7 "drops per-install counters": no key holds the install hash, and no value does either.
    expect(t.store.keys().filter((key) => key.includes(installHash))).toEqual([]);
    const kept = t.store.keys().filter((key) => !key.startsWith('ip:') && !key.startsWith('chu:') && !key.startsWith('g:'));
    expect(kept.length).toBeGreaterThan(0);
    for (const key of kept) {
      expect(key).toMatch(/^e:2026-12-13:[A-Za-z0-9_-]{43}:(chat|arrival_note|weekly_postcard|spend|crisis_requests|crisis_spend)$/);
      expect(typeof (await t.store.get(key))).toBe('number');
    }
    for (const key of t.store.keys()) {
      expect(JSON.stringify(await t.store.get(key))).not.toContain(installHash);
      expect(key).not.toContain(session.installId);
      // The attested key id itself is never stored, only a keyed hash of it.
      expect(key).not.toContain('device-1');
    }
    // The attested key no longer points at any install.
    expect(t.store.keys().filter((key) => key.startsWith('att:') || key.startsWith('live:') || key.startsWith('rev:'))).toEqual([]);

    // An hour after the UTC day ends nothing of it is left, with or without a new session.
    t.clock.ms = Date.UTC(2026, 11, 14, 1, 0, 0);
    expect(t.store.keys().filter((key) => key.startsWith('e:'))).toEqual([]);
  });

  it('the next UTC day the allowance is back, and another device is never affected', async () => {
    const t = attested({ costUsd: 0.05 });
    const mine = await open(t, 1);
    expect(await chatUntilRefused(t, mine.token, false)).toBe(15);
    await erase(t, mine.token);

    // A second device (another attested key) has its own allowance, before and after the first one erased.
    const theirs = await open(t, 9, 2);
    expect(await chatUntilRefused(t, theirs.token, false)).toBe(15);

    t.clock.advance(24 * 60 * 60 * 1000);
    const nextDay = await open(t, 2);
    expect(await chatUntilRefused(t, nextDay.token, false)).toBe(15);
  });

  it('once the key has opened a session again, the tombstone is gone: the numbers live under the new install only', async () => {
    const t = attested();
    const first = await open(t, 1);
    await sendReply(t, first.token, chatRequest());
    await erase(t, first.token);
    expect(t.store.keys().filter((key) => key.startsWith('e:'))).toHaveLength(2);
    const second = await open(t, 2);
    expect(t.store.keys().filter((key) => key.startsWith('e:'))).toEqual([]);
    // Erasing the new install parks the same numbers again, no more.
    await erase(t, second.token);
    const third = await open(t, 3);
    const reply = CompanionReplySchema.parse(await readJson(await sendReply(t, third.token, chatRequest())));
    expect(reply.turnsLeftToday).toBe(28);
  });

  it('on the file store: after the erase no file under DATA_DIR holds the install hash, and the device still continues from its usage', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dawnling-erase-'));
    try {
      const clock = new FakeClock();
      const store = new JsonFileStore(dir, { now: clock.now, sweepEveryMs: 0 });
      const env = testEnv({ DEV_ALLOW_UNATTESTED: '' });
      const app = createApp({
        companionRoute: stubCompanionRoute(),
        store,
        env,
        now: clock.now,
        registry: async () => null,
        attestationVerifiers: { ios: verifier },
        logger: { request: () => {}, aggregate: () => {}, fault: () => {}, pendingRequests: () => 0 },
      });
      const send = (path: string, init?: RequestInit) => Promise.resolve(app.request(path, init, { incoming: { socket: { remoteAddress: DEFAULT_IP } } }));
      const session = async (n: number) => {
        const { challengeId } = (await (await send(API_PATHS.challenge)).json()) as { challengeId: string };
        const response = await send(API_PATHS.session, jsonInit('POST', { installId: installId(n), platform: 'ios', challengeId, attestation: 'statement-device-1' }));
        expect(response.status).toBe(200);
        return ((await response.json()) as { token: string }).token;
      };
      const onDisk = () => ['kv.jsonl', 'reports.jsonl', 'aggregates.json'].map((name) => readFileSync(join(dir, name), 'utf8')).join('\n');

      const first = await session(1);
      const installHash = String(decodeJwt(first).sub);
      for (const crisisActive of [false, false, true]) {
        expect((await send(API_PATHS.companionReply, jsonInit('POST', chatRequest({ crisisActive }), first))).status).toBe(200);
        clock.advanceSeconds(10);
      }
      const reported = await send(API_PATHS.report, jsonInit('POST', { v: 1, kind: 'adverse_event', text: 'WORDS OF THE REPORT' }, first));
      const { reportId } = ReportResponseSchema.parse(await reported.json());
      expect(onDisk()).toContain(installHash);
      expect(onDisk()).toContain('WORDS OF THE REPORT');

      expect((await send(API_PATHS.device, jsonInit('DELETE', { reportIds: [reportId] }, first))).status).toBe(200);
      expect(onDisk()).not.toContain(installHash);
      expect(onDisk()).not.toContain('WORDS OF THE REPORT');
      expect(onDisk()).not.toContain(installId(1));

      // The same device again, under a new install id: two ordinary turns and one crisis request are already used.
      const second = await session(2);
      const reply = CompanionReplySchema.parse(await (await send(API_PATHS.companionReply, jsonInit('POST', chatRequest(), second))).json());
      expect(reply.turnsLeftToday).toBe(30 - 2 - 1);
      const limits = createLimits({ store, config: env.limits, now: clock.now });
      expect(await limits.usage(String(decodeJwt(second).sub))).toMatchObject({ turns: { chat: 3 }, crisisRequests: 1 });
      store.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('an erase racing a session request of the same key loses nothing: whichever runs first, the usage ends up with the new install', async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const t = attested();
      const limits = createLimits({ store: t.store, config: t.env.limits, now: t.clock.now });
      const old = await open(t, 1);
      const oldHash = String(decodeJwt(old.token).sub);
      for (let i = 0; i < 4; i += 1) {
        await sendReply(t, old.token, chatRequest());
        t.clock.advanceSeconds(10);
      }
      const [erased, reopened] = await Promise.all([t.request(API_PATHS.device, jsonInit('DELETE', { reportIds: [] }, old.token)), open(t, 2)]);
      // The erase is acknowledged, or it found its token already dead because the rotation got there first.
      expect([200, 401]).toContain(erased.status);
      expect((await limits.usage(String(decodeJwt(reopened.token).sub))).turns.chat).toBe(4);
      expect((await limits.usage(oldHash)).turns.chat).toBe(0);
      expect(t.store.keys().filter((key) => key.startsWith('e:'))).toEqual([]);
    }
  });
});

describe('CORS (ALLOWED_ORIGINS)', () => {
  const ORIGIN = 'http://localhost:8081';

  it('answers the configured origins and no other', async () => {
    const t = makeApp({ env: { ALLOWED_ORIGINS: `${ORIGIN},http://127.0.0.1:4173` } });
    const allowed = await t.request(API_PATHS.config, { headers: { origin: ORIGIN } });
    expect(allowed.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(allowed.headers.get('access-control-allow-credentials')).toBeNull();
    const second = await t.request(API_PATHS.config, { headers: { origin: 'http://127.0.0.1:4173' } });
    expect(second.headers.get('access-control-allow-origin')).toBe('http://127.0.0.1:4173');
    for (const origin of ['http://evil.example', 'http://localhost:8082', 'https://localhost:8081', 'null']) {
      const refused = await t.request(API_PATHS.config, { headers: { origin } });
      expect(refused.headers.get('access-control-allow-origin')).toBeNull();
    }
    // Error responses to an allowed origin are readable by it too.
    const error = await t.request(API_PATHS.companionReply, { method: 'POST', headers: { origin: ORIGIN } });
    expect(error.status).toBe(401);
    expect(error.headers.get('access-control-allow-origin')).toBe(ORIGIN);
  });

  it('answers a preflight for the methods and headers the app uses', async () => {
    const t = makeApp({ env: { ALLOWED_ORIGINS: ORIGIN } });
    const preflight = await t.request(API_PATHS.device, {
      method: 'OPTIONS',
      headers: { origin: ORIGIN, 'access-control-request-method': 'DELETE', 'access-control-request-headers': 'authorization,content-type' },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(preflight.headers.get('access-control-allow-methods')).toBe('GET,POST,DELETE,OPTIONS');
    expect(preflight.headers.get('access-control-allow-headers')).toBe('Authorization,Content-Type');
    const stranger = await t.request(API_PATHS.device, { method: 'OPTIONS', headers: { origin: 'http://evil.example', 'access-control-request-method': 'DELETE' } });
    expect(stranger.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('with no origins configured (production) there are no CORS headers at all', async () => {
    const t = makeApp();
    const response = await t.request(API_PATHS.config, { headers: { origin: ORIGIN } });
    expect(response.status).toBe(200);
    expect([...response.headers.keys()].filter((name) => name.startsWith('access-control'))).toEqual([]);
    const preflight = await t.request(API_PATHS.config, { method: 'OPTIONS', headers: { origin: ORIGIN, 'access-control-request-method': 'GET' } });
    expect(preflight.status).toBe(404);
    expect([...preflight.headers.keys()].filter((name) => name.startsWith('access-control'))).toEqual([]);
  });
});
