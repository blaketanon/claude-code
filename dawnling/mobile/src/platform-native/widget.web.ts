// Widget bridge, web build. Spec 12.4: "No-op".
//
// There is no home-screen widget on web, so this is the whole implementation: `update` and `clear`
// accept the call and do nothing. Nothing is stored, so there is never anything to erase (R-ERASE-1).
import type { Widget } from '@/contracts';

export function createWidget(): Widget {
  return {
    async update() {},
    async clear() {},
  };
}
