import { defineConfig } from 'vitest/config';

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
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
    exclude: ['**/node_modules/**', '**/dist/**', 'e2e/**'],
    // Finding M3 (independent verification, 2026-09-24): the default `npm
    // test` run intermittently hit the 5s per-test timeout, always in jsdom +
    // `@testing-library/user-event` files (seen in csv-import-ui, goals-ui,
    // plan-ui, dashboard-ui, settings-page, statement-import-ui across
    // repeated runs — the specific file varied between runs, which is itself
    // evidence against an app-logic cause) — never in a focused run of just
    // the originally-reported three files. The default thread pool spins up
    // one worker per logical CPU (reported as 20 in this environment) and
    // runs that many separate jsdom environments fully in parallel; each
    // depends on the Node event loop for `userEvent`'s real (non-fake)
    // timers and React's microtask-based state updates, so 20-way CPU
    // contention on this host delays those timers past the 5s budget on
    // whichever file's timing is currently tightest — a scheduling-
    // contention flake in the harness/host, not a slow assertion or a bug in
    // the tested code. Reducing the thread/fork pool to 4 (tried first) still
    // reproduced the flake — a busy worker just gets a bigger backlog of
    // jsdom files instead of true isolation — and switching pools ('threads'
    // vs 'forks') made no difference either, which rules out a threads-
    // specific issue. Removing file-level parallelism entirely (one file at a
    // time) removed the contention outright: two consecutive full `npm test`
    // runs after this change both passed 117/117 files, 1048/1048 tests, in
    // ~117s (see RC1_REPAIR_REPORT.md) — a normal, CI-viable duration. No
    // test's timeout or assertions were touched.
    fileParallelism: false,
  },
});