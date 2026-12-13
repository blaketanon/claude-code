// Spec 4.4, 4.5, 8.6: marks, the Trail and its lanterns, and the fold of keepsake events (R-KEEP-5). Pure.
import {
  BODY_CHECK_BEFORE_CEREMONY_THRESHOLDS, LANTERNS, MARK_THRESHOLDS, TRAIL_STRUCTURES, TRAIL_THRESHOLDS, YEAR_RING_EVERY_DAYS, ceremonyId,
  yearRingId,
} from '@/contracts/constants';
import type { KeepsakeState } from '@/contracts/ports/rules';
import type { JourneyEvent, Keepsake, KeepsakeKind } from '@/contracts/types';

/** R-MARK-1: the number of thresholds in [1, 3, 7, 14, 30, 60, 90, 180, 365] that are <= goalDaysTotal. */
export function marksFor(goalDaysTotal: number): number {
  let marks = 0;
  for (const threshold of MARK_THRESHOLDS) if (goalDaysTotal >= threshold) marks += 1;
  return marks;
}

/** How many year rings `showUpDays` has earned: one at 365, then one more per further 365 (4.5). */
export function yearRingCount(showUpDays: number): number {
  return Math.floor(Math.max(0, showUpDays) / YEAR_RING_EVERY_DAYS);
}

/** R-TRAIL-1: the ids of the structures earned, in the order they were unlocked. */
export function trailStructureIds(showUpDays: number): string[] {
  const ids: string[] = TRAIL_STRUCTURES.filter((structure) => showUpDays >= structure.showUpDays).map((structure) => structure.id);
  for (let ring = 1; ring <= yearRingCount(showUpDays); ring += 1) ids.push(yearRingId(ring));
  return ids;
}

/** Every Trail threshold reached: the fixed table up to 365, then each further multiple of 365. */
export function trailThresholdsReached(showUpDays: number): number[] {
  const reached = TRAIL_THRESHOLDS.filter((threshold) => showUpDays >= threshold);
  for (let ring = 2; ring <= yearRingCount(showUpDays); ring += 1) reached.push(ring * YEAR_RING_EVERY_DAYS);
  return reached;
}

/**
 * R-TRAIL-2: with n = showUpDays mod 365, floor(n / 28) moon-lamps (0-13), floor((n mod 28) / 7) week-lamps
 * (0-3) and n mod 7 lanterns (0-6). When n returns to 0 the year ring takes their place.
 */
export function lanternCounts(showUpDays: number): { moonLamps: number; weekLamps: number; lanterns: number } {
  const n = Math.max(0, Math.floor(showUpDays)) % LANTERNS.yearDays;
  return {
    moonLamps: Math.floor(n / LANTERNS.daysPerMoonLamp),
    weekLamps: Math.floor((n % LANTERNS.daysPerMoonLamp) / LANTERNS.perWeekLamp),
    lanterns: n % LANTERNS.perWeekLamp,
  };
}

/** R-CER-3 / R-BC-1: the 1-day and 3-day stretch ceremonies are preceded by the body check. */
export function ceremonyNeedsBodyCheck(id: string): boolean {
  const ref = ceremonyId.parse(id);
  return ref !== null && ref.kind === 'stretch' && BODY_CHECK_BEFORE_CEREMONY_THRESHOLDS.includes(ref.days);
}

/**
 * R-KEEP-5: every keepsake ever earned, hidden ones included, in the order they were added: the
 * `keepsake_added` event folded with later `keepsake_updated` (a tally only rises) and `keepsake_hidden`
 * (the latest wins) events. A second `keepsake_added` with an id already seen is ignored.
 */
export function foldKeepsakes(events: readonly JourneyEvent[]): KeepsakeState[] {
  const byId = new Map<string, KeepsakeState>();
  const ordered = isSeqOrdered(events) ? events : [...events].sort((a, b) => a.seq - b.seq);
  for (const event of ordered) {
    if (event.type === 'keepsake_added') {
      if (!byId.has(event.keepsake.id)) byId.set(event.keepsake.id, { keepsake: event.keepsake, hidden: false, addedSeq: event.seq });
    } else if (event.type === 'keepsake_updated') {
      const known = byId.get(event.keepsakeId);
      if (known && event.tally > known.keepsake.tally) byId.set(event.keepsakeId, { ...known, keepsake: { ...known.keepsake, tally: event.tally } });
    } else if (event.type === 'keepsake_hidden') {
      const known = byId.get(event.keepsakeId);
      if (known) byId.set(event.keepsakeId, { ...known, hidden: event.hidden });
    }
  }
  return [...byId.values()].sort((a, b) => a.addedSeq - b.addedSeq);
}

function isSeqOrdered(events: readonly JourneyEvent[]): boolean {
  for (let i = 1; i < events.length; i += 1) if (events[i].seq < events[i - 1].seq) return false;
  return true;
}

/** The first keepsake of a kind (and `ref`, when given) in a folded list. */
export function findKeepsake(folded: readonly KeepsakeState[], kind: KeepsakeKind, ref?: string): Keepsake | null {
  for (const entry of folded) if (entry.keepsake.kind === kind && (ref === undefined || entry.keepsake.ref === ref)) return entry.keepsake;
  return null;
}
