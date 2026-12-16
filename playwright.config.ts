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
  // GitHub's runners for private repos have 2 CPUs, so Playwright's default
  // (half the CPUs) ran the whole suite on one worker. Two workers run two
  // spec files at once and roughly halve the Browser tests job.
  ...(process.env.CI ? { workers: 2 } : {}),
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
        // CI saw intermittent native crashes (SEGV_MAPERR at 0x1b0) in
        // `chromium_headless_shell`, surfacing as "browser.newContext: Target
        // page, context or browser has been closed" (issue #49); --disable-gpu
        // did not stop them. Run the full Chromium build in new headless mode
        // instead of the headless shell. `npx playwright install chromium`
        // already installs both.
        channel: 'chromium',
        // Optional override for environments that ship a pre-installed
        // Chromium whose revision differs from the pinned Playwright build.
        launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
          ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
          : {},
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