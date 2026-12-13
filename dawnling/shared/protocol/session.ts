// Wire protocol, part 7a: `GET /v1/challenge` and `POST /v1/session` (spec 9.6, 12.7 Auth).
// Both are called only after AI consent has been granted.
import { z } from 'zod';

import { IsoInstantStringSchema, WIRE_LIMITS } from './common.ts';

export const PLATFORMS = ['ios', 'android', 'web'] as const;
export const PlatformSchema = z.enum(PLATFORMS);
export type Platform = z.infer<typeof PlatformSchema>;

/** `installId`: 32 random bytes held in SecureStore, sent as base64url without padding (43 characters). */
export const INSTALL_ID_BYTES = 32;
export const INSTALL_ID_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export const ChallengeResponseSchema = z.object({
  challengeId: z.string().min(1).max(WIRE_LIMITS.idMaxChars),
  nonce: z.string().min(1).max(512),
  expiresAt: IsoInstantStringSchema,
});
export type ChallengeResponse = z.infer<typeof ChallengeResponseSchema>;

export const SessionRequestSchema = z.strictObject({
  installId: z.string().regex(INSTALL_ID_PATTERN),
  platform: PlatformSchema,
  challengeId: z.string().min(1).max(WIRE_LIMITS.idMaxChars),
  // The platform's attestation of `nonce` (App Attest / Play Integrity), as the opaque string the native
  // bridge returns. null = no attestation available (web, dev client): accepted only with DEV_ALLOW_UNATTESTED.
  attestation: z.string().min(1).max(16_384).nullable(),
});
export type SessionRequest = z.infer<typeof SessionRequestSchema>;

/** JWT (HS256), valid for at most 24 hours. The device treats `token` as opaque. */
export const SESSION_MAX_HOURS = 24;
export const SessionResponseSchema = z.object({ token: z.string().min(1), expiresAt: IsoInstantStringSchema });
export type SessionResponse = z.infer<typeof SessionResponseSchema>;

/**
 * Claims the server puts in the token (server-side only). `sub` is the HMAC of the install id (the
 * "install hash" of the turn signature); `att` says how the session was attested.
 */
export const SessionClaimsSchema = z.object({
  sub: z.string().min(1),
  plat: PlatformSchema,
  att: z.enum(['app_attest', 'play_integrity', 'none']),
});
export type SessionClaims = z.infer<typeof SessionClaimsSchema>;
