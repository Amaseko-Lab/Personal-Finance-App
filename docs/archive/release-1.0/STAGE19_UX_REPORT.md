# Roadmap Stage 19 — UX / Design-System Polish

## Objective

Responsive and mobile behaviour, accessibility, navigation, visual
consistency, charts, and empty and error states, with Monarch Money,
ProjectionLab, 21st.dev and shadcn/ui as references.

## Method

Polish was driven by measurement rather than taste alone: an automated
WCAG 2.2 A/AA audit (axe-core through `@axe-core/playwright`) of every section
on the `?seed=portfolio` corpus, in light and dark themes and at phone width,
plus screenshots of the new dashboard at desktop, dark and phone sizes. Every
serious or critical finding was fixed at its root (usually a token), and the
audit now runs as a permanent E2E gate.

## What changed

### Navigation
- **Phones can reach every page.** The bottom bar keeps the five primary
  sections; a **More** menu in the compact header now lists Reports,
  Investments, Assistant and Settings. It is a disclosure button
  (`aria-expanded`/`aria-controls`), closes on navigation and on Escape
  (focus returns to the button), and shows when you are on one of its pages.
- **`aria-current` is honest.** Every nav link used to pass
  `aria-current="page"`, so screen readers announced each link as the current
  page. NavLink now sets it on the active link only.

### Theme
- **Appearance setting** (Settings → Appearance): match the device, light or
  dark, saved on this device and applied before the first render (no flash).
  The tokens already supported an explicit `data-theme`.

### Design tokens (both themes)
- `--c-text-faint` failed AA (about 3.7:1) although it is used for small
  metadata everywhere. It now meets 4.6:1 or better on every surface,
  including the selected-row tint, while staying lighter than muted text.
- New `--c-on-accent` and `--c-on-negative`. Primary buttons, the skip link
  and solid fills hardcoded white text, which was 2.75:1 on the dark theme's
  accent. Dark theme now uses dark text on those fills (6.4:1 and 6.3:1).
- `--c-attention` nudged so the attention badge meets AA on its tint.
- Added the type scale (`--font-size-xs…xl`) and aliases for names some
  stylesheets used without definitions (done with Stage 17).

### Charts
- The line chart's keyboard `listbox` contained the SVG image, which a listbox
  may not own (critical). The SVG and the listbox are now siblings: the
  listbox is a transparent overlay (pointer events pass through to the
  points), and the plot draws the focus ring through `:has(:focus-visible)`.
  The image keeps its name and its link to the exact table.
- The bounded exact table (Stage 17) opens on the newest months.

### Targets and scrolling
- Plan radio buttons and checkboxes reach the WCAG 2.2 24 px target size.
- The telemetry strip, which scrolls sideways on phones, is keyboard-focusable
  with a visible focus ring.

### Earlier-stage polish already in place
Empty states (Plan, Assistant, dashboard cards, reports), confirmation before
permanent deletes (transactions, goals, contributions, holdings, scenarios),
skeleton loading states and error notes with retry follow one pattern across
pages. Archive actions stay one click because they can be undone.

## Verification

- `e2e/accessibility.spec.ts`: 19 audits (9 routes × 2 themes + phone width
  with the More menu open). **0 serious or critical violations.** Failure
  messages name each node and axe's explanation.
- `src/test/ui/shell-polish.test.tsx`: `aria-current` only on the active link,
  More menu contents, Escape and focus return, closing on navigation, theme
  storage and application, and the Appearance setting.
- All existing unit and E2E suites pass (the one known environment-only PWA
  check aside).

## Deferred

A command palette, customisable dashboard cards, reduced-data mode and
right-to-left layout review.
