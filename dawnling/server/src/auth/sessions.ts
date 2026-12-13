// Sessions (spec 12.7 Auth; 9.9 "Install rotation"):
//
//   installId -> GET /v1/challenge -> attestation -> POST /v1/session -> JWT.
//
// What the store holds, all under the install hash (never the install id) and all expiring:
//   live:{installHash}   { jti, exp, key }: the ONE token that is live for the install. A new session
//                        replaces it, so an older token stops working. `key` is the hashed attested key id.
//   att:{keyHash}        the install hash an attested key last opened a session for.
//   ak:{installHash}     the hashed attested keys whose `att:` record points at the install (see "Erasing").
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
// Erasing also has to forget every `att:` record whose VALUE is the install hash. Nothing stops one
// install id from being attested under more than one key over time (a stored install id may outlive the
// attestation key it was first presented with; whether and when a platform does that is native-track
// knowledge, not established here), and the Store cannot be searched by value, so `ak:{installHash}`
// lists the keys to look at. It lives as long as the `att:` records it lists, loses a key when that key
// rotates to another install, and is deleted with them by `erase`.
//
// Everything `open` and `erase` do for one attested key runs under a per-key lock: without it, two
// session requests of one key arriving together would each see the same "previous install", and only one
// of the two new installs would inherit its counters. The records that name one install are written and
// erased under a per-install lock inside it, because two keys can act on the same install id at once.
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
/**
 * How many attested keys are remembered for one install id. An install normally has one; past this bound
 * the oldest is forgotten (its `att:` record goes with it), so the list cannot grow without limit.
 */
export const MAX_ATTESTED_KEYS_PER_INSTALL = 8;

/** `sub` of the session token: base64url HMAC-SHA256(INSTALL_HMAC_KEY, install id). The "install hash". */
export function installHashOf(installHmacKey: Uint8Array, installId: string): Promise<string> {
  return hmacSha256Base64Url(installHmacKey, `dawnling/install/v1|${installId}`);
}

export const sessionKeys = {
  live: (installHash: string): string => `live:${installHash}`,
  attestedKey: (keyHash: string): string => `att:${keyHash}`,
  /** The hashed attested keys whose `att:` record points at the install: what `erase` has to forget. */
  attestedKeysOf: (installHash: string): string => `ak:${installHash}`,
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

function readKeyList(value: JsonValue | null): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

export function createSessions(deps: SessionsDeps): Sessions {
  const { env, store } = deps;
  const now = deps.now ?? (() => Date.now());
  const tokenDeps = { key: env.tokenSigningKey, now };
  const attestation = createAttestationPolicy({ env, verifiers: deps.verifiers });
  /** One lock per hashed attested key. */
  const keyLock = new KeyedMutex();
  /**
   * One lock per install hash, for the records that name the install (`live:`, `ak:` and the `att:` records
   * that point at it). Two attested keys can act on one install id at once, each under its own key lock;
   * this lock makes "write them" and "erase them" whole steps. It is taken inside a key lock or alone,
   * never the other way round, and never two at a time.
   */
  const installLock = new KeyedMutex();

  /**
   * Points `att:{keyHash}` at the install and lists the key under the install, newest last. Runs under the
   * install lock.
   */
  async function pointKeyAt(installHash: string, keyHash: string): Promise<void> {
    await store.put(sessionKeys.attestedKey(keyHash), installHash, { ttlSec: ATTESTED_KEY_TTL_SEC });
    const listed = readKeyList(await store.get(sessionKeys.attestedKeysOf(installHash))).filter((key) => key !== keyHash);
    listed.push(keyHash);
    // Past the bound the oldest keys are forgotten, and their records with them: nothing that names the
    // install may be left where `erase` can no longer find it. (Looking and deleting without that key's
    // lock is safe: whoever changes an `att:` record that points here takes this install's lock first.)
    const dropped = listed.splice(0, Math.max(0, listed.length - MAX_ATTESTED_KEYS_PER_INSTALL));
    for (const key of dropped) {
      if ((await store.get(sessionKeys.attestedKey(key))) === installHash) await store.del(sessionKeys.attestedKey(key));
    }
    // Refreshed with every session, so the list outlives each `att:` record it names.
    await store.put(sessionKeys.attestedKeysOf(installHash), listed, { ttlSec: ATTESTED_KEY_TTL_SEC });
  }

  /** `att:{keyHash}` no longer points at the install (the key rotated to another install id). */
  function unlinkKey(installHash: string, keyHash: string): Promise<void> {
    return installLock.run(installHash, async () => {
      const current = await store.get(sessionKeys.attestedKeysOf(installHash));
      if (current === null) return;
      const listed = readKeyList(current).filter((key) => key !== keyHash);
      if (listed.length === 0) await store.del(sessionKeys.attestedKeysOf(installHash));
      else await store.put(sessionKeys.attestedKeysOf(installHash), listed, { ttlSec: ATTESTED_KEY_TTL_SEC });
    });
  }

  /**
   * Erase: deletes `sessionState` (the install's own records), every `att:` record that still points at
   * the install, and the list itself, in one delete.
   */
  function forgetSessionState(installHash: string, sessionState: readonly string[]): Promise<void> {
    return installLock.run(installHash, async () => {
      const stale = new Set([...sessionState, sessionKeys.attestedKeysOf(installHash)]);
      for (const key of readKeyList(await store.get(sessionKeys.attestedKeysOf(installHash)))) {
        if ((await store.get(sessionKeys.attestedKey(key))) === installHash) stale.add(sessionKeys.attestedKey(key));
      }
      await store.del([...stale]);
    });
  }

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
            await unlinkKey(previous, keyHash);
          }
          // An install this key erased earlier today left its numbers behind: carry on from them.
          await deps.limits.resumeInstall(keyHash, installHash);
        }

        // Everything that names the install is written as one step under the install lock, so an erase of
        // the same install arriving at the same moment removes all of it or none of it.
        return installLock.run(installHash, async () => {
          if (keyHash !== null) await pointKeyAt(installHash, keyHash);

          const issued = await issueSessionToken(tokenDeps, { installHash, platform: request.platform, att: decision.att }, env.sessionTtlSec);
          const lifetimeSec = Math.max(1, issued.expiresAt - Math.floor(now() / 1000));
          const live: LiveRecord = { jti: issued.tokenId, exp: issued.expiresAt, key: keyHash };
          await store.put(sessionKeys.live(installHash), { ...live }, { ttlSec: lifetimeSec + 60 });

          const { token, ...session } = issued;
          return { ok: true, token, expiresAt: new Date(issued.expiresAt * 1000).toISOString(), session };
        });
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
        await forgetSessionState(installHash, [sessionKeys.live(installHash)]);
      };

      const keyHash = readLive(await store.get(sessionKeys.live(installHash)))?.key ?? null;
      if (keyHash === null) return forget();

      await keyLock.run(keyHash, async () => {
        // Read again under the lock: a session request of the same key may have rotated this install away
        // in the meantime, and its counters then already belong to the new install.
        const live = readLive(await store.get(sessionKeys.live(installHash)));
        if (live === null || live.key === null) return forget();

        // Normally the key whose lock is held. If the same install id opened a session under ANOTHER
        // attested key in the meantime, the numbers are parked under that key instead of being dropped: it
        // is the key the install's next session comes from, and dropping them would hand out a new
        // allowance. (Its lock is not held; carrying counters over never adds two sides up, so a session
        // request of that key running alongside cannot turn this into more allowance either.)
        await deps.limits.retireInstall(installHash, live.key);
        // The live record, and every attested key that still names this install: these two (looked at
        // directly, for records written before the `ak:` list existed) and any earlier key of the install id.
        const keys = [sessionKeys.live(installHash)];
        for (const key of new Set([keyHash, live.key])) {
          if ((await store.get(sessionKeys.attestedKey(key))) === installHash) keys.push(sessionKeys.attestedKey(key));
        }
        await forgetSessionState(installHash, keys);
      });
    },
  };
}
