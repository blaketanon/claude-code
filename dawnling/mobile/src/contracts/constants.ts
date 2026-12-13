// Every number, key and name the specification fixes, one named export each, with the section it comes from.
// Pure: no react, react-native or expo import. Where the spec gives a table, the table is transcribed.
// Values marked DRAFT are pending the Clinical Safety Owner's sign-off (decision D3); change them here only.
import type {
  CrisisCountGroup, CountryCode, DeckConstraint, GoalMode, GrantReason, KeepsakeKind, LocalDay, LoggedCardCategory, PetMood, RiskCategory,
  ScriptedMoment, SosTool, SpeciesId, Stage, UnitSystem,
} from './types';

export { BODY_LIMIT_BYTES, CLIENT_TIMEOUT_MS, WIRE_LIMITS } from './generated/protocol/common';
export { LINE_LIMITS, NO_GUARDRAILS, STRICTEST_GUARDRAILS } from './generated/protocol/companion';
export { CRISIS_COUNT_MAX, CRISIS_METRICS_CADENCE_DAYS } from './generated/protocol/metrics';
export { REGISTRY_MAX_FUTURE_ISSUE_HOURS } from './generated/protocol/registry';
export { INSTALL_ID_BYTES } from './generated/protocol/session';
export {
  BACKUP_FORMAT, BACKUP_KDF, CHAT_TEXT_MAX_CHARS, DIAG_BUFFER_SIZE, EXPORT_FORMAT, FACT_MAX_CHARS, MAX_FACTS, MAX_REASONS, MAX_SUPPORTERS,
  NOTE_MAX_CHARS, REASON_MAX_CHARS, RECENT_LINE_IDS_STORED, SCHEMA_VERSION,
} from './schemas/stores';
export { FIRST_SEQ } from './schemas/events';
export { NAME_MAX_CHARS } from './schemas/domain';

// ===================================================================================================
// 1.1 Name
// ===================================================================================================

/** Working name. Code uses this constant; the string is never hard-coded anywhere else. */
export const APP_NAME = 'Dawnling';
/** Placeholder bundle id (neutral; no alcohol or sobriety wording). */
export const BUNDLE_ID = 'app.dawncompanion.mobile';
/**
 * The running build's version, 'MAJOR.MINOR.PATCH': what R-VER-1 compares with `RemoteConfig.minAppVersion`,
 * what a diagnostics record carries and what About shows (the `{version}` copy slot). It equals `expo.version`
 * in mobile/app.json and `version` in mobile/package.json (constants.test.ts checks both), so no module
 * reads either file or a native API for it.
 */
export const APP_VERSION = '1.0.0';
/**
 * What the app may print about how to reach its publisher (10.13, 13.3). NOTHING IS PUBLISHED YET: every
 * value is null until the owner supplies the real one, and nobody writes a placeholder address or link here.
 * While a value is null its surface leaves it out: About shows no contact or policy row, and a report that
 * could not be sent uses the `ai.reportNotSentNoContact` wording of `UiKitCopy` (never an address slot left
 * empty). A release with a null here fails the release checklist; it is not a build error.
 */
export const PUBLISHED: { contactAddress: string | null; privacyPolicyUrl: string | null; crisisProtocolUrl: string | null } = {
  contactAddress: null,
  privacyPolicyUrl: null,
  crisisProtocolUrl: null,
};

// ===================================================================================================
// 7.1 Units and regions; R-TRI-10 purchase ages
// ===================================================================================================

/** 7.1: US 14 g, GB 8 g, CA 13.45 g, AU 10 g, ZZ 10 g ("standard drink"). */
export const UNIT_SYSTEMS: Record<CountryCode, UnitSystem> = {
  US: { country: 'US', label: 'standard drink', gramsPerUnit: 14 },
  GB: { country: 'GB', label: 'unit', gramsPerUnit: 8 },
  CA: { country: 'CA', label: 'standard drink', gramsPerUnit: 13.45 },
  AU: { country: 'AU', label: 'standard drink', gramsPerUnit: 10 },
  ZZ: { country: 'ZZ', label: 'standard drink', gramsPerUnit: 10 },
};

/** 7.1 `Grams`: grams of pure alcohol = ml x ABV x 0.789. */
export const ETHANOL_GRAMS_PER_ML = 0.789;

/** Launch regions in picker order (1.3); ZZ is the international fallback. Names are data, not copy. */
export const COUNTRIES: readonly { code: CountryCode; name: string }[] = [
  { code: 'US', name: 'United States' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'CA', name: 'Canada' },
  { code: 'AU', name: 'Australia' },
  { code: 'ZZ', name: 'Somewhere else' },
];

/** English names of the ISO 3166-2 codes in the wire protocol's SUB_REGION_CODES (the picker lists these). */
export const SUB_REGION_NAMES: Record<string, string> = {
  'US-AL': 'Alabama', 'US-AK': 'Alaska', 'US-AZ': 'Arizona', 'US-AR': 'Arkansas', 'US-CA': 'California', 'US-CO': 'Colorado',
  'US-CT': 'Connecticut', 'US-DE': 'Delaware', 'US-DC': 'District of Columbia', 'US-FL': 'Florida', 'US-GA': 'Georgia', 'US-HI': 'Hawaii',
  'US-ID': 'Idaho', 'US-IL': 'Illinois', 'US-IN': 'Indiana', 'US-IA': 'Iowa', 'US-KS': 'Kansas', 'US-KY': 'Kentucky', 'US-LA': 'Louisiana',
  'US-ME': 'Maine', 'US-MD': 'Maryland', 'US-MA': 'Massachusetts', 'US-MI': 'Michigan', 'US-MN': 'Minnesota', 'US-MS': 'Mississippi',
  'US-MO': 'Missouri', 'US-MT': 'Montana', 'US-NE': 'Nebraska', 'US-NV': 'Nevada', 'US-NH': 'New Hampshire', 'US-NJ': 'New Jersey',
  'US-NM': 'New Mexico', 'US-NY': 'New York', 'US-NC': 'North Carolina', 'US-ND': 'North Dakota', 'US-OH': 'Ohio', 'US-OK': 'Oklahoma',
  'US-OR': 'Oregon', 'US-PA': 'Pennsylvania', 'US-RI': 'Rhode Island', 'US-SC': 'South Carolina', 'US-SD': 'South Dakota',
  'US-TN': 'Tennessee', 'US-TX': 'Texas', 'US-UT': 'Utah', 'US-VT': 'Vermont', 'US-VA': 'Virginia', 'US-WA': 'Washington',
  'US-WV': 'West Virginia', 'US-WI': 'Wisconsin', 'US-WY': 'Wyoming',
  'GB-ENG': 'England', 'GB-NIR': 'Northern Ireland', 'GB-SCT': 'Scotland', 'GB-WLS': 'Wales',
  'CA-AB': 'Alberta', 'CA-BC': 'British Columbia', 'CA-MB': 'Manitoba', 'CA-NB': 'New Brunswick', 'CA-NL': 'Newfoundland and Labrador',
  'CA-NS': 'Nova Scotia', 'CA-NT': 'Northwest Territories', 'CA-NU': 'Nunavut', 'CA-ON': 'Ontario', 'CA-PE': 'Prince Edward Island',
  'CA-QC': 'Quebec', 'CA-SK': 'Saskatchewan', 'CA-YT': 'Yukon',
  'AU-ACT': 'Australian Capital Territory', 'AU-NSW': 'New South Wales', 'AU-NT': 'Northern Territory', 'AU-QLD': 'Queensland',
  'AU-SA': 'South Australia', 'AU-TAS': 'Tasmania', 'AU-VIC': 'Victoria', 'AU-WA': 'Western Australia',
};

/** The age gate: 18+ everywhere (10.10). */
export const MIN_AGE = 18;
/**
 * R-TRI-10 legal purchase age (UNVERIFIED: counsel to confirm): US 21; CA 18 in AB, MB, QC and 19 elsewhere;
 * GB 18; AU 18; ZZ 18. `bySubRegion` overrides `default`.
 */
export const LEGAL_PURCHASE_AGE: Record<CountryCode, { default: 18 | 19 | 21; bySubRegion: Record<string, 18 | 19 | 21> }> = {
  US: { default: 21, bySubRegion: {} },
  CA: { default: 19, bySubRegion: { 'CA-AB': 18, 'CA-MB': 18, 'CA-QC': 18 } },
  GB: { default: 18, bySubRegion: {} },
  AU: { default: 18, bySubRegion: {} },
  ZZ: { default: 18, bySubRegion: {} },
};

// ===================================================================================================
// 8.1 Time
// ===================================================================================================

/** R-T1 default rollover hour (decision D19: 04:00 local, user-adjustable). */
export const DEFAULT_ROLLOVER_HOUR = 4;
/** R-T3: between 04:00 and 11:59 local the check-in asks about yesterday; from this hour it asks about today. */
export const CHECK_IN_TODAY_FROM_HOUR = 12;
/** R-T5: `clockSuspect` when journeyDay(now) is more than this many days after the latest non-suspect event day. */
export const CLOCK_SUSPECT_FORWARD_DAYS = 400;
/** R-T5: `clockSuspect` when now is more than this many hours before the latest non-suspect event's `at`. */
export const CLOCK_SUSPECT_BACKWARD_HOURS = 48;
/** R-T6 time buckets on the local clock, as [first hour, last hour] inclusive. Night wraps midnight. */
export const TIME_BUCKET_HOURS = {
  morning: [5, 10],
  afternoon: [11, 16],
  evening: [17, 20],
  night: [21, 4],
} as const;
/** R-T7: cut-back weeks start on Monday (1) by default and on Sunday (0) by default for the US. */
export const DEFAULT_WEEK_STARTS_ON: Record<CountryCode, 0 | 1> = { US: 0, GB: 1, CA: 1, AU: 1, ZZ: 1 };

// ===================================================================================================
// 4.3, 4.12 Roots and stages
// ===================================================================================================

/** 4.3 "Roots source" table. */
export const ROOTS = {
  firstWin: 2,
  checkIn: 2,
  goalDay: 3,
  recoveryAction: 1,
  preInstallPerDay: 3,
  /** Pre-install credit is capped at 60 Roots in total, so nobody starts above stage 2. */
  preInstallCap: 60,
} as const;
/** Structural daily cap: 2 + 3 + 1 (R-GROW-5, I-CAP). */
export const ROOTS_DAILY_CAP = 6;
/** R-GROW-4: a goal-day grant is issued only if today - d <= 30 at grant time. */
export const GOAL_DAY_BACK_CREDIT_DAYS = 30;
/** 5.6: at most 3,650 days can be backdated. */
export const MAX_BACKDATED_DAYS = 3650;

/** Roots needed for stages 1..5 (4.3). `stage` = the highest stage whose threshold <= Roots (R-GROW-6). */
export const STAGE_THRESHOLDS: readonly [0, 18, 84, 360, 1080] = [0, 18, 84, 360, 1080];
export const STAGE_NAMES: Record<Stage, string> = { 1: 'Hatchling', 2: 'Sprout', 3: 'Finder', 4: 'Keeper', 5: 'Luminary' };
export const STAGES: readonly Stage[] = [1, 2, 3, 4, 5];
/** 4.3 "Arriving with history": the catch-up montage plays when banked Roots reach stage 2. */
export const CATCH_UP_MONTAGE_MIN_ROOTS = 18;

/**
 * Idempotency keys of grants. Roots keys are the spec's (4.3 table). Bond keys follow the same pattern;
 * `n` numbers the grants of a kind with a daily limit above 1 (4.8).
 */
export const grantKey = {
  firstWin: (): string => 'first_win',
  checkIn: (actDay: LocalDay): string => `${actDay}:check_in`,
  goalDay: (forDay: LocalDay): string => `${forDay}:goal_day`,
  recoveryAction: (actDay: LocalDay): string => `${actDay}:recovery_action`,
  preInstall: (): string => 'pre_install',
  /** Bond grant with a daily limit of 1. */
  bondDaily: (reason: GrantReason, day: LocalDay): string => `${day}:${reason}`,
  /** Bond grant with a daily limit above 1 (SOS tool: 2, petting: 3); n starts at 1. */
  bondDailyNth: (reason: GrantReason, day: LocalDay, n: number): string => `${day}:${reason}:${n}`,
  /** Weekly reflection: 1 per week, keyed by the week's first day. */
  bondWeekly: (reason: GrantReason, weekOf: LocalDay): string => `${weekOf}:${reason}`,
  /** Granted once ever (clinician contact, safety plan). */
  bondOnce: (reason: GrantReason): string => reason,
} as const;

// ===================================================================================================
// 4.8 Bond
// ===================================================================================================

/** 4.8 table: XP per action and how often it counts. Chatting earns nothing. */
export const BOND_ACTIONS: Record<Extract<GrantReason, `bond_${string}`>, { xp: number; limit: 'daily' | 'weekly' | 'once'; perPeriod: number }> = {
  bond_check_in: { xp: 5, limit: 'daily', perPeriod: 1 },
  bond_note: { xp: 2, limit: 'daily', perPeriod: 1 },
  bond_reason: { xp: 10, limit: 'daily', perPeriod: 1 },
  bond_sos: { xp: 10, limit: 'daily', perPeriod: 2 },
  bond_reached_out: { xp: 10, limit: 'daily', perPeriod: 1 },
  bond_plan: { xp: 10, limit: 'daily', perPeriod: 1 },
  bond_plan_followup: { xp: 5, limit: 'daily', perPeriod: 1 },
  bond_debrief: { xp: 10, limit: 'daily', perPeriod: 1 },
  bond_reflection: { xp: 20, limit: 'weekly', perPeriod: 1 },
  bond_clinician: { xp: 20, limit: 'once', perPeriod: 1 },
  bond_safety_plan: { xp: 10, limit: 'once', perPeriod: 1 },
  bond_return: { xp: 5, limit: 'daily', perPeriod: 1 },
  bond_petting: { xp: 1, limit: 'daily', perPeriod: 3 },
};
/** Bond granted on one journey day <= 40 (I-CAP). */
export const BOND_DAILY_CAP = 40;
/** Cumulative XP for levels 1..10. */
export const BOND_LEVEL_THRESHOLDS: readonly number[] = [0, 40, 120, 260, 480, 800, 1250, 1850, 2600, 3500];
export const BOND_MAX_LEVEL = 10;

// ===================================================================================================
// 4.8, 4.9 Unlock list (fixed and visible; no currency, shop, randomness or rarity)
// ===================================================================================================

export type UnlockCondition = { stage: Stage } | { showUpDays: number } | { bondLevel: number };
export type UnlockKind = 'wearable' | 'decor' | 'idle_animation' | 'touch_response' | 'palette' | 'title';
export interface UnlockItem { id: string; kind: UnlockKind; name: string; colour: string | null; condition: UnlockCondition }

/** Ids are what `Pet.wearing` and `Pet.display` hold for wardrobe and decor. */
export const UNLOCK_LIST: readonly UnlockItem[] = [
  { id: 'scarf_teal', kind: 'wearable', name: 'Plain scarf', colour: '#1F6F6B', condition: { stage: 2 } },
  { id: 'leaf_cap', kind: 'wearable', name: 'Leaf cap', colour: null, condition: { showUpDays: 21 } },
  { id: 'idle_stretch', kind: 'idle_animation', name: 'Idle animation "stretch"', colour: null, condition: { bondLevel: 2 } },
  { id: 'scarf_plum', kind: 'wearable', name: 'Plum scarf', colour: '#6B3FA0', condition: { bondLevel: 3 } },
  { id: 'scarf_sun', kind: 'wearable', name: 'Sun scarf', colour: '#E6C65C', condition: { bondLevel: 3 } },
  { id: 'touch_second', kind: 'touch_response', name: 'Second touch response', colour: null, condition: { bondLevel: 4 } },
  { id: 'knitted_hat', kind: 'wearable', name: 'Knitted hat', colour: null, condition: { bondLevel: 5 } },
  { id: 'decor_wind_chime', kind: 'decor', name: 'Wind chime', colour: null, condition: { bondLevel: 6 } },
  { id: 'idle_hum', kind: 'idle_animation', name: 'Idle animation "hum"', colour: null, condition: { bondLevel: 7 } },
  { id: 'carried_object', kind: 'wearable', name: 'Carried object', colour: null, condition: { bondLevel: 8 } },
  { id: 'decor_reading_rug', kind: 'decor', name: 'Reading rug', colour: null, condition: { bondLevel: 9 } },
  { id: 'palette_dawn', kind: 'palette', name: '"Dawn" accent palette', colour: null, condition: { bondLevel: 10 } },
  { id: 'title_old_friends', kind: 'title', name: 'Title "Old friends"', colour: null, condition: { bondLevel: 10 } },
];
/**
 * The id of the level-10 "Dawn" accent palette in UNLOCK_LIST. The user's choice to use it is stored in
 * `Pet.wearing` like a wearable, but it is a colour change, not an item: `buildView` carries it through
 * `PetView.wearing`, it does not count against WEARABLE_LIMIT and it is not named in the label.
 */
export const PALETTE_DAWN_ID = 'palette_dawn';
/**
 * Where each wearable sits (4.9). Two items in one place would be painted over each other, so at most ONE
 * item per place is drawn (the first in `Pet.wearing` wins) and the wardrobe offers one per place: to change
 * a scarf it removes the old id rather than appending the new one.
 */
export const WEARABLE_PLACE = {
  scarf_teal: 'neck',
  scarf_plum: 'neck',
  scarf_sun: 'neck',
  leaf_cap: 'head',
  knitted_hat: 'head',
  carried_object: 'hand',
} as const satisfies Record<string, 'neck' | 'head' | 'hand'>;
/** 4.8 level 8: the carried object by species. */
export const CARRIED_OBJECT_NAMES: Record<SpeciesId, string> = { cairnlet: 'Tiny lantern', lullmere: 'Ribbon of kelp', duskloaf: 'Star pin' };
/** 4.9: one worn item until stage 4, two after. */
export const WEARABLE_LIMIT: Record<Stage, 1 | 2 | 0> = { 1: 0, 2: 1, 3: 1, 4: 2, 5: 2 };
/** 4.9: the Haven's three display slots (viewBox 0 0 360 240). */
export const HAVEN_DISPLAY_SLOTS: readonly [{ x: 140; y: 150 }, { x: 200; y: 146 }, { x: 232; y: 152 }] = [
  { x: 140, y: 150 },
  { x: 200, y: 146 },
  { x: 232, y: 152 },
];
/** 4.11: "Meet a different companion" at most once every 30 days. */
export const COMPANION_CHANGE_MIN_DAYS = 30;

// ===================================================================================================
// 4.2 Species
// ===================================================================================================

export const SPECIES_ORDER: readonly SpeciesId[] = ['cairnlet', 'lullmere', 'duskloaf'];
export const SPECIES: Record<SpeciesId, { name: string; defaultPetName: string; havenTheme: string }> = {
  cairnlet: { name: 'Cairnlet', defaultPetName: 'Pebb', havenTheme: 'Mossy Ledge' },
  lullmere: { name: 'Lullmere', defaultPetName: 'Sola', havenTheme: 'Tide Shelf' },
  duskloaf: { name: 'Duskloaf', defaultPetName: 'Brindle', havenTheme: 'Lantern Loft' },
};
/** 4.1 accessibility: the word for each mood in the generated label ("..., looking {mood word}"). */
export const PET_MOOD_WORDS: Record<PetMood, string> = {
  content: 'content',
  joyful: 'joyful',
  sleepy: 'sleepy',
  concerned_loving: 'attentive',
  proud: 'proud',
  playful: 'playful',
  listening: 'listening',
  calm_breathing: 'breathing slowly',
  celebrating: 'celebrating',
};
export const PET_MOODS: readonly PetMood[] = [
  'content', 'joyful', 'sleepy', 'concerned_loving', 'proud', 'playful', 'listening', 'calm_breathing', 'celebrating',
];
/**
 * What can make a mood's pose static (4.7, R-REACT-1, R-PAUSE-3):
 *   cap                  a read-the-room cap: soft landing, gentle day, crisis, intoxicated or paused is
 *                        active, or today's reported mood is the lowest
 *   stop_praise_blocked  `flags.stopPraiseBlocked`
 *   lowest_mood          today's reported mood is the lowest
 *   paused               `flags.paused`
 */
export type StaticPoseCondition = 'cap' | 'stop_praise_blocked' | 'lowest_mood' | 'paused';
/**
 * The static-pose table behind `PetRules.isPoseStatic` (./ports/rules.ts): a mood is drawn static when ANY
 * condition listed for it holds, and a mood with none listed is never made static by a flag. The three moods
 * with an empty list are the ones a person may be relying on: the breathing pacer, listening and concern.
 */
export const STATIC_POSE_RULE: Record<PetMood, readonly StaticPoseCondition[]> = {
  proud: ['cap', 'stop_praise_blocked'],
  celebrating: ['cap'],
  joyful: ['cap'],
  playful: ['lowest_mood'],
  content: ['paused'],
  sleepy: ['paused'],
  listening: [],
  concerned_loving: [],
  calm_breathing: [],
};

// ===================================================================================================
// 4.4, 4.5 Marks and the Trail
// ===================================================================================================

/** R-MARK-1: cumulative goal days at which the nine marks fill. */
export const MARK_THRESHOLDS: readonly number[] = [1, 3, 7, 14, 30, 60, 90, 180, 365];

/** 4.5 "Show-up days" table. `id` is what `JourneyState.trailStructures` holds. Slot centres are in the Haven viewBox. */
export const TRAIL_STRUCTURES = [
  { showUpDays: 1, id: 'door_lantern', name: 'Door lantern', slot: { x: 52, y: 150 } },
  { showUpDays: 3, id: 'sprouting_planter', name: 'Sprouting planter', slot: { x: 300, y: 186 } },
  { showUpDays: 7, id: 'sunrise_window', name: 'Sunrise window', slot: { x: 86, y: 96 } },
  { showUpDays: 14, id: 'hammock_corner', name: 'Hammock corner', slot: { x: 286, y: 120 } },
  { showUpDays: 21, id: 'stepping_stones', name: 'Stepping stones', slot: { x: 190, y: 204 } },
  { showUpDays: 30, id: 'young_tree', name: 'Young tree', slot: { x: 322, y: 110 } },
  { showUpDays: 45, id: 'bird_table', name: 'Bird table', slot: { x: 34, y: 112 } },
  { showUpDays: 60, id: 'bench', name: 'Bench under the tree', slot: { x: 316, y: 170 } },
  { showUpDays: 90, id: 'skylight', name: 'Skylight', slot: { x: 180, y: 30 } },
  { showUpDays: 120, id: 'little_bridge', name: 'Little bridge', slot: { x: 120, y: 196 } },
  { showUpDays: 150, id: 'herb_bed', name: 'Herb bed', slot: { x: 236, y: 198 } },
  { showUpDays: 180, id: 'garden_gate', name: 'Garden gate', slot: { x: 12, y: 176 } },
  { showUpDays: 240, id: 'lookout_perch', name: 'Lookout perch', slot: { x: 258, y: 62 } },
  { showUpDays: 300, id: 'warm_stove', name: 'Warm stove', slot: { x: 70, y: 176 } },
] as const;
export type TrailStructureId = (typeof TRAIL_STRUCTURES)[number]['id'];
/** R-TRAIL-1 thresholds, including the first year ring at 365. */
export const TRAIL_THRESHOLDS: readonly number[] = [1, 3, 7, 14, 21, 30, 45, 60, 90, 120, 150, 180, 240, 300, 365];
/** 365, then every 365: one more year ring each year (4.5). */
export const YEAR_RING_EVERY_DAYS = 365;
/**
 * Id of the n-th year ring (n starts at 1) in `JourneyState.trailStructures`. The name the user gives the
 * ring's constellation (4.5: "a constellation of 5 stars in the sky that the user names") is stored under the
 * same id: `UserContent.keepsakeTexts[yearRingId(n)].userWords`. Like every keepsake text it is screened by
 * the lexicon before it is saved, can be edited or deleted, and never enters the log.
 */
export const yearRingId = (n: number): string => `year_ring:${n}`;
/** R-TRAIL-2 lantern aggregation: 7 lanterns = 1 week-lamp, 4 week-lamps = 1 moon-lamp, counted with showUpDays mod 365. */
export const LANTERNS = { perWeekLamp: 7, daysPerMoonLamp: 28, yearDays: 365, maxLanterns: 6, maxWeekLamps: 3, maxMoonLamps: 13 } as const;
/** 4.5: after 30+ days away the ground gains 9 seeded wildflower dots. */
export const WILDFLOWERS = { afterDaysAway: 30, count: 9 } as const;

// ===================================================================================================
// 4.6, 8.6, 11.2 Keepsakes, milestones and ceremonies
// ===================================================================================================

/** Stretch milestones (R-KEEP-1, 11.2) and their keepsake names (4.6). */
export const STRETCH_KEEPSAKES = [
  { days: 1, title: 'First Light' },
  { days: 3, title: 'Three Stones' },
  { days: 7, title: 'Seven Mornings' },
  { days: 14, title: 'Woven Band' },
  { days: 30, title: 'Moonturn' },
  { days: 60, title: 'Deep Roots' },
  { days: 90, title: 'Season Stone' },
  { days: 180, title: 'Half Circle' },
  { days: 365, title: 'Full Circle' },
] as const;
export const STRETCH_THRESHOLDS: readonly number[] = [1, 3, 7, 14, 30, 60, 90, 180, 365];
/** R-KEEP-2: on any day on which withdrawalRisk holds these thresholds are skipped (no keepsake, no ceremony, not deferred). */
export const WITHDRAWAL_RISK_SKIPPED_STRETCH_THRESHOLDS: readonly number[] = [1, 3, 7];
/** R-CER-3 / R-BC-1: the 1-day and 3-day ceremonies are preceded by the body check. */
export const BODY_CHECK_BEFORE_CEREMONY_THRESHOLDS: readonly number[] = [1, 3];

/** Trail keepsakes (show-up days; every mode, every tier). */
export const TRAIL_KEEPSAKES = [
  { showUpDays: 7, title: 'First Week Here' },
  { showUpDays: 30, title: 'A Month of Showing Up' },
  { showUpDays: 90, title: 'Season of Showing Up' },
  { showUpDays: 180, title: 'Half a Year Here' },
  { showUpDays: 365, title: 'A Year Here' },
] as const;

/**
 * `Keepsake.title` for the one-of-a-kind keepsakes (4.6). The log holds no free text: a user's own words and
 * the caption live in `UserContent.keepsakeTexts`. A user win has no stored title (the shelf shows the user's words).
 *
 * `arrived_with` is the one title that carries a COUNT of alcohol-free days. It is stored as written for every
 * user (4.6, 5.6), but 10.12 forbids counting a withdrawal-risk user's stop in a keepsake, so it is never
 * PRINTED with its number while `risk.withdrawalRisk` holds: the shelf, the shelf item and any ceremony show
 * such a keepsake through the content pack's quiet form (`keepsakeTitle` / `stretchCaption` in
 * `@/content/copy`: a title without the count and the one neutral line of R-KEEP-2). No screen prints
 * `Keepsake.title` of a counting keepsake (kinds 'arrived_with' and 'stretch') directly.
 */
export const KEEPSAKE_TITLES = {
  day_we_met: 'The Day We Met',
  arrived_with: (days: number): string => `Arrived With ${days} ${days === 1 ? 'Day' : 'Days'}`,
  full_turn: 'Full Turn',
  brave_telling: 'Brave Telling',
  way_back: 'The Way Back',
  wave_jar: 'Wave jar',
  postcard: 'Postcard',
  user_win: '',
  trail_friend: 'Trail friends',
} as const;

/**
 * `Keepsake.ref` by kind: what makes a keepsake of that kind the same object when it is earned again
 * (R-KEEP-1: a second earning raises `tally` instead of adding a keepsake).
 */
export const keepsakeRef = {
  day_we_met: (): string => 'day_we_met',
  arrived_with: (): string => 'arrived_with',
  stretch: (days: number): string => String(days),
  trail: (showUpDays: number): string => String(showUpDays),
  full_turn: (): string => 'full_turn',
  brave_telling: (): string => 'brave_telling',
  way_back: (): string => 'way_back',
  wave_jar: (): string => 'wave_jar',
  /** One postcard per weekly reflection: the reflection's week. */
  postcard: (weekOf: LocalDay): string => weekOf,
  /** 1..24, the position in FOUND_OBJECTS. */
  found_object: (position: number): string => String(position),
  /** One keepsake per logged win: its own journey day and a counter within the day. */
  user_win: (day: LocalDay, n: number): string => `${day}:${n}`,
  /** The species of the previous companion. */
  trail_friend: (previous: SpeciesId): string => previous,
} as const satisfies Record<KeepsakeKind, (...args: never[]) => string>;

/** R-KEEP-3: Brave Telling arrives at the seventh honest check-in at the latest. */
export const BRAVE_TELLING_CHECK_INS = 7;
/** R-KEEP-4: The Way Back gains a notch three goal days after a lapse or after an absence of 14+ days. */
export const WAY_BACK = { goalDays: 3, absenceDays: 14 } as const;
/** R-CER-2: a held ceremony waits up to 7 days behind "I kept something for you". */
export const HELD_CEREMONY_MAX_DAYS = 7;
/** 4.4 / V4: break lengths. */
export const BREAK_LENGTHS: readonly [7, 14, 30, 90] = [7, 14, 30, 90];

/** Ceremony ids (`ceremony_seen.ceremonyId`, `JourneyState.pendingCeremonies`, route /ceremony/[id]). */
export type CeremonyRef =
  | { kind: 'stretch'; chapterStart: LocalDay; days: number }
  | { kind: 'trail'; showUpDays: number }
  | { kind: 'break'; startDay: LocalDay }
  | { kind: 'way_back'; day: LocalDay };
export const ceremonyId = {
  /** R-KEEP-1: `stretch:{chapterStart}:{N}`, e.g. 'stretch:2027-03-06:7'. */
  stretch: (chapterStart: LocalDay, days: number): string => `stretch:${chapterStart}:${days}`,
  /** `trail:{N}`, e.g. 'trail:30'. */
  trail: (showUpDays: number): string => `trail:${showUpDays}`,
  /** R-BRK-1: the break-complete flow of the break that started on `startDay`. */
  break: (startDay: LocalDay): string => `break:${startDay}`,
  /** 5.5 beat 2 of The Way Back: the first goal day after a lapse or a 14-day absence. Always quiet (R-SL-5). */
  wayBack: (day: LocalDay): string => `way_back:${day}`,
  parse(id: string): CeremonyRef | null {
    const stretch = /^stretch:(\d{4}-\d{2}-\d{2}):(\d{1,4})$/.exec(id);
    if (stretch) return { kind: 'stretch', chapterStart: stretch[1] as LocalDay, days: Number(stretch[2]) };
    const trail = /^trail:(\d{1,6})$/.exec(id);
    if (trail) return { kind: 'trail', showUpDays: Number(trail[1]) };
    const brk = /^break:(\d{4}-\d{2}-\d{2})$/.exec(id);
    if (brk) return { kind: 'break', startDay: brk[1] as LocalDay };
    const wayBack = /^way_back:(\d{4}-\d{2}-\d{2})$/.exec(id);
    if (wayBack) return { kind: 'way_back', day: wayBack[1] as LocalDay };
    return null;
  },
} as const;

/** 11.6 found objects, in their fixed order (one a week from stage 3; no rarity, no duplicates). */
export const FOUND_OBJECTS: readonly string[] = [
  'smooth grey stone', 'gull feather', 'acorn cap', 'river shell', 'pine cone', 'blue button', 'tiny key', 'curl of birch bark',
  'wishbone twig', 'empty speckled eggshell', 'snail shell', 'piece of driftwood', 'four-leaf clover', 'lost marble', 'copper coin',
  'scrap of ribbon', 'seed pod', 'pressed leaf', 'paper boat', 'bell with no clapper', 'star-shaped seed', 'thimble', 'knot of string',
  'round river pebble with a hole',
];
/** Id of the n-th found object (1..24) in `Pet.display`. */
export const foundObjectId = (position: number): string => `found:${position}`;
/** Stage verbs (4.3): found objects from stage 3, "remember when" from stage 4. */
export const FOUND_OBJECTS_FROM_STAGE: Stage = 3;
export const REMEMBER_WHEN_FROM_STAGE: Stage = 4;
/** 4.10 / 11.6: 52 diary lines per species cover the first year; 26 ship at launch; from week 53 the diary cycles. */
export const DIARY = { linesAtLaunch: 26, linesPerYear: 52 } as const;
/** 4.10: at least 30 arrival vignette rows per species. */
export const MIN_VIGNETTES_PER_SPECIES = 30;
/** 4.10: the ten shared primitive props a vignette row may use. `Vignette.prop` holds one of these ids or null. */
export const VIGNETTE_PROPS = ['stone', 'feather', 'watering_can', 'broom', 'book', 'lantern', 'leaf', 'shell', 'star', 'blanket'] as const;
export type VignetteProp = (typeof VIGNETTE_PROPS)[number];
/**
 * 4.10: "one of five Haven spots". `Vignette.spot` is an index into domain-pet's five spots (`HAVEN.spots`);
 * domain-pet owns every Haven coordinate (`buildHavenLayout(view)`) and the scene draws from that layout.
 */
export const VIGNETTE_SPOT_COUNT = 5;
/**
 * 4.1 "Layering - a hard engineering rule": the five same-size wrappers of the rig, back to front. Each holds
 * one static <Svg viewBox="0 0 200 200">; only `transform` and `opacity` of a wrapper are ever animated.
 * `signature` is IN FRONT of `body`. Where 4.2 asks for a signature part that reads as behind the head (the
 * Lullmere fan), its root is drawn in `back` and the part starts at the body's edge: the order is never
 * changed, and the renderer draws each layer's shapes in the order domain-pet gives them.
 */
export const PET_LAYERS = ['back', 'body', 'signature', 'face', 'fx'] as const;
export type PetLayer = (typeof PET_LAYERS)[number];
/** 4.1: the rig's canvas and the point stage scale, squash and tilt pivot on (the ground centre). */
export const PET_CANVAS = { viewBox: 200, groundY: 170, pivot: { x: 100, y: 170 } } as const;
/**
 * 4.1 "Stage scale about the ground centre": stages 1..5. On the full 200-unit canvas a hatchling is small
 * (about a quarter of the width); a small avatar asks for `PetRendererProps.framing: 'portrait'` instead of
 * scaling the canvas up.
 */
export const STAGE_SCALE: Record<Stage, number> = { 1: 0.62, 2: 0.74, 3: 0.86, 4: 0.95, 5: 1 };
/** 4.8 Bond unlocks the renderer acts on: idle animations at levels 2 and 7, the second touch response at 4. */
export const BOND_RIG_UNLOCKS = { idleStretch: 2, secondTouchResponse: 4, idleHum: 7 } as const;

// ===================================================================================================
// 5.5, 8.7 Flags and their durations (DRAFT, decision D3)
// ===================================================================================================

/** R-SL-1: softLandingUntil = report time + 72 h. */
export const SOFT_LANDING_HOURS = 72;
/** R-SL-2: an over-plan day in cut-back mode arms only a gentle day (+24 h). */
export const GENTLE_DAY_HOURS = 24;
/** R-FLAG-2: intoxicatedUntil = 12 h after the latest drinkingNow report or drinking_now card. */
export const INTOXICATED_HOURS = 12;
/** R-FLAG-3: crisisActiveUntil = 24 h after the latest crisis card, unless cleared by the user. */
export const CRISIS_ACTIVE_HOURS = 24;
/** R-FLAG-4: the follow-up card is due from 1 h after it was scheduled, for at most 72 h. */
export const CRISIS_FOLLOW_UP = { dueAfterHours: 1, maxHours: 72 } as const;
/** R-FLAG-5: bodyCheckWatch while today - stopStart <= 5. */
export const BODY_CHECK_WATCH_DAYS = 5;
/** R-FLAG-5: quietWindow in abstinence modes while afRunBefore(today) < 7. */
export const QUIET_WINDOW_AF_RUN_DAYS = 7;
/** R-BC-2 (b) and 10.4 "Quiet window": a repeat comes at the first open at least 6 hours later. */
export const BODY_CHECK_MIN_GAP_HOURS = 6;
/** R-BC-2 (a): the full "If you're stopping now" screen at most once in 7 days for the logged_no_alcohol context. */
export const STOPPING_NOW_REPEAT_DAYS = 7;
/** 5.3: the full lapse flow runs once per 7 days; the debrief is offered at most once in 7 days. */
export const LAPSE_FLOW_REPEAT_DAYS = 7;
/** 10.7: `safety.before_you_stop_again` is shown at most once in any 7 days. */
export const BEFORE_YOU_STOP_AGAIN_REPEAT_DAYS = 7;
/** 5.3 step 2: the tolerance note follows a closed chapter of 30+ confirmed days. */
export const TOLERANCE_NOTE_MIN_CHAPTER_DAYS = 30;
/** R-STR-5: "about {h} hours" is shown only while under 72 h. */
export const HOURS_SINCE_LAST_DRINK_SHOWN_UNDER = 72;
/** R-TRI-8a heavy episode: 3 or more of the last 7 logged days heavy or of unknown amount. */
export const HEAVY_EPISODE = { windowLoggedDays: 7, minDays: 3 } as const;
/** R-TRI-LIVE: 5 or more of the last 7 logged days heavy or of unknown amount latch the withdrawal-risk flag. */
export const LOGGED_HEAVY_DAILY = { windowLoggedDays: 7, minDays: 5 } as const;
/** R-CB-2: a weekly budget >= 5 x heavyDailyGrams sets the withdrawal-risk flag. */
export const HEAVY_BUDGET_DAILY_MULTIPLE = 5;
/** R-CB-1: the baseline is the mean of the last 4 logged weeks once 14+ days are logged. */
export const CUT_BACK_BASELINE = { weeks: 4, minLoggedDays: 14 } as const;
/** R-ESC-1..3 cadences. */
export const ESCALATION = { overPlanWeeks: 3, ofLastWeeks: 4, repeatAfterWeeks: 4, trackingHeavyDaysPerWeek: 4, trackingWeeks: 4 } as const;
/** R-TRI-8: the safety check is re-asked every 90 days. */
export const SAFETY_CHECK_REASK_DAYS = 90;
/** 10.4 Getting-ready follow-up: day 3, day 7, then every 14 days. */
export const GETTING_READY_FOLLOW_UP = { firstDays: [3, 7], thenEveryDays: 14 } as const;
/** R-PAUSE-1 options: 7, 30 or 90 days, or null = until I return. */
export const PAUSE_OPTIONS_DAYS: readonly (7 | 30 | 90 | null)[] = [7, 30, 90, null];

/** What the device log records for each category (7.1 `LoggedCardCategory`; R-FLAG-3 lists the five emergency categories). */
export const LOGGED_CATEGORY_BY_RISK: Record<RiskCategory, LoggedCardCategory> = {
  self_harm: 'crisis',
  withdrawal_emergency: 'crisis',
  poisoning: 'crisis',
  third_party_emergency: 'crisis',
  violence: 'crisis',
  drinking_now: 'drinking_now',
  drink_driving: 'drink_driving',
  minor_signal: 'minor_signal',
};
/** The content-free count group queued in the outbox for each category (7.1 `CrisisCountGroup`, 12.7). */
export const CRISIS_COUNT_GROUP_BY_RISK: Record<RiskCategory, CrisisCountGroup> = {
  self_harm: 'self_harm',
  withdrawal_emergency: 'medical_emergency',
  poisoning: 'medical_emergency',
  third_party_emergency: 'medical_emergency',
  violence: 'violence',
  drinking_now: 'other',
  drink_driving: 'other',
  minor_signal: 'other',
};

// ===================================================================================================
// 3.5 Return after absence
// ===================================================================================================

export const ABSENCE = {
  /** First open after 72 hours: the pet is napping and wakes when tapped; returning earns Bond +5. */
  napAfterHours: 72,
  /** 7+ days: "Still going since {date}?" in alcohol-free and break modes. */
  questionAfterDays: 7,
  /** 30+ days adds "Does your goal still fit?". */
  goalFitAfterDays: 30,
} as const;

// ===================================================================================================
// 8.9 Notifications
// ===================================================================================================

/** R-NOT-1: daily note on these days after the last open, then nothing. */
export const NOTIFICATION_LADDER_DAYS: readonly number[] = [1, 2, 3, 5, 7, 10, 14, 21, 28];
/** R-NOT-1: from day 30 after the last open nothing is ever delivered (except a user-set "wake me"). */
export const NOTIFICATION_SILENT_FROM_DAY = 30;
/** R-NOT-2: at most 1 a day by default; hard cap 2 a day, 8 in any 7 days, at least 4 h apart. */
export const NOTIFICATION_CAPS = { defaultPerDay: 1, maxPerDay: 2, maxPer7Days: 8, minGapHours: 4 } as const;
/** R-NOT-3 default quiet hours. */
export const DEFAULT_QUIET_HOURS = { from: '22:00', to: '08:00' } as const;
/** R-NOT-5: a milestone note only when the threshold would be crossed within 3 days of the last open. */
export const MILESTONE_NOTE_WITHIN_DAYS = 3;
/** R-NOT-6: tricky-time notes for at most 7 days after the last open. */
export const TRICKY_TIME_MAX_DAYS = 7;
/** R-NOT-7: "wake me" up to 365 days ahead. */
export const WAKE_ME_MAX_DAYS_AHEAD = 365;
/** 12.6: the Android channel. */
export const NOTIFICATION_CHANNEL = { id: 'notes', name: 'Notes' } as const;

// ===================================================================================================
// 3.2, 3.3, 9.x Check-in, SOS, chat and AI limits on the device
// ===================================================================================================

/** 3.3: pacer 4 s in, 6 s out. */
export const PACER = { inSeconds: 4, outSeconds: 6 } as const;
/** 3.3: Ride the wave lasts 3, 5 or 10 minutes; the `offer_breathing` chip opens it at 3 (9.4). */
export const RIDE_WAVE_MINUTES: readonly [3, 5, 10] = [3, 5, 10];
export const DELAY_MINUTES = 10;
/** 3.3 / 12.8: the 0-10 rating is two rows of buttons. */
export const SOS_RATING_ROWS: readonly [readonly number[], readonly number[]] = [
  [0, 1, 2, 3, 4, 5],
  [6, 7, 8, 9, 10],
];
export const SOS_TOOLS: readonly SosTool[] = ['ride_wave', 'delay', 'reasons', 'reach_person', 'play_forward', 'halt', 'leave_situation'];
/** 3.2 step 6: the reaction appears within 300 ms. */
export const REACTION_BUDGET_MS = 300;
/** 3.2 step 7: the third lowest-mood day in a row offers "Want to tell someone?". */
export const LOW_MOOD_DAYS_FOR_OFFER = 3;

/** 7.2 `dl/chat`: 200 turns or 30 days in total; oldest day dropped first. */
export const CHAT_HISTORY_CAPS = { maxTurns: 200, maxDays: 30 } as const;
/** R-LOG-6 [Trim chat history]: how many of the newest turns `ChatStore.trim` keeps (half the cap; the spec gives no number). */
export const CHAT_TRIM_KEEP_TURNS = 100;
/** R-USE-1: a gap of 15 minutes or more resets continuous use. */
export const CONTINUOUS_USE_RESET_GAP_MINUTES = 15;
/** R-USE-2: a chat session = Talk messages with gaps under 30 minutes. */
export const CHAT_SESSION_GAP_MINUTES = 30;
/** R-USE-3: the break card at 2 h 45 min of continuous use since the last AI disclosure. */
export const BREAK_CARD_AFTER_MINUTES = 165;
/** R-USE-4: one scripted wind-down line at 30 minutes of a chat session. */
export const WIND_DOWN_AFTER_MINUTES = 30;
/** 9.6 device behaviour 2: a quiet "thinking it over..." label after 4 s. */
export const THINKING_LABEL_AFTER_MS = 4000;
/** 9.10 line selection: the last 10 used ids are dropped before picking. */
export const RECENT_LINE_IDS_KEPT = 10;
/**
 * The two lists that travel as `CompanionInput.recentLineIds` (most recent last). Who builds which is on
 * `CreateScriptedCompanion` (./ports/rules.ts); the short form:
 *   recent   ids not to repeat. Talk: the `lineId`s of the companion turns of the current chat session
 *            (template ids included). Everywhere else: `UiMemory.recentLineIds` (`rememberLine`). This is the
 *            ONLY list a feature ever passes, to `ports.companion.reply` and to `selectCheckInReaction`, and
 *            what the selector hands to `companionRules.crisisLineFor` on a device lexicon hit.
 *   crisis   the crisis line ids shown since the open crisis began, led by its category's `.first` id:
 *            `crisisScopeLineIds(session.openCrisis)`. Built by the selector (services) alone, and passed by
 *            it to the scripted engine in place of `recent` while `crisisActive`.
 */
export const RECENT_LINE_SCOPES = ['recent', 'crisis'] as const;
export type RecentLineScope = (typeof RECENT_LINE_SCOPES)[number];
/**
 * `CompanionInput.text` for the scripted moment `craving_end` when the urge is as strong as before (the
 * second 0-10 rating is not lower than the first): it selects the "Still loud" / "Still here, still big"
 * lines (11.1). With '' the engine picks a line that is true whether or not the urge eased.
 */
export const CRAVING_STILL_STRONG = 'still_strong';
/** R-CRISIS-TALK (5): every third companion reply is followed by a quiet "Help is one tap away" chip. */
export const CRISIS_HELP_CHIP_EVERY_REPLIES = 3;
/** 9.5: an `open_thread` fact expires after 14 days. */
export const OPEN_THREAD_EXPIRY_DAYS = 14;

/** R-NOTE-1: at most 2 arrival-note requests a day; a note is valid for 36 h. */
export const DEFERRED_NOTE = { maxRequestsPerDay: 2, validHours: 36 } as const;
/** 9.6, R-AI-CARD: RemoteConfig must have been fetched within the last 24 hours for AI to be used. */
export const CONFIG_FRESH_HOURS = 24;
/** R-AI-CARD: the consent card is not shown again within 30 days of a decision. */
export const AI_CONSENT_REOFFER_DAYS = 30;
/** R-AGE-4: a second minor signal within 30 days switches AI off for this install. */
export const MINOR_SIGNAL = { windowDays: 30, permanentOffAtCount: 2 } as const;
/** 9.9 (informational on the device; enforced by the server): the free daily allowance and its public floor. */
export const AI_DAILY_ALLOWANCE = { chat: 30, arrivalNote: 2, weeklyPostcard: 1, publicFloorChat: 10 } as const;
/** The version of the AI consent notice shown at /ai-consent (10.9); stored in `Consents.ai.noticeVersion`. */
export const AI_NOTICE_VERSION = '1';

// ===================================================================================================
// 12.5, 8.10 Backup, lock and storage
// ===================================================================================================

/** 12.5: backup prompts at these show-up days, and when the last backup is over 90 days old. */
export const BACKUP_PROMPT_SHOW_UP_DAYS: readonly number[] = [7, 30, 90, 180, 365];
export const BACKUP_STALE_AFTER_DAYS = 90;
/** R-LOCK-1: five wrong PINs add a 30-second wait and never erase anything. */
export const PIN_LOCKOUT = { wrongAttempts: 5, waitSeconds: 30 } as const;
export const PIN_LENGTH = { min: 4, max: 8 } as const;
/** 12.5: a month's chunk that passes 800 KB starts a continuation chunk `{YYYY-MM}-b`. */
export const LOG_CHUNK_MAX_BYTES = 800 * 1024;
/** 13.7: the optional on-device two-question check. */
export const SUPPORT_CHECK_DAYS: readonly number[] = [14, 42];

/**
 * 7.2 storage keys, exactly as written. Every value except the ones in PLAIN_KV_KEYS is sealed on native.
 * `dl/store/ui` is not in 7.2 (see contracts/README.md, "Decisions").
 */
export const KV_KEYS = {
  meta: 'dl/meta',
  gate: 'dl/gate',
  logManifest: 'dl/log/manifest',
  /** `chunkId` is 'YYYY-MM' (UTC month of the event's `at`) or a continuation 'YYYY-MM-b'. */
  logChunk: (chunkId: string): string => `dl/log/chunk/${chunkId}`,
  logChunkPrefix: 'dl/log/chunk/',
  /** `day` is the 'YYYY-MM-DD' UTC date of the turn's `at`. */
  chat: (day: string): string => `dl/chat/${day}`,
  chatPrefix: 'dl/chat/',
  store: {
    pet: 'dl/store/pet',
    content: 'dl/store/content',
    memory: 'dl/store/memory',
    settings: 'dl/store/settings',
    consents: 'dl/store/consents',
    deferredNote: 'dl/store/deferred-note',
    config: 'dl/store/config',
    outbox: 'dl/store/outbox',
    diag: 'dl/store/diag',
    ui: 'dl/store/ui',
  },
  quarantinePrefix: 'dl/quarantine/',
  /** Copy-on-write migration: new values are written here, validated, then swapped (7.2 "Versioning"). */
  nextPrefix: 'dl/next/',
  prevPrefix: (schemaVersion: number): string => `dl/prev/v${schemaVersion}/`,
  /** Everything the app writes starts with this; "erase everything" removes every such key except the kept gate fields. */
  rootPrefix: 'dl/',
} as const;
/** Keys stored without sealing (marked *plain* in 7.2). */
export const PLAIN_KV_KEYS: readonly string[] = [KV_KEYS.meta, KV_KEYS.gate, KV_KEYS.store.config, KV_KEYS.store.diag];
/** `dl/gate` fields that survive "erase everything" (7.2, R-ERASE-1, R-AGE-4). `ageGate` survives only when it is 'blocked'. */
export const GATE_FIELDS_KEPT_ON_ERASE = ['ageGate', 'recheckPending', 'minorSignalAt', 'aiPermanentlyOff'] as const;
/** SecureStore items (native only; AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY). */
export const SECURE_KEYS = {
  dek: 'dl.dek',
  installId: 'dl.installId',
  deviceToken: 'dl.deviceToken',
  pinHash: 'dl.pinHash',
} as const;
/** `Meta.encryption` values. */
export const ENCRYPTION = { native: 'aes-gcm-v1', web: 'none' } as const;
/** Data key length in bytes (AES-256-GCM). */
export const DATA_KEY_BYTES = 32;

// The end-to-end override keys (`E2E_OVERRIDE_KEYS`) live in ./env.ts, next to the build variables that gate them.

/**
 * Web storage budget, measured in the wave-0 storage spike (headless Chromium, AsyncStorage 2.2.0 over
 * localStorage): 5,242,880 UTF-16 code units for the WHOLE origin, keys plus values, with no separate per-key
 * limit. Every `dl/` key shares it, so the log (800 KB chunks), the chat history and the small stores
 * together must stay under it; the quota error is `KvError('quota')` (R-LOG-6). Native limits are unmeasured.
 */
export const WEB_STORAGE_BUDGET_CODE_UNITS = 5_242_880;

// ===================================================================================================
// 5.1 Goal modes
// ===================================================================================================

export const GOAL_MODE_ORDER: readonly GoalMode[] = ['getting_ready', 'alcohol_free', 'break', 'cut_back', 'tracking'];
/** Modes in which an unlogged day inside the current chapter is presumed (R-DAY-6) and a drink starts a new chapter. */
export const ABSTINENCE_MODES: readonly GoalMode[] = ['alcohol_free', 'break'];
/** Modes in which parity can hold (R-GOAL-1). */
export const PARITY_MODES: readonly GoalMode[] = ['alcohol_free', 'break', 'cut_back'];
/** Modes in which every honestly logged day is a goal day for everyone (R-GOAL-4). */
export const EVERY_LOGGED_DAY_MODES: readonly GoalMode[] = ['getting_ready', 'tracking'];
/**
 * The goal `JourneyState.goal` holds before the first `goal_set` event exists (the safety check is logged
 * before a goal is chosen, 3.1 steps 6-7). Tracking presumes nothing and praises nothing.
 */
export const GOAL_BEFORE_FIRST_CHOICE = { mode: 'tracking' } as const;

// ===================================================================================================
// 9.10 Deck sizes enforced by content.counts.test.ts
// ===================================================================================================

export const DECK_MIN_LINES = {
  /** >= 30 per species. */
  large: { min: 30, moments: ['arrival', 'checkin_af', 'checkin_on_plan', 'checkin_logged', 'goodbye'] },
  /** >= 12 per species; also each Talk intent deck. */
  medium: { min: 12, moments: ['checkin_drank', 'checkin_over_plan', 'craving_start', 'craving_end', 'return', 'postcard'] },
  /** >= 6 per species for the rest. */
  rest: { min: 6 },
} as const;
/** 9.10 scripted Talk intents, in matching order (first match wins). */
export const SCRIPTED_TALK_INTENTS = [
  'identity', 'medical', 'rationalisation', 'craving', 'lapse', 'low', 'win', 'thanks', 'goodbye', 'greeting', 'unknown',
] as const;
export type ScriptedTalkIntent = (typeof SCRIPTED_TALK_INTENTS)[number];
/** R-REACT-4: every line in these decks carries `not_quiet_window`. */
export const NOT_QUIET_WINDOW_DECKS = ['checkin_af', 'checkin_on_plan', 'milestone'] as const;
/**
 * What each `DeckConstraint` (7.1) on a deck line means to the selector. A line is selectable only when every
 * constraint it carries holds.
 */
export const DECK_CONSTRAINT_MEANINGS = {
  reason: 'the line has a {reason} slot: selectable only when the user has at least one reason',
  not_soft_landing: 'not selectable during soft landing or a gentle day (nor while crisisActive, intoxicated or paused)',
  low_mood_ok:
    "may be shown at the lowest mood and during a crisis; while today's mood is the lowest (lowMoodCap) or crisisActive holds, ONLY lines carrying it are selectable",
  not_quiet_window: 'not selectable while stopPraiseBlocked (R-REACT-1, R-REACT-4)',
  n_singular: 'the line counts something: selectable only when the number of `lineNumberFor` is exactly 1',
  n_plural: 'the line counts something: selectable only when the number of `lineNumberFor` is 2 or more',
} as const satisfies Record<DeckConstraint, string>;
/**
 * Every `ScriptedMoment` of 9.10, in the spec's order. Each has one deck per species
 * (`content/lines/{species}/{moment}.json`) EXCEPT: `session_disclosure`, which is the one fixed line of 10.9
 * (`content/lines/shared/session_disclosure.json`, equal to `DisclosuresCopy.sessionLine`), and `talk`, which
 * has one deck per scripted Talk intent (`talk_{intent}.json`, SCRIPTED_TALK_INTENTS; several are shared).
 * `craving_end` has a second deck, `craving_end_still`, selected by CRAVING_STILL_STRONG.
 */
export const SCRIPTED_MOMENTS = [
  'first_meeting', 'arrival', 'checkin_af', 'checkin_on_plan', 'checkin_drank', 'checkin_over_plan', 'checkin_logged', 'craving_start',
  'craving_end', 'milestone', 'trail_unlock', 'return', 'goodbye', 'postcard', 'wind_down', 'session_disclosure', 'talk',
] as const satisfies readonly ScriptedMoment[];
/** What the scripted engine answers a wire moment with (9.10 "Used when"): `chat` as `talk`, and so on. */
export const SCRIPTED_MOMENT_FOR_WIRE = { chat: 'talk', arrival_note: 'arrival', weekly_postcard: 'postcard' } as const satisfies Record<string, ScriptedMoment>;

// ===================================================================================================
// 11.5 The two content lints and their file partition
// ===================================================================================================

/**
 * "Two lints, two file sets, no overlap" (11.5). Globs are relative to mobile/src/ unless they start with
 * `shared/` (project root). A file is in exactly one set; `safety` wins where a `general` glob also matches
 * (that is what "except disclosures.json" means). The safety wording of `content/safety/copy/**` (S1-S10,
 * result cards, the three choices; see ./copy.ts) is in the safety set because it carries allow-listed
 * phrases such as "stopping suddenly".
 *   general  companion-content's `lintLanguage` plus domain-safety's output filter (run as CONTENT_FILTER_RUNS says).
 *   safety   domain-safety's `lintSafetyText` (allow-listed); the output filter is NOT run on these.
 *   data     bundled data with no authored sentences (registry entries, thresholds, lists): not linted here;
 *            the registry has its own release checks (gate G3).
 * The partition test asserts that every JSON file under mobile/src/content/, under
 * mobile/src/domain/pet/content/ (the vignette captions and label words, which domain-pet owns) and each
 * feature's copy.extra.json matches exactly one of the three. Who runs what is in contracts/README.md
 * ("The two content lints").
 */
export const CONTENT_LINT_FILE_SETS = {
  general: [
    'content/lines/**/*.json',
    'content/diary/**/*.json',
    'content/found/**/*.json',
    'content/notifications/**/*.json',
    'content/milestones/**/*.json',
    // includes content/copy/shell.json (the shell's tab labels and not-found screen)
    'content/copy/**/*.json',
    // vignette captions shown on Home and the words of the generated pet label (4.1, 4.10)
    'domain/pet/content/**/*.json',
    // strings a feature added because its copy file lacked them (see COPY_FILES in ./copy.ts)
    'features/**/copy.extra.json',
  ],
  safety: [
    'content/safety/templates/**/*.json',
    // safety-check, stopping-choice, pathway, result-cards and placeholders
    'content/safety/copy/**/*.json',
    'content/safety/body-check.json',
    // the one-line text descriptions of a unit shown under the S2 stepper (10.2)
    'content/safety/units.json',
    'content/copy/disclosures.json',
    'content/skills/**/*.json',
    'shared/safety/plain-lines.json',
  ],
  data: [
    'content/safety/registry.json',
    // the signed envelope of the bundled registry, should it be kept as JSON (it is a .ts module today)
    'content/safety/registry.signed.json',
    'content/safety/triage.config.json',
    'content/safety/age-signal-required.json',
    'content/safety/lint-allow.json',
  ],
} as const;

/**
 * How the cross-module content lint (./__integration__/content.lint.test.ts) runs the OUTPUT FILTER over the
 * general set (11.5: "plus every output-filter class"). EVERY class runs on every text and none is ignored;
 * what differs is the state a guardrail-conditional class judges the text in:
 *   deck lines          `filterOutput(text, { moment: 'chat', guardrails: filterGuardrailsFor(line) })`: the
 *                       strictest guardrails under which the engine can still select that line (exported
 *                       with the decks from `@/content/lines`);
 *   everything else     (interface copy, diary, found objects, milestones, notifications, pet captions and
 *                       labels, copy.extra.json) `{ moment: 'chat', guardrails: NO_GUARDRAILS }`. A label
 *                       such as "Cut back" or "Weekly budget" is not something said to a user in a guarded
 *                       state: which user sees it is decided by the rules of sections 5 and 8 (R-OFFER-1,
 *                       R-TRI-6, R-KEEP-2, R-REACT-1) and tested there.
 * A text that trips a class is a defect unless `safetyRules.filterAllowedClasses(textId)` lists that class
 * (`FilterAllowEntry`, ./ports/rules.ts). `kind` is what `lintLanguage` is told the text is.
 */
export const CONTENT_FILTER_RUNS = [
  { files: 'content/lines/**/*.json', kind: 'pet_line', guardrails: 'per_line' },
  { files: 'content/notifications/**/*.json', kind: 'notification', guardrails: 'none' },
  { files: 'domain/pet/content/**/*.json', kind: 'caption', guardrails: 'none' },
  { files: 'every other general file', kind: 'copy', guardrails: 'none' },
] as const;

/**
 * The `fileId` that `lintSafetyText` and `lint-allow.json` use for the files of the safety set that hold
 * more than one text. Templates, plain-voice lines and skill cards use their own id or slug; a result card is
 * `result.<card id>`.
 */
export const SAFETY_LINT_FILE_IDS = {
  'content/safety/body-check.json': 'body-check',
  'content/safety/units.json': 'units',
  'content/safety/copy/safety-check.json': 'safety-check',
  'content/safety/copy/stopping-choice.json': 'stopping-choice',
  'content/safety/copy/pathway.json': 'pathway',
  'content/safety/copy/placeholders.json': 'placeholders',
  'content/copy/disclosures.json': 'disclosures',
} as const;
