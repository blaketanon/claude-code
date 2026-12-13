// A per-key lock for read-modify-write sequences on the Store. Within one process it makes such a sequence
// atomic even though every Store call is awaited. Two users:
//   - `installLimits.ts`, one lock per install: the day's counters are read, checked and counted as one step;
//   - `auth/sessions.ts`, one lock per attested key: two session requests of the same key (or a session
//     request and an erase) cannot both act on the state the other is about to change.
// It does not help across processes: more than one instance needs a shared Store with its own atomic
// operations (12.7).

export class KeyedMutex {
  readonly #tails = new Map<string, Promise<void>>();

  /** Runs `task` after every earlier task for `key` has settled. */
  async run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.#tails.get(key) ?? Promise.resolve();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => gate);
    this.#tails.set(key, tail);
    await previous;
    try {
      return await task();
    } finally {
      release();
      if (this.#tails.get(key) === tail) this.#tails.delete(key);
    }
  }

  /** Keys with a task running or waiting. */
  size(): number {
    return this.#tails.size;
  }
}
