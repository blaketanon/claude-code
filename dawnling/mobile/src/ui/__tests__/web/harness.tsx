// Web-level test harness for the kit: renders real kit components with react-native-web into a jsdom page,
// so a test can read what a browser would get: the DOM attributes, the focus, and the CSS that
// react-native-web compiled. jsdom lays nothing out, so "would a click at this point reach X" is answered
// from the computed `pointer-events` of the boxes that lie over X (see `takesPointer`).
//
// A test file imports this module FIRST. Everything rendered here goes through react-native-web: the mocks
// below swap `react-native` for it and stub the three native-only packages the kit imports.
import { page } from './dom';

import { act } from 'react';
import type { ReactElement } from 'react';

import { createFakePorts } from '@/contracts/ports/fakes';
import type { FakePorts, FakePortsOverrides } from '@/contracts/ports/fakes';
import { EmptySlots, PortsProvider } from '@/contracts/ports/react';

import { ThemeProvider } from '../../theme/ThemeProvider';

jest.mock('react-native', () => jest.requireActual('react-native-web'));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: (): boolean => false },
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaInsetsContext: jest.requireActual<typeof import('react')>('react').createContext(null),
}));
jest.mock('react-native-svg', () => {
  // Icons are decoration (hidden from the accessibility tree): nothing of them is under test here.
  const Nothing = (): null => null;
  return { __esModule: true, default: Nothing, Circle: Nothing, Path: Nothing };
});

interface DomRoot {
  render(node: ReactElement): void;
  unmount(): void;
}
// The project has no type package for react-dom; this is the one function of it the harness needs.
const { createRoot } = jest.requireActual<{ createRoot(container: Element): DomRoot }>('react-dom/client');

export { page };
export const doc: Document = page.document;

export interface WebRender {
  ports: FakePorts;
  container: HTMLElement;
  unmount(): Promise<void>;
}

const mounted: WebRender[] = [];

/** Renders `ui` inside a PortsProvider (fake ports) and the kit's ThemeProvider, into the page. */
export async function renderWeb(ui: ReactElement, overrides: FakePortsOverrides = {}): Promise<WebRender> {
  const ports = createFakePorts(overrides);
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <PortsProvider ports={ports} slots={EmptySlots}>
        <ThemeProvider>{ui}</ThemeProvider>
      </PortsProvider>
    );
  });
  const result: WebRender = {
    ports,
    container,
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
  mounted.push(result);
  return result;
}

/** Unmounts everything `renderWeb` put on the page. Call it in `afterEach`. */
export async function cleanupWeb(): Promise<void> {
  for (const render of mounted.splice(0)) await render.unmount();
}

/** `data-testid` is what react-native-web makes of `testID`. */
export function queryId(testId: string): HTMLElement | null {
  return doc.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
}
export function getId(testId: string): HTMLElement {
  const element = queryId(testId);
  if (element === null) throw new Error(`No element with data-testid="${testId}" on the page`);
  return element;
}

/** The element with this test id inside `parent` (several sheets can hold a 'sheet-close'). */
export function getIdIn(parent: Element, testId: string): HTMLElement {
  const element = parent.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  if (element === null) throw new Error(`No element with data-testid="${testId}" inside the given element`);
  return element;
}

/** A real click event, as a mouse or a tap produces it. */
export async function click(element: Element): Promise<void> {
  await act(async () => {
    element.dispatchEvent(new page.MouseEvent('click', { bubbles: true, cancelable: true }));
  });
}

/** A key going down and up on the element that has focus (or on `element`). Returns false if the page cancelled the keydown. */
export async function pressKey(element: Element, key: string): Promise<boolean> {
  let notCancelled = true;
  await act(async () => {
    notCancelled = element.dispatchEvent(new page.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    element.dispatchEvent(new page.KeyboardEvent('keyup', { key, bubbles: true, cancelable: true }));
  });
  return notCancelled;
}

/**
 * Does this box take a click that lands on it, or does the click fall through to what lies under it? This is
 * what a browser decides from the computed `pointer-events`: 'none' falls through, anything else takes it.
 * (An inline `pointer-events: box-none` is not CSS: a browser ignores it and the box takes the click.)
 */
export function takesPointer(element: Element): boolean {
  return page.getComputedStyle(element).pointerEvents !== 'none';
}

/** Is the element, or anything it sits inside, marked `inert` (out of the focus order and the pointer's reach)? */
export function isInert(element: Element): boolean {
  return element.closest('[inert]') !== null;
}

/** Is the element, or anything it sits inside, hidden from a screen reader? */
export function isAriaHidden(element: Element): boolean {
  return element.closest('[aria-hidden="true"]') !== null;
}
