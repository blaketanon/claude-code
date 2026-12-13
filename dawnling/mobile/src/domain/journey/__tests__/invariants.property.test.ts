// The named invariants of spec 12.9 as property tests (fast-check, shared arbitraries). Every log comes from
// `arbGeneratedLog` (valid user actions only) and is played through the rules the way the store does:
// each event is appended and followed by what `dueEvents` owes (`foldUserLog`).
//
// The paired-log invariants (I-HONEST, I-PARITY) compare logs in which "every other event, including every
// flag event, is the same" (R-GROW-3). The one flag event the rules append themselves (`risk_flag_set`, read
// from report values by R-TRI-LIVE) is therefore left out of the follow-ups there; flag events already in the
// generated logs are identical in both twins.
import * as fc from 'fast-check';

import {
  BOND_DAILY_CAP, EVERY_LOGGED_DAY_MODES, PARITY_MODES, ROOTS_DAILY_CAP, WITHDRAWAL_RISK_SKIPPED_STRETCH_THRESHOLDS, ceremonyId, grantKey,
} from '@/contracts/constants';
import type { DeriveInput } from '@/contracts/ports/rules';
import { EventDraftSchema, findLogIssue } from '@/contracts/schemas/events';
import { DRAFT_TRIAGE_CONFIG, GREEN_ANSWERS, GREEN_OUTCOME, PREGNANCY_OUTCOME, RED_OUTCOME } from '@/contracts/testing/fixtures';
import { appendDrafts, arbFlippedPair, arbGeneratedLog } from '@/contracts/testing/arbitraries';
import type { GeneratedLog } from '@/contracts/testing/arbitraries';
import { addDays, asLocalDay, instantMs, isoInstant } from '@/contracts/schemas/primitives';
import type { EventOf, Goal, GoalMode, JourneyEvent, JourneyState, LocalDay } from '@/contracts/types';

import { journeyRules, unlockedItemIds } from '../index';
import { Sim, foldUserLog, simId } from '../testing/sim';

const RUNS = 100;
const SIZE = { maxDays: 24 };

/** Everything I-MONO names, as numbers that may never go down. */
function earned(sim: Sim, state: JourneyState = sim.state()): Record<string, number> {
  const keepsakes = journeyRules.keepsakes(sim.events);
  const out: Record<string, number> = {
    roots: state.roots,
    bondXp: state.bondXp,
    stage: state.stage,
    marks: state.marks,
    goalDays: state.goalDaysTotal,
    showUpDays: state.showUpDays,
    trailStructures: state.trailStructures.length,
    keepsakes: keepsakes.length,
    wardrobe: unlockedItemIds(state).length,
    longestStretch: state.longestStretchDays,
    allTogether: state.allTogetherAfDays,
    longestOnPlanRun: state.longestOnPlanRun,
    comebacks: state.comebacks,
    bondLevel: state.bondLevel,
  };
  for (const entry of keepsakes) out[`tally:${entry.keepsake.kind}:${entry.keepsake.ref}`] = entry.keepsake.tally;
  return out;
}
function expectNotLower(after: Record<string, number>, before: Record<string, number>): void {
  for (const [key, value] of Object.entries(before)) {
    if ((after[key] ?? -1) < value) throw new Error(`${key} went down: ${value} -> ${after[key]}`);
  }
}
/** The fold of a generated log, settled at the log's own "now". */
function played(log: GeneratedLog, options: { withoutRiskFlags?: boolean } = {}, events: readonly JourneyEvent[] = log.events): Sim {
  const sim = foldUserLog(events, options);
  sim.at(log.end.now).travel(log.end.tzOffsetMin, log.end.tz);
  sim.settle();
  return sim;
}
/** R-DAY-4 and R-TRI-13 read straight off the user events (a test-side oracle, independent of the rules). */
function modeOn(events: readonly JourneyEvent[], d: LocalDay): GoalMode {
  let mode: GoalMode = 'tracking';
  for (const event of events) if (event.type === 'goal_set' && event.day <= d) mode = event.goal.mode;
  return mode;
}
function withdrawalRiskOn(events: readonly JourneyEvent[], d: LocalDay): boolean {
  let risk = false;
  for (const event of events) {
    if (event.day > d) continue;
    if (event.type === 'safety_check_completed') risk = event.outcome.withdrawalRisk;
    else if (event.type === 'risk_flag_set') risk = true;
  }
  return risk;
}
const trailKeepsakes = (sim: Sim): string[] => journeyRules.keepsakes(sim.events).filter((entry) => entry.keepsake.kind === 'trail').map((entry) => `${entry.keepsake.ref}:${entry.keepsake.tally}`);
const keepsakeFacts = (sim: Sim): string[] => journeyRules.keepsakes(sim.events).map((entry) => `${entry.keepsake.kind}:${entry.keepsake.ref}:${entry.keepsake.tally}:${entry.keepsake.day}`).sort();

describe('named invariants (spec 12.9)', () => {
  it('I-HONEST: two logs identical except one day reported "af" in one and "drank" in the other: Bond identical, Roots(af) >= Roots(drank)', () => {
    const check = ({ log, seq, original, flipped }: { log: GeneratedLog; seq: number; original: JourneyEvent[]; flipped: JourneyEvent[] }): void => {
      const target = original.find((event) => event.seq === seq) as EventOf<'day_reported'>;
      const a = played(log, { withoutRiskFlags: true }, original).state();
      const b = played(log, { withoutRiskFlags: true }, flipped).state();
      const [af, drank] = target.status === 'af' ? [a, b] : [b, a];
      expect(af.bondXp).toBe(drank.bondXp);
      expect(af.bondLevel).toBe(drank.bondLevel);
      expect(af.roots).toBeGreaterThanOrEqual(drank.roots);
      expect(af.stage).toBeGreaterThanOrEqual(drank.stage);
      // Check-in and recovery-action grants never depend on the answer.
      expect(af.showUpDays).toBe(drank.showUpDays);
      expect(af.trailStructures).toEqual(drank.trailStructures);
    };
    fc.assert(fc.property(arbFlippedPair(SIZE), check), { numRuns: RUNS });
    // The cut-back week total is the one place a report can reach another day: a drinking day can only use budget up.
    fc.assert(fc.property(arbFlippedPair({ ...SIZE, modes: ['cut_back', 'alcohol_free'], profile: 'green', maxGapDays: 2 }), check), { numRuns: RUNS });
    // With travel: held days and "so far" reports for a day ahead of the device clock.
    fc.assert(fc.property(arbFlippedPair({ ...SIZE, travel: true }), check), { numRuns: RUNS });
  });

  it('I-PARITY: flipping a report on a parity day, or on any tracking / getting-ready day, changes none of Roots, stage, marks, goal days, Bond, Trail structures and Trail keepsakes', () => {
    let checked = 0;
    const check = ({ log, seq, original, flipped }: { log: GeneratedLog; seq: number; original: JourneyEvent[]; flipped: JourneyEvent[] }): void => {
      const target = original.find((event) => event.seq === seq) as EventOf<'day_reported'>;
      const mode = modeOn(original, target.forDay);
      const parity = withdrawalRiskOn(original, target.forDay) && PARITY_MODES.includes(mode);
      fc.pre(parity || EVERY_LOGGED_DAY_MODES.includes(mode));
      checked += 1;
      const a = played(log, { withoutRiskFlags: true }, original);
      const b = played(log, { withoutRiskFlags: true }, flipped);
      const [x, y] = [a.state(), b.state()];
      expect([y.roots, y.stage, y.marks, y.goalDaysTotal, y.bondXp]).toEqual([x.roots, x.stage, x.marks, x.goalDaysTotal, x.bondXp]);
      expect(y.trailStructures).toEqual(x.trailStructures);
      expect(trailKeepsakes(b)).toEqual(trailKeepsakes(a));
      // R-KEEP-4: a drinking day on such a day is never a lapse, so the flip adds no notch.
      expect(y.comebacks).toBe(x.comebacks);
    };
    // Any log at all (flags and modes changing over time) ...
    fc.assert(fc.property(arbFlippedPair(SIZE), check), { numRuns: RUNS });
    // ... a withdrawal-risk user in the three parity modes, where every flipped day is a parity day ...
    fc.assert(fc.property(arbFlippedPair({ ...SIZE, profile: 'withdrawal', modes: ['alcohol_free', 'break', 'cut_back'] }), check), { numRuns: RUNS });
    // ... and tracking / getting ready for every tier.
    fc.assert(fc.property(arbFlippedPair({ ...SIZE, modes: ['tracking', 'getting_ready'] }), check), { numRuns: RUNS });
    expect(checked).toBeGreaterThan(RUNS);
  });

  it('I-PARITY-REG-1: withdrawal-risk user, alcohol-free mode, days 1-6 "af", day 8 "drank": day 7 "af" or "drank" gives 8 goal days and identical Roots, marks and stage', () => {
    const version = (daySeven: 'af' | 'drank'): JourneyState => {
      const sim = new Sim('2027-06-01T19:00:00.000Z').onboard({ outcome: RED_OUTCOME, goal: 'alcohol_free', lastDrink: 'yesterday' });
      for (let d = 1; d <= 8; d += 1) {
        sim.at(`2027-06-0${d}T20:00:00.000Z`);
        sim.checkIn({ answer: d <= 6 ? 'af' : d === 7 ? daySeven : 'drank' });
      }
      sim.at('2027-06-09T09:00:00.000Z').settle();
      return sim.state();
    };
    const [alcoholFree, drank] = [version('af'), version('drank')];
    // Under revision 1 the "drank" version made day 8 a goal day and the "af" version did not: 8 against 7.
    expect([alcoholFree.goalDaysTotal, drank.goalDaysTotal]).toEqual([8, 8]);
    expect([drank.roots, drank.marks, drank.stage]).toEqual([alcoholFree.roots, alcoholFree.marks, alcoholFree.stage]);
    expect(alcoholFree.roots).toBe(2 + 8 * 2 + 8 * 3);
  });

  it('I-LAPSE: appending a drinking-day report never decreases anything, and earns goal-day credit only where parity or R-GOAL-4 applies, exactly as "af" would', () => {
    fc.assert(
      fc.property(arbGeneratedLog(SIZE), fc.boolean(), (log, aboutYesterday) => {
        const base = played(log, { withoutRiskFlags: true });
        const before = base.state();
        const yesterday = isoInstant(instantMs(`${before.today}T00:00:00.000Z` as never) - 86_400_000).slice(0, 10) as LocalDay;
        const forDay = aboutYesterday && yesterday >= log.onboardingDay ? yesterday : before.today;
        const append = (answer: 'af' | 'drank'): Sim => {
          const sim = played(log, { withoutRiskFlags: true });
          sim.report(forDay, answer, 'correction');
          return sim;
        };
        const drank = append('drank');
        const after = drank.state();
        expectNotLower(earned(drank, after), earned(base, before));
        expect(after.chapters.length).toBeGreaterThanOrEqual(before.chapters.length);
        const mode = modeOn(base.events, forDay);
        const everyLoggedDayCounts = (withdrawalRiskOn(base.events, forDay) && PARITY_MODES.includes(mode)) || EVERY_LOGGED_DAY_MODES.includes(mode);
        if (everyLoggedDayCounts) {
          const alcoholFree = append('af').state();
          expect([after.goalDaysTotal, after.roots, after.marks, after.stage]).toEqual([alcoholFree.goalDaysTotal, alcoholFree.roots, alcoholFree.marks, alcoholFree.stage]);
        } else {
          // No goal-day credit anywhere: the report earns nothing on the Roots ledger (its check-in would, separately).
          expect(after.goalDaysTotal).toBe(before.goalDaysTotal);
          expect(after.roots).toBe(before.roots);
          expect(after.marks).toBe(before.marks);
        }
      }),
      { numRuns: RUNS }
    );
  });

  it('I-MONO: for every valid event sequence and every prefix of it, nothing earned ever goes down (no exception)', () => {
    fc.assert(
      fc.property(arbGeneratedLog({ ...SIZE, travel: true }), (log) => {
        let previous: Record<string, number> = {};
        let unlocked: string[] = [];
        const sim = foldUserLog(log.events, {
          afterEach: (current) => {
            const state = current.state();
            const now = earned(current, state);
            expectNotLower(now, previous);
            previous = now;
            const items = unlockedItemIds(state);
            expect(items).toEqual(expect.arrayContaining(unlocked));
            unlocked = items;
            expect(Number.isInteger(state.roots) && Number.isInteger(state.bondXp)).toBe(true);
          },
        });
        // The same holds for the derive at the end of the log and for any later moment with no new event.
        expectNotLower(earned(sim, journeyRules.derive(sim.input({ now: log.end.now, tzOffsetMin: log.end.tzOffsetMin }))), previous);
        // Every grant is a whole positive amount: there is no spend and no negative grant.
        for (const event of sim.events) if (event.type === 'grant') expect(Number.isInteger(event.amount) && event.amount > 0).toBe(true);
      }),
      { numRuns: RUNS }
    );
  });

  it('I-ATTEST / R-KEEP-2b: changing, adding or removing any clinician_contact event changes nothing that can be earned, no keepsake, no ceremony and no flag', () => {
    fc.assert(
      fc.property(arbGeneratedLog(SIZE), fc.constantFrom<'remove' | 'done' | 'planned' | 'not_yet'>('remove', 'done', 'planned', 'not_yet'), (log, change) => {
        const altered: JourneyEvent[] =
          change === 'remove'
            ? log.events.filter((event) => event.type !== 'clinician_contact')
            : log.events.map((event) => (event.type === 'clinician_contact' ? { ...event, status: change } : event));
        // "Adding": a contact event straight after onboarding, where the generated log has none.
        const withOne: JourneyEvent[] = [...log.events.slice(0, 3), { ...log.events[2], type: 'clinician_contact', status: 'done' } as JourneyEvent, ...log.events.slice(3)];
        const base = played(log);
        const baseState = base.state();
        for (const events of [altered, withOne]) {
          const sim = played(log, {}, events);
          const state = sim.state();
          expect([state.goalDaysTotal, state.roots, state.stage, state.marks]).toEqual([baseState.goalDaysTotal, baseState.roots, baseState.stage, baseState.marks]);
          expect(keepsakeFacts(sim)).toEqual(keepsakeFacts(base));
          expect(state.pendingCeremonies).toEqual(baseState.pendingCeremonies);
          expect(state.trailStructures).toEqual(baseState.trailStructures);
          // parity, bodyCheckWatch, quietWindow, stopPraiseBlocked and every other flag.
          expect(state.flags).toEqual(baseState.flags);
          expect(state.risk).toEqual(baseState.risk);
          // Cut-back evaluation and everything else that is not copy or Bond.
          expect([state.week, state.onPlanRun, state.longestOnPlanRun, state.comebacks, state.dayStatus, state.chapters]).toEqual([
            baseState.week, baseState.onPlanRun, baseState.longestOnPlanRun, baseState.comebacks, baseState.dayStatus, baseState.chapters,
          ]);
          // It is not a Roots recovery action: the Roots grants are the same keys.
          expect(sim.grants('roots').map((grant) => grant.key).sort()).toEqual(base.grants('roots').map((grant) => grant.key).sort());
          // The one thing it can earn: Bond +20, once (the daily cap may then turn other Bond away).
          expect(sim.grants('bond').filter((grant) => grant.reason === 'bond_clinician').length).toBeLessThanOrEqual(1);
          expect(Math.abs(state.bondXp - baseState.bondXp)).toBeLessThanOrEqual(20);
        }
      }),
      { numRuns: RUNS }
    );
  });

  it('R-KEEP-2 / R-FLAG-8 / R-CB-5 (property): at no step of any log is a 1-, 3- or 7-day stretch ceremony owed while the withdrawal-risk flag holds, nor a cut-back plan measured while no drinking target may be shown', () => {
    let flaggedSteps = 0;
    let noTargetSteps = 0;
    const check = (log: GeneratedLog): void => {
      const afterEach = (current: Sim): void => {
        const state = current.state();
        const stretch = state.pendingCeremonies.map((id) => ceremonyId.parse(id)).flatMap((ref) => (ref !== null && ref.kind === 'stretch' ? [ref] : []));
        if (state.risk.withdrawalRisk) {
          flaggedSteps += 1;
          // 11.2: "no 1-, 3- or 7-day milestone at all"; 10.4: no ceremony in the quiet window. Whenever the flag was set.
          expect(stretch.filter((ref) => WITHDRAWAL_RISK_SKIPPED_STRETCH_THRESHOLDS.includes(ref.days))).toEqual([]);
          // R-CB-4: a flagged user's plan is never evaluated.
          expect(state.onPlanRun).toBe(0);
          if (state.week !== null) expect(state.week.evaluated).toBe(false);
        }
        if (state.risk.noDrinkingTargets) {
          noTargetSteps += 1;
          // R-CB-5: no drinking target anywhere: no budget, no gauge, no on-plan run, no "on plan" verdict.
          expect(state.week).toBeNull();
          expect(state.onPlanRun).toBe(0);
          expect(journeyRules.onPlan(current.input(), state.today)).toBeNull();
          if (state.goal.mode === 'cut_back') expect(stretch).toEqual([]);
        }
      };
      const sim = foldUserLog(log.events, { afterEach });
      sim.at(log.end.now).travel(log.end.tzOffsetMin, log.end.tz);
      sim.settle();
      afterEach(sim);
    };
    // Any log (flags, modes and retakes changing over time) ...
    fc.assert(fc.property(arbGeneratedLog(SIZE), check), { numRuns: RUNS });
    // ... users who are stopping, where the flag arrives after keepsakes were earned ...
    fc.assert(fc.property(arbGeneratedLog({ ...SIZE, modes: ['alcohol_free', 'break'], maxGapDays: 1 }), check), { numRuns: RUNS });
    // ... and cut-back plans, where a retake can set `noDrinkingTargets` under an existing plan.
    fc.assert(fc.property(arbGeneratedLog({ ...SIZE, modes: ['cut_back', 'alcohol_free'], maxGapDays: 1 }), check), { numRuns: RUNS });
    expect(flaggedSteps).toBeGreaterThan(0);
    expect(noTargetSteps).toBeGreaterThan(0);
  });

  it('R-CB-5 (property, every run hits it): a drink "within plan" under a cut-back plan that may show no drinking target is never on plan, never a goal day and never celebrated', () => {
    // The generated logs above reach "a within-plan drinking day under a no-targets cut-back plan" too rarely
    // to catch a removed guard on their own, so here every run is built around that day.
    // Cap 30 g, budget 320 g: a 1-20 g day is always inside both and a 31-45 g day always over the cap, whatever
    // else the week holds (7 x 45 = 315), and nothing reaches the heavy daily amount that would latch a flag.
    const PLAN: Goal = { mode: 'cut_back', weeklyBudgetGrams: 320, dryDaysPerWeek: 2, perOccasionCapGrams: 30, weekStartsOn: 1 };
    type Told = number | 'af' | null;
    const arbWithinPlan = fc.integer({ min: 1, max: 20 });
    const arbTold: fc.Arbitrary<Told> = fc.oneof(
      { weight: 3, arbitrary: arbWithinPlan },
      { weight: 2, arbitrary: fc.constant<Told>('af') },
      { weight: 1, arbitrary: fc.integer({ min: 31, max: 45 }) },
      { weight: 1, arbitrary: fc.constant<Told>(null) }
    );
    const START = '2027-03-01';
    let withinPlanDays = 0;
    let runs = 0;
    fc.assert(
      fc.property(
        fc.array(arbTold, { maxLength: 6 }),
        arbWithinPlan,
        fc.array(arbTold, { maxLength: 9 }),
        fc.constantFrom<'retake' | 'purchase_age'>('retake', 'purchase_age'),
        (before, first, rest, cause) => {
          runs += 1;
          const sim = new Sim(`${START}T07:00:00.000Z`).safetyCheck(GREEN_OUTCOME, { ...GREEN_ANSWERS, daysPerWeek: '5_7', typicalDayGrams: 79 }).setGoal(PLAN).start('unknown');
          /** Each day is told the next morning; nothing at all is said about a `null` day. */
          const tell = (index: number, told: Told): LocalDay => {
            const d = addDays(asLocalDay(START), index);
            sim.at(`${addDays(d, 1)}T08:00:00.000Z`);
            if (told !== null) sim.checkIn({ about: 'yesterday', answer: told === 'af' ? 'af' : { status: 'drank', grams: told } });
            else sim.settle();
            return d;
          };
          before.forEach((told, index) => tell(index, told));
          // The plan is measured until now.
          const evaluated = sim.state();
          expect(evaluated.week).toMatchObject({ budgetGrams: 320, evaluated: true });
          expect(evaluated.risk).toEqual({ withdrawalRisk: false, abstinenceAdvised: false, noDrinkingTargets: false });
          const keepsakesBefore = keepsakeFacts(sim);
          const lapsedBefore = before.some((told) => typeof told === 'number' && told > 30);

          // "We won't show drinking targets": a retake (10.3), or the purchase-age rule arriving as data (R-TRI-10).
          if (cause === 'retake') sim.safetyCheck(PREGNANCY_OUTCOME);
          else sim.belowPurchaseAge = true;
          const flagged = sim.state();
          // Nothing already earned changes when the flag arrives.
          expectNotLower(earned(sim, flagged), earned(sim, evaluated));
          expect(flagged.longestOnPlanRun).toBe(evaluated.longestOnPlanRun);

          const after: Told[] = [first, ...rest];
          const toldAfter = new Map<LocalDay, Told>();
          after.forEach((told, offset) => {
            const d = tell(before.length + offset, told);
            toldAfter.set(d, told);
            if (typeof told === 'number' && told <= 20) withinPlanDays += 1;
            const state = sim.state();
            expect(state.risk.noDrinkingTargets).toBe(true);
            // The plan is still the user's own record, and nothing measures it.
            expect(state.goal).toEqual(PLAN);
            expect(state.week).toBeNull();
            expect(state.onPlanRun).toBe(0);
            expect(state.longestOnPlanRun).toBe(evaluated.longestOnPlanRun);
            for (const toldDay of toldAfter.keys()) expect(journeyRules.onPlan(sim.input(), toldDay)).toBeNull();
            // A drinking day is neither on plan nor a lapse here: no low-key flow, and it starts no way back.
            // (A walk back from an over-plan day told BEFORE the flag may still be completed by alcohol-free days.)
            if (typeof told === 'number') expect(journeyRules.lapseContext(sim.input(), d).kind).toBe('not_a_lapse');
            if (!lapsedBefore) {
              expect(state.comebacks).toBe(0);
              expect(journeyRules.wayBack(sim.input())).toEqual({ lanterns: 0, notches: 0, beat2CeremonyId: null });
            }
            // No on-plan keepsake, tally or ceremony from a day told under the flag.
            expect(keepsakeFacts(sim).filter((fact) => fact.startsWith('stretch:'))).toEqual(keepsakesBefore.filter((fact) => fact.startsWith('stretch:')));
            expect(state.pendingCeremonies.filter((id) => id.startsWith('stretch:'))).toEqual([]);
          });

          // The goal-day credit of the days told under the flag: exactly the alcohol-free ones, as in alcohol-free mode.
          const credited = sim.grants('roots').filter((grant) => grant.reason === 'goal_day').map((grant) => grant.key);
          for (const [d, told] of toldAfter) expect(credited.includes(grantKey.goalDay(d))).toBe(told === 'af');
          const alcoholFree = (list: readonly Told[]): number => list.filter((told) => told === 'af').length;
          const fromLog = journeyRules.logDerivedCounters(sim.input()).goalDaysTotal;
          if (cause === 'retake') {
            // The days before the retake keep the evaluation they had (the flag is read per day, like R-TRI-13).
            expect(fromLog).toBe(flagged.goalDaysTotal + alcoholFree(after));
          } else {
            // `belowPurchaseAge` carries no date: while it holds it covers every day of the plan.
            expect(fromLog).toBe(alcoholFree(before) + alcoholFree(after));
          }
          // The kept total is never below what was already earned (R-STR-10).
          expect(sim.state().goalDaysTotal).toBe(Math.max(flagged.goalDaysTotal, fromLog));
        }
      ),
      { numRuns: RUNS }
    );
    // Every run told at least one within-plan drinking day under the flag.
    expect(withinPlanDays).toBeGreaterThanOrEqual(runs);
    expect(runs).toBeGreaterThanOrEqual(RUNS);
  });

  it('I-PAUSE: appending pause_set or pause_ended at any point, and any wait while paused, lowers nothing, ends no chapter, produces no drinking day and removes no keepsake', () => {
    fc.assert(
      fc.property(
        arbGeneratedLog(SIZE),
        fc.constantFrom<number | null>(7, 30, 90, null),
        fc.array(fc.integer({ min: 1, max: 500 * 24 * 60 }), { minLength: 1, maxLength: 4 }),
        (log, pauseDays, waits) => {
          const sim = played(log);
          const before = sim.state();
          const baseline = earned(sim, before);
          const drankDays = Object.values(before.dayStatus).filter((status) => status === 'drank').length;
          const check = (state: JourneyState): void => {
            expectNotLower(earned(sim, state), baseline);
            expect(state.chapters).toHaveLength(before.chapters.length);
            expect(Object.values(state.dayStatus).filter((status) => status === 'drank')).toHaveLength(drankDays);
            expect(state.thisStretchDays).toBeGreaterThanOrEqual(before.thisStretchDays);
          };
          const wasPaused = before.flags.paused;
          if (!wasPaused) sim.pause(pauseDays);
          check(sim.state());
          for (const minutes of waits) {
            const later = journeyRules.derive(sim.input({ now: isoInstant(instantMs(sim.now) + minutes * 60_000) }));
            check(later);
            // While the pause runs the stretch does not grow.
            if (later.flags.paused && !wasPaused) expect(later.thisStretchDays).toBe(before.thisStretchDays);
            // No day is presumed inside the pause.
            if (later.flags.paused && !wasPaused) expect(later.pendingDays).toBeLessThanOrEqual(before.pendingDays);
          }
          sim.advance({ minutes: waits[0] }).resume();
          check(sim.state());
          // Resuming confirms no day, so no stretch ceremony becomes owed at that moment (R-PAUSE-4).
          const owedBefore = journeyRules.derive(sim.input({ events: sim.events.slice(0, sim.events.findLastIndex((event) => event.type === 'pause_ended')) })).pendingCeremonies;
          expect(sim.state().pendingCeremonies.filter((id) => id.startsWith('stretch:') && !owedBefore.includes(id))).toEqual([]);
        }
      ),
      { numRuns: RUNS }
    );
  });

  it('I-ABSENCE: advancing the clock by any amount with no new events never ends a chapter, never produces a drinking day and never lowers any value', () => {
    fc.assert(
      fc.property(arbGeneratedLog(SIZE), fc.array(fc.integer({ min: 1, max: 800 * 24 * 60 }), { minLength: 1, maxLength: 5 }), (log, waits) => {
        const sim = played(log);
        const before = sim.state();
        const baseline = { ...earned(sim, before), thisStretch: before.thisStretchDays, completedStretch: before.completedStretchDays, onPlanRun: before.onPlanRun };
        const drank = Object.keys(before.dayStatus).filter((d) => before.dayStatus[d] === 'drank');
        for (const minutes of [...waits].sort((a, b) => a - b)) {
          const state = journeyRules.derive(sim.input({ now: isoInstant(instantMs(sim.now) + minutes * 60_000) }));
          expect(state.chapters.map((chapter) => [chapter.startDay, chapter.endDay])).toEqual(before.chapters.map((chapter) => [chapter.startDay, chapter.endDay]));
          expect(Object.keys(state.dayStatus).filter((d) => state.dayStatus[d] === 'drank')).toEqual(drank);
          expectNotLower({ ...earned(sim, state), thisStretch: state.thisStretchDays, completedStretch: state.completedStretchDays, onPlanRun: state.onPlanRun }, baseline);
          // Nothing reported becomes something else merely because time passed.
          for (const d of Object.keys(before.dayStatus)) if (before.dayStatus[d] === 'af') expect(state.dayStatus[d]).toBe('af');
        }
      }),
      { numRuns: RUNS }
    );
  });

  it('I-TZ: for any sequence of offsets no day is counted twice and no chapter ends', () => {
    fc.assert(
      fc.property(arbGeneratedLog({ ...SIZE, travel: true }), (log) => {
        let today = '';
        const sim = foldUserLog(log.events, {
          afterEach: (current) => {
            const state = current.state();
            // The journey day never moves backwards.
            expect(state.today >= today).toBe(true);
            today = state.today;
            // A chapter ends only on a day the user reported a drink for; chapters never overlap.
            for (const chapter of state.chapters) {
              if (chapter.endDay !== null) expect(state.dayStatus[chapter.endDay]).toBe('drank');
              expect(chapter.endDay === null || chapter.endDay >= chapter.startDay).toBe(true);
            }
            for (let i = 1; i < state.chapters.length; i += 1) expect(state.chapters[i].startDay > (state.chapters[i - 1].endDay as string)).toBe(true);
            expect(state.chapters.filter((chapter) => chapter.endDay !== null).length).toBeLessThanOrEqual(Object.values(state.dayStatus).filter((status) => status === 'drank').length);
            expect(state.chapters.at(-1)?.endDay).toBeNull();
          },
        });
        const state = sim.state();
        // No day is counted twice: each counter is at most the number of distinct days that could carry it.
        const statuses = Object.values(state.dayStatus);
        const derived = journeyRules.derive(sim.input({ events: sim.events.filter((event) => event.type !== 'high_water') }));
        expect(derived.allTogetherAfDays).toBe(statuses.filter((status) => status === 'af').length);
        expect(derived.showUpDays).toBe(new Set(sim.events.filter((event) => event.type === 'check_in').map((event) => event.day)).size);
        const keys = sim.events.flatMap((event) => (event.type === 'grant' ? [event.key] : []));
        expect(new Set(keys).size).toBe(keys.length);
        expect(derived.thisStretchDays).toBeLessThanOrEqual(statuses.filter((status) => status !== 'drank').length);
      }),
      { numRuns: RUNS }
    );
  });

  it('I-TZ: a user who never reports a drink has one chapter whatever the offsets do', () => {
    fc.assert(
      fc.property(fc.array(fc.record({ offset: fc.integer({ min: -48, max: 56 }).map((quarters) => quarters * 15), hours: fc.integer({ min: 1, max: 60 }), confirm: fc.boolean() }), { minLength: 1, maxLength: 25 }), (steps) => {
        const sim = new Sim('2027-03-06T20:00:00.000Z').onboard({ goal: 'alcohol_free', lastDrink: 'unknown' });
        let stretch = 0;
        for (const step of steps) {
          sim.travel(step.offset).advance({ hours: step.hours });
          if (step.confirm) sim.confirmOffered();
          sim.checkIn({ answer: 'af' });
          const state = sim.state();
          expect(state.chapters).toHaveLength(1);
          expect(Object.values(state.dayStatus)).not.toContain('drank');
          // The stretch only ever grows: travel neither repeats a day nor drops one.
          expect(state.thisStretchDays).toBeGreaterThanOrEqual(stretch);
          stretch = state.thisStretchDays;
        }
      }),
      { numRuns: RUNS }
    );
  });

  it('I-IDEMP: running dueEvents twice appends nothing; replaying a batch changes nothing', () => {
    fc.assert(
      fc.property(arbGeneratedLog({ ...SIZE, travel: true }), (log) => {
        const sim = foldUserLog(log.events, {
          afterEach: (current) => {
            // Everything owed came back from one call ...
            expect(current.lastFollowUpRounds).toBeLessThanOrEqual(1);
            // ... and a second call owes nothing.
            expect(journeyRules.dueEvents(current.input(), current.ids)).toEqual([]);
          },
        });
        sim.at(log.end.now).travel(log.end.tzOffsetMin, log.end.tz);
        const followUps = sim.settle();
        expect(sim.lastFollowUpRounds).toBeLessThanOrEqual(1);
        expect(journeyRules.dueEvents(sim.input(), sim.ids)).toEqual([]);
        // Pure: the rules never touch their input (a frozen log derives the same state).
        const state = sim.state();
        const frozen = Object.freeze(sim.events.map((event) => Object.freeze({ ...event })));
        expect(journeyRules.derive(sim.input({ events: frozen }))).toEqual(state);
        expect(journeyRules.dueEvents(sim.input({ events: frozen }), sim.ids)).toEqual([]);
        // Replaying the last batch (or every follow-up event ever written) changes nothing: with the same
        // ids the copies are dropped (R-LOG-3), with fresh ids a grant counts once per key, a keepsake once
        // per keepsake id, and a high-water mark is only ever raised.
        const replayable = followUps.length > 0 ? followUps : sim.events.filter((event) => ['grant', 'keepsake_added', 'keepsake_updated', 'high_water'].includes(event.type));
        const sameIds = [...sim.events, ...replayable.map((event, index) => ({ ...event, seq: sim.events.length + index + 1 }))];
        const freshIds = [...sim.events, ...replayable.map((event, index) => ({ ...event, seq: sim.events.length + index + 1, id: simId(0xeee, index + 1) }))];
        for (const replayed of [sameIds, freshIds]) {
          expect(journeyRules.derive(sim.input({ events: replayed }))).toEqual(state);
          expect(journeyRules.keepsakes(replayed)).toEqual(journeyRules.keepsakes(sim.events));
          expect(journeyRules.dueEvents(sim.input({ events: replayed }), sim.ids)).toEqual([]);
        }
        // Derivation is order-stable: ordering is always by seq.
        expect(journeyRules.derive(sim.input({ events: [...sim.events].reverse() }))).toEqual(state);
      }),
      { numRuns: RUNS }
    );
  });

  it('I-IDEMP: folding dueEvents into a generated log with the contracts\' appendDrafts leaves nothing owed', () => {
    fc.assert(
      fc.property(arbGeneratedLog(SIZE), (log) => {
        const ids = new Sim(log.end.now).ids;
        const input = (events: readonly JourneyEvent[]): DeriveInput => ({
          events, now: log.end.now, tzOffsetMin: log.end.tzOffsetMin, rolloverHour: log.end.rolloverHour, highWater: null,
          triageConfig: DRAFT_TRIAGE_CONFIG, belowPurchaseAge: false, integrityDegraded: false,
        });
        const owed = journeyRules.dueEvents(input(log.events), ids);
        for (const draft of owed) expect(EventDraftSchema.safeParse(draft).success).toBe(true);
        const folded = appendDrafts(log.events, owed, { at: log.end.now, tzOffsetMin: log.end.tzOffsetMin, rolloverHour: log.end.rolloverHour });
        expect(findLogIssue(folded)).toBeNull();
        expect(journeyRules.dueEvents(input(folded), ids)).toEqual([]);
        // What was owed never lowers what the bare log already showed.
        const before = journeyRules.derive(input(log.events));
        const after = journeyRules.derive(input(folded));
        for (const key of ['roots', 'bondXp', 'stage', 'marks', 'goalDaysTotal', 'showUpDays', 'longestStretchDays', 'allTogetherAfDays'] as const) expect(after[key]).toBeGreaterThanOrEqual(before[key]);
        expect(after.dayStatus).toEqual(before.dayStatus);
      }),
      { numRuns: RUNS }
    );
  });

  it('I-CAP: Roots keyed to one journey day <= 6; Bond granted on one journey day <= 40', () => {
    fc.assert(
      fc.property(arbGeneratedLog({ ...SIZE, travel: true }), fc.integer({ min: 0, max: 5 }), (log, strokes) => {
        const sim = foldUserLog(log.events, {
          afterEach: (current) => {
            // The pet is stroked now and then, and the user "returns" every time: both stay inside the cap.
            for (let i = 0; i < strokes; i += 1) {
              const draft = journeyRules.directBondGrant(current.input(), i === 0 ? 'bond_return' : 'bond_petting');
              if (draft !== null) current.append(draft);
            }
            const earnedToday = current.state().earned;
            expect(earnedToday.cap).toBe(ROOTS_DAILY_CAP);
            expect(earnedToday.rootsForToday).toBeLessThanOrEqual(ROOTS_DAILY_CAP);
          },
        });
        const rootsByDay = new Map<string, number>();
        const bondByDay = new Map<string, number>();
        const petting = new Map<string, number>();
        for (const event of sim.events) {
          if (event.type !== 'grant') continue;
          if (event.ledger === 'bond') {
            bondByDay.set(event.day, (bondByDay.get(event.day) ?? 0) + event.amount);
            if (event.reason === 'bond_petting') petting.set(event.day, (petting.get(event.day) ?? 0) + 1);
            continue;
          }
          const keyed = /^(\d{4}-\d{2}-\d{2}):/.exec(event.key);
          if (keyed) rootsByDay.set(keyed[1], (rootsByDay.get(keyed[1]) ?? 0) + event.amount);
        }
        for (const total of rootsByDay.values()) expect(total).toBeLessThanOrEqual(ROOTS_DAILY_CAP);
        for (const total of bondByDay.values()) expect(total).toBeLessThanOrEqual(BOND_DAILY_CAP);
        for (const count of petting.values()) expect(count).toBeLessThanOrEqual(3);
        // (That a drinking day never carries more than an alcohol-free day would have is I-HONEST, above.)
      }),
      { numRuns: RUNS }
    );
  });
});
