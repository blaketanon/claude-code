// The services features call (spec 12.1 `services/`, plus the data operations of `state/`). Each is reached
// through usePorts(); none is imported by a feature. Pure: no react, react-native or expo import.
import type { ReportReason, ReportSurface } from '../generated/protocol/report';
import type { AnthropicRetention, CompanionInput, CompanionOutput, DeferredNote } from '../types';
import type { ReadableStore } from './stores';
import type { Unsubscribe } from './platform';

// ---------------------------------------------------------------------------------------------------
// Companion: `Ports.companion` is a `SelectorPort`, a `CompanionPort` (types/companion.ts, spec 9.10)
// whose output also says which path answered.
// ---------------------------------------------------------------------------------------------------
//
// The services module binds it to a SELECTOR that does everything in "Device behaviour" (9.6) for one turn:
//   1. `moment: 'chat'`: runs the device lexicon on `text` first. On a hit it answers locally and sends
//      nothing: it returns the category's plain-voice line (`companionRules.crisisLineFor`) with
//      `origin: 'template'`, the card ids, `replyId: null`, `sig: null` and `via: 'device_lexicon'`. With no
//      hit it answers identity questions locally, checks the preconditions (consent, kill switch, region,
//      config age, version, gate, pause), calls the proxy, validates the reply and falls back to the scripted
//      companion on any failure.
//   2. Scripted moments (`ScriptedMoment`) go straight to the scripted companion (`via: 'scripted'`).
//   3. `moment: 'arrival_note'` / `'weekly_postcard'` return an AI line or the scripted `arrival` / `postcard` line.
// How Talk reads `via`:
//   'ai'              a model line that passed every check: persistent AI label, report control on the turn;
//   'server_template' a signed template from the server (a crisis category or medical routing): card layer 'server';
//   'device_lexicon'  answered on the device, nothing was sent: call `chat.markLocalOnly(userTurnId)`; card layer 'device';
//   'scripted'        the scripted companion answered because AI was not attempted (off, unavailable, a scripted
//                     moment, or an identity question): no tag;
//   'fail_closed'     the server answered `generic.safe` (9.6 step 5): the line is the scripted reply (or the
//                     next follow-up line while `crisisActive`); show the "Help is here" chip (TEST_IDS.talk.helpChip);
//   'unreachable'     HTTP error, timeout, invalid body or a device filter hit (9.6 step 6): the same kind of
//                     line; show the small "offline voice" tag (TEST_IDS.talk.offlineTag).
// For each id in `cardIds` the caller shows the card and calls `commands.recordCrisisCard` once.
//
// `recentLineIds`, the two scopes (RECENT_LINE_SCOPES; stated in full on `CreateScriptedCompanion`):
//   - the CALLER always passes the 'recent' list: Talk the `lineId`s of the companion turns of the current
//     chat session, every other screen `UiMemory.recentLineIds`;
//   - the SELECTOR hands that list to `companionRules.crisisLineFor` on a device lexicon hit. While
//     `journey.flags.crisisActiveUntil !== null` it calls the scripted engine FOR `talk` / `chat` with
//     `crisisScopeLineIds(stores.session.get().openCrisis)` instead (every other moment keeps the 'recent'
//     list, and no `wind_down` is asked for during a crisis, R-USE-4); after returning a plain-voice crisis
//     line in that state it records the id with `stores.session.update((s) => rememberCrisisLine(s, lineId))`.
//   - the selector builds ONE scripted engine and keeps it: while the category of the open crisis is not
//     known the engine itself remembers which of its any-card lines it has given (see `CreateScriptedCompanion`).
// A crisis card shown OUTSIDE Talk (a check-in note, a reason, a plan field, the body check) needs nothing
// more than its `recordCrisisCard`: that call is what tells this process which deck Talk continues with.

/** Which path produced a reply (9.6 "Device behaviour"). Never stored and never sent. */
export type ReplyVia = 'ai' | 'server_template' | 'device_lexicon' | 'scripted' | 'fail_closed' | 'unreachable';
/** `CompanionOutput` exactly as the spec has it, plus the path. Assignable to `CompanionOutput`. */
export type SelectorOutput = CompanionOutput & { via: ReplyVia };
/** The companion as features see it. It is a `CompanionPort`: anything written against the spec's port accepts it. */
export interface SelectorPort {
  /** Never rejects: every failure becomes a scripted or plain-voice line (9.6 step 6: "never a blank bubble"). */
  reply(input: CompanionInput): Promise<SelectorOutput>;
}

// ---------------------------------------------------------------------------------------------------
// AI consent, availability and the deferred note
// ---------------------------------------------------------------------------------------------------

/** Why AI replies are not available, in the order they are checked (9.10 "Used when", R-AI-CARD). */
export type AiUnavailableReason =
  /** `companionApiUrl()` (../env.ts) is null: no EXPO_PUBLIC_COMPANION_API_URL in this build. */
  | 'no_backend'
  /** `dl/gate.aiPermanentlyOff` (R-AGE-4): "AI replies are turned off for this install". */
  | 'permanently_off'
  | 'minor_signal'
  /** RemoteConfig was not fetched within the last 24 hours. */
  | 'config_stale'
  /** `aiEnabled` is false (the remote off switch). */
  | 'switched_off'
  /** `anthropicRetention` is null: the consent screen cannot be shown (gate G5). */
  | 'retention_unset'
  /** The declared region is not in `clearedJurisdictions`. */
  | 'region_not_cleared'
  /** The build is below `minAppVersion` (R-VER-1). */
  | 'update_needed'
  | 'paused'
  /** Everything else holds, but the user has not turned AI replies on. */
  | 'no_consent';

export interface AiStatus {
  /** A companion request may be made right now. */
  available: boolean;
  /** The first reason that applies; null when available. */
  reason: AiUnavailableReason | null;
  /** R-AI-CARD: every condition for showing the consent card in Home's card slot holds. */
  consentCardEligible: boolean;
  /** R-VER-1: show the dismissible banner "Update the app to get AI replies back." */
  updateNeeded: boolean;
  /** Chooses the retention sentence of the consent and erase copy (10.9, R-ERASE-1). */
  retention: AnthropicRetention | null;
}

export interface AiService {
  getStatus(): AiStatus;
  subscribe(listener: () => void): Unsubscribe;
  /** [Turn on AI replies]: records consent (provider 'Anthropic', notice version, time). The session token is fetched lazily. */
  grantConsent(): Promise<void>;
  /** [Keep it on my phone]: records the decision time, so the card is not offered again for 30 days. */
  declineConsent(): Promise<void>;
  /** You -> AI replies: withdraws consent, drops the device token and the deferred note. */
  withdrawConsent(): Promise<void>;
  /** R-NOTE-1: after the done state, asks for tomorrow's arrival note in the background (at most 2 a day). Never rejects. */
  requestArrivalNote(): Promise<void>;
  /**
   * R-NOTE-3 / R-NOTE-4: the stored note if it may be shown now, and deletes it either way (shown once).
   * null: use the scripted arrival note.
   */
  takeArrivalNote(): Promise<DeferredNote | null>;
}

// ---------------------------------------------------------------------------------------------------
// Reports and diagnostics (10.9, 10.13, 13.2)
// ---------------------------------------------------------------------------------------------------

export type ReportOutcome =
  | { ok: true; reportId: string }
  /**
   * Nothing was sent. 'no_backend': this build has no proxy. 'not_signed_in': the route needs a device token
   * and the install has none (tokens exist only after AI consent). The caller never shows an error bubble: it
   * shows `UiKitCopy.ai.reportNotSent` with `PUBLISHED.contactAddress`, or `reportNotSentNoContact` while no
   * address is published (ui-kit's report sheet does both; a feature's own form does the same).
   */
  | { ok: false; reason: 'no_backend' | 'not_signed_in' | 'offline' | 'rate_limited' | 'rejected' };

export interface AiLineReportInput {
  surface: ReportSurface;
  reason: ReportReason;
  replyId: string;
  /** null only for a saved weekly postcard (see `ReportTarget.sig`); the server stores that report as unverified. */
  sig: string | null;
  origin: 'ai' | 'template';
  line: string;
  lineId: string | null;
  cardIds: string[];
  /** "your message before it": Talk only. */
  userText: string | null;
}

export interface ReportService {
  /** Sends one AI-written line (Talk reply, arrival note or postcard line). On success the report id is added to `UserContent.reportIds`. */
  reportAiLine(input: AiLineReportInput): Promise<ReportOutcome>;
  /** Help -> "Report a safety problem": free text, sent only by this explicit action. The caller has run the lexicon on it. */
  reportSafetyProblem(text: string): Promise<ReportOutcome>;
  /**
   * You -> Privacy and data -> send diagnostics: the local ring buffer, never state or text. The newest
   * records that fit the 32 KB body limit are sent (`fitDiagnosticsRecords`, the protocol's report.ts).
   */
  sendDiagnostics(): Promise<ReportOutcome>;
}

export interface DiagnosticsService {
  /** Adds an error record (name, stack frames, app version, route name) to the ring buffer of 50. Never throws. */
  record(error: unknown, route: string | null): void;
  clear(): Promise<void>;
}

// ---------------------------------------------------------------------------------------------------
// Remote config, registry and the weekly count (9.6, 10.11, 12.7)
// ---------------------------------------------------------------------------------------------------

export interface RemoteService {
  /**
   * Fetches `RemoteConfig` and the signed registry (kept only if it verifies and is newer), stores them
   * with `fetchedAt`, and, when the install's weekly time has come, sends the content-free crisis counts
   * (zeros included) and clears the outbox. A no-op without a backend. Never rejects. The shell calls it on
   * every app open and at most hourly while the app stays open.
   */
  refresh(): Promise<{ configFetched: boolean; registryUpdated: boolean; countsSent: boolean }>;
  /** `DELETE /v1/device` with the stored report ids (R-ERASE-1; best effort). Resolves false when it could not be sent. */
  deleteDevice(reportIds: readonly string[]): Promise<boolean>;
}

// ---------------------------------------------------------------------------------------------------
// Notifications (8.9, 12.6)
// ---------------------------------------------------------------------------------------------------

export interface NotificationService {
  /** False on web: show the in-app banner "reminders are a phone feature" instead of the primer's OS prompt. */
  isSupported(): boolean;
  /**
   * The primer's "Yes, pick a time" (3.1 step 14): shows the OS prompt and stores the answer in
   * `Settings.notifications.permission`. 'unsupported' on web.
   */
  requestPermission(): Promise<'granted' | 'denied' | 'unsupported'>;
  /**
   * Runs the pure planner and replaces everything scheduled (an empty list while paused). The service calls
   * it by itself on every app open, after every append to the journey log and whenever notification
   * settings change; a feature only needs it after an action that changes nothing in those.
   */
  replan(): Promise<void>;
  openSystemSettings(): Promise<void>;
}

// ---------------------------------------------------------------------------------------------------
// Continuous use and chat sessions (R-USE-1..5). Computed and used on the device only; never sent.
// ---------------------------------------------------------------------------------------------------

export interface UsageService {
  /** The shell reports foreground and background transitions. */
  appBecameActive(): void;
  appBecameInactive(): void;
  /** R-USE-2: call for every Talk message. `newSession: true` means show the local disclosure line before any reply. */
  noteChatMessage(): { newSession: boolean };
  /** R-USE-3: 2 h 45 min of continuous use since the last AI disclosure. Never blocks input during `crisisActive`. */
  breakCardDue(): boolean;
  /** The break card or the session disclosure line was shown: both are an AI disclosure. */
  noteDisclosureShown(): void;
  /** R-USE-4: 30 minutes into a chat session, once per session; false while `crisisActive` or `intoxicated`. */
  windDownDue(): boolean;
  noteWindDownShown(): void;
  /** For `StateNote.disclosureDue`: true when the break card is due, so the reply itself opens with the reminder. */
  disclosureDue(): boolean;
}

// ---------------------------------------------------------------------------------------------------
// Data: hydration, backup, restore, erase, recovery (7.2, 8.10, 12.5). Implemented by the state module.
// ---------------------------------------------------------------------------------------------------

export interface AppStatus {
  /** 'pending' until `hydrate()` settles; 'recovery' when the data key is missing or nothing is readable (opens /recovery). */
  hydration: 'pending' | 'ready' | 'recovery';
  /** A chunk was quarantined (R-LOG-5): show the one-time notice. */
  integrityDegraded: boolean;
  /** A write hit the storage quota (R-LOG-6): the "Storage is full" sheet is owed. */
  storageFull: boolean;
  /** 'none' on web: the UI never claims encryption there. */
  encryption: 'aes-gcm-v1' | 'none';
}

export type ExportOutcome =
  | { ok: true; fileName: string }
  | { ok: false; reason: 'cancelled' | 'passphrase_too_short' | 'not_ready' | 'failed' };

export type RestoreOutcome =
  | { ok: true }
  | {
      ok: false;
      reason:
        /** R-IMP-1: import is allowed only into an empty install. */
        | 'not_empty'
        /** R-IMP-1: the age gate has not been passed on this device. */
        | 'age_gate_required'
        /** R-IMP-1: the readable copy is for reading and portability and cannot be restored. */
        | 'readable_copy'
        | 'wrong_passphrase'
        /** Not a backup, or it failed validation (zod, `seq` continuity). Nothing was written. */
        | 'invalid_file'
        /** The file's schema version is above this build's. */
        | 'newer_schema'
        | 'failed';
    };

export interface DataService {
  status: ReadableStore<AppStatus>;
  /**
   * Start-up: reads `dl/gate` first, then `dl/meta`, runs migrations, rehydrates every store and the log
   * (zod-validated), quarantining what cannot be read. No failure path silently wipes history. First render
   * waits for it.
   */
  hydrate(): Promise<AppStatus>;
  /** Encrypted backup (default): builds the `ExportFile`, seals it under the passphrase, hands the file to the user and records `backup_exported`. */
  exportEncrypted(passphrase: string): Promise<ExportOutcome>;
  /** Readable copy: plaintext, without crisis records, the outbox and (unless ticked) the safety plan (7.2). Cannot be restored. */
  exportReadable(options: { includeSafetyPlan: boolean }): Promise<ExportOutcome>;
  /** What a picked file is, before asking for a passphrase. */
  inspectBackup(content: string): 'encrypted_backup' | 'readable_copy' | 'unknown';
  /**
   * R-IMP-1 / R-IMP-2: replace-only import of an encrypted backup. After it: AI consent not granted,
   * notification permission 'unasked', app lock off, any pause ended, deferred note and device token dropped,
   * the safety check due at once (`UiMemory` starts empty except `safetyCheckDueAfterImport: true`; the
   * imported flags stay in force until the retake); `dl/gate` on this device is never overwritten.
   */
  restore(input: { content: string; passphrase: string }): Promise<RestoreOutcome>;
  /**
   * R-ERASE-1: asks the server to drop this install (best effort), cancels every scheduled notification,
   * clears the widget data, removes every `dl/` key except the kept gate fields and all SecureStore items,
   * and resets the app lock. The caller then navigates to Welcome. Also the forgotten-PIN path (R-LOCK-1).
   */
  eraseEverything(): Promise<void>;
  /** /recovery [Start fresh and keep the old data aside]: moves everything to `dl/quarantine/`; nothing is deleted. */
  startFreshKeepingOldData(): Promise<void>;
  /** The "Storage is full" sheet or the integrity notice has been shown. */
  acknowledge(what: 'storage_full' | 'integrity_notice'): void;
}

/** Minimum length of a backup passphrase. */
export const BACKUP_PASSPHRASE_MIN_CHARS = 8;
/** MIME type and file names of the two export forms. */
export const EXPORT_FILES = {
  encrypted: { mimeType: 'application/json', extension: '.dawnling-backup.json' },
  readable: { mimeType: 'application/json', extension: '.dawnling-export.json' },
} as const;

/** `CompanionOutput` helpers shared by every caller of the companion port. */
/** A device lexicon hit answered it: nothing was sent, and the user turn must be marked `localOnly`. */
export function isDeviceAnswered(output: CompanionOutput & { via?: ReplyVia }): boolean {
  return output.via !== undefined ? output.via === 'device_lexicon' : output.origin === 'template' && output.sig === null && output.cardIds.length > 0;
}
/** The `layer` to log with `recordCrisisCard` for the cards of this reply. */
export function cardLayerOf(output: CompanionOutput): 'device' | 'server' {
  return output.sig === null ? 'device' : 'server';
}
/** Is the report control shown on this turn (10.9: "on every AI-written line")? Only a signed model line. */
export function isReportable(output: Pick<CompanionOutput, 'origin' | 'replyId' | 'sig'>): boolean {
  return output.origin === 'ai' && output.replyId !== null && output.sig !== null;
}
