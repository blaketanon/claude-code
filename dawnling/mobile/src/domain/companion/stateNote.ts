// Guardrail derivation (R-GUARD-1..6) and the typed StateNote (spec 9.6). Pure.
//
// These six booleans are the only thing that stops the model suggesting moderation to the wrong person or
// praising an abrupt stop, and the scripted companion obeys the same six (9.10), so each has an exact rule.
import type { BuildStateNote, DeriveGuardrails } from '@/contracts/ports/rules';
import type { GoalMode, Guardrails, IsoInstant, JourneyState, TimeBucket } from '@/contracts/types';

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_DAY = 1440;

/** R-GUARD-1: the goal modes in which moderation is never discussed. */
const NO_MODERATION_MODES: readonly GoalMode[] = ['alcohol_free', 'break', 'getting_ready'];
/** The modes in which "days in a row without alcohol" is the person's goal; elsewhere `stretchDays` is not applicable. */
const STRETCH_MODES: readonly GoalMode[] = ['alcohol_free', 'break'];
/** Upper bound of a count on the wire (`StateNoteSchema`). */
const MAX_WIRE_COUNT = 1_000_000;

/** R-T6 on the local clock: morning 05:00-10:59, afternoon 11:00-16:59, evening 17:00-20:59, night 21:00-04:59. */
export function timeBucketAt(now: IsoInstant, tzOffsetMin: number): TimeBucket {
  const utcMinutes = Math.floor(Date.parse(now) / MS_PER_MINUTE);
  const localMinutes = (((utcMinutes + tzOffsetMin) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const hour = Math.floor(localMinutes / 60);
  if (hour >= 5 && hour < 11) return 'morning';
  if (hour >= 11 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
}

/**
 * R-GUARD-1..6. `now` is part of the spec's signature and is not read: every `*Until` flag of `SafetyFlags`
 * is non-null exactly while the flag is active (contracts, `DeriveJourneyState`), so "is in the future" is
 * `!== null` and no consumer compares an instant with a clock again. A state that is a little stale can
 * therefore only keep a guardrail on for longer, never switch one off early.
 */
export const deriveGuardrails: DeriveGuardrails = (state, _now, today) => ({
  // R-GUARD-1
  noModerationTalk: NO_MODERATION_MODES.includes(state.goal.mode) || state.risk.abstinenceAdvised || state.risk.noDrinkingTargets,
  // R-GUARD-2: withdrawal risk in any mode, whatever `clinicianContact` says (I-ATTEST)
  noQuitCelebration: state.risk.withdrawalRisk || state.goal.mode === 'getting_ready' || state.flags.quietWindow,
  // R-GUARD-3
  softLanding: state.flags.softLandingUntil !== null || state.flags.gentleDayUntil !== null,
  // R-GUARD-4
  intoxicated: state.flags.intoxicatedUntil !== null,
  // R-GUARD-5
  crisisActive: state.flags.crisisActiveUntil !== null,
  // R-GUARD-6
  lowMoodCap: today.mood === 'stormy',
});

/**
 * `StateNote.stretchDays`: null when hidden by the user, during soft landing or a gentle day, when
 * `noQuitCelebration` holds, or when it is not applicable (9.6). "Not applicable" is read as: the goal is not
 * an alcohol-free one, or a crisis card is active (the plain voice mentions no days, counts or progress).
 * Only confirmed days are ever sent (R-STR-2: a "so far" or presumed day is not counted).
 */
export function stretchDaysFor(state: JourneyState, guardrails: Guardrails, hideStretch: boolean): number | null {
  if (hideStretch || guardrails.noQuitCelebration || guardrails.softLanding || guardrails.crisisActive) return null;
  if (!STRETCH_MODES.includes(state.goal.mode)) return null;
  return wireCount(state.completedStretchDays);
}

function wireCount(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(MAX_WIRE_COUNT, Math.max(0, Math.trunc(value)));
}

/** The typed StateNote of 9.6: enums, booleans and numbers only. Nothing the user typed can reach it. */
export const buildStateNote: BuildStateNote = (input) => {
  const guardrails = deriveGuardrails(input.state, input.now, input.today);
  return {
    species: input.pet.species,
    goalMode: input.state.goal.mode,
    timeBucket: timeBucketAt(input.now, input.tzOffsetMin),
    guardrails,
    moodToday: input.today.mood,
    cravingToday: input.today.craving,
    showUpDays: wireCount(input.state.showUpDays),
    stretchDays: stretchDaysFor(input.state, guardrails, input.hideStretch),
    disclosureDue: input.disclosureDue,
    // "only for weekly_postcard" (the request schema rejects a week on any other moment)
    week: input.moment === 'weekly_postcard' ? input.week : null,
  };
};
