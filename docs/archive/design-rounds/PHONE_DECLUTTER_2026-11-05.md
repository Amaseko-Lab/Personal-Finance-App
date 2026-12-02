# Phone declutter: proposed cuts for #139 (2026-11-05)

Read-only audit of every phone screen (under 768px), from the source.
**Approved by the owner on 2026-11-05: group A, and the recommended answer to
every group B decision.** Rule from #139: no feature is
removed, only hidden behind a tap; privacy, security and destructive text
stays reachable.

Three groups:
- **A. Copy and icons.** No doubt, I build these as listed.
- **B. Layout decisions.** Each needs your yes or no. There is a recommendation for each.
- **C. Kept as is.**

## A. Copy cuts and icon swaps (about 120 items)

**Icon pattern.** Each icon-only button is a ghost `Button` with an `aria-label` (the old words), wrapped in the existing `Tooltip` for desktop, with a 22px lucide icon and a 48px target. No new dependency or component is needed.

**Icons replace words:**
- Close or Cancel → `X`
- Edit → `Pencil`
- Delete or Remove → `Trash2`
- More → `Ellipsis`
- Filters → `SlidersHorizontal` with a count
- Select / Done → `ListChecks` / `Check`
- Previous and Next, and the month steppers ‹ › → chevrons
- "View" → `ChevronRight`
- Scan → `ScanLine`
- Sync now and Retry → `RefreshCw`
- Show or hide recovery code → `Eye` / `EyeOff`
- Ask → `SendHorizontal`
- Undo import → `Undo2`
- Archive → `Archive`
- Rule order → `ArrowUp` / `ArrowDown`

Words stay where an icon would be unclear: Review, Keep, Add device, Prices, the data-choice buttons, Forget key, and the More sheet rows.

**Copy cuts:**
- PageHeader descriptions: cut on Goals, Reports and Net worth, and shortened on Budget.
- EmptyState guidance that repeats the title.
- Field helpers that state the obvious: "Optional; searchable.", "Free text; not required to be unique.", "1 to 60", and "Amount in USD, zero or more.".
- Section intros on Reports and Net worth.
- KPI sub-lines: "income − spending" and "net ÷ income".
- Settings row summaries, except the live Sync and Data status.
- Repeated privacy lines in the import chooser. The line stays once, in each import panel.
- "Hover or focus a month…" on a phone.

**Shortenings:**
- Status texts: "Synced 5 min ago", "Backup: 5 Nov", "Offline — changes are saved here and sync later."
- Button labels: "Clear filters", "Export", "Import 12", "Save", "Cover $B".
- Period options: 3M, YTD and 12M.

**Small reflows:**
- Badges show only when they say something new:
  - Rules: only "Disabled".
  - Goals: only "At risk", "Overdue" and "Complete".
  - Transactions: no "Expense" badge, since the sign says it.
- The "Loading your overview…" text becomes visually hidden.
- The month sheet's Close becomes an `X`.

Pinned tests will change to roles and accessible names, and none will be weakened. These include mobile-home "About $… a day" and "Tap to add a category", assistant-phone-setup, net-worth `deltas-hint` and "negative", and assistant "Clear conversation".

## B. Layout decisions (recommended answers approved)

1. **Figures rail (Net worth / Left to spend / Cash flow) on a phone.** It repeats Home's own cards and Net worth's headline, and sits above Ask and Settings.
   - Recommended: hide it on phone screens.
   - Alternative: keep it only on Transactions and Budget.
2. **Exact-value tables under charts** on Plan (up to 61 rows), Reports and Net worth.
   - Recommended: screen-reader-only on a phone. `tableHidden` already exists on the cash-flow chart.
   - Alternative: a "Show values" tap.
3. **Secondary figures behind one tap:**
   - Budget: 3 of the 5 summary figures, plus the per-row "Assigned" label and a zero Carry in.
   - Goals: 3 of the 5 figures, and the Progress readout, since the bar shows it.
   - Investments: 3 of the 5 portfolio figures, and holding details.
   - Net worth: the Opening and Closing columns.
   - Bulk bar: the "net" figure.
   - Plan: "Where this starts".

   Recommended: yes, with a `ChevronDown` "More figures" tap per section.
4. **Always-open forms open from a + button:**
   - Settings: Accounts, Categories and Rules.
   - Investments: add holding.
   - Plan: add event, and the five assumption groups as a sheet opened by `SlidersHorizontal`.

   Recommended: yes.
5. **Transactions layout:**
   - Select and Filters become icons in one row.
   - Rows per page moves into Filters.
   - The page line becomes "Page 1 of 5".
   - Direction and Movement go under "More filters".
   - Filter chips drop the "Type:" prefix where the value explains itself.

   Recommended: yes.
6. **Settings → Rules:** one line per rule, "payee → category", with Pencil and a `⋮` menu (enable, move up, move down). The preview table goes behind "Review changes", and Apply reads "Apply 3 changes".
   - Recommended: yes.
7. **Disclaimers and privacy or security text:**
   - Plan "not financial advice"
   - the Assistant disclaimer and "AI text can be wrong"
   - AI-provider "what gets sent"
   - the unencrypted remembered key
   - sync encryption
   - the recovery-code warning
   - restore warnings
   - the first-run privacy line

   Recommended: a short visible line plus an `Info` button with the full text. Nothing is cut outright. The typed REPLACE gate and the consent checkboxes stay as they are.
8. **Ask:** "Who answers" (Built-in or a provider) moves to a sheet opened from a header icon, and 4 starter chips show instead of 7. Clear conversation moves to the header as `Trash2`, with no confirm, as today.
   - Recommended: yes.
9. **Settings success messages** ("Account created.", "Rule order saved.") show as toasts instead of a callout at the top of the page.
   - Recommended: yes.
10. **Phone header:** drop the "Meridian" wordmark and keep the mark.
    - Recommended: yes.
11. **Home:**
    - Cut the "Full budget" card. The Left to spend card becomes the link.
    - Captured purchases show as "2 to confirm · Coffee shop · USD 9.57".
    - The empty Goals card shows one line.

    Recommended: yes.

## C. Kept as is

- Destructive confirms: Delete and Keep, "Remove 12 transactions", and the typed REPLACE gate.
- The sync conflict dialog's three worded choices.
- The receipt and assistant consent checkboxes.
- The PDF warning.
- The provider disclosure on the scan screen.
- The More sheet's icon-and-label rows.
- The text-size preview line.
- Sync's "Anyone with this code and your Google account can read your data."

## Size and order

One PR, as #139 asks. It covers Transactions, Home, Net worth, Ask, Budget, Goals, Plan, Reports, Investments, all seven Settings sections, banners, and about 30 files. It will have before and after screenshots at 375px in the PR. Suggested order:

1. Group A across all screens.
2. B1, B2 and B10, which are each one-line shell or CSS changes.
3. The rest of Group B, screen by screen.
