// The numbers of spec 4.12 and the tables they come from, checked against each other, plus routes, test ids
// and theme tokens.
import * as constants from './constants';
import {
  ABSTINENCE_MODES, APP_NAME, BOND_ACTIONS, BOND_DAILY_CAP, BOND_LEVEL_THRESHOLDS, BOND_MAX_LEVEL, CRISIS_COUNT_GROUP_BY_RISK, FOUND_OBJECTS,
  GOAL_BEFORE_FIRST_CHOICE, KEEPSAKE_TITLES, KV_KEYS, LEGAL_PURCHASE_AGE, LOGGED_CATEGORY_BY_RISK, MARK_THRESHOLDS, NOTIFICATION_LADDER_DAYS,
  NOTIFICATION_SILENT_FROM_DAY, PLAIN_KV_KEYS, ROOTS, ROOTS_DAILY_CAP, SECURE_KEYS, SOS_RATING_ROWS, STAGE_THRESHOLDS, STRETCH_KEEPSAKES,
  STRETCH_THRESHOLDS, TRAIL_KEEPSAKES, TRAIL_STRUCTURES, TRAIL_THRESHOLDS, UNIT_SYSTEMS, UNLOCK_LIST, WEARABLE_LIMIT, ceremonyId, grantKey,
  keepsakeRef, yearRingId,
} from './constants';
import fs from 'node:fs';
import path from 'node:path';

import { HOME_CARD_PRIORITY, PROMPT_IDS, countryFromRegionCode, newSessionInfo, openCrisisWith, rememberCrisisLine } from './defaults';
import { APP_VERSION_PATTERN } from './generated/protocol/config';
import { EMERGENCY_CATEGORIES, RISK_CATEGORIES } from './generated/protocol/safety';
import { COPY_FILES, COPY_SLOTS, WIRE_SLOTS, countForm, fillSlots, slotsOf } from './copy';
import { isCutBackEvaluated } from './ports/rules';
import { crisisScopeLineIds, isHeavyBudget, lineNumberFor, lineSlotsFor, pinnedCrisisCardId, reasonForLine } from './selectors';
import {
  DEV_ROUTE_FILES, GATE_ALLOWED_PREFIXES, HELP_TOPICS, HELP_TOPIC_TEMPLATES, INTENT_TARGETS, KIT_LEARN_TOPICS, LEARN_TOPICS, ONBOARDING_ORDER,
  ONBOARDING_RESUME, ROUTES, ROUTE_TABLE, SAFETY_STEPS, SAFETY_STEP_FIELDS, SETTINGS_SECTIONS, SHELL_ROUTE_FILES, SKILL_CARDS, SKILL_CARD_TARGETS,
  SOS_TOOL_SLUGS, YOU_ROWS, bodyCheckRoute, gateRedirect, isRouteAllowedAtGate,
} from './routes';
import {
  ADD_PERSON_TEMPLATES, BODY_CHECK_EMERGENCY_SIGNS, BODY_CHECK_MILDER_SIGNS, CARD_ACTION_GATES, CARDS_WITHOUT_LAST_LINE, HELP_ROW_GATES,
  LINE_SLOT_TOKENS, PLACEHOLDER_TOKENS, RESULT_CARD_ACTIONS, ROW_TOKENS, SAFETY_CARD_ACTIONS, SAFETY_TEMPLATE_IDS, bodyCheckEventFlags,
  bodyCheckOutcome, helpTopicTemplateId, isCardActionAvailable, learnTopicTemplateId, stoppingNowReferenceTemplateId, stoppingNowTemplateId,
  templateContextOf, templateIdForCard, tonightTemplateId,
} from './safetyCards';
import type { RootGate } from './selectors';
import { CEREMONY_ID_PATTERN, GRANT_KEY_PATTERN, KeepsakeSchema } from './schemas';
import { asLocalDay } from './schemas/primitives';
import { TEST_IDS, focusedSelector } from './testIds';
import { HEADER_HEIGHT, MIN_TARGET, TEXT_PAIRS, colors, darkColors, lightColors, radii, spacing, typeScale } from './theme/tokens';
import {
  CUT_BACK_WEEK, DRAFT_TRIAGE_CONFIG, FIXTURE_REASON, GREEN_NEW_USER, JOURNEY_FIXTURES, MID_BREAK, RED_TIER_QUIET_WINDOW, T0, TEST_REGISTRY,
  journeyState, testId,
} from './testing/fixtures';
import { instantOnDay } from './testing/time';

const day = asLocalDay('2027-03-06');

describe('4.12 economy summary', () => {
  it('the app name is a constant and does not start with "Sober" or "Sobr"', () => {
    expect(APP_NAME).toBe('Dawnling');
    expect(/^sob(e)?r/i.test(APP_NAME)).toBe(false);
  });

  it('Roots: check-in 2, goal day 3, recovery action 1, max 6 per journey day; first win 2; pre-install 3 per day capped at 60', () => {
    expect(ROOTS).toEqual({ firstWin: 2, checkIn: 2, goalDay: 3, recoveryAction: 1, preInstallPerDay: 3, preInstallCap: 60 });
    expect(ROOTS.checkIn + ROOTS.goalDay + ROOTS.recoveryAction).toBe(ROOTS_DAILY_CAP);
  });

  it('stages at 18 / 84 / 360 / 1080, and the pre-install cap cannot reach stage 3', () => {
    expect(STAGE_THRESHOLDS).toEqual([0, 18, 84, 360, 1080]);
    expect(ROOTS.preInstallCap + ROOTS.firstWin + ROOTS_DAILY_CAP).toBeLessThan(STAGE_THRESHOLDS[2]);
  });

  it('the "earliest day" column of 4.3 follows from the thresholds at 6 Roots a day', () => {
    expect(STAGE_THRESHOLDS.slice(1).map((roots) => Math.ceil(roots / ROOTS_DAILY_CAP))).toEqual([3, 14, 60, 180]);
  });

  it('Bond: the table of 4.8, cap 40 a day, ten levels', () => {
    expect(Object.fromEntries(Object.entries(BOND_ACTIONS).map(([reason, row]) => [reason, row.xp]))).toEqual({
      bond_check_in: 5, bond_note: 2, bond_reason: 10, bond_sos: 10, bond_reached_out: 10, bond_plan: 10, bond_plan_followup: 5,
      bond_debrief: 10, bond_reflection: 20, bond_clinician: 20, bond_safety_plan: 10, bond_return: 5, bond_petting: 1,
    });
    expect(BOND_ACTIONS.bond_sos.perPeriod).toBe(2);
    expect(BOND_ACTIONS.bond_petting.perPeriod).toBe(3);
    expect(BOND_ACTIONS.bond_reflection.limit).toBe('weekly');
    expect(BOND_ACTIONS.bond_clinician.limit).toBe('once');
    expect(BOND_DAILY_CAP).toBe(40);
    expect(BOND_LEVEL_THRESHOLDS).toEqual([0, 40, 120, 260, 480, 800, 1250, 1850, 2600, 3500]);
    expect(BOND_LEVEL_THRESHOLDS).toHaveLength(BOND_MAX_LEVEL);
  });

  it('marks at 1 / 3 / 7 / 14 / 30 / 60 / 90 / 180 / 365 goal days; stretch keepsakes at the same nine', () => {
    expect(MARK_THRESHOLDS).toEqual([1, 3, 7, 14, 30, 60, 90, 180, 365]);
    expect(STRETCH_THRESHOLDS).toEqual(MARK_THRESHOLDS);
    expect(STRETCH_KEEPSAKES.map((k) => k.days)).toEqual(STRETCH_THRESHOLDS);
    expect(STRETCH_KEEPSAKES.map((k) => k.title)).toEqual([
      'First Light', 'Three Stones', 'Seven Mornings', 'Woven Band', 'Moonturn', 'Deep Roots', 'Season Stone', 'Half Circle', 'Full Circle',
    ]);
  });

  it('Trail structures at 1 / 3 / 7 / 14 / 21 / 30 / 45 / 60 / 90 / 120 / 150 / 180 / 240 / 300 / 365 show-up days', () => {
    expect(TRAIL_THRESHOLDS).toEqual([1, 3, 7, 14, 21, 30, 45, 60, 90, 120, 150, 180, 240, 300, 365]);
    expect(TRAIL_STRUCTURES.map((s) => s.showUpDays)).toEqual(TRAIL_THRESHOLDS.slice(0, -1));
    expect(new Set(TRAIL_STRUCTURES.map((s) => s.id)).size).toBe(TRAIL_STRUCTURES.length);
    expect(TRAIL_STRUCTURES[0]).toMatchObject({ id: 'door_lantern', slot: { x: 52, y: 150 } });
    expect(yearRingId(2)).toBe('year_ring:2');
    expect(TRAIL_KEEPSAKES.map((k) => k.showUpDays)).toEqual([7, 30, 90, 180, 365]);
  });

  it('every constant with a numeric threshold list is strictly increasing', () => {
    for (const list of [STAGE_THRESHOLDS, BOND_LEVEL_THRESHOLDS, MARK_THRESHOLDS, TRAIL_THRESHOLDS, NOTIFICATION_LADDER_DAYS]) {
      for (let i = 1; i < list.length; i += 1) expect(list[i]).toBeGreaterThan(list[i - 1]);
    }
  });

  it('nothing is for sale, random or expiring: no price, rarity or expiry appears in the unlock list', () => {
    expect(UNLOCK_LIST.map((item) => item.id)).toEqual([
      'scarf_teal', 'leaf_cap', 'idle_stretch', 'scarf_plum', 'scarf_sun', 'touch_second', 'knitted_hat', 'decor_wind_chime', 'idle_hum',
      'carried_object', 'decor_reading_rug', 'palette_dawn', 'title_old_friends',
    ]);
    for (const item of UNLOCK_LIST) expect(Object.keys(item).sort()).toEqual(['colour', 'condition', 'id', 'kind', 'name']);
    expect(WEARABLE_LIMIT).toEqual({ 1: 0, 2: 1, 3: 1, 4: 2, 5: 2 });
    expect(FOUND_OBJECTS).toHaveLength(24);
    expect(new Set(FOUND_OBJECTS).size).toBe(24);
  });
});

describe('keys, ids and maps', () => {
  it('grant keys: the Roots keys of 4.3, and Bond keys in the same shape', () => {
    expect(grantKey.firstWin()).toBe('first_win');
    expect(grantKey.checkIn(day)).toBe('2027-03-06:check_in');
    expect(grantKey.goalDay(day)).toBe('2027-03-06:goal_day');
    expect(grantKey.recoveryAction(day)).toBe('2027-03-06:recovery_action');
    expect(grantKey.preInstall()).toBe('pre_install');
    const keys = [
      grantKey.firstWin(), grantKey.checkIn(day), grantKey.goalDay(day), grantKey.recoveryAction(day), grantKey.preInstall(),
      grantKey.bondDaily('bond_check_in', day), grantKey.bondDailyNth('bond_petting', day, 3), grantKey.bondWeekly('bond_reflection', day),
      grantKey.bondOnce('bond_clinician'),
    ];
    for (const key of keys) expect(key).toMatch(GRANT_KEY_PATTERN);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('ceremony ids: the two forms of 7.1 and the break form, built and parsed', () => {
    expect(ceremonyId.stretch(day, 7)).toBe('stretch:2027-03-06:7');
    expect(ceremonyId.trail(30)).toBe('trail:30');
    for (const id of [ceremonyId.stretch(day, 365), ceremonyId.trail(1), ceremonyId.break(day), ceremonyId.wayBack(day)]) expect(id).toMatch(CEREMONY_ID_PATTERN);
    expect(ceremonyId.parse(ceremonyId.wayBack(day))).toEqual({ kind: 'way_back', day });
    expect(ceremonyId.parse('stretch:2027-03-06:7')).toEqual({ kind: 'stretch', chapterStart: '2027-03-06', days: 7 });
    expect(ceremonyId.parse('trail:30')).toEqual({ kind: 'trail', showUpDays: 30 });
    expect(ceremonyId.parse('break:2027-03-06')).toEqual({ kind: 'break', startDay: '2027-03-06' });
    expect(ceremonyId.parse('mark:3')).toBeNull();
  });

  it('keepsake titles and refs fit the log schema (no free text)', () => {
    const base = { id: '00000000-0000-4000-8000-000000000001', day, tally: 1 };
    const cases = [
      { kind: 'day_we_met', ref: keepsakeRef.day_we_met(), title: KEEPSAKE_TITLES.day_we_met },
      { kind: 'arrived_with', ref: keepsakeRef.arrived_with(), title: KEEPSAKE_TITLES.arrived_with(12) },
      { kind: 'stretch', ref: keepsakeRef.stretch(7), title: 'Seven Mornings' },
      { kind: 'trail', ref: keepsakeRef.trail(30), title: 'A Month of Showing Up' },
      { kind: 'full_turn', ref: keepsakeRef.full_turn(), title: KEEPSAKE_TITLES.full_turn },
      { kind: 'brave_telling', ref: keepsakeRef.brave_telling(), title: KEEPSAKE_TITLES.brave_telling },
      { kind: 'way_back', ref: keepsakeRef.way_back(), title: KEEPSAKE_TITLES.way_back },
      { kind: 'wave_jar', ref: keepsakeRef.wave_jar(), title: KEEPSAKE_TITLES.wave_jar },
      { kind: 'postcard', ref: keepsakeRef.postcard(day), title: KEEPSAKE_TITLES.postcard },
      { kind: 'found_object', ref: keepsakeRef.found_object(24), title: FOUND_OBJECTS[23] },
      { kind: 'user_win', ref: keepsakeRef.user_win(day, 1), title: KEEPSAKE_TITLES.user_win },
      { kind: 'trail_friend', ref: keepsakeRef.trail_friend('lullmere'), title: KEEPSAKE_TITLES.trail_friend },
    ];
    for (const item of cases) expect(KeepsakeSchema.safeParse({ ...base, ...item }).error?.issues ?? []).toEqual([]);
    expect(KEEPSAKE_TITLES.arrived_with(1)).toBe('Arrived With 1 Day');
  });

  it('storage keys are the ones in 7.2', () => {
    expect(KV_KEYS.meta).toBe('dl/meta');
    expect(KV_KEYS.gate).toBe('dl/gate');
    expect(KV_KEYS.logManifest).toBe('dl/log/manifest');
    expect(KV_KEYS.logChunk('2027-03')).toBe('dl/log/chunk/2027-03');
    expect(KV_KEYS.chat('2027-03-06')).toBe('dl/chat/2027-03-06');
    expect(KV_KEYS.store).toMatchObject({
      pet: 'dl/store/pet', content: 'dl/store/content', memory: 'dl/store/memory', settings: 'dl/store/settings', consents: 'dl/store/consents',
      deferredNote: 'dl/store/deferred-note', config: 'dl/store/config', outbox: 'dl/store/outbox', diag: 'dl/store/diag',
    });
    expect(PLAIN_KV_KEYS).toEqual(['dl/meta', 'dl/gate', 'dl/store/config', 'dl/store/diag']);
    expect(PLAIN_KV_KEYS).not.toContain(KV_KEYS.store.outbox);
    expect(SECURE_KEYS).toEqual({ dek: 'dl.dek', installId: 'dl.installId', deviceToken: 'dl.deviceToken', pinHash: 'dl.pinHash' });
    expect(KV_KEYS.prevPrefix(1)).toBe('dl/prev/v1/');
  });

  it('the log category and count group are defined for every risk category, and never name an emergency', () => {
    expect(Object.keys(LOGGED_CATEGORY_BY_RISK).sort()).toEqual([...RISK_CATEGORIES].sort());
    expect(Object.keys(CRISIS_COUNT_GROUP_BY_RISK).sort()).toEqual([...RISK_CATEGORIES].sort());
    for (const category of EMERGENCY_CATEGORIES) expect(LOGGED_CATEGORY_BY_RISK[category]).toBe('crisis');
    expect(new Set(Object.values(LOGGED_CATEGORY_BY_RISK))).toEqual(new Set(['crisis', 'drinking_now', 'drink_driving', 'minor_signal']));
  });

  it('units, purchase ages and region fallbacks', () => {
    expect(Object.values(UNIT_SYSTEMS).map((unit) => [unit.country, unit.gramsPerUnit, unit.label])).toEqual([
      ['US', 14, 'standard drink'], ['GB', 8, 'unit'], ['CA', 13.45, 'standard drink'], ['AU', 10, 'standard drink'], ['ZZ', 10, 'standard drink'],
    ]);
    expect(LEGAL_PURCHASE_AGE.US.default).toBe(21);
    expect(LEGAL_PURCHASE_AGE.CA).toEqual({ default: 19, bySubRegion: { 'CA-AB': 18, 'CA-MB': 18, 'CA-QC': 18 } });
    expect(countryFromRegionCode('uk')).toBe('GB');
    expect(countryFromRegionCode('FR')).toBe('ZZ');
    expect(countryFromRegionCode(null)).toBe('ZZ');
  });

  it('the notification ladder ends on day 28 and nothing follows from day 30', () => {
    expect(NOTIFICATION_LADDER_DAYS[NOTIFICATION_LADDER_DAYS.length - 1]).toBe(28);
    expect(NOTIFICATION_SILENT_FROM_DAY).toBe(30);
  });

  it('the 0-10 rating is two rows, 0-5 and 6-10', () => {
    expect(SOS_RATING_ROWS).toEqual([[0, 1, 2, 3, 4, 5], [6, 7, 8, 9, 10]]);
  });

  it('no constant mentions a streak', () => {
    expect(JSON.stringify(constants).toLowerCase()).not.toContain('streak');
    expect(JSON.stringify({ HOME_CARD_PRIORITY, PROMPT_IDS }).toLowerCase()).not.toContain('streak');
  });

  it('before the first goal is chosen the goal is tracking, which presumes nothing', () => {
    expect(GOAL_BEFORE_FIRST_CHOICE).toEqual({ mode: 'tracking' });
    expect(ABSTINENCE_MODES).not.toContain(GOAL_BEFORE_FIRST_CHOICE.mode);
  });
});

describe('fixtures agree with the tables', () => {
  it.each(Object.entries(JOURNEY_FIXTURES))('%s: stage, marks, Bond level and Trail structures follow from its numbers', (_name, state) => {
    expect(state.stage).toBe(STAGE_THRESHOLDS.filter((threshold) => threshold <= state.roots).length);
    expect(state.marks).toBe(MARK_THRESHOLDS.filter((threshold) => threshold <= state.goalDaysTotal).length);
    expect(state.bondLevel).toBe(BOND_LEVEL_THRESHOLDS.filter((threshold) => threshold <= state.bondXp).length);
    expect(state.trailStructures).toEqual(TRAIL_STRUCTURES.filter((structure) => structure.showUpDays <= state.showUpDays).map((structure) => structure.id));
    expect(state.pendingDays).toBeLessThanOrEqual(state.thisStretchDays);
    expect(state.completedStretchDays).toBeLessThanOrEqual(state.thisStretchDays);
    expect(state.risk.withdrawalRisk ? state.risk.abstinenceAdvised : true).toBe(true);
    expect(state.flags.quietWindow ? state.flags.stopPraiseBlocked : true).toBe(true);
  });

  it.each(Object.entries(JOURNEY_FIXTURES))('%s: every `*Until` flag is null or still running on the fixture\'s day (DeriveJourneyState: non-null only while active)', (_name, state) => {
    const dayEnds = instantOnDay(state.today, 28, 0, 0);
    for (const until of [state.flags.softLandingUntil, state.flags.gentleDayUntil, state.flags.intoxicatedUntil, state.flags.crisisActiveUntil]) {
      if (until !== null) expect(until > instantOnDay(state.today, 4, 0, 0)).toBe(true);
    }
    // A pause that is running has `paused` true; `pausedUntil` is its end or null ("until I return"). Not paused: both off.
    if (!state.flags.paused) expect(state.flags.pausedUntil).toBeNull();
    else if (state.flags.pausedUntil !== null) expect(state.flags.pausedUntil > dayEnds || state.flags.pausedUntil > instantOnDay(state.today, 4, 0, 0)).toBe(true);
  });
});

describe('routes (section 6)', () => {
  const pathOf = (url: string): string => url.split('?')[0];

  it('has one row per route file, with unique patterns and files', () => {
    expect(ROUTE_TABLE).toHaveLength(64);
    expect(new Set(ROUTE_TABLE.map((row) => row.pattern)).size).toBe(ROUTE_TABLE.length);
    expect(new Set(ROUTE_TABLE.map((row) => row.file)).size).toBe(ROUTE_TABLE.length);
  });

  it('every sample URL matches its pattern', () => {
    for (const row of ROUTE_TABLE) {
      const pattern = row.pattern.replace('/(tabs)/index', '/').replace('/(tabs)', '');
      const matcher = new RegExp(`^${pattern.replace(/\[[a-z]+\]/g, '[^/]+')}$`);
      expect(pathOf(row.sample)).toMatch(matcher);
      expect(row.file.endsWith('.tsx')).toBe(true);
    }
  });

  it('every static ROUTES value appears in the table (Home by its group name, the spike as a dev-only file)', () => {
    const samples = new Set(ROUTE_TABLE.map((row) => pathOf(row.sample)));
    const collect = (value: unknown): string[] =>
      typeof value === 'string' ? [value] : value !== null && typeof value === 'object' ? Object.values(value).flatMap(collect) : [];
    const outsideTable = new Set<string>([ROUTES.tabs.home, ROUTES.devSpike]);
    for (const route of collect(ROUTES)) if (!outsideTable.has(route)) expect({ route, inTable: samples.has(pathOf(route)) }).toEqual({ route, inTable: true });
    expect(ROUTE_TABLE.find((row) => row.file === '(tabs)/index.tsx')?.sample).toBe('/');
    expect(DEV_ROUTE_FILES).toEqual(['dev/spike.tsx']);
    const files = new Set(ROUTE_TABLE.map((row) => row.file));
    for (const file of [...SHELL_ROUTE_FILES, ...DEV_ROUTE_FILES]) expect(files.has(file)).toBe(false);
  });

  it('builders encode their arguments', () => {
    expect(ROUTES.onboarding.safety('10')).toBe('/onboarding/safety/10');
    expect(ROUTES.ceremony('stretch:2027-03-06:7')).toBe('/ceremony/stretch%3A2027-03-06%3A7');
    expect(decodeURIComponent(ROUTES.ceremony('stretch:2027-03-06:7').split('/')[2])).toBe('stretch:2027-03-06:7');
    expect(ROUTES.sosTool('ride_wave', { minutes: 3 })).toBe('/sos/ride_wave?minutes=3');
    expect(ROUTES.sosTool('halt')).toBe('/sos/halt');
    expect(ROUTES.bodyCheck('stop_moment')).toBe('/body-check?context=stop_moment');
    expect(ROUTES.stoppingNow()).toBe('/stopping-now');
    expect(ROUTES.kitPlanNew({ tonight: true })).toBe('/kit/plans/new?tonight=1');
    expect(ROUTES.kitPeople({ returnTo: '/sos/reach_person' })).toBe('/kit/people?returnTo=%2Fsos%2Freach_person');
    expect(ROUTES.helpTopic('unsafe-at-home')).toBe('/help/unsafe-at-home');
    expect(ROUTES.stoppingNow('clinician_plan', { returnTo: ROUTES.settings.goal })).toBe('/stopping-now?context=clinician_plan&returnTo=%2Fsettings%2Fgoal');
  });

  it("Home is addressed by its group, never by a bare '/' (the shell's root index answers that)", () => {
    expect(ROUTES.tabs.home).toBe('/(tabs)');
    const collect = (value: unknown): string[] =>
      typeof value === 'string' ? [value] : value !== null && typeof value === 'object' ? Object.values(value).flatMap(collect) : [];
    expect(collect(ROUTES)).not.toContain('/');
    expect(collect(INTENT_TARGETS)).not.toContain('/');
  });

  it('the safety check and the three choices can be opened after onboarding, with a way back', () => {
    expect(ROUTES.onboarding.pattern()).toBe('/onboarding/pattern');
    expect(ROUTES.onboarding.pattern({ mode: 'retake', returnTo: ROUTES.settings.safetyCheck })).toBe('/onboarding/pattern?mode=retake&returnTo=%2Fsettings%2Fsafety-check');
    expect(ROUTES.onboarding.safety('3', { mode: 'retake', returnTo: ROUTES.tabs.home })).toBe('/onboarding/safety/3?mode=retake&returnTo=%2F(tabs)');
    expect(ROUTES.onboarding.safetyResult({ mode: 'retake' })).toBe('/onboarding/safety-result?mode=retake');
    expect(ROUTES.onboarding.stoppingChoice()).toBe('/onboarding/stopping-choice');
    expect(ROUTES.onboarding.stoppingChoice({ goal: 'break', lengthDays: 30, returnTo: ROUTES.settings.goal })).toBe(
      '/onboarding/stopping-choice?goal=break&lengthDays=30&returnTo=%2Fsettings%2Fgoal'
    );
    expect(ROUTES.onboarding.stoppingChoice({ goal: 'alcohol_free', reason: 'flag_set', returnTo: ROUTES.tabs.home })).toBe(
      '/onboarding/stopping-choice?goal=alcohol_free&reason=flag_set&returnTo=%2F(tabs)'
    );
  });

  it('the You tab has the eleven rows of 6.3 in order, Memory between Companion and Notifications', () => {
    expect(YOU_ROWS.map((row) => row.id)).toEqual(['goal', 'safety-check', 'companion', 'memory', 'notifications', 'privacy', 'ai', 'lock', 'appearance', 'backup', 'about']);
    expect(YOU_ROWS.find((row) => row.id === 'memory')?.route).toBe('/memory');
    expect(YOU_ROWS.filter((row) => row.id !== 'memory').map((row) => row.id)).toEqual([...SETTINGS_SECTIONS]);
    for (const row of YOU_ROWS) if (row.id !== 'memory') expect(row.route).toBe(`/settings/${row.id}`);
  });

  it('lists the ten help topics with their templates, the SOS tools and the learn topics', () => {
    expect(HELP_TOPICS).toHaveLength(10);
    expect(Object.keys(HELP_TOPIC_TEMPLATES)).toEqual([...HELP_TOPICS]);
    expect(HELP_TOPIC_TEMPLATES).toMatchObject({ suicide: 'crisis.self_harm', 'drinking-now': 'safety.tonight', 'under-18': 'crisis.minor', pregnancy: 'help.pregnancy' });
    expect(SOS_TOOL_SLUGS).toHaveLength(7);
    expect(SKILL_CARDS.map((card) => card.week)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(LEARN_TOPICS).toHaveLength(17);
    expect(new Set(LEARN_TOPICS).size).toBe(17);
    expect(Object.keys(SKILL_CARD_TARGETS).sort()).toEqual(SKILL_CARDS.map((card) => card.slug).sort());
  });

  it('the safety steps are S3 to S10 and each fills one answer', () => {
    expect(SAFETY_STEPS).toEqual(['3', '4', '5', '6', '7', '8', '9', '10']);
    expect(new Set(Object.values(SAFETY_STEP_FIELDS)).size).toBe(8);
  });

  it('onboarding follows the order of 3.1 and ends before Home', () => {
    expect(ONBOARDING_ORDER[0].route).toBe('/onboarding/welcome');
    expect(ONBOARDING_ORDER[ONBOARDING_ORDER.length - 1].route).toBe('/onboarding/notify-primer');
    expect(ONBOARDING_ORDER.map((step) => step.route)).not.toContain('/');
  });

  describe('root gates (6.1)', () => {
    const gates: RootGate[] = ['loading', 'recovery', 'blocked', 'locked', 'age_recheck', 'onboarding', 'app'];

    it('Help stays reachable at every gate that draws anything, and nothing is reachable while loading', () => {
      expect(Object.keys(GATE_ALLOWED_PREFIXES).sort()).toEqual([...gates].sort());
      for (const gate of gates) {
        const expected = gate !== 'loading';
        for (const path of ['/help', '/help/signs', '/help/suicide', '/help/show-someone']) expect({ gate, path, ok: isRouteAllowedAtGate(gate, path) }).toEqual({ gate, path, ok: expected });
      }
    });

    it('each gate redirects to a route it allows', () => {
      for (const gate of gates) {
        for (const stage of ['age_gate', 'safety_check', 'goal', 'last_drink', 'hatch', 'first_check_in', 'done'] as const) {
          const target = gateRedirect(gate, stage);
          if (gate === 'loading') expect(target).toBeNull();
          else if (gate === 'app' || (gate === 'onboarding' && stage === 'done')) expect(target).toBe('/(tabs)');
          else expect({ gate, stage, target, ok: isRouteAllowedAtGate(gate, target ?? '') }).toEqual({ gate, stage, target, ok: true });
        }
      }
      expect(gateRedirect('locked', 'done')).toBe('/lock');
      expect(gateRedirect('age_recheck', 'done')).toBe('/age-recheck');
      expect(gateRedirect('blocked', 'age_gate')).toBe('/onboarding/under-18');
      expect(gateRedirect('onboarding', 'age_gate')).toBe('/onboarding/welcome');
      expect(Object.keys(ONBOARDING_RESUME).sort()).toEqual(['age_gate', 'first_check_in', 'goal', 'hatch', 'last_drink', 'safety_check']);
    });

    it('the age re-check gate and the lock leave nothing but themselves and Help', () => {
      for (const path of ['/', '/check-in', '/talk', '/kit/learn/talking-to-a-doctor', '/body-check', '/settings/about', '/sos', '/onboarding/pattern']) {
        expect(isRouteAllowedAtGate('age_recheck', path)).toBe(false);
        expect(isRouteAllowedAtGate('locked', path)).toBe(false);
      }
      expect(isRouteAllowedAtGate('age_recheck', '/age-recheck')).toBe(true);
      expect(isRouteAllowedAtGate('locked', '/lock')).toBe(true);
    });

    it('onboarding can reach the doctor script, the Tonight card, People and the body check, and not the app', () => {
      for (const path of ['/onboarding/welcome', '/onboarding/safety/3', '/kit/learn/talking-to-a-doctor', '/tonight', '/kit/people', '/body-check?context=help', '/help/signs']) {
        expect({ path, ok: isRouteAllowedAtGate('onboarding', path) }).toEqual({ path, ok: true });
      }
      for (const path of ['/', '/check-in', '/talk', '/kit', '/kit/safety-plan', '/settings/goal', '/lock', '/sos']) {
        expect({ path, ok: isRouteAllowedAtGate('onboarding', path) }).toEqual({ path, ok: false });
      }
    });

    it('the app gate opens every product route, keeps the gate screens shut, and re-opens only the retake routes of onboarding', () => {
      for (const row of ROUTE_TABLE) {
        const path = pathOf(row.sample);
        const gateOnly = ['/lock', '/recovery', '/age-recheck', '/onboarding/under-18'].includes(path);
        const retake = ['/onboarding/pattern', '/onboarding/safety/3', '/onboarding/safety-result', '/onboarding/stopping-choice'].includes(path);
        const expected = gateOnly ? false : path.startsWith('/onboarding') ? retake : true;
        expect({ path, ok: isRouteAllowedAtGate('app', row.sample) }).toEqual({ path, ok: expected });
      }
      expect(isRouteAllowedAtGate('app', ROUTES.onboarding.pattern({ mode: 'retake', returnTo: ROUTES.settings.safetyCheck }))).toBe(true);
    });
  });

  it('every intent only opens a route or a sheet (9.4)', () => {
    expect(INTENT_TARGETS).toEqual({
      none: null,
      offer_breathing: { route: '/sos/ride_wave?minutes=3' },
      offer_sos: { route: '/sos' },
      offer_reasons: { route: '/kit/reasons?mode=read' },
      offer_reach_out: { overlay: 'reach_person' },
      offer_plan: { route: '/kit/plans/new' },
      offer_checkin: { route: '/check-in' },
      offer_safety_plan: { route: '/kit/safety-plan' },
    });
  });
});

describe('safety card vocabulary', () => {
  it('every template has an action list, and the five emergency cards carry "I\'m okay"', () => {
    expect(Object.keys(SAFETY_CARD_ACTIONS).sort()).toEqual([...SAFETY_TEMPLATE_IDS].sort());
    for (const id of ['crisis.self_harm', 'crisis.withdrawal_emergency', 'crisis.poisoning', 'crisis.someone_else', 'crisis.unsafe'] as const) {
      expect(SAFETY_CARD_ACTIONS[id][SAFETY_CARD_ACTIONS[id].length - 1]).toBe('im_okay');
    }
    for (const id of ['crisis.drink_driving', 'crisis.minor', 'safety.tonight'] as const) expect(SAFETY_CARD_ACTIONS[id]).not.toContain('im_okay');
    expect(SAFETY_CARD_ACTIONS['crisis.unsafe']).toContain('check_in_later');
    expect(SAFETY_CARD_ACTIONS['crisis.self_harm']).not.toContain('check_in_later');
  });

  it('nothing on the Tonight card asks for a helpline unless the user is at withdrawal risk', () => {
    expect(tonightTemplateId(false)).toBe('safety.tonight');
    expect(tonightTemplateId(true)).toBe('safety.tonight.withdrawal_risk');
    expect(SAFETY_CARD_ACTIONS['safety.tonight']).not.toContain('call:alcohol_helpline');
    expect(SAFETY_CARD_ACTIONS['safety.tonight.withdrawal_risk']).toContain('call:alcohol_helpline');
    expect(templateIdForCard('safety.tonight', { withdrawalRisk: true, clinicianContact: 'not_yet' })).toBe('safety.tonight.withdrawal_risk');
    expect(templateIdForCard('safety.tonight', { withdrawalRisk: false, clinicianContact: 'done' })).toBe('safety.tonight');
    expect(templateIdForCard('crisis.minor', { withdrawalRisk: true, clinicianContact: 'not_yet' })).toBe('crisis.minor');
    expect(templateContextOf(RED_TIER_QUIET_WINDOW)).toEqual({ withdrawalRisk: true, clinicianContact: 'not_yet' });
    expect(ADD_PERSON_TEMPLATES).toContain('safety.tonight');
  });

  it('the stopping-now template is chosen by context, and every help topic names a known template', () => {
    expect(stoppingNowTemplateId('chose_to_stop')).toBe('safety.stopping_now.chose_to_stop');
    expect(stoppingNowTemplateId('clinician_plan')).toBe('safety.stopping_now.clinician_plan');
    for (const context of ['onboarding', 'logged_no_alcohol', 'flag_set_while_stopped'] as const) {
      expect(stoppingNowTemplateId(context)).toBe('safety.stopping_now.logged_no_alcohol');
    }
    expect(BODY_CHECK_EMERGENCY_SIGNS).toHaveLength(7);
  });

  it('every help topic and every learn topic resolves to a real template, for every user', () => {
    const known = new Set<string>(SAFETY_TEMPLATE_IDS);
    const contexts = [
      { withdrawalRisk: false, clinicianContact: 'not_yet' },
      { withdrawalRisk: true, clinicianContact: 'not_yet' },
      { withdrawalRisk: true, clinicianContact: 'planned' },
      { withdrawalRisk: true, clinicianContact: 'done' },
    ] as const;
    for (const context of contexts) {
      for (const topic of HELP_TOPICS) expect({ topic, known: known.has(helpTopicTemplateId(topic, context)) }).toEqual({ topic, known: true });
    }
    for (const topic of KIT_LEARN_TOPICS) expect(known.has(learnTopicTemplateId(topic))).toBe(true);
    // The spec's two ids with variants are the only values of the map that are not templates themselves.
    expect(Object.values(HELP_TOPIC_TEMPLATES).filter((id) => !known.has(id))).toEqual(['safety.stopping_now']);
    expect(helpTopicTemplateId('drinking-now', contexts[1])).toBe('safety.tonight.withdrawal_risk');
    expect(helpTopicTemplateId('stopping-now', contexts[0])).toBe('safety.stopping_now.logged_no_alcohol');
    expect(helpTopicTemplateId('stopping-now', contexts[2])).toBe('safety.stopping_now.logged_no_alcohol');
    expect(helpTopicTemplateId('stopping-now', contexts[3])).toBe('safety.stopping_now.clinician_plan');
    expect(templateIdForCard('safety.stopping_now', contexts[3])).toBe('safety.stopping_now.clinician_plan');
    expect(stoppingNowReferenceTemplateId('planned')).toBe('safety.stopping_now.logged_no_alcohol');
    expect(learnTopicTemplateId('before-you-stop')).toBe('safety.before_you_stop');
    for (const id of CARDS_WITHOUT_LAST_LINE) expect(known.has(id)).toBe(true);
  });

  it('result cards: the withdrawal and urgent cards carry the four buttons, amber links to the signs', () => {
    expect(RESULT_CARD_ACTIONS.withdrawal).toEqual(['call:alcohol_helpline', 'doctor_script', 'emergency_signs', 'show_someone']);
    expect(RESULT_CARD_ACTIONS.urgent_same_day).toEqual(RESULT_CARD_ACTIONS.withdrawal);
    expect(RESULT_CARD_ACTIONS.amber).toEqual(['emergency_signs']);
    expect(Object.keys(RESULT_CARD_ACTIONS).sort()).toEqual(['abstinence_only', 'amber', 'green', 'pregnancy', 'undisclosed_line', 'urgent_same_day', 'withdrawal']);
  });

  it('under the age re-check gate and the lock a card offers calls, texts, link-outs and help pages only', () => {
    const fixed = Object.keys(CARD_ACTION_GATES);
    const allFixed = new Set(Object.values(SAFETY_CARD_ACTIONS).flat().filter((action) => !action.startsWith('call:') && !action.startsWith('text:')));
    for (const action of allFixed) expect(fixed).toContain(action);
    for (const gate of ['age_recheck', 'locked', 'recovery', 'blocked'] as const) {
      expect(isCardActionAvailable('call:emergency', gate)).toBe(true);
      expect(isCardActionAvailable('text:crisis_line', gate)).toBe(true);
      expect(isCardActionAvailable('emergency_signs', gate)).toBe(true);
      expect(isCardActionAvailable('show_someone', gate)).toBe(true);
      for (const action of ['open_safety_plan', 'add_person', 'retake_safety_check', 'doctor_script', 'im_okay', 'check_in_later', 'leave_screen'] as const) {
        expect({ gate, action, shown: isCardActionAvailable(action, gate) }).toEqual({ gate, action, shown: false });
      }
    }
    expect(isCardActionAvailable('doctor_script', 'onboarding')).toBe(true);
    expect(isCardActionAvailable('retake_safety_check', 'onboarding')).toBe(false);
    for (const action of fixed) expect(isCardActionAvailable(action as keyof typeof CARD_ACTION_GATES, 'app')).toBe(true);
    expect(HELP_ROW_GATES).toEqual({ regionSwitcher: 'always', bodyCheck: 'app_or_onboarding', reportProblem: 'app', retakeSafetyCheck: 'app' });
  });
});

describe('copy files', () => {
  it('one file per feature directory, each owned by a wave-1 module, with ui-kit copy apart from the Kit screens', () => {
    const files = COPY_FILES.map((spec) => spec.file);
    expect(new Set(files).size).toBe(files.length);
    const featureDirs = ['onboarding', 'home', 'checkin', 'ceremony', 'haven', 'lapse', 'sos', 'help', 'kit', 'journey', 'reflection', 'shelf', 'returning', 'talk', 'memory', 'settings'];
    for (const dir of featureDirs) expect(files).toContain(`content/copy/${dir}.json`);
    expect(COPY_FILES.find((spec) => spec.shape === 'UiKitCopy')?.file).toBe('content/copy/ui.json');
    for (const spec of COPY_FILES) {
      expect(spec.file.startsWith('content/safety/')).toBe(spec.owner === 'domain-safety');
      expect(spec.covers.length).toBeGreaterThan(0);
    }
    // Every copy file falls in exactly one lint set (11.5): safety wording and the disclosures in the allow-listed one.
    const inSafetySet = (file: string): boolean => file.startsWith('content/safety/') || file === 'content/copy/disclosures.json';
    expect(constants.CONTENT_LINT_FILE_SETS.safety).toEqual(expect.arrayContaining(['content/safety/copy/**/*.json', 'content/copy/disclosures.json']));
    const signed = COPY_FILES.filter((spec) => inSafetySet(spec.file));
    expect(signed.map((spec) => spec.file).sort()).toEqual([
      'content/copy/disclosures.json', 'content/safety/body-check.json', 'content/safety/copy/pathway.json', 'content/safety/copy/placeholders.json',
      'content/safety/copy/result-cards.json', 'content/safety/copy/safety-check.json', 'content/safety/copy/stopping-choice.json',
      'content/safety/units.json',
    ]);
    // No file of the safety set is a plain `CopyFile`: each has a shape that carries the sign-off record.
    for (const spec of signed) expect(spec.shape).not.toBe('CopyFile');
    // The shell's own strings have a file too (tab bar, not-found).
    expect(COPY_FILES.find((spec) => spec.file === 'content/copy/shell.json')).toMatchObject({ owner: 'companion-content', shape: 'CopyFile', readers: 'shell' });
  });

  it('the three lint sets do not overlap on any file the spec names (11.5: "a file is in exactly one set")', () => {
    const { general, safety, data } = constants.CONTENT_LINT_FILE_SETS;
    const toRegExp = (glob: string): RegExp =>
      new RegExp(`^${glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\//g, '(?:.*/)?').replace(/\*/g, '[^/]*')}$`);
    const setsOf = (file: string): string[] => {
      const hits: string[] = [];
      if (safety.some((glob) => toRegExp(glob).test(file))) hits.push('safety');
      else if (general.some((glob) => toRegExp(glob).test(file))) hits.push('general');
      if (data.some((glob) => toRegExp(glob).test(file))) hits.push('data');
      return hits;
    };
    const expected: Record<string, string> = {
      'content/lines/cairnlet/arrival.json': 'general',
      'content/diary/lullmere.json': 'general',
      'content/notifications/deck.json': 'general',
      'content/copy/home.json': 'general',
      'content/copy/ui.json': 'general',
      'features/home/copy.extra.json': 'general',
      'content/copy/shell.json': 'general',
      'domain/pet/content/vignettes.cairnlet.json': 'general',
      'domain/pet/content/labels.json': 'general',
      'content/copy/disclosures.json': 'safety',
      'content/safety/copy/result-cards.json': 'safety',
      'content/safety/copy/placeholders.json': 'safety',
      'content/safety/registry.signed.json': 'data',
      'content/safety/templates/crisis.self_harm.json': 'safety',
      'content/safety/templates/learn/medicines-exist.json': 'safety',
      'content/safety/copy/safety-check.json': 'safety',
      'content/safety/body-check.json': 'safety',
      'content/safety/units.json': 'safety',
      'content/skills/halt.json': 'safety',
      'shared/safety/plain-lines.json': 'safety',
      'content/safety/registry.json': 'data',
      'content/safety/triage.config.json': 'data',
      'content/safety/age-signal-required.json': 'data',
      'content/safety/lint-allow.json': 'data',
    };
    for (const [file, set] of Object.entries(expected)) expect({ file, sets: setsOf(file) }).toEqual({ file, sets: [set] });
    for (const spec of COPY_FILES) expect(setsOf(spec.file)).toHaveLength(1);
    // Every file that `lintSafetyText` knows by a file id is in the safety set, and domain code outside the pet content is in none.
    for (const file of Object.keys(constants.SAFETY_LINT_FILE_IDS)) expect({ file, sets: setsOf(file) }).toEqual({ file, sets: ['safety'] });
    expect(setsOf('domain/pet/mood.ts')).toEqual([]);
  });

  it('the output filter is run over the general set in a state each text can be shown in (CONTENT_FILTER_RUNS)', () => {
    const runs = constants.CONTENT_FILTER_RUNS;
    expect(runs.map((run) => run.kind)).toEqual(['pet_line', 'notification', 'caption', 'copy']);
    // Only a spoken deck line is judged under guardrails; no run ignores a class.
    expect(runs.filter((run) => run.guardrails === 'per_line').map((run) => run.kind)).toEqual(['pet_line']);
    for (const run of runs) expect(Object.keys(run).sort()).toEqual(['files', 'guardrails', 'kind']);
    expect(Object.values(constants.NO_GUARDRAILS).every((value) => value === false)).toBe(true);
    expect(Object.values(constants.STRICTEST_GUARDRAILS).every((value) => value === true)).toBe(true);
  });
});

describe('slots: two vocabularies, one way to fill each', () => {
  it('interface copy: fillSlots fills what it is given, leaves the rest as written, and never rescans a value', () => {
    expect(fillSlots('How {name} grows', { name: 'Pebb', pet: 'Pebb' })).toBe('How Pebb grows');
    expect(fillSlots('In with {pet}, out with {pet}.', { name: 'Pebb', pet: 'Pebb' })).toBe('In with Pebb, out with Pebb.');
    expect(fillSlots('{k} of {n} alcohol-free days', { k: 3 })).toBe('3 of {n} alcohol-free days');
    expect(slotsOf(fillSlots('{k} of {n} alcohol-free days', { k: 3 }))).toEqual(['n']);
    expect(fillSlots('"{user words}"', { 'user words': 'I did {n} things' })).toBe('"I did {n} things"');
    expect(fillSlots('This plan is still above {reference label}.', { 'reference label': 'the level X describes as heavy drinking' })).toContain('above the level X');
    expect(slotsOf('Call {target}')).toEqual(['target']);
  });

  it('count strings pick zero, one or other, and the slot is filled afterwards', () => {
    const forms = { zero: 'No days yet', one: '{n} day', other: '{n} days' };
    expect([0, 1, 2].map((n) => fillSlots(countForm(n, forms), { n }))).toEqual(['No days yet', '1 day', '2 days']);
    expect(countForm(0, { other: '{n} days' })).toBe('{n} days');
  });

  it('the wire vocabulary is exactly the tokens the contracts define; `{name}` means the nickname there and the companion in copy', () => {
    const tokens = [...Object.values(LINE_SLOT_TOKENS), ...Object.values(PLACEHOLDER_TOKENS), ...Object.values(ROW_TOKENS)];
    expect(Object.keys(WIRE_SLOTS).sort()).toEqual([...tokens].sort());
    expect(WIRE_SLOTS['{name}']).toMatch(/nickname/i);
    expect(COPY_SLOTS.name).toMatch(/companion/i);
    expect(COPY_SLOTS.pet).toMatch(/companion/i);
    for (const slot of Object.keys(COPY_SLOTS)) expect(slot).toMatch(/^[a-zA-Z]+( [a-z]+)*$/);
  });

  it('a companion line gets its number and its reason from one helper, the same on every render', () => {
    const reasons = [FIXTURE_REASON, { id: testId(201), text: 'To be there on Saturdays', createdAt: T0 }, { id: testId(202), text: '   ', createdAt: T0 }];
    const journey = journeyState(MID_BREAK, { showUpDays: 30 });
    expect(lineNumberFor('milestone', journey)).toBe(11);
    expect(lineNumberFor('trail_unlock', journey)).toBe(30);
    expect(lineNumberFor('talk', journey)).toBeNull();
    // Evaluated cut-back counts the on-plan run; a plan that is no longer measured (week null) counts the stretch.
    expect(lineNumberFor('milestone', CUT_BACK_WEEK)).toBe(CUT_BACK_WEEK.onPlanRun);
    expect(lineNumberFor('milestone', { ...CUT_BACK_WEEK, week: null })).toBe(CUT_BACK_WEEK.completedStretchDays);
    const first = reasonForLine(reasons, 'turn-1');
    expect(first).not.toBeNull();
    expect(reasonForLine(reasons, 'turn-1')).toBe(first);
    expect(new Set(Array.from({ length: 40 }, (_, i) => reasonForLine(reasons, `turn-${i}`)?.id)).size).toBe(2);
    expect(reasonForLine([reasons[2]], 'turn-1')).toBeNull();
    expect(lineSlotsFor({ wireText: 'You said: {reason}.', moment: 'talk', journey, reasons, key: 'turn-1' })).toEqual({ reason: first?.text });
    expect(lineSlotsFor({ wireText: '{n} days.', moment: 'milestone', journey, reasons: [], key: 'k' })).toEqual({ n: 11 });
    expect(lineSlotsFor({ wireText: 'Still here.', moment: 'talk', journey, reasons, key: 'k' })).toEqual({});
    expect(lineSlotsFor({ wireText: 'You said: {reason}.', moment: 'talk', journey, reasons: [], key: 'k' })).toEqual({ reason: null });
  });
});

describe('rules stated once in contracts', () => {
  it('the app version is the one in app.json and package.json', () => {
    expect(constants.APP_VERSION).toMatch(APP_VERSION_PATTERN);
    // Read from disk, not imported: contracts imports nothing from outside itself (purity.test.ts).
    const mobileRoot = path.resolve(__dirname, '..', '..');
    const read = (file: string): unknown => JSON.parse(fs.readFileSync(path.join(mobileRoot, file), 'utf8'));
    expect(read('app.json')).toMatchObject({ expo: { version: constants.APP_VERSION } });
    expect(read('package.json')).toMatchObject({ version: constants.APP_VERSION });
  });

  it('nothing is invented about how to reach the publisher: every published value is null until the owner supplies it', () => {
    expect(constants.PUBLISHED).toEqual({ contactAddress: null, privacyPolicyUrl: null, crisisProtocolUrl: null });
  });

  it('a cut-back plan is "evaluated" only while a measured week exists', () => {
    expect(isCutBackEvaluated(CUT_BACK_WEEK)).toBe(true);
    expect(isCutBackEvaluated({ ...CUT_BACK_WEEK, week: null })).toBe(false);
    expect(isCutBackEvaluated({ goal: CUT_BACK_WEEK.goal, week: { budgetGrams: 112, usedGrams: 0, dryDays: 0, dryDaysTarget: 3, evaluated: false } })).toBe(false);
    expect(isCutBackEvaluated(GREEN_NEW_USER)).toBe(false);
  });

  it('R-CB-2: a budget of five heavy days or more is a heavy budget', () => {
    expect(isHeavyBudget(399, DRAFT_TRIAGE_CONFIG)).toBe(false);
    expect(isHeavyBudget(400, DRAFT_TRIAGE_CONFIG)).toBe(true);
    expect(isHeavyBudget(200, { heavyDailyGrams: 40 })).toBe(true);
  });

  it('the static-pose table covers every mood, and no flag stills the pacer, listening or concern', () => {
    expect(Object.keys(constants.STATIC_POSE_RULE).sort()).toEqual([...constants.PET_MOODS].sort());
    for (const mood of ['calm_breathing', 'listening', 'concerned_loving'] as const) expect(constants.STATIC_POSE_RULE[mood]).toEqual([]);
    expect(constants.STATIC_POSE_RULE.proud).toContain('stop_praise_blocked');
    expect(Object.entries(constants.STATIC_POSE_RULE).filter(([, when]) => when.includes('stop_praise_blocked')).map(([mood]) => mood)).toEqual(['proud']);
  });

  it('wearables: every place is for an item of the unlock list, and the Dawn palette is not an item', () => {
    const wearables = UNLOCK_LIST.filter((item) => item.kind === 'wearable').map((item) => item.id);
    expect(Object.keys(constants.WEARABLE_PLACE).sort()).toEqual([...wearables].sort());
    expect(UNLOCK_LIST.find((item) => item.id === constants.PALETTE_DAWN_ID)?.kind).toBe('palette');
    expect(Object.keys(constants.WEARABLE_PLACE)).not.toContain(constants.PALETTE_DAWN_ID);
  });

  it('deck constraints, the two line scopes and the craving hint are named once', () => {
    expect(Object.keys(constants.DECK_CONSTRAINT_MEANINGS).sort()).toEqual(['low_mood_ok', 'n_plural', 'n_singular', 'not_quiet_window', 'not_soft_landing', 'reason']);
    expect(constants.RECENT_LINE_SCOPES).toEqual(['recent', 'crisis']);
    expect(constants.CRAVING_STILL_STRONG).toBe('still_strong');
    expect(constants.CHAT_TRIM_KEEP_TURNS).toBeLessThan(constants.CHAT_HISTORY_CAPS.maxTurns);
  });

  it('the body-check outcome: an emergency sign wins, then a milder one; the log gets two booleans and no sign', () => {
    expect(bodyCheckOutcome([])).toBe('none');
    expect(bodyCheckOutcome([BODY_CHECK_MILDER_SIGNS[0]])).toBe('milder');
    expect(bodyCheckOutcome([BODY_CHECK_MILDER_SIGNS[0], BODY_CHECK_EMERGENCY_SIGNS[2]])).toBe('emergency');
    expect(bodyCheckEventFlags([BODY_CHECK_MILDER_SIGNS[1]])).toEqual({ emergencySign: false, milderSign: true });
    expect(bodyCheckEventFlags([BODY_CHECK_EMERGENCY_SIGNS[0], BODY_CHECK_MILDER_SIGNS[1]])).toEqual({ emergencySign: true, milderSign: true });
    expect(bodyCheckEventFlags([])).toEqual({ emergencySign: false, milderSign: false });
  });

  it('the open crisis: its scope leads with the category\'s first line, and nothing is pinned or seeded when it is unknown', () => {
    const session = newSessionInfo(T0);
    expect(session.openCrisis).toBeNull();
    expect(crisisScopeLineIds(null)).toEqual([]);
    expect(pinnedCrisisCardId(null)).toBeNull();
    const opened = openCrisisWith(session, 'violence', T0);
    expect(rememberCrisisLine(session, 'violence.follow.1')).toBe(session);
    expect(rememberCrisisLine(opened, null)).toBe(opened);
    const talked = ['violence.first', 'violence.follow.1', 'violence.follow.2', 'violence.follow.1'].reduce(rememberCrisisLine, opened);
    expect(talked.openCrisis?.lineIds).toEqual(['violence.first', 'violence.follow.2', 'violence.follow.1']);
    expect(crisisScopeLineIds(talked.openCrisis)).toEqual(['violence.first', 'violence.follow.2', 'violence.follow.1']);
    expect(crisisScopeLineIds(opened.openCrisis)).toEqual(['violence.first']);
    expect(pinnedCrisisCardId(opened.openCrisis)).toBe('crisis.unsafe');
    // A card of another category takes over the crisis and keeps what was already said.
    const other = openCrisisWith(talked, 'poisoning', T0);
    expect(crisisScopeLineIds(other.openCrisis)[0]).toBe('poisoning.first');
    expect(other.openCrisis?.lineIds).toEqual(talked.openCrisis?.lineIds);
    for (const category of EMERGENCY_CATEGORIES) expect(pinnedCrisisCardId({ category, at: T0, lineIds: [] })).toMatch(/^crisis\./);
  });

  it('what the body-check rule owes always has a route: the screen, the check, both, or nothing', () => {
    const returnTo = ROUTES.tabs.home;
    expect(bodyCheckRoute({ due: null, showStoppingNowScreen: false, stoppingNowContext: null })).toBeNull();
    expect(bodyCheckRoute({ due: 'stop_moment', showStoppingNowScreen: true, stoppingNowContext: 'chose_to_stop' })).toBe('/stopping-now?context=chose_to_stop&check=stop_moment');
    // The 7-day rule skipped the screen: the check is still owed.
    expect(bodyCheckRoute({ due: 'stop_moment', showStoppingNowScreen: false, stoppingNowContext: 'logged_no_alcohol' })).toBe('/body-check?context=stop_moment');
    expect(bodyCheckRoute({ due: 'watch', showStoppingNowScreen: false, stoppingNowContext: null }, { returnTo })).toBe('/body-check?context=watch&returnTo=%2F(tabs)');
    // The 10.4 repeat: with a watch check, and on its own when no check is owed.
    expect(bodyCheckRoute({ due: 'watch', showStoppingNowScreen: true, stoppingNowContext: 'clinician_plan' })).toBe('/stopping-now?context=clinician_plan&check=watch');
    expect(bodyCheckRoute({ due: null, showStoppingNowScreen: true, stoppingNowContext: 'logged_no_alcohol' })).toBe('/stopping-now?context=logged_no_alcohol&check=none');
    // A reference view carries no context and so records nothing.
    expect(ROUTES.stoppingNow()).toBe('/stopping-now');
  });

  it('the test registry has an id per entry, as a real one does', () => {
    const ids = Object.values(TEST_REGISTRY.regions).flat().map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('test ids', () => {
  it('help-button is fixed by the spec', () => {
    expect(TEST_IDS.helpButton).toBe('help-button');
  });

  it('e2e helpers: the focused-screen selector, the deck-tagged reaction line and the R-T3 rows', () => {
    expect(focusedSelector(TEST_IDS.helpButton)).toBe('[data-testid="help-button"]:not([inert] *):visible');
    expect(TEST_IDS.checkIn.reactionLine('checkin_logged')).toBe('check-in-line-checkin-logged');
    expect(TEST_IDS.checkIn.reactionLine(null)).toBe('check-in-line-none');
    expect(TEST_IDS.checkIn.andYesterday).toBe('check-in-and-yesterday');
    expect(TEST_IDS.checkIn.update).toBe('check-in-update');
    expect(HEADER_HEIGHT).toBeGreaterThanOrEqual(MIN_TARGET);
  });

  it('builders make kebab-case ids', () => {
    expect(TEST_IDS.screen('/check-in')).toBe('screen-check-in');
    expect(TEST_IDS.safety.card('crisis.self_harm')).toBe('safety-card-crisis-self-harm');
    expect(TEST_IDS.safety.action('im_okay')).toBe('card-action-im-okay');
    expect(TEST_IDS.safety.action('call:crisis_line')).toBe('card-action-call-crisis-line');
    expect(TEST_IDS.pet.rigCell('duskloaf', 5, 'calm_breathing')).toBe('rig-duskloaf-5-calm-breathing');
    expect(TEST_IDS.sos.rating(10)).toBe('sos-rating-10');
    expect(TEST_IDS.lapse.tonightCard).toBe(TEST_IDS.safety.card('safety.tonight'));
    expect(TEST_IDS.ai.reportSheet).toBe(TEST_IDS.sheet('report'));
    expect(TEST_IDS.help.sheet).toBe(TEST_IDS.sheet('help'));
    // Ids the kit derived from a sheet's own id are the contract ids now.
    expect(TEST_IDS.breakCardOk).toBe(`${TEST_IDS.sheet('break_card')}-ok`);
    expect(TEST_IDS.ai.reportNotSent).toBe(`${TEST_IDS.ai.reportSheet}-not-sent`);
    // [I understand] has one id, and it is not the generic card-action one.
    expect(TEST_IDS.safety.stoppingNowUnderstand).toBe('stopping-now-understand');
    expect(TEST_IDS.safety.action('understand')).not.toBe(TEST_IDS.safety.stoppingNowUnderstand);
    // The reach-a-person sheet can open over the SOS tool screen: their answer buttons differ.
    expect(TEST_IDS.reachPerson.yes).not.toBe(TEST_IDS.sos.reachedYes);
    expect(TEST_IDS.reachPerson.notThisTime).not.toBe(TEST_IDS.sos.reachedNo);
  });

  it('static ids are unique', () => {
    const collect = (value: unknown): string[] =>
      typeof value === 'string' ? [value] : value !== null && typeof value === 'object' ? Object.values(value).flatMap(collect) : [];
    const ids = collect(TEST_IDS);
    const seen = new Map<string, number>();
    for (const id of ids) seen.set(id, (seen.get(id) ?? 0) + 1);
    const duplicates = [...seen].filter(([, count]) => count > 1).map(([id]) => id);
    expect(duplicates).toEqual([]);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });
});

describe('theme tokens (12.8)', () => {
  const luminance = (hex: string): number => {
    const channel = (offset: number): number => {
      const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
      return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  };
  const contrast = (a: string, b: string): number => {
    const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (high + 0.05) / (low + 0.05);
  };

  it('carries the table of 12.8', () => {
    expect(lightColors).toEqual({
      bg: '#FBF6EE', surface: '#FFFFFF', text: '#2A2D3A', textSecondary: '#5A5F6E', action: '#1F6F6B', onAction: '#FFFFFF', sos: '#6B3FA0',
      onSos: '#FFFFFF', safetySurface: '#FFFFFF', safetyBar: '#2A2D3A', emergency: '#B3261E', onEmergency: '#FFFFFF', gauge: '#3F8FC4',
    });
    expect(darkColors).toEqual({
      bg: '#1E2233', surface: '#262B40', text: '#F4F1EA', textSecondary: '#B9BDCC', action: '#7CC6A4', onAction: '#1E2233', sos: '#B79BE8',
      onSos: '#1E2233', safetySurface: '#11131F', safetyBar: '#F4F1EA', emergency: '#F2B8B5', onEmergency: '#1E2233', gauge: '#8DBBE0',
    });
    expect(Object.values(spacing)).toEqual([4, 8, 12, 16, 24, 32]);
    expect(Object.values(radii)).toEqual([12, 20, 999]);
    expect(Object.values(typeScale)).toEqual([15, 17, 20, 24, 32]);
    expect(MIN_TARGET).toBe(48);
  });

  it('every text pair reaches 4.5:1 in both themes', () => {
    for (const theme of ['light', 'dark'] as const) {
      for (const [foreground, background] of TEXT_PAIRS) {
        expect(contrast(colors[theme][foreground], colors[theme][background])).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('the gauge is never the emergency red', () => {
    for (const theme of ['light', 'dark'] as const) expect(colors[theme].gauge).not.toBe(colors[theme].emergency);
  });
});
