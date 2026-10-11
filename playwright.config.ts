import { defineConfig, devices } from '@playwright/test';

/**
 * Browser validation for the persistence spike: proves the OPFS database
 * survives a real page reload, served from the PRODUCTION build (vite preview
 * → dist/), which also validates that the SQLite worker + WASM bundle correctly
 * for static/Vercel hosting.
 *
 * The preview server must already exist: run `npm run build` before
 * `npx playwright test`. No COOP/COEP headers are set — the primary OPFS
 * backend for the spike is `opfs-sahpool`, which needs none.
 *
 * This default run is Chromium only. The Firefox + WebKit matrix is a
 * separate, opt-in measurement (`npm run test:e2e:matrix`, configured in
 * `playwright.matrix.config.ts`); its spec is excluded here.
 */
export default defineConfig({
  testDir: './e2e',
  testIgnore: /browser-matrix\.spec\.ts$/,
  timeout: 60_000,
  fullyParallel: false,
  retries: 0,
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // Optional override for environments that ship a pre-installed
        // Chromium whose revision differs from the pinned Playwright build.
        launchOptions: {
          // CI saw intermittent SEGVs in chromium_headless_shell (issue #49):
          // a native crash with a GPU-process sandbox warning just before it,
          // surfacing as "browser.newContext: Target page, context or browser
          // has been closed" in the test after a viewport change. No test
          // needs GPU compositing, so run without the GPU/SwiftShader process.
          args: ['--disable-gpu'],
          ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
            ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
            : {}),
        },
      },
    },
  ],
  webServer: {
    command: 'npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: false,
    timeout: 30_000,
  },
});