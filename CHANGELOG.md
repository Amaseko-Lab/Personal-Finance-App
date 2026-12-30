# Changelog

## Unreleased

## 1.12.0 — 2026-12-29

### Added
- Ask explains a month: "Where did my money go this month?" lists the
  biggest spends and top shops, also with the built-in assistant (#207).
- With an AI provider, Ask can suggest adding a transaction or moving some to
  another category. Each suggestion shows what it would change, and nothing is
  saved until you confirm it. Undo follows (#207).

### Changed
- With an AI provider, Ask also sends the month's top shops and up to 20 of
  its biggest spends (date, shop, amount and category). It asks first, and
  never sends account names or notes (#207).

### Fixed
- DBS PayNow alerts are read: the amount, name and date are filled in, and the
  account you pick is remembered for next time. So are DBS alerts for money
  received (as Money in), NETS Scan & Pay, transfers and bill payments (#207).

## 1.11.0 — 2026-12-20

### Changed
- To confirm, for card alerts, follows the 2026-12-20 redesign: the
  merchant, amount and date are typed in place, category and account are
  rows of chips with where Meridian's pick came from, and a bin and Confirm
  sit at the bottom. Confirm says what is still missing until the merchant,
  amount, account and category are filled in (#205).
- An alert Meridian could not read shows a clear "Couldn't read this alert"
  card with the alert's own words (#205).

## 1.10.0 — 2026-12-18

### Added
- Money owed: note who owes you or whom you owe, with an optional reminder
  date and time. The Android app shows a notification then, and tapping it
  opens the page. Mark it settled, optionally with the matching payment.
  Backups now use format 8 (schema 12) and include it; 1.9.0 and older
  cannot restore a format 8 backup (#202).
- To confirm can save money someone sent you as Money in, and has an
  optional note (#201).

### Changed
- On phones, page top bars stay on screen as a rounded card when you
  scroll (#201).
- The Android app no longer pinch zooms (#201).
- Transaction details, Edit and To confirm keep the title and buttons on
  screen; only the middle scrolls (#201).

### Fixed
- Ask fits the screen, and the tab bar returns when the keyboard closes
  with Back (#201).

## 1.9.0 — 2026-12-18

### Changed
- Captured purchases open the board's "To confirm" screen, with an in-place
  duplicate check, row-by-row sources, Undo and a summary at the end (#194).
- The capture notification matches the board: amount and merchant as the
  title, Review and Not a purchase buttons (with Undo), and a separate
  "N more purchases to confirm" (#195).
- On a phone, Transaction details follows the approved board. Change opens
  the category list in one tap, Add a note works from the details, and Edit
  opens the edit screen in place (#193).
- Releases are automatic: merging a new version heading in the changelog
  tags it and publishes the signed Android APK (#192).
- CI no longer re-runs on pushes to main, and skips browser tests on pull
  requests; the full run, browser tests included, is started by hand before
  a release (#197, #198).

### Fixed
- MariBank card authorisation alerts are read and fill in the captured
  purchase as Pending (#193, #194, #195).
- Amounts shown with a currency code put the sign after the code
  ("SGD −28.46"), not before it (#198).
- Money in/out month changes no longer flash a loading screen, and later
  months stay in the bars when you pick an earlier one (#199).
- The Add amount step fits phone browsers with Next in view, and says which
  account the money goes into or out of (#199).

## 1.8.0 — 2026-12-16

### Added
- A Note and a receipt photo on a transaction: add them on the Details step
  of Add, see them in the transaction's details, change them in the edit
  form, and find the Note with search. Backups now use format 7 (schema 11)
  and include them; 1.7.0 and older cannot restore a format 7 backup (#190).

### Changed
- On a phone, Add transaction follows the approved design: amount first, then
  details, then Activity with Undo (#189).
- Ask on a phone follows the approved board: the Ask Meridian title, a chip
  and sheet for who answers, suggested-question cards, answer cards, and the
  question field above the tab bar. The first AI question of a session asks
  before sending (#188).
- The app icons, splash screens and the Android status bar icon now use the
  Meridian logo (#187).

## 1.7.0 — 2026-12-15

### Added
- App lock on the Security page: Meridian opens behind a lock screen and
  locks again after the chosen time out of sight. It uses the phone's
  fingerprint, face or PIN (passkey in the browser, Android's own prompt in
  the Android app). It is a lock screen, not encryption (#184, #185).
- Delete everything on the Data page. If sync is on, it is turned off first
  so the Google Drive copy is kept (#184).
- An Upcoming bills page (#177).

### Changed
- The approved phone board is now the design source of truth (#173), and the
  phone screens were rebuilt to match it: Home (#176), Budget and Plan (#179),
  Activity with a quick sort and a Filter and sort sheet (#180), Goals (#181),
  Reports (#182) and Settings (#183).
- More is now a page of its own (#174), and the pages under it have a back
  arrow to More on phones (#178).
- The phone bottom bar shows icons only (#175).

## 1.1.0 – 1.6.0

These releases were not split out in this file at the time; the GitHub
Releases list which pull requests went into each version.

### Added
- On Android, review captured purchases in sequence. Save & next checks for
  duplicates and advances after confirmation. Later keeps the alert for review.

### Changed
- Refined phone navigation, Home, Activity, transaction details, Money in/out,
  Portfolio and Net worth. Activity calculates filter counts in one pass.

### Maintenance
- Docs reorganised: finished reports, audits and old plans moved into
  `docs/archive/`, and the old audit screenshots removed from the repo.

### Changed (design round 4)
- A new look: near-black backgrounds with one raised surface, one typeface
  (Plus Jakarta Sans; Sora is gone), larger section titles (25px) and
  figures, smaller corner radii, and a small press response on buttons.
- The figures strip across the top of every page is gone. On a computer the
  Assistant is a round button at the bottom right instead of a sidebar item;
  the sidebar collapse button has an icon. On a phone the page title sits in
  the page and Add in the tab bar is a flat accent pill.
- Overview and the phone Home screen lead with one figure, then plain
  sections with a title and a rule instead of panels.
- Transactions: the Type column and badges are gone; a transfer's route
  shows beside the payee, always in the direction the money moved; rows
  without a category say "Needs a category"; Pending is shown as a word.
  From 768px to 1023px the category and account sit under the payee so the
  table fits.
- Phone Activity: transactions are grouped under day headings (Today,
  Yesterday, then the date) with two lines per row.
- Phone Add: Expense, Income or Transfer (transfers now save on this
  screen), a large centred amount, one scrolling row of categories, and
  date, account and note as three small buttons; Save names what it saves.
- Budget: each category shows one meter and one status; the percentage and
  status badges (overspent, nearly used, exhausted, available, no spending)
  are gone. On phones the status sits beside the name.
- Goals: each goal is a plain section with "saved of target", one meter and
  one status line ("$X to go · needs $Y a month for N months", "Reached",
  "past its target month"), replacing the card of readouts and badges.
- Plan, Reports, Investments and Settings use the same plain sections (a
  title over a rule, no panels). Report explanations sit behind the info
  button on a computer too. Figures shown twice on a screen are shown once:
  Plan's notes under "Net worth today" and "Monthly surplus now", the
  Reports net worth table's total row, and each investment account's
  repeated market value and holdings total.
- Empty pages show a plain title and one line instead of a dashed box; the
  loading placeholder is one figure and three rows.
- Colours no longer fade on hover or focus; only the press response and
  opening sheets, toasts and pages move.

### Fixed (design round 4)
- The incoming side of a transfer showed its route backwards
  ("Savings → Checking").
- The "Skip to content" link peeked at the top of the page at Extra large
  text.
- Phone Reports: the caption above "Spending by category" was squeezed
  into a narrow column.

### Fixed
- Editing an imported transaction's amount, income/expense type, account or
  splits now takes it out of its import, and deleting an imported
  transaction updates its import's count and total. Backups and Google Drive
  sync of such ledgers restore correctly, and undoing an import keeps edited
  transactions and removes the rest.
- Import counts and totals that older versions left wrong after a delete are
  repaired when the app opens and when a backup or synced copy is restored.
  Editing a category, note, date or status does not change import membership.

### Added
- Android: MariBank alerts are captured as purchases to confirm, alongside
  DBS and Google Wallet. Their details are not read yet, so you fill in the
  amount and merchant from the alert text (#129).
- Settings shows sync and backup status: the Settings list gives live Sync
  and Data status, and Settings → Sync and → Data each start with a status
  row. Data says when a backup was last downloaded on this device and, while
  sync is off, reminds you once 30 days have passed or if there is none yet
  (#121).

### Changed
- Budget on a phone: each category is one row showing what is left of its
  budget. Tap it to change the amount in a sheet, with "Same as last month"
  and "What you spent last month" buttons, the transactions behind Spent,
  and a plain choice for what happens to unspent money. The "Release it"
  choice is now called "Start fresh" (#146).
- On a phone, every screen says less and shows less at once. Intro and
  helper text is cut or shortened, and longer notes (privacy, sync, restore
  and AI text included) open from an info button. Common actions are icons
  (close, edit, delete, more, filters, select, sync, scan), each keeping its
  name for screen readers and a hover label on a computer. Secondary figures
  sit behind "More figures", and the always-open forms in Settings, Plan and
  Investments open from a + button. The figures strip and the "Meridian"
  name are gone from the top of phone screens. Settings → Rules is one line
  per rule. Nothing is removed, and the computer layout is unchanged apart
  from shorter sync, backup and update notices (#139).
- On a phone, Add opens its own screen instead of a form above
  Transactions: Expense or Income, a large amount typed on a number pad,
  category chips with your most used first, a note, the date and the account
  (the last one you used). After Save the screen clears for the next entry,
  and Close goes back. Transfers and splits use the full form ("Transfer or
  split"), and Scan a receipt is on the screen. On a computer, adding is
  unchanged (#138).
- Transactions on a phone: tap anywhere on a row to open it, not just its
  name; in Select mode a tap anywhere on the row selects it (#125).
- Loading screens show the page's own title where its heading will be, above
  a placeholder shaped like a page, so nothing jumps when the page arrives.
  The "Opening your local database…" screen uses the same layout. The
  placeholder appears only after 300ms, so fast loads don't flash it, and it
  stays still so it doesn't slow the database opening. Loading placeholders
  no longer flicker with reduced motion on, and their shimmer elsewhere is
  lighter on the device. Pages now ease in on the website as well as in the
  Android app (#123).
- Categories show as a colour dot and their name in Transactions, Budget and
  Settings → Categories. Categories use five colours, and grey is kept for
  "Other" and Uncategorized, so some categories change colour once. Reports
  now colours each category the same as everywhere else (#119).
- Budget: the Assigned amount saves when you press Enter or leave the field,
  so rows no longer have Save and Clear buttons; Clear assignment is in the
  row's menu. A category that is 90% used says "nearly used" in amber, zero
  amounts no longer show a plus sign, the Cover button is larger, and rows
  are much shorter on phones and tablets (#115).
- Goals and Investments: the long explanations are behind "How this is
  calculated", word for word; each goal card has a progress bar, Delete sits
  apart from the other goal actions, and the holdings table no longer cuts
  off its buttons at tablet width (#116).
- Plan shows its results before the assumptions, with the assumptions beside
  them from 1024px wide, and the chart's readout appears only when you point
  at, tap or focus the chart. Reports' month and period controls sit on their
  own row, and "Biggest changes" lines its amounts up under the headings
  (#117).
- Transactions on phones: rows take two lines, and checkboxes and bulk
  actions appear only after you tap Select (Done or Esc leaves it). The
  header has one More button holding Import, Scan receipt, Captured spending
  (with its count), Export CSV and Shortcuts; the bottom bar's Add replaces
  the header's (#110, #112).
- Transactions on desktop: each row has two Tab stops (checkbox and payee);
  press Delete on a row to delete it, with Undo. The edit form has a Delete
  button, the Account column no longer wraps, and Add transaction is the only
  primary button, with Import, Scan receipt and More bordered (#110, #112).
- The Import chooser says what each file type is and that the file is read on
  this device, not uploaded. Search and Filters share one row (#112).
- Import review shows two lines per transaction on phones, with the import
  button kept in view; the steps and an outlined "Cancel import" sit under
  the heading (#111).
- The receipt scanner's file pickers are 48px buttons that show the chosen
  file's name, and its first screen says when an AI provider is needed, with
  a link to Settings (#111).
- The add and edit transaction form uses two columns from 1024px wide (#113).
- Settings is now a list of sections; each opens its own page with a back
  link, instead of one long page with buttons at the top. Old `/settings#…`
  links still open the right section (#104).

### Fixed
- Phone: the More sheet and other bottom sheets slide up and fade in again in
  the installed app; the production build had dropped their animation timing
  (#137).
- On a phone, closing a receipt scan started from the add form returns focus
  to the bottom bar's Add button instead of the top of the page (#126).
- Android app: the top bar and tab bar no longer move when you scroll past
  the top or bottom, and the page scrollbar no longer runs over them (#105).
- Android app: long-pressing a page no longer selects its text and tapping no
  longer shows a grey box; pages ease in when they open (#105).

### Added (Android release)
- Signed Android release APKs are built from version tags and attached to
  GitHub Releases, and can be installed and updated with Obtainium (#102,
  #103). CI now builds the Android app and runs its unit tests on every pull
  request.

### Added (batch 15)
- Replacing the sync recovery code is now safe when another device is syncing
  at the same moment: other devices wait ("Another device is replacing the
  recovery code") and nothing is saved under the old code (#29).
- A first-run welcome that says your data stays on this device, with "Set up
  an account" and "Import a statement" (#97).
- New app icons from the Meridian brand pack: favicon, install icons and the
  Android launcher and notification icons (#99).
- A second audit pass (loading and error states, tablet widths, keyboard)
  in `docs/archive/design-rounds/AUDIT_2026-10-25.md` (#100).

### Changed (batch 15)
- Tablets (768px and wider) get the sidebar, as icons until 1024px; the bottom
  bar is for phones only (#98).
- Pages with no data yet show a clear next step instead of $0.00 figures; the
  key figures at the top show "—" on a new ledger (#97, #98).
- Reports opens on the latest month that has transactions (#97).

### Fixed (batch 15)
- The key figures at the top no longer touch the screen edge at tablet width,
  and take less room on phones (#98).

### Fixed (batch 15)
- Overview and Goals no longer say your budget and goals set aside too much
  when your cleared cash is simply below zero; they now say the cash balance
  is below zero.

### Changed (batch 14)
- Budget and Goals open on the same month as the key figures at the top, and
  moving between months on one keeps it on the other (#94).
- Budget rows show the same category colour as Overview's spending bar,
  meters say "$38.00 left" or "$54.00 over", and the unspent-money choice is a
  menu at the end of each row that saves straight away (#95).

### Fixed (batch 14)
- Number headers in chart data tables line up with their columns (#94).

### Added (batch 14, docs)
- A design for replacing the sync recovery code safely across devices,
  `docs/architecture/SYNC_KEY_REPLACEMENT.md` (#29); not built yet.
- A visual audit of every screen after design round 3, with screenshots and a
  ranked proposal, `docs/archive/design-rounds/AUDIT_2026-10-25.md` (#82).
- The plain-JSON Android capture queue (S-08) is accepted and documented (#84).

### Added (design round 3, batch 5)
- Phone layout (under 768px): a bottom bar with Home, Activity, a raised Add,
  Ask and More (the other pages are in a More sheet), and a new home with
  Left to spend (with a per-day guide), captured card purchases to confirm
  (Android app), budgets to watch, recent activity, goals, net worth and a
  link to the full budget.
- Add opens straight into typing a transaction, with "Scan a receipt
  instead"; the receipt scanner has "Type" to go back.
- On phones, Ask with no AI provider set up opens a short setup screen, or
  you can use the built-in assistant.

### Changed (design round 3, batch 5)
- On phones the month picker opens as a bottom sheet.

### Added (design round 3, batch 4)
- Budget shows **Ready to assign**: cleared cash not yet set aside for
  budgets or goals (the same figure as Goals' "Available to budget").
- When a category is over budget, Budget offers **"Cover $X from Ready to
  assign"**, which raises that category's amount by the overspend (or by what
  is ready), with Undo.
- **Copy last month** fills categories that have no amount yet with last
  month's amounts, with Undo.

### Changed (design round 3, batch 4)
- Budget: "Remaining" is now "Left to spend"; a Used column with a meter; a
  total row; the rollover choices have plain names (Release it, Keep what's
  left, Keep what's left or over); a line under the title says where the
  month stands.

### Changed (design round 3, batch 3)
- Design round 3: a new sidebar with the Meridian mark and Settings at the
  bottom, a quieter top row of figures (Net worth, Left to spend, Cash flow),
  and a line under each page title saying where the month stands.
- The Overview is laid out as panels in rows of two: net worth with its change
  since last month beside the month at a glance (left to spend, budget used,
  income and spending, and the first category over budget), then spending and
  budget, recent transactions and accounts, goals and the plan.
- Budget meters use a neutral colour until 90% used.
- On phones, the More list opens below the header instead of covering the
  page.

### Changed (design round 3, batch 2b)
- **Month picker.** On Overview, Net worth, Budget, Goals and Reports, the
  month between the arrows is now a button. It opens a small panel with a year
  stepper, a grid of the twelve months (the chosen month filled, this month
  outlined), "This month" and "Close". Picking a month closes it, and Escape
  closes it with focus back on the month button. It replaces the "Jump to
  month" date box.

### Added (design round 3, batch 2b)
- Shared popover, menu, styled select, tooltip and bottom sheet components,
  shown on the design-system page. They work with the app's strict security
  policy as it is (nothing inserts inline styles), and the page behind an open
  select or sheet cannot be reached by keyboard or pointer.

### Added (design round 3, batch 2)
- **Accent colour.** Settings › Appearance lets you pick Mint (default), Sky,
  Iris, Rose or Lime for buttons, links, the selected page and goal progress.
  Money colours never change with it. Saved on this device only.
- **Text size.** Small, Medium (default), Large or Extra large (15, 17, 19 or
  21px body text); the whole type scale moves together and nothing goes under
  14px. Saved on this device only.

### Changed (design round 3, batch 1)
- **Dark navy and mint look, one theme.** New colour, type and shape tokens:
  17px base text (nothing under 14px), Plus Jakarta Sans and Sora (self-hosted,
  nothing loaded from Google), 10/14/20px corners and taller rows. Page titles
  and lead figures use Sora. Text colours are chosen for low vision.
- **Meridian is dark only.** The Theme setting is removed from Settings ›
  Appearance; the app, its install colours and the offline page use the dark
  values.
- **Tables that are wider than the screen scroll sideways and can be reached
  with the keyboard**; Overview, Reports and Plan no longer clip or widen the
  page at phone width with the larger text.

### Added
- Android app: Captured spending has a "Remind me about purchases to confirm"
  switch (on by default) that turns Meridian's local purchase reminders on or
  off. Capture is unchanged, and Android's own notification permission still
  applies.

### Changed
- The Assistant now uses the AI provider, model and API key set up in
  Settings → AI providers (Anthropic or OpenRouter) and no longer has its own
  Claude key entry. It asks for its own consent each session, naming the chosen
  provider and model and who sees the data; consent given for scanning receipts
  does not count. The old Assistant-only key is moved into Settings for the
  session and the old entries are removed. The Settings provider selector is
  now labelled "AI provider".
- Settings → Sync now says that on the web, Sign out of Google and Turn off
  sync only sign out on this device: Meridian stays on your Google Account's
  list of apps with access until you remove it at Google Account permissions,
  and its access runs out within about an hour. The Android app says it also
  asks Google to remove its access. Web sign-out stays local only by decision
  (sweep finding S-04); no new network host. Docs: `SECURITY_PRIVACY_REVIEW.md`,
  `SYNC_DECISION.md`, `SYNC_SECURITY_REVIEW.md`, `SYNC_SETUP.md`.
- **Labels are in sentence case.** Readouts, table headers, the telemetry
  rail and chart tables no longer use small spaced-out capitals.
- **Spending is in the normal text colour.** Budget's Spent amounts are no
  longer in the link colour, and money going out in Overview's recent
  transactions is no longer red. Green stays for money in.
- The Assistant's consent text now says what the summary really includes: your
  category, goal and plan names as well as the figures, but no account names,
  payees or individual transactions (it said "Totals only"). The README and the
  security docs say the same.

### Changed (design round 2, batch 5)
- **Budget uses the shared page parts.** A summary row (Assigned, Carry in,
  Spent, Remaining), the shared month control with a month picker, category
  names instead of ids, and no "no assignment" badge. Figures, rollover and
  the drill-down are unchanged (#69).
- **Settings is titled "Settings" and has section links** (Accounts,
  Categories, Rules, Data, Sync, AI providers, Appearance), with links such
  as /settings#rules. Data-management buttons are no longer full width (#70).
- **Transactions has one Import button** that asks CSV or bank statement, and
  a More menu for Export CSV and Shortcuts (Shortcuts is hidden on touch-only
  devices). A row's Delete shows on hover or keyboard focus and is always
  shown on touch screens. The import dialogs use the shared form controls and
  notes (#71).
- **Calmer chart colours and plainer labels.** Overview and Reports charts use
  a muted palette that still meets contrast in light and dark. A category that
  no longer exists shows as "Deleted category", and the Reports Type column
  says "Spending" or "Refund" instead of "Charge" or "Net refund". No figures
  change (#72).
- The Delete button on each goal is a quiet button; deleting still asks for
  confirmation (#73).

### Security
- **Security sweep of the app, sync, AI and Android code** found no serious
  issues, and its hardening fixes are listed below (#77–#80). Web sign-out
  not revoking the Google token (S-04) was accepted and documented (see
  Changed above); the plain-JSON capture queue (S-08) is open as #84.
  See docs/archive/audits/SECURITY_SWEEP_2026-10-14.md (#64).
- **Captured bank alerts are accepted only from the exact apps.** The Android
  app and the app code now take DBS digibank (`com.dbs.sg.dbsmbanking`), POSB
  digibank (`com.dbs.sg.posbmbanking`) and Google Wallet by their full package
  names, so another app whose name merely starts with `com.dbs.` can no longer
  queue a purchase to confirm. If a real alert stops appearing, check the
  package name first (#77).
- **PDF receipts go to the AI provider as `receipt.pdf`**, not under their own
  file name, and the scan dialog now says a PDF is sent exactly as chosen
  (nothing inside it is removed, unlike a photo) (#78).
- **The Android app now has a Content-Security-Policy.** It is built from the
  same policy as the website and adds no hosts. It has not been checked on a
  phone yet (#79).
- **Google sign-in asks only for what sync needs** and refuses a sign-in whose
  token carries any other permission, on the web and in the Android app. The
  Android file-sharing paths used for receipt camera photos are narrowed to the
  app's own Pictures folder. The security docs now say which details of a sync
  conflict copy Google can read, and list `@capacitor/core` and `uqr` (#80).

### Fixed
- **Restoring a sync conflict copy closes its dialog.** The confirmation used
  to wait for the next sync to finish, so a slow or failed sync left it stuck
  open with Cancel and Restore copy not responding. It now closes once your
  data is restored; the sync carries on in the background and any problem
  shows in Settings → Sync as usual (#75).
- **The page behind an open dialog no longer scrolls.** This applies to every
  dialog; long dialogs still scroll inside themselves, including on phones
  (#75).
- **Budget now uses net spending, so a refund refills the envelope.** A
  category whose refunds outweigh its charges used to count as spending, which
  shrank the envelope; it now shows "Refunded $X", raises what is left, and
  carries over like any other surplus. Budget, Reports and Overview agree, and
  the Overview meters and the assistant say "refunded" instead of showing a
  negative amount (#65).
- **First-account setup offers only two-decimal currencies.** The Currency
  field is a list (USD, EUR, GBP, SGD and similar) instead of free text, so a
  ledger can no longer be created in a currency the app would round wrongly,
  such as JPY or KWD. Existing accounts are unchanged (#66).
- **Android: bank marketing messages no longer show up as captured
  spending.** The app only keeps DBS and Google Wallet notifications that
  contain a currency amount (an upper-case code such as SGD, or S$ / $), on
  the phone and again when the list opens (#60).
- **Android: Google Drive sync works in the app.** Sign-in now uses Google's
  native Android authorization instead of a web page Google blocks inside
  apps, with silent renewal, cancel handling and sign-out that revokes access.
  Needs an Android OAuth client in Google Cloud Console; see
  docs/ANDROID_APP.md (#61).
- **Android: two different purchases are no longer merged into one.** A DBS
  alert and a Google Wallet alert are shown as one purchase only when the
  amount and the named currency match, they are within 10 minutes, and the
  Wallet card name fits the DBS card (the same last four digits, or a DBS or
  POSB name). Otherwise they stay separate, so a purchase can't disappear
  unreviewed (Codex review of #63).
- **Resolving a sync conflict no longer causes a false one on the other
  device.** After you keep one side, the other device no longer reports an
  "older cloud copy" conflict.
- **Clearing a budget assignment really clears it.** The amount field empties
  and the rollover resets, so saving afterwards no longer brings the cleared
  amount back. Keyboard focus stays in the row after Save and Clear.
- **Plan projections no longer count a partial first month as a full one.**
  If your records start partway through a month, that month is left out of
  the income and spending averages (unless it's the only month). Goal
  completion also rounds consistently when a goal's saved amount is below
  zero.
- **The transaction form handles archived accounts and categories.** New
  entries default to an active account (and a different active "To" account),
  choosing Split clears the single category, an archived category on an
  edited row stays visible and is kept on save, the Category field shows a
  note instead of a free-text box when there are no categories, and each
  split Remove button names its line.
- **Editing a rule with an archived category shows that category.** It
  appears as "Name (archived)" and is kept on save, instead of showing
  "Choose category". The Move up and Move down buttons also have screen-reader
  names that start with their visible text.
- **Receipt totals with a comma decimal mark read correctly.** "12,50" or
  "1.234,50" now pre-fills as 12.50 or 1234.50 instead of 1250.00. Totals
  that could be read more than one way are left empty for you to type.
- **CSV imports check currency symbols.** A file whose amounts carry a symbol
  your account's currency can't be (for example £ into a USD account, or $
  into a EUR account) is refused before anything is imported. The
  excluded-rows CSV export now escapes text that a spreadsheet would treat as
  a formula.
- **Chart axes use your ledger's currency.** The cash flow and projection
  charts no longer always show "$".
- **Restoring a backup with mixed currencies is refused with a clear
  message.** This covers accounts in different currencies, split or transfer
  amounts in another currency, and goal contributions in a different currency
  from their goal. Your current data is left untouched.
- **A storage failure no longer leaves Meridian on "Loading" forever.** If the
  storage component fails to load or doesn't start within 30 seconds, you see
  the storage error screen with a Reload option. If it stops working later,
  you're told your last change may not have been saved.
- **A page error no longer blanks Meridian.** You get a message with a Reload
  button instead, and the navigation keeps working, so you can go to another
  page. If a page couldn't be downloaded after an update, it says a new
  version may be available.
- **"Reload to update" works after another tab installs the update.** The
  banner now says when Meridian has already updated and only needs a reload.
- **Keyboard focus stays put around confirmations.** Undoing an import or
  deleting a plan scenario moves focus to the safe choice, back to the button
  you pressed if you keep it, and to the result afterwards. Screen readers
  also read a checkbox's hint, such as the Assistant privacy consent.
- Budget assignments now use the ledger's currency. Saving an assignment in a
  EUR or other non-USD ledger no longer prevents Budget, Goals, Plan and
  Overview from loading. Assignment saves reject a mismatched currency before
  writing (issue #19).
- **Replacing the sync recovery code no longer deletes another device's
  data.** It now stops with a plain message while a conflict is waiting or
  when another device has synced newer changes, and saved conflict copies are
  kept under the new code instead of being deleted. Copies encrypted under
  the old code are removed from Google Drive afterwards; if Drive refuses,
  Meridian keeps trying on each sync and says so in Settings → Sync.

### Added
- **Android app (preview).** Meridian packaged with Capacitor, with a
  notification listener that turns DBS / POSB and Google Wallet card alerts
  into purchases to confirm under Transactions → Captured spending. Nothing
  reaches the ledger until you check and save it. Sideload only; see
  docs/ANDROID_APP.md.
- **Android: a notification when a purchase is waiting to confirm.** One
  local notification (amount and merchant, or a count when several are
  waiting) that opens Captured spending when tapped and clears when the list
  is empty. Capture still works if notifications are off (#62).
- **Android: Meridian's logo as the app icon and splash**, including Android
  13 themed icons (#61).
- **Scan receipts into transactions.** Transactions → Scan receipt takes a
  phone photo, an image or a PDF. With an AI provider set up in Settings → AI
  providers (Anthropic or OpenRouter, with your own key), the merchant, date,
  total and currency are read for you after you agree, once per session, to
  send the receipt to the named provider and model; without one, you type the
  details in. Nothing is saved until you check the form. The category comes
  from your own rules. If the receipt matches a transaction already in the
  account (same amount, within 3 days), you choose: don't add, fill in only
  its empty memo and category, or add anyway. Receipt images are never stored.
- **Sync between devices through Google Drive.** Sign in with Google in
  Settings → Sync, start syncing on one device and join on others with a
  recovery code or QR code. Data is encrypted on the device before upload
  (Google cannot read it) and kept in Meridian's hidden Drive app folder.
  Sync runs automatically while the app is open; if two devices changed data
  before syncing, the app asks which copy to keep and saves the other as a
  conflict copy. Needs `VITE_GOOGLE_CLIENT_ID` at build time
  (`docs/SYNC_SETUP.md`).
- **Transactions ledger tools.** Search and filters are kept in the page
  address, so a filtered view survives a reload. Filters sit behind a
  "Filters (n)" button and show as removable chips. Pages hold 25, 50 or 100
  rows, and a Category column shows each row's category.
- **Bulk actions.** Select rows to open a bulk bar: categorize them in one
  step (every row changes, or none does), or delete them after a confirmation.
- **Undo for deletes.** Deleting a transaction or transfer happens straight
  away, with an Undo button that brings back its splits, import link and
  source record. Undo stays available when other messages appear. If the
  records it would bring back now clash with the ledger, Undo says so and
  changes nothing.
- **Keyboard shortcuts** on the Transactions page: `/` search, `n` new
  transaction, `j` and `k` move, `x` select, `e` edit, `?` shows the shortcut
  list, and Ctrl/Cmd+Z undoes a delete.
- **"Save and add another"** in the transaction editor saves the entry and
  starts a new one.
- **Toasts.** Short messages appear in one place, one at a time, with at most
  one action. Screen readers hear them without focus moving. They stay for
  10 seconds and pause while hovered or focused.
- **Missing data is not replaced silently.** If the local database has gone
  or is empty, Meridian explains it and offers Retry, or "Start with an empty
  database" after a confirmation.

### Changed
- Removed the unused persistence spike code. Its unique tests now run
  against the production Store, and migrations are still proved from every
  schema version (#67).
- Month navigation announces the selected month politely to screen readers
  while keeping focus on the navigation buttons.
- **Plain-language copy.** Engine terms such as "clamped", "provenance" and
  "liquid" are replaced with everyday words. Dates read as dates, not as
  `2026-10-09` keys, and account types have readable labels. "Available
  capacity" is now "Available for goals"; it is the same figure as "Available
  to budget", never below zero.
- The Overview and Budget empty states link to the next step ("Add your first
  account"; Settings, to add categories).
- Goals deadline warnings are announced politely (`role="status"`) instead of
  as alerts.
- Every page uses the same header. Overview, Net Worth, Goals, Plan, Reports,
  Investments, Assistant and Settings share the same readout rows, callouts
  and month navigation. Settings lists use the same table as the rest of the
  app. Decorative side stripes and the small labels above headings were
  removed.
- The telemetry rail shows "—" when a figure is unavailable instead of $0.00,
  and fits 375px-wide screens.

### Changed
- Statement and CSV imports now also flag a possible duplicate when a
  transaction you typed or scanned has the same amount and is dated up to 3
  days from the bank's line (banks post purchases a day or more later).
  Imported transactions still need the exact date.

### Security
- CSP `connect-src` now also allows `https://openrouter.ai` (receipt scanning
  with an OpenRouter key only). API keys are kept for the browser session
  unless you choose "Remember on this device".
- CSP `connect-src` now also allows `https://www.googleapis.com` (sync only);
  `Permissions-Policy` allows the camera for this origin, used only by
  "Scan QR code".

### Accessibility
- Delete confirmations (transactions, transfers, goals, contributions,
  holdings) now use an accessible in-app dialog instead of the browser's
  `confirm` box, with the same wording. The CSV and statement import wizards
  are modal dialogs that close with Esc and return focus.
- Transaction and goal editors focus their first field when opened and the
  invalid field after a failed save, and return focus on close.
- Changing page moves keyboard focus to the main content; on phones a focused
  control is never hidden under the header or tab bar.
- Single-key shortcuts in the ledger can be switched off (WCAG 2.1.4,
  Character Key Shortcuts).
- The bulk action bar and Settings lists have accessibility fixes from review.

### Fixed
- **Key figures update after a save.** Net worth, Budget remaining and Month
  cash flow in the shell rail refresh without navigating away. A burst of
  saves shares one refresh after a short pause.
- **Saving an open edit form no longer undoes a bulk categorisation.** If you
  open a transaction to edit it, then bulk-apply a category to that same row,
  the open form reloads from the saved row and a message says so, so Save
  changes keeps the new category. Unsaved edits to that row are discarded.
- **Split expenses no longer need a minus sign on every line.** In the
  transaction form, split amounts are entered without a sign, the same as the
  main Amount: an expense of 50 split 10 + 40 now saves, and an income split
  stays positive. Editing a saved split shows its line amounts without a sign
  and saves back exactly as it was. A minus in front of a split line marks a
  refund or reversal in the opposite direction.
- **Loading and failure screens now have a real page heading.** The "Opening
  your local database…" and Transactions loading screens, the storage failure
  screens ("open in another tab", missing, unreadable, too new) and the
  Transactions "couldn't read your accounts" error each have exactly one
  top-level heading, so screen readers and keyboard users land on a named
  page. Empty-state titles elsewhere are now headings too. Nothing looks
  different.
- **Net worth matches its date.** The Dashboard and Net Worth headlines say
  "As of {month-end}"; they now show net worth through that date. When later
  cleared activity exists, today's figure is shown beside it, labelled
  "Today", and the market value is labelled as today's. The data sent to
  Claude scopes the two figures the same way. Calculations are unchanged.
- A browser without the private on-device storage the app needs now gets a
  clear explanation instead of a technical error. The app still refuses to
  run on storage that could lose data.
- **A failed storage start no longer deletes local data.** The storage
  library's cleanup after a failed start removed the whole database folder.
  The build now replaces that step with one that releases the files and keeps
  the data, and the build fails if the library code changes from the reviewed
  version.
- Unreadable local storage is reported as such, its files are left alone, and
  it is not retried automatically.
- **Opening Meridian in a second tab** no longer fails with a raw database
  error or shows $0.00 in the telemetry rail. The second tab says the app is
  open elsewhere and offers "Use here", which moves the app to that tab. The
  first tab finishes its pending saves before it lets go. Browsers without Web
  Locks are refused with an explanation.
- **A transaction and its provenance save together**, and an import's commit
  and its read-back check run in one transaction. A failure can no longer
  leave one without the other.
- A database written by a newer version of Meridian is refused with a plain
  message and a Reload button, not a technical error.
- Sync stops when the local store leaves its ready state, and never marks data
  as synced after it has been stopped.
- After the database is closed, the database worker refuses further
  operations instead of reopening it.

### Testing
- New E2E journeys for ledger keyboard use, bulk actions, undo and
  URL-synced filters; delete-flow and table and readout expectations updated.
- Unit and E2E assertions follow the new wording.
- New keyboard journey tests (`e2e/keyboard.spec.ts`).
- Opt-in Firefox/WebKit storage check: `npm run test:e2e:matrix`. Results are
  in `docs/research/BROWSER_MATRIX_RESULTS.md`; this is a measurement, not a
  support claim.
- The assistant E2E test pins its clock inside the test data's months, so it
  no longer fails after September 2026.

## 1.0.0 — 2026-09-30

The first stable release: `1.0.0-rc.1` plus the fixes below, found during
release-candidate verification.

### Security
- Test-data links (`?seed=…`) and the developer persistence page no longer
  replace the local database on a real deployment; they work only on a local
  development host. See `docs/archive/release-1.0/RC1_VERIFICATION_REPORT.md`.

### Fixed
Details are in `docs/archive/release-1.0/INDEPENDENT_RELEASE_VERIFICATION.md`.

- **Overlapping saves are independent.** Two saves that ran at the same time
  could become one database transaction. One save's failure could then undo
  the other's completed change, or a failed save's changes could be kept.
  Each save now completes or fails on its own. A save that belongs inside
  another now joins it only when it is made through that transaction's handle.
- When local storage cannot be opened, the error now names the real cause,
  and "Try again" no longer leaves the previous database worker running.
- The dashboard's Plan card now shows the same projection that "Open the
  plan" opens, even when the dashboard is showing an earlier month.
- The assistant no longer calls net worth across all dates "as of the end of"
  the month when transactions are dated later than that month.
- **Opening another transaction while the editor is open now shows that
  transaction.** The editor used to keep the previous values, so saving could
  overwrite the newly opened transaction with another one's details, or add a
  duplicate transfer.

## 1.0.0-rc.1 — Roadmap Stages 13–20

Reports for each stage are in [`docs/roadmap/`](docs/roadmap/README.md).

### Added
- **Import (Stage 13):** OFX/QFX and QIF statements, more CSV formats
  (separators, date and amount formats, debit/credit columns), duplicate
  detection against the ledger and across sources, saved column mappings,
  statement reconciliation, and an import history with undo.
- **Reports (Stage 14):** income mix, cash flow, category trends and
  net-worth breakdown views, with period selection and drill-down to the
  transactions behind every figure.
- **Plan (Stage 15):** long-term projections from your real starting point
  with saved, comparable scenarios, planned events, milestones and financial
  independence, all computed exactly on the device.
- **Investments (Stage 16):** cost basis, asset classes, contributions and
  withdrawals, gains, allocation, and net worth at market value beside the
  book figure.
- **Dashboard (Stage 17):** the Overview now brings together market-value net
  worth, a six-month cash-flow chart, savings rate, spending by category,
  budget and goal progress, the portfolio and your plan.
- **Assistant (Stage 18):** ask questions about your own numbers. Answers are
  calculated on the device with linked sources; Claude can be used with your
  own key, explicit consent and a preview of exactly what is sent.
- **Appearance (Stage 19):** light, dark or match the device.

### Changed
- Phones reach Reports, Investments, Assistant and Settings through a More
  menu (Stage 19).
- Text and control colours meet WCAG 2.2 AA in both themes (Stage 19).
- Pages load on demand; the initial download is less than half its previous
  size (Stage 20).
- Imports over 10 MB and backups over 100 MB are refused with advice
  (Stage 20).

### Security
- Production security headers including a strict Content Security Policy
  (Stage 20). See `docs/SECURITY_PRIVACY_REVIEW.md`.

### Data
- Schema v8 and backup format 4 (formats 1–3 still restore).
