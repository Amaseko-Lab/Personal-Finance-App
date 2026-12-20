# Approved screens

The owner approved these phone screens on 2026-12-14. `Confirm.dc.html` and `ConfirmUnreadable.dc.html` were redesigned by the owner on 2026-12-20. Each file in [`board/`](board/) is the
exact design for its screen: open it to read the layout, wording, colours, spacing and links.
The files are prototypes from the design board (HTML with inline styles; `{{ ... }}` holes are
sample data, and links between files show where each tap goes). Build the app screen to match.

When a board screen and anything else disagree, the board screen wins (see [DESIGN.md](DESIGN.md)).

## Main tabs (bottom bar)

| Board file | Screen | App route |
|---|---|---|
| `Main.dc.html` | Home | `/` |
| `Activity.dc.html` | Activity (list, search, sort and filter) | `/transactions` |
| `ActivityFilters.dc.html` | Activity filters and sort sheet | `/transactions` |
| `Ask.dc.html` | Ask Meridian | `/assistant` |
| `More.dc.html` | More (a page, not a sheet) | `/more` |
| `AddAmount.dc.html` | A1 Amount, opened by the + button | `/add` |

## Adding (everything starts from +)

| Board file | Screen | App route |
|---|---|---|
| `AddAmount.dc.html` | A1 Amount | `/add` |
| `AddDetails.dc.html` | A2 Details | `/add` |
| `AddSaved.dc.html` | A3 Saved | `/add` |
| `AddCamera.dc.html` | B1 Camera (scan a receipt) | `/add` |
| `AddReading.dc.html` | B2 Reading the receipt | `/add` |
| `Confirm.dc.html` | B3 / captured purchase: check what Meridian filled in | `/add`, `/transactions` |
| `AddPickFile.dc.html` | C1 Pick a file (import) | `/add` |
| `AddMatch.dc.html` | C2 Match columns | `/add` |
| `AddDupes.dc.html` | C3 Skip duplicates | `/add` |
| `AddImported.dc.html` | C4 Imported | `/add` |
| `FlowAdd.dc.html` | Flow map of the above | reference |

## Captured purchases (Android bank alerts)

| Board file | Screen | App route |
|---|---|---|
| `CaptureNotification.dc.html` | 1 Bank alert arrives | system notification |
| `Main.dc.html` | 2 Home shows "purchases to confirm" | `/` |
| `Confirm.dc.html` | 3 Check what Meridian filled in | `/transactions` |
| `ConfirmUnreadable.dc.html` | 3b Alert couldn't be read (the same screen, nothing read from the alert) | `/transactions` |
| `ActivityQueue.dc.html` | 4 Activity with the to-confirm list, sort and filters | `/transactions` |

## Transactions

| Board file | Screen | App route |
|---|---|---|
| `Transaction.dc.html` | Transaction details | `/transactions` |
| `TransactionEdit.dc.html` | Edit | `/transactions` |
| `TransactionSplit.dc.html` | Split | `/transactions` |
| `FlowActivity.dc.html` | Flow map | reference |

## Home cards (back goes to Home)

| Board file | Screen | App route |
|---|---|---|
| `NetWorth.dc.html` | Net worth graph | `/net-worth` |
| `NetWorthPart.dc.html` | One part over time (bank accounts) | `/net-worth` |
| `MoneyInOut.dc.html` | Money in and out | `/reports` (phone) |
| `Category.dc.html` | One spending category (Dining) | `/budget` |
| `Bills.dc.html` | Upcoming bills | `/bills` |

## Opened from More (back goes to More)

| Board file | Screen | App route |
|---|---|---|
| `Portfolio.dc.html` | Portfolio | `/investments` |
| `Holding.dc.html` | One holding | `/investments` |
| `HoldingFind.dc.html` | Add holding | `/investments` |
| `HoldingUnits.dc.html` | Units and price | `/investments` |
| `HoldingEdit.dc.html` | Record a buy or sale | `/investments` |
| `Budget.dc.html` | Budget (look only: keeps month switching and Ready to assign, see DESIGN.md) | `/budget` |
| `BudgetEdit.dc.html` | Edit budget | `/budget` |
| `BudgetAlert.dc.html` | Budget warning | `/budget` |
| `Goals.dc.html` | Goals (built in `src/app/goals/GoalsPhone.tsx`; the availability figures stay in one closed disclosure under the goals) | `/goals` |
| `GoalNew.dc.html` | New goal | `/goals` |
| `Goal.dc.html` | One goal | `/goals` |
| `GoalAddMoney.dc.html` | Add money to a goal | `/goals` |
| `GoalDone.dc.html` | Goal reached | `/goals` |
| `Plan.dc.html` | Plan (look only: keeps the long-term projections, see DESIGN.md) | `/plan` |
| `Reports.dc.html` | Reports (phone: `PhoneReports.tsx`) | `/reports` |
| `Report.dc.html` | One month's report (ends with a More charts link to the older detailed charts, `?view=spending`) | `/reports` |
| `ReportExport.dc.html` | Export a report (CSV only for now: the app has no PDF maker) | `/reports` |
| `Settings.dc.html` | Settings | `/settings` |
| `SettingsAppearance.dc.html` | Appearance | `/settings/appearance` |
| `SettingsAccounts.dc.html` | Accounts and sync | `/settings/accounts`, `/settings/sync` |
| `SettingsSecurity.dc.html` | Security | `/settings/security` (new) |
| `SettingsData.dc.html` | Export or delete data | `/settings/data` |
| `AiSettings.dc.html` | AI provider settings | `/settings/ai-providers` |
| `FlowMoney.dc.html`, `FlowMore.dc.html` | Flow maps | reference |

Routes marked "new" don't exist yet. Settings sections that the board doesn't show (categories,
rules) stay as they are, reached from the Settings page.

## Not approved (do not build)

These screens are still on the design board but are older drafts. Do not copy them:

- "2 · Home: to confirm" (`HomeToConfirm`): an older Home. Home is `Main.dc.html`.
- "Home v2 · web" (`HomeWeb`): an older web draft. The web follows the phone screens (see DESIGN.md).
- Anything in `docs/archive/`, design rounds 1 to 4, and the "dark navy and mint" redesign.
