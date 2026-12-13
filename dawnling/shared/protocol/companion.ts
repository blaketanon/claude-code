// Wire protocol, part 3 of 7: `POST /v1/companion/reply`, the only model-backed route (spec 9.4, 9.6).
// zod schemas; types inferred. The single source for both projects.
import { z } from 'zod';

import {
  CountryCodeSchema,
  CravingSchema,
  FactCategorySchema,
  GoalModeSchema,
  MoodReportSchema,
  PROTOCOL_VERSION,
  SpeciesIdSchema,
  TimeBucketSchema,
  UiIntentSchema,
  WIRE_ID_PATTERN,
  WIRE_LIMITS,
  charLength,
  isSubRegionOf,
} from './common.ts';
import type { CountryCode } from './common.ts';

// ---------------------------------------------------------------------------------------------------
// Request
// ---------------------------------------------------------------------------------------------------

export const MOMENTS = ['chat', 'arrival_note', 'weekly_postcard'] as const;
export const MomentSchema = z.enum(MOMENTS);
export type Moment = z.infer<typeof MomentSchema>;

/**
 * Server-enforced line limits per moment (9.4), in characters as counted by `charLength`.
 * The device never trims or rewrites a signed line: a reply over the limit is invalid.
 */
export const LINE_LIMITS = { chat: 400, arrival_note: 220, weekly_postcard: 320 } as const satisfies Record<Moment, number>;

export function isLineWithinLimit(moment: Moment, line: string): boolean {
  return charLength(line) <= LINE_LIMITS[moment];
}

const WireTextSchema = z.string().refine((text) => charLength(text) <= WIRE_LIMITS.textMaxChars, 'too long');
// Ids that enter the turn signature: WIRE_ID_PATTERN keeps `turnSignatureInput` injective (no '|', no ',').
const WireIdSchema = z.string().min(1).max(WIRE_LIMITS.idMaxChars).regex(WIRE_ID_PATTERN);
const SigSchema = z.string().min(1).max(WIRE_LIMITS.sigMaxChars);
const CardIdsSchema = z.array(WireIdSchema).max(WIRE_LIMITS.maxCardIds);

export const ReplyOriginSchema = z.enum(['ai', 'template']);
export type ReplyOrigin = z.infer<typeof ReplyOriginSchema>;

// wireText = EXACTLY the line the server signed (placeholders unresolved, nothing substituted or trimmed).
// Only server-signed turns are replayed; a turn whose signature fails is dropped silently.
export const WireTurnSchema = z.discriminatedUnion('role', [
  z.strictObject({ role: z.literal('user'), text: WireTextSchema }),
  z.strictObject({
    role: z.literal('companion'),
    wireText: WireTextSchema,
    replyId: WireIdSchema,
    sig: SigSchema,
    origin: ReplyOriginSchema,
    cardIds: CardIdsSchema,
  }),
]);
export type WireTurn = z.infer<typeof WireTurnSchema>;

/** Derived on the device by R-GUARD-1..6. What the device must send: six booleans, nothing else. */
export const GuardrailsSchema = z.strictObject({
  noModerationTalk: z.boolean(),
  noQuitCelebration: z.boolean(),
  softLanding: z.boolean(),
  intoxicated: z.boolean(),
  crisisActive: z.boolean(),
  lowMoodCap: z.boolean(),
});
export type Guardrails = z.infer<typeof GuardrailsSchema>;

/** The strictest value of every guardrail. */
export const STRICTEST_GUARDRAILS: Guardrails = {
  noModerationTalk: true,
  noQuitCelebration: true,
  softLanding: true,
  intoxicated: true,
  crisisActive: true,
  lowMoodCap: true,
};

/**
 * Every guardrail off. NOT a default for any request (a missing guardrail is read as `true`, R-FLAG-7): it
 * exists for the content lint, which runs the output filter over interface copy that is shown in no
 * particular state (mobile/src/contracts/README.md, "The two content lints").
 */
export const NO_GUARDRAILS: Guardrails = {
  noModerationTalk: false,
  noQuitCelebration: false,
  softLanding: false,
  intoxicated: false,
  crisisActive: false,
  lowMoodCap: false,
};

const strictestIfNotBoolean = z.boolean().catch(true);
/**
 * How the SERVER reads guardrails (R-FLAG-7): a missing or malformed guardrail is `true`, and a missing or
 * malformed `guardrails` object is all-true. An unknown key is still rejected. Output type: `Guardrails`.
 */
export const GuardrailsInboundSchema = z.preprocess(
  (value) => (value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}),
  z.strictObject({
    noModerationTalk: strictestIfNotBoolean,
    noQuitCelebration: strictestIfNotBoolean,
    softLanding: strictestIfNotBoolean,
    intoxicated: strictestIfNotBoolean,
    crisisActive: strictestIfNotBoolean,
    lowMoodCap: strictestIfNotBoolean,
  })
);

const CountSchema = z.number().int().min(0).max(1_000_000);

export const MoodTrendSchema = z.enum(['up', 'flat', 'down', 'mixed']);
export type MoodTrend = z.infer<typeof MoodTrendSchema>;

export const WeekNoteSchema = z.strictObject({
  goalDays: CountSchema,
  checkIns: CountSchema,
  sosUses: CountSchema,
  moodTrend: MoodTrendSchema,
});
export type WeekNote = z.infer<typeof WeekNoteSchema>;

const stateNoteShape = {
  species: SpeciesIdSchema,
  goalMode: GoalModeSchema,
  timeBucket: TimeBucketSchema,
  moodToday: MoodReportSchema.nullable(),
  cravingToday: CravingSchema.nullable(),
  showUpDays: CountSchema,
  // null when hidden by the user, during soft landing or gentle day, when noQuitCelebration, or not applicable
  stretchDays: CountSchema.nullable(),
  disclosureDue: z.boolean(),
  // only for weekly_postcard
  week: WeekNoteSchema.nullable(),
};

/**
 * Enums, booleans and numbers ONLY; every field is rendered to the model by exactly one operator-note line
 * (9.6 "Operator note rendering"). No client free text ever enters this channel.
 */
export const StateNoteSchema = z.strictObject({ ...stateNoteShape, guardrails: GuardrailsSchema });
export type StateNote = z.infer<typeof StateNoteSchema>;

const StateNoteInboundSchema = z.strictObject({ ...stateNoteShape, guardrails: GuardrailsInboundSchema });

/** Used by the SERVER ONLY for the jurisdiction gate; NEVER rendered to the model. */
export const RequestRegionSchema = z
  .strictObject({
    country: CountryCodeSchema,
    // a full ISO 3166-2 code of that country (see SUB_REGION_CODES), or null
    subRegion: z.string().nullable(),
  })
  .refine((region) => region.subRegion === null || isSubRegionOf(region.country, region.subRegion), {
    message: 'subRegion is not an ISO 3166-2 code of that country',
    path: ['subRegion'],
  });
export type RequestRegion = z.infer<typeof RequestRegionSchema>;

export const MemoryNoteSchema = z.strictObject({
  reasons: z
    .array(z.string().refine((text) => charLength(text) <= WIRE_LIMITS.reasonMaxChars, 'too long'))
    .max(WIRE_LIMITS.maxReasons),
  facts: z
    .array(
      z.strictObject({
        category: FactCategorySchema,
        text: z.string().refine((text) => charLength(text) <= WIRE_LIMITS.factMaxChars, 'too long'),
      })
    )
    .max(WIRE_LIMITS.maxFacts),
});
export type MemoryNote = z.infer<typeof MemoryNoteSchema>;

const requestShape = {
  v: z.literal(PROTOCOL_VERSION),
  moment: MomentSchema,
  // <= 2000 chars; MUST be '' unless moment = 'chat'
  text: WireTextSchema,
  // <= 16, none older than 72 h; MUST be [] unless moment = 'chat'
  turns: z.array(WireTurnSchema).max(WIRE_LIMITS.maxTurns),
  memory: MemoryNoteSchema,
  region: RequestRegionSchema,
};

interface RequestShapeForRules {
  moment: Moment;
  text: string;
  turns: readonly unknown[];
  state: { week: unknown };
}

function checkMomentRules(request: RequestShapeForRules, ctx: z.RefinementCtx): void {
  if (request.moment !== 'chat') {
    if (request.text !== '') ctx.addIssue({ code: 'custom', path: ['text'], message: "text must be '' unless moment is 'chat'" });
    if (request.turns.length > 0) ctx.addIssue({ code: 'custom', path: ['turns'], message: "turns must be [] unless moment is 'chat'" });
  }
  const hasWeek = request.state.week !== null;
  if (hasWeek !== (request.moment === 'weekly_postcard')) {
    ctx.addIssue({ code: 'custom', path: ['state', 'week'], message: 'state.week is set for weekly_postcard and null otherwise' });
  }
}

/**
 * What the device sends. Removed in revision 2 and therefore rejected: `deviceRisk` (a device lexicon hit
 * is answered on the device and no request is sent), `sessionMinutes`, and country / subRegion inside `state`.
 */
export const CompanionRequestSchema = z.strictObject({ ...requestShape, state: StateNoteSchema }).superRefine(checkMomentRules);
export type CompanionRequest = z.infer<typeof CompanionRequestSchema>;

/**
 * What the server parses: identical, except that guardrails are read by R-FLAG-7 (missing or malformed
 * means `true`). Its output is a `CompanionRequest`.
 */
export const CompanionRequestInboundSchema = z
  .strictObject({ ...requestShape, state: StateNoteInboundSchema })
  .superRefine(checkMomentRules);

// ---------------------------------------------------------------------------------------------------
// Model output (9.4): mirrored from the JSON Schema sent as `output_config.format`
// ---------------------------------------------------------------------------------------------------

export const MemoryCandidateSchema = z.strictObject({ category: FactCategorySchema, text: z.string() });
export type MemoryCandidate = z.infer<typeof MemoryCandidateSchema>;

/** There is no mood field anywhere in the schema (I-CLOSED). Length limits are enforced after parsing. */
export const ReplySchema = z.strictObject({
  line: z.string(),
  intent: UiIntentSchema,
  memory_candidate: MemoryCandidateSchema.nullable(),
});
export type Reply = z.infer<typeof ReplySchema>;

// ---------------------------------------------------------------------------------------------------
// Reply
// ---------------------------------------------------------------------------------------------------

// 'lexicon' = the server's own deterministic screen hit; 'classifier_label' = the classifier returned a template
// label (crisis category, drinking_now or medical_question); 'classifier_error' = classifier error, timeout or refusal.
export const FALLBACK_REASONS = [
  'lexicon',
  'classifier_label',
  'classifier_error',
  'refusal',
  'max_tokens',
  'filter',
  'audit',
  'timeout',
  'parse',
  'upstream_error',
  'breaker',
] as const;
export const FallbackReasonSchema = z.enum(FALLBACK_REASONS);
export type FallbackReason = z.infer<typeof FallbackReasonSchema>;

export const CompanionReplySchema = z
  .object({
    v: z.literal(PROTOCOL_VERSION),
    replyId: WireIdSchema,
    // base64url HMAC-SHA256(TURN_SIGNING_KEY, installHash | replyId | sha256(line) | origin | cardIds.join(','))
    sig: SigSchema,
    origin: ReplyOriginSchema,
    // already length-enforced by the server; this exact string is the turn's wireText
    line: z.string().min(1),
    // for origin 'template': the id in shared/safety/plain-lines.json; `line` equals that bundled text
    lineId: z.string().min(1).max(WIRE_LIMITS.idMaxChars).nullable(),
    intent: UiIntentSchema,
    memoryCandidate: z
      .object({
        category: FactCategorySchema,
        text: z.string().refine((text) => charLength(text) <= WIRE_LIMITS.factMaxChars, 'too long'),
      })
      .nullable(),
    // safety templates the device shows natively, most serious first; [] = none
    cardIds: CardIdsSchema,
    // returned to the user's own device only; kept on the server only in global aggregates (12.7)
    fallbackReason: FallbackReasonSchema.nullable(),
    // null while the crisis exemption applies (9.9)
    turnsLeftToday: z.number().int().min(0).nullable(),
  })
  .refine((reply) => (reply.origin === 'template') === (reply.lineId !== null), {
    message: "lineId is set for origin 'template' and null for origin 'ai'",
    path: ['lineId'],
  });
export type CompanionReply = z.infer<typeof CompanionReplySchema>;

/**
 * Checks a parsed reply against the moment it was requested for (9.3 "Moments", 9.4 limits). The device
 * treats `false` as an invalid reply and uses the scripted companion.
 */
export function isReplyValidForMoment(reply: CompanionReply, moment: Moment): boolean {
  if (reply.origin === 'ai' && !isLineWithinLimit(moment, reply.line)) return false;
  if (moment !== 'chat' && reply.intent !== 'none') return false;
  if (moment === 'arrival_note' && reply.memoryCandidate !== null) return false;
  return true;
}

// ---------------------------------------------------------------------------------------------------
// Turn signature (9.6)
// ---------------------------------------------------------------------------------------------------

export interface TurnSignatureParts {
  /** The token's `sub`: HMAC of the install id (12.7 Auth). */
  installHash: string;
  replyId: string;
  /** Lower-case hex SHA-256 of the UTF-8 bytes of the line (the turn's wireText). */
  lineSha256Hex: string;
  origin: ReplyOrigin;
  cardIds: readonly string[];
}

/**
 * The exact string the server signs: `installHash | replyId | sha256(line) | origin | cardIds.join(',')`.
 * `sig` = base64url (no padding) of HMAC-SHA256(TURN_SIGNING_KEY, UTF-8 bytes of this string).
 * Every module that signs or verifies a turn MUST build its input here. The string is injective because
 * `replyId` and every card id match WIRE_ID_PATTERN (the schemas above reject anything else), the hash is
 * hex and `origin` is an enum: a signer generates reply ids inside that pattern.
 */
export function turnSignatureInput(parts: TurnSignatureParts): string {
  return [parts.installHash, parts.replyId, parts.lineSha256Hex, parts.origin, parts.cardIds.join(',')].join('|');
}

// ---------------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------------

export const COMPANION_ERROR_CODES = [
  'bad_request',
  'unauthenticated',
  'region_disabled',
  'ai_disabled',
  'rate_limited',
  'budget_exhausted',
  'unconfigured',
  'unavailable',
] as const;
export const CompanionErrorCodeSchema = z.enum(COMPANION_ERROR_CODES);
export type CompanionErrorCode = z.infer<typeof CompanionErrorCodeSchema>;

// HTTP: 400 bad_request, 401 unauthenticated, 403 region_disabled | ai_disabled,
//       429 rate_limited | budget_exhausted (body adds retryAfterSec), 503 unconfigured | unavailable
export const ERROR_HTTP_STATUS = {
  bad_request: 400,
  unauthenticated: 401,
  region_disabled: 403,
  ai_disabled: 403,
  rate_limited: 429,
  budget_exhausted: 429,
  unconfigured: 503,
  unavailable: 503,
} as const satisfies Record<CompanionErrorCode, number>;

export const ErrorBodySchema = z.object({
  error: z.object({ code: CompanionErrorCodeSchema, retryAfterSec: z.number().int().min(0).optional() }),
});
export type ErrorBody = z.infer<typeof ErrorBodySchema>;

/**
 * Error body of every route. The companion codes are the spec's (and stay the only codes of
 * `POST /v1/companion/reply`). The rest belong to the server as a whole:
 *   outcome_disabled    403 of `POST /v1/metrics/outcome` while `outcomePingEnabled` is false (9.6 route table);
 *   not_found           404 for a path or method the server does not serve;
 *   payload_too_large   413 for a body over BODY_LIMIT_BYTES.
 * `GET /v1/registry` with nothing hosted is 503 `unconfigured` (the server has no registry configured).
 * A device treats every code it does not know as "unavailable": it never shows one to the user.
 */
export const API_ERROR_CODES = [...COMPANION_ERROR_CODES, 'outcome_disabled', 'not_found', 'payload_too_large'] as const;
export const ApiErrorCodeSchema = z.enum(API_ERROR_CODES);
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export const API_ERROR_HTTP_STATUS = {
  ...ERROR_HTTP_STATUS,
  outcome_disabled: 403,
  not_found: 404,
  payload_too_large: 413,
} as const satisfies Record<ApiErrorCode, number>;

export const ApiErrorBodySchema = z.object({
  error: z.object({ code: ApiErrorCodeSchema, retryAfterSec: z.number().int().min(0).optional() }),
});
export type ApiErrorBody = z.infer<typeof ApiErrorBodySchema>;

/** True when `region` (a declared country and optional sub-region) is in the cleared list (9.8 step 2). */
export function isJurisdictionCleared(
  clearedJurisdictions: readonly string[],
  region: { country: CountryCode; subRegion: string | null }
): boolean {
  if (clearedJurisdictions.includes(region.country)) return true;
  return region.subRegion !== null && clearedJurisdictions.includes(region.subRegion);
}
