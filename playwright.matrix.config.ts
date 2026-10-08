import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

/**
 * Opt-in engine matrix: `npm run test:e2e:matrix`.
 *
 * Runs only `e2e/browser-matrix.spec.ts`, against the same production build
 * and preview server as the default run, in Chromium, Firefox and WebKit.
 * It MEASURES how each engine boots Meridian; it is not a support claim. In
 * every engine the passing outcome is honest: a durable OPFS store where the
 * engine's worker provides the origin-private file system, and the explicit
 * "private on-device storage" refusal where it does not — never a silent
 * non-durable fallback. Measured results: docs/research/BROWSER_MATRIX_RESULTS.md.
 *
 * The default `npm run test:e2e` stays Chromium-only and excludes this spec.
 * Firefox and WebKit need `npx playwright install firefox webkit` once.
 */
export default defineConfig({
  ...base,
  testIgnore: [],
  testMatch: /browser-matrix\.spec\.ts$/,
  reporter: [['list']],
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
          ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
          : {},
      },
    },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
