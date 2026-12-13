import { OVERLAY_KINDS, createUiBus } from './uiBus';
import type { OverlayRequest, ReportTarget, UiEvent } from './uiBus';

const target: ReportTarget = {
  surface: 'arrival_note', replyId: 'r1', sig: 's1', origin: 'ai', line: 'Hello, you.', lineId: null, cardIds: [], userText: null, turnId: null,
};

describe('uiBus', () => {
  it('delivers an event to the handlers of its type and to onAny, in subscription order', () => {
    const bus = createUiBus();
    const seen: string[] = [];
    bus.on('toast', (event) => seen.push(`first:${event.message}`));
    bus.on('toast', (event) => seen.push(`second:${event.message}`));
    bus.on('announce', () => seen.push('announce'));
    bus.onAny((event) => seen.push(`any:${event.type}`));
    bus.toast('Saved');
    expect(seen).toEqual(['first:Saved', 'second:Saved', 'any:toast']);
  });

  it('stops delivering after unsubscribe, also when a handler unsubscribes during an emit', () => {
    const bus = createUiBus();
    let count = 0;
    const stop = bus.on('announce', () => {
      count += 1;
      stop();
    });
    bus.announce('+2 Roots for checking in');
    bus.announce('again');
    expect(count).toBe(1);
  });

  it('opens each overlay kind through a typed request', () => {
    const bus = createUiBus();
    const opened: OverlayRequest[] = [];
    bus.on('overlay/open', (event) => opened.push(event.overlay));
    bus.openHelp();
    bus.openHelp('regions');
    bus.openReport(target);
    bus.openReachPerson();
    bus.openSafetyCards(['crisis.self_harm', 'crisis.minor'], 'server');
    bus.emit({ type: 'overlay/open', overlay: { kind: 'storage_full' } });
    bus.emit({ type: 'overlay/open', overlay: { kind: 'break_card' } });
    void bus.confirm({ title: 'Erase everything?', body: null, confirmLabel: 'Erase', cancelLabel: 'Cancel', tone: 'destructive' });
    expect(opened.map((overlay) => overlay.kind)).toEqual(['help', 'help', 'report', 'reach_person', 'safety_cards', 'storage_full', 'break_card', 'confirm']);
    expect(new Set(opened.map((overlay) => overlay.kind))).toEqual(new Set(OVERLAY_KINDS));
    expect(opened[4]).toEqual({ kind: 'safety_cards', cardIds: ['crisis.self_harm', 'crisis.minor'], layer: 'server' });
  });

  it('confirm resolves with the answer for its own id only', async () => {
    const bus = createUiBus();
    const ids: string[] = [];
    bus.on('overlay/open', (event) => {
      if (event.overlay.kind === 'confirm') ids.push(event.overlay.id);
    });
    const first = bus.confirm({ title: 'One', body: null, confirmLabel: 'OK', cancelLabel: 'Cancel', tone: 'neutral' });
    const second = bus.confirm({ title: 'Two', body: 'Details', confirmLabel: 'OK', cancelLabel: 'Cancel', tone: 'neutral' });
    expect(ids).toHaveLength(2);
    expect(ids[0]).not.toBe(ids[1]);
    bus.emit({ type: 'overlay/result', id: ids[1], confirmed: true });
    bus.emit({ type: 'overlay/result', id: ids[0], confirmed: false });
    await expect(first).resolves.toBe(false);
    await expect(second).resolves.toBe(true);
  });

  it('confirm resolves false when the overlay is closed without an answer', async () => {
    const bus = createUiBus();
    const pending = bus.confirm({ title: 'Erase?', body: null, confirmLabel: 'Erase', cancelLabel: 'Cancel', tone: 'destructive' });
    bus.closeOverlay();
    await expect(pending).resolves.toBe(false);
    const other = bus.confirm({ title: 'Erase?', body: null, confirmLabel: 'Erase', cancelLabel: 'Cancel', tone: 'destructive' });
    bus.closeOverlay('help');
    bus.closeOverlay('confirm');
    await expect(other).resolves.toBe(false);
  });

  it('a close that names no kind reaches only the top overlay: a confirmation under Help stays pending', async () => {
    const bus = createUiBus();
    const ids: string[] = [];
    bus.on('overlay/open', (event) => {
      if (event.overlay.kind === 'confirm') ids.push(event.overlay.id);
    });
    let settled: boolean | null = null;
    const pending = bus.confirm({ title: 'Erase?', body: null, confirmLabel: 'Erase', cancelLabel: 'Cancel', tone: 'destructive' });
    void pending.then((answer) => {
      settled = answer;
    });
    bus.openHelp();
    bus.closeOverlay();
    await Promise.resolve();
    expect(settled).toBeNull();
    // Help is gone, so the confirmation is on top again: now a kind-less close answers it "no".
    bus.closeOverlay();
    await expect(pending).resolves.toBe(false);
    // Two confirmations: the top one is closed, the one under it can still be answered "yes".
    const under = bus.confirm({ title: 'One', body: null, confirmLabel: 'OK', cancelLabel: 'Cancel', tone: 'neutral' });
    const top = bus.confirm({ title: 'Two', body: null, confirmLabel: 'OK', cancelLabel: 'Cancel', tone: 'neutral' });
    bus.closeOverlay();
    await expect(top).resolves.toBe(false);
    bus.emit({ type: 'overlay/result', id: ids[1], confirmed: true });
    await expect(under).resolves.toBe(true);
  });

  it('an overlay host that answers a closed confirmation itself is heard first', async () => {
    const bus = createUiBus();
    // A host that says "yes" on a kind-less close (no real host does; it proves whose answer counts).
    bus.on('overlay/open', (event) => {
      if (event.overlay.kind !== 'confirm') return;
      const { id } = event.overlay;
      const stop = bus.on('overlay/close', () => {
        stop();
        bus.emit({ type: 'overlay/result', id, confirmed: true });
      });
    });
    const pending = bus.confirm({ title: 'One', body: null, confirmLabel: 'OK', cancelLabel: 'Cancel', tone: 'neutral' });
    bus.closeOverlay();
    await expect(pending).resolves.toBe(true);
  });

  it('carries no React Native value: every event is plain data', () => {
    const bus = createUiBus();
    const events: UiEvent[] = [];
    bus.onAny((event) => events.push(event));
    bus.openReport(target);
    bus.toast('Done', 'success');
    bus.announce('Pebb looks proud', 'assertive');
    expect(JSON.parse(JSON.stringify(events))).toEqual(events);
  });
});
