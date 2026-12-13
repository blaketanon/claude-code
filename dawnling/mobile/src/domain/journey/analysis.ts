// One reading of the log shared by every rule function. `JourneyStore.getDeriveInput()` hands the SAME input
// object to `derive`, `dueEvents`, `checkInQuestion` and the rest, so the reading is cached per input object
// and each part of it is built at most once.
import { EMPTY_HIGH_WATER } from '@/contracts/defaults';
import type { DeriveInput, KeepsakeState } from '@/contracts/ports/rules';
import type { HighWater, SafetyFlags } from '@/contracts/types';

import { deriveFlags } from '../flags';
import { buildGoalModel } from '../goals/goalDays';
import type { GoalModel } from '../goals/goalDays';
import { buildLedger } from '../growth';
import type { GrantLedger } from '../growth';
import { foldKeepsakes } from '../milestones';
import { currentBreak } from '../milestones/breaks';
import type { BreakInfo } from '../milestones/breaks';
import { owedCeremonies } from '../milestones/ceremonies';
import type { OwedCeremony } from '../milestones/ceremonies';
import { stretchReaches } from '../milestones/stretch';
import type { StretchReach } from '../milestones/stretch';
import { buildWayBack } from '../milestones/wayBack';
import type { WayBackModel } from '../milestones/wayBack';
import { buildDayModel } from './dayModel';
import type { DayModel } from './dayModel';
import { buildLogView } from './logView';
import type { LogInput, LogView } from './logView';

export interface Analysis {
  readonly input: DeriveInput;
  readonly view: LogView;
  readonly days: DayModel;
  readonly goals: GoalModel;
  readonly ledger: GrantLedger;
  readonly folded: readonly KeepsakeState[];
  readonly reaches: readonly StretchReach[];
  readonly wayBack: WayBackModel;
  readonly currentBreak: BreakInfo | null;
  readonly ceremonies: readonly OwedCeremony[];
  readonly flags: SafetyFlags;
  /** The high-water marks recorded by `high_water` events alone (R-LOG-4). */
  readonly loggedHighWater: HighWater;
  /** `loggedHighWater` raised by the manifest's mirror (`DeriveInput.highWater`): nothing shown is ever below it. */
  readonly highWater: HighWater;
  /**
   * Roots and Bond as the surviving log carries them forward: the best "mark at a `high_water` event + what
   * was granted after it". In a whole log this is simply the sum of the grants; after a lost chunk (R-LOG-5)
   * it lets growth continue from the kept mark instead of standing still until the log has caught up.
   */
  readonly carried: { roots: number; bondXp: number };
}

function lazy<T>(build: () => T): () => T {
  let done = false;
  let value: T | undefined;
  return () => {
    if (!done) {
      value = build();
      done = true;
    }
    return value as T;
  };
}

/** Component-wise maximum: a high-water mark can only be raised (R-STR-10). */
export function raiseHighWater(a: HighWater, b: HighWater): HighWater {
  return {
    longestStretchDays: Math.max(a.longestStretchDays, b.longestStretchDays),
    allTogetherAfDays: Math.max(a.allTogetherAfDays, b.allTogetherAfDays),
    longestOnPlanRun: Math.max(a.longestOnPlanRun, b.longestOnPlanRun),
    goalDaysTotal: Math.max(a.goalDaysTotal, b.goalDaysTotal),
    showUpDays: Math.max(a.showUpDays, b.showUpDays),
    roots: Math.max(a.roots, b.roots),
    bondXp: Math.max(a.bondXp, b.bondXp),
    stage: a.stage >= b.stage ? a.stage : b.stage,
    marks: Math.max(a.marks, b.marks),
  };
}

const cache = new WeakMap<object, Analysis>();

export function analyse(input: DeriveInput): Analysis {
  const known = cache.get(input);
  if (known !== undefined) return known;
  const view = lazy(() => buildLogView(input));
  const days = lazy(() => buildDayModel(view()));
  const goals = lazy(() => buildGoalModel(days()));
  const ledger = lazy(() => buildLedger(view()));
  const folded = lazy(() => foldKeepsakes(view().events));
  const reaches = lazy(() => stretchReaches(days(), goals()));
  const wayBack = lazy(() => buildWayBack(days(), goals()));
  const theBreak = lazy(() => currentBreak(days()));
  const ceremonies = lazy(() => owedCeremonies({ days: days(), reaches: reaches(), wayBack: wayBack(), currentBreak: theBreak() }));
  const flags = lazy(() =>
    deriveFlags({ view: view(), days: days(), goals: goals(), triageConfig: input.triageConfig, integrityDegraded: input.integrityDegraded })
  );
  const loggedHighWater = lazy(() => {
    let marks: HighWater = EMPTY_HIGH_WATER;
    view().each('high_water', (event) => {
      marks = raiseHighWater(marks, event.hw);
    }, true);
    return marks;
  });
  const highWater = lazy(() => (input.highWater === null ? loggedHighWater() : raiseHighWater(loggedHighWater(), input.highWater)));
  const carried = lazy(() => {
    const grants = ledger();
    let roots = grants.roots;
    let bondXp = grants.bondXp;
    view().each('high_water', (event) => {
      // `dueEvents` writes a mark AFTER the grants it counts, so everything granted later is on top of it.
      roots = Math.max(roots, event.hw.roots + grants.roots - grants.rootsBefore(event.seq));
      bondXp = Math.max(bondXp, event.hw.bondXp + grants.bondXp - grants.bondBefore(event.seq));
    }, true);
    return { roots, bondXp };
  });
  const analysis: Analysis = {
    input,
    get view() { return view(); },
    get days() { return days(); },
    get goals() { return goals(); },
    get ledger() { return ledger(); },
    get folded() { return folded(); },
    get reaches() { return reaches(); },
    get wayBack() { return wayBack(); },
    get currentBreak() { return theBreak(); },
    get ceremonies() { return ceremonies(); },
    get flags() { return flags(); },
    get loggedHighWater() { return loggedHighWater(); },
    get highWater() { return highWater(); },
    get carried() { return carried(); },
  };
  cache.set(input, analysis);
  return analysis;
}

/** The day model alone, for callers that hold only part of a `DeriveInput` (`logRisk`). */
export function readDays(input: LogInput): DayModel {
  return buildDayModel(buildLogView(input));
}
