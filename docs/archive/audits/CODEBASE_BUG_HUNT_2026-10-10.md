# Meridian bug hunt: 2026-10-10

**Method.** Ten Haiku 5.5 sweep agents each read one area of `src/` (~37k lines, tests excluded). Every suspected bug then went to a Sonnet 5.5 checker. The checker read the cited code, the tests and the docs. It also checked whether the bug can be reached through the real app. For `src/app/transactions` it reproduced bugs with a throwaway Testing Library test against an in-memory store. Opus merged the results and re-read the code behind the top findings.
The review was read-only, so no repo files were changed.

**Result.** The sweep reported 60 suspected bugs.

| Verdict | Count |
|---|---|
| Confirmed | 29 |
| Plausible (narrow trigger) | 7 |
| Intended, unreachable or wrong | 24 |

The checkers also found one new plausible bug.

---

## P1: fix first

### 1. Replacing the recovery code during a sync conflict deletes the other device's data
`src/sync/engine.ts:367-399` · UI `src/app/sync/SyncPanel.tsx:312-337`
- **How it happens:** Device A has an open conflict, either "diverged" or with B's newer data not yet chosen. Someone uses Settings → Sync → More sync options → Replace recovery code. The same happens if B uploaded inside A's poll window.
- **What goes wrong:** `replaceKey` uploads A's local data under the new key. It then deletes the old vault file, which holds B's newest data, and deletes every conflict copy. It never checks `this.conflict` or the cloud head against `lastRevisionId`.
- **What it contradicts:**
  - the conflict dialog's promise that "nothing is deleted"
  - SYNC_DECISION's rule that "no losing intention is discarded silently"
  - the function's own doc comment, which says copies are "re-created"
- **Why it's P1 and not P0:** it needs a deliberate user action. If B still exists, it re-saves its data as a conflict copy when it joins.
- **Fix:** refuse while a conflict is pending or the head is stale. Otherwise, first save the cloud head (and `conflict.other`) as a conflict copy under the new key. Also fix the doc comment.

### 2. In a non-USD ledger, one budget save stops Budget, Goals, Plan and Overview from loading
`src/app/budget/BudgetPage.tsx:56, 208`
- **How it happens:** The first account is EUR or GBP; AccountSetup offers this. The person types an amount in Assigned and saves.
- **What goes wrong:**
  - `Money.fromDecimalString(amount)` gets no currency, so it saves USD. Nothing on the write path checks the currency.
  - On reload, `Budget.from` throws `CurrencyMismatchError`. The page shows only an error, so the Clear button is unreachable.
  - Goals (`goals/query.ts:61`), Plan (`plan/query.ts:182`) and Overview (`overview/query.ts:259`) call the same `Budget.from`, so they fail too.
- **Fix:** pass `model.currency` in both places, as GoalsPage already does. Make `saveAssignment` reject a currency that doesn't match the ledger.

### 3. A split expense can't be saved without typing a minus sign on every line (reproduced)
`src/app/transactions/TransactionForm.tsx:320, 327`
- **What goes wrong:** The parent amount is signed (`toDomainAmount` turns 50 into -50.00), but split lines are parsed raw. So Expense 50 split 10 + 40 fails with "sum of splits (50.00) does not reconcile to the parent amount (-50.00)". The Amount helper says "Enter the amount without a sign".
- **Test gap:** no test enters splits through the form.
- **Fix:** sign split magnitudes the same way as the parent. Show `abs()` when editing.

### 4. Saving an open edit form undoes a bulk categorisation made while it was open (reproduced)
`src/app/transactions/commands.ts:185-193` · `TransactionsPage.tsx:318-327, 465-482, 757-770`
- **How it happens:** Edit a row, tick that row, bulk-apply a category, then click Save changes.
- **What goes wrong:** `saveTransaction` rebuilds the whole row from the stale form, which clears the category, and deletes the manual provenance.
- **Fix:** hide the bulk bar while the form is open, or close or re-key the form when bulk touches the row being edited. Better still, refuse a save when the stored row has changed since the form opened.

### 5. The shell's telemetry rail shows old numbers after any same-page save
`src/app/overview/OverviewProvider.tsx:109-175`
- **What goes wrong:** Net worth, Budget remaining and Month cash flow refresh only on a route change, a data-revision bump (restore, import undo or sync) or `reload()`, and nothing calls `reload()`. Saving a transaction on /transactions leaves the rail stale until you navigate. Only SyncProvider subscribes to `store.onChange`.
- **Fix:** have OverviewProvider subscribe to `store.onChange`, debounced.

---

## P2: confirmed

**Sync**
- `engine.ts:624`: `resolveConflict` never advances `lastSequence`. The next upload reuses a lower sequence, so the other device raises a false "older cloud copy" conflict. Fix: `lastSequence = max(local, conflict.other.sequence)`.

**Budget / Plan**
- `BudgetPage.tsx:48-49`: after Clear, the row editor keeps the old amount and rollover. A later Save recreates the assignment you cleared. Fix: key `RowEditor` on the assignment.
- `plan/query.ts:166-178`: trailing averages count a partial first month as a full one, which biases projection inputs low.

**Transactions form** (all reproduced)
- `TransactionForm.tsx:194-200`: if an archived account sorts first, the new-entry default is that archived account. The select displays another account, and Save fails with "account 'acc-old' is archived". The transfer "To account" default has the same problem.
- `:325, :429-445`: picking a category and then choosing Split makes every save fail with "a split transaction cannot also carry its own categoryId".
- `:441`: an archived category displays as "Uncategorized" but is kept on save.
- `:430-434`: with no categories, the free-text Category field fails with a raw `SQLITE_CONSTRAINT_FOREIGNKEY` error.

**Import / receipts**
- `receipts/reading.ts:81-89`: a receipt total of "12,50" pre-fills as 1250.00. PDFs have no side-by-side preview to catch it.
- `import/csv.ts:281-301`: a £ or € symbol in a CSV is ignored. A GBP file imports into a USD account with no check, unlike OFX.
- `import/review.ts:141-166`: the excluded-rows CSV export has no spreadsheet-formula guard (`=HYPERLINK…`). The ledger export already has one.

**Non-USD display**
- `money.ts:231-236`: a JPY 10.50 balance displays as "¥11".
- `viz/format.ts:82, 86`: chart axes always use "$".

**Backup / persistence**
- `backup.ts:606-617`: restore and sync-restore accept accounts in mixed currencies. Every ledger page then fails. The current app can't create such a backup; legacy and hand-edited files can.
- `backup.ts:679-685, 720`: mixed-currency splits and legs throw a raw `CurrencyMismatchError` instead of `BackupError`. The message is worse, but nothing is written.
- `browser/worker-client.ts:209`: no `worker.onerror` and no timeout. If the worker or wasm fails to load, the app hangs on Loading forever while holding the tab lock.

**App shell / PWA**
- `App.tsx` / `main.tsx`: there is no React error boundary. A failed lazy chunk after a deploy blanks the whole app.
- `pwa/lifecycle.ts:116-129, 154-157`: after another tab activates an update, the banner's "Reload to update" button does nothing.

**Accessibility**
- `Field.tsx:175-186`: a Checkbox hint isn't linked with `aria-describedby`. It's used on the Assistant privacy consent.
- `ImportHistoryPanel.tsx:78-89` and `PlanPage.tsx:100-107`: inline Undo/Delete confirmations drop keyboard focus.
- `SettingsPage.tsx:167-168`: the "Move up"/"Move down" accessible names don't contain the visible text (WCAG 2.5.3).
- `TransactionForm.tsx:455`: split-line "Remove" buttons have no context.

**Other**
- `SettingsPage.tsx:129`: the rule editor shows "Choose category" while it still holds and saves an archived category.
- `goals/progress.ts:169-170`: completion truncates toward zero for a negative saved amount. The effect is at most 1 basis point and the comment is wrong.

## Plausible (narrow triggers)
- `sync/engine.ts:570-603`: `checkForRace` swallows errors, and a "raced" conflict lives only in memory after `markSynced` has persisted. If the check fails or the tab closes, the displaced upload exists only in Drive revision history.
- `sync/engine.ts:338-344, 617-619, 674-676`: the local export is taken before a network upload and then restored over. Edits made in that roughly 1-3 second window (joinVault is non-modal) are lost.
- `sync/engine.ts:376-393` (new): if a delete fails midway through `replaceKey`, the new code is never shown, because state is written after the deletes.
- `sync/engine.ts:301-311, 540-549`: two devices recreating the vault within one round trip end up on separate files.
- `settings/useDataManagement.ts:243-251`: navigating away mid-restore skips `invalidate()`.
- `ReceiptReviewForm.tsx:45-54`: a receipt with no detected currency is pre-filled in the account currency with no warning.
- `store/backup.ts:786-802`: restore doesn't check a goal contribution's currency against its goal. A hand-edited backup can make the Goals page fail.
- `sqlite/oo1-connection.ts:96`: a failed `PRAGMA user_version` read is reported as "database missing". This is misleading but safe: "Start with an empty database" deletes nothing.

## Decisions for you (not bugs, but they need a call)
1. **Budget and refunds.** Budget treats a net-refund month as positive spending, so the envelope shrinks. This was deliberate (Stage 8/14 "Decision A") and is locked by tests, but Reports and Overview use signed net, so the views disagree. Changing it changes Budget semantics, which AGENTS.md says to ask about first. *Recommendation:* make Budget use signed net so a refund refills the envelope, and update the locked tests.
2. **Currency support.** At the time of this decision, AccountSetup accepted any 3-letter code, but `Money` is fixed at two decimals and the app is single-currency. Several findings came from this gap: #2 above, JPY rounding, "$" axes, CSV symbols and mixed-currency restore. *Recommendation:* restrict AccountSetup to a list of 2-decimal currencies now. Add the per-currency exponent later if you need it. **Done:** issue #66 limits AccountSetup to a curated list of two-decimal currencies; existing accounts are unchanged.
3. **Dead spike code.** `src/persistence/sqlite-repos.ts`, `persistence/backup.ts` and `persistence/open.ts` are imported only by tests and have three latent bugs. Consider deleting them with their tests.

## Ruled out (24)
**Documented design**
- OFX comma decimal mark
- 2-decimal money model
- external-id dedupe
- receipt `fallbacks: "default"`
- import Undo removing edited rows (the confirm copy could say so)
- transfer legs offered as receipt duplicates
- monthly-compounded inflation deflator
- transfers that straddle a month end
- the startup currency repair (commit 7d508ad)

**Unreachable from the app**
- transfer legs with different statuses
- invalid goal-contribution dates (the date picker prevents them)
- stale rule-apply snapshot
- repository transfer-pair guards
- account currency change
- database-name/lock mismatch

**Wrong**
- MoneyText "float" precision: `Intl` formats the string exactly

**Also counted here**
- the Budget-refunds item (decision 1 above) and its 2 duplicates
- 1 duplicate of the stale rule-apply item
- the 3 dead-code bugs (decision 3 above)

*Hardening ideas from the unreachable list, all optional:*
- compare leg statuses in `assertConsistentTransferPair`
- have `updateTransfer` check row counts
- have `accounts.delete` refuse an account that has transactions
- re-read rows inside `applyCategorizationRules`
- call `calendarDate()` in `createGoalContribution`
