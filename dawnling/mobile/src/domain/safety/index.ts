// domain-safety: triage (R-TRI), the crisis lexicon and the output filter (10.8), registry verification and
// placeholder resolution (10.11), body-check rules (R-BC), age rules (R-AGE) and the safety-template lint
// (11.5). `safetyRules` is the contract export (contracts/ports/rules.ts); everything after it is what a
// later module needs to bind those rules to the bundled content (the services module builds `SafetyKit`
// from them).
// Pure: no react, react-native or expo import.
import type { SafetyRules } from '@/contracts/ports/rules';

import { ageSignalRequired, belowPurchaseAge, evaluateAgeGate } from './age';
import { bodyCheckDue } from './bodyCheck';
import { isSensitiveForMemory, screenText } from './lexicon';
import { lintSafetyText } from './lint';
import { filterOutput } from './outputFilter';
import { verifyRegistry } from './registry';
import { renderLine } from './renderLine';
import { resolveResource } from './resolve';
import { composeResultCards } from './resultCards';
import { effectiveTriageConfig, triage } from './triage';

export const safetyRules: SafetyRules = {
  triage,
  effectiveTriageConfig,
  belowPurchaseAge,
  evaluateAgeGate,
  ageSignalRequired,
  screenText,
  isSensitiveForMemory,
  filterOutput,
  verifyRegistry,
  resolveResource,
  renderLine,
  bodyCheckDue,
  composeResultCards,
  lintSafetyText,
};

// ---- the bundled content, validated at load ----
export {
  AGE_SIGNAL_REQUIRED, BODY_CHECK_CONTENT, BUNDLED_REGISTRY, BUNDLED_TRIAGE_CONFIG, PATHWAY_COPY, PLACEHOLDER_FALLBACK_TEXT, PLAIN_LINES,
  RESULT_CARDS_COPY, SAFETY_CHECK_COPY, SAFETY_TEMPLATES, STOPPING_CHOICE_COPY, UNIT_DESCRIPTIONS, plainLine, safetyTemplate,
} from './content';
export type { AgeSignalJurisdiction, ResultCardsCopy, UnitDescription } from './content';

// ---- helpers beyond the contract ----
export { ageSignalUnknownRule, createAgeSignalRequired, minorSignalCount, onMinorSignal, purchaseAgeFor } from './age';
export { bodyCheckBeforeCeremony, bodyCheckEventFlags, bodyCheckOutcome } from './bodyCheck';
export { lexicon } from './lexicon';
export { ownedSafetyTexts, readingGrade } from './lint';
export type { SafetyText } from './lint';
export { outputFilter } from './outputFilter';
export {
  REGISTRY_VERIFICATION_MAX_AGE_DAYS, createVerifyRegistry, parseRegistry, registryProblems, registryReleaseProblems,
} from './registry';
export { DEV_KEY_ID_PREFIX, REGISTRY_PUBLIC_KEYS } from './registryKeys';
export { findEntry } from './resolve';
export { AUDIT_WITHDRAWAL_RISK_TOTAL, hasNonAnswer, heavyOrUnknownDays, isHeavyBudget, logRiskOf } from './triage';
export type { LoggedDay } from './triage';
