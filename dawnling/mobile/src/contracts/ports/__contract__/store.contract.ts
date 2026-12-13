// Contract suites for the small stores, the chat store and the app lock.
import { asId, asIsoInstant } from '../../schemas/primitives';
import type { ChatTurn } from '../../types';
import type { AppLock } from '../platform';
import type { ChatStore, Store } from '../stores';

export interface StoreContractOptions<T> {
  /** A fresh store holding `initial`. */
  create: () => Store<T> | Promise<Store<T>>;
  initial: T;
  /** Two different valid values. */
  valid: [T, T];
  /** A value the store's schema must refuse; omit for a store without validation (the in-memory session store). */
  invalid?: unknown;
}

export function storeContract<T>(name: string, options: StoreContractOptions<T>): void {
  describe(`Store contract: ${name}`, () => {
    it('starts at its initial value and returns the same reference until it changes', async () => {
      const store = await options.create();
      expect(store.get()).toEqual(options.initial);
      expect(store.get()).toBe(store.get());
    });

    it('set replaces the value before it returns and notifies once', async () => {
      const store = await options.create();
      let calls = 0;
      store.subscribe(() => {
        calls += 1;
      });
      const pending = store.set(options.valid[0]);
      expect(store.get()).toEqual(options.valid[0]);
      await pending;
      expect(calls).toBe(1);
      expect(store.get()).toEqual(options.valid[0]);
    });

    it('update receives the current value and stores the result', async () => {
      const store = await options.create();
      await store.set(options.valid[0]);
      let seen: T | undefined;
      await store.update((current) => {
        seen = current;
        return options.valid[1];
      });
      expect(seen).toEqual(options.valid[0]);
      expect(store.get()).toEqual(options.valid[1]);
    });

    it('stops notifying after unsubscribe, and one listener unsubscribing does not affect another', async () => {
      const store = await options.create();
      let a = 0;
      let b = 0;
      const stopA = store.subscribe(() => {
        a += 1;
      });
      store.subscribe(() => {
        b += 1;
      });
      await store.set(options.valid[0]);
      stopA();
      await store.set(options.valid[1]);
      expect(a).toBe(1);
      expect(b).toBe(2);
    });

    it('works when its methods are passed around detached', async () => {
      const store = await options.create();
      const { get, set, subscribe } = store;
      let calls = 0;
      subscribe(() => {
        calls += 1;
      });
      await set(options.valid[0]);
      expect(get()).toEqual(options.valid[0]);
      expect(calls).toBe(1);
    });

    if (options.invalid !== undefined) {
      const invalid = options.invalid;
      it('refuses an invalid value: the call rejects, the value stays and nobody is notified', async () => {
        const store = await options.create();
        await store.set(options.valid[0]);
        let calls = 0;
        store.subscribe(() => {
          calls += 1;
        });
        await expect(store.set(invalid as T)).rejects.toBeDefined();
        await expect(store.update(() => invalid as T)).rejects.toBeDefined();
        expect(store.get()).toEqual(options.valid[0]);
        expect(calls).toBe(0);
      });
    }
  });
}

const turnId = (n: number) => asId(`00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`);
function userTurn(n: number, at: string, kept: boolean): ChatTurn {
  return { id: turnId(n), at: asIsoInstant(at), role: 'user', text: `message ${n}`, localOnly: false, kept };
}
function companionTurn(n: number, at: string): ChatTurn {
  return {
    id: turnId(n), at: asIsoInstant(at), role: 'companion', wireText: `line ${n} {{name}}`, origin: 'scripted', lineId: `deck.${n}`,
    replyId: null, sig: null, intent: 'none', cardIds: [], reported: false,
  };
}

export interface ChatStoreContractOptions {
  /**
   * A fresh, empty chat store, and a way to read what is on disk: the turns a second store opened over the
   * same storage would see (a restart).
   */
  create: () => Promise<{ chat: ChatStore; persisted: () => Promise<readonly ChatTurn[]> | readonly ChatTurn[] }> | { chat: ChatStore; persisted: () => Promise<readonly ChatTurn[]> | readonly ChatTurn[] };
}

export function chatStoreContract(name: string, options: ChatStoreContractOptions): void {
  describe(`ChatStore contract (7.2, 10.6 item 8): ${name}`, () => {
    it('starts empty and returns turns oldest first, with a stable reference between changes', async () => {
      const { chat } = await options.create();
      expect(chat.getTurns()).toEqual([]);
      await chat.append(userTurn(1, '2027-03-06T20:00:00.000Z', true));
      await chat.append(companionTurn(2, '2027-03-06T20:00:05.000Z'));
      expect(chat.getTurns().map((turn) => turn.id)).toEqual([turnId(1), turnId(2)]);
      expect(chat.getTurns()).toBe(chat.getTurns());
    });

    it('a user turn that is not kept is shown but never written', async () => {
      const { chat, persisted } = await options.create();
      await chat.append(userTurn(1, '2027-03-06T20:00:00.000Z', false));
      await chat.append(companionTurn(2, '2027-03-06T20:00:05.000Z'));
      expect(chat.getTurns().length).toBe(2);
      expect((await persisted()).map((turn) => turn.id)).toEqual([turnId(2)]);
    });

    it('"Keep this message" persists a held turn; un-keeping removes it from storage but keeps it on screen', async () => {
      const { chat, persisted } = await options.create();
      await chat.append(userTurn(1, '2027-03-06T20:00:00.000Z', false));
      await chat.setKept(turnId(1), true);
      expect((await persisted()).map((turn) => turn.id)).toEqual([turnId(1)]);
      expect(chat.getTurns()[0]).toMatchObject({ kept: true });
      await chat.setKept(turnId(1), false);
      expect(await persisted()).toEqual([]);
      expect(chat.getTurns()[0]).toMatchObject({ kept: false });
    });

    it('markLocalOnly flags a user turn, held or stored, for good; other turns are untouched', async () => {
      const { chat, persisted } = await options.create();
      await chat.append(userTurn(1, '2027-03-06T20:00:00.000Z', false));
      await chat.append(userTurn(2, '2027-03-06T20:01:00.000Z', true));
      await chat.append(companionTurn(3, '2027-03-06T20:01:05.000Z'));
      let calls = 0;
      chat.subscribe(() => {
        calls += 1;
      });
      await chat.markLocalOnly(turnId(1));
      expect(calls).toBe(1);
      expect(chat.getTurns()[0]).toMatchObject({ id: turnId(1), localOnly: true, kept: false });
      // Keeping it afterwards persists it WITH the flag, so it is never replayed.
      await chat.setKept(turnId(1), true);
      expect((await persisted()).find((turn) => turn.id === turnId(1))).toMatchObject({ localOnly: true, kept: true });
      await chat.markLocalOnly(turnId(2));
      expect((await persisted()).find((turn) => turn.id === turnId(2))).toMatchObject({ localOnly: true });
      const before = chat.getTurns();
      await chat.markLocalOnly(turnId(3));
      await chat.markLocalOnly(turnId(99));
      expect(chat.getTurns()).toBe(before);
    });

    it('discardHeld forgets held turns and leaves stored ones', async () => {
      const { chat, persisted } = await options.create();
      await chat.append(userTurn(1, '2027-03-06T20:00:00.000Z', true));
      await chat.append(userTurn(2, '2027-03-06T20:01:00.000Z', false));
      chat.discardHeld();
      expect(chat.getTurns().map((turn) => turn.id)).toEqual([turnId(1)]);
      expect((await persisted()).map((turn) => turn.id)).toEqual([turnId(1)]);
    });

    it('stores a companion turn\'s wireText exactly, placeholders unresolved', async () => {
      const { chat, persisted } = await options.create();
      await chat.append(companionTurn(1, '2027-03-06T20:00:00.000Z'));
      expect((await persisted())[0]).toMatchObject({ wireText: 'line 1 {{name}}' });
    });

    it('marks a companion turn as reported', async () => {
      const { chat } = await options.create();
      await chat.append(companionTurn(1, '2027-03-06T20:00:00.000Z'));
      await chat.markReported(turnId(1));
      expect(chat.getTurns()[0]).toMatchObject({ reported: true });
    });

    it('caps history at 200 turns, dropping the oldest day first', async () => {
      const { chat, persisted } = await options.create();
      for (let i = 0; i < 150; i += 1) await chat.append(companionTurn(i + 1, `2027-03-06T20:${String(i % 60).padStart(2, '0')}:${String(Math.floor(i / 60)).padStart(2, '0')}.000Z`));
      for (let i = 0; i < 60; i += 1) await chat.append(companionTurn(1000 + i, `2027-03-07T09:${String(i).padStart(2, '0')}:00.000Z`));
      const stored = await persisted();
      expect(stored.length).toBeLessThanOrEqual(200);
      expect(stored.every((turn) => turn.at.startsWith('2027-03-07'))).toBe(true);
    });

    it('keeps at most 30 days', async () => {
      const { chat, persisted } = await options.create();
      for (let day = 1; day <= 31; day += 1) await chat.append(companionTurn(day, `2027-05-${String(day).padStart(2, '0')}T12:00:00.000Z`));
      const stored = await persisted();
      expect(new Set(stored.map((turn) => turn.at.slice(0, 10))).size).toBe(30);
      expect(stored[0].at.startsWith('2027-05-02')).toBe(true);
    });

    it('clears one day, or everything', async () => {
      const { chat, persisted } = await options.create();
      await chat.append(companionTurn(1, '2027-03-06T20:00:00.000Z'));
      await chat.append(companionTurn(2, '2027-03-07T20:00:00.000Z'));
      await chat.clearDay('2027-03-06');
      expect((await persisted()).map((turn) => turn.id)).toEqual([turnId(2)]);
      await chat.clearAll();
      expect(await persisted()).toEqual([]);
      expect(chat.getTurns()).toEqual([]);
    });

    it('notifies on every change and not after unsubscribe', async () => {
      const { chat } = await options.create();
      let calls = 0;
      const stop = chat.subscribe(() => {
        calls += 1;
      });
      await chat.append(userTurn(1, '2027-03-06T20:00:00.000Z', false));
      await chat.setKept(turnId(1), true);
      expect(calls).toBe(2);
      stop();
      await chat.clearAll();
      expect(calls).toBe(2);
    });
  });
}

type AppLockUnderTest = { lock: AppLock; advanceSeconds: (seconds: number) => void; restart: () => Promise<AppLock> | AppLock };
export interface AppLockContractOptions {
  /**
   * A fresh lock with no PIN, a way to move its clock forward, and `restart`: a new lock object over the same
   * secure storage, as after the app was closed and opened again.
   */
  create: () => Promise<AppLockUnderTest> | AppLockUnderTest;
}

export function appLockContract(name: string, options: AppLockContractOptions): void {
  describe(`AppLock contract (R-LOCK-1): ${name}`, () => {
    it('starts disabled and unlocked; locking does nothing without a PIN', async () => {
      const { lock } = await options.create();
      expect(lock.getState()).toMatchObject({ enabled: false, locked: false, failedAttempts: 0, waitUntil: null });
      lock.lock();
      expect(lock.getState().locked).toBe(false);
    });

    it('setting a PIN enables the lock without locking; lock() then locks and the right PIN unlocks', async () => {
      const { lock } = await options.create();
      await lock.setPin('2468');
      expect(lock.getState()).toMatchObject({ enabled: true, locked: false });
      lock.lock();
      expect(lock.getState().locked).toBe(true);
      expect(await lock.unlockWithPin('2468')).toEqual({ ok: true });
      expect(lock.getState().locked).toBe(false);
    });

    it('a wrong PIN stays locked and counts', async () => {
      const { lock } = await options.create();
      await lock.setPin('2468');
      lock.lock();
      expect(await lock.unlockWithPin('0000')).toMatchObject({ ok: false, reason: 'wrong_pin' });
      expect(lock.getState()).toMatchObject({ locked: true, failedAttempts: 1 });
    });

    it('five wrong PINs add a 30-second wait; the right PIN is refused during it and accepted after; nothing is erased', async () => {
      const { lock, advanceSeconds } = await options.create();
      await lock.setPin('2468');
      lock.lock();
      for (let i = 0; i < 5; i += 1) await lock.unlockWithPin('0000');
      expect(lock.getState().waitUntil).not.toBeNull();
      expect(await lock.unlockWithPin('2468')).toMatchObject({ ok: false, reason: 'wait' });
      expect(lock.getState()).toMatchObject({ enabled: true, locked: true });
      advanceSeconds(31);
      expect(await lock.unlockWithPin('2468')).toEqual({ ok: true });
      expect(lock.getState()).toMatchObject({ locked: false, failedAttempts: 0, waitUntil: null });
    });

    it('disable needs the current PIN', async () => {
      const { lock } = await options.create();
      await lock.setPin('2468');
      expect(await lock.disable('1111')).toMatchObject({ ok: false });
      expect(lock.getState().enabled).toBe(true);
      expect(await lock.disable('2468')).toEqual({ ok: true });
      expect(lock.getState()).toMatchObject({ enabled: false, locked: false });
    });

    it('load() on a fresh install stays disabled and unlocked', async () => {
      const { lock } = await options.create();
      expect(await lock.load()).toMatchObject({ enabled: false, locked: false });
    });

    it('after a restart with a PIN set, load() locks and the PIN still unlocks', async () => {
      const { lock, restart } = await options.create();
      await lock.setPin('2468');
      const next = await restart();
      expect(next.getState().locked).toBe(false);
      expect(await next.load()).toMatchObject({ enabled: true, locked: true });
      expect(await next.unlockWithPin('1357')).toMatchObject({ ok: false, reason: 'wrong_pin' });
      expect(await next.unlockWithPin('2468')).toEqual({ ok: true });
    });

    it('reset removes the PIN without knowing it (the erase path)', async () => {
      const { lock } = await options.create();
      await lock.setPin('2468');
      lock.lock();
      await lock.reset();
      expect(lock.getState()).toMatchObject({ enabled: false, locked: false, failedAttempts: 0, waitUntil: null });
      expect(await lock.unlockWithPin('2468')).toMatchObject({ ok: false });
    });

    it('notifies subscribers of state changes', async () => {
      const { lock } = await options.create();
      let calls = 0;
      const stop = lock.subscribe(() => {
        calls += 1;
      });
      await lock.setPin('2468');
      lock.lock();
      expect(calls).toBeGreaterThanOrEqual(2);
      const before = calls;
      stop();
      await lock.unlockWithPin('2468');
      expect(calls).toBe(before);
    });
  });
}
