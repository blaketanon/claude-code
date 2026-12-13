// Route constants and typed builders for every route in spec section 6. Features navigate with
// `router.push(ROUTES.x)` and never import each other. Pure: no react, react-native or expo import.
//
// Every value is a string literal (or a template-literal type), which is what expo-router's typed routes
// accept. Dynamic segments are encoded by the builders; read them back with `useLocalSearchParams()`.
import type { BodyCheckOwed, StoppingNowRuleContext } from './ports/rules';
import type { SafetyTemplateId, TemplateRef } from './safetyCards';
import type { OnboardingStage, RootGate } from './selectors';
import type { EventOf, SafetyAnswers, SosTool, UiIntent } from './types';

// ---------------------------------------------------------------------------------------------------
// Topic and step lists
// ---------------------------------------------------------------------------------------------------

/** `/onboarding/safety/[step]`: S3-S10, one forced question per screen (3.1 step 5, 10.2). S1 and S2 are on `/onboarding/pattern`. */
export const SAFETY_STEPS = ['3', '4', '5', '6', '7', '8', '9', '10'] as const;
export type SafetyStep = (typeof SAFETY_STEPS)[number];
/** The `SafetyAnswers` field each step fills. */
export const SAFETY_STEP_FIELDS = {
  '3': 'morningDrink',
  '4': 'symptomsWithout',
  '5': 'pastSevereWithdrawal',
  '6': 'sedativeOrOpioidUse',
  '7': 'seizureCondition',
  '8': 'pregnantOrTrying',
  '9': 'liverDisease',
  '10': 'interactingMedicine',
} as const satisfies Record<SafetyStep, keyof SafetyAnswers>;

/**
 * `/help/[topic]` (6.4): each topic is a signed template of 10.6 / 10.7. The values are the ids the spec
 * writes; two of them (`safety.tonight`, `safety.stopping_now`) have variants, so a screen never passes a
 * value from this map to `SafetyKit.template` directly: it calls `helpTopicTemplateId(topic, context)`
 * (./safetyCards.ts), which always returns a member of SAFETY_TEMPLATE_IDS.
 */
export const HELP_TOPICS = [
  'suicide',
  'poisoning',
  'drinking-now',
  'driving',
  'unsafe-at-home',
  'someone-else',
  'before-you-stop',
  'stopping-now',
  'pregnancy',
  'under-18',
] as const;
export type HelpTopic = (typeof HELP_TOPICS)[number];
export const HELP_TOPIC_TEMPLATES = {
  suicide: 'crisis.self_harm',
  poisoning: 'crisis.poisoning',
  'drinking-now': 'safety.tonight',
  driving: 'crisis.drink_driving',
  'unsafe-at-home': 'crisis.unsafe',
  'someone-else': 'crisis.someone_else',
  'before-you-stop': 'safety.before_you_stop',
  'stopping-now': 'safety.stopping_now',
  pregnancy: 'help.pregnancy',
  'under-18': 'crisis.minor',
} as const satisfies Record<HelpTopic, TemplateRef>;

/** `/sos/[tool]` (3.3 step 4): one screen per tool. */
export const SOS_TOOL_SLUGS = ['ride_wave', 'delay', 'reasons', 'reach_person', 'play_forward', 'halt', 'leave_situation'] as const satisfies readonly SosTool[];

/** `/kit/learn/[topic]`: the signposting pack (11.7) ... */
export const KIT_LEARN_TOPICS = ['before-you-stop', 'talking-to-a-doctor', 'if-seeing-a-doctor-is-hard', 'medicines-exist', 'find-support'] as const;
export type KitLearnTopic = (typeof KIT_LEARN_TOPICS)[number];
/** The safety template each signposting topic draws (10.7, 11.7). Read it through `learnTopicTemplateId`. */
export const LEARN_TOPIC_TEMPLATES = {
  'before-you-stop': 'safety.before_you_stop',
  'talking-to-a-doctor': 'learn.talking_to_a_doctor',
  'if-seeing-a-doctor-is-hard': 'learn.if_seeing_a_doctor_is_hard',
  'medicines-exist': 'learn.medicines_exist',
  'find-support': 'learn.find_support',
} as const satisfies Record<KitLearnTopic, SafetyTemplateId>;
/** ... and the twelve weekly skill cards (11.6), in week order. `slug` names both the route segment and `content/skills/{slug}.json`. */
export const SKILL_CARDS = [
  { week: 1, slug: 'urges-are-waves', title: 'Urges are waves' },
  { week: 2, slug: 'if-then-plans', title: 'If-then plans' },
  { week: 3, slug: 'saying-no-without-a-speech', title: 'Saying no without a speech' },
  { week: 4, slug: 'the-first-weeks', title: 'The first weeks: sleep and mood' },
  { week: 5, slug: 'halt', title: 'HALT' },
  { week: 6, slug: 'planning-a-tricky-evening', title: 'Planning a tricky evening' },
  { week: 7, slug: 'talking-to-your-doctor', title: 'Talking to your doctor' },
  { week: 8, slug: 'whos-in-your-corner', title: "Who's in your corner" },
  { week: 9, slug: 'play-it-forward', title: 'Play it forward' },
  { week: 10, slug: 'when-a-plan-slips', title: 'When a plan slips' },
  { week: 11, slug: 'rest-counts', title: 'Rest counts' },
  { week: 12, slug: 'looking-back-at-your-reasons', title: 'Looking back at your reasons' },
] as const;
export type SkillCardSlug = (typeof SKILL_CARDS)[number]['slug'];
export type LearnTopic = KitLearnTopic | SkillCardSlug;
export const LEARN_TOPICS: readonly LearnTopic[] = [...KIT_LEARN_TOPICS, ...SKILL_CARDS.map((card) => card.slug)];

/** `/kit` sections (6.4): coping tools (the SOS tools), My reasons, Plans, People, My safety plan, Learn. */
export const KIT_SECTIONS = ['tools', 'reasons', 'plans', 'people', 'safety-plan', 'learn'] as const;
/** The ten `/settings/*` routes (6.4). The rows of the You tab are YOU_ROWS below: there are eleven. */
export const SETTINGS_SECTIONS = ['goal', 'safety-check', 'companion', 'notifications', 'privacy', 'ai', 'lock', 'appearance', 'backup', 'about'] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

type StoppingNowContext = EventOf<'stopping_now_seen'>['context'];
type BodyCheckContext = EventOf<'body_check'>['context'];
/** `/tonight` variants (10.7): the withdrawal-risk variant is shown whenever `risk.withdrawalRisk` is set. */
export type TonightVariant = 'standard' | 'withdrawal_risk';

// ---------------------------------------------------------------------------------------------------
// ROUTES
// ---------------------------------------------------------------------------------------------------

/** '' or '?a=b&c=d': the only suffix expo-router's typed routes accept after a static route. */
export type QuerySuffix = '' | `?${string}`;
function query(params: Record<string, string | number | undefined>): QuerySuffix {
  const parts = Object.entries(params)
    .filter((entry): entry is [string, string | number] => entry[1] !== undefined)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  return parts.length > 0 ? `?${parts.join('&')}` : '';
}

/**
 * The safety check and the three-choices screen are owned by feature-onboarding but are also opened AFTER
 * onboarding (10.4 "at onboarding or later", R-TRI-8, R-FLAG-8). The caller says so with these options;
 * with none of them the screen is the onboarding step and continues along ONBOARDING_ORDER.
 *
 * Retake (`mode: 'retake'`): opened from `/settings/safety-check`, Help's [Retake the safety check], the weekly
 * review (a switch to alcohol-free or break, the 90-day re-ask) and after an import. feature-onboarding
 * carries `mode` and `returnTo` through `pattern` -> `safety(3..10)` -> `safetyResult`, calls
 * `commands.completeSafetyCheck` once, shows the result cards WITHOUT the first-win card, and ends with
 * `router.replace(returnTo ?? ROUTES.tabs.home)`. It never continues to `/onboarding/goal`.
 * ONE EXCEPTION: when the goal mode in force is no longer in the new `outcome.allowedModes` (a cut-back plan
 * after an answer that sets `noDrinkingTargets`, R-TRI-6 / R-CB-5), the flow ends with
 * `router.replace(ROUTES.settings.goal)` instead, so the user chooses among the modes still offered; nothing
 * is changed for them, and until they choose the old plan is simply not measured (`JourneyState.week` null).
 * A retake always asks S2 again when S1 is not "None": a stored `typicalDayGrams: 'not_asked'` beside any
 * other S1 is read by triage as a non-answer (amber at least), never as green.
 */
export interface RetakeOptions {
  mode?: 'retake';
  /** A route string built from ROUTES; where the flow returns when it ends. Default: Home. */
  returnTo?: string;
}
/**
 * The three choices outside onboarding (`returnTo` given): opened by `/settings/goal`, the weekly review and
 * `/break-complete` when a withdrawal-risk user picks alcohol-free or a break (`reason: 'goal_change'`,
 * the default), and by Home's clinician-first card when the flag was set while already stopping
 * (`reason: 'flag_set'`, R-FLAG-8; `goal` is then the current mode). feature-onboarding's screen calls
 * `commands.recordStoppingChoice({ choice, chosenGoal })` and then:
 *   - 'goal_change', choice 1 (talk first): `router.replace(returnTo)`;
 *   - 'goal_change', choice 2 or 3: `router.replace(ROUTES.stoppingNow(choice 2 ? 'clinician_plan' : 'chose_to_stop', { returnTo }))`;
 *   - 'flag_set', any choice: the same with context 'flag_set_while_stopped' when `flags.bodyCheckWatch` is
 *     true afterwards, else `router.replace(returnTo)`.
 * `/stopping-now` (feature-home) shows the screen and the stop_moment body check (the default `check` of a
 * showing with a context) and ends with `router.replace(returnTo ?? ROUTES.tabs.home)`. A break without
 * `lengthDays` uses the current break's length ('flag_set') or 30.
 */
export interface StoppingChoiceOptions {
  goal: 'alcohol_free' | 'break';
  lengthDays?: 7 | 14 | 30 | 90;
  reason?: 'goal_change' | 'flag_set';
  returnTo?: string;
}

export const ROUTES = {
  // ---- 6.2 onboarding (in order of 3.1) ----
  onboarding: {
    welcome: '/onboarding/welcome',
    restore: '/onboarding/restore',
    ageRegion: '/onboarding/age-region',
    under18: '/onboarding/under-18',
    about: '/onboarding/about',
    /** S1 and S2. See RetakeOptions. */
    pattern: (options?: RetakeOptions) => `/onboarding/pattern${query({ mode: options?.mode, returnTo: options?.returnTo })}` as const,
    safety: (step: SafetyStep, options?: RetakeOptions) =>
      `/onboarding/safety/${step}${query({ mode: options?.mode, returnTo: options?.returnTo })}` as const,
    safetyResult: (options?: RetakeOptions) => `/onboarding/safety-result${query({ mode: options?.mode, returnTo: options?.returnTo })}` as const,
    goal: '/onboarding/goal',
    /** The three choices (10.4). No options: the onboarding step. See StoppingChoiceOptions. */
    stoppingChoice: (options?: StoppingChoiceOptions) =>
      `/onboarding/stopping-choice${query({ goal: options?.goal, lengthDays: options?.lengthDays, reason: options?.reason, returnTo: options?.returnTo })}` as const,
    goalDetail: '/onboarding/goal-detail',
    lastDrink: '/onboarding/last-drink',
    stoppingNow: '/onboarding/stopping-now',
    choose: '/onboarding/choose',
    hatch: '/onboarding/hatch',
    meet: '/onboarding/meet',
    firstCheckIn: '/onboarding/first-check-in',
    notifyPrimer: '/onboarding/notify-primer',
  },

  // ---- 6.3 tabs: Home, Journey, [centre button "I need a moment" -> sos], Talk, You ----
  tabs: {
    /**
     * File `(tabs)/index`. The group is named on purpose: the shell's `app/index.tsx` also answers '/', and
     * expo-router resolves a bare '/' to that root index (a deep link and `router.replace('/')` from a flow
     * screen both land there), while '/(tabs)' always reaches Home. Never navigate to '/'.
     */
    home: '/(tabs)',
    journey: '/journey',
    talk: '/talk',
    you: '/you',
  },

  // ---- 6.4 flows and detail routes ----
  checkIn: '/check-in',
  /**
   * The "If you're stopping now" screen (10.4), in one of two forms.
   * WITH `context` it is a RULE-DRIVEN showing (R-BC-2, the 10.4 repeat, straight after stopping choice 2 or
   * 3): the first line is `stoppingNowTemplateId(context)`; on [I understand] the screen calls
   * `commands.recordStoppingNowSeen(context)` and then runs the body check named by `check`: 'stop_moment'
   * (the default), 'watch', or 'none' for the repeat when no check is owed. It ends with
   * `router.replace(returnTo ?? ROUTES.tabs.home)`. Build this route with `bodyCheckRoute(owed)`.
   * WITHOUT `context` it is a REFERENCE view (Help, a deep link): the wording of
   * `stoppingNowReferenceTemplateId`, NO `stopping_now_seen` event and no body check, so reading it can never
   * use up the 7-day allowance or cancel the one repeat; [I understand] goes back. (The body check stays one
   * tap away in the Help sheet, R-BC-3.)
   */
  stoppingNow: (context?: StoppingNowContext, options?: { check?: 'stop_moment' | 'watch' | 'none'; returnTo?: string }) =>
    `/stopping-now${query({ context, check: options?.check, returnTo: options?.returnTo })}` as const,
  /** The body check alone (10.5). `context` is what `recordBodyCheck` logs ('help' when omitted); it ends with `router.replace(returnTo)` or goes back. */
  bodyCheck: (context?: BodyCheckContext, options?: { returnTo?: string }) =>
    `/body-check${query({ context, returnTo: options?.returnTo })}` as const,
  /** Section 5.3. `forDay` is the drinking day the flow is about. */
  lapse: (forDay?: string) => `/lapse${query({ forDay })}` as const,
  /**
   * The Tonight card as a screen (10.7). WHOEVER NAVIGATES HERE RECORDS FIRST: see "Who records the Tonight
   * card" in ./ports/journey.ts. `/tonight` and `/help/drinking-now` themselves never record anything.
   */
  tonight: '/tonight',
  ageRecheck: '/age-recheck',
  /** `id` is a ceremony id such as 'stretch:2027-03-06:7' or 'trail:30' (see ceremonyId in constants.ts). */
  ceremony: (id: string) => `/ceremony/${encodeURIComponent(id)}` as `/ceremony/${string}`,
  breakComplete: '/break-complete',
  sos: '/sos',
  /** `minutes` is only read by ride_wave (3, 5 or 10). */
  sosTool: (tool: SosTool, options?: { minutes?: 3 | 5 | 10 }) => `/sos/${tool}${query({ minutes: options?.minutes })}` as const,
  help: '/help',
  helpSigns: '/help/signs',
  helpTopic: (topic: HelpTopic) => `/help/${topic}` as const,
  helpShowSomeone: '/help/show-someone',
  reflect: '/reflect',
  welcomeBack: '/welcome-back',
  catchUp: '/catch-up',
  kit: '/kit',
  /** `mode: 'read'` is the read view the `offer_reasons` chip opens (9.4). */
  kitReasons: (options?: { mode?: 'read' | 'edit' }) => `/kit/reasons${query({ mode: options?.mode })}` as const,
  kitPlans: '/kit/plans',
  /** `id` is a plan id. */
  kitPlan: (id: string) => `/kit/plans/${encodeURIComponent(id)}` as `/kit/plans/${string}`,
  /** A new if-then plan (`offer_plan`); `tonight: true` opens it as tonight's plan (5.7). */
  kitPlanNew: (options?: { tonight?: boolean }) => `/kit/plans/new${query({ tonight: options?.tonight ? 1 : undefined })}` as const,
  /** `returnTo` is where [Add a person] came from, so the screen can go back to it (3.3 step 3). */
  kitPeople: (options?: { returnTo?: string }) => `/kit/people${query({ returnTo: options?.returnTo })}` as const,
  kitSafetyPlan: '/kit/safety-plan',
  kitLearn: (topic: LearnTopic) => `/kit/learn/${topic}` as const,
  haven: '/haven',
  shelf: '/shelf',
  /** `id` is a keepsake id. */
  shelfItem: (id: string) => `/shelf/${encodeURIComponent(id)}` as `/shelf/${string}`,
  memory: '/memory',
  aiConsent: '/ai-consent',
  settings: {
    goal: '/settings/goal',
    safetyCheck: '/settings/safety-check',
    companion: '/settings/companion',
    notifications: '/settings/notifications',
    privacy: '/settings/privacy',
    ai: '/settings/ai',
    lock: '/settings/lock',
    appearance: '/settings/appearance',
    backup: '/settings/backup',
    about: '/settings/about',
    /** "Report a safety problem" (10.13): the About screen opened on its report form. The Help sheet's row goes here (shown only at the app gate). */
    aboutReport: '/settings/about?report=1',
  },
  lock: '/lock',
  recovery: '/recovery',
  devRig: '/dev/rig',
  /** The wave-0 pet-rig spike (14.3). Not a product screen: see DEV_ROUTE_FILES. */
  devSpike: '/dev/spike',
} as const;

/**
 * Where to go for what `safetyRules.bodyCheckDue` owes, or null when nothing is owed. The one place that
 * turns a `BodyCheckOwed` into a route, so no caller returns early on `due === null` and misses the repeat:
 *   screen owed   `/stopping-now?context=..&check=stop_moment|watch|none` (records the showing, then the check)
 *   check only    `/body-check?context=stop_moment|watch`
 */
export function bodyCheckRoute(owed: BodyCheckOwed, options?: { returnTo?: string }): string | null {
  if (owed.showStoppingNowScreen && owed.stoppingNowContext !== null) {
    const context: StoppingNowRuleContext = owed.stoppingNowContext;
    return ROUTES.stoppingNow(context, { check: owed.due ?? 'none', returnTo: options?.returnTo });
  }
  if (owed.due !== null) return ROUTES.bodyCheck(owed.due, { returnTo: options?.returnTo });
  return null;
}

/** Query parameter names used by the builders above. */
export const ROUTE_PARAMS = {
  context: 'context',
  /** `/stopping-now`: 'stop_moment' | 'watch' | 'none' (which body check follows a rule-driven showing). */
  check: 'check',
  forDay: 'forDay',
  minutes: 'minutes',
  /** `/kit/reasons`: 'read' | 'edit'. The safety-check routes: 'retake'. */
  mode: 'mode',
  tonight: 'tonight',
  returnTo: 'returnTo',
  /** `/onboarding/stopping-choice`: the mode being chosen ('alcohol_free' | 'break'). */
  goal: 'goal',
  lengthDays: 'lengthDays',
  /** `/onboarding/stopping-choice`: 'goal_change' | 'flag_set'. */
  reason: 'reason',
  /** `/settings/about`: '1' opens the "Report a safety problem" form. */
  report: 'report',
} as const;

/**
 * The rows of the You tab, in the order of 6.3: Goal and plan, Safety check, Companion, Memory,
 * Notifications, Privacy and data, AI replies, Discretion and lock, Appearance and accessibility, Backup,
 * Help and About. `id` is also the test id suffix (`TEST_IDS.settings.row(id)`).
 */
export const YOU_ROWS = [
  { id: 'goal', route: ROUTES.settings.goal },
  { id: 'safety-check', route: ROUTES.settings.safetyCheck },
  { id: 'companion', route: ROUTES.settings.companion },
  { id: 'memory', route: ROUTES.memory },
  { id: 'notifications', route: ROUTES.settings.notifications },
  { id: 'privacy', route: ROUTES.settings.privacy },
  { id: 'ai', route: ROUTES.settings.ai },
  { id: 'lock', route: ROUTES.settings.lock },
  { id: 'appearance', route: ROUTES.settings.appearance },
  { id: 'backup', route: ROUTES.settings.backup },
  { id: 'about', route: ROUTES.settings.about },
] as const;
export type YouRowId = (typeof YOU_ROWS)[number]['id'];
/** `/kit/plans/[id]` with this id is the new-plan editor. */
export const NEW_PLAN_ID = 'new';

/** Onboarding screens in the order of 3.1. Conditional ones are marked; `under18` and `restore` are side exits. */
export const ONBOARDING_ORDER = [
  { route: ROUTES.onboarding.welcome, when: 'always' },
  { route: ROUTES.onboarding.ageRegion, when: 'always' },
  { route: ROUTES.onboarding.about, when: 'always' },
  { route: ROUTES.onboarding.pattern(), when: 'always' },
  { route: '/onboarding/safety/[step]', when: 'always' },
  { route: ROUTES.onboarding.safetyResult(), when: 'always' },
  { route: ROUTES.onboarding.goal, when: 'always' },
  { route: ROUTES.onboarding.stoppingChoice(), when: 'withdrawalRisk and the chosen mode is alcohol_free or break (10.4)' },
  { route: ROUTES.onboarding.goalDetail, when: 'the chosen mode is break or cut_back' },
  { route: ROUTES.onboarding.lastDrink, when: 'always' },
  { route: ROUTES.onboarding.stoppingNow, when: 'bodyCheckWatch is true after the last-drink answer, and the answer was not "today" (R-FLAG-5)' },
  { route: ROUTES.onboarding.choose, when: 'always' },
  { route: ROUTES.onboarding.hatch, when: 'always' },
  { route: ROUTES.onboarding.meet, when: 'always' },
  { route: ROUTES.onboarding.firstCheckIn, when: 'always' },
  { route: ROUTES.onboarding.notifyPrimer, when: 'intoxicatedUntil is not active' },
] as const;

/**
 * What tapping an offer chip does (9.4 "Client-side effect on tap"). `offer_reach_out` opens the
 * reach-a-person sheet through the UI bus; the user makes any call.
 */
export const INTENT_TARGETS: Record<UiIntent, { route: string } | { overlay: 'reach_person' } | null> = {
  none: null,
  offer_breathing: { route: ROUTES.sosTool('ride_wave', { minutes: 3 }) },
  offer_sos: { route: ROUTES.sos },
  offer_reasons: { route: ROUTES.kitReasons({ mode: 'read' }) },
  offer_reach_out: { overlay: 'reach_person' },
  offer_plan: { route: ROUTES.kitPlanNew() },
  offer_checkin: { route: ROUTES.checkIn },
  offer_safety_plan: { route: ROUTES.kitSafetyPlan },
};

/** Where each skill card's button goes (11.6 table). null = the exercise runs inside the card ("Three breaths"). */
export const SKILL_CARD_TARGETS: Record<SkillCardSlug, readonly string[] | null> = {
  'urges-are-waves': [ROUTES.sosTool('ride_wave')],
  'if-then-plans': [ROUTES.kitPlanNew()],
  'saying-no-without-a-speech': [ROUTES.sosTool('leave_situation')],
  'the-first-weeks': [ROUTES.helpSigns],
  halt: [ROUTES.sosTool('halt')],
  'planning-a-tricky-evening': [ROUTES.kitPlanNew({ tonight: true })],
  'talking-to-your-doctor': [ROUTES.kitLearn('talking-to-a-doctor')],
  'whos-in-your-corner': [ROUTES.kitPeople(), ROUTES.kitLearn('find-support')],
  'play-it-forward': [ROUTES.sosTool('play_forward')],
  'when-a-plan-slips': [ROUTES.kitPlans],
  'rest-counts': null,
  'looking-back-at-your-reasons': [ROUTES.kitReasons()],
};

// ---------------------------------------------------------------------------------------------------
// The route table: one row per route file under mobile/src/app/
// ---------------------------------------------------------------------------------------------------

export interface RouteRow {
  /** expo-router pattern, as section 6 writes it. */
  pattern: string;
  /** File under mobile/src/app/ (a one-line re-export of a feature screen). */
  file: string;
  /** A concrete URL that reaches the route (used by "Help button on every route" tests). */
  sample: string;
  /** Module that owns the file (14.2). */
  owner: 'feature-onboarding' | 'feature-home' | 'feature-lapse' | 'feature-sos-help-kit' | 'feature-journey' | 'feature-talk' | 'feature-settings' | 'pet-renderer';
}

export const ROUTE_TABLE: readonly RouteRow[] = [
  { pattern: '/onboarding/welcome', file: 'onboarding/welcome.tsx', sample: ROUTES.onboarding.welcome, owner: 'feature-onboarding' },
  { pattern: '/onboarding/restore', file: 'onboarding/restore.tsx', sample: ROUTES.onboarding.restore, owner: 'feature-onboarding' },
  { pattern: '/onboarding/age-region', file: 'onboarding/age-region.tsx', sample: ROUTES.onboarding.ageRegion, owner: 'feature-onboarding' },
  { pattern: '/onboarding/under-18', file: 'onboarding/under-18.tsx', sample: ROUTES.onboarding.under18, owner: 'feature-onboarding' },
  { pattern: '/onboarding/about', file: 'onboarding/about.tsx', sample: ROUTES.onboarding.about, owner: 'feature-onboarding' },
  { pattern: '/onboarding/pattern', file: 'onboarding/pattern.tsx', sample: ROUTES.onboarding.pattern(), owner: 'feature-onboarding' },
  { pattern: '/onboarding/safety/[step]', file: 'onboarding/safety/[step].tsx', sample: ROUTES.onboarding.safety('3'), owner: 'feature-onboarding' },
  { pattern: '/onboarding/safety-result', file: 'onboarding/safety-result.tsx', sample: ROUTES.onboarding.safetyResult(), owner: 'feature-onboarding' },
  { pattern: '/onboarding/goal', file: 'onboarding/goal.tsx', sample: ROUTES.onboarding.goal, owner: 'feature-onboarding' },
  { pattern: '/onboarding/stopping-choice', file: 'onboarding/stopping-choice.tsx', sample: ROUTES.onboarding.stoppingChoice(), owner: 'feature-onboarding' },
  { pattern: '/onboarding/goal-detail', file: 'onboarding/goal-detail.tsx', sample: ROUTES.onboarding.goalDetail, owner: 'feature-onboarding' },
  { pattern: '/onboarding/last-drink', file: 'onboarding/last-drink.tsx', sample: ROUTES.onboarding.lastDrink, owner: 'feature-onboarding' },
  { pattern: '/onboarding/stopping-now', file: 'onboarding/stopping-now.tsx', sample: ROUTES.onboarding.stoppingNow, owner: 'feature-onboarding' },
  { pattern: '/onboarding/choose', file: 'onboarding/choose.tsx', sample: ROUTES.onboarding.choose, owner: 'feature-onboarding' },
  { pattern: '/onboarding/hatch', file: 'onboarding/hatch.tsx', sample: ROUTES.onboarding.hatch, owner: 'feature-onboarding' },
  { pattern: '/onboarding/meet', file: 'onboarding/meet.tsx', sample: ROUTES.onboarding.meet, owner: 'feature-onboarding' },
  { pattern: '/onboarding/first-check-in', file: 'onboarding/first-check-in.tsx', sample: ROUTES.onboarding.firstCheckIn, owner: 'feature-onboarding' },
  { pattern: '/onboarding/notify-primer', file: 'onboarding/notify-primer.tsx', sample: ROUTES.onboarding.notifyPrimer, owner: 'feature-onboarding' },
  { pattern: '/age-recheck', file: 'age-recheck.tsx', sample: ROUTES.ageRecheck, owner: 'feature-onboarding' },

  // The sample is the URL a browser shows for Home: the shell's root index answers '/' and redirects here once the gates pass.
  { pattern: '/(tabs)/index', file: '(tabs)/index.tsx', sample: '/', owner: 'feature-home' },
  { pattern: '/(tabs)/journey', file: '(tabs)/journey.tsx', sample: ROUTES.tabs.journey, owner: 'feature-journey' },
  { pattern: '/(tabs)/talk', file: '(tabs)/talk.tsx', sample: ROUTES.tabs.talk, owner: 'feature-talk' },
  { pattern: '/(tabs)/you', file: '(tabs)/you.tsx', sample: ROUTES.tabs.you, owner: 'feature-settings' },

  { pattern: '/check-in', file: 'check-in.tsx', sample: ROUTES.checkIn, owner: 'feature-home' },
  { pattern: '/stopping-now', file: 'stopping-now.tsx', sample: ROUTES.stoppingNow(), owner: 'feature-home' },
  { pattern: '/body-check', file: 'body-check.tsx', sample: ROUTES.bodyCheck('help'), owner: 'feature-home' },
  { pattern: '/haven', file: 'haven.tsx', sample: ROUTES.haven, owner: 'feature-home' },
  { pattern: '/ceremony/[id]', file: 'ceremony/[id].tsx', sample: ROUTES.ceremony('trail:1'), owner: 'feature-home' },
  { pattern: '/lapse', file: 'lapse.tsx', sample: ROUTES.lapse(), owner: 'feature-lapse' },
  { pattern: '/tonight', file: 'tonight.tsx', sample: ROUTES.tonight, owner: 'feature-lapse' },

  { pattern: '/sos', file: 'sos/index.tsx', sample: ROUTES.sos, owner: 'feature-sos-help-kit' },
  { pattern: '/sos/[tool]', file: 'sos/[tool].tsx', sample: ROUTES.sosTool('ride_wave'), owner: 'feature-sos-help-kit' },
  { pattern: '/help', file: 'help/index.tsx', sample: ROUTES.help, owner: 'feature-sos-help-kit' },
  { pattern: '/help/signs', file: 'help/signs.tsx', sample: ROUTES.helpSigns, owner: 'feature-sos-help-kit' },
  { pattern: '/help/show-someone', file: 'help/show-someone.tsx', sample: ROUTES.helpShowSomeone, owner: 'feature-sos-help-kit' },
  { pattern: '/help/[topic]', file: 'help/[topic].tsx', sample: ROUTES.helpTopic('suicide'), owner: 'feature-sos-help-kit' },
  { pattern: '/kit', file: 'kit/index.tsx', sample: ROUTES.kit, owner: 'feature-sos-help-kit' },
  { pattern: '/kit/reasons', file: 'kit/reasons.tsx', sample: ROUTES.kitReasons(), owner: 'feature-sos-help-kit' },
  { pattern: '/kit/plans', file: 'kit/plans/index.tsx', sample: ROUTES.kitPlans, owner: 'feature-sos-help-kit' },
  { pattern: '/kit/plans/[id]', file: 'kit/plans/[id].tsx', sample: ROUTES.kitPlanNew(), owner: 'feature-sos-help-kit' },
  { pattern: '/kit/people', file: 'kit/people.tsx', sample: ROUTES.kitPeople(), owner: 'feature-sos-help-kit' },
  { pattern: '/kit/safety-plan', file: 'kit/safety-plan.tsx', sample: ROUTES.kitSafetyPlan, owner: 'feature-sos-help-kit' },
  { pattern: '/kit/learn/[topic]', file: 'kit/learn/[topic].tsx', sample: ROUTES.kitLearn('before-you-stop'), owner: 'feature-sos-help-kit' },

  { pattern: '/reflect', file: 'reflect.tsx', sample: ROUTES.reflect, owner: 'feature-journey' },
  { pattern: '/welcome-back', file: 'welcome-back.tsx', sample: ROUTES.welcomeBack, owner: 'feature-journey' },
  { pattern: '/catch-up', file: 'catch-up.tsx', sample: ROUTES.catchUp, owner: 'feature-journey' },
  { pattern: '/break-complete', file: 'break-complete.tsx', sample: ROUTES.breakComplete, owner: 'feature-journey' },
  { pattern: '/shelf', file: 'shelf/index.tsx', sample: ROUTES.shelf, owner: 'feature-journey' },
  { pattern: '/shelf/[id]', file: 'shelf/[id].tsx', sample: ROUTES.shelfItem('00000000-0000-4000-8000-000000000001'), owner: 'feature-journey' },

  { pattern: '/memory', file: 'memory.tsx', sample: ROUTES.memory, owner: 'feature-talk' },
  { pattern: '/ai-consent', file: 'ai-consent.tsx', sample: ROUTES.aiConsent, owner: 'feature-talk' },

  { pattern: '/settings/goal', file: 'settings/goal.tsx', sample: ROUTES.settings.goal, owner: 'feature-settings' },
  { pattern: '/settings/safety-check', file: 'settings/safety-check.tsx', sample: ROUTES.settings.safetyCheck, owner: 'feature-settings' },
  { pattern: '/settings/companion', file: 'settings/companion.tsx', sample: ROUTES.settings.companion, owner: 'feature-settings' },
  { pattern: '/settings/notifications', file: 'settings/notifications.tsx', sample: ROUTES.settings.notifications, owner: 'feature-settings' },
  { pattern: '/settings/privacy', file: 'settings/privacy.tsx', sample: ROUTES.settings.privacy, owner: 'feature-settings' },
  { pattern: '/settings/ai', file: 'settings/ai.tsx', sample: ROUTES.settings.ai, owner: 'feature-settings' },
  { pattern: '/settings/lock', file: 'settings/lock.tsx', sample: ROUTES.settings.lock, owner: 'feature-settings' },
  { pattern: '/settings/appearance', file: 'settings/appearance.tsx', sample: ROUTES.settings.appearance, owner: 'feature-settings' },
  { pattern: '/settings/backup', file: 'settings/backup.tsx', sample: ROUTES.settings.backup, owner: 'feature-settings' },
  { pattern: '/settings/about', file: 'settings/about.tsx', sample: ROUTES.settings.about, owner: 'feature-settings' },
  { pattern: '/lock', file: 'lock.tsx', sample: ROUTES.lock, owner: 'feature-settings' },
  { pattern: '/recovery', file: 'recovery.tsx', sample: ROUTES.recovery, owner: 'feature-settings' },

  { pattern: '/dev/rig', file: 'dev/rig.tsx', sample: ROUTES.devRig, owner: 'pet-renderer' },
];

/**
 * Files under mobile/src/app/ that are not in ROUTE_TABLE because the shell owns them (14.2): layouts, the
 * gate redirector and the not-found screen. `index.tsx` answers '/' and only redirects (see `gateRedirect`):
 * to `ROUTES.tabs.home` or an onboarding route, never to '/'.
 */
export const SHELL_ROUTE_FILES = ['_layout.tsx', 'index.tsx', '+not-found.tsx', '(tabs)/_layout.tsx'] as const;
/**
 * Development-only route files outside ROUTE_TABLE. `dev/spike.tsx` is the wave-0 rig spike (contracts): it
 * renders no ScreenFrame, so "every route file renders ScreenFrame" and "Help button on every route" tests
 * skip the files listed here. The shell registers `/dev/*` only when `__DEV__` or IS_E2E is true.
 */
export const DEV_ROUTE_FILES = ['dev/spike.tsx'] as const;

// ---------------------------------------------------------------------------------------------------
// Root gates (6.1): what is reachable under each one, and where each one sends the user
// ---------------------------------------------------------------------------------------------------

/**
 * Path prefixes (as `usePathname()` returns them: no group segment, no query) that stay reachable under each
 * gate; everything else is redirected to `gateRedirect(...)`. Help is reachable at every gate where anything
 * is drawn (6.1). Why the extra entries:
 *   onboarding   the withdrawal result card links to `/kit/learn/talking-to-a-doctor` (10.3) and to
 *                `/help/signs`; "Today" on the last-drink step and "I've had a drink today" open `/tonight`,
 *                whose [Add a person] opens `/kit/people`; the Help sheet's body-check row opens `/body-check`.
 *   age_recheck  "blocks everything except Help" (R-AGE-3): the Help SHEET and the `/help` pages only.
 *   app          everything; `isRouteAllowedAtGate` then removes the gate screens and all of `/onboarding`
 *                except ONBOARDING_ROUTES_OPEN_IN_APP.
 * `/dev` is listed where the Playwright suite needs the gallery on a fresh install.
 */
export const GATE_ALLOWED_PREFIXES: Record<RootGate, readonly string[]> = {
  loading: [],
  recovery: ['/recovery', '/help'],
  blocked: ['/onboarding/under-18', '/help'],
  locked: ['/lock', '/help'],
  age_recheck: ['/age-recheck', '/help'],
  onboarding: ['/onboarding', '/help', '/kit/learn', '/kit/people', '/tonight', '/body-check', '/dev'],
  app: ['/'],
};
/** The onboarding routes that open again once onboarding is done: the safety-check retake and the three choices. */
export const ONBOARDING_ROUTES_OPEN_IN_APP = ['/onboarding/pattern', '/onboarding/safety', '/onboarding/safety-result', '/onboarding/stopping-choice'] as const;
/** Screens that exist only as a gate: unreachable once the app gate holds. */
export const GATE_ONLY_ROUTES = ['/lock', '/recovery', '/age-recheck', '/onboarding/under-18'] as const;

const underPrefix = (path: string, prefix: string): boolean => prefix === '/' || path === prefix || path.startsWith(`${prefix}/`);

/** May the route at `pathname` be shown while `gate` holds? The shell redirects when this is false. */
export function isRouteAllowedAtGate(gate: RootGate, pathname: string): boolean {
  const path = pathname.split(/[?#]/)[0] || '/';
  if (gate === 'app') {
    if (GATE_ONLY_ROUTES.some((prefix) => underPrefix(path, prefix))) return false;
    if (underPrefix(path, '/onboarding')) return ONBOARDING_ROUTES_OPEN_IN_APP.some((prefix) => underPrefix(path, prefix));
    return true;
  }
  return GATE_ALLOWED_PREFIXES[gate].some((prefix) => underPrefix(path, prefix));
}

/**
 * Where onboarding resumes for each stage (`onboardingStage`, ./selectors.ts). 'safety_check' resumes at
 * "What this is" (it stores nothing, so it is shown again); 'hatch' resumes at the pod chooser, where
 * feature-onboarding first shows `/onboarding/stopping-now` when R-BC-2 still owes the stop-moment check.
 */
export const ONBOARDING_RESUME: Record<Exclude<OnboardingStage, 'done'>, string> = {
  age_gate: ROUTES.onboarding.welcome,
  safety_check: ROUTES.onboarding.about,
  goal: ROUTES.onboarding.goal,
  last_drink: ROUTES.onboarding.lastDrink,
  hatch: ROUTES.onboarding.choose,
  first_check_in: ROUTES.onboarding.firstCheckIn,
};

/**
 * The route a gate sends the user to when the current one is not allowed, and the target of the shell's
 * `app/index.tsx`. null while loading: nothing is drawn until hydration settles.
 */
export function gateRedirect(gate: RootGate, stage: OnboardingStage): string | null {
  switch (gate) {
    case 'loading':
      return null;
    case 'recovery':
      return ROUTES.recovery;
    case 'blocked':
      return ROUTES.onboarding.under18;
    case 'locked':
      return ROUTES.lock;
    case 'age_recheck':
      return ROUTES.ageRecheck;
    case 'onboarding':
      return stage === 'done' ? ROUTES.tabs.home : ONBOARDING_RESUME[stage];
    case 'app':
      return ROUTES.tabs.home;
  }
}
