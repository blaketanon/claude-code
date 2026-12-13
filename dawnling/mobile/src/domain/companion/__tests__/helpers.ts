// Shared test helpers for the companion engine: deterministic deps, generated journey states, deck lookups.
import * as fc from 'fast-check';

import { allDecks } from '@/content/lines';
import { createFakeClock, createFakeLocale } from '@/contracts/ports/fakes/clock';
import type { FakeClock, FakeLocale } from '@/contracts/ports/fakes/clock';
import type { ScriptedCompanionDeps, TodayReport } from '@/contracts/ports/rules';
import { arbCraving, arbGoal, arbIsoInstant, arbMood, arbStage } from '@/contracts/testing/arbitraries';
import { DAY0, FIXTURE_PET, FIXTURE_REASON, GREEN_NEW_USER } from '@/contracts/testing/fixtures';
import type { CompanionInput, DeckLine, GoalMode, JourneyState, Pet, PlainLine, SafetyFlags, SpeciesId } from '@/contracts/types';

import { SPEC_PLAIN_LINES } from './plainLines.fixture';

export interface TestDeps extends ScriptedCompanionDeps {
  clock: FakeClock;
  timeZone: FakeLocale;
  /** What `today()` answers; change it to move the mood. */
  report: TodayReport;
}

/** Deps with a clock that only moves when the test moves it (Sat 6 Mar 2027, 20:00 in London: evening). */
export function testDeps(options: { plainLines?: readonly PlainLine[]; at?: string; report?: TodayReport } = {}): TestDeps {
  const deps: TestDeps = {
    plainLines: options.plainLines ?? SPEC_PLAIN_LINES,
    clock: createFakeClock(options.at),
    timeZone: createFakeLocale(),
    report: options.report ?? { mood: null, craving: null },
    today: () => deps.report,
  };
  return deps;
}

export function petOf(species: SpeciesId, seed = FIXTURE_PET.seed): Pet {
  return { ...FIXTURE_PET, species, seed };
}

export function inputFor(moment: CompanionInput['moment'], changes: Partial<CompanionInput> = {}): CompanionInput {
  return { moment, text: '', journey: GREEN_NEW_USER, pet: FIXTURE_PET, reasons: [FIXTURE_REASON], recentLineIds: [], ...changes };
}

// ---------------------------------------------------------------------------------------------------
// Deck lookups
// ---------------------------------------------------------------------------------------------------

const DECK_OF_LINE = new Map<string, { deck: string; line: DeckLine }>();
for (const deck of allDecks()) for (const line of deck.lines) DECK_OF_LINE.set(line.id, { deck: deck.name, line });

/** The deck name of a bundled line id ('checkin_af', 'talk_win', ...), or null for a plain-voice or unknown id. */
export function deckOf(lineId: string | null): string | null {
  return lineId === null ? null : (DECK_OF_LINE.get(lineId)?.deck ?? null);
}
export function lineOf(lineId: string | null): DeckLine | null {
  return lineId === null ? null : (DECK_OF_LINE.get(lineId)?.line ?? null);
}
/** The decks whose lines praise an alcohol-free day, an on-plan day, a stretch or a win (R-REACT-1, 9.10). */
export const PRAISE_DECKS: readonly string[] = ['checkin_af', 'checkin_on_plan', 'milestone', 'talk_win'];

// ---------------------------------------------------------------------------------------------------
// Generated journey states. Not derived from a log: every field combination a rule could be handed,
// including ones domain-journey would never produce, because the rules here must hold for all of them.
// ---------------------------------------------------------------------------------------------------

// Each flag is off most of the time, so that about half of the generated states have no quiet flag at all
// and every single flag is also seen on its own; a test that needs a flag sets it through `StateOptions`.
const arbUntil = fc.oneof({ weight: 6, arbitrary: fc.constant(null) }, { weight: 1, arbitrary: arbIsoInstant });
const arbRarely = fc.oneof({ weight: 6, arbitrary: fc.constant(false) }, { weight: 1, arbitrary: fc.constant(true) });

export const arbFlags: fc.Arbitrary<SafetyFlags> = fc.record({
  softLandingUntil: arbUntil,
  gentleDayUntil: arbUntil,
  intoxicatedUntil: arbUntil,
  crisisActiveUntil: arbUntil,
  crisisFollowUpDue: arbRarely,
  stopStart: fc.constantFrom(null, DAY0),
  bodyCheckWatch: arbRarely,
  quietWindow: arbRarely,
  stopPraiseBlocked: arbRarely,
  paused: arbRarely,
  pausedUntil: arbUntil,
  minorSignal: arbRarely,
  clockSuspect: arbRarely,
  integrityDegraded: arbRarely,
});

const arbRisk = fc
  .record({ withdrawalRisk: arbRarely, abstinenceAdvised: arbRarely, noDrinkingTargets: arbRarely })
  // R-TRI: withdrawal risk implies that abstinence is advised
  .map((risk) => ({ ...risk, abstinenceAdvised: risk.abstinenceAdvised || risk.withdrawalRisk }));

export interface StateOptions {
  modes?: readonly GoalMode[];
  flags?: Partial<SafetyFlags>;
  withdrawalRisk?: boolean;
}

export function arbJourneyState(options: StateOptions = {}): fc.Arbitrary<JourneyState> {
  return fc
    .record({
      goal: arbGoal(DAY0, options.modes),
      risk: arbRisk,
      flags: arbFlags,
      stage: arbStage,
      clinicianContact: fc.constantFrom<JourneyState['clinicianContact']>('not_yet', 'planned', 'done'),
      completedStretchDays: fc.integer({ min: 0, max: 400 }),
      onPlanRun: fc.integer({ min: 0, max: 400 }),
      showUpDays: fc.integer({ min: 0, max: 400 }),
    })
    .map((parts) => ({
      ...GREEN_NEW_USER,
      ...parts,
      thisStretchDays: parts.completedStretchDays,
      risk: options.withdrawalRisk === undefined ? parts.risk : { ...parts.risk, withdrawalRisk: options.withdrawalRisk, abstinenceAdvised: parts.risk.abstinenceAdvised || options.withdrawalRisk },
      flags: { ...parts.flags, ...options.flags },
    }));
}

export const arbTodayReport: fc.Arbitrary<TodayReport> = fc.record({
  mood: fc.option(arbMood, { nil: null }),
  craving: fc.option(arbCraving, { nil: null }),
});
export const arbSpecies: fc.Arbitrary<SpeciesId> = fc.constantFrom('cairnlet', 'lullmere', 'duskloaf');
export const arbSeed: fc.Arbitrary<number> = fc.integer({ min: 0, max: 0xffffffff });
/** Ids a caller could hold as "recently shown": any bundled line ids, in any order. */
export const arbRecentLineIds: fc.Arbitrary<string[]> = fc.array(fc.constantFrom(...DECK_OF_LINE.keys()), { maxLength: 30 });
