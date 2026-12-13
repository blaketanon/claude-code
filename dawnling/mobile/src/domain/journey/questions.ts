// The questions other modules ask about the log besides `derive`: the check-in's first tap (R-T3), the range a
// confirm tap may cover (R-STR-9), the "Date unsure" list (R-T4/5), the lapse flow's rule facts (5.3), the
// weekly postcard's numbers (3.4), the break and The Way Back. All take the same `DeriveInput`. Pure.
import { ABSTINENCE_MODES, LAPSE_FLOW_REPEAT_DAYS, TOLERANCE_NOTE_MIN_CHAPTER_DAYS } from '@/contracts/constants';
import type { BreakSummary, CheckInQuestion, DeriveInput, LapseContext, WayBackState } from '@/contracts/ports/rules';
import type { DraftOf, JourneyEvent, LocalDay, MoodReport, WeekNote } from '@/contracts/types';

import { logRiskOf } from '../flags';
import { directBondGrantFor } from '../growth';
import { dayFromIndex, dayIndex, isYesterdayQuestionHour } from '../time';
import { analyse, readDays } from './analysis';
import { deriveFrom } from './derive';

/** R-T3. `about` is the user's toggle; a day before the onboarding day or after today is never offered. */
export function checkInQuestion(input: DeriveInput, about?: 'today' | 'yesterday'): CheckInQuestion {
  const { view, days } = analyse(input);
  const today = view.today;
  const yesterday = today - 1;
  const yesterdayOffered = yesterday >= view.onboardingDay;
  const yesterdayReported = yesterdayOffered && days.reported(yesterday);
  const wantsYesterday = about === undefined ? isYesterdayQuestionHour(input.now, input.tzOffsetMin, input.rolloverHour) && !yesterdayReported : about === 'yesterday';
  const primaryIs: CheckInQuestion['primaryIs'] = wantsYesterday && yesterdayOffered ? 'yesterday' : 'today';
  const primary = primaryIs === 'yesterday' ? yesterday : today;
  // Yesterday's only word is a "so far" one: the one-tap row comes first, at any time of day (R-DAY-7).
  const confirmDay = yesterdayOffered && days.soFar(yesterday) ? yesterday : null;
  return {
    primaryDay: dayFromIndex(primary),
    primaryIs,
    // The rule of `DayAnswer`: an alcohol-free report is "so far" when the day has not ended on the local clock.
    soFar: primary >= view.stampDay,
    alreadyReported: days.statusOf(primary) !== undefined,
    confirmDay: confirmDay === null ? null : dayFromIndex(confirmDay),
    alsoAskYesterday: primaryIs === 'today' && yesterdayOffered && !yesterdayReported,
  };
}

/**
 * R-STR-9: the latest unbroken run of days before today, inside the current chapter, each of which is
 * presumed (a "so far" day included) or unknown only because of a pause.
 */
export function confirmableRange(input: DeriveInput): { fromDay: LocalDay; throughDay: LocalDay; days: number } | null {
  const { view, days } = analyse(input);
  const confirmable = (day: number): boolean => {
    const status = days.effectiveOf(day);
    if (status === 'presumed') return true;
    // Unknown only because of a pause: without the pause the day would have been presumed (R-DAY-6).
    return status === undefined && view.pausedOn(day) && !days.reported(day) && ABSTINENCE_MODES.includes(view.modeAt(day));
  };
  const floor = Math.max(days.chapterStart, view.firstDay);
  let through = view.today - 1;
  while (through >= floor && !confirmable(through)) through -= 1;
  if (through < floor) return null;
  let from = through;
  while (from - 1 >= floor && confirmable(from - 1)) from -= 1;
  return { fromDay: dayFromIndex(from), throughDay: dayFromIndex(through), days: through - from + 1 };
}

/** R-T4 / R-T5: the clock-suspect events, in `seq` order (Journey's "Date unsure" list). */
export function suspectEvents(input: DeriveInput): JourneyEvent[] {
  const { view } = analyse(input);
  return view.events.filter((_event, index) => view.suspect[index]);
}

const MOOD_SCORE: Record<MoodReport, number> = { stormy: 1, cloudy: 2, okay: 3, bright: 4, glowing: 5 };

/**
 * 3.4 step 2: the deterministic numbers of the weekly postcard.
 * Goal days are counted over the last seven COMPLETE days (yesterday and the six before it): a day is a goal
 * day only once it is over (R-GOAL-5), so a window that ended today could never show a full week of seven.
 * Check-ins (days with a check-in), `sosUses` (SOS sessions) and the mood trend cover the seven journey days
 * ending today, so what the user did today is on the card they are looking at.
 * Mood trend: the average of the later half of the week's reported moods against the earlier half.
 */
export function weekSummary(input: DeriveInput): WeekNote {
  const { view, goals } = analyse(input);
  const from = view.today - 6;
  let goalDays = 0;
  for (const day of goals.goalDays) if (day >= view.today - 7 && day < view.today) goalDays += 1;
  const checkInDays = new Set<number>();
  const moods: number[] = [];
  let sosUses = 0;
  for (let i = 0; i < view.events.length; i += 1) {
    if (view.suspect[i] || view.dayOf[i] < from || view.dayOf[i] > view.today) continue;
    const event = view.events[i];
    if (event.type === 'check_in') {
      checkInDays.add(view.dayOf[i]);
      if (event.mood !== null) moods.push(MOOD_SCORE[event.mood]);
    } else if (event.type === 'sos_session') sosUses += 1;
  }
  return { goalDays, checkIns: checkInDays.size, sosUses, moodTrend: moodTrendOf(moods) };
}

function moodTrendOf(moods: readonly number[]): WeekNote['moodTrend'] {
  if (moods.length < 2) return 'flat';
  const half = Math.floor(moods.length / 2);
  const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
  const change = mean(moods.slice(moods.length - half)) - mean(moods.slice(0, half));
  if (change >= 0.5) return 'up';
  if (change <= -0.5) return 'down';
  return Math.max(...moods) - Math.min(...moods) >= 2 ? 'mixed' : 'flat';
}

/** R-BRK-1. */
export function breakSummary(input: DeriveInput): BreakSummary | null {
  const info = analyse(input).currentBreak;
  if (info === null) return null;
  return {
    startDay: dayFromIndex(info.start),
    endsOn: dayFromIndex(info.end),
    lengthDays: info.goal.lengthDays,
    afDays: info.afDays,
    complete: info.complete,
    ceremonyId: info.ceremonyId,
  };
}

/** 5.5. */
export function wayBack(input: DeriveInput): WayBackState {
  const analysis = analyse(input);
  const owed = analysis.ceremonies.filter((ceremony) => ceremony.kind === 'way_back');
  return {
    lanterns: analysis.wayBack.lanternDays.length,
    notches: deriveFrom(analysis).comebacks,
    beat2CeremonyId: owed.length > 0 ? owed[owed.length - 1].id : null,
  };
}

/** 5.3: rule facts for the flow after a drinking-day report about `forDay`. No copy. */
export function lapseContext(input: DeriveInput, forDay: LocalDay): LapseContext {
  const analysis = analyse(input);
  const { view, days, goals } = analysis;
  const day = dayIndex(forDay);
  const report = days.reportOf(day);
  const drank = days.statusOf(day) === 'drank' && report !== undefined && report.status === 'drank';
  const withdrawalRisk = view.withdrawalRiskAt(view.today);

  let kind: LapseContext['kind'] = 'not_a_lapse';
  if (drank) {
    if (ABSTINENCE_MODES.includes(view.modeAt(day))) kind = goals.parity(day) ? 'parity' : 'lapse';
    else if (goals.evaluatedCutBack(day) && goals.onPlan(day) === false) kind = 'over_plan';
  }

  // The full flow runs once per 7 days; reopening the flow for the SAME day is not a second run.
  let fullFlowRecently = false;
  let debriefRecently = false;
  view.each('lapse_flow', (event, index) => {
    if (view.today - view.dayOf[index] >= LAPSE_FLOW_REPEAT_DAYS) return;
    if (event.step === 'opened' && dayIndex(event.forDay) !== day) fullFlowRecently = true;
    if (event.step === 'debrief_done' || event.step === 'debrief_deferred') debriefRecently = true;
  });
  const fullFlow = kind !== 'not_a_lapse' && !fullFlowRecently;

  const closed = days.chapters.find((chapter) => chapter.end === day);
  const closedChapterDays = drank && closed !== undefined ? closed.confirmed : 0;

  return {
    kind,
    fullFlow,
    offerDebrief: fullFlow && !debriefRecently,
    drinkingNow: drank && report !== undefined && report.drinkingNow,
    beforeYouStopAgain: withdrawalRisk || logRiskOf(view, days, input.triageConfig.heavyDailyGrams).heavyEpisode,
    toleranceNote: closedChapterDays >= TOLERANCE_NOTE_MIN_CHAPTER_DAYS,
    closedChapterDays,
    withdrawalRiskFooter: withdrawalRisk,
  };
}

/** R-GOAL-3 for a day of an evaluated cut-back plan; null when the day is not evaluated. */
export function onPlan(input: DeriveInput, day: LocalDay): boolean | null {
  return analyse(input).goals.onPlan(dayIndex(day));
}

/** 4.8: "return after 3+ days" and petting, within today's limit for the action and the daily cap. */
export function directBondGrant(input: DeriveInput, reason: 'bond_return' | 'bond_petting'): DraftOf<'grant'> | null {
  const { view, ledger } = analyse(input);
  return directBondGrantFor(view, ledger, reason);
}

/** 5.3, R-TRI-8a, R-TRI-LIVE. */
export function logRisk(input: Pick<DeriveInput, 'events' | 'now' | 'tzOffsetMin' | 'rolloverHour' | 'triageConfig'>): { heavyEpisode: boolean; loggedHeavyDaily: boolean } {
  const days = readDays(input);
  return logRiskOf(days.view, days, input.triageConfig.heavyDailyGrams);
}

/**
 * Example 7 / R-STR-10: the counters as the log alone gives them, for Journey's fact line "From your log as
 * it stands: {derived}" beside a kept high-water number. Never used to lower anything.
 */
export function logDerivedCounters(input: DeriveInput): { longestStretchDays: number; allTogetherAfDays: number; goalDaysTotal: number; longestOnPlanRun: number } {
  const { days, goals } = analyse(input);
  return {
    longestStretchDays: days.derivedLongestStretch,
    allTogetherAfDays: days.derivedAllTogether,
    goalDaysTotal: goals.derivedGoalDaysTotal,
    longestOnPlanRun: goals.derivedLongestOnPlanRun,
  };
}
