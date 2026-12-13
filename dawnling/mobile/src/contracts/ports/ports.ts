// The aggregate `Ports` type and the composition handshake (spec 12.4: "shell/compose.ts is the single
// composition root that binds ports to real implementations"). Pure: no react, react-native or expo import.
import type { UiKitCopy } from '../copy';
import type { UiBus } from '../uiBus';
import type { Clock, IdGenerator } from './clock';
import type { GateCommands, JourneyCommands, JourneyStore } from './journey';
import type {
  AgeSignal, AppLock, Attest, Crypto, Dialer, Files, Haptics, KV, Locale, NotificationsScheduler, SecureKV, Widget,
} from './platform';
import type { JourneyRules, PetRules } from './rules';
import type { SafetyKit } from './safety';
import type {
  AiService, DataService, DiagnosticsService, NotificationService, RemoteService, ReportService, SelectorPort, UsageService,
} from './services';
import type { ChatStore, Stores } from './stores';

/** Clock, ids and the UI bus: created by the composition root, shared by everything. */
export interface CorePorts {
  clock: Clock;
  ids: IdGenerator;
  ui: UiBus;
}

/** Spec 12.4 table. Implemented by platform-state (mobile/src/platform) except the last three (native-track). */
export interface PlatformPorts {
  kv: KV;
  secureKv: SecureKV;
  crypto: Crypto;
  files: Files;
  notificationsScheduler: NotificationsScheduler;
  haptics: Haptics;
  appLock: AppLock;
  locale: Locale;
  dialer: Dialer;
  attest: Attest;
  widget: Widget;
  ageSignal: AgeSignal;
}
/** The three ports of the native track (mobile/src/platform-native, with `.web.ts` no-ops). */
export type NativePorts = Pick<PlatformPorts, 'attest' | 'widget' | 'ageSignal'>;
export type BasePlatformPorts = Omit<PlatformPorts, keyof NativePorts>;

/** Implemented by platform-state (mobile/src/state). */
export interface StatePorts {
  journey: JourneyStore;
  commands: JourneyCommands;
  ageGate: GateCommands;
  stores: Stores;
  chat: ChatStore;
  data: DataService;
}

/** Implemented by services (mobile/src/services). */
export interface ServicePorts {
  /** The selector: remote client or scripted engine (see ./services.ts). A `CompanionPort` whose output adds `via`. */
  companion: SelectorPort;
  ai: AiService;
  reports: ReportService;
  remote: RemoteService;
  notifications: NotificationService;
  diagnostics: DiagnosticsService;
  usage: UsageService;
  safety: SafetyKit;
}

/** Pure functions and content the composition root passes through, so no feature imports another module for them. */
export interface InjectedPorts {
  /** domain-pet's `petRules`: mood selection and view building. */
  pet: PetRules;
  /**
   * The two domain-journey functions that modules WITHOUT a domain-journey dependency need (14.2:
   * feature-settings for R-CB-1's alternative offer, feature-talk and feature-sos-help-kit for anything they
   * offer; R-OFFER-1 says every surface must call the one `filterOffers`). Modules that depend on
   * domain-journey import `journeyRules` directly and get the rest of `JourneyRules` there.
   */
  journeyRules: Pick<JourneyRules, 'filterOffers' | 'keepsakes'>;
  /** mobile/src/content/copy/ui.json. */
  copy: UiKitCopy;
}

/** Everything a feature can reach through `usePorts()`. */
export type Ports = CorePorts & PlatformPorts & StatePorts & ServicePorts & InjectedPorts;
export type PortName = keyof Ports;

// ---------------------------------------------------------------------------------------------------
// Composition handshake: the factory each implementing module exports, and what it is given.
// ---------------------------------------------------------------------------------------------------

/**
 * `mobile/src/platform/index.ts`: `export const createPlatformPorts: CreatePlatformPorts`.
 * It needs only the clock (for the PIN wait); ids come afterwards, from `crypto.randomUuid`.
 *
 * THE THREE NATIVE PORTS ARE HANDED THROUGH AS THEY ARE: `ports.attest === deps.native.attest`,
 * `ports.widget === deps.native.widget` and `ports.ageSignal === deps.native.ageSignal`. No wrapper, no cache
 * and no second reader: in an E2E web build the registered age signal is itself the fake a Playwright spec
 * steers, and it reads the override afresh on every `read()` (see `AgeSignal`, ./platform.ts). A wrapper that
 * read once, or answered for the adapter, would break that path without any test of the adapter noticing.
 */
export type CreatePlatformPorts = (deps: { clock: Clock; native: NativePorts }) => PlatformPorts;

/** `mobile/src/platform-native/register.ts`: `export const nativePorts: NativePorts` (web: no-ops). */
export type NativePortsExport = NativePorts;

export interface StateDeps extends CorePorts, PlatformPorts {
  /**
   * `DELETE /v1/device` for R-ERASE-1. The state module is built before the services exist, so the
   * composition root passes a late-bound function that forwards to `RemoteService.deleteDevice`.
   */
  remoteErase: (reportIds: readonly string[]) => Promise<boolean>;
}
/**
 * `mobile/src/state/index.ts`: `export const createStatePorts: CreateStatePorts`. Synchronous: stores hold
 * their defaults until `data.hydrate()` settles. It imports the domain rules it needs directly.
 */
export type CreateStatePorts = (deps: StateDeps) => StatePorts;

export type ServiceDeps = CorePorts & PlatformPorts & StatePorts;
/**
 * `mobile/src/services/index.ts`: `export const createServicePorts: CreateServicePorts`. It imports the
 * domain rules and the bundled content (templates, plain-voice lines, registry, decks) directly.
 */
export type CreateServicePorts = (deps: ServiceDeps) => ServicePorts;
