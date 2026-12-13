// The three native-track ports (spec 12.4, 12.10), bound once and handed to `createPlatformPorts` by the
// composition root: `createPlatformPorts({ clock, native: nativePorts })`.
//
// Each bridge is two files. Metro resolves `./attest` to `attest.web.ts` for a web bundle and to
// `attest.ts` for iOS and Android, so this file is the same on every platform and the web bundle never
// contains native code. TypeScript and Jest resolve the default file; a test of a web adapter imports it
// by file name (`../attest.web`).
//
// Wave 1: every bridge is a stub that is safe to ship to nobody. Attestation is unavailable, the widget
// bridge does nothing, and the age signal answers 'not_required' on web and 'unknown' elsewhere. The real
// bridges replace the default files in wave 5; this file and the `.web.ts` files stay as they are.
//
// The shell does not wrap these ports. In an E2E web build the registered age signal is itself the fake a
// Playwright spec steers (`ageSignal.web.ts`; see `AgeSignal` in contracts/ports/platform.ts).
import type { NativePorts } from '@/contracts';

import { createAgeSignal } from './ageSignal';
import { createAttest } from './attest';
import { createWidget } from './widget';

export const nativePorts: NativePorts = Object.freeze({
  attest: createAttest(),
  widget: createWidget(),
  ageSignal: createAgeSignal(),
});
