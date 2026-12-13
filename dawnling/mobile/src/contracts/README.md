# contracts

Shared types, ports, constants and test tools that every other module is built against. Frozen after
review: a change here is a change for about twenty modules, so ask the contracts owner instead of editing.

The wire protocol lives in `shared/protocol/` (project root) and is copied into `generated/` by
`node shared/sync.mjs`. Never edit `generated/`.

## Dependency direction

```
contracts -> domain (pure) -> platform / state / services -> ui / pet -> features -> shell
```

- A module imports only from layers to its left, and from `@/content`.
- `src/domain/**` and the pure parts of contracts import no `react`, `react-native` or `expo` package.
  In contracts, only `ports/react/**`, the two render helpers under `testing/` and `*.ui.test.tsx` files do
  (`purity.test.ts` checks this). `@/contracts` itself loads in the pure Jest project (`barrel.test.ts`).
- Features never import another feature MODULE or any implementation. They reach implementations through
  `usePorts()` and other screens through `ROUTES`. The directories of one module (14.2: `home`, `checkin`,
  `ceremony`, `haven`; `sos`, `help`, `kit`; `journey`, `reflection`, `shelf`, `returning`; `talk`, `memory`)
  may import each other; lint rule `dawnling/layer-imports` knows the groups.
- `shell/compose.ts` is the only place implementations are bound.

## What is where

| Import | Contents |
|---|---|
| `@/contracts` | Everything pure in one import: types, constants, routes, test ids, port interfaces, UI bus, env |
| `@/contracts/types` | Spec 7.1 types exactly as written, 7.2 persisted shapes, 9.10 `CompanionPort`, wire types |
| `@/contracts/schemas` | zod schemas for everything persisted or imported; brand constructors; day arithmetic |
| `@/contracts/constants` | Every number, key and name the spec fixes, with its section; lint file sets; rig constants |
| `@/contracts/routes` | `ROUTES`, builders, `ROUTE_TABLE`, `YOU_ROWS`, topic lists, gate reachability and redirects |
| `@/contracts/testIds` | `TEST_IDS` (`help-button` is fixed by the spec), `focusedSelector` for e2e |
| `@/contracts/theme/tokens` | Spec 12.8 tokens, `HEADER_HEIGHT` |
| `@/contracts/safetyCards` | Template ids and variant resolution, card actions per template and per gate, result cards, placeholders, body-check signs |
| `@/contracts/copy` | `UiKitCopy`, the typed shared copy files, and `COPY_FILES`: where every other string lives |
| `@/contracts/env` | `companionApiUrl()`, `IS_E2E`, the E2E override keys |
| `@/contracts/uiBus` | Overlay, toast and announcement events |
| `@/contracts/ports` | Port and service interfaces, cross-module function types, the `Ports` aggregate |
| `@/contracts/ports/react` | `PortsProvider`, `usePorts()`, hooks (`useRootGate`, `useSafetyKit`, `useDeriveInput`, `useNow`, ...), `PetSlot` / `HavenSlot` / `PodSlot` |
| `@/contracts/ports/fakes` | `createFakePorts()` and one fake per port |
| `@/contracts/ports/__contract__` | Contract suites a fake and its real implementation must both pass: one per port of spec 12.4, plus the log, the stores, the chat store and the commands |
| `@/contracts/testing/*` | `renderWithPorts`, `renderRouteWithPorts` (a real router), `fixtures`, `arbitraries` (fast-check) |
| `@/contracts/generated/protocol/*` | The wire schemas (copies of `shared/protocol/`) |

## Who implements and who consumes

| Module (wave) | Implements | Consumes from contracts |
|---|---|---|
| domain-journey (1) | `journeyRules: JourneyRules`: `journeyDay`, `timeBucket`, `derive`, `dueEvents`, `directBondGrant`, `logRisk`, `weekSummary`, `planNotifications`, `checkInQuestion` (R-T3), `onPlan` (R-GOAL-3), `checkGoal` (R-CB-1..3), `filterOffers` (R-OFFER-1), `escalation` (R-ESC-1..3), `keepsakes` (R-KEEP-5), `breakSummary` (R-BRK-1), `wayBack` (5.5), `lapseContext` (5.3), `confirmableRange` (R-STR-9), `suspectEvents` (R-T4/5) | types, constants, schemas, arbitraries |
| domain-safety (1) | `safetyRules: SafetyRules` (`triage`, `effectiveTriageConfig`, `belowPurchaseAge`, `evaluateAgeGate`, `ageSignalRequired`, `screenText`, `isSensitiveForMemory`, `filterOutput`, `verifyRegistry`, `resolveResource`, `renderLine`, `bodyCheckDue`, `composeResultCards`, `lintSafetyText`); one template file per id in `SAFETY_TEMPLATE_IDS`; `body-check.json` as `BodyCheckContent`; the three files of `content/safety/copy/` (`COPY_FILES`) | types, `safetyCards`, `copy`, protocol safety vocabulary |
| domain-pet (1) | `petRules: PetRules` (`selectMood`, `isPoseStatic`, `buildView`, `buildHavenView`, `selectVignette`) | types, constants, `HavenView`, `Vignette` |
| companion-content (1) | `companionRules: CompanionRules` (`createScriptedCompanion`, `crisisLineFor`, `deriveGuardrails`, `buildStateNote`, `selectCheckInReaction`, `validateDeferredNote`, `lintLanguage`); every file of `content/copy/` in `COPY_FILES` (`ui.json` as `UiKitCopy`, `disclosures.json` as `DisclosuresCopy`, one per feature directory); notification deck as `NotificationLine[]`; decks as `DeckLine[]` | types, `CompanionPort`, `copy`, protocol `StateNote` |
| ui-kit (1) | `ScreenFrame`, `HelpButton`, `HelpSheet`, `SafetyCard`, `SafetyTemplateView`, overlay host (listens on `ports.ui`) | `usePorts()` (`safety`, `copy`, `stores`, `dialer`, `commands`), `useSafetyKit()`, `useRootGate()`, `TEST_IDS`, tokens, `SAFETY_CARD_ACTIONS`, `isCardActionAvailable`, `HELP_ROW_GATES` |
| server-core, server-claude (1, 2) | The routes of `API_PATHS` | `server/src/generated/protocol/*` |
| native-track (1) | `nativePorts: NativePorts` (`attest`, `widget`, `ageSignal`) | platform port interfaces, their contract suites |
| platform-state (2) | `createPlatformPorts` (`KV`, `SecureKV`, `Crypto`, `Files`, `NotificationsScheduler`, `Haptics`, `AppLock`, `Locale`, `Dialer`); `createStatePorts` (`JourneyStore`, `JourneyCommands`, `GateCommands`, `Stores`, `ChatStore`, `DataService`; internally `EventLog`) | rules of domain-journey and domain-safety, schemas, `KV_KEYS`, contract suites |
| services (2) | `createServicePorts` (`companion` selector, `ai`, `reports`, `remote`, `notifications`, `diagnostics`, `usage`, `safety` kit); the cross-module content lint tests (below) | state and platform ports, rules, protocol schemas, `companionApiUrl()` |
| pet-renderer (2) | `petSlots: UiSlots` (`PetRenderer`, `HavenScene`, `Pod`) | `PetView`, `HavenView`, `Vignette`, props types, `PET_LAYERS` |
| features (2) | Screens; route files named in `ROUTE_TABLE` | `usePorts()`, hooks, slots, `ROUTES`, `TEST_IDS`, fakes, `renderWithPorts`, `renderRouteWithPorts`, their file in `COPY_FILES` |
| shell (3) | Composition root, root gates, layouts, `app/index.tsx` (the gate redirector) | every factory above, `useRootGate`, `isRouteAllowedAtGate`, `gateRedirect` |

Fixed export locations (so a later wave knows where to look without reading the code):

```
@/domain/journey     journeyRules        @/platform           createPlatformPorts
@/domain/safety      safetyRules         @/platform-native/register   nativePorts
@/domain/pet         petRules            @/state              createStatePorts
@/domain/companion   companionRules      @/services           createServicePorts
@/pet                petSlots            @/content/copy/ui.json       UiKitCopy
```

Composition, in order:

```ts
const clock = systemClock;
const platform = createPlatformPorts({ clock, native: nativePorts });
const core = { clock, ids: idGeneratorFrom(platform.crypto.randomUuid), ui: createUiBus() };
let remoteErase: StateDeps['remoteErase'] = async () => false;        // late-bound: state is built before services
const state = createStatePorts({ ...core, ...platform, remoteErase: (ids) => remoteErase(ids) });
const services = createServicePorts({ ...core, ...platform, ...state });
remoteErase = services.remote.deleteDevice;
const ports: Ports = { ...core, ...platform, ...state, ...services, pet: petRules, journeyRules, copy: uiCopy };
// <PortsProvider ports={ports} slots={petSlots}>; before the first screen:
// await Promise.all([ports.data.hydrate(), ports.appLock.load()]); then ports.commands.noteAppOpened(), ports.remote.refresh()
```

Inside `createServicePorts` the scripted engine is built with
`companionRules.createScriptedCompanion({ plainLines, clock, timeZone: locale, today: () => todayReport(journey.getEvents(), journey.getState().today) })`.

## Same-wave seams

Modules of one wave cannot import each other. Each need is met by data or by a function type in
`ports/rules.ts`:

| Need | Solved by |
|---|---|
| `derive` needs the purchase-age rule (domain-safety) | `DeriveInput.belowPurchaseAge` (data) |
| `derive` needs triage thresholds | `DeriveInput.triageConfig` (data) |
| Every journey rule needs the same input | `JourneyStore.getDeriveInput()` / `useDeriveInput()` (nobody rebuilds a `DeriveInput`) |
| `triage` needs "does the log-derived condition still hold?" (domain-journey) | `TriageInput.latched` (data, from `logRisk`) |
| Notification planner needs the deck (companion-content) | `PlanNotificationsInput.deck` (data) |
| Check-in reaction needs the pose (domain-pet) | `CheckInReaction.pose`; the caller runs `selectMood` |
| Check-in reaction and scripted engine need the time of day and today's mood | `CheckInReactionInput.now / tzOffsetMin / today`; `ScriptedCompanionDeps.clock / timeZone / today` |
| Check-in reaction needs "on plan?" (domain-journey) | `CheckInReactionInput.onPlan` (data, from `journeyRules.onPlan`) |
| Haven needs beat-2 lanterns (domain-journey), the "new" dot and the vignette | `BuildHavenViewInput.wayBackLanterns / newDot / vignette` (data) |
| Deferred-note check needs the output filter (domain-safety) | `ValidateDeferredNoteInput.passesFilter` (function) |
| Scripted companion needs plain-voice lines (domain-safety) | `ScriptedCompanionDeps.plainLines` (data) |
| ui-kit needs templates, result cards, placeholder resolution, copy | `ports.safety` (`SafetyKit`), `ports.copy` |
| Features need the renderer (pet-renderer) | `PetSlot`, `HavenSlot`, `PodSlot` |
| Features need mood, vignette and view building | `ports.pet` |
| Features without a domain-journey dependency need `filterOffers` / `keepsakes` | `ports.journeyRules` |
| State needs `DELETE /v1/device` (services) | `StateDeps.remoteErase` (late-bound) |
| Home card and welcome-back must send the range the state module accepts | `journeyRules.confirmableRange`; validity rule on `ConfirmStretchResult` |

**The two content lints (11.5).** domain-safety and companion-content are both wave 1 and each owns one
engine and one file set (`CONTENT_LINT_FILE_SETS`). In wave 1 each lints only its own files with its own
engine: companion-content runs `lintLanguage` over the general set it authors; domain-safety runs
`lintSafetyText` over the templates, plain-voice lines, `body-check.json` and `content/safety/copy/`. The
checks that need both modules belong to **services** (wave 2, may import both), in
`mobile/src/services/__tests__/content.lint.test.ts`: (1) the output filter (`safetyRules.filterOutput`,
every class) over every text of the general set; (2) `lintSafetyText` over `content/skills/**` and
`content/copy/disclosures.json`; (3) the partition test: every JSON file under `content/` (and each
feature's `copy.extra.json`) matches exactly one of the three sets `general`, `safety`, `data`.

## Commands: one per user action

Features never build a `grant`, `keepsake_*`, `high_water` or `risk_flag_set` event and never decide a
day's status. They call `usePorts().commands` (`JourneyCommands`) or `usePorts().ageGate`
(`GateCommands`). **The state module implements both**: it builds the action's events, appends them as
one batch, then appends what `journeyRules.dueEvents` owes until it returns nothing.

| Area | Commands |
|---|---|
| Onboarding | `completeSafetyCheck`, `recordStoppingChoice`, `setGoal`, `startJourney` (re-callable: the latest start is in force), `hatch` |
| Daily loop | `checkIn`, `reportDay`, `confirmStretch`, `recordLapseFlow`, `recordRecoveryAction`, `completeSosSession`, `answerPlanFollowUp`, `completeReflection`, `recordPetting` |
| Safety pathway | `recordClinicianContact`, `recordStoppingNowSeen`, `recordBodyCheck` |
| Crisis | `recordCrisisCard`, `requestCrisisFollowUp`, `answerCrisisFollowUp`, `clearFlag` |
| Pause | `pause`, `resume` |
| Keepsakes | `logUserWin`, `setKeepsakeHidden`, `markCeremonySeen` |
| Companion | `changeCompanion` |
| Housekeeping | `recordBackupExported` (called by `DataService`), `confirmClock`, `noteAppOpened` (called by the shell) |
| Age gate | `submitAgeGate`, `submitAgeRecheck`, `refreshPlatformSignal`, `changeRegion` |

Things that are not commands because they produce no event: editing reasons, plans, supporters, the
safety plan, memory, settings, keepsake texts (update the store; then call `recordRecoveryAction` where
4.3 lists the action). Export, restore and erase are `ports.data`. AI consent is `ports.ai`.

Rules that two modules must apply identically (each is stated once, in `ports/journey.ts`):

- **`provisional` (R-DAY-7):** `status === 'af' && forDay >= journeyDay(at, tzOffsetMin, rolloverHour)`: the
  reported day had not ended on the local clock when the event was written. Compared with the event's own
  `day`, not with a held `today`. A `drank` report is never provisional.
- **`confirmStretch` (R-STR-9):** valid when `fromDay <= throughDay`, `fromDay` is in the current chapter and
  `throughDay < today`. Callers pass `CheckInQuestion.confirmDay` or `journeyRules.confirmableRange(...)`.
- **Who records the Tonight card:** whoever navigates to `ROUTES.tonight` records first
  (`recordCrisisCard({ category: 'drinking_now', layer })`, plus the day report where the day is known).
  `/tonight` and `/help/drinking-now` never record; Talk's chip tap does not record again.
- **A requested crisis follow-up** is a `scheduled` event written in a batch of its own; the automatic one
  shares its batch with the `crisis_card_shown` (`crisisFollowUpKind`).
- **Flags:** each `*Until` in `SafetyFlags` is non-null only while the flag is active at the `now` of the
  derive; expired or cleared is null. Consumers test `!== null` and never compare with a clock.

## Flows that cross features

- **Safety-check retake** and **the three choices after onboarding** are feature-onboarding screens opened
  by other features with `ROUTES.onboarding.pattern({ mode: 'retake', returnTo })` and
  `ROUTES.onboarding.stoppingChoice({ goal, lengthDays, reason, returnTo })`. What each screen does at the end
  is written on `RetakeOptions` and `StoppingChoiceOptions` in `routes.ts`.
- **Talk**: `append(userTurn held)` -> `companion.reply` -> `markLocalOnly` when `isDeviceAnswered` ->
  `append(companionTurn)` -> `setKept` (order on `ChatStore`). `reply.via` says which chip or tag to show.
- **Root gates**: the shell's root layout redirects with `useRootGate()`, `isRouteAllowedAtGate(gate,
  pathname)` and `gateRedirect(gate, stage)`; `app/index.tsx` only redirects, to `ROUTES.tabs.home`
  (`'/(tabs)'`) or an onboarding route, never to `'/'`. ui-kit hides card actions and Help rows the gate does
  not allow (`isCardActionAvailable`, `HELP_ROW_GATES`). `testing/renderRouteWithPorts.ui.test.tsx` holds a
  working guard.

## Rules

- No cross-module feature imports. Navigate with `router.push(ROUTES.x)`; Home is `ROUTES.tabs.home`.
- User-facing strings come from `mobile/src/content/` (ui-kit: from `ports.copy`); `COPY_FILES` says which
  file. A string the file lacks goes in the feature's own `copy.extra.json`, never inline. `[DRAFT-CLIN]` copy
  is used exactly as the spec gives it.
- Every screen renders `ScreenFrame`, whose header holds the `help-button`.
- Run `ports.safety.screen(text)` on every free-text input before saving or sending (10.1); the six
  safety-plan fields are exempt.
- The React Compiler is on: a port is a stable object, so a call such as `ports.clock.now()`,
  `ports.stores.pet.get()` or `ports.safety.resolve(...)` made DURING RENDER is memoised and goes stale. In
  render use the hooks (`useNow`, `useStore`, `useJourney`, `useSafetyKit`, ...); call ports in handlers and effects.
- Store and replay `wireText` only. Display text comes from `renderLine` and is never stored.
- The date of birth is an argument of `GateCommands` and nothing else: never store or log it.
- Stores are immutable values: pass a new object to `set` / `update`.
- No `any`, no `ts-ignore`. Brand a string with `asId`, `asLocalDay`, `asIsoInstant`.

## Testing against contracts

```ts
const { ports } = await renderWithPorts(<CheckInScreen />, { journey: RED_TIER_QUIET_WINDOW });
ports.clock.advanceDays(1);                       // time moves only when the test moves it
ports.journey.refresh();                          // lets a `*Until` flag the test set run out
ports.safety.hitOn('want to die', 'self_harm');   // script the lexicon
ports.companion.enqueue(aiOutput('Hello.'), failClosedOutput(), unreachableOutput());
expect(ports.commands.callsOf('checkIn')).toHaveLength(1);

const app = await renderRouteWithPorts({ 'check-in': CheckInScreen, 'sos/index': SosStub }, { initialUrl: ROUTES.checkIn });
expect(app.getPathname()).toBe('/sos');           // a real expo-router root: router.push, params, Redirect
```

- The default fake install is onboarded by every measure: its log holds `ONBOARDED_EVENTS`, so
  `useRootGate()` says `app`. Pass `events: []` for an empty log, `install: 'fresh'` for a first launch. Read
  what a test added from `ports.journey.drafts`, a command's result or `commands.callsOf`.
- The fake journey store does not derive: set the state you need (`setState`, `patchState`,
  `patchFlags`), or plug the real rules in:
  `createFakeJourneyStore({ derive: journeyRules.derive, dueEvents: journeyRules.dueEvents, ... })`.
- The fake commands record calls and append only the action's own events.
- A real implementation runs the matching suite from `ports/__contract__` in its own test file.
- Platform tests import a web adapter by file name (`import { createKv } from './kv.web'`): the `ui` Jest
  project resolves native files, so a bare `./kv` never loads `kv.web.ts`.
- Property tests take logs from `arbGeneratedLog()` and fold follow-up events with `appendDrafts`.
- A component test under `src/contracts`, `src/domain` or `src/content` must be named `*.ui.test.tsx`.
- `renderRouteWithPorts` switches Jest to fake timers (expo-router's `renderRouter` does).

## Verified in this container

Wave-0 spikes, run on the web export in headless Chromium and under Jest (`node spikes/run-spikes.mjs <outDir>`
from `mobile/` re-runs them). Nothing below was run on Hermes or a device.

**expo-router 58.1.0**

- `import { Stack, Redirect, Slot, router, usePathname, useLocalSearchParams, type Href } from 'expo-router'`
  (`Stack` is the native stack). JS tabs: `import { Tabs, type BottomTabBarProps } from 'expo-router/js-tabs'`
  (`Tabs` from the `expo-router` root is deprecated; native tabs are not used).
- `<Tabs tabBar={(props) => <Bar {...props} />} screenOptions={{ headerShown: false }}>` and one
  `<Tabs.Screen name="index" />` per tab: a `(tabs)/_layout` that declares no screens draws nothing.
- `BottomTabBarProps` is `{ state, descriptors, emitter, navigateToTab, insets }`, with no `navigation` prop. A
  tab press: `const e = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true }); if
  (!focused && !e.defaultPrevented) navigateToTab(route.key)`. The centre button calls `router.push(ROUTES.sos)`.
- Flows are root-stack screens with `options={{ animation: 'slide_from_bottom' }}`; no slide on web.
- `'/'` is ambiguous between `app/index.tsx` and `(tabs)/index.tsx`: a deep link and `router.replace('/')`
  from a flow screen open the root index; `'/(tabs)'` always opens Home; `'/(tabs)/index'` is unmatched.
- No `.expo/types` is generated by `expo export` here, so route strings are not type-checked by `tsc`:
  `router.push(ROUTES.x)` compiles, and so would a typo. Use `ROUTES` only.
- In-tree overlay: the root layout is `<View style={{ flex: 1 }}><Stack .../>{sheet ? <View style={{
  position: 'absolute', left: 0, right: 0, bottom: 0, top: insets.top + HEADER_HEIGHT }}>scrim + sheet</View> :
  null}</View>`; the header Help button stays clickable under an open sheet. `useSafeAreaInsets()` works
  without adding a provider. Focus trapping inside a sheet was not part of the spike.
- A visited, unfocused tab stays mounted on web (inert): e2e locators for tab screens use
  `focusedSelector(testId)`. Each route is its own lazily loaded chunk: wait for content, not for the URL.

**Pet rig (Reanimated 4.7.1, react-native-worklets 0.13.0, react-native-svg 15.16.0)**

- Five wrappers in `PET_LAYERS` order, each `<Animated.View style={[{ position: 'absolute', left: 0, top: 0,
  width, height, transformOrigin: '50% 85%' }, animatedStyle]}><Svg width={width} height={height} viewBox="0 0
  200 200">static shapes</Svg></Animated.View>`. Animate only `transform` and `opacity` through
  `useAnimatedStyle`; read and write shared values with `.get()` / `.set()` (the React Compiler is on).
- `const reduced = useReducedMotion(); const frozen = IS_E2E || reduced || view.reducedMotion;` When frozen,
  start no animation and set the rest values yourself. `useReducedMotion()` is read once at load on web, and
  the default `ReduceMotion.System` jumps an animation to its END value, which is not the static pose.
- Pose change: fade the face wrapper out 100 ms, swap the static SVG in React state, fade in 100 ms, with
  `{ duration: 100, reduceMotion: ReduceMotion.Never }`; when frozen swap at once. (A true two-variant
  cross-fade needs two face wrappers.) Stage scale: `<G transform="translate(100 170) scale(s) translate(-100 -170)">`.
- Babel needs nothing extra. Static poses are byte-identical between runs in an E2E build.

**Crypto**

- `import { ed25519 } from '@noble/curves/ed25519.js'`; `import { scrypt, scryptAsync } from
  '@noble/hashes/scrypt.js'`; `import { sha256 } from '@noble/hashes/sha2.js'`; `import { bytesToHex,
  utf8ToBytes } from '@noble/hashes/utils.js'` (the `.js` suffix is required). Both bundle under Metro for web
  and compile to Hermes bytecode; `tweetnacl` is not needed. `ed25519.verify(sig, msg, publicKey)`.
- AES-256-GCM on web and native through one API: `import { AESEncryptionKey, AESSealedData, aesEncryptAsync,
  aesDecryptAsync, getRandomBytes } from 'expo-crypto'`. `await sealed.combined()` is iv(12) | ciphertext |
  tag(16) and interoperates with `node:crypto`. Pass `Uint8Array` only: a string argument is read as base64.
  A failed open rejects with an error named `OperationError`.
- Under jest-expo the native AES module is an empty auto-mock. A test of the real `Crypto` port maps it to
  the web module by relative path: `jest.mock('<rel>/node_modules/expo-crypto/build/aes/ExpoCryptoAES', () =>
  jest.requireActual('<rel>/node_modules/expo-crypto/build/aes/ExpoCryptoAES.web'))`.
- scrypt N = 32768 took 105-130 ms in Chromium (up to 830 ms at 6x CPU throttle). SubtleCrypto needs a secure
  context; `http://127.0.0.1` qualifies.

**Storage (AsyncStorage 2.2.0 on web = localStorage)**

- Append: build the next chunk, `await AsyncStorage.setItem(key, json)`, only then update memory, then write
  the manifest. A manifest that is missing or behind is rebuilt from `getAllKeys()` (filtered by prefix) and
  `multiGet`. Events came back in order with gap-free `seq` after a reload.
- A full store rejects with `name === 'QuotaExceededError'` (code 22) and leaves the old value: the `KV`
  adapter maps it to `KvError('quota')`. The whole origin shares `WEB_STORAGE_BUDGET_CODE_UNITS` (5,242,880
  UTF-16 units, keys and values); an 800 KB chunk fits about six times.
- Erase removes keys by prefix. `AsyncStorage.clear()` wipes the whole origin and `multiSet` is not atomic:
  neither is used. For an e2e "storage full", replace `Storage.prototype.setItem` with a function that throws
  `new DOMException('...', 'QuotaExceededError')`.

**Jest**

- The `domain` project transforms `expo/virtual/env` (babel-preset-expo rewrites `process.env.EXPO_PUBLIC_*`
  into an import of it), so `@/contracts` loads there.
- React Native Testing Library 14 is async (`await render(...)`); the Reanimated resolver and `setUpTests()`
  are in the `ui` project's config.

## Decisions taken where the spec is silent

1. **Sub-regions are full ISO 3166-2 codes** (`US-TX`) everywhere: settings, wire, registry, cleared list.
2. **`Event.day` is R-T1 of the event's own `at`.** `JourneyState.today` may be held ahead of it (R-T4).
   `provisional` is decided against that `day` (rule above).
3. **Before the first `goal_set`** the goal is `GOAL_BEFORE_FIRST_CHOICE` (tracking).
4. **No onboarding flag is stored.** `onboardingStage()` derives the resume point from what exists;
   "age gate passed" means `stores.consents` is not null. `ONBOARDING_RESUME` maps a stage to its route.
5. **After an erase** the kept `dl/gate` keeps its `ageGate` value; the gate is asked again because
   Consents is gone.
6. **`dl/store/ui`** (`UiMemory`) is an extra sealed key for "shown / dismissed" times, continuous-use
   time (R-USE-1), recently used scripted line ids and "safety check due after import". It is not exported.
7. **Template variants are separate ids**: `safety.tonight.withdrawal_risk`, `safety.stopping_now.*`. The
   spec's bare `safety.stopping_now` is resolved by `helpTopicTemplateId` / `templateIdForCard`: the
   `clinician_plan` wording once clinician contact is 'done', else `logged_no_alcohol`.
8. **Ceremony ids** have two more forms: `break:{startDay}` (R-BRK-1) and `way_back:{day}` (5.5 beat 2).
9. **Bond grant keys** follow the Roots pattern: `{day}:{reason}`, `{day}:{reason}:{n}`, `{weekOf}:{reason}`,
   or the bare reason for once-only grants.
10. **Keepsake `ref` and `title`** are in `keepsakeRef` and `KEEPSAKE_TITLES`; a user win has an empty title.
    A year ring's name is `keepsakeTexts[yearRingId(n)].userWords`.
11. **Crisis count groups**: self-harm, medical emergency (withdrawal, poisoning, third party), violence,
    other (drinking now, drink-driving, minor signal).
12. **`installId`** is base64url of 32 bytes (43 characters). `sha256(line)` in a turn signature is
    lower-case hex. `attestation` is an opaque string or null.
13. **Crisis metrics body** is `{ v, counts }` with every group present; **report body** is a union of
    `ai_line`, `adverse_event`, `diagnostics`. An `ai_line` report of a SAVED postcard carries `sig: null`
    (the device keeps no signature in `Reflection.summary`) and is stored unverified.
14. **Defaults** not fixed by the spec: reflection day Sunday, tricky-time notes off, PIN of 4 to 8
    digits, backup passphrase of 8 or more characters, names of at most 24 characters.
15. **The companion port adds `via`** to the spec's `CompanionOutput` (`SelectorOutput`), so Talk can tell a
    fail-closed reply (Help chip) from an unreachable server ("offline voice" tag).
16. **`/dev/*` routes** exist only when `__DEV__` or `IS_E2E`; `dev/spike.tsx` renders no `ScreenFrame` and is
    listed in `DEV_ROUTE_FILES`.
17. **E2E builds** honour two localStorage overrides (`E2E_OVERRIDE_KEYS`) and treat `E2E_AGE_SIGNAL_REGION`
    as age-signal-required, so the AgeSignal and mock-AI specs need no special export.
18. **ui-kit copy is `content/copy/ui.json`**; `content/copy/kit.json` belongs to the Kit screens.
