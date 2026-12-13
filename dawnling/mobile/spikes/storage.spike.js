// Storage spike (spec 12.5, R-LOG-1..6 and 14.3, item 4): drives the temporary /dev/spike-storage route.
//   node spikes/storage.spike.js <dist>
// The route puts a minimal chunked log over AsyncStorage on globalThis.__spikeStorage; this script calls it
// with page.evaluate and reloads the page between steps so that every read comes from storage.
const { chromium, serveDir, openPage, recorder, testId } = require('./lib/harness');

const [dist] = process.argv.slice(2);
if (!dist) {
  console.error('usage: node spikes/storage.spike.js <dist>');
  process.exit(2);
}

const day = (month, n) => `${month}-${String(n).padStart(2, '0')}T08:00:00Z`;
const batch = (month, from, count) => Array.from({ length: count }, (_, i) => ({ at: day(month, from + i), type: 'checkin' }));

(async () => {
  const report = recorder('storage');
  const { check, facts } = report;
  const server = await serveDir(dist);
  const browser = await chromium.launch();
  try {
    const { page, errors } = await openPage(browser);
    const load = async () => {
      await page.goto(`${server.url}/dev/spike-storage`, { waitUntil: 'networkidle' });
      await page.locator(testId('spike-storage-state')).waitFor();
      await page.waitForFunction(() => !!globalThis.__spikeStorage);
    };
    const call = (method, ...args) => page.evaluate(([name, rest]) => globalThis.__spikeStorage[name](...rest), [method, args]);

    await load();
    facts.localStorageKeysWrittenByTheAppItself = await page.evaluate(() => Object.keys(localStorage));
    await page.evaluate(() => localStorage.clear());
    await load();

    // ---- Append, reload, rehydrate -----------------------------------------------------------------
    const first = await call('hydrate');
    check('hydrate on empty storage reports a missing manifest and seq 0', first.manifestState === 'missing' && first.lastSeq === 0, first);
    await call('appendBatch', batch('2026-11', 27, 3));
    await call('appendBatch', batch('2026-11', 30, 1));
    await call('appendBatch', batch('2026-12', 1, 4));
    await call('appendBatch', batch('2026-12', 5, 2));
    const before = await call('summary');
    const eventsBefore = await call('readAll');
    check('ten events in two month chunks, seq 1..10 gap-free', before.count === 10 && before.gapFreeAscending && before.manifest.chunks.length === 2, before.manifest);

    const rawKeys = await page.evaluate(() => Object.keys(localStorage).sort());
    facts.localStorageKeys = rawKeys;
    check(
      'AsyncStorage keys are the localStorage keys, with no prefix or namespace',
      JSON.stringify(rawKeys) === JSON.stringify(['dl/log/chunk/2026-11', 'dl/log/chunk/2026-12', 'dl/log/manifest']),
      rawKeys
    );
    check('values are stored verbatim (plain JSON strings)', (await page.evaluate(() => localStorage.getItem('dl/log/manifest'))) === JSON.stringify(before.manifest));

    await load();
    check('after a reload the in-memory log is empty until hydrate runs', (await call('summary')).count === 0);
    const rehydrated = await call('hydrate');
    const after = await call('summary');
    const eventsAfter = await call('readAll');
    check('rehydrate: manifest is current', rehydrated.manifestState === 'current', rehydrated);
    check('rehydrate: same count, gap-free ascending seq', after.count === 10 && after.gapFreeAscending && after.lastSeq === 10, { count: after.count, lastSeq: after.lastSeq });
    check('rehydrate: events are identical and in the same order', JSON.stringify(eventsAfter) === JSON.stringify(eventsBefore));

    // ---- R-LOG-3: manifest behind, then missing ----------------------------------------------------
    await call('appendBatch', batch('2026-12', 7, 2), { skipManifest: true });
    await load();
    const behind = await call('hydrate');
    check('a manifest that is behind is rebuilt by scanning chunk keys (getAllKeys + multiGet)', behind.manifestState === 'behind' && behind.storedLastSeq === 10 && behind.lastSeq === 12, behind);
    await call('rawRemove', 'dl/log/manifest');
    await load();
    const missing = await call('hydrate');
    const rebuilt = await call('summary');
    check('a missing manifest is rebuilt the same way', missing.manifestState === 'missing' && rebuilt.count === 12 && rebuilt.gapFreeAscending, missing);

    // ---- Quota: measured limits ---------------------------------------------------------------------
    await page.evaluate(() => localStorage.clear());
    const alone = await call('measureLargestValue', 'k');
    facts.largestSingleValueInEmptyStorage = alone;
    facts.originQuotaInCodeUnits = alone.largestValueLength + alone.keyLength;
    check('an oversized setItem rejects with a QuotaExceededError DOMException', alone.errorAtLimit?.name === 'QuotaExceededError' && alone.errorAtLimit?.isDOMException === true, alone.errorAtLimit);

    // Two-byte characters: is the limit counted in UTF-16 code units or in UTF-8 bytes?
    facts.wideCharacterProbe = await page.evaluate(async (limit) => {
      localStorage.clear();
      const attempt = (value) => {
        try {
          localStorage.setItem('k', value);
          return 'stored';
        } catch (error) {
          return error.name;
        }
      };
      const result = { asciiAtLimit: attempt('x'.repeat(limit)), nonAsciiAtLimit: attempt('é'.repeat(limit)), nonAsciiOverLimit: attempt('é'.repeat(limit + 1)) };
      localStorage.clear();
      return result;
    }, alone.largestValueLength);

    // Is there a per-key limit, or only the total? Half in one key, then measure the second key.
    const half = Math.floor(alone.largestValueLength / 2);
    await call('trySet', 'first-half', half);
    const second = await call('measureLargestValue', 'k');
    facts.largestSecondValueWithHalfUsed = { firstKey: 'first-half', firstValueLength: half, secondLargest: second.largestValueLength };
    check(
      'the limit is one total for the origin (keys + values), not a per-key limit',
      second.largestValueLength + second.keyLength + half + 'first-half'.length === facts.originQuotaInCodeUnits,
      facts.largestSecondValueWithHalfUsed
    );
    await page.evaluate(() => localStorage.clear());
    facts.chunk800kTiming = await call('timeChunk', 800 * 1024);

    // ---- Quota: the append path ---------------------------------------------------------------------
    await load();
    await call('hydrate');
    await call('appendBatch', batch('2026-12', 1, 3));
    const chunkBefore = await page.evaluate(() => localStorage.getItem('dl/log/chunk/2026-12'));
    const room = await call('measureLargestValue', 'filler');
    await call('trySet', 'filler', room.largestValueLength - 200); // leave 200 code units free
    const failed = await call('appendBatchCatching', [{ at: day('2026-12', 4), type: 'note', pad: 'p'.repeat(5000) }]);
    facts.appendUnderQuota = failed;
    check('appendBatch on full storage rejects, and the caller can catch it', failed.ok === false);
    check(
      'the rejection is identifiable: name "QuotaExceededError", code 22, a DOMException',
      failed.error?.name === 'QuotaExceededError' && failed.error?.code === 22 && failed.error?.isDOMException === true,
      failed.error
    );
    check('the failed write left the chunk value untouched', (await page.evaluate(() => localStorage.getItem('dl/log/chunk/2026-12'))) === chunkBefore);
    const memory = await call('summary');
    check('the in-memory log was not advanced by the failed batch', memory.count === 3 && memory.lastSeq === 3, { count: memory.count });
    const small = await call('appendBatchCatching', [{ at: day('2026-12', 4), type: 'checkin' }]);
    facts.smallAppendWith200Free = small;
    await call('rawRemove', 'filler');
    const retry = await call('appendBatchCatching', [{ at: day('2026-12', 4), type: 'note', pad: 'p'.repeat(5000) }]);
    check('after space is freed the same batch appends', retry.ok === true, retry);
    await load();
    await call('hydrate');
    const final = await call('summary');
    check('after the quota episode the log rehydrates gap-free', final.gapFreeAscending && final.count === final.lastSeq, { count: final.count, lastSeq: final.lastSeq });

    // ---- Quota: multiSet, and a stubbed setItem -----------------------------------------------------
    await page.evaluate(() => localStorage.clear());
    const multi = await call('tryMultiSet', [['a', 1000], ['b', 16 * 1024 * 1024], ['c', 1000]]);
    facts.multiSetUnderQuota = { error: multi, keysLeftBehind: await page.evaluate(() => Object.keys(localStorage).sort()) };
    check('multiSet rejects with the same single DOMException (not an array) and is not atomic', multi?.name === 'QuotaExceededError' && multi?.isArray === false && facts.multiSetUnderQuota.keysLeftBehind.join() === 'a,c', facts.multiSetUnderQuota);

    await page.evaluate(() => {
      localStorage.clear();
      Storage.prototype.setItem = function setItem() {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      };
    });
    const stubbed = await call('appendBatchCatching', batch('2026-12', 1, 1));
    facts.appendWithStubbedSetItem = stubbed;
    check('a stubbed Storage.prototype.setItem surfaces the same way (usable in e2e)', stubbed.ok === false && stubbed.error?.name === 'QuotaExceededError' && stubbed.error?.code === 22, stubbed);

    check('no console or page errors', errors.length === 0, errors);
  } finally {
    await browser.close();
    await server.close();
  }
  report.finish();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
