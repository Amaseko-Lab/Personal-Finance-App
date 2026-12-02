# Design round 3: the dark redesign

The brief for implementing the Claude Design board "Meridian Dashboard
Redesign" (owner: Klive, 2026-10-18). Read this before touching any UI for
this round. Rules in [AGENTS.md](../../../AGENTS.md) and
[UX_RULES.md](../../design/UX_RULES.md) still apply unless this brief says
otherwise.

## Source of truth

The board is the visual spec. Open it from the owner's Claude artifacts
gallery ("Meridian Dashboard Redesign"). Artboards that are final for this
round:

| Artboard | What it specifies |
|---|---|
| Foundations and accent colours | Every token value below, the five accent options, type scale, meters, buttons, rows |
| Web dashboard | Overview at 1440px and the shared web shell (sidebar, telemetry rail, page header) |
| Web budget | The Budget page rebuild (round 2 item 1) |
| Web settings | Settings › Appearance with accent and text size |
| Mobile home, Mobile home scrolled | Android / under 768px home |
| Mobile activity, Mobile add by typing | Mobile nav and amount colours |

The other artboards (Transactions, Goals, Plan, Reports, Investments, scan
screens, assistant, month picker) show layout and content intent only.
Their styling predates Foundations; build them from the tokens, not from
their hard-coded values.

## Decisions already made

1. **Direction changes from "The Instrument" to the dark navy and mint world
   on the board.** The owner approved this. It replaces the warm paper look,
   the 14px dense base and the 3/6/10px radii. PRODUCT.md principle 2
   ("calm") still holds: one accent, muted category colours, flat panels.
2. **Meridian is dark only (owner decision, 2026-10-18).** There is no light
   theme. Make the dark values the only values in `tokens.css` (drop the
   light block and the `prefers-color-scheme` / `data-theme` branches), set
   `color-scheme: dark`, and remove the Theme control from Settings ›
   Appearance and `src/app/theme/theme.ts`'s light/system options. Tests that
   only cover switching to light or following the OS theme are removed on
   purpose with the feature; say so in the PR. No other test changes.
3. **The person chooses the accent colour** (new feature, details below).
4. **Larger text and stronger contrast.** Base text goes from 14px to 17px;
   nothing renders under 14px. The owner has low vision, so every text colour
   is at least 8:1 on its background (well above WCAG AA).
5. **Web is for depth, Android is for on-the-go.** Same data, different
   first screens (see Screens).

## Tokens: change values, not components

Components already read `src/design-system/tokens.css`. Change the dark
values there; add the new tokens; leave component CSS alone unless a value
is hard-coded.

| Token | New dark value | Notes |
|---|---|---|
| `--c-page` | `#090C14` | |
| `--c-surface-inset` | `#0D1220` | sidebar, insets, segmented-control track |
| `--c-surface` | `#111723` | panels |
| `--c-surface-raised` | `#1A2235` | hover, menus, callouts |
| `--c-surface-hover` | `#1A2235` | |
| `--c-surface-selected` | `var(--c-accent-soft)` | active nav |
| `--c-border` | `#1E283D` | |
| `--c-border-strong` | `#2A3550` | inputs, secondary buttons |
| `--c-text` | `#F4F6FB` | 16.6:1 on panel |
| `--c-text-muted` | `#C3CBDC` | 11.0:1 (raised for low vision, owner request) |
| `--c-text-faint` | `#A9B3C9` | 8.5:1, the floor for any text; never go below 8:1 for text |
| `--c-accent` | per accent option | see next table |
| `--c-accent-text` | same as `--c-accent` | all options pass AA as text on panels |
| `--c-accent-soft` | accent at 14% alpha (Iris 16%) | |
| `--c-accent-line` (new) | accent at 45% alpha | outlined accent cards |
| `--c-on-accent` | `#090C14` | 8.2:1 or better on every option |
| `--c-focus` | `var(--c-accent)` | 3px outline, 2px offset |
| `--c-positive` | `#7EE08F` | income and gains only |
| `--c-negative` | `#FF7A85` | over budget, losses, errors |
| `--c-attention` | `#FFB84D` | 90% used, needs a category, sync paused |
| `--c-series-1` to `-5` | `#8E9BE0` `#C9A27A` `#6FB3C8` `#C98FB0` `#9DB07A` | categories, fixed order |
| `--c-series-other` | `#66708A` | marks only, never text |
| new `--c-meter` | `#8E9BB8` | budget meter fill under 90% |

Accent options (dark):

| Key | Name | `--c-accent` |
|---|---|---|
| `mint` (default) | Mint | `#3EF0C4` |
| `sky` | Sky | `#5CCBFF` |
| `iris` | Iris | `#A99BFF` |
| `rose` | Rose | `#FF8AD0` |
| `lime` | Lime | `#C6F36B` |

Type and shape:

| Token | New value |
|---|---|
| `--font-ui` | `"Plus Jakarta Sans", system-ui, sans-serif` |
| new `--font-display` | `"Sora", "Plus Jakarta Sans", sans-serif` (page titles, lead figures) |
| `--font-size-xs` / `sm` / `md` / `lg` | 14 / 15 / 17 / 19px |
| `--font-size-title` | 36px (page title) |
| `--font-size-xl` | 52px (lead figure); add 28px figure and 21px section sizes |
| `--radius-sm` / `md` / `lg` | 10 / 14 / 20px |
| `--row-height` / `--row-height-relaxed` | 52 / 64px |
| `--tap-target` | 48px under 768px, 44px above |
| `global.css` body size | 17px (was 14px) |

**Fonts must be self-hosted.** The board loads Google Fonts; the app must
not (AGENTS.md: no new network hosts, CSP in `src/security/headers.ts`).
Put the woff2 files for Plus Jakarta Sans (400/500/600/700) and Sora
(600/700) under `public/fonts/`, add `@font-face` with `font-display: swap`,
and keep `font-variant-numeric: tabular-nums` on every amount. Both are SIL
OFL; add the licence files next to them. Adding font files is a new asset,
not a dependency, but confirm with the owner if in doubt.

## Colour rules (these change meaning, so test them)

- Accent marks: the one primary button per screen, the selected nav item,
  focus rings, links, goal progress and the net worth line. Never money
  direction, warnings or categories.
- Spending shows in `--c-text` with a leading minus (`MoneyText` tone
  `neutral`, which is already its default). Only income and gains use
  `--c-positive`. The old board showed every expense in red; that is gone.
- Net worth's headline number is neutral even when negative. The change
  beside it carries the colour and an arrow icon.
- Budget meters: `--c-meter` under 90% used, `--c-attention` from 90%,
  `--c-negative` when over. Text beside the meter uses the same colour and
  says "38 left" or "54 over".
- Colour is never alone: always a sign, arrow or icon (UX_RULES §1).

## New feature: accent colour preference

Model it on `src/app/theme/theme.ts`.

- `src/app/theme/accent.ts`: `AccentPreference = 'mint' | 'sky' | 'iris' |
  'rose' | 'lime'`, key `meridian.accent.v1`, default `mint`, read / save /
  apply. Apply sets `data-accent` on `<html>`; `mint` removes it.
- `tokens.css`: `:root[data-accent='sky'] { --c-accent: …; --c-accent-soft:
  …; --c-accent-line: …; }` and so on (dark only, see Decisions).
- Apply it before first paint, the same way the theme is applied, so there
  is no flash of mint.
- `AppearancePanel.tsx`: a radio group (real `<input type="radio">` or
  `role="radio"` buttons with `aria-checked`) with a swatch, the name and a
  check icon on the selected one; a small live preview (nav pill, primary
  button, goal meter, a positive amount). Copy: "Colours buttons, links, the
  selected page and goal progress. Money colours stay the same so numbers
  keep their meaning." and "Saved on this device."
- Device-only, like the theme. Not in backups or sync. No schema change.
- Tests: unit tests for read/save/apply and the invalid-value fallback;
  an E2E that picks Sky, reloads, and finds the attribute still set; axe on
  Settings.

## New feature: text size preference (approved 2026-10-18)

Settings › Appearance › Text size: Small, Medium (default), Large, Extra
large, giving a 15 / 17 / 19 / 21px body size. See the Settings artboard.

- `src/app/theme/text-size.ts`, same pattern as `accent.ts`: key
  `meridian.textsize.v1`, default `m`, applied before first paint as
  `data-text-size` on `<html>`.
- `tokens.css`: one `--font-scale` (0.88 / 1 / 1.12 / 1.24) that every
  `--font-size-*` token multiplies, so the whole type ladder scales
  together. Spacing, radii and touch targets do not scale.
- The four options are a radio group; each option's label renders at its
  own size, with one preview line under it that updates live.
- Floor: even at Small nothing renders under 14px.
- Device-only, not in backups or sync, no schema change.
- Tests: unit tests like the accent's; an E2E that picks Extra large,
  reloads and checks the attribute; at Extra large and 375px there is no
  horizontal scroll on any route, and the mobile bottom bar labels still
  fit.

## Approved dependencies: headless primitives for the hard components

The owner approved these on 2026-10-18, so adding them does not need
another "stop and ask". Use shadcn/ui (ui.shadcn.com) as the **reference**
for structure, props and accessibility behaviour, but do **not** run the
shadcn CLI and do **not** add Tailwind: build each component as a thin
wrapper in `src/components/ui/`, styled with plain CSS and the design
tokens, like the existing components.

| Component | Package | Used for |
|---|---|---|
| Popover | `@radix-ui/react-popover` | `MonthNav` month grid on web |
| Dropdown menu | `@radix-ui/react-dropdown-menu` | Ledger "More" menu, Budget "Unspent money" row menu |
| Select | `@radix-ui/react-select` | Styled selects where a native `<select>` is not good enough |
| Tooltip | `@radix-ui/react-tooltip` | Icon-only buttons and chart points on web |
| Drawer (bottom sheet) | `vaul` | Mobile month picker sheet, More sheet, add and scan sheets |
| Toasts | `sonner` | Only if it keeps every current Toast behaviour (Undo, live region, dismiss rules) and the existing toast tests pass unchanged; otherwise keep the current `Toast` |

Rules:

- Keep the existing `Button`, `Field`, `Table`, `Meter`, `Readout`,
  `MonthNav` API, `Dialog` and `ConfirmDialog`. Swap a component's
  internals to a primitive only where this table says so; callers and tests
  should not change.
- Pin exact versions, add each to `docs/SECURITY_PRIVACY_REVIEW.md`'s
  dependency list, and confirm none of them makes a network request (no CSP
  change should be needed).
- Popovers scale in from their trigger (`transform-origin` from the
  primitive), sheets slide from the bottom with the drawer curve, both
  under 300ms, both reduced to a fade under `prefers-reduced-motion`.
- Check the production bundle size before and after, and note the change
  in the PR.
- Anything not on this list still needs the owner's approval.

## Screens

### Shell (web, 768px and up)

- Sidebar 256px: Overview, Transactions, Budget, Goals, Plan, then a
  divider, then Reports, Investments, Assistant, and Settings pinned at the
  bottom. This matches `PRIMARY_NAV` / `SECONDARY_NAV` in `nav.ts`; no IA
  change on web. The old board's highlighted "Ask Meridian" button is gone.
- Telemetry rail stays as one quiet text row (net worth, left to spend,
  cash flow), plus the sync state as an attention chip that links to
  Settings › Sync.
- Page header: 36px Sora title, one muted line under it, `MonthNav` on the
  right.
- **`MonthNav` (web):** previous and next arrows (disabled at the ends of
  the range) around a button showing "October 2026". The button opens a
  popover with a year stepper, a 3 by 4 month grid (selected month filled
  with accent, current month outlined), "This month" and "Close". Picking a
  month closes it. This replaces the old board's 84-step slider, which was
  hard to land on a month. The line under the page title reacts: "14 days
  left in the month", "A closed month. Figures are final." or "Nothing
  recorded yet. You can still plan this month." Escape closes the popover
  and focus returns to the button (the board cannot show this; build it).

### Overview (web)

Order, top to bottom. Every section already exists in
`src/app/overview/` (`DashboardSections.tsx`, `OverviewPage.tsx`), so this
is restyling and reordering, not new data.

1. Net worth (wide) beside This month (narrow).
   - Net worth: neutral headline, change chip, one sentence of context,
     6M / 1Y / All and Chart / Table toggles, line chart in accent with a
     soft fill.
   - This month: "Left to spend" as the lead figure with a per-day hint,
     one spent-of-budgeted meter, then Income / Spending / Cash flow rows,
     then the single most important budget problem as a callout with "See
     the purchases" and a quiet "Ask the assistant why".
2. Where the money went (composition bar plus ranked list with share and
   amount; each row drills to Transactions) beside Budget meters.
3. Recent transactions (wide, with the "2 transactions need a category"
   prompt) beside Accounts (with the Investments link).
4. Goals (linear meters in accent, status line, "At risk" in attention)
   beside the Plan snapshot.

The donut and the goal rings from the old board are replaced by the
composition bar and linear meters on purpose: easier to read at a glance
and consistent with the existing chart components.

### Budget (web)

This is round 2's P1 item 1 with the new look; keep every figure and drill
link identical to today.

- Readout row: Assigned, Spent, Left to spend, Ready to assign (accent).
- One table: Category (with series swatch), Assigned (plain numeric input,
  header carries the label, `aria-label="Assigned for Food"`), Spent (link to
  the filtered ledger), Left, Used meter with percent, Unspent money (the
  rollover policy as a row-end menu: Keep / Release / Move to goals), and a
  Total row.
- "Copy September" as a secondary button; the shared `MonthNav`.
- The red "Shopping is SGD 54 over" callout with **"Cover SGD 54 from Ready
  to assign"** is a new one-tap action, **approved by the owner
  (2026-10-18)**. It raises that category's assignment by exactly the
  overspent amount through the existing assignment command; no new money
  maths, no schema change.
  - Show it only when a category is over and Ready to assign is above zero.
    If Ready to assign is smaller than the overspend, the button says "Cover
    SGD X of SGD Y" and covers what is available.
  - Several overspent categories: one callout each, largest first, at most
    three, then "and N more".
  - After pressing, the row, the readout and Ready to assign update at once,
    and a toast says "Shopping raised to SGD 304. Undo". Undo puts the old
    assignment back.
  - Record it in `ai_log` only if the assistant triggers it.
  - Tests: unit tests for the amount (exact `Money`, including cents), the
    partial-cover case and Undo; an E2E that covers one category and checks
    every figure on Budget and on the Overview month panel.

### Settings

Appearance becomes its own section in the round 2 section nav, with
Accent colour and Text size (no Theme control; the app is dark only). Other sections keep their
content; restyle with tokens.

### Android and under 768px

The goal is a 5-second check and a 10-second add.

- **Bottom bar:** Home, Activity, Add (raised centre button), Ask, More.
  Budget, Goals, Plan, Reports, Investments and Settings live in More;
  Budget is also one tap away from the home "Budgets to watch" card and
  the "Full budget" row. This differs from `PRIMARY_NAV` on mobile, so add
  a separate `MOBILE_NAV` in `nav.ts` and keep deep links working.
- **Ask is a primary tab on mobile (owner decision, 2026-10-18).** This
  overrides the Stage 18 rule "the assistant is never primary" for mobile
  only; web keeps it in the secondary list. AI stays optional: when no
  provider is set up, the Ask tab opens a short setup screen (pick a
  provider in Settings › AI providers, nothing is sent until then) rather
  than hiding the tab. Update the comment in `nav.ts` and
  `docs/architecture/AI_ARCHITECTURE.md` to say so.
- **Add** opens add-by-typing. Its header has a "Scan a receipt instead"
  button that opens the scanner, and the scanner has "Type" to come back.
  The home screen has no extra Add / Scan buttons (the old board had three
  ways to add on one screen).
- **Month picker (mobile):** the button top right ("2026" with a chevron)
  opens a bottom sheet: year stepper, a 3 by 4 grid of months (selected
  month filled with accent, current month outlined), "This month" and
  "Close". Tapping the backdrop closes it. The page title shows the chosen
  month.
- **Home, first screen:** month title and month picker; Left to spend card
  (48px figure, per-day hint, meter); **Captured spending card** when the
  alert queue is not empty ("2 card purchases to confirm", merchant, time,
  amount, "Check and save" opening Transactions › Captured spending; hidden
  on web and when the queue is empty); Budgets to watch (only categories at
  90% or over, at most three, "All 5" link).
- **Home, scrolled:** a sticky slim bar with Left to spend; Recent (4 rows,
  uncategorised rows say "Tap to add a category"); Goals; a compact Net
  worth row; a "Full budget" row.
- Touch targets 48px; amounts follow the colour rules (the Add screen's
  amount is neutral for expenses and green for income).

## Not in this round

- Transactions, Goals, Plan, Reports and Investments get the new tokens and
  shell automatically, but their layouts are not redesigned yet. Their
  artboards had placeholder data cleaned up only.
- A light theme (the app is dark only by decision).
- The "Month slider picker" artboard is superseded by the month grid
  above; ignore it.

## Suggested batches

Follow the routing in DESIGN_ROUND_2_CONTINUATION.md (implementer, then
code-reviewer, then docs-keeper; at most two agents in parallel).

1. Tokens, fonts (self-hosted), global type scale and radii. Run the full
   E2E suite and fix layout breaks at 375px before anything else; the
   larger base size will wrap things.
2. Dark-only cleanup, then the accent and text size preferences and
   Settings › Appearance.
2b. The approved primitives: Popover, Dropdown menu, Select, Tooltip and
   Drawer wrappers in `src/components/ui/`, each with unit and axe tests,
   then `MonthNav` on the new Popover.
   > **Status 2026-10-21:** done. The wrappers are on the design-system page
   > (`/design-system`, "Menus and sheets") and audited open in
   > `e2e/primitives.spec.ts`. `MonthNav`'s month is now a button that opens
   > the month picker; the native "Jump to month" input is gone. Three parts
   > of the packages insert `<style>` elements, which the CSP blocks; see
   > `src/security/inline-style-guard.ts` (the CSP is unchanged). The menu is
   > non-modal by default. Left for batch 3: disabling the arrows at the ends
   > of a range (MonthNav has no range yet) and the reacting line under the
   > page title. Nothing uses Select, Tooltip, Dropdown menu or Drawer in the
   > app yet; batches 3 to 5 adopt them.
3. Shell and Overview.
4. Budget (with round 2 item 1).
   > **Status 2026-10-24:** done. Owner decisions that day: **Ready to
   > assign is Goals' signed "Available to budget"** (the shared
   > `availabilityPulse`, no new money maths), and the **"Unspent money"
   > choices stay the three existing rollover policies** under plain names
   > (Release it, Keep what's left, Keep what's left or over); "Move to
   > goals" is not built. Copy last month fills only categories with no
   > amount yet, all or nothing, with Undo.
   > **Follow-up 2026-10-25 (#95):** category swatches share one stable
   > category-ID-to-series-token mapping with Overview's spending composition
   > (names remain visible; the folded Other run stays neutral). The row-end
   > Unspent money menu saves each policy choice immediately, preserving the
   > saved assignment amount. Exact Money text beside the meter says how much
   > is left or over, with the over amount in the attention tone.
5. Mobile nav, mobile home and the captured-spending card.

## Done when

- `npm run typecheck`, `npx vitest run`, `npm run test:e2e` pass; no test
  weakened.
- No raw hex outside `tokens.css`; `impeccable detect` finds nothing new.
- Every accent option passes 4.5:1 for text and 3:1 for UI in dark mode
  (the values above already do).
- 375px has no horizontal scroll on any route; nothing under 14px.
- A fresh Impeccable critique scores above round 2's 30/40.
- Docs entries (CHANGELOG, CURRENT_STATE) are in the PR description, not
  edited on the task branch.
