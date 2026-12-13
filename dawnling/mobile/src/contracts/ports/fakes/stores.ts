// In-memory fakes for the small stores and the chat store.
import type { z } from 'zod';

import { CHAT_HISTORY_CAPS } from '../../constants';
import {
  EMPTY_CONFIG_CACHE, EMPTY_MEMORY, EMPTY_OUTBOX, EMPTY_UI_MEMORY, EMPTY_USER_CONTENT, defaultSettings, newSessionInfo,
} from '../../defaults';
import { ChatTurnSchema, GateStateSchema, STORE_SCHEMAS } from '../../schemas/stores';
import type { ChatTurn, Consents, DeferredNote, DiagRecord, GateState, Id, Pet } from '../../types';
import type { Clock } from '../clock';
import type { ChatStore, SessionInfo, Store, Stores } from '../stores';

export interface FakeStore<T> extends Store<T> {
  /** Replaces the value without validation or a write delay (test set-up). Listeners still run. */
  reset(value: T): void;
  /** How many times `set` / `update` changed the value. */
  writeCount(): number;
  /** The next `set` / `update` rejects with this error and changes nothing (a failed write). */
  failNextWrite(error: Error): void;
}

/** A store with the contract of `Store<T>`: validation when a schema is given, synchronous change, one notification per change. */
export function createFakeStore<T>(initial: T, schema?: z.ZodType<T>): FakeStore<T> {
  let value = initial;
  let writes = 0;
  let failure: Error | null = null;
  const listeners = new Set<() => void>();
  const notify = (): void => {
    for (const listener of [...listeners]) listener();
  };
  const set = async (next: T): Promise<void> => {
    if (failure !== null) {
      const error = failure;
      failure = null;
      throw error;
    }
    if (schema !== undefined) schema.parse(next);
    value = next;
    writes += 1;
    notify();
  };
  return {
    get: () => value,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set,
    update: (updater) => set(updater(value)),
    reset(next) {
      value = next;
      notify();
    },
    writeCount: () => writes,
    failNextWrite(error) {
      failure = error;
    },
  };
}

export type FakeStores = { [K in keyof Stores]: Stores[K] extends Store<infer T> ? FakeStore<T> : never };

/** Every store at the value of a fresh install (settings for GB; pet, consents, gate and the deferred note null). */
export function createFakeStores(clock: Clock): FakeStores {
  return {
    pet: createFakeStore<Pet | null>(null, STORE_SCHEMAS.pet),
    content: createFakeStore(EMPTY_USER_CONTENT, STORE_SCHEMAS.content),
    memory: createFakeStore(EMPTY_MEMORY, STORE_SCHEMAS.memory),
    settings: createFakeStore(defaultSettings('GB', clock.now()), STORE_SCHEMAS.settings),
    consents: createFakeStore<Consents | null>(null, STORE_SCHEMAS.consents),
    gate: createFakeStore<GateState | null>(null, GateStateSchema.nullable()),
    deferredNote: createFakeStore<DeferredNote | null>(null, STORE_SCHEMAS.deferredNote),
    config: createFakeStore(EMPTY_CONFIG_CACHE, STORE_SCHEMAS.config),
    outbox: createFakeStore(EMPTY_OUTBOX, STORE_SCHEMAS.outbox),
    diag: createFakeStore<DiagRecord[]>([], STORE_SCHEMAS.diag),
    ui: createFakeStore(EMPTY_UI_MEMORY, STORE_SCHEMAS.ui),
    session: createFakeStore<SessionInfo>(newSessionInfo(clock.now())),
  };
}

export interface FakeChatStore extends ChatStore {
  /** Turns that would be on disk: everything except held user turns. */
  persisted(): readonly ChatTurn[];
  /** Turns held in memory only (user turns with `kept: false`). */
  held(): readonly ChatTurn[];
}

/** Chat history with the not-saved rule and the 200-turn / 30-day cap (oldest day dropped first). */
export function createFakeChatStore(initial: readonly ChatTurn[] = []): FakeChatStore {
  let stored: ChatTurn[] = initial.filter((turn) => turn.role !== 'user' || turn.kept);
  let heldTurns: ChatTurn[] = initial.filter((turn) => turn.role === 'user' && !turn.kept);
  let snapshot: readonly ChatTurn[] = [];
  const listeners = new Set<() => void>();
  const dayOf = (turn: ChatTurn): string => turn.at.slice(0, 10);

  const applyCap = (): void => {
    const days = [...new Set(stored.map(dayOf))].sort();
    while (days.length > CHAT_HISTORY_CAPS.maxDays || (stored.length > CHAT_HISTORY_CAPS.maxTurns && days.length > 1)) {
      const oldest = days.shift();
      stored = stored.filter((turn) => dayOf(turn) !== oldest);
    }
    if (stored.length > CHAT_HISTORY_CAPS.maxTurns) stored = stored.slice(stored.length - CHAT_HISTORY_CAPS.maxTurns);
  };
  const publish = (): void => {
    snapshot = [...stored, ...heldTurns].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    for (const listener of [...listeners]) listener();
  };
  publish();

  return {
    getTurns: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async append(turn) {
      ChatTurnSchema.parse(turn);
      if (turn.role === 'user' && !turn.kept) heldTurns = [...heldTurns, turn];
      else {
        stored = [...stored, turn];
        applyCap();
      }
      publish();
    },
    async setKept(turnId: Id, kept) {
      const all = [...stored, ...heldTurns];
      const turn = all.find((candidate) => candidate.id === turnId);
      if (turn === undefined || turn.role !== 'user' || turn.kept === kept) return;
      const next: ChatTurn = { ...turn, kept };
      stored = stored.filter((candidate) => candidate.id !== turnId);
      heldTurns = heldTurns.filter((candidate) => candidate.id !== turnId);
      if (kept) {
        stored = [...stored, next].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
        applyCap();
      } else heldTurns = [...heldTurns, next];
      publish();
    },
    async markLocalOnly(turnId) {
      const mark = (turn: ChatTurn): ChatTurn => (turn.id === turnId && turn.role === 'user' && !turn.localOnly ? { ...turn, localOnly: true } : turn);
      const nextStored = stored.map(mark);
      const nextHeld = heldTurns.map(mark);
      if (nextStored.every((turn, i) => turn === stored[i]) && nextHeld.every((turn, i) => turn === heldTurns[i])) return;
      stored = nextStored;
      heldTurns = nextHeld;
      publish();
    },
    async markReported(turnId) {
      stored = stored.map((turn) => (turn.id === turnId && turn.role === 'companion' ? { ...turn, reported: true } : turn));
      publish();
    },
    discardHeld() {
      if (heldTurns.length === 0) return;
      heldTurns = [];
      publish();
    },
    async clearDay(day) {
      stored = stored.filter((turn) => dayOf(turn) !== day);
      heldTurns = heldTurns.filter((turn) => dayOf(turn) !== day);
      publish();
    },
    async clearAll() {
      stored = [];
      heldTurns = [];
      publish();
    },
    async trim(keepTurns) {
      const days = [...new Set(stored.map(dayOf))].sort();
      while (stored.length > keepTurns && days.length > 0) {
        const oldest = days.shift();
        stored = stored.filter((turn) => dayOf(turn) !== oldest);
      }
      publish();
    },
    persisted: () => stored,
    held: () => heldTurns,
  };
}
