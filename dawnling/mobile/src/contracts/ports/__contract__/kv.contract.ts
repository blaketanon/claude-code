// Contract suites for KV and SecureKV: call them from a test file with a factory for the implementation
// under test. The fakes run them in fakes.contract.test.ts; the real adapters run them in mobile/src/platform.
import { KvError } from '../platform';
import type { KV, SecureKV } from '../platform';

export interface KvContractOptions {
  /** A fresh, empty store for each test. */
  create: () => KV | Promise<KV>;
  /**
   * Makes the next write fail for lack of space, if the implementation can simulate it. When given, the
   * suite checks that a failed write rejects with KvError('quota') and leaves the old value in place (R-LOG-6).
   */
  fillStorage?: (kv: KV) => void | Promise<void>;
}

export function kvContract(name: string, options: KvContractOptions): void {
  describe(`KV contract: ${name}`, () => {
    it('returns null for a key that was never set', async () => {
      const kv = await options.create();
      expect(await kv.getItem('dl/missing')).toBeNull();
    });

    it('stores and returns a value exactly, including unicode and an empty string', async () => {
      const kv = await options.create();
      const value = JSON.stringify({ text: 'café — 🌅', nested: [1, 2, { a: null }] });
      await kv.setItem('dl/store/a', value);
      await kv.setItem('dl/store/empty', '');
      expect(await kv.getItem('dl/store/a')).toBe(value);
      expect(await kv.getItem('dl/store/empty')).toBe('');
    });

    it('overwrites a value and keeps other keys untouched', async () => {
      const kv = await options.create();
      await kv.setItem('dl/a', '1');
      await kv.setItem('dl/b', '2');
      await kv.setItem('dl/a', '3');
      expect(await kv.getItem('dl/a')).toBe('3');
      expect(await kv.getItem('dl/b')).toBe('2');
    });

    it('removes a key, and removing a missing key is not an error', async () => {
      const kv = await options.create();
      await kv.setItem('dl/a', '1');
      await kv.removeItem('dl/a');
      await kv.removeItem('dl/never-there');
      expect(await kv.getItem('dl/a')).toBeNull();
    });

    it('lists keys sorted, filtered by prefix', async () => {
      const kv = await options.create();
      await kv.setItem('dl/log/chunk/2027-04', '[]');
      await kv.setItem('dl/log/chunk/2027-03', '[]');
      await kv.setItem('dl/log/manifest', '{}');
      await kv.setItem('dl/meta', '{}');
      expect(await kv.keys('dl/log/chunk/')).toEqual(['dl/log/chunk/2027-03', 'dl/log/chunk/2027-04']);
      expect(await kv.keys()).toEqual(['dl/log/chunk/2027-03', 'dl/log/chunk/2027-04', 'dl/log/manifest', 'dl/meta']);
      expect(await kv.keys('dl/none/')).toEqual([]);
    });

    it('moves a value to another key and removes the source; a missing source is a no-op', async () => {
      const kv = await options.create();
      await kv.setItem('dl/log/chunk/2027-03', '[1]');
      await kv.moveItem('dl/log/chunk/2027-03', 'dl/quarantine/2027-03');
      await kv.moveItem('dl/log/chunk/1999-01', 'dl/quarantine/1999-01');
      expect(await kv.getItem('dl/log/chunk/2027-03')).toBeNull();
      expect(await kv.getItem('dl/quarantine/2027-03')).toBe('[1]');
      expect(await kv.keys('dl/quarantine/')).toEqual(['dl/quarantine/2027-03']);
    });

    it('holds a value of a few hundred kilobytes', async () => {
      const kv = await options.create();
      const big = 'x'.repeat(300_000);
      await kv.setItem('dl/big', big);
      expect((await kv.getItem('dl/big'))?.length).toBe(big.length);
    });

    if (options.fillStorage) {
      const fillStorage = options.fillStorage;
      it('rejects a write that does not fit with KvError("quota") and keeps the old value', async () => {
        const kv = await options.create();
        await kv.setItem('dl/a', 'old');
        await fillStorage(kv);
        await expect(kv.setItem('dl/a', 'new value that does not fit')).rejects.toMatchObject({ name: 'KvError', code: 'quota' });
        expect(await kv.getItem('dl/a')).toBe('old');
        expect(new KvError('quota', 'dl/a')).toBeInstanceOf(Error);
      });
    }
  });
}

export function secureKvContract(name: string, options: { create: () => SecureKV | Promise<SecureKV> }): void {
  describe(`SecureKV contract: ${name}`, () => {
    it('says whether it is secure', async () => {
      const store = await options.create();
      expect(typeof store.secure).toBe('boolean');
    });

    it('returns null for a missing item and round-trips a value', async () => {
      const store = await options.create();
      expect(await store.getItem('dl.dek')).toBeNull();
      await store.setItem('dl.dek', 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8');
      expect(await store.getItem('dl.dek')).toBe('AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8');
    });

    it('overwrites and deletes; deleting a missing item is not an error', async () => {
      const store = await options.create();
      await store.setItem('dl.pinHash', 'a');
      await store.setItem('dl.pinHash', 'b');
      expect(await store.getItem('dl.pinHash')).toBe('b');
      await store.deleteItem('dl.pinHash');
      await store.deleteItem('dl.never');
      expect(await store.getItem('dl.pinHash')).toBeNull();
    });

    it('keeps items apart', async () => {
      const store = await options.create();
      await store.setItem('dl.installId', 'one');
      await store.setItem('dl.deviceToken', 'two');
      await store.deleteItem('dl.installId');
      expect(await store.getItem('dl.deviceToken')).toBe('two');
    });
  });
}
