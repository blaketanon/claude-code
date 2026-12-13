// The typed in-app event bus (spec 6.1: "Sheets (Help, report, confirmations) are in-tree overlays hosted by
// the root layout"). Features ask for an overlay, a toast or a screen-reader announcement by emitting an
// event; the overlay host in mobile/src/ui listens and draws it below the ScreenFrame header, so the Help
// button is never covered. No React Native import: this file is plain TypeScript.
import type { ReportSurface } from './generated/protocol/report';
import type { EventOf, Id } from './types';

export type Unsubscribe = () => void;

/** What the report sheet needs to send one AI-written line (10.9, R-NOTE-5). */
export interface ReportTarget {
  surface: ReportSurface;
  replyId: string;
  /**
   * The server's signature over `line`. null ONLY for a saved weekly postcard (`surface: 'weekly_postcard'`
   * opened from `/shelf/[id]` or a later visit): `Reflection.summary` keeps the text, origin and replyId but no
   * signature (7.1). `/reflect` itself still has the signature of the reply it just received and passes it.
   */
  sig: string | null;
  origin: 'ai' | 'template';
  /** The line exactly as stored (wireText). */
  line: string;
  lineId: string | null;
  cardIds: string[];
  /** Talk only: "your message before it". null for an arrival note or postcard line. */
  userText: string | null;
  /** Talk only: the id of the companion turn (`ChatTurn.id`), so it can be marked as reported with `ChatStore.markReported`. */
  turnId: Id | null;
}

export interface ConfirmRequest {
  title: string;
  body: string | null;
  confirmLabel: string;
  cancelLabel: string;
  /** 'destructive' is for erase. It is never styled red: red is for emergency call buttons only (12.8). */
  tone: 'neutral' | 'destructive';
}

export type OverlayRequest =
  /** The Help sheet (6.1). `view: 'regions'` opens it on the region switcher. */
  | { kind: 'help'; view?: 'main' | 'regions' }
  /** The report sheet (10.9). */
  | { kind: 'report'; target: ReportTarget }
  /** A confirmation. The answer comes back as an `overlay/result` event with the same `id`. */
  | ({ kind: 'confirm'; id: string } & ConfirmRequest)
  /** The reach-a-person sheet (9.4 `offer_reach_out`; the user makes any call). */
  | { kind: 'reach_person' }
  /** One or more safety cards, most serious first (10.6 item 1). The caller has already recorded them. */
  | { kind: 'safety_cards'; cardIds: string[]; layer: EventOf<'crisis_card_shown'>['layer'] }
  /** "Storage is full": [Save a backup] [Trim chat history] (R-LOG-6). */
  | { kind: 'storage_full' }
  /** The break card with the AI reminder (R-USE-3), outside Talk. */
  | { kind: 'break_card' };
export type OverlayKind = OverlayRequest['kind'];
/** Every overlay kind, for tests that open each one and assert a visible, enabled help-button (6.1). */
export const OVERLAY_KINDS: readonly OverlayKind[] = ['help', 'report', 'confirm', 'reach_person', 'safety_cards', 'storage_full', 'break_card'];

export type UiEvent =
  | { type: 'overlay/open'; overlay: OverlayRequest }
  /**
   * Closes every open overlay of the named kind, or ONLY the top overlay when `kind` is omitted. The stack
   * rule, shared by the bus and the overlay host: opening a kind that is already open replaces it (each
   * confirmation is its own overlay); the last one opened is on top. A confirmation removed by a close is
   * answered "no"; a confirmation that a kind-less close does not reach stays pending.
   */
  | { type: 'overlay/close'; kind?: OverlayKind }
  /** The answer to a `confirm` overlay. Emitted by the overlay host. */
  | { type: 'overlay/result'; id: string; confirmed: boolean }
  /** A short transient message. Never used for safety content. */
  | { type: 'toast'; message: string; tone: 'neutral' | 'success' }
  /** A screen-reader announcement: mood and rewards are also announced as text (12.8 rule 3). */
  | { type: 'announce'; message: string; politeness: 'polite' | 'assertive' };
export type UiEventType = UiEvent['type'];
export type UiEventOf<T extends UiEventType> = Extract<UiEvent, { type: T }>;

export interface UiBus {
  emit(event: UiEvent): void;
  on<T extends UiEventType>(type: T, handler: (event: UiEventOf<T>) => void): Unsubscribe;
  onAny(handler: (event: UiEvent) => void): Unsubscribe;
  // ---- helpers over emit ----
  openHelp(view?: 'main' | 'regions'): void;
  openReport(target: ReportTarget): void;
  openReachPerson(): void;
  openSafetyCards(cardIds: readonly string[], layer: EventOf<'crisis_card_shown'>['layer']): void;
  closeOverlay(kind?: OverlayKind): void;
  /**
   * Opens a confirmation and resolves with the answer. Resolves false when THIS confirmation is closed
   * without one: by `closeOverlay('confirm')`, or by a kind-less close while it is the top overlay. A
   * kind-less close that removes something above it (Help opened over a pending confirmation) leaves it open.
   */
  confirm(request: ConfirmRequest): Promise<boolean>;
  toast(message: string, tone?: 'neutral' | 'success'): void;
  announce(message: string, politeness?: 'polite' | 'assertive'): void;
}

/** One bus per app (the composition root creates it); tests create their own. Handlers run synchronously, in subscription order. */
export function createUiBus(): UiBus {
  const typed = new Map<UiEventType, Set<(event: UiEvent) => void>>();
  const any = new Set<(event: UiEvent) => void>();
  let nextConfirmId = 1;
  /** What is open, bottom to top, by the stack rule on `overlay/close`: `id` is set for a confirmation. */
  let open: { kind: OverlayKind; id: string | null }[] = [];
  /** Confirmations whose `confirm()` promise is still waiting, by id. */
  const waiting = new Map<string, (confirmed: boolean) => void>();

  /** Applies an event to the stack and returns the ids of the confirmations it closed without an answer. */
  const track = (event: UiEvent): string[] => {
    if (event.type === 'overlay/open') {
      const { overlay } = event;
      const id = overlay.kind === 'confirm' ? overlay.id : null;
      open = [...open.filter((entry) => (id === null ? entry.kind !== overlay.kind : entry.id !== id)), { kind: overlay.kind, id }];
      return [];
    }
    if (event.type === 'overlay/result') {
      open = open.filter((entry) => entry.id !== event.id);
      return [];
    }
    if (event.type !== 'overlay/close') return [];
    const closed = event.kind === undefined ? open.slice(-1) : open.filter((entry) => entry.kind === event.kind);
    open = open.filter((entry) => !closed.includes(entry));
    return closed.flatMap((entry) => (entry.id === null ? [] : [entry.id]));
  };

  const emit = (event: UiEvent): void => {
    const unanswered = track(event);
    for (const handler of [...(typed.get(event.type) ?? [])]) handler(event);
    for (const handler of [...any]) handler(event);
    // After the handlers, so an overlay host that answers its own confirmations with `overlay/result` wins.
    for (const id of unanswered) waiting.get(id)?.(false);
  };
  const on = <T extends UiEventType>(type: T, handler: (event: UiEventOf<T>) => void): Unsubscribe => {
    const wrapped = handler as (event: UiEvent) => void;
    const set = typed.get(type) ?? new Set();
    typed.set(type, set);
    set.add(wrapped);
    return () => {
      set.delete(wrapped);
    };
  };

  return {
    emit,
    on,
    onAny(handler) {
      any.add(handler);
      return () => {
        any.delete(handler);
      };
    },
    openHelp: (view = 'main') => emit({ type: 'overlay/open', overlay: { kind: 'help', view } }),
    openReport: (target) => emit({ type: 'overlay/open', overlay: { kind: 'report', target } }),
    openReachPerson: () => emit({ type: 'overlay/open', overlay: { kind: 'reach_person' } }),
    openSafetyCards: (cardIds, layer) => emit({ type: 'overlay/open', overlay: { kind: 'safety_cards', cardIds: [...cardIds], layer } }),
    closeOverlay: (kind) => emit(kind === undefined ? { type: 'overlay/close' } : { type: 'overlay/close', kind }),
    confirm(request) {
      const id = `confirm-${nextConfirmId}`;
      nextConfirmId += 1;
      return new Promise<boolean>((resolve) => {
        const finish = (confirmed: boolean): void => {
          if (!waiting.has(id)) return;
          waiting.delete(id);
          stop();
          resolve(confirmed);
        };
        const stop = on('overlay/result', (event) => {
          if (event.id === id) finish(event.confirmed);
        });
        waiting.set(id, finish);
        emit({ type: 'overlay/open', overlay: { kind: 'confirm', id, ...request } });
      });
    },
    toast: (message, tone = 'neutral') => emit({ type: 'toast', message, tone }),
    announce: (message, politeness = 'polite') => emit({ type: 'announce', message, politeness }),
  };
}
