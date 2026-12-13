import { defineConfig, devices } from '@playwright/test';

// End-to-end tests run headless Chromium against the static web export in dist/ (spec 12.9):
//
//   EXPO_PUBLIC_E2E=1 CI=1 npx expo export --platform web
//   npx playwright test --reporter=line
//
// @playwright/test stays at exactly 1.63.0 and `npx playwright install` is never run: the matching
// Chromium build is pre-installed (PLAYWRIGHT_BROWSERS_PATH).
//
// Three things every spec relies on (measured in the wave-0 navigation spike):
//   - a visited tab stays mounted (inert) behind the focused one, so a test id on a tab screen is located
//     with `page.locator(focusedSelector(TEST_IDS.x))` from src/contracts/testIds.ts, never a bare getByTestId;
//   - each route is its own lazily loaded chunk: wait for the screen's content, not only for the URL;
//   - OS reduce-motion is read once at page load: emulate it with the context option `reducedMotion: 'reduce'`.
// A spec sets the E2E overrides (src/contracts/env.ts) with `context.addInitScript` before the first navigation.
export default defineConfig({
  testDir: 'e2e',
  use: { baseURL: 'http://127.0.0.1:4173' },
  webServer: {
    command: 'npx serve dist --single --listen 4173',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
  },
  projects: [{ name: 'Pixel 7', use: { ...devices['Pixel 7'] } }],
});
