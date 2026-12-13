// React bindings, part 3: typed hooks built on useSyncExternalStore, so features subscribe to exactly what
// they render and never import the state module. Every hook re-renders only when its selected value changes.
//
// RENDER RULE (the React Compiler is on, app.json): a port is one stable object, so the compiler memoises a
// call such as `ports.clock.now()`, `ports.stores.pet.get()` or `ports.safety.resolve(...)` made during
// render and never runs it again. In render, read changing things ONLY through these hooks (`useNow`,
// `useStore`, `useJourney`, `useSafetyKit`, ...); call port methods freely in event handlers and effects.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { onboardingMarkers, onboardingStage, rootGate } from '../../selectors';
import type { OnboardingStage, RootGate } from '../../selectors';
import type {
  ChatTurn, ConfigCache, Consents, GateState, IsoInstant, JourneyEvent, JourneyState, MemoryState, Pet, Settings, UiMemory, UserContent,
} from '../../types';
import type { AppLockState, HapticEvent, Unsubscribe } from '../platform';
import type { DeriveInput } from '../rules';
import type { SafetyKit } from '../safety';
import type { AiStatus, AppStatus } from '../services';
import type { ReadableStore, SessionInfo } from '../stores';
import { usePorts } from './context';

type Equal<S> = (a: S, b: S) => boolean;
const identity = <T>(value: T): T => value;

/**
 * A getter of `selector(getSnapshot())` that keeps returning the same selected value while the snapshot is
 * the same reference or `isEqual` says the selection is unchanged. Plain function, no React: the cache lives
 * in its closure.
 */
export function createSelectedGetter<T, S>(getSnapshot: () => T, selector: (snapshot: T) => S, isEqual: Equal<S> = Object.is): () => S {
  let hasValue = false;
  let lastSnapshot: T;
  let lastSelected: S;
  return (): S => {
    const snapshot = getSnapshot();
    if (hasValue && Object.is(snapshot, lastSnapshot)) return lastSelected;
    const selected = selector(snapshot);
    lastSnapshot = snapshot;
    if (hasValue && isEqual(lastSelected, selected)) return lastSelected;
    hasValue = true;
    lastSelected = selected;
    return selected;
  };
}

/**
 * Subscribes to an external source and returns `selector(snapshot)`. The selected value keeps its identity
 * while `isEqual` says it is unchanged, so a selector may build a new object on every call (pass
 * `shallowEqual`). `getSnapshot` must return the same reference until the source changes.
 */
export function useExternal<T, S>(
  subscribe: (listener: () => void) => Unsubscribe,
  getSnapshot: () => T,
  selector: (snapshot: T) => S,
  isEqual: Equal<S> = Object.is
): S {
  const getSelected = useMemo(() => createSelectedGetter(getSnapshot, selector, isEqual), [getSnapshot, selector, isEqual]);
  return useSyncExternalStore(subscribe, getSelected, getSelected);
}

/** Equality for selectors that return a flat object or array of primitives. */
export function shallowEqual<S>(a: S, b: S): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  return keysA.every((key) => Object.prototype.hasOwnProperty.call(right, key) && Object.is(left[key], right[key]));
}

/** Any `ReadableStore`: `useStore(ports.stores.pet)`, `useStore(ports.stores.settings, (s) => s.theme)`. */
export function useStore<T>(store: ReadableStore<T>): T;
export function useStore<T, S>(store: ReadableStore<T>, selector: (value: T) => S, isEqual?: Equal<S>): S;
export function useStore<T, S>(store: ReadableStore<T>, selector?: (value: T) => S, isEqual?: Equal<S>): T | S {
  const subscribe = useCallback((listener: () => void) => store.subscribe(listener), [store]);
  const getSnapshot = useCallback(() => store.get(), [store]);
  return useExternal<T, T | S>(subscribe, getSnapshot, selector ?? identity, isEqual as Equal<T | S> | undefined);
}

// ---- journey ----

/** The derived journey: `useJourney()` for all of it, `useJourney((j) => j.flags.paused)` for a part. */
export function useJourney(): JourneyState;
export function useJourney<S>(selector: (state: JourneyState) => S, isEqual?: Equal<S>): S;
export function useJourney<S>(selector?: (state: JourneyState) => S, isEqual?: Equal<S>): JourneyState | S {
  const { journey } = usePorts();
  const subscribe = useCallback((listener: () => void) => journey.subscribe(listener), [journey]);
  const getSnapshot = useCallback(() => journey.getState(), [journey]);
  return useExternal<JourneyState, JourneyState | S>(subscribe, getSnapshot, selector ?? identity, isEqual as Equal<JourneyState | S> | undefined);
}

/** The raw log (calendar, day detail): `useJourneyEvents()` or `useJourneyEvents((events) => ...)`. */
export function useJourneyEvents(): readonly JourneyEvent[];
export function useJourneyEvents<S>(selector: (events: readonly JourneyEvent[]) => S, isEqual?: Equal<S>): S;
export function useJourneyEvents<S>(selector?: (events: readonly JourneyEvent[]) => S, isEqual?: Equal<S>): readonly JourneyEvent[] | S {
  const { journey } = usePorts();
  const subscribe = useCallback((listener: () => void) => journey.subscribe(listener), [journey]);
  const getSnapshot = useCallback(() => journey.getEvents(), [journey]);
  return useExternal<readonly JourneyEvent[], readonly JourneyEvent[] | S>(
    subscribe,
    getSnapshot,
    selector ?? identity,
    isEqual as Equal<readonly JourneyEvent[] | S> | undefined
  );
}

// ---- the small stores ----

export function useSettings(): Settings;
export function useSettings<S>(selector: (settings: Settings) => S, isEqual?: Equal<S>): S;
export function useSettings<S>(selector?: (settings: Settings) => S, isEqual?: Equal<S>): Settings | S {
  const { stores } = usePorts();
  return useStore<Settings, Settings | S>(stores.settings, selector ?? identity, isEqual as Equal<Settings | S> | undefined);
}

/** null until the companion has hatched. */
export function usePet(): Pet | null {
  return useStore(usePorts().stores.pet);
}

export function useContent(): UserContent;
export function useContent<S>(selector: (content: UserContent) => S, isEqual?: Equal<S>): S;
export function useContent<S>(selector?: (content: UserContent) => S, isEqual?: Equal<S>): UserContent | S {
  const { stores } = usePorts();
  return useStore<UserContent, UserContent | S>(stores.content, selector ?? identity, isEqual as Equal<UserContent | S> | undefined);
}

export function useMemory(): MemoryState {
  return useStore(usePorts().stores.memory);
}
/** null until the age gate has been passed. */
export function useConsents(): Consents | null {
  return useStore(usePorts().stores.consents);
}
/** null until the age gate has been answered. */
export function useGate(): GateState | null {
  return useStore(usePorts().stores.gate);
}
export function useConfigCache(): ConfigCache {
  return useStore(usePorts().stores.config);
}
export function useUiMemory(): UiMemory {
  return useStore(usePorts().stores.ui);
}
export function useSession(): SessionInfo {
  return useStore(usePorts().stores.session);
}

/** Every turn Talk shows, oldest first, held (unsaved) user turns included. */
export function useChatTurns(): readonly ChatTurn[] {
  const { chat } = usePorts();
  const subscribe = useCallback((listener: () => void) => chat.subscribe(listener), [chat]);
  const getSnapshot = useCallback(() => chat.getTurns(), [chat]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

// ---- services ----

export function useAppStatus(): AppStatus {
  return useStore(usePorts().data.status);
}
export function useAppLock(): AppLockState {
  const { appLock } = usePorts();
  const subscribe = useCallback((listener: () => void) => appLock.subscribe(listener), [appLock]);
  const getSnapshot = useCallback(() => appLock.getState(), [appLock]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
export function useAiStatus(): AiStatus {
  const { ai } = usePorts();
  const subscribe = useCallback((listener: () => void) => ai.subscribe(listener), [ai]);
  const getSnapshot = useCallback(() => ai.getStatus(), [ai]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * The safety kit for use in render. It re-renders the component on EVERY kit notification (registry, declared
 * region, supporters, nickname, companion name) and returns a NEW kit object each time, so that
 * `safety.resolve(...)` and `safety.renderLine(...)` are recomputed: the kit port itself is one stable
 * object, and with the React Compiler on (app.json) a call on a stable object would be memoised and go stale.
 * Use this hook, never `usePorts().safety`, for anything drawn; event handlers may use either.
 */
export function useSafetyKit(): SafetyKit {
  const { safety } = usePorts();
  // The snapshot is a counter of notifications: the kit has no single value that changes with all its inputs.
  const version = useRef(0);
  const subscribe = useCallback(
    (listener: () => void) =>
      safety.subscribe(() => {
        version.current += 1;
        listener();
      }),
    [safety]
  );
  const getSnapshot = useCallback(() => version.current, []);
  const current = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return useMemo<SafetyKit>(
    () => ({
      screen: (text) => safety.screen(text),
      isSensitiveForMemory: (text) => safety.isSensitiveForMemory(text),
      template: (id) => safety.template(id),
      resultCards: (input) => safety.resultCards(input),
      bodyCheck: () => safety.bodyCheck(),
      plainLine: (lineId) => safety.plainLine(lineId),
      registry: () => safety.registry(),
      region: () => safety.region(),
      resolve: (kind, options) => safety.resolve(kind, options),
      renderLine: (wireText, slots, options) => safety.renderLine(wireText, slots, options),
      subscribe: (listener) => safety.subscribe(listener),
    }),
    // `current` is the reason this memo exists: a new object per notification.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [safety, current]
  );
}

/**
 * The clock for use in render: `Clock.now()` when the component mounted, re-read every `everyMs` (default one
 * minute, which is enough for the time bucket, quiet hours and "about {h} hours"). The state module re-derives
 * the journey on its own timer; this hook is only for what a screen computes from the time itself.
 */
export function useNow(everyMs = 60_000): IsoInstant {
  const { clock } = usePorts();
  const [now, setNow] = useState<IsoInstant>(() => clock.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(clock.now()), everyMs);
    return () => clearInterval(timer);
  }, [clock, everyMs]);
  return now;
}

/**
 * The input of the derive behind `useJourney()` (`JourneyStore.getDeriveInput`): pass it to any
 * `journeyRules` function (`checkInQuestion`, `confirmableRange`, `lapseContext`, `weekSummary`, ...).
 */
export function useDeriveInput(): DeriveInput {
  const { journey } = usePorts();
  const subscribe = useCallback((listener: () => void) => journey.subscribe(listener), [journey]);
  const getSnapshot = useCallback(() => journey.getDeriveInput(), [journey]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * The root gate in force and the onboarding stage (6.1; `rootGate`, `onboardingStage` in ../../selectors.ts).
 * The shell redirects with `isRouteAllowedAtGate` / `gateRedirect` (../../routes.ts); ui-kit hides the card
 * actions and Help rows that the gate does not allow (`isCardActionAvailable`, `HELP_ROW_GATES`).
 */
export function useRootGate(): { gate: RootGate; stage: OnboardingStage } {
  const { hydration } = useAppStatus();
  const gateState = useGate();
  const { locked } = useAppLock();
  const ageGatePassed = useConsents() !== null;
  const petHatched = usePet() !== null;
  const markers = useJourneyEvents(onboardingMarkers, shallowEqual);
  return useMemo(() => {
    const stage = onboardingStage({ ageGatePassed, petHatched, events: markers });
    return { gate: rootGate({ hydration, gate: gateState, locked, onboarding: stage }), stage };
  }, [hydration, gateState, locked, ageGatePassed, petHatched, markers]);
}

/**
 * Haptics behind the settings (4.1: "all behind the `haptics` setting"; the pacer's are separately
 * switchable). Returns a stable function; it does nothing when the matching setting is off.
 */
export function useHaptics(): (event: HapticEvent) => void {
  const { haptics } = usePorts();
  const enabled = useSettings((settings) => settings.haptics);
  const pacerEnabled = useSettings((settings) => settings.pacerHaptics);
  return useCallback(
    (event: HapticEvent) => {
      if (!enabled) return;
      if (event === 'pacer_breath' && !pacerEnabled) return;
      haptics.play(event);
    },
    [haptics, enabled, pacerEnabled]
  );
}
