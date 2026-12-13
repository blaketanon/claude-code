// Wave-0 storage spike (spec 14.3, item 4; rules R-LOG-1..6). A TEMPORARY route: spikes/run-spikes.mjs copies
// this file into src/app/dev/ for the duration of an export and removes it again. It is never part of the app.
//
// A minimal append-only chunked log over AsyncStorage: one value per month chunk plus a manifest. The
// functions are put on `globalThis.__spikeStorage` so that spikes/storage.spike.js can drive them from
// Playwright with page.evaluate, across page reloads.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Text, View } from 'react-native';

const PREFIX = 'dl/log/';
const MANIFEST_KEY = `${PREFIX}manifest`;
const chunkKey = (month: string) => `${PREFIX}chunk/${month}`;

type LogEvent = { seq: number; id: string; at: string; type: string; pad?: string };
type Manifest = { v: 1; lastSeq: number; chunks: { month: string; count: number; firstSeq: number; lastSeq: number }[] };

/** Chunks are held in memory after hydration (spec 12.5). */
let chunks = new Map<string, LogEvent[]>();
let manifest: Manifest = { v: 1, lastSeq: 0, chunks: [] };

function describeError(error: unknown) {
  const e = error as { name?: string; message?: string; code?: unknown; constructor?: { name?: string } } | null;
  return {
    name: e?.name ?? null,
    message: e?.message ?? String(error),
    code: e?.code ?? null,
    constructorName: e?.constructor?.name ?? null,
    isDOMException: typeof DOMException !== 'undefined' && error instanceof DOMException,
    isError: error instanceof Error,
  };
}

function manifestFromChunks(): Manifest {
  const entries = [...chunks.entries()]
    .filter(([, events]) => events.length > 0)
    .map(([month, events]) => ({ month, count: events.length, firstSeq: events[0].seq, lastSeq: events[events.length - 1].seq }))
    .sort((a, b) => a.firstSeq - b.firstSeq);
  return { v: 1, lastSeq: entries.length ? entries[entries.length - 1].lastSeq : 0, chunks: entries };
}

/** R-LOG-2: one setItem to the chunk of the batch's first event, then the manifest. */
async function appendBatch(input: { at: string; type: string; pad?: string }[], options?: { skipManifest?: boolean }) {
  if (input.length === 0) return { appended: 0, lastSeq: manifest.lastSeq };
  const month = input[0].at.slice(0, 7);
  const events = input.map((event, index) => ({
    seq: manifest.lastSeq + 1 + index,
    id: `e${manifest.lastSeq + 1 + index}`,
    ...event,
  }));
  const next = [...(chunks.get(month) ?? []), ...events];
  // Memory is only updated after the write succeeded, so a failed write leaves the log as it was.
  await AsyncStorage.setItem(chunkKey(month), JSON.stringify(next));
  chunks.set(month, next);
  const nextManifest = manifestFromChunks();
  if (!options?.skipManifest) await AsyncStorage.setItem(MANIFEST_KEY, JSON.stringify(nextManifest));
  manifest = nextManifest;
  return { appended: events.length, lastSeq: manifest.lastSeq, month };
}

/** R-LOG-3: read the manifest; if it is missing or behind, rebuild it by scanning the chunk keys. */
async function hydrate() {
  const allKeys = await AsyncStorage.getAllKeys();
  const chunkKeys = allKeys.filter((key) => key.startsWith(`${PREFIX}chunk/`)).sort();
  const pairs = await AsyncStorage.multiGet(chunkKeys);
  chunks = new Map();
  for (const [key, value] of pairs) {
    if (value != null) chunks.set(key.slice(`${PREFIX}chunk/`.length), JSON.parse(value) as LogEvent[]);
  }
  const storedRaw = await AsyncStorage.getItem(MANIFEST_KEY);
  const stored = storedRaw ? (JSON.parse(storedRaw) as Manifest) : null;
  const scanned = manifestFromChunks();
  const manifestState = !stored ? 'missing' : stored.lastSeq < scanned.lastSeq ? 'behind' : 'current';
  manifest = scanned;
  if (manifestState !== 'current') await AsyncStorage.setItem(MANIFEST_KEY, JSON.stringify(scanned));
  return { manifestState, storedLastSeq: stored?.lastSeq ?? null, lastSeq: manifest.lastSeq, chunkKeys, allKeyCount: allKeys.length };
}

function readAll() {
  return manifest.chunks.flatMap((entry) => chunks.get(entry.month) ?? []);
}

function summary() {
  const all = readAll();
  let ordered = true;
  for (let i = 0; i < all.length; i += 1) if (all[i].seq !== i + 1) ordered = false;
  return { count: all.length, gapFreeAscending: ordered, firstSeq: all[0]?.seq ?? null, lastSeq: all[all.length - 1]?.seq ?? null, manifest };
}

/** setItem with a value of `length` UTF-16 code units; resolves to null on success or the error's shape. */
async function trySet(key: string, length: number) {
  try {
    await AsyncStorage.setItem(key, 'x'.repeat(length));
    return null;
  } catch (error) {
    return describeError(error);
  }
}

/** Largest single value (in UTF-16 code units) that one key accepts with whatever else is already stored. */
async function measureLargestValue(key: string) {
  let low = 0;
  let high = 16 * 1024 * 1024;
  let lastError: ReturnType<typeof describeError> | null = null;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const error = await trySet(key, mid);
    if (error) {
      lastError = error;
      high = mid - 1;
    } else {
      low = mid;
    }
  }
  await AsyncStorage.removeItem(key);
  return { key, keyLength: key.length, largestValueLength: low, errorAtLimit: lastError };
}

const api = {
  appendBatch,
  hydrate,
  readAll,
  summary,
  trySet,
  measureLargestValue,
  describeError,
  /** appendBatch that reports a rejection as data, to show the error is catchable where the repo calls it. */
  async appendBatchCatching(input: { at: string; type: string; pad?: string }[]) {
    try {
      return { ok: true as const, value: await appendBatch(input) };
    } catch (error) {
      return { ok: false as const, error: describeError(error) };
    }
  },
  async eraseAll() {
    const keys = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(PREFIX));
    await AsyncStorage.multiRemove(keys);
    chunks = new Map();
    manifest = { v: 1, lastSeq: 0, chunks: [] };
    return keys.length;
  },
  rawKeys: () => AsyncStorage.getAllKeys(),
  rawGet: (key: string) => AsyncStorage.getItem(key),
  rawRemove: (key: string) => AsyncStorage.removeItem(key),
  /** multiSet of values made of `length` code units each; resolves to null or the rejection's shape. */
  async tryMultiSet(entries: [string, number][]) {
    try {
      await AsyncStorage.multiSet(entries.map(([key, length]) => [key, 'x'.repeat(length)]));
      return null;
    } catch (error) {
      return { ...describeError(error), isArray: Array.isArray(error) };
    }
  },
  /** Time to stringify and write, then read and parse, one chunk of about `length` code units. */
  async timeChunk(length: number) {
    const event = { seq: 1, id: 'e1', at: '2026-12-13T10:00:00Z', type: 'checkin', pad: 'p'.repeat(160) };
    const events = Array.from({ length: Math.floor(length / JSON.stringify(event).length) }, (_, i) => ({ ...event, seq: i + 1, id: `e${i + 1}` }));
    const t0 = performance.now();
    const value = JSON.stringify(events);
    const t1 = performance.now();
    await AsyncStorage.setItem(`${PREFIX}timing`, value);
    const t2 = performance.now();
    const back = await AsyncStorage.getItem(`${PREFIX}timing`);
    const t3 = performance.now();
    const parsed = JSON.parse(back ?? '[]') as unknown[];
    const t4 = performance.now();
    await AsyncStorage.removeItem(`${PREFIX}timing`);
    return { valueLength: value.length, events: parsed.length, stringifyMs: t1 - t0, setItemMs: t2 - t1, getItemMs: t3 - t2, parseMs: t4 - t3 };
  },
};

export type SpikeStorageApi = typeof api;

// Set while the module loads, so the functions are there as soon as the route has rendered.
(globalThis as { __spikeStorage?: SpikeStorageApi }).__spikeStorage = api;

export default function StorageSpike() {
  return (
    <View>
      <Text testID="spike-storage-state">ready</Text>
    </View>
  );
}
