// Runs in both Jest projects (`domain`: plain Node; `ui`: jest-expo) through spikes/jest.spike.config.js.
import { ed25519 } from '@noble/curves/ed25519.js';
import { scrypt } from '@noble/hashes/scrypt.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import * as nodeCrypto from 'node:crypto';

describe('@noble 2.5.0 under Jest', () => {
  it('verifies an Ed25519 signature made by node:crypto', () => {
    const { publicKey, privateKey } = nodeCrypto.generateKeyPairSync('ed25519');
    const pub = new Uint8Array(Buffer.from(publicKey.export({ format: 'jwk' }).x ?? '', 'base64url'));
    const msg = utf8ToBytes('a line the server signed');
    const sig = new Uint8Array(nodeCrypto.sign(null, msg, privateKey));
    expect(ed25519.verify(sig, msg, pub)).toBe(true);
    expect(ed25519.verify(sig, utf8ToBytes('another line'), pub)).toBe(false);
  });

  it('hashes with sha256', () => {
    expect(bytesToHex(sha256(utf8ToBytes('abc')))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('derives the same scrypt key as node:crypto (N=32768, r=8, p=1)', () => {
    const salt = new Uint8Array(nodeCrypto.randomBytes(16));
    const expected = nodeCrypto.scryptSync('pin 4821', salt, 32, { N: 32768, r: 8, p: 1, maxmem: 256 * 32768 * 8 });
    expect(bytesToHex(scrypt('pin 4821', salt, { N: 32768, r: 8, p: 1, dkLen: 32 }))).toBe(expected.toString('hex'));
  });
});
