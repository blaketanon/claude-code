// Spec 4.6 and R-KEEP-1..4, R-BRK-1: the keepsake events the rules owe. Pure.
//
// The keepsakes made by a user action have their own command (The Day We Met, postcards, user wins, Trail
// friends). Everything here is earned by rule: stretch and Trail keepsakes, Arrived With, Brave Telling, The
// Way Back, the wave jar, found objects and Full Turn. A keepsake event holds no free text (4.6).
import {
  BRAVE_TELLING_CHECK_INS, FOUND_OBJECTS, FOUND_OBJECTS_FROM_STAGE, KEEPSAKE_TITLES, STRETCH_KEEPSAKES, TRAIL_KEEPSAKES, keepsakeRef,
} from '@/contracts/constants';
import type { IdGenerator } from '@/contracts/ports/clock';
import type { KeepsakeState } from '@/contracts/ports/rules';
import type { EventDraft, Keepsake, KeepsakeKind, SafetyAnswers } from '@/contracts/types';

import { stageForRoots } from '../growth';
import type { GrantLedger } from '../growth';
import type { DayModel } from '../journey/dayModel';
import { dayFromIndex } from '../time';
import { completedBreaks } from './breaks';
import { findKeepsake } from './index';
import type { StretchReach } from './stretch';
import type { WayBackModel } from './wayBack';

export interface KeepsakeContext {
  days: DayModel;
  ledger: GrantLedger;
  folded: readonly KeepsakeState[];
  reaches: readonly StretchReach[];
  wayBack: WayBackModel;
}

const SAFETY_ITEMS: readonly (keyof SafetyAnswers)[] = [
  'morningDrink', 'symptomsWithout', 'pastSevereWithdrawal', 'sedativeOrOpioidUse', 'seizureCondition', 'pregnantOrTrying', 'liverDisease',
  'interactingMedicine',
];

/**
 * R-KEEP-3: the day Brave Telling is earned, or null. The first of: a drinking-day report (an over-plan day
 * is always one), a strong craving, the lowest mood, any yes on the safety check, or the seventh honest check-in.
 */
export function braveTellingDay(days: DayModel): number | null {
  const { view } = days;
  let checkIns = 0;
  for (let i = 0; i < view.events.length; i += 1) {
    const event = view.events[i];
    let told = false;
    if (event.type === 'day_reported') told = event.status === 'drank';
    else if (event.type === 'check_in') {
      checkIns += 1;
      told = event.craving === 'strong' || event.mood === 'stormy' || checkIns >= BRAVE_TELLING_CHECK_INS;
    } else if (event.type === 'safety_check_completed') told = SAFETY_ITEMS.some((item) => event.answers[item] === 'yes');
    if (told) return view.effDay[i];
  }
  return null;
}

/** 3.3 step 6: one stone per SOS session in which a tool was completed. */
export function waveStones(days: DayModel): { count: number; firstDay: number | null } {
  const { view } = days;
  let count = 0;
  let firstDay: number | null = null;
  view.each(
    'sos_session',
    (event, index) => {
      if (event.tools.length === 0) return;
      count += 1;
      if (firstDay === null) firstDay = view.effDay[index];
    },
    true
  );
  return { count, firstDay };
}

/**
 * 11.6: each weekly reflection delivers one found object from stage 3, in the fixed order of 24. The day of
 * each object earned so far, oldest first.
 */
export function foundObjectDays(days: DayModel, ledger: GrantLedger): number[] {
  const { view } = days;
  const out: number[] = [];
  const weeks = new Set<string>();
  view.each(
    'reflection_done',
    (event, index) => {
      if (weeks.has(event.weekOf) || out.length >= FOUND_OBJECTS.length) return;
      weeks.add(event.weekOf);
      if (stageForRoots(ledger.rootsBefore(event.seq)) >= FOUND_OBJECTS_FROM_STAGE) out.push(view.effDay[index]);
    },
    true
  );
  return out;
}

export function dueKeepsakeEvents(context: KeepsakeContext, ids: IdGenerator): EventDraft[] {
  const { days, ledger, folded, reaches, wayBack } = context;
  const { view } = days;
  const out: EventDraft[] = [];
  const add = (kind: KeepsakeKind, ref: string, title: string, day: number, tally = 1): void => {
    const keepsake: Keepsake = { id: ids.next(), kind, ref, title, day: dayFromIndex(day), tally: Math.max(1, tally) };
    out.push({ type: 'keepsake_added', keepsake });
  };
  /** One object whose tally follows a count: added the first time, raised afterwards, never lowered. */
  const countTo = (kind: KeepsakeKind, ref: string, title: string, count: number, firstDay: number | null): void => {
    if (count < 1 || firstDay === null) return;
    const existing = findKeepsake(folded, kind, ref);
    if (existing === null) add(kind, ref, title, firstDay, count);
    else if (existing.tally < count) out.push({ type: 'keepsake_updated', keepsakeId: existing.id, tally: count });
  };

  // ---- R-KEEP-1 / R-KEEP-2: stretch keepsakes; re-reaching engraves a tally on the same object ----
  for (const { days: threshold, title } of STRETCH_KEEPSAKES) {
    const matching = reaches.filter((reach) => reach.threshold === threshold);
    countTo('stretch', keepsakeRef.stretch(threshold), title, matching.length, matching.length > 0 ? matching[0].evalDay : null);
  }

  // ---- Trail keepsakes: show-up days, every mode, every tier ----
  for (const { showUpDays, title } of TRAIL_KEEPSAKES) {
    if (days.showUpDayList.length < showUpDays || findKeepsake(folded, 'trail', keepsakeRef.trail(showUpDays)) !== null) continue;
    add('trail', keepsakeRef.trail(showUpDays), title, days.showUpDayList[showUpDays - 1]);
  }

  // ---- Arrived With {n} Days (5.6): once ----
  if (days.preInstallDays >= 1 && findKeepsake(folded, 'arrived_with') === null) {
    add('arrived_with', keepsakeRef.arrived_with(), KEEPSAKE_TITLES.arrived_with(days.preInstallDays), view.onboardingDay);
  }

  // ---- Brave Telling (R-KEEP-3): once ----
  const braveDay = braveTellingDay(days);
  if (braveDay !== null && findKeepsake(folded, 'brave_telling') === null) add('brave_telling', keepsakeRef.brave_telling(), KEEPSAKE_TITLES.brave_telling, braveDay);

  // ---- The Way Back (R-KEEP-4): one object; each return adds a notch ----
  countTo('way_back', keepsakeRef.way_back(), KEEPSAKE_TITLES.way_back, wayBack.notchDays.length, wayBack.notchDays[0] ?? null);

  // ---- Wave jar: one stone per completed SOS tool session ----
  const stones = waveStones(days);
  countTo('wave_jar', keepsakeRef.wave_jar(), KEEPSAKE_TITLES.wave_jar, stones.count, stones.firstDay);

  // ---- Found objects: one per weekly reflection from stage 3, 24 in fixed order ----
  foundObjectDays(days, ledger).forEach((day, index) => {
    const position = index + 1;
    if (findKeepsake(folded, 'found_object', keepsakeRef.found_object(position)) === null) {
      add('found_object', keepsakeRef.found_object(position), FOUND_OBJECTS[index], day);
    }
  });

  // ---- Full Turn (R-BRK-1): everyone who reaches the end date; a tally per completed break ----
  const finished = completedBreaks(days);
  countTo('full_turn', keepsakeRef.full_turn(), KEEPSAKE_TITLES.full_turn, finished.length, finished.length > 0 ? finished[0].end : null);

  return out;
}
