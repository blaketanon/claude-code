// Auth (spec 12.7): install id -> challenge -> attestation -> session JWT, and the turn signature.
export { createAttestationPolicy, devBypassAllowed, isAttestationAcceptable } from './attestation.ts';
export type {
  AttestationDecision,
  AttestationEvidence,
  AttestationKind,
  AttestationPolicy,
  AttestationVerdict,
  AttestationVerifier,
  AttestationVerifiers,
  PlatformAttestation,
} from './attestation.ts';
export { issueChallenge, redeemChallenge } from './challenge.ts';
export type { ChallengeDeps, RedeemedChallenge } from './challenge.ts';
export { bearerToken, requireSession, sessionOf } from './middleware.ts';
export { createSessions, installHashOf, MAX_ATTESTED_KEYS_PER_INSTALL, ROTATION_REVOCATION_SEC, sessionKeys } from './sessions.ts';
export type { OpenedSession, Sessions, SessionsDeps } from './sessions.ts';
export { issueSessionToken, SESSION_ALGORITHM, SESSION_AUDIENCE, SESSION_ISSUER, SESSION_MAX_SEC, verifySessionToken } from './token.ts';
export type { IssuedSession, SessionGrant, TokenDeps, VerifiedSession } from './token.ts';
export { hasSignableIds, signTurn, verifyTurn } from './turnSignature.ts';
export type { SignableTurn } from './turnSignature.ts';
