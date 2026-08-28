# COMPONENT_LIBRARY.md — Stage 0 Status

> **Status: Stage 0 (foundation).** Placeholder. This catalog will be filled in Stage 1 alongside the design system and the `ui-ux-pro-max` component guidance.

## Planned catalog orientation

A bespoke set of components tuned to the product principles, not a stock dashboard kit:

- **Data primitives:** `Table` (dense ledger, virtualized), `Number` / `Amount` (tabular, signed, nullable), `MoneyInput`, `CategoryPicker`, `DateField`, `Filters`, `SearchBox`.
- **Chrome:** `AppShell` (sidebar/tab navigation), `CommandPalette`, `Toast`/`UndoSurface`, `Modal`/`Sheet`, `Banner` (attention states), `EmptyState`.
- **Data viz primitives:** see `DATA_VISUALIZATION.md` (custom SVG, bespoke).
- **System:** `Button` (one primary per screen), `IconButton` (with aria-label), `Badge`, `Chip`, `Skeleton`, `Tooltip`.

## Rules that will govern every component

- Accessibility floor per UX_RULES.md (labels, focus, contrast, keyboard, reduced-motion).
- No default theming that reads generic; components consume only design tokens.
- Every component ships with its own tests (Testing Library) and story.
- One primary CTA per screen; destructive/irreversible actions confirm + undo-able.

## Next Stage

Fill this out when tokens + primitives are built (Stage 1). Each component becomes a token-consuming, tested primitive here.