# Design round 4: structure, not skin

The brief for round 4 (owner: Klive, approved from a mockup on 2026-11-14).
Read this before touching any UI for this round. [AGENTS.md](../../AGENTS.md)
and [UX_RULES.md](../design/UX_RULES.md) still apply. Where this brief and
[DESIGN_ROUND_3_REDESIGN.md](../archive/design-rounds/DESIGN_ROUND_3_REDESIGN.md) disagree, this one
wins.

## Why

Rounds 1 to 3 changed the look (warm paper, then navy and mint) but every
screen still showed everything the engine knows in equal-weight boxes, so
nothing led. Round 4 fixes the structure:

1. **One lead per screen.** One figure or list leads; the rest is quiet.
2. **Say it once.** A figure appears once per screen.
3. **No boxes by default.** Sections are separated by space and a hairline,
   not a bordered panel each.
4. **Explanations out of the way.** One short line at most; the rest goes
   behind an info button.
5. **Hierarchy the owner can see.** The owner has low vision. A heading is
   about 1.4 times the size of the text under it, plus a second cue (a rule
   or space). Never weight alone, never a 2 to 3px step.

## What stays (owner decisions, do not reopen)

- Dark only. 17px body text. Every text colour at least 8:1 on the surface
  it sits on. The accent picker and the text size preference.
- All data, money maths, routes, keyboard shortcuts and accessible names.
- No new dependencies, no schema change, no new network hosts.

## Decisions made in this round

| Decision | Detail |
|---|---|
| Near-black neutral, not navy | See Tokens. Two surfaces: the page and one raised surface. |
| Plus Jakarta Sans everywhere | Sora is dropped. `--font-display` points at the UI face. |
| Top figure rail removed | The telemetry rail repeated Overview and showed `$0.00` on other pages. Its tests go with it; say so in the PR. |
| Assistant is a floating button on web | Out of the sidebar. A round accent button, bottom right, on every web page, linking to `/assistant`, accessible name "Assistant". Hidden on `/assistant` and on phones (the phone keeps its Ask tab). |
| Sidebar keeps its collapse button | With a sidebar icon instead of the `«` character. |
| Phone: no logo-only header | The page title sits in the content. Keep the top safe-area inset. |
| Phone tab bar: flat Add | An accent pill with a plus, in line with the other items, label "Add" under it. No raised disc. |
| Scrollbars | Thin and dark everywhere, or hidden on short horizontal chip rows. Never the browser's light default. |

## Tokens (`src/design-system/tokens.css`)

Change values, not components. Starting values from the mockup; the lead
tunes them after seeing the app.

| Token | Value | Notes |
|---|---|---|
| `--c-page` | `#0b0c0e` | |
| `--c-surface-inset` | `#0e0f12` | tracks, insets |
| `--c-surface` | `#111316` | panels, until each page drops its boxes |
| `--c-surface-raised` | `#17191e` | controls, menus, dialogs, active nav |
| `--c-surface-hover` | `#1c1f25` | |
| `--c-border` | `#1f2227` | hairlines |
| `--c-border-strong` | `#2a2e35` | inputs, secondary buttons, selected segment |
| `--c-text` | `#f2f3f5` | |
| `--c-text-muted` | `#b4b8c1` | |
| `--c-text-faint` | `#aab0bb` | the floor; must stay 8:1 on `--c-surface-raised` |
| `--c-on-accent`, `--c-on-negative` | `#0b0c0e` | |
| `--c-backdrop` | unchanged | |
| accent, positive, negative, attention, info, series, meter | unchanged | meaning does not change |
| `--font-display` | same stack as `--font-ui` | remove the Sora `@font-face`, files and licence if nothing else uses them |
| `--font-size-section` | 25px | was 21px |
| `--font-size-title` | 36px | unchanged |
| `--font-size-figure` | 32px | was 28px |
| `--font-size-xl` | 52px | unchanged for now; lead figures are sized per page later |
| `--radius-sm` / `md` / `lg` | 8 / 10 / 14px | was 10 / 14 / 20 |

Titles and figures in the display role take a slightly negative
letter-spacing (about -0.02em) now that they are Plus Jakarta Sans.

## Motion

- Every pressable control gives feedback on press: `transform: scale(0.97)`
  on `:active`, 160ms, `--ease-out`. Not on disabled controls.
- Only `transform` and `opacity` animate. Nothing animates on actions done
  many times a day (month switch, keyboard shortcuts, list navigation).
- Hover effects sit behind `@media (hover: hover) and (pointer: fine)`.
- `prefers-reduced-motion` keeps the existing global rule.

## Steps

1. **Foundation (this batch):** tokens, type scale, press feedback, the
   shell (sidebar, floating Assistant, rail removed, phone chrome). No page
   layout changes.
2. Overview and phone Home.
3. Transactions, Activity and Add.
4. Budget and Goals.
5. Plan, Reports, Investments, Settings, empty and loading states, then a
   motion pass.

The approved mockup's source is in
[docs/design/round-4-mockup/](../design/round-4-mockup/): `Main.dc.html`
(Overview, desktop), `Home.dc.html`, `Activity.dc.html` and `Add.dc.html`
(phone). Read the markup and inline styles as the spec for layout, sizes and
spacing; its hex values map to the tokens above and its figures are sample
data. They are reference files, not part of the app.

Page patterns the later steps use (from the mockup):

- **Section:** a 25px title with a hairline under it and an optional quiet
  link on the right ("All transactions"), then rows. No panel.
- **Row:** primary text in 17px semibold, the amount in 17px semibold on the
  right, one line of 14 to 15px faint detail under the primary text.
- **Budget row:** name, one meter, one status ("$340.00 left", "$15.00
  over"). One encoding per fact.
- **Phone Activity:** grouped by day, two lines per transaction.
- **Phone Add:** the amount leads; categories are one scrolling row; date,
  account and note are three small buttons; Save is the one accent button.

## Done when (each step)

- `npm run typecheck`, `npx vitest run` and `npm run test:e2e` pass. Tests
  are removed only together with a removed feature, and the PR lists them.
- No raw hex outside `tokens.css`.
- 375px has no horizontal scroll on any route; nothing under 14px.
- The lead has looked at every page at 1440px and 375px.
- Docs entries (CHANGELOG, CURRENT_STATE) are in the PR description, not
  edited on the task branch.
