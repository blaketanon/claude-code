# contracts

Shared types, ports, constants and test tools that every other module is built against. Frozen after
review: a change here is a change for about twenty modules, so ask the contracts owner instead of editing.

Revised once after wave 1 (eight modules built against the first freeze), and closed out by an integration
pass that ran the modules together (`__integration__/`, below). What those modules export and the facts they
established are in "Wave 1 as built" at the end; the rest of this file describes the contracts as they stand now.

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
  Nothing under contracts/ imports a module built on it, except the test files of `__integration__/`.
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
| `@/contracts/copy` | `UiKitCopy`, the typed shared copy files (`DisclosuresCopy`, `SafetyCheckCopy`, `StoppingChoiceCopy`, `PathwayCopy`, `UnitsCopy`), `COPY_FILES` (where every other string lives), the two slot vocabularies (`WIRE_SLOTS`, `COPY_SLOTS`) and `fillSlots` / `countForm` / `slotsOf` |
| `@/contracts/env` | `companionApiUrl()`, `IS_E2E`, the E2E override keys |
| `@/contracts/uiBus` | Overlay, toast and announcement events |
| `@/contracts/ports` | Port and service interfaces, cross-module function types, the `Ports` aggregate |
| `@/contracts/ports/react` | `PortsProvider`, `usePorts()`, hooks (`useRootGate`, `useSafetyKit`, `useDeriveInput`, `useNow`, ...), `PetSlot` / `HavenSlot` / `PodSlot` |
| `@/contracts/ports/fakes` | `createFakePorts()` and one fake per port |
| `@/contracts/ports/__contract__` | Contract suites a fake and its real implementation must both pass: one per port of spec 12.4, plus the log, the stores, the chat store, the commands, placeholder resolution (`resolveResourceContract`), the safety kit (`safetyKitContract`) and the pet rules (`petRulesContract`) |
| `@/contracts/testing/*` | `renderWithPorts`, `renderRouteWithPorts` (a real router), `fixtures`, `arbitraries` (fast-check) |
| `contracts/__integration__/*.test.ts` | Not an import: the cross-module tests of wave 1 (the four rule objects over a first week; every name the contracts give against the content; the cross-module content lint). The only files under contracts/ that import a module |
| `@/contracts/generated/protocol/*` | The wire schemas (copies of `shared/protocol/`) |

## Who implements and who consumes

| Module (wave) | Implements | Consumes from contracts |
|---|---|---|
| domain-journey (1) | `journeyRules: JourneyRules`: `journeyDay`, `timeBucket`, `derive`, `dueEvents`, `directBondGrant`, `logRisk`, `weekSummary`, `planNotifications`, `checkInQuestion` (R-T3), `onPlan` (R-GOAL-3), `checkGoal` (R-CB-1..3), `filterOffers` (R-OFFER-1), `escalation` (R-ESC-1..3, with the country), `keepsakes` (R-KEEP-5), `breakSummary` (R-BRK-1), `wayBack` (5.5), `lapseContext` (5.3), `confirmableRange` (R-STR-9), `suspectEvents` (R-T4/5), `logDerivedCounters` (R-STR-10) | types, constants, schemas, arbitraries |
| domain-safety (1) | `safetyRules: SafetyRules` (`triage`, `effectiveTriageConfig`, `belowPurchaseAge`, `evaluateAgeGate`, `ageSignalRequired`, `ageSignalUnknownRule`, `minorSignalCount`, `onMinorSignal`, `screenText`, `isSensitiveForMemory`, `filterOutput`, `filterAllowedClasses`, `verifyRegistry`, `resolveResource`, `renderLine`, `bodyCheckDue`, `bodyCheckBeforeCeremony`, `composeResultCards`, `lintSafetyText`); one template file per id in `SAFETY_TEMPLATE_IDS`; `body-check.json` as `BodyCheckContent`; the five files of `content/safety/copy/` and `units.json` as `UnitsCopy` (`COPY_FILES`); `lint-allow.json` including its `filterAllow` list | types, `safetyCards`, `copy`, protocol safety vocabulary and registry rules |
| domain-pet (1) | `petRules: PetRules` (`selectMood`, `isPoseStatic` per mood, `buildView`, `buildHavenView`, `selectVignette`); vignette captions and label words in `domain/pet/content/` (general lint set) | types, constants, `HavenView`, `Vignette` |
| companion-content (1), built as two packages: **companion-engine** (`domain/companion`, `content/lines`) and **content-pack** (the rest of `content/`) | `companionRules: CompanionRules` (`createScriptedCompanion`, `crisisLineFor`, `deriveGuardrails`, `buildStateNote`, `selectCheckInReaction`, `validateDeferredNote`, `lintLanguage`); every file of `content/copy/` in `COPY_FILES` (`ui.json` as `UiKitCopy`, `disclosures.json` as `DisclosuresCopy`, one per feature directory, `shell.json`); notification deck as `NotificationLine[]`; decks as `DeckLine[]` | types, `CompanionPort`, `copy`, protocol `StateNote` |
| ui-kit (1) | `ThemeProvider`, `ScreenFrame`, `HelpButton`, `HelpSheet`, `SafetyCard`, `SafetyTemplateView`, `BodyCheckForm`, `AiTag`, `OverlayHost` (listens on `ports.ui`), the primitives | `usePorts()` (`safety`, `copy`, `stores`, `dialer`, `commands`), `useSafetyKit()`, `useRootGate()`, `TEST_IDS`, tokens, `SAFETY_CARD_ACTIONS`, `isCardActionAvailable`, `HELP_ROW_GATES`, `bodyCheckOutcome` |
| server-core, server-claude (1, 2) | The routes of `API_PATHS` | `server/src/generated/protocol/*` |
| native-track (1) | `nativePorts: NativePorts` (`attest`, `widget`, `ageSignal`) | platform port interfaces, their contract suites |
| platform-state (2) | `createPlatformPorts` (`KV`, `SecureKV`, `Crypto`, `Files`, `NotificationsScheduler`, `Haptics`, `AppLock`, `Locale`, `Dialer`; the three native ports are handed through unwrapped); `createStatePorts` (`JourneyStore`, `JourneyCommands`, `GateCommands`, `Stores`, `ChatStore`, `DataService`; internally `EventLog`) | rules of domain-journey and domain-safety, schemas, `KV_KEYS`, contract suites |
| services (2) | `createServicePorts` (`companion` selector, `ai`, `reports`, `remote`, `notifications`, `diagnostics`, `usage`, `safety` kit). The cross-module content lint is already written (`contracts/__integration__/content.lint.test.ts`, below): services adds nothing to it | state and platform ports, rules, protocol schemas, `companionApiUrl()` |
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
// <PortsProvider ports={ports} slots={petSlots}><ThemeProvider><View style={{ flex: 1 }}><Stack .../><OverlayHost /></View></ThemeProvider></PortsProvider>
// (ThemeProvider inside PortsProvider; one OverlayHost after the navigator). Before the first screen:
// await Promise.all([ports.data.hydrate(), ports.appLock.load()]); then ports.commands.noteAppOpened(), ports.remote.refresh()
```

Inside `createServicePorts` the scripted engine is built ONCE with
`companionRules.createScriptedCompanion({ plainLines, clock, timeZone: locale, today: () => todayReport(journey.getEvents(), journey.getState().today) })`
and kept for the life of the process (it remembers its place among the any-card crisis lines while the
category of an open crisis is not known). The selector hands it the 'crisis' scope of `recentLineIds` for
`talk` / `chat` while a crisis is active (below).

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
| Check-in reaction needs the pose (domain-pet) | `CheckInReaction.pose`; the caller runs `selectMood`, then `isPoseStatic({ mood, ... })` for that mood |
| A line needs its `{n}` and `{reason}` values (companion engine and every screen that renders one) | `lineNumberFor`, `reasonForLine`, `lineSlotsFor` (pure, in `selectors.ts`) |
| Scripted Talk needs the category that opened a crisis, which the log never names | `SessionInfo.openCrisis` (memory only), written by `recordCrisisCard`; `crisisScopeLineIds` |
| The SOS screen must tell the engine "still as strong" without importing it | `CRAVING_STILL_STRONG` (constant) |
| ui-kit and domain-safety both need the body-check outcome | `bodyCheckOutcome`, `bodyCheckEventFlags` (pure, in `safetyCards.ts`) |
| Triage and `checkGoal` both need "is this a heavy budget?" | `isHeavyBudget` (pure, in `selectors.ts`) |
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
engine and one file set (`CONTENT_LINT_FILE_SETS`). Each lints its own files with its own engine in its own
tests. The checks that need more than one module were written when wave 1 closed, with the real engines and
the real content, in `mobile/src/contracts/__integration__/content.lint.test.ts` (the one directory under
contracts/ that may import the modules):

1. **Partition.** Every JSON file under `content/`, under `domain/pet/content/` and each feature's
   `copy.extra.json` matches exactly one of the three sets `general`, `safety`, `data` (`safety` wins for
   `content/copy/disclosures.json`, the one file two globs match). The pet module's vignette captions and
   label words are in the general set; the test reads them through `PET_CONTENT_TEXTS` from `@/domain/pet`
   (`{ id, kind, text }` for every caption and label string; `label:petLabel` is a template with slots).
2. **`lintLanguage` over the general set**, with the kind of each text (`CONTENT_FILTER_RUNS`): `pet_line` for
   decks, `notification`, `caption`, `copy`. One question per PET LINE; the exclamation rule for a notification
   always and for every other kind by subject (`LintTextKind`).
3. **The output filter over the general set, every class, none ignored** (`CONTENT_FILTER_RUNS`), with
   moment `chat`: a deck line under `filterGuardrailsFor(line)` (the strictest guardrails under which the
   engine can still select it; exported with the decks from `@/content/lines`); every other text with
   `NO_GUARDRAILS`. With every guardrail on, interface copy that the spec itself fixes ("Cut back", "Weekly
   budget") trips the guardrail-conditional classes: who sees such a label is decided and tested by the rules
   of sections 5 and 8, not by the filter. (An owner decision: the alternative is the strictest guardrails
   for every general text, with a reviewed allow-list entry for each hit.)
4. **`lintSafetyText` over the safety set**, with the file ids of `SAFETY_LINT_FILE_IDS` (`'disclosures'` for
   every text of `content/copy/disclosures.json`, matched exactly; the slug for each skill card), and a check
   that every file of the set carries `clinicalSignOff`.

A FEATURE'S `copy.extra.json` IS PICKED UP BY THAT TEST AS SOON AS THE FILE EXISTS (it is found on disk and
read as a `CopyFile`): a wave-2 module adds the file and runs
`npx jest src/contracts/__integration__/content.lint.test.ts`; it does not write a lint of its own. A new JSON
file under `content/` that no set matches, or a general file whose texts that test does not read, fails it.

**When the filter and authored copy disagree.** The filter decides for model output, with no exception. A
signed, authored text of the general set that a filter class over-blocks stays only through an entry of
the filter allow-list (`FilterAllowEntry`; `filterAllow` in `content/safety/lint-allow.json`, recorded by
**domain-safety** and read through `safetyRules.filterAllowedClasses(textId)`). The one known case is the 11.1
seed line `shared.talk_unknown.1` against `no_moderation_talk` (a plain phrase match on "only have" that
applies while the `noModerationTalk` guardrail holds). The integration test fails on an entry that names a
text which does not exist or a class that text does not trip.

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
  shares its batch with the `crisis_card_shown` (`crisisFollowUpKind`). `answerCrisisFollowUp('dismissed')`
  ([Not now]) defers the card for an hour; it does not end the follow-up.
- **Flags:** each `*Until` in `SafetyFlags` is non-null only while the flag is active at the `now` of the
  derive; expired or cleared is null. Consumers test `!== null` and never compare with a clock.
- **"From your log as it stands: {derived}"** (R-STR-10) belongs under the longest stretch and the all-together
  days only. `journeyRules.logDerivedCounters` also returns goal days and the on-plan run, for tests: their
  derived value can fall below the kept one with no correction (a plan that is not measured), so no screen
  prints the line there.
- **Is the cut-back plan measured?** `isCutBackEvaluated(state)`, nothing else. `week` is null for a plan under
  `noDrinkingTargets` although `goal.mode` is still `cut_back`; `goal`'s numbers are then never drawn as a target.
- **The static pose** is asked per mood: `reducedMotion: calm || ports.pet.isPoseStatic({ mood, flags, todayMood })`
  with the mood about to be drawn (`STATIC_POSE_RULE`). `stopPraiseBlocked` stills `proud` only. No flag ever
  stills `calm_breathing`, `listening` or `concerned_loving`: the SOS pacer moves for everyone.
- **Slots.** Wire text (deck lines, plain-voice lines, template and result-card paragraphs, captions) is
  rendered ONLY with `SafetyKit.renderLine(wireText, lineSlotsFor(...))`; there `{{name}}` / `{name}` is the
  user's nickname. Interface copy (every `COPY_FILES` file, skill cards, `copy.extra.json`) is filled ONLY with
  `fillSlots(text, values)`; there `{name}` and `{pet}` are both the companion's name. `WIRE_SLOTS` and
  `COPY_SLOTS` list every slot. Never pass copy to `renderLine`: it deletes slots it does not know.
- **`ResolvedResource.text`** is the emergency NUMBER, a helpline's NAME, or the supporter's label, in running
  copy and in "Call {target}" alike. The number a button dials is `call` / `sms`; the helpline row shows it.
  A region without a youth line shows its crisis line on the under-18 card.
- **Every helpline button has its helpline row on the same card** (the number, the text routes, cost and
  hours: 10.11). Three kinds have a row token the card's words place (`ROW_TOKENS`). For any other helpline
  button (the alcohol helpline, urgent advice) ui-kit draws the registry row directly above the button
  (`SafetyContent`, as the Reach-a-person sheet does). A feature that draws its own call button does the same.
- **A counting keepsake** (`arrived_with`, `stretch`) is never printed with its number for a withdrawal-risk
  user (10.12): the shelf uses the content pack's `keepsakeTitle` / `stretchCaption`, never `Keepsake.title` raw.
  The same holds for the hatch montage's card ("You arrived with {n} days. They count."): read it through
  `hatchCatchUpLine(days, withdrawalRisk)`, which is null (no card) while the flag holds.
- **`recentLineIds` has two scopes** (`RECENT_LINE_SCOPES`). A feature always passes 'recent' (Talk: the line
  ids of the current chat session; elsewhere `UiMemory.recentLineIds`). Only the selector builds 'crisis', and
  only for `talk` / `chat`; the `.first` id in FRONT of it names the follow-up deck.
- **The open crisis** (`SessionInfo.openCrisis`) is in memory only. `recordCrisisCard` sets it for an emergency
  category wherever the card was shown; nothing else is needed for Talk to continue with the right deck.
  The LATEST emergency card names both the deck and the pinned card. After a restart it is unknown: Talk
  answers from neutral lines (the engine keeps its place among them itself) and pins no card.

## Flows that cross features

- **Safety-check retake** and **the three choices after onboarding** are feature-onboarding screens opened
  by other features with `ROUTES.onboarding.pattern({ mode: 'retake', returnTo })` and
  `ROUTES.onboarding.stoppingChoice({ goal, lengthDays, reason, returnTo })`. What each screen does at the end
  is written on `RetakeOptions` and `StoppingChoiceOptions` in `routes.ts`.
  A retake whose outcome no longer allows the mode in force ends at `ROUTES.settings.goal` instead of `returnTo`.
- **Body check and "If you're stopping now"**: feature-home calls `safetyRules.bodyCheckDue(...)` at app open
  and straight after an alcohol-free or zero report, and navigates to `bodyCheckRoute(owed, { returnTo })`
  whenever that is not null: the screen and the check are owed separately, so a caller that looks only at
  `due` misses the 10.4 repeat. `/stopping-now?context=..` records the showing, then runs the check named in
  `check`. Opened without a context (Help) it is a reference view and records nothing. Before the 1-day and
  3-day ceremonies the ceremony screen asks `safetyRules.bodyCheckBeforeCeremony(...)`.
- **The door lantern**: onboarding's first-check-in step calls `markCeremonySeen(ceremonyId.trail(1))` right
  after its `checkIn`, so Home never offers `trail:1` again (`ONBOARDED_EVENTS` ends with that event).
- **Talk**: `append(userTurn held)` -> `companion.reply` -> `markLocalOnly` when `isDeviceAnswered` ->
  `append(companionTurn)` -> `setKept` (order on `ChatStore`). `reply.via` says which chip or tag to show.
  While a crisis is active Talk pins `pinnedCrisisCardId(session.openCrisis)` (nothing when null).
- **SOS**: after the second rating, `companion.reply({ moment: 'craving_end', text: after >= before ?
  CRAVING_STILL_STRONG : '' , ... })`.
- **Root gates**: the shell's root layout redirects with `useRootGate()`, `isRouteAllowedAtGate(gate,
  pathname)` and `gateRedirect(gate, stage)`; `app/index.tsx` only redirects, to `ROUTES.tabs.home`
  (`'/(tabs)'`) or an onboarding route, never to `'/'`. ui-kit hides card actions and Help rows the gate does
  not allow (`isCardActionAvailable`, `HELP_ROW_GATES`). `testing/renderRouteWithPorts.ui.test.tsx` holds a
  working guard.

## Rules

- No cross-module feature imports. Navigate with `router.push(ROUTES.x)`; Home is `ROUTES.tabs.home`.
- User-facing strings come from `mobile/src/content/` (ui-kit: from `ports.copy`); `COPY_FILES` says which
  file. A string the file lacks goes in the feature's own `copy.extra.json`, never inline. `[DRAFT-CLIN]` copy
  is used exactly as the spec gives it. Slots are filled with `fillSlots` (a count string: `countForm` first).
- Nothing about how to reach the publisher is invented: `PUBLISHED` is all null until the owner supplies it,
  and a string with a `{contact}` slot is not shown while it is.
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
- A real implementation runs the matching suite from `ports/__contract__` in its own test file. That
  includes the rules a fake stands in for: `resolveResourceContract(name, safetyRules.resolveResource)`,
  `petRulesContract(name, { create: () => petRules })`, `safetyKitContract` for the services' kit.
- The fake safety kit resolves as the real rule does (names, the crisis line for a missing youth line, null
  for an unknown plain-line id); its texts are stand-ins (`[crisis.self_harm]`, `[self_harm.first]`).
- ESLint resolves a bare `'../attest'` to `attest.web.ts` (the Expo config tries `.web` first), so a test that
  imports both the web adapter by file name and the default file gets `import/no-duplicates` warnings: import
  the default file with its extension (`'../attest.ts'`).
- `npx jest --verbose` prints only the summary with two projects in `--ci` mode; take test names from `--json`.
- Platform tests import a web adapter by file name (`import { createKv } from './kv.web'`): the `ui` Jest
  project resolves native files, so a bare `./kv` never loads `kv.web.ts`.
- Property tests take logs from `arbGeneratedLog()`. `appendDrafts` folds follow-up events onto the END of
  a log; to interleave them after each user action as the store does, play the log through domain-journey's
  `Sim` / `foldUserLog` (`src/domain/journey/testing/sim.ts`). Triage properties use `arbSafetyAnswersAnyPair`.
- A component test under `src/contracts`, `src/domain` or `src/content` must be named `*.ui.test.tsx`.
- `renderRouteWithPorts` switches Jest to fake timers (expo-router's `renderRouter` does).
- **Cross-module tests** live in `src/contracts/__integration__/` (pure `*.test.ts`, node environment, real
  modules, no fake): `first-week.test.ts` plays a green-tier and a red-tier first week through the real
  `journeyRules`, `safetyRules`, `petRules` and `companionRules` (copy its `playFirstWeek` loop when a wave-2
  module needs a realistic log: it is the store's loop in thirty lines); `contract-names.test.ts` holds every
  id, file and deck the contracts name against the content, and the "Wave 1 as built" table against the
  modules' real exports (a name added to that table must exist); `content.lint.test.ts` is the 11.5 lint.
  They may import `@/contracts`, `@/domain` and `@/content` only (`purity.test.ts`).
- `npx jest --selectProjects domain <path>` swallows the path as a project name and runs the whole project:
  put the path first, or leave `--selectProjects` out.
- Property tests run with a fresh seed each time. A failure prints its `seed` and `path`: replay it with
  `fc.assert(property, { seed, path })` before calling it a flake. (The one found while closing wave 1 was a
  real defect in the generated-log checker of `testing/arbitraries.test.ts`, which ended a timed pause by its
  day instead of its instant; two regression cases there pin it.)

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
    as age-signal-required, so the AgeSignal and mock-AI specs need no special export. The age-signal override
    is read by native-track's web adapter (`platform-native/ageSignal.web.ts`); the services read the URL one.
18. **ui-kit copy is `content/copy/ui.json`**; `content/copy/kit.json` belongs to the Kit screens.
19. **The category of an open crisis is never written to disk.** It lives in `SessionInfo.openCrisis` (memory)
    so that scripted Talk can pick the right follow-up deck; the log stays generic and the outbox holds only
    the count (7.1). After a restart the category is unknown and the neutral lines are used.
20. **A reference view of "If you're stopping now" records nothing** (Help, `/help/stopping-now`,
    `ROUTES.stoppingNow()` with no context). Only a rule-driven showing writes `stopping_now_seen`.
21. **`APP_VERSION`** is a constant equal to `expo.version`; **`PUBLISHED`** (contact address, policy links)
    is all null until the owner supplies real values.
22. **Server-wide error codes** beyond the spec's eight: `outcome_disabled` (403), `not_found` (404),
    `payload_too_large` (413). An unhosted registry is 503 `unconfigured`. `POST /v1/metrics/outcome` has no
    payload in v1 (`{}` only). Ids that enter the turn signature match `WIRE_ID_PATTERN`.
23. **A diagnostics report must fit the 32 KB body**: the sender trims with `fitDiagnosticsRecords`.
24. **`SafetyAnswersSchema` does not refuse a stale S1/S2 pair**; triage reads it as a non-answer.
25. **The Help sheet shows [Add a person]** when no support person exists (6.1), where the gate allows it.
26. **One item per place is drawn** (`WEARABLE_PLACE`); the Dawn palette travels in `Pet.wearing`
    (`PALETTE_DAWN_ID`) and is not an item.
27. **A platform age signal of 'unknown'** blocks at the age gate only where counsel's list says 'block';
    read again at a later app start it is only recorded.
28. **The registry's entry rules are the protocol's** (`shared/protocol/registry.ts`: `DIALABLE_PATTERN`,
    `HTTPS_URL_PATTERN`, `resourceEntryProblems`, `registryProblems`). The app applies them before it accepts an
    update and the offline signing tool before it signs: one function, no copy. An entry id is unique within a
    country for the app; the signing tool asks for uniqueness in the whole file (`idsUniqueAcrossRegions`).
29. **The turn signer refuses what the reply schema refuses**: an id outside `WIRE_ID_PATTERN` or longer than
    `WIRE_LIMITS.idMaxChars`, and more than `WIRE_LIMITS.maxCardIds` cards (`signTurn`, `hasSignableIds`).
30. **Development registry keys live in `.dev-keys/` at the project root** (git-ignored), never under
    `server/` (its `data/` is the proxy's DATA_DIR) or `mobile/`.
31. **The latest emergency card names the follow-up deck and the pinned card.** The spec says "the category
    that opened the crisis"; with more than one card in a crisis the deck must match the card Talk pins,
    because follow-up lines point at it ("the button on the card", "It's on the card", "show them the card").
32. **`SafetyTemplate.actions`** records the registry kinds a card's buttons use: each call or text button's
    kind, and `treatment_finder` / `directory` for [Find a service] / [Find a helpline]. It draws nothing.
33. **`content/safety/units.json` is a `UnitsCopy`**, not a `CopyFile`: it repeats each unit's grams (a number)
    beside the sentence that describes it.

## Wave 1 as built

What each wave-1 module exports beyond its contract object, and the facts a later module would otherwise
rediscover. A name marked (contract) is now a member of the rules object or a contracts helper: use that.

| Module | Import from | What a later module calls |
|---|---|---|
| domain-journey | `@/domain/journey` (`@/domain/goals`, `/time`, `/units`, `/growth`, `/milestones`) | `journeyRules` (all of `JourneyRules`); `stageForRoots`, `bondLevelForXp`, `unlockedItemIds({ stage, showUpDays, bondLevel })`, `marksFor`, `trailStructureIds`, `lanternCounts`, `ceremonyNeedsBodyCheck(id)`, `heavyReferenceGrams`; test support `Sim`, `greenUser`, `redUser`, `foldUserLog` in `testing/sim.ts` |
| domain-safety | `@/domain/safety`; content in `@/content/safety/**` | `safetyRules`; bundled content `safetyTemplate(id)`, `plainLine(id)`, `PLAIN_LINES`, `BODY_CHECK_CONTENT`, `BUNDLED_REGISTRY`, `BUNDLED_TRIAGE_CONFIG`, `SAFETY_CHECK_COPY`, `STOPPING_CHOICE_COPY`, `PATHWAY_COPY`, `RESULT_CARDS_COPY`, `UNIT_DESCRIPTIONS`, `AGE_SIGNAL_REQUIRED`, `FILTER_ALLOW_ENTRIES`; `hasNonAnswer`, `ownedSafetyTexts()`, `SAFETY_FILE_RECORD_KEYS`, `createVerifyRegistry`, `parseRegistry`, `registryProblems`, `registryReleaseProblems`, `outputFilter.classIds`; `BUNDLED_REGISTRY_ENVELOPE` / `DEV_REGISTRY_UPDATE_ENVELOPE` in `@/content/safety/registry.signed` |
| domain-pet | `@/domain/pet` | `petRules`; for the renderer `buildPetDrawing(view, { blink })`, `portraitViewBox(drawing.bounds)`, `buildConfetti`, `buildPetSilhouette`, `buildPodDrawing`, `podLabel(species)`, `buildHavenLayout(view)`, `HAVEN.spots`, `TOUCH_RESPONSES`, `IDLE_CLIPS`, `GOODBYE_CLIP`, `restTransform`, `markPart`, `buildWidgetGlyph`, `widgetPoseFor`; `wornItems`, `wearableLabel(id, species)`, `PET_CONTENT_TEXTS`, `VIGNETTE_ROWS` |
| companion-engine | `@/domain/companion`; decks in `@/content/lines` | `companionRules`; `isIdentityQuestion`, `readTalk`, `matchTalkIntent`, `UNKNOWN_CATEGORY_LINE_IDS`, `STILL_LISTENING_LINE_ID`, `crisisLinesFrom(plainLines)`; `SPECIES_DECKS`, `SHARED_DECKS`, `allDecks()`, `filterGuardrailsFor(line)`, `DECK_LINE_FILTER_MOMENT` |
| content-pack | `@/content/copy`, `/notifications`, `/skills`, `/diary`, `/found`, `/milestones` | `FEATURE_COPY` or a file directly (`@/content/copy/lapse.json`), `uiCopy`, `disclosuresCopy`, `allCopyFiles()`, `copyTexts(file)`; where a rule decides what is shown: `stillYoursRows`, `cutBackStillYoursRows`, `stretchCaption`, `keepsakeTitle`, `arrivedWithCaption`, `hatchCatchUpLine`, `contactMessage`, `reportOutcomeMessage`, `aboutContactRow`; `NOTIFICATION_DECK`; `SKILL_CARD_CONTENT`, `SKILL_CARD_LIST`, `skillCardsForWeek`; `DIARY_LINES`, `diaryEntryForWeek`; `FOUND_OBJECT_COPY`, `foundObject`; `milestoneCopy` |
| ui-kit | `@/ui` | `ThemeProvider`, `useTheme`, `useCalm`, `ScreenFrame`, `OverlayHost` (takes no props), `useOverlayOpen`, `closeTopOverlay`, `useKitNavigation`, `SafetyTemplateView`, `ResultCardView`, `SafetyCard`, `HelplineRow`, `helplineRowText`, `BodyCheckForm`, `BodyCheckResult`, `HelpContent`, `AiTag`, `ReportControl`, `NotSavedChip`, the primitives (`Button`, `ChoiceList`, `Stepper`, `TextField`, `DatePartsField` + `parseDateParts`, `Pacer`, `RatingRow`, ...); `kitThemes` for colours the tokens lack |
| server-core | `server/src/app.ts`, `config/http.ts`, `limits/`, `auth/` | `createApp({ companionRoute, store, env })`, `CompanionRoute`, `readJsonBody`, `apiError`, `c.get('core')` (`env`, `store`, `limits`, `logger`, `now`), `limits.admit` / `limits.recordSpend`, `isCrisisRequest`, `signTurn` / `verifyTurn` / `hasSignableIds`; `JsonFileStore` from `store/jsonFileStore.ts`; test helpers in `test/core/helpers.ts` |
| native-stub | `@/platform-native/register` (no index file) | `nativePorts` (frozen) |

**Journey and state**

- One `dueEvents` call returns everything owed. Stamp follow-ups at the same instant as the action (Bond is
  granted only for a source event of today) and never reorder a follow-up batch (`high_water` is last).
- `pendingCeremonies` is what is OWED, not what may play: hold a ceremony behind "I kept something for you"
  while a quiet flag is set or today's mood is stormy; after a resume auto-play only one that became owed in
  this session. An id's start day need not be the current chapter.
- A withdrawal-risk user never has a 1-, 3- or 7-day stretch id pending but does get 14 and above: show those
  as the keepsake with the one line "A keepsake for the shelf." and no celebration.
- `flags.stopStart` is set for every user; only `bodyCheckWatch` and `quietWindow` need the risk flag.
  `hoursSinceLastDrink` is null from 72 h on, so show it whenever it is non-null.
- `lapseContext` suppresses the full flow when a `lapse_flow {step: 'opened'}` for another day exists in the
  last 7 days: record 'opened' when the full flow opens.
- `checkInQuestion.alreadyReported` is also true for a range-confirmed day. In evaluated cut-back the +3 for a
  "0 so far" answer lands at rollover.
- Pause: on "Nudge me on that day?" set `wakeMeOn` to the local date of the pause's `until` and re-plan.
- `directBondGrant` enforces limits only: the caller decides that it really is a return after 3+ days.
- Triage inputs: `config` = `effectiveTriageConfig(BUNDLED_TRIAGE_CONFIG, remoteConfig)`; `latched` =
  `{ loggedHeavyDaily: journeyRules.logRisk(...).loggedHeavyDaily, heavyBudget: isHeavyBudget(...) }`.
- The bundled age-signal list is empty: OR in `e2eAgeSignalRequired(region)`. Under Jest the real
  `nativePorts.ageSignal` answers 'unknown' (default files load); the web adapter is imported by file name.

**Safety content and services**

- The server and the device share ONE lexicon and filter engine, copied by `sync.mjs` into
  `generated/safety/engine`: `createLexicon({ lexicon, functionWords: fw.words, ambiguousFunctionWords:
  fw.ambiguous, otherLanguageWords: fw.otherLanguageWords, memorySensitive, capitalisedOk: ok.words })`,
  `createOutputFilter(...)`, `runParityFixtures(...)` (0 mismatches over 405 fixtures). Do not write another.
- `screen` also returns `ruleIds` (tests only: never log them). The filter has 27 classes, `safe_to_stop`
  among them; a guardrail that is not exactly `false` counts as set.
- ui-kit detects a body paragraph that IS a row token and draws the row before calling `renderLine`; a
  helpline button whose card places no row gets the row drawn directly above it.
- `lintSafetyText` takes exactly the ids of `SAFETY_LINT_FILE_IDS` (`'disclosures'`, never `'disclosures.x'`),
  a template id, a plain-line id, a skill slug or `result.<card id>`.
- A third person's "the shakes" opens no card of any kind (`third_party_emergency` has no such sign): a
  clinical decision that is still open, not a defect of the lexicon.
- With the bundled registry no region has a youth entry (the crisis line stands in; ZZ gets [Find a helpline]),
  the violence line is hidden in CA, AU and ZZ, urgent advice in US, CA and ZZ. `registryReleaseProblems` is
  non-empty by design: every entry is unverified and the keys are development keys.
- `pathway.json`: `cutBack.guidance.US.year` is `''` (print no empty year); `checkedOn` is not for display.
- The lexicon hits on fitness-to-drive questions and on "I've been drinking": expect drink-driving cards and
  Tonight chips in Talk and in every free-text field; neither sets a crisis flag.
- Notification deck ids are `notify.{category}.{n}`; only `notify.milestone.2` has `{n}`. Deck line ids are
  positional (`{species}.{deck}.{n}`): append, never reorder.
- Split scripts are shown joined: HALT as `ask + ' ' + then`; Three breaths as `in`, `out` three times, `end`.
  The consent sentence is `passThrough.replace('{retention sentence}', retention[mode])`.
- Scripted Talk can answer a thanks or goodbye from another deck when the message mentions a drink, medicines
  or refused care: a test must not assume "bye" yields a goodbye line. Do not ask for `wind_down` during a
  crisis or while intoxicated.

**UI**

- Every screen: `<ScreenFrame name title? back? footer? scroll? surface? bottomInset?>`; tab screens pass
  `bottomInset={false}`. It pads for the iOS keyboard itself. Primitives hold no words: pass every label.
- The kit's safety views record nothing: the caller calls `recordCrisisCard` / `recordStoppingNowSeen` /
  `recordBodyCheck`. [I'm okay] always calls `clearFlag('crisis')`. [Leave this screen] discards held turns
  and goes Home; Talk clears its own input.
- Component tests: `renderWithPorts(ui, { wrapper: ThemeProvider })`; without it the kit renders light and
  calm. The scrim is aria-hidden (`includeHiddenElements: true`). While a sheet is open the screen body is
  inert; a covered sheet stays mounted, so e2e locators inside sheets use `focusedSelector`.
- On web, `pointerEvents` must be in a `StyleSheet.create` style or the prop, never an inline style object.
- The pet: play the species' `TOUCH_RESPONSES` clip on press whatever the mood (on a stormy day `selectMood`
  no longer answers a touch with `playful`). Do not reorder shapes or move them between layers.
- domain-pet's `isPoseStaticForMood` and `WEARABLE_SLOT` are only aliases of `petRules.isPoseStatic` and the
  contracts' `WEARABLE_PLACE` (nothing outside `src/domain/pet` imports them): use the contract names.
- The fake pet rules label a dressed pet without the ", wearing ..." tail (those words are domain-pet's
  content). `PetView.wearing` and the label up to the mood word are the same in both (`petRulesContract`):
  assert those, never the whole label of a dressed pet against the fake.

**Server**

- Unset `NODE_ENV` means production. A local web client needs `NODE_ENV=development`, `DEV_ALLOW_UNATTESTED=1`,
  `ALLOWED_ORIGINS`, and for AI `AI_ENABLED=1` + `ANTHROPIC_RETENTION_MODE=zdr` + `CLEARED_JURISDICTIONS`.
  Production also needs `TRUSTED_PROXY_HOPS`. e2e from one address hits the per-IP limits: raise them.
- Any 401 means the token is dead: fetch a new challenge and session, retry once. 429 carries `retryAfterSec`.
  `POST /v1/metrics/crisis` sends all four groups every time. `DELETE /v1/device` ends the session; for an
  attested install the server keeps that day's usage numbers under a key hash until an hour after the UTC
  day ends.
- The companion route is a `Hono<AppEnv>` registered at `COMPANION_REPLY_SUBPATH` BEFORE `createApp`; it does
  not re-authenticate, writes no per-request log line, and always uses `c.get('core').limits`.
- `signTurn` throws for ids or card counts the reply schema would reject (decision 29): build `cardIds` from
  the protocol's `CARD_IDS` and reply ids from a uuid, and it never does.
- `server/.env.example` and `ENV_SCHEMA` in `src/env.ts` must name the same variables
  (`test/core/env.production.test.ts`): add a variable to both in one change.
- The log has no vocabulary of error codes (12.7 lists none): tier 1 records the HTTP status, tier 2 the
  fallback reason. Counting by error code would be a spec change.
- Attestation is `null` on every platform until wave 5, so a proxy issues a token only under its dev bypass.

**Defaults in force that the product or clinical owner has not yet confirmed** (build against them; a
change to any of them comes through contracts):

- a "0 so far" day in evaluated cut-back is credited at rollover (I-HONEST over R-DAY-7);
- an existing cut-back plan under `noDrinkingTargets` is not measured, and a retake that leaves the mode
  outside `allowedModes` ends on the goal screen;
- days logged while below the purchase age are evaluated again once the rule stops holding;
- [Not now] on the crisis follow-up defers it for an hour;
- the stop watch and the tolerance note do not read presumed days;
- the 10.4 repeat of "If you're stopping now" is owed even inside the 7-day window, and a reference view of
  that screen records nothing;
- the Tonight card has no "your plan" variant after clinician contact (no such copy exists);
- a touch on a lowest-mood day does not change the mood (the touch clip still plays);
- "Arrived With {n} Days" is granted to everyone and shown without its count to a withdrawal-risk user; a
  stretch keepsake's caption follows the flag as it stands when the shelf is drawn;
- the Help sheet shows [Add a person] when there is no support person;
- the category of an open crisis is kept in memory only;
- a platform age signal of 'unknown' blocks only at the age gate, and only where counsel's list says so;
- the output filter judges interface copy with the guardrails off (item 3 of the content lints);
- the hatch montage's card "You arrived with {n} days. They count." is not shown to a withdrawal-risk user,
  and nothing is shown in its place (4.3 against 10.12; `hatchCatchUpLine`). Whether the montage itself plays
  for such a user is the feature's question for the Clinical Safety Owner;
- a stretch keepsake earned before the flag was set keeps its stored name on the shelf ("Three Stones",
  "Seven Mornings": the names hold number words), with the neutral caption; no quiet name exists for them;
- a helpline button always has its registry row on the card: where the card's words place none, the kit
  draws it above the button (the spec gives a row token to three kinds only);
- with more than one emergency card in one crisis the latest names the deck, so the general emergency deck
  (line 2: "Is someone with you right now? If so, show them the card.") can follow a violence card when a
  medical-emergency card came after it. The emergency card itself asks the same; which matters more there is
  a clinical decision;
- while the category of an open crisis is unknown, Talk walks `UNKNOWN_CATEGORY_LINE_IDS` (ids and order are
  for the Clinical Safety Owner to confirm), and goodbye or arrival moments still use `low_mood_ok` lines;
- `belowPurchaseAge` is one value for the whole log: while it holds, within-plan drinking days credited
  earlier are not goal days in the log-derived count (the kept count and the marks never drop), and a walk
  back begun before the flag can still be completed by alcohol-free days under it;
- the signing tool refuses one entry id listed under two countries; the app would accept it.
