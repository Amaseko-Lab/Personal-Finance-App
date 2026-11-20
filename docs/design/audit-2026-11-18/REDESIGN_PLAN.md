# Meridian visual redesign implementation plan

**Status** · Proposal for approval. Estimated 25–37 engineer-days and 4–7 design/QA days. Ranges are planning estimates for one working baseline, including cross-platform verification. The owner decisions in Phase 0 determine final scope.

## Executive summary

Approve the [Ink and Brass design system](PROPOSED_DESIGN_SYSTEM.md). Give each screen one clearly visible task and bring the entire app onto consistent control, row and layout contracts. Begin with a populated phone Activity → Add → Budget prototype and a wide statement view. Use the same primitives to rebuild Settings, Plan and Analysis. The deployed round 4 work already removed the global metrics rail and separated phone Activity and Add. Carry forward those structural improvements and verify the old Android release independently. [Visual audit](DESIGN_AUDIT.md) · [Root causes](ROOT_CAUSE_ANALYSIS.md)

## Sequenced phases

| Phase | Work and files | Dependencies, complexity and exit criteria |
|---|---|---|
| **0 · Resolve rules and establish baselines** | Approve reference comps and which owner decisions to amend. Revise `AGENTS.md`, `README.md`, `docs/design/UX_RULES.md`, `docs/design/DESIGN_SYSTEM.md`, `docs/design/COMPONENT_LIBRARY.md` and the round 4 roadmap according to the root cause report. Record signed APK, checkout SHA, deployment assets and approved task list. | 2–3 engineering days, medium. Confirm navigation and accent default separately. Establish one active spec and baseline acceptance examples for empty, populated, XL and overlay states. |
| **1 · Establish design system** | Adopt role tokens in `src/design-system/tokens.css`, `global.css`, `fonts.css`, `src/app/theme/accent.ts` and `text-size.ts`. Rebuild sample coverage in `src/app/sections/DesignSystemPage.tsx` and CSS. Record mode, accent and color-vision states. | 3–4 days, medium. Phase 0. Token pair scores meet the owner's floor where required. Visual approve overview, activity, add, budget, settings and overlay at 375 and 1440 before migrating screens. |
| **2 · Rebuild shared components** | Replace sizing/layout in `src/components/ui/Button.*`, `Field.*`, `Select.*`, `MonthNav.*`, `MonthPickerSheet.css`, `Readout.*`, `States.*`, `Table.*`, `ScrollRegion.*`, `Dialog.*`, `Drawer.*`, `DropdownMenu.*` and `Toast.*`. Create shared section, narrow record row and action toolbar only once consumer routes show the same need. Use existing focus and semantics machinery. | 4–6 days, high. Phase 1. Each original behavior maps to a tested variant. Verify controls at default, XL and 200% zoom. Delete obsolete selectors as the last caller migrates. |
| **3 · Rebuild shell and navigation** | Update `src/app/shell/AppShell.tsx`, `AppShell.css`, `nav.ts`, `useIsPhone.ts`, `src/app/App.tsx` and responsive overlay sizing. Rework desktop groups, handoff between intermediate and phone modes, and labeled More navigation. Keep route URLs and focus-on-route behavior. | 3–4 days, high. Phases 0 and 2. Test direct links, refresh, Back, one tab stop per action, sticky controls, all destinations and stable page titles. Ship approved navigation only after task comparisons. |
| **4 · Rebuild routes and flows** | Migrate in waves listed below. Reuse commands, selectors, validations and edit state; eliminate local copies of replaced styling. | 8–12 days, high. Phases 1–3. Each wave supplies evidence and domain invariant checks, plus selector/command parity where presentation changes. |
| **5 · Verify responsive and Android behavior** | Audit safe-area CSS in `src/design-system/global.css`, `src/app/shell/AppShell.css` and `src/app/transactions/AddScreen.css`. Review `capacitor.config.ts`, `android/app/src/main/AndroidManifest.xml`, `MainActivity.java` and native styles only if evidence points to the bridge. | 2–4 days, high. Inset/keyboard prototypes start during Phase 2. Verify 2 Android window sizes, both navigation modes, IME, Back, larger Android system text, font reflow, orientation and WebView release identity. |
| **6 · Sign off and prevent regression** | Grow `e2e/appearance.spec.ts`, `accessibility.spec.ts`, mobile and keyboard specs. Add approved screenshot tests and documented baseline review. Lead wires the gated command into CI with separate authorization if workflow edits are needed. | 3–4 days, medium/high. Phase 5. The release evidence index has every required state, measurements and approvals. Budget, ledger, receipt, capture, restore, sync and AI terms pass the prior behavior suite. |

## Route work packages

Screen-specific evidence and classifications are in the [audit](DESIGN_AUDIT.md). Proposed typography, color and sizing apply to all rows below.

| Wave and surface | Likely files | Implementation, dependency and acceptance |
|---|---|---|
| A · Home and Overview | `overview/OverviewRoute.tsx`, `OverviewPage.*`, `DashboardSections.tsx`, `MobileHome.*` | Use a 44/56px lead, quiet month control, 25px section titles and aligned 17px rows. Show captured review only when actionable. Keep transfer information distinct by text and preserve every drill. Phase 3. One lead and no duplicated monthly figure at 375 or 1440. |
| A · Activity and Transactions | `transactions/TransactionsPage.*`, `TransactionsRoute.tsx` | Keep grouped phone activity and semantic wide table. Display filter state and landing context without repeating toolbars. Provide explicit row and action targets. Phase 2 RecordRow. Test query, pagination, bulk selection, import/export, edit, undo, and precise amounts at XL. |
| A · Add and edit, receipt and capture | `transactions/AddScreen.*`, `TransactionForm.*`, `ReceiptScanPanel.tsx`, `CapturedSpendingPanel.tsx` | Use amount-first layout, surfaced category list and explicit secondary fields. Anchor one 48px Save action above keyboard and bottom inset. Keep Split/Transfer, pending, account and review status available. Prototype dirty draft handling with owner before behavior change. Validate no writes before explicit save or review. |
| A · Imports and onboarding | `transactions/FirstRunWelcome.*`, `ImportCsvPanel.*`, `ImportStatementPanel.tsx` | Give first run distinct primary and alternative tasks. Use three named stages for file, mapping and review, with imports committed only after valid explicit confirmation. Keep source history, duplicate counts, errors and backtracking legible. Phase 2 overlays. Test each synthetic file route, cancellation and review with no persistence side effects until confirmation. |
| B · Budget and Goals | `budget/BudgetPage.*`, `goals/GoalsPage.*` and their routes | Use unified MonthNav, one month-level figure and editable clean rows. Place assignment and rollover controls in detail. On Goals align saved, target and next action on one item. Link to ledger evidence and test exact values, over/under states and transitions across months. |
| C · Net worth and Reports | `net-worth/NetWorthPage.*`, `reports/ReportsPage.*`, `src/components/charts/`, `calculation-details.css` | Show time range once, position chart above accessible data equivalent, and use legend plus non-color differentiation. Move secondary controls into a labeled range/filter area. Phase 2. Preserve precise currency, transaction drill and availability descriptions. |
| C · Investments and Plan | `investments/InvestmentsPage.*`, `plan/PlanPage.*` | Give Investments a holdings table or list and put quote date and manual action next to holding details. Separate Plan's historical basis, editable assumptions and result. Test stale/missing values, held input focus, numeric readability and scenario provenance. |
| D · Settings index, Accounts, Categories, Rules | `sections/SettingsPage.*` | Use one row per destination with actionable status. Put edit/create on named screens or accessible short dialogs. Put archive and rule reorder in actions menus. Keep wider tables for comparable columns. Test long items, active/archive states, confirmation and rule preview at 375 XL. |
| D · Data, Sync and AI providers | `settings/DataManagementPanel.*`, `sync/SyncPanel.*`, `SyncConflictDialog.tsx`, `settings/AiProvidersPanel.tsx` | Separate download, verified restore and import history. Present Off, connecting, connected, error and conflict states as explicit labeled states. Keep API keys isolated. Test with fixtures and no real account, provide focus return, and verify consent and the destructive boundary. |
| D · Appearance and Ask | `theme/AppearancePanel.*`, `assistant/AssistantRoute.tsx`, `AssistantPage.*`, `AssistantSetup.*` | Make the appearance sample reflect working screens. Keep accent choice and adjustable type. Offer a built-in mode clearly, with separate optional provider setup and source links. Verify provider-off path and explicit permission before any remote query. |
| E · State and component coverage | `src/app/App.tsx`, `src/app/store/StoreProvider.tsx`, `src/app/pwa/PwaStatus.*`, shared States and component lab | Screenshot initial load/skeleton, empty with action, recoverable error, unsupported platform, second tab, offline, settings errors and destructive confirmations. Check names, recovery and keyboard focus. |

## Layout sketches

Phone core surfaces, 16px edges. Money and labels move to full-width rows when needed.

```text
HOME                        ACTIVITY                    ADD
November 2026       [v]     Activity             [+]    [Close]  Add transaction
Left to spend               [Search] [Filters]          Expense | Income | Transfer
$1,240.00                   Today                       Amount
[View budget]               Market          -$28.40    $0.00
Review captured spending    Groceries · Checking       [Category       v]
Recent activity     [All]   Yesterday                   [Account        v]
Market          -$28.40     Pay                     …   [Date]   [Note]
…                           …                           Optional: split / receipt
Home Activity Budget More  Home Activity Budget More   [Save transaction]
```

Desktop, statement-width content and persistent shell.

```text
Meridian          Overview                           [ Nov 2026 v ]
Overview          Left to spend                      [Add transaction]
Activity          $1,240.00
Budget            Remaining plan         | Spending to watch
                  [view budget]           | Category      Remaining
Planning          ————————————————————————————————————————————————
Analysis          Recent Activity                            View all
                  Date        Merchant          Account        Amount
Settings / Ask    17 Nov      Market            Checking      -$28.40
```

## Measurable visual gates

1. Record the exact commit/build, seed and viewport for every reference. Lock a named month and browser font version. Capture every route at 375×812, 768×1024 and 1440×1000, and reflow boundary tests at 320, 390, 767/768 and 1023/1024 CSS px. Minimum representative state coverage includes populated, zero, archived, empty, invalid, loading and overlay; add XL, 200% browser zoom and actual Android 1.3× and 2.0× system fonts on critical flows. Store named screen evidence beside PR review or CI artifacts.
2. Require zero unintended document or control-region horizontal overflow. Explicitly named two-dimensional scrolling regions are allowed if actions remain reachable and there is a phone alternative. Require no occluded or clipped controls, no silent truncation of complete monetary values, and no focus hidden by fixed chrome.
3. Require 48px phone and 44px standard pointer controls by computed effective target, using an approved and tested policy for dense grid controls. Require 8:1 applicable visible text contrast and WCAG 2.2 AA, including 3:1 essential boundaries and focus. Test keyboard-only, TalkBack, system Back and at least one screen-reader desktop traversal. No status conveyed by color alone. [WCAG 2.2](https://www.w3.org/TR/WCAG22/)
4. Baselines use Playwright's same browser/OS/font versions, deterministic fixtures and disabled motion. Start with threshold 0.15 per pixel and max differing pixel ratio 0.005 for stable cases, then calibrate repeatability. Any intentional baseline update includes a reviewed before/after diff. Masks are limited to documented legitimate volatility and cannot cover controls or amounts. Screenshots complement semantic assertions.
5. Add a token allowlist and a deprecated import/class list. Fail on raw implemented colors outside token/generated native boundary files, replaced component imports, or unnamed responsive exceptions. Update specimen and usage docs with shared changes. Remove old declarations after last consumer migration. Preserve existing invariant tests and add or strengthen coverage for each behavior change.
6. Review first versus second visual priority, page-leading action, and next drill on each approved comp. Run five formative tasks with representative users, including the owner at their preferred scale. Target four of five users completing each core task without intervention, including log spending, find Budget and explain a balance. This is an acceptance target, not existing research.
7. Run Node 24 `npm run typecheck`, `npx vitest run`, `npm run build` and `npm run test:e2e` during implementation. Add cross-browser runs and Android release smoke outcomes. Require owner/lead visual approval and API/diff review before declaring a stage complete. App telemetry is unnecessary for these checks.

The sign-off checklist is part of the task brief for future agents and reviewers. Baseline failure points to a screen and state. Token and deprecation failures point to a source location. Design review decides whether an intentional visual change should replace a reference. This closes the path where functional tests pass while a new page brings back small controls, duplicate cards or undocumented styles.
