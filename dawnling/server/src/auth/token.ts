// The session token (spec 12.7 Auth): a JWT signed with HS256 (`jose`), valid for at most 24 hours.
// `sub` is the install hash (the HMAC of the install id); `plat` and `att` are the two custom claims.
// The device treats the token as opaque.
//
// Verification accepts HS256 only, and requires this server's issuer and audience, an expiry, an
// issue time no more than 24 hours ago, a lifetime of at most 24 hours, a token id and the three claims
// of `SessionClaimsSchema`. Every failure is the same `null`: the caller answers 401 and learns nothing
// about why.
import { SignJWT, jwtVerify } from 'jose';

import { SESSION_MAX_HOURS, SessionClaimsSchema } from '../generated/protocol/session.ts';
import type { Platform, SessionClaims } from '../generated/protocol/session.ts';
import { randomId } from './encoding.ts';

export const SESSION_ISSUER = 'dawnling-proxy';
export const SESSION_AUDIENCE = 'dawnling-app';
export const SESSION_ALGORITHM = 'HS256';
export const SESSION_MAX_SEC = SESSION_MAX_HOURS * 60 * 60;

export interface SessionGrant {
  /** The token's `sub`. */
  installHash: string;
  platform: Platform;
  att: SessionClaims['att'];
}

export interface VerifiedSession extends SessionGrant {
  /** The token's `jti`: one live token per attested key (9.9). */
  tokenId: string;
  /** Seconds since the epoch. */
  issuedAt: number;
  expiresAt: number;
}

export interface IssuedSession extends VerifiedSession {
  token: string;
}

export interface TokenDeps {
  /** TOKEN_SIGNING_KEY: at least 32 bytes. */
  key: Uint8Array;
  /** Milliseconds since the epoch. */
  now: () => number;
}

export async function issueSessionToken(deps: TokenDeps, grant: SessionGrant, ttlSec: number): Promise<IssuedSession> {
  const issuedAt = Math.floor(deps.now() / 1000);
  const expiresAt = issuedAt + Math.min(Math.max(1, Math.floor(ttlSec)), SESSION_MAX_SEC);
  const tokenId = randomId(16);
  const claims: Omit<SessionClaims, 'sub'> = { plat: grant.platform, att: grant.att };
  const token = await new SignJWT(claims)
    .setProtectedHeader({ alg: SESSION_ALGORITHM, typ: 'JWT' })
    .setSubject(grant.installHash)
    .setIssuer(SESSION_ISSUER)
    .setAudience(SESSION_AUDIENCE)
    .setJti(tokenId)
    .setIssuedAt(issuedAt)
    .setExpirationTime(expiresAt)
    .sign(deps.key);
  return { ...grant, token, tokenId, issuedAt, expiresAt };
}

export async function verifySessionToken(deps: TokenDeps, token: string): Promise<VerifiedSession | null> {
  if (typeof token !== 'string' || token.length === 0 || token.length > 4096) return null;
  try {
    const { payload } = await jwtVerify(token, deps.key, {
      algorithms: [SESSION_ALGORITHM],
      issuer: SESSION_ISSUER,
      audience: SESSION_AUDIENCE,
      currentDate: new Date(deps.now()),
      maxTokenAge: SESSION_MAX_SEC,
      clockTolerance: 0,
      requiredClaims: ['sub', 'exp', 'iat', 'jti'],
    });
    const claims = SessionClaimsSchema.safeParse(payload);
    if (!claims.success) return null;
    const { exp, iat, jti } = payload;
    if (typeof exp !== 'number' || typeof iat !== 'number' || typeof jti !== 'string' || jti === '') return null;
    if (exp - iat > SESSION_MAX_SEC || exp <= iat) return null;
    return {
      installHash: claims.data.sub,
      platform: claims.data.plat,
      att: claims.data.att,
      tokenId: jti,
      issuedAt: iat,
      expiresAt: exp,
    };
  } catch {
    return null;
  }
}
