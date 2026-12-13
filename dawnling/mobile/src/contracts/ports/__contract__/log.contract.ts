// Contract suites for the log: the low-level EventLog (R-LOG-1..3 as visible through the port) and the
// JourneyStore features use. The fakes run them in fakes.contract.test.ts; the state module runs the same
// suites against its repository and store.
import { asId, asIsoInstant, asLocalDay } from '../../schemas/primitives';
import { findLogIssue } from '../../schemas/events';
import type { EventDraft, JourneyEvent } from '../../types';
import type { EventLog, JourneyStore } from '../journey';

const id = (n: number) => asId(`00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`);

/** A stamped event with the given `seq`, one minute after the previous one. `monthOffset` moves it to a later UTC month (a second chunk). */
function event(seq: number, draft: EventDraft, monthOffset = 0): JourneyEvent {
  const month = String(3 + monthOffset).padStart(2, '0');
  const minute = String(seq % 60).padStart(2, '0');
  return {
    ...draft,
    id: id(seq),
    seq,
    at: asIsoInstant(`2027-${month}-06T20:${minute}:00.000Z`),
    tz: 'Europe/London',
    tzOffsetMin: 0,
    day: asLocalDay(`2027-${month}-06`),
    v: 1,
  } as JourneyEvent;
}
const checkIn = (seq: number, monthOffset = 0): JourneyEvent =>
  event(seq, { type: 'check_in', forDay: asLocalDay(`2027-${String(3 + monthOffset).padStart(2, '0')}-06`), mood: 'okay', craving: 'none', noteId: null }, monthOffset);
const grant = (seq: number, key: string): JourneyEvent => event(seq, { type: 'grant', ledger: 'roots', amount: 2, reason: 'check_in', key });

export interface EventLogContractOptions {
  /** A fresh, empty log, and a way to open a second log object over the same storage (a restart). */
  create: () => Promise<{ log: EventLog; reopen: () => Promise<EventLog> }> | { log: EventLog; reopen: () => Promise<EventLog> | EventLog };
}

export function eventLogContract(name: string, options: EventLogContractOptions): void {
  describe(`EventLog contract (R-LOG-1..3): ${name}`, () => {
    it('R-LOG-1: exposes appendBatch, readAll and eraseAll, and no update or delete', async () => {
      const { log } = await options.create();
      expect(typeof log.appendBatch).toBe('function');
      expect(typeof log.readAll).toBe('function');
      expect(typeof log.eraseAll).toBe('function');
      for (const banned of ['update', 'delete', 'remove', 'set', 'put', 'replace', 'edit']) {
        expect((log as unknown as Record<string, unknown>)[banned]).toBeUndefined();
      }
    });

    it('starts empty', async () => {
      const { log } = await options.create();
      expect(await log.readAll()).toEqual([]);
    });

    it('returns appended events in seq order, exactly as written', async () => {
      const { log } = await options.create();
      const batch = [checkIn(1), grant(2, '2027-03-06:check_in')];
      await log.appendBatch(batch);
      await log.appendBatch([checkIn(3)]);
      const all = await log.readAll();
      expect(all).toEqual([...batch, checkIn(3)]);
      expect(findLogIssue(all)).toBeNull();
    });

    it('R-LOG-2: rejects a batch whose seq leaves a gap, repeats or goes backwards, and writes none of it', async () => {
      const { log } = await options.create();
      await log.appendBatch([checkIn(1), checkIn(2)]);
      await expect(log.appendBatch([checkIn(4)])).rejects.toMatchObject({ name: 'LogSequenceError' });
      await expect(log.appendBatch([checkIn(2)])).rejects.toMatchObject({ name: 'LogSequenceError' });
      await expect(log.appendBatch([checkIn(3), checkIn(5)])).rejects.toMatchObject({ name: 'LogSequenceError' });
      expect((await log.readAll()).map((e) => e.seq)).toEqual([1, 2]);
    });

    it('rejects a first batch that does not start at seq 1', async () => {
      const { log } = await options.create();
      await expect(log.appendBatch([checkIn(2)])).rejects.toMatchObject({ name: 'LogSequenceError' });
      expect(await log.readAll()).toEqual([]);
    });

    it('R-LOG-3: never holds two events with one id, or two grants with one key', async () => {
      const { log } = await options.create();
      await log.appendBatch([checkIn(1), grant(2, 'first_win')]);
      const sameId = { ...checkIn(3), id: id(1) };
      await expect(log.appendBatch([sameId])).rejects.toMatchObject({ name: 'LogSequenceError' });
      await expect(log.appendBatch([grant(3, 'first_win')])).rejects.toMatchObject({ name: 'LogSequenceError' });
      expect((await log.readAll()).length).toBe(2);
    });

    it('an empty batch is a no-op', async () => {
      const { log } = await options.create();
      await log.appendBatch([]);
      expect(await log.readAll()).toEqual([]);
    });

    it('R-LOG-3: a re-opened log returns the same events and continues the sequence, across months', async () => {
      const { log, reopen } = await options.create();
      await log.appendBatch([checkIn(1), checkIn(2)]);
      await log.appendBatch([checkIn(3, 1)]);
      const again = await reopen();
      expect(await again.readAll()).toEqual(await log.readAll());
      await again.appendBatch([checkIn(4, 1)]);
      await expect(again.appendBatch([checkIn(4, 1)])).rejects.toMatchObject({ name: 'LogSequenceError' });
      expect((await (await reopen()).readAll()).map((e) => e.seq)).toEqual([1, 2, 3, 4]);
    });

    it('readAll returns a copy: changing it does not change the log', async () => {
      const { log } = await options.create();
      await log.appendBatch([checkIn(1)]);
      const copy = await log.readAll();
      copy.pop();
      expect((await log.readAll()).length).toBe(1);
    });

    it('eraseAll empties the log, and a new log starts again at seq 1', async () => {
      const { log, reopen } = await options.create();
      await log.appendBatch([checkIn(1), checkIn(2)]);
      await log.eraseAll();
      expect(await log.readAll()).toEqual([]);
      expect(await (await reopen()).readAll()).toEqual([]);
      await log.appendBatch([checkIn(1)]);
      expect((await log.readAll()).map((e) => e.seq)).toEqual([1]);
    });
  });
}

export interface JourneyStoreContractOptions {
  /**
   * A store over an empty log whose clock starts at 2027-03-06T20:00:00.000Z (the drafts used here are about
   * that day, and a report can never be about a future day). `advanceClock` moves that clock forward by the
   * given minutes.
   */
  create: () => Promise<{ store: JourneyStore; advanceClock: (minutes: number) => void }> | { store: JourneyStore; advanceClock: (minutes: number) => void };
}

export function journeyStoreContract(name: string, options: JourneyStoreContractOptions): void {
  const checkInDraft: EventDraft = { type: 'check_in', forDay: asLocalDay('2027-03-06'), mood: null, craving: null, noteId: null };
  const grantDraft = (key: string): EventDraft => ({ type: 'grant', ledger: 'roots', amount: 2, reason: 'check_in', key });
  /** The drafts among `appended` (everything a store adds on its own account comes after them). */
  const types = (events: readonly JourneyEvent[]): string[] => events.map((e) => e.type);

  describe(`JourneyStore contract: ${name}`, () => {
    it('has a state and an empty log to begin with, with stable references', async () => {
      const { store } = await options.create();
      expect(store.getEvents()).toEqual([]);
      expect(store.getState()).toBe(store.getState());
      expect(store.getEvents()).toBe(store.getEvents());
      expect(typeof store.getState().today).toBe('string');
    });

    it('stamps drafts: gap-free seq from 1, unique ids, the clock\'s instant, zone, offset, day and v', async () => {
      const { store } = await options.create();
      const first = await store.appendBatch([checkInDraft, { type: 'recovery_action', action: 'journal', refId: null }]);
      const second = await store.appendBatch([{ type: 'clinician_contact', status: 'planned' }]);
      const all = store.getEvents();
      expect(findLogIssue(all)).toBeNull();
      expect(types(first.appended).slice(0, 2)).toEqual(['check_in', 'recovery_action']);
      expect(second.appended[0].type).toBe('clinician_contact');
      for (const e of all) {
        expect(e.v).toBe(1);
        expect(e.at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
        expect(e.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(e.tz.length).toBeGreaterThan(0);
        expect(Number.isInteger(e.tzOffsetMin)).toBe(true);
      }
      expect(new Set(all.map((e) => e.id)).size).toBe(all.length);
      // One batch is written at one instant (5.2: "appendBatch writes, atomically").
      expect(first.appended[0].at).toBe(first.appended[1].at);
    });

    it('returns the appended events and the state after the append', async () => {
      const { store } = await options.create();
      const result = await store.appendBatch([checkInDraft]);
      expect(result.appended.length).toBeGreaterThanOrEqual(1);
      expect(result.state).toBe(store.getState());
      expect(store.getEvents().slice(-result.appended.length)).toEqual(result.appended);
    });

    it('later batches get later or equal instants and strictly higher seq', async () => {
      const { store, advanceClock } = await options.create();
      const a = await store.appendBatch([checkInDraft]);
      advanceClock(5);
      const b = await store.appendBatch([{ type: 'recovery_action', action: 'plan', refId: null }]);
      expect(b.appended[0].seq).toBeGreaterThan(a.appended[a.appended.length - 1].seq);
      expect(b.appended[0].at > a.appended[0].at).toBe(true);
    });

    it('I-IDEMP: a grant whose key already exists is dropped silently, in a later batch and within one batch', async () => {
      const { store } = await options.create();
      await store.appendBatch([grantDraft('first_win')]);
      const again = await store.appendBatch([grantDraft('first_win'), grantDraft('2027-03-06:check_in'), grantDraft('2027-03-06:check_in')]);
      const grants = store.getEvents().filter((e) => e.type === 'grant');
      expect(grants.map((e) => (e.type === 'grant' ? e.key : ''))).toEqual(['first_win', '2027-03-06:check_in']);
      expect(again.appended.filter((e) => e.type === 'grant').length).toBe(1);
      expect(findLogIssue(store.getEvents())).toBeNull();
    });

    it('notifies subscribers once per batch, and not after unsubscribe', async () => {
      const { store } = await options.create();
      let calls = 0;
      const unsubscribe = store.subscribe(() => {
        calls += 1;
      });
      await store.appendBatch([checkInDraft, { type: 'recovery_action', action: 'journal', refId: null }]);
      expect(calls).toBe(1);
      unsubscribe();
      await store.appendBatch([{ type: 'clinician_contact', status: 'done' }]);
      expect(calls).toBe(1);
    });

    it('rejects an invalid draft and writes nothing of the batch', async () => {
      const { store } = await options.create();
      const bad = { type: 'grant', ledger: 'roots', amount: -3, reason: 'check_in', key: 'x' } as unknown as EventDraft;
      const freeText = { type: 'check_in', forDay: '2027-03-06', mood: null, craving: null, noteId: null, note: 'free text' } as unknown as EventDraft;
      await expect(store.appendBatch([checkInDraft, bad])).rejects.toBeDefined();
      await expect(store.appendBatch([freeText])).rejects.toBeDefined();
      expect(store.getEvents()).toEqual([]);
    });

    it('hands out the input of its last derive: the same events, the clock\'s instant, a stable reference until a change', async () => {
      const { store, advanceClock } = await options.create();
      const before = store.getDeriveInput();
      expect(store.getDeriveInput()).toBe(before);
      expect(before.events).toEqual([]);
      expect(Number.isInteger(before.tzOffsetMin)).toBe(true);
      expect(Number.isInteger(before.rolloverHour)).toBe(true);
      expect(typeof before.triageConfig.heavyDailyGrams).toBe('number');
      advanceClock(5);
      await store.appendBatch([checkInDraft]);
      const after = store.getDeriveInput();
      expect(after).not.toBe(before);
      expect(after.events).toEqual(store.getEvents());
      expect(after.now > before.now).toBe(true);
      expect(store.getDeriveInput()).toBe(after);
    });

    it('has no way to change or remove an event', async () => {
      const { store } = await options.create();
      for (const banned of ['update', 'delete', 'remove', 'replace', 'edit']) {
        expect((store as unknown as Record<string, unknown>)[banned]).toBeUndefined();
      }
    });

    it('an empty batch appends nothing and notifies nobody', async () => {
      const { store } = await options.create();
      let calls = 0;
      store.subscribe(() => {
        calls += 1;
      });
      const result = await store.appendBatch([]);
      expect(result.appended).toEqual([]);
      expect(calls).toBe(0);
    });
  });
}
