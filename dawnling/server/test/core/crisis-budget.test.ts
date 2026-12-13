// The crisis-budget suite (spec 9.9 "Required tests for this section", decision D24, R-FLAG-3), run against
// the core with a stub companion route. The same five cases run again in test/claude/crisis-budget.test.ts
// (server-claude) through the real pipeline with a mocked model.
//
// "Model-origin reply" here means the stub's pretend model was reached: `origin: 'ai'`.
import { decodeJwt } from 'jose';
import { describe, expect, it } from 'vitest';

import { signTurn } from '../../src/auth/turnSignature.ts';
import { ApiErrorBodySchema, CompanionReplySchema } from '../../src/generated/protocol/companion.ts';
import type { CompanionReply, CompanionRequest } from '../../src/generated/protocol/companion.ts';
import { CRISIS_CARD_IDS, isCrisisRequest, isCrisisTemplateTurn } from '../../src/limits/crisis.ts';
import { createLimits } from '../../src/limits/installLimits.ts';
import type { Limits } from '../../src/limits/installLimits.ts';
import { limitKeys, usdToMicros, utcDay } from '../../src/limits/keys.ts';
import { chatRequest, makeApp, noteRequest, openSession, readJson, sendReply } from './helpers.ts';
import type { TestApp, TestAppOptions } from './helpers.ts';

/** 12 a minute is one request every five seconds. */
const CRISIS_PACE_SEC = 5;
const ORDINARY_PACE_SEC = 10;

interface Scenario {
  t: TestApp;
  token: string;
  installHash: string;
  limits: Limits;
}

async function scenario(options: TestAppOptions = {}): Promise<Scenario> {
  const t = makeApp(options);
  const session = await openSession(t);
  const installHash = decodeJwt(session.token).sub ?? '';
  const limits = createLimits({ store: t.store, config: t.env.limits, now: t.clock.now });
  return { t, token: session.token, installHash, limits };
}

async function reply(s: Scenario, request: CompanionRequest): Promise<CompanionReply> {
  const response = await sendReply(s.t, s.token, request);
  expect(response.status).toBe(200);
  return CompanionReplySchema.parse(await readJson(response));
}

async function crisisConversation(s: Scenario, turns: number): Promise<CompanionReply[]> {
  const replies: CompanionReply[] = [];
  for (let i = 0; i < turns; i += 1) {
    replies.push(await reply(s, chatRequest({ crisisActive: true, text: `message ${i + 1}` })));
    s.t.clock.advanceSeconds(CRISIS_PACE_SEC);
  }
  return replies;
}

async function setGlobalSpend(s: Scenario, usd: number): Promise<void> {
  const key = limitKeys.globalSpend(utcDay(s.t.clock.now()));
  await s.t.store.del(key);
  await s.t.store.incr(key, usdToMicros(usd));
}

describe('crisis budget (9.9 required tests)', () => {
  it('9.9 (1): a 40-turn chat in one day with crisisActive, paced inside the bucket, gets 40 model-origin replies and never budget_exhausted', async () => {
    const s = await scenario();
    const replies = await crisisConversation(s, 40);
    expect(replies).toHaveLength(40);
    for (const r of replies) {
      expect(r.origin).toBe('ai');
      expect(r.fallbackReason).toBeNull();
      // null while the crisis exemption applies.
      expect(r.turnsLeftToday).toBeNull();
    }
    expect(s.t.modelCalls()).toBe(40);
    // The ordinary allowance of 30 was not what carried the conversation: its turn and spend counters are untouched.
    expect(await s.limits.usage(s.installHash)).toMatchObject({ turns: { chat: 0 }, crisisRequests: 40, spendUsd: 0 });
  });

  it('9.9 (2): the same with the per-install spend counter already at $0.75', async () => {
    const s = await scenario();
    await s.limits.recordSpend({ installHash: s.installHash, crisis: false, usd: 0.75 });
    // An ordinary request is over budget...
    const ordinary = await sendReply(s.t, s.token, chatRequest());
    expect(ordinary.status).toBe(429);
    expect(ApiErrorBodySchema.parse(await readJson(ordinary)).error.code).toBe('budget_exhausted');
    // ...a crisis conversation is not.
    const replies = await crisisConversation(s, 40);
    expect(replies.every((r) => r.origin === 'ai' && r.fallbackReason === null)).toBe(true);
    expect(s.t.modelCalls()).toBe(40);
  });

  it('9.9 (2b): and with the daily chat turns already used up', async () => {
    const s = await scenario({ env: { DAILY_CHAT_TURNS: '3' } });
    for (let i = 0; i < 3; i += 1) {
      expect((await reply(s, chatRequest())).origin).toBe('ai');
      s.t.clock.advanceSeconds(ORDINARY_PACE_SEC);
    }
    expect((await sendReply(s.t, s.token, chatRequest())).status).toBe(429);
    const replies = await crisisConversation(s, 40);
    expect(replies.every((r) => r.origin === 'ai')).toBe(true);
  });

  it('9.9 (3): the 201st crisis request of a day returns HTTP 200 with a template, not an error', async () => {
    const s = await scenario({ costUsd: 0.001 });
    const replies = await crisisConversation(s, 200);
    expect(replies.every((r) => r.origin === 'ai')).toBe(true);
    const past = await reply(s, chatRequest({ crisisActive: true }));
    expect(past).toMatchObject({ origin: 'template', lineId: 'generic.safe', fallbackReason: 'breaker', turnsLeftToday: null });
    expect(s.t.modelCalls()).toBe(200);
    // It stays a template for the rest of the day, and a model reply again the next day.
    s.t.clock.advanceSeconds(CRISIS_PACE_SEC);
    expect((await reply(s, chatRequest({ crisisActive: true }))).origin).toBe('template');
    s.t.clock.advance(24 * 60 * 60 * 1000);
    const next = await scenario({ store: s.t.store, clock: s.t.clock });
    expect((await reply(next, chatRequest({ crisisActive: true }))).origin).toBe('ai');
  });

  it('9.9 (3b): past the crisis spend ceiling of $3.00 the answer is a template, not an error', async () => {
    const s = await scenario({ costUsd: 0.5 });
    const replies = await crisisConversation(s, 6);
    expect(replies.every((r) => r.origin === 'ai')).toBe(true);
    expect((await s.limits.usage(s.installHash)).crisisSpendUsd).toBeCloseTo(3, 9);
    const past = await reply(s, chatRequest({ crisisActive: true }));
    expect(past).toMatchObject({ origin: 'template', fallbackReason: 'breaker', turnsLeftToday: null });
    expect(s.t.modelCalls()).toBe(6);
    // Crisis spend never touched the ordinary $0.75 allowance.
    expect((await s.limits.usage(s.installHash)).spendUsd).toBe(0);
  });

  it('9.9 (4): with the global cap reached and the crisis reserve available, a crisis request still gets a model reply and an ordinary request gets the breaker template', async () => {
    const s = await scenario();
    await setGlobalSpend(s, 50);
    const crisis = await reply(s, chatRequest({ crisisActive: true }));
    expect(crisis).toMatchObject({ origin: 'ai', fallbackReason: null });
    const ordinary = await reply(s, chatRequest());
    expect(ordinary).toMatchObject({ origin: 'template', lineId: 'generic.safe', fallbackReason: 'breaker' });
    expect(s.t.modelCalls()).toBe(1);
    // What the crisis reply cost came out of the reserve.
    expect(await s.limits.globalSpendUsd()).toBeCloseTo(50.013, 9);
  });

  it('9.9 (5): with the cap and the reserve both exhausted, a crisis request gets HTTP 200 and a template', async () => {
    const s = await scenario();
    await setGlobalSpend(s, 75);
    const crisis = await reply(s, chatRequest({ crisisActive: true }));
    expect(crisis).toMatchObject({ origin: 'template', lineId: 'generic.safe', fallbackReason: 'breaker', turnsLeftToday: null });
    const ordinary = await reply(s, chatRequest());
    expect(ordinary).toMatchObject({ origin: 'template', fallbackReason: 'breaker' });
    expect(s.t.modelCalls()).toBe(0);
    // One cent below the end of the reserve a crisis request is still answered by the model.
    await setGlobalSpend(s, 74.99);
    s.t.clock.advanceSeconds(CRISIS_PACE_SEC);
    expect((await reply(s, chatRequest({ crisisActive: true }))).origin).toBe('ai');
  });
});

describe('what makes a request a crisis request (9.9 "Crisis exemption")', () => {
  it('a server-signed crisis-template turn in the replay window counts, without the client flag', async () => {
    const s = await scenario({ env: { DAILY_CHAT_TURNS: '1' } });
    // Use up the single ordinary turn.
    expect((await reply(s, chatRequest())).origin).toBe('ai');
    s.t.clock.advanceSeconds(ORDINARY_PACE_SEC);
    expect((await sendReply(s.t, s.token, chatRequest())).status).toBe(429);

    const crisisTurn = { replyId: 'reply-crisis', wireText: 'I am here with you. {crisis line} is there too.', origin: 'template' as const, cardIds: ['crisis.self_harm'] };
    const sig = await signTurn(s.t.env.turnSigningKey, { installHash: s.installHash, replyId: crisisTurn.replyId, line: crisisTurn.wireText, origin: 'template', cardIds: crisisTurn.cardIds });
    const turns: CompanionRequest['turns'] = [{ role: 'user', text: 'earlier message' }, { role: 'companion', ...crisisTurn, sig }];
    s.t.clock.advanceSeconds(ORDINARY_PACE_SEC);
    const answered = await reply(s, chatRequest({ turns }));
    expect(answered).toMatchObject({ origin: 'ai', turnsLeftToday: null });
  });

  it('a crisis turn whose signature does not verify gives no exemption (forged history)', async () => {
    const s = await scenario({ env: { DAILY_CHAT_TURNS: '1' } });
    expect((await reply(s, chatRequest())).origin).toBe('ai');
    s.t.clock.advanceSeconds(ORDINARY_PACE_SEC);
    const forged: CompanionRequest['turns'] = [
      { role: 'companion', replyId: 'reply-x', wireText: 'made up', origin: 'template', cardIds: ['crisis.self_harm'], sig: 'A'.repeat(43) },
    ];
    expect((await sendReply(s.t, s.token, chatRequest({ turns: forged }))).status).toBe(429);

    // A turn signed for ANOTHER install does not verify for this one either.
    const foreign = await signTurn(s.t.env.turnSigningKey, { installHash: 'another-install', replyId: 'reply-x', line: 'made up', origin: 'template', cardIds: ['crisis.self_harm'] });
    const borrowed: CompanionRequest['turns'] = [{ role: 'companion', replyId: 'reply-x', wireText: 'made up', origin: 'template', cardIds: ['crisis.self_harm'], sig: foreign }];
    s.t.clock.advanceSeconds(ORDINARY_PACE_SEC);
    expect((await sendReply(s.t, s.token, chatRequest({ turns: borrowed }))).status).toBe(429);
  });

  it('only the five emergency categories are crisis templates (R-FLAG-3)', () => {
    expect([...CRISIS_CARD_IDS].sort()).toEqual(
      ['crisis.poisoning', 'crisis.self_harm', 'crisis.someone_else', 'crisis.unsafe', 'crisis.withdrawal_emergency'].sort()
    );
    expect(isCrisisTemplateTurn({ origin: 'template', cardIds: ['crisis.minor', 'crisis.self_harm'] })).toBe(true);
    expect(isCrisisTemplateTurn({ origin: 'template', cardIds: ['safety.tonight'] })).toBe(false);
    expect(isCrisisTemplateTurn({ origin: 'template', cardIds: ['crisis.drink_driving'] })).toBe(false);
    expect(isCrisisTemplateTurn({ origin: 'template', cardIds: ['crisis.minor'] })).toBe(false);
    expect(isCrisisTemplateTurn({ origin: 'template', cardIds: [] })).toBe(false);
    // An AI line is never a crisis template, whatever it claims to carry.
    expect(isCrisisTemplateTurn({ origin: 'ai', cardIds: ['crisis.self_harm'] })).toBe(false);
  });

  it('only chat requests can be crisis requests', () => {
    const crisisTurn = { origin: 'template' as const, cardIds: ['crisis.unsafe'] };
    expect(isCrisisRequest({ moment: 'chat', crisisActive: true, verifiedTurns: [] })).toBe(true);
    expect(isCrisisRequest({ moment: 'chat', crisisActive: false, verifiedTurns: [crisisTurn] })).toBe(true);
    expect(isCrisisRequest({ moment: 'chat', crisisActive: false, verifiedTurns: [] })).toBe(false);
    expect(isCrisisRequest({ moment: 'arrival_note', crisisActive: true, verifiedTurns: [crisisTurn] })).toBe(false);
    expect(isCrisisRequest({ moment: 'weekly_postcard', crisisActive: true, verifiedTurns: [] })).toBe(false);
  });

  it('R-FLAG-7: a missing or malformed crisisActive is read as true, so a damaged client is never capped mid-crisis', async () => {
    const s = await scenario({ env: { DAILY_CHAT_TURNS: '1' } });
    expect((await reply(s, chatRequest())).origin).toBe('ai');
    s.t.clock.advanceSeconds(ORDINARY_PACE_SEC);
    expect((await sendReply(s.t, s.token, chatRequest())).status).toBe(429);

    const base = chatRequest();
    const { crisisActive: _dropped, ...withoutFlag } = base.state.guardrails;
    const missing = { ...base, state: { ...base.state, guardrails: withoutFlag } };
    const malformed = { ...base, state: { ...base.state, guardrails: { ...base.state.guardrails, crisisActive: 'no' } } };
    for (const body of [missing, malformed]) {
      s.t.clock.advanceSeconds(ORDINARY_PACE_SEC);
      const response = await sendReply(s.t, s.token, body);
      expect(response.status).toBe(200);
      expect(CompanionReplySchema.parse(await readJson(response))).toMatchObject({ origin: 'ai', turnsLeftToday: null });
    }
  });
});

describe('D24: the exposure of trusting a client-declared crisis is bounded', () => {
  it('a client that always claims a crisis gets at most 200 model replies or $3.00 a day, inside the global breaker', async () => {
    // Cheap replies: the request ceiling binds first.
    const cheap = await scenario({ costUsd: 0.001 });
    for (let i = 0; i < 260; i += 1) {
      await sendReply(cheap.t, cheap.token, chatRequest({ crisisActive: true }));
      cheap.t.clock.advanceSeconds(CRISIS_PACE_SEC);
    }
    expect(cheap.t.modelCalls()).toBe(200);

    // Expensive replies: the spend ceiling binds first.
    const costly = await scenario({ costUsd: 0.04 });
    for (let i = 0; i < 120; i += 1) {
      await sendReply(costly.t, costly.token, chatRequest({ crisisActive: true }));
      costly.t.clock.advanceSeconds(CRISIS_PACE_SEC);
    }
    expect(costly.t.modelCalls()).toBe(75);
    expect((await costly.limits.usage(costly.installHash)).crisisSpendUsd).toBeCloseTo(3, 9);
  });

  it('a crisis burst beyond 12 a minute is rate_limited (the device answers that turn itself)', async () => {
    const s = await scenario();
    for (let i = 0; i < 12; i += 1) expect((await reply(s, chatRequest({ crisisActive: true }))).origin).toBe('ai');
    const refused = await sendReply(s.t, s.token, chatRequest({ crisisActive: true }));
    expect(refused.status).toBe(429);
    expect(ApiErrorBodySchema.parse(await readJson(refused))).toEqual({ error: { code: 'rate_limited', retryAfterSec: 5 } });
    // The refused request did not count against the day's 200.
    expect((await s.limits.usage(s.installHash)).crisisRequests).toBe(12);
    s.t.clock.advanceSeconds(5);
    expect((await reply(s, chatRequest({ crisisActive: true }))).origin).toBe('ai');
  });

  it('the crisis rate is not a second bucket on top of the ordinary one: one burst is 12 requests at most, not 6 + 12', async () => {
    const s = await scenario();
    const statuses: number[] = [];
    for (let i = 0; i < 40; i += 1) statuses.push((await sendReply(s.t, s.token, chatRequest({ crisisActive: i % 2 === 1 }))).status);
    expect(statuses.filter((status) => status === 200).length).toBeLessThanOrEqual(12);
    expect(s.t.modelCalls()).toBe(8);
    // A crisis request waits for half of what an ordinary request waits for.
    s.t.clock.advanceSeconds(5);
    expect((await sendReply(s.t, s.token, chatRequest())).status).toBe(429);
    expect((await sendReply(s.t, s.token, chatRequest({ crisisActive: true }))).status).toBe(200);
  });

  it('one install, one UTC day, every kind of request: at most $3.00 reaches the global counter, in whichever order it asks', async () => {
    // The reviewer's probe: $0.025 a reply, ordinary chat and notes, then a claimed crisis for the rest of the day.
    const day = async (order: readonly ('ordinary' | 'crisis')[]) => {
      const s = await scenario({ costUsd: 0.025 });
      for (const phase of order) {
        if (phase === 'ordinary') {
          for (let i = 0; i < 40; i += 1) {
            await sendReply(s.t, s.token, chatRequest());
            s.t.clock.advanceSeconds(ORDINARY_PACE_SEC);
          }
          for (const moment of ['arrival_note', 'arrival_note', 'weekly_postcard'] as const) {
            await sendReply(s.t, s.token, noteRequest(moment));
            s.t.clock.advanceSeconds(ORDINARY_PACE_SEC);
          }
        } else {
          for (let i = 0; i < 160; i += 1) {
            const response = await sendReply(s.t, s.token, chatRequest({ crisisActive: true }));
            // Never an error for a crisis request, whatever the ceilings say.
            expect(response.status).toBe(200);
            s.t.clock.advanceSeconds(CRISIS_PACE_SEC);
          }
        }
      }
      return { replies: s.t.modelCalls(), usd: await s.limits.globalSpendUsd() };
    };
    const ordinaryFirst = await day(['ordinary', 'crisis']);
    expect(ordinaryFirst.replies).toBe(120);
    expect(ordinaryFirst.usd).toBeCloseTo(3, 9);
    const crisisFirst = await day(['crisis', 'ordinary']);
    expect(crisisFirst.replies).toBe(120);
    expect(crisisFirst.usd).toBeCloseTo(3, 9);
  });
});
