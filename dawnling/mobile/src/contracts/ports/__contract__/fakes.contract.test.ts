// Runs every contract suite against the in-memory fakes, so a fake can stand in for the real thing.
import { DEFAULT_NOTIFICATION_PREFS, EMPTY_MEMORY, EMPTY_UI_MEMORY, EMPTY_USER_CONTENT, defaultSettings } from '../../defaults';
import {
  FIXTURE_CONSENTS, FIXTURE_GATE, FIXTURE_PET, FIXTURE_REASON, FIXTURE_SETTINGS, FIXTURE_SUPPORTER, T0, TEST_REGISTRY, testId,
} from '../../testing/fixtures';
import { asIsoInstant } from '../../schemas/primitives';
import type { SessionInfo, Store } from '..';
import {
  createFakeAgeSignal, createFakeAppLock, createFakeAttest, createFakeChatStore, createFakeClock, createFakeCompanion, createFakeCrypto,
  createFakeDialer, createFakeEventLog, createFakeFiles, createFakeHaptics, createFakeIds, createFakeJourneyStore, createFakeKV,
  createFakeLocale, createFakeNotificationsScheduler, createFakePetRules, createFakePorts, createFakeSecureKV, createFakeStores, createFakeWidget,
  fakeResolveResource,
} from '../fakes';
import type { FakeKV, FakeStores } from '../fakes';
import {
  ageSignalContract, appLockContract, attestContract, chatStoreContract, commandsContract, companionContract, cryptoContract, dialerContract,
  eventLogContract, filesContract, hapticsContract, journeyStoreContract, kvContract, localeContract, notificationsSchedulerContract,
  petRulesContract, resolveResourceContract, safetyKitContract, secureKvContract, storeContract, widgetContract,
} from '.';

kvContract('fake', {
  create: () => createFakeKV(),
  fillStorage: (kv) => (kv as FakeKV).failWrites('quota'),
});
secureKvContract('fake', { create: () => createFakeSecureKV() });
secureKvContract('fake (web shim, not secure)', { create: () => createFakeSecureKV({ secure: false }) });
cryptoContract('fake', { create: () => createFakeCrypto(42), realHashes: true });

eventLogContract('fake', {
  create: () => {
    const log = createFakeEventLog();
    return { log, reopen: () => log.reopen() };
  },
});

journeyStoreContract('fake', {
  create: () => {
    const clock = createFakeClock();
    const store = createFakeJourneyStore({ clock, ids: createFakeIds(), timeZone: createFakeLocale() });
    return { store, advanceClock: (minutes) => clock.advanceMinutes(minutes) };
  },
});

// ---- every small store ----
const stores = (): FakeStores => createFakeStores(createFakeClock());
const later = asIsoInstant('2027-03-07T09:00:00.000Z');

storeContract('pet', {
  create: () => stores().pet,
  initial: null,
  valid: [FIXTURE_PET, { ...FIXTURE_PET, name: 'Sola', species: 'lullmere' }],
  invalid: { ...FIXTURE_PET, species: 'dragon' },
});
storeContract('content', {
  create: () => stores().content,
  initial: EMPTY_USER_CONTENT,
  valid: [
    { ...EMPTY_USER_CONTENT, reasons: [FIXTURE_REASON] },
    { ...EMPTY_USER_CONTENT, supporters: [FIXTURE_SUPPORTER] },
  ],
  invalid: { ...EMPTY_USER_CONTENT, reasons: Array.from({ length: 6 }, (_, i) => ({ ...FIXTURE_REASON, id: testId(200 + i) })) },
});
storeContract('memory', {
  create: () => stores().memory,
  initial: EMPTY_MEMORY,
  valid: [
    { facts: [{ id: testId(1), category: 'what_helps', text: 'a walk after dinner', source: 'user', createdAt: T0, expiresOn: null }], pending: [] },
    { facts: [], pending: [{ category: 'trigger', text: 'Friday evenings', replyId: 'reply-1' }] },
  ],
  invalid: { facts: [{ id: testId(1), category: 'health', text: 'x', source: 'user', createdAt: T0, expiresOn: null }], pending: [] },
});
storeContract('settings', {
  create: () => stores().settings,
  initial: defaultSettings('GB', T0),
  valid: [FIXTURE_SETTINGS, { ...FIXTURE_SETTINGS, theme: 'dark', nickname: 'Sam' }],
  invalid: { ...FIXTURE_SETTINGS, rolloverHour: 4.5 },
});
storeContract('consents', {
  create: () => stores().consents,
  initial: null,
  valid: [FIXTURE_CONSENTS, { ...FIXTURE_CONSENTS, ai: { ...FIXTURE_CONSENTS.ai, granted: true, at: later } }],
  invalid: { ...FIXTURE_CONSENTS, ageGate: { passedAt: T0, eligibleFrom: { p19: null, p21: null }, dateOfBirth: '2000-01-01' } },
});
storeContract('gate', {
  create: () => stores().gate,
  initial: null,
  valid: [FIXTURE_GATE, { ...FIXTURE_GATE, recheckPending: true, minorSignalAt: [later] }],
  invalid: { ...FIXTURE_GATE, ageGate: 'maybe' },
});
storeContract('deferredNote', {
  create: () => stores().deferredNote,
  initial: null,
  valid: [
    { wireText: 'Hello, you.', replyId: 'r1', sig: 's1', createdAt: T0, validUntil: later, logSeqAtCreation: 12 },
    { wireText: 'No hurry here.', replyId: 'r2', sig: 's2', createdAt: T0, validUntil: later, logSeqAtCreation: 14 },
  ],
  invalid: { wireText: 'Hello', replyId: 'r1', sig: null, createdAt: T0, validUntil: later, logSeqAtCreation: 1 },
});
storeContract('config', {
  create: () => stores().config,
  initial: { remoteConfig: null, registry: null, fetchedAt: null },
  valid: [
    { remoteConfig: null, registry: TEST_REGISTRY, fetchedAt: T0 },
    {
      remoteConfig: {
        aiEnabled: true, clearedJurisdictions: ['US-TX'], registryVersion: 1, minAppVersion: '1.0.0', heavyDailyGrams: null,
        outcomePingEnabled: false, anthropicRetention: { mode: 'zdr', days: null },
      },
      registry: null,
      fetchedAt: later,
    },
  ],
  invalid: { remoteConfig: { aiEnabled: 'yes' }, registry: null, fetchedAt: null },
});
storeContract('outbox', {
  create: () => stores().outbox,
  initial: { counts: [], nextSendAt: null },
  valid: [
    { counts: [{ group: 'self_harm', country: 'GB', month: '2027-03', n: 1 }], nextSendAt: later },
    { counts: [{ group: 'other', country: 'US', month: '2027-03', n: 2 }], nextSendAt: null },
  ],
  invalid: { counts: [{ group: 'self_harm', country: 'GB', month: '2027-03', n: 1, text: 'what was typed' }], nextSendAt: null },
});
storeContract('diag', {
  create: () => stores().diag,
  initial: [],
  valid: [
    [{ name: 'TypeError', frames: ['at render (Home.tsx:10)'], appVersion: '1.0.0', route: '/check-in' }],
    [{ name: 'RangeError', frames: [], appVersion: '1.0.0', route: null }],
  ],
  invalid: [{ name: 'TypeError', frames: [], appVersion: '1.0.0', route: null, message: 'state leaked here' }],
});
storeContract('ui', {
  create: () => stores().ui,
  initial: EMPTY_UI_MEMORY,
  valid: [
    { ...EMPTY_UI_MEMORY, prompts: { backup: { lastShownAt: T0, lastDismissedAt: null, shownCount: 1 } }, recentLineIds: ['cairnlet.arrival.3'] },
    { ...EMPTY_UI_MEMORY, usage: { continuousMs: 60_000, lastActiveAt: T0, lastDisclosureAt: null }, safetyCheckDueAfterImport: true },
  ],
  invalid: { ...EMPTY_UI_MEMORY, usage: { continuousMs: -1, lastActiveAt: null, lastDisclosureAt: null } },
});
const session = (hoursAway: number): SessionInfo => ({ openedAt: later, previousOpenedAt: T0, hoursAway, nappingUntilTapped: hoursAway >= 72, welcomeBackPending: false, openCrisis: null });
storeContract('session (in memory)', {
  create: () => stores().session as Store<SessionInfo>,
  initial: { openedAt: T0, previousOpenedAt: null, hoursAway: null, nappingUntilTapped: false, welcomeBackPending: false, openCrisis: null },
  valid: [session(13), session(96)],
});

chatStoreContract('fake', {
  create: () => {
    const chat = createFakeChatStore();
    return { chat, persisted: () => chat.persisted() };
  },
});

appLockContract('fake', {
  create: () => {
    const clock = createFakeClock();
    // The fake keeps its PIN in memory, so a "restart" is a new fake that starts with the PIN the suite sets.
    return {
      lock: createFakeAppLock(clock),
      advanceSeconds: (seconds) => clock.advanceMs(seconds * 1000),
      restart: () => createFakeAppLock(clock, { existingPin: '2468' }),
    };
  },
});

// ---- the remaining platform ports (12.4) ----
notificationsSchedulerContract('fake (native)', {
  supported: true,
  create: () => {
    const scheduler = createFakeNotificationsScheduler();
    scheduler.setPermission('granted');
    return scheduler;
  },
});
notificationsSchedulerContract('fake (web: unsupported)', { supported: false, create: () => createFakeNotificationsScheduler({ supported: false }) });
filesContract('fake', {
  create: () => {
    const files = createFakeFiles();
    return {
      files,
      userWillCancelSave: () => files.cancelNextSave(),
      userWillPick: (file) => files.queuePick(file),
      lastSaved: () => files.saved[files.saved.length - 1] ?? null,
    };
  },
});
dialerContract('fake', {
  create: () => {
    const dialer = createFakeDialer();
    return { dialer, links: () => dialer.links(), refuse: () => dialer.setCanOpen(false) };
  },
});
localeContract('fake (London)', { create: () => createFakeLocale(), expectedOffset: () => 0 });
localeContract('fake (Los Angeles, winter)', {
  create: () => createFakeLocale({ zone: 'America/Los_Angeles', offsetMinutes: -480, regionCode: 'US' }),
  expectedOffset: () => -480,
});
hapticsContract('fake', { create: () => createFakeHaptics() });
attestContract('fake (web: unavailable)', { available: false, create: () => createFakeAttest() });
attestContract('fake (native)', { available: true, create: () => createFakeAttest(true) });
widgetContract('fake', {
  create: () => {
    const widget = createFakeWidget();
    return { widget, shared: () => widget.current() };
  },
});
ageSignalContract('fake (web default)', { web: true, create: () => createFakeAgeSignal() });
ageSignalContract('fake (scripted to under_18)', { create: () => createFakeAgeSignal('under_18') });

// ---- the rules a fake stands in for: placeholder resolution, the safety kit, the pet rules ----
resolveResourceContract('fake', fakeResolveResource);
safetyKitContract('fake', { create: () => createFakePorts().safety });
petRulesContract('fake', { create: () => createFakePetRules() });

// ---- the companion port and the commands ----
companionContract('fake selector', { kind: 'selector', create: () => createFakeCompanion() });

commandsContract('fake', {
  create: () => {
    const ports = createFakePorts({ install: 'fresh', consents: FIXTURE_CONSENTS, gate: FIXTURE_GATE });
    return { commands: ports.commands, journey: ports.journey, stores: ports.stores, advanceClock: (minutes) => ports.clock.advanceMinutes(minutes) };
  },
});

describe('store defaults', () => {
  it('a fresh install is discreet, quiet at night and unasked about notifications', () => {
    expect(defaultSettings('US', T0).notifications).toEqual(DEFAULT_NOTIFICATION_PREFS);
    expect(DEFAULT_NOTIFICATION_PREFS).toMatchObject({ discreet: true, permission: 'unasked', maxPerDay: 1, quiet: { from: '22:00', to: '08:00' } });
  });
});
