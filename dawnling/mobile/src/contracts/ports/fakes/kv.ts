// In-memory fakes for KV and SecureKV. They hold plaintext: sealing belongs to the real adapter.
import { KvError } from '../platform';
import type { KV, KvErrorCode, SecureKV } from '../platform';

export interface FakeKV extends KV {
  /** Direct access for assertions and for seeding a test. */
  readonly data: Map<string, string>;
  /** The next `count` writes (setItem, moveItem) reject with this error and change nothing. */
  failWrites(code: KvErrorCode, count?: number): void;
  /** Reads of this key reject with `KvError('unreadable')`, as a value sealed with a lost key would. */
  makeUnreadable(key: string): void;
  /** Total size of keys and values in UTF-16 code units; `setItem` rejects with 'quota' above `quota`. */
  setQuota(quota: number | null): void;
  /** Every `setItem` call in order, for "one KV.setItem per batch" assertions (R-LOG-2). */
  readonly writes: { key: string; bytes: number }[];
}

export function createFakeKV(initial: Record<string, string> = {}): FakeKV {
  const data = new Map<string, string>(Object.entries(initial));
  const unreadable = new Set<string>();
  const writes: { key: string; bytes: number }[] = [];
  let failing: { code: KvErrorCode; left: number } | null = null;
  let quota: number | null = null;

  const checkWrite = (key: string): void => {
    if (failing !== null && failing.left > 0) {
      failing.left -= 1;
      throw new KvError(failing.code, key);
    }
  };
  const sizeWith = (key: string, value: string): number => {
    let total = 0;
    for (const [k, v] of data) if (k !== key) total += k.length + v.length;
    return total + key.length + value.length;
  };

  return {
    data,
    writes,
    async getItem(key) {
      if (unreadable.has(key)) throw new KvError('unreadable', key);
      return data.get(key) ?? null;
    },
    async setItem(key, value) {
      checkWrite(key);
      if (quota !== null && sizeWith(key, value) > quota) throw new KvError('quota', key);
      data.set(key, value);
      unreadable.delete(key);
      writes.push({ key, bytes: value.length });
    },
    async removeItem(key) {
      data.delete(key);
      unreadable.delete(key);
    },
    async keys(prefix = '') {
      return [...data.keys()].filter((key) => key.startsWith(prefix)).sort();
    },
    async moveItem(fromKey, toKey) {
      const value = data.get(fromKey);
      if (value === undefined) return;
      checkWrite(toKey);
      data.set(toKey, value);
      data.delete(fromKey);
      if (unreadable.delete(fromKey)) unreadable.add(toKey);
    },
    failWrites(code, count = 1) {
      failing = { code, left: count };
    },
    makeUnreadable(key) {
      unreadable.add(key);
    },
    setQuota(next) {
      quota = next;
    },
  };
}

export interface FakeSecureKV extends SecureKV {
  readonly data: Map<string, string>;
}

/** `secure: false` imitates the web shim, which the UI must label as non-secure. */
export function createFakeSecureKV(options: { secure?: boolean; initial?: Record<string, string> } = {}): FakeSecureKV {
  const data = new Map<string, string>(Object.entries(options.initial ?? {}));
  return {
    secure: options.secure ?? true,
    data,
    async getItem(key) {
      return data.get(key) ?? null;
    },
    async setItem(key, value) {
      data.set(key, value);
    },
    async deleteItem(key) {
      data.delete(key);
    },
  };
}
