// The two public build variables (spec 12.3), read in one place. Expo inlines `process.env.EXPO_PUBLIC_*`
// only when it is written out in full, so nothing else should read them. Neither is a secret.
// Pure: no react, react-native or expo import.

const apiUrl = process.env.EXPO_PUBLIC_COMPANION_API_URL;
const normaliseUrl = (value: string | null | undefined): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim().replace(/\/+$/, '') : null;

/**
 * Base URL of the proxy AS BUILT. null => the app never makes a network request to it and the companion is
 * scripted only. Read it through `companionApiUrl()`, which is what the services module must use.
 */
export const COMPANION_API_URL: string | null = normaliseUrl(apiUrl);

/** `EXPO_PUBLIC_E2E=1` freezes idle animation, uses static poses and exposes no extra data. */
export const IS_E2E: boolean = process.env.EXPO_PUBLIC_E2E === '1';

/**
 * localStorage keys honoured ONLY when IS_E2E is true, through which a Playwright test steers what cannot be
 * reached from the page otherwise. Not under `dl/`, so "erase everything" leaves them alone.
 *   ageSignal        what the WEB AgeSignal adapter answers in an E2E build: 'adult' | 'under_18' | 'unknown' |
 *                    'not_required' (R-AGE-1: "on web it always returns 'not_required' (e2e uses a fake)").
 *                    native-track's `ageSignal.web.ts` reads it, afresh on every `read()`; no other module
 *                    does, the shell does not wrap the port, and the in-memory test fake ignores it.
 *   companionApiUrl  base URL of the mock AI server for the specs that need one (12.9: "no request is sent",
 *                    `crisis-40-turns.spec.ts`), so ONE export serves the scripted and the mock-AI specs.
 */
export const E2E_OVERRIDE_KEYS = { ageSignal: 'e2e/age-signal', companionApiUrl: 'e2e/companion-api-url' } as const;

/** Reads an E2E override; null outside an E2E build, off the web, or when the key is not set. Never throws. */
export function readE2eOverride(key: (typeof E2E_OVERRIDE_KEYS)[keyof typeof E2E_OVERRIDE_KEYS]): string | null {
  if (!IS_E2E) return null;
  try {
    const storage = (globalThis as { localStorage?: { getItem(name: string): string | null } }).localStorage;
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/**
 * The proxy base URL in force: the build variable, or in an E2E build the override a test stored under
 * `E2E_OVERRIDE_KEYS.companionApiUrl`. Call it at the moment of use (the override can change between page
 * loads); null => scripted only, and no request of any kind is made to a proxy.
 */
export function companionApiUrl(): string | null {
  return normaliseUrl(readE2eOverride(E2E_OVERRIDE_KEYS.companionApiUrl)) ?? COMPANION_API_URL;
}

/**
 * The one jurisdiction an E2E build always treats as being on the age-signal-required list (R-AGE-1), whatever
 * the bundled counsel-maintained `age-signal-required.json` holds (it may ship empty). The state module ORs
 * `e2eAgeSignalRequired(region)` into `safetyRules.ageSignalRequired(region)`, so the required spec "a fake
 * AgeSignal of under_18 with an adult date of birth fails the gate" (12.9) has a region to declare.
 * It names no legal conclusion and has no effect in any other build.
 */
export const E2E_AGE_SIGNAL_REGION = { country: 'US', subRegion: 'US-UT' } as const;
export function e2eAgeSignalRequired(region: { country: string; subRegion: string | null }): boolean {
  return IS_E2E && region.country === E2E_AGE_SIGNAL_REGION.country && region.subRegion === E2E_AGE_SIGNAL_REGION.subRegion;
}
