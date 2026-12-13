// Widget bridge, default build (iOS and Android). Spec 12.10; feature V33.
//
// WAVE-1 STUB. There is no widget target yet, so there is nowhere to share data to: `update` and `clear`
// accept the call and do nothing. Nothing is written anywhere, in particular not to plaintext storage
// that a later widget extension could read by accident. The expo-widgets bridge (and the widget glyphs)
// are written and checked on devices in wave 5 (gate G7b).
//
// `clear` always resolves: "erase everything" (R-ERASE-1) calls it and must never fail on this step.
//
// Metro picks `widget.web.ts` on web and this file everywhere else. Both export the same names.
import type { Widget } from '@/contracts';

export function createWidget(): Widget {
  return {
    async update() {},
    async clear() {},
  };
}
