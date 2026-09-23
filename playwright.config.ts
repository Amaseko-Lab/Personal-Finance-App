import { defineConfig, devices } from '@playwright/test';

/**
 * Browser validation against the PRODUCTION build (vite preview → dist/), which
 * also proves the SQLite worker + WASM bundle for static/Vercel hosting.
 *
 * The preview server must already exist: run `npm run build` before
 * `npx playwright test`. No COOP/COEP headers are set — the primary OPFS
 * backend is `opfs-sahpool`, which needs none.
 *
 * Engine matrix (Stage 16, see docs/STAGE16_REPORT.md):
 *   - chromium runs every journey, including the Chromium-only PWA/offline
 *     specs that rely on CDP network emulation and installability reports;
 *   - firefox runs the representative real-OPFS set tagged `@cross-browser`
 *     plus everything tagged `@all-engines`;
 *   - webkit runs only `@all-engines`: Playwright's WebKit build here has no
 *     `navigator.storage` (no OPFS), so it proves the honest refusal, the
 *     shell, navigation and the dialog primitive — never a mocked Store.
 */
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
    { name: 'firefox', use: { ...devices['Desktop Firefox'] }, grep: /@cross-browser|@all-engines/ },
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, grep: /@all-engines/ },
  ],
  webServer: {
    command: 'npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
