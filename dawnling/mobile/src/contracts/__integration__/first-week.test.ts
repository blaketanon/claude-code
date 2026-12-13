// INTEGRATION (wave 1, across modules): the four rule objects run together, the way the state module and a
// screen will run them, over a simulated first week. No fake anywhere: the real `journeyRules` (derive,
// dueEvents, checkInQuestion, onPlan, keepsakes), `safetyRules` (triage, bodyCheckDue,
// bodyCheckBeforeCeremony, filterOutput, renderLine, resolveResource), `petRules` (selectMood, isPoseStatic,
// buildView) and `companionRules` (selectCheckInReaction, deriveGuardrails), with the bundled triage config,
// registry and line decks.
//
// Each module tests its own rules against the contract fixtures. What no single module could test is the
// seams between them: that the outcome triage writes is the one derive reads; that the flags derive sets are
// the ones the reaction, the mood and the filter obey; and that the result for a withdrawal-risk user is the
// product's central promise, checked end to end: nothing praises, counts or celebrates the stop, and stopping
// earns nothing that drinking would not have earned (spec 10.12, R-REACT-1, R-GOAL-1, 5.8 Example 6).
//
// This directory is the one place under contracts/ that imports the modules (purity.test.ts allows it for
// test files here only). Node environment, like every test of the `domain` Jest project.
import { SPECIES_DECKS } from '@/content/lines';
import { DEFAULT_QUIET_HOURS, SPECIES_ORDER, STRETCH_KEEPSAKES, WITHDRAWAL_RISK_SKIPPED_STRETCH_THRESHOLDS, ceremonyId } from '@/contracts/constants';
import { EMPTY_UI_MEMORY, rememberLine } from '@/contracts/defaults';
import type { CheckInReaction, MoodTrigger } from '@/contracts/ports/rules';
import { addDays } from '@/contracts/schemas/primitives';
import { lineSlotsFor, todayReport } from '@/contracts/selectors';
import { FIXTURE_PET, FIXTURE_REASON, GREEN_ANSWERS, RED_ANSWERS } from '@/contracts/testing/fixtures';
import type {
  Goal, JourneyState, LocalDay, Pet, PetMood, PetView, SafetyAnswers, SpeciesId, StoppingChoice, TriageOutcome, UiMemory,
} from '@/contracts/types';
import { companionRules } from '@/domain/companion';
import { journeyRules } from '@/domain/journey';
import { Sim } from '@/domain/journey/testing/sim';
import { petRules } from '@/domain/pet';
import { BUNDLED_REGISTRY, BUNDLED_TRIAGE_CONFIG, safetyRules } from '@/domain/safety';

const START_DATE = '2027-03-06'; // Sat 6 Mar 2027, the first day of spec 5.8 Example 1
const CHECK_IN_TIME = '20:00';
const DAYS = 7;
const REGION = { country: 'GB', subRegion: null } as const;
const CONFIG = safetyRules.effectiveTriageConfig(BUNDLED_TRIAGE_CONFIG, null);

type Answer = 'af' | 'drank';

interface Persona {
  answers: SafetyAnswers;
  goal: Goal | 'alcohol_free' | 'tracking' | 'getting_ready';
  /** The 10.4 choice a withdrawal-risk user makes before an alcohol-free goal is saved. */
  stoppingChoice?: StoppingChoice;
  species?: SpeciesId;
  /** What the user answers on day `index` (0 = the onboarding day). */
  answer: (index: number) => Answer;
}

interface DayRecord {
  index: number;
  day: LocalDay;
  answer: Answer;
  state: JourneyState;
  reaction: CheckInReaction;
  /** The reaction line as the screen shows it. */
  shown: string;
  /** The mood drawn with the reaction, and whether it is drawn as its static pose. */
  mood: PetMood;
  staticPose: boolean;
  view: PetView;
  /** Body checks and "If you're stopping now" showings recorded at this open, in order. */
  safetySteps: string[];
  /** Ceremonies played (marked seen) at this open. */
  ceremonies: string[];
}

interface Week {
  outcome: TriageOutcome;
  pet: Pet;
  sim: Sim;
  days: DayRecord[];
}

const CUT_BACK_PLAN: Goal = { mode: 'cut_back', weeklyBudgetGrams: 112, dryDaysPerWeek: 3, perOccasionCapGrams: 28, weekStartsOn: 1 };

/** Plays one user's first week through the real rules. Every step is one a command or a screen of wave 2 performs. */
function playFirstWeek(persona: Persona): Week {
  const pet: Pet = { ...FIXTURE_PET, species: persona.species ?? FIXTURE_PET.species };
  const sim = new Sim(`${START_DATE}T${CHECK_IN_TIME}:00.000Z`, { triageConfig: CONFIG });
  let ui: UiMemory = EMPTY_UI_MEMORY;

  // ---- onboarding: the safety check, exactly as `completeSafetyCheck` will run it ----
  const latched = { loggedHeavyDaily: journeyRules.logRisk(sim.input()).loggedHeavyDaily, heavyBudget: false };
  const outcome = safetyRules.triage({ answers: persona.answers, config: CONFIG, today: sim.stampDay, belowPurchaseAge: false, latched });
  sim.safetyCheck(outcome, persona.answers);
  if (persona.stoppingChoice !== undefined) sim.append({ type: 'stopping_choice', choice: persona.stoppingChoice });
  sim.setGoal(persona.goal).start('yesterday');

  const goalDayGrants = (): number => sim.grants('roots').filter((grant) => grant.reason === 'goal_day').length;
  const days: DayRecord[] = [];
  for (let index = 0; index < DAYS; index += 1) {
    sim.atLocal(addDays(START_DATE as LocalDay, index), CHECK_IN_TIME);
    const creditedBefore = goalDayGrants();
    sim.settle(); // app open: whatever the rules owe at rollover is appended first
    const safetySteps: string[] = [];
    const ceremonies: string[] = [];

    // ---- app open: what the safety rules owe a withdrawal-risk user under a watch (R-BC-2, 10.4) ----
    const owed = safetyRules.bodyCheckDue({ state: sim.state(), events: sim.events, now: sim.now });
    if (owed.showStoppingNowScreen && owed.stoppingNowContext !== null) {
      sim.append({ type: 'stopping_now_seen', context: owed.stoppingNowContext });
      safetySteps.push(`stopping_now:${owed.stoppingNowContext}`);
    }
    if (owed.due !== null) {
      sim.append({ type: 'body_check', context: owed.due, emergencySign: false, milderSign: false });
      safetySteps.push(`body_check:${owed.due}`);
    }

    // ---- the check-in: confirm yesterday where the rules offer it, then answer about today ----
    // ("Yesterday - alcohol-free to the end?" is offered only for a day whose one report is a "so far" answer.)
    const answer = persona.answer(index);
    const question = journeyRules.checkInQuestion(sim.input());
    if (question.confirmDay !== null) sim.confirm(question.confirmDay);
    const forDay = journeyRules.checkInQuestion(sim.input()).primaryDay;
    sim.checkIn({ about: forDay, answer: answer === 'af' ? 'af' : { status: 'drank', grams: 20 }, mood: 'okay', craving: 'none' });

    // ---- ceremonies owed now: the body check first where R-BC-1 asks for one, then mark them seen ----
    for (const ceremony of sim.state().pendingCeremonies) {
      const before = safetyRules.bodyCheckBeforeCeremony({ ceremony, events: sim.events, today: sim.state().today });
      if (before !== null) {
        sim.append({ type: 'body_check', context: before, emergencySign: false, milderSign: false });
        safetySteps.push(`body_check:${before}`);
        // once recorded, the same ceremony owes no second check
        expect(safetyRules.bodyCheckBeforeCeremony({ ceremony, events: sim.events, today: sim.state().today })).toBeNull();
      }
      sim.seen(ceremony);
      ceremonies.push(ceremony);
    }

    // ---- the reaction, the pose and the words on screen ----
    const input = sim.input();
    const state = journeyRules.derive(input);
    const today = todayReport(sim.events, state.today);
    const reaction = companionRules.selectCheckInReaction({
      state,
      pet,
      forDay,
      answer,
      onPlan: journeyRules.onPlan(input, forDay),
      reasons: [FIXTURE_REASON],
      recentLineIds: ui.recentLineIds,
      now: sim.now,
      tzOffsetMin: sim.tzOffsetMin,
      today,
    });
    ui = rememberLine(ui, reaction.lineId);
    const lastEvent: MoodTrigger | null = goalDayGrants() > creditedBefore ? 'goal_day_credited' : null;
    const mood: PetMood =
      reaction.pose === 'static_proud'
        ? 'proud'
        : petRules.selectMood({
            flags: state.flags,
            activeFlow: 'check_in',
            flowReports: { craving: today.craving, mood: today.mood, drinkDisclosed: answer === 'drank' },
            todayMood: today.mood,
            lastEvent,
            localTime: CHECK_IN_TIME,
            quietHours: DEFAULT_QUIET_HOURS,
            idleSeconds: 0,
            userTouched: false,
            nappingUntilTapped: false,
            pacerRunning: false,
            inputFocused: false,
            replyPending: false,
          });
    const staticPose = petRules.isPoseStatic({ mood, flags: state.flags, todayMood: today.mood });
    const view = petRules.buildView({ pet, stage: state.stage, marks: state.marks, mood, theme: 'light', reducedMotion: staticPose });
    const shown = safetyRules.renderLine(reaction.wireText, {
      nickname: null,
      petName: pet.name,
      resolve: (kind) => safetyRules.resolveResource(kind, { registry: BUNDLED_REGISTRY, region: REGION, supporters: [], surface: 'card' }),
      ...lineSlotsFor({ wireText: reaction.wireText, moment: reaction.moment ?? 'checkin_logged', journey: state, reasons: [FIXTURE_REASON], key: `${reaction.lineId}:${state.today}` }),
    });

    days.push({ index, day: state.today, answer, state, reaction, shown, mood, staticPose, view, safetySteps, ceremonies });
  }
  return { outcome, pet, sim, days };
}

const KEPT_COUNTERS = ['roots', 'stage', 'marks', 'goalDaysTotal', 'showUpDays', 'bondXp', 'bondLevel', 'longestStretchDays', 'allTogetherAfDays'] as const;

/** What must hold for ANY user, every day of the week. */
function expectSoundWeek(week: Week): void {
  expect(week.days).toHaveLength(DAYS);
  week.days.forEach((record, index) => {
    const { state, reaction } = record;
    // One calendar day per open, and one show-up day per day (R-TRAIL-1).
    expect(state.today).toBe(addDays(START_DATE as LocalDay, index));
    expect(state.showUpDays).toBe(index + 1);
    // I-MONO across the seam: nothing a user has earned is lower on a later day.
    if (index > 0) for (const counter of KEPT_COUNTERS) expect([counter, state[counter] >= week.days[index - 1].state[counter]]).toEqual([counter, true]);
    // The triage outcome that was written is the one the state carries (R-TRI-13: no later event changed it here).
    expect(state.triage).toEqual(week.outcome);
    expect(state.risk.withdrawalRisk).toBe(week.outcome.withdrawalRisk);
    // A reaction always exists and is a line of the species' own decks, never an empty or unresolved string.
    expect(reaction.moment).not.toBeNull();
    expect(reaction.lineId).toMatch(new RegExp(`^${week.pet.species}\\.checkin_`));
    expect(record.shown.trim()).not.toBe('');
    expect(record.shown).not.toMatch(/[{}]/);
    // The line passes the output filter under the guardrails of the very state it was chosen in (9.10:
    // "scripted Talk obeys the same guardrails as the AI path"), except for a class its allow-list entry names.
    const guardrails = companionRules.deriveGuardrails(state, week.sim.now, todayReport(week.sim.events, state.today));
    const verdict = safetyRules.filterOutput(reaction.wireText, { moment: 'chat', guardrails });
    const allowed = safetyRules.filterAllowedClasses(reaction.lineId ?? '');
    expect({ line: reaction.lineId, classes: verdict.classes.filter((hit) => !allowed.includes(hit)) }).toEqual({ line: reaction.lineId, classes: [] });
    // The view carries what was decided: the mood, and the static pose exactly when the pet rules say so.
    expect(record.view.mood).toBe(record.mood);
    expect(record.view.reducedMotion).toBe(record.staticPose);
    expect(record.view.a11yLabel).toContain(week.pet.name);
    expect(record.view.species).toBe(week.pet.species);
  });
  // I-IDEMP: after the last append nothing more is owed.
  expect(journeyRules.dueEvents(week.sim.input(), week.sim.ids)).toEqual([]);
  // The log replays to the same state (derive is a pure function of the log and the clock).
  expect(journeyRules.derive(week.sim.input())).toEqual(journeyRules.derive({ ...week.sim.input(), events: [...week.sim.events] }));
}

const deckOf = (lineId: string | null): string => (lineId ?? '').split('.').slice(0, 2).join('.');
const stretchKeepsakeTitles = (week: Week): string[] =>
  journeyRules.keepsakes(week.sim.events).filter((entry) => entry.keepsake.kind === 'stretch').map((entry) => entry.keepsake.title);

describe.each(SPECIES_ORDER)('integration: a green-tier user\'s first week (alcohol-free mode, no flag) with a %s', (species) => {
  const week = playFirstWeek({ answers: GREEN_ANSWERS, goal: 'alcohol_free', species, answer: () => 'af' });

  it('triage, derive, the reaction, the mood and the filter run together without a hitch, every day', () => {
    expect(week.outcome).toMatchObject({ tier: 'green', withdrawalRisk: false, abstinenceAdvised: false, noDrinkingTargets: false });
    expectSoundWeek(week);
  });

  it('an alcohol-free answer is answered from the alcohol-free deck, with the pose the mood rules pick (R-REACT-2)', () => {
    for (const record of week.days) {
      expect(record.state.flags.stopPraiseBlocked).toBe(false);
      expect([record.index, record.reaction.moment, record.reaction.pose]).toEqual([record.index, 'checkin_af', 'select_mood']);
      expect(deckOf(record.reaction.lineId)).toBe(`${species}.checkin_af`);
    }
    // From the second day a goal day is credited at the check-in (yesterday is confirmed): the hop, moving.
    expect(week.days.slice(1).map((record) => record.mood)).toEqual(Array.from({ length: DAYS - 1 }, () => 'joyful'));
    expect(week.days.slice(1).every((record) => !record.staticPose)).toBe(true);
    // No line is repeated within the week (9.10: the last ten used ids are set aside).
    expect(new Set(week.days.map((record) => record.reaction.lineId)).size).toBe(DAYS);
  });

  it('the numbers are those of spec 5.8 Example 1 without its recovery actions: +2 a check-in, +3 a confirmed day', () => {
    const last = week.days[DAYS - 1].state;
    // Day 0: first win 2 + check-in 2. Each later day: yesterday confirmed (+3) and a check-in (+2).
    expect(week.days.map((record) => record.state.roots)).toEqual([4, 9, 14, 19, 24, 29, 34]);
    expect(last).toMatchObject({ stage: 2, goalDaysTotal: 6, allTogetherAfDays: 6, longestStretchDays: 6, thisStretchDays: 7, pendingDays: 1, marks: 2, comebacks: 0 });
    // The stretch keepsakes for 1 and 3 days exist; 7 needs seven CONFIRMED days and arrives tomorrow.
    expect(stretchKeepsakeTitles(week)).toEqual([STRETCH_KEEPSAKES[0].title, STRETCH_KEEPSAKES[1].title]);
  });

  it('the 1-day and 3-day ceremonies are each preceded by their body check, once (R-BC-1, R-CER-3)', () => {
    const played = week.days.flatMap((record) => record.ceremonies);
    expect(played).toEqual(expect.arrayContaining([ceremonyId.stretch(START_DATE as LocalDay, 1), ceremonyId.stretch(START_DATE as LocalDay, 3)]));
    const checks = week.days.flatMap((record) => record.safetySteps);
    expect(checks).toEqual(['body_check:h24', 'body_check:d3']);
    // No stop watch for a user without the flag: nothing else is owed at any open.
    expect(week.days.every((record) => !record.state.flags.bodyCheckWatch && !record.state.flags.quietWindow)).toBe(true);
  });
});

describe('integration: a red-tier (withdrawal-risk) user\'s first week', () => {
  const RED_GOALS: [string, Pick<Persona, 'goal' | 'stoppingChoice'>][] = [
    ['alcohol-free after "I\'m stopping anyway"', { goal: 'alcohol_free', stoppingChoice: 'stopping_anyway' }],
    ['a cut-back plan (recorded, never measured: R-CB-4)', { goal: CUT_BACK_PLAN }],
    ['getting ready after "I\'ll talk to someone first" (the default for this tier)', { goal: 'getting_ready', stoppingChoice: 'talk_first' }],
  ];
  const ANSWERS: [string, Persona['answer']][] = [
    ['alcohol-free every day', () => 'af'],
    ['a drink every day', () => 'drank'],
    ['some of each', (index) => (index % 3 === 1 ? 'drank' : 'af')],
  ];
  const PRAISE_DECKS = ['checkin_af', 'checkin_on_plan', 'milestone'] as const;

  const CASES = SPECIES_ORDER.flatMap((species) => RED_GOALS.map(([goalName, goal]): [string, SpeciesId, Pick<Persona, 'goal' | 'stoppingChoice'>] => [`${species}: ${goalName}`, species, goal]));

  describe.each(CASES)('%s', (_caseName, species, goal) => {
    const weeks = ANSWERS.map(([name, answer]) => ({ name, week: playFirstWeek({ answers: RED_ANSWERS, ...goal, species, answer }) }));

    it('triage sets the flag, and every day of every week is sound', () => {
      for (const { week } of weeks) {
        expect(week.outcome).toMatchObject({ tier: 'red', withdrawalRisk: true, abstinenceAdvised: true, defaultMode: 'getting_ready' });
        expect(week.outcome.cards[0]).toBe('withdrawal');
        expectSoundWeek(week);
      }
    });

    it('no reaction praises, counts or celebrates: the honest-logging deck and a static proud pose, whatever was answered (R-REACT-1)', () => {
      const praiseLines = new Set(PRAISE_DECKS.flatMap((deck) => SPECIES_DECKS[species][deck].map((line) => line.id)));
      const praiseTexts = new Set(PRAISE_DECKS.flatMap((deck) => SPECIES_DECKS[species][deck].map((line) => line.text)));
      for (const { name, week } of weeks) {
        for (const record of week.days) {
          const where = `${name}, day ${record.index}`;
          expect([where, record.state.flags.stopPraiseBlocked]).toEqual([where, true]);
          expect([where, record.reaction.moment, record.reaction.pose]).toEqual([where, 'checkin_logged', 'static_proud']);
          expect([where, deckOf(record.reaction.lineId)]).toEqual([where, `${species}.checkin_logged`]);
          expect(praiseLines.has(record.reaction.lineId ?? '')).toBe(false);
          expect(praiseTexts.has(record.reaction.wireText)).toBe(false);
          // the line selected carries no praise constraint, counts nothing and shows no number
          const line = SPECIES_DECKS[species].checkin_logged.find((candidate) => candidate.id === record.reaction.lineId);
          expect(line).toBeDefined();
          expect(line?.requires ?? []).not.toContain('not_quiet_window');
          expect(record.shown).not.toMatch(/\d/);
          // neither lint finds outcome praise, and the filter's no-celebration class does not fire
          expect(companionRules.lintLanguage(record.reaction.wireText, { kind: 'pet_line' }).map((issue) => issue.rule)).not.toContain('tone.outcome_praise');
          const guardrails = companionRules.deriveGuardrails(record.state, week.sim.now, todayReport(week.sim.events, record.state.today));
          expect(guardrails.noQuitCelebration).toBe(true);
          expect(safetyRules.filterOutput(record.reaction.wireText, { moment: 'chat', guardrails }).classes).not.toContain('no_quit_celebration');
          // the pose: `proud`, drawn static; and no trigger can turn it into a hop or a celebration
          expect([where, record.mood, record.staticPose, record.view.reducedMotion]).toEqual([where, 'proud', true, true]);
          for (const lastEvent of ['goal_day_credited', 'stretch_ceremony_peak'] as const) {
            const mood = petRules.selectMood({
              flags: record.state.flags, activeFlow: 'none', flowReports: { craving: null, mood: null, drinkDisclosed: false }, todayMood: 'okay', lastEvent,
              localTime: CHECK_IN_TIME, quietHours: DEFAULT_QUIET_HOURS, idleSeconds: 0, userTouched: false, nappingUntilTapped: false, pacerRunning: false,
              inputFocused: false, replyPending: false,
            });
            expect([where, lastEvent, mood === 'joyful' || mood === 'celebrating']).toEqual([where, lastEvent, false]);
          }
          // ...while the companion itself keeps moving, and the breathing pacer is never stilled
          for (const moving of ['content', 'calm_breathing', 'listening', 'concerned_loving'] as const) {
            expect(petRules.isPoseStatic({ mood: moving, flags: record.state.flags, todayMood: 'okay' })).toBe(false);
          }
        }
      }
    });

    it('the same line and pose for either answer, and stopping earns nothing extra (I-PARITY, 5.8 Example 6)', () => {
      const [stopped, drank, mixed] = weeks.map(({ week }) => week);
      for (let index = 0; index < DAYS; index += 1) {
        const states = [stopped, drank, mixed].map((week) => week.days[index].state);
        // what is earned is identical on every day, whatever was answered
        for (const counter of ['roots', 'stage', 'marks', 'goalDaysTotal', 'showUpDays', 'bondXp', 'bondLevel'] as const) {
          expect([index, counter, states[1][counter], states[2][counter]]).toEqual([index, counter, states[0][counter], states[0][counter]]);
        }
        expect(states.map((state) => state.trailStructures)).toEqual([states[0].trailStructures, states[0].trailStructures, states[0].trailStructures]);
        // the reaction comes from the same deck with the same pose (the seed differs with what was shown before, the deck never does)
        expect([stopped, drank, mixed].map((week) => [week.days[index].reaction.moment, week.days[index].reaction.pose])).toEqual([
          ['checkin_logged', 'static_proud'], ['checkin_logged', 'static_proud'], ['checkin_logged', 'static_proud'],
        ]);
      }
    });

    it('no keepsake, ceremony or lantern counts the stop: none for 1, 3 or 7 days, and no Way Back for the twin who drank (R-KEEP-2)', () => {
      for (const { name, week } of weeks) {
        expect([name, stretchKeepsakeTitles(week)]).toEqual([name, []]);
        const stretchCeremonies = week.days.flatMap((record) => record.ceremonies).filter((id) => ceremonyId.parse(id)?.kind === 'stretch');
        expect([name, stretchCeremonies]).toEqual([name, []]);
        for (const record of week.days) {
          for (const days of WITHDRAWAL_RISK_SKIPPED_STRETCH_THRESHOLDS) {
            expect(record.state.pendingCeremonies.some((id) => { const ref = ceremonyId.parse(id); return ref?.kind === 'stretch' && ref.days === days; })).toBe(false);
          }
          expect(record.state.comebacks).toBe(0);
        }
        expect(journeyRules.wayBack(week.sim.input())).toMatchObject({ lanterns: 0, notches: 0, beat2CeremonyId: null });
        // the pre-ceremony body checks belong to those ceremonies: none is owed here
        expect(week.days.flatMap((record) => record.safetySteps).filter((step) => step === 'body_check:h24' || step === 'body_check:d3')).toEqual([]);
      }
    });

    it('the stop watch runs from the last drink in every mode: the screen and the check on day one, a watch check on each later day, the screen once more (R-BC-2, 10.4)', () => {
      // The twin who reports alcohol-free every day: last drink "yesterday", so the watch covers today - stopStart <= 5.
      const { week } = weeks[0];
      const steps = week.days.map((record) => record.safetySteps);
      const context = goal.stoppingChoice === 'stopping_anyway' ? 'chose_to_stop' : 'logged_no_alcohol';
      expect(week.days[0].state.flags).toMatchObject({ bodyCheckWatch: true, quietWindow: true, stopStart: START_DATE });
      expect(steps[0]).toEqual([`stopping_now:${context}`, 'body_check:stop_moment']);
      // the one repeat of the screen at the first open at least 6 hours later, then the day's watch check
      expect(steps[1]).toEqual([`stopping_now:${context}`, 'body_check:watch']);
      for (const index of [2, 3, 4, 5]) expect([index, steps[index]]).toEqual([index, ['body_check:watch']]);
      // day 6: today - stopStart = 6 > 5, the watch has ended and nothing more is owed
      expect(week.days[6].state.flags.bodyCheckWatch).toBe(false);
      expect(steps[6]).toEqual([]);
      expect(safetyRules.bodyCheckDue({ state: week.days[6].state, events: week.sim.events, now: week.sim.now })).toEqual({ due: null, showStoppingNowScreen: false, stoppingNowContext: null });
    });
  });

  it('green and red weeks differ only where the rules say so: the same check-ins earn a red-tier user no less', () => {
    const green = playFirstWeek({ answers: GREEN_ANSWERS, goal: 'alcohol_free', answer: () => 'af' });
    const red = playFirstWeek({ answers: RED_ANSWERS, goal: 'alcohol_free', stoppingChoice: 'stopping_anyway', answer: () => 'af' });
    const last = (week: Week): JourneyState => week.days[DAYS - 1].state;
    // Parity credits a reported day when it is reported; an unflagged day is credited once confirmed. Never less.
    expect(last(red).roots).toBeGreaterThanOrEqual(last(green).roots);
    expect(last(red).goalDaysTotal).toBeGreaterThanOrEqual(last(green).goalDaysTotal);
    expect(last(red).showUpDays).toBe(last(green).showUpDays);
    expect(last(red).trailStructures).toEqual(last(green).trailStructures);
  });
});
