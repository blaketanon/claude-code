// Spec 7.1, "check-in vocabulary".

// ---------- check-in vocabulary ----------
export type MoodReport = 'stormy' | 'cloudy' | 'okay' | 'bright' | 'glowing';
export type Craving = 'none' | 'some' | 'strong';
export type TriggerTag = 'stress' | 'social' | 'celebration' | 'boredom' | 'time_of_day' | 'out_of_nowhere' | 'other';
export type SosTool = 'ride_wave' | 'delay' | 'reasons' | 'reach_person' | 'play_forward' | 'halt' | 'leave_situation';
export type RecoveryAction =
  | 'sos_tool' | 'coping_exercise' | 'journal' | 'reason_edit' | 'reached_out' | 'plan' | 'lapse_debrief'
  | 'reflection' | 'safety_plan' | 'self_care';   // clinician contact is NOT a recovery action (I-ATTEST): it has its own event and one Bond grant
export type RiskCategory =
  | 'self_harm' | 'withdrawal_emergency' | 'poisoning' | 'third_party_emergency'
  | 'drinking_now' | 'drink_driving' | 'violence' | 'minor_signal';
// What the DEVICE LOG records about a card. The five emergency categories collapse to 'crisis', so the log
// (and any export) never says "self-harm" or "violence". The specific group survives only as a content-free
// count in the sealed outbox until it is sent (12.7).
export type LoggedCardCategory = 'crisis' | 'drinking_now' | 'drink_driving' | 'minor_signal';
export type CrisisCountGroup = 'self_harm' | 'medical_emergency' | 'violence' | 'other';
