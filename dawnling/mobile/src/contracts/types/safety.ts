// Spec 7.1, "safety check and triage".
import type { GoalMode } from './goals';
import type { CountryCode, Grams, LocalDay } from './primitives';

// ---------- safety check and triage ----------
export type Tri = 'yes' | 'no' | 'prefer_not_to_say';          // prefer_not_to_say routes as yes
export interface SafetyAnswers {
  daysPerWeek: '0' | '1_2' | '3_4' | '5_7' | 'prefer_not_to_say';   // S1; prefer_not_to_say routes as 5_7
  typicalDayGrams: Grams | 'undisclosed' | 'not_asked';        // S2; 'not_asked' only when S1 = '0'; 'undisclosed' routes to at least amber
  morningDrink: Tri;                                           // S3
  symptomsWithout: 'yes' | 'no' | 'not_sure' | 'never_gone_without' | 'prefer_not_to_say'; // S4
  pastSevereWithdrawal: Tri;                                   // S5
  sedativeOrOpioidUse: Tri;                                    // S6
  seizureCondition: Tri;                                       // S7
  pregnantOrTrying: Tri;                                       // S8
  liverDisease: Tri;                                           // S9
  interactingMedicine: Tri;                                    // S10
  licensedAuditTotal?: number;                                 // only if a licensed AUDIT is ever administered
}
export type Tier = 'green' | 'amber' | 'red';
export type TriageReason =
  | 'heavy_daily' | 'morning_drink' | 'symptoms' | 'past_severe' | 'sedatives' | 'seizures'
  | 'audit_20_plus' | 'logged_heavy_daily' | 'heavy_budget' | 'undisclosed'
  | 'pregnancy' | 'liver' | 'medicine' | 'daily_drinking' | 'raised_amount' | 'under_purchase_age';
export interface TriageOutcome {
  tier: Tier; reasons: TriageReason[];
  withdrawalRisk: boolean;            // implies abstinenceAdvised; includes any log-derived flag still latched at write time
  abstinenceAdvised: boolean;
  noDrinkingTargets: boolean;         // pregnancy / trying / undisclosed on S8 / under local purchase age
  urgentSameDay: boolean;             // pregnancy AND withdrawalRisk
  allowedModes: GoalMode[]; defaultMode: GoalMode | null;   // null = no card highlighted (green and amber)
  cards: ResultCardId[];              // composed by R-TRI-12, in display order
  configVersion: string;              // bundled, clinically signed triage config
  nextReaskOn: LocalDay;              // +90 days
}
export type ResultCardId = 'urgent_same_day' | 'withdrawal' | 'pregnancy' | 'abstinence_only' | 'amber' | 'green' | 'undisclosed_line';
export type StoppingChoice = 'talk_first' | 'already_spoke' | 'stopping_anyway';
export type ClinicianContact = 'not_yet' | 'planned' | 'done';  // self-reported; changes copy and one Bond grant ONLY (I-ATTEST)
export interface HeavyWeeklyReference { grams: number; label: string; source: string; year: number }
export interface TriageConfig {       // mobile/src/content/safety/triage.config.json (signed off; remote may only tighten)
  version: string; heavyDailyGrams: number /* 80 */; amberTypicalDayGrams: number /* 60 */;
  heavyWeeklyReference: Record<CountryCode, HeavyWeeklyReference>;   // per country; lower published figure where guidance differs by sex (R-TRI-7)
  minHeavyDailyGrams: number /* 40: floor for remote tightening */;
  stopWatchPriorDays: number /* 3: of the 7 days before a dry day, how many must be drinking or unreported to start a body-check watch (R-FLAG-5) */;
  signedOffBy: string; signedOffOn: string;
}
