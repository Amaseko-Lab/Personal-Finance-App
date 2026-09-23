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
 */
/**
 * Firefox and WebKit are opt-in (Stage 16): `MERIDIAN_E2E_ENGINES=firefox,webkit
 * npm run test:e2e`, after `npx playwright install firefox webkit`. They are
 * not in the default gate because they have not yet been run green in the
 * project's verification environment — see docs/STAGE16_REPORT.md. Chromium
 * remains the required engine.
 */
const ENGINE_DEVICES = { firefox: 'Desktop Firefox', webkit: 'Desktop Safari' } as const;
const extraEngines = (process.env.MERIDIAN_E2E_ENGINES ?? '')
  .split(',')
  .map((name) => name.trim())
  .filter((name): name is keyof typeof ENGINE_DEVICES => name in ENGINE_DEVICES)
  .map((name) => ({ name, use: { ...devices[ENGINE_DEVICES[name]] } }));

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  retries: 0,
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    ...extraEngines,
  ],
  webServer: {
    command: 'npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: false,
    timeout: 30_000,
  },
});