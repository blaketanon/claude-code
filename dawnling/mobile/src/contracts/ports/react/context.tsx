// React bindings, part 1: the Ports context. This is the ONLY way a feature reaches an implementation
// (spec 12.4: "Features never import each other or any implementation; they use usePorts()").
// React-importing file: pure domain code must not import anything from ports/react.
import { createContext, useContext } from 'react';
import type { ReactElement, ReactNode } from 'react';

import type { Ports } from '../ports';
import { EmptySlots, SlotsContext } from './slots';
import type { UiSlots } from './slots';

const PortsContext = createContext<Ports | null>(null);

export interface PortsProviderProps {
  /** Built once by the composition root (shell/compose.ts) or by `createFakePorts()` in a test. Must be a stable object. */
  ports: Ports;
  /** The pet renderer's components (mobile/src/pet). Omit them in a test that draws no creature. */
  slots?: UiSlots;
  children: ReactNode;
}

export function PortsProvider({ ports, slots, children }: PortsProviderProps): ReactElement {
  return (
    <PortsContext.Provider value={ports}>
      <SlotsContext.Provider value={slots ?? EmptySlots}>{children}</SlotsContext.Provider>
    </PortsContext.Provider>
  );
}

/** Every port. Throws when no `PortsProvider` is above the component: a screen never runs without its ports. */
export function usePorts(): Ports {
  const ports = useContext(PortsContext);
  if (ports === null) throw new Error('usePorts() needs a <PortsProvider> above it (shell/compose.ts, or renderWithPorts in a test)');
  return ports;
}
