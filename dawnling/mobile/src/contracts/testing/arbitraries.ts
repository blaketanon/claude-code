// fast-check arbitraries shared by every property test (spec 8: "Property tests use fast-check with the
// shared arbitraries in mobile/src/contracts/testing/arbitraries.ts").
//
// The centrepiece is `arbGeneratedLog`: random but VALID user-action logs. A plan (days, gaps, travel,
// actions) is generated first and then played through a small model, so every log satisfies what the store
// guarantees and what R-STR-9 requires of a user:
//   - `seq` starts at 1 and is gap-free; ids are unique; `at` strictly increases;
//   - `day` is journeyDay(at, tzOffsetMin, rolloverHour) by R-T1; no report is about a future day;
//   - an 'af' report about the day it is written on (or a day held ahead of it, R-T4) is `provisional`, a
//     'drank' report never is (R-DAY-7);
//   - `stretch_confirmed` covers only days of the current chapter that are presumed, "so far" or unknown
//     because of a pause at that moment (R-STR-9);
//   - `pause_set` / `pause_ended` alternate; a break's `endsOn` follows from its start and length.
// The logs contain what a USER does. They contain no `grant`, `keepsake_*`, `high_water` or `ceremony_seen`
// event. A test that needs those AT THE END of a log folds `journeyRules.dueEvents` over it with
// `appendDrafts` (which stamps the drafts just after the last event). A test that needs the follow-ups
// INTERLEAVED after each user action, as the store writes them, plays the log through domain-journey's
// simulator instead (`Sim` / `foldUserLog` in mobile/src/domain/journey/testing/sim.ts).
import * as fc from 'fast-check';

import { ABSTINENCE_MODES, BREAK_LENGTHS, DEFAULT_ROLLOVER_HOUR, FIRST_SEQ, SAFETY_CHECK_REASK_DAYS } from '../constants';
import { addDays, asId, dayFromIndex, dayIndex, instantMs, isoInstant } from '../schemas/primitives';
import type {
  ClinicianContact, Craving, EventDraft, EventOf, Goal, GoalMode, HighWater, Id, IsoInstant, JourneyEvent, LastDrink, LocalDay,
  MoodReport, RecoveryAction, SafetyAnswers, SosTool, Stage, StoppingChoice, Tri, TriageOutcome, TriageReason, TriggerTag,
} from '../types';
import { journeyDayForTests } from './time';

// ---------------------------------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------------------------------

const FIRST_DAY_INDEX = dayIndex('2026-01-01' as LocalDay);
const LAST_DAY_INDEX = dayIndex('2030-12-31' as LocalDay);

/** A journey day between 2026 and 2030. */
export const arbLocalDay: fc.Arbitrary<LocalDay> = fc.integer({ min: FIRST_DAY_INDEX, max: LAST_DAY_INDEX }).map(dayFromIndex);
/** Two days in order, at most `maxSpan` days apart. */
export const arbLocalDayRange = (maxSpan = 60): fc.Arbitrary<{ from: LocalDay; through: LocalDay }> =>
  fc.tuple(arbLocalDay, fc.integer({ min: 0, max: maxSpan })).map(([from, span]) => ({ from, through: addDays(from, span) }));
/** A UTC instant between 2026 and 2030, to the minute. */
export const arbIsoInstant: fc.Arbitrary<IsoInstant> = fc
  .integer({ min: FIRST_DAY_INDEX * 1440, max: LAST_DAY_INDEX * 1440 })
  .map((minutes) => isoInstant(minutes * 60_000));
/** A real-world UTC offset in minutes: -12:00 to +14:00 in quarter hours. */
export const arbTzOffsetMin: fc.Arbitrary<number> = fc.integer({ min: -48, max: 56 }).map((quarters) => quarters * 15);
/** The n-th deterministic uuid v4. */
export const idFor = (n: number): Id => asId(`00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`);
export const arbId: fc.Arbitrary<Id> = fc.integer({ min: 1, max: 0xffffff }).map(idFor);

export const arbMood: fc.Arbitrary<MoodReport> = fc.constantFrom('stormy', 'cloudy', 'okay', 'bright', 'glowing');
export const arbCraving: fc.Arbitrary<Craving> = fc.constantFrom('none', 'some', 'strong');
export const arbGoalMode: fc.Arbitrary<GoalMode> = fc.constantFrom('getting_ready', 'alcohol_free', 'break', 'cut_back', 'tracking');
export const arbStage: fc.Arbitrary<Stage> = fc.constantFrom(1, 2, 3, 4, 5);
const arbTri: fc.Arbitrary<Tri> = fc.constantFrom('yes', 'no', 'prefer_not_to_say');
const arbTrigger: fc.Arbitrary<TriggerTag> = fc.constantFrom('stress', 'social', 'celebration', 'boredom', 'time_of_day', 'out_of_nowhere', 'other');
const arbSosTool: fc.Arbitrary<SosTool> = fc.constantFrom('ride_wave', 'delay', 'reasons', 'reach_person', 'play_forward', 'halt', 'leave_situation');
const arbRecoveryAction: fc.Arbitrary<Exclude<RecoveryAction, 'sos_tool' | 'reflection'>> = fc.constantFrom(
  'coping_exercise', 'journal', 'reason_edit', 'reached_out', 'plan', 'lapse_debrief', 'safety_plan', 'self_care'
);
/** Grams of one drinking day: mostly ordinary amounts, sometimes heavy (>= 80 g), sometimes not given. */
const arbGramsOrNull: fc.Arbitrary<number | null> = fc.oneof(
  { weight: 3, arbitrary: fc.constant(null) },
  { weight: 5, arbitrary: fc.integer({ min: 1, max: 79 }) },
  { weight: 2, arbitrary: fc.integer({ min: 80, max: 300 }) }
);

/** A goal that could be set on `today`. */
export function arbGoal(today: LocalDay, modes?: readonly GoalMode[]): fc.Arbitrary<Goal> {
  const all: Record<GoalMode, fc.Arbitrary<Goal>> = {
    getting_ready: fc.constant({ mode: 'getting_ready' }),
    alcohol_free: fc.constant({ mode: 'alcohol_free' }),
    tracking: fc.constant({ mode: 'tracking' }),
    break: fc.constantFrom(...BREAK_LENGTHS).map((lengthDays) => ({ mode: 'break', lengthDays, startDay: today, endsOn: addDays(today, lengthDays - 1) })),
    cut_back: fc
      .record({
        weeklyBudgetGrams: fc.integer({ min: 0, max: 600 }),
        dryDaysPerWeek: fc.integer({ min: 0, max: 7 }),
        perOccasionCapGrams: fc.option(fc.integer({ min: 8, max: 120 }), { nil: null }),
        weekStartsOn: fc.constantFrom<0 | 1>(0, 1),
      })
      .map((plan) => ({ mode: 'cut_back', ...plan })),
  };
  return fc.oneof(...(modes ?? (Object.keys(all) as GoalMode[])).map((mode) => all[mode]));
}

/**
 * Any pair of S1 and S2 the stored shape can hold, INCLUDING the one a screen must never produce:
 * `typicalDayGrams: 'not_asked'` beside an S1 other than "None" (and a number beside "None"). The schema
 * accepts it on purpose (refusing it at write time would leave a user unable to save a safety check), so
 * triage must read it carefully: a property test of triage uses this arbitrary, not `arbSafetyAnswers`.
 */
export const arbSafetyAnswersAnyPair: fc.Arbitrary<SafetyAnswers> = fc.record({
  daysPerWeek: fc.constantFrom<SafetyAnswers['daysPerWeek']>('0', '1_2', '3_4', '5_7', 'prefer_not_to_say'),
  typicalDayGrams: fc.oneof(fc.integer({ min: 8, max: 250 }), fc.constant<'undisclosed'>('undisclosed'), fc.constant<'not_asked'>('not_asked')),
  morningDrink: arbTri,
  symptomsWithout: fc.constantFrom<SafetyAnswers['symptomsWithout']>('yes', 'no', 'not_sure', 'never_gone_without', 'prefer_not_to_say'),
  pastSevereWithdrawal: arbTri,
  sedativeOrOpioidUse: arbTri,
  seizureCondition: arbTri,
  pregnantOrTrying: arbTri,
  liverDisease: arbTri,
  interactingMedicine: arbTri,
});

/** Structurally valid safety-check answers: S2 is 'not_asked' exactly when S1 is '0' (10.2). What a screen produces. */
export const arbSafetyAnswers: fc.Arbitrary<SafetyAnswers> = fc
  .record({
    daysPerWeek: fc.constantFrom<SafetyAnswers['daysPerWeek']>('0', '1_2', '3_4', '5_7', 'prefer_not_to_say'),
    grams: fc.oneof(fc.integer({ min: 8, max: 250 }), fc.constant<'undisclosed'>('undisclosed')),
    morningDrink: arbTri,
    symptomsWithout: fc.constantFrom<SafetyAnswers['symptomsWithout']>('yes', 'no', 'not_sure', 'never_gone_without', 'prefer_not_to_say'),
    pastSevereWithdrawal: arbTri,
    sedativeOrOpioidUse: arbTri,
    seizureCondition: arbTri,
    pregnantOrTrying: arbTri,
    liverDisease: arbTri,
    interactingMedicine: arbTri,
  })
  .map(({ grams, ...rest }) => ({ ...rest, typicalDayGrams: rest.daysPerWeek === '0' ? 'not_asked' : grams }));

const ALL_MODES: GoalMode[] = ['getting_ready', 'alcohol_free', 'break', 'cut_back', 'tracking'];
export type RiskProfile = 'green' | 'amber' | 'abstinence_advised' | 'no_targets' | 'withdrawal';

/**
 * A triage outcome whose fields agree with each other (R-TRI-2..6): withdrawalRisk implies
 * abstinenceAdvised, red means abstinenceAdvised, cut_back is missing exactly when noDrinkingTargets, and
 * the default mode follows R-TRI-6. It is NOT computed from answers: it stands in for domain-safety's
 * `triage` wherever a test only needs a well-formed outcome.
 */
export function triageOutcomeFor(profile: RiskProfile, today: LocalDay, pregnant = false): TriageOutcome {
  const withdrawalRisk = profile === 'withdrawal';
  const noDrinkingTargets = profile === 'no_targets' || (withdrawalRisk && pregnant);
  const abstinenceAdvised = withdrawalRisk || profile === 'abstinence_advised' || profile === 'no_targets';
  const urgentSameDay = withdrawalRisk && noDrinkingTargets;
  const reasons: TriageReason[] = withdrawalRisk
    ? urgentSameDay ? ['heavy_daily', 'pregnancy'] : ['heavy_daily']
    : profile === 'no_targets' ? ['pregnancy'] : profile === 'abstinence_advised' ? ['liver'] : profile === 'amber' ? ['daily_drinking'] : [];
  const cards: TriageOutcome['cards'] = urgentSameDay
    ? ['urgent_same_day']
    : withdrawalRisk
      ? ['withdrawal']
      : profile === 'no_targets'
        ? ['pregnancy']
        : profile === 'abstinence_advised'
          ? ['abstinence_only']
          : [profile === 'amber' ? 'amber' : 'green'];
  return {
    tier: abstinenceAdvised ? 'red' : profile === 'amber' ? 'amber' : 'green',
    reasons,
    withdrawalRisk,
    abstinenceAdvised,
    noDrinkingTargets,
    urgentSameDay,
    allowedModes: noDrinkingTargets ? ALL_MODES.filter((mode) => mode !== 'cut_back') : ALL_MODES,
    defaultMode: withdrawalRisk ? 'getting_ready' : abstinenceAdvised ? 'alcohol_free' : null,
    cards,
    configVersion: 'draft-1',
    nextReaskOn: addDays(today, SAFETY_CHECK_REASK_DAYS),
  };
}
const RISK_PROFILES: readonly RiskProfile[] = ['green', 'amber', 'abstinence_advised', 'no_targets', 'withdrawal'];
export function arbTriageOutcome(today: LocalDay, profile?: RiskProfile): fc.Arbitrary<TriageOutcome> {
  return fc
    .record({ profile: profile ? fc.constant(profile) : fc.constantFrom(...RISK_PROFILES), pregnant: fc.boolean() })
    .map((choice) => triageOutcomeFor(choice.profile, today, choice.pregnant));
}

/** High-water marks whose parts are each within range (not derived from any log). */
export const arbHighWater: fc.Arbitrary<HighWater> = fc.record({
  longestStretchDays: fc.integer({ min: 0, max: 2000 }),
  allTogetherAfDays: fc.integer({ min: 0, max: 4000 }),
  longestOnPlanRun: fc.integer({ min: 0, max: 2000 }),
  goalDaysTotal: fc.integer({ min: 0, max: 4000 }),
  showUpDays: fc.integer({ min: 0, max: 4000 }),
  roots: fc.integer({ min: 0, max: 30000 }),
  bondXp: fc.integer({ min: 0, max: 100000 }),
  stage: arbStage,
  marks: fc.integer({ min: 0, max: 9 }),
});

// ---------------------------------------------------------------------------------------------------
// The plan: what a user does, day by day
// ---------------------------------------------------------------------------------------------------

type DayAnswerPlan = { status: 'af' } | { status: 'drank'; grams: number | null; planned: boolean; drinkingNow: boolean } | null;

export type PlannedAction =
  | { kind: 'check_in'; about: 'today' | 'yesterday'; answer: DayAnswerPlan; mood: MoodReport | null; craving: Craving | null }
  | { kind: 'confirm_yesterday' }
  | { kind: 'confirm_all' }
  | { kind: 'report'; daysAgo: number; answer: Exclude<DayAnswerPlan, null>; source: 'catch_up' | 'correction' }
  | { kind: 'recovery_action'; action: Exclude<RecoveryAction, 'sos_tool' | 'reflection'> }
  | { kind: 'sos'; before: number; after: number | null; tools: SosTool[]; trigger: TriggerTag | null }
  | { kind: 'lapse_flow'; step: EventOf<'lapse_flow'>['step'] }
  | { kind: 'set_goal'; goalSeed: number }
  | { kind: 'safety_check'; answers: SafetyAnswers; profile: RiskProfile }
  | { kind: 'stopping_choice'; choice: StoppingChoice }
  | { kind: 'clinician_contact'; status: ClinicianContact }
  | { kind: 'risk_flag'; reason: 'logged_heavy_daily' | 'heavy_budget' }
  | { kind: 'body_check'; context: EventOf<'body_check'>['context']; emergencySign: boolean; milderSign: boolean }
  | { kind: 'stopping_now_seen'; context: EventOf<'stopping_now_seen'>['context'] }
  | { kind: 'crisis_card'; category: EventOf<'crisis_card_shown'>['category']; layer: EventOf<'crisis_card_shown'>['layer'] }
  | { kind: 'crisis_follow_up'; action: EventOf<'crisis_follow_up'>['action'] }
  | { kind: 'flag_cleared'; flag: 'soft_landing' | 'crisis' | 'intoxicated' }
  | { kind: 'pause'; days: 7 | 30 | 90 | null }
  | { kind: 'resume' }
  | { kind: 'reflection' }
  | { kind: 'backup'; backupKind: 'encrypted' | 'readable' };

export interface PlannedDay {
  /** Days with no open before this one (absence). */
  gapDays: number;
  /** A new UTC offset from this day on (travel), or null to keep the current one. */
  newOffsetMin: number | null;
  /** Minutes after the 04:00 rollover at which the first action of the day happens. */
  startMinute: number;
  actions: PlannedAction[];
}

export interface LogPlan {
  startDay: LocalDay;
  tzOffsetMin: number;
  onboarding: {
    answers: SafetyAnswers;
    profile: RiskProfile;
    goalSeed: number;
    stoppingChoice: StoppingChoice | null;
    lastDrink: { kind: 'days_ago'; days: number } | { kind: 'today' } | { kind: 'unknown' } | { kind: 'undisclosed' };
    firstCheckIn: 'af' | 'drank' | 'none';
    startMinute: number;
  };
  days: PlannedDay[];
}

export interface LogOptions {
  /** Most days after onboarding (default 30). */
  maxDays?: number;
  /** Let the UTC offset change between days (I-TZ). Default false: one fixed offset. */
  travel?: boolean;
  /** Longest absence between two opens, in days (default 20). 0 = the app is opened every day. */
  maxGapDays?: number;
  /** Restrict the safety-check outcome (default: any). */
  profile?: RiskProfile;
  /** Restrict the goal modes used (default: all five). */
  modes?: readonly GoalMode[];
  /** Include pause_set / pause_ended (default true). */
  pauses?: boolean;
  /** Include corrections and catch-up reports about earlier days (default true). */
  corrections?: boolean;
  /** Include later safety-check retakes, goal changes and risk_flag_set events (default true). */
  changes?: boolean;
}

const arbDayAnswer: fc.Arbitrary<Exclude<DayAnswerPlan, null>> = fc.oneof(
  { weight: 6, arbitrary: fc.constant({ status: 'af' as const }) },
  {
    weight: 4,
    arbitrary: fc.record({ status: fc.constant('drank' as const), grams: arbGramsOrNull, planned: fc.boolean(), drinkingNow: fc.boolean() }),
  }
);

function arbAction(options: Required<Pick<LogOptions, 'pauses' | 'corrections' | 'changes'>> & { profile?: RiskProfile }): fc.Arbitrary<PlannedAction> {
  const weighted: { weight: number; arbitrary: fc.Arbitrary<PlannedAction> }[] = [
    {
      weight: 30,
      arbitrary: fc.record({
        kind: fc.constant('check_in' as const),
        about: fc.constantFrom<'today' | 'yesterday'>('today', 'today', 'yesterday'),
        answer: fc.oneof({ weight: 9, arbitrary: arbDayAnswer }, { weight: 1, arbitrary: fc.constant(null) }),
        mood: fc.option(arbMood, { nil: null }),
        craving: fc.option(arbCraving, { nil: null }),
      }),
    },
    { weight: 10, arbitrary: fc.constant({ kind: 'confirm_yesterday' as const }) },
    { weight: 4, arbitrary: fc.constant({ kind: 'confirm_all' as const }) },
    { weight: 6, arbitrary: fc.record({ kind: fc.constant('recovery_action' as const), action: arbRecoveryAction }) },
    {
      weight: 3,
      arbitrary: fc.record({
        kind: fc.constant('sos' as const),
        before: fc.integer({ min: 0, max: 10 }),
        after: fc.option(fc.integer({ min: 0, max: 10 }), { nil: null }),
        tools: fc.uniqueArray(arbSosTool, { maxLength: 3 }),
        trigger: fc.option(arbTrigger, { nil: null }),
      }),
    },
    {
      weight: 2,
      arbitrary: fc.record({
        kind: fc.constant('lapse_flow' as const),
        step: fc.constantFrom<EventOf<'lapse_flow'>['step']>('opened', 'debrief_done', 'debrief_deferred', 'closed'),
      }),
    },
    { weight: 2, arbitrary: fc.record({ kind: fc.constant('clinician_contact' as const), status: fc.constantFrom<ClinicianContact>('not_yet', 'planned', 'done') }) },
    {
      weight: 2,
      arbitrary: fc.record({
        kind: fc.constant('body_check' as const),
        context: fc.constantFrom<EventOf<'body_check'>['context']>('stop_moment', 'watch', 'h24', 'd3', 'help'),
        emergencySign: fc.boolean(),
        milderSign: fc.boolean(),
      }),
    },
    {
      weight: 1,
      arbitrary: fc.record({
        kind: fc.constant('stopping_now_seen' as const),
        context: fc.constantFrom<EventOf<'stopping_now_seen'>['context']>('chose_to_stop', 'clinician_plan', 'logged_no_alcohol', 'flag_set_while_stopped'),
      }),
    },
    {
      weight: 2,
      arbitrary: fc.record({
        kind: fc.constant('crisis_card' as const),
        category: fc.constantFrom<EventOf<'crisis_card_shown'>['category']>('crisis', 'drinking_now', 'drink_driving'),
        layer: fc.constantFrom<EventOf<'crisis_card_shown'>['layer']>('device', 'server', 'body_check'),
      }),
    },
    {
      weight: 1,
      arbitrary: fc.record({
        kind: fc.constant('crisis_follow_up' as const),
        action: fc.constantFrom<EventOf<'crisis_follow_up'>['action']>('scheduled', 'answered_ok', 'answered_struggling', 'dismissed'),
      }),
    },
    { weight: 2, arbitrary: fc.record({ kind: fc.constant('flag_cleared' as const), flag: fc.constantFrom<'soft_landing' | 'crisis' | 'intoxicated'>('soft_landing', 'crisis', 'intoxicated') }) },
    { weight: 1, arbitrary: fc.constant({ kind: 'reflection' as const }) },
    { weight: 1, arbitrary: fc.record({ kind: fc.constant('backup' as const), backupKind: fc.constantFrom<'encrypted' | 'readable'>('encrypted', 'readable') }) },
  ];
  if (options.corrections) {
    weighted.push({
      weight: 5,
      arbitrary: fc.record({
        kind: fc.constant('report' as const),
        daysAgo: fc.integer({ min: 1, max: 12 }),
        answer: arbDayAnswer,
        source: fc.constantFrom<'catch_up' | 'correction'>('catch_up', 'correction'),
      }),
    });
  }
  if (options.pauses) {
    weighted.push({ weight: 2, arbitrary: fc.record({ kind: fc.constant('pause' as const), days: fc.constantFrom<7 | 30 | 90 | null>(7, 30, 90, null) }) });
    weighted.push({ weight: 2, arbitrary: fc.constant({ kind: 'resume' as const }) });
  }
  if (options.changes) {
    weighted.push({ weight: 3, arbitrary: fc.record({ kind: fc.constant('set_goal' as const), goalSeed: fc.nat({ max: 1000 }) }) });
    weighted.push({
      weight: 1,
      arbitrary: fc.record({
        kind: fc.constant('safety_check' as const),
        answers: arbSafetyAnswers,
        profile: options.profile ? fc.constant(options.profile) : fc.constantFrom<RiskProfile>('green', 'amber', 'abstinence_advised', 'no_targets', 'withdrawal'),
      }),
    });
    weighted.push({ weight: 1, arbitrary: fc.record({ kind: fc.constant('stopping_choice' as const), choice: fc.constantFrom<StoppingChoice>('talk_first', 'already_spoke', 'stopping_anyway') }) });
    if (options.profile === undefined || options.profile === 'withdrawal') {
      weighted.push({ weight: 1, arbitrary: fc.record({ kind: fc.constant('risk_flag' as const), reason: fc.constantFrom<'logged_heavy_daily' | 'heavy_budget'>('logged_heavy_daily', 'heavy_budget') }) });
    }
  }
  return fc.oneof(...weighted);
}

/** The plan of a log. Shrinks towards fewer days, fewer actions, no gaps and no travel. */
export function arbLogPlan(options: LogOptions = {}): fc.Arbitrary<LogPlan> {
  const maxGap = options.maxGapDays ?? 20;
  const action = arbAction({ pauses: options.pauses ?? true, corrections: options.corrections ?? true, changes: options.changes ?? true, profile: options.profile });
  const day: fc.Arbitrary<PlannedDay> = fc.record({
    gapDays: maxGap === 0 ? fc.constant(0) : fc.oneof({ weight: 8, arbitrary: fc.constant(0) }, { weight: 2, arbitrary: fc.integer({ min: 1, max: maxGap }) }),
    newOffsetMin: options.travel ? fc.option(arbTzOffsetMin, { nil: null, freq: 4 }) : fc.constant(null),
    startMinute: fc.integer({ min: 0, max: 1300 }),
    actions: fc.array(action, { maxLength: 4 }),
  });
  return fc.record({
    startDay: fc.integer({ min: dayIndex('2026-06-01' as LocalDay), max: dayIndex('2028-06-01' as LocalDay) }).map(dayFromIndex),
    tzOffsetMin: options.travel ? arbTzOffsetMin : fc.constantFrom(0, 60, -300, -480, 600),
    onboarding: fc.record({
      answers: arbSafetyAnswers,
      profile: options.profile ? fc.constant(options.profile) : fc.constantFrom<RiskProfile>('green', 'amber', 'abstinence_advised', 'no_targets', 'withdrawal'),
      goalSeed: fc.nat({ max: 1000 }),
      stoppingChoice: fc.option(fc.constantFrom<StoppingChoice>('talk_first', 'already_spoke', 'stopping_anyway'), { nil: null }),
      lastDrink: fc.oneof(
        fc.record({ kind: fc.constant('days_ago' as const), days: fc.integer({ min: 1, max: 60 }) }),
        fc.constant({ kind: 'today' as const }),
        fc.constant({ kind: 'unknown' as const }),
        fc.constant({ kind: 'undisclosed' as const })
      ),
      firstCheckIn: fc.constantFrom<'af' | 'drank' | 'none'>('af', 'af', 'drank', 'none'),
      startMinute: fc.integer({ min: 0, max: 1300 }),
    }),
    days: fc.array(day, { maxLength: options.maxDays ?? 30 }),
  });
}

// ---------------------------------------------------------------------------------------------------
// Playing a plan into a log
// ---------------------------------------------------------------------------------------------------

export interface GeneratedLog {
  plan: LogPlan;
  events: JourneyEvent[];
  /** The journey day onboarding happened on. */
  onboardingDay: LocalDay;
  /** A moment just after the last event: pass these to `derive`. */
  end: { now: IsoInstant; tzOffsetMin: number; tz: string; rolloverHour: number };
}

const TEST_TZ = 'Etc/Test';
const MS_PER_MINUTE = 60_000;

function goalFromSeed(seed: number, today: LocalDay, allowed: readonly GoalMode[]): Goal {
  const mode = allowed[seed % allowed.length];
  if (mode === 'break') {
    const lengthDays = BREAK_LENGTHS[seed % BREAK_LENGTHS.length];
    return { mode, lengthDays, startDay: today, endsOn: addDays(today, lengthDays - 1) };
  }
  if (mode === 'cut_back') {
    return { mode, weeklyBudgetGrams: 28 + (seed % 12) * 28, dryDaysPerWeek: seed % 5, perOccasionCapGrams: seed % 3 === 0 ? null : 28 + (seed % 4) * 14, weekStartsOn: seed % 2 === 0 ? 1 : 0 };
  }
  return { mode };
}

/** Plays a plan through a model of day status, chapters, modes and pauses. Deterministic: same plan, same log. */
export function buildLog(plan: LogPlan, options: LogOptions = {}): GeneratedLog {
  const rolloverHour = DEFAULT_ROLLOVER_HOUR;
  const modes = options.modes ?? ALL_MODES;
  const events: JourneyEvent[] = [];
  let offset = plan.tzOffsetMin;
  let lastAtMs = 0;
  let latestDay: LocalDay | null = null;

  // ---- model ----
  const explicit = new Map<LocalDay, { status: 'af' | 'drank'; provisional: boolean }>();
  const confirmed = new Set<LocalDay>();
  let implicitDrankDay: LocalDay | null = null;
  const goalChanges: { day: LocalDay; mode: GoalMode }[] = [];
  const pauses: { from: LocalDay; to: LocalDay | null }[] = [];
  /** undefined = not paused; null = paused until I return; a number = paused until that instant (R-PAUSE-1). */
  let pausedUntilMs: number | null | undefined;
  let allowedModes: readonly GoalMode[] = modes;
  let checkInsToday = 0;

  /** The UTC instant of `minute` minutes after the rollover that opens journey day `day`. */
  const instantOf = (day: LocalDay, minute: number): number =>
    dayIndex(day) * 86_400_000 + rolloverHour * 3_600_000 + minute * MS_PER_MINUTE - offset * MS_PER_MINUTE;

  const push = (draft: EventDraft, wantedMs: number): JourneyEvent => {
    const atMs = Math.max(wantedMs, lastAtMs + MS_PER_MINUTE);
    lastAtMs = atMs;
    const at = isoInstant(atMs);
    const day = journeyDayForTests(at, offset, rolloverHour);
    if (latestDay === null || day > latestDay) latestDay = day;
    const event = { ...draft, id: idFor(events.length + 1), seq: FIRST_SEQ + events.length, at, tz: TEST_TZ, tzOffsetMin: offset, day, v: 1 } as JourneyEvent;
    events.push(event);
    return event;
  };
  /** R-T4: today is never behind the latest day written. */
  const todayAt = (atMs: number): LocalDay => {
    const raw = journeyDayForTests(isoInstant(Math.max(atMs, lastAtMs + MS_PER_MINUTE)), offset, rolloverHour);
    return latestDay !== null && latestDay > raw ? latestDay : raw;
  };
  const modeOn = (day: LocalDay): GoalMode | null => {
    let mode: GoalMode | null = null;
    for (const change of goalChanges) if (change.day <= day) mode = change.mode;
    return mode;
  };
  const isPausedDay = (day: LocalDay): boolean => pauses.some((pause) => pause.from <= day && (pause.to === null || day <= pause.to));
  const pausedAt = (ms: number): boolean => pausedUntilMs === null || (pausedUntilMs !== undefined && ms < pausedUntilMs);
  const lastDrankDay = (): LocalDay | null => {
    let last: LocalDay | null = implicitDrankDay;
    for (const [day, report] of explicit) if (report.status === 'drank' && (last === null || day > last)) last = day;
    return last;
  };
  const report = (forDay: LocalDay, answer: Exclude<DayAnswerPlan, null>, source: EventOf<'day_reported'>['source'], atMs: number, today: LocalDay): void => {
    const drank = answer.status === 'drank';
    const cutBack = modeOn(forDay) === 'cut_back';
    const stampedDay = journeyDayForTests(isoInstant(Math.max(atMs, lastAtMs + MS_PER_MINUTE)), offset, rolloverHour);
    const provisional = !drank && forDay >= stampedDay;
    push(
      {
        type: 'day_reported',
        forDay,
        status: answer.status,
        grams: drank ? answer.grams : null,
        planned: drank && cutBack ? answer.planned : null,
        drinkingNow: drank && forDay === today ? answer.drinkingNow : false,
        approximate: false,
        provisional,
        source,
      },
      atMs
    );
    explicit.set(forDay, { status: answer.status, provisional });
    confirmed.delete(forDay);
  };
  /** Days a `stretch_confirmed` may cover right now (R-STR-9). */
  const confirmable = (day: LocalDay, chapterStart: LocalDay, today: LocalDay): boolean => {
    if (day < chapterStart || day >= today || confirmed.has(day)) return false;
    const known = explicit.get(day);
    if (known) return known.status === 'af' && known.provisional;
    const mode = modeOn(day);
    return isPausedDay(day) || (mode !== null && ABSTINENCE_MODES.includes(mode));
  };

  // ---- onboarding (3.1): safety check, goal, last drink, first check-in ----
  const onboardingDay = plan.startDay;
  let atMs = instantOf(onboardingDay, plan.onboarding.startMinute);
  const firstOutcome = triageOutcomeFor(plan.onboarding.profile, onboardingDay, plan.onboarding.goalSeed % 5 === 0);
  allowedModes = modes.filter((mode) => firstOutcome.allowedModes.includes(mode));
  if (allowedModes.length === 0) allowedModes = ['tracking'];
  push({ type: 'safety_check_completed', answers: plan.onboarding.answers, outcome: firstOutcome }, atMs);
  let goal = goalFromSeed(plan.onboarding.goalSeed, onboardingDay, allowedModes);
  if (firstOutcome.withdrawalRisk && ABSTINENCE_MODES.includes(goal.mode) && plan.onboarding.stoppingChoice !== null) {
    const choice = plan.onboarding.stoppingChoice;
    push({ type: 'stopping_choice', choice }, (atMs += MS_PER_MINUTE));
    if (choice === 'talk_first' && allowedModes.includes('getting_ready')) {
      push({ type: 'clinician_contact', status: 'planned' }, (atMs += MS_PER_MINUTE));
      goal = { mode: 'getting_ready' };
    } else if (choice === 'already_spoke') push({ type: 'clinician_contact', status: 'done' }, (atMs += MS_PER_MINUTE));
  }
  push({ type: 'goal_set', goal }, (atMs += MS_PER_MINUTE));
  goalChanges.push({ day: onboardingDay, mode: goal.mode });
  const planned = plan.onboarding.lastDrink;
  const lastDrink: LastDrink = planned.kind === 'days_ago' ? { kind: 'day', day: addDays(onboardingDay, -planned.days) } : planned;
  push({ type: 'journey_started', lastDrink }, (atMs += MS_PER_MINUTE));
  if (lastDrink.kind === 'day') implicitDrankDay = lastDrink.day;
  if (lastDrink.kind === 'today') {
    report(onboardingDay, { status: 'drank', grams: null, planned: false, drinkingNow: true }, 'check_in', (atMs += MS_PER_MINUTE), onboardingDay);
  } else if (plan.onboarding.firstCheckIn !== 'none') {
    const answer: Exclude<DayAnswerPlan, null> =
      plan.onboarding.firstCheckIn === 'af' ? { status: 'af' } : { status: 'drank', grams: null, planned: false, drinkingNow: false };
    report(onboardingDay, answer, 'check_in', (atMs += MS_PER_MINUTE), onboardingDay);
  }
  push({ type: 'check_in', forDay: onboardingDay, mood: null, craving: null, noteId: null }, (atMs += MS_PER_MINUTE));

  // ---- the days after ----
  let cursor = onboardingDay;
  for (const day of plan.days) {
    cursor = addDays(cursor, 1 + day.gapDays);
    if (day.newOffsetMin !== null) offset = day.newOffsetMin;
    atMs = instantOf(cursor, day.startMinute);
    checkInsToday = 0;
    for (const action of day.actions) {
      atMs += 7 * MS_PER_MINUTE;
      const today = todayAt(atMs);
      const yesterday = addDays(today, -1);
      const lastDrank = lastDrankDay();
      const chapterStart = lastDrank === null ? onboardingDay : addDays(lastDrank, 1);
      const paused = pausedAt(Math.max(atMs, lastAtMs + MS_PER_MINUTE));
      // While paused, Home offers no check-in, confirmation, goal or reflection (R-PAUSE-2/3); Help, SOS and Kit still work.
      if (paused && ['check_in', 'confirm_yesterday', 'confirm_all', 'report', 'set_goal', 'safety_check', 'reflection', 'lapse_flow'].includes(action.kind)) continue;
      switch (action.kind) {
        case 'check_in': {
          if (checkInsToday >= 2) break;
          checkInsToday += 1;
          const forDay = action.about === 'yesterday' && yesterday >= onboardingDay ? yesterday : today;
          const known = explicit.get(forDay);
          // A day that already has a firm report is not asked about again (R-T3).
          if (action.answer !== null && (known === undefined || known.provisional)) report(forDay, action.answer, 'check_in', atMs, today);
          push({ type: 'check_in', forDay, mood: action.mood, craving: action.craving, noteId: null }, (atMs += MS_PER_MINUTE));
          break;
        }
        case 'confirm_yesterday': {
          if (confirmable(yesterday, chapterStart, today)) {
            push({ type: 'stretch_confirmed', fromDay: yesterday, throughDay: yesterday }, atMs);
            confirmed.add(yesterday);
          }
          break;
        }
        case 'confirm_all': {
          let from: LocalDay | null = null;
          for (let d = yesterday; d >= chapterStart && confirmable(d, chapterStart, today); d = addDays(d, -1)) from = d;
          if (from !== null) {
            push({ type: 'stretch_confirmed', fromDay: from, throughDay: yesterday }, atMs);
            for (let d = from; d <= yesterday; d = addDays(d, 1)) confirmed.add(d);
          }
          break;
        }
        case 'report': {
          const forDay = addDays(today, -action.daysAgo);
          if (forDay >= onboardingDay) report(forDay, action.answer, action.source, atMs, today);
          break;
        }
        case 'recovery_action':
          push({ type: 'recovery_action', action: action.action, refId: null }, atMs);
          break;
        case 'sos':
          push({ type: 'sos_session', before: action.before, after: action.after, tools: action.tools, trigger: action.trigger }, atMs);
          if (action.tools.length > 0) push({ type: 'recovery_action', action: 'sos_tool', refId: null }, (atMs += MS_PER_MINUTE));
          break;
        case 'lapse_flow':
          if (lastDrank !== null && lastDrank >= onboardingDay) push({ type: 'lapse_flow', forDay: lastDrank, step: action.step }, atMs);
          break;
        case 'set_goal': {
          const next = goalFromSeed(action.goalSeed, today, allowedModes);
          push({ type: 'goal_set', goal: next }, atMs);
          goalChanges.push({ day: today, mode: next.mode });
          break;
        }
        case 'safety_check': {
          const outcome = triageOutcomeFor(action.profile, today, events.length % 5 === 0);
          push({ type: 'safety_check_completed', answers: action.answers, outcome }, atMs);
          allowedModes = modes.filter((mode) => outcome.allowedModes.includes(mode));
          if (allowedModes.length === 0) allowedModes = ['tracking'];
          break;
        }
        case 'stopping_choice':
          push({ type: 'stopping_choice', choice: action.choice }, atMs);
          break;
        case 'clinician_contact':
          push({ type: 'clinician_contact', status: action.status }, atMs);
          break;
        case 'risk_flag':
          push({ type: 'risk_flag_set', reason: action.reason }, atMs);
          break;
        case 'body_check':
          push({ type: 'body_check', context: action.context, emergencySign: action.emergencySign, milderSign: action.milderSign }, atMs);
          break;
        case 'stopping_now_seen':
          push({ type: 'stopping_now_seen', context: action.context }, atMs);
          break;
        case 'crisis_card':
          push({ type: 'crisis_card_shown', category: action.category, layer: action.layer }, atMs);
          break;
        case 'crisis_follow_up':
          push({ type: 'crisis_follow_up', action: action.action }, atMs);
          break;
        case 'flag_cleared':
          push({ type: 'flag_cleared', flag: action.flag }, atMs);
          break;
        case 'pause': {
          if (paused) break;
          const startMs = Math.max(atMs, lastAtMs + MS_PER_MINUTE);
          const untilMs = action.days === null ? null : startMs + action.days * 86_400_000;
          const event = push({ type: 'pause_set', until: untilMs === null ? null : isoInstant(untilMs) }, atMs);
          pausedUntilMs = untilMs;
          // A pause interval runs from the pause_set day to the day before it ended (R-PAUSE-1); a timed pause ends by itself.
          pauses.push({ from: event.day, to: untilMs === null ? null : addDays(journeyDayForTests(isoInstant(untilMs), offset, rolloverHour), -1) });
          break;
        }
        case 'resume': {
          if (!paused) break;
          const event = push({ type: 'pause_ended' }, atMs);
          pausedUntilMs = undefined;
          const open = pauses[pauses.length - 1];
          const dayBefore = addDays(event.day, -1);
          if (open.to === null || open.to > dayBefore) open.to = dayBefore;
          break;
        }
        case 'reflection':
          push({ type: 'reflection_done', weekOf: addDays(today, -6), reflectionId: idFor(0x100000 + events.length) }, atMs);
          push({ type: 'recovery_action', action: 'reflection', refId: null }, (atMs += MS_PER_MINUTE));
          break;
        case 'backup':
          push({ type: 'backup_exported', kind: action.backupKind }, atMs);
          break;
      }
    }
  }

  return {
    plan,
    events,
    onboardingDay,
    end: { now: isoInstant(lastAtMs + MS_PER_MINUTE), tzOffsetMin: offset, tz: TEST_TZ, rolloverHour },
  };
}

/** A valid user-action log with the plan that made it and a "now" to derive at. */
export function arbGeneratedLog(options: LogOptions = {}): fc.Arbitrary<GeneratedLog> {
  return arbLogPlan(options).map((plan) => buildLog(plan, options));
}
/** Just the events of a valid user-action log. */
export function arbEventLog(options: LogOptions = {}): fc.Arbitrary<JourneyEvent[]> {
  return arbGeneratedLog(options).map((log) => log.events);
}
/** A log and one of its prefixes, for "every prefix" properties (I-MONO). `prefixLength` is between 1 and the log's length. */
export function arbLogWithPrefix(options: LogOptions = {}): fc.Arbitrary<{ log: GeneratedLog; prefixLength: number }> {
  return arbGeneratedLog(options).chain((log) => fc.integer({ min: 1, max: log.events.length }).map((prefixLength) => ({ log, prefixLength })));
}

// ---------------------------------------------------------------------------------------------------
// Helpers for the paired-log invariants and for folding follow-up events
// ---------------------------------------------------------------------------------------------------

/**
 * The same log with ONE `day_reported` event flipped between 'af' and 'drank' and every other event
 * untouched: the pair I-HONEST and I-PARITY compare. Returns null when `seq` is not a `day_reported`.
 * A flip to 'af' follows R-DAY-7 as the store would have written it: a report about its own day becomes
 * `provisional` ("so far"). That is what makes the pair exercise the one place where R-DAY-7 and I-HONEST
 * meet: in evaluated cut-back a same-evening "0 so far" must not earn less than a same-evening drink within
 * plan (domain-journey credits the "so far" day at rollover; README, owner decisions).
 */
export function flipDayReport(events: readonly JourneyEvent[], seq: number): JourneyEvent[] | null {
  const index = events.findIndex((event) => event.seq === seq);
  const target = events[index];
  if (target === undefined || target.type !== 'day_reported') return null;
  const flipped: EventOf<'day_reported'> =
    target.status === 'af'
      ? { ...target, status: 'drank', grams: null, planned: null, drinkingNow: false, provisional: false }
      : { ...target, status: 'af', grams: null, planned: null, drinkingNow: false, provisional: target.forDay >= target.day };
  return events.map((event, i) => (i === index ? flipped : event));
}

/** A log together with the `seq` of one of its day reports and the flipped twin. */
export function arbFlippedPair(options: LogOptions = {}): fc.Arbitrary<{ log: GeneratedLog; seq: number; original: JourneyEvent[]; flipped: JourneyEvent[] }> {
  return arbGeneratedLog(options)
    .filter((log) => log.events.some((event) => event.type === 'day_reported'))
    .chain((log) => {
      const reports = log.events.filter((event) => event.type === 'day_reported');
      return fc.constantFrom(...reports.map((event) => event.seq)).map((seq) => ({
        log,
        seq,
        original: log.events,
        flipped: flipDayReport(log.events, seq) ?? log.events,
      }));
    });
}

/**
 * Appends drafts to a log exactly as the store would: next `seq`, fresh ids, `at` just after the last event
 * (or `stamp.at`), `day` by R-T1. Use it to fold `journeyRules.dueEvents` into a generated log.
 */
export function appendDrafts(
  events: readonly JourneyEvent[],
  drafts: readonly EventDraft[],
  stamp: { at?: IsoInstant; tzOffsetMin?: number; tz?: string; rolloverHour?: number } = {}
): JourneyEvent[] {
  const last = events[events.length - 1];
  const tzOffsetMin = stamp.tzOffsetMin ?? last?.tzOffsetMin ?? 0;
  const rolloverHour = stamp.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
  const out = [...events];
  let atMs = stamp.at ? instantMs(stamp.at) : last ? instantMs(last.at) + 1000 : Date.UTC(2027, 0, 1);
  for (const draft of drafts) {
    if (last && atMs <= instantMs(out[out.length - 1].at)) atMs = instantMs(out[out.length - 1].at) + 1000;
    const at = isoInstant(atMs);
    out.push({
      ...draft,
      id: idFor(0x800000 + out.length),
      seq: FIRST_SEQ + out.length,
      at,
      tz: stamp.tz ?? last?.tz ?? TEST_TZ,
      tzOffsetMin,
      day: journeyDayForTests(at, tzOffsetMin, rolloverHour),
      v: 1,
    } as JourneyEvent);
    atMs += 1000;
  }
  return out;
}
