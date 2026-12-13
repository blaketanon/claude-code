// zod schemas for the spec 7.1 vocabulary that is persisted inside events and stores.
import { z } from 'zod';

import {
  CravingSchema, FactCategorySchema, GoalModeSchema, MoodReportSchema, SpeciesIdSchema, UiIntentSchema,
} from '../generated/protocol/common';
import { CrisisCountGroupSchema } from '../generated/protocol/metrics';
import { ClinicalSignOffSchema, RiskCategorySchema } from '../generated/protocol/safety';
import type {
  ClinicianContact, Goal, HighWater, Keepsake, KeepsakeKind, KeepsakeText, LoggedCardCategory, Pet, PetMood, RecoveryAction,
  ResultCardId, SafetyAnswers, SafetyTemplate, SosTool, Stage, StoppingChoice, Tier, TriageConfig, TriageOutcome, TriageReason,
  TriggerTag,
} from '../types';
import { ResourceKindSchema } from '../generated/protocol/registry';
import { CountSchema, CountryCodeSchema, GramsSchema, IdSchema, IsoInstantSchema, LocalDaySchema, agrees } from './primitives';
import type { Same } from './primitives';

export { CravingSchema, FactCategorySchema, GoalModeSchema, MoodReportSchema, SpeciesIdSchema, UiIntentSchema };
export { CrisisCountGroupSchema, RiskCategorySchema };

// ---------- goals ----------
export const GoalSchema = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('getting_ready') }),
  z.strictObject({ mode: z.literal('alcohol_free') }),
  z.strictObject({ mode: z.literal('break'), lengthDays: z.literal([7, 14, 30, 90]), startDay: LocalDaySchema, endsOn: LocalDaySchema }),
  z.strictObject({
    mode: z.literal('cut_back'),
    weeklyBudgetGrams: GramsSchema,
    dryDaysPerWeek: z.number().int().min(0).max(7),
    perOccasionCapGrams: GramsSchema.nullable(),
    weekStartsOn: z.literal([0, 1]),
  }),
  z.strictObject({ mode: z.literal('tracking') }),
]);
agrees<Same<z.infer<typeof GoalSchema>, Goal>>();

// ---------- safety check and triage ----------
export const TriSchema = z.enum(['yes', 'no', 'prefer_not_to_say']);
/**
 * The stored shape, field by field. It does NOT refuse `typicalDayGrams: 'not_asked'` beside an S1 other than
 * "None" (7.1 allows it only with "None"): a schema that did would make `completeSafetyCheck` reject and
 * leave the user without a safety check at all. The careful reading is in the rule instead: triage treats
 * that pair as a non-answer (amber at least, R-TRI-5), and the retake flow always asks S2 again.
 */
export const SafetyAnswersSchema = z.strictObject({
  daysPerWeek: z.enum(['0', '1_2', '3_4', '5_7', 'prefer_not_to_say']),
  typicalDayGrams: z.union([GramsSchema, z.literal('undisclosed'), z.literal('not_asked')]),
  morningDrink: TriSchema,
  symptomsWithout: z.enum(['yes', 'no', 'not_sure', 'never_gone_without', 'prefer_not_to_say']),
  pastSevereWithdrawal: TriSchema,
  sedativeOrOpioidUse: TriSchema,
  seizureCondition: TriSchema,
  pregnantOrTrying: TriSchema,
  liverDisease: TriSchema,
  interactingMedicine: TriSchema,
  licensedAuditTotal: z.number().int().min(0).max(40).optional(),
});
agrees<Same<z.infer<typeof SafetyAnswersSchema>, SafetyAnswers>>();

export const TierSchema = z.enum(['green', 'amber', 'red']);
agrees<Same<z.infer<typeof TierSchema>, Tier>>();
export const TriageReasonSchema = z.enum([
  'heavy_daily', 'morning_drink', 'symptoms', 'past_severe', 'sedatives', 'seizures',
  'audit_20_plus', 'logged_heavy_daily', 'heavy_budget', 'undisclosed',
  'pregnancy', 'liver', 'medicine', 'daily_drinking', 'raised_amount', 'under_purchase_age',
]);
agrees<Same<z.infer<typeof TriageReasonSchema>, TriageReason>>();
export const ResultCardIdSchema = z.enum(['urgent_same_day', 'withdrawal', 'pregnancy', 'abstinence_only', 'amber', 'green', 'undisclosed_line']);
agrees<Same<z.infer<typeof ResultCardIdSchema>, ResultCardId>>();
export const StoppingChoiceSchema = z.enum(['talk_first', 'already_spoke', 'stopping_anyway']);
agrees<Same<z.infer<typeof StoppingChoiceSchema>, StoppingChoice>>();
export const ClinicianContactSchema = z.enum(['not_yet', 'planned', 'done']);
agrees<Same<z.infer<typeof ClinicianContactSchema>, ClinicianContact>>();

export const TriageOutcomeSchema = z.strictObject({
  tier: TierSchema,
  reasons: z.array(TriageReasonSchema),
  withdrawalRisk: z.boolean(),
  abstinenceAdvised: z.boolean(),
  noDrinkingTargets: z.boolean(),
  urgentSameDay: z.boolean(),
  allowedModes: z.array(GoalModeSchema),
  defaultMode: GoalModeSchema.nullable(),
  cards: z.array(ResultCardIdSchema),
  configVersion: z.string().min(1).max(64),
  nextReaskOn: LocalDaySchema,
});
agrees<Same<z.infer<typeof TriageOutcomeSchema>, TriageOutcome>>();

export const HeavyWeeklyReferenceSchema = z.strictObject({
  grams: z.number().positive(),
  label: z.string().min(1),
  source: z.string().min(1),
  year: z.number().int().min(1990).max(2100),
});
/** mobile/src/content/safety/triage.config.json */
export const TriageConfigSchema = z.strictObject({
  version: z.string().min(1).max(64),
  heavyDailyGrams: z.number().positive(),
  amberTypicalDayGrams: z.number().positive(),
  heavyWeeklyReference: z.record(CountryCodeSchema, HeavyWeeklyReferenceSchema),
  minHeavyDailyGrams: z.number().positive(),
  stopWatchPriorDays: z.number().int().min(0).max(7),
  signedOffBy: z.string(),
  signedOffOn: z.string(),
});
agrees<Same<z.infer<typeof TriageConfigSchema>, TriageConfig>>();

// ---------- check-in vocabulary ----------
export const TriggerTagSchema = z.enum(['stress', 'social', 'celebration', 'boredom', 'time_of_day', 'out_of_nowhere', 'other']);
agrees<Same<z.infer<typeof TriggerTagSchema>, TriggerTag>>();
export const SosToolSchema = z.enum(['ride_wave', 'delay', 'reasons', 'reach_person', 'play_forward', 'halt', 'leave_situation']);
agrees<Same<z.infer<typeof SosToolSchema>, SosTool>>();
export const RecoveryActionSchema = z.enum([
  'sos_tool', 'coping_exercise', 'journal', 'reason_edit', 'reached_out', 'plan', 'lapse_debrief', 'reflection', 'safety_plan', 'self_care',
]);
agrees<Same<z.infer<typeof RecoveryActionSchema>, RecoveryAction>>();
export const LoggedCardCategorySchema = z.enum(['crisis', 'drinking_now', 'drink_driving', 'minor_signal']);
agrees<Same<z.infer<typeof LoggedCardCategorySchema>, LoggedCardCategory>>();

// ---------- companion ----------
export const StageSchema = z.literal([1, 2, 3, 4, 5]);
agrees<Same<z.infer<typeof StageSchema>, Stage>>();
export const PetMoodSchema = z.enum([
  'content', 'joyful', 'sleepy', 'concerned_loving', 'proud', 'playful', 'listening', 'calm_breathing', 'celebrating',
]);
agrees<Same<z.infer<typeof PetMoodSchema>, PetMood>>();

/** Ids of wardrobe items, decor pieces and found objects: short machine strings, never user text. */
export const ItemIdSchema = z.string().regex(/^[a-z0-9][a-z0-9_:.-]{0,63}$/);
/** uint32 (4.1 "Seed"). */
export const SeedSchema = z.number().int().min(0).max(0xffff_ffff);
/** A companion or nick name: 1-24 characters after trimming. */
export const NAME_MAX_CHARS = 24;
export const PetNameSchema = z.string().min(1).max(NAME_MAX_CHARS);

export const PetSchema = z.strictObject({
  species: SpeciesIdSchema,
  name: PetNameSchema,
  seed: SeedSchema,
  hatchedAt: IsoInstantSchema,
  wearing: z.array(ItemIdSchema).max(2),
  display: z.tuple([ItemIdSchema.nullable(), ItemIdSchema.nullable(), ItemIdSchema.nullable()]),
  lastChangedOn: LocalDaySchema.nullable(),
});
agrees<Same<z.infer<typeof PetSchema>, Pet>>();

export const KeepsakeKindSchema = z.enum([
  'day_we_met', 'arrived_with', 'stretch', 'trail', 'full_turn', 'brave_telling',
  'way_back', 'wave_jar', 'postcard', 'found_object', 'user_win', 'trail_friend',
]);
agrees<Same<z.infer<typeof KeepsakeKindSchema>, KeepsakeKind>>();
/** Lives in the log: NO free text. `ref` is a machine string and `title` an app-authored name (see KEEPSAKE constants). */
export const KeepsakeSchema = z.strictObject({
  id: IdSchema,
  kind: KeepsakeKindSchema,
  ref: z.string().regex(/^[A-Za-z0-9_:.-]{0,64}$/),
  title: z.string().max(80),
  day: LocalDaySchema,
  tally: z.number().int().min(1).max(1_000_000),
});
agrees<Same<z.infer<typeof KeepsakeSchema>, Keepsake>>();
export const KeepsakeTextSchema = z.strictObject({ userWords: z.string().max(280).nullable(), caption: z.string().max(280).nullable() });
agrees<Same<z.infer<typeof KeepsakeTextSchema>, KeepsakeText>>();

export const HighWaterSchema = z.strictObject({
  longestStretchDays: CountSchema,
  allTogetherAfDays: CountSchema,
  longestOnPlanRun: CountSchema,
  goalDaysTotal: CountSchema,
  showUpDays: CountSchema,
  roots: CountSchema,
  bondXp: CountSchema,
  stage: StageSchema,
  marks: z.number().int().min(0).max(9),
});
agrees<Same<z.infer<typeof HighWaterSchema>, HighWater>>();

// ---------- safety templates (mobile/src/content/safety/templates/*.json) ----------
export const SafetyTemplateSchema = z.strictObject({
  id: z.string().min(1),
  version: z.number().int().min(1),
  locale: z.literal('en'),
  category: z.union([
    RiskCategorySchema,
    z.enum(['withdrawal_info', 'medical_routing', 'pregnancy', 'pregnancy_urgent', 'bystander', 'tolerance', 'before_you_stop', 'stopping_now']),
  ]),
  title: z.string(),
  body: z.array(z.string()),
  actions: z.array(ResourceKindSchema),
  clinicalSignOff: ClinicalSignOffSchema.nullable(),
});
agrees<Same<z.infer<typeof SafetyTemplateSchema>, SafetyTemplate>>();
