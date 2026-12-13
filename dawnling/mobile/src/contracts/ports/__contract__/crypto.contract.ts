// Contract suite for the Crypto port: seal / open round trip, authentication, key derivation, randomness.
import { bytesEqual, toHex, utf8Decode, utf8Encode } from '../../bytes';
import type { Crypto } from '../platform';

export interface CryptoContractOptions {
  create: () => Crypto | Promise<Crypto>;
  /**
   * True for an implementation of real SHA-256 and scrypt (every implementation, including the fake, uses
   * @noble/hashes): the suite then checks published test vectors.
   */
  realHashes: boolean;
}

export function cryptoContract(name: string, options: CryptoContractOptions): void {
  describe(`Crypto contract: ${name}`, () => {
    const key = (fill: number): Uint8Array => new Uint8Array(32).fill(fill);

    it('round-trips: open(seal(x)) is x, for empty, short and long inputs', async () => {
      const crypto = await options.create();
      for (const text of ['', 'a', JSON.stringify({ format: 'dawnling-export', note: 'café 🌅' }), 'x'.repeat(100_000)]) {
        const plain = utf8Encode(text);
        const sealed = await crypto.seal(key(1), plain);
        expect(sealed.iv.length).toBe(12);
        expect(sealed.ciphertext.length).toBe(plain.length + 16);
        expect(utf8Decode(await crypto.open(key(1), sealed))).toBe(text);
      }
    });

    it('does not leave the plaintext readable in the ciphertext', async () => {
      const crypto = await options.create();
      const plain = utf8Encode('the quick brown fox jumps over the lazy dog, twice over');
      const sealed = await crypto.seal(key(2), plain);
      expect(bytesEqual(sealed.ciphertext.subarray(0, plain.length), plain)).toBe(false);
    });

    it('uses a fresh nonce for every seal', async () => {
      const crypto = await options.create();
      const plain = utf8Encode('same input');
      const a = await crypto.seal(key(3), plain);
      const b = await crypto.seal(key(3), plain);
      expect(toHex(a.iv)).not.toBe(toHex(b.iv));
      expect(toHex(a.ciphertext)).not.toBe(toHex(b.ciphertext));
    });

    it('rejects the wrong key with CryptoOpenError', async () => {
      const crypto = await options.create();
      const sealed = await crypto.seal(key(4), utf8Encode('secret'));
      await expect(crypto.open(key(5), sealed)).rejects.toMatchObject({ name: 'CryptoOpenError' });
    });

    it('rejects a changed ciphertext byte, a changed tag byte and a changed nonce', async () => {
      const crypto = await options.create();
      const sealed = await crypto.seal(key(6), utf8Encode('do not tamper with this'));
      const flip = (bytes: Uint8Array, index: number): Uint8Array => {
        const copy = Uint8Array.from(bytes);
        copy[index] ^= 1;
        return copy;
      };
      await expect(crypto.open(key(6), { iv: sealed.iv, ciphertext: flip(sealed.ciphertext, 0) })).rejects.toMatchObject({ name: 'CryptoOpenError' });
      await expect(crypto.open(key(6), { iv: sealed.iv, ciphertext: flip(sealed.ciphertext, sealed.ciphertext.length - 1) })).rejects.toMatchObject({ name: 'CryptoOpenError' });
      await expect(crypto.open(key(6), { iv: flip(sealed.iv, 0), ciphertext: sealed.ciphertext })).rejects.toMatchObject({ name: 'CryptoOpenError' });
    });

    it('binds additional data: open needs the same bytes', async () => {
      const crypto = await options.create();
      const sealed = await crypto.seal(key(7), utf8Encode('chunk'), utf8Encode('dl/log/chunk/2027-03'));
      expect(utf8Decode(await crypto.open(key(7), sealed, utf8Encode('dl/log/chunk/2027-03')))).toBe('chunk');
      await expect(crypto.open(key(7), sealed, utf8Encode('dl/log/chunk/2027-04'))).rejects.toMatchObject({ name: 'CryptoOpenError' });
      await expect(crypto.open(key(7), sealed)).rejects.toMatchObject({ name: 'CryptoOpenError' });
    });

    it('returns random bytes of the asked length and uuid v4 strings', async () => {
      const crypto = await options.create();
      expect(crypto.randomBytes(0).length).toBe(0);
      expect(crypto.randomBytes(32).length).toBe(32);
      expect(toHex(crypto.randomBytes(32))).not.toBe(toHex(crypto.randomBytes(32)));
      const uuids = [crypto.randomUuid(), crypto.randomUuid()];
      for (const uuid of uuids) expect(uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(uuids[0]).not.toBe(uuids[1]);
    });

    it('derives the same scrypt key from the same passphrase and salt, and a different one otherwise', async () => {
      const crypto = await options.create();
      const params = { N: 1024, r: 8, p: 1, dkLen: 32 };
      const salt = new Uint8Array(16).fill(9);
      const a = await crypto.scrypt('correct horse battery staple', salt, params);
      const b = await crypto.scrypt('correct horse battery staple', salt, params);
      const c = await crypto.scrypt('correct horse battery staplé', salt, params);
      const d = await crypto.scrypt('correct horse battery staple', new Uint8Array(16).fill(10), params);
      expect(a.length).toBe(32);
      expect(toHex(a)).toBe(toHex(b));
      expect(toHex(a)).not.toBe(toHex(c));
      expect(toHex(a)).not.toBe(toHex(d));
    });

    it('a backup sealed under a passphrase opens with it and with nothing else', async () => {
      const crypto = await options.create();
      const params = { N: 1024, r: 8, p: 1, dkLen: 32 };
      const salt = crypto.randomBytes(16);
      const sealed = await crypto.seal(await crypto.scrypt('river stone lantern', salt, params), utf8Encode('{"format":"dawnling-export"}'));
      expect(utf8Decode(await crypto.open(await crypto.scrypt('river stone lantern', salt, params), sealed))).toBe('{"format":"dawnling-export"}');
      await expect(crypto.open(await crypto.scrypt('river stone lanterns', salt, params), sealed)).rejects.toMatchObject({ name: 'CryptoOpenError' });
    });

    if (options.realHashes) {
      it('computes SHA-256 (FIPS 180-4 vector) and scrypt (RFC 7914 vector)', async () => {
        const crypto = await options.create();
        expect(toHex(await crypto.sha256(utf8Encode('abc')))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
        const derived = await crypto.scrypt('password', utf8Encode('NaCl'), { N: 1024, r: 8, p: 16, dkLen: 64 });
        expect(toHex(derived)).toBe(
          'fdbabe1c9d3472007856e7190d01e9fe7c6ad7cbc8237830e77376634b3731622eaf30d92e22a3886ff109279d9830dac727afb94a83ee6d8360cbdfa2cc0640'
        );
      });
    }
  });
}
