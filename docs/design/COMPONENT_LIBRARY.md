# COMPONENT_LIBRARY.md — Implemented Primitives (Stage 4)

> **Status: Stage 4 — first primitives shipped.** Components live in
> `src/components/ui/` and consume only design tokens
> (`src/design-system/tokens.css`). Each is covered by component tests
> (`src/test/ui/design-system.test.tsx`); the `/design-system` route is the
> living catalog/preview.

## Implemented (Stage 4)

| Component | Contract |
|---|---|
| `Button` | variants `primary/secondary/ghost/destructive`, sizes `sm/md`, `fullWidth`, disabled; never pill-shaped |
| `TextField` | visible label, persistent helper, inline `role="alert"` error via `aria-describedby`, `prefix`/`suffix`, disabled |
| `TextArea` | as TextField, vertical resize |
| `SelectField` | native select + label + helper |
| `Checkbox` | real `<label>` click target, optional hint |
| `MoneyText` | display-only exact `Money` → tabular numerals, proper `−` sign, `sign` policy (`auto/signed/plain`), `mutedZero`, `tone` (caller supplies semantics), `align` |
| `PercentageText` | exact basis points in → consistent % string, optional explicit sign |
| `DeltaText` | direction glyph ↑/↓ + signed value + tone; `positiveIsGood` decided by caller |
| `Badge` | tone chips with glyph + color (never color alone) |
| `StatusIndicator` | dot + text status |
| `Divider` | hairline rule, inset variant |
| `Table`/`THead`/`TBody`/`TR`/`TH`/`TD` | 34px rows, hairline rules, sticky header, `numeric` right-aligned tabular columns, subtle hover |
| `EmptyState` / `ErrorNote` / `Skeleton` | cause + fix copy; `role="alert"`; shimmer (reduced-motion safe) |
| `Toast` / `ToastProvider` / `useToast` | one toast at a time, one optional action (Undo) + Dismiss; polite live region, never takes focus; 10 s, paused on hover, focus-within and hidden page; fade-only under reduced motion; provider mounted per page by `AppShell` |
| `AppShell` / `PageHeader` / `TelemetryRail` (app/shell) | structural shell — see DESIGN_SYSTEM_FOUNDATION_REPORT §5 |

## Deferred (built when first needed)

`CommandPalette`, `Modal`/`Sheet` (→ Radix dialog),
`Tooltip`/`Menu` (→ Radix), `MoneyInput` (decimal-aware), `DateField`,
`Filters`/`SearchBox`, `CategoryPicker`, virtualized ledger table, chart
primitives (VISUALIZATION_ARCHITECTURE).

## Rules that govern every component

- Accessibility floor per UX_RULES.md (labels, focus, contrast, keyboard, reduced-motion).
- No default theming that reads generic; components consume only design tokens.
- Every component ships with tests; the preview route is the living story.
- One primary CTA per screen; destructive/irreversible actions confirm + undo-able.
