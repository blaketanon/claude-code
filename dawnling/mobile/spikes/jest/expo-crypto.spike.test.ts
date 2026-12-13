// `ui` Jest project only (jest-expo, platform ios). Under jest-expo the native module ExpoCryptoAES is an
// automatic mock with no behaviour, so expo-crypto's AES functions do nothing useful. Pointing the native
// module at the package's own web implementation makes them real: that file is built on WebCrypto, which
// Node 22 provides as globalThis.crypto.subtle.
import * as ExpoCrypto from 'expo-crypto';

jest.mock('../../node_modules/expo-crypto/build/aes/ExpoCryptoAES', () =>
  jest.requireActual('../../node_modules/expo-crypto/build/aes/ExpoCryptoAES.web')
);

it('seals and opens with AES-256-GCM through expo-crypto under Jest', async () => {
  const key = await ExpoCrypto.AESEncryptionKey.import(new Uint8Array(32).fill(7));
  const plaintext = new TextEncoder().encode('sealed under jest');
  const sealed = await ExpoCrypto.aesEncryptAsync(plaintext, key);
  const combined = (await sealed.combined()) as Uint8Array;
  expect(combined.length).toBe(12 + plaintext.length + 16);

  const opened = (await ExpoCrypto.aesDecryptAsync(ExpoCrypto.AESSealedData.fromCombined(combined), key)) as Uint8Array;
  expect(new TextDecoder().decode(opened)).toBe('sealed under jest');

  const broken = combined.slice();
  broken[broken.length - 1] ^= 1;
  await expect(ExpoCrypto.aesDecryptAsync(ExpoCrypto.AESSealedData.fromCombined(broken), key)).rejects.toMatchObject({ name: 'OperationError' });
});
