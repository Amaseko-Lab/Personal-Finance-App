# Meridian design system

Read this before changing any UI. Use the tokens in `meridian-tokens.css`. Never hard-code a colour, radius or duration that has a token.

## The source of truth

The owner approved the "Meridian phone redesign" board on 2026-12-14. Its screens are copied into
[`board/`](board/) and listed, with the app route each one belongs to, in [SCREENS.md](SCREENS.md).

- **The board wins.** When this file, an older doc, a test or the current code disagrees with a board screen, build what the board screen shows. Layout, order, wording, which buttons exist and where they go all come from the board screen.
- A test that locks in an older layout is updated to the board in the same change. That is a design change the owner approved, not weakening a test. Keep every behaviour check that still applies.
- Never bring back a look from git history, `docs/archive/`, design rounds 1 to 4, the "dark navy and mint" redesign, or the board screens marked not approved in SCREENS.md.
- The board is a phone design (390 x 844). Phone screens (under 768px) match it exactly. The web (768px and up) keeps its sidebar, but uses the same tokens, cards, section order and wording as the phone screen for the same route, laid out wider, until a web board is approved.
- If something you need is not on the board, use the nearest board pattern and say so in the PR. Don't invent a new look.
- **Owner's exceptions (2026-12-14): Budget and Plan keep their features.** Build their look from `Budget.dc.html` and `Plan.dc.html`, but keep what the board leaves out: Budget keeps month switching and "Ready to assign" (with covering overspending), and Plan keeps the long-term projections. Never remove these to match the board; restyle them with board patterns instead.
- **Activity keeps its other actions.** The header is Search, Export, and Filter and sort, as on `Activity.dc.html`. Filters the board leaves out (movement, status, type, dates, rows per page) sit under "More filters" in the sheet, and Import, Scan receipt, Suggest categories and Captured spending under "More actions" at its foot. Select sits at the end of the quick chip row. Never bring back a More button in the header.

## Look

- Dark, calm, flat. The page is `--m-bg` (#14161F) with no glow.
- Content lives on solid cards (`.m-card`, #1C202C) with a 1px `--m-border` (#303647) and 16 to 18px corners. Rows inside a card are split by `--m-divider` (#282C3A).
- The one big figure on a screen (net worth, budget left, goal saved, portfolio value) sits on a hero card (`.m-card--hero`): the dark-to-indigo gradient, an indigo border and 22px corners. At most one hero card per screen.
- Primary buttons use the indigo gradient (`--m-accent-gradient`), 54px tall, 16px corners. Secondary buttons are outlined cards. No other gradients, except chart fills.
- Icon tiles and letter avatars use the soft tint pairs (`.m-tint--indigo`, `--green`, `--amber`, `--rose`, `--teal`, `--violet`, `--grey`).
- Many actions are icon-only round buttons (44px) with an `aria-label`: filters, edit, add, see all. Use the board's icon for each.
- A currency code is drawn small and quiet before a figure (`MoneyText quietCode`).
- Charts: line `--m-chart-line`, area fill from `--m-chart-area-top` to transparent.
- Font: Inter, tabular numbers everywhere money appears.

## Accessibility (must hold)

- The owner needs high-contrast text. Secondary text is `--m-text-2` (#B4B9C9), labels `--m-text-label` (#C9CDD8). Nothing readable is fainter than `--m-text-min` (#A6ACBD). No grey-on-grey.
- Smallest text is 12px; body text is 16px.
- Touch targets are at least 44px.
- Up and down amounts always carry a sign or arrow, not colour alone.
- Use real `<button>` and `<a>` elements. Icon-only buttons need an `aria-label`.

## Navigation

- **Bottom bar** (phone): flat and full width, 5 items, icons only with labels for screen readers: Home, Activity, Add (indigo gradient pill), Ask, More. The current tab has an indigo pill (`--m-tint-indigo-bg`, #262C5A) behind its icon.
- **Adding money in or out starts only from the Add (+) button.** No other screen has its own add-transaction button, quick-action row or shortcut. Add opens the Amount screen (A1); scan and import are reached from there.
- **Main tabs** (Home, Activity, Ask, More) have a big left-aligned title (`--m-h1`, 24px) and no back button.
- **More is a page**, not a sheet. It lists Portfolio (Investing), Budget, Goals, Plan (Planning), Reports and Settings (App), each as a row with a tinted icon, a name and one line of live detail.
- **Sub-pages** (everything opened from More, from a Home card or from a row) have a centred title (`--m-title`, 17px), a back button on the left (a close button instead for task flows such as Add, Confirm and transaction details, as their board screens show), an optional icon action on the right, and keep the bottom bar with the tab they came from selected. Back from a More page goes to More; back from a Home card (Net worth, Money in and out, Upcoming bills) goes to Home.
- Sheets are only for short choices on top of a screen (filters, month picker, confirmations, "added" messages), never for navigation.

## Layout

- Screen padding 16px, card padding 16 to 18px (hero 20px), about 22px between Home sections.
- **Home** (top to bottom): the logo mark and greeting as the title; the "purchases to confirm" card (only when card purchases are waiting); the net worth hero (eye to hide amounts, change this month, trend line that opens the graph); "December so far" (money in, money out, budget left with a progress bar, opens Money in and out); "Your accounts" (bank accounts, credit cards, portfolio); "Coming up" (next bills, with "See all upcoming bills"). No quick-action buttons and no bell.
- Every other screen: follow its board file in `board/`.

## Logo

Files in `logo/`:
- `meridian-icon-dark.svg`: app icon (Android launcher, favicon on dark).
- `meridian-icon-light.svg`: app icon on light backgrounds.
- `meridian-mark.svg`: mark only, for the in-app header.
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
| Bottom sheets (filters, month picker, confirmations) | Slide up, scrim fades in | `.m-sheet`, `.m-scrim` (320ms) |
| Adding a transaction | New row slides in at the top of the list; a short check mark on the Add button | 240ms |
| Done screens (saved, goal reached) | Check or badge pops in once | 240ms, `--m-ease-out` |
| Loading | Shimmer placeholders in the shape of the content | `.m-skeleton` |

Rules:
- Things arriving use `--m-ease-out`. Things moving across the screen use `--m-ease-in-out`. Never `linear` except for fades and the shimmer.
- Nothing over 320ms except the chart draw.
- Don't animate on every scroll or every keystroke. Don't bounce. Don't animate layout properties (width, height, top); use `transform` and `opacity`.
- `prefers-reduced-motion` turns everything off (already handled in the tokens file). On Android, also respect the system "Remove animations" setting.

## Don't

- No new colours outside the tokens. If something new is needed, add a token first.
- No gradients on body cards, lists or buttons other than the hero card, the primary button, the Add pill and chart fills.
- No emoji as icons. Use the existing line icon set (2px stroke, rounded ends).
- No second way to add a transaction outside the Add (+) button.
