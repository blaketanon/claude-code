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
/**
 * R-CRISIS-TALK over an explicit set of plain-voice lines: `crisisLinesFrom(plainLines).lineFor(...)`.
 * `companionRules.crisisLineFor` is the same selector over the bundled plain-lines.json; neither holds state.
 *
 * `recentLineIds` has the two scopes the contract names (RECENT_LINE_SCOPES; crisisTalk.ts): `crisisLineFor` /
 * `lineFor` take 'recent', the companion line ids of the current chat session; the scripted companion's `reply`
 * to `talk` / `chat` (and `followUp`) takes 'crisis' while a crisis is active, which only the selector builds:
 * `crisisScopeLineIds(session.openCrisis)`. A feature never seeds an id to name a category; `recordCrisisCard`
 * names it.
 */
export { STILL_LISTENING_LINE_ID, crisisLinesFrom, slotNumberFor } from './scripted';
/** The contract's constant (contracts/constants.ts), kept under this path for callers of the first build. */
export { CRAVING_STILL_STRONG } from '@/contracts/constants';
export { UNKNOWN_CATEGORY_LINE_IDS, activeFollowUpDeck, followUpDeckFor, followUpDeckOfLine, nextFollowUp } from './crisisTalk';
export type { CrisisLines, FollowUpOptions, LineIdScope, WireLine } from './crisisTalk';
/**
 * Scripted Talk's keyword intents; the selector uses `isIdentityQuestion` to answer identity questions locally
 * (9.6 step 1). `readTalk` is what the engine itself uses: the intent plus whether the message is only thanked.
 */
export { isIdentityQuestion, matchTalkIntent, readTalk } from './intents';
export type { ReadTalkOptions, TalkReading } from './intents';
export { reactionMomentFor } from './reaction';
export { isEligible, isStopPraiseBlocked, pickLine } from './select';
export type { LineContext } from './select';
export { stretchDaysFor, timeBucketAt } from './stateNote';
export { readingGrade } from './lint';
