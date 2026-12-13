// Spec 7.1, "settings and consent".
import type { CountryCode, IsoInstant, LocalDay, UnitSystem } from './primitives';

// ---------- settings and consent ----------
export interface Consents {
  // The date of birth is never stored. For a user who is an adult but under a local purchase age, only the
  // MONTH in which they reach that age is kept, one value per purchase-age band; null = already eligible.
  ageGate: { passedAt: IsoInstant; eligibleFrom: { p19: string | null /* 'YYYY-MM' */; p21: string | null /* 'YYYY-MM' */ } };
  ai: { granted: boolean; at: IsoInstant | null; provider: 'Anthropic'; noticeVersion: string };
  outcomePing: { granted: boolean; at: IsoInstant | null };
}
export interface GateState {           // dl/gate (plain; survives "erase everything" when blocked or when aiPermanentlyOff)
  ageGate: 'passed' | 'blocked'; at: IsoInstant;
  recheckPending: boolean;             // root gate /age-recheck (R-AGE-3)
  minorSignalAt: IsoInstant[];         // times of minor signals; minorSignalCount = entries within the last 30 days
  aiPermanentlyOff: boolean;           // set by a second signal within 30 days; generative chat never returns on this install
  platformSignal: 'adult' | 'under_18' | 'unknown' | 'not_required';   // last AgeSignal reading (R-AGE-1)
}
export interface NotificationPrefs {
  permission: 'unasked' | 'granted' | 'denied'; dailyNoteAt: string | null /* 'HH:mm' */;
  quiet: { from: string; to: string } /* default 22:00-08:00 */; discreet: boolean /* default true */;
  categories: { dailyNote: boolean; trickyTime: boolean; milestones: boolean; weeklyReflection: boolean };
  trickyTime: { days: number[]; at: string } | null; reflectionDay: number /* 0-6 */;
  wakeMeOn: LocalDay | null; maxPerDay: 1 | 2;
}
export interface Settings {
  country: CountryCode; subRegion: string | null; units: UnitSystem; rolloverHour: number /* 4 */;
  heroCounter: 'default' | 'this_stretch'; hideStretch: boolean; theme: 'system' | 'light' | 'dark';
  calmVisuals: boolean; haptics: boolean; pacerHaptics: boolean; appLock: boolean; biometric: boolean;
  nickname: string | null;            // never leaves the device; substituted for {{name}} at render time only
  notifications: NotificationPrefs; lastOpenedAt: IsoInstant;
  lastBackupAt: IsoInstant | null;
}   // pause state is NOT a setting: it is derived from pause_set / pause_ended events (R-PAUSE-1)
