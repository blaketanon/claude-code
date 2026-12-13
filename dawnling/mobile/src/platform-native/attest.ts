// Attestation bridge, default build (iOS and Android). Spec 12.4, 12.10; feature V34.
//
// WAVE-1 STUB. The real bridge (App Attest / Play Integrity through @expo/app-integrity) is written and
// checked on devices in wave 5 (gate G7b). Until then this fails safe: attestation is reported as
// unavailable and nothing is ever attested, so `SessionRequest.attestation` is null and the proxy issues a
// token only where its development bypass allows one (12.4: "Unavailable -> dev bypass only").
//
// It never returns a made-up string. A stub that looked like an attestation would hide that the real
// module is missing, and the only server that could accept it is one that is not checking.
//
// Metro picks `attest.web.ts` on web and this file everywhere else. Both export the same names.
import type { Attest } from '@/contracts';

export function createAttest(): Attest {
  return {
    async isAvailable() {
      return false;
    },
    async attest() {
      return null;
    },
  };
}
