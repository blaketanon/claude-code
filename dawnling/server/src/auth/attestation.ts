// Attestation (spec 12.7 Auth, 9.9 "Production bypass").
//
// Verifying an App Attest or Play Integrity statement is native-track work (wave 5) and is not in this
// module. What is here is the seam and the policy around it:
//
//   - `AttestationVerifier` is the interface a real verifier implements, one per platform;
//   - with no verifier for a platform, or no attestation in the request (the web build cannot attest),
//     a session is granted ONLY through the development bypass: DEV_ALLOW_UNATTESTED=1 and
//     NODE_ENV other than production. `env.ts` already refuses to start with that flag in production;
//     the check is repeated here so the bypass cannot work even if an `Env` is built by hand;
//   - a verifier that rejects, throws or answers for the wrong platform fails the request. An attestation
//     that was presented and failed is never rescued by the bypass.
//
// Until real verifiers are registered, a production server therefore issues no sessions and the app uses
// the scripted companion.
import type { Env } from '../env.ts';
import type { Platform, SessionClaims } from '../generated/protocol/session.ts';

export type AttestationKind = SessionClaims['att'];
export type PlatformAttestation = Exclude<AttestationKind, 'none'>;

export interface AttestationEvidence {
  platform: Platform;
  /** The opaque string the native bridge returned for `nonce`. */
  attestation: string;
  /** The nonce of the redeemed challenge. The statement must cover exactly this value. */
  nonce: string;
}

export type AttestationVerdict =
  | {
      ok: true;
      att: PlatformAttestation;
      /**
       * The attested key id: stable for one app installation on one device. Used only to bound install
       * rotation (9.9); it is stored as a keyed hash.
       */
      keyId: string;
    }
  | { ok: false };

export interface AttestationVerifier {
  verify(evidence: AttestationEvidence): Promise<AttestationVerdict>;
}

/** One verifier per attesting platform. The web platform has none by design. */
export interface AttestationVerifiers {
  ios?: AttestationVerifier;
  android?: AttestationVerifier;
}

const EXPECTED_KIND: Record<'ios' | 'android', PlatformAttestation> = { ios: 'app_attest', android: 'play_integrity' };

export type AttestationDecision = { ok: true; att: AttestationKind; keyId: string | null } | { ok: false };

/** The development bypass: DEV_ALLOW_UNATTESTED is set and this is not production. */
export function devBypassAllowed(env: Pick<Env, 'devAllowUnattested' | 'nodeEnv'>): boolean {
  return env.devAllowUnattested && env.nodeEnv !== 'production';
}

/**
 * 9.8 step 2, "attestation claim acceptable for the environment": an attested session always is; an
 * unattested one (`att: 'none'`) only where the development bypass is allowed.
 */
export function isAttestationAcceptable(att: AttestationKind, env: Pick<Env, 'devAllowUnattested' | 'nodeEnv'>): boolean {
  return att !== 'none' || devBypassAllowed(env);
}

export interface AttestationPolicy {
  decide(input: { platform: Platform; attestation: string | null; nonce: string }): Promise<AttestationDecision>;
}

export function createAttestationPolicy(deps: {
  env: Pick<Env, 'devAllowUnattested' | 'nodeEnv'>;
  verifiers?: AttestationVerifiers;
}): AttestationPolicy {
  const verifiers = deps.verifiers ?? {};
  return {
    async decide({ platform, attestation, nonce }) {
      const verifier = platform === 'web' ? undefined : verifiers[platform];
      if (platform !== 'web' && verifier !== undefined && attestation !== null) {
        let verdict: AttestationVerdict;
        try {
          verdict = await verifier.verify({ platform, attestation, nonce });
        } catch {
          return { ok: false };
        }
        if (!verdict.ok || verdict.att !== EXPECTED_KIND[platform]) return { ok: false };
        if (typeof verdict.keyId !== 'string' || verdict.keyId === '') return { ok: false };
        return { ok: true, att: verdict.att, keyId: verdict.keyId };
      }
      return devBypassAllowed(deps.env) ? { ok: true, att: 'none', keyId: null } : { ok: false };
    },
  };
}
