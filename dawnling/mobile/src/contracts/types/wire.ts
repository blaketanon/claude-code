// Wire types come from shared/protocol (spec 7.1, last line; 9.6). This file re-exports the ones the app
// uses and proves at compile time that the vocabulary written out in 7.1 is the vocabulary on the wire.
import type * as common from '../generated/protocol/common';
import type * as metrics from '../generated/protocol/metrics';
import type * as registry from '../generated/protocol/registry';
import type * as safety from '../generated/protocol/safety';
import type { Craving, CrisisCountGroup, MoodReport, RiskCategory } from './checkin';
import type { GoalMode } from './goals';
import type { FactCategory, UiIntent } from './memory';
import type { CrisisCount } from './persisted';
import type { SpeciesId } from './pet';
import type { Brand, CountryCode } from './primitives';
import type { PlainLine, Registry, ResourceEntry, ResourceKind, SignedRegistry } from './registry';

export type { TimeBucket } from '../generated/protocol/common';
export type {
  ApiErrorBody, ApiErrorCode, CompanionErrorCode, CompanionReply, CompanionRequest, ErrorBody, FallbackReason,
  Guardrails, MemoryCandidate, MemoryNote, Moment, MoodTrend, Reply, ReplyOrigin, RequestRegion, StateNote, WeekNote, WireTurn,
} from '../generated/protocol/companion';
export type { AnthropicRetention, RemoteConfig, RetentionMode } from '../generated/protocol/config';
export type { CrisisMetricsRequest } from '../generated/protocol/metrics';
export type {
  AdverseEventReport, AiLineReport, DeviceDeleteRequest, DiagnosticsReport, ReportReason, ReportRequest, ReportResponse, ReportSurface,
} from '../generated/protocol/report';
export type { CardId, EmergencyCategory, FollowUpDeck } from '../generated/protocol/safety';
export type { ChallengeResponse, Platform, SessionRequest, SessionResponse } from '../generated/protocol/session';

// ---------- compile-time parity between spec 7.1 and shared/protocol ----------
/** Replaces branded strings by `string`, recursively, so an app type can be compared with its wire twin. */
export type Unbrand<T> =
  T extends Brand<string, string> ? string
  : T extends readonly (infer E)[] ? Unbrand<E>[]
  : T extends object ? { [K in keyof T]: Unbrand<T[K]> }
  : T;
/** `true` when A and B are assignable to each other. */
export type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Assert<T extends true> = T;

export type WireParity = [
  Assert<Same<SpeciesId, common.SpeciesId>>,
  Assert<Same<GoalMode, common.GoalMode>>,
  Assert<Same<MoodReport, common.MoodReport>>,
  Assert<Same<Craving, common.Craving>>,
  Assert<Same<CountryCode, common.CountryCode>>,
  Assert<Same<FactCategory, common.FactCategory>>,
  Assert<Same<UiIntent, common.UiIntent>>,
  Assert<Same<RiskCategory, safety.RiskCategory>>,
  Assert<Same<PlainLine, safety.PlainLine>>,
  Assert<Same<CrisisCountGroup, metrics.CrisisCountGroup>>,
  Assert<Same<CrisisCount, metrics.CrisisCount>>,
  Assert<Same<ResourceKind, registry.ResourceKind>>,
  Assert<Same<ResourceEntry, registry.ResourceEntry>>,
  Assert<Same<Unbrand<Registry>, registry.Registry>>,
  Assert<Same<SignedRegistry, registry.SignedRegistry>>,
];
