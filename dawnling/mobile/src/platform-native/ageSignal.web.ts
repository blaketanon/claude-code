// Platform age-signal bridge, web build. Spec 10.10 (R-AGE-1), 12.4.
//
// R-AGE-1: "On web it always returns 'not_required' (e2e uses a fake)". A browser has no platform
// age-range signal, so every build that can reach a user answers 'not_required' and nothing else.
//
// The fake for end-to-end tests lives here too, because one web export has to serve every Playwright spec
// (contracts/env.ts): in a build made with EXPO_PUBLIC_E2E=1, and only there, a test can store one of the
// four values under `E2E_OVERRIDE_KEYS.ageSignal` and `read()` answers it, so "a platform signal of
// under_18 fails the gate" (R-AGE-2) can be checked on web. `readE2eOverride` answers null in any other
// build, whatever is in localStorage. A stored value that is not one of the four is ignored.
import type { AgeSignal } from '@/contracts';
import { E2E_OVERRIDE_KEYS, readE2eOverride } from '@/contracts/env';
import { AgeSignalValueSchema } from '@/contracts/schemas';

export interface WebAgeSignalOptions {
  /**
   * The end-to-end override as stored, or null when there is none. Defaults to the contracts reader, which
   * answers null outside an E2E build. Tests pass their own.
   */
  readOverride?: () => string | null;
}

const readStoredOverride = (): string | null => readE2eOverride(E2E_OVERRIDE_KEYS.ageSignal);

export function createAgeSignal(options: WebAgeSignalOptions = {}): AgeSignal {
  const readOverride = options.readOverride ?? readStoredOverride;
  return {
    async read() {
      let stored: string | null = null;
      try {
        stored = readOverride();
      } catch {
        // A reader that fails is the same as no override: the port never rejects.
      }
      const override = AgeSignalValueSchema.safeParse(stored);
      return override.success ? override.data : 'not_required';
    },
  };
}
