# DESIGN_SYSTEM.md — Semantic Tokens & Foundation

> **Status: design round 4 (2026-11-14) is current; round 3 (2026-10-18)
> superseded "The Instrument".** Round 4 keeps dark only and the accent picker
> but swaps the navy neutrals for a near-black neutral, drops Sora and presses
> controls on `:active`; its brief,
> [../roadmap/DESIGN_ROUND_4.md](../roadmap/DESIGN_ROUND_4.md), wins over
> [../archive/design-rounds/DESIGN_ROUND_3_REDESIGN.md](../archive/design-rounds/DESIGN_ROUND_3_REDESIGN.md).
> Concrete token values live in `src/design-system/tokens.css` (the single
> source of truth — this document describes the structure and rules; the CSS
> carries the values). Components consume only tokens, never raw hex/px. Where
> a rule below still names the old direction (flat paper surfaces, 14px base,
> 3/6/10px radii, light and dark themes, a system font), the round 4 values in
> this block win:
>
> - **Dark only.** One theme; no light theme, no `data-theme`.
> - **Type:** Plus Jakarta Sans everywhere (`--font-display` is the same stack
>   as `--font-ui`; titles and figures take about -0.02em letter-spacing),
>   self-hosted from `public/fonts/` (`src/design-system/fonts.css`).
>   Base 17px; scale 14/15/17/19, section 25, figure 32, title 36, lead 52;
>   nothing renders under 14px.
> - **Surfaces:** dark blue-grey (from the 2026-11-18 design audit). Page
>   `#12171b`, inset `#0f1417`, panel `#171e23`, raised `#1d252b` (controls,
>   menus, dialogs, active nav), hover `#232d34`; rule `#38444d`, control edge
>   `#6c7a83` (3.8:1). Text is warm: `#f6f2e9`, `#c9c3b8`, `#c2bcb1`. Money and
>   status colours are positive `#adebc3`, negative `#ffbcc2`, attention
>   `#f5d389`, info `#b9ddf5`, all above 8:1.
> - **Contrast:** every neutral text colour is at least 8:1 on the raised surface
>   (`--c-text-faint` is the floor, 8.2:1). Series colours and the budget meter colour are marks only.
> - **Shape:** radii 8 / 10 / 14px; rows 52 / 64px; tap target 44px, 48px under
>   768px; panels are flat with a 1px border and no shadow.
> - **Accent:** the person picks Mint (default), Sky, Iris, Rose, Lime or Brass in
>   Settings › Appearance (`data-accent` on `<html>`, tokens in `tokens.css`,
>   `src/app/theme/accent.ts`). Accent is for the primary button, selected nav,
>   links, goal progress and the net worth line, never for money direction,
>   warnings or categories. The focus ring is one colour, `#b9ddf5`, whatever
>   the accent.
> - **Text size:** Small / Medium / Large / Extra large give a 15 / 17 / 19 / 21px
>   body (`data-text-size`, `src/app/theme/text-size.ts`). One `--font-scale`
>   (0.88 / 1 / 1.12 / 1.24) multiplies every `--font-size-*` token, floored at
>   14px; spacing, radii and touch targets do not scale, and the five mobile tab
>   labels stay at 14px so they fit 375px.

## Principles (carried from Stage 0)

Calm, premium, dense, trustworthy, modern, distinctive. The design must read as a **premium financial instrument**, never a startup dashboard template. All decisions here are **tokens** — components consume only tokens, never raw hex/px (UX_RULES / COMPONENT_LIBRARY).

## 1. Spacing scale (4-point)

`space-0 .. space-12` = multiples of 4px: 0,4,8,12,16,20,24,32,40,48,64,80,96. Densest usable grouping uses `space-1`/`space-2` for in-cell gaps; `space-3`/`space-4` for row and section grouping; `space-6`+ only for major region separation (never as padding around a floating card). Density rule: whitespace *groups*, it does not *pad*.

## 2. Typography scale & roles

Base body 17px, line-height ~1.45 (1.55 for prose); the smallest text is 14px. Roles:

| Role | Sizing note | Weight / feature |
|------|-------------|------------------|
| Display / headline | the one hero figure (net worth) | characterful display face, used sparingly |
| Title | page/section titles | medium |
| Label | column headers, nav, captions | small, optional letter-spacing |
| Body | general UI text | regular |
| Number | **tabular, right-aligned, signed** | the #1 typography rule (UX_RULES) |
| Caption | chart axis, footnotes | smallest acceptable |

Number typography: **tabular numerals** (no layout shift when a ledger updates live); amounts right-aligned and signed; currency symbol fixed width. A distinct `Number` role carries `font-variant-numeric: tabular-nums`.

## 3. Semantic colors (token names; values locked Stage 1)

Tokens, not raw hex:
- `surface` / `surface-raised` / `surface-inset` (flat hierarchy, hairline-separated — **not** card-soup).
- `on-surface` (primary text), `on-surface-muted` (secondary), `on-surface-faint` (tertiary).
- `border` (hairline rules), `border-strong`.
- `positive` (money in / net gain), `negative` (money out / net loss) — **each pairs with a symbol (+/−), never color alone** (UX_RULES / VISUALIZATION_ARCHITECTURE §3).
- `attention` (amber: unreviewed queue, warnings), `danger` (destructive), `success` (only where semantically "good", distinct from positive).
- `accent` — the single discretionary accent, reserved for the signature + the one primary CTA (archived DESIGN_DIRECTIONS).

Meridian is dark only (round 3, kept in round 4). Every text/background pair must clear WCAG 2.2 AA (≥4.5:1 normal, ≥3:1 large/UI), and the neutral text colours are held to 8:1 on the raised surface for low vision. Semantic colors keep fixed values so the accent never changes what a number means.

## 4. Surface hierarchy

Prefer **flat surfaces separated by hairlines** over layered cards. Hierarchy expressed by (`surface` → `surface-raised` → `surface-inset`) and borders, not shadows. One elevated object at a time only when it needs it (a sheet/menu).

## 5. Border & radius

- Border: 1px hairline (`border`); `border-strong` for emphasized edges.
- Radius scale (round 4): `radius-none` (0), `radius-sm` (8px, chips), `radius-md` (10px, controls), `radius-lg` (14px, panels and sheets).

## 6. Shadows & elevation

Used only to lift *transient* surfaces (menus, popovers, sheets, toasts), sparingly. No decorative shadows behind static content. Elevation tokens `elev-1/2/3` tuned for calm.

## 7. Focus

Every interactive element has a **visible focus ring** (2–4px), never removed, using `focus` token (accent-derived, meets contrast). Focus must never be obscured by sticky rails/overlays (UX_RULES).

## 8. Hover / pressed / disabled / selected

- **Hover:** subtle surface tint + row highlight (dense list rows), never a layout change.
- **Pressed:** every pressable shared control (`Button`, `IconButton`, month picker months, menu items, select triggers) scales to `0.97` on `:active`, 160ms with `--ease-out`, never when disabled. Hover effects sit behind `@media (hover: hover) and (pointer: fine)`.
- **Disabled:** reduced opacity + non-interactive (still ≥ contrast for any visible label on disabled? keep label legible).
- **Selected / active nav:** clear positional indicator (e.g. a left hairline + tint + current-location marker) — never color-only (UX_RULES).

## 9. Density & table rules

- Rows 52px with a relaxed variant of 64px (round 3: larger text and touch targets for low vision).
- Tables: sticky header; tabular right-aligned amount column; ellipsis + hover-full-text for truncation; full-width with strong column alignment; drillable numbers.
- Maximum one primary CTA per screen; everything else subordinate.

## 10. Form rules

Real visible labels (never placeholder-only); inline errors with `aria-describedby`; helper text persists; validate on blur; `autocomplete` on money/payee/date; clear cause+fix errors. MoneyInput keeps decimal alignment.

## 11. Chart typography & grid

- Chart fonts use the `Number`/`Caption` roles (tabular, compact).
- Grid: **minimal** — a faint baseline grid + hairline axis; no busy chart-grid noise.
- Annotation: short inline labels near points; a shared `ProjectionBoundary` "now" divider + forecast shading; compact axis labels (`$10k`) with exact tooltips (VISUALIZATION_ARCHITECTURE §3).

## 12. Responsive breakpoints & mobile

Breakpoints: `sm` 375 / `md` 768 / `lg` 1024 / `xl` 1440 (aligns with UX_RULES). Body 17px; ≤65–75 chars/line; no horizontal scroll; `min-h-dvh`; safe-area aware. Large screens ≥1024 = persistent sidebar; small = bottom tab bar (≤5, icons+labels).

## 13. Reduced motion

Respect `prefers-reduced-motion`: downgrade to an opacity-only ~150ms crossfade; never block input during animation; animations interruptible (UX_RULES / MOTION).

## 14. Financial-number presentation (special attention)

- **Tabular numerals** for every money column (no layout shift).
- **Decimal/currency alignment:** right-aligned; fixed-width currency symbol + fixed decimal place.
- **Negative-value treatment:** sign+color+glyph (never color alone).
- **Percentage formatting:** consistent app-wide (`+12.4%`), tabular.
- **Abbreviated vs exact:** compact ($10k) on axes/sparkline; exact in tooltips/ledger.
- **Privacy masking:** an app-wide "hide amounts" toggle (blur/•••) with a fixed key; never disruptive.
- **Comparison deltas:** positive/negative delta chips with direction glyph + color, consistent everywhere.

## Implementation notes (Stage 4)

- **Values live in code:** `src/design-system/tokens.css` (dark only) and
  `src/design-system/global.css` (reset, `.num` tabular role, focus ring,
  reduced-motion). Components import co-located CSS and read only `var(--…)`.
- **Fonts:** Plus Jakarta Sans only (Sora was dropped in round 4), self-hosted
  woff2 under `public/fonts/` with its SIL OFL licence, declared in
  `src/design-system/fonts.css` and precached by the service worker. Every
  amount keeps `tabular-nums`.
- **Accent:** `--c-accent` is mint `#3ef0c4` unless the person chose another
  option; primary button, selected nav, focus rings, links, goal progress and the
  net worth line only.
- **No Tailwind / no Radix yet:** plain CSS + tokens; Radix enters with the
  first popover/dialog primitive.
- **Telemetry rail** (signature) is implemented as a foundation in
  `src/app/shell/TelemetryRail.tsx` on clearly-labeled placeholder readings.

## Acceptance for this doc

- Every color/type/space/elevation value is a **named token**; no raw hex/px in components.
- Contrast pairs meet WCAG 2.2 AA; numerals tabular; one dark theme.
- Cannot be mistaken for a stock Tailwind/shadcn dashboard (explicit review gate).
- Tokens export to TS + CSS vars; app reads only tokens.

## To lock at Stage 1 (gate)

1. **Approve design direction** (docs/archive/stages/DESIGN_DIRECTIONS.md — recommendation: Instrument) — user decision.
2. Fill the concrete token values (palette + type pair) from the approved direction.
3. Decide component strategy (own Radix-based primitives vs themed shadcn) — this file currently assumes **own Radix-based primitives** (cp. ARCHITECTURE), pending the exploration gate.
4. Run tokens through the WCAG contrast checks + the "not-generic" review before building components.