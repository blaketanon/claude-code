// Gives a Jest test file a browser document, so the kit can be rendered with react-native-web and react-dom
// and checked as the web build delivers it (the web export is the app's verification target, spec 12.4).
//
// The `ui` Jest project runs in React Native's node environment, whose setup cannot run under Jest's own
// jsdom environment. So this file builds a jsdom window by hand and publishes its globals. It must be the
// FIRST import of a test file (through `./harness`): react-dom and react-native-web look for `window` and
// `document` once, when they are first loaded.
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });

const target = globalThis as unknown as Record<string, unknown>;
const source = dom.window as unknown as Record<string, unknown>;
for (const key of Object.getOwnPropertyNames(dom.window)) {
  // Node's own globals (timers, URL, fetch, ...) stay as they are; only what a browser adds is copied.
  if (key in target) continue;
  Object.defineProperty(target, key, { configurable: true, writable: true, value: source[key] });
}
// React Native's Jest setup made `window` the node global. From here on it is the page.
target.window = dom.window;
target.document = dom.window.document;

/** The page the test renders into. */
export const page = dom.window as unknown as Window & typeof globalThis;
