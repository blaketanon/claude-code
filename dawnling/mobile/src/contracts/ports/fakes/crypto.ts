// A deterministic Crypto fake. Hashing and scrypt are the real @noble/hashes functions; the "cipher" is a
// SHA-256 keystream with a SHA-256 tag. It round-trips and rejects a wrong key, wrong additional data or a
// changed byte, which is all a test needs. IT IS NOT ENCRYPTION and must never back real storage.
import { scrypt } from '@noble/hashes/scrypt.js';
import { sha256 } from '@noble/hashes/sha2.js';

import { bytesEqual, concatBytes, utf8Encode } from '../../bytes';
import { mulberry32 } from '../clock';
import { CryptoOpenError } from '../platform';
import type { Crypto, Sealed } from '../platform';

const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

function keystream(key: Uint8Array, iv: Uint8Array, length: number): Uint8Array {
  const out = new Uint8Array(length);
  let offset = 0;
  for (let counter = 0; offset < length; counter += 1) {
    const block = sha256(concatBytes(key, iv, Uint8Array.of(counter & 0xff, (counter >> 8) & 0xff, (counter >> 16) & 0xff, counter >>> 24)));
    out.set(block.subarray(0, Math.min(block.length, length - offset)), offset);
    offset += block.length;
  }
  return out;
}
function tagOf(key: Uint8Array, iv: Uint8Array, body: Uint8Array, aad: Uint8Array): Uint8Array {
  return sha256(concatBytes(utf8Encode('fake-tag'), key, iv, Uint8Array.of(aad.length & 0xff, aad.length >> 8), aad, body)).subarray(0, TAG_BYTES);
}
function xor(data: Uint8Array, stream: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i += 1) out[i] = data[i] ^ stream[i];
  return out;
}

/** `seed` fixes every "random" byte and uuid, so a test's output is the same on every run. */
export function createFakeCrypto(seed = 1): Crypto {
  const prng = mulberry32(seed);
  const randomBytes = (length: number): Uint8Array => {
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i += 1) out[i] = prng.int(256);
    return out;
  };
  const requireKey = (key: Uint8Array): void => {
    if (key.length !== KEY_BYTES) throw new RangeError(`the key must be ${KEY_BYTES} bytes`);
  };
  return {
    randomBytes,
    randomUuid() {
      const b = randomBytes(16);
      b[6] = (b[6] & 0x0f) | 0x40;
      b[8] = (b[8] & 0x3f) | 0x80;
      const hex = [...b].map((byte) => byte.toString(16).padStart(2, '0')).join('');
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    },
    async sha256(data) {
      return sha256(data);
    },
    async scrypt(passphrase, salt, params) {
      return scrypt(utf8Encode(passphrase.normalize('NFKC')), salt, params);
    },
    async seal(key, plaintext, aad = new Uint8Array(0)): Promise<Sealed> {
      requireKey(key);
      const iv = randomBytes(IV_BYTES);
      const body = xor(plaintext, keystream(key, iv, plaintext.length));
      return { iv, ciphertext: concatBytes(body, tagOf(key, iv, body, aad)) };
    },
    async open(key, sealed, aad = new Uint8Array(0)) {
      requireKey(key);
      if (sealed.iv.length !== IV_BYTES || sealed.ciphertext.length < TAG_BYTES) throw new CryptoOpenError();
      const body = sealed.ciphertext.subarray(0, sealed.ciphertext.length - TAG_BYTES);
      const tag = sealed.ciphertext.subarray(sealed.ciphertext.length - TAG_BYTES);
      if (!bytesEqual(tag, tagOf(key, sealed.iv, body, aad))) throw new CryptoOpenError();
      return xor(body, keystream(key, sealed.iv, body.length));
    },
  };
}
