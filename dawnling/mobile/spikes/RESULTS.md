# Wave-0 spike results

All four spikes pass on the Expo SDK 58 web export in headless Chromium (Playwright 1.63.0, Chromium
revision 1243). No config or dependency change is needed. Nothing here was run on a device or on Hermes.

Re-run everything from `mobile/` (about one minute):

```
node spikes/run-spikes.mjs <outDir>     # <outDir> outside the repository
```

It copies the temporary routes from `spikes/routes/` into `src/app/dev/`, exports the normal and
`EXPO_PUBLIC_E2E=1` web builds, runs the four drivers and the Jest checks, exports the Android bundle, and
removes the routes again. `src/app/dev/spike.tsx` is the only route that stays.

## 1. Pet rig (`/dev/spike`): pass

`rig.spike.js`, 35 checks.

- Five absolutely-positioned 280 x 280 `Animated.View` wrappers (back, body, signature, face, fx), each with
  one static `<Svg viewBox="0 0 200 200">`: five `<svg>` elements in the DOM.
- Only wrapper `transform` and `opacity` animate (Reanimated 4.7.1 shared values, `useAnimatedStyle`). In one
  second the normal build made 240 wrapper style writes and 0 mutations inside any `<svg>`.
- Normal build: two screenshots 1 s apart differ. `EXPO_PUBLIC_E2E=1` build: byte-identical pet and full-page
  screenshots 1 s apart, 0 DOM mutations, every wrapper at the identity transform.
- A pose swap replaces the face `<svg>` content. Under e2e it is synchronous with the tap, and swapping back
  reproduces the first screenshot byte for byte.
- `prefers-reduced-motion: reduce` (Playwright context option `reducedMotion: 'reduce'`) gives a static pose
  that is byte-identical to the e2e one.
- The creature (a draft stage-3 Cairnlet) renders correctly in all three poses; screenshots were looked at.

Facts for the pet renderer:

- `useReducedMotion()` on web is read once when the bundle loads (`matchMedia`). It does not update live.
- With reduced motion on, Reanimated's default (`ReduceMotion.System`) makes `withTiming`/`withRepeat` jump
  to the end value, which is not the static pose. Start no animation and set the rest values instead. A fade
  that must still play needs `{ reduceMotion: ReduceMotion.Never }` (verified: it plays).
- Shared values are used through `.get()` / `.set()`; the app is built with the React Compiler.
- `transformOrigin: '50% 85%'` on a wrapper reaches the DOM (`140px 238px`), so squash and tilt can pivot on
  the ground centre. A static `<G transform="translate(100 170) scale(0.86) translate(-100 -170)">` works.
- The 200 ms pose change is a fade out, swap, fade in (100 ms each) on the face wrapper. A true cross-fade
  needs two face wrappers for the length of the fade, since one static `<Svg>` shows one variant.
- The `/dev/spike` chunk (Reanimated + react-native-svg) is 787 KB and is loaded lazily.

## 2. Crypto: pass on web, Hermes bundling only

`crypto.spike.js`, 15 checks; `jest/*.spike.test.ts`, 7 tests.

- Stock Metro config bundles `@noble/curves` 2.5.0 and `@noble/hashes` 2.5.0 (ESM-only, package exports).
  Import with the `.js` suffix: `@noble/curves/ed25519.js`, `@noble/hashes/scrypt.js`,
  `@noble/hashes/sha2.js`, `@noble/hashes/utils.js`. `tweetnacl` is not needed.
- In the web bundle: an Ed25519 signature made by `node:crypto` verifies with `ed25519.verify(sig, msg, pub)`
  and a tampered message does not; `sha256` matches the known vector; `scrypt` and `scryptAsync` with
  N=32768, r=8, p=1, dkLen 32 equal `crypto.scryptSync`.
- scrypt N=32768 in headless Chromium: 105 to 130 ms (Node native: 85 ms). With CDP CPU throttling 4x: 350 to
  575 ms; 6x: 680 to 830 ms. First Ed25519 verify: 13 to 16 ms. These are not device numbers.
- `expo export --platform android` compiles the same bundle to Hermes bytecode without error. Whether it
  runs correctly, and how long scrypt takes without a JIT, is unverified.
- Both Jest projects run `@noble/*` with the existing `transformIgnorePatterns`.

AES-256-GCM: `expo-crypto` 58.0.9 has an AES-GCM API and it works on web (it wraps `crypto.subtle`, so it
needs a secure context; `http://127.0.0.1` counts).

```ts
import { AESEncryptionKey, AESSealedData, aesEncryptAsync, aesDecryptAsync, getRandomBytes } from 'expo-crypto';
const key = await AESEncryptionKey.import(getRandomBytes(32));          // or AESEncryptionKey.generate()
const sealed = await aesEncryptAsync(bytes, key, { additionalData });   // random 12-byte nonce
const combined = await sealed.combined();                               // iv(12) | ciphertext | tag(16)
const opened = await aesDecryptAsync(AESSealedData.fromCombined(combined), key, { additionalData });
```

- Layout confirmed both ways against `node:crypto` (`aes-256-gcm`).
- A string argument is read as base64, never as text: pass `Uint8Array`.
- A bad tag or wrong additional data rejects on web with an error named `OperationError` whose message is
  empty.
- Native uses the same JavaScript API over the native module `ExpoCryptoAES` (Apple and Android). Differences
  stated in the types: 192-bit keys are unsupported on web; Apple ignores `tagLength` (always 16).
- Under jest-expo the native AES module is an empty automatic mock (`AESEncryptionKey.import is not a
  function`). `jest/expo-crypto.spike.test.ts` shows the fix: mock
  `node_modules/expo-crypto/build/aes/ExpoCryptoAES` (by relative path; the package's exports map blocks the
  package path) with `ExpoCryptoAES.web`, which runs on Node's WebCrypto.

## 3. Navigation: pass

`nav.spike.js`, 27 checks. Working imports and options (read from the installed `expo-router` 58.1.0):

```tsx
import { Stack, router, type Href } from 'expo-router';                 // Stack = native stack
import { Tabs, type BottomTabBarProps } from 'expo-router/js-tabs';     // 'expo-router/tabs' is the same file

<Stack screenOptions={{ headerShown: false }}>
  <Stack.Screen name="(tabs)" />
  <Stack.Screen name="flow" options={{ animation: 'slide_from_bottom' }} />
</Stack>

<Tabs tabBar={(props) => <Bar {...props} />} screenOptions={{ headerShown: false }}>
  <Tabs.Screen name="index" options={{ title: 'Home' }} />
</Tabs>
```

- `Tabs` from the `expo-router` root is marked deprecated in favour of `expo-router/js-tabs`.
- `BottomTabBarProps` is `{ state, descriptors, emitter, navigateToTab, insets }`. There is no `navigation`
  prop. A tab press is `emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true })`, then
  `navigateToTab(route.key)` unless focused or prevented. The centre button calls `router.push(...)`.
- The overlay host is a later sibling of `<Stack>` in the layout: a `View` with `position: 'absolute'`,
  `top: insets.top + headerHeight`, holding a scrim `Pressable` and the sheet. With a sheet open over the
  pushed screen the Help button is the topmost element at its own centre, a real click reaches it, the sheet
  stays open, and a button under the scrim cannot be clicked.
- On web `slide_from_bottom` is accepted but nothing slides: the web stack view only switches `display`.
- For Playwright: a screen under a pushed stack screen is `display: none`, but a visited tab that is not
  focused stays mounted, laid out, `inert` and at `z-index: -1`. `getByTestId`, `:visible` and `getByRole` all
  match it (four `help-button` matches after visiting four tabs). Scope lookups to the focused screen with
  `[data-testid="x"]:not([inert] *):visible`.
- Each route is its own lazily loaded chunk in the web export: wait for content, not only for the URL.
- Not covered: focus handling inside the sheet, and the z-order of the host above the native stack on
  devices.

## 4. Storage: pass

`storage.spike.js`, 21 checks.

- Batches appended to month chunks plus a manifest survive a reload: same events, same order, `seq` gap-free.
  A manifest that is behind or missing is rebuilt from `getAllKeys()` and `multiGet()`.
- AsyncStorage 2.2.0 on web is a thin wrapper over `localStorage`: keys and values are stored verbatim with no
  prefix; `getAllKeys()` returns every key of the origin; `clear()` wipes the whole origin; `multiSet` is not
  atomic and rejects with the first error.
- A write over quota rejects with the browser's own error, catchable at the call site:
  `name === 'QuotaExceededError'`, `code === 22`, `instanceof DOMException`. The failed `setItem` leaves the
  previous value untouched, so a failed batch loses nothing as long as memory is updated after the write.
- Measured limit: 5,242,880 UTF-16 code units for the whole origin, keys plus values. There is no separate
  per-key limit (largest single value in empty storage: 5,242,879 with a one-character key). Non-ASCII
  characters count as one unit each.
- An 841 KB chunk (3,515 events): stringify 2 to 4 ms, `setItem` 3 ms, `getItem` under 1 ms, parse 2 ms.
- For e2e, a quota error can be simulated by replacing `Storage.prototype.setItem` with a function that
  throws `new DOMException('...', 'QuotaExceededError')`; it surfaces the same way.
- Native AsyncStorage errors and limits were not measured. The `KV` port should turn a quota failure into
  one typed error so that R-LOG-6 does not depend on the browser's error shape.
