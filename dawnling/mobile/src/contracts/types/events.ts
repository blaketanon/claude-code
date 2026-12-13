// Spec 7.1, "append-only event log".
import type { Craving, LoggedCardCategory, MoodReport, RecoveryAction, SosTool, TriggerTag } from './checkin';
import type { Goal } from './goals';
import type { Keepsake, SpeciesId, Stage } from './pet';
import type { Grams, Id, IsoInstant, LocalDay } from './primitives';
import type { ClinicianContact, SafetyAnswers, StoppingChoice, TriageOutcome } from './safety';

// ---------- append-only event log ----------
export interface EventBase {
  id: Id; seq: number;                // strictly increasing, gap-free; ordering is ALWAYS by seq
  at: IsoInstant; tz: string;         // IANA zone at write time
  tzOffsetMin: number; day: LocalDay; // journey day of `at`
  v: 1;
}
export type LastDrink = { kind: 'day'; day: LocalDay } | { kind: 'today' } | { kind: 'unknown' } | { kind: 'undisclosed' };
export type GrantReason =
  | 'first_win' | 'check_in' | 'goal_day' | 'recovery_action' | 'pre_install'
  | 'bond_check_in' | 'bond_note' | 'bond_reason' | 'bond_sos' | 'bond_reached_out' | 'bond_plan' | 'bond_plan_followup'
  | 'bond_debrief' | 'bond_reflection' | 'bond_clinician' | 'bond_safety_plan' | 'bond_return' | 'bond_petting';
export type JourneyEvent =
  | (EventBase & { type: 'journey_started'; lastDrink: LastDrink })
  | (EventBase & { type: 'safety_check_completed'; answers: SafetyAnswers; outcome: TriageOutcome })
  | (EventBase & { type: 'stopping_choice'; choice: StoppingChoice })
  | (EventBase & { type: 'clinician_contact'; status: ClinicianContact })
  | (EventBase & { type: 'risk_flag_set'; reason: 'logged_heavy_daily' | 'heavy_budget' })   // latches withdrawalRisk (R-TRI-13)
  | (EventBase & { type: 'goal_set'; goal: Goal })
  | (EventBase & { type: 'day_reported'; forDay: LocalDay; status: 'af' | 'drank'; grams: Grams | null;
        planned: boolean | null; drinkingNow: boolean; approximate: boolean;
        provisional: boolean;               // true for an 'af' (or 0-gram) report written on its own journey day ("so far", R-DAY-7)
        source: 'check_in' | 'lapse_flow' | 'sos' | 'catch_up' | 'correction' | 'welcome_back' })
  | (EventBase & { type: 'stretch_confirmed'; fromDay: LocalDay; throughDay: LocalDay })   // range: presumed / so-far / paused-unknown -> af
  | (EventBase & { type: 'check_in'; forDay: LocalDay; mood: MoodReport | null; craving: Craving | null; noteId: Id | null })
  | (EventBase & { type: 'stopping_now_seen'; context: 'onboarding' | 'chose_to_stop' | 'clinician_plan' | 'logged_no_alcohol' | 'flag_set_while_stopped' })
  | (EventBase & { type: 'body_check'; context: 'stop_moment' | 'watch' | 'h24' | 'd3' | 'help'; emergencySign: boolean; milderSign: boolean })
  | (EventBase & { type: 'recovery_action'; action: RecoveryAction; refId: Id | null })
  | (EventBase & { type: 'sos_session'; before: number; after: number | null; tools: SosTool[]; trigger: TriggerTag | null })
  | (EventBase & { type: 'lapse_flow'; forDay: LocalDay; step: 'opened' | 'debrief_done' | 'debrief_deferred' | 'closed' })
  | (EventBase & { type: 'reflection_done'; weekOf: LocalDay; reflectionId: Id })
  | (EventBase & { type: 'plan_followup'; planId: Id; outcome: 'kept' | 'partly' | 'not_this_time' })
  | (EventBase & { type: 'grant'; ledger: 'roots' | 'bond'; amount: number /* integer > 0 */; reason: GrantReason; key: string })
  | (EventBase & { type: 'keepsake_added'; keepsake: Keepsake })                 // no free text (4.6)
  | (EventBase & { type: 'keepsake_updated'; keepsakeId: Id; tally: number })    // latest wins; tally may only rise
  | (EventBase & { type: 'keepsake_hidden'; keepsakeId: Id; hidden: boolean })   // latest wins; still counts as earned
  | (EventBase & { type: 'ceremony_seen'; ceremonyId: string })      // e.g. 'stretch:2027-03-06:7', 'trail:30'
  | (EventBase & { type: 'high_water'; hw: HighWater })
  | (EventBase & { type: 'crisis_card_shown'; category: LoggedCardCategory; layer: 'device' | 'server' | 'body_check' })
  | (EventBase & { type: 'crisis_follow_up'; action: 'scheduled' | 'answered_ok' | 'answered_struggling' | 'dismissed' })
  | (EventBase & { type: 'flag_cleared'; flag: 'soft_landing' | 'crisis' | 'intoxicated' | 'minor_signal' })
  | (EventBase & { type: 'pause_set'; until: IsoInstant | null })     // null = until I return (R-PAUSE-1)
  | (EventBase & { type: 'pause_ended' })
  | (EventBase & { type: 'pet_changed'; from: SpeciesId; to: SpeciesId })
  | (EventBase & { type: 'backup_exported'; kind: 'encrypted' | 'readable' })
  | (EventBase & { type: 'clock_confirmed' });                        // re-bases `today` (R-T5)
// There is no event that lowers a high-water mark. The revision-1 `hw_recount` event was removed (R-STR-10, D22).
export interface HighWater {
  longestStretchDays: number; allTogetherAfDays: number; longestOnPlanRun: number;
  goalDaysTotal: number; showUpDays: number; roots: number; bondXp: number; stage: Stage; marks: number;
}

// ---------- helpers over the union (not in the spec; they add no shape) ----------
export type JourneyEventType = JourneyEvent['type'];
/** The variant of `JourneyEvent` with the given `type`. */
export type EventOf<T extends JourneyEventType> = Extract<JourneyEvent, { type: T }>;
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
/**
 * An event before the log store stamps it: everything except the `EventBase` fields. Features and commands
 * build drafts; `JourneyStore.appendBatch` adds `id`, `seq`, `at`, `tz`, `tzOffsetMin`, `day` and `v`.
 */
export type EventDraft = DistributiveOmit<JourneyEvent, keyof EventBase>;
export type DraftOf<T extends JourneyEventType> = Extract<EventDraft, { type: T }>;
