// How the kit leaves a screen. Components in the kit navigate through this hook, never through the router
// directly, for one reason: a button inside an overlay sheet must close the sheet before it navigates, or the
// sheet would sit on top of the screen it just opened.
import { router } from 'expo-router';
import type { Href } from 'expo-router';
import { createContext, useContext, useMemo } from 'react';

import { ROUTES } from '@/contracts/routes';

/** Set by the overlay host around a sheet's content: closes that sheet. null outside an overlay. */
export const OverlayScopeContext = createContext<(() => void) | null>(null);

/**
 * Set by the overlay host around a sheet's content: false while another sheet covers this one. A covered
 * sheet stays mounted (so it keeps its state) but is not drawn and takes no focus. true outside an overlay.
 */
export const OverlayActiveContext = createContext<boolean>(true);

/** Closes the sheet this component is drawn in; does nothing on an ordinary screen. */
export function useCloseOverlay(): () => void {
  const close = useContext(OverlayScopeContext);
  return useMemo(() => close ?? (() => {}), [close]);
}

export interface KitNavigation {
  /** `router.push` of a ROUTES value, after closing the enclosing sheet. */
  push(route: string): void;
  replace(route: string): void;
  /** Back, or Home when there is nothing to go back to (a deep link). */
  back(): void;
}

export function useKitNavigation(): KitNavigation {
  const closeOverlay = useCloseOverlay();
  return useMemo<KitNavigation>(
    () => ({
      push(route) {
        closeOverlay();
        router.push(route as Href);
      },
      replace(route) {
        closeOverlay();
        router.replace(route as Href);
      },
      back() {
        closeOverlay();
        if (router.canGoBack()) router.back();
        else router.replace(ROUTES.tabs.home as Href);
      },
    }),
    [closeOverlay]
  );
}
