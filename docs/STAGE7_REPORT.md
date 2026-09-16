# Stage 7 Report — Account Lifecycle and Categorization

## Scope

Stage 7 is complete. It covers account lifecycle behavior, categories, manual
categorization, deterministic categorization rules, split categorization state,
inspectable rule preview, provenance, and backup/restore persistence. Stage 8
work was not started.

## Delivered behavior

- Accounts can be created, edited, archived, and restored. Archive state is
  visible. Archived accounts remain in historical data and retain balances, but
  are excluded from new transaction/account selectors. The Store rejects new
  transaction writes against archived accounts.
- Categories can be created, edited, and archived. Manual categorization and
  uncategorization use Store/application commands; manual changes clear stale
  rule provenance.
- Rules can be created, edited, enabled, disabled, and reordered. Priority is
  persisted, displayed, and deterministic. Disabled rules do not apply.
- Preview is read-only and lists every affected transaction with date, memo,
  current category, proposed category, and matching rule. It does not persist
  rules, categories, ordering, transactions, or provenance.
- Rule application and categorization-rule application are executed within the
  Store transaction boundary. Applying a rule records rule provenance; later
  manual replacement or uncategorization removes the stale rule attribution.
- Split editing retains validation against empty split lines and preserves
  category behavior through the existing ledger invariants.
- Existing backup validation, export, restore, and migrations preserve account
  archive state, categories, rules, rule state/order, categorized transactions,
  provenance, and split category state without an unnecessary schema bump.

## Verification coverage

Component coverage was added in `src/test/app/settings-page.test.tsx` for
account creation/edit/archive/restore, category management, rule management,
rule toggling/order, inspectable preview, and application. Store regression
coverage includes archived-account write protection and backup/provenance paths.

Production-browser coverage was added in `e2e/stage7.spec.ts`. It exercises the
production build through the UI: category and rule creation, inspectable row
preview, rule application, reload persistence, account editing, archiving, and
restoring.

## Defects found and fixed

- Completed account edit/archive/restore UI and active-account selector
  filtering.
- Added persistent rule editing, enable/disable state, and priority movement.
- Replaced count-only preview with an inspectable affected-transaction table.
- Added Store protection for new transactions on archived accounts.
- Added regression coverage without weakening legacy backup compatibility.

## Final gates

- `npm run typecheck` — PASS.
- `npm test` — PASS, 48 files / 487 tests.
- `npm run build` — PASS.
- `npm run test:e2e` — PASS, 17 Chromium tests.
- `git diff --check` — PASS.

## Deferred outside Stage 7

The existing Stage 6 limitations remain deferred: large-file import
streaming/benchmarking, real-device browser projects, delete confirmation UX,
and `npm audit`. No later-stage product functionality was included.
