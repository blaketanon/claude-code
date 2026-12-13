// Spec 8.9: notification planning (R-NOT-1..9) and the property I-NOTIF.
// The deck below is TEST DATA with the wording of spec 11.4; the shipped deck is authored by
// companion-content and reaches the planner as an argument (the planner uses no other text).
import * as fc from 'fast-check';

import { NOTIFICATION_LADDER_DAYS } from '@/contracts/constants';
import { DEFAULT_NOTIFICATION_PREFS } from '@/contracts/defaults';
import type { PlannedNotification } from '@/contracts/ports/platform';
import type { NotificationLine, PlanNotificationsInput } from '@/contracts/ports/rules';
import { addDays, dayIndex, instantMs, isoInstant } from '@/contracts/schemas/primitives';
import { arbIsoInstant, arbTzOffsetMin } from '@/contracts/testing/arbitraries';
import { GREEN_NEW_USER, MID_BREAK, PAUSED, RED_TIER_QUIET_WINDOW, journeyState } from '@/contracts/testing/fixtures';
import type { IsoInstant, JourneyState, LocalDay, NotificationPrefs } from '@/contracts/types';

import { isInQuietHours, localDateIndexOfMs, localMinutesOfMs, parseClock, weekdayOfIndex } from '../../time';
import { planNotifications } from '../index';

const DECK: NotificationLine[] = [
  { id: 'daily.1', category: 'daily_note', text: "Morning. The light's good today. No rush.", discreet: true },
  { id: 'daily.2', category: 'daily_note', text: "Got 30 seconds? I'd like to hear how things went — however they went.", discreet: true },
  { id: 'daily.3', category: 'daily_note', text: 'A small hello from the Haven.', discreet: true },
  { id: 'daily.4', category: 'daily_note', text: "A smooth stone turned up by the path. That's the whole news.", discreet: true },
  { id: 'daily.5', category: 'daily_note', text: "Whenever suits you, I've got a minute.", discreet: true },
  { id: 'daily.6', category: 'daily_note', text: "Yesterday you did a hard thing. I noticed. That's all.", discreet: true, requires: ['after_recovery_action'] },
  { id: 'ladder.1', category: 'ladder_note', text: 'No catching up needed. Everything here keeps.', discreet: true },
  { id: 'ladder.2', category: 'ladder_note', text: 'A leaf landed on the path today. I left it there.', discreet: true },
  { id: 'ladder.3', category: 'ladder_note', text: "Nothing to report. That's a good report.", discreet: true },
  { id: 'tricky.1', category: 'tricky_time', text: "It's that hour you told me about. Want to do the ten-minute thing together?", discreet: true },
  { id: 'milestone.1', category: 'milestone', text: "Today's a day worth marking. Come and see what I made.", discreet: true },
  { id: 'milestone.2', category: 'milestone', text: '{n} days. I made you something.', discreet: false, requires: ['n_plural'] },
  { id: 'calm.1', category: 'calm', text: 'Same spot, same me. Nothing here has changed. Come by when you feel like it.', discreet: true },
  { id: 'reflection.1', category: 'weekly_reflection', text: 'I drew our week on a postcard. Two minutes, whenever you like.', discreet: true },
  { id: 'wake.1', category: 'wake_me', text: 'You asked me for a nudge today. Here it is.', discreet: true },
];

/** Sat 6 Mar 2027, 20:00 UTC. */
const NOW = '2027-03-06T20:00:00.000Z' as IsoInstant;
const PREFS: NotificationPrefs = {
  ...DEFAULT_NOTIFICATION_PREFS,
  permission: 'granted',
  dailyNoteAt: '09:00',
  categories: { dailyNote: true, trickyTime: false, milestones: true, weeklyReflection: false },
};
const plan = (changes: Partial<PlanNotificationsInput> = {}, prefs: Partial<NotificationPrefs> = {}): PlannedNotification[] =>
  planNotifications({ now: NOW, tzOffsetMin: 0, prefs: { ...PREFS, ...prefs }, state: MID_STRETCH, deck: DECK, petName: 'Pebb', seed: 123456789, recoveryActionToday: false, ...changes });
/** A green alcohol-free user 20 confirmed days in (no stretch threshold within reach), today 6 Mar. */
const MID_STRETCH: JourneyState = journeyState(GREEN_NEW_USER, { thisStretchDays: 21, pendingDays: 1, completedStretchDays: 20, dayStatus: { '2027-03-06': 'presumed' } });
const offsetOf = (note: PlannedNotification): number => localDateIndexOfMs(instantMs(note.fireAt), 0) - dayIndex('2027-03-06' as LocalDay);

describe('8.9 notification planning', () => {
  it('R-NOT-1: the decay ladder from the last open: days 1, 2, 3, then 5, 7, 10, 14, 21, 28, then nothing', () => {
    const notes = plan();
    expect(notes.map(offsetOf)).toEqual([1, 2, 3, 5, 7, 10, 14, 21, 28]);
    expect(NOTIFICATION_LADDER_DAYS).toEqual([1, 2, 3, 5, 7, 10, 14, 21, 28]);
    expect(notes.map((note) => note.category)).toEqual(['daily_note', 'daily_note', 'daily_note', 'ladder_note', 'ladder_note', 'ladder_note', 'ladder_note', 'ladder_note', 'ladder_note']);
    expect(notes[0]).toMatchObject({ id: 'daily_note:2027-03-07', fireAt: '2027-03-07T09:00:00.000Z', title: 'Pebb' });
    // The ladder ends silently: nothing from day 30 on, and no line talks about going quiet.
    expect(notes.every((note) => instantMs(note.fireAt) < instantMs(NOW) + 30 * 86_400_000)).toBe(true);
    // Measured from the LAST open: opening again moves the whole ladder.
    const later = plan({ now: '2027-03-09T20:00:00.000Z' as IsoInstant });
    expect(later[0].fireAt).toBe('2027-03-10T09:00:00.000Z');
    // The plan is the same for the same input, and needs a permission and a chosen time.
    expect(plan()).toEqual(notes);
    expect(plan({}, { permission: 'denied' })).toEqual([]);
    expect(plan({}, { permission: 'unasked' })).toEqual([]);
    expect(plan({}, { dailyNoteAt: null })).toEqual([]);
    expect(plan({}, { categories: { ...PREFS.categories, dailyNote: false, milestones: false } })).toEqual([]);
  });

  it('R-NOT-2: at most 1 a day by default; a second only for a tricky-time note; hard caps 2 a day, 8 in any 7 days, 4 h apart', () => {
    const tricky = { trickyTime: { days: [0, 1, 2, 3, 4, 5, 6], at: '18:00' }, categories: { ...PREFS.categories, trickyTime: true } };
    // One a day: on a ladder day the daily note keeps its place; on other days the tricky-time note is the only one.
    const single = plan({}, { ...tricky, maxPerDay: 1 });
    const perDay = new Map<number, string[]>();
    for (const note of single) perDay.set(offsetOf(note), [...(perDay.get(offsetOf(note)) ?? []), note.category]);
    expect([...perDay.values()].every((categories) => categories.length === 1)).toBe(true);
    expect(perDay.get(1)).toEqual(['daily_note']);
    expect(perDay.get(4)).toEqual(['tricky_time']);
    // Two a day: the second is always the tricky-time note, and never more than 8 in any 7 days.
    const double = plan({}, { ...tricky, maxPerDay: 2 });
    const byDay = new Map<number, string[]>();
    for (const note of double) byDay.set(offsetOf(note), [...(byDay.get(offsetOf(note)) ?? []), note.category]);
    expect(byDay.get(1)).toEqual(['daily_note', 'tricky_time']);
    for (const categories of byDay.values()) {
      expect(categories.length).toBeLessThanOrEqual(2);
      if (categories.length === 2) expect(categories.filter((category) => category === 'tricky_time')).toHaveLength(1);
    }
    for (let first = 0; first <= 28; first += 1) expect(double.filter((note) => offsetOf(note) >= first && offsetOf(note) <= first + 6).length).toBeLessThanOrEqual(8);
    // Days 1-7 hold five ladder notes; three tricky-time notes fill the window to 8 and the rest are dropped.
    expect(double.filter((note) => offsetOf(note) >= 1 && offsetOf(note) <= 7).length).toBe(8);
    // At least 4 h apart: a tricky time 2 h after the daily note loses its place on ladder days.
    const close = plan({}, { ...tricky, trickyTime: { days: [0, 1, 2, 3, 4, 5, 6], at: '11:00' }, maxPerDay: 2 });
    const times = close.map((note) => instantMs(note.fireAt)).sort((a, b) => a - b);
    for (let i = 1; i < times.length; i += 1) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(4 * 3_600_000);
    expect(close.filter((note) => offsetOf(note) === 1).map((note) => note.category)).toEqual(['daily_note']);
  });

  it('R-NOT-3: nothing inside quiet hours: an item that would fall inside is dropped, not shifted', () => {
    expect(plan({}, { dailyNoteAt: '07:30' })).toEqual([]);
    expect(plan({}, { dailyNoteAt: '22:00' })).toEqual([]);
    expect(plan({}, { dailyNoteAt: '21:59' })).toHaveLength(9);
    expect(plan({}, { dailyNoteAt: '08:00' })).toHaveLength(9);
    // The user's own quiet hours, and the local clock of the user's zone.
    expect(plan({}, { quiet: { from: '08:00', to: '10:00' } })).toEqual([]);
    const sydney = plan({ tzOffsetMin: 600 });
    expect(sydney[0].fireAt).toBe('2027-03-07T23:00:00.000Z');
    expect(sydney.every((note) => localMinutesOfMs(instantMs(note.fireAt), 600) === 9 * 60)).toBe(true);
  });

  it('R-NOT-4: soft landing or gentle day: one calm note a day and nothing else; crisis: nothing for 24 h; paused: nothing at all, except the nudge asked for on the day a timed pause ends', () => {
    const tricky = { trickyTime: { days: [0, 1, 2, 3, 4, 5, 6], at: '18:00' }, categories: { ...PREFS.categories, trickyTime: true }, maxPerDay: 2 as const };
    for (const flag of ['softLandingUntil', 'gentleDayUntil'] as const) {
      const until = '2027-03-09T12:00:00.000Z' as IsoInstant;
      const state = journeyState(MID_STRETCH, { thisStretchDays: 0, flags: { [flag]: until } });
      const notes = plan({ state }, tricky);
      const during = notes.filter((note) => note.fireAt < until);
      expect(during.map((note) => [offsetOf(note), note.category])).toEqual([[1, 'calm'], [2, 'calm'], [3, 'calm']]);
      expect(during.every((note) => note.lineId === 'calm.1')).toBe(true);
      // After it ends the ordinary notes return.
      expect(notes.filter((note) => note.fireAt >= until).map((note) => note.category)).toEqual(expect.arrayContaining(['tricky_time', 'ladder_note']));
    }
    // Crisis active: nothing until it ends.
    const crisis = plan({ state: journeyState(MID_STRETCH, { flags: { crisisActiveUntil: '2027-03-07T20:00:00.000Z' as IsoInstant } }) }, tricky);
    expect(crisis.every((note) => note.fireAt >= '2027-03-07T20:00:00.000Z')).toBe(true);
    expect(crisis.length).toBeGreaterThan(0);
    expect(crisis.some((note) => offsetOf(note) === 1)).toBe(false);
    // Paused: nothing at all: no ladder, no tricky-time note, and no "wake me" dated inside the pause.
    // (The PAUSED fixture's timed pause ends on 17 Mar at 09:00.)
    expect(PAUSED.flags).toMatchObject({ paused: true, pausedUntil: '2027-03-17T09:00:00.000Z' });
    expect(plan({ state: PAUSED }, tricky)).toEqual([]);
    expect(plan({ state: PAUSED }, { ...tricky, wakeMeOn: '2027-03-10' as LocalDay })).toEqual([]);
    expect(plan({ state: PAUSED }, { ...tricky, wakeMeOn: '2027-03-16' as LocalDay })).toEqual([]);
    // "Nudge me on that day?" sets wakeMeOn to the day the pause ends. A pause that runs out by itself
    // triggers no re-plan, so that one note is planned while the pause is still running, and nothing else is.
    expect(plan({ state: PAUSED }, { ...tricky, wakeMeOn: '2027-03-17' as LocalDay })).toEqual([
      { id: 'wake_me:2027-03-17', fireAt: '2027-03-17T09:00:00.000Z', category: 'wake_me', title: 'Pebb', body: 'You asked me for a nudge today. Here it is.', lineId: 'wake.1' },
    ]);
    expect(plan({ state: PAUSED }, { ...tricky, wakeMeOn: '2027-03-20' as LocalDay })).toMatchObject([{ category: 'wake_me', id: 'wake_me:2027-03-20', fireAt: '2027-03-20T09:00:00.000Z' }]);
    // The reviewer's case: a 7-day pause set at 20:00 ends at 20:00 a week later; the nudge for that day is kept.
    const sevenDays = journeyState(MID_STRETCH, { flags: { paused: true, pausedUntil: '2027-03-13T20:00:00.000Z' as IsoInstant } });
    for (const wakeMeOn of ['2027-03-13', '2027-03-14', '2027-03-25'] as LocalDay[]) {
      expect(plan({ state: sevenDays }, { wakeMeOn }).map((note) => note.id)).toEqual([`wake_me:${wakeMeOn}`]);
    }
    expect(plan({ state: sevenDays }, { wakeMeOn: '2027-03-12' as LocalDay })).toEqual([]);
    // It still obeys the other rules: quiet hours drop it, and without the request there is nothing.
    expect(plan({ state: sevenDays }, { wakeMeOn: '2027-03-13' as LocalDay, dailyNoteAt: '07:00' })).toEqual([]);
    expect(plan({ state: sevenDays }, { wakeMeOn: null })).toEqual([]);
    // "Until I return" has no end day: nothing at all, "wake me" included.
    expect(plan({ state: journeyState(MID_STRETCH, { flags: { paused: true, pausedUntil: null } }) }, { wakeMeOn: '2027-03-20' as LocalDay })).toEqual([]);
    expect(plan({ state: journeyState(MID_STRETCH, { flags: { paused: true, pausedUntil: null } }) }, tricky)).toEqual([]);
  });

  it('R-NOT-5: a milestone note only when the threshold would be crossed within 3 days of the last open, never while praise is blocked, and its text reveals nothing', () => {
    // Five confirmed days and today (6 Mar) "so far": tomorrow is the seventh day of the stretch, still in
    // progress. Seven Mornings can first run on 8 Mar, once the seventh day is over and confirmed, so that is
    // the day of the note: "I made you something" must be true when it is read.
    const close = journeyState(GREEN_NEW_USER, { thisStretchDays: 6, pendingDays: 1, completedStretchDays: 5, dayStatus: { '2027-03-06': 'presumed' } });
    const notes = plan({ state: close });
    expect(notes[0]).toMatchObject({ category: 'daily_note', id: 'daily_note:2027-03-07' });
    expect(notes[1]).toMatchObject({ category: 'milestone', id: 'milestone:2027-03-08', fireAt: '2027-03-08T09:00:00.000Z', lineId: 'milestone.1', body: "Today's a day worth marking. Come and see what I made." });
    expect(notes.filter((note) => note.category === 'milestone')).toHaveLength(1);
    expect(notes.map(offsetOf)).toEqual([1, 2, 3, 5, 7, 10, 14, 21, 28]);
    // Six days complete and today the seventh: the ceremony can run tomorrow.
    const tomorrow = journeyState(GREEN_NEW_USER, { thisStretchDays: 7, pendingDays: 1, completedStretchDays: 6, dayStatus: { '2027-03-06': 'presumed' } });
    expect(plan({ state: tomorrow }).filter((note) => note.category === 'milestone').map(offsetOf)).toEqual([1]);
    // Seven complete: the ceremony is waiting in the app today, and no note is planned for it.
    const reached = journeyState(GREEN_NEW_USER, { thisStretchDays: 8, pendingDays: 1, completedStretchDays: 7, dayStatus: { '2027-03-06': 'presumed' } });
    expect(plan({ state: reached }).some((note) => note.category === 'milestone')).toBe(false);
    // Three days out is still planned; four is not (and day 4 is not on the ladder anyway).
    const three = journeyState(GREEN_NEW_USER, { thisStretchDays: 5, pendingDays: 1, completedStretchDays: 4, dayStatus: { '2027-03-06': 'presumed' } });
    expect(plan({ state: three }).filter((note) => note.category === 'milestone').map(offsetOf)).toEqual([3]);
    const four = journeyState(GREEN_NEW_USER, { thisStretchDays: 4, pendingDays: 1, completedStretchDays: 3, dayStatus: { '2027-03-06': 'presumed' } });
    expect(plan({ state: four }).some((note) => note.category === 'milestone')).toBe(false);
    expect(plan().some((note) => note.category === 'milestone')).toBe(false);
    // The same count without a report for today (a morning open): five days through yesterday, the note in two days.
    const morning = journeyState(GREEN_NEW_USER, { thisStretchDays: 5, pendingDays: 0, completedStretchDays: 5, dayStatus: {} });
    expect(plan({ state: morning, now: '2027-03-06T08:00:00.000Z' as IsoInstant }).filter((note) => note.category === 'milestone').map((note) => note.id)).toEqual(['milestone:2027-03-08']);
    // Spec 5.8, Example 1: on the install evening (one day "so far") the next ceremony is First Light on 7 Mar;
    // on 7 Mar (one confirmed, today "so far") it is Three Stones on 9 Mar, "when 8 Mar is confirmed as the third day".
    const installEvening = journeyState(GREEN_NEW_USER, { thisStretchDays: 1, pendingDays: 1, completedStretchDays: 0, dayStatus: { '2027-03-06': 'presumed' } });
    expect(plan({ state: installEvening }).filter((note) => note.category === 'milestone').map((note) => note.id)).toEqual(['milestone:2027-03-07']);
    const secondEvening = journeyState(GREEN_NEW_USER, {
      today: '2027-03-07' as LocalDay, thisStretchDays: 2, pendingDays: 1, completedStretchDays: 1, dayStatus: { '2027-03-06': 'af', '2027-03-07': 'presumed' },
    });
    expect(plan({ state: secondEvening, now: '2027-03-07T21:00:00.000Z' as IsoInstant }).filter((note) => note.category === 'milestone').map((note) => note.id)).toEqual(['milestone:2027-03-09']);
    // Never while stopPraiseBlocked: a withdrawal-risk user, getting-ready or tracking mode, any quiet window.
    for (const blocked of [
      journeyState(close, { flags: { stopPraiseBlocked: true } }),
      journeyState(RED_TIER_QUIET_WINDOW, { thisStretchDays: 6 }),
      journeyState(close, { goal: { mode: 'tracking' }, flags: { stopPraiseBlocked: true } }),
      journeyState(close, { goal: { mode: 'getting_ready' }, flags: { stopPraiseBlocked: true } }),
    ]) {
      expect(plan({ state: blocked }).some((note) => note.category === 'milestone')).toBe(false);
    }
    // The category can be switched off; with discreet mode off the count line may be used, with its number.
    expect(plan({ state: close }, { categories: { ...PREFS.categories, milestones: false } }).some((note) => note.category === 'milestone')).toBe(false);
    const open = Array.from({ length: 40 }, (_, seed) => plan({ state: close, seed }, { discreet: false })[1]);
    expect(open.every((note) => note.category === 'milestone')).toBe(true);
    expect(new Set(open.map((note) => note.body))).toEqual(new Set(["Today's a day worth marking. Come and see what I made.", '7 days. I made you something.']));
    // An evaluated cut-back plan counts its on-plan run (complete days): 12 on plan, the 14th is complete in two days.
    const cutBack = journeyState(close, {
      goal: { mode: 'cut_back', weeklyBudgetGrams: 100, dryDaysPerWeek: 2, perOccasionCapGrams: null, weekStartsOn: 1 },
      onPlanRun: 12, week: { budgetGrams: 100, usedGrams: 0, dryDays: 0, dryDaysTarget: 2, evaluated: true },
    });
    expect(plan({ state: cutBack }).filter((note) => note.category === 'milestone').map(offsetOf)).toEqual([2]);
    expect(plan({ state: journeyState(cutBack, { onPlanRun: 13 }) }).filter((note) => note.category === 'milestone').map(offsetOf)).toEqual([1]);
    // A plan that is not evaluated has no milestone: a withdrawal-risk user's (R-CB-4: `evaluated` false) and
    // one kept by a user with `noDrinkingTargets` (R-CB-5: no `week` at all).
    expect(plan({ state: journeyState(cutBack, { week: { budgetGrams: 100, usedGrams: 0, dryDays: 0, dryDaysTarget: 2, evaluated: false } }) }).some((note) => note.category === 'milestone')).toBe(false);
    expect(plan({ state: journeyState(cutBack, { week: null }) }).some((note) => note.category === 'milestone')).toBe(false);
  });

  it('R-NOT-6: tricky-time notes for at most 7 days after the last open; the weekly-reflection note replaces that day\'s daily note', () => {
    const tricky = plan({}, { trickyTime: { days: [0, 1, 2, 3, 4, 5, 6], at: '18:00' }, categories: { dailyNote: false, trickyTime: true, milestones: false, weeklyReflection: false } });
    expect(tricky.every((note) => note.category === 'tricky_time')).toBe(true);
    // The first open was at 20:00, after today's tricky hour: days 1-7 only.
    expect(tricky.map(offsetOf)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(tricky.every((note) => instantMs(note.fireAt) - instantMs(NOW) <= 7 * 86_400_000)).toBe(true);
    // Only the chosen weekdays (6 Mar 2027 is a Saturday: 0 = Sunday the 7th, 3 = Wednesday the 10th).
    const some = plan({}, { trickyTime: { days: [0, 3], at: '18:00' }, categories: { dailyNote: false, trickyTime: true, milestones: false, weeklyReflection: false } });
    expect(some.map(offsetOf)).toEqual([1, 4]);
    // Earlier in the day, today's tricky hour is still ahead; the same hour a week later is more than 7 days away.
    const morning = plan({ now: '2027-03-06T10:00:00.000Z' as IsoInstant }, { trickyTime: { days: [6], at: '18:00' }, categories: { dailyNote: false, trickyTime: true, milestones: false, weeklyReflection: false } });
    expect(morning.map((note) => note.fireAt)).toEqual(['2027-03-06T18:00:00.000Z']);

    // Reflection day Sunday: ladder days 1 (7 Mar), 14 (20 Mar is a Saturday: no), 7 (13 Mar, Saturday: no), 21, 28 are checked one by one.
    const reflection = plan({}, { reflectionDay: 0, categories: { ...PREFS.categories, weeklyReflection: true } });
    for (const note of reflection) {
      const sunday = weekdayOfIndex(localDateIndexOfMs(instantMs(note.fireAt), 0)) === 0;
      expect(note.category === 'weekly_reflection').toBe(sunday);
    }
    expect(reflection.filter((note) => note.category === 'weekly_reflection').map(offsetOf)).toEqual([1]);
    expect(reflection).toHaveLength(9);
    expect(reflection[0]).toMatchObject({ lineId: 'reflection.1', id: 'weekly_reflection:2027-03-07' });
  });

  it('R-NOT-7: "wake me" is one note on the chosen date, up to 365 days ahead, the only item allowed after the ladder ends', () => {
    const wake = plan({}, { wakeMeOn: '2027-06-01' as LocalDay });
    expect(wake).toHaveLength(10);
    expect(wake.at(-1)).toMatchObject({ category: 'wake_me', id: 'wake_me:2027-06-01', fireAt: '2027-06-01T09:00:00.000Z', lineId: 'wake.1' });
    expect(wake.filter((note) => instantMs(note.fireAt) > instantMs(NOW) + 28 * 86_400_000 + 86_400_000).map((note) => note.category)).toEqual(['wake_me']);
    // Up to 365 days ahead; never in the past.
    expect(plan({}, { wakeMeOn: addDays('2027-03-06' as LocalDay, 365) }).at(-1)?.category).toBe('wake_me');
    expect(plan({}, { wakeMeOn: addDays('2027-03-06' as LocalDay, 366) }).some((note) => note.category === 'wake_me')).toBe(false);
    expect(plan({}, { wakeMeOn: '2027-03-01' as LocalDay }).some((note) => note.category === 'wake_me')).toBe(false);
    // On a ladder day it takes the day's one place; without a daily-note time it comes when quiet hours end.
    expect(plan({}, { wakeMeOn: '2027-03-08' as LocalDay }).filter((note) => offsetOf(note) === 2).map((note) => note.category)).toEqual(['wake_me']);
    expect(plan({}, { wakeMeOn: '2027-04-20' as LocalDay, dailyNoteAt: null })).toMatchObject([{ category: 'wake_me', fireAt: '2027-04-20T08:00:00.000Z' }]);
  });

  it('R-NOT-8: text comes only from the fixed deck; discreet mode uses only lines tagged discreet; the title is the companion\'s name', () => {
    const texts = new Set(DECK.map((line) => line.text));
    const notes = [...plan({ recoveryActionToday: true }, { wakeMeOn: '2027-06-01' as LocalDay }), ...plan({ seed: 99 })];
    for (const note of notes) {
      expect(texts.has(note.body)).toBe(true);
      expect(DECK.find((line) => line.id === note.lineId)?.text).toBe(note.body);
      expect(note.title).toBe('Pebb');
    }
    // Discreet mode with no discreet line for a category: the note is not planned at all.
    const loud = DECK.map((line) => (line.category === 'daily_note' ? { ...line, discreet: false } : line));
    expect(plan({ deck: loud }).some((note) => note.category === 'daily_note')).toBe(false);
    expect(plan({ deck: loud }, { discreet: false }).some((note) => note.category === 'daily_note')).toBe(true);
    expect(plan({ deck: [] })).toEqual([]);
    // "Yesterday you did a hard thing" only on the day after a recovery action.
    const withAction = Array.from({ length: 60 }, (_, seed) => plan({ seed, recoveryActionToday: true }));
    const without = Array.from({ length: 60 }, (_, seed) => plan({ seed, recoveryActionToday: false }));
    expect(without.flat().some((note) => note.lineId === 'daily.6')).toBe(false);
    expect(withAction.some((notes60) => notes60[0].lineId === 'daily.6')).toBe(true);
    expect(withAction.flat().filter((note) => note.lineId === 'daily.6').every((note) => offsetOf(note) === 1)).toBe(true);
    // The choice of line is stable for a seed and a day.
    expect(plan({ seed: 5 })).toEqual(plan({ seed: 5 }));
  });

  it('R-NOT-9 / I-NOTIF: for any inputs the plan respects R-NOT-1..7', () => {
    const arbClock = fc.tuple(fc.integer({ min: 0, max: 23 }), fc.integer({ min: 0, max: 59 })).map(([h, m]) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
    const arbPrefs: fc.Arbitrary<NotificationPrefs> = fc.record({
      permission: fc.constantFrom<NotificationPrefs['permission']>('granted', 'granted', 'granted', 'denied', 'unasked'),
      dailyNoteAt: fc.option(arbClock, { nil: null, freq: 6 }),
      quiet: fc.record({ from: arbClock, to: arbClock }),
      discreet: fc.boolean(),
      categories: fc.record({ dailyNote: fc.boolean(), trickyTime: fc.boolean(), milestones: fc.boolean(), weeklyReflection: fc.boolean() }),
      trickyTime: fc.option(fc.record({ days: fc.uniqueArray(fc.integer({ min: 0, max: 6 }), { maxLength: 7 }), at: arbClock }), { nil: null }),
      reflectionDay: fc.integer({ min: 0, max: 6 }),
      wakeMeOffset: fc.option(fc.integer({ min: -5, max: 400 }), { nil: null }),
      maxPerDay: fc.constantFrom<1 | 2>(1, 2),
    }).map(({ wakeMeOffset, ...prefs }) => ({ ...prefs, wakeMeOn: null, wakeMeOffset }) as NotificationPrefs & { wakeMeOffset: number | null });
    const arbUntil = fc.option(fc.integer({ min: 1, max: 96 }), { nil: null });
    const arbState = fc.record({
      base: fc.constantFrom(GREEN_NEW_USER, MID_BREAK, RED_TIER_QUIET_WINDOW, MID_STRETCH),
      thisStretchDays: fc.integer({ min: 0, max: 400 }),
      onPlanRun: fc.integer({ min: 0, max: 100 }),
      mode: fc.constantFrom('alcohol_free', 'tracking', 'getting_ready', 'cut_back', 'break'),
      softHours: arbUntil,
      gentleHours: arbUntil,
      crisisHours: arbUntil,
      paused: fc.boolean(),
      // A timed pause ends this many hours from now; null is "until I return".
      pauseHours: fc.option(fc.integer({ min: 1, max: 100 * 24 }), { nil: null }),
      stopPraiseBlocked: fc.boolean(),
    });

    fc.assert(
      fc.property(arbIsoInstant, arbTzOffsetMin, arbPrefs, arbState, fc.nat(), fc.boolean(), (now, tzOffsetMin, rawPrefs, shape, seed, recoveryActionToday) => {
        const nowMs = instantMs(now);
        const day0 = localDateIndexOfMs(nowMs, tzOffsetMin);
        const { wakeMeOffset, ...rest } = rawPrefs as NotificationPrefs & { wakeMeOffset: number | null };
        const prefs: NotificationPrefs = { ...rest, wakeMeOn: wakeMeOffset === null ? null : addDays('1970-01-01' as LocalDay, day0 + wakeMeOffset) };
        const until = (hours: number | null): IsoInstant | null => (hours === null ? null : isoInstant(nowMs + hours * 3_600_000));
        const goal: JourneyState['goal'] =
          shape.mode === 'cut_back' ? { mode: 'cut_back', weeklyBudgetGrams: 100, dryDaysPerWeek: 2, perOccasionCapGrams: null, weekStartsOn: 1 }
          : shape.mode === 'break' ? { mode: 'break', lengthDays: 30, startDay: shape.base.today, endsOn: addDays(shape.base.today, 29) }
          : { mode: shape.mode };
        const state = journeyState(shape.base, {
          goal,
          thisStretchDays: shape.thisStretchDays,
          onPlanRun: shape.onPlanRun,
          week: shape.mode === 'cut_back' ? { budgetGrams: 100, usedGrams: 0, dryDays: 0, dryDaysTarget: 2, evaluated: !shape.stopPraiseBlocked } : null,
          flags: {
            softLandingUntil: until(shape.softHours), gentleDayUntil: until(shape.gentleHours), crisisActiveUntil: until(shape.crisisHours),
            paused: shape.paused, pausedUntil: shape.paused ? until(shape.pauseHours) : null, stopPraiseBlocked: shape.stopPraiseBlocked,
          },
        });
        const notes = planNotifications({ now, tzOffsetMin, prefs, state, deck: DECK, petName: 'Pebb', seed, recoveryActionToday });

        // Nothing without permission; nothing at all during an "until I return" pause (R-NOT-4).
        if (prefs.permission !== 'granted' || (shape.paused && shape.pauseHours === null)) {
          expect(notes).toEqual([]);
          return;
        }
        // A timed pause: at most the one "wake me" the user asked for, dated on or after the day the pause ends.
        if (shape.paused && shape.pauseHours !== null) {
          expect(notes.length).toBeLessThanOrEqual(1);
          const pauseEndsOn = localDateIndexOfMs(nowMs + shape.pauseHours * 3_600_000, tzOffsetMin);
          for (const note of notes) {
            expect(note.category).toBe('wake_me');
            expect(localDateIndexOfMs(instantMs(note.fireAt), tzOffsetMin)).toBeGreaterThanOrEqual(pauseEndsOn);
          }
        }
        const quietFrom = parseClock(prefs.quiet.from) as number;
        const quietTo = parseClock(prefs.quiet.to) as number;
        const calmUntil = Math.max(shape.softHours ?? 0, shape.gentleHours ?? 0) * 3_600_000 + nowMs;
        const perDay = new Map<number, PlannedNotification[]>();
        const ids = new Set<string>();
        let previousMs = -Infinity;
        for (const note of notes) {
          const fireMs = instantMs(note.fireAt);
          const offset = localDateIndexOfMs(fireMs, tzOffsetMin) - day0;
          perDay.set(offset, [...(perDay.get(offset) ?? []), note]);
          expect(ids.has(note.id)).toBe(false);
          ids.add(note.id);
          // In the future, in time order.
          expect(fireMs).toBeGreaterThan(nowMs);
          expect(fireMs).toBeGreaterThanOrEqual(previousMs);
          // R-NOT-2: at least 4 h apart.
          expect(fireMs - previousMs).toBeGreaterThanOrEqual(4 * 3_600_000);
          previousMs = fireMs;
          // R-NOT-3: nothing inside quiet hours.
          expect(isInQuietHours(localMinutesOfMs(fireMs, tzOffsetMin), quietFrom, quietTo)).toBe(false);
          // R-NOT-1 and R-NOT-7: only ladder days carry a ladder note; nothing but "wake me" after day 28.
          if (['daily_note', 'ladder_note', 'calm', 'milestone', 'weekly_reflection'].includes(note.category)) expect(NOTIFICATION_LADDER_DAYS).toContain(offset);
          if (note.category === 'daily_note') expect(offset).toBeLessThanOrEqual(3);
          if (note.category === 'ladder_note') expect(offset).toBeGreaterThanOrEqual(5);
          if (offset > 28) expect(note.category).toBe('wake_me');
          if (note.category === 'wake_me') {
            expect(wakeMeOffset).toBe(offset);
            expect(offset).toBeLessThanOrEqual(365);
          }
          // R-NOT-4: soft landing or gentle day: the calm deck only; crisis: nothing while it is active.
          if (fireMs < calmUntil) expect(note.category).toBe('calm');
          else expect(note.category).not.toBe('calm');
          if (shape.crisisHours !== null) expect(fireMs).toBeGreaterThanOrEqual(nowMs + shape.crisisHours * 3_600_000);
          // R-NOT-5: no milestone note while praise is blocked, further than 3 days out, or with the category off.
          if (note.category === 'milestone') {
            expect(shape.stopPraiseBlocked).toBe(false);
            expect(offset).toBeLessThanOrEqual(3);
            expect(prefs.categories.milestones).toBe(true);
            expect(['alcohol_free', 'break', 'cut_back']).toContain(shape.mode);
          }
          // R-NOT-6: tricky-time notes within 7 days, on the chosen weekdays, and only when switched on.
          if (note.category === 'tricky_time') {
            expect(fireMs - nowMs).toBeLessThanOrEqual(7 * 86_400_000);
            expect(prefs.categories.trickyTime).toBe(true);
            expect(prefs.trickyTime?.days).toContain(weekdayOfIndex(localDateIndexOfMs(fireMs, tzOffsetMin)));
          }
          if (note.category === 'weekly_reflection') expect(weekdayOfIndex(localDateIndexOfMs(fireMs, tzOffsetMin))).toBe(prefs.reflectionDay);
          // R-NOT-8: the fixed deck only; discreet lines only in discreet mode.
          const line = DECK.find((candidate) => candidate.id === note.lineId);
          expect(line?.category).toBe(note.category);
          if (prefs.discreet) expect(line?.discreet).toBe(true);
          expect(note.body.includes('{')).toBe(false);
          expect(note.title).toBe('Pebb');
        }
        // R-NOT-2: at most maxPerDay a day (never more than 2), the second only a tricky-time note; 8 in any 7 days.
        for (const [offset, sameDay] of perDay) {
          expect(sameDay.length).toBeLessThanOrEqual(prefs.maxPerDay);
          if (sameDay.length === 2) expect(sameDay.filter((note) => note.category === 'tricky_time')).toHaveLength(1);
          let inWindow = 0;
          for (let d = offset; d <= offset + 6; d += 1) inWindow += perDay.get(d)?.length ?? 0;
          expect(inWindow).toBeLessThanOrEqual(8);
        }
      }),
      { numRuns: 400 }
    );
  });
});
