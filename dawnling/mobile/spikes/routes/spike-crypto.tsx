// Wave-0 crypto spike (spec 14.3, item 2). A TEMPORARY route: spikes/run-spikes.mjs copies this file into
// src/app/dev/ for the duration of an export and removes it again. It is never part of the app.
//
// Inputs arrive in the query string (hex), produced in Node by spikes/crypto.spike.js:
//   pub, sig, msg         an Ed25519 public key, signature and message made with node:crypto
//   salt                  scrypt salt; the password is the fixed string below
//   nkey, nsealed, naad   an AES-256-GCM key, iv|ciphertext|tag and additional data sealed with node:crypto
// The result is rendered as JSON in the element with testID "spike-crypto-result".
import { ed25519 } from '@noble/curves/ed25519.js';
import { scrypt, scryptAsync } from '@noble/hashes/scrypt.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import * as ExpoCrypto from 'expo-crypto';
import { useEffect, useState } from 'react';
import { ScrollView, Text } from 'react-native';

const PASSWORD = 'correct horse battery staple';
const SCRYPT = { N: 32768, r: 8, p: 1, dkLen: 32 };

type Result = Record<string, unknown>;

function describeError(error: unknown) {
  const e = error as { name?: string; message?: string; code?: unknown } | null;
  return { name: e?.name ?? null, message: e?.message ?? String(error), code: e?.code ?? null };
}

async function step(result: Result, name: string, run: () => Promise<unknown> | unknown) {
  try {
    result[name] = await run();
  } catch (error) {
    result[name] = { threw: describeError(error) };
  }
}

async function runAll(query: URLSearchParams): Promise<Result> {
  const result: Result = {};
  const hex = (name: string) => hexToBytes(query.get(name) ?? '');

  await step(result, 'ed25519', () => {
    const [sig, msg, pub] = [hex('sig'), hex('msg'), hex('pub')];
    const tampered = msg.slice();
    tampered[0] ^= 1;
    const started = performance.now();
    const valid = ed25519.verify(sig, msg, pub);
    const verifyMs = performance.now() - started;
    return { valid, tamperedValid: ed25519.verify(sig, tampered, pub), verifyMs };
  });

  await step(result, 'sha256', () => ({ abc: bytesToHex(sha256(utf8ToBytes('abc'))) }));

  await step(result, 'scryptSync', () => {
    const started = performance.now();
    const key = scrypt(PASSWORD, hex('salt'), SCRYPT);
    return { ms: performance.now() - started, hex: bytesToHex(key) };
  });

  await step(result, 'scryptAsync', async () => {
    const started = performance.now();
    let ticks = 0;
    const key = await scryptAsync(PASSWORD, hex('salt'), { ...SCRYPT, asyncTick: 10, onProgress: () => (ticks += 1) });
    return { ms: performance.now() - started, hex: bytesToHex(key), progressCalls: ticks };
  });

  await step(result, 'expoCryptoSurface', () => ({
    exports: Object.keys(ExpoCrypto).sort(),
    randomBytesLength: ExpoCrypto.getRandomBytes(32).length,
    randomUUID: ExpoCrypto.randomUUID().length,
  }));

  // AES-256-GCM through expo-crypto's own API.
  await step(result, 'expoAesRoundTrip', async () => {
    const keyBytes = ExpoCrypto.getRandomBytes(32);
    const key = await ExpoCrypto.AESEncryptionKey.import(keyBytes);
    const plaintext = utf8ToBytes('{"seq":1,"note":"sealed in the browser"}');
    const aad = utf8ToBytes('dl/log/chunk/2026-12');
    const sealed = await ExpoCrypto.aesEncryptAsync(plaintext, key, { additionalData: aad });
    const combined = (await sealed.combined()) as Uint8Array;
    const reopened = ExpoCrypto.AESSealedData.fromCombined(combined);
    const opened = (await ExpoCrypto.aesDecryptAsync(reopened, key, { additionalData: aad })) as Uint8Array;

    const broken = combined.slice();
    broken[broken.length - 1] ^= 1;
    let tamperError: unknown = 'did not throw';
    try {
      await ExpoCrypto.aesDecryptAsync(ExpoCrypto.AESSealedData.fromCombined(broken), key, { additionalData: aad });
    } catch (error) {
      tamperError = describeError(error);
    }
    let wrongAadError: unknown = 'did not throw';
    try {
      await ExpoCrypto.aesDecryptAsync(reopened, key, { additionalData: utf8ToBytes('other') });
    } catch (error) {
      wrongAadError = describeError(error);
    }
    return {
      keySizeBits: key.size,
      ivSize: sealed.ivSize,
      tagSize: sealed.tagSize,
      combinedSize: sealed.combinedSize,
      plaintextSize: plaintext.length,
      roundTripEqual: bytesToHex(opened) === bytesToHex(plaintext),
      tamperError,
      wrongAadError,
      // For the Node side, which opens this with node:crypto to confirm the layout iv | ciphertext | tag.
      keyHex: bytesToHex(keyBytes),
      combinedHex: bytesToHex(combined),
      aadHex: bytesToHex(aad),
      plaintextHex: bytesToHex(plaintext),
    };
  });

  // The other direction: open something that node:crypto sealed.
  await step(result, 'expoAesOpensNodeSealed', async () => {
    const key = await ExpoCrypto.AESEncryptionKey.import(hex('nkey'));
    const sealed = ExpoCrypto.AESSealedData.fromCombined(hex('nsealed'));
    const opened = (await ExpoCrypto.aesDecryptAsync(sealed, key, { additionalData: hex('naad') })) as Uint8Array;
    return { text: new TextDecoder().decode(opened) };
  });

  // The same round trip straight on SubtleCrypto, as the reference the expo-crypto web module wraps.
  await step(result, 'subtleAesRoundTrip', async () => {
    const subtle = globalThis.crypto.subtle;
    const raw = globalThis.crypto.getRandomValues(new Uint8Array(32));
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const key = await subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
    const plaintext = new TextEncoder().encode('subtle round trip');
    const sealed = await subtle.encrypt({ name: 'AES-GCM', iv, tagLength: 128 }, key, plaintext);
    const opened = await subtle.decrypt({ name: 'AES-GCM', iv, tagLength: 128 }, key, sealed);
    return { roundTripEqual: new TextDecoder().decode(opened) === 'subtle round trip', sealedSize: sealed.byteLength };
  });

  result.isSecureContext = globalThis.isSecureContext;
  return result;
}

export default function CryptoSpike() {
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    let live = true;
    // Give the first paint a chance before the synchronous scrypt blocks the thread.
    const timer = setTimeout(() => {
      runAll(new URLSearchParams(globalThis.location?.search ?? ''))
        .catch((error: unknown) => ({ fatal: describeError(error) }))
        .then((value) => {
          if (live) setResult(value);
        });
    }, 50);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, []);

  return (
    <ScrollView>
      <Text testID="spike-crypto-state">{result ? 'done' : 'running'}</Text>
      <Text testID="spike-crypto-result">{result ? JSON.stringify(result) : ''}</Text>
    </ScrollView>
  );
}
