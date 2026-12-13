// A hand-written token bucket (spec 9.9: 6 requests a minute per install, 12 for crisis requests).
// `takeToken` is pure: the caller keeps the state and passes the clock in. `BucketTable` keeps the states
// of many keys in the memory of this process and nowhere else.

export interface BucketConfig {
  /** Largest burst: the bucket holds this many tokens when full. */
  capacity: number;
  /** Tokens added per millisecond. */
  refillPerMs: number;
}

export interface BucketState {
  /** Tokens left; may be fractional. */
  tokens: number;
  /** When `tokens` was computed, in ms since the epoch. */
  at: number;
}

export interface BucketDecision {
  allowed: boolean;
  /** The state to keep, whether or not the request was allowed. */
  state: BucketState;
  /** 0 when allowed; otherwise how long until the request's cost is available. */
  retryAfterMs: number;
}

// Tokens and costs may be fractions, so sums of them carry rounding error. A request is allowed when it is
// short by less than a millionth of a token, and a retry time is not pushed a whole millisecond later by
// an error in its last digits.
const TOKEN_TOLERANCE = 1e-6;
const MS_TOLERANCE = 1e-9;

/** `perMinute` requests a minute, with a burst of the same size. */
export function perMinuteBucket(perMinute: number): BucketConfig {
  return { capacity: perMinute, refillPerMs: perMinute / 60_000 };
}

/**
 * Takes `cost` tokens (default 1). A missing state is a full bucket. A clock that went backwards adds
 * nothing and never removes tokens. A refused request takes nothing.
 */
export function takeToken(state: BucketState | null, now: number, config: BucketConfig, cost = 1): BucketDecision {
  const capacity = Math.max(0, config.capacity);
  const refillPerMs = Math.max(0, config.refillPerMs);
  const price = Number.isFinite(cost) && cost > 0 ? cost : 1;
  let tokens = capacity;
  if (state !== null && Number.isFinite(state.tokens) && Number.isFinite(state.at)) {
    const elapsed = Math.max(0, now - state.at);
    tokens = Math.min(capacity, Math.max(0, state.tokens) + elapsed * refillPerMs);
  }
  if (tokens + TOKEN_TOLERANCE >= price) {
    return { allowed: true, state: { tokens: Math.max(0, tokens - price), at: now }, retryAfterMs: 0 };
  }
  // A cost above the capacity can never be met, however long the caller waits.
  const reachable = refillPerMs > 0 && price <= capacity + TOKEN_TOLERANCE;
  const retryAfterMs = reachable ? Math.max(1, Math.ceil((price - tokens) / refillPerMs - MS_TOLERANCE)) : Number.MAX_SAFE_INTEGER;
  return { allowed: false, state: { tokens, at: now }, retryAfterMs };
}

/** Milliseconds for an empty bucket to fill completely: after this long a kept state can be forgotten. */
export function fullRefillMs(config: BucketConfig): number {
  return config.refillPerMs > 0 ? Math.ceil(config.capacity / config.refillPerMs) : Number.MAX_SAFE_INTEGER;
}

/**
 * The bucket states of many keys, held in memory only.
 *
 * Why not in the Store: a bucket state is rewritten on every request and carries the time of that request
 * in milliseconds. Kept in the Store it would put "this install made a request at this instant" on the
 * persistent volume (12.7 allows per-install state there as numbers only, and no request trace). A state
 * is worth at most one refill period (a minute), and the Store is single-instance anyway, so nothing is
 * lost by keeping it in the process: a restart hands every install one full bucket.
 *
 * `take` is synchronous, so two requests can never spend the same token.
 */
export class BucketTable {
  readonly #config: BucketConfig;
  readonly #forgetAfterMs: number;
  readonly #states = new Map<string, BucketState>();
  #lastSweepAt = Number.NEGATIVE_INFINITY;

  constructor(config: BucketConfig) {
    this.#config = config;
    this.#forgetAfterMs = fullRefillMs(config);
  }

  take(key: string, now: number, cost = 1): { allowed: boolean; retryAfterMs: number } {
    this.#sweepIfDue(now);
    const decision = takeToken(this.#states.get(key) ?? null, now, this.#config, cost);
    this.#states.set(key, decision.state);
    return { allowed: decision.allowed, retryAfterMs: decision.retryAfterMs };
  }

  drop(key: string): void {
    this.#states.delete(key);
  }

  /** Install rotation: the new key carries on with the old key's bucket instead of a full one. */
  move(fromKey: string, toKey: string): void {
    const state = this.#states.get(fromKey);
    if (state === undefined) return;
    this.#states.delete(fromKey);
    this.#states.set(toKey, state);
  }

  /** States held, forgotten ones included until the next sweep. */
  size(): number {
    return this.#states.size;
  }

  /** A state older than one full refill is a full bucket again: forgetting it changes nothing. */
  #sweepIfDue(now: number): void {
    if (Math.abs(now - this.#lastSweepAt) < this.#forgetAfterMs) return;
    this.#lastSweepAt = now;
    for (const [key, state] of this.#states) {
      if (now - state.at >= this.#forgetAfterMs) this.#states.delete(key);
    }
  }
}
