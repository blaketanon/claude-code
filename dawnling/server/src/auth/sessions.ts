// Sessions (spec 12.7 Auth; 9.9 "Install rotation"):
//
//   installId -> GET /v1/challenge -> attestation -> POST /v1/session -> JWT.
//
// What the store holds, all under the install hash (never the install id) and all expiring:
//   live:{installHash}   { jti, exp, key }: the ONE token that is live for the install. A new session
//                        replaces it, so an older token stops working. `key` is the hashed attested key id.
//   att:{keyHash}        the install hash an attested key last opened a session for.
//   rev:{installHash}    set for 24 hours when the same attested key shows up with a new install id.
//
// Install rotation. Attestation proves a genuine app, not a stable device, so a new install id must not
// buy a new allowance. When an attested key presents a different install id than before:
//   - the old install is revoked for 24 hours: its token dies and it cannot open a session;
//   - today's counters move to the new install (`Limits.transferInstall`), so the new id continues from
//     the old id's usage instead of from zero.
//
// Erasing (`DELETE /v1/device`) must not buy a new allowance either. `erase` deletes everything keyed to
// the install hash, and for an attested install the day's numbers first move to a tombstone under the
// hashed attested key (`Limits.retireInstall`). The next session that key opens today, under the same
// install id or a new one, starts from them (`Limits.resumeInstall`).
//
// Everything `open` and `erase` do for one attested key runs under a per-key lock: without it, two
// session requests of one key arriving together would each see the same "previous install", and only one
// of the two new installs would inherit its counters.
//
// With the development bypass there is no attested key; the bound is then one live token per install,
// and an erase starts over.
import type { Env } from '../env.ts';
import type { SessionRequest } from '../generated/protocol/session.ts';
import type { Limits } from '../limits/installLimits.ts';
import { KeyedMutex } from '../limits/mutex.ts';
import type { JsonValue, Store } from '../store/types.ts';
import { createAttestationPolicy, isAttestationAcceptable } from './attestation.ts';
import type { AttestationVerifiers } from './attestation.ts';
import { redeemChallenge } from './challenge.ts';
import { hmacSha256Base64Url } from './encoding.ts';
import { issueSessionToken, verifySessionToken } from './token.ts';
import type { VerifiedSession } from './token.ts';

/** How long a rotated-away install stays revoked (9.9). */
export const ROTATION_REVOCATION_SEC = 24 * 60 * 60;
/** How long an attested key is remembered without a new session. */
const ATTESTED_KEY_TTL_SEC = 30 * 24 * 60 * 60;

/** `sub` of the session token: base64url HMAC-SHA256(INSTALL_HMAC_KEY, install id). The "install hash". */
export function installHashOf(installHmacKey: Uint8Array, installId: string): Promise<string> {
  return hmacSha256Base64Url(installHmacKey, `dawnling/install/v1|${installId}`);
}

export const sessionKeys = {
  live: (installHash: string): string => `live:${installHash}`,
  attestedKey: (keyHash: string): string => `att:${keyHash}`,
  revoked: (installHash: string): string => `rev:${installHash}`,
} as const;

export type OpenedSession =
  | { ok: true; token: string; expiresAt: string; session: VerifiedSession }
  /** Unknown, expired or reused challenge; failed or missing attestation; a revoked install. One answer for all. */
  | { ok: false };

export interface Sessions {
  /** `POST /v1/session`. */
  open(request: SessionRequest): Promise<OpenedSession>;
  /** Verifies a bearer token and that it is the live, unrevoked token of its install. null = 401. */
  authenticate(token: string): Promise<VerifiedSession | null>;
  /**
   * `DELETE /v1/device`: drops the install's counters and forgets its session state. Its token stops
   * working. For an attested install the day's numbers are kept under the attested key, without the
   * install hash, until the day ends.
   */
  erase(installHash: string): Promise<void>;
}

export interface SessionsDeps {
  env: Pick<Env, 'tokenSigningKey' | 'installHmacKey' | 'sessionTtlSec' | 'devAllowUnattested' | 'nodeEnv'>;
  store: Store;
  limits: Pick<Limits, 'transferInstall' | 'dropInstall' | 'retireInstall' | 'resumeInstall'>;
  verifiers?: AttestationVerifiers;
  /** Milliseconds since the epoch. */
  now?: () => number;
}

interface LiveRecord {
  jti: string;
  exp: number;
  key: string | null;
}

function readLive(value: JsonValue | null): LiveRecord | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const { jti, exp, key } = value;
  if (typeof jti !== 'string' || typeof exp !== 'number') return null;
  return { jti, exp, key: typeof key === 'string' ? key : null };
}

export function createSessions(deps: SessionsDeps): Sessions {
  const { env, store } = deps;
  const now = deps.now ?? (() => Date.now());
  const tokenDeps = { key: env.tokenSigningKey, now };
  const attestation = createAttestationPolicy({ env, verifiers: deps.verifiers });
  /** One lock per hashed attested key. */
  const keyLock = new KeyedMutex();

  return {
    async open(request) {
      const challenge = await redeemChallenge({ key: env.tokenSigningKey, now, store }, request.challengeId);
      if (!challenge.ok) return { ok: false };

      const decision = await attestation.decide({ platform: request.platform, attestation: request.attestation, nonce: challenge.nonce });
      if (!decision.ok) return { ok: false };

      const installHash = await installHashOf(env.installHmacKey, request.installId);
      const keyHash =
        decision.keyId === null ? null : await hmacSha256Base64Url(env.installHmacKey, `dawnling/attested-key/v1|${decision.att}|${decision.keyId}`);

      const grant = async (): Promise<OpenedSession> => {
        if ((await store.get(sessionKeys.revoked(installHash))) !== null) return { ok: false };

        if (keyHash !== null) {
          const previous = await store.get(sessionKeys.attestedKey(keyHash));
          if (typeof previous === 'string' && previous !== installHash) {
            await store.put(sessionKeys.revoked(previous), 1, { ttlSec: ROTATION_REVOCATION_SEC });
            await store.del(sessionKeys.live(previous));
            await deps.limits.transferInstall(previous, installHash);
          }
          // An install this key erased earlier today left its numbers behind: carry on from them.
          await deps.limits.resumeInstall(keyHash, installHash);
          await store.put(sessionKeys.attestedKey(keyHash), installHash, { ttlSec: ATTESTED_KEY_TTL_SEC });
        }

        const issued = await issueSessionToken(tokenDeps, { installHash, platform: request.platform, att: decision.att }, env.sessionTtlSec);
        const lifetimeSec = Math.max(1, issued.expiresAt - Math.floor(now() / 1000));
        const live: LiveRecord = { jti: issued.tokenId, exp: issued.expiresAt, key: keyHash };
        await store.put(sessionKeys.live(installHash), { ...live }, { ttlSec: lifetimeSec + 60 });

        const { token, ...session } = issued;
        return { ok: true, token, expiresAt: new Date(issued.expiresAt * 1000).toISOString(), session };
      };

      return keyHash === null ? grant() : keyLock.run(keyHash, grant);
    },

    async authenticate(token) {
      const session = await verifySessionToken(tokenDeps, token);
      if (session === null) return null;
      if (!isAttestationAcceptable(session.att, env)) return null;
      if ((await store.get(sessionKeys.revoked(session.installHash))) !== null) return null;
      const live = readLive(await store.get(sessionKeys.live(session.installHash)));
      if (live === null || live.jti !== session.tokenId) return null;
      return session;
    },

    async erase(installHash) {
      /** No attested key behind the install (the development bypass, or it was rotated away): nothing is kept. */
      const forget = async (): Promise<void> => {
        await deps.limits.dropInstall(installHash);
        await store.del(sessionKeys.live(installHash));
      };

      const keyHash = readLive(await store.get(sessionKeys.live(installHash)))?.key ?? null;
      if (keyHash === null) return forget();

      await keyLock.run(keyHash, async () => {
        // Read again under the lock: a session request of the same key may have rotated this install away
        // in the meantime, and its counters then already belong to the new install.
        const live = readLive(await store.get(sessionKeys.live(installHash)));
        if (live === null || live.key !== keyHash) return forget();

        await deps.limits.retireInstall(installHash, keyHash);
        const keys = [sessionKeys.live(installHash)];
        if ((await store.get(sessionKeys.attestedKey(keyHash))) === installHash) keys.push(sessionKeys.attestedKey(keyHash));
        await store.del(keys);
      });
    },
  };
}
