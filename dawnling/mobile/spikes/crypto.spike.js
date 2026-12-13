// Crypto spike (spec 12.2 notes, 12.4 and 14.3, item 2): drives the temporary /dev/spike-crypto route.
//   node spikes/crypto.spike.js <dist>
// Node makes the Ed25519 key pair, the signature, the scrypt reference and an AES-256-GCM sealed value with
// node:crypto; the web bundle verifies, derives and opens them with @noble/* and expo-crypto, and seals a
// value of its own that Node then opens.
const { Buffer } = require('node:buffer');
const crypto = require('node:crypto');

const { chromium, serveDir, openPage, recorder, testId } = require('./lib/harness');

const [dist] = process.argv.slice(2);
if (!dist) {
  console.error('usage: node spikes/crypto.spike.js <dist>');
  process.exit(2);
}

const PASSWORD = 'correct horse battery staple';
const SCRYPT = { N: 32768, r: 8, p: 1 };
const hex = (bytes) => Buffer.from(bytes).toString('hex');

function nodeInputs() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pub = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url');
  const msg = Buffer.from(JSON.stringify({ wireText: 'A line the server signed.', lineId: 'spike-1', at: '2026-12-13T10:00:00Z' }));
  const sig = crypto.sign(null, msg, privateKey);

  const salt = crypto.randomBytes(16);
  const started = process.hrtime.bigint();
  const derived = crypto.scryptSync(PASSWORD, salt, 32, { ...SCRYPT, maxmem: 256 * SCRYPT.N * SCRYPT.r });
  const nodeScryptMs = Number(process.hrtime.bigint() - started) / 1e6;

  const nkey = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const naad = Buffer.from('backup/v1');
  const cipher = crypto.createCipheriv('aes-256-gcm', nkey, iv);
  cipher.setAAD(naad);
  const ciphertext = Buffer.concat([cipher.update('sealed in node'), cipher.final()]);
  const nsealed = Buffer.concat([iv, ciphertext, cipher.getAuthTag()]);

  return {
    query: { pub: hex(pub), sig: hex(sig), msg: hex(msg), salt: hex(salt), nkey: hex(nkey), nsealed: hex(nsealed), naad: hex(naad) },
    scryptHex: hex(derived),
    nodeScryptMs,
  };
}

/** Opens iv(12) | ciphertext | tag(16) with node:crypto. */
function nodeOpen(keyHex, combinedHex, aadHex) {
  const combined = Buffer.from(combinedHex, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(keyHex, 'hex'), combined.subarray(0, 12));
  decipher.setAAD(Buffer.from(aadHex, 'hex'));
  decipher.setAuthTag(combined.subarray(combined.length - 16));
  return Buffer.concat([decipher.update(combined.subarray(12, combined.length - 16)), decipher.final()]);
}

async function runInBrowser(browser, baseUrl, query, cpuThrottle) {
  const { page, errors, context } = await openPage(browser);
  if (cpuThrottle) {
    const client = await context.newCDPSession(page);
    await client.send('Emulation.setCPUThrottlingRate', { rate: cpuThrottle });
  }
  await page.goto(`${baseUrl}/dev/spike-crypto?${new URLSearchParams(query)}`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => document.querySelector('[data-testid="spike-crypto-state"]')?.textContent === 'done', null, { timeout: 180000 });
  const result = JSON.parse(await page.locator(testId('spike-crypto-result')).innerText());
  await context.close();
  return { result, errors };
}

(async () => {
  const report = recorder('crypto');
  const { check, facts } = report;
  const inputs = nodeInputs();
  const server = await serveDir(dist);
  const browser = await chromium.launch();
  try {
    const { result, errors } = await runInBrowser(browser, server.url, inputs.query);
    facts.browser = { ...result, expoAesRoundTrip: { ...result.expoAesRoundTrip, keyHex: '(omitted)', combinedHex: '(omitted)' } };
    facts.nodeScryptMs = inputs.nodeScryptMs;

    check('no console or page errors', errors.length === 0, errors);
    check('@noble/curves: Ed25519 signature made in Node verifies in the web bundle', result.ed25519?.valid === true, result.ed25519);
    check('@noble/curves: a tampered message does not verify', result.ed25519?.tamperedValid === false);
    check(
      '@noble/hashes: sha256("abc") matches the known vector',
      result.sha256?.abc === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      result.sha256
    );
    check('@noble/hashes: scrypt N=32768 r=8 p=1 equals node:crypto scryptSync', result.scryptSync?.hex === inputs.scryptHex, { ms: result.scryptSync?.ms });
    check('@noble/hashes: scryptAsync gives the same key', result.scryptAsync?.hex === inputs.scryptHex, { ms: result.scryptAsync?.ms, progressCalls: result.scryptAsync?.progressCalls });

    const aes = result.expoAesRoundTrip ?? {};
    check('expo-crypto exposes the AES API on web', ['AESEncryptionKey', 'AESSealedData', 'aesEncryptAsync', 'aesDecryptAsync', 'AESKeySize'].every((name) => result.expoCryptoSurface?.exports?.includes(name)), result.expoCryptoSurface);
    check('expo-crypto: AES-256-GCM seal/open round trip in the web bundle', aes.roundTripEqual === true && aes.keySizeBits === 256, aes.threw);
    check('expo-crypto: sealed layout is 12-byte iv + ciphertext + 16-byte tag', aes.ivSize === 12 && aes.tagSize === 16 && aes.combinedSize === aes.plaintextSize + 28, { ivSize: aes.ivSize, tagSize: aes.tagSize, combinedSize: aes.combinedSize, plaintextSize: aes.plaintextSize });
    check('expo-crypto: a flipped tag byte is rejected', typeof aes.tamperError === 'object', aes.tamperError);
    check('expo-crypto: wrong additional data is rejected', typeof aes.wrongAadError === 'object', aes.wrongAadError);
    let nodeOpened = null;
    try {
      nodeOpened = nodeOpen(aes.keyHex, aes.combinedHex, aes.aadHex).toString('hex');
    } catch (error) {
      nodeOpened = `threw ${error.message}`;
    }
    check('node:crypto opens what the web bundle sealed', nodeOpened === aes.plaintextHex, nodeOpened === aes.plaintextHex ? undefined : nodeOpened);
    check('expo-crypto opens what node:crypto sealed', result.expoAesOpensNodeSealed?.text === 'sealed in node', result.expoAesOpensNodeSealed);
    check('SubtleCrypto AES-GCM round trip (the reference path)', result.subtleAesRoundTrip?.roundTripEqual === true, result.subtleAesRoundTrip);
    check('the page is a secure context (needed for crypto.subtle)', result.isSecureContext === true);

    // The same run with the CPU throttled, as a rough stand-in for a slower phone. Not a device measurement.
    const timings = { unthrottled: { scryptSyncMs: result.scryptSync?.ms, scryptAsyncMs: result.scryptAsync?.ms, ed25519VerifyMs: result.ed25519?.verifyMs } };
    for (const rate of [4, 6]) {
      const slow = (await runInBrowser(browser, server.url, inputs.query, rate)).result;
      timings[`cpu${rate}x`] = { scryptSyncMs: slow.scryptSync?.ms, scryptAsyncMs: slow.scryptAsync?.ms, ed25519VerifyMs: slow.ed25519?.verifyMs };
    }
    facts.timings = timings;
  } finally {
    await browser.close();
    await server.close();
  }
  report.finish();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
