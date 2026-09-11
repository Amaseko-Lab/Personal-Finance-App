# CURRENT_STATE.md — Stage 4 (Design-System Foundation + App Shell) Complete

> Stages 0/0.5 (product + architecture), 1A (`Money`), 1B (ledger), 1C (budget
> engine), 1G (SQLite-WASM + OPFS spike), 2 (production Store), 3
> (savings-goals domain + persistence) and **Stage 4 — design-system foundation
> + application shell — are complete.** Next: the **transaction-management UI**
> (the first real screen over the Store). See
> `docs/DESIGN_SYSTEM_FOUNDATION_REPORT.md`.

## What Stage 4 produced

- **`src/design-system/` — the token foundation** ("The Instrument"):
  centralized semantic CSS variables for both designed-together themes
  (warm-paper light / desaturated near-black dark), 4-point spacing, restrained
  radii, elevation for transient surfaces only, motion tokens with a global
  `prefers-reduced-motion` downgrade, and the global `.num` tabular-numeral
  role. Components consume only tokens — no raw hex/px.
- **`src/components/ui/` — the first primitive set:** Button (4 variants),
  TextField/TextArea/SelectField/Checkbox (real labels, helpers, inline
  `role="alert"` errors), MoneyText/PercentageText/DeltaText (display-only,
  exact Money in, tabular numerals, glyphs + tone — semantics caller-supplied),
  Badge/StatusIndicator/Divider, dense Table primitives (34px rows, sticky
  header, numeric columns), EmptyState/ErrorNote/Skeleton (cause + fix copy).
- **`src/app/shell/` — the application shell:** persistent collapsible sidebar
  (desktop) → compact header + bottom tab bar (mobile, ≤5 items, 44px targets,
  safe-area aware); **telemetry rail** (the Instrument signature — slim
  hairline-framed live-readings strip, currently clearly-labeled placeholders);
  quiet PageHeader; skip link; labeled nav landmarks; `aria-current` +
  positional active indicator.
- **Router + honest placeholders** (react-router deep links for Overview /
  Transactions / Budget / Goals / Plan / Settings) and the developer
  **`/design-system` preview** proving the whole system. **The Store is not
  initialized by the app; no production financial screen exists.**

## Key decisions (Stage 4)

1. **Plain CSS + centralized tokens** (no Tailwind): matches the approved
   "CSS vars token system" strategy; zero build-config risk; components read
   only `var(--…)` values.
2. **System grotesque font stack** with `tabular-nums` — premium rendering,
   zero download; revisitable without code changes.
3. **No Radix yet** — native elements cover the shell's a11y needs; Radix
   enters with the first popover/dialog primitive.
4. **One accent, reserved** (deep spruce / sage): primary CTA, active-nav
   hairline, brand mark only.
5. **Placeholder sections state what's planned** — never fake data screens.
6. Per-file `// @vitest-environment jsdom` for UI tests (Vitest 4 dropped
   `environmentMatchGlobs`).

## Verification (all green)

- `npm run typecheck` → 0 errors (strict).
- `npm test` → **37 files / 362 tests, 0 failures** (348 inherited + 14 UI).
- `npm run build` → production build succeeds → `dist/`.
- `npm run test:e2e` → 5 new shell specs (load, deep links, keyboard,
  design-system page, mobile viewport) **plus** the untouched OPFS
  reload-durability spec — all pass.

## Files (important)

```text
src/design-system/{tokens,global}.css
src/components/ui/{Button,Field,MoneyText,Badge,Table,States}.{tsx,css} + index.ts
src/app/shell/{AppShell,TelemetryRail}.{tsx,css}, nav.ts, index.ts
src/app/{App.tsx,main.tsx}          # router + shell; App.tsx rewritten
src/app/sections/{SectionPlaceholder,DesignSystemPage}.tsx
src/test/ui/design-system.test.tsx  # 14 component tests (jsdom)
e2e/shell.spec.ts                   # 5 Playwright shell specs
docs/DESIGN_SYSTEM_FOUNDATION_REPORT.md
```

## Next recommended task (Stage 5 — NOT started)

**Transaction-management UI**: transaction list (search/filter/pagination) +
add/edit over the production Store, composing the primitives built here. It is
the foundational user-facing financial record and the Ledger/Store semantics
already fully support it.
