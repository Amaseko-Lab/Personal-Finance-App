# Meridian design system

Read this before changing any UI. Use the tokens in `meridian-tokens.css`. Never hard-code a colour, radius or duration that has a token.

Visual reference: the "Meridian phone redesign" board (Home, Activity, Transaction, Money in/out, Portfolio, Net worth, More, To confirm). The board's own colour values are copied into `meridian-tokens.css`.

## Look

- Dark, calm, flat. The page is near-black (`--m-bg` #0C0E14) with no glow.
- Content lives on solid cards (`.m-card`, #151923) with a thin grey border and 16px corners.
- The one big number on a screen (net worth) sits on a hero card (`.m-card--hero`): a dark-to-indigo gradient, an indigo border and 20px corners. Use at most one hero card per screen.
- Icon tiles and letter avatars use the soft tint pairs (`.m-tint--indigo`, `--green`, `--amber`, `--rose`, `--teal`, `--violet`, `--grey`).
- A currency code is drawn small and quiet before a figure (`MoneyText quietCode`).
- Charts use the same gradient: line `--m-chart-line`, area fill from `--m-chart-area-top` to transparent.
- Font: Inter, tabular numbers everywhere money appears.

## Accessibility (must hold)

- The owner needs high-contrast text. Readable text is never fainter than `--m-text-2` (#A6ACBD). No grey-on-grey. The board's fainter grey (#8B91A3) is not used for text: secondary text uses `--m-text-2`.
- Smallest text is 12px; body text is 16px.
- Touch targets are at least 44px.
- Up and down amounts always carry a sign or arrow, not colour alone.
- Use real `<button>` and `<a>` elements. Icon-only buttons need an `aria-label`.

## Layout

- Screen padding 16px, card padding 16px (hero 20px), 28px between Home sections.
- Home order: greeting over the title "Home" with a round bell; To confirm (when card purchases wait); net worth hero with the eye; 4 round quick actions (Add expense, Scan receipt, Transfer, Import); the month's money in and out; Your accounts; Coming up.
- Bottom bar: flat and full width, 5 items: Home, Activity, Add (indigo pill), Ask (AI assistant), More.

## Logo

Files in `logo/`:
- `meridian-icon-dark.svg`: app icon (Android launcher, favicon on dark).
- `meridian-icon-light.svg`: app icon on light backgrounds.
- `meridian-mark.svg`: mark only, for the in-app header next to the word "Meridian" (Inter 700, 22px).
- `meridian-mark-mono.svg`: single colour (`currentColor`), so it can follow the user-selected accent colour.

## Motion

Motion is for feedback and orientation, never decoration. Fast, soft, and always skippable.

| Where | What | Token / class |
|---|---|---|
| Any tap on a button, tile or row | Scales to 0.97 while pressed | `.m-press` (120ms) |
| Screen opens | Cards rise 8px and fade in, 40ms apart, top to bottom | `.m-enter` with `--i` = card index |
| Charts | Line draws left to right, area fades in under it | `.m-chart-line`, `.m-chart-area` (700ms) |
| Range or tab switch on a chart | Crossfade the chart, don't redraw the line again | 160ms, `--m-ease-out` |
| Net worth number | Counts up from the previous value on first load of the day only | 500ms, `--m-ease-out` |
| Bottom sheets (More, month picker) | Slide up, scrim fades in | `.m-sheet`, `.m-scrim` (320ms) |
| Adding a transaction | New row slides in at the top of the list; a short check mark on the Add button | 240ms |
| Loading | Shimmer placeholders in the shape of the content | `.m-skeleton` |

Rules:
- Things arriving use `--m-ease-out`. Things moving across the screen use `--m-ease-in-out`. Never `linear` except for fades and the shimmer.
- Nothing over 320ms except the chart draw.
- Don't animate on every scroll or every keystroke. Don't bounce. Don't animate layout properties (width, height, top); use `transform` and `opacity`.
- `prefers-reduced-motion` turns everything off (already handled in the tokens file). On Android, also respect the system "Remove animations" setting.

## Don't

- No new colours outside the tokens. If something new is needed, add a token first.
- No gradients on body cards, lists or buttons other than the hero card and chart fills.
- No emoji as icons. Use the existing line icon set (2px stroke, rounded ends).
