// zod schemas for everything that is persisted through the KV port or imported from a file (spec 7.2).
// The state module rehydrates with these and the import path validates with the same ones.
import { z } from 'zod';

import { RemoteConfigSchema } from '../generated/protocol/config';
import { CrisisCountSchema } from '../generated/protocol/metrics';
import { RegistrySchema as WireRegistrySchema } from '../generated/protocol/registry';
import { DiagRecordSchema } from '../generated/protocol/report';
import type {
  BackupEnvelope, ChatTurn, ConfigCache, Consents, DeferredNote, DiagRecord, ExportFile, GateState, IfThenPlan, JournalNote,
  LogManifest, MemoryState, Meta, NotificationPrefs, Outbox, Persisted, PinnedFact, Reason, Reflection, Registry, SafetyPlan, Settings,
  Supporter, UiMemory, UserContent,
} from '../types';
import { FactCategorySchema, HighWaterSchema, KeepsakeTextSchema, PetSchema, TriggerTagSchema, UiIntentSchema } from './domain';
import { JourneyEventsSchema } from './events';
import {
  CountSchema, CountryCodeSchema, HhMmSchema, IdSchema, IsoInstantSchema, LocalDaySchema, UnitSystemSchema, YearMonthSchema, agrees,
} from './primitives';
import type { Same } from './primitives';

/** One global schema version (7.2). */
export const SCHEMA_VERSION = 1;

// ---------- user content ----------
export const REASON_MAX_CHARS = 280;
export const MAX_REASONS = 5;
export const MAX_SUPPORTERS = 3;
export const NOTE_MAX_CHARS = 280;
export const PLAN_FIELD_MAX_CHARS = 280;
export const SAFETY_PLAN_FIELD_MAX_CHARS = 2000;
export const REFLECTION_ANSWER_MAX_CHARS = 500;

export const ReasonSchema = z.strictObject({ id: IdSchema, text: z.string().min(1).max(REASON_MAX_CHARS), createdAt: IsoInstantSchema });
agrees<Same<z.infer<typeof ReasonSchema>, Reason>>();
export const IfThenPlanSchema = z.strictObject({
  id: IdSchema,
  trigger: TriggerTagSchema,
  ifText: z.string().max(PLAN_FIELD_MAX_CHARS),
  thenText: z.string().max(PLAN_FIELD_MAX_CHARS),
  tonightFor: LocalDaySchema.nullable(),
  createdAt: IsoInstantSchema,
  active: z.boolean(),
});
agrees<Same<z.infer<typeof IfThenPlanSchema>, IfThenPlan>>();
export const SupporterSchema = z.strictObject({
  id: IdSchema,
  label: z.string().min(1).max(40),
  phone: z.string().min(1).max(32).nullable(),
  prefers: z.enum(['call', 'text']),
});
agrees<Same<z.infer<typeof SupporterSchema>, Supporter>>();
const planField = z.string().max(SAFETY_PLAN_FIELD_MAX_CHARS);
export const SafetyPlanSchema = z.strictObject({
  warningSigns: planField,
  thingsThatHelp: planField,
  peopleToBeAround: planField,
  peopleToAsk: planField,
  numbersToCall: planField,
  saferTonight: planField,
  updatedAt: IsoInstantSchema,
});
agrees<Same<z.infer<typeof SafetyPlanSchema>, SafetyPlan>>();
export const JournalNoteSchema = z.strictObject({ id: IdSchema, at: IsoInstantSchema, text: z.string().max(NOTE_MAX_CHARS) });
agrees<Same<z.infer<typeof JournalNoteSchema>, JournalNote>>();
const answer = z.string().max(REFLECTION_ANSWER_MAX_CHARS).nullable();
export const ReflectionSchema = z.strictObject({
  id: IdSchema,
  weekOf: LocalDaySchema,
  helped: answer,
  hard: answer,
  tryNext: answer,
  postcardKeepsakeId: IdSchema,
  summary: z.strictObject({ text: z.string().max(1000), origin: z.enum(['scripted', 'ai']), replyId: z.string().max(128).nullable() }),
});
agrees<Same<z.infer<typeof ReflectionSchema>, Reflection>>();
export const UserContentSchema = z.strictObject({
  reasons: z.array(ReasonSchema).max(MAX_REASONS),
  plans: z.array(IfThenPlanSchema),
  supporters: z.array(SupporterSchema).max(MAX_SUPPORTERS),
  safetyPlan: SafetyPlanSchema.nullable(),
  notes: z.array(JournalNoteSchema),
  reflections: z.array(ReflectionSchema),
  keepsakeTexts: z.record(z.string(), KeepsakeTextSchema),
  reportIds: z.array(z.string().min(1).max(128)),
});
agrees<Same<z.infer<typeof UserContentSchema>, UserContent>>();

// ---------- memory and chat ----------
export const FACT_MAX_CHARS = 160;
export const MAX_FACTS = 20;
export const CHAT_TEXT_MAX_CHARS = 2000;

export const PinnedFactSchema = z.strictObject({
  id: IdSchema,
  category: FactCategorySchema,
  text: z.string().min(1).max(FACT_MAX_CHARS),
  source: z.enum(['user', 'ai_suggested_user_confirmed']),
  createdAt: IsoInstantSchema,
  expiresOn: LocalDaySchema.nullable(),
});
agrees<Same<z.infer<typeof PinnedFactSchema>, PinnedFact>>();
export const MemoryStateSchema = z.strictObject({
  facts: z.array(PinnedFactSchema).max(MAX_FACTS),
  pending: z.array(z.strictObject({ category: FactCategorySchema, text: z.string().max(FACT_MAX_CHARS), replyId: z.string().max(128) })),
});
agrees<Same<z.infer<typeof MemoryStateSchema>, MemoryState>>();

export const ChatTurnSchema = z.discriminatedUnion('role', [
  z.strictObject({
    id: IdSchema,
    at: IsoInstantSchema,
    role: z.literal('user'),
    text: z.string().max(CHAT_TEXT_MAX_CHARS),
    localOnly: z.boolean(),
    kept: z.boolean(),
  }),
  z.strictObject({
    id: IdSchema,
    at: IsoInstantSchema,
    role: z.literal('companion'),
    wireText: z.string().max(CHAT_TEXT_MAX_CHARS),
    origin: z.enum(['ai', 'template', 'scripted']),
    lineId: z.string().max(128).nullable(),
    replyId: z.string().max(128).nullable(),
    sig: z.string().max(256).nullable(),
    intent: UiIntentSchema,
    cardIds: z.array(z.string().max(128)).max(8),
    reported: z.boolean(),
  }),
]);
agrees<Same<z.infer<typeof ChatTurnSchema>, ChatTurn>>();
/** `dl/chat/{YYYY-MM-DD}` and `ExportFile.chat`. A user turn with `kept: false` is never written (10.6 item 8). */
export const ChatTurnsSchema = z.array(ChatTurnSchema).refine((turns) => turns.every((turn) => turn.role !== 'user' || turn.kept), {
  message: 'a user turn that was not kept must not be persisted',
});

export const DeferredNoteSchema = z.strictObject({
  wireText: z.string().min(1).max(CHAT_TEXT_MAX_CHARS),
  replyId: z.string().min(1).max(128),
  sig: z.string().min(1).max(256),
  createdAt: IsoInstantSchema,
  validUntil: IsoInstantSchema,
  logSeqAtCreation: z.number().int().min(0),
});
agrees<Same<z.infer<typeof DeferredNoteSchema>, DeferredNote>>();

// ---------- settings and consent ----------
export const ConsentsSchema = z.strictObject({
  ageGate: z.strictObject({
    passedAt: IsoInstantSchema,
    eligibleFrom: z.strictObject({ p19: YearMonthSchema.nullable(), p21: YearMonthSchema.nullable() }),
  }),
  ai: z.strictObject({ granted: z.boolean(), at: IsoInstantSchema.nullable(), provider: z.literal('Anthropic'), noticeVersion: z.string().max(32) }),
  outcomePing: z.strictObject({ granted: z.boolean(), at: IsoInstantSchema.nullable() }),
});
agrees<Same<z.infer<typeof ConsentsSchema>, Consents>>();

export const AgeSignalValueSchema = z.enum(['adult', 'under_18', 'unknown', 'not_required']);
/** `dl/gate` (plain). */
export const GateStateSchema = z.strictObject({
  ageGate: z.enum(['passed', 'blocked']),
  at: IsoInstantSchema,
  recheckPending: z.boolean(),
  minorSignalAt: z.array(IsoInstantSchema),
  aiPermanentlyOff: z.boolean(),
  platformSignal: AgeSignalValueSchema,
});
agrees<Same<z.infer<typeof GateStateSchema>, GateState>>();

export const NotificationPrefsSchema = z.strictObject({
  permission: z.enum(['unasked', 'granted', 'denied']),
  dailyNoteAt: HhMmSchema.nullable(),
  quiet: z.strictObject({ from: HhMmSchema, to: HhMmSchema }),
  discreet: z.boolean(),
  categories: z.strictObject({ dailyNote: z.boolean(), trickyTime: z.boolean(), milestones: z.boolean(), weeklyReflection: z.boolean() }),
  trickyTime: z.strictObject({ days: z.array(z.number().int().min(0).max(6)).max(7), at: HhMmSchema }).nullable(),
  reflectionDay: z.number().int().min(0).max(6),
  wakeMeOn: LocalDaySchema.nullable(),
  maxPerDay: z.literal([1, 2]),
});
agrees<Same<z.infer<typeof NotificationPrefsSchema>, NotificationPrefs>>();

export const SettingsSchema = z.strictObject({
  country: CountryCodeSchema,
  subRegion: z.string().max(8).nullable(),
  units: UnitSystemSchema,
  rolloverHour: z.number().int().min(0).max(12),
  heroCounter: z.enum(['default', 'this_stretch']),
  hideStretch: z.boolean(),
  theme: z.enum(['system', 'light', 'dark']),
  calmVisuals: z.boolean(),
  haptics: z.boolean(),
  pacerHaptics: z.boolean(),
  appLock: z.boolean(),
  biometric: z.boolean(),
  nickname: z.string().max(24).nullable(),
  notifications: NotificationPrefsSchema,
  lastOpenedAt: IsoInstantSchema,
  lastBackupAt: IsoInstantSchema.nullable(),
});
agrees<Same<z.infer<typeof SettingsSchema>, Settings>>();

// ---------- registry (the wire schema, with the app's branded instant) ----------
export const RegistrySchema = WireRegistrySchema as unknown as z.ZodType<Registry>;

// ---------- small stores described in 7.2 ----------
export const ConfigCacheSchema = z.strictObject({
  remoteConfig: RemoteConfigSchema.nullable(),
  registry: RegistrySchema.nullable(),
  fetchedAt: IsoInstantSchema.nullable(),
});
agrees<Same<z.infer<typeof ConfigCacheSchema>, ConfigCache>>();

export const OutboxSchema = z.strictObject({ counts: z.array(CrisisCountSchema), nextSendAt: IsoInstantSchema.nullable() });
agrees<Same<z.infer<typeof OutboxSchema>, Outbox>>();

export { DiagRecordSchema };
agrees<Same<z.infer<typeof DiagRecordSchema>, DiagRecord>>();
/** `dl/store/diag`: ring buffer of the last 50 error records. */
export const DIAG_BUFFER_SIZE = 50;
export const DiagBufferSchema = z.array(DiagRecordSchema).max(DIAG_BUFFER_SIZE);

/** How many scripted line ids `UiMemory.recentLineIds` keeps (several decks share the list; each drops its own last 10). */
export const RECENT_LINE_IDS_STORED = 40;
export const PromptRecordSchema = z.strictObject({
  lastShownAt: IsoInstantSchema.nullable(),
  lastDismissedAt: IsoInstantSchema.nullable(),
  shownCount: CountSchema,
});
export const UiMemorySchema = z.strictObject({
  prompts: z.record(z.string(), PromptRecordSchema),
  usage: z.strictObject({
    continuousMs: z.number().min(0),
    lastActiveAt: IsoInstantSchema.nullable(),
    lastDisclosureAt: IsoInstantSchema.nullable(),
  }),
  recentLineIds: z.array(z.string().min(1).max(120)).max(RECENT_LINE_IDS_STORED),
  safetyCheckDueAfterImport: z.boolean(),
});
agrees<Same<z.infer<typeof UiMemorySchema>, UiMemory>>();

// ---------- meta, manifest, wrappers ----------
export const MetaSchema = z.strictObject({
  schemaVersion: z.number().int().min(1),
  createdAt: IsoInstantSchema,
  encryption: z.enum(['aes-gcm-v1', 'none']),
  keyId: z.string().min(1).max(64).nullable(),
});
agrees<Same<z.infer<typeof MetaSchema>, Meta>>();

/** 'YYYY-MM' or a continuation 'YYYY-MM-b', 'YYYY-MM-c', ... (12.5). */
export const CHUNK_ID_PATTERN = /^\d{4}-(0[1-9]|1[0-2])(-[b-z])?$/;
export const LogManifestSchema = z.strictObject({
  lastSeq: z.number().int().min(0),
  chunks: z.array(
    z.strictObject({
      id: z.string().regex(CHUNK_ID_PATTERN),
      count: z.number().int().min(1),
      firstSeq: z.number().int().min(1),
      lastSeq: z.number().int().min(1),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
    })
  ),
  highWater: HighWaterSchema,
});
agrees<Same<z.infer<typeof LogManifestSchema>, LogManifest>>();

/** `Persisted<T>`: the wrapper of every `dl/store/*` value. */
export function persistedSchema<T>(data: z.ZodType<T>): z.ZodType<Persisted<T>> {
  return z.strictObject({ schemaVersion: z.number().int().min(1), savedAt: IsoInstantSchema, data }) as unknown as z.ZodType<Persisted<T>>;
}

/** The value schema of each `dl/store/*` key, by store name (see KV_KEYS.store in constants.ts). */
export const STORE_SCHEMAS = {
  pet: PetSchema.nullable(),
  content: UserContentSchema,
  memory: MemoryStateSchema,
  settings: SettingsSchema,
  consents: ConsentsSchema.nullable(),
  deferredNote: DeferredNoteSchema.nullable(),
  config: ConfigCacheSchema,
  outbox: OutboxSchema,
  diag: DiagBufferSchema,
  ui: UiMemorySchema,
} as const;

// ---------- export and backup ----------
export const EXPORT_FORMAT = 'dawnling-export';
export const BACKUP_FORMAT = 'dawnling-backup';
/** scrypt parameters of the encrypted backup (7.2). */
export const BACKUP_KDF = { kdf: 'scrypt', N: 32768, r: 8, p: 1, keyBytes: 32, saltBytes: 16, ivBytes: 12 } as const;

export const ExportFileSchema = z.strictObject({
  format: z.literal(EXPORT_FORMAT),
  schemaVersion: z.number().int().min(1),
  exportedAt: IsoInstantSchema,
  events: JourneyEventsSchema,
  pet: PetSchema,
  content: UserContentSchema,
  memory: MemoryStateSchema,
  chat: ChatTurnsSchema,
  settings: SettingsSchema,
  consents: ConsentsSchema,
  highWater: HighWaterSchema,
});
agrees<Same<z.infer<typeof ExportFileSchema>, ExportFile>>();

const base64 = z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/);
export const BackupEnvelopeSchema = z.strictObject({
  format: z.literal(BACKUP_FORMAT),
  kdf: z.literal('scrypt'),
  N: z.literal(32768),
  r: z.literal(8),
  p: z.literal(1),
  saltB64: base64,
  ivB64: base64,
  ciphertextB64: base64,
});
agrees<Same<z.infer<typeof BackupEnvelopeSchema>, BackupEnvelope>>();
