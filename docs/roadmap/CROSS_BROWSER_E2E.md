# Cross-browser E2E (issue 131)

## Outcome

- **Firefox runs the whole E2E suite and passes:** 172 of 174 tests pass; the 2 skips are
  limits of Playwright's Firefox, each named in the test.
- **WebKit cannot run the suite.** Playwright's WebKit build has no origin-private file
  system (OPFS) on Windows or on Linux, so Meridian refuses to open a store there, as it
  should. As the issue says, this is stopped and reported here; the persistence backend is
  unchanged. WebKit keeps running the engine spec (`e2e/browser-matrix.spec.ts`), which
  proves the refusal is clear and writes nothing.
- No app bug in Firefox needed a fix. Two findings are under "Follow-up": a Firefox page
  crash when a page is left while its store is still opening, and a lost-click bug in every
  engine.
- The default `npm run test:e2e` is unchanged: Chromium only.

## How to run

```bash
npx playwright install firefox webkit   # once
npm run test:e2e:matrix
```

`playwright.matrix.config.ts` now runs:

| Project | Specs |
|---|---|
| chromium | `browser-matrix.spec.ts` only (the default run already covers the rest in Chromium) |
| firefox | every spec, including `multi-tab.spec.ts` |
| webkit | `browser-matrix.spec.ts` only (no OPFS, below) |

## Measured on 2026-11-06

Playwright 1.62.1, headless. Windows 11 for Chromium and Firefox; WebKit on Windows 11 and
on Linux (the official `mcr.microsoft.com/playwright:v1.62.1-noble` image, Ubuntu 24.04,
which is what CI's `ubuntu-latest` runs).

| Engine | Result | Time |
|---|---|---|
| Firefox 153.0, all specs | 172 passed, 2 skipped, 0 failed (see the runs below) | about 5 minutes |
| Chromium, engine spec | 2 passed | seconds |
| WebKit 26.5, engine spec | 2 passed (the clear refusal) | seconds |
| WebKit 26.5 on Linux, all specs (before narrowing) | 16 passed, 158 failed, every failure "store could not open" | 4 minutes |

What WebKit 26.5 provides on `http://localhost` (a secure context), on Linux, measured in a
dedicated worker: `navigator.locks` is present; `navigator.storage.getDirectory`,
`FileSystemHandle`, `FileSystemDirectoryHandle` and
`FileSystemFileHandle.prototype.createSyncAccessHandle` are all missing (the page itself has
no `getDirectory` either). The Windows build was measured the same way on 2026-10-08
([../research/BROWSER_MATRIX_RESULTS.md](../research/BROWSER_MATRIX_RESULTS.md)). Safari
16.4 and later do have OPFS; Playwright's WebKit is not Safari, so Safari itself stays
unmeasured.

## Firefox: what failed first, and what changed

The first full Firefox run had 9 failures. None was an app defect in Firefox.

| Test | Cause | Change |
|---|---|---|
| `pwa-offline`: installable manifest | Uses Chromium's DevTools protocol for the installability report | Everything else in the test still runs in Firefox; the DevTools part runs in Chromium only, with an "engine limit" annotation |
| `pwa-offline`: relaunches offline | Playwright's offline mode does not reach service-worker fetches in Firefox (measured: a page `fetch` fails offline, but the service worker's own `fetch` of a fresh URL reaches the server), so offline cannot be proven | Skipped in Firefox, with that reason |
| `pwa-offline`: cached shell unavailable offline | Same | Skipped in Firefox, with that reason |
| `data-management`: durable storage request | `navigator.storage.persist()` waits on a permission prompt that headless Firefox never shows | Firefox project sets its testing prefs to answer "not granted", the same outcome as headless Chromium |
| `shell`: Android app styles | Firefox has no `-webkit-tap-highlight-color` (the Android app runs in a Chromium WebView) | Firefox expects the empty value; Chromium's expectation is unchanged |
| `budget`: three keyboard stops per row | The last row's menu is the page's last tab stop. Chromium then focuses the body; headless Firefox keeps focus on that button | Firefox checks focus stays on that same button (no fourth stop); Chromium's check is unchanged |
| `reports` and `plan`: 48px targets at Extra large | A 48px box at a fractional y (214.33px) is reported as 47.99998px by Firefox | Sizes are rounded to 0.01px before the 48px check; Chromium's exact 48 is unaffected |
| `budget`: assignment persists over a reload | Under load, two quick "Previous month" clicks moved one month (see "Follow-up") | The test helper waits for each month before the next click |
| `keyboard`: navigation and current destination (second run) | "Page crashed": leaving a page while its store is still opening crashes the Firefox tab (see "Follow-up") | The test waits for each page's store before the next navigation |

No Chromium assertion was loosened: the default Chromium run of every changed spec passes.

Runs: the first full run after the fixes passed (176 passed, 2 skipped across the three
projects). The second had two failures: the keyboard crash above, and
`mobile-home` "phone home, month sheet and sticky spending at Extra large text", which then
passed 12 of 12 times on repeat and was not reproduced. The third run, with the keyboard
fix, passed: 176 passed, 2 skipped, in 5.0 minutes.

## Follow-up

- **Firefox tab crash when leaving a page whose store is still opening.** In Playwright's
  Firefox 153, going to another URL right after a page shows (before its SQLite worker has
  finished opening OPFS) crashed the content process in 2 of 5 tries; with 1.5 seconds to
  settle, 0 of 5. A page can never legitimately crash the browser, so this is an engine
  defect, but a real Firefox user who reloads or follows a link quickly might hit it.
  Unmeasured in a normal Firefox install (Playwright's Firefox is a patched build). Worth a
  manual check in desktop Firefox, then a Mozilla bug report with a small repro.
- **Quick month clicks can be lost (all engines).** Budget, Goals, Net worth and Reports
  step the month from the value captured at render (`setSelected(previousMonth(selected))`),
  so a second click before React re-renders lands on the same month. Fix: step from the
  latest value (a functional update, through the shared Overview month as well), with a test
  of two clicks in a row. Not fixed here: it is outside this task.
- **WebKit:** revisit when Playwright's WebKit ships OPFS, or measure real Safari on macOS
  or iOS by hand.

## Proposed CI change (for the owner; agents do not edit `.github/workflows/`)

Add a Firefox job beside the Chromium E2E job, non-blocking at first:

```yaml
  e2e-firefox:
    runs-on: ubuntu-latest
    continue-on-error: true   # make it required once it has been green for a while
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 24, cache: npm }
      - run: npm ci
      - run: npx playwright install --with-deps firefox webkit
      - run: npm run test:e2e:matrix
```

It adds about 5 to 6 minutes. A nightly schedule is the cheaper alternative if that is too
slow for every PR. The Linux run of Firefox itself has not been measured here (only WebKit
was run on Linux); the first CI run will show it.
