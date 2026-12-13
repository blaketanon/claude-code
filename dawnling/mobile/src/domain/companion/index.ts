// companion-content's engine (spec 9.10, R-REACT, R-GUARD, R-NOTE-3, R-CRISIS-TALK, 11.5). Pure TypeScript:
// no react, react-native or expo import, no I/O, no clock of its own.
//
//   import { companionRules } from '@/domain/companion';
//
// `companionRules` is the contract (contracts/ports/rules.ts, `CompanionRules`). The named exports below are
// extras for the modules that are built later.
import type { CompanionRules } from '@/contracts/ports/rules';

import { validateDeferredNote } from './deferredNote';
import { lintLanguage } from './lint';
import { selectCheckInReaction } from './reaction';
import { createScriptedCompanion, crisisLineFor } from './scripted';
import { buildStateNote, deriveGuardrails } from './stateNote';

export const companionRules: CompanionRules = {
  createScriptedCompanion,
  crisisLineFor,
  deriveGuardrails,
  buildStateNote,
  selectCheckInReaction,
  validateDeferredNote,
  lintLanguage,
};

// ---- extras ----
/** R-CRISIS-TALK over an explicit set of plain-voice lines (no hidden state): `crisisLinesFrom(plainLines).lineFor(...)`. */
export { CRAVING_STILL_STRONG, crisisLinesFrom, slotNumberFor } from './scripted';
export { activeFollowUpDeck, followUpDeckOfLine, nextFollowUp } from './crisisTalk';
export type { CrisisLines, WireLine } from './crisisTalk';
/** Scripted Talk's keyword intents; the selector uses `isIdentityQuestion` to answer identity questions locally (9.6 step 1). */
export { isIdentityQuestion, matchTalkIntent } from './intents';
export { reactionMomentFor } from './reaction';
export { isEligible, isStopPraiseBlocked, pickLine } from './select';
export type { LineContext } from './select';
export { stretchDaysFor, timeBucketAt } from './stateNote';
export { readingGrade } from './lint';
