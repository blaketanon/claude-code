// Platform ports (spec 12.4 table). Each has a native and a web implementation in mobile/src/platform
// (attest, widget and age signal in mobile/src/platform-native), an in-memory fake in ./fakes and a contract
// suite in ./__contract__ that the fake and the real implementation must both pass (12.4, 14.4).
// Facts marked "wave-0 spike" were measured in this container on the web export; see contracts/README.md.
// Pure: no react, react-native or expo import.
import type { GateState, IsoInstant, SpeciesId, Stage } from '../types';
import type { TimeZoneReader } from './clock';

export type Unsubscribe = () => void;

// ---------------------------------------------------------------------------------------------------
// KV
// ---------------------------------------------------------------------------------------------------

export type KvErrorCode =
  /** The platform refused the write because storage is full (R-LOG-6). Nothing was written. */
  | 'quota'
  /** The stored value could not be opened: wrong or missing data key, or damaged ciphertext (R-LOG-5). */
  | 'unreadable'
  /** The storage backend itself failed. */
  | 'unavailable';

export class KvError extends Error {
  readonly code: KvErrorCode;
  readonly key: string | null;
  constructor(code: KvErrorCode, key: string | null, message?: string) {
    super(message ?? `KV ${code}${key === null ? '' : ` (${key})`}`);
    this.name = 'KvError';
    this.code = code;
    this.key = key;
  }
}

/**
 * String key-value storage (7.2). Native: AsyncStorage with every value except PLAIN_KV_KEYS sealed with
 * AES-256-GCM under the data key; callers always pass and receive plaintext. Web: localStorage, plaintext,
 * and the UI never claims encryption.
 *
 * Contract: a `setItem` either stores the whole value or rejects (`KvError('quota')`) and leaves the old
 * value in place; `getItem` of a missing key is null; keys are returned sorted; there are no transactions.
 *
 * For the adapters (wave-0 spike, AsyncStorage 2.2.0 on web = a thin localStorage wrapper):
 *   - a full store rejects with a DOMException named 'QuotaExceededError' (code 22): map it to
 *     `KvError('quota')` so R-LOG-6 never depends on the browser's error shape (native shapes are unmeasured:
 *     treat any write failure whose message mentions space or quota the same way, and everything else as
 *     'unavailable'); a failed write leaves the previous value untouched;
 *   - `keys()` and erase work BY PREFIX: `AsyncStorage.getAllKeys()` returns every key of the origin and
 *     `AsyncStorage.clear()` would wipe the whole origin (the E2E override keys included), so `clear()` is
 *     never called; `multiSet` is not atomic and is not used for a batch;
 *   - the web budget is WEB_STORAGE_BUDGET_CODE_UNITS for all keys and values together.
 */
export interface KV {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
  /** Every stored key that starts with `prefix` (all keys when omitted), sorted ascending. */
  keys(prefix?: string): Promise<string[]>;
  /**
   * Moves the stored value as it is (sealed bytes included, without opening it) and removes `fromKey`.
   * Used to quarantine a chunk that cannot be read (R-LOG-5). A missing `fromKey` is a no-op.
   */
  moveItem(fromKey: string, toKey: string): Promise<void>;
}

// ---------------------------------------------------------------------------------------------------
// SecureKV
// ---------------------------------------------------------------------------------------------------

/**
 * Secrets: the data key, install id, proxy token and PIN hash (SECURE_KEYS). Native: expo-secure-store,
 * this-device-only. Web: in-memory plus sessionStorage, NOT secure, for development and e2e only.
 */
export interface SecureKV {
  /** False on web: the UI must not claim secure storage. */
  readonly secure: boolean;
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  deleteItem(key: string): Promise<void>;
}

// ---------------------------------------------------------------------------------------------------
// Crypto
// ---------------------------------------------------------------------------------------------------

/** AES-256-GCM output: a fresh 12-byte nonce and the ciphertext with its 16-byte tag appended. */
export interface Sealed {
  iv: Uint8Array;
  ciphertext: Uint8Array;
}
export interface ScryptParams { N: number; r: number; p: number; dkLen: number }

/** `open` was given the wrong key, the wrong additional data, or bytes that were changed. */
export class CryptoOpenError extends Error {
  constructor(message = 'could not open sealed data') {
    super(message);
    this.name = 'CryptoOpenError';
  }
}

/**
 * Native: expo-crypto (AES-256-GCM, random bytes) and @noble/hashes (scrypt, SHA-256). Web: the same APIs,
 * SubtleCrypto-backed, used for backup files only.
 *
 * For the adapters (wave-0 spike; the same JS API on web and native):
 *   - AES: `AESEncryptionKey.import(keyBytes)`, `aesEncryptAsync(bytes, key, { additionalData })`,
 *     `sealed.combined()` = iv(12) | ciphertext | tag(16), which is `Sealed.iv` followed by `Sealed.ciphertext`;
 *     `aesDecryptAsync(AESSealedData.fromCombined(bytes), key, { additionalData })`. A wrong key, wrong
 *     additional data or a changed byte rejects with an error named 'OperationError' on web: map every
 *     failure of `open` to `CryptoOpenError`;
 *   - pass `Uint8Array` only: expo-crypto reads ANY string argument as base64, never as text, so the
 *     passphrase is turned into UTF-8 bytes here (`utf8ToBytes(passphrase.normalize('NFKC'))`);
 *   - imports carry the `.js` suffix of the packages' export maps: '@noble/hashes/scrypt.js',
 *     '@noble/hashes/sha2.js', '@noble/curves/ed25519.js'; `scryptAsync` keeps the UI thread free
 *     (N = 32768 took 105-130 ms in headless Chromium, up to 830 ms under 6x CPU throttle; Hermes is unmeasured).
 */
export interface Crypto {
  /** Cryptographically secure random bytes. */
  randomBytes(length: number): Uint8Array;
  /** A random uuid v4, lower case. */
  randomUuid(): string;
  sha256(data: Uint8Array): Promise<Uint8Array>;
  /** Key derivation for the backup file and the PIN hash. `passphrase` is used as its UTF-8 bytes (NFKC-normalised). */
  scrypt(passphrase: string, salt: Uint8Array, params: ScryptParams): Promise<Uint8Array>;
  /** Seals with a 32-byte key and a fresh random nonce. `aad`, when given, must be passed to `open` unchanged. */
  seal(key: Uint8Array, plaintext: Uint8Array, aad?: Uint8Array): Promise<Sealed>;
  /** Rejects with `CryptoOpenError` when the key, the additional data or any byte is wrong. */
  open(key: Uint8Array, sealed: Sealed, aad?: Uint8Array): Promise<Uint8Array>;
}

// ---------------------------------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------------------------------

export interface TextFile { name: string; mimeType: string; content: string }

/**
 * Native: expo-file-system + expo-sharing + expo-document-picker. Web: Blob download and `<input type="file">`.
 */
export interface Files {
  /** Hands the file to the user (share sheet or download). 'cancelled' when the user backed out. */
  saveText(file: TextFile): Promise<'saved' | 'cancelled'>;
  /** Lets the user pick one text file. null when cancelled. Rejects when the file is larger than `maxBytes`. */
  pickText(options: { mimeTypes: readonly string[]; maxBytes: number }): Promise<{ name: string; content: string } | null>;
}

// ---------------------------------------------------------------------------------------------------
// NotificationsScheduler
// ---------------------------------------------------------------------------------------------------

export type NotificationCategory = 'daily_note' | 'ladder_note' | 'tricky_time' | 'milestone' | 'calm' | 'weekly_reflection' | 'wake_me';

/** One local notification, complete with its text. Built only by the pure planner (R-NOT-1..9). */
export interface PlannedNotification {
  /** Stable within one plan, e.g. 'daily_note:2027-03-07'. */
  id: string;
  fireAt: IsoInstant;
  category: NotificationCategory;
  /** Always the companion's name (11.4). */
  title: string;
  body: string;
  /** Id of the deck line used for `body`. */
  lineId: string;
}

/**
 * Local scheduling only (12.6). Native: expo-notifications. Web: unsupported; `replaceAll` rejects there,
 * so callers check `isSupported()` first and show the "reminders are a phone feature" banner instead.
 *
 * Contract (./__contract__/platform.contract.ts): where supported, `replaceAll(plan)` leaves EXACTLY the ids
 * of `plan` scheduled, whatever was there before, and an empty plan cancels everything; where unsupported,
 * `replaceAll` rejects, `scheduledIds()` resolves [] and `getPermission()` resolves 'unasked'.
 */
export interface NotificationsScheduler {
  isSupported(): boolean;
  getPermission(): Promise<'unasked' | 'granted' | 'denied'>;
  /** Creates the Android channel ("Notes", default importance), then shows the OS prompt. */
  requestPermission(): Promise<'granted' | 'denied'>;
  /** Cancels everything previously scheduled and schedules exactly `plan` (an empty list while paused). */
  replaceAll(plan: readonly PlannedNotification[]): Promise<void>;
  /** What is currently scheduled, by id (for tests and the device checklist). */
  scheduledIds(): Promise<string[]>;
  openSystemSettings(): Promise<void>;
}

// ---------------------------------------------------------------------------------------------------
// Haptics
// ---------------------------------------------------------------------------------------------------

/**
 * The haptic map of spec 4.1 (the only non-visual feedback in v1). Lapse flow and crisis surfaces play none.
 * The port plays unconditionally; `useHaptics()` (ports/react) applies the `haptics` and `pacerHaptics` settings.
 */
export type HapticEvent =
  /** Hatch: light impact at each breath phase. */
  | 'hatch_breath'
  /** Hatch: success notification on hatch. */
  | 'hatch_success'
  /** Check-in reward: one light impact. */
  | 'check_in_reward'
  /** Pacer: one soft impact at the start of each in-breath and out-breath (separately switchable). */
  | 'pacer_breath'
  /** Ceremony: one medium impact. */
  | 'ceremony';
/** Every haptic event, for the contract suite and the settings preview. */
export const HAPTIC_EVENTS: readonly HapticEvent[] = ['hatch_breath', 'hatch_success', 'check_in_reward', 'pacer_breath', 'ceremony'];

/** Native: expo-haptics. Web: no-op. */
export interface Haptics {
  play(event: HapticEvent): void;
}

// ---------------------------------------------------------------------------------------------------
// AppLock
// ---------------------------------------------------------------------------------------------------

export interface AppLockState {
  /**
   * A PIN is set. This, not `Settings.appLock`, is what the root gate trusts: the settings screen writes
   * `Settings.appLock` to match after `setPin` / `disable`, so the choice is shown and exported.
   */
  enabled: boolean;
  /** The root gate shows /lock while true. Always false when not enabled. */
  locked: boolean;
  /**
   * The device can do biometric unlock (native, hardware present and enrolled). The lock screen offers it
   * only when this is true AND `Settings.biometric` is on.
   */
  biometricAvailable: boolean;
  /** Wrong PINs since the last success. */
  failedAttempts: number;
  /** R-LOCK-1: after five wrong PINs, no attempt is accepted before this instant. Nothing is ever erased. */
  waitUntil: IsoInstant | null;
}
export type UnlockResult = { ok: true } | { ok: false; reason: 'wrong_pin' | 'wait' | 'cancelled' | 'unavailable'; waitUntil: IsoInstant | null };

/**
 * PIN lock (scrypt hash in SecureKV) with optional biometric unlock (expo-local-authentication, native).
 * Web: PIN only, non-secure, e2e only. The PIN cannot be recovered or bypassed (R-LOCK-1): the forgotten-PIN
 * path is `DataService.eraseEverything()`, which also calls `reset()`.
 */
export interface AppLock {
  /** Before `load()` settles: disabled and unlocked. */
  getState(): AppLockState;
  subscribe(listener: () => void): Unsubscribe;
  /**
   * Start-up: reads whether a PIN exists and whether biometrics are available, and LOCKS when a PIN exists.
   * The shell awaits it together with `data.hydrate()` before the first screen (root gates, 6.1).
   */
  load(): Promise<AppLockState>;
  /** Sets or replaces the PIN and enables the lock. The app stays unlocked. */
  setPin(pin: string): Promise<void>;
  /** Removes the PIN after checking the current one. */
  disable(currentPin: string): Promise<UnlockResult>;
  unlockWithPin(pin: string): Promise<UnlockResult>;
  unlockWithBiometric(): Promise<UnlockResult>;
  /** Locks now (app start and return from background, when enabled). */
  lock(): void;
  /** Removes the PIN hash and all lock state without the PIN. Called only by erase (R-ERASE-1, R-LOCK-1). */
  reset(): Promise<void>;
}

// ---------------------------------------------------------------------------------------------------
// Locale, Dialer
// ---------------------------------------------------------------------------------------------------

/**
 * expo-localization: region, time zone, calendar. Also the app's `TimeZoneReader`: `offsetMinutes(at)` is the
 * number of minutes to ADD to UTC to get local time at `at` (the opposite sign of `Date#getTimezoneOffset`),
 * a whole number between -840 and 840.
 */
export interface Locale extends TimeZoneReader {
  /** ISO 3166-1 alpha-2 region of the device, upper case, or null when unknown. Used to pre-select a country and for the traveller banner (10.11). */
  regionCode(): string | null;
  uses24HourClock(): boolean;
}

/**
 * `tel:` and `sms:` links through expo-linking, and link-outs in the system browser. The app never sends
 * anything itself: the user completes the call or message. Resolves false when the link could not be opened.
 */
export interface Dialer {
  /** Opens a `tel:` link for the number as given (spaces and punctuation may be dropped; digits, `+`, `*` and `#` are kept). */
  call(number: string): Promise<boolean>;
  /** Opens an `sms:` link: the system composer, pre-filled with an editable draft when `body` is given (11.3 "Reach a person"). */
  text(number: string, body?: string): Promise<boolean>;
  /** Opens the URL unchanged in the system browser. */
  openUrl(url: string): Promise<boolean>;
}

// ---------------------------------------------------------------------------------------------------
// Native-track ports: Attest, Widget, AgeSignal
// ---------------------------------------------------------------------------------------------------

/** App Attest / Play Integrity (@expo/app-integrity, native track). Web: unavailable, dev bypass only. */
export interface Attest {
  isAvailable(): Promise<boolean>;
  /** The opaque attestation of `nonce` to send as `SessionRequest.attestation`, or null when unavailable. */
  attest(nonce: string): Promise<string | null>;
}

/**
 * What is shared with the widget extension (plaintext, outside the encrypted store; 12.10): species, stage,
 * seed, palette and, only if enabled, the hero number. Nothing about drinking days is shared.
 */
export interface WidgetData { species: SpeciesId; stage: Stage; seed: number; dawnPalette: boolean; heroNumber: number | null }
/** expo-widgets bridge (native track). Web: no-op. */
export interface Widget {
  update(data: WidgetData): Promise<void>;
  /** Removes the shared data (R-ERASE-1). */
  clear(): Promise<void>;
}

export type AgeSignalValue = GateState['platformSignal'];
/**
 * The platform's age-range signal (R-AGE-1). Consulted only for jurisdictions on the bundled
 * age-signal-required.json list: the CALLER (the state module's `GateCommands`) checks the list
 * (`safetyRules.ageSignalRequired(region) || e2eAgeSignalRequired(region)`) and records 'not_required'
 * without calling the port elsewhere; the port only reads, and never rejects.
 *   web                 always 'not_required', EXCEPT in an E2E build (`IS_E2E`), where the web adapter of
 *                       native-track answers the value a test stored under `E2E_OVERRIDE_KEYS.ageSignal`
 *                       (read afresh on every call; anything but the four values is ignored). That adapter is
 *                       the "fake used in e2e" of R-AGE-1: nobody else reads the override.
 *   iOS / Android stub  'unknown' until the real bridges exist (wave 5): never an unfounded 'adult'.
 *   the contract fake   returns whatever a test sets, so R-AGE-2 is verifiable under Jest.
 * Neither the shell nor `createPlatformPorts` wraps the port: `ports.ageSignal` IS `nativePorts.ageSignal`
 * (`CreatePlatformPorts`, ./ports.ts).
 */
export interface AgeSignal {
  read(): Promise<AgeSignalValue>;
}
