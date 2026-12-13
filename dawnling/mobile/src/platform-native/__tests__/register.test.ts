// `nativePorts` as the composition root receives it (contracts: `@/platform-native/register`).
// Jest resolves the default file of each bridge, as iOS and Android do. The last block loads the register
// with the `.web.ts` files in their place, which is what Metro does for a web bundle.
import type { NativePorts } from '@/contracts';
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
  const loadWebRegister = (): RegisterModule => {
    let loaded: RegisterModule | undefined;
    jest.isolateModules(() => {
      jest.doMock('../attest', () => jest.requireActual('../attest.web'));
      jest.doMock('../widget', () => jest.requireActual('../widget.web'));
      jest.doMock('../ageSignal', () => jest.requireActual('../ageSignal.web'));
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      loaded = require('../register') as RegisterModule;
    });
    jest.dontMock('../attest');
    jest.dontMock('../widget');
    jest.dontMock('../ageSignal');
    if (!loaded) throw new Error('the register did not load');
    return loaded;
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
});
