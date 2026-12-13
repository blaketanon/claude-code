// Spec R-CER-1..4, R-BRK-1, 5.5 beat 2: which ceremonies are owed and not yet seen. Pure.
//
// `pendingCeremonies` says what is OWED; whether one may play now or waits behind "I kept something for you"
// is decided where it is shown, from the flags (R-CER-2), and its form (quiet for Trail, Way Back, a
// withdrawal-risk user's stretch keepsake from 14 days) from the id and the state. What this file guarantees:
//   - only confirmed days ever start a stretch ceremony (R-CER-1: reaches are built from S(d) = 'af' alone);
//   - a 1-, 3- or 7-day stretch ceremony is never owed on a day the withdrawal-risk flag holds, and never
//     again once the flag has held on any day since it became due (R-KEEP-2, 10.4, 11.2): a flag set by a
//     retake, R-TRI-LIVE or R-CB-2 after the keepsake was earned leaves the keepsake where it is (R-FLAG-8)
//     and takes the unseen ceremony away, whatever clinician contact says; clearing the flag later does not
//     bring it back ("not deferred");
//   - honoured pre-install days start no ceremony (5.6: "added quietly with the arrival date");
//   - nothing is owed while the clock is suspect (R-T5);
//   - a ceremony is held for at most 7 days, then it is no longer owed (R-CER-2); the break-complete flow is
//     owed until it is seen (R-BRK-1);
//   - a stretch ceremony that was already owed when its chapter (or on-plan run) ended stays owed for those
//     same 7 days: the drink that ended it arms the soft landing (or gentle day), and R-CER-2 holds the
//     ceremony behind the card; it is not dropped. One that was only confirmed afterwards is never owed.
import { HELD_CEREMONY_MAX_DAYS, WITHDRAWAL_RISK_SKIPPED_STRETCH_THRESHOLDS, ceremonyId } from '@/contracts/constants';

import type { DayModel } from '../journey/dayModel';
import { dayFromIndex } from '../time';
import type { BreakInfo } from './breaks';
import { trailThresholdsReached } from './index';
import type { StretchReach } from './stretch';
import type { WayBackModel } from './wayBack';

export interface OwedCeremony {
  id: string;
  kind: 'break' | 'stretch' | 'trail' | 'way_back';
  /** The day it became owed. */
  dueDay: number;
  /** Order among ceremonies of one kind owed on the same day: the threshold, or 0. */
  rank: number;
}

const KIND_ORDER: Record<OwedCeremony['kind'], number> = { break: 0, stretch: 1, trail: 2, way_back: 3 };

export function owedCeremonies(input: { days: DayModel; reaches: readonly StretchReach[]; wayBack: WayBackModel; currentBreak: BreakInfo | null }): OwedCeremony[] {
  const { days, reaches, wayBack, currentBreak } = input;
  const { view } = days;
  if (view.clockSuspect) return [];
  const seen = new Set<string>();
  view.each('ceremony_seen', (event) => seen.add(event.ceremonyId), true);
  const fresh = (dueDay: number): boolean => view.today - dueDay <= HELD_CEREMONY_MAX_DAYS;
  /** The withdrawal-risk flag held on some day from `dueDay` to today (at most 8 days, by `fresh`). */
  const flaggedSince = (dueDay: number): boolean => {
    for (let day = Math.min(dueDay, view.today); day <= view.today; day += 1) if (view.withdrawalRiskAt(day)) return true;
    return false;
  };

  const owed: OwedCeremony[] = [];
  if (currentBreak !== null && currentBreak.complete && !seen.has(currentBreak.ceremonyId)) {
    owed.push({ id: currentBreak.ceremonyId, kind: 'break', dueDay: currentBreak.end + 1, rank: 0 });
  }
  for (const reach of reaches) {
    if (reach.preInstall || seen.has(reach.ceremonyId)) continue;
    if (!reach.current && !reach.heldAfterEnd) continue;
    const dueDay = Math.max(reach.reachDay + 1, reach.confirmDay);
    if (!fresh(dueDay)) continue;
    // R-KEEP-2 / 10.4 / 11.2: "no 1-, 3- or 7-day milestone at all" for a withdrawal-risk user.
    if (WITHDRAWAL_RISK_SKIPPED_STRETCH_THRESHOLDS.includes(reach.threshold) && flaggedSince(dueDay)) continue;
    owed.push({ id: reach.ceremonyId, kind: 'stretch', dueDay, rank: reach.threshold });
  }
  for (const threshold of trailThresholdsReached(days.showUpDayList.length)) {
    const id = ceremonyId.trail(threshold);
    const dueDay = days.showUpDayList[threshold - 1];
    if (!seen.has(id) && fresh(dueDay)) owed.push({ id, kind: 'trail', dueDay, rank: threshold });
  }
  for (const day of wayBack.lanternDays) {
    const id = ceremonyId.wayBack(dayFromIndex(day));
    const dueDay = Math.max(day + 1, days.evidenceDayOf(day));
    if (!seen.has(id) && fresh(dueDay)) owed.push({ id, kind: 'way_back', dueDay, rank: 0 });
  }
  return owed.sort((a, b) => a.dueDay - b.dueDay || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.rank - b.rank);
}
