// Attest bridges (spec 12.4, 12.10): the shared contract suite, then what the wave-1 stubs promise.
import * as fc from 'fast-check';

import type { Attest } from '@/contracts';
import { attestContract } from '@/contracts/ports/__contract__';

import { createAttest } from '../attest.ts';
import { createAttest as createWebAttest } from '../attest.web';

attestContract('web adapter', { available: false, create: () => createWebAttest() });
attestContract('default adapter (wave-1 stub)', { available: false, create: () => createAttest() });

const ADAPTERS: readonly (readonly [string, () => Attest])[] = [
  ['web adapter', createWebAttest],
  ['default adapter (wave-1 stub)', createAttest],
];

describe.each(ADAPTERS)('12.4 Attest, %s: unavailable, so only the development bypass can issue a token', (_name, create) => {
  it('12.4: says it is unavailable every time it is asked', async () => {
    const attest = create();
    expect(await attest.isAvailable()).toBe(false);
    await attest.attest('bm9uY2U');
    expect(await attest.isAvailable()).toBe(false);
  });

  it('12.4 (property): no nonce ever yields an attestation, and the call never rejects', async () => {
    const attest = create();
    await fc.assert(
      fc.asyncProperty(fc.string(), async (nonce) => {
        expect(await attest.attest(nonce)).toBeNull();
      })
    );
  });
});
