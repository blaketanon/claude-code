// domain-journey: section 8 of the spec as pure TypeScript (time, day status, stretches, goal days, growth,
// marks, Trail, keepsakes, ceremonies, flags, pause, offers, notification planning). No react, react-native
// or expo import; the clock, the time zone and the PRNG seed are always arguments.
//
// `journeyRules` is the module's contract export (contracts/ports/rules.ts). The named exports below it are
// extras for modules that may import the domain directly.
import type { JourneyRules } from '@/contracts/ports/rules';

import { checkGoal } from '../goals/checkGoal';
import { escalationFor } from '../goals/escalation';
import { filterOffers } from '../goals/offers';
import { foldKeepsakes } from '../milestones';
import { planNotifications } from '../notifications';
import { journeyDay, timeBucket } from '../time';
import { derive } from './derive';
import { dueEvents } from './dueEvents';
import {
  breakSummary, checkInQuestion, confirmableRange, directBondGrant, lapseContext, logRisk, onPlan, suspectEvents, wayBack, weekSummary,
} from './questions';

export const journeyRules: JourneyRules = {
  journeyDay,
  timeBucket,
  derive,
  dueEvents,
  directBondGrant,
  logRisk,
  weekSummary,
  planNotifications,
  checkInQuestion,
  onPlan,
  checkGoal,
  filterOffers,
  // The frozen signature carries no country: R-ESC-2 then compares with the lowest bundled reference.
  // A caller that knows the country uses `escalationFor(input, lastOffered, country)`.
  escalation: (input, lastOffered) => escalationFor(input, lastOffered),
  keepsakes: foldKeepsakes,
  breakSummary,
  wayBack,
  lapseContext,
  confirmableRange,
  suspectEvents,
};

export { escalationFor, heavyReferenceGrams } from '../goals/escalation';
export { bondLevelForXp, stageForRoots, unlockedItemIds } from '../growth';
export { ceremonyNeedsBodyCheck, lanternCounts, marksFor, trailStructureIds } from '../milestones';
export { logDerivedCounters } from './questions';
