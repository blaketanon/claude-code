# Dawnling (working title)

**Status: work in progress.** The app is being built module by module from the v1 build specification. Until the
shell, server and end-to-end modules land, some commands below have little or nothing to run yet.

> **Not for real users yet.**
> All safety copy in this repository is a draft pending clinical sign-off (it is marked `[DRAFT-CLIN]` in the
> specification). The app must not be shown to any real user, closed-beta testers included, before the release
> gates in section 13.6 of the specification have passed.

## What it is

Dawnling is a mobile app for adults (18+) who want to drink less, or not at all. A small companion creature grows
each time the person shows up and checks in honestly, whatever the answer; it is never harmed by a drink being
logged. Version 1 covers a safety check that runs before any goal is set, a clinician-first pathway for people
with signs of physical dependence, a daily check-in and drink log, a lapse flow, an offline craving tool, and a
"Get help now" button on every screen. The companion is scripted by default and the app is complete with no
backend. AI-written replies are an opt-in layer that goes through the proxy in `server/` and stays off until
the release gates allow it. Dawnling is a general-wellness self-management tool meant to be used alongside
professional care. It is not therapy, treatment or a medical device, and it makes no claim about outcomes.

## Repository layout

Two independent npm projects (no workspace) and one shared source directory. This is the target layout; parts
of it appear as their modules are built.

```
shared/
  protocol/        zod schemas and types for the wire between app and server
  safety/          lexicon, output filter, plain-voice lines, corpus and fixtures (JSON)
  sync.mjs         copies shared/ into both projects; `--check` fails on drift
mobile/            Expo SDK 58 app (React Native, TypeScript, expo-router)
  src/app/         routes: thin files that re-export a feature screen
  src/contracts/   shared types, ports and fakes, routes, test ids, theme tokens; generated/ (from shared/)
  src/domain/      pure TypeScript rules (no React, React Native or Expo imports)
  src/content/     safety templates, line decks and other copy
  src/platform/  src/platform-native/  src/state/  src/services/     implementations behind the ports
  src/pet/  src/ui/  src/features/  src/shell/                       rendering, screens, composition root
  e2e/             Playwright specs
server/            Hono proxy for the Claude API (Node 22, TypeScript run directly by Node)
  src/  prompts/  tools/  test/  evals/
docs/  site/       clinical and compliance documents, public policy pages
```

`mobile/src/contracts/generated/` and `server/src/generated/` are build artefacts. Edit the files under
`shared/` and run the sync; never edit the copies.

## Setup

Node `^22.18` (the server runs its TypeScript directly with plain `node`; type stripping is on by default
from 22.18).

```
cd mobile && npm install
cd ../server && npm install
cd .. && node shared/sync.mjs
```

On a network that cannot reach `api.expo.dev`, prefix every `npx expo ...` command with `EXPO_OFFLINE=1`,
for example `EXPO_OFFLINE=1 npx expo lint`.

## Run on web for verification

Version 1 is verified through the static web export in headless Chromium. No backend is needed: the scripted
companion is used.

```
node shared/sync.mjs
cd mobile
EXPO_PUBLIC_E2E=1 CI=1 npx expo export --platform web
npx playwright test --reporter=line        # starts `serve` itself
# manual look: npx serve dist --single --listen 4173   then open http://127.0.0.1:4173
```

`EXPO_PUBLIC_E2E=1` freezes idle animation and uses static poses. `@playwright/test` is pinned to exactly
1.63.0 to match the pre-installed Chromium; do not run `npx playwright install`.

An E2E build also honours two `localStorage` keys that a test can set before the page loads
(`E2E_OVERRIDE_KEYS` in `mobile/src/contracts/env.ts`): `e2e/age-signal` (what the fake platform age signal
answers) and `e2e/companion-api-url` (the base URL of a mock AI server), so the same export serves the
scripted and the mock-AI specs. No other build reads them.

## Wave-0 spikes

Four spikes de-risked the stack before anything was built on it: the layered SVG pet rig, `@noble` and
AES-GCM under Metro, JS tabs with an in-tree overlay, and the chunked log over AsyncStorage. They live in
`mobile/spikes/` (drivers, temporary routes, results) with the rig itself at `mobile/src/app/dev/spike.tsx`.
Re-run them from `mobile/` with `npm run spikes -- <outDir outside mobile/>`. What they established (working
imports and options, the rig recipe, which crypto API works on web, storage behaviour) is written up in
`mobile/src/contracts/README.md`, "Verified in this container".

## Tests and lint

| What | Command |
|---|---|
| Generated copies match `shared/` | `node shared/sync.mjs --check` (from the project root) |
| Types, mobile | `cd mobile && npx tsc --noEmit` |
| Unit, property and component tests, mobile | `cd mobile && CI=1 npx jest --ci` |
| Lint, mobile | `cd mobile && npx expo lint` |
| Web build | `cd mobile && CI=1 npx expo export --platform web` |
| End to end | `cd mobile && npx playwright test --reporter=line` |
| Server | `cd server && npx tsc --noEmit && npx vitest run` |

`npm test` and `npm run typecheck` in either project run the sync first.

Jest runs two projects. `domain` covers `src/domain`, `src/contracts` and `src/content` in a plain Node
environment. `ui` covers the rest of `src/` with the Expo preset, and also any file named `*.ui.test.tsx`
wherever it lives. Run one with `npx jest --selectProjects domain`. The `ui` project resolves native
files, so a test of a web adapter imports it by file name (`./kv.web`). The ui-kit's web-level tests render
with react-native-web into `jsdom`, which is pinned as a devDependency for that purpose.

The content lints of spec 11.5 run over three file sets (`CONTENT_LINT_FILE_SETS` in
`mobile/src/contracts/constants.ts`): general copy (line decks, interface copy, the pet module's captions
under `src/domain/pet/content/`, each feature's `copy.extra.json`), safety copy, and bundled data. Who runs
which check is in `mobile/src/contracts/README.md`, "The two content lints".

Besides the Expo rules, lint enforces three project rules:

- `dawnling/no-native-modal`: no React Native `<Modal>` and no natively presented screens. Sheets are in-tree
  overlays, so the Help button is never covered.
- `dawnling/layer-imports`: `src/domain` stays pure; a feature imports only `@/contracts`, `@/domain`,
  `@/content` and `@/ui`, never another feature module (the directories of one module, such as `home` and
  `checkin`, may share code); `src/ui` imports no feature or implementation.
- `dawnling/public-env`: only `EXPO_PUBLIC_COMPANION_API_URL` and `EXPO_PUBLIC_E2E` may be read. No secret
  ever goes in source, `app.json` or an `EXPO_PUBLIC_*` variable, because those ship inside the app.

The evaluation suite under `server/evals/` calls the real models and is billed. Run it only with the owner's
approval.

## Run the server locally

```
cd server
cp .env.example .env
ant auth login   # or set ANTHROPIC_API_KEY in server/.env
npm run dev      # node --env-file-if-exists=.env src/node.ts
```

- `.env.example` sets `MOCK_CLAUDE=1`, which serves canned replies: nothing is billed and no credential is
  needed. Empty it to call the real models.
- `ant auth login` is a browser sign-in with a Claude Console account; the SDK picks it up with no key in
  the environment. If Claude Code warns that its own `/login` is expiring or has ended, run `/login` first.
  Otherwise Claude Code can switch to the Console sign-in and bill the conversation there.
- With no credential, `POST /v1/companion/reply` answers 503 `unconfigured` and the app uses the scripted
  companion.
- `NODE_ENV` must be set: an unset value is treated as production. Production also requires
  `TRUSTED_PROXY_HOPS` (how many reverse proxies sit in front of the server). `.env.example` lists every
  variable with its default.
- The app talks to the server only when it is built with `EXPO_PUBLIC_COMPANION_API_URL` set. Without it the
  companion is scripted only.
- In production the key lives only in the host's secret store, and the server refuses to start with
  `MOCK_CLAUDE` or `DEV_ALLOW_UNATTESTED` set.

## What cannot be verified without real devices

The web export covers screens, rules and flows. The following need development builds on real iOS and Android
devices (the device checklist behind gates G7a and G7b) and are unverified until then:

- Data sealed at rest, secure-store key handling across reinstall, and exclusion from cloud backup.
- Local notifications: scheduling, lock-screen discretion, quiet hours.
- App lock with biometrics, and the forgotten-PIN path on a device.
- `tel:` and `sms:` links from safety cards opening the dialer.
- The Help button staying visible on every native screen, flow and overlay.
- Haptics, 200% text on a device, and VoiceOver / TalkBack labels for the companion.
- Device attestation (App Attest / Play Integrity), the home-screen widget, and the platform age signal.
- EAS builds and store submission.
