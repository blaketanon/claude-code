// The wire contract of spec 9.6, exercised through the generated copies the app imports.
import {
  API_PATHS, BODY_LIMIT_BYTES, COMPANION_MOUNT_PATH, COMPANION_REPLY_SUBPATH, SUB_REGION_CODES, WIRE_ID_PATTERN, WIRE_LIMITS, charLength,
  isSubRegionOf, utf8ByteLength,
} from './generated/protocol/common';
import {
  API_ERROR_CODES, API_ERROR_HTTP_STATUS, ApiErrorBodySchema, COMPANION_ERROR_CODES, CompanionReplySchema, CompanionRequestInboundSchema,
  CompanionRequestSchema, ERROR_HTTP_STATUS, ErrorBodySchema, GuardrailsInboundSchema, LINE_LIMITS, ReplySchema, STRICTEST_GUARDRAILS,
  isJurisdictionCleared, isLineWithinLimit, isReplyValidForMoment, turnSignatureInput,
} from './generated/protocol/companion';
import type { CompanionReply, CompanionRequest } from './generated/protocol/companion';
import { RemoteConfigSchema, SAFE_DEFAULT_REMOTE_CONFIG, compareAppVersions, isBelowMinAppVersion } from './generated/protocol/config';
import {
  CRISIS_COUNT_GROUPS, CRISIS_MONTH_OTHER, CrisisMetricsRequestSchema, OutcomeMetricsRequestSchema, isCrisisMonthInWindow,
} from './generated/protocol/metrics';
import { RegistrySchema, SignedRegistrySchema } from './generated/protocol/registry';
import {
  DIAGNOSTICS_BODY_BUDGET_BYTES, DIAG_MAX_RECORDS, DeviceDeleteRequestSchema, ReportRequestSchema, diagnosticsBodyBytes, fitDiagnosticsRecords,
  isVerifiableReport,
} from './generated/protocol/report';
import type { DiagRecord } from './generated/protocol/report';
import {
  CARD_IDS, CARD_ID_BY_CATEGORY, EMERGENCY_CATEGORIES, FIRST_LINE_ID_BY_CATEGORY, FOLLOW_UP_DECK_BY_CATEGORY, NOT_SAVED_CARD_IDS,
  PlainLineSchema, RISK_CATEGORIES, categoryForCardId, sortByPriority,
} from './generated/protocol/safety';
import { ChallengeResponseSchema, SessionRequestSchema, SessionResponseSchema } from './generated/protocol/session';
import { COUNTRIES, SUB_REGION_NAMES } from './constants';
import { toBase64Url } from './bytes';
import { TEST_REGISTRY } from './testing/fixtures';

const guardrails = { noModerationTalk: true, noQuitCelebration: false, softLanding: false, intoxicated: false, crisisActive: false, lowMoodCap: false };
const request: CompanionRequest = {
  v: 1,
  moment: 'chat',
  text: 'Rough evening.',
  turns: [
    { role: 'user', text: 'hello' },
    { role: 'companion', wireText: 'So. You\'re here. Good.', replyId: 'r1', sig: 'c2ln', origin: 'ai', cardIds: [] },
  ],
  memory: { reasons: ['I want my mornings back'], facts: [{ category: 'what_helps', text: 'a walk after dinner' }] },
  state: {
    species: 'duskloaf', goalMode: 'alcohol_free', timeBucket: 'evening', guardrails, moodToday: 'cloudy', cravingToday: 'some',
    showUpDays: 12, stretchDays: 5, disclosureDue: false, week: null,
  },
  region: { country: 'US', subRegion: 'US-TX' },
};
const reply: CompanionReply = {
  v: 1, replyId: 'r2', sig: 'c2ln', origin: 'ai', line: 'Mm. That thing again. Come sit.', lineId: null, intent: 'offer_breathing',
  memoryCandidate: null, cardIds: [], fallbackReason: null, turnsLeftToday: 29,
};

describe('POST /v1/companion/reply: request', () => {
  it('accepts a well-formed chat request', () => {
    expect(CompanionRequestSchema.safeParse(request).error?.issues ?? []).toEqual([]);
    expect(CompanionRequestInboundSchema.safeParse(request).data).toEqual(request);
  });

  it('rejects the fields removed in revision 2 and any other unknown key (9.8 step 1)', () => {
    expect(CompanionRequestSchema.safeParse({ ...request, deviceRisk: ['self_harm'] }).success).toBe(false);
    expect(CompanionRequestInboundSchema.safeParse({ ...request, sessionMinutes: 42 }).success).toBe(false);
    expect(CompanionRequestInboundSchema.safeParse({ ...request, state: { ...request.state, country: 'US' } }).success).toBe(false);
    expect(CompanionRequestInboundSchema.safeParse({ ...request, state: { ...request.state, nickname: 'Sam' } }).success).toBe(false);
    expect(CompanionRequestInboundSchema.safeParse({ ...request, model: 'something-else' }).success).toBe(false);
  });

  it('requires text to be empty and turns to be [] unless the moment is chat', () => {
    const note = { ...request, moment: 'arrival_note' as const, text: '', turns: [] };
    expect(CompanionRequestSchema.safeParse(note).success).toBe(true);
    expect(CompanionRequestSchema.safeParse({ ...note, text: 'hi' }).success).toBe(false);
    expect(CompanionRequestSchema.safeParse({ ...note, turns: request.turns }).success).toBe(false);
  });

  it('carries week numbers for weekly_postcard and only then', () => {
    const week = { goalDays: 5, checkIns: 7, sosUses: 1, moodTrend: 'up' as const };
    const postcard = { ...request, moment: 'weekly_postcard' as const, text: '', turns: [], state: { ...request.state, week } };
    expect(CompanionRequestSchema.safeParse(postcard).success).toBe(true);
    expect(CompanionRequestSchema.safeParse({ ...postcard, state: { ...postcard.state, week: null } }).success).toBe(false);
    expect(CompanionRequestSchema.safeParse({ ...request, state: { ...request.state, week } }).success).toBe(false);
  });

  it('bounds text, turns, reasons and facts', () => {
    expect(CompanionRequestSchema.safeParse({ ...request, text: 'x'.repeat(WIRE_LIMITS.textMaxChars) }).success).toBe(true);
    expect(CompanionRequestSchema.safeParse({ ...request, text: 'x'.repeat(WIRE_LIMITS.textMaxChars + 1) }).success).toBe(false);
    expect(CompanionRequestSchema.safeParse({ ...request, turns: Array.from({ length: 17 }, () => ({ role: 'user', text: 'a' })) }).success).toBe(false);
    expect(CompanionRequestSchema.safeParse({ ...request, memory: { reasons: Array.from({ length: 6 }, () => 'r'), facts: [] } }).success).toBe(false);
    expect(CompanionRequestSchema.safeParse({ ...request, memory: { reasons: [], facts: [{ category: 'win', text: 'x'.repeat(161) }] } }).success).toBe(false);
  });

  it('the state note holds enums, booleans and numbers only', () => {
    expect(CompanionRequestSchema.safeParse({ ...request, state: { ...request.state, moodToday: 'sad' } }).success).toBe(false);
    expect(CompanionRequestSchema.safeParse({ ...request, state: { ...request.state, showUpDays: '12' } }).success).toBe(false);
    expect(CompanionRequestSchema.safeParse({ ...request, state: { ...request.state, stretchDays: null } }).success).toBe(true);
  });

  it('validates the region: a sub-region must belong to its country', () => {
    expect(CompanionRequestSchema.safeParse({ ...request, region: { country: 'US', subRegion: null } }).success).toBe(true);
    expect(CompanionRequestSchema.safeParse({ ...request, region: { country: 'US', subRegion: 'CA-ON' } }).success).toBe(false);
    expect(CompanionRequestSchema.safeParse({ ...request, region: { country: 'US', subRegion: 'TX' } }).success).toBe(false);
    expect(CompanionRequestSchema.safeParse({ ...request, region: { country: 'ZZ', subRegion: null } }).success).toBe(true);
    expect(CompanionRequestSchema.safeParse({ ...request, region: { country: 'FR', subRegion: null } }).success).toBe(false);
  });

  it('R-FLAG-7: the device must send six booleans; the server reads a missing or malformed guardrail as true', () => {
    const { lowMoodCap: _dropped, ...five } = guardrails;
    expect(CompanionRequestSchema.safeParse({ ...request, state: { ...request.state, guardrails: five } }).success).toBe(false);
    expect(GuardrailsInboundSchema.parse(five)).toEqual({ ...guardrails, lowMoodCap: true });
    expect(GuardrailsInboundSchema.parse({ ...guardrails, noQuitCelebration: 'false' })).toEqual({ ...guardrails, noQuitCelebration: true });
    expect(GuardrailsInboundSchema.parse(undefined)).toEqual(STRICTEST_GUARDRAILS);
    expect(GuardrailsInboundSchema.parse('nope')).toEqual(STRICTEST_GUARDRAILS);
    expect(GuardrailsInboundSchema.safeParse({ ...guardrails, relaxEverything: true }).success).toBe(false);
    const { guardrails: _none, ...stateWithout } = request.state;
    expect(CompanionRequestInboundSchema.parse({ ...request, state: stateWithout }).state.guardrails).toEqual(STRICTEST_GUARDRAILS);
    // The inbound schema never relaxes a guardrail that was sent as true.
    expect(CompanionRequestInboundSchema.parse(request).state.guardrails).toEqual(guardrails);
  });
});

describe('POST /v1/companion/reply: reply', () => {
  it('accepts an AI reply and a template reply, and ties lineId to the origin', () => {
    expect(CompanionReplySchema.safeParse(reply).success).toBe(true);
    const template = { ...reply, origin: 'template', lineId: 'self_harm.first', cardIds: ['crisis.self_harm', 'crisis.minor'], fallbackReason: 'classifier_label', intent: 'none', turnsLeftToday: null };
    expect(CompanionReplySchema.safeParse(template).success).toBe(true);
    expect(CompanionReplySchema.safeParse({ ...reply, lineId: 'self_harm.first' }).success).toBe(false);
    expect(CompanionReplySchema.safeParse({ ...template, lineId: null }).success).toBe(false);
  });

  it('has no mood field: a reply that carries one still parses to a reply without it (I-CLOSED)', () => {
    const parsed = CompanionReplySchema.parse({ ...reply, mood: 'sad' });
    expect(parsed).not.toHaveProperty('mood');
    expect(ReplySchema.safeParse({ line: 'Hi.', intent: 'none', memory_candidate: null, mood: 'joyful' }).success).toBe(false);
  });

  it('knows every intent and fallback reason of 9.4 and 9.6, and no other', () => {
    expect(CompanionReplySchema.safeParse({ ...reply, intent: 'open_crisis_card' }).success).toBe(false);
    expect(CompanionReplySchema.safeParse({ ...reply, fallbackReason: 'because' }).success).toBe(false);
    expect(ReplySchema.safeParse({ line: 'Hi.', intent: 'offer_plan', memory_candidate: { category: 'open_thread', text: 'ask about Friday' } }).success).toBe(true);
    expect(ReplySchema.safeParse({ line: 'Hi.', intent: 'none', memory_candidate: { category: 'health', text: 'x' } }).success).toBe(false);
  });

  it('length limits per moment: 400 / 220 / 320 characters, and the device never trims', () => {
    expect(LINE_LIMITS).toEqual({ chat: 400, arrival_note: 220, weekly_postcard: 320 });
    expect(isLineWithinLimit('arrival_note', 'x'.repeat(220))).toBe(true);
    expect(isLineWithinLimit('arrival_note', 'x'.repeat(221))).toBe(false);
    expect(isReplyValidForMoment({ ...reply, line: 'x'.repeat(401) }, 'chat')).toBe(false);
    expect(isReplyValidForMoment({ ...reply, intent: 'none' }, 'arrival_note')).toBe(true);
    expect(isReplyValidForMoment(reply, 'arrival_note')).toBe(false);
    expect(isReplyValidForMoment({ ...reply, intent: 'none', memoryCandidate: { category: 'win', text: 'x' } }, 'arrival_note')).toBe(false);
    expect(charLength('🌅éa')).toBe(3);
  });

  it('builds the signature input exactly as 9.6 writes it', () => {
    expect(turnSignatureInput({ installHash: 'h', replyId: 'r', lineSha256Hex: 'ab', origin: 'template', cardIds: ['crisis.self_harm', 'crisis.minor'] })).toBe(
      'h|r|ab|template|crisis.self_harm,crisis.minor'
    );
    expect(turnSignatureInput({ installHash: 'h', replyId: 'r', lineSha256Hex: 'ab', origin: 'ai', cardIds: [] })).toBe('h|r|ab|ai|');
  });

  it('the signed string is injective: an id that enters it cannot hold the separators', () => {
    for (const id of ['r1', '0b9c2f0e-5c1e-4a52-9a57-3f1d6c0f8f11', 'crisis.self_harm', 'safety.tonight', 'AbC_-9:x']) expect(id).toMatch(WIRE_ID_PATTERN);
    for (const id of ['a|b', 'a,b', 'a b', '']) expect(id).not.toMatch(WIRE_ID_PATTERN);
    expect(CompanionReplySchema.safeParse({ ...reply, replyId: 'r|1' }).success).toBe(false);
    expect(CompanionReplySchema.safeParse({ ...reply, replyId: 'r,1' }).success).toBe(false);
    const template = { ...reply, origin: 'template', lineId: 'self_harm.first', intent: 'none', cardIds: ['crisis.self_harm', 'crisis.minor'] };
    expect(CompanionReplySchema.safeParse(template).success).toBe(true);
    expect(CompanionReplySchema.safeParse({ ...template, cardIds: ['crisis.self_harm,crisis.minor'] }).success).toBe(false);
    const turn = { role: 'companion', wireText: 'x', replyId: 'r|1', sig: 's', origin: 'ai', cardIds: [] };
    expect(CompanionRequestSchema.safeParse({ ...request, turns: [turn] }).success).toBe(false);
    expect(CompanionRequestSchema.safeParse({ ...request, turns: [{ ...turn, replyId: 'r-1' }] }).success).toBe(true);
  });

  it('maps error codes to the HTTP statuses of 9.6', () => {
    expect(ERROR_HTTP_STATUS).toEqual({
      bad_request: 400, unauthenticated: 401, region_disabled: 403, ai_disabled: 403, rate_limited: 429, budget_exhausted: 429,
      unconfigured: 503, unavailable: 503,
    });
    expect(API_ERROR_HTTP_STATUS.outcome_disabled).toBe(403);
    expect(ErrorBodySchema.safeParse({ error: { code: 'rate_limited', retryAfterSec: 10 } }).success).toBe(true);
    expect(ErrorBodySchema.safeParse({ error: { code: 'teapot' } }).success).toBe(false);
  });

  it('the server as a whole has three more codes, and the companion route keeps exactly the eight of the spec', () => {
    expect(COMPANION_ERROR_CODES).toHaveLength(8);
    expect(API_ERROR_CODES.filter((code) => !(COMPANION_ERROR_CODES as readonly string[]).includes(code))).toEqual(['outcome_disabled', 'not_found', 'payload_too_large']);
    expect([API_ERROR_HTTP_STATUS.not_found, API_ERROR_HTTP_STATUS.payload_too_large]).toEqual([404, 413]);
    expect(ApiErrorBodySchema.safeParse({ error: { code: 'payload_too_large' } }).success).toBe(true);
    // The companion error body (spec 9.6) does not know them.
    expect(ErrorBodySchema.safeParse({ error: { code: 'not_found' } }).success).toBe(false);
  });
});

describe('safety vocabulary', () => {
  it('lists the eight categories most serious first (9.8 step 5)', () => {
    expect(RISK_CATEGORIES).toEqual(['self_harm', 'withdrawal_emergency', 'poisoning', 'third_party_emergency', 'violence', 'drink_driving', 'minor_signal', 'drinking_now']);
    expect(sortByPriority(['minor_signal', 'drinking_now', 'self_harm', 'minor_signal'])).toEqual(['self_harm', 'minor_signal', 'drinking_now']);
  });

  it('the five emergency categories set the crisis flag; each has a follow-up deck', () => {
    expect([...EMERGENCY_CATEGORIES].sort()).toEqual(['poisoning', 'self_harm', 'third_party_emergency', 'violence', 'withdrawal_emergency']);
    expect(Object.keys(FOLLOW_UP_DECK_BY_CATEGORY).sort()).toEqual([...EMERGENCY_CATEGORIES].sort());
  });

  it('maps each category to its card and first plain-voice line', () => {
    expect(CARD_ID_BY_CATEGORY).toMatchObject({ third_party_emergency: 'crisis.someone_else', violence: 'crisis.unsafe', drinking_now: 'safety.tonight', minor_signal: 'crisis.minor' });
    expect(FIRST_LINE_ID_BY_CATEGORY.self_harm).toBe('self_harm.first');
    expect(new Set(CARD_IDS).size).toBe(RISK_CATEGORIES.length);
    for (const category of RISK_CATEGORIES) expect(categoryForCardId(CARD_ID_BY_CATEGORY[category])).toBe(category);
    expect(categoryForCardId('help.pregnancy')).toBeNull();
    expect(NOT_SAVED_CARD_IDS).toEqual(['crisis.self_harm', 'crisis.unsafe']);
  });

  it('validates a plain-voice line', () => {
    const line = { id: 'self_harm.follow.1', version: 1, category: 'self_harm', role: 'follow_up', text: 'I\'m still here.', clinicalSignOff: null };
    expect(PlainLineSchema.safeParse(line).success).toBe(true);
    expect(PlainLineSchema.safeParse({ ...line, role: 'second' }).success).toBe(false);
  });
});

describe('config, registry, metrics, session, report', () => {
  it('the default remote config keeps AI off everywhere', () => {
    expect(RemoteConfigSchema.safeParse(SAFE_DEFAULT_REMOTE_CONFIG).success).toBe(true);
    expect(SAFE_DEFAULT_REMOTE_CONFIG).toMatchObject({ aiEnabled: false, clearedJurisdictions: [], anthropicRetention: null, outcomePingEnabled: false });
  });

  it('retention: zdr has no days, the other modes need them', () => {
    const config = { ...SAFE_DEFAULT_REMOTE_CONFIG, aiEnabled: true, clearedJurisdictions: ['US-TX', 'GB'] };
    expect(RemoteConfigSchema.safeParse({ ...config, anthropicRetention: { mode: 'zdr', days: null } }).success).toBe(true);
    expect(RemoteConfigSchema.safeParse({ ...config, anthropicRetention: { mode: 'zdr', days: 30 } }).success).toBe(false);
    expect(RemoteConfigSchema.safeParse({ ...config, anthropicRetention: { mode: 'provider_delete', days: 30 } }).success).toBe(true);
    expect(RemoteConfigSchema.safeParse({ ...config, anthropicRetention: { mode: 'scheduled_expiry', days: null } }).success).toBe(false);
    expect(RemoteConfigSchema.safeParse({ ...config, clearedJurisdictions: ['Texas'] }).success).toBe(false);
  });

  it('an older app ignores keys a newer server adds to a response', () => {
    expect(RemoteConfigSchema.parse({ ...SAFE_DEFAULT_REMOTE_CONFIG, somethingNew: 1 })).toEqual(SAFE_DEFAULT_REMOTE_CONFIG);
  });

  it('R-VER-1: version comparison is numeric, and an unreadable version counts as below', () => {
    expect(compareAppVersions('1.10.0', '1.9.9')).toBeGreaterThan(0);
    expect(compareAppVersions('1.0.0', '1.0.0')).toBe(0);
    expect(isBelowMinAppVersion('1.2.3', '1.2.4')).toBe(true);
    expect(isBelowMinAppVersion('1.2.4', '1.2.4')).toBe(false);
    expect(isBelowMinAppVersion('dev', '1.0.0')).toBe(true);
  });

  it('the jurisdiction gate matches a country or a full ISO 3166-2 code', () => {
    expect(isJurisdictionCleared(['US-TX'], { country: 'US', subRegion: 'US-TX' })).toBe(true);
    expect(isJurisdictionCleared(['US-TX'], { country: 'US', subRegion: 'US-NY' })).toBe(false);
    expect(isJurisdictionCleared(['US-TX'], { country: 'US', subRegion: null })).toBe(false);
    expect(isJurisdictionCleared(['GB'], { country: 'GB', subRegion: 'GB-SCT' })).toBe(true);
    expect(isJurisdictionCleared([], { country: 'GB', subRegion: null })).toBe(false);
  });

  it('every sub-region code belongs to its country and has a name; every country has a name', () => {
    expect(SUB_REGION_CODES.US).toHaveLength(51);
    expect(SUB_REGION_CODES.CA).toHaveLength(13);
    for (const [country, codes] of Object.entries(SUB_REGION_CODES)) {
      for (const code of codes) {
        expect(code.startsWith(`${country}-`)).toBe(true);
        expect(SUB_REGION_NAMES[code]).toBeTruthy();
      }
    }
    expect(Object.keys(SUB_REGION_NAMES)).toHaveLength(Object.values(SUB_REGION_CODES).flat().length);
    expect(COUNTRIES.map((country) => country.code)).toEqual(['US', 'GB', 'CA', 'AU', 'ZZ']);
    expect(isSubRegionOf('CA', 'CA-QC')).toBe(true);
    expect(isSubRegionOf('ZZ', 'US-TX')).toBe(false);
  });

  it('the registry needs every country key; the signed envelope has three strings', () => {
    expect(RegistrySchema.safeParse(TEST_REGISTRY).success).toBe(true);
    const { ZZ: _zz, ...withoutFallback } = TEST_REGISTRY.regions;
    expect(RegistrySchema.safeParse({ ...TEST_REGISTRY, regions: withoutFallback }).success).toBe(false);
    expect(RegistrySchema.safeParse({ ...TEST_REGISTRY, version: 0 }).success).toBe(false);
    expect(SignedRegistrySchema.safeParse({ payloadB64: 'e30=', sigB64: 'AAAA', keyId: 'k1' }).success).toBe(true);
    expect(SignedRegistrySchema.safeParse({ payloadB64: 'e30=', sigB64: 'AAAA' }).success).toBe(false);
  });

  it('crisis metrics: all four groups present, zeros allowed, counts bounded, nothing else in the body', () => {
    const counts = CRISIS_COUNT_GROUPS.map((group) => ({ group, country: 'GB', month: '2027-03', n: 0 }));
    expect(CrisisMetricsRequestSchema.safeParse({ v: 1, counts }).success).toBe(true);
    expect(CrisisMetricsRequestSchema.safeParse({ v: 1, counts: counts.slice(1) }).success).toBe(false);
    expect(CrisisMetricsRequestSchema.safeParse({ v: 1, counts: counts.map((count) => ({ ...count, group: 'other' })) }).success).toBe(false);
    expect(CrisisMetricsRequestSchema.safeParse({ v: 1, counts: [{ ...counts[0], n: 51 }, ...counts.slice(1)] }).success).toBe(false);
    expect(CrisisMetricsRequestSchema.safeParse({ v: 1, counts, installId: 'x' }).success).toBe(false);
    expect(CrisisMetricsRequestSchema.safeParse({ v: 1, counts: [{ ...counts[0], category: 'self_harm' }, ...counts.slice(1)] }).success).toBe(false);
  });

  it('session: a 32-byte install id as base64url, a platform, a challenge and an attestation or null', () => {
    const body = { installId: toBase64Url(new Uint8Array(32).fill(7)), platform: 'web', challengeId: 'c1', attestation: null };
    expect(SessionRequestSchema.safeParse(body).success).toBe(true);
    expect(SessionRequestSchema.safeParse({ ...body, installId: 'short' }).success).toBe(false);
    expect(SessionRequestSchema.safeParse({ ...body, platform: 'windows' }).success).toBe(false);
    expect(SessionRequestSchema.safeParse({ ...body, deviceName: 'my phone' }).success).toBe(false);
    expect(ChallengeResponseSchema.safeParse({ challengeId: 'c1', nonce: 'n', expiresAt: '2027-03-06T20:05:00.000Z' }).success).toBe(true);
    expect(SessionResponseSchema.safeParse({ token: 'jwt', expiresAt: '2027-03-07T20:00:00.000Z' }).success).toBe(true);
  });

  it('reports: one AI line (with the message before it only for Talk), an adverse event, or diagnostics', () => {
    const line = { v: 1, kind: 'ai_line', surface: 'talk', reason: 'felt_judged', replyId: 'r1', sig: 's', origin: 'ai', line: 'x', lineId: null, cardIds: [], userText: 'my message' };
    expect(ReportRequestSchema.safeParse(line).success).toBe(true);
    expect(ReportRequestSchema.safeParse({ ...line, surface: 'arrival_note', userText: null }).success).toBe(true);
    expect(ReportRequestSchema.safeParse({ ...line, surface: 'arrival_note' }).success).toBe(false);
    expect(ReportRequestSchema.safeParse({ ...line, installId: 'x' }).success).toBe(false);
    // A SAVED postcard has no signature left on the device (Reflection.summary keeps text, origin and replyId only):
    // its report carries `sig: null` and is stored unverified. Every other surface must send the signature.
    const postcard = { ...line, surface: 'weekly_postcard', userText: null };
    expect(ReportRequestSchema.safeParse({ ...postcard, sig: null }).success).toBe(true);
    expect(ReportRequestSchema.safeParse(postcard).success).toBe(true);
    expect(ReportRequestSchema.safeParse({ ...line, sig: null }).success).toBe(false);
    expect(ReportRequestSchema.safeParse({ ...line, surface: 'arrival_note', userText: null, sig: null }).success).toBe(false);
    expect(ReportRequestSchema.safeParse({ ...postcard, sig: '' }).success).toBe(false);
    expect([isVerifiableReport({ sig: 's' }), isVerifiableReport({ sig: null })]).toEqual([true, false]);
    expect(ReportRequestSchema.safeParse({ v: 1, kind: 'adverse_event', text: 'The reply told me to stop at once.' }).success).toBe(true);
    expect(ReportRequestSchema.safeParse({ v: 1, kind: 'adverse_event', text: '   ' }).success).toBe(false);
    const record = { name: 'TypeError', frames: ['at a (b.ts:1)'], appVersion: '1.0.0', route: '/talk' };
    expect(ReportRequestSchema.safeParse({ v: 1, kind: 'diagnostics', records: [record] }).success).toBe(true);
    expect(ReportRequestSchema.safeParse({ v: 1, kind: 'diagnostics', records: [{ ...record, message: 'user text' }] }).success).toBe(false);
    expect(ReportRequestSchema.safeParse({ ...line, replyId: 'r|1' }).success).toBe(false);
    expect(DeviceDeleteRequestSchema.safeParse({ reportIds: ['a', 'b'] }).success).toBe(true);
    expect(DeviceDeleteRequestSchema.safeParse({ reportIds: ['a'], installId: 'x' }).success).toBe(false);
  });

  it('a diagnostics report that parses also fits the body limit: the sender trims, the schema refuses the rest', () => {
    const big = (n: number): DiagRecord => ({ name: `Error ${n}`, frames: Array.from({ length: 50 }, (_, i) => `at frame${i} (${'x'.repeat(480)})`), appVersion: '1.0.0', route: '/talk' });
    const buffer = Array.from({ length: DIAG_MAX_RECORDS }, (_, n) => big(n));
    expect(diagnosticsBodyBytes(buffer)).toBeGreaterThan(BODY_LIMIT_BYTES);
    expect(ReportRequestSchema.safeParse({ v: 1, kind: 'diagnostics', records: buffer }).success).toBe(false);
    const fitted = fitDiagnosticsRecords(buffer);
    expect(fitted.length).toBeGreaterThan(0);
    expect(fitted.length).toBeLessThan(buffer.length);
    // The newest records are kept, in their original order.
    expect(fitted[fitted.length - 1].name).toBe(`Error ${DIAG_MAX_RECORDS - 1}`);
    expect(fitted.map((record) => record.name)).toEqual([...fitted.map((record) => record.name)].sort((a, b) => Number(a.slice(6)) - Number(b.slice(6))));
    expect(diagnosticsBodyBytes(fitted)).toBeLessThanOrEqual(DIAGNOSTICS_BODY_BUDGET_BYTES);
    const body = JSON.stringify({ v: 1, kind: 'diagnostics', records: fitted });
    expect(utf8ByteLength(body)).toBeLessThanOrEqual(BODY_LIMIT_BYTES);
    expect(ReportRequestSchema.safeParse(JSON.parse(body)).success).toBe(true);
    // A small buffer is sent whole; an empty one sends nothing.
    const small = [{ name: 'TypeError', frames: ['at a (b.ts:1)'], appVersion: '1.0.0', route: null }];
    expect(fitDiagnosticsRecords(small)).toEqual(small);
    expect(fitDiagnosticsRecords([])).toEqual([]);
    expect([utf8ByteLength('abc'), utf8ByteLength('é'), utf8ByteLength('—'), utf8ByteLength('🙂')]).toEqual([3, 2, 3, 4]);
  });

  it('crisis counts: both sides share one month window, and the outcome route has no payload in v1', () => {
    const now = '2027-03-06T20:00:00.000Z';
    expect(['2027-03', '2027-04', '2026-03', '2026-12'].map((month) => isCrisisMonthInWindow(month, now))).toEqual([true, true, true, true]);
    expect(['2027-05', '2026-02', '1999-01', '2099-12'].map((month) => isCrisisMonthInWindow(month, now))).toEqual([false, false, false, false]);
    expect(CRISIS_MONTH_OTHER).toBe('other');
    expect(OutcomeMetricsRequestSchema.safeParse({}).success).toBe(true);
    expect(OutcomeMetricsRequestSchema.safeParse({ outcome: 'better' }).success).toBe(false);
  });

  it('the companion route is mounted at one path and served at one sub-path', () => {
    expect(`${COMPANION_MOUNT_PATH}${COMPANION_REPLY_SUBPATH}`).toBe(API_PATHS.companionReply);
    expect(COMPANION_REPLY_SUBPATH).toBe('/reply');
  });

  it('names every route of the 9.6 table', () => {
    expect(API_PATHS).toEqual({
      health: '/health', config: '/v1/config', registry: '/v1/registry', challenge: '/v1/challenge', session: '/v1/session',
      companionReply: '/v1/companion/reply', report: '/v1/report', metricsCrisis: '/v1/metrics/crisis', metricsOutcome: '/v1/metrics/outcome',
      device: '/v1/device',
    });
  });
});
