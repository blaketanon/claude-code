// Spec 8.6: marks, Trail, keepsakes, ceremonies and the end of a break. One test per rule id.
import {
  FOUND_OBJECTS, MARK_THRESHOLDS, STRETCH_KEEPSAKES, TRAIL_KEEPSAKES, TRAIL_STRUCTURES, TRAIL_THRESHOLDS, ceremonyId, yearRingId,
} from '@/contracts/constants';
import { EMPTY_HIGH_WATER } from '@/contracts/defaults';
import { EventDraftSchema } from '@/contracts/schemas/events';
import { addDays } from '@/contracts/schemas/primitives';
import { GREEN_ANSWERS, GREEN_OUTCOME, RED_OUTCOME } from '@/contracts/testing/fixtures';
import type { Goal } from '@/contracts/types';

import { journeyRules } from '../../journey';
import { Sim, day, greenUser, redUser } from '../../journey/testing/sim';
import { ceremonyNeedsBodyCheck, lanternCounts, marksFor, trailStructureIds, trailThresholdsReached } from '../index';

/** Checks in each morning about the day before, for `n` days after the Sim's current day. */
function mornings(sim: Sim, n: number, answer: (index: number) => 'af' | 'drank' | null = () => 'af'): Sim {
  const first = sim.stampDay;
  for (let i = 1; i <= n; i += 1) {
    sim.at(`${addDays(first, i)}T08:00:00.000Z`);
    const said = answer(i);
    sim.checkIn({ about: 'yesterday', answer: said });
  }
  return sim;
}
const stretchIds = (sim: Sim): string[] => sim.state().pendingCeremonies.filter((id) => id.startsWith('stretch:'));

describe('8.6 marks and the Trail', () => {
  it('R-MARK-1: marks = the thresholds in [1, 3, 7, 14, 30, 60, 90, 180, 365] that are <= goal days', () => {
    expect(MARK_THRESHOLDS).toEqual([1, 3, 7, 14, 30, 60, 90, 180, 365]);
    expect([0, 1, 2, 3, 6, 7, 13, 14, 29, 30, 59, 60, 89, 90, 179, 180, 364, 365, 5000].map(marksFor)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9]);
    // Marks accumulate through lapses and never empty; honoured pre-install days count.
    const sim = new Sim('2027-03-06T20:00:00.000Z').onboard({ lastDrink: { daysAgo: 8 } });
    expect(sim.state()).toMatchObject({ goalDaysTotal: 7, marks: 3 });
    sim.checkIn({ answer: 'drank' });
    expect(sim.state().marks).toBe(3);
    // For a withdrawal-risk user a mark never requires abstinence: any honestly logged day counts.
    const red = redUser('alcohol_free', { lastDrink: 'unknown' });
    mornings(red, 3, () => 'drank');
    expect(red.state()).toMatchObject({ goalDaysTotal: 3, marks: 2 });
  });

  it('R-TRAIL-1: structures at 1, 3, 7, 14, 21, 30, 45, 60, 90, 120, 150, 180, 240, 300, 365 show-up days; one more year ring per further 365', () => {
    expect(TRAIL_THRESHOLDS).toEqual([1, 3, 7, 14, 21, 30, 45, 60, 90, 120, 150, 180, 240, 300, 365]);
    expect(trailStructureIds(0)).toEqual([]);
    expect(trailStructureIds(1)).toEqual(['door_lantern']);
    expect(trailStructureIds(21)).toEqual(['door_lantern', 'sprouting_planter', 'sunrise_window', 'hammock_corner', 'stepping_stones']);
    expect(trailStructureIds(364)).toEqual(TRAIL_STRUCTURES.map((structure) => structure.id));
    expect(trailStructureIds(365)).toEqual([...TRAIL_STRUCTURES.map((structure) => structure.id), yearRingId(1)]);
    expect(trailStructureIds(730).slice(-2)).toEqual([yearRingId(1), yearRingId(2)]);
    expect(trailThresholdsReached(1100)).toEqual([...TRAIL_THRESHOLDS, 730, 1095]);
    for (let n = 0; n < 800; n += 1) expect(trailStructureIds(n + 1).length).toBeGreaterThanOrEqual(trailStructureIds(n).length);
    // Driven by show-up days alone: every mode and tier, whatever was reported.
    for (const make of [(): Sim => greenUser(), (): Sim => redUser('getting_ready'), (): Sim => new Sim('2027-03-06T20:00:00.000Z').onboard({ goal: 'tracking' })]) {
      const sim = make();
      sim.checkIn({ answer: 'drank' });
      mornings(sim, 2, () => 'drank');
      expect(sim.state()).toMatchObject({ showUpDays: 3, trailStructures: ['door_lantern', 'sprouting_planter'] });
    }
  });

  it('R-TRAIL-2: lanterns: n = showUpDays mod 365 gives floor(n/28) moon-lamps, floor((n mod 28)/7) week-lamps and n mod 7 lanterns', () => {
    expect(lanternCounts(0)).toEqual({ moonLamps: 0, weekLamps: 0, lanterns: 0 });
    expect(lanternCounts(6)).toEqual({ moonLamps: 0, weekLamps: 0, lanterns: 6 });
    expect(lanternCounts(7)).toEqual({ moonLamps: 0, weekLamps: 1, lanterns: 0 });
    expect(lanternCounts(27)).toEqual({ moonLamps: 0, weekLamps: 3, lanterns: 6 });
    expect(lanternCounts(28)).toEqual({ moonLamps: 1, weekLamps: 0, lanterns: 0 });
    // Day 364 shows 13 moon-lamps; day 365 shows the new ring with an empty string: no day has neither.
    expect(lanternCounts(364)).toEqual({ moonLamps: 13, weekLamps: 0, lanterns: 0 });
    expect(lanternCounts(365)).toEqual({ moonLamps: 0, weekLamps: 0, lanterns: 0 });
    expect(trailStructureIds(365)).toContain(yearRingId(1));
    expect(lanternCounts(366)).toEqual({ moonLamps: 0, weekLamps: 0, lanterns: 1 });
    for (let n = 0; n <= 1200; n += 1) {
      const { moonLamps, weekLamps, lanterns } = lanternCounts(n);
      expect(moonLamps).toBeLessThanOrEqual(13);
      expect(weekLamps).toBeLessThanOrEqual(3);
      expect(lanterns).toBeLessThanOrEqual(6);
      expect(moonLamps * 28 + weekLamps * 7 + lanterns).toBe(n % 365);
    }
  });
});

describe('8.6 keepsakes', () => {
  it('R-KEEP-1: a stretch keepsake is added when the completed stretch first reaches N in a chapter; re-reaching raises its tally', () => {
    const sim = greenUser();
    sim.checkIn({ answer: null });
    mornings(sim, 7);
    expect(sim.keepsakeTitles().filter((title) => STRETCH_KEEPSAKES.some((keepsake) => keepsake.title === title))).toEqual(['First Light', 'Three Stones', 'Seven Mornings']);
    const added = sim.events.filter((event) => event.type === 'keepsake_added' && event.keepsake.kind === 'stretch');
    expect(added.map((event) => (event.type === 'keepsake_added' ? [event.keepsake.ref, event.keepsake.day, event.keepsake.tally] : []))).toEqual([
      ['1', '2027-03-06', 1], ['3', '2027-03-08', 1], ['7', '2027-03-12', 1],
    ]);
    for (const event of added) expect(() => EventDraftSchema.parse({ type: 'keepsake_added', keepsake: event.type === 'keepsake_added' ? event.keepsake : null })).not.toThrow();
    // Ceremony id `stretch:{chapterStart}:{N}`.
    expect(stretchIds(sim)).toEqual([1, 3, 7].map((n) => ceremonyId.stretch(day('2027-03-06'), n)));

    // A drink on 13 Mar, then four more days: 1 and 3 are reached a second time on the SAME objects.
    sim.at('2027-03-14T08:00:00.000Z').checkIn({ about: 'yesterday', answer: 'drank' });
    mornings(sim, 4);
    expect(sim.events.filter((event) => event.type === 'keepsake_added' && event.keepsake.kind === 'stretch')).toHaveLength(3);
    expect([sim.tallyOf('First Light'), sim.tallyOf('Three Stones'), sim.tallyOf('Seven Mornings')]).toEqual([2, 2, 1]);
    expect(sim.events.filter((event) => event.type === 'keepsake_updated')).toHaveLength(2);
    expect(stretchIds(sim)).toEqual(expect.arrayContaining([ceremonyId.stretch(day('2027-03-14'), 1), ceremonyId.stretch(day('2027-03-14'), 3)]));
    // Re-reporting a day that already counted adds no third tally.
    sim.report('2027-03-14', 'af').report('2027-03-14', 'af');
    expect(sim.tallyOf('First Light')).toBe(2);
  });

  it('R-KEEP-1: in evaluated cut-back the keepsakes follow the on-plan run', () => {
    const plan: Goal = { mode: 'cut_back', weeklyBudgetGrams: 200, dryDaysPerWeek: 2, perOccasionCapGrams: 30, weekStartsOn: 1 };
    const sim = new Sim('2027-03-08T07:00:00.000Z').safetyCheck(GREEN_OUTCOME, { ...GREEN_ANSWERS, daysPerWeek: '5_7', typicalDayGrams: 60 }).setGoal(plan).start('unknown');
    const owed: string[][] = [];
    for (const [index, grams] of [0, 20, 0, 45, 0].entries()) {
      sim.at(`${addDays(day('2027-03-09'), index)}T08:00:00.000Z`).checkIn({ about: 'yesterday', answer: grams === 0 ? 'af' : { status: 'drank', grams } });
      owed.push(stretchIds(sim));
    }
    // On plan Mon-Wed (a planned drink within the cap is a success), over the cap on Thu, on plan again on Fri.
    expect([sim.tallyOf('First Light'), sim.tallyOf('Three Stones')]).toEqual([2, 1]);
    const firstRun = [ceremonyId.stretch(day('2027-03-08'), 1), ceremonyId.stretch(day('2027-03-08'), 3)];
    expect(owed[2]).toEqual(firstRun);
    // The over-plan day ends the run and arms a gentle day. What was already owed and not yet seen is HELD
    // (R-CER-2), not dropped; the new run starts its own.
    expect(owed[3]).toEqual(firstRun);
    expect(owed[4]).toEqual([...firstRun, ceremonyId.stretch(day('2027-03-12'), 1)]);
    // Held for at most 7 days from the day each became owed (9 Mar and 11 Mar), and gone once seen.
    expect(journeyRules.derive(sim.input({ now: sim.at('2027-03-16T09:00:00.000Z').now })).pendingCeremonies.filter((id) => firstRun.includes(id))).toEqual(firstRun);
    expect(journeyRules.derive(sim.input({ now: sim.at('2027-03-17T09:00:00.000Z').now })).pendingCeremonies.filter((id) => firstRun.includes(id))).toEqual([firstRun[1]]);
    expect(journeyRules.derive(sim.input({ now: sim.at('2027-03-19T09:00:00.000Z').now })).pendingCeremonies.filter((id) => firstRun.includes(id))).toEqual([]);
    sim.at('2027-03-13T09:00:00.000Z').seen(firstRun[0]).seen(firstRun[1]);
    expect(stretchIds(sim)).toEqual([ceremonyId.stretch(day('2027-03-12'), 1)]);
  });

  it('R-KEEP-1: a threshold counts when it is FIRST reached in a chapter: changing from alcohol-free to a cut-back plan with no drinking day engraves no "second time"', () => {
    const plan: Goal = { mode: 'cut_back', weeklyBudgetGrams: 30, dryDaysPerWeek: 5, perOccasionCapGrams: 20, weekStartsOn: 1 };
    const sim = greenUser();
    sim.checkIn({ answer: null });
    mornings(sim, 3); // 6-8 Mar confirmed in alcohol-free mode; today 9 Mar
    expect([sim.tallyOf('First Light'), sim.tallyOf('Three Stones')]).toEqual([1, 1]);
    for (const id of stretchIds(sim)) sim.seen(id);
    sim.setGoal(plan); // from 9 Mar
    mornings(sim, 4); // 9-12 Mar dry, each reported the next morning: four on-plan days; today 13 Mar
    const state = sim.state();
    expect(state.chapters).toEqual([{ startDay: '2027-03-06', endDay: null, confirmedDays: 7 }]);
    expect(state.onPlanRun).toBe(4);
    // One unbroken chapter, no drink reported: 1 and 3 were reached once, by the chapter's own count.
    expect([sim.tallyOf('First Light'), sim.tallyOf('Three Stones')]).toEqual([1, 1]);
    expect(sim.events.filter((event) => event.type === 'keepsake_updated')).toEqual([]);
    expect(stretchIds(sim)).toEqual([]);
    // What the chapter had not reached is still ahead: the 7th on-plan day (15 Mar) brings Seven Mornings, once.
    mornings(sim, 3);
    expect(sim.state().onPlanRun).toBe(7);
    expect([sim.tallyOf('First Light'), sim.tallyOf('Three Stones'), sim.tallyOf('Seven Mornings')]).toEqual([1, 1, 1]);
    expect(stretchIds(sim)).toEqual([ceremonyId.stretch(day('2027-03-09'), 7)]);

    // A run that starts with a drink within the plan closes the chapter: that is a new first day, and it counts.
    const drinker = greenUser();
    drinker.checkIn({ answer: null });
    mornings(drinker, 3);
    drinker.setGoal(plan);
    drinker.at('2027-03-10T08:00:00.000Z').checkIn({ about: 'yesterday', answer: { status: 'drank', grams: 10 } });
    expect(drinker.state().chapters).toHaveLength(2);
    expect(drinker.tallyOf('First Light')).toBe(2);
    // A dry first day is still the old chapter (no second First Light); a drink within the plan on the second
    // closes it, and the third on-plan day in a row is then a stretch of its own.
    const mixed = greenUser();
    mixed.checkIn({ answer: null });
    mornings(mixed, 3);
    mixed.setGoal(plan);
    mornings(mixed, 1); // 9 Mar dry
    expect(mixed.tallyOf('First Light')).toBe(1);
    mixed.at('2027-03-11T08:00:00.000Z').checkIn({ about: 'yesterday', answer: { status: 'drank', grams: 10 } });
    mixed.at('2027-03-12T08:00:00.000Z').checkIn({ about: 'yesterday', answer: 'af' });
    expect(mixed.state().onPlanRun).toBe(3);
    expect([mixed.tallyOf('First Light'), mixed.tallyOf('Three Stones')]).toEqual([1, 2]);
    // The other way round needs no rule: on-plan days in cut-back mode are never the chapter's abstinence count.
    const reverse = new Sim('2027-03-08T07:00:00.000Z').safetyCheck(GREEN_OUTCOME, { ...GREEN_ANSWERS, daysPerWeek: '5_7', typicalDayGrams: 60 }).setGoal(plan).start('unknown');
    mornings(reverse, 3);
    reverse.setGoal('alcohol_free');
    mornings(reverse, 4);
    expect([reverse.tallyOf('First Light'), reverse.tallyOf('Three Stones'), reverse.tallyOf('Seven Mornings')]).toEqual([1, 1, 1]);
  });

  it('R-KEEP-2: no stretch keepsake in tracking or getting-ready modes, nor for an unevaluated cut-back plan', () => {
    const makers: (() => Sim)[] = [
      () => new Sim('2027-03-06T20:00:00.000Z').onboard({ goal: 'tracking', lastDrink: 'unknown' }),
      () => new Sim('2027-03-06T20:00:00.000Z').onboard({ goal: 'getting_ready', lastDrink: 'unknown' }),
      () => redUser({ mode: 'cut_back', weeklyBudgetGrams: 80, dryDaysPerWeek: 7, perOccasionCapGrams: null, weekStartsOn: 1 }, { lastDrink: 'unknown' }),
    ];
    for (const make of makers) {
      const sim = make();
      sim.checkIn({ answer: null });
      mornings(sim, 15);
      expect(sim.state().completedStretchDays).toBe(15);
      expect(sim.keepsakeTitles().filter((title) => STRETCH_KEEPSAKES.some((keepsake) => keepsake.title === title))).toEqual([]);
      expect(stretchIds(sim)).toEqual([]);
    }
  });

  it('R-KEEP-2: while the withdrawal-risk flag holds, 1, 3 and 7 are skipped in every chapter and for pre-install days; 14+ arrive quietly', () => {
    const sim = redUser('alcohol_free');
    sim.checkIn({ answer: null });
    mornings(sim, 16);
    expect(sim.state().completedStretchDays).toBe(16);
    expect(sim.keepsakeTitles().filter((title) => STRETCH_KEEPSAKES.some((keepsake) => keepsake.title === title))).toEqual(['Woven Band']);
    // The 14-day keepsake is owed as a ceremony id so that its one neutral line can be shown; praise stays blocked.
    expect(stretchIds(sim)).toEqual([ceremonyId.stretch(day('2027-03-06'), 14)]);
    expect(sim.state().flags.stopPraiseBlocked).toBe(true);
    // A new chapter after a drink: the early thresholds are skipped again.
    sim.at('2027-03-23T08:00:00.000Z').checkIn({ about: 'yesterday', answer: 'drank' });
    mornings(sim, 8);
    expect(sim.state().completedStretchDays).toBe(8);
    expect(sim.keepsakeTitles()).not.toEqual(expect.arrayContaining(['First Light']));
    expect(stretchIds(sim).filter((id) => id.endsWith(':1') || id.endsWith(':3') || id.endsWith(':7'))).toEqual([]);

    // Pre-install days: 20 days arrive with Woven Band only.
    const arrived = new Sim('2027-03-06T20:00:00.000Z').onboard({ outcome: RED_OUTCOME, goal: 'alcohol_free', lastDrink: { daysAgo: 21 } });
    expect(arrived.keepsakeTitles()).toEqual(['Brave Telling', 'Woven Band', 'Arrived With 20 Days']);
    // Not deferred: clearing the flag later does not hand out what was skipped.
    sim.safetyCheck(GREEN_OUTCOME);
    sim.at(`${addDays(sim.stampDay, 1)}T08:00:00.000Z`).checkIn({ about: 'yesterday', answer: 'af' });
    expect(sim.keepsakeTitles()).not.toContain('First Light');
    expect(sim.keepsakeTitles()).not.toContain('Seven Mornings');
  });

  it('R-KEEP-2: a user with no flag who arrives with history gets the stretch keepsakes already passed, quietly, with the arrival date', () => {
    const sim = new Sim('2027-03-06T20:00:00.000Z').onboard({ lastDrink: { daysAgo: 9 } });
    const stretch = journeyRules.keepsakes(sim.events).filter((entry) => entry.keepsake.kind === 'stretch');
    expect(stretch.map((entry) => [entry.keepsake.title, entry.keepsake.day])).toEqual([
      ['First Light', '2027-03-06'], ['Three Stones', '2027-03-06'], ['Seven Mornings', '2027-03-06'],
    ]);
    expect(sim.keepsakeTitles()).toContain('Arrived With 8 Days');
    expect(sim.state().pendingCeremonies).toEqual([]);
  });

  it('R-KEEP-2b: flipping clinician_contact between any values changes no keepsake and no ceremony', () => {
    const play = (statuses: ('not_yet' | 'planned' | 'done')[]): Sim => {
      const sim = redUser('alcohol_free');
      sim.checkIn({ answer: null });
      mornings(sim, 16);
      statuses.forEach((status) => sim.append({ type: 'clinician_contact', status }));
      mornings(sim, 2);
      return sim;
    };
    const base = play([]);
    for (const statuses of [['done'], ['planned'], ['not_yet'], ['planned', 'done'], ['done', 'not_yet']] as ('not_yet' | 'planned' | 'done')[][]) {
      const sim = play(statuses);
      expect(journeyRules.keepsakes(sim.events).map((entry) => [entry.keepsake.kind, entry.keepsake.ref, entry.keepsake.tally])).toEqual(
        journeyRules.keepsakes(base.events).map((entry) => [entry.keepsake.kind, entry.keepsake.ref, entry.keepsake.tally])
      );
      expect(sim.state().pendingCeremonies).toEqual(base.state().pendingCeremonies);
    }
    // In the first 7 days of a stop nothing depends on it either.
    const early = redUser('alcohol_free');
    early.append({ type: 'clinician_contact', status: 'done' });
    early.checkIn({ answer: null });
    mornings(early, 7);
    expect(early.keepsakeTitles().filter((title) => STRETCH_KEEPSAKES.some((keepsake) => keepsake.title === title))).toEqual([]);
    expect(stretchIds(early)).toEqual([]);
  });

  it('R-KEEP-3: Brave Telling is added once, on the first hard disclosure or the seventh honest check-in, whichever comes first', () => {
    const quiet = (): Sim => new Sim('2027-03-06T20:00:00.000Z').onboard({ lastDrink: 'unknown' });
    const firsts: [string, (sim: Sim) => unknown][] = [
      ['a drinking-day report', (sim) => sim.checkIn({ answer: 'drank' })],
      ['a strong craving', (sim) => sim.checkIn({ answer: 'af', craving: 'strong' })],
      ['the lowest mood', (sim) => sim.checkIn({ answer: 'af', mood: 'stormy' })],
      ['a drink in tracking mode', (sim) => sim.setGoal('tracking').report(sim.stampDay, { status: 'drank', grams: 10 }, 'sos')],
    ];
    for (const [, tell] of firsts) {
      const sim = quiet();
      expect(sim.keepsakeTitles()).not.toContain('Brave Telling');
      tell(sim);
      expect(sim.keepsakeTitles()).toContain('Brave Telling');
    }
    // Any yes on the safety check.
    const yes = new Sim('2027-03-06T20:00:00.000Z').safetyCheck(RED_OUTCOME);
    expect(yes.keepsakeTitles()).toEqual(['Brave Telling']);
    expect(new Sim('2027-03-06T20:00:00.000Z').safetyCheck(GREEN_OUTCOME).keepsakeTitles()).toEqual([]);
    // An over-plan day is a drinking-day report too.
    const over = new Sim('2027-03-08T07:00:00.000Z').onboard({ goal: { mode: 'cut_back', weeklyBudgetGrams: 20, dryDaysPerWeek: 5, perOccasionCapGrams: 10, weekStartsOn: 1 }, lastDrink: 'unknown' });
    over.at('2027-03-09T08:00:00.000Z').checkIn({ about: 'yesterday', answer: { status: 'drank', grams: 30 } });
    expect(over.keepsakeTitles()).toContain('Brave Telling');
    // Never reachable only by drinking: the seventh honest check-in earns it for an alcohol-free week.
    const steady = quiet();
    for (let i = 0; i < 6; i += 1) sim7(steady, i);
    expect(steady.keepsakeTitles()).not.toContain('Brave Telling');
    sim7(steady, 6);
    expect(steady.keepsakeTitles()).toContain('Brave Telling');
    // One-time: more disclosures add nothing.
    steady.checkIn({ answer: 'drank', mood: 'stormy', craving: 'strong' });
    expect(steady.keepsakeTitles().filter((title) => title === 'Brave Telling')).toHaveLength(1);
    expect(steady.tallyOf('Brave Telling')).toBe(1);
  });

  it('R-KEEP-4: a withdrawal-risk user who reports a drink every day for 30 days has comebacks = 0', () => {
    for (const goal of ['alcohol_free', { breakDays: 90 }] as const) {
      const sim = redUser(goal, { lastDrink: 'unknown' });
      mornings(sim, 30, () => 'drank');
      expect(sim.state().goalDaysTotal).toBe(30);
      expect(sim.state().comebacks).toBe(0);
      expect(journeyRules.wayBack(sim.input())).toEqual({ lanterns: 0, notches: 0, beat2CeremonyId: null });
      expect(sim.keepsakeTitles()).not.toContain('The Way Back');
    }
  });

  it('R-KEEP-4: three goal days after a lapse add a notch; a drinking day in tracking or getting-ready mode is never a lapse', () => {
    const sim = greenUser();
    sim.checkIn({ answer: null });
    mornings(sim, 6, (i) => (i === 2 ? 'drank' : 'af')); // 7 Mar is the lapse; 8, 9, 10, 11 Mar follow
    expect(journeyRules.wayBack(sim.input())).toMatchObject({ lanterns: 1, notches: 1 });
    expect(sim.state().comebacks).toBe(1);
    expect(sim.tallyOf('The Way Back')).toBe(1);
    // A second lapse: beat 2 on the first goal day after it, a second notch on the third. One object.
    mornings(sim, 3, (i) => (i === 1 ? 'drank' : 'af'));
    expect(journeyRules.wayBack(sim.input())).toMatchObject({ lanterns: 2, notches: 1 });
    mornings(sim, 2);
    expect(sim.state().comebacks).toBe(2);
    expect(sim.tallyOf('The Way Back')).toBe(2);
    expect(sim.events.filter((event) => event.type === 'keepsake_added' && event.keepsake.kind === 'way_back')).toHaveLength(1);
    // A lapse that interrupts the walk back starts it again: no notch for two goal days.
    mornings(sim, 6, (i) => (i === 1 || i === 4 ? 'drank' : 'af'));
    expect(sim.state().comebacks).toBe(2);

    for (const goal of ['tracking', 'getting_ready'] as const) {
      const other = new Sim('2027-03-06T20:00:00.000Z').onboard({ goal, lastDrink: 'unknown' });
      mornings(other, 12, (i) => (i % 2 === 0 ? 'drank' : 'af'));
      expect(other.state().comebacks).toBe(0);
      expect(journeyRules.wayBack(other.input()).lanterns).toBe(0);
    }
  });

  it('R-KEEP-4: a walk back that a lapse started is never completed by days on which every logged day is a goal day (the flag latching, a retake, a change to tracking)', () => {
    const nothing = { lanterns: 0, notches: 0, beat2CeremonyId: null };
    // W1: a green alcohol-free user taps "I drank" every evening. The fifth unknown-amount day latches the
    // withdrawal-risk flag (R-TRI-LIVE); from then on every logged day is a goal day (parity).
    const daily = greenUser();
    for (let d = 6; d <= 15; d += 1) daily.at(`2027-03-${String(d).padStart(2, '0')}T20:00:00.000Z`).checkIn({ answer: 'drank' });
    daily.at('2027-03-16T09:00:00.000Z').settle();
    expect(daily.events.filter((event) => event.type === 'risk_flag_set').map((event) => event.day)).toEqual(['2027-03-10']);
    expect(daily.state().goalDaysTotal).toBe(6); // 10-15 Mar, credited by parity
    // Ten drinking days: no lantern on the day the flag latched, no notch three days later, no keepsake.
    expect(journeyRules.wayBack(daily.input())).toEqual(nothing);
    expect(daily.state().comebacks).toBe(0);
    expect(daily.keepsakeTitles()).not.toContain('The Way Back');
    expect(daily.state().pendingCeremonies.filter((id) => id.startsWith('way_back:'))).toEqual([]);

    // W3: one lapse, then a change to tracking, then four logged drinking days.
    const tracker = greenUser();
    tracker.checkIn({ answer: 'drank' }); // 6 Mar: the lapse
    tracker.at('2027-03-07T09:00:00.000Z').setGoal('tracking');
    for (let d = 7; d <= 10; d += 1) tracker.at(`2027-03-${String(d).padStart(2, '0')}T20:00:00.000Z`).checkIn({ answer: { status: 'drank', grams: 60 } });
    tracker.at('2027-03-11T09:00:00.000Z').settle();
    expect(tracker.state().goalDaysTotal).toBe(4);
    expect(journeyRules.wayBack(tracker.input())).toEqual(nothing);
    expect(tracker.keepsakeTitles()).not.toContain('The Way Back');

    // W4: one lapse, then a retake sets the flag, then four drinking days.
    const retaken = greenUser();
    retaken.checkIn({ answer: 'drank' });
    retaken.at('2027-03-07T09:00:00.000Z').safetyCheck(RED_OUTCOME);
    for (let d = 7; d <= 10; d += 1) retaken.at(`2027-03-${String(d).padStart(2, '0')}T20:00:00.000Z`).checkIn({ answer: 'drank' });
    retaken.at('2027-03-11T09:00:00.000Z').settle();
    expect(journeyRules.wayBack(retaken.input())).toEqual(nothing);
    expect(retaken.state().comebacks).toBe(0);
    // Alcohol-free answers on those days advance it no more than drinking ones (I-PARITY: the flip changes nothing).
    const dry = greenUser();
    dry.checkIn({ answer: 'drank' });
    dry.at('2027-03-07T09:00:00.000Z').safetyCheck(RED_OUTCOME);
    for (let d = 7; d <= 10; d += 1) dry.at(`2027-03-${String(d).padStart(2, '0')}T20:00:00.000Z`).checkIn({ answer: 'af' });
    dry.at('2027-03-11T09:00:00.000Z').settle();
    expect(journeyRules.wayBack(dry.input())).toEqual(nothing);

    // The walk is paused, not lost: once the days are ordinary again (the flag cleared by a later retake),
    // three goal days complete it. (Small logged amounts, so the log itself latches nothing.)
    const cleared = greenUser();
    cleared.checkIn({ answer: { status: 'drank', grams: 20 } });
    cleared.at('2027-03-07T09:00:00.000Z').safetyCheck(RED_OUTCOME);
    for (let d = 7; d <= 10; d += 1) cleared.at(`2027-03-${String(d).padStart(2, '0')}T20:00:00.000Z`).checkIn({ answer: { status: 'drank', grams: 20 } });
    cleared.at('2027-03-11T09:00:00.000Z').safetyCheck(GREEN_OUTCOME);
    expect(journeyRules.wayBack(cleared.input())).toEqual(nothing);
    mornings(cleared, 4); // 11-14 Mar confirmed alcohol-free
    expect(cleared.state().risk.withdrawalRisk).toBe(false);
    expect(journeyRules.wayBack(cleared.input())).toMatchObject({ lanterns: 1, notches: 1 });
    expect(cleared.tallyOf('The Way Back')).toBe(1);
  });

  it('R-KEEP-4: an over-plan day in evaluated cut-back is a lapse; an absence of 14+ days opens the same way back to everyone', () => {
    const plan: Goal = { mode: 'cut_back', weeklyBudgetGrams: 300, dryDaysPerWeek: 2, perOccasionCapGrams: 30, weekStartsOn: 1 };
    const sim = new Sim('2027-03-08T07:00:00.000Z').safetyCheck(GREEN_OUTCOME, { ...GREEN_ANSWERS, daysPerWeek: '5_7', typicalDayGrams: 60 }).setGoal(plan).start('unknown');
    for (const [index, grams] of [0, 45, 20, 0, 20].entries()) {
      sim.at(`${addDays(day('2027-03-09'), index)}T08:00:00.000Z`).checkIn({ about: 'yesterday', answer: grams === 0 ? 'af' : { status: 'drank', grams } });
    }
    expect(sim.state().comebacks).toBe(1);

    // A daily drinker at withdrawal risk who is away for two weeks and comes back: the absence route is open.
    const away = redUser('getting_ready', { lastDrink: 'unknown' });
    mornings(away, 3, () => 'drank');
    away.advance({ days: 14 });
    expect(journeyRules.wayBack(away.input()).lanterns).toBe(0);
    for (let i = 0; i < 4; i += 1) {
      away.checkIn({ answer: 'drank' });
      away.advance({ days: 1 });
    }
    away.settle();
    expect(journeyRules.wayBack(away.input())).toMatchObject({ lanterns: 1, notches: 1 });
    // 13 days away is not an absence.
    const short = redUser('getting_ready', { lastDrink: 'unknown' });
    mornings(short, 3, () => 'drank');
    short.advance({ days: 13 });
    for (let i = 0; i < 4; i += 1) {
      short.checkIn({ answer: 'drank' });
      short.advance({ days: 1 });
    }
    short.settle();
    expect(short.state().comebacks).toBe(0);
  });

  it('R-KEEP-5: keepsake state folds added, updated (a tally only rises) and hidden (latest wins); hidden still counts as earned', () => {
    const sim = greenUser({ follow: false });
    const [a, b] = [sim.ids.next(), sim.ids.next()];
    sim.append(
      { type: 'keepsake_added', keepsake: { id: a, kind: 'day_we_met', ref: 'day_we_met', title: 'The Day We Met', day: day('2027-03-06'), tally: 1 } },
      { type: 'keepsake_added', keepsake: { id: b, kind: 'user_win', ref: '2027-03-06:1', title: '', day: day('2027-03-06'), tally: 1 } },
      { type: 'keepsake_updated', keepsakeId: a, tally: 3 },
      { type: 'keepsake_updated', keepsakeId: a, tally: 2 },
      { type: 'keepsake_hidden', keepsakeId: b, hidden: true },
      { type: 'keepsake_hidden', keepsakeId: a, hidden: true },
      { type: 'keepsake_hidden', keepsakeId: a, hidden: false }
    );
    const folded = journeyRules.keepsakes(sim.events);
    expect(folded.map((entry) => [entry.keepsake.kind, entry.keepsake.tally, entry.hidden])).toEqual([['day_we_met', 3, false], ['user_win', 1, true]]);
    expect(folded[0].addedSeq).toBeLessThan(folded[1].addedSeq);
    // The same fold whatever order the events arrive in; an update for an unknown keepsake is ignored.
    expect(journeyRules.keepsakes([...sim.events].reverse())).toEqual(folded);
    sim.append({ type: 'keepsake_updated', keepsakeId: sim.ids.next(), tally: 9 });
    expect(journeyRules.keepsakes(sim.events)).toEqual(folded);
    // No keepsake event carries free text (4.6): the schema is strict.
    expect(EventDraftSchema.safeParse({ type: 'keepsake_added', keepsake: { ...folded[0].keepsake, userWords: 'first easy Friday' } }).success).toBe(false);
  });

  it('4.6: Trail keepsakes at 7, 30, 90, 180 and 365 show-up days, in every mode and tier', () => {
    expect(TRAIL_KEEPSAKES.map((keepsake) => keepsake.showUpDays)).toEqual([7, 30, 90, 180, 365]);
    for (const make of [(): Sim => greenUser(), (): Sim => redUser('getting_ready')]) {
      const sim = make();
      sim.checkIn({ answer: 'drank' });
      mornings(sim, 30, () => 'drank');
      const trail = journeyRules.keepsakes(sim.events).filter((entry) => entry.keepsake.kind === 'trail');
      expect(trail.map((entry) => [entry.keepsake.title, entry.keepsake.day])).toEqual([['First Week Here', '2027-03-12'], ['A Month of Showing Up', '2027-04-04']]);
    }
  });

  it('4.6: the wave jar holds one stone per completed SOS session; found objects arrive with weekly reflections from stage 3', () => {
    const sim = greenUser();
    sim.sos().sos([]).sos(['delay', 'halt']);
    expect(sim.tallyOf('Wave jar')).toBe(2);
    expect(sim.events.filter((event) => event.type === 'keepsake_added' && event.keepsake.kind === 'wave_jar')).toHaveLength(1);

    // Stage 1: a reflection brings no found object.
    sim.reflect(day('2027-03-01'));
    expect(journeyRules.keepsakes(sim.events).some((entry) => entry.keepsake.kind === 'found_object')).toBe(false);
    // From stage 3 (84 Roots): one per weekly reflection, in the fixed order.
    const finder = new Sim('2027-03-06T20:00:00.000Z').onboard({ lastDrink: { daysAgo: 30 } });
    finder.checkIn({ answer: null });
    mornings(finder, 6);
    expect(finder.state().stage).toBe(3);
    finder.reflect(day('2027-03-06')).reflect(day('2027-03-06'));
    finder.advance({ days: 7 }).reflect(day('2027-03-13'));
    const found = journeyRules.keepsakes(finder.events).filter((entry) => entry.keepsake.kind === 'found_object');
    expect(found.map((entry) => [entry.keepsake.ref, entry.keepsake.title])).toEqual([['1', FOUND_OBJECTS[0]], ['2', FOUND_OBJECTS[1]]]);
  });
});

/** One honest alcohol-free check-in per day, with nothing hard in it. */
function sim7(sim: Sim, index: number): void {
  sim.at(`${addDays(day('2027-03-06'), index)}T20:00:00.000Z`).checkIn({ answer: 'af', mood: 'okay', craving: 'none' });
}

describe('8.6 ceremonies', () => {
  it('R-CER-1: confirm before celebrating: a same-day "so far" report cannot start a ceremony at rollover', () => {
    const sim = greenUser();
    for (let d = 6; d <= 9; d += 1) sim.at(`2027-03-0${d}T20:00:00.000Z`).checkIn({ answer: 'af' });
    sim.at('2027-03-12T09:00:00.000Z').settle();
    // Four "so far" days and two presumed ones: nothing is confirmed, so nothing is celebrated or kept.
    expect(sim.state()).toMatchObject({ thisStretchDays: 6, pendingDays: 6, completedStretchDays: 0 });
    expect(stretchIds(sim)).toEqual([]);
    expect(sim.keepsakeTitles()).not.toContain('First Light');
    sim.confirmOffered();
    expect(sim.state().completedStretchDays).toBe(6);
    expect(stretchIds(sim)).toEqual([1, 3].map((n) => ceremonyId.stretch(day('2027-03-06'), n)));
  });

  it('R-CER-2: while a hold flag is active the keepsake is still added and the ceremony stays owed for up to 7 days, then is no longer owed', () => {
    const sim = greenUser();
    sim.checkIn({ answer: 'af' });
    // A crisis card puts every ceremony on hold; the keepsake arrives quietly all the same.
    sim.at('2027-03-07T09:00:00.000Z').append({ type: 'crisis_card_shown', category: 'crisis', layer: 'device' });
    sim.confirmYesterday();
    const id = ceremonyId.stretch(day('2027-03-06'), 1);
    expect(sim.state().flags.crisisActiveUntil).not.toBeNull();
    expect(sim.keepsakeTitles()).toContain('First Light');
    expect(sim.state().pendingCeremonies).toContain(id);
    // Held behind "I kept something for you" for up to 7 days.
    expect(journeyRules.derive(sim.input({ now: sim.at('2027-03-14T09:00:00.000Z').now })).pendingCeremonies).toContain(id);
    expect(journeyRules.derive(sim.input({ now: sim.at('2027-03-15T09:00:00.000Z').now })).pendingCeremonies).not.toContain(id);
    // Seen once, it is gone.
    const seen = greenUser();
    seen.checkIn({ answer: 'af' });
    seen.at('2027-03-07T09:00:00.000Z').confirmYesterday();
    seen.seen(id);
    expect(seen.state().pendingCeremonies).not.toContain(id);
    expect(seen.keepsakeTitles()).toContain('First Light');
  });

  it('R-CER-2: a ceremony that was owed when the drink was reported is held behind the soft landing for its 7 days, not dropped; one confirmed only afterwards is never owed', () => {
    const sim = greenUser();
    sim.checkIn({ answer: null });
    mornings(sim, 6); // 6-11 Mar confirmed; today 12 Mar
    for (const id of stretchIds(sim)) sim.seen(id);
    // The evening check-in on 13 Mar asks the confirming rows first, then today's answer.
    sim.at('2027-03-13T20:00:00.000Z').confirm('2027-03-12');
    const seven = ceremonyId.stretch(day('2027-03-06'), 7);
    expect(stretchIds(sim)).toEqual([seven]);
    sim.checkIn({ answer: 'drank' });
    const state = sim.state();
    expect(state.flags.softLandingUntil).toBe('2027-03-16T20:00:00.000Z');
    expect(state.chapters.at(-2)).toEqual({ startDay: '2027-03-06', endDay: '2027-03-13', confirmedDays: 7 });
    expect(sim.keepsakeTitles()).toContain('Seven Mornings');
    // Held ("I kept something for you"): still owed during the soft landing and after it, for 7 days in all.
    expect(stretchIds(sim)).toEqual([seven]);
    expect(journeyRules.derive(sim.input({ now: sim.at('2027-03-17T09:00:00.000Z').now })).pendingCeremonies).toContain(seven);
    expect(journeyRules.derive(sim.input({ now: sim.at('2027-03-20T09:00:00.000Z').now })).pendingCeremonies).toContain(seven);
    expect(journeyRules.derive(sim.input({ now: sim.at('2027-03-21T09:00:00.000Z').now })).pendingCeremonies).not.toContain(seven);
    // Seen once, it is gone.
    sim.at('2027-03-17T09:00:00.000Z').seen(seven);
    expect(stretchIds(sim)).toEqual([]);

    // Days of a closed chapter that are only confirmed AFTER the drink was told start no ceremony.
    const late = greenUser();
    late.checkIn({ answer: null });
    mornings(late, 2); // 6-7 Mar confirmed; today 8 Mar
    for (const id of stretchIds(late)) late.seen(id);
    late.at('2027-03-09T20:00:00.000Z').checkIn({ answer: 'drank' }); // 8 Mar was never confirmed
    late.report('2027-03-08', 'af', 'correction');
    expect(late.tallyOf('Three Stones')).toBe(1); // the keepsake is earned, quietly
    expect(stretchIds(late)).toEqual([]);
    // A change of goal away from stopping ends the hold: nothing about a stop is celebrated in tracking mode.
    const moved = greenUser();
    moved.checkIn({ answer: null });
    mornings(moved, 3);
    moved.at('2027-03-09T20:00:00.000Z').checkIn({ answer: 'drank' });
    expect(stretchIds(moved)).toEqual([1, 3].map((n) => ceremonyId.stretch(day('2027-03-06'), n)));
    moved.setGoal('tracking');
    expect(stretchIds(moved)).toEqual([]);
  });

  it('R-CER-2 / R-PAUSE-4: resuming from a pause confirms nothing, so no ceremony becomes owed at that moment', () => {
    const sim = greenUser();
    sim.checkIn({ answer: 'af' });
    sim.at('2027-03-07T09:00:00.000Z').pause(7);
    const before = sim.state().pendingCeremonies;
    sim.at('2027-03-10T09:00:00.000Z').resume();
    expect(sim.state().pendingCeremonies.filter((id) => !before.includes(id))).toEqual([]);
    expect(stretchIds(sim)).toEqual([]);
  });

  it('R-CER-3: the 1-day and 3-day ceremonies are preceded by the body check; withdrawal-risk users receive neither ceremony', () => {
    const chapter = day('2027-03-06');
    expect([1, 3, 7, 14, 30].map((n) => ceremonyNeedsBodyCheck(ceremonyId.stretch(chapter, n)))).toEqual([true, true, false, false, false]);
    expect(ceremonyNeedsBodyCheck(ceremonyId.trail(1))).toBe(false);
    expect(ceremonyNeedsBodyCheck(ceremonyId.break(chapter))).toBe(false);
    expect(ceremonyNeedsBodyCheck('nonsense')).toBe(false);
    const red = redUser('alcohol_free');
    red.checkIn({ answer: null });
    mornings(red, 4);
    expect(stretchIds(red)).toEqual([]);
    // Nor does a user who was flagged after earning one: on the day the flag holds, the 1- and 3-day ceremonies
    // (and the body check in front of them) are not owed; their body checks come from the watch (R-BC-2).
    const flaggedLater = greenUser();
    flaggedLater.checkIn({ answer: null });
    mornings(flaggedLater, 3);
    expect(stretchIds(flaggedLater).filter(ceremonyNeedsBodyCheck)).toHaveLength(2);
    flaggedLater.advance({ days: 1 }).append({ type: 'risk_flag_set', reason: 'logged_heavy_daily' });
    expect(stretchIds(flaggedLater)).toEqual([]);
    expect(flaggedLater.state().flags).toMatchObject({ bodyCheckWatch: true, quietWindow: true });
  });

  it('R-CER-4: Trail ceremonies run in every mode and tier, for every structure, and are owed like any other', () => {
    for (const make of [(): Sim => greenUser(), (): Sim => redUser('getting_ready'), (): Sim => new Sim('2027-03-06T20:00:00.000Z').onboard({ goal: 'tracking' })]) {
      const sim = make();
      sim.checkIn({ answer: 'drank' });
      expect(sim.state().pendingCeremonies).toContain(ceremonyId.trail(1));
      mornings(sim, 2, () => 'drank');
      expect(sim.state().pendingCeremonies.filter((id) => id.startsWith('trail:'))).toEqual([ceremonyId.trail(1), ceremonyId.trail(3)]);
      // Inside a soft landing it is still owed (R-SL-5: Trail structures stay on); seen, it goes.
      sim.seen(ceremonyId.trail(1)).seen(ceremonyId.trail(3));
      expect(sim.state().pendingCeremonies.filter((id) => id.startsWith('trail:'))).toEqual([]);
    }
  });

  it('R-BRK-1: the break-complete flow is owed after endsOn once the break\'s days are confirmed or reported; Full Turn goes to everyone who reaches the end date', () => {
    const sim = new Sim('2027-03-06T20:00:00.000Z').onboard({ goal: { breakDays: 7 }, lastDrink: 'yesterday' });
    sim.checkIn({ answer: null });
    mornings(sim, 6, (i) => (i === 3 ? 'drank' : 'af')); // 6-11 Mar reported; 8 Mar was a drinking day
    expect(journeyRules.breakSummary(sim.input())).toEqual({
      startDay: '2027-03-06', endsOn: '2027-03-12', lengthDays: 7, afDays: 5, complete: false, ceremonyId: ceremonyId.break(day('2027-03-06')),
    });
    // The day after endsOn, with 12 Mar still waiting to be confirmed: not yet.
    sim.at('2027-03-13T09:00:00.000Z').settle();
    expect(journeyRules.breakSummary(sim.input())).toMatchObject({ complete: false });
    expect(sim.keepsakeTitles()).not.toContain('Full Turn');
    sim.confirmOffered();
    // "{k} of {n} alcohol-free days": a break with a drinking day in it is never presented as failed.
    expect(journeyRules.breakSummary(sim.input())).toMatchObject({ afDays: 6, lengthDays: 7, complete: true });
    expect(sim.keepsakeTitles()).toContain('Full Turn');
    expect(sim.state().pendingCeremonies).toContain(ceremonyId.break(day('2027-03-06')));
    // Owed until it is seen, however long that takes.
    expect(journeyRules.derive(sim.input({ now: sim.at('2027-04-20T09:00:00.000Z').now })).pendingCeremonies).toContain(ceremonyId.break(day('2027-03-06')));
    sim.at('2027-03-13T10:00:00.000Z').seen(ceremonyId.break(day('2027-03-06')));
    expect(sim.state().pendingCeremonies).not.toContain(ceremonyId.break(day('2027-03-06')));

    // Another break: a tally per completed break, on the same object.
    sim.setGoal({ breakDays: 7 });
    sim.at('2027-03-21T09:00:00.000Z').confirmOffered();
    expect(sim.tallyOf('Full Turn')).toBe(2);
    expect(sim.events.filter((event) => event.type === 'keepsake_added' && event.keepsake.kind === 'full_turn')).toHaveLength(1);
    // A break abandoned before its end date earns nothing; no summary outside break mode.
    const left = new Sim('2027-03-06T20:00:00.000Z').onboard({ goal: { breakDays: 30 } });
    left.at('2027-03-10T09:00:00.000Z').setGoal('tracking');
    left.at('2027-04-20T09:00:00.000Z').settle();
    expect(left.keepsakeTitles()).not.toContain('Full Turn');
    expect(journeyRules.breakSummary(left.input())).toBeNull();
    // A withdrawal-risk user reaches the end date like everyone else.
    const red = redUser({ breakDays: 7 }, { lastDrink: 'unknown' });
    mornings(red, 8, () => 'drank');
    expect(red.keepsakeTitles()).toContain('Full Turn');
  });

  it('high-water marks carry the Trail when a chunk is lost (R-LOG-4)', () => {
    const sim = greenUser();
    sim.checkIn();
    const mirrored = journeyRules.derive(sim.input({ highWater: { ...EMPTY_HIGH_WATER, showUpDays: 30 } }));
    expect(mirrored.showUpDays).toBe(30);
    expect(mirrored.trailStructures).toEqual(trailStructureIds(30));
  });
});
