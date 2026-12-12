# Design round 2: continuation

Where design round 1 (branch `feature/impeccable-round-1`, 2026-10-09) stopped,
and what to do next. Read this first when picking the work up.

## Round 1 in one paragraph

Started from the 2026-09-30 critique (21/40) and finished at **30/40**
([2026-10-09 critique](../../../.impeccable/critique/2026-10-09T09-08-43Z__src-app.md)).

What landed:
- Plain-language copy and human-readable dates.
- Second-tab handling with a "Use here" takeover.
- A data-safety fix: a failed sqlite-wasm install no longer deletes the
  database, and a missing database is refused instead of being replaced
  silently.
- One page header, shared `Readout`, `Callout` and `MonthNav` components, and
  Settings on the shared `Table`.
- The Transactions ledger: URL-synced filters, a Category column, bulk actions,
  Undo on delete, keyboard shortcuts with a help sheet, and "Save and add
  another".
- Every code-review and security-audit finding is fixed.

Details are in `CHANGELOG.md` (Unreleased) and the top block of
`CURRENT_STATE.md`.

## Remaining work, in priority order

> **Status 2026-10-14 (batch 5):** items 1–6 are done: Budget #69, ledger
> header, import dialogs and Transactions CSS #71, Settings #70, charts #72.
> In P3, the Goals delete button is done (#73), and the `h1`/`EmptyState`
> heading and the MonthNav live region were already done before batch 5
> (`bad867d`, #10). They are struck through below; the rest of P3 and the
> deferred ledger features remain.

### P1

1. **Rebuild Budget on the shared components.** `src/app/budget/BudgetPage.tsx`
   (~72, ~281) and `BudgetRoute.tsx` (~23) still have:
   - visible per-row labels;
   - raw lowercase category ids;
   - "no assignment" badges;
   - no `Readout`;
   - its own month control.

   Use `ReadoutRow` for the summary, the shared `MonthNav`, and a `Table` with
   plain numeric inputs. Keep every figure and drill link identical.
2. **Trim the ledger header and row actions.** In
   `src/app/transactions/TransactionsPage.tsx` (~714–729 header, ~687–694
   rows), five buttons come before search, Shortcuts shows on touch devices,
   and Delete repeats on all 25 rows.
   - Use one Import button that opens a chooser (this also merges the two
     import buttons, a deferred ledger item).
   - Put Export and Shortcuts in a "More" menu.
   - Show the row Delete only on row hover or focus-within, keeping it
     reachable by keyboard and screen reader.

### P2

3. **Move the import dialog onto the design system.**
   `src/app/transactions/ImportCsvPanel.css` (~21–24) and
   `ImportStatementPanel` still have native controls, pill step counters, the
   last side stripe and a hard-coded `#fff1f1`. Use `Field`/`SelectField`, a
   plain stepper and `Callout`.
4. **Split Settings into sections.** `src/app/sections/SettingsPage.tsx`
   (~66) is one page about 1,900px tall, titled "Accounts & categories".
   - Title it "Settings".
   - Add section navigation (Accounts, Categories, Rules, Data, Sync).
   - Make buttons content-width.
   - Include `DataManagementPanel.css`.
5. **Mute chart colours and replace engine labels.**
   `src/app/overview/query.ts` (~336, ~350, ~422) and the Reports Type column
   have saturated multi-hue bars and show "Unknown category" and
   "Charge / Net refund". Use a muted ramp from the design tokens (see the
   `dataviz` guidance) and plain labels.
6. **Transactions CSS on tokens.** `src/app/transactions/*.css` still has
   hard-coded font sizes and a 999px radius; it was left alone while the ledger
   was being rebuilt.

### P3 and small follow-ups

- ~~The telemetry rail's month differs from the month Budget and Goals open on.~~
  Fixed (#94): Budget and Goals use Overview's shared selected month, including
  month controls and navigation between pages; calculations are unchanged.
- ~~The Overview chart's data table has misaligned headers.~~ Fixed (#94):
  numeric headers and cells share right alignment; semantic table headers stay intact.
- The net-worth chart shows zero months before the first data. Trimming them
  changes the "N months ending" count and the "Earlier months show zero" note,
  so decide on the wording first.
- ~~Goals keeps a confirm dialog for delete, which is fine, but its red Delete
  button is always visible.~~ Done (#73).
- ~~On loading and failure screens, `TransactionsRoute` (~207–222) and
  `StoreFailure` render no `h1`; the `EmptyState` title is a `div`.~~ Done
  (`bad867d`).
- ~~`MonthNav`'s current month is not a live region.~~ Done (#10).
- Settings' section highlight follows clicks and the URL hash, not scrolling
  (from #70).
- Dismissing any toast that carries a pending Undo also ends the Undo.
- **Takeover edge case:** if the holder tab is inside a write longer than the
  10 s takeover timeout (a very large import), both tabs can end up on an
  "in use" screen until "Use here" is pressed again. It is safe, but
  confusing.
- `store.ts` (~196): `createRepositorySet(tx, () => undefined)` passes a no-op
  guard; either drop the parameter or comment why it stays.

### Deferred ledger features (from the ledger plan)

- Sortable headers. The date-desc/id order is a tested contract, so change it
  deliberately.
- Inline category edit.
- Bulk "mark cleared".
- Undo for bulk categorize.
- Shift+x range selection.

### Engineering follow-ups

- **sqlite-wasm upgrades** fail the build on purpose until
  `src/persistence/browser/sahpool-install-guard.ts` is re-reviewed against
  the new library code.
- **Load-sensitive tests.** `src/test/app/sync-ui.test.tsx` ("joins an
  existing sync with a typed code…") can time out under the full parallel
  `vitest` run but passes alone. `e2e/shell.spec.ts` ("primary navigation
  deep-links…") has failed under load while other test runs shared the
  machine. Either stabilise them (raise the per-test timeout or reduce typing
  in the sync test) or isolate them.
- **Cross-browser handover.** The handover between tabs is E2E-tested only in
  Chromium. Add `e2e/multi-tab.spec.ts` to the opt-in Firefox/WebKit matrix.

## Suggested routing

Follow the orchestration rules in the user's global `CLAUDE.md`:
`implementer` (Sonnet) builds, at most 2 agents in parallel, then
`code-reviewer`, then `docs-keeper`.
- Items 1–6 can each go straight to an `implementer` with this doc as the
  brief. Run 1 and 4 in parallel (no shared files), then 2 and 3 (both touch
  `src/app/transactions/`, so run them in sequence or in one agent).
- Items 2 and 3 change ledger UX contracts that E2E tests cover
  (`keyboard.spec.ts`, `transactions.spec.ts`, `ledger-bulk.spec.ts`).
- Finish with a fresh Impeccable critique and compare it with 30/40.

## Verify

```bash
npm run typecheck
npx vitest run --maxWorkers=6
npm run test:e2e
```

Port 4173 is shared by every E2E run. Don't run E2E from two worktrees at
once.
