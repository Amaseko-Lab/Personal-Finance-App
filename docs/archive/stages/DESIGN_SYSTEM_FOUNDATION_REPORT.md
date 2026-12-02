# DESIGN_SYSTEM_FOUNDATION_REPORT.md — Design-System Foundation + Application Shell (Stage 4)

> Stage 4 · Design-system foundation + application shell. Implements the
> approved **Direction A — "The Instrument"** as code: centralized semantic
> tokens, financial presentation primitives, a structural AppShell, the
> telemetry-rail signature foundation, a developer design-system preview, and
> real-browser verification. **No production financial screen is built.**

## 1. Skills consulted (§1)

| Skill | Influence |
|---|---|
| `ui-ux-pro-max` | Priority framework (a11y > interaction > performance > style); confirmed semantic-token discipline, 44px touch targets, bottom-nav ≤5, focus-visible rules |
| `frontend-design` | Grounded the signature in the subject (a precision instrument, not a template); "spend boldness in one place" → the telemetry rail is the single distinctive element; copy rules ("cause + fix") applied to Empty/Error states |
| `financial-domain-modeling` (project skill) | Domain purity discipline carried into UI: presentation primitives never decide financial meaning |
| `web-design-guidelines` | Listed as reference; UX_RULES.md already encodes its commitments — followed UX_RULES as the project-specific authority |

Nothing in the skills overrode the repository's established direction.

## 2. "The Instrument" → code (§2, §3, §27)

- **Near-monochrome surface system** with hairline-separated flat regions — no card grid, no shadowed panels (§28 hard rule).
- **Typography is the interface**: system grotesque stack with `tabular-nums` on every numeric value (the #1 rule), one restrained display treatment for page titles.
- **One accent** (`--c-accent`, deep spruce in light / sage in dark) reserved for the primary CTA, the active-nav hairline, and the brand mark. Green/red/amber appear only as semantic money states, desaturated, always paired with a glyph.
- **Signature: the live telemetry rail** — a slim hairline-framed strip at the top of the workspace with labeled instrument readings (net worth / budget remaining / month cash flow), currently on clearly-labeled placeholder readings until the query layer composes real engine values. Instrument-style labelling (10px uppercase tracking) is used in the rail and table headers.

## 3. Tokens (§6, §7, §8, §10–§13, §16)

`src/design-system/tokens.css` — every component consumes only these variables:

- **Color (semantic):** `--c-page/surface/surface-raised/surface-inset/surface-hover/surface-selected`, `--c-text/-muted/-faint`, `--c-border/-strong`, `--c-accent/-text/-soft`, `--c-focus`, `--c-positive/-negative/-attention/-info` each with a `*-soft` tint; conceptual `--c-chart-1..5`, `--c-chart-grid`, `--c-chart-forecast` for the future viz layer.
- **Both modes designed together:** warm-paper light (`#f4f2ed` page, `#1e1c18` ink) and desaturated near-black dark (`#17161a`, `#e8e6e1`) — never inverted. Dark ships via `prefers-color-scheme` with a `data-theme` override hook; no settings UI.
- **Typography roles** implemented as utility classes/components: Display, Title (page header), Label (10–11px uppercase tracking), Body (14px dense base; `.prose` 16px), Compact (12px), **Number** (`.num` — tabular), Caption/Metadata. Font stack is the system grotesque (`ui-sans-serif, system-ui, …`) — zero-download, excellent tabular figures; revisitable without code changes.
- **Spacing:** 4-point scale `--space-1..12` (4→48px). Whitespace groups, never pads.
- **Radius:** `--radius-none/sm(3)/md(6)/lg(10)` — tables/inputs/rows use `none`/`sm`; `lg` reserved for sheets.
- **Borders:** 1px hairlines (`--c-border`) for structure; `--c-border-strong` for emphasized edges/inputs.
- **Shadows:** `--elev-1/2/3` — transient surfaces only (mobile tab bar, future menus/sheets).
- **Motion:** `--dur-fast/base/enter` (80/140/160ms) + ease tokens, transform/opacity only, exit faster than enter, global `prefers-reduced-motion` downgrade to a 150ms opacity crossfade.
- **Density:** `--row-height: 34px`, relaxed 44px, 44px tap target.

## 4. Components (§17–§20, §38) — `src/components/ui/`

| Primitive | Notes |
|---|---|
| `Button` | 4 variants (primary/secondary/ghost/destructive), 2 sizes, disabled, never pill-shaped |
| `TextField` / `TextArea` / `SelectField` / `Checkbox` | visible labels, persistent helpers, inline `role="alert"` errors via `aria-describedby`, prefix/suffix |
| `MoneyText` / `PercentageText` / `DeltaText` | display-only; exact Money in, tabular numerals out; `−` proper minus sign; `mutedZero`; `sign` policy; DeltaText pairs ↑/↓ glyph + tone; **semantics (tone, positiveIsGood) are caller-supplied** |
| `Badge` / `StatusIndicator` / `Divider` | glyph + color (never color alone); hairline dividers |
| `Table`/`THead`/`TBody`/`TR`/`TH`/`TD` | 34px rows, hairline rules, sticky-header option, `numeric` columns (right-aligned tabular), subtle hover |
| `EmptyState` / `ErrorNote` / `Skeleton` | cause + fix copy; dashed inset panel; role=alert; shimmer skeleton (reduced-motion safe) |

Radix was **not** needed yet — native elements give all required a11y behavior; no dialog/menu/tooltip exists in the shell. Radix will be added with the first popover-based primitive (§4 gate honored).

## 5. Shell (§21–§26, §36, §37) — `src/app/shell/`

- **Desktop (≥1024px):** persistent slim sidebar (224px, collapsible to 56px) + content column: telemetry rail → PageHeader → content. Flat hairline structure; max content width 1600px (a data workspace, not a centered column).
- **Mobile (<1024px):** compact sticky header + fixed bottom tab bar (5 items, icon + label, 44px targets, safe-area padding). Desktop sidebar hides; nothing is merely "shrunk".
- **IA:** Overview / Transactions / Budget / Goals / Plan (reserved) — matches ARCHITECTURE.md; Settings as a quiet footer nav; AI intentionally absent from primary nav. Every section is a stable deep link. Placeholder sections are honest ("not yet built" + planned scope) — no fake dashboard (§31).
- **Store:** not initialized at startup (§36); the shell is pure structure. A reserved spot for a future quiet persistence/durability entry is noted in code (§37) without any warning UI.
- **State:** only local `useState` for sidebar collapse; no global store (§35).

## 6. Developer preview (§30) — `/design-system`

Isolated internal route demonstrating typography roles, the full palette, buttons, financial values, badges, inputs, the table treatment (clearly-labeled sample data), states, and surface hierarchy. Not linked from production navigation.

## 7. Accessibility (§32)

- Skip link → `#main-content`; labeled `<nav>` landmarks (primary/secondary); `aria-current="page"` on the active link **plus** a positional indicator (left accent hairline + tint + weight — not color-only).
- Global `:focus-visible` ring (2px accent, offset) — never removed; sidebar collapse has `aria-expanded`; main region is focusable.
- All text/background pairs chosen for WCAG 2.2 AA (muted ≥4.5:1 on surfaces; semantic colors desaturated with AA-tested text variants); semantic color always paired with a sign/glyph.
- Real labels everywhere; errors via `aria-describedby` + `role="alert"`; icon-only controls carry `aria-label`; decorative glyphs `aria-hidden`.
- Touch targets ≥44px on mobile; reduced-motion respected globally.

## 8. Dependencies (§33)

| Package | Why |
|---|---|
| `react-router` | stable deep links + navigation (ARCHITECTURE.md IA requirement) |
| `lucide-react` | one restrained, consistent-stroke icon set (single icon system) |
| `jsdom`, `@testing-library/react`, `@testing-library/user-event` (dev) | component/a11y tests; Testing Library was already the documented plan |

No Tailwind (plain CSS + tokens matches the approved "CSS vars" strategy and keeps a zero-config build); no Radix yet (nothing needs it); no UI framework; no Storybook.

## 9. Tests & verification

- **14 new component tests** (`src/test/ui/design-system.test.tsx`, jsdom via `// @vitest-environment` pragma): nav deep links/landmarks/skip-link/collapse, Money/Percentage/Delta exactness, label association, aria-invalid + describedby wiring, checkbox click target, badge glyph, EmptyState/ErrorNote roles, button variant + keyboard activation, single H1.
- **5 new Playwright specs** (`e2e/shell.spec.ts`): shell loads (nav + telemetry + one H1), deep-link navigation + honest placeholders, keyboard skip-link flow, design-system page renders, mobile bottom-tab-bar + no horizontal overflow at 390px.
- Existing persistence E2E untouched and green.

| Gate | Result |
|---|---|
| `npm run typecheck` | 0 errors (strict, exactOptional, noUncheckedIndexedAccess…) |
| `npm test` | **37 files / 362 tests, 0 failures** (348 inherited + 14 UI) |
| `npm run build` | production build succeeds → `dist/` |
| `npm run test:e2e` | shell specs + OPFS durability pass |

## 10. Screens built (§ explicit)

**None.** No transaction, budget, goals, dashboard, chart, projection, AI, import, or settings screens exist. Sections render honest placeholders; the only real page is the developer design-system preview. The Store is not opened by the app.

## 11. Exact next task (NOT begun)

**Transaction-management UI** (STAGE1_PLAN Phase 15 core): the first real screen over the Store — transaction list (search/filter), add/edit, and category assignment — because transactions are the foundational user-facing financial record and the Ledger/Store semantics fully support it. It will compose the design system built here (Table + MoneyText + inputs + empty states).
