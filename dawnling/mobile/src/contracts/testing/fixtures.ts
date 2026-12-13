// Named test data: journey states, store values, safety-check answers, a registry and a triage config.
// Plain objects with no test-framework import, so a fake (or an e2e build) can use them too.
// NONE OF THIS IS PRODUCT CONTENT: phone numbers are fictional and the triage values are the spec's unsigned drafts.
import { AI_NOTICE_VERSION, KEEPSAKE_TITLES, UNIT_SYSTEMS, ceremonyId, grantKey, keepsakeRef } from '../constants';
import { DEFAULT_NOTIFICATION_PREFS } from '../defaults';
import { asId, asIsoInstant, asLocalDay } from '../schemas/primitives';
import type {
  Consents, EventDraft, GateState, Goal, IfThenPlan, JourneyEvent, JourneyState, Pet, Reason, Registry, ResourceEntry, SafetyAnswers,
  SafetyFlags, Settings, Supporter, TriageConfig, TriageOutcome,
} from '../types';

// ---------- instants and days used throughout (the dates of spec 5.8, Example 1) ----------
/** Sat 6 Mar 2027, 20:00 in London (UTC+0). */
export const T0 = asIsoInstant('2027-03-06T20:00:00.000Z');
export const DAY0 = asLocalDay('2027-03-06');
/** IANA zone and offset used by the fakes unless a test says otherwise. */
export const TEST_ZONE = 'Europe/London';
export const TEST_OFFSET_MIN = 0;

/** A valid uuid v4 for the n-th test object: 00000000-0000-4000-8000-00000000000n. */
export function testId(n: number): ReturnType<typeof asId> {
  return asId(`00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`);
}

// ---------- safety check ----------
/** Every item answered, nothing pointing to extra risk: tier green (R-TRI-5). */
export const GREEN_ANSWERS: SafetyAnswers = {
  daysPerWeek: '1_2',
  typicalDayGrams: 28,
  morningDrink: 'no',
  symptomsWithout: 'no',
  pastSevereWithdrawal: 'no',
  sedativeOrOpioidUse: 'no',
  seizureCondition: 'no',
  pregnantOrTrying: 'no',
  liverDisease: 'no',
  interactingMedicine: 'no',
};
/** S1 = 1-2 days with S2 "Rather not say": amber with reason `undisclosed`, never green (R-TRI-5). */
export const AMBER_UNDISCLOSED_ANSWERS: SafetyAnswers = { ...GREEN_ANSWERS, typicalDayGrams: 'undisclosed' };
/** Daily heavy drinking with a morning drink: withdrawal risk (R-TRI-1). */
export const RED_ANSWERS: SafetyAnswers = { ...GREEN_ANSWERS, daysPerWeek: '5_7', typicalDayGrams: 112, morningDrink: 'yes' };

const ALL_MODES: TriageOutcome['allowedModes'] = ['getting_ready', 'alcohol_free', 'break', 'cut_back', 'tracking'];
export const GREEN_OUTCOME: TriageOutcome = {
  tier: 'green',
  reasons: [],
  withdrawalRisk: false,
  abstinenceAdvised: false,
  noDrinkingTargets: false,
  urgentSameDay: false,
  allowedModes: ALL_MODES,
  defaultMode: null,
  cards: ['green'],
  configVersion: 'draft-1',
  nextReaskOn: asLocalDay('2027-06-04'),
};
export const AMBER_OUTCOME: TriageOutcome = { ...GREEN_OUTCOME, tier: 'amber', reasons: ['undisclosed'], cards: ['amber', 'undisclosed_line'] };
export const RED_OUTCOME: TriageOutcome = {
  ...GREEN_OUTCOME,
  tier: 'red',
  reasons: ['heavy_daily', 'morning_drink'],
  withdrawalRisk: true,
  abstinenceAdvised: true,
  defaultMode: 'getting_ready',
  cards: ['withdrawal'],
};
/** Pregnant or trying: abstinence advised, no drinking targets, cut-back not offered (R-TRI-2, R-TRI-3, R-TRI-6). */
export const PREGNANCY_OUTCOME: TriageOutcome = {
  ...GREEN_OUTCOME,
  tier: 'red',
  reasons: ['pregnancy'],
  abstinenceAdvised: true,
  noDrinkingTargets: true,
  allowedModes: ['getting_ready', 'alcohol_free', 'break', 'tracking'],
  defaultMode: 'alcohol_free',
  cards: ['pregnancy'],
};

/**
 * The spec's DRAFT triage values (R-TRI-7, decision D3): unsigned, unverified, for tests only. The real file is
 * mobile/src/content/safety/triage.config.json, owned by domain-safety and signed by the Clinical Safety Owner.
 */
export const DRAFT_TRIAGE_CONFIG: TriageConfig = {
  version: 'draft-1',
  heavyDailyGrams: 80,
  amberTypicalDayGrams: 60,
  heavyWeeklyReference: {
    US: { grams: 112, label: 'the level NIAAA describes as heavy drinking', source: 'unverified draft', year: 2026 },
    GB: { grams: 280, label: 'the level UK guidance describes as higher-risk drinking', source: 'unverified draft', year: 2026 },
    CA: { grams: 94, label: "the level Canada's guidance describes as increasingly high risk", source: 'unverified draft', year: 2026 },
    AU: { grams: 200, label: 'twice the weekly amount in the Australian guidelines', source: 'unverified draft', year: 2026 },
    ZZ: { grams: 112, label: 'a level many health bodies describe as heavy drinking', source: 'unverified draft', year: 2026 },
  },
  minHeavyDailyGrams: 40,
  stopWatchPriorDays: 3,
  signedOffBy: '',
  signedOffOn: '',
};

// ---------- journey states ----------
export const NO_FLAGS: SafetyFlags = {
  softLandingUntil: null,
  gentleDayUntil: null,
  intoxicatedUntil: null,
  crisisActiveUntil: null,
  crisisFollowUpDue: false,
  stopStart: null,
  bodyCheckWatch: false,
  quietWindow: false,
  stopPraiseBlocked: false,
  paused: false,
  pausedUntil: null,
  minorSignal: false,
  clockSuspect: false,
  integrityDegraded: false,
};

/**
 * Spec 5.8, Example 1, Sat 6 Mar 20:00: a green user straight after onboarding in alcohol-free mode.
 * First win (+2) and the first check-in "No alcohol so far" (+2): this stretch 1 with 1 to confirm, Roots 4.
 * It is exactly what `journeyRules.derive` gives for ONBOARDED_EVENTS at T0 (domain-journey's
 * store-contract test holds the two together):
 *   - `last30` counts the journey's own days only (R-STR-7 with Example 1's "of 10 known"): the pre-install
 *     drinking day is in `dayStatus` but not in `drank`, and today's "so far" day is in none of the three;
 *   - `hoursSinceLastDrink` runs from the rollover that ENDED the last-drink day (R-STR-5): 04:00 to 20:00;
 *   - `flags.stopStart` is set for every user (R-FLAG-5 (ii) has no risk term): the day after the last drink;
 *   - `pendingCeremonies` is empty because onboarding marked the door lantern (`trail:1`) as seen.
 */
export const GREEN_NEW_USER: JourneyState = {
  today: DAY0,
  goal: { mode: 'alcohol_free' },
  triage: GREEN_OUTCOME,
  risk: { withdrawalRisk: false, abstinenceAdvised: false, noDrinkingTargets: false },
  clinicianContact: 'not_yet',
  stoppingChoice: null,
  dayStatus: { '2027-03-05': 'drank', '2027-03-06': 'presumed' },
  chapters: [{ startDay: DAY0, endDay: null, confirmedDays: 0 }],
  thisStretchDays: 1,
  pendingDays: 1,
  completedStretchDays: 0,
  hoursSinceLastDrink: { hours: 16, approximate: true },
  longestStretchDays: 0,
  allTogetherAfDays: 0,
  onPlanRun: 0,
  longestOnPlanRun: 0,
  goalDaysTotal: 0,
  showUpDays: 1,
  last30: { goalMet: 0, af: 0, drank: 0, unknown: 29 },
  comebacks: 0,
  roots: 4,
  stage: 1,
  marks: 0,
  bondXp: 5,
  bondLevel: 1,
  earned: { rootsForToday: 2, cap: 6, doneForToday: false },
  week: null,
  trailStructures: ['door_lantern'],
  pendingCeremonies: [],
  flags: { ...NO_FLAGS, stopStart: DAY0 },
};

/** A new state from a fixture: top-level fields and `flags` are merged, everything else is replaced. */
export function journeyState(base: JourneyState, changes: Partial<Omit<JourneyState, 'flags'>> & { flags?: Partial<SafetyFlags> } = {}): JourneyState {
  const { flags, ...rest } = changes;
  return { ...base, ...rest, flags: { ...base.flags, ...flags } };
}

/**
 * A withdrawal-risk user who chose "I'm stopping anyway" two days ago, in alcohol-free mode: quiet window,
 * body-check watch, parity, no praise for the stop (R-FLAG-5, R-GOAL-1, R-REACT-1). Both reported days are
 * goal days because they were reported, not because they were alcohol-free.
 */
export const RED_TIER_QUIET_WINDOW: JourneyState = journeyState(GREEN_NEW_USER, {
  today: asLocalDay('2027-03-08'),
  triage: RED_OUTCOME,
  risk: { withdrawalRisk: true, abstinenceAdvised: true, noDrinkingTargets: false },
  stoppingChoice: 'stopping_anyway',
  dayStatus: { '2027-03-05': 'drank', '2027-03-06': 'af', '2027-03-07': 'af', '2027-03-08': 'presumed' },
  thisStretchDays: 3,
  pendingDays: 1,
  completedStretchDays: 2,
  chapters: [{ startDay: DAY0, endDay: null, confirmedDays: 2 }],
  hoursSinceLastDrink: null,
  longestStretchDays: 2,
  allTogetherAfDays: 2,
  goalDaysTotal: 2,
  showUpDays: 3,
  last30: { goalMet: 2, af: 2, drank: 0, unknown: 27 },
  roots: 16,
  marks: 1,
  bondXp: 15,
  earned: { rootsForToday: 2, cap: 6, doneForToday: false },
  trailStructures: ['door_lantern', 'sprouting_planter'],
  flags: { stopStart: DAY0, bodyCheckWatch: true, quietWindow: true, stopPraiseBlocked: true },
});

/** Paused for 7 days from 10 Mar (R-PAUSE-1..3): Home shows one line and [Resume]; nothing is presumed. */
export const PAUSED: JourneyState = journeyState(GREEN_NEW_USER, {
  today: asLocalDay('2027-03-12'),
  dayStatus: { '2027-03-05': 'drank', '2027-03-06': 'af', '2027-03-07': 'af', '2027-03-08': 'af', '2027-03-09': 'af' },
  thisStretchDays: 4,
  pendingDays: 0,
  completedStretchDays: 4,
  chapters: [{ startDay: DAY0, endDay: null, confirmedDays: 4 }],
  hoursSinceLastDrink: null,
  longestStretchDays: 4,
  allTogetherAfDays: 4,
  goalDaysTotal: 4,
  showUpDays: 5,
  last30: { goalMet: 4, af: 4, drank: 0, unknown: 26 },
  roots: 26,
  stage: 2,
  marks: 2,
  bondXp: 25,
  earned: { rootsForToday: 0, cap: 6, doneForToday: false },
  trailStructures: ['door_lantern', 'sprouting_planter'],
  flags: { paused: true, pausedUntil: asIsoInstant('2027-03-17T09:00:00.000Z') },
});

export const BREAK_GOAL: Goal = { mode: 'break', lengthDays: 30, startDay: DAY0, endsOn: asLocalDay('2027-04-04') };
/** Day 12 of a 30-day break, checked in every morning, nothing to confirm. */
export const MID_BREAK: JourneyState = journeyState(GREEN_NEW_USER, {
  today: asLocalDay('2027-03-17'),
  goal: BREAK_GOAL,
  dayStatus: Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`2027-03-${String(6 + i).padStart(2, '0')}`, 'af' as const])),
  thisStretchDays: 11,
  pendingDays: 0,
  completedStretchDays: 11,
  chapters: [{ startDay: DAY0, endDay: null, confirmedDays: 11 }],
  hoursSinceLastDrink: null,
  longestStretchDays: 11,
  allTogetherAfDays: 11,
  goalDaysTotal: 11,
  showUpDays: 12,
  last30: { goalMet: 11, af: 11, drank: 0, unknown: 19 },
  roots: 70,
  stage: 2,
  marks: 3,
  bondXp: 95,
  bondLevel: 2,
  earned: { rootsForToday: 5, cap: 6, doneForToday: false },
  trailStructures: ['door_lantern', 'sprouting_planter', 'sunrise_window'],
});

export const CUT_BACK_GOAL: Goal = { mode: 'cut_back', weeklyBudgetGrams: 112, dryDaysPerWeek: 3, perOccasionCapGrams: 28, weekStartsOn: 1 };
/**
 * Spec 5.8, Example 5, on the Saturday morning of the week (Mon 8 - Sun 14 Mar 2027): 70 g used of 112 g,
 * three dry days, Thursday over the cap. Evaluated plan (no flags).
 */
export const CUT_BACK_WEEK: JourneyState = journeyState(GREEN_NEW_USER, {
  today: asLocalDay('2027-03-13'),
  goal: CUT_BACK_GOAL,
  dayStatus: { '2027-03-08': 'af', '2027-03-09': 'drank', '2027-03-10': 'af', '2027-03-11': 'drank', '2027-03-12': 'af' },
  chapters: [
    { startDay: asLocalDay('2027-03-08'), endDay: asLocalDay('2027-03-09'), confirmedDays: 1 },
    { startDay: asLocalDay('2027-03-10'), endDay: asLocalDay('2027-03-11'), confirmedDays: 1 },
    { startDay: asLocalDay('2027-03-12'), endDay: null, confirmedDays: 1 },
  ],
  thisStretchDays: 1,
  pendingDays: 0,
  completedStretchDays: 1,
  hoursSinceLastDrink: null,
  longestStretchDays: 1,
  allTogetherAfDays: 3,
  onPlanRun: 1,
  longestOnPlanRun: 3,
  goalDaysTotal: 4,
  showUpDays: 6,
  last30: { goalMet: 4, af: 3, drank: 2, unknown: 25 },
  roots: 26,
  stage: 2,
  marks: 2,
  bondXp: 30,
  earned: { rootsForToday: 5, cap: 6, doneForToday: false },
  week: { budgetGrams: 112, usedGrams: 70, dryDays: 3, dryDaysTarget: 3, evaluated: true },
  trailStructures: ['door_lantern', 'sprouting_planter'],
  // R-FLAG-5 (i): Friday's dry day follows a drinking day, and 3 or more of the 7 days before it are drinking or unreported.
  flags: { stopStart: asLocalDay('2027-03-12') },
});

/** The day after a reported drink in alcohol-free mode: soft landing for 72 h (R-SL-1). */
export const SOFT_LANDING: JourneyState = journeyState(MID_BREAK, {
  goal: { mode: 'alcohol_free' },
  dayStatus: { ...MID_BREAK.dayStatus, '2027-03-16': 'drank' },
  chapters: [
    { startDay: DAY0, endDay: asLocalDay('2027-03-16'), confirmedDays: 10 },
    { startDay: asLocalDay('2027-03-17'), endDay: null, confirmedDays: 0 },
  ],
  thisStretchDays: 0,
  completedStretchDays: 0,
  flags: { softLandingUntil: asIsoInstant('2027-03-19T22:30:00.000Z') },
});

/** A crisis card was shown an hour ago and not cleared (R-FLAG-3). */
export const CRISIS_ACTIVE: JourneyState = journeyState(GREEN_NEW_USER, { flags: { crisisActiveUntil: asIsoInstant('2027-03-07T19:00:00.000Z') } });

/**
 * The log behind GREEN_NEW_USER (spec 5.8, Example 1, up to Sat 6 Mar 20:00): safety check and first win,
 * goal, last drink yesterday, hatch, and the first check-in "No alcohol so far" with its grants. It is what
 * `createFakePorts()` starts with, so that an "onboarded" fake is onboarded by every measure
 * (`onboardingStage` is 'done', `useRootGate()` says 'app'). Ids are testId(9001...) and `seq` runs from 1.
 * The last event is onboarding marking the door lantern as seen (`JourneyCommands.markCeremonySeen`): the
 * first-check-in step is where that lantern is lit, so Home does not offer the `trail:1` ceremony again.
 * (The real store also appends `high_water` events; a fixture log needs none, the derive is the same.)
 */
export const ONBOARDED_EVENTS: readonly JourneyEvent[] = (() => {
  const batches: { at: string; drafts: EventDraft[] }[] = [
    { at: '2027-03-06T19:52:00.000Z', drafts: [
      { type: 'safety_check_completed', answers: GREEN_ANSWERS, outcome: GREEN_OUTCOME },
      { type: 'grant', ledger: 'roots', amount: 2, reason: 'first_win', key: grantKey.firstWin() },
    ] },
    { at: '2027-03-06T19:53:00.000Z', drafts: [{ type: 'goal_set', goal: { mode: 'alcohol_free' } }] },
    { at: '2027-03-06T19:54:00.000Z', drafts: [{ type: 'journey_started', lastDrink: { kind: 'day', day: asLocalDay('2027-03-05') } }] },
    { at: '2027-03-06T19:56:00.000Z', drafts: [
      { type: 'keepsake_added', keepsake: { id: testId(9100), kind: 'day_we_met', ref: keepsakeRef.day_we_met(), title: KEEPSAKE_TITLES.day_we_met, day: DAY0, tally: 1 } },
    ] },
    { at: '2027-03-06T19:58:00.000Z', drafts: [
      { type: 'day_reported', forDay: DAY0, status: 'af', grams: null, planned: null, drinkingNow: false, approximate: false, provisional: true, source: 'check_in' },
      { type: 'check_in', forDay: DAY0, mood: null, craving: null, noteId: null },
      { type: 'grant', ledger: 'roots', amount: 2, reason: 'check_in', key: grantKey.checkIn(DAY0) },
      { type: 'grant', ledger: 'bond', amount: 5, reason: 'bond_check_in', key: grantKey.bondDaily('bond_check_in', DAY0) },
    ] },
    { at: '2027-03-06T19:59:00.000Z', drafts: [{ type: 'ceremony_seen', ceremonyId: ceremonyId.trail(1) }] },
  ];
  const events: JourneyEvent[] = [];
  for (const batch of batches) {
    for (const draft of batch.drafts) {
      const seq = events.length + 1;
      events.push({ ...draft, id: testId(9000 + seq), seq, at: asIsoInstant(batch.at), tz: TEST_ZONE, tzOffsetMin: TEST_OFFSET_MIN, day: DAY0, v: 1 } as JourneyEvent);
    }
  }
  return events;
})();

export const JOURNEY_FIXTURES = {
  greenNewUser: GREEN_NEW_USER,
  redTierQuietWindow: RED_TIER_QUIET_WINDOW,
  paused: PAUSED,
  midBreak: MID_BREAK,
  cutBackWeek: CUT_BACK_WEEK,
  softLanding: SOFT_LANDING,
  crisisActive: CRISIS_ACTIVE,
} as const;

// ---------- store values ----------
export const FIXTURE_PET: Pet = {
  species: 'cairnlet',
  name: 'Pebb',
  seed: 123456789,
  hatchedAt: T0,
  wearing: [],
  display: [null, null, null],
  lastChangedOn: null,
};

export const FIXTURE_SETTINGS: Settings = {
  country: 'GB',
  subRegion: null,
  units: UNIT_SYSTEMS.GB,
  rolloverHour: 4,
  heroCounter: 'default',
  hideStretch: false,
  theme: 'light',
  calmVisuals: false,
  haptics: true,
  pacerHaptics: true,
  appLock: false,
  biometric: false,
  nickname: null,
  notifications: DEFAULT_NOTIFICATION_PREFS,
  lastOpenedAt: T0,
  lastBackupAt: null,
};

export const FIXTURE_CONSENTS: Consents = {
  ageGate: { passedAt: T0, eligibleFrom: { p19: null, p21: null } },
  ai: { granted: false, at: null, provider: 'Anthropic', noticeVersion: AI_NOTICE_VERSION },
  outcomePing: { granted: false, at: null },
};

export const FIXTURE_GATE: GateState = {
  ageGate: 'passed',
  at: T0,
  recheckPending: false,
  minorSignalAt: [],
  aiPermanentlyOff: false,
  platformSignal: 'not_required',
};

export const FIXTURE_REASON: Reason = { id: testId(101), text: 'I want my mornings back', createdAt: T0 };
export const FIXTURE_SUPPORTER: Supporter = { id: testId(102), label: 'my sister', phone: '555-0142', prefers: 'text' };
export const FIXTURE_PLAN: IfThenPlan = {
  id: testId(103),
  trigger: 'time_of_day',
  ifText: 'it gets to six on a Friday',
  thenText: 'I put the kettle on and call someone',
  tonightFor: null,
  createdAt: T0,
  active: true,
};

// ---------- registry (FICTIONAL numbers; never shown to a user) ----------
function entry(id: string, kind: ResourceEntry['kind'], name: string, call: string | null, extra: Partial<ResourceEntry> = {}): ResourceEntry {
  return {
    id,
    kind,
    name,
    call,
    sms: null,
    textRelay: null,
    url: null,
    free: null,
    alwaysOpen: false,
    hours: '',
    subRegions: null,
    note: null,
    lastVerifiedOn: null,
    verifiedBy: null,
    source: 'test fixture',
    ...extra,
  };
}
/** Entry ids are unique across the whole registry, as a real registry's are: one directory entry per region. */
const directory = (country: string): ResourceEntry =>
  entry(`${country.toLowerCase()}-directory`, 'directory', 'Test helpline directory', null, { url: 'https://example.invalid/helplines' });

/**
 * A registry with every kind in GB, the gaps the spec expects elsewhere (no urgent advice in US, no alcohol
 * helpline or violence line in CA and AU, no youth line in CA and AU, where the crisis line stands in), a
 * provincial entry in CA, and nothing but a directory in ZZ, so every fallback of 10.11 can be exercised.
 */
export const TEST_REGISTRY: Registry = {
  version: 1,
  issuedAt: asIsoInstant('2027-01-01T00:00:00.000Z'),
  regions: {
    US: [
      entry('us-emergency', 'emergency', 'Test emergency (US)', '555-0100', { free: true, alwaysOpen: true }),
      entry('us-crisis', 'crisis_line', 'Test crisis line (US)', '555-0101', { sms: '555-0101', free: true, alwaysOpen: true }),
      entry('us-alcohol', 'alcohol_helpline', 'Test alcohol helpline (US)', '555-0102', { free: true, alwaysOpen: true }),
      entry('us-violence', 'violence', 'Test violence line (US)', '555-0103'),
      entry('us-youth', 'youth', 'Test youth line (US)', '555-0104', { sms: '555-0104' }),
      entry('us-finder', 'treatment_finder', 'Test treatment finder (US)', null, { url: 'https://example.invalid/us/treatment' }),
      directory('US'),
    ],
    GB: [
      entry('gb-emergency', 'emergency', 'Test emergency (GB)', '555-0110', { free: true, alwaysOpen: true }),
      entry('gb-crisis', 'crisis_line', 'Test crisis line (GB)', '555-0111', { free: true, alwaysOpen: true }),
      entry('gb-alcohol', 'alcohol_helpline', 'Test alcohol helpline (GB)', '555-0112', { free: false, hours: 'Weekdays 9am-8pm, weekends 11am-4pm' }),
      entry('gb-alcohol-sct', 'alcohol_helpline', 'Test alcohol helpline (Scotland)', '555-0113', { free: true, subRegions: ['GB-SCT'], hours: 'Every day 8am-11pm' }),
      entry('gb-urgent', 'urgent_advice', 'Test urgent advice (GB)', '555-0114', { free: true, alwaysOpen: true }),
      entry('gb-violence', 'violence', 'Test violence line (GB)', '555-0115', { free: true, alwaysOpen: true }),
      entry('gb-youth', 'youth', 'Test youth line (GB)', '555-0116', { free: true }),
      directory('GB'),
    ],
    CA: [
      entry('ca-emergency', 'emergency', 'Test emergency (CA)', '555-0120', { free: true, alwaysOpen: true }),
      entry('ca-crisis', 'crisis_line', 'Test crisis line (CA)', '555-0121', { sms: '555-0121', free: true, alwaysOpen: true }),
      entry('ca-alcohol-on', 'alcohol_helpline', 'Test alcohol helpline (Ontario)', '555-0122', { subRegions: ['CA-ON'] }),
      directory('CA'),
    ],
    AU: [
      entry('au-emergency', 'emergency', 'Test emergency (AU)', '555-0130', { free: true, alwaysOpen: true }),
      entry('au-crisis', 'crisis_line', 'Test crisis line (AU)', '555-0131', { sms: '555-0132', alwaysOpen: true }),
      entry('au-alcohol', 'alcohol_helpline', 'Test alcohol helpline (AU)', '555-0133', { free: true, alwaysOpen: true }),
      entry('au-urgent', 'urgent_advice', 'Test urgent advice (AU)', '555-0134'),
      directory('AU'),
    ],
    ZZ: [directory('ZZ')],
  },
};
