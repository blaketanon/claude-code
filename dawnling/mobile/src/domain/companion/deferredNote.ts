// R-NOTE-3 (spec 9.7): may a deferred AI arrival note be shown now? Pure.
//
// The note was written by the model up to 36 hours earlier and has to stay true whatever happened in
// between, so anything that changes the tone the app owes the person drops it silently. `false` means: delete
// the note and use the scripted arrival line.
import { DEFERRED_NOTE } from '@/contracts/constants';
import type { ValidateDeferredNote } from '@/contracts/ports/rules';
import type { JourneyEvent } from '@/contracts/types';

const MS_PER_HOUR = 3_600_000;

/** "No drinking-day report, lapse flow, safety check, risk flag or crisis card has been appended since." */
function changesTheMoment(event: JourneyEvent): boolean {
  switch (event.type) {
    case 'day_reported':
      return event.status === 'drank';
    case 'lapse_flow':
    case 'safety_check_completed':
    case 'risk_flag_set':
    case 'crisis_card_shown':
      return true;
    default:
      return false;
  }
}

export const validateDeferredNote: ValidateDeferredNote = ({ note, now, aiConsent, state, eventsSince, passesFilter }) => {
  // Not expired. A note is valid for 36 hours (R-NOTE-1); one whose times do not parse, that claims a longer
  // life, or that was "created" after now (a clock that moved back) is not trusted.
  const nowMs = Date.parse(now);
  const createdMs = Date.parse(note.createdAt);
  const untilMs = Date.parse(note.validUntil);
  if (Number.isNaN(nowMs) || Number.isNaN(createdMs) || Number.isNaN(untilMs)) return false;
  const latestEnd = Math.min(untilMs, createdMs + DEFERRED_NOTE.validHours * MS_PER_HOUR);
  if (nowMs < createdMs || nowMs >= latestEnd) return false;

  // AI consent still granted.
  if (!aiConsent) return false;

  // No softLanding, gentleDay, crisisActive, intoxicated, quietWindow, paused or minorSignal flag.
  const { flags } = state;
  if (flags.softLandingUntil !== null || flags.gentleDayUntil !== null) return false;
  if (flags.crisisActiveUntil !== null || flags.intoxicatedUntil !== null) return false;
  if (flags.quietWindow || flags.paused || flags.minorSignal) return false;

  // Nothing appended since the note was requested that the note could contradict.
  if (eventsSince.some((event) => event.seq > note.logSeqAtCreation && changesTheMoment(event))) return false;

  // It passes the on-device output filter again (a missing or failing filter fails closed).
  if (note.wireText.trim() === '') return false;
  try {
    return passesFilter(note.wireText) === true;
  } catch {
    return false;
  }
};
