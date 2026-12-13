// Platform age-signal bridge, default build (iOS and Android). Spec 10.10 (R-AGE-1, R-AGE-2), 12.4; feature V35.
//
// WAVE-1 STUB. The real bridge to the platform's age-range signal is written and checked on devices in
// wave 5 (gate G7a: no real user in a listed state before it works; the platform API names are
// [UNVERIFIED] in the spec).
//
// The caller checks the bundled age-signal-required list and reads this port ONLY for a jurisdiction that
// is on it (R-AGE-1). So a read here means "the law of this place asks for the platform's signal", and
// with no native module the one truthful answer is 'unknown': no signal could be read.
//   - never 'adult': nothing was read, and a stub must not vouch for anyone's age;
//   - never 'not_required': that is the answer for a jurisdiction off the list, which the caller gives
//     without calling the port at all;
//   - 'unknown' is recorded in `dl/gate.platformSignal`, and counsel's rule for that jurisdiction (allow
//     with the typed gate, or block) is applied from the same bundled list at the age gate (R-AGE-2); read
//     again at a later app start it is only recorded (contracts README, decision 27).
// The contracts record both halves on `AgeSignal` in contracts/ports/platform.ts: the caller checks the
// list, and this stub answers 'unknown'. It reads no end-to-end override: that is the web adapter's alone.
//
// Metro picks `ageSignal.web.ts` on web and this file everywhere else. Both export the same names.
import type { AgeSignal } from '@/contracts';

export function createAgeSignal(): AgeSignal {
  return {
    async read() {
      return 'unknown';
    },
  };
}
