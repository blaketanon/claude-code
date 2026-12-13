// Spec 7.2: the shapes that are written through the KV port, exported to a file or read back from one.
// Field names and literals are the spec's. Where 7.2 describes a value only in prose (the config cache, the
// outbox, the diagnostics buffer) the shape here is the contract.
import type { RemoteConfig } from '../generated/protocol/config';
import type { CrisisCountGroup } from './checkin';
import type { UserContent } from './content';
import type { HighWater, JourneyEvent } from './events';
import type { ChatTurn, MemoryState } from './memory';
import type { Pet } from './pet';
import type { CountryCode, IsoInstant } from './primitives';
import type { Registry } from './registry';
import type { Consents, Settings } from './settings';

export interface Persisted<T> { schemaVersion: number; savedAt: IsoInstant; data: T }

/** `dl/meta` (plain). Read first. `keyId` names the data key in SecureStore; null when `encryption` is 'none' (web). */
export interface Meta { schemaVersion: number; createdAt: IsoInstant; encryption: 'aes-gcm-v1' | 'none'; keyId: string | null }

/** One entry of `dl/log/manifest.chunks`. `id` is the chunk suffix: 'YYYY-MM', or 'YYYY-MM-b' for a continuation (12.5). */
export interface LogChunkInfo { id: string; count: number; firstSeq: number; lastSeq: number; sha256: string }
/** `dl/log/manifest`. Rebuilt from chunks if missing or behind (R-LOG-3); mirrors the high-water marks (R-LOG-4). */
export interface LogManifest { lastSeq: number; chunks: LogChunkInfo[]; highWater: HighWater }

/** `dl/store/config` (plain): cached RemoteConfig, cached VERIFIED Registry, and when they were fetched. */
export interface ConfigCache { remoteConfig: RemoteConfig | null; registry: Registry | null; fetchedAt: IsoInstant | null }

/** One content-free crisis count: the one shape used on the device and on the wire (12.7). */
export interface CrisisCount { group: CrisisCountGroup; country: CountryCode; month: string /* 'YYYY-MM' */; n: number }
/** `dl/store/outbox` (sealed). `nextSendAt` is fixed at install (random day and hour); null = no backend configured. */
export interface Outbox { counts: CrisisCount[]; nextSendAt: IsoInstant | null }

/** One record of `dl/store/diag` (plain ring buffer of 50): never state or text. */
export interface DiagRecord { name: string; frames: string[]; appVersion: string; route: string | null }

/** The export file: everything needed to rebuild state (7.2). */
export interface ExportFile {
  format: 'dawnling-export'; schemaVersion: number; exportedAt: IsoInstant;
  events: JourneyEvent[]; pet: Pet; content: UserContent; memory: MemoryState; chat: ChatTurn[];
  settings: Settings; consents: Consents; highWater: HighWater;
}
/** The encrypted backup: an `ExportFile` sealed with AES-256-GCM under a scrypt key (7.2). The only restorable form (R-IMP-1). */
export interface BackupEnvelope {
  format: 'dawnling-backup'; kdf: 'scrypt'; N: 32768; r: 8; p: 1;
  saltB64: string; ivB64: string; ciphertextB64: string;
}

// ---------- device-only UI memory (not in 7.2: see contracts/README.md, "Decisions") ----------
/** When a prompt, card or note was last shown or dismissed, so "at most once in N days" rules have a home. */
export interface PromptRecord { lastShownAt: IsoInstant | null; lastDismissedAt: IsoInstant | null; shownCount: number }
/** R-USE-1..3: accumulated foreground time; it persists across restarts within the 15-minute gap. */
export interface UsageState { continuousMs: number; lastActiveAt: IsoInstant | null; lastDisclosureAt: IsoInstant | null }
/**
 * `dl/store/ui` (sealed). Never exported, never sent; a restore starts it empty.
 * `recentLineIds`: ids of the scripted lines shown outside Talk, most recent last, so the "drop the last 10
 * used ids" rule of 9.10 survives a restart (Talk reads its own from the chat history).
 * `safetyCheckDueAfterImport`: set by a restore (R-IMP-2: "the safety check is due immediately") and cleared by
 * the next `completeSafetyCheck`.
 */
export interface UiMemory { prompts: Record<string, PromptRecord>; usage: UsageState; recentLineIds: string[];
  safetyCheckDueAfterImport: boolean }
