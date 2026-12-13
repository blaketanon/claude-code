// React bindings, part 2: the pet renderer slot (spec 2.2: "The pet layer is isolated behind PetRenderer").
// Features draw the creature with <PetSlot view={...} />, <HavenSlot view={...}>...</HavenSlot> and
// <PodSlot ... />; the components behind them come from mobile/src/pet through PortsProvider's `slots` prop,
// so no feature imports the renderer module.
import { createContext, createElement, useContext } from 'react';
import type { ComponentType, ReactElement, ReactNode } from 'react';

import type { HavenSceneProps, PetRendererProps, PodProps } from '../pet';

export type { HavenSceneProps, PetRendererProps, PodProps };

/** The Haven draws behind its children (the pet). */
export type HavenSlotProps = HavenSceneProps & { children?: ReactNode };

/**
 * What the pet-renderer module provides: `mobile/src/pet/index.ts` exports `petSlots: UiSlots`.
 * `PetRenderer` implements spec 4.1's `render(view: PetView): ReactElement` as a component.
 */
export interface UiSlots {
  PetRenderer: ComponentType<PetRendererProps>;
  HavenScene: ComponentType<HavenSlotProps>;
  Pod: ComponentType<PodProps>;
}

/** Used when no renderer was provided: draws nothing, except that the Haven still shows its children. */
export const EmptySlots: UiSlots = {
  PetRenderer: () => null,
  HavenScene: ({ children }) => (children === undefined ? null : <>{children}</>),
  Pod: () => null,
};

export const SlotsContext = createContext<UiSlots>(EmptySlots);

/** The companion, as one accessible image with a generated label. */
export function PetSlot(props: PetRendererProps): ReactElement {
  const slots = useContext(SlotsContext);
  return createElement(slots.PetRenderer, props);
}

/** The Haven scene; children are drawn in front of it. */
export function HavenSlot(props: HavenSlotProps): ReactElement {
  const slots = useContext(SlotsContext);
  return createElement(slots.HavenScene, props);
}

/** The unhatched pod of onboarding. */
export function PodSlot(props: PodProps): ReactElement {
  const slots = useContext(SlotsContext);
  return createElement(slots.Pod, props);
}
