// Spec 5.5 and R-KEEP-4: The Way Back. Pure.
//
// Beat 2 is the first goal day after a lapse or after an absence of 14+ days (a small lantern beside the
// door lantern); beat 3 is the third goal day (a notch on the keepsake). A drinking day on which parity
// holds, or in tracking or getting-ready mode, is never a lapse, so a daily drinker for whom every logged day
// is a goal day collects no lantern and no notch by drinking. The absence route is open to everyone.
//
// The same holds for the days AFTER a lapse: a walk back that a lapse started does not advance on a day
// where every logged day is a goal day (parity, tracking, getting ready). Otherwise one real lapse followed
// by the flag latching (R-TRI-LIVE, a retake) or by a change to tracking would let drinking days hang the
// lantern and cut the notch, which 5.5 and 4.6 rule out. Such a day neither advances the walk nor ends it,
// whatever was reported for it, so flipping its report changes nothing (I-PARITY).
import { EVERY_LOGGED_DAY_MODES, WAY_BACK } from '@/contracts/constants';
import type { JourneyEvent } from '@/contracts/types';

import type { GoalModel } from '../goals/goalDays';
import type { DayModel } from '../journey/dayModel';

export interface WayBackModel {
  /** The day of each beat 2, oldest first. */
  lanternDays: readonly number[];
  /** The day of each beat 3 (the third goal day), oldest first. */
  notchDays: readonly number[];
}

/**
 * Events that are not the user being here: what the rules append themselves, and the self-reported
 * clinician-contact tap, which may change nothing that can be earned (I-ATTEST).
 */
const NOT_PRESENCE: ReadonlySet<JourneyEvent['type']> = new Set(['grant', 'keepsake_added', 'keepsake_updated', 'high_water', 'risk_flag_set', 'clinician_contact']);

/** Days on which the user came back after 14 or more days with no activity at all. */
function returnDays(days: DayModel): Set<number> {
  const { view } = days;
  const returns = new Set<number>();
  let previous: number | null = null;
  for (let i = 0; i < view.events.length; i += 1) {
    if (view.suspect[i] || NOT_PRESENCE.has(view.events[i].type)) continue;
    const day = view.dayOf[i];
    if (previous !== null && day - previous >= WAY_BACK.absenceDays) returns.add(day);
    if (previous === null || day > previous) previous = day;
  }
  return returns;
}

export function buildWayBack(days: DayModel, goals: GoalModel): WayBackModel {
  const { view } = days;
  const returns = returnDays(days);
  const lanternDays: number[] = [];
  const notchDays: number[] = [];
  /** What started the walk that is under way: only an absence opens it to days on which every logged day counts. */
  let origin: 'lapse' | 'absence' | null = null;
  let goalDaysSince = 0;
  for (let day = view.onboardingDay; day < view.horizon; day += 1) {
    if (returns.has(day)) {
      origin = 'absence';
      goalDaysSince = 0;
    }
    if (goals.isLapse(day)) {
      origin = 'lapse';
      goalDaysSince = 0;
      continue;
    }
    if (origin === null || !goals.goalDaySet.has(day)) continue;
    if (origin === 'lapse' && (goals.parity(day) || EVERY_LOGGED_DAY_MODES.includes(view.modeAt(day)))) continue;
    goalDaysSince += 1;
    if (goalDaysSince === 1) lanternDays.push(day);
    if (goalDaysSince === WAY_BACK.goalDays) {
      notchDays.push(day);
      origin = null;
    }
  }
  return { lanternDays, notchDays };
}
