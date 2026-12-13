// Spec 9.6 writes the wire contract as TypeScript interfaces; shared/protocol implements it as zod schemas.
// This file holds the spec's text (names prefixed with `Spec`) and fails to compile if the schemas' inferred
// types ever differ from it. Nothing here is used at run time: import wire types from './wire'.
import type * as wire from '../generated/protocol/companion';
import type * as config from '../generated/protocol/config';
import type { Craving, MoodReport } from './checkin';
import type { GoalMode } from './goals';
import type { FactCategory, UiIntent } from './memory';
import type { SpeciesId } from './pet';
import type { CountryCode } from './primitives';
import type { Same } from './wire';

// shared/protocol/companion.ts (zod schemas; types inferred) — the single source for both projects
export type SpecMoment = 'chat' | 'arrival_note' | 'weekly_postcard';
export type SpecWireTurn =
  | { role: 'user'; text: string }
  | { role: 'companion'; wireText: string; replyId: string; sig: string; origin: 'ai' | 'template'; cardIds: string[] };
  // wireText = EXACTLY the line the server signed (placeholders unresolved, nothing substituted or trimmed).
  // Only server-signed turns are replayed; a turn whose signature fails is dropped silently.
export interface SpecGuardrails { noModerationTalk: boolean; noQuitCelebration: boolean; softLanding: boolean;
                              intoxicated: boolean; crisisActive: boolean; lowMoodCap: boolean }
export interface SpecStateNote {                       // enums, booleans, numbers ONLY; every field is rendered to the model (see below)
  species: SpeciesId; goalMode: GoalMode;
  timeBucket: 'morning' | 'afternoon' | 'evening' | 'night';
  guardrails: SpecGuardrails;                          // derived on the device by R-GUARD-1..6
  moodToday: MoodReport | null; cravingToday: Craving | null;
  showUpDays: number; stretchDays: number | null;  // null when hidden by the user, during soft landing or gentle day, when noQuitCelebration, or not applicable
  disclosureDue: boolean;
  week: { goalDays: number; checkIns: number; sosUses: number; moodTrend: 'up' | 'flat' | 'down' | 'mixed' } | null;   // only for weekly_postcard
}
export interface SpecRequestRegion {                   // used by the SERVER ONLY for the jurisdiction gate; NEVER rendered to the model
  country: CountryCode; subRegion: string | null;  // validated against the bundled ISO 3166-2 code list
}
export interface SpecCompanionRequest {
  v: 1; moment: SpecMoment;
  text: string;                                    // <= 2000 chars; MUST be '' unless moment = 'chat'
  turns: SpecWireTurn[];                               // <= 16, none older than 72 h; MUST be [] unless moment = 'chat'
  memory: { reasons: string[]; facts: { category: FactCategory; text: string }[] };
  state: SpecStateNote;
  region: SpecRequestRegion;
}
// Removed in revision 2: `deviceRisk` (a device lexicon hit is answered on the device and no request is sent),
// `sessionMinutes` (never needed by the server), and country / subRegion inside StateNote.
export type SpecFallbackReason = 'lexicon' | 'classifier_label' | 'classifier_error' | 'refusal' | 'max_tokens' | 'filter' | 'audit'
  | 'timeout' | 'parse' | 'upstream_error' | 'breaker';
// 'lexicon' = the server's own deterministic screen hit; 'classifier_label' = the classifier returned a template
// label (crisis category, drinking_now or medical_question); 'classifier_error' = classifier error, timeout or refusal.
export interface SpecCompanionReply {
  v: 1; replyId: string;
  sig: string;                                     // base64url HMAC-SHA256(TURN_SIGNING_KEY, installHash | replyId | sha256(line) | origin | cardIds.join(','))
  origin: 'ai' | 'template';
  line: string;                                    // already length-enforced by the server; this exact string is the turn's wireText
  lineId: string | null;                           // for origin 'template': the id in shared/safety/plain-lines.json; `line` equals that bundled text
  intent: UiIntent;
  memoryCandidate: { category: FactCategory; text: string } | null;
  cardIds: string[];                               // safety templates the device shows natively, most serious first; [] = none
  fallbackReason: SpecFallbackReason | null;           // returned to the user's own device only; kept on the server only in global aggregates (12.7)
  turnsLeftToday: number | null;                   // null while the crisis exemption applies (9.9)
}
export type SpecCompanionErrorCode = 'bad_request' | 'unauthenticated' | 'region_disabled' | 'ai_disabled'
  | 'rate_limited' | 'budget_exhausted' | 'unconfigured' | 'unavailable';
// HTTP: 400 bad_request, 401 unauthenticated, 403 region_disabled | ai_disabled,
//       429 rate_limited | budget_exhausted (body adds retryAfterSec), 503 unconfigured | unavailable
export interface SpecErrorBody { error: { code: SpecCompanionErrorCode; retryAfterSec?: number } }
export interface SpecRemoteConfig {
  aiEnabled: boolean;                              // the remote off switch
  clearedJurisdictions: string[];                  // e.g. ["US-TX"]; EMPTY BY DEFAULT: chat is off until counsel clears a region
  registryVersion: number;
  minAppVersion: string;                           // below it: AI off + update banner ONLY (R-VER-1); never blocks Help, SOS or logging
  heavyDailyGrams: number | null;                  // may only TIGHTEN: effective = max(min(bundled, remote), bundled.minHeavyDailyGrams)
  outcomePingEnabled: boolean;                     // false until ethics review (gate G9)
  // Drives consent and erase copy. null => AI cannot be enabled. 'scheduled_expiry' is accepted by the server
  // config loader only when ANTHROPIC_EXPIRY_ACCEPTED=1 is also set (decision D21, gate G5).
  anthropicRetention: { mode: 'zdr' | 'provider_delete' | 'scheduled_expiry'; days: number | null } | null;
}

type Assert<T extends true> = T;
export type WireSpecParity = [
  Assert<Same<SpecMoment, wire.Moment>>,
  Assert<Same<SpecWireTurn, wire.WireTurn>>,
  Assert<Same<SpecGuardrails, wire.Guardrails>>,
  Assert<Same<SpecStateNote, wire.StateNote>>,
  Assert<Same<SpecRequestRegion, wire.RequestRegion>>,
  Assert<Same<SpecCompanionRequest, wire.CompanionRequest>>,
  Assert<Same<SpecFallbackReason, wire.FallbackReason>>,
  Assert<Same<SpecCompanionReply, wire.CompanionReply>>,
  Assert<Same<SpecCompanionErrorCode, wire.CompanionErrorCode>>,
  Assert<Same<SpecErrorBody, wire.ErrorBody>>,
  Assert<Same<SpecRemoteConfig, config.RemoteConfig>>,
];
