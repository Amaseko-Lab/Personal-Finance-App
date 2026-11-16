# Android UI/UX audit and redesign proposal

Date: 2026-11-16. Reviewed checkout: `dbf4ca4` (`Merge pull request #135 from Amaseko-Lab/batch/22-mari-bank-capture`).

## Purpose

The owner's feedback is that much of the interface looks awkward and dated,
particularly the month selector and Settings, and that increasing text size
causes bugs. This report records those concerns, the problems reproduced in
the current checkout, and a proposed direction for improving them.

The main problem is inconsistent component and layout design. Navy surfaces,
mint accents and larger typography sit alongside tiny controls, compressed
tables and fragmented headers. A palette change alone will not resolve this.
The app needs coherent phone layouts that remain usable when text grows.

This is a review and proposal, not an approved implementation stage. No app
code, financial semantics, dependencies, schema or backup format were changed.

## Evidence and limits

- Inspected the running local Vite **development build** in desktop Chrome
  with phone viewport overrides: 375 × 812 and 412 × 915 CSS pixels.
- Used existing synthetic `history` seed data, including four accounts and
  a net worth of `$36,405.00`. No personal financial data was needed.
- Visually inspected Home, transaction entry, Budget, More and Ask at Medium;
  Settings index and Appearance at Medium; Accounts, Home, the open month
  picker and Budget at Extra large. This is a focused audit, not every route
  at every size.
- Measured rendered control dimensions and scroll widths through the DOM.
  Read the corresponding component and CSS sources.
- Extra large was selected through Settings → Appearance → Text size, then
  restored to the original Medium setting. The viewport override was reset.
- Screenshots were inspected during the session but are not bundled with
  this document. Measurements and reproduction steps are recorded below.
- No Android device, emulator, APK, TalkBack, software keyboard, system font
  scaling, predictive Back, camera or native notification-permission flow
  was exercised. Those remain separate verification work.
- No fresh contrast measurement, full accessibility audit, production-build
  check or full regression suite was performed. This is a documentation task.

Evidence labels below distinguish **reproduced**, **source-confirmed** and
**design judgment**. Priorities describe proposed work order, not security
severity or the repository's P0/P1 code-review classification.

## Findings at a glance

| ID | Area | Finding | Evidence | Priority |
|---|---|---|---|---|
| A01 | Text scaling | A normal money amount breaks across lines in the header | Reproduced | First |
| A02 | Shared controls | Text grows inside controls that remain 26–32px tall | Reproduced + source | First |
| A03 | Settings | Accounts actions extend beyond the visible table at Extra large | Reproduced | First |
| A04 | Month navigation | Fragmented appearance and inconsistent touch sizes | Reproduced + design judgment | Next |
| A05 | Settings | Desktop-style forms and tables undermine the phone experience | Reproduced + design judgment | Next |
| A06 | Shell | Repeated financial summary crowds unrelated screens | Reproduced + design judgment | Next |
| A07 | Text preferences | Some prominent text ignores the chosen scale | Reproduced/source-confirmed | Next |
| A08 | Transaction entry | Unsaved input disappears on navigation | Reproduced | First |
| A09 | Transaction entry | Too much scrolling before the save action | Reproduced + design judgment | Next |
| A10 | Money presentation | Incoming transfers look like income on Home | Reproduced + source | Next |

## A01 — Enlarged text breaks a money amount

At 375px and Extra large, the summary rail renders `$36,405.00` as
`$36,405.0` followed by `0` on another line. This is a financial-readability
defect even though the document itself does not scroll horizontally.

**Reproduce:** open Settings with the history seed, choose Appearance → Extra
large, then open Accounts. Inspect Net worth above the page title.

**Cause:** the phone rail forces three equal columns. Its `.num` rule overrides
MoneyText's normal unbroken presentation using `white-space: normal !important`
and `overflow-wrap: anywhere`.

**Source:** `src/app/shell/TelemetryRail.css`, phone media query.

**Recommendation:** let the summary reflow into fewer columns or stacked rows
when its content needs room. Consider removing it from Settings altogether
(A06). Preserve the exact, complete amount; don't solve this by shrinking text
against the person's preference or rounding it.

**Done when:** representative negative and positive amounts, currency labels
and long values remain readable at every supported text size. No digit,
decimal fraction or currency marker breaks into an ambiguous fragment.

## A02 — Shared controls retain desktop dimensions

At 375px, transaction fields measured **32px high**, while the Single/Transfer
buttons measured **26px**. At Extra large, Accounts inputs still measured
**32px**, with **18.6px** text; Edit/Archive buttons stayed **26px** high.

The design already specifies 48px phone targets, but these shared controls do
not consistently use that token. The result is the visual mismatch the owner
describes: large headings and body text beside small, compressed controls.

**Sources:** `src/components/ui/Field.css` (`height: 32px`),
`src/components/ui/Button.css` (32px medium, 26px small, `white-space: nowrap`),
`src/app/transactions/TransactionForm.tsx`, and
`src/app/sections/SettingsPage.tsx`.

**Recommendation:** make phone control sizing consistent in the shared
primitives. Use minimum heights with content padding so controls can grow;
allow long button labels to wrap where needed. Verify effective hit areas,
not only icon dimensions. Retain compact desktop variants where appropriate.

**Done when:** form fields, segmented choices, pagination, month arrows and
Settings actions meet the app's 48px phone target without text clipping or
overlapping controls at Extra large. Avoid per-page patches that leave the
same primitive broken elsewhere.

## A03 — Accounts hides actions beyond its visible width

At 375px and Extra large, the Accounts table wrapper had **333px** of visible
width and **393px** of scrollable content. The action column was partially
outside the visible area. Names wrapped while Edit/Archive controls remained
compressed. The outer document did not overflow, so a document-width-only
test would miss the problem.

**Reproduce:** Settings → Appearance → Extra large → back to Settings →
Accounts. Inspect Checking, Credit Card and Old Savings and their actions.

**Sources:** `src/app/sections/SettingsPage.tsx`,
`src/app/sections/SettingsPage.css`, `src/components/ui/Table.css`.
Accounts uses the shared `meridian-table` classes. The stacking rules for
`.settings-table` in Settings CSS do not apply to that shared table.

**Recommendation:** use a phone list with each account's name, type and status
together. Make editing accessible from the row or a clear action; place
secondary actions in an accessible menu or detail view. Keep the desktop table.

**Done when:** every account and its actions are reachable without sideways
scrolling, including archived accounts, long names and Extra large text.
Apply the same inspection to Categories and Rules; their equivalent failures
are candidates to verify, not reproduced findings in this audit.

## A04 — Month selection looks fragmented

On Home, a large `November 2026` heading wraps across two lines, while the
actual picker is a separate small `2026 ⌄` control. It looks like a year
selector even though it opens month selection. On Budget, previous/next
arrows, the month label and a separate “This month” action lack a unified
visual treatment. The arrows resemble miniature legacy buttons.

At 375px and Extra large on Budget, previous/next month measured about
**32 × 26px**, the central picker was **48px high**, and “This month” was
**26px high**. Inside the open month sheet, the year arrows and month choices
were **48px high**. The sheet already has a better touch-size foundation than
the header that opens it.

**Sources:** `src/components/ui/MonthNav.tsx`, `MonthNav.css`,
`MonthPickerSheet.css`; `src/app/overview/MobileHome.tsx` and `MobileHome.css`.
The phone sizing override covers the trigger and sheet buttons but not all
outer month-navigation buttons.

**Proposed direction:** one coherent month control with previous/next actions
flanking a clearly interactive full month-and-year label and chevron. On Home,
make the displayed month itself the obvious entry point. Keep the existing
month sheet, selected/current distinctions, focus return and accessible names.
Subordinate “This month”; avoid showing the same year twice without purpose.

**Done when:** Home, Budget and other month-addressable pages share the same
interaction language. Long month names and Extra large text reflow without
tiny arrows, clipped text or overlap. The full current month is clear before
opening the selector.

## A05 — Settings needs a phone layout pass

The Settings index has useful full-width rows, but its hierarchy is flat:
accounts, categories, rules, backups, sync, AI and appearance all have the same
weight. Descriptions make the list long; Appearance falls below the initial
viewport at 375px. The global summary above it consumes additional space.

The Accounts detail page then changes visual language to a narrow creation
form followed by a compressed management table. In the inspected layout the
name and type fields occupy different widths, and the create action is a
small button. This reads like an administration page rather than a finished
phone settings screen. Appearance is more coherent, with full option targets
and clear selected states; retain those strengths.

There is also a small source-confirmed copy mismatch: the index describes
Appearance as “Theme, accent colour and text size”, but the app is dark-only
and Appearance offers no theme choice.

**Sources:** `src/app/sections/SettingsPage.tsx` and `SettingsPage.css`,
`src/app/theme/AppearancePanel.tsx` and `AppearancePanel.css`.

**Proposed direction:**

- Group existing settings by purpose, for example Personalisation, Money
  organisation, and Data & connections. These names/groupings are proposals.
- Retain useful backup/sync status in the index, with concise supporting copy.
- Use a consistent detail-page header and back affordance, aligned controls,
  full-width phone forms and readable management lists.
- Consider opening Add/Edit in a focused detail view instead of placing an
  always-open creation form above every list.
- Keep restore warnings and security explanations intact. Inspect Data, Sync,
  AI providers, Categories and Rules visually before prescribing their final
  layouts; this audit did not run those detail pages.

**Done when:** Settings feels like one component family at Medium and Extra
large, and each detail page has clear hierarchy and usable actions. Existing
settings remain discoverable. No feature is removed for visual simplicity.

## A06 — The shell competes with the task

Home, Transactions, Budget, Ask and Settings all show the three-figure summary
and month caption. On Home, “Left to spend” repeats immediately in the main
card. On Settings and transaction entry, these figures push down the controls
the person came to use. The branding bar, summary, caption, large page title
and actions create too many layers before useful content.

**Source:** `src/app/shell/AppShell.tsx` renders `ShellTelemetry` for ordinary
routes; `TelemetryRail.css` defines its phone layout.

**Recommendation:** keep financial summaries where they aid a decision. Give
Settings and focused entry screens compact task headers; consider a compact
summary on analytical screens. Choose the exact route policy during design.

**Done when:** the first viewport communicates the page's task and exposes a
useful action without repeated financial summaries dominating the hierarchy.

## A07 — Text-size support is inconsistent

At Extra large, bottom-navigation labels remain **14px**. This is explicitly
enforced by `font-size: min(var(--font-size-xs), 14px)` in `AppShell.css`.
The main Home amount also uses a fixed **48px** in `MobileHome.css`, bypassing
the text-size tokens. Some branding uses fixed sizes as well.

These are source-confirmed exceptions, not proof that every fixed size is a
bug. However, keeping navigation text small to make five items fit undermines
the preference for people who need larger labels. Absence of outer horizontal
overflow is not sufficient evidence that enlarged text is usable.

**Recommendation:** explicitly review which text should scale and design
reflow for it. Test bottom navigation at larger sizes instead of silently
capping it; retain icon-and-label navigation. Agree any necessary exceptions
with the owner. Do not reduce the preferred font size to pass layout checks.

**Done when:** text-size behavior is predictable, labels remain readable and
all exceptions have a documented accessibility rationale. App text size,
browser zoom and Android system font/display scaling are tested separately.

## A08 — Navigation silently discards a transaction draft

**Reproduced:** tap Add, enter `12.34` in Amount, tap Home, then tap Add again.
The amount is blank and no warning appeared. No transaction was saved.

**Sources:** `src/app/transactions/TransactionForm.tsx` holds input in local
component state; `src/app/shell/AppShell.tsx` keys the page by pathname.

**Recommendation:** retain the in-progress draft across navigation and offer
an explicit Discard action, or warn before abandoning edits. Choose retention
duration and whether drafts survive restart before implementation; persistent
draft storage needs a deliberate design decision.

**Done when:** accidental tab changes cannot silently lose typed work, while
successful save and explicit discard clear the appropriate draft. Verify add,
edit, transfer, split, receipt handoff and Android Back paths independently.

## A09 — Quick entry is a long form

Add opens an inline form beneath Transactions and the summary rail. It begins
with mode, Account and Date; Amount appears later. Save follows Type,
Category, Status, Memo and supporting text. At 375px the first viewport does
not contain the save action even before a software keyboard is present.

**Sources:** `src/app/transactions/TransactionForm.tsx`, `TransactionForm.css`,
`AddTyping.css`, `TransactionsPage.tsx`.

**Recommendation:** explore a focused phone entry layout led by Amount and
merchant/description, with sensible defaults and optional details disclosed
progressively. Keep the main save action reachable above the keyboard and
respect gesture-navigation insets. Preserve transfer/split semantics and
validation. Keyboard overlap itself was not tested in this session.

**Done when:** a typical purchase can be entered with little scrolling, errors
are visible near the relevant field, and the main action remains reachable
on a short phone with the keyboard open.

## A10 — Incoming transfers use the income colour

Home's Recent list showed the incoming `$500.00` transfer in green. The source
chooses `positive` for every non-negative amount, independent of transaction
kind. That makes movement between accounts resemble income, contrary to the
design brief's reservation of green for income and gains.

**Source:** `src/app/overview/MobileHome.tsx`, recent transaction `MoneyText`.

**Recommendation:** present transfers neutrally with a clear transfer label
or direction. Correct presentation without changing ledger amounts or signs.

**Done when:** transfer legs, income, expenses and refunds have deliberate,
tested presentation, and meaning remains clear without relying on colour.

## Proposed delivery order

1. **Shared sizing and text reflow:** A01–A03. Fix primitives and the summary
   layout, then verify their consumers. Address A08 draft loss as a bounded
   behavior change with regression coverage.
2. **Month selector and phone headers:** A04 and A06. Review a coherent visual
   proposal before applying it across pages.
3. **Settings redesign:** A05 and A07, including a visual pass over the detail
   pages not exercised here. Prioritise the owner's enlarged-text use case.
4. **Daily transaction flow:** A09 and A10, with native keyboard and Back
   verification alongside the browser checks.

These are candidate batches, not authorization to implement or change the
roadmap. Keep the approved dark-only direction, self-hosted fonts, accent
choices, exact money, privacy controls and shared accessibility behavior.
Avoid adding a UI dependency to solve sizing and layout issues.

## Verification required before calling the work complete

| Dimension | Required coverage |
|---|---|
| Phone layout | 375px and 412px portrait, plus a short-height/landscape case |
| Text | Small, Medium, Large, Extra large; browser zoom and Android system scaling separately |
| Content | Long account/category/payee names, negative and large exact amounts, archived rows, empty/populated/error states |
| Navigation | Bottom bar, month picker, More, route changes, preserved drafts and filters |
| Native Android | Gesture and button Back, keyboard show/hide, focus visibility, gesture insets, return from OS settings |
| Accessibility | TalkBack names/order, keyboard focus and return, touch hit areas, contrast and reduced motion |
| Build | Production web build and a freshly built APK; dev-only inspection is insufficient |

For large-text checks, inspect internal scroll regions and action visibility,
not just `document.scrollWidth`. Add meaningful regression coverage for
behavior changes and the actual layout failures. Do not accept smaller text,
hidden actions, rounded money or clipped labels as a fix.

## Relationship to existing design documents

- [UX_RULES.md](UX_RULES.md) remains the interaction/accessibility foundation.
- [Design round 3](../roadmap/DESIGN_ROUND_3_REDESIGN.md) establishes the
  dark-only direction, low-vision requirements, text preferences and phone
  target sizes. It supersedes older light-theme guidance.
- [The October audit](AUDIT_2026-10-25.md) is historical evidence from a
  different baseline. Completion of its work does not establish that these
  newly observed issues are resolved.
- [Android app notes](../ANDROID_APP.md) describe the native capture, sync and
  permission flows that must be preserved and checked on-device.

The older audit described 48px mobile targets as resolved. The current
measurements show that this is not true for all shared controls. Likewise,
the present theme can be consistent in colour while still needing a substantial
layout and interaction redesign. The owner's dissatisfaction should be treated
as design input, not dismissed because earlier design batches were closed.
