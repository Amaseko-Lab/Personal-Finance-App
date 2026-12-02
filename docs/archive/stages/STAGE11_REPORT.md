# Stage 11 Report — Local Data Ownership: Backup Export, Validated Restore, and Storage Durability UX

## Status

Complete. Stage 11 is implemented, independently verified with **0 BLOCKER / 0 REQUIRED / 0 FOLLOW-UP open**, and all four gates are green on the integrated tree. Recommendations for Stage 12 are recorded but **not begun**.

## Baseline

| Check | Result |
|---|---|
| Branch | `main` (tracking `origin/main`) |
| Commit | `45e7ec78426bf15fb3d1e6f87f74eb51bc1ce85d` — `stage 11 files` |
| Relationship to the authorized baseline | `45e7ec7` = `411e6cf923a66d468c722308f096e2c3da1001d1` (`feat: deliver Stage 10 overview and financial read models`) **plus two committed planning artifacts** under `docs/archive/plans/`. The only diff (`git diff 411e6cf..HEAD`) adds those two documents; no production file differs. Recorded as an immaterial baseline advance, not a stop condition. |
| Starting gates | typecheck PASS; unit **68 files / 617 tests**; build PASS; E2E **35 passed in 9 spec files**; `git diff --check` clean |

## Delivered scope

### Slice A — backup export

- One `store.backup.export({ created })` call produces the authoritative **format 2** payload; the downloaded file is `JSON.stringify` of exactly that object. There is **no second serializer and no re-computation**.
- The filename is `meridian-backup-YYYY-MM-DD.json`, derived from the same `created` timestamp embedded in the payload, so name and contents agree.
- Download uses one local `Blob` + object URL + synthetic anchor click (`src/app/settings/download.ts`) — injectable, entirely local, no network, no new dependency.

### Slice B — data-management surface

- A `Your data` section inside the existing `/settings` route (`DataManagementPanel`), reusing the design system primitives (`Button`, `Badge`, `ErrorNote`, `Skeleton`, `Table`, `TextField`) and the existing one-DOM compact strategy. **No new primary-navigation destination**; primary nav remains five items.

### Slice C — validated restore

Locked journey, all of it generic over a selected file:

file selection → read → `JSON.parse` → **`store.backup.validate`** → summary → warning that the **entire dataset** is replaced → recommended **Export current data first** → typed confirmation → atomic REPLACE restore → **application-wide invalidation** → success/failure state.

The locked destructive policy (from the approved reconciliation decision) is implemented exactly:

- restore may replace a non-empty dataset;
- the warning states the **entire** dataset is replaced, not only overlapping records, and names any collection the payload does not carry as becoming **empty**;
- **Export current data first** is offered inside the confirmation step and is **never required**;
- explicit typed confirmation (`REPLACE`, exact after trimming) is required;
- validation completes before the destructive path is reachable;
- a malformed or unsupported backup never modifies the live dataset;
- **no merge restore**;
- legacy format 1 is accepted, labelled honestly, and never silently reinterpreted.

## Restore safety (validate-before-write, atomic REPLACE)

Four independent layers, all traced by the auditor:

1. `canRestore` gates the destructive button in the hook, not in JSX.
2. `confirmRestore()` re-checks the gate and returns without calling the Store otherwise.
3. `selectFile` → `readValidatedBackup` → `store.backup.validate` runs before any write can be offered.
4. `store.backup.restore` re-validates at the top of its own path and performs the clear-and-repopulate inside **one** SQLite transaction, so a mid-write failure rolls back.

Proven by `src/test/store/restore-recovery.test.ts`: seven malformed payload shapes plus invalid JSON each throw the validator's specific message and leave the store's export **byte-identical**; a genuine write-time failure (a dangling categorization provenance that passes validation but violates the real foreign key) is rejected by the transaction and also leaves the store byte-identical.

## Post-restore invalidation contract (acceptance requirement)

The app deliberately has **no app-wide financial cache**, and a restore replaces the contents of the live database behind every mounted surface. The narrowest reliable mechanism was chosen rather than a new global state architecture:

- `src/app/store/data-revision.tsx` — `DataRevisionProvider` owns one integer counter; `useDataRevision()` returns it (falling back to `0` with no provider, so isolated component tests are unaffected) and `useDataInvalidation()` returns the bump.
- `useDataManagement.confirmRestore()` calls `invalidate()` **after** a successful restore.
- The counter is in the load-effect dependency list of every mounted fact-reading surface: `OverviewProvider` (which feeds both the Overview page and the shell telemetry rail), `useTransactions`, `useBudget`, `useGoals`, `useNetWorth`, and the `SettingsPage` list reload.
- Ordinary writes are untouched: they still refresh only through their own single reload-after-write path.

Proven three ways: `src/test/app/data-invalidation.test.tsx` drives the **real panel** (upload → validate → typed confirm → restore) and shows the same mounted tree's Overview model and transactions surface re-reading the replaced Store with no navigation or remount; the production E2E proves the in-session telemetry rail, the settings lists and the Overview page; and the store tests prove the replaced dataset itself.

## Storage durability and integrity

- `store.status()` is read **once, by this screen only** (no second heavy Store query; the shell deliberately does not read it). Backend, durability, persistent-grant state, quota, usage and the best-effort private-mode signal are surfaced.
- `unknown` and `null` are presented **neutrally** as unknown/not-reported, with the plain statement that the app is only repeating what the browser did not tell it and that a missing StorageManager API is not a failure. No "your data is safe" claim beyond the classifier's own value.
- `Request durable storage` calls `store.requestPersistentStorage()` **only on user action** (a test asserts it is never called on mount) and reports the real outcome: granted / denied / API unavailable / failed.
- `Run integrity check` calls `store.integrity()`, reports clean or the report text, and on problems guides the user to the backup/restore workflow **without claiming restore is guaranteed to repair every storage problem**.

## Accessibility and responsive behavior

Real labels; the destructive path is never signalled by colour alone (explicit wording, a typed confirmation and a two-part warning); `role="alert"` on errors and `role="status"` on results; busy states (`aria-busy`) for reading/restoring/checking/loading; the failure summary takes **focus** when it appears (§7.9) via a programmatic-only `tabIndex={-1}` wrapper that cannot steal focus in normal use; the export→restore→confirm journey is keyboard-completable in production; the single-DOM compact layout reflows the durability table and the summary list, proven free of horizontal overflow at 390px in the browser.

## Independent audit findings and repairs

A fresh auditor (not a builder of this stage) read the whole diff, traced every surface, and ran all gates itself.

```text
Audit 1: VERDICT: BLOCKER=0 REQUIRED=0 FOLLOW-UP=2 | PASS
```

The two FOLLOW-UP items were repaired rather than deferred (a change after verification invalidates it, so the full gate chain was re-run and a **fresh re-verification** performed):

- **F1 — focus was not moved to the error summary on failure** — a §7.9 clause that the stage's own checklist under-specified. Repaired with the `ErrorFocus` wrapper around the export-failure, restore-failure/invalid and status-error surfaces, plus two component tests proving focus lands on the summary (guarded by `waitFor`, and meaningful because the alert's parent *is* the wrapper).
- **F2 — indentation damage in `useTransactions.ts`** introduced while adding the revision dependency (whitespace only; no behaviour change). Repaired by rewriting the file; the introduced change set is exactly the intended `[store, revision]` load dependency.

```text
Audit 2 (fresh re-verification, whole diff reassessed): VERDICT: BLOCKER=0 REQUIRED=0 FOLLOW-UP=0 | PASS
```

## Tests added

| File | Tests | What it proves |
|---|---|---|
| `src/test/app/data-management.test.ts` | 20 | deterministic filename from an injected clock; downloaded text deep-equals `store.backup.export()`; UTF-8 byte length; empty-store export; invalid-JSON/empty-file rejection; seven malformed-payload rejections with the store unchanged; summary composition (v2 and legacy v1/absent collections); the confirmation gate as pure facts; `formatByteSize` honesty; the restore command path; stale-async guard; `requestPersistentStorage` never called on mount |
| `src/test/app/data-management-ui.test.tsx` | 30 | export action/failure; file-read failure; malformed JSON; unsupported version; summary rendering; destructive copy contains "entire dataset"; typed-confirmation gating (wrong word stays disabled); export-first action; cancellation; restore success/failure; every durability value including neutral Unknown; persist-request states; integrity success/failure; keyboard journey; structural compact reflow; failure focus |
| `src/test/app/data-invalidation.test.tsx` | 2 | a real restore through the panel makes the mounted Overview model **and** a transactions surface re-read the replaced Store; an invalid backup leaves every mounted surface and the Store untouched |
| `src/test/store/restore-recovery.test.ts` | 6 | legacy v1 into a **populated** store empties newer collections; full application-path round trip with transfer/split/pending/opening/provenance/import facts preserved and idempotent; failed validation leaves the store byte-identical; a real write-time failure rolls back atomically; empty-store export; `integrity()`/`status()` contracts the UI consumes |

Total: **+58 tests / +4 files** (617 → 675). Production-code diff: 6 app files modified, 7 new app files. No existing test was weakened, deleted, retimed, relaxed or skipped.

## Production E2E

`e2e/data-management.spec.ts` (4 journeys, real build and real OPFS), plus three checked-in synthetic fixtures (`backup-legacy-v1.json`, `backup-unsupported-version.json`, `backup-truncated.json` — no personal data):

1. export a populated dataset (`?seed=1`) with a deterministic filename → modify/replace the current dataset (`?seed=history`) → restore the exported file → **the in-session telemetry rail, the settings lists and the Overview page all show post-restore values** → reload (away from the seed URL) and confirm persistence;
2. malformed and unsupported backups are rejected with visible, actionable errors and change nothing;
3. legacy format 1 restore is labelled honestly and repopulates newer collections empty (the seeded goal disappears; net worth becomes the legacy value);
4. storage durability and integrity surfaces render honestly, including a 390px compact viewport with no horizontal overflow.

One pre-existing spec was **adapted, not weakened**: `e2e/stage7.spec.ts` used an unqualified `getByRole('table')`, which the newly-added durability table made ambiguous; it is now scoped to the named rule-impact table with the identical asserted text.

## Exact final verification results

- `npm run typecheck` → PASS
- `npm test` → **72 files / 675 tests, 0 failures**
- `npm run build` → PASS (only the pre-existing cosmetic `INEFFECTIVE_DYNAMIC_IMPORT` warning)
- `npm run test:e2e` → **39 passed** (Chromium, production build, real OPFS) — run twice by the auditor with no flakes
- `git diff --check` → PASS

Measured E2E wall time for the new spec: ~7.5s for 4 journeys.

## Schema / migration / dependency status

**No schema change, no migration, no backup-format change, no new dependency.** `src/persistence/**`, `package.json` and the tsconfigs are untouched by this stage; format stays v2 and schema version stays 4. No new financial arithmetic exists anywhere in `src/app/settings/**` (verified by grep) and nothing derived is persisted.

## Remaining limitations (named honestly)

- **Legacy v1 restores newer collections empty by design.** A format 1 payload carries no goals, categories, rules, categorization provenance or import history, and restore is a complete-dataset REPLACE. This is stated in the confirmation copy and covered by unit, store and production tests; it is the intended semantics, not a defect.
- **`validateBackup` does not require a categorization provenance row's `transactionId` to exist in the backup's own transactions.** Such a payload passes validation and is then rejected at write time by the real foreign key, inside the atomic transaction, leaving the store unchanged (now covered by a test). This is a **pre-existing validator strictness gap outside Stage 11 scope**, not a data-loss risk.
- **jsdom cannot prove "no horizontal overflow"**: there is no layout engine. The component test asserts the structural reflow classes only; the real proof is the production E2E at 390px.
- The durability `Usage`/`Quota` rows say "Not reported by this browser" wherever the browser reports nothing — the app never invents a number.
- The `?seed=` and `?forceBootFailure=1` URL switches remain in the production bundle (pre-existing).
- The browser suite remains Chromium-only; mobile coverage is a compact viewport, not a real device (pre-existing).
- `README.md` was reconciled at this closeout; other stale documents (the provisional schema/stack blocks in `docs/architecture/**`, the AI "what Stage 1 builds" section) remain historical by policy.

## Explicit non-goals honoured

No CSV/ledger export; no import-format change; no cloud, scheduled or encrypted backup; no backup history/retention; no merge restore; no schema change or migration; no backup-format bump; no PWA/service worker; no reports; no investments; no projections/scenarios; no AI; no bank sync; no multi-tab synchronization; no design-system replacement; no broad application-state refactor; no Stage 10 FOLLOW-UP cleanup; no new dependency. CSV/ledger export remains a deliberately deferred, separately-approved product contract.

## Independent verification

Two fresh agents audited this stage and neither built it. Neither created or modified a file; neither committed. Their verdicts are recorded above in *Independent audit findings and repairs*. **Model-selection limitation, stated honestly:** the runtime offers no per-subagent model selection, so every delegated task ran on the same model as the lead (`deepseek/deepseek-v4-flash-0731`). Levers used instead of cheaper models: narrow, disjoint, explicitly-bounded briefs with fixed interfaces authored by the lead; and a full gate chain re-run by the lead after every change.

## Files

```text
src/app/store/data-revision.tsx                       (new) app-wide revision/invalidation seam
src/app/settings/backup-summary.ts                    (new) pure backup description + filename + byte formatting
src/app/settings/data-commands.ts                     (new) parse/validate/export/restore application commands
src/app/settings/download.ts                          (new) Blob/object-URL download boundary (injectable)
src/app/settings/useDataManagement.ts                 (new) the single owner of every async read/write for this section
src/app/settings/DataManagementPanel.tsx / .css       (new) the `Your data` section UI
src/app/settings/...                                  (see above)
src/app/App.tsx                                       (modified) DataRevisionProvider wrapper
src/app/overview/OverviewProvider.tsx                 (modified) revision dependency
src/app/budget/useBudget.ts, src/app/goals/useGoals.ts,
src/app/net-worth/useNetWorth.ts,
src/app/transactions/useTransactions.ts               (modified) revision dependency
src/app/sections/SettingsPage.tsx                     (modified) renders the panel; revision dependency
src/test/app/{data-management,data-management-ui,data-invalidation}.test.ts(x)
src/test/store/restore-recovery.test.ts
e2e/data-management.spec.ts                           (new) + e2e/fixtures/backup-{legacy-v1,unsupported-version,truncated}.json
e2e/stage7.spec.ts                                    (modified) table locator scoped (assertion unchanged)
```

## Next boundary

**Stage 12 has not begun.** Any next stage requires a new explicit human authorization and a fresh baseline verification from the Stage 11 commit. Per the approved post-Stage-10 roadmap reasoning, the natural next candidate is Stage 12 (ledger CSV/spreadsheet export), which needs a locked row-shape contract that Stage 11 deliberately declined.