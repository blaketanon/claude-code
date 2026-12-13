// "Is a sheet open?", published by the overlay host and read by everything that must step back while one is:
// ScreenFrame hides its body from the keyboard and the screen reader and points its back control at the
// sheet; the shell's tab bar does the same with `useOverlayOpen()`.
//
// The state belongs to one UI bus (one app, or one test), so it is kept per bus and needs no provider. With
// no overlay host mounted nothing is ever published, and a screen rendered alone is never hidden.
import { useSyncExternalStore } from 'react';

import { usePorts } from '@/contracts/ports/react';
import type { UiBus } from '@/contracts/uiBus';

interface Presence {
  open: boolean;
  /** Closes the top sheet; set by the overlay host while it is mounted. */
  closeTop: (() => boolean) | null;
  listeners: Set<() => void>;
  subscribe: (listener: () => void) => () => void;
  get: () => boolean;
}

const byBus = new WeakMap<UiBus, Presence>();

function presenceOf(ui: UiBus): Presence {
  const known = byBus.get(ui);
  if (known) return known;
  const listeners = new Set<() => void>();
  const presence: Presence = {
    open: false,
    closeTop: null,
    listeners,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    get: () => presence.open,
  };
  byBus.set(ui, presence);
  return presence;
}

/** Called by the overlay host whenever its stack changes, and with `false` when it unmounts. */
export function publishOverlayOpen(ui: UiBus, open: boolean): void {
  const presence = presenceOf(ui);
  if (presence.open === open) return;
  presence.open = open;
  for (const listener of [...presence.listeners]) listener();
}

/** Called by the overlay host: how to close its top sheet (null when the host unmounts). */
export function registerOverlayCloser(ui: UiBus, closeTop: (() => boolean) | null): void {
  presenceOf(ui).closeTop = closeTop;
}

/**
 * Closes the sheet on top, exactly as Android's back button and Escape do (a confirmation is answered "no").
 * Returns false, and does nothing, when no sheet is open. This is what a screen's own back control calls
 * first, so that "back" never leaves the screen behind an open sheet.
 */
export function closeTopOverlay(ui: UiBus): boolean {
  return presenceOf(ui).closeTop?.() ?? false;
}

/** The published state, for handlers and tests. In render use `useOverlayOpen()`. */
export function isOverlayOpenOn(ui: UiBus): boolean {
  return presenceOf(ui).open;
}

/**
 * true while the overlay host is drawing a sheet (Help, a confirmation, a safety card, ...). Whatever lies
 * under the sheet must then be out of reach of the keyboard and the screen reader; the header row with the
 * Help button stays reachable (spec 6.1).
 */
export function useOverlayOpen(): boolean {
  const { ui } = usePorts();
  const presence = presenceOf(ui);
  return useSyncExternalStore(presence.subscribe, presence.get, presence.get);
}
