// Spec 7.1, "derived state (pure functions of the log + now; never stored as mutable numbers)".
import type { Goal } from './goals';
import type { Stage } from './pet';
import type { Grams, IsoInstant, LocalDay } from './primitives';
import type { ClinicianContact, StoppingChoice, TriageOutcome } from './safety';

// ---------- derived state (pure functions of the log + now; never stored as mutable numbers) ----------
export interface Chapter { startDay: LocalDay; endDay: LocalDay | null; confirmedDays: number }
export interface SafetyFlags {
  softLandingUntil: IsoInstant | null; gentleDayUntil: IsoInstant | null;
  intoxicatedUntil: IsoInstant | null; crisisActiveUntil: IsoInstant | null; crisisFollowUpDue: boolean;
  stopStart: LocalDay | null;         // first day of the most recent possible stop (R-FLAG-5); independent of goal mode
  bodyCheckWatch: boolean;            // withdrawalRisk and today - stopStart <= 5, in EVERY mode, whatever clinician contact says
  quietWindow: boolean;               // withdrawalRisk and (bodyCheckWatch, or abstinence mode with fewer than 7 confirmed days in a row); no clinician-contact term
  stopPraiseBlocked: boolean;         // R-REACT-1: parity today, or quietWindow, or mode is getting_ready / tracking
  paused: boolean; pausedUntil: IsoInstant | null;   // derived from pause_set / pause_ended (R-PAUSE-1)
  minorSignal: boolean; clockSuspect: boolean; integrityDegraded: boolean;
}
export interface EffectiveRisk {       // triage outcome combined with latched log-derived flags and the purchase-age rule
  withdrawalRisk: boolean; abstinenceAdvised: boolean; noDrinkingTargets: boolean;
}
export interface JourneyState {
  today: LocalDay; goal: Goal; triage: TriageOutcome | null; risk: EffectiveRisk; clinicianContact: ClinicianContact;
  stoppingChoice: StoppingChoice | null;
  dayStatus: Record<string, 'af' | 'drank' | 'presumed'>;   // absent = unknown; a "so far" day reads as 'presumed' until confirmed
  chapters: Chapter[];
  thisStretchDays: number; pendingDays: number; completedStretchDays: number;
  hoursSinceLastDrink: { hours: number; approximate: boolean } | null;
  longestStretchDays: number; allTogetherAfDays: number;    // max(derived, high water)
  onPlanRun: number; longestOnPlanRun: number;
  goalDaysTotal: number; showUpDays: number;
  last30: { goalMet: number; af: number; drank: number; unknown: number };
  comebacks: number;
  roots: number; stage: Stage; marks: number; bondXp: number; bondLevel: number;
  earned: { rootsForToday: number; cap: 6; doneForToday: boolean };
  week: { budgetGrams: Grams; usedGrams: Grams; dryDays: number; dryDaysTarget: number; evaluated: boolean } | null;
  trailStructures: string[]; pendingCeremonies: string[];
  flags: SafetyFlags;
}
