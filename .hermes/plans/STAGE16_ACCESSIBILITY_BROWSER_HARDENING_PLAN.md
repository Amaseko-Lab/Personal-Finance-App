# Stage 16 — Accessibility and Browser Hardening (locked plan)

> Roadmap row (`docs/NEXT_STAGES_PLAN.md`, approved sequence, order 16): *WCAG
> automation and real multi-engine coverage* — axe automation in E2E,
> Firefox/WebKit projects, `aria-current` correctness, a focus audit,
> delete-confirmation UX. Non-goals: redesign, new features. Main risks: flaky
> automation; scope creep into redesign.

## 1. Verified starting baseline

- Branch `main`, clean tree, `HEAD == origin/main` (0 ahead / 0 behind after `git fetch`).
- **Stage 16 starting SHA: `8f509c1eda9edabfcfd8fce56a3eaf8b1e489aab`** (`chore: update graphify query stamp`),
  directly on top of the Stage 15 implementation commit `45725c559c553bff24cb541c20bd425aa5b020e4`
  (`feat: deliver Stage 15 investment holdings`).
- Baseline gates (sequential, before any change):

| Gate | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npm test` | **88 files / 866 tests, 866 passed** (the documented load-sensitive 5000 ms jsdom timeouts did not occur in this run) |
| `npm run build` | PASS (known cosmetic `INEFFECTIVE_DYNAMIC_IMPORT` warning) |
| `npm run test:e2e` | **48 passed** (Chromium only, production build, real OPFS) |
| `git diff --check` | PASS; `git status --short` empty |

No baseline regression. Stage 16 may proceed.

## 2. Investigation evidence (Phase 16.1)

All probes ran against the production build (`vite preview`) with scratch scripts outside the
repository (no tracked file changed during investigation). Browsers installed for Playwright 1.62.1:
Chromium 151.0.7922.34, **Firefox 153.0**, **WebKit 26.5** (Windows port). axe-core 4.13.0 was
injected from a scratch directory for inventory only.

### 2.1 Browser-test architecture (current)

- `playwright.config.ts`: one `chromium` project, `fullyParallel: false`, default workers,
  `webServer` = `vite preview --port 4173 --strictPort` over `dist/` (the `test:e2e` script builds first).
- Each test gets a fresh browser context → a fresh, isolated OPFS database; seed corpora are opt-in URL
  switches (`?seed=1|history|reports|large`, `?forceBootFailure=1`) handled by `state-reporter.ts`;
  `#root[data-state]` publishes the boot snapshot read by `e2e/helpers.ts`.
- Chromium-only machinery: `e2e/helpers.ts#browserOffline` (CDP `Network.emulateNetworkConditions`),
  `pwa-offline.spec.ts` (CDP `Page.getAppManifest` / `Page.getInstallabilityErrors`, service-worker
  offline relaunch, Cache Storage surgery).

### 2.2 What each engine can genuinely execute (probe evidence)

| Capability | Chromium 151 | Firefox 153 | WebKit 26.5 (Playwright, Windows) |
|---|---|---|---|
| `navigator.storage.getDirectory` (OPFS) | yes | yes | **no — `navigator.storage` is `undefined`** |
| SQLite-WASM worker + `opfs-sahpool` Store boot | yes | yes | **no** (worker `open` → `Error: Missing required OPFS APIs.`) |
| Seed → reload → same facts from OPFS | yes | yes | n/a |
| Service worker registers/activates/controls | yes | yes | yes |
| CDP session (offline emulation, installability) | yes | **no** | **no** |
| `HTMLDialogElement.showModal` / `inert` | yes | yes | yes |
| `Tab` reaches links | yes | yes | **no** (Safari default: Tab = form controls/buttons only; `Alt+Tab` does not change it in this port) |
| `navigator.storage.persist()` resolves headlessly | yes | **no** (permission doorhanger never answered) | n/a |

The unchanged repository suite run once in each engine (scratch config, investigation only):
**Firefox 44 passed / 4 failed** (3 × `pwa-offline` — CDP/Chromium PWA; 1 × durable-storage request
outcome — Firefox permission prompt); **WebKit 4 passed / 44 failed** (every failure is the Store
refusing to open without OPFS, plus 2 shell assertions: no `<h1>` in the Store-failure state, and
`Tab` not reaching links).

### 2.3 Axe inventory (WCAG 2.0/2.1/2.2 A+AA tags, 12 populated states)

Identical results in Chromium and Firefox (light, 1280 px):

| Rule | Impact | Nodes | Cause |
|---|---|---|---|
| `color-contrast` | serious | 203 | `--c-text-faint` `#87817a` = 3.26–3.85:1 on every light surface (table headers, helper text, page-header context, telemetry labels, dates, archived tags, drill account names); `badge--attention` `#8a611c` on `#f0e6d2` = 4.45:1 |
| `aria-required-children` | critical | 2 | `FinancialLineChart`: `role="listbox"` owns an `<svg role="img">` (Overview, Net worth) |

Additional configurations:

- **Dark theme** (Chromium): `--c-text-faint` `#7a766e` = 3.36–3.98:1; **every primary button** is
  white on the dark accent `#6fa793` = 2.75:1 (hover/active 2.27 / 2.11:1).
- **390 px** (Chromium): `scrollable-region-focusable` ×12 — the telemetry rail scrolls horizontally but
  has no focusable content.
- Needs-review (`incomplete`, not failures): `aria-prohibited-attr` — `aria-label` on role-less `<div>`s
  (Overview / Net worth / Goals month controls, Budget drill panel) is ignored by AT.
- `best-practice` (outside the WCAG target, recorded only): `region` — the telemetry rail is outside any
  landmark.

### 2.4 `aria-current` audit (runtime evidence)

`AppShell` passes `aria-current="page"` to every `NavLink`, and `CURRENT_STATE.md` records this as an
"unconditional `aria-current` on every `NavLink`" defect. **Runtime evidence contradicts that note**:
React Router 8.3.1 `NavLink` treats the prop as the value to apply *when active*
(`node_modules/react-router/dist/development/lib/dom/lib.js:395`,
`ariaCurrent = isActive ? ariaCurrentProp : undefined`). Probed in Chromium:

| URL | Links carrying `aria-current` |
|---|---|
| `/` | Overview (sidebar) + Overview (tab bar) — exactly one exposed at a time (the other layout is `display:none`) |
| `/transactions?seed=1`, `/transactions?accountId=…&status=cleared` | Transactions only |
| `/reports?month=2026-08` | Reports (secondary) only |
| `/investments`, `/settings`, `/plan` | that item only |
| `/net-worth` | none (it has no navigation entry; no item is visually active either) |

Visual state (`meridian-nav__link--active`) and `aria-current` agree in every case. **Finding:** no
functional defect; the misleading explicit prop and the stale note remain, and there is **no
regression coverage** for the contract.

### 2.5 Focus / keyboard audit (runtime evidence, Chromium 1280 px unless noted)

| Journey | Observed | UX_RULES |
|---|---|---|
| Sidebar link click / Enter | focus stays on the nav link | ✗ route change must move focus to main |
| Transactions: open Add form | focus stays on header button (form is next in DOM) | acceptable |
| Transactions: open **Edit** (row) | form renders *above* filters and table; focus stays on row → focus order not meaningful | ✗ (2.4.3) |
| Transactions: failed submit | focus stays on submit; field has `aria-invalid` + `aria-describedby` | ✗ focus first invalid field |
| Transactions: Cancel | focus → `<body>` | ✗ focus lost |
| Goals: failed submit (`abc` target) | focus on submit; **no field has `aria-invalid`**; one unassociated form alert | ✗ |
| Goals: edit goal | form renders above the list, far from the card trigger | ✗ (2.4.3) |
| Budget drill Close / Reports drill Close | focus → `<body>` | ✗ focus lost |
| Import CSV | `position: fixed; z-index: 30` overlay panel that is **not** a dialog: no containment, no Escape, background interactive; Tab reaches controls hidden under it; each step change unmounts the focused button | ✗ modal-like surface without modal semantics |
| Investments holding delete | inline two-step; the focused button unmounts on each step → focus lost | ✗ |
| Settings failed action | page-level `ErrorNote` at the top, focus not moved | ✗ |
| **390 px** Tab through `/transactions`, `/` | Edit/Delete and "View ordinary net" end up **fully hidden under the fixed bottom tab bar** | ✗ 2.4.11 Focus Not Obscured |
| Store-failure state | no `<h1>`; only an alert | structure gap (surfaced by WebKit) |

### 2.6 Destructive-action inventory

| Action | Where | Current confirmation | Verdict |
|---|---|---|---|
| Delete transaction / transfer (both legs) | `TransactionsPage.tsx:215` | `window.confirm` — generic text (does not name the row), **OK is the default-focused button**, button label "OK" | ✗ violates the confirmation contract |
| Delete goal (+ its contributions) | `GoalsPage.tsx:498` | `window.confirm`, OK default-focused | ✗ |
| Delete goal contribution | `GoalsPage.tsx:509` | `window.confirm`, generic | ✗ |
| Delete holding (+ its prices) | `InvestmentsPage.tsx:265` | inline two-step, focus lost at each step, no Escape | ✗ focus defects |
| Delete manual price | `InvestmentsPage.tsx:181` | **none — immediate delete** | ✗ violates "destructive actions confirm up-front" |
| Undo CSV import | `ImportCsvPanel.tsx:88` | none — deletes every batch-owned transaction, including later user edits, irreversibly | ✗ destructive bulk delete without confirmation |
| Backup restore (REPLACE) | `DataManagementPanel.tsx` | validate → summary → typed `REPLACE` → atomic restore | ✓ stronger than a dialog — **kept unchanged** |
| Archive account | Settings | none; reversible (Restore) | not destructive — no change |
| Archive category | Settings | none; data retained, no un-archive UI | not a deletion — no change (un-archive = follow-up product gap) |
| Rules | Settings | disable/enable/reorder only; no deletion exists | n/a |
| Apply inspected rules | Settings | preview table before apply | ✓ unchanged |
| Clear budget assignment | Budget row | none | inline edit of one visible, immediately re-enterable planning value (like overwriting the field) — **not a confirmation target**; documented |
| Remove split line / Cancel import wizard | forms | none | unsaved form state only — not destructive |

### 2.7 Browser-specific application defect

`WorkerSqliteConnection` (`src/persistence/browser/worker-client.ts:119-123`) reads
`r.value.backend` from the worker's `open` reply without checking `r.ok`. When OPFS is missing the
worker returns a classified error envelope (`ok:false`), so the client throws a raw
`TypeError: undefined is not an object (evaluating 'e.value.backend')`. The documented contract —
"if OPFS is unavailable … the app must refuse non-durable storage" with a clear
`DatabaseOpenError` (`src/store/factory.ts:44`) — is unreachable, and the worker classifies
`Missing required OPFS APIs.` as `WORKER_PERSISTENCE_FAILED` instead of an unsupported environment.
In WebKit the user sees a minified JavaScript error instead of an honest refusal. This is the
browser-hardening defect behind the whole WebKit column.

### 2.8 Charts and visualizations

Every chart already has an exact table equivalent; bars are `aria-hidden`; negatives carry `−` and a
pattern; the trend control has exact accessible names; the net-worth listbox is keyboard-operable.
Only defect: the listbox/`img` ownership (§2.3). No financial derivation is touched.

## 3. Findings classification

**A — Stage 16 defects to repair** (each gets regression coverage):

- A1 Contrast: `--c-text-faint` (light + dark), `--c-attention` (light), text-on-accent (dark) below AA.
- A2 Chart listbox owns an `img` (critical).
- A3 Telemetry rail: scrollable without keyboard access; outside any landmark; role-less `aria-label`s.
- A4 Route change leaves focus on the nav link.
- A5 Failed submit does not focus the first invalid field / error summary (Transactions, Goals goal +
  contribution, first-account setup, Investments holding + price, Budget row, Settings).
- A6 Goals form errors are not associated with fields (`aria-invalid`/`aria-describedby`).
- A7 Inline editors/panels: edit forms open far from their trigger; Cancel/Close/Save lose focus
  (Transactions, Goals, Investments edit/prices, Settings edit, Budget drill, Reports drill).
- A8 Import CSV is a modal-like overlay without modal semantics; step changes lose focus.
- A9 Destructive actions violate the confirmation contract (§2.6 ✗ rows).
- A10 Focus obscured by the fixed mobile tab bar / sticky mobile header (2.4.11).
- A11 Unsupported-storage boot surfaces a raw `TypeError`; Store-failure state has no page heading.
- A12 `aria-current` contract has no regression coverage; misleading explicit prop; stale note.

**B — desirable, outside Stage 16** (recorded as follow-ups, not built): per-route `document.title`;
Undo toasts for deletions; un-archive for categories; Budget/Goals honouring `?month=` from Overview
links; friendlier second-tab (`NoModificationAllowedError`) message; persistent-storage permission UX
in Firefox; page-level redesign of Settings error placement (repair here is focus only); WebKit OPFS
coverage on a platform whose Playwright WebKit exposes OPFS (macOS/Linux CI).

**Pre-existing, out of scope, reported:** the transaction form's free-text Category field (shown when
no category entities exist) persists the transaction and then fails the categorization-provenance
foreign key, showing a raw `SQLITE_CONSTRAINT_FOREIGNKEY` error for a write that did save (Stage 7
categorization semantics — not touched).

No finding requires a new product decision: every repair restores an existing UX_RULES / DESIGN_SYSTEM
commitment ("contrast pairs meet WCAG 2.2 AA", "destructive actions confirm up-front", focus rules,
"modals/sheets provide a clear close/escape").

## 4. Locked contracts

### 4.1 WCAG target, axe strategy and violation policy

- **Target:** WCAG 2.2 AA (UX_RULES §1 floor). axe tags: `wcag2a wcag2aa wcag21a wcag21aa wcag22aa`
  (70 rules in axe-core 4.13, including `color-contrast`, `target-size`, `scrollable-region-focusable`,
  `aria-required-children`, `duplicate-id-aria`, `label`, `link-name`, `button-name`).
- **Integration:** devDependency **`axe-core`** only (no transitive dependencies), injected into the
  page with `page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') })` and run with
  `axe.run(document, { runOnly: { type: 'tag', values: TAGS } })` from a ~40-line helper
  `e2e/a11y.ts`. Justification: axe must run inside real engines against the production build;
  `@axe-core/playwright` would add a second package for the same call; jsdom cannot evaluate contrast.
- **Policy:** any violation in the tag set fails the test, with rule id, impact, targets and messages in
  the failure. **No disabled rules, no `exclude` selectors, no impact filtering.** `incomplete` results
  are reported in the test attachment, not failed on, and the known ones (`aria-prohibited-attr`) are
  repaired anyway. Best-practice rules are not in the target (the one finding, `region`, is repaired by A3).
- **Stability:** scan only after `#root[data-state]` is ready **and** an exact domain value for that
  state is visible (e.g. `net-worth = $36,405.00`); `reducedMotion: 'reduce'`; mouse parked at (0,0);
  no scan during an in-flight write.
- **Coverage:** Overview, Net worth (point selected), Transactions (+ open form with validation errors +
  delete confirmation dialog), Budget (seed month + drill), Goals (+ goal form error state), Reports
  (drill open), Investments (holding + price panel), Settings (+ integrity result), Import CSV dialog —
  each in **light and dark** at 1280 px, and a **390 px** pass. Engines: **Chromium full**; **Firefox**
  a representative subset (Overview, Transactions + dialog, Reports, Investments); **WebKit** the states
  it can reach (Store-refusal on `/` and `/transactions`, `/plan`, the design-system dialog demo).

### 4.2 `aria-current` contract

Exactly the one navigation destination whose route matches the current **pathname** carries
`aria-current="page"` in the exposed navigation (sidebar ≥1024 px, tab bar <1024 px; the hidden copy is
`display:none` and absent from the a11y tree); inactive items carry **no** `aria-current`; query
strings never change the match; `/` matches only exactly; routes without a navigation entry
(`/net-worth`) expose no current item; visual active state always equals `aria-current`. Implementation:
rely on `NavLink`'s built-in behaviour (drop the redundant/misleading explicit prop). Regression: jsdom
unit tests over `MemoryRouter` (every route incl. query strings, desktop + mobile lists, secondary) and
production E2E in all three engines.

### 4.3 Focus-management contract

1. **Route change** (pathname change after first render): focus moves to `main#main-content`
   (`tabIndex=-1`, already present). Query-string-only changes (filters, `?month=`) never move focus.
   Initial page load never steals focus.
2. **Opening an inline data-entry editor** from a trigger moves focus to its first field (or, for a
   read panel such as a drill-down or price history, to the named panel itself, `tabIndex=-1`).
3. **Closing** it (Cancel, Close, successful Save) returns focus to the trigger if still in the document;
   otherwise to a stated fallback (status message → section/page heading → `main`).
4. **Failed submit**: focus moves to the first `aria-invalid="true"` field of that form; if the failure is
   not field-specific, to the form/page error summary (`tabIndex=-1`). Errors keep `role="alert"`, and
   field errors are wired with `aria-invalid` + `aria-describedby` (shared `Field` primitives).
5. **Focus is never obscured** by fixed/sticky chrome: `scroll-padding-top/bottom` on the root scroller
   below 1024 px equal to the mobile header / tab-bar heights (+ safe area).
6. Focus rings are never removed (global `:focus-visible` unchanged).

Shared implementation: `src/components/ui/focus.ts` (`focusFirstInvalid`, `focusFirstField`,
`useReturnFocus` — capture the opener, restore with fallback). No framework.

### 4.4 Dialog contract (new primitive `Dialog`, native `<dialog>`)

- Built on `HTMLDialogElement.showModal()` (supported in all three engines, verified): top layer,
  inert background (no pointer/keyboard/AT interaction behind it), Tab contained, platform Escape.
  Deviation from the Stage 0 note "Modal → Radix dialog" is deliberate: zero dependency, native
  modality (instruction: no UI framework for dialogs). Fallback when `showModal` is absent (jsdom only):
  the `open` attribute, with the same Escape/focus logic.
- Named by its heading (`aria-labelledby`), optional `aria-describedby`; `role` `dialog` or
  `alertdialog`.
- On open: remember the opener; focus the caller's initial target (else first focusable).
- Escape / platform cancel → `onDismiss` (ignored while `busy`). Close → focus the caller's final target if
  it returns one, else the opener if still connected, else `main`.
- Used by: `ConfirmDialog` (below) and the **Import CSV** panel (A8), whose visuals stay the same
  (existing panel classes on the `<dialog>`; a subtle token-based backdrop).

### 4.5 Destructive-confirmation contract (`ConfirmDialog`, ordinary deletions)

- `role="alertdialog"`, title names the action ("Delete transaction?"), description names **the object**
  (payee/name, date, exact amount, account) and **the consequence** (e.g. both transfer legs; goal
  contribution history; holding prices; N imported transactions incl. later edits) and "This cannot be
  undone."
- Buttons: **Cancel** (initial focus — Enter/Space on open cancels, never deletes) and an explicit
  destructive button naming the action ("Delete transaction", "Delete goal", "Delete price",
  "Undo import"); destructive variant plus text (never colour alone).
- Escape and Cancel close without writing; focus returns to the Delete trigger.
- Confirm performs the existing command **exactly once** (busy guard, `aria-disabled` while busy so focus
  is not dropped), then closes; a polite status names what was deleted and **receives focus** (the
  trigger no longer exists). A failure keeps the dialog open with an alert inside and writes nothing new.
- Applies to: transaction/transfer, goal, contribution, holding, manual price, Undo import.
  **Backup restore keeps its typed `REPLACE` gate unchanged.** The existing domain commands are called
  unchanged — confirmation UI never changes which facts are deleted.

### 4.6 Keyboard-journey contract (encoded in Playwright)

1. Skip link → main; nav by keyboard (Enter on a nav item) → focus in `main`, correct `aria-current`.
2. Transactions: Add (keyboard) → focus in form → submit empty → focus on first invalid field → correct →
   submit → persisted row → focus back on "Add transaction"; reload proves persistence.
3. Edit via row (keyboard) → focus in form → Escape-free Cancel → focus back on the row trigger.
4. Delete via keyboard: Delete → dialog, focus on Cancel; Escape → nothing deleted, focus on Delete;
   Delete → Tab → Enter → exactly one deletion, status focused; reload proves exactly one row gone.
5. Goals: New goal → invalid target → focus + `aria-invalid` on Target → fix → save → delete via dialog.
6. Investments: price delete and holding delete through the dialog (Cancel preserves).
7. Import CSV dialog: open → focus in dialog → Escape closes → focus back on "Import CSV".
8. 390 px: Tab through `/transactions` and `/` never leaves the focused control under the tab bar.

WebKit runs journeys that need no OPFS (shell, navigation, dialog primitive on `/design-system`, boot
refusal); links are activated with `focus()`+`Enter` there because WebKit `Tab` skips links by default
(engine setting, documented; not an app defect).

### 4.7 Responsive/browser targets

Viewports 1280×900 and 390×844 (repository target); no horizontal overflow asserted on Overview,
Transactions, Reports, Investments, Settings and the boot-refusal state in the engines that can reach
them; dialogs fit at 390 px.

### 4.8 Unsupported-storage honesty (A11)

- `worker-client.ts`: an `ok:false` `open` reply no longer crashes: `WORKER_UNSUPPORTED_ENVIRONMENT`
  resolves the backend as `'unavailable'` (so the factory's documented refusal runs); any other code
  rejects with the typed persistence error from `errorFromEnvelope`.
- `db.worker.js`: `Missing required OPFS APIs` is classified as an unsupported environment.
- `factory.ts`: the refusal message becomes user-facing cause + fix (no API names); the StoreGate failure
  state gains a page `<h1>` ("Your local database could not be opened"). No change to the success path,
  schema, migration, backup or data.

## 5. Browser matrix (Playwright projects)

| Project | Device | Selection | Rationale |
|---|---|---|---|
| `chromium` | Desktop Chrome | **everything** (existing 48 + Stage 16) | reference engine; keeps every PWA/offline/CDP journey |
| `firefox` | Desktop Firefox | `@cross-browser` or `@all-engines` tags | representative real-OPFS set |
| `webkit` | Desktop Safari | `@all-engines` tag only | no OPFS in this Playwright WebKit build; strongest honest set |

**Firefox representative set (tag `@cross-browser`, real OPFS):** OPFS reload (spike harness), shell
load/deep links/mobile tab bar/skip link, transactions create→edit→reload, delete (dialog) + reload,
transfer pair edit/delete, first-run account, budget assignment reload + drill + keyboard Enter + 390 px,
goals create/contribute/reload, reports exact mix + reload, Reports compact, investments full journey
(incl. backup/restore) + 390 px, overview exact values + keyboard chart + compact, net-worth keyboard point,
data-management export→restore, import by keyboard, Stage 7 accounts/rules, plus the new Stage 16
accessibility/keyboard/confirmation/matrix specs.

**Intentionally Chromium-only (no tag), with reason:** `pwa-offline.spec.ts` ×3 (CDP network emulation,
CDP installability, Chromium service-worker offline relaunch semantics); `data-management` durable-storage
outcome (depends on the engine's `persist()` permission policy; Firefox prompts); `overview` large-corpus
smoke (a Chromium measurement, not a behaviour); the two `?forceBootFailure=1` specs and remaining
duplicates of already-covered behaviour (covered in Firefox by the tagged set).

**WebKit set (`@all-engines`):** boot honesty per engine (WebKit: honest refusal with `<h1>`, retry, no
financial figure; Chromium/Firefox: ready + reload persistence), navigation `aria-current` + route
focus, skip link, compact viewport without overflow, `Dialog`/`ConfirmDialog` real modality on the
design-system preview, axe on reachable states.

Commands: `npm run test:e2e` (build + all projects) stays the gate; new `npm run test:e2e:a11y`
(build + `--grep @a11y` across projects) for focused runs.

## 6. Expected files

**Production** (all small, presentation/boundary only):
`src/design-system/tokens.css` (faint/attention values, `--c-on-accent`),
`src/components/ui/{Button.css,States.css}`, `src/app/overview/OverviewPage.css`,
`src/app/net-worth/NetWorthPage.css`, `src/app/shell/{AppShell.tsx,AppShell.css,TelemetryRail.tsx,TelemetryRail.css}`,
`src/components/charts/FinancialLineChart.tsx`,
new `src/components/ui/{Dialog.tsx,Dialog.css,ConfirmDialog.tsx,focus.ts}` + `index.ts` exports,
`src/app/transactions/{TransactionsPage.tsx,TransactionForm.tsx,ImportCsvPanel.tsx,ImportCsvPanel.css,AccountSetup.tsx}`,
`src/app/goals/GoalsPage.tsx`, `src/app/investments/InvestmentsPage.tsx`,
`src/app/budget/BudgetPage.tsx`, `src/app/reports/ReportsPage.tsx`,
`src/app/overview/OverviewPage.tsx`, `src/app/net-worth/NetWorthPage.tsx` (group roles),
`src/app/sections/{SettingsPage.tsx,DesignSystemPage.tsx}`, `src/app/App.tsx` (StoreGate heading),
`src/persistence/browser/{worker-client.ts,db.worker.js}`, `src/store/factory.ts` (message only).

**Tests/config:** `playwright.config.ts` (3 projects), `package.json` (`axe-core` devDependency,
`test:e2e:a11y`), `package-lock.json`, new `e2e/a11y.ts`, new `e2e/{accessibility,keyboard,browser-matrix}.spec.ts`,
tags on existing specs, adapted dialog steps in `e2e/{transactions,import}.spec.ts`; Vitest: new
`src/test/ui/{dialog,focus,shell-nav}.test.tsx`, `src/test/persistence/worker-client.test.ts`, adapted
`src/test/app/{transactions-ui,goals-ui,investments-ui,csv-import-ui}.test.tsx` and
`src/test/components/charts.test.tsx` (same intent, repaired semantics).

**Dependencies:** `axe-core` (^4.13.0, devDependency) only. Browser binaries (Firefox, WebKit) are
Playwright-managed, not npm dependencies. No production dependency change.

## 7. Explicit non-goals

No new financial feature; no schema, migration, backup-format, Store API, domain, valuation, Reports,
Budget or Goals equation change; no redesign or layout change beyond the listed token values, one
backdrop and scroll padding; no Radix/UI framework; no Undo toasts; no per-route titles; no un-archive;
no multi-tab work; no projections/Monte Carlo/market data/AI/sync/desktop/encryption/multi-currency.

## 8. Implementation slices

1. Playwright projects + tags + `e2e/a11y.ts` + `axe-core`.
2. Contrast tokens, chart listbox, telemetry rail, role-less `aria-label`s → axe clean (light/dark/390).
3. `aria-current` regression + route-change focus + scroll padding.
4. `focus.ts` + `Dialog` + `ConfirmDialog` (+ design-system preview, unit tests).
5. Destructive flows → `ConfirmDialog` (transactions, goals, contributions, holdings, prices, import undo).
6. Import CSV → modal `Dialog`; step focus.
7. Form/editor focus repairs (A5–A7) across Transactions, Goals, Investments, Budget, Reports, Settings, setup.
8. Unsupported-storage honesty (A11).
9. New E2E specs (accessibility, keyboard, browser matrix) and existing-spec adaptation.
10. Integrated audit, gates, independent verification, closeout.

## 9. Verification strategy

- Unit (jsdom): Dialog/ConfirmDialog behaviour (open/Escape/cancel/confirm-once/busy/focus return),
  focus helpers, nav `aria-current` matrix, route focus, worker-client envelope mapping, adapted page
  tests with **persisted-fact assertions retained** (deleting one transaction/goal/contribution/price/
  holding removes exactly those records; transfers remove both legs; cancel writes nothing).
- Production E2E in the three projects per §5; financial journeys keep exact-value assertions.
- Gates: `npm run typecheck`, `npm test` (normal run first; reduced-worker run only as supplementary
  evidence for the known load-sensitive timeouts), `npm run build`, `npm run test:e2e`,
  `npm run test:e2e:a11y`, `git diff --check`.
- Builder audit of the whole diff from `8f509c1`, then a fresh independent read-only verifier per
  `docs/VERIFICATION_PROTOCOL.md`.

## 10. Risks and flake controls

- **Flaky automation:** no sleeps; every wait is on a DOM/state condition; axe runs only after exact
  values render; animations reduced; no timeout inflation; no `force: true`.
- **Firefox OPFS parallelism:** per-context isolation proven in investigation (44/48 with 2 workers).
- **WebKit limits:** asserted explicitly per engine (a WebKit build that gains OPFS fails the boot-honesty
  test, forcing the matrix to be revisited) — never mocked.
- **Scope creep into redesign:** token values change only where a measured pair fails AA; layout/visual
  structure unchanged except the modal backdrop.
- **Test adaptation:** only tests that encoded `window.confirm`, the inline two-step, the non-modal import
  panel or the invalid chart structure change, each keeping its original assertions of persisted facts.

## 11. Verification and repair record (appended during execution)

_(filled in during implementation and verification)_
