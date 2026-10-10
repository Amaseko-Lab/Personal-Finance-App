import { defineConfig } from 'vitest/config';
import { sahPoolInstallGuardPlugin } from './src/persistence/browser/sahpool-install-guard';

/**
 * Vitest runs the pure domain/engine/repository tests in a plain Node
 * environment. Component tests opt into jsdom per-file with the
 * `// @vitest-environment jsdom` pragma (Vitest 4 dropped
 * `environmentMatchGlobs`), so the default here stays `node`.
 *
 * `include` is restricted to `src/**` deliberately: Playwright specs live in
 * `e2e/` and must never be collected by Vitest — running them under Vitest
 * fails with "Playwright Test did not expect test() to be called here".
 * `exclude` re-states the e2e boundary so a future src-adjacent spec cannot
 * leak in either.
 *
 * The sqlite-wasm install guard is applied here too, so any test that bundles
 * the browser build of the engine gets the same non-destructive install path
 * as the app (`sahpool-install-guard.test.ts` checks it on the installed file).
 */
export default defineConfig({
  plugins: [sahPoolInstallGuardPlugin()],
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
    exclude: ['**/node_modules/**', '**/dist/**', 'e2e/**'],
  },
});