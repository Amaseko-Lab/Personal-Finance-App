# DESIGN_SYSTEM.md — Semantic Tokens & Foundation

> **Status: Stage 4 — IMPLEMENTED.** The approved direction is **A "The
> Instrument"** (DESIGN_DIRECTIONS.md). Concrete token values are locked in
> `src/design-system/tokens.css` (the single source of truth — this document
> describes the structure and rules; the CSS carries the values). Components
> consume only tokens, never raw hex/px. The developer preview at
> `/design-system` proves the system; see
> `DESIGN_SYSTEM_FOUNDATION_REPORT.md`.

## Principles (carried from Stage 0)

Calm, premium, dense, trustworthy, modern, distinctive. The design must read as a **premium financial instrument**, never a startup dashboard template. All decisions here are **tokens** — components consume only tokens, never raw hex/px (UX_RULES / COMPONENT_LIBRARY).

## 1. Spacing scale (4-point)

`space-0 .. space-12` = multiples of 4px: 0,4,8,12,16,20,24,32,40,48,64,80,96. Densest usable grouping uses `space-1`/`space-2` for in-cell gaps; `space-3`/`space-4` for row and section grouping; `space-6`+ only for major region separation (never as padding around a floating card). Density rule: whitespace *groups*, it does not *pad*.

## 2. Typography scale & roles

Base body 16px, line-height ~1.5 for prose; dense/UI text down to 13–14px (never below 12px for essential UI, per guidelines). Roles:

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
- `accent` — the single discretionary accent, reserved for the signature + the one primary CTA (DESIGN_DIRECTIONS).

Light and dark are designed **together** from the start (warm-neutral paper light / near-black desaturated dark, not inverted). Every text/background pair must clear WCAG 2.2 AA (≥4.5:1 normal, ≥3:1 large/UI). Semantic colors get accessible, desaturated variants.

## 4. Surface hierarchy

Prefer **flat surfaces separated by hairlines** over layered cards. Hierarchy expressed by (`surface` → `surface-raised` → `surface-inset`) and borders, not shadows. One elevated object at a time only when it needs it (a sheet/menu).

## 5. Border & radius

- Border: 1px hairline (`border`); `border-strong` for emphasized edges.
- Radius scale: `radius-none` (0), `radius-sm` (2–4px), `radius-md` (6–8px), `radius-lg` (12px, only for large containers/sheets). **Default to `none`/`sm`** — a premium instrument is flat and sharp; large radius reads as template. Tables, inputs, and dense rows use `none`/`sm`.

## 6. Shadows & elevation

Used only to lift *transient* surfaces (menus, popovers, sheets, toasts), sparingly. No decorative shadows behind static content. Elevation tokens `elev-1/2/3` tuned for calm.

## 7. Focus

Every interactive element has a **visible focus ring** (2–4px), never removed, using `focus` token (accent-derived, meets contrast). Focus must never be obscured by sticky rails/overlays (UX_RULES).

## 8. Hover / pressed / disabled / selected

- **Hover:** subtle surface tint + row highlight (dense list rows), never a layout change.
- **Pressed:** slightly darker tint within current interaction.
- **Disabled:** reduced opacity + non-interactive (still ≥ contrast for any visible label on disabled? keep label legible).
- **Selected / active nav:** clear positional indicator (e.g. a left hairline + tint + current-location marker) — never color-only (UX_RULES).

## 9. Density & table rules

- Rows ~32–36px (dense) with a relaxed variant ~44px for primary touch targets on mobile.
- Tables: sticky header; tabular right-aligned amount column; ellipsis + hover-full-text for truncation; full-width with strong column alignment; drillable numbers.
- Maximum one primary CTA per screen; everything else subordinate.

## 10. Form rules

Real visible labels (never placeholder-only); inline errors with `aria-describedby`; helper text persists; validate on blur; `autocomplete` on money/payee/date; clear cause+fix errors. MoneyInput keeps decimal alignment.

## 11. Chart typography & grid

- Chart fonts use the `Number`/`Caption` roles (tabular, compact).
- Grid: **minimal** — a faint baseline grid + hairline axis; no busy chart-grid noise.
- Annotation: short inline labels near points; a shared `ProjectionBoundary` "now" divider + forecast shading; compact axis labels (`$10k`) with exact tooltips (VISUALIZATION_ARCHITECTURE §3).

## 12. Responsive breakpoints & mobile

Breakpoints: `sm` 375 / `md` 768 / `lg` 1024 / `xl` 1440 (aligns with UX_RULES). Body ≥16px; ≤65–75 chars/line; no horizontal scroll; `min-h-dvh`; safe-area aware. Large screens ≥1024 = persistent sidebar; small = bottom tab bar (≤5, icons+labels).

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

- **Values live in code:** `src/design-system/tokens.css` (both themes) and
  `src/design-system/global.css` (reset, `.num` tabular role, focus ring,
  reduced-motion). Components import co-located CSS and read only `var(--…)`.
- **Font:** system grotesque stack (`ui-sans-serif, system-ui, …`) with
  `tabular-nums` — zero-download premium rendering; revisitable without code
  changes. The "characterful display" role is expressed through scale/tracking
  on the same stack.
- **Accent:** light `#2f5d50` (deep spruce) / dark `#6fa793` (sage) — primary
  CTA, active-nav hairline, brand mark only.
- **No Tailwind / no Radix yet:** plain CSS + tokens; Radix enters with the
  first popover/dialog primitive.
- **Telemetry rail** (signature) is implemented as a foundation in
  `src/app/shell/TelemetryRail.tsx` on clearly-labeled placeholder readings.

## Acceptance for this doc

- Every color/type/space/elevation value is a **named token**; no raw hex/px in components.
- Contrast pairs meet WCAG 2.2 AA; numerals tabular; light/dark siblings.
- Cannot be mistaken for a stock Tailwind/shadcn dashboard (explicit review gate).
- Tokens export to TS + CSS vars; app reads only tokens.

## To lock at Stage 1 (gate)

1. **Approve design direction** (DESIGN_DIRECTIONS.md — recommendation: Instrument) — user decision.
2. Fill the concrete token values (palette + type pair) from the approved direction.
3. Decide component strategy (own Radix-based primitives vs themed shadcn) — this file currently assumes **own Radix-based primitives** (cp. ARCHITECTURE), pending the exploration gate.
4. Run tokens through the WCAG contrast checks + the "not-generic" review before building components.