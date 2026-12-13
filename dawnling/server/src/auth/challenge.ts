// `GET /v1/challenge` (spec 9.6, 12.7 Auth). The device attests the `nonce` and sends the attestation with
// the `challengeId` to `POST /v1/session`.
//
// A challenge is stateless until it is used: `challengeId` carries a random part, its expiry and a MAC,
// and the nonce is derived from the same key, so issuing one writes nothing (an unauthenticated route
// should not be able to fill the store). Redeeming it records the random part until the expiry, which
// makes a challenge single-use.
import type { ChallengeResponse } from '../generated/protocol/session.ts';
import type { Store } from '../store/types.ts';
import { hmacSha256Base64Url, randomId, verifyHmacSha256Base64Url } from './encoding.ts';

const ID_CONTEXT = 'dawnling/challenge/v1';
const NONCE_CONTEXT = 'dawnling/nonce/v1';
const CHALLENGE_ID_PATTERN = /^([A-Za-z0-9_-]{22})\.(\d{10})\.([A-Za-z0-9_-]{43})$/;

export interface ChallengeDeps {
  /** TOKEN_SIGNING_KEY. Every use is domain-separated from the session token's. */
  key: Uint8Array;
  /** Milliseconds since the epoch. */
  now: () => number;
}

function nonceFor(key: Uint8Array, random: string, expSec: string): Promise<string> {
  return hmacSha256Base64Url(key, `${NONCE_CONTEXT}|${random}|${expSec}`);
}

export async function issueChallenge(deps: ChallengeDeps, ttlSec: number): Promise<ChallengeResponse> {
  const expMs = (Math.floor(deps.now() / 1000) + ttlSec) * 1000;
  const expSec = String(expMs / 1000).padStart(10, '0');
  const random = randomId(16);
  const mac = await hmacSha256Base64Url(deps.key, `${ID_CONTEXT}|${random}|${expSec}`);
  return {
    challengeId: `${random}.${expSec}.${mac}`,
    nonce: await nonceFor(deps.key, random, expSec),
    expiresAt: new Date(expMs).toISOString(),
  };
}

export type RedeemedChallenge = { ok: true; nonce: string } | { ok: false };

/**
 * Accepts a challenge once: it must be one this server issued, not expired and not used before.
 * A failed attestation still uses the challenge up; the device asks for a new one.
 */
export async function redeemChallenge(deps: ChallengeDeps & { store: Store }, challengeId: string): Promise<RedeemedChallenge> {
  const match = CHALLENGE_ID_PATTERN.exec(challengeId);
  if (match === null) return { ok: false };
  const [, random, expSec, mac] = match;
  if (random === undefined || expSec === undefined || mac === undefined) return { ok: false };
  if (!(await verifyHmacSha256Base64Url(deps.key, `${ID_CONTEXT}|${random}|${expSec}`, mac))) return { ok: false };
  const remainingMs = Number(expSec) * 1000 - deps.now();
  if (remainingMs <= 0) return { ok: false };
  const uses = await deps.store.incr(`chu:${random}`, 1, { ttlSec: Math.ceil(remainingMs / 1000) + 60 });
  if (uses !== 1) return { ok: false };
  return { ok: true, nonce: await nonceFor(deps.key, random, expSec) };
}
