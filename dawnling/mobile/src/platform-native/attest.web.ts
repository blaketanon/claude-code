// Attestation bridge, web build. Spec 12.4: "Unavailable -> dev bypass only".
//
// A browser has no App Attest or Play Integrity, so this is the whole implementation and it stays as it
// is: never available, never an attestation. `SessionRequest.attestation` is null on web, and a proxy
// gives a web build a token only through its development bypass.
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
