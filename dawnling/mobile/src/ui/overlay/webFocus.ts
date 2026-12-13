// Keyboard focus on the web. On a phone these do nothing: there the screen reader's focus is moved with
// AccessibilityInfo, and nothing can read where it was.
import { Platform } from 'react-native';

/** The DOM element that has keyboard focus (web only; null elsewhere and when nothing has it). */
export function focusedElement(): HTMLElement | null {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return null;
  const active = document.activeElement;
  return active instanceof HTMLElement && active !== document.body ? active : null;
}

/** Gives keyboard focus back to an element, if it is still on the page. */
export function refocus(element: HTMLElement | null | undefined): void {
  if (element && element.isConnected) element.focus();
}
