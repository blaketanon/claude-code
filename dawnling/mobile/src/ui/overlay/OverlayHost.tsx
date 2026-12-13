// The overlay host (spec 6.1): the ONE place sheets, confirmations, toasts and screen-reader announcements
// are drawn. The root layout renders it once, after the navigator:
//
//   <View style={{ flex: 1 }}><Stack ... /><OverlayHost reportMessages={...} /></View>
//
// It listens on `ports.ui`. Its box starts at `insets.top + HEADER_HEIGHT`, directly under the ScreenFrame
// header row, so no sheet and no scrim can cover the header: the Help button stays visible and tappable
// while anything is open. Nothing here is a native modal.
//
// While a sheet is open the host says so through `overlayPresence`: ScreenFrame then takes its body out of
// reach of the keyboard and the screen reader (the header stays), and the shell does the same for the tab
// bar with `useOverlayOpen()`.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { AccessibilityInfo, BackHandler, Keyboard, Platform, Pressable, StyleSheet, View } from 'react-native';

import { useAppStatus, usePorts } from '@/contracts/ports/react';
import { TEST_IDS } from '@/contracts/testIds';
import { HEADER_HEIGHT, MIN_TARGET } from '@/contracts/theme/tokens';
import type { UiBus, UiEvent, UiEventOf } from '@/contracts/uiBus';

import { ReportSheet } from '../ai/ReportSheet';
import type { ReportMessages } from '../ai/ReportSheet';
import { useInsets } from '../frame/useInsets';
import { OverlayActiveContext, OverlayScopeContext } from '../navigation';
import { AppText } from '../primitives/AppText';
import { Icon } from '../primitives/Icon';
import { CONTENT_MAX_WIDTH } from '../primitives/layout';
import { useTheme } from '../theme/ThemeProvider';
import { closeTopOverlay, publishOverlayOpen, registerOverlayCloser } from './overlayPresence';
import { EMPTY_OVERLAYS, overlayReducer, topOverlay } from './overlayStack';
import type { OverlayEntry, OverlayState } from './overlayStack';
import { BreakCardSheet, ConfirmSheet, HelpSheet, ReachPersonSheet, SafetyCardsSheet, StorageFullSheet } from './sheets';
import { focusedElement, refocus } from './webFocus';

/** How long a toast stays. It is never the only way to learn something, and never carries safety content. */
export const TOAST_MS = 5000;

/** Where the overlay host's box starts: the first dp under the ScreenFrame header row. */
export function overlayTop(topInset: number): number {
  return topInset + HEADER_HEIGHT;
}

export interface OverlayHostProps {
  /**
   * What the report sheet says after [Send report]: `sent` when the report was accepted, `notSent` when
   * nothing could be sent (the published contact address goes here). Required, so a report can never fail
   * or succeed without a word. The kit's own copy (`UiKitCopy`) has no key for either, so the shell passes
   * them from its copy file.
   */
  reportMessages: ReportMessages;
}

interface ToastState { key: number; message: string; tone: UiEventOf<'toast'>['tone'] }
interface AnnounceState { key: number; message: string; politeness: UiEventOf<'announce'>['politeness'] }

// `pointerEvents` lives in REGISTERED styles on purpose. react-native-web honours it only there (or as the
// prop): written in an inline style object it is silently dropped, and the idle host, which covers the whole
// screen below the header, would then swallow every click and scroll meant for the screen.
const styles = StyleSheet.create({
  host: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  /** Nothing open: the box itself takes no touches; a toast inside it still does. */
  passThrough: { pointerEvents: 'box-none' },
  /** A sheet is open: the box takes every touch below the header. */
  blocking: { pointerEvents: 'auto' },
  /** A sheet that another sheet covers: kept mounted for its state, not drawn. */
  covered: { display: 'none' },
  toastWrap: { position: 'absolute', alignItems: 'center', pointerEvents: 'box-none' },
  liveRegion: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0, pointerEvents: 'none' },
});

/** Closes one overlay. A confirmation closed without an answer is a "no" (the bus contract), said with its own id. */
function closeEntry(ui: UiBus, entry: OverlayEntry): void {
  if (entry.request.kind === 'confirm') ui.emit({ type: 'overlay/result', id: entry.request.id, confirmed: false });
  else ui.closeOverlay(entry.request.kind);
}

function SheetFor({ entry, reportMessages }: { entry: OverlayEntry; reportMessages: ReportMessages }): ReactElement | null {
  const request = entry.request;
  switch (request.kind) {
    case 'help':
      return <HelpSheet view={request.view} />;
    case 'report':
      return <ReportSheet target={request.target} messages={reportMessages} />;
    case 'confirm':
      return <ConfirmSheet request={request} />;
    case 'reach_person':
      return <ReachPersonSheet />;
    case 'safety_cards':
      return <SafetyCardsSheet request={request} />;
    case 'storage_full':
      return <StorageFullSheet />;
    case 'break_card':
      return <BreakCardSheet />;
  }
}

/**
 * One open overlay. Every overlay of the stack stays mounted, so a sheet keeps what the user did in it
 * (a dismissed card, an answered question) while Help is open over it; only the top one is drawn, focusable
 * and visible to a screen reader.
 */
function OverlayLayer({
  entry, active, reportMessages, onGone,
}: {
  entry: OverlayEntry;
  active: boolean;
  reportMessages: ReportMessages;
  /** Called with the entry's key once its sheet has left the screen. */
  onGone: (key: number) => void;
}): ReactElement {
  const { ui } = usePorts();
  const close = useCallback(() => closeEntry(ui, entry), [ui, entry]);
  const key = entry.key;
  useEffect(() => () => onGone(key), [onGone, key]);
  return (
    <View
      style={active ? StyleSheet.absoluteFill : styles.covered}
      // Covered: not drawn, not spoken, and (web) not focusable. Its test ids are still in the DOM, so an
      // end-to-end locator for something inside a sheet uses `focusedSelector`, as it does for tab screens.
      aria-hidden={!active}
      accessibilityElementsHidden={!active}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
      {...(Platform.OS === 'web' ? { inert: !active } : null)}
    >
      <OverlayScopeContext.Provider value={close}>
        <OverlayActiveContext.Provider value={active}>
          <SheetFor entry={entry} reportMessages={reportMessages} />
        </OverlayActiveContext.Provider>
      </OverlayScopeContext.Provider>
    </View>
  );
}

export function OverlayHost({ reportMessages }: OverlayHostProps): ReactElement {
  const { ui } = usePorts();
  const theme = useTheme();
  const insets = useInsets();
  const { storageFull } = useAppStatus();
  const [overlays, setOverlays] = useState<OverlayState>(EMPTY_OVERLAYS);
  // The stack as of the last bus event. Events can arrive several to a tick, so the rules below read this,
  // not the rendered state.
  const latest = useRef<OverlayState>(EMPTY_OVERLAYS);
  // Web: what had keyboard focus when each overlay was asked for, by entry key. It is read at that moment,
  // before the screen under the sheet leaves the focus order (a browser drops the focus of an element that
  // becomes inert), and gets the focus back when the sheet has gone.
  const openers = useRef(new Map<number, HTMLElement | null>());
  const [toast, setToast] = useState<ToastState | null>(null);
  const [announcement, setAnnouncement] = useState<AnnounceState | null>(null);

  useEffect(() => {
    let nextKey = 1;
    const apply = (event: UiEvent): void => {
      const before = latest.current;
      latest.current = overlayReducer(before, event);
      // A new entry took `before.nextKey` as its key. One that replaces an open sheet of the same kind (Help
      // asked for again) was opened from inside that sheet, so it inherits what opened the first.
      if (latest.current.nextKey !== before.nextKey) {
        const replaced = before.stack.find((entry) => !latest.current.stack.includes(entry));
        const inherited = replaced === undefined ? null : (openers.current.get(replaced.key) ?? null);
        openers.current.set(before.nextKey, inherited ?? focusedElement());
      }
      setOverlays(latest.current);
      publishOverlayOpen(ui, latest.current.stack.length > 0);
    };
    const unsubscribe = ui.onAny((event) => {
      if (event.type === 'toast') {
        setToast({ key: nextKey, message: event.message, tone: event.tone });
        nextKey += 1;
        return;
      }
      if (event.type === 'announce') {
        setAnnouncement({ key: nextKey, message: event.message, politeness: event.politeness });
        nextKey += 1;
        return;
      }
      // A close that names no kind, or names 'confirm', has already answered "no" to every pending
      // `ui.confirm()` (that is how the bus helper works). So every open confirmation goes with it, each with
      // its own `overlay/result`, and none is left on screen whose answer nobody is waiting for.
      if (event.type === 'overlay/close' && (event.kind === undefined || event.kind === 'confirm')) {
        const stack = latest.current.stack;
        const top = stack.length === 0 ? null : stack[stack.length - 1];
        if (event.kind === undefined && top !== null && top.request.kind !== 'confirm') apply(event);
        for (const entry of stack) {
          if (entry.request.kind === 'confirm') ui.emit({ type: 'overlay/result', id: entry.request.id, confirmed: false });
        }
        return;
      }
      apply(event);
    });
    publishOverlayOpen(ui, latest.current.stack.length > 0);
    // One way to close the top sheet, shared by every "back": Android's back button, Escape, and the header
    // back control of the screen under the sheet.
    registerOverlayCloser(ui, () => {
      const entry = topOverlay(latest.current);
      if (entry === null) return false;
      closeEntry(ui, entry);
      return true;
    });
    return () => {
      unsubscribe();
      registerOverlayCloser(ui, null);
      // No host, no sheet: whatever was hidden behind one is reachable again.
      publishOverlayOpen(ui, false);
    };
  }, [ui]);

  // R-LOG-6: a write hit the storage quota, so the "Storage is full" sheet is owed.
  useEffect(() => {
    if (storageFull) ui.emit({ type: 'overlay/open', overlay: { kind: 'storage_full' } });
  }, [storageFull, ui]);

  // A toast goes away by itself; tapping it removes it sooner.
  useEffect(() => {
    if (toast === null) return undefined;
    const timer = setTimeout(() => setToast((current) => (current?.key === toast.key ? null : current)), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  // Native: speak through the platform. Web: the hidden live region below does it.
  useEffect(() => {
    if (announcement === null || Platform.OS === 'web') return;
    if (announcement.politeness === 'polite') AccessibilityInfo.announceForAccessibilityWithOptions(announcement.message, { queue: true });
    else AccessibilityInfo.announceForAccessibility(announcement.message);
  }, [announcement]);

  const giveFocusBack = useCallback((key: number): void => {
    // Only once the overlay has really left the stack (a development-mode remount of its layer is not that).
    if (latest.current.stack.some((entry) => entry.key === key)) return;
    refocus(openers.current.get(key));
    openers.current.delete(key);
  }, []);

  const top = topOverlay(overlays);
  const topKey = top?.key ?? null;
  const open = top !== null;

  // A sheet rises from the bottom, where the on-screen keyboard is: put the keyboard away so it cannot cover
  // the sheet. (On web, moving focus into the sheet already does this.)
  useEffect(() => {
    if (topKey !== null && Platform.OS !== 'web') Keyboard.dismiss();
  }, [topKey]);

  // The two "back" gestures that are not on screen close the open sheet instead of leaving the screen under
  // it: Android's back button, and Escape on a keyboard (web).
  useEffect(() => {
    if (!open) return undefined;
    if (Platform.OS !== 'web') {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => closeTopOverlay(ui));
      return () => subscription.remove();
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (closeTopOverlay(ui)) event.preventDefault();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, ui]);

  return (
    <View testID={TEST_IDS.overlayHost} style={[styles.host, { top: overlayTop(insets.top) }, open ? styles.blocking : styles.passThrough]}>
      {overlays.stack.map((entry) => (
        <OverlayLayer key={entry.key} entry={entry} active={entry.key === topKey} reportMessages={reportMessages} onGone={giveFocusBack} />
      ))}

      {toast !== null ? (
        <View
          // At the top of the box, directly under the header: a toast never sits on a screen's main action,
          // the tab bar or the keyboard, which all live at the bottom.
          style={[styles.toastWrap, { left: theme.spacing.lg, right: theme.spacing.lg, top: theme.spacing.sm }]}
        >
          <Pressable
            key={toast.key}
            testID={TEST_IDS.toast}
            role="status"
            accessibilityLiveRegion="polite"
            accessibilityLabel={toast.message}
            onPress={() => setToast(null)}
            style={{
              minHeight: MIN_TARGET,
              maxWidth: CONTENT_MAX_WIDTH,
              flexDirection: 'row',
              alignItems: 'center',
              gap: theme.spacing.sm,
              paddingHorizontal: theme.spacing.lg,
              paddingVertical: theme.spacing.sm,
              borderRadius: theme.radii.md,
              backgroundColor: theme.colors.text,
            }}
          >
            {toast.tone === 'success' ? <Icon name="check" color={theme.colors.bg} /> : null}
            <View style={{ flexShrink: 1 }}>
              <AppText tone="bg" weight="medium">
                {toast.message}
              </AppText>
            </View>
          </Pressable>
        </View>
      ) : null}

      {Platform.OS === 'web' ? (
        <View aria-live={announcement?.politeness ?? 'polite'} role={announcement?.politeness === 'assertive' ? 'alert' : 'status'} style={styles.liveRegion}>
          {announcement !== null ? <AppText key={announcement.key}>{announcement.message}</AppText> : null}
        </View>
      ) : null}
    </View>
  );
}
