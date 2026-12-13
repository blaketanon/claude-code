// The value every store holds before the user has changed anything. The state module starts from these and
// the fakes return them, so a screen sees the same shape in a test and on a fresh install.
// Pure: no react, react-native or expo import.
import { AI_NOTICE_VERSION, DEFAULT_QUIET_HOURS, DEFAULT_ROLLOVER_HOUR, UNIT_SYSTEMS } from './constants';
import { RECENT_LINE_IDS_STORED } from './schemas/stores';
import type {
  ConfigCache, Consents, CountryCode, EmergencyCategory, HighWater, IsoInstant, MemoryState, NotificationPrefs, Outbox, Settings, UiMemory,
  UserContent,
} from './types';
import type { AppLockState } from './ports/platform';
import type { AppStatus } from './ports/services';
import type { SessionInfo } from './ports/stores';

/** 7.1: quiet hours 22:00-08:00, discreet mode on, one note a day (V24, V25). */
export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  permission: 'unasked',
  dailyNoteAt: null,
  quiet: { from: DEFAULT_QUIET_HOURS.from, to: DEFAULT_QUIET_HOURS.to },
  discreet: true,
  categories: { dailyNote: true, trickyTime: false, milestones: true, weeklyReflection: true },
  trickyTime: null,
  reflectionDay: 0,
  wakeMeOn: null,
  maxPerDay: 1,
};

/** Settings of a fresh install in `country` (ZZ when the device region is unknown or unsupported). */
export function defaultSettings(country: CountryCode, now: IsoInstant): Settings {
  return {
    country,
    subRegion: null,
    units: UNIT_SYSTEMS[country],
    rolloverHour: DEFAULT_ROLLOVER_HOUR,
    heroCounter: 'default',
    hideStretch: false,
    theme: 'system',
    calmVisuals: false,
    haptics: true,
    pacerHaptics: true,
    appLock: false,
    biometric: false,
    nickname: null,
    notifications: DEFAULT_NOTIFICATION_PREFS,
    lastOpenedAt: now,
    lastBackupAt: null,
  };
}

/** The supported country for a device region code (`Locale.regionCode()`); anything else is ZZ. */
export function countryFromRegionCode(regionCode: string | null): CountryCode {
  const code = regionCode?.toUpperCase() ?? '';
  if (code === 'US' || code === 'CA' || code === 'AU') return code;
  if (code === 'GB' || code === 'UK') return 'GB';
  return 'ZZ';
}

/** Consents as written when the age gate is passed: nothing else has been agreed to. */
export function newConsents(passedAt: IsoInstant, eligibleFrom: Consents['ageGate']['eligibleFrom']): Consents {
  return {
    ageGate: { passedAt, eligibleFrom },
    ai: { granted: false, at: null, provider: 'Anthropic', noticeVersion: AI_NOTICE_VERSION },
    outcomePing: { granted: false, at: null },
  };
}

export const EMPTY_USER_CONTENT: UserContent = {
  reasons: [],
  plans: [],
  supporters: [],
  safetyPlan: null,
  notes: [],
  reflections: [],
  keepsakeTexts: {},
  reportIds: [],
};
export const EMPTY_MEMORY: MemoryState = { facts: [], pending: [] };
export const EMPTY_CONFIG_CACHE: ConfigCache = { remoteConfig: null, registry: null, fetchedAt: null };
export const EMPTY_OUTBOX: Outbox = { counts: [], nextSendAt: null };
export const EMPTY_UI_MEMORY: UiMemory = {
  prompts: {},
  usage: { continuousMs: 0, lastActiveAt: null, lastDisclosureAt: null },
  recentLineIds: [],
  safetyCheckDueAfterImport: false,
};

/**
 * `UiMemory` after one more scripted line was shown outside Talk: the id goes to the end of
 * `recentLineIds` (a repeat moves there) and the list keeps its newest RECENT_LINE_IDS_STORED entries.
 * A null id (an AI line, or no line) changes nothing. Use it with `stores.ui.update((ui) => rememberLine(ui, id))`.
 */
export function rememberLine(ui: UiMemory, lineId: string | null): UiMemory {
  if (lineId === null) return ui;
  const recentLineIds = [...ui.recentLineIds.filter((id) => id !== lineId), lineId].slice(-RECENT_LINE_IDS_STORED);
  return { ...ui, recentLineIds };
}
export const EMPTY_HIGH_WATER: HighWater = {
  longestStretchDays: 0,
  allTogetherAfDays: 0,
  longestOnPlanRun: 0,
  goalDaysTotal: 0,
  showUpDays: 0,
  roots: 0,
  bondXp: 0,
  stage: 1,
  marks: 0,
};

export function newSessionInfo(openedAt: IsoInstant): SessionInfo {
  return { openedAt, previousOpenedAt: null, hoursAway: null, nappingUntilTapped: false, welcomeBackPending: false, openCrisis: null };
}

/**
 * `SessionInfo` after an emergency card was recorded at `at` (`JourneyCommands.recordCrisisCard`): the card's
 * category names the open crisis; the line ids of a crisis that is already open are kept.
 */
export function openCrisisWith(session: SessionInfo, category: EmergencyCategory, at: IsoInstant): SessionInfo {
  return { ...session, openCrisis: { category, at, lineIds: session.openCrisis?.lineIds ?? [] } };
}

/**
 * `SessionInfo` after one more plain-voice crisis line was shown while a crisis is open (the selector calls it
 * with `stores.session.update`). A repeat moves to the end; the list keeps its newest RECENT_LINE_IDS_STORED
 * ids. Nothing changes when no crisis is open or `lineId` is null.
 */
export function rememberCrisisLine(session: SessionInfo, lineId: string | null): SessionInfo {
  if (lineId === null || session.openCrisis === null) return session;
  const lineIds = [...session.openCrisis.lineIds.filter((id) => id !== lineId), lineId].slice(-RECENT_LINE_IDS_STORED);
  return { ...session, openCrisis: { ...session.openCrisis, lineIds } };
}
export const UNLOCKED_APP_LOCK: AppLockState = { enabled: false, locked: false, biometricAvailable: false, failedAttempts: 0, waitUntil: null };
export const PENDING_APP_STATUS: AppStatus = { hydration: 'pending', integrityDegraded: false, storageFull: false, encryption: 'none' };

/**
 * Ids of the prompts tracked in `UiMemory.prompts`: the deferred Home prompts of 3.1 (at most one a day,
 * never while a safety flag is active or while paused) and the "at most once in N days" notes.
 */
export const PROMPT_IDS = [
  'add_reason', 'support_person', 'ai_consent', 'first_plan', 'backup', 'app_lock', 'notify_primer',
  'update_banner', 'integrity_notice', 'before_you_stop_again', 'esc_1', 'esc_2', 'esc_3', 'getting_ready_follow_up',
  'support_check_14', 'support_check_42', 'goal_still_fits',
  // `lastShownAt` = when the Haven was last opened: a Trail structure added since then lights the "something new" dot (R-SL-5).
  'haven_seen',
  // `lastShownAt` = when the full "If you're stopping now" screen was last shown for `logged_no_alcohol` (R-BC-2 a).
  'stopping_now_screen',
] as const;
export type PromptId = (typeof PROMPT_IDS)[number];

/** Home's one card slot, highest priority first (6.3). */
export const HOME_CARD_PRIORITY = [
  'clinician_first',
  'crisis_follow_up',
  'pending_confirmation',
  'getting_ready_quest',
  'weekly_reflection',
  'ai_consent',
  'backup_prompt',
  'plan_follow_up',
] as const;
export type HomeCardKind = (typeof HOME_CARD_PRIORITY)[number];
