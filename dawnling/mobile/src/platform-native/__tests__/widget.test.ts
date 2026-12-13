// Widget bridges (spec 12.4, 12.10): the shared contract suite, then what the wave-1 no-ops promise.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as fc from 'fast-check';

import type { Widget, WidgetData } from '@/contracts';
import { widgetContract } from '@/contracts/ports/__contract__';
import { arbStage } from '@/contracts/testing/arbitraries';

import { createWidget } from '../widget.ts';
import { createWidget as createWebWidget } from '../widget.web';

// A no-op adapter cannot say what the extension can read, so it passes no `shared()` (see the suite).
widgetContract('web adapter', { create: () => ({ widget: createWebWidget() }) });
widgetContract('default adapter (wave-1 stub)', { create: () => ({ widget: createWidget() }) });

const arbWidgetData: fc.Arbitrary<WidgetData> = fc.record({
  species: fc.constantFrom<WidgetData['species']>('cairnlet', 'lullmere', 'duskloaf'),
  stage: arbStage,
  seed: fc.nat(),
  dawnPalette: fc.boolean(),
  heroNumber: fc.option(fc.nat({ max: 100_000 }), { nil: null }),
});

type StorageSpy = { getItem: jest.Mock; setItem: jest.Mock; removeItem: jest.Mock; clear: jest.Mock };
const storageSpy = (): StorageSpy => ({ getItem: jest.fn(() => null), setItem: jest.fn(), removeItem: jest.fn(), clear: jest.fn() });

const ADAPTERS: readonly (readonly [string, () => Widget])[] = [
  ['web adapter', createWebWidget],
  ['default adapter (wave-1 stub)', createWidget],
];

describe.each(ADAPTERS)('12.10 Widget, %s: a no-op until the widget target exists', (_name, create) => {
  const globals = globalThis as { localStorage?: unknown; sessionStorage?: unknown };
  const saved = { local: globals.localStorage, session: globals.sessionStorage };
  let local: StorageSpy;
  let session: StorageSpy;

  beforeEach(() => {
    local = storageSpy();
    session = storageSpy();
    globals.localStorage = local;
    globals.sessionStorage = session;
    jest.clearAllMocks();
  });
  afterEach(() => {
    if (saved.local === undefined) delete globals.localStorage;
    else globals.localStorage = saved.local;
    if (saved.session === undefined) delete globals.sessionStorage;
    else globals.sessionStorage = saved.session;
  });

  it('12.10 (property): accepts any widget data, resolves with nothing and leaves the data as it was', async () => {
    const widget = create();
    await fc.assert(
      fc.asyncProperty(arbWidgetData, async (data) => {
        const given = Object.freeze({ ...data });
        expect(await widget.update(given)).toBeUndefined();
        expect(given).toEqual(data);
      })
    );
  });

  it('12.10: writes nothing to any storage, so nothing plaintext exists outside the sealed store', async () => {
    const widget = create();
    await widget.update({ species: 'duskloaf', stage: 4, seed: 7, dawnPalette: true, heroNumber: 31 });
    await widget.clear();
    for (const storage of [local, session]) {
      expect(storage.getItem).not.toHaveBeenCalled();
      expect(storage.setItem).not.toHaveBeenCalled();
      expect(storage.removeItem).not.toHaveBeenCalled();
      expect(storage.clear).not.toHaveBeenCalled();
    }
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
    expect(AsyncStorage.multiSet).not.toHaveBeenCalled();
    expect(await AsyncStorage.getAllKeys()).toEqual([]);
  });

  it('R-ERASE-1: clear() resolves whether or not anything was ever shared, so an erase never fails on the widget step', async () => {
    const widget = create();
    expect(await widget.clear()).toBeUndefined();
    expect(await widget.clear()).toBeUndefined();
    await widget.update({ species: 'lullmere', stage: 1, seed: 1, dawnPalette: false, heroNumber: null });
    expect(await widget.clear()).toBeUndefined();
  });
});
