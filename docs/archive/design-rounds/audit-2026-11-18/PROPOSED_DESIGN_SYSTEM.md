> Screenshots removed on 2026-12-02 to shrink the repo; they remain in git history at commit edfabac.

# Proposed design system

## Direction

**Account ledger** gives each screen a title, a period or scope, and one lead amount or task. Aligned figures and thin horizontal rules make the app recognizable across the ledger, budget and long-range views. The signature is a consistent **View transactions** link or equivalent detail action immediately beneath a financial total where the underlying transactions exist. A projection leads to assumptions and its yearly values. A derived value earns its space by helping the person trace it.

| Direction | Composition | Benefit | Cost |
|---|---|---|---|
| **Account ledger** (recommended) | Dark blue-gray page, warm text, quiet brass action accent. Edge-aligned columns and ruled accounts. An exact value with one clear way to inspect it. | Serves routine entry and review, scales to wide data tables, strengthens trust and produces useful space without equal-weight cards. | Requires disciplined row, summary and drill-down primitives and explicit chart exceptions. |
| **Balance timeline** | Full-width event line with balances and milestones. Larger plot above a stream of dated events. Period controls live near the time axis. | Strong for net worth and forecasting. A natural way to show change and context. | A timeline competes with exact budget assignments and daily entry. Extra-large text and narrow screens make chart interaction expensive. |
| **Monthly check-in** | Ordered monthly workflow with a prominent remaining-to-spend figure, reminders and task groups. Calm near-black frame and larger blocks. | Clear starting point for newcomers; fast decisions when a month is actively managed. | Workflows can overwhelm people who mainly use the ledger or investments. Large blocks risk returning to the card hierarchy problem. |

The recommendation borrows category-first budgeting and explicit allocation from [Actual Budget](https://actualbudget.org/docs/getting-started/envelope-budgeting/) and baseline-versus-scenario comparison with a change summary from [ProjectionLab](https://cdn.projectionlab.com/help/using-what-if). It uses Meridian’s own visual language and preserves its transaction and projection semantics. It uses Android’s [48dp target guidance](https://developer.android.com/guide/topics/ui/accessibility/apps#use-large-simple-controls). The canned UI/UX Pro Max recommendation favored glass and a handwritten display font, which would obscure the ledger’s hierarchy and precision.

## Tokens

Dark theme remains the supported theme. The existing user accent selection and persisted text sizes remain part of the contract. Treat the brass default as a proposed change for approval and keep the capability to select the other accents. Every supported preset goes through contrast, active state, focus and semantic-independence checks before release.

| Role | Value | Use |
|---|---|---|
| Page | `#12171B` | Main canvas and readable ink on a filled action |
| Raised | `#1D252B` | Menus, sheets, field backgrounds, selected areas |
| Ink / secondary | `#F6F2E9` / `#C9C3B8` | Primary data/labels and supporting copy |
| Rule / control edge | `#38444D` / `#6C7A83` | Subtle grouping rule; explicit control boundary where needed |
| Accent / on accent | `#F5D389` / `#12171B` | Primary action and selected marker with a shape or underline |
| Focus / information | `#B9DDF5` | 2px outline plus 2px offset; use inset outline when clipped by a container |
| Positive / negative | `#ADEBC3` / `#FFBCC2` | Signed financial values and semantic status, paired with a sign, icon or label |
| Attention | `#F5D389` | Text/icon and explicit state, e.g. “Over by $50.00” |
| Data series | `#F7EBD2`, `#A8D9F4`, `#D0C3FF`, `#91E7C1` | Stable named series, with line styles, patterns or direct labels |

Calculated on Raised: Ink 13.90:1, secondary 8.86:1, positive 11.43:1, negative 9.78:1, attention 10.77:1, focus 10.89:1, control edge 3.51:1. Filled accent with Page ink reaches 12.51:1. Test all actually rendered pairs including disabled, inverse, tinted and selected states. Decorative rules have no control-boundary role. Use surface, outline and text to communicate states. Reserve the main accent fill for the primary decision.

## Type, space and grid

- Use the self-hosted **Plus Jakarta Sans** already in the application. Keep tabular lining figures and right alignment for comparable amounts. Text and an amount may flow onto separate lines as units. Give the complete amount a full-width row whenever label plus amount cannot fit. Keep sign, currency and decimal group together.
- At Medium, use 17/25px body, 14/20px supporting text, 24/31px section headings, 32/40px page titles, and 40/48px leading figures on phone or 48/56px at wide widths. Use 400 for body, 600 for section labels and row values, and 700 for the leading title or amount. Size and vertical spacing establish hierarchy. Treat these as type roles that scale with the saved preference. Verify the 14px floor at Small and readable navigation at Extra large.
- Use the 4px scale `4, 8, 12, 16, 24, 32, 40, 48, 64`. Keep 8px between related items, 16–24px between row groups and 32–40px between independent sections. Use a common left edge for title, lead figure and rows.
- At ≤767px use a single flow, 16px sides, and safe-area padding. At 768–1023px use 24px gutters with an icon rail and a clear in-content heading. At ≥1024px use a labeled sidebar and a 12-column, 24px-gap content grid. Cap the overall content near 1200px. Use up to eight columns for ledgers/graphs and four for adjacent context where both columns fit at Extra large. Constrain long passages to roughly 65–72 characters per line. Verify 1023/1024 and 1279/1280 where individual layouts change.
- Use radii 0px for rules and normal rows, 6px for buttons and fields, 10px for dialogs/sheets and 999px for dot marks. Panels and row groups can have no outer border. Use one elevation for floating menus or dialogs, with a quiet shadow and a strong edge.
- Use the existing Lucide family at 20–22px with consistent stroke and optical alignment. Ward against duplicate Close/Back icons through accessible labels and predictable placement. Use text beside icons for unfamiliar actions, and reserve icon-only actions for spatially stable controls.

## Shared component contracts

| Primitive / pattern | Design and behaviour |
|---|---|
| PageHeader and PeriodControl | Use a leading Back slot where applicable, a flexible title column and a trailing action slot. Reserve consistent header geometry when Add is absent. A separate aligned period row appears only when data is period-scoped. Pin Previous and Next to fixed hit columns around a flexible month label. Keep placement, names, disabled behaviour and hit areas consistent across routes. Keep report range selection as a separate, subordinate scope. |
| Button, IconButton, Field, Select | Phone 48 × 48 CSS px minimum (Android verifies 48dp). Use min-size and internal padding, permit long labels to wrap, and identify the interactive edge. Wide dense variant only when focus, spacing and target rules hold. Filled primary, quiet outlined secondary and explicitly named destructive actions. |
| Summary, MoneyRow, Section | One lead figure and date/unit, source drill immediately below. Shared alignment of status, exact value and action. Borderless rows on phone with 56px minimum when tappable. Use columns and semantic tables for comparable figures at wide widths. |
| Chart + Exact values | Chart communicates shape; a visible `View values` disclosure opens exact labeled data. Use real labels and axis units, recognizable patterns for refunds/forecast, accessible summaries, and full-sized period controls outside dense phone plots. |
| Status, EmptyState, Error and loading | One line of meaning and one contextual action. Place help with the control it supports. Loading skeleton preserves the page’s layout; errors explain recovery. Use semantic text and icon together, with developer details below a disclosure where needed. |
| Dialog, Sheet, Menu | Shared close/focus contract. Input and CTA remain reachable with keyboard and safe areas; visibly mark the action that closes. Restore focus and state. Android Back consumes the topmost transient state; the IME’s native dismissal takes precedence. |
| Navigation | Keep five phone destinations. Treat Add as the primary task, keep More as an accessible sheet, and pair position with icon+label. Wide sidebar keeps route anchors and collapsible mode. Visually position Ask in relation to its task without losing keyboard access. |

## Motion and platform

Use 120–180ms opacity/transform for entering and dismissing an overlay, with reduced-motion zero movement. Period paging and ordinary row navigation respond immediately. Prefer the installed Android keyboard and system routes for camera, permissions and file picking. Blend status/navigation system bars with the dark theme where Android allows it, measure inset behavior, and test portrait, narrower geometry and landscape. Light theme stays outside this proposal unless the owner changes the theme decision.
