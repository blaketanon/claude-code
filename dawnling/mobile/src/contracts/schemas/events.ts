// zod schemas for the append-only event log (spec 7.1 "append-only event log", 7.2, R-LOG-1..3).
// Every object is strict: the log never holds free text or an unknown field.
import { z } from 'zod';

import type { EventBase, EventDraft, JourneyEvent, JourneyEventType, LastDrink } from '../types';
import {
  ClinicianContactSchema, CravingSchema, GoalSchema, HighWaterSchema, KeepsakeSchema, LoggedCardCategorySchema, MoodReportSchema,
  RecoveryActionSchema, SafetyAnswersSchema, SosToolSchema, SpeciesIdSchema, StoppingChoiceSchema, TriageOutcomeSchema, TriggerTagSchema,
} from './domain';
import { GramsSchema, IdSchema, IsoInstantSchema, LocalDaySchema, agrees } from './primitives';
import type { Same } from './primitives';

/** `seq` of the first event of a log. */
export const FIRST_SEQ = 1;

const eventBaseShape = {
  id: IdSchema,
  seq: z.number().int().min(FIRST_SEQ),
  at: IsoInstantSchema,
  tz: z.string().min(1).max(64),
  tzOffsetMin: z.number().int().min(-840).max(840),
  day: LocalDaySchema,
  v: z.literal(1),
};
export const EventBaseSchema = z.strictObject(eventBaseShape);
agrees<Same<z.infer<typeof EventBaseSchema>, EventBase>>();

export const LastDrinkSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('day'), day: LocalDaySchema }),
  z.strictObject({ kind: z.literal('today') }),
  z.strictObject({ kind: z.literal('unknown') }),
  z.strictObject({ kind: z.literal('undisclosed') }),
]);
agrees<Same<z.infer<typeof LastDrinkSchema>, LastDrink>>();

export const GrantReasonSchema = z.enum([
  'first_win', 'check_in', 'goal_day', 'recovery_action', 'pre_install',
  'bond_check_in', 'bond_note', 'bond_reason', 'bond_sos', 'bond_reached_out', 'bond_plan', 'bond_plan_followup',
  'bond_debrief', 'bond_reflection', 'bond_clinician', 'bond_safety_plan', 'bond_return', 'bond_petting',
]);

/** 'stretch:{chapterStart}:{N}', 'trail:{N}', 'break:{startDay}' or 'way_back:{day}' (see ceremonyId in constants.ts). */
export const CEREMONY_ID_PATTERN = /^(stretch:\d{4}-\d{2}-\d{2}:\d{1,4}|trail:\d{1,6}|break:\d{4}-\d{2}-\d{2}|way_back:\d{4}-\d{2}-\d{2})$/;
/** Idempotency key of a grant: a machine string built by grantKey in constants.ts. */
export const GRANT_KEY_PATTERN = /^[a-z0-9_:-]{1,64}$/;

// One entry per event type: the fields besides EventBase. A draft is exactly one of these.
const bodies = {
  journey_started: z.strictObject({ type: z.literal('journey_started'), lastDrink: LastDrinkSchema }),
  safety_check_completed: z.strictObject({ type: z.literal('safety_check_completed'), answers: SafetyAnswersSchema, outcome: TriageOutcomeSchema }),
  stopping_choice: z.strictObject({ type: z.literal('stopping_choice'), choice: StoppingChoiceSchema }),
  clinician_contact: z.strictObject({ type: z.literal('clinician_contact'), status: ClinicianContactSchema }),
  risk_flag_set: z.strictObject({ type: z.literal('risk_flag_set'), reason: z.enum(['logged_heavy_daily', 'heavy_budget']) }),
  goal_set: z.strictObject({ type: z.literal('goal_set'), goal: GoalSchema }),
  day_reported: z.strictObject({
    type: z.literal('day_reported'),
    forDay: LocalDaySchema,
    status: z.enum(['af', 'drank']),
    grams: GramsSchema.nullable(),
    planned: z.boolean().nullable(),
    drinkingNow: z.boolean(),
    approximate: z.boolean(),
    provisional: z.boolean(),
    source: z.enum(['check_in', 'lapse_flow', 'sos', 'catch_up', 'correction', 'welcome_back']),
  }),
  stretch_confirmed: z.strictObject({ type: z.literal('stretch_confirmed'), fromDay: LocalDaySchema, throughDay: LocalDaySchema }),
  check_in: z.strictObject({
    type: z.literal('check_in'),
    forDay: LocalDaySchema,
    mood: MoodReportSchema.nullable(),
    craving: CravingSchema.nullable(),
    noteId: IdSchema.nullable(),
  }),
  stopping_now_seen: z.strictObject({
    type: z.literal('stopping_now_seen'),
    context: z.enum(['onboarding', 'chose_to_stop', 'clinician_plan', 'logged_no_alcohol', 'flag_set_while_stopped']),
  }),
  body_check: z.strictObject({
    type: z.literal('body_check'),
    context: z.enum(['stop_moment', 'watch', 'h24', 'd3', 'help']),
    emergencySign: z.boolean(),
    milderSign: z.boolean(),
  }),
  recovery_action: z.strictObject({ type: z.literal('recovery_action'), action: RecoveryActionSchema, refId: IdSchema.nullable() }),
  sos_session: z.strictObject({
    type: z.literal('sos_session'),
    before: z.number().int().min(0).max(10),
    after: z.number().int().min(0).max(10).nullable(),
    tools: z.array(SosToolSchema),
    trigger: TriggerTagSchema.nullable(),
  }),
  lapse_flow: z.strictObject({
    type: z.literal('lapse_flow'),
    forDay: LocalDaySchema,
    step: z.enum(['opened', 'debrief_done', 'debrief_deferred', 'closed']),
  }),
  reflection_done: z.strictObject({ type: z.literal('reflection_done'), weekOf: LocalDaySchema, reflectionId: IdSchema }),
  plan_followup: z.strictObject({ type: z.literal('plan_followup'), planId: IdSchema, outcome: z.enum(['kept', 'partly', 'not_this_time']) }),
  grant: z.strictObject({
    type: z.literal('grant'),
    ledger: z.enum(['roots', 'bond']),
    amount: z.number().int().min(1).max(100_000), // R-GROW-2: an integer > 0; no negative grant type exists
    reason: GrantReasonSchema,
    key: z.string().regex(GRANT_KEY_PATTERN),
  }),
  keepsake_added: z.strictObject({ type: z.literal('keepsake_added'), keepsake: KeepsakeSchema }),
  keepsake_updated: z.strictObject({ type: z.literal('keepsake_updated'), keepsakeId: IdSchema, tally: z.number().int().min(1).max(1_000_000) }),
  keepsake_hidden: z.strictObject({ type: z.literal('keepsake_hidden'), keepsakeId: IdSchema, hidden: z.boolean() }),
  ceremony_seen: z.strictObject({ type: z.literal('ceremony_seen'), ceremonyId: z.string().regex(CEREMONY_ID_PATTERN) }),
  high_water: z.strictObject({ type: z.literal('high_water'), hw: HighWaterSchema }),
  crisis_card_shown: z.strictObject({
    type: z.literal('crisis_card_shown'),
    category: LoggedCardCategorySchema,
    layer: z.enum(['device', 'server', 'body_check']),
  }),
  crisis_follow_up: z.strictObject({
    type: z.literal('crisis_follow_up'),
    action: z.enum(['scheduled', 'answered_ok', 'answered_struggling', 'dismissed']),
  }),
  flag_cleared: z.strictObject({ type: z.literal('flag_cleared'), flag: z.enum(['soft_landing', 'crisis', 'intoxicated', 'minor_signal']) }),
  pause_set: z.strictObject({ type: z.literal('pause_set'), until: IsoInstantSchema.nullable() }),
  pause_ended: z.strictObject({ type: z.literal('pause_ended') }),
  pet_changed: z.strictObject({ type: z.literal('pet_changed'), from: SpeciesIdSchema, to: SpeciesIdSchema }),
  backup_exported: z.strictObject({ type: z.literal('backup_exported'), kind: z.enum(['encrypted', 'readable']) }),
  clock_confirmed: z.strictObject({ type: z.literal('clock_confirmed') }),
} as const;

/** Every event type, in the order of the spec's union. */
export const JOURNEY_EVENT_TYPES = Object.keys(bodies) as JourneyEventType[];
agrees<Same<keyof typeof bodies, JourneyEventType>>();

/** An event before the store stamps it (no id, seq, at, tz, tzOffsetMin, day, v). */
export const EventDraftSchema = z.discriminatedUnion('type', [
  bodies.journey_started, bodies.safety_check_completed, bodies.stopping_choice, bodies.clinician_contact, bodies.risk_flag_set,
  bodies.goal_set, bodies.day_reported, bodies.stretch_confirmed, bodies.check_in, bodies.stopping_now_seen, bodies.body_check,
  bodies.recovery_action, bodies.sos_session, bodies.lapse_flow, bodies.reflection_done, bodies.plan_followup, bodies.grant,
  bodies.keepsake_added, bodies.keepsake_updated, bodies.keepsake_hidden, bodies.ceremony_seen, bodies.high_water,
  bodies.crisis_card_shown, bodies.crisis_follow_up, bodies.flag_cleared, bodies.pause_set, bodies.pause_ended, bodies.pet_changed,
  bodies.backup_exported, bodies.clock_confirmed,
]);
agrees<Same<z.infer<typeof EventDraftSchema>, EventDraft>>();

export const JourneyEventSchema = z.discriminatedUnion('type', [
  bodies.journey_started.extend(eventBaseShape), bodies.safety_check_completed.extend(eventBaseShape),
  bodies.stopping_choice.extend(eventBaseShape), bodies.clinician_contact.extend(eventBaseShape),
  bodies.risk_flag_set.extend(eventBaseShape), bodies.goal_set.extend(eventBaseShape), bodies.day_reported.extend(eventBaseShape),
  bodies.stretch_confirmed.extend(eventBaseShape), bodies.check_in.extend(eventBaseShape), bodies.stopping_now_seen.extend(eventBaseShape),
  bodies.body_check.extend(eventBaseShape), bodies.recovery_action.extend(eventBaseShape), bodies.sos_session.extend(eventBaseShape),
  bodies.lapse_flow.extend(eventBaseShape), bodies.reflection_done.extend(eventBaseShape), bodies.plan_followup.extend(eventBaseShape),
  bodies.grant.extend(eventBaseShape), bodies.keepsake_added.extend(eventBaseShape), bodies.keepsake_updated.extend(eventBaseShape),
  bodies.keepsake_hidden.extend(eventBaseShape), bodies.ceremony_seen.extend(eventBaseShape), bodies.high_water.extend(eventBaseShape),
  bodies.crisis_card_shown.extend(eventBaseShape), bodies.crisis_follow_up.extend(eventBaseShape), bodies.flag_cleared.extend(eventBaseShape),
  bodies.pause_set.extend(eventBaseShape), bodies.pause_ended.extend(eventBaseShape), bodies.pet_changed.extend(eventBaseShape),
  bodies.backup_exported.extend(eventBaseShape), bodies.clock_confirmed.extend(eventBaseShape),
]);
agrees<Same<z.infer<typeof JourneyEventSchema>, JourneyEvent>>();

/** `dl/log/chunk/{YYYY-MM}` and `ExportFile.events`. */
export const JourneyEventsSchema = z.array(JourneyEventSchema);

export type LogIssue =
  | { kind: 'seq'; index: number; expected: number; found: number }
  | { kind: 'duplicate_id'; index: number; id: string }
  | { kind: 'future_day'; index: number };

/**
 * The structural rules of a whole log that no single-event schema can check (R-LOG-2, R-IMP-1):
 * `seq` starts at 1 and rises by exactly 1; ids are unique; and a report is never about a future day
 * (R-T3): its `forDay` is at most the latest journey day the log had reached when it was written
 * (`today` can be held ahead of the event's own `day` after westward travel, R-T4, but never ahead of
 * every `day` written so far). Returns the first problem, or null.
 */
export function findLogIssue(events: readonly JourneyEvent[]): LogIssue | null {
  const seen = new Set<string>();
  let latestDay = '';
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    const expected = FIRST_SEQ + index;
    if (event.seq !== expected) return { kind: 'seq', index, expected, found: event.seq };
    if (seen.has(event.id)) return { kind: 'duplicate_id', index, id: event.id };
    seen.add(event.id);
    if (event.day > latestDay) latestDay = event.day;
    if ((event.type === 'day_reported' || event.type === 'check_in' || event.type === 'lapse_flow') && event.forDay > latestDay) {
      return { kind: 'future_day', index };
    }
    if (event.type === 'stretch_confirmed' && (event.throughDay > latestDay || event.fromDay > event.throughDay)) {
      return { kind: 'future_day', index };
    }
  }
  return null;
}
