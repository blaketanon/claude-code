// In-memory fakes for the remaining platform ports. Each records what was asked of it so a test can assert.
import { PIN_LOCKOUT } from '../../constants';
import { UNLOCKED_APP_LOCK } from '../../defaults';
import { instantMs, isoInstant } from '../../schemas/primitives';
import type { Clock } from '../clock';
import type {
  AgeSignal, AgeSignalValue, AppLock, AppLockState, Attest, Dialer, Files, HapticEvent, Haptics, NotificationsScheduler,
  PlannedNotification, TextFile, UnlockResult, Widget, WidgetData,
} from '../platform';

// ---------- Files ----------
export interface FakeFiles extends Files {
  /** Every file handed to the user, in order. */
  readonly saved: TextFile[];
  /** The next `saveText` resolves 'cancelled'. */
  cancelNextSave(): void;
  /** What the next `pickText` returns; null = the user cancelled. */
  queuePick(file: { name: string; content: string } | null): void;
}
export function createFakeFiles(): FakeFiles {
  const saved: TextFile[] = [];
  const picks: ({ name: string; content: string } | null)[] = [];
  let cancelSave = false;
  return {
    saved,
    async saveText(file) {
      if (cancelSave) {
        cancelSave = false;
        return 'cancelled';
      }
      saved.push(file);
      return 'saved';
    },
    async pickText(options) {
      const next = picks.shift() ?? null;
      if (next !== null && next.content.length > options.maxBytes) throw new RangeError('file too large');
      return next;
    },
    cancelNextSave() {
      cancelSave = true;
    },
    queuePick(file) {
      picks.push(file);
    },
  };
}

// ---------- NotificationsScheduler ----------
export interface FakeNotificationsScheduler extends NotificationsScheduler {
  /** What is scheduled now. */
  scheduled(): readonly PlannedNotification[];
  /** Every plan passed to `replaceAll`, in order. */
  readonly plans: PlannedNotification[][];
  setSupported(supported: boolean): void;
  setPermission(permission: 'unasked' | 'granted' | 'denied'): void;
  /** What the OS prompt will answer. Default 'granted'. */
  answerPromptWith(answer: 'granted' | 'denied'): void;
  readonly promptCount: () => number;
}
export function createFakeNotificationsScheduler(options: { supported?: boolean } = {}): FakeNotificationsScheduler {
  let supported = options.supported ?? true;
  let permission: 'unasked' | 'granted' | 'denied' = 'unasked';
  let promptAnswer: 'granted' | 'denied' = 'granted';
  let prompts = 0;
  let current: PlannedNotification[] = [];
  const plans: PlannedNotification[][] = [];
  return {
    plans,
    isSupported: () => supported,
    async getPermission() {
      return supported ? permission : 'unasked';
    },
    async requestPermission() {
      prompts += 1;
      permission = promptAnswer;
      return promptAnswer;
    },
    async replaceAll(plan) {
      // Spec 12.4: "Scheduling is never called on web (it throws)".
      if (!supported) throw new Error('notifications are not supported on this platform');
      current = [...plan];
      plans.push([...plan]);
    },
    async scheduledIds() {
      return supported ? current.map((item) => item.id) : [];
    },
    async openSystemSettings() {},
    scheduled: () => current,
    setSupported(value) {
      supported = value;
    },
    setPermission(value) {
      permission = value;
    },
    answerPromptWith(answer) {
      promptAnswer = answer;
    },
    promptCount: () => prompts,
  };
}

// ---------- Haptics ----------
export interface FakeHaptics extends Haptics {
  readonly played: HapticEvent[];
}
export function createFakeHaptics(): FakeHaptics {
  const played: HapticEvent[] = [];
  return { played, play: (event) => void played.push(event) };
}

// ---------- AppLock ----------
export interface FakeAppLock extends AppLock {
  /** Biometric hardware present and enrolled; `unlockWithBiometric` then succeeds unless told otherwise. */
  setBiometric(available: boolean, succeeds?: boolean): void;
}
export interface FakeAppLockOptions {
  /** A PIN that already exists when the app starts: `load()` then locks. */
  existingPin?: string;
}
/** A working PIN lock in memory, including the five-wrong-PINs wait of R-LOCK-1 (measured on `clock`). */
export function createFakeAppLock(clock: Clock, options: FakeAppLockOptions = {}): FakeAppLock {
  let state: AppLockState = UNLOCKED_APP_LOCK;
  let pin: string | null = options.existingPin ?? null;
  let biometricSucceeds = true;
  const listeners = new Set<() => void>();
  const set = (next: Partial<AppLockState>): void => {
    state = { ...state, ...next };
    for (const listener of [...listeners]) listener();
  };
  const check = (candidate: string): UnlockResult => {
    if (pin === null) return { ok: false, reason: 'unavailable', waitUntil: null };
    if (state.waitUntil !== null && instantMs(clock.now()) < instantMs(state.waitUntil)) {
      return { ok: false, reason: 'wait', waitUntil: state.waitUntil };
    }
    if (candidate === pin) {
      set({ failedAttempts: 0, waitUntil: null });
      return { ok: true };
    }
    const failedAttempts = state.failedAttempts + 1;
    const waitUntil = failedAttempts % PIN_LOCKOUT.wrongAttempts === 0 ? isoInstant(instantMs(clock.now()) + PIN_LOCKOUT.waitSeconds * 1000) : null;
    set({ failedAttempts, waitUntil });
    return { ok: false, reason: 'wrong_pin', waitUntil };
  };
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async load() {
      if (pin !== null) set({ enabled: true, locked: true });
      return state;
    },
    async setPin(next) {
      pin = next;
      set({ enabled: true, locked: false, failedAttempts: 0, waitUntil: null });
    },
    async disable(currentPin) {
      const result = check(currentPin);
      if (result.ok) {
        pin = null;
        set({ enabled: false, locked: false });
      }
      return result;
    },
    async unlockWithPin(candidate) {
      const result = check(candidate);
      if (result.ok) set({ locked: false });
      return result;
    },
    async unlockWithBiometric() {
      if (!state.enabled || !state.biometricAvailable) return { ok: false, reason: 'unavailable', waitUntil: null };
      if (!biometricSucceeds) return { ok: false, reason: 'cancelled', waitUntil: null };
      set({ locked: false, failedAttempts: 0, waitUntil: null });
      return { ok: true };
    },
    lock() {
      if (state.enabled) set({ locked: true });
    },
    async reset() {
      pin = null;
      set({ ...UNLOCKED_APP_LOCK, biometricAvailable: state.biometricAvailable });
    },
    setBiometric(available, succeeds = true) {
      biometricSucceeds = succeeds;
      set({ biometricAvailable: available });
    },
  };
}

// ---------- Dialer ----------
export type DialerCall = { kind: 'call'; number: string } | { kind: 'text'; number: string; body: string | null } | { kind: 'url'; url: string };
export interface FakeDialer extends Dialer {
  readonly opened: DialerCall[];
  /** The links a real adapter would have handed to the system for `opened`, in order (`tel:`, `sms:`, or the URL). */
  links(): string[];
  /** false imitates a device that cannot open the link (and an offline link-out). */
  setCanOpen(canOpen: boolean): void;
}
const dialable = (number: string): string => number.replace(/[^0-9+*#]/g, '');
export function createFakeDialer(): FakeDialer {
  const opened: DialerCall[] = [];
  let canOpen = true;
  const open = (call: DialerCall): boolean => {
    if (canOpen) opened.push(call);
    return canOpen;
  };
  return {
    opened,
    links: () =>
      opened.map((call) => {
        if (call.kind === 'call') return `tel:${dialable(call.number)}`;
        if (call.kind === 'url') return call.url;
        return `sms:${dialable(call.number)}${call.body === null ? '' : `?body=${encodeURIComponent(call.body)}`}`;
      }),
    async call(number) {
      return open({ kind: 'call', number });
    },
    async text(number, body) {
      return open({ kind: 'text', number, body: body ?? null });
    },
    async openUrl(url) {
      return open({ kind: 'url', url });
    },
    setCanOpen(value) {
      canOpen = value;
    },
  };
}

// ---------- Attest, Widget, AgeSignal ----------
export interface FakeAttest extends Attest {
  setAvailable(available: boolean): void;
  readonly nonces: string[];
}
export function createFakeAttest(available = false): FakeAttest {
  let isAvailable = available;
  const nonces: string[] = [];
  return {
    nonces,
    async isAvailable() {
      return isAvailable;
    },
    async attest(nonce) {
      nonces.push(nonce);
      return isAvailable ? `fake-attestation:${nonce}` : null;
    },
    setAvailable(value) {
      isAvailable = value;
    },
  };
}

export interface FakeWidget extends Widget {
  /** The data last shared with the widget; null after `clear()` or before any update. */
  current(): WidgetData | null;
}
export function createFakeWidget(): FakeWidget {
  let data: WidgetData | null = null;
  return {
    async update(next) {
      data = next;
    },
    async clear() {
      data = null;
    },
    current: () => data,
  };
}

export interface FakeAgeSignal extends AgeSignal {
  /** What `read()` returns from now on: any of the four values, so R-AGE-2 can be verified on web. */
  set(value: AgeSignalValue): void;
  readonly readCount: () => number;
}
export function createFakeAgeSignal(initial: AgeSignalValue = 'not_required'): FakeAgeSignal {
  let value = initial;
  let reads = 0;
  return {
    async read() {
      reads += 1;
      return value;
    },
    set(next) {
      value = next;
    },
    readCount: () => reads,
  };
}
