// R-GROW-1: the follow-up events the rules owe for this log at `now` and that do not exist yet.
//
// Everything owed comes back from ONE call: the function folds its own result into a private copy of the log
// and looks again until nothing more is owed, so calling it once more after its result has been appended
// returns [] (I-IDEMP). Each kind of event is idempotent in its own way: a grant by its key, a keepsake by
// its kind and ref, a tally and a high-water mark by "only when it rises", a risk flag by "not while latched".
import { HEAVY_BUDGET_DAILY_MULTIPLE } from '@/contracts/constants';
import type { IdGenerator } from '@/contracts/ports/clock';
import type { DeriveInput } from '@/contracts/ports/rules';
import type { EventDraft, HighWater, Id, JourneyEvent } from '@/contracts/types';

import { logRiskOf } from '../flags';
import { dueBondGrants, dueRootsGrants, stageForRoots } from '../growth';
import { dueKeepsakeEvents } from '../milestones/keepsakes';
import { dayFromIndex } from '../time';
import { analyse, raiseHighWater } from './analysis';
import type { Analysis } from './analysis';
import { currentHighWater } from './derive';

/** More rounds than any real log needs: grants -> (risk flag -> grants) -> nothing. */
const MAX_ROUNDS = 6;

function risen(next: HighWater, logged: HighWater): boolean {
  return (
    next.longestStretchDays > logged.longestStretchDays ||
    next.allTogetherAfDays > logged.allTogetherAfDays ||
    next.longestOnPlanRun > logged.longestOnPlanRun ||
    next.goalDaysTotal > logged.goalDaysTotal ||
    next.showUpDays > logged.showUpDays ||
    next.roots > logged.roots ||
    next.bondXp > logged.bondXp ||
    next.stage > logged.stage ||
    next.marks > logged.marks
  );
}

/** What one reading of the log owes. */
function owedBy(analysis: Analysis, ids: IdGenerator): EventDraft[] {
  const { view, days, goals, ledger, input } = analysis;
  if (view.events.length === 0) return [];
  const out: EventDraft[] = [];

  const roots = dueRootsGrants(view, days, goals, ledger);
  const bond = dueBondGrants(view, ledger);
  out.push(...roots, ...bond);

  out.push(...dueKeepsakeEvents({ days, ledger, folded: analysis.folded, reaches: analysis.reaches, wayBack: analysis.wayBack }, ids));

  // R-TRI-LIVE and R-CB-2: latched as an event, and only while the flag is not already set (R-TRI-13).
  if (!view.withdrawalRiskAt(view.today)) {
    const goal = view.goal;
    if (logRiskOf(view, days, input.triageConfig.heavyDailyGrams).loggedHeavyDaily) out.push({ type: 'risk_flag_set', reason: 'logged_heavy_daily' });
    else if (goal.mode === 'cut_back' && goal.weeklyBudgetGrams >= HEAVY_BUDGET_DAILY_MULTIPLE * input.triageConfig.heavyDailyGrams) {
      out.push({ type: 'risk_flag_set', reason: 'heavy_budget' });
    }
  }

  // R-LOG-4: a `high_water` event whenever any component has risen, counting the grants of this same batch.
  const now = currentHighWater(analysis);
  const rootsAfter = Math.max(now.roots, analysis.carried.roots + roots.reduce((sum, grant) => sum + grant.amount, 0));
  const bondAfter = Math.max(now.bondXp, analysis.carried.bondXp + bond.reduce((sum, grant) => sum + grant.amount, 0));
  const stageAfter = stageForRoots(rootsAfter);
  const next: HighWater = { ...now, roots: rootsAfter, bondXp: bondAfter, stage: stageAfter > now.stage ? stageAfter : now.stage };
  if (risen(next, analysis.loggedHighWater)) out.push({ type: 'high_water', hw: raiseHighWater(next, analysis.loggedHighWater) });

  return out;
}

/** The drafts as the store would stamp them at `now` (R-T1), for the private copy of the log only. */
function stampForLookahead(analysis: Analysis, drafts: readonly EventDraft[]): JourneyEvent[] {
  const { view, input } = analysis;
  const last = view.events[view.events.length - 1];
  const day = dayFromIndex(view.stampDay);
  let seq = last === undefined ? 0 : last.seq;
  return drafts.map((draft) => {
    seq += 1;
    return { ...draft, id: `lookahead-${seq}` as Id, seq, at: input.now, tz: last === undefined ? 'UTC' : last.tz, tzOffsetMin: input.tzOffsetMin, day, v: 1 } as JourneyEvent;
  });
}

export function dueEvents(input: DeriveInput, ids: IdGenerator): EventDraft[] {
  const out: EventDraft[] = [];
  let analysis = analyse(input);
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const drafts = owedBy(analysis, ids);
    if (drafts.length === 0) break;
    out.push(...drafts);
    analysis = analyse({ ...input, events: [...analysis.view.events, ...stampForLookahead(analysis, drafts)] });
  }
  return out;
}
