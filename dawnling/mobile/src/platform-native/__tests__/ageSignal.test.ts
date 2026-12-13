// AgeSignal bridges (spec 10.10 R-AGE-1, 12.4): the shared contract suite, then the two promises of the
// wave-1 stubs: web answers 'not_required' in every build a user can reach, and the default build answers
// 'unknown' and can never be made to claim an adult.
//
// Who answers what is written once, on `AgeSignal` in contracts/ports/platform.ts. The web adapter is the
// "fake used in e2e" of R-AGE-1 and the only reader of `E2E_OVERRIDE_KEYS.ageSignal`; the shell does not wrap
// the port. The contract suite runs with `IS_E2E` false, so the E2E-build path is tested here (`inBuild`).
import * as fc from 'fast-check';

import type { AgeSignalValue } from '@/contracts';
import { E2E_OVERRIDE_KEYS } from '@/contracts/env';
import { ageSignalContract } from '@/contracts/ports/__contract__';

import { createAgeSignal } from '../ageSignal.ts';
import { createAgeSignal as createWebAgeSignal } from '../ageSignal.web';

type DefaultModule = typeof import('../ageSignal.ts');
type WebModule = typeof import('../ageSignal.web');

const VALUES: readonly AgeSignalValue[] = ['adult', 'under_18', 'unknown', 'not_required'];

ageSignalContract('web adapter', { web: true, create: () => createWebAgeSignal() });
ageSignalContract('default adapter (wave-1 stub)', { create: () => createAgeSignal() });

/**
 * Runs `body` with localStorage holding `storage` and, when `e2e` is set, with the modules loaded afresh as
 * an EXPO_PUBLIC_E2E=1 build would load them (the build variable is read once, when contracts/env.ts loads).
 */
async function inBuild<T>(build: { e2e: boolean; storage?: Record<string, string> }, body: (modules: { web: WebModule; native: DefaultModule }) => Promise<T>): Promise<T> {
  const globals = globalThis as { localStorage?: unknown };
  const savedStorage = globals.localStorage;
  const savedFlag = process.env.EXPO_PUBLIC_E2E;
  if (build.e2e) process.env.EXPO_PUBLIC_E2E = '1';
  else delete process.env.EXPO_PUBLIC_E2E;
  const storage = build.storage;
  if (storage) globals.localStorage = { getItem: (key: string) => storage[key] ?? null };
  else delete globals.localStorage;
  try {
    let web: WebModule | undefined;
    let native: DefaultModule | undefined;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      web = require('../ageSignal.web') as WebModule;
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      native = require('../ageSignal.ts') as DefaultModule;
    });
    if (!web || !native) throw new Error('the age-signal modules did not load');
    return await body({ web, native });
  } finally {
    if (savedFlag === undefined) delete process.env.EXPO_PUBLIC_E2E;
    else process.env.EXPO_PUBLIC_E2E = savedFlag;
    if (savedStorage === undefined) delete globals.localStorage;
    else globals.localStorage = savedStorage;
  }
}

describe('R-AGE-1 AgeSignal, web adapter', () => {
  it("R-AGE-1: always answers 'not_required' on web", async () => {
    const signal = createWebAgeSignal();
    for (let read = 0; read < 5; read += 1) expect(await signal.read()).toBe('not_required');
  });

  it("R-AGE-1: outside an E2E build the override key in localStorage changes nothing: still 'not_required'", async () => {
    for (const stored of VALUES) {
      const answer = await inBuild({ e2e: false, storage: { [E2E_OVERRIDE_KEYS.ageSignal]: stored } }, ({ web }) => web.createAgeSignal().read());
      expect(answer).toBe('not_required');
    }
  });

  it('R-AGE-1: in an E2E build the adapter is the fake: it answers the value a test stored, read afresh each time', async () => {
    for (const stored of VALUES) {
      const answer = await inBuild({ e2e: true, storage: { [E2E_OVERRIDE_KEYS.ageSignal]: stored } }, ({ web }) => web.createAgeSignal().read());
      expect(answer).toBe(stored);
    }
    const storage: Record<string, string> = {};
    const answers = await inBuild({ e2e: true, storage }, async ({ web }) => {
      const signal = web.createAgeSignal();
      const before = await signal.read();
      storage[E2E_OVERRIDE_KEYS.ageSignal] = 'under_18';
      return [before, await signal.read()];
    });
    expect(answers).toEqual(['not_required', 'under_18']);
  });

  it("R-AGE-1: an E2E build with no override, no localStorage or a value that is not one of the four answers 'not_required'", async () => {
    expect(await inBuild({ e2e: true, storage: {} }, ({ web }) => web.createAgeSignal().read())).toBe('not_required');
    expect(await inBuild({ e2e: true }, ({ web }) => web.createAgeSignal().read())).toBe('not_required');
    for (const stored of ['', 'ADULT', 'adult ', 'over_18', 'true', 'null']) {
      const answer = await inBuild({ e2e: true, storage: { [E2E_OVERRIDE_KEYS.ageSignal]: stored } }, ({ web }) => web.createAgeSignal().read());
      expect(answer).toBe('not_required');
    }
  });

  it("R-AGE-1 (property): whatever the override reader returns, the answer is the stored value when it is one of the four and 'not_required' otherwise", async () => {
    const arbStored = fc.oneof(fc.constantFrom<string | null>(...VALUES, null), fc.string());
    await fc.assert(
      fc.asyncProperty(arbStored, async (stored) => {
        const answer = await createWebAgeSignal({ readOverride: () => stored }).read();
        const expected = VALUES.find((value) => value === stored) ?? 'not_required';
        expect(answer).toBe(expected);
      })
    );
  });

  it("R-AGE-1: never rejects: an override reader that throws is the same as no override", async () => {
    const signal = createWebAgeSignal({
      readOverride: () => {
        throw new Error('storage is not available');
      },
    });
    await expect(signal.read()).resolves.toBe('not_required');
  });
});

describe('R-AGE-1 AgeSignal, default adapter (wave-1 stub)', () => {
  it("R-AGE-1: with no native bridge yet, every read answers 'unknown': never 'adult', never 'not_required'", async () => {
    const signal = createAgeSignal();
    for (let read = 0; read < 5; read += 1) expect(await signal.read()).toBe('unknown');
  });

  it("R-AGE-1: nothing can make the stub claim an adult: it reads no override, in an E2E build or any other", async () => {
    for (const e2e of [false, true]) {
      for (const stored of VALUES) {
        const answer = await inBuild({ e2e, storage: { [E2E_OVERRIDE_KEYS.ageSignal]: stored } }, ({ native }) => native.createAgeSignal().read());
        expect(answer).toBe('unknown');
      }
    }
  });
});
