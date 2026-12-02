# Sidebar rail and load-in motion

Status: proposed (2026-10-29). Not started. Reference: the "Dashboard V18" clip
(light, floating pill rail) translated to Meridian's dark tokens; the mockups
were made in the owner's Claude session.

## Goal

Restyle the desktop sidebar as a floating pill rail and add a short load-in
and hover motion, without changing routes, navigation structure or the phone
bottom bar.

## What exists today (read before starting)

- `src/app/shell/AppShell.tsx`: desktop `<aside class="meridian-sidebar">` with
  brand, collapse button (`collapsed` is local `useState`), `PRIMARY_NAV`,
  and a footer list (`SECONDARY_NAV`, Settings pinned).
- `src/app/shell/AppShell.css`: sidebar (line 30 on), icon-only below 1024px,
  phone bar from line 413. `src/app/shell/nav.ts`: routes and icons.
- So the collapse toggle and the phone bottom bar already exist. This is mostly
  a CSS restyle plus small markup changes.

## Scope

1. **Pill rail (CSS, small TSX).** Rounded-pill container on `--c-surface-inset`
   with a 1px `--c-border`, inset from the viewport edge, full height. Brand
   mark at top; primary nav in the middle; Secondary nav and the collapse
   toggle pinned at the bottom, with a divider above.
2. **Active state.** Solid `--c-accent` circle with `--c-on-accent` icon, plus a
   short accent notch on the rail's outer edge. Keep `aria-current="page"` and
   the positional indicator (never colour alone, UX_RULES section 1).
3. **Tooltips in collapsed mode.** Solid `--c-surface-raised` pill with a
   `--c-border-strong` border. Show on hover AND keyboard focus. Replace the
   native `title` attributes. In expanded mode labels show and tooltips are off.
4. **Expanded width.** Keep labels reachable in one click (low-vision rule).
   Rail is about 56px collapsed and about 184px expanded; both are tokens.
5. **Load-in motion (CSS only).** Staggered rise of 14px with a short blur-to-sharp
   (opacity, transform, filter), 550ms `--ease-out`, 70ms stagger. Meter bars
   scale in after the cards. Run once per route mount, not on every re-render.
6. **Hover.** Cards lift 2 to 3px with a brighter border; rail icons scale 1.06.
   No lift on rows that carry money figures in tables.
7. **Reduced motion.** Everything above is off under `prefers-reduced-motion`.

## Out of scope (note as follow-ups)

- Tinted category cards (series colours at 14%): a separate batch.
- Right-hand context rail on wide screens: a separate batch.
- Attention dot on Transactions ("N need a category"): needs the uncategorised
  count from the Overview model; check it exists before promising it.
- Remembering the collapsed state: needs a decision on where preferences are
  stored. Ask first if it would touch the schema or backups; localStorage-only
  needs no migration but is not part of backups.

## Rules that apply

- Tokens only; add new ones (rail width, stagger, rise distance) to
  `src/design-system/tokens.css`, no raw hex or px in components.
- Motion: transform and opacity first. The brief's blur is brief and decorative
  only; contrast must stay at least 8:1 once settled. Drop the blur if it fails review.
- Panels stay flat (no shadows); only transient surfaces (tooltips, menus) use elevation.
- No new dependency (no framer-motion).
- Keep the 375px phone layout and `MOBILE_NAV` untouched.
- Do not edit `CHANGELOG.md` or `CURRENT_STATE.md` on the task branch; finish
  the summary with a **Docs entries** section.

## Steps

1. `implementer`: rail restyle, active state, tooltips, expand width, tokens.
2. `implementer`: load-in and hover motion, reduced-motion guard.
3. `test-writer`: update shell tests for the changed markup (tooltip role,
   `aria-current`, focus on route change, collapse toggle); add a keyboard test
   for tooltip-on-focus; run E2E at 1280px and 375px.
4. Check in the browser pane at 1280, 768 and 375px, including keyboard-only.
5. `code-reviewer`, then `docs-keeper` (lead session adds the docs entries).

## Done when

- Rail looks like the approved mockup at desktop widths; phone is unchanged.
- Keyboard: every rail item reachable, tooltip visible on focus, focus ring
  visible, route-change focus contract intact.
- `npm run typecheck`, `npx vitest run` and `npm run test:e2e` pass; no tests
  weakened.
