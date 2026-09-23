# Stage 16 Report — Accessibility and Browser Hardening

## Status

**Complete on Chromium. The Firefox/WebKit part is configured but has not been run.** Independent verification: **FAIL on one REQUIRED item (multi-engine run not performed — environment-blocked), 0 BLOCKER; everything else PASS on Chromium**. Stage 17 has **not** begun; no Stage 17 is approved in `docs/NEXT_STAGES_PLAN.md`.

The one approved item that is not done is **multi-engine coverage**. Firefox and WebKit Playwright projects now exist behind an opt-in switch, but they have **never been run green**: the verification sandbox has only a Chromium build, and its rules forbid `playwright install`. A human needs to run them once on a machine that has those browsers (see "Outstanding" below).

## Baseline

- **Starting commit:** `8f509c1` — `chore: update graphify query stamp` (Stage 15 content, `45725c5`, plus a graphify stamp).
- **Baseline gates (before any change):** typecheck PASS; `npm test` **88 files / 866 tests, all passed**; build PASS; E2E **48 passed**.
- **Environment note:** the pinned Playwright 1.62.1 wants `chromium_headless_shell-1234`, but the sandbox only has build 1194. So every E2E run here used a local, git-excluded config (`playwright.local.config.ts`). It spreads `playwright.config.ts` and adds one setting, `launchOptions.executablePath`, which points at `/opt/pw-browsers/chromium_headless_shell-1194/chrome-linux/headless_shell`. Specs and settings are otherwise identical. With the full `chromium` binary instead, 2 baseline tests failed for environment reasons: the installability check reported `in-incognito`, and a `favicon.ico` request returned 404. The headless shell reproduces the documented 48/48.
- **Schema / backup format:** unchanged (v7 / format 3). No Store, domain, migration or financial-semantic change.

## What changed

### 1. axe automation in E2E (`e2e/accessibility.spec.ts`)

- New dev dependency: **`@axe-core/playwright` ^4.13.0**. This is the only dependency change.
- Every routed screen is scanned on the seeded production build: `/`, `/transactions`, `/budget`, `/goals`, `/plan`, `/reports`, `/investments`, `/net-worth`, `/settings`, `/design-system`. The scans run at **desktop 1280 px**, at **compact 390 px** and again in the **dark colour scheme**. Two interactive states are scanned as well: the open transaction form and the delete confirmation.
- The gate is **WCAG 2.0/2.1/2.2 A + AA, with no rule disabled or excluded**. A failure prints each rule id, impact and target selector.
- The spec also checks focus trapping in the dialog, `aria-current`, and that focus never lands on `<body>` after opening a form, cancelling it, or confirming a delete.

### 2. Violations found and fixed

The first run found real violations on all 20 route scans:

| Rule | Cause | Fix |
|---|---|---|
| `color-contrast` (serious, every screen) | `--c-text-faint` `#87817a` was 3.1–3.9:1, but it is used for small text: telemetry labels, table headers, helper text, dates | Light theme: `#6b665d` (≥ 4.57:1 on page, surface, inset, hover and selected surfaces). Dark theme: `#a09b92` (≥ 4.68:1) |
| `color-contrast` | The attention badge (`#8a611c` on `#f0e6d2`) was 4.45:1 | `--c-attention` `#805a19` (≥ 4.96:1) |
| `color-contrast` (dark) | Primary buttons, the skip link and the Overview/Net-worth CTAs used hard-coded `#ffffff` on the light dark-mode accent (2.75:1) | New tokens `--c-on-accent` and `--c-on-negative`: white in light mode, `#17161a` in dark mode (≥ 6.16:1) |
| `aria-required-children` (critical, Overview and Net worth) | The chart's `role="listbox"` wrapped the `role="img"` SVG, but a listbox may only own options | The listbox is now an absolutely positioned sibling overlay (`pointer-events: none`). The named image, the keyboard contract (arrows, Home, End, `aria-activedescendant`) and click-to-select are unchanged. Clicking a point now also focuses the listbox, so keyboard use can continue from there |
| `scrollable-region-focusable` (compact) | The telemetry rail scrolls horizontally at 390 px but could not be reached from the keyboard | The rail (`role="group"`, labelled) has `tabIndex={0}` |

The only colour changes are these token values. No layout or component redesign was needed.

### 3. `aria-current` correctness

Investigation found that the long-listed defect "unconditional `aria-current="page"` on every NavLink" (Stage 10 report item 7, `CURRENT_STATE`, the Stage 11 plan) **was never real**. react-router's `NavLink` treats that prop only as the value to use when the link is active (`node_modules/react-router/dist/development/lib/dom/lib.js`: `ariaCurrent = isActive ? ariaCurrentProp : void 0`). The redundant literal props were removed, and regression tests now pin the behaviour:

- Unit test: on `/budget` exactly the two `/budget` links (rail and tab bar) carry `aria-current="page"`. On `/reports`, only Reports carries it, and Overview's `end` match does not leak.
- E2E test: the same check on the production build.

These tests also pass on the old code, which confirms the finding.

### 4. Delete-confirmation UX

`window.confirm` is gone. It was used for transaction/transfer delete, goal delete and contribution delete. The replacement is a new primitive, **`ConfirmDialog`**, used through a promise-based **`useConfirm()`** (`src/components/ui/ConfirmDialog.tsx`):

- `role="alertdialog"` with `aria-modal="true"`, labelled by its title and described by the consequence text (for example, "Both sides of the movement are removed. This cannot be undone.").
- Focus starts on **Cancel**, so a stray Enter never deletes.
- Tab and Shift+Tab stay inside the dialog. Escape and clicking the backdrop both cancel.
- After a cancel, focus returns to the button that opened the dialog. After a confirm, the opener's row is usually deleted, so focus goes to `#main-content`.
- It is a custom modal rather than native `<dialog>.showModal()` because jsdom 30 does not implement `showModal`.

Investments already used an inline two-step confirmation (Stage 15). It is kept, and its focus bug is fixed (see §5).

### 5. Focus audit

| Surface | Finding | Fix |
|---|---|---|
| Transaction add/edit form | Opening it left focus on the trigger. Closing it dropped focus on `<body>` | `useEditorFocus` moves focus to the form heading on open and back to the opener on close (or to `#main-content` if the opener is gone). Switching edit targets refocuses |
| Goal editor, contribution editor | Same as the transaction form | Same hook, on the editor heading or the form |
| Holding edit form, price panel | Same as the transaction form | Same hook. The always-present "add holding" form does not steal focus |
| Investments inline delete | "Delete" replaced itself with "Confirm/Keep", which dropped focus on `<body>` | Focus moves to **Keep** on open and back to **Delete** when kept. After a confirmed delete, focus goes to `#main-content` (F2) |
| Confirmed deletes | The deleted row took focus with it | The dialog sends focus to `#main-content` |
| Route changes | Focus stays on the activated nav link, which persists. The skip link is still the first tab stop | Unchanged, audited only |
| Settings account edit | Edit fills the always-present account form. Focus stays on the Edit button | Unchanged (follow-up) |

### 6. Firefox / WebKit projects

`playwright.config.ts` adds `firefox` (Desktop Firefox) and `webkit` (Desktop Safari) projects **only** when `MERIDIAN_E2E_ENGINES` names them. For example:

```bash
npx playwright install firefox webkit
MERIDIAN_E2E_ENGINES=firefox,webkit npm run test:e2e
```

The default gate stays Chromium-only. The switch was checked only with `--list`, which showed 164 extra test instances. **No Firefox or WebKit test has run.** Some specs are known to depend on Chromium. For example, `pwa-offline.spec.ts` uses a CDP session for installability, which would need engine gating when the engines are first run. No test was skipped or gated speculatively.

## Tests

- **New unit files:** `src/test/ui/confirm-dialog.test.tsx` (5 tests) and `src/test/ui/editor-focus.test.tsx` (3 tests, including StrictMode).
- **New unit tests in existing files:** `design-system.test.tsx` (+2, `aria-current`), `goals-ui.test.tsx` (+1, contribution delete through the dialog), `transactions-ui.test.tsx` (+1, form focus in and out).
- **Strengthened existing tests:** `transactions-ui` "deletes only after the user confirms" now drives the dialog. It checks initial focus on Cancel, that Cancel keeps the record and restores focus, that Escape keeps the record, and that the explicit action deletes. The transfer-delete test also checks the consequence text. The goal-delete test drives the dialog. The investments delete test also checks focus moving to Keep and back to Delete. The `window.confirm` spies were replaced because the mechanism they stubbed no longer exists. Every original assertion about what is and is not deleted was kept.
- **E2E:** new `e2e/accessibility.spec.ts` with 34 tests (30 route scans, 2 interaction scans, `aria-current`, focus). `e2e/transactions.spec.ts` now clicks the in-app dialog instead of auto-accepting native dialogs, and the transaction-delete test also checks initial focus.

## Independent verification

A fresh verifier, which did not build this stage, reviewed `git diff 8f509c1..HEAD` against the approved row. It reran every gate, computed the contrast ratios independently, and ran two throwaway probes (both deleted): a Chromium click-then-keyboard check on the chart overlay, which passed, and a StrictMode focus test, which failed and confirmed F1 below.

```text
VERDICT: BLOCKER=0 REQUIRED=1 FOLLOW-UP=6 | FAIL — REQUIRED remains (environment-blocked)
```

- **REQUIRED: real multi-engine coverage not demonstrated.** The Firefox/WebKit projects are opt-in and have never been run. **Open. It needs a human run** (see Outstanding). The cause is the environment, not a code defect.
- **F1:** under React StrictMode (dev only), `useEditorFocus` recorded its own heading as the "opener", so after close, focus went to main instead of the opener. **Repaired:** the opener is now captured once per opening, and a StrictMode regression test was added.
- **F2:** a confirmed Investments holding delete still dropped focus on `<body>`. **Repaired:** after a successful delete, focus falls back to `#main-content`.
- **F3:** the goal editor did not refocus when switching edit targets. **Repaired:** the editor is keyed by goal id.
- **F4:** the report overstated the faint-text contrast claim. The new value is 4.45–4.49:1 on the accent, negative and info soft tints, and faint text is not used on those tints. **Repaired:** the wording now names the surfaces actually checked.
- **F5 (deferred):** gaps in axe coverage. The goal/contribution dialogs and the holding edit form and price panel are not scanned. The seeded `/investments` page may have no holdings. No committed test covers clicking a chart point (the verifier's probe passed). The telemetry rail's Tab stop also exists on desktop, where the rail does not scroll.
- **F6 (deferred):** `package-lock.json` lost about 12 `"libc"` fields because the sandbox npm is a different version. No package versions changed.

The verifier checked every replaced `window.confirm` spy or auto-accept and found that each **now drives the real dialog, with every persistence assertion kept**. No test was weakened.

## Final verification

Fresh and sequential, after the repairs:

- `npm run typecheck`: PASS.
- `npx vitest run`: **90 files / 878 tests, all passed** (baseline 88 / 866, plus 2 files and 12 tests).
- `npm run build`: PASS (the existing `INEFFECTIVE_DYNAMIC_IMPORT` warning only).
- Playwright, Chromium production build with real OPFS, using the local executable-path config described under Baseline: **82 passed**, which is the 48 baseline plus 34 new. Firefox/WebKit were **not run**.
- `git diff --check`: PASS.

## Outstanding / follow-ups

- **Needs a human: run Firefox and WebKit once** on a machine with those browsers. Then fix or explicitly gate any engine-specific failures (the CDP installability check at minimum) and decide whether to add them to the default gate. OPFS/`opfs-sahpool` behaviour on those engines is still verified only on paper (`docs/PERSISTENCE_SPIKE_REPORT.md`).
- No real-device or screen-reader pass was done. axe finds roughly a third of WCAG issues, and manual NVDA/VoiceOver checks are still needed.
- Settings account edit does not move focus into the form (see §5).
- Moving focus on route change (to the `<h1>` or `<main>`) was audited but not changed. The current behaviour is conventional; changing it is a product decision.
- The load-sensitive jsdom 5000 ms timeouts in default `npm test` are pre-existing (Stages 13–15). This stage adds three jsdom files' worth of tests.
- Still deferred from earlier stages: import streaming, `npm audit`, and the `INEFFECTIVE_DYNAMIC_IMPORT` build warning.

## Non-goals honoured

There was no redesign: the only visual change is contrast token values, and the chart looks the same. No new features, no financial, Store, schema or backup change, no primary-nav change, and no dependency change apart from `@axe-core/playwright` (dev only).

## Files

- **Production:** `src/components/ui/{ConfirmDialog.tsx,ConfirmDialog.css,useEditorFocus.ts,index.ts,Button.css,States.css}`, `src/components/charts/{FinancialLineChart.tsx,charts.css}`, `src/design-system/tokens.css`, `src/app/shell/{AppShell.tsx,AppShell.css,TelemetryRail.tsx}`, `src/app/transactions/TransactionsPage.tsx`, `src/app/goals/GoalsPage.tsx`, `src/app/investments/InvestmentsPage.tsx`, `src/app/overview/OverviewPage.css`, `src/app/net-worth/NetWorthPage.css`.
- **Config and dependencies:** `playwright.config.ts`, `package.json`, `package-lock.json`.
- **Tests:** the new and changed files listed above. `editor-focus.test.tsx` gained a StrictMode test (F1).
- **Docs:** this report, `CURRENT_STATE.md`, `docs/NEXT_STAGES_PLAN.md`, `README.md`.

## Next boundary

Stage 16 was the last row of the approved sequence in `docs/NEXT_STAGES_PLAN.md`. Everything after it (projections and scenarios, Monte Carlo, the AI assistant and `AIProvider` seam, bank sync, cloud sync, encryption, multi-currency, a performance stage) is listed as **not approved**. The next step needs a human to choose and approve a new stage, and to run the Firefox/WebKit check. No Stage 17 work has begun.
