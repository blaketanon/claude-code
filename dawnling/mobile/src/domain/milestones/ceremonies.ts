// Spec R-CER-1..4, R-BRK-1, 5.5 beat 2: which ceremonies are owed and not yet seen. Pure.
//
// `pendingCeremonies` says what is OWED; whether one may play now or waits behind "I kept something for you"
// is decided where it is shown, from the flags (R-CER-2), and its form (quiet for Trail, Way Back, a
// withdrawal-risk user's stretch keepsake from 14 days) from the id and the state. What this file guarantees:
//   - only confirmed days ever start a stretch ceremony (R-CER-1: reaches are built from S(d) = 'af' alone);
//   - a withdrawal-risk user never has a 1-, 3- or 7-day ceremony (R-KEEP-2), whatever clinician contact says;
//   - honoured pre-install days start no ceremony (5.6: "added quietly with the arrival date");
//   - nothing is owed while the clock is suspect (R-T5);
//   - a ceremony is held for at most 7 days, then it is no longer owed (R-CER-2); the break-complete flow is
//     owed until it is seen (R-BRK-1).
import { HELD_CEREMONY_MAX_DAYS, ceremonyId } from '@/contracts/constants';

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

  const owed: OwedCeremony[] = [];
  if (currentBreak !== null && currentBreak.complete && !seen.has(currentBreak.ceremonyId)) {
    owed.push({ id: currentBreak.ceremonyId, kind: 'break', dueDay: currentBreak.end + 1, rank: 0 });
  }
  for (const reach of reaches) {
    if (!reach.current || reach.preInstall || seen.has(reach.ceremonyId)) continue;
    const dueDay = Math.max(reach.reachDay + 1, reach.confirmDay);
    if (fresh(dueDay)) owed.push({ id: reach.ceremonyId, kind: 'stretch', dueDay, rank: reach.threshold });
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
