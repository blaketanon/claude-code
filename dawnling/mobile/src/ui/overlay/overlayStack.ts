// The overlay host's state: a stack of open overlays, changed only by UI-bus events. Plain TypeScript, no
// React, so the rules are unit-tested on their own.
//
//   overlay/open     puts the overlay on top. An overlay of the same kind that is already open is replaced
//                    (two Help sheets make no sense); a confirmation is the exception, each has its own id.
//   overlay/close    removes the named kind, or the top overlay when no kind is given.
//   overlay/result   removes the confirmation it answers.
// Only the top overlay is drawn. The ones under it stay mounted but hidden, so they keep their state, and
// show again when it closes.
import type { OverlayKind, OverlayRequest, UiEvent } from '@/contracts/uiBus';

export interface OverlayEntry {
  /** Unique while the host lives; the React key of the sheet. */
  key: number;
  request: OverlayRequest;
}

export interface OverlayState {
  stack: readonly OverlayEntry[];
  nextKey: number;
}

export const EMPTY_OVERLAYS: OverlayState = { stack: [], nextKey: 1 };

const sameSlot = (a: OverlayRequest, b: OverlayRequest): boolean => {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'confirm' && b.kind === 'confirm') return a.id === b.id;
  return true;
};

export function overlayReducer(state: OverlayState, event: UiEvent): OverlayState {
  switch (event.type) {
    case 'overlay/open': {
      const kept = state.stack.filter((entry) => !sameSlot(entry.request, event.overlay));
      return { stack: [...kept, { key: state.nextKey, request: event.overlay }], nextKey: state.nextKey + 1 };
    }
    case 'overlay/close': {
      if (state.stack.length === 0) return state;
      const stack = event.kind === undefined ? state.stack.slice(0, -1) : state.stack.filter((entry) => entry.request.kind !== event.kind);
      return stack.length === state.stack.length ? state : { ...state, stack };
    }
    case 'overlay/result': {
      const stack = state.stack.filter((entry) => !(entry.request.kind === 'confirm' && entry.request.id === event.id));
      return stack.length === state.stack.length ? state : { ...state, stack };
    }
    default:
      return state;
  }
}

/** The overlay that is drawn: the top of the stack, or null. */
export function topOverlay(state: OverlayState): OverlayEntry | null {
  return state.stack.length === 0 ? null : state.stack[state.stack.length - 1];
}

/** Is an overlay of this kind open anywhere in the stack? */
export function isOverlayOpen(state: OverlayState, kind: OverlayKind): boolean {
  return state.stack.some((entry) => entry.request.kind === kind);
}
