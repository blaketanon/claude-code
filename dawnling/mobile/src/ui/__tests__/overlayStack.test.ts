// The overlay host's state rules (spec 6.1: sheets are in-tree overlays driven by the UI bus).
import type { OverlayRequest, UiEvent } from '@/contracts/uiBus';

import { EMPTY_OVERLAYS, isOverlayOpen, overlayReducer, topOverlay } from '../overlay/overlayStack';
import type { OverlayState } from '../overlay/overlayStack';

const open = (overlay: OverlayRequest): UiEvent => ({ type: 'overlay/open', overlay });
const confirm = (id: string): OverlayRequest => ({ kind: 'confirm', id, title: 'T', body: null, confirmLabel: 'Yes', cancelLabel: 'No', tone: 'neutral' });
const run = (...events: UiEvent[]): OverlayState => events.reduce(overlayReducer, EMPTY_OVERLAYS);
const kinds = (state: OverlayState): string[] => state.stack.map((entry) => entry.request.kind);

describe('overlayReducer', () => {
  it('starts empty and draws the last opened overlay', () => {
    expect(topOverlay(EMPTY_OVERLAYS)).toBeNull();
    const state = run(open({ kind: 'reach_person' }), open({ kind: 'help' }));
    expect(kinds(state)).toEqual(['reach_person', 'help']);
    expect(topOverlay(state)?.request.kind).toBe('help');
    expect(isOverlayOpen(state, 'reach_person')).toBe(true);
    expect(isOverlayOpen(state, 'report')).toBe(false);
  });

  it('replaces an open overlay of the same kind and moves it to the top', () => {
    const state = run(open({ kind: 'help', view: 'main' }), open({ kind: 'break_card' }), open({ kind: 'help', view: 'regions' }));
    expect(kinds(state)).toEqual(['break_card', 'help']);
    expect(topOverlay(state)?.request).toEqual({ kind: 'help', view: 'regions' });
  });

  it('keeps confirmations with different ids apart', () => {
    const state = run(open(confirm('a')), open(confirm('b')));
    expect(kinds(state)).toEqual(['confirm', 'confirm']);
    const answered = overlayReducer(state, { type: 'overlay/result', id: 'a', confirmed: true });
    expect(answered.stack.map((entry) => (entry.request.kind === 'confirm' ? entry.request.id : null))).toEqual(['b']);
  });

  it('closes the top overlay when no kind is named, and the named kind otherwise', () => {
    const state = run(open({ kind: 'storage_full' }), open({ kind: 'help' }), open({ kind: 'break_card' }));
    expect(kinds(overlayReducer(state, { type: 'overlay/close' }))).toEqual(['storage_full', 'help']);
    expect(kinds(overlayReducer(state, { type: 'overlay/close', kind: 'help' }))).toEqual(['storage_full', 'break_card']);
    expect(kinds(overlayReducer(state, { type: 'overlay/close', kind: 'report' }))).toEqual(['storage_full', 'help', 'break_card']);
  });

  it('returns the same state object when an event changes nothing', () => {
    const state = run(open({ kind: 'help' }));
    expect(overlayReducer(state, { type: 'overlay/close', kind: 'report' })).toBe(state);
    expect(overlayReducer(state, { type: 'overlay/result', id: 'nope', confirmed: false })).toBe(state);
    expect(overlayReducer(state, { type: 'toast', message: 'x', tone: 'neutral' })).toBe(state);
    expect(overlayReducer(state, { type: 'announce', message: 'x', politeness: 'polite' })).toBe(state);
    expect(overlayReducer(EMPTY_OVERLAYS, { type: 'overlay/close' })).toBe(EMPTY_OVERLAYS);
  });

  it('gives every opened overlay a fresh key, so a re-opened sheet starts from its first view', () => {
    const state = run(open({ kind: 'help' }), { type: 'overlay/close' }, open({ kind: 'help' }));
    expect(state.stack.map((entry) => entry.key)).toEqual([2]);
  });
});
