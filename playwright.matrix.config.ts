import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

/**
 * Opt-in engine matrix: `npm run test:e2e:matrix` (issue 131).
 *
 * Firefox runs the WHOLE E2E suite, against the same production build and
 * preview server as the default run. Chromium runs only
 * `e2e/browser-matrix.spec.ts` here, because the default `npm run test:e2e`
 * already runs every other spec in Chromium; WebKit runs only that spec too
 * (no OPFS, see its project). Where an engine cannot do something, the test
 * skips with the engine and the reason; see
 * docs/roadmap/CROSS_BROWSER_E2E.md for the measured results.
 *
 * The default `npm run test:e2e` stays Chromium-only and excludes the matrix
 * spec. Firefox and WebKit need `npx playwright install firefox webkit` once.
 */
export default defineConfig({
  ...base,
  testIgnore: [],
  reporter: [['list']],
  projects: [
    {
      name: 'chromium',
      testMatch: /browser-matrix\.spec\.ts$/,
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
          ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
          : {},
      },
    },
    {
      name: 'firefox',
      use: {
        ...devices['Desktop Firefox'],
        // navigator.storage.persist() waits on a permission prompt that headless Firefox never
        // shows; answer it "not granted", like headless Chromium's best-effort result.
        launchOptions: { firefoxUserPrefs: { 'dom.storageManager.prompt.testing': true, 'dom.storageManager.prompt.testing.allow': false } },
      },
    },
    {
      name: 'webkit',
      // Playwright's WebKit (26.5, Windows and Linux) has no origin-private file system, so the
      // app refuses to open a store there and every store-backed spec would fail. WebKit runs the
      // engine spec only, which proves that refusal is honest. Issue 131: stop and report, never
      // change the persistence backend for it. Measured: docs/roadmap/CROSS_BROWSER_E2E.md.
      testMatch: /browser-matrix\.spec\.ts$/,
      use: { ...devices['Desktop Safari'] },
    },
  ],
});
