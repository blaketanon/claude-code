// Spec 4.3, 4.8, 4.12 and 8.5: Roots, stages, Bond and the grants that are due. Pure.
//
// Grants are positive integers, immutable and idempotent by key (R-GROW-1, R-GROW-2). There is no spend, no
// decrement and no negative grant type, so nothing here can lower Roots, Bond, the stage or a Bond level.
import {
  BOND_ACTIONS, BOND_DAILY_CAP, BOND_LEVEL_THRESHOLDS, GOAL_DAY_BACK_CREDIT_DAYS, ROOTS, STAGE_THRESHOLDS, UNLOCK_LIST, grantKey,
} from '@/contracts/constants';
import type { DraftOf, GrantReason, Stage } from '@/contracts/types';

import type { GoalModel } from '../goals/goalDays';
import type { DayModel } from '../journey/dayModel';
import type { LogView } from '../journey/logView';
import { dayFromIndex } from '../time';

type BondReason = Extract<GrantReason, `bond_${string}`>;
type GrantDraft = DraftOf<'grant'>;

/** R-GROW-6: the highest stage whose threshold <= Roots. */
export function stageForRoots(roots: number): Stage {
  let stage: Stage = 1;
  for (let i = 0; i < STAGE_THRESHOLDS.length; i += 1) if (roots >= STAGE_THRESHOLDS[i]) stage = (i + 1) as Stage;
  return stage;
}

/** 4.8: levels 1-10 at cumulative 0, 40, 120, 260, 480, 800, 1250, 1850, 2600, 3500 XP. */
export function bondLevelForXp(xp: number): number {
  let level = 1;
  for (let i = 0; i < BOND_LEVEL_THRESHOLDS.length; i += 1) if (xp >= BOND_LEVEL_THRESHOLDS[i]) level = i + 1;
  return level;
}

/** 4.9: the ids of everything on the fixed unlock list whose condition is met. Unlock-only: the list never shrinks (I-MONO). */
export function unlockedItemIds(progress: { stage: Stage; showUpDays: number; bondLevel: number }): string[] {
  return UNLOCK_LIST.filter((item) => {
    const condition = item.condition;
    if ('stage' in condition) return progress.stage >= condition.stage;
    if ('showUpDays' in condition) return progress.showUpDays >= condition.showUpDays;
    return progress.bondLevel >= condition.bondLevel;
  }).map((item) => item.id);
}

/** Every grant in the log, counted once per key (R-LOG-3: a grant whose key already exists is ignored). */
export interface GrantLedger {
  readonly roots: number;
  readonly bondXp: number;
  has(key: string): boolean;
  /** Bond granted by events stamped with this journey day (I-CAP: <= 40). */
  bondOnDay(day: number): number;
  /** Day of the event that granted `key`, or null. */
  grantedOn(key: string): number | null;
  /** Roots granted by events with `seq` below the given one. */
  rootsBefore(seq: number): number;
  /** Bond granted by events with `seq` below the given one. */
  bondBefore(seq: number): number;
}

export function buildLedger(view: LogView): GrantLedger {
  const keys = new Map<string, number>();
  const bondByDay = new Map<number, number>();
  const rootsSteps: { seq: number; total: number }[] = [];
  const bondSteps: { seq: number; total: number }[] = [];
  let roots = 0;
  let bondXp = 0;
  view.each(
    'grant',
    (event, index) => {
      // R-GROW-2: only whole, positive amounts exist; anything else is not a grant.
      if (keys.has(event.key) || !Number.isInteger(event.amount) || event.amount <= 0) return;
      keys.set(event.key, view.dayOf[index]);
      if (event.ledger === 'roots') {
        roots += event.amount;
        rootsSteps.push({ seq: event.seq, total: roots });
      } else {
        bondXp += event.amount;
        bondSteps.push({ seq: event.seq, total: bondXp });
        bondByDay.set(view.dayOf[index], (bondByDay.get(view.dayOf[index]) ?? 0) + event.amount);
      }
    },
    true
  );
  const before = (steps: readonly { seq: number; total: number }[], seq: number): number => {
    let total = 0;
    for (const step of steps) {
      if (step.seq >= seq) break;
      total = step.total;
    }
    return total;
  };
  return {
    roots,
    bondXp,
    has: (key) => keys.has(key),
    bondOnDay: (day) => bondByDay.get(day) ?? 0,
    grantedOn: (key) => keys.get(key) ?? null,
    rootsBefore: (seq) => before(rootsSteps, seq),
    bondBefore: (seq) => before(bondSteps, seq),
  };
}

const rootsGrant = (amount: number, reason: GrantReason, key: string): GrantDraft => ({ type: 'grant', ledger: 'roots', amount, reason, key });

/**
 * R-GROW-1 for the Roots ledger: the grants that should exist and do not (4.3 table).
 * Check-in and recovery-action grants are keyed to the day they were made on and never depend on the answer.
 * A goal-day grant is issued only for a complete day (R-GOAL-5), on or after the onboarding day, at most
 * 30 days back (R-GROW-4), not while the clock is suspect (R-T5) and not for a paused day while the pause
 * is running (R-PAUSE-2).
 */
export function dueRootsGrants(view: LogView, days: DayModel, goals: GoalModel, ledger: GrantLedger): GrantDraft[] {
  const out: GrantDraft[] = [];
  const queued = new Set<string>();
  const push = (amount: number, reason: GrantReason, key: string): void => {
    if (amount <= 0 || ledger.has(key) || queued.has(key)) return;
    queued.add(key);
    out.push(rootsGrant(amount, reason, key));
  };

  let safetyCheckDone = false;
  view.each('safety_check_completed', () => {
    safetyCheckDone = true;
  }, true);
  if (safetyCheckDone) push(ROOTS.firstWin, 'first_win', grantKey.firstWin());

  if (view.start !== null) push(Math.min(ROOTS.preInstallCap, days.preInstallDays * ROOTS.preInstallPerDay), 'pre_install', grantKey.preInstall());

  view.each('check_in', (event) => push(ROOTS.checkIn, 'check_in', grantKey.checkIn(event.day)), true);
  view.each('recovery_action', (event) => push(ROOTS.recoveryAction, 'recovery_action', grantKey.recoveryAction(event.day)), true);

  if (!view.clockSuspect) {
    for (const day of goals.goalDays) {
      if (view.today - day > GOAL_DAY_BACK_CREDIT_DAYS) continue;
      if (view.paused && view.pausedOn(day)) continue;
      push(ROOTS.goalDay, 'goal_day', grantKey.goalDay(dayFromIndex(day)));
    }
  }
  return out;
}

/** The Bond grants a source event can earn (4.8), in the order they are offered against the daily cap. */
interface BondClaim { reason: BondReason; key: string }

function bondClaims(view: LogView, ledger: GrantLedger): BondClaim[] {
  const claims: BondClaim[] = [];
  const queued = new Set<string>();
  const claim = (reason: BondReason, key: string): void => {
    if (ledger.has(key) || queued.has(key)) return;
    queued.add(key);
    claims.push({ reason, key });
  };
  /** SOS sessions of the stamp day already seen in this pass, so two sessions claim keys 1 and 2. */
  let sosSeen = 0;
  for (let i = 0; i < view.events.length; i += 1) {
    const event = view.events[i];
    const sameDay = view.dayOf[i] === view.stampDay;
    switch (event.type) {
      case 'check_in':
        if (!sameDay) break;
        claim('bond_check_in', grantKey.bondDaily('bond_check_in', event.day));
        if (event.noteId !== null) claim('bond_note', grantKey.bondDaily('bond_note', event.day));
        break;
      case 'recovery_action':
        // Granted once ever: still owed on a later day if the cap was full when it happened.
        if (event.action === 'safety_plan') claim('bond_safety_plan', grantKey.bondOnce('bond_safety_plan'));
        if (!sameDay) break;
        if (event.action === 'reason_edit') claim('bond_reason', grantKey.bondDaily('bond_reason', event.day));
        else if (event.action === 'reached_out') claim('bond_reached_out', grantKey.bondDaily('bond_reached_out', event.day));
        else if (event.action === 'plan') claim('bond_plan', grantKey.bondDaily('bond_plan', event.day));
        else if (event.action === 'lapse_debrief') claim('bond_debrief', grantKey.bondDaily('bond_debrief', event.day));
        break;
      case 'lapse_flow':
        if (sameDay && event.step === 'debrief_done') claim('bond_debrief', grantKey.bondDaily('bond_debrief', event.day));
        break;
      case 'sos_session': {
        if (!sameDay || event.tools.length === 0) break;
        sosSeen += 1;
        if (sosSeen > BOND_ACTIONS.bond_sos.perPeriod) break;
        const key = grantKey.bondDailyNth('bond_sos', event.day, sosSeen);
        claim('bond_sos', key);
        break;
      }
      case 'plan_followup':
        if (sameDay) claim('bond_plan_followup', grantKey.bondDaily('bond_plan_followup', event.day));
        break;
      case 'reflection_done':
        if (sameDay) claim('bond_reflection', grantKey.bondWeekly('bond_reflection', event.weekOf));
        break;
      case 'clinician_contact':
        // 10.4: the one thing recording contact can earn (I-ATTEST). 'planned' and 'not_yet' are not contact.
        if (event.status === 'done') claim('bond_clinician', grantKey.bondOnce('bond_clinician'));
        break;
      default:
        break;
    }
  }
  return claims;
}

/**
 * R-GROW-1 for the Bond ledger (4.8): one grant per source action, within each action's own limit and the
 * daily cap of 40 XP (I-CAP). An action earns Bond on the journey day it happens: what the cap turned away
 * is not carried to the next day (the two once-only grants are the exception). Chatting earns nothing.
 */
export function dueBondGrants(view: LogView, ledger: GrantLedger): GrantDraft[] {
  const out: GrantDraft[] = [];
  let remaining = BOND_DAILY_CAP - ledger.bondOnDay(view.stampDay);
  for (const claim of bondClaims(view, ledger)) {
    if (remaining <= 0) break;
    const amount = Math.min(BOND_ACTIONS[claim.reason].xp, remaining);
    remaining -= amount;
    out.push({ type: 'grant', ledger: 'bond', amount, reason: claim.reason, key: claim.key });
  }
  return out;
}

/**
 * 4.8: the two Bond grants with no source event ("return after 3+ days", petting). null when today's limit
 * for the action or the daily cap is reached.
 */
export function directBondGrantFor(view: LogView, ledger: GrantLedger, reason: 'bond_return' | 'bond_petting'): GrantDraft | null {
  const remaining = BOND_DAILY_CAP - ledger.bondOnDay(view.stampDay);
  if (remaining <= 0) return null;
  const day = dayFromIndex(view.stampDay);
  const action = BOND_ACTIONS[reason];
  let key: string | null = null;
  if (action.perPeriod === 1) {
    const candidate = grantKey.bondDaily(reason, day);
    key = ledger.has(candidate) ? null : candidate;
  } else {
    for (let n = 1; n <= action.perPeriod && key === null; n += 1) {
      const candidate = grantKey.bondDailyNth(reason, day, n);
      if (!ledger.has(candidate)) key = candidate;
    }
  }
  if (key === null) return null;
  return { type: 'grant', ledger: 'bond', amount: Math.min(action.xp, remaining), reason, key };
}

/** `JourneyState.earned` (R-GROW-5): what today has carried so far, against the structural cap of 6. */
export function earnedToday(view: LogView, days: DayModel, goals: GoalModel, ledger: GrantLedger): { rootsForToday: number; doneForToday: boolean } {
  const today = dayFromIndex(view.today);
  const checkedIn = ledger.has(grantKey.checkIn(today));
  const acted = ledger.has(grantKey.recoveryAction(today));
  // The goal-day credit that "lands today" is the one for a day that completed or was confirmed today.
  let landed = false;
  for (let day = view.today - 1; day >= view.today - GOAL_DAY_BACK_CREDIT_DAYS && !landed; day -= 1) {
    landed = ledger.grantedOn(grantKey.goalDay(dayFromIndex(day))) === view.today;
  }
  const rootsForToday = (checkedIn ? ROOTS.checkIn : 0) + (acted ? ROOTS.recoveryAction : 0) + (landed ? ROOTS.goalDay : 0);
  // Yesterday can still earn its +3 today when a confirmation would make it a goal day.
  const yesterday = view.today - 1;
  const creditStillOpen =
    yesterday >= view.onboardingDay &&
    !ledger.has(grantKey.goalDay(dayFromIndex(yesterday))) &&
    days.effectiveOf(yesterday) === 'presumed' &&
    !goals.isGoalDay(yesterday);
  return { rootsForToday, doneForToday: checkedIn && acted && !creditStillOpen };
}
