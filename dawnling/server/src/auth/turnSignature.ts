// Turn signatures (spec 9.6): `sig` = base64url(HMAC-SHA256(TURN_SIGNING_KEY, installHash | replyId |
// sha256(line) | origin | cardIds.join(','))). The string that is signed is built by the protocol's
// `turnSignatureInput`, the one place every signer and verifier shares.
//
// server-core needs verification for `POST /v1/report` (a reported line is stored as verified or not).
// The companion route uses the same two functions to sign replies and to drop replayed turns whose
// signature fails.
import { turnSignatureInput } from '../generated/protocol/companion.ts';
import type { ReplyOrigin } from '../generated/protocol/companion.ts';
import { hmacSha256Base64Url, sha256Hex, verifyHmacSha256Base64Url } from './encoding.ts';

export interface SignableTurn {
  /** The token's `sub`. A turn signed for one install does not verify for another. */
  installHash: string;
  replyId: string;
  /** EXACTLY the line as sent: the turn's wireText, placeholders unresolved, nothing trimmed. */
  line: string;
  origin: ReplyOrigin;
  cardIds: readonly string[];
}

async function signatureInput(turn: SignableTurn): Promise<string> {
  return turnSignatureInput({
    installHash: turn.installHash,
    replyId: turn.replyId,
    lineSha256Hex: await sha256Hex(turn.line),
    origin: turn.origin,
    cardIds: turn.cardIds,
  });
}

export async function signTurn(turnSigningKey: Uint8Array, turn: SignableTurn): Promise<string> {
  return hmacSha256Base64Url(turnSigningKey, await signatureInput(turn));
}

/** Constant-time check. False for a malformed signature as well as a wrong one. */
export async function verifyTurn(turnSigningKey: Uint8Array, turn: SignableTurn, sig: string): Promise<boolean> {
  return verifyHmacSha256Base64Url(turnSigningKey, await signatureInput(turn), sig);
}
