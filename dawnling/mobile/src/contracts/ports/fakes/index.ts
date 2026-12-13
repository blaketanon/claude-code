// `createFakePorts()`: every port and store as an in-memory fake, wired together, for component and unit
// tests. No test-framework import here, so the fakes can also back a storybook-style screen or an e2e build.
//
//   const ports = createFakePorts();                       // a green new user, hatched, GB, age gate passed
//   ports.journey.setState(RED_TIER_QUIET_WINDOW);         // put the journey in any state
//   ports.clock.advanceDays(1);                            // time only moves when the test moves it
//   ports.companion.enqueue(aiOutput('Hello.'));           // script the companion
//   ports.safety.hitOn('want to die', 'self_harm');        // script the lexicon
//   expect(ports.commands.callsOf('checkIn')).toHaveLength(1);
import { createUiBus } from '../../uiBus';
import type { UiBus, UiEvent } from '../../uiBus';
import { FIXTURE_CONSENTS, FIXTURE_GATE, FIXTURE_PET, FIXTURE_SETTINGS, GREEN_NEW_USER, ONBOARDED_EVENTS, T0 } from '../../testing/fixtures';
import type { Consents, GateState, JourneyEvent, JourneyState, Pet, Settings, UserContent } from '../../types';
import type { Ports } from '../ports';
import { createFakeClock, createFakeIds, createFakeLocale } from './clock';
import type { FakeClock, FakeIds, FakeLocale } from './clock';
import { FAKE_KIT_COPY } from './copy';
import { createFakeCrypto } from './crypto';
import { createFakeGateCommands, createFakeJourneyCommands, createFakeJourneyStore } from './journey';
import type { FakeGateCommands, FakeJourneyCommands, FakeJourneyStore } from './journey';
import { createFakeKV, createFakeSecureKV } from './kv';
import type { FakeKV, FakeSecureKV } from './kv';
import {
  createFakeAgeSignal, createFakeAppLock, createFakeAttest, createFakeDialer, createFakeFiles, createFakeHaptics,
  createFakeNotificationsScheduler, createFakeWidget,
} from './platform';
import type {
  FakeAgeSignal, FakeAppLock, FakeAttest, FakeDialer, FakeFiles, FakeHaptics, FakeNotificationsScheduler, FakeWidget,
} from './platform';
import {
  createFakeAiService, createFakeCompanion, createFakeDataService, createFakeDiagnosticsService, createFakeJourneyRules,
  createFakeNotificationService, createFakePetRules, createFakeRemoteService, createFakeReportService, createFakeSafetyKit,
  createFakeUsageService,
} from './services';
import type {
  FakeAiService, FakeCompanion, FakeDataService, FakeDiagnosticsService, FakeNotificationService, FakePetRules, FakeRemoteService,
  FakeReportService, FakeSafetyKit, FakeUsageService,
} from './services';
import { createFakeChatStore, createFakeStores } from './stores';
import type { FakeChatStore, FakeStores } from './stores';

export * from './clock';
export * from './copy';
export * from './crypto';
export * from './journey';
export * from './kv';
export * from './platform';
export * from './services';
export * from './stores';

/** A UI bus that also remembers everything emitted through it. */
export interface FakeUiBus extends UiBus {
  readonly events: UiEvent[];
  /** Answers every `confirm` overlay at once with this value (default: confirmations wait for the test). */
  autoConfirm(answer: boolean | null): void;
}
export function createFakeUiBus(): FakeUiBus {
  const bus = createUiBus();
  const events: UiEvent[] = [];
  let auto: boolean | null = null;
  bus.onAny((event) => {
    events.push(event);
    if (auto !== null && event.type === 'overlay/open' && event.overlay.kind === 'confirm') {
      bus.emit({ type: 'overlay/result', id: event.overlay.id, confirmed: auto });
    }
  });
  return Object.assign(bus, {
    events,
    autoConfirm(answer: boolean | null) {
      auto = answer;
    },
  });
}

/** `Ports` with every member typed as its fake, so a test can script and inspect it. */
export interface FakePorts extends Ports {
  clock: FakeClock;
  ids: FakeIds;
  ui: FakeUiBus;
  kv: FakeKV;
  secureKv: FakeSecureKV;
  files: FakeFiles;
  notificationsScheduler: FakeNotificationsScheduler;
  haptics: FakeHaptics;
  appLock: FakeAppLock;
  locale: FakeLocale;
  dialer: FakeDialer;
  attest: FakeAttest;
  widget: FakeWidget;
  ageSignal: FakeAgeSignal;
  journey: FakeJourneyStore;
  commands: FakeJourneyCommands;
  ageGate: FakeGateCommands;
  stores: FakeStores;
  chat: FakeChatStore;
  data: FakeDataService;
  companion: FakeCompanion;
  ai: FakeAiService;
  reports: FakeReportService;
  remote: FakeRemoteService;
  notifications: FakeNotificationService;
  diagnostics: FakeDiagnosticsService;
  usage: FakeUsageService;
  safety: FakeSafetyKit;
  pet: FakePetRules;
}

export interface FakePortsOverrides {
  /** Where the fake clock starts. Default: Sat 6 Mar 2027 20:00 UTC. */
  now?: string;
  /** The journey state. Default: the green new user. */
  journey?: JourneyState;
  /**
   * Events already in the log. Default: ONBOARDED_EVENTS for an 'onboarded' install (the nine events of
   * onboarding, so `onboardingStage` is 'done' and the root gate is 'app'), none for a 'fresh' one. Pass
   * `[]` to start from an empty log; read what a test added from `ports.journey.drafts` or a command's result.
   */
  events?: readonly JourneyEvent[];
  /**
   * 'onboarded' (default): age gate passed, companion hatched (Pebb the Cairnlet), GB settings, the
   * onboarding events in the log.
   * 'fresh': a first launch, nothing answered yet (pet, consents and gate are null; the log is empty).
   */
  install?: 'onboarded' | 'fresh';
  pet?: Pet | null;
  settings?: Partial<Settings>;
  consents?: Consents | null;
  gate?: GateState | null;
  content?: Partial<UserContent>;
  /** Replaces whole ports AFTER the fakes are wired (for example a real implementation under test). */
  ports?: Partial<Ports>;
}

export function createFakePorts(overrides: FakePortsOverrides = {}): FakePorts {
  const onboarded = (overrides.install ?? 'onboarded') === 'onboarded';
  const clock = createFakeClock(overrides.now ?? T0);
  const ids = createFakeIds();
  const ui = createFakeUiBus();
  const locale = createFakeLocale();

  const stores = createFakeStores(clock);
  stores.settings.reset({ ...FIXTURE_SETTINGS, lastOpenedAt: clock.now(), ...overrides.settings });
  stores.pet.reset(overrides.pet !== undefined ? overrides.pet : onboarded ? FIXTURE_PET : null);
  stores.consents.reset(overrides.consents !== undefined ? overrides.consents : onboarded ? FIXTURE_CONSENTS : null);
  stores.gate.reset(overrides.gate !== undefined ? overrides.gate : onboarded ? FIXTURE_GATE : null);
  if (overrides.content) stores.content.reset({ ...stores.content.get(), ...overrides.content });

  const journey = createFakeJourneyStore({
    clock,
    ids,
    timeZone: locale,
    rolloverHour: stores.settings.get().rolloverHour,
    state: overrides.journey ?? GREEN_NEW_USER,
    events: overrides.events ?? (onboarded ? ONBOARDED_EVENTS : []),
  });
  const chat = createFakeChatStore();
  const appLock = createFakeAppLock(clock);
  const ageSignal = createFakeAgeSignal();
  const notificationsScheduler = createFakeNotificationsScheduler();
  const remote = createFakeRemoteService();

  const commands = createFakeJourneyCommands({ journey, stores, clock, ids, timeZone: locale });
  const ageGate = createFakeGateCommands({ stores, clock, ageSignal, journey });
  const data = createFakeDataService({ stores, journey, chat, appLock, clock, remoteErase: (reportIds) => remote.deleteDevice(reportIds) });
  ageGate.onErase(() => data.eraseEverything());

  const fakes: FakePorts = {
    clock,
    ids,
    ui,
    kv: createFakeKV(),
    secureKv: createFakeSecureKV(),
    crypto: createFakeCrypto(),
    files: createFakeFiles(),
    notificationsScheduler,
    haptics: createFakeHaptics(),
    appLock,
    locale,
    dialer: createFakeDialer(),
    attest: createFakeAttest(),
    widget: createFakeWidget(),
    ageSignal,
    journey,
    commands,
    ageGate,
    stores,
    chat,
    data,
    companion: createFakeCompanion(),
    ai: createFakeAiService({ stores, clock }),
    reports: createFakeReportService({ stores }),
    remote,
    notifications: createFakeNotificationService({ scheduler: notificationsScheduler, stores }),
    diagnostics: createFakeDiagnosticsService(),
    usage: createFakeUsageService(),
    safety: createFakeSafetyKit({ stores }),
    pet: createFakePetRules(),
    journeyRules: createFakeJourneyRules(),
    copy: FAKE_KIT_COPY,
  };
  return Object.assign(fakes, overrides.ports ?? {});
}
