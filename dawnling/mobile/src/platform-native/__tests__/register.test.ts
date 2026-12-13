// `nativePorts` as the composition root receives it (contracts: `@/platform-native/register`).
// Jest resolves the default file of each bridge, as iOS and Android do. The last block loads the register
// with the `.web.ts` files in their place, which is what Metro does for a web bundle.
//
// The composition root passes this object straight to `createPlatformPorts`: the shell does not wrap a port
// (see `AgeSignal` in contracts/ports/platform.ts), so the E2E override is tested on the registered object too.
import type { NativePorts } from '@/contracts';
import { E2E_OVERRIDE_KEYS } from '@/contracts/env';
import { ageSignalContract, attestContract, widgetContract } from '@/contracts/ports/__contract__';

import * as ageSignalDefault from '../ageSignal.ts';
import * as ageSignalWeb from '../ageSignal.web';
import * as attestDefault from '../attest.ts';
import * as attestWeb from '../attest.web';
import { nativePorts } from '../register';
import * as widgetDefault from '../widget.ts';
import * as widgetWeb from '../widget.web';

type RegisterModule = typeof import('../register');

attestContract('nativePorts.attest', { available: false, create: () => nativePorts.attest });
widgetContract('nativePorts.widget', { create: () => ({ widget: nativePorts.widget }) });
ageSignalContract('nativePorts.ageSignal', { create: () => nativePorts.ageSignal });

describe('12.4 nativePorts', () => {
  it('12.4: holds exactly the three native-track ports and cannot be rebound', () => {
    const ports: NativePorts = nativePorts;
    expect(Object.keys(ports).sort()).toEqual(['ageSignal', 'attest', 'widget']);
    expect(Object.isFrozen(ports)).toBe(true);
  });

  it('12.4: until the real bridges exist it fails safe: no attestation, no shared widget data, no adult claim', async () => {
    expect(await nativePorts.attest.isAvailable()).toBe(false);
    expect(await nativePorts.attest.attest('bm9uY2U')).toBeNull();
    expect(await nativePorts.widget.update({ species: 'cairnlet', stage: 1, seed: 1, dawnPalette: false, heroNumber: null })).toBeUndefined();
    expect(await nativePorts.widget.clear()).toBeUndefined();
    expect(await nativePorts.ageSignal.read()).toBe('unknown');
  });

  it('12.4: each web file exports what its default file exports, so one register.ts serves every platform', () => {
    // Checked by the compiler as well: a web module must be usable wherever the default module is.
    const pairs: readonly (readonly [object, object])[] = [
      [attestDefault satisfies typeof attestWeb, attestWeb satisfies typeof attestDefault],
      [widgetDefault satisfies typeof widgetWeb, widgetWeb satisfies typeof widgetDefault],
      [ageSignalDefault satisfies typeof ageSignalWeb, ageSignalWeb satisfies typeof ageSignalDefault],
    ];
    for (const [byDefault, onWeb] of pairs) expect(Object.keys(onWeb).sort()).toEqual(Object.keys(byDefault).sort());
  });
});

describe('12.4 nativePorts in a web bundle', () => {
  /**
   * Loads the register afresh as a web bundle holds it. With `e2e`, as an EXPO_PUBLIC_E2E=1 build loads it
   * (the build variable is read once, when contracts/env.ts loads); otherwise as a build a user can reach.
   */
  const loadWebRegister = (build: { e2e?: boolean } = {}): RegisterModule => {
    const savedFlag = process.env.EXPO_PUBLIC_E2E;
    if (build.e2e) process.env.EXPO_PUBLIC_E2E = '1';
    else delete process.env.EXPO_PUBLIC_E2E;
    let loaded: RegisterModule | undefined;
    try {
      jest.isolateModules(() => {
        jest.doMock('../attest', () => jest.requireActual('../attest.web'));
        jest.doMock('../widget', () => jest.requireActual('../widget.web'));
        jest.doMock('../ageSignal', () => jest.requireActual('../ageSignal.web'));
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        loaded = require('../register') as RegisterModule;
      });
    } finally {
      jest.dontMock('../attest');
      jest.dontMock('../widget');
      jest.dontMock('../ageSignal');
      if (savedFlag === undefined) delete process.env.EXPO_PUBLIC_E2E;
      else process.env.EXPO_PUBLIC_E2E = savedFlag;
    }
    if (!loaded) throw new Error('the register did not load');
    return loaded;
  };

  /** Runs `body` with localStorage holding `storage` (read at the moment of each `read()`), then puts it back. */
  const withLocalStorage = async <T>(storage: Record<string, string>, body: () => Promise<T>): Promise<T> => {
    const globals = globalThis as { localStorage?: unknown };
    const saved = globals.localStorage;
    globals.localStorage = { getItem: (key: string) => storage[key] ?? null };
    try {
      return await body();
    } finally {
      if (saved === undefined) delete globals.localStorage;
      else globals.localStorage = saved;
    }
  };

  it('12.4: loads and runs with every native-only capability stubbed', async () => {
    const web = loadWebRegister().nativePorts;
    expect(Object.keys(web).sort()).toEqual(['ageSignal', 'attest', 'widget']);
    expect(await web.attest.isAvailable()).toBe(false);
    expect(await web.attest.attest('bm9uY2U')).toBeNull();
    expect(await web.widget.update({ species: 'cairnlet', stage: 1, seed: 1, dawnPalette: false, heroNumber: null })).toBeUndefined();
    expect(await web.widget.clear()).toBeUndefined();
  });

  it("R-AGE-1: the registered web age signal answers 'not_required'", async () => {
    const web = loadWebRegister().nativePorts;
    expect(await web.ageSignal.read()).toBe('not_required');
    expect(await web.ageSignal.read()).toBe('not_required');
  });

  it("R-AGE-1: outside an E2E build a stored override changes nothing in the registered web age signal: still 'not_required'", async () => {
    for (const stored of ['adult', 'under_18', 'unknown', 'not_required']) {
      const answer = await withLocalStorage({ [E2E_OVERRIDE_KEYS.ageSignal]: stored }, () => loadWebRegister().nativePorts.ageSignal.read());
      expect(answer).toBe('not_required');
    }
  });

  it('R-AGE-1: in an E2E build the registered web age signal is itself the e2e fake: it answers the stored override as registered, read afresh, with nothing wrapped around it', async () => {
    const storage: Record<string, string> = {};
    const answers = await withLocalStorage(storage, async () => {
      const web = loadWebRegister({ e2e: true }).nativePorts;
      const before = await web.ageSignal.read();
      storage[E2E_OVERRIDE_KEYS.ageSignal] = 'under_18';
      const stored = await web.ageSignal.read();
      storage[E2E_OVERRIDE_KEYS.ageSignal] = 'over_18';
      return [before, stored, await web.ageSignal.read()];
    });
    expect(answers).toEqual(['not_required', 'under_18', 'not_required']);
  });
});

describe('12.4 nativePorts on iOS and Android (the default files)', () => {
  it("R-AGE-1: the registered default age signal reads no override, in an E2E build or any other: 'unknown', never an unfounded 'adult'", async () => {
    const globals = globalThis as { localStorage?: unknown };
    const savedStorage = globals.localStorage;
    const savedFlag = process.env.EXPO_PUBLIC_E2E;
    globals.localStorage = { getItem: (key: string) => (key === E2E_OVERRIDE_KEYS.ageSignal ? 'adult' : null) };
    try {
      for (const e2e of [false, true]) {
        if (e2e) process.env.EXPO_PUBLIC_E2E = '1';
        else delete process.env.EXPO_PUBLIC_E2E;
        let loaded: RegisterModule | undefined;
        jest.isolateModules(() => {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          loaded = require('../register') as RegisterModule;
        });
        if (!loaded) throw new Error('the register did not load');
        expect(await loaded.nativePorts.ageSignal.read()).toBe('unknown');
      }
    } finally {
      if (savedFlag === undefined) delete process.env.EXPO_PUBLIC_E2E;
      else process.env.EXPO_PUBLIC_E2E = savedFlag;
      if (savedStorage === undefined) delete globals.localStorage;
      else globals.localStorage = savedStorage;
    }
  });
});
