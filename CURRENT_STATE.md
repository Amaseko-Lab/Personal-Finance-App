# Current state (2026-12-29)

## 2026-12-29 — Version 1.12.0

- Released as 1.12.0 (#207).
- DBS bank account alerts are read (`parseDbsAlert`, `CaptureNotificationText`):
  PayNow sent, money received, NETS Scan & Pay, Funds Transfer and Bill
  Payment. Only the PayNow sent wording comes from the owner's phone; the
  others come from public examples. PayLah! top-ups are not read.
- Ask lists a month's biggest spends and top shops, and an AI provider can
  propose adding or recategorising transactions, each confirmed by the person
  (`month-detail.ts`, `proposals.ts`, `changes.ts`). The data slice now holds
  the top shops and up to 20 biggest spends (owner decision, 2026-12-29). Not
  tried with a real AI provider.
- Follow-up: the Android reminder can still pair a MariBank PayNow with a
  Google Wallet alert of the same amount (the app itself keeps them apart).

## 2026-12-20 — Version 1.11.0

- Released as 1.11.0.
- To confirm (CapturedReview) rebuilt to the owner's 2026-12-20 board
  (`Confirm.dc.html`, `ConfirmUnreadable.dc.html`) (#205). Confirm now needs
  merchant, amount, account and category. Type and Status kept as chip rows
  (not on the board). Not built: the board's Google Wallet link, "Report a
  misread alert", and colours for a new category (no stored colour).

## 2026-12-18 — Version 1.10.0

- Released as 1.10.0.
- Money owed (#202): schema v12 adds `owed_items`; backup format 8 carries
  them (formats 1-7 still restore). Android posts the reminders with
  inexact alarms (no exact-alarm permission) and schedules them again after
  a reboot or update (`RECEIVE_BOOT_COMPLETED`). The web app shows the items
  but posts no notifications. Not yet checked on a physical phone.
- Phone top bars stay on screen as a card, the Android app no longer pinch
  zooms, and To confirm can save Money in (#201).

## 2026-12-18 — Version 1.9.0

- Released as 1.9.0: merging the changelog heading tags `v1.9.0` and the
  release workflow publishes the signed APK (#192).
- Captured purchases, the capture notification and Transaction details on a
  phone follow the approved board (#193, #194, #195). Transaction details
  still lacks Bank description, Added from and Exclude from budget, which
  need new saved fields.
- MariBank card authorisation alerts are read. Other MariBank wording, such
  as a Fund Transfer to an own card, is not.
- CI runs typecheck, unit tests and the Android build on pull requests;
  browser tests run by hand before a release, and main is not re-tested
  after merge (#197, #198).

## 2026-12-16 — Version 1.8.0

- Released as 1.8.0 (tag `v1.8.0`; the tag workflow builds the signed APK).
- Schema v11 adds `transaction_attachments` (a note and a receipt photo per
  transaction). Backup format 7 carries them (#190).
- Add transaction and Ask Meridian on a phone follow the approved board
  (#188, #189); the app icons use the Meridian logo (#187).

## 2026-12-13 — Phone screens and captured purchases

- Activity previews waiting purchases on Android. Review them newest first
  with Save & next or leave one for later. Each purchase still requires
  confirmation and the existing duplicate check. New alerts wait for the next review.
- Updated phone navigation and transaction details, added portfolio filters
  and linked the selected net worth month to its account changes.
- Tested with a simulated notification queue and Chromium phone layouts.
  A physical Android device and manual screen reader checks remain unverified.

## 2026-12-02 — Repo cleanup

- Finished docs moved under [docs/archive/](docs/archive/README.md): stage
  reports, release-1.0 reports, design rounds 2 and 3 and the design audits,
  security and bug-hunt sweeps, the old plans from `.hermes/plans/`,
  `CONTEXT.md`, the encrypted-backup plan and format. `IDEA.md` and
  `docs/DEVELOPMENT_POLISH_NOTES.md` are deleted.
- The audit screenshots (2026-10-25 and 2026-11-18) are removed from the
  tree; they remain in git history at commit `edfabac`.
- Merged branches are deleted on GitHub. Unmerged leftovers are kept as
  `archive/*` tags.
- Dead UI code removed: `SectionPlaceholder`, the `src/app/shell/index.ts`
  barrel, `Divider` and `useFocusOnMount`.
- The live docs now point at design round 4 (merged: #153, #154), schema
  v10 and backup format 6 (see "Where things live").

## Where things stand

- **Android 1.9.0** is the latest signed APK (tag `v1.9.0` on GitHub
  Releases, built by the release workflow); Obtainium can install and update it
  with a read-only GitHub token ([ANDROID_APP.md](docs/ANDROID_APP.md)).
- **Version 1.0.0** is released. `main` adds post-1.0 work on top of it:
  design round 1 (plain-language UI, second-tab handling, data safety, ledger
  keyboard and bulk actions; PR #6), encrypted Google Drive sync (set up and
  working, confirmed by the owner on 2026-10-10), and receipt scanning with
  Settings → AI providers.
- **Schema v11, backup format 7.**
- **Design round 4 is merged** (#153, #154) and has since been replaced by the
  Meridian design system, [meridian-ds/DESIGN.md](meridian-ds/DESIGN.md).
- **Bug hunt fixes are on `main`.** All P1 and P2 findings from
  [CODEBASE_BUG_HUNT_2026-10-10.md](docs/archive/audits/CODEBASE_BUG_HUNT_2026-10-10.md) are
  fixed (batch 1: issues #18–#22; batch 2: issues #31–#43), and all three of
  the report's decisions are done (batch 4: Budget uses signed net spending,
  #65; AccountSetup offers only two-decimal currencies, #66; the dead
  persistence spike code is deleted, #67). Assignments already saved in the wrong
  currency before #19 are not repaired, and a ledger created before #66 in a
  zero- or three-decimal currency keeps its currency (the JPY display rounding
  finding applies only to those).
- **Open follow-ups:** the owner's one-off Drive list-timing check for the
  sync recovery-code lock (#29, built 2026-10-25; checklist in
  [SYNC_SETUP.md](docs/SYNC_SETUP.md)). The intermittent Chromium crashes in
  CI's E2E job (#49) were closed on 2026-11-05 after CI stayed stable since
  PR #57 (full Chromium in new headless mode).
- **Agent workflow:** agents work one GitHub issue each in Orca; the lead
  session reviews, opens one PR per batch, and merges once CI is green and
  Codex has no open comments (owner's standing approval, 2026-10-11). See
  [docs/AGENT_WORKFLOW.md](docs/AGENT_WORKFLOW.md).
- **Design round 3 (the dark navy and mint redesign), all batches done**
  (#87, #88, #90, #91, #92, #93): dark-only tokens, self-hosted fonts, a
  17px type scale, the accent colour and text size preferences, the Radix and
  vaul primitives with the MonthNav month picker, the new shell and
  Overview, Budget, and the phone layout (bottom bar, mobile home, month
  sheet). Brief:
  [DESIGN_ROUND_3_REDESIGN.md](docs/archive/design-rounds/DESIGN_ROUND_3_REDESIGN.md).
- **Design round 2, P1–P2 done** (batch 5: #69–#73): Budget, Settings, the
  ledger header and import dialogs, and chart colours are on the shared
  design system. What is left of the brief is the P3 list and the deferred
  ledger features in
  [DESIGN_ROUND_2_CONTINUATION.md](docs/archive/design-rounds/DESIGN_ROUND_2_CONTINUATION.md).
- **Security sweep (2026-10-14, #64):** no P0/P1 findings, and its fixes are
  done (batch 6: exact DBS/POSB package names for capture, #77; PDF receipts
  sent as `receipt.pdf`, #78; meta CSP in the Android bundle, #79; token
  scope check, narrower FileProvider and doc clean-ups, #80). Web sign-out
  stays local only (S-04, accepted and documented 2026-10-17; Settings says
  so). Still open: captured alert text is stored as plain JSON in the app's
  preferences (S-08, #84), accepted by the owner on 2026-10-25 and
  documented. Report:
  [SECURITY_SWEEP_2026-10-14.md](docs/archive/audits/SECURITY_SWEEP_2026-10-14.md).
- **Assistant on the shared AI providers (2026-10-17):** it no longer has its
  own Claude key entry; it uses Settings → AI providers and asks for its own
  consent each session.
- **Next work:** candidates in [NEXT_STAGES_PLAN.md](docs/NEXT_STAGES_PLAN.md)
  (top table); the redesign (#82): first run, tablet shell and brand icons are
  done (batch 15), Settings is split into one page per section (#104),
  Transactions is reworked (batch 16, #110–#113), and Budget, Goals,
  Investments, Plan and Reports are finished (batch 17, #115–#117),
  categories show as colour chips (batch 18, #119; no icons, by the owner's
  choice), Settings shows sync and backup status (batch 19, #121), and
  loading screens and the page ease-in are done (batch 20, #123), the
  phone follow-ups from batch 16 are fixed (batch 21, #125–#127), Add on
  a phone is its own screen (batch 23, #138), and every phone screen is
  decluttered (batch 24, #139). Every item
  in the [AUDIT_2026-10-25.md](docs/archive/design-rounds/AUDIT_2026-10-25.md) proposal is
  now done; batches 16–21 still need a check on a real phone; held: new motion such as animated figures (needs a
  screen-recording review), and the look of the "another tab" and "could not
  be opened" states (audit P3).
- **Running the unit tests needs Node 24 or later.** The tab-lock and takeover
  tests use `navigator.locks`, which Node 22 lacks; under Node 22 the 22 tests
  in `src/test/persistence/{tab-lock,tab-takeover,worker-client,worker-open-failure}.test.ts`
  fail with "This browser has no Web Locks". The browser (E2E) suite is
  unaffected.
- **Android app (preview, sideload only):** Capacitor wrapper with DBS /
  Google Wallet notification capture (MariBank alerts too, shown as-is with
  no parser yet, #129), local "purchase to confirm"
  notifications (with a Meridian on/off switch for them), Meridian icon, and
  native Google sign-in for Drive sync
  (issues #60–#62). Capture was tested on the owner's phone; the batch-3
  changes (marketing filter, notifications, native sync) still need a phone
  check, and sync needs the owner's Android OAuth client in Cloud Console.
  See [docs/ANDROID_APP.md](docs/ANDROID_APP.md).
- **Not verified:** a real Anthropic or OpenRouter receipt read, a real
  Anthropic or OpenRouter assistant answer, and phone camera capture; no
  independent crypto review of sync. After batches 6 and 7, check on the
  phone: a real DBS/POSB alert is still captured, a receipt photo still
  attaches from the camera, the Android app boots with its new CSP, Google
  sign-in still works on the web and on the phone, the reminder switch clears
  and restores the reminder, and the S-04 wording in Settings → Sync reads
  right (web and Android).
- Older entries (Secure Sync Phase 0, the 1.0.0 release record and the
  repository-stage history) are in
  [docs/archive/CURRENT_STATE_HISTORY.md](docs/archive/CURRENT_STATE_HISTORY.md).
  The superseded Secure Sync programme documents are in
  [docs/archive/secure-sync/](docs/archive/secure-sync/).

## Where things live

- Schema **v11**, backup format **7** (older formats restore), migrations proved from
  every version (`src/test/persistence/migration-chain.test.ts`).
- Security headers: `src/security/headers.ts` → `vercel.json` and `vite preview`.
- Security and privacy review: [`docs/SECURITY_PRIVACY_REVIEW.md`](docs/SECURITY_PRIVACY_REVIEW.md).
- Test seeds: `?seed=1|history|large|reports|portfolio` (opt-in URL param,
  honoured only on `localhost`, `127.0.0.1` and `[::1]`).
- Storage install guard (build-time, must be re-reviewed on a sqlite-wasm
  upgrade): `src/persistence/browser/sahpool-install-guard.ts`.
- AI providers and keys: `src/ai/` (keys in session storage, or `localStorage`
  when the person chooses to remember one; never in the database or backups);
  the assistant and receipt scanning both use them.
- Receipt reading and duplicates: `src/receipts/`.
- Agent workflow (Orca + GitHub issues, review, PRs): [`docs/AGENT_WORKFLOW.md`](docs/AGENT_WORKFLOW.md).
- Drive sync: `src/sync/`, `src/app/sync/`; setup in [`docs/SYNC_SETUP.md`](docs/SYNC_SETUP.md).
- Next candidates: [`docs/NEXT_STAGES_PLAN.md`](docs/NEXT_STAGES_PLAN.md) (top section);
  the design system: [`meridian-ds/DESIGN.md`](meridian-ds/DESIGN.md).

---

# Batch 7: assistant providers, reminder switch, S-04 (2026-10-17)

Three tasks, each by a Claude Sonnet 5.5 session in its own worktree, reviewed
and combined by the lead session. No schema or backup-format change, no new
dependency, no new network host. S-08 (the open security leftover) is filed as
#84.

## 2026-11-18: Import ownership stays consistent (PR #160)

- `TransactionRepository.update` releases an import-owned row from its batch
  when an edit changes amount, kind, account or adds splits;
  `delete`/`deleteEntries` release it too and `restoreEntries` puts it back.
- A batch's `accepted_count` / `accepted_total_cents` are derived from its
  rows: `validateBackup` recomputes them on restore and `createStore` runs
  `repairImportBatchCounters` on open (one aggregate UPDATE, only differing
  batches). An emptied batch stays at 0/0. This addresses the "import batch …
  count or total mismatch" sync conflict seen on the phone (2026-11-20); not
  yet confirmed on a released Android build.
- A detached row no longer matches by dedupe key on re-import; with unchanged
  date and amount it still shows as a possible duplicate.

## Design round 4, steps 1–5 (2026-11-16)

Brief (removed, superseded by the Meridian design system): design round 4; all five steps are on
`design/round-4-foundation`; no PR yet.
- Step 1: tokens (near-black neutrals, Plus Jakarta Sans only, 25px section
  titles), press feedback, floating Assistant button on web, telemetry rail
  and its tests removed.
- Step 2: Overview and phone Home use the section pattern (25px title over a
  rule, no panels).
- Step 3: desktop Transactions drops the Type column; 768–1023px moves
  category and account under the payee. Phone Activity groups rows by day in
  one table (one tbody per day; heading rows carry no data-ledger-row). Phone
  Add saves transfers in place through addTransfer with the full form's
  checks; splits still use the full form. New: useIsNarrow (under 1024px),
  day-groups.ts.
- Step 4: Budget rows have one status (signed Left on wide tables, the
  compact remainder on narrower ones) and the meter alone under Used; only
  the phone's "carried deficit" and "archived" badges remain. Goals use the
  section pattern with a goal-status-<id> line; suggested monthly is no
  longer shown (it differs from required only when the deadline callout
  already says so).
- Step 5: Plan, Reports, Investments and Settings use the section pattern;
  Reports intros are behind InfoTip on every width; duplicate figures
  removed (Plan KPI notes, Reports net worth tfoot, per-account
  `market-value-<id>` and the holdings footer value on Investments).
  `EmptyState` has no box and a section-size title; the loading shape is one
  figure and three rows. Motion: only transform and opacity transition
  (colour transitions removed from Button, Field, Select and the appearance
  options); hover effects sit behind `(hover: hover) and (pointer: fine)`.
  Checked at 1440px and 375px with the seeded data. Not done: desktop
  explanations on Investments, Sync, AI providers and Data are still inline
  (tests assert some; the security ones must stay visible); Reports still
  shows "All income" and "Net spending, all categories" totals that tests
  assert; the Reports net worth view has four equal readouts and no lead.
- Open: the transfer route still wraps under long memos at 1440px; the red
  and Iris contrast question; the phone Goals header puts New goal on its
  own row.

## Budget editing on a phone (2026-11-06, batch 25: #146)

- The owner found changing a budget on a phone confusing (#146). The design
  follows the references the owner agreed to on 2026-11-06: YNAB, Copilot
  and Goodbudget open an editor when you tap a category, and Monarch's
  phone list shows only the budget and what is left.
- Under 768px Budget is a list, not the reflowed table: each category is
  one button with its name, a bar and "$X left of $Y" (or "No budget yet").
  Tapping it opens a bottom sheet (`Drawer`) with one amount field, quick
  fills "Same as <last month>" and "Spent in <last month>" (they only fill
  the field), "Spent in <month>" opening the transactions behind it, the
  month-end choice as three radios with one-line hints, Clear budget and
  Save. Amount and policy save together through the existing
  `setAssignment`; no schema, backup or money change. `BudgetRow` gains
  optional `previousAssigned` and `previousSpent`.
- The `none` policy is now labelled "Start fresh" (was "Release it")
  everywhere. Tablet and desktop keep the table.
- Not yet checked on a phone; that needs a new APK.

## Phone declutter (2026-11-06, batch 24: #139)

- Owner-approved cut list (2026-11-05):
  [PHONE_DECLUTTER_2026-11-05.md](docs/archive/design-rounds/PHONE_DECLUTTER_2026-11-05.md),
  group A plus the recommended answer to all eleven layout decisions.
- Phone only (`useIsPhone()` or the 767px query), except shared status texts:
  sync ("Synced 5 min ago"), backup ("Last backup: …"), and the PWA and sync
  banners, which are one short line with an icon action everywhere.
- Shared pieces: `IconButton` (icon, accessible name, desktop Tooltip,
  48px target) and `InfoTip` (an Info button whose note opens in place,
  because a Popover is inert inside the native modal dialogs) in
  `src/components/ui`; `Drawer` gains `hideTitle`; `MonthNav` uses chevron
  icons and a Close ×, and on a phone its "This month" lives in the picker.
- Shell: no figures rail and no wordmark on a phone.
- Kept on purpose, against the list: the split-line refund hint (shortened),
  the import review "Excluded" count and the CSV step-2 separator (neither is
  a duplicate), the opening-balance sign hint, the API key status still
  says whether a key is remembered on the device or kept for the session,
  the import chooser's "read on this device and is not uploaded" line, and
  the receipt scanner's up-front "An AI provider is needed" note (short).
  Plan and Investments keep their empty-state headings.
- Not yet checked on a phone; that needs a new APK. #136 is done once this
  merges.

## Phone Add screen (2026-11-05, batch 23: #138)

- Design agreed with the owner on 2026-11-05: an own number pad; after Save
  the screen stays with an empty form; one Note field saved as the memo (a
  separate payee would need a schema change); full screen with no bottom bar.
- `/add` (`src/app/transactions/AddScreen.tsx`) opens from the phone bar's
  Add, the phone's empty Transactions state and the first-run "Add your
  first transaction" link. On desktop `/add` forwards to Transactions with
  the add form open. Transactions on a phone shows the list; the full form is
  still reached through "Transfer or split" and by editing a row.
- The amount is a magnitude typed on the pad (or a keyboard): at most nine
  whole digits and the currency's decimals (none for a zero-decimal
  currency, never more than two), parsed with `Money.fromDecimalString`.
  Expenses are stored negative, income positive, status Cleared. Category
  chips: the six most used for the type, then More. The last account used is
  remembered on the device (`meridian.add.lastAccount.v1`).
- On this screen the shell hides its header, figures rail and bottom bar, and
  toasts show at the top so they don't cover Save.
- Not yet checked on a phone; that needs a new APK. #139 (fewer words, icon
  buttons) is the last open part of #136.

## Bottom sheets animate again (2026-11-05: #137)

- Bottom sheets animate in the built app again. The production CSS minifier
  rewrote the drawer's nameless `animation` shorthand as `none`, so the More
  sheet and its backdrop appeared at once (the dev server was unaffected).
  `Drawer.css` now sets timing with the `animation-*` longhands. E2E coverage
  is in `e2e/shell.spec.ts`, with and without reduced motion. Not yet checked
  on a phone; that needs a new APK.
- Two E2E tests that failed on `main` are fixed: `e2e/plan.spec.ts` pins the
  clock to the seed's months (#141), and `e2e/sync.spec.ts` opens Settings →
  Sync in-app instead of reloading before the renewed token is saved (#142).

## MariBank alert capture (2026-11-03, batch 22: #129)

- Owner decision (2026-11-03): add MariBank to the exact allowlist; a
  person-chosen list of apps is not built.
- `sg.com.maribankmobile.digitalbank` (from MariBank's help centre list of
  official app stores) is allowed in `NotificationCaptureListener` and
  `sourceForPackage()` (source `mari`); the parity test now compares it too.
- No parser yet: no real MariBank alert has been seen, so its alerts show
  as-is under Captured spending for the person to fill in, and are never
  merged with a Wallet alert. Needs a masked real alert to build one, and a
  phone check that MariBank alerts arrive.

## Phone Transactions follow-ups (2026-10-29, batch 21: #125–#127)

- Phone rows (under 768px) are tappable across the whole row: the payee
  button's `::after` covers the row (CSS only, inside the phone media query).
  In Select mode the checkbox's wrapping `<label class="txn-check-hit">`
  covers it instead (z-index 1), so a tap toggles the row through the native
  label; the checkbox itself sits above both (z-index 2). The payee button
  keeps its "Edit …" name and always edits, so the keyboard and screen
  readers are unchanged (two stops per row). Desktop and tablet rows are
  unchanged.
- A receipt scan opened from the phone add form returns focus to the bottom
  bar's Add (`data-nav-add` in `AppShell`), since the form has closed and the
  header Add is not drawn on phones.
- New unit tests cover a notification tap opening Captured spending on a
  phone, where its trigger is hidden, and focus returning to More.

## Loading screens and page ease-in (2026-10-29, batch 20: #123)

- Owner decisions (2026-10-29): pages ease in on the website too; loading
  screens show the real page title over one shared placeholder shape; no new
  motion beyond loading (animated figures wait for a screen-recording review).
- `LoadingState` takes `pageTitle` and `shape`. `RouteLoading` and
  `StoreGate` (`src/app/App.tsx`) take the title from the nav labels plus
  `/net-worth` and `/assistant` ("Ask about your money"); the phone home
  draws none, since its heading is the month. The title is drawn only
  (`aria-hidden`), at the page header's position: the `h1` still says
  "Loading…" (hidden) or "Opening your local database…", so the page's real
  heading never exists before the page does. Tests and screen readers rely on
  that.
- The placeholder fades in after 300ms (CSS) and does not shimmer: an
  endless animation while the database opens took CPU from the opening (the
  full E2E suite went from 7.6 to 15.6 minutes with 25 timeouts; with the
  shape still it is back to 7.8 minutes, 168 of 168). Elsewhere the skeleton
  shimmer is now a highlight on `::after` moved by `transform` instead of a
  repainted `background-position`, and is still under reduced motion.
- `meridian-page-in` now applies to `.meridian-content` on the web as well
  as under `html[data-native]`; `<main>` is keyed on the path, so it plays
  once per route.

## Sync and backup status in Settings (2026-10-29, batch 19: #121)

- Owner decisions (2026-10-29): Settings only (no rail or home line; the
  existing `SyncStatusBanner` still covers problems), and a 30-day backup
  reminder while sync is off.
- The Settings list shows live status on the Sync and Data entries, and both
  sections start with a `Readout` status row. Sync wording comes from
  `syncStatusText` (`src/app/sync/format.ts`), one line per phase; the
  attention phases reuse the banner's wording.
- A successful backup download records one ISO timestamp in `localStorage`
  (`meridian.backup.lastDownloadedAt.v1`, per device; listed in
  SECURITY_PRIVACY_REVIEW). It is recorded even if the person leaves Data
  mid-download; failures, restores and imports never record it. Installs that
  downloaded earlier show "No backup yet" until the next download.
- `backupStatus` (`src/app/settings/backup-status.ts`) gives the reminder only
  while sync is `off` or `setup` and the last download is more than 30 whole
  days old or missing. Attention lines (`StatusText`) carry a "!" glyph and a
  visually hidden "Needs attention:" prefix, as well as colour.

## Category chips (2026-10-29, batch 18: #119)

- Owner decisions (2026-10-29): chips are a colour dot and the name only
  (no icons, no schema change), and categories use the five real series
  colours, with grey (`--c-series-other`) kept for "Other" and Uncategorized.
- `categoryColor` hashes ids onto `--c-series-1`–`5`, so some categories
  changed colour once, everywhere at the same time. The shared
  `CategoryChip` (`src/components/ui/`) shows an `aria-hidden` dot and the
  name, which wraps like plain text; Uncategorized is a hollow grey ring. It
  is used in the Transactions Category cell, Budget rows, Settings →
  Categories and the design system page.
- Reports' spending and income compositions now take `categoryColor` (grey
  for no category). Before, they coloured by rank, so the sixth category was
  the same grey as "Other".

## Budget and the text-heavy pages (2026-10-28, batch 17: #115–#117)

- Budget (#115): no Save or Clear buttons. The Assigned input saves on Enter
  or on blur when the value changed (never for an empty field); a menu action
  started while a blur save is in flight waits for it. Clear assignment is
  the last item in the row-end menu and returns focus to the input. Three
  Tab stops per category row. From 90% to under 100% used the badge says
  "nearly used" (attention), matching `budgetTone`. Zero shows without a
  sign; an income row with nothing assigned or spent shows a muted dash in
  Used. Below 1024px rows are compact (category and left/over, then the
  input and menu, then the meter).
- Goals and Investments (#116): the readout notes and the Investments intro
  moved word for word into "How this is calculated" disclosures (shared
  `src/app/calculation-details.css`); the not-in-net-worth line stays
  visible. Goal cards have a `Meter`; Delete is last and quieter. The
  Investments holdings table stacks into labelled records below 1280px
  (was 720px), so its row actions are never clipped.
- Plan and Reports (#117): Plan's DOM order is framing, lead result,
  readouts, chart, then "Adjust assumptions"; from 1024px the form is a
  sticky 22rem column on the right. The "previewing default assumptions"
  note is at the top of the form (beside the results from 1024px, after
  them below); the scenario bar above the results already says "Default
  assumptions (not saved)". `ProjectionChart` shows no readout,
  crosshair or dot until focus, hover or tap. Reports' controls are a row
  under the intro; "Biggest changes" uses `TH`/`TD` numeric cells.
- Not verified on a phone or with a screen reader. The moved Investments
  sentence "The market-value view beside it…" reads oddly inside the
  disclosure, since "it" was the net-worth line; left word for word per the
  owner's decision on #82.

## Transactions rework (2026-10-28, batch 16: #110–#113)

- Rows (#110): under 768px rows are two lines (about 85px; the brief aimed
  for 64–72) and the checkboxes and `BulkBar` appear only in Select mode
  (Done or Esc leaves it and clears the selection). From 768px, Tab visits
  each row's checkbox and payee only; the row Delete button is mouse-only
  (`tabIndex=-1`). The Delete key on the row's payee button deletes it
  through the usual Undo path: it works with single-key shortcuts off,
  ignores auto-repeat and the row checkbox, and row deletes run one at a time
  (Undo keeps only the latest). The edit form's Delete closes the form only
  once the delete succeeds. The Account column truncates, with the full name
  as a tooltip.
- Header (#112): on phones the header has only More (48px), holding Import,
  Scan receipt, Captured spending (native app, with its waiting count),
  Export CSV and Shortcuts; the bottom bar's raised Add replaces the header
  Add. Focus returns to More after dialogs opened from it.
  `ReceiptScanPanel` and `CapturedSpendingPanel` take `hideTrigger`,
  `returnFocus` and `onCountChange`. The Import chooser has per-choice hints
  and a not-uploaded line. Search fills the filter row at every width.
- Dialogs (#111): import preview rows (CSV and statement) are two lines at
  640px and below, with a sticky commit bar; the steps and an outlined Cancel
  sit under the heading. The receipt pickers are labels styled as buttons
  around the real file inputs (camera `capture` kept), and the scanner shows
  an "AI provider needed" notice linking to `/settings/ai-providers` before a
  file is chosen.
- Add form (#113): two columns from 1024px (`txn-form--paired`); the DOM
  order is the reading order, locked by a unit test.
- Not verified on a phone: the sticky import bar, the two-line rows and
  Select mode. Follow-ups: a whole-row tap target on phone rows (the payee
  button is 25px tall); closing a receipt scan opened from the phone add form
  sends focus to the page, not the bottom-bar Add; no test covers a
  notification tap reaching Captured spending on a phone.

## Settings split into pages (2026-10-27, PR #108, #104)

- `/settings` lists the seven sections; `/settings/:section` shows one, with
  a "Back to Settings" link and the section name as its `h1` (a lone panel's
  own `h2` stays for screen readers only). Old `/settings#<id>` links
  redirect to the matching section. The assistant, the sync banner, the
  Google sign-in return and the empty-state links go straight to their
  section. Same layout at every width; a desktop two-pane layout is a
  possible follow-up.
- The accessibility, hardening and Extra-large overflow E2E sweeps now visit
  the list and all seven section pages, so CI's browser job took about 20
  minutes on PR #108 (about 8 before).

## Android app shell polish (2026-10-27, PR #107, #105)

- `MainActivity` turns off the WebView's overscroll stretch (which dragged
  the fixed bars along) and its page scrollbar (which ran over both bars).
- `main.tsx` sets `html[data-native]` in the Capacitor app. Under that flag
  `global.css` stops page text selection and the tap highlight (fields stay
  selectable) and eases each page in (a fade only with reduced motion). The
  website is unaffected. Verified by E2E with the flag set by hand; not yet
  tried on a phone.

## Android release automation (2026-10-26, PR #103, #102)

- CI builds the debug APK and runs the Java unit tests on every PR. A `v*`
  tag builds a release APK signed with the keystore from GitHub secrets and
  attaches `meridian-<version>.apk` to that tag's GitHub Release
  (`versionCode` = workflow run number, `versionName` = tag). Ran end to end
  for v1.1.0 on 2026-10-26.
- Obtainium setup for the private repository (fine-grained token, Contents
  read-only) is documented in ANDROID_APP.md. Not yet confirmed on the
  owner's phone: the Obtainium install, an update from one tag to the next
  keeping data, and Drive sign-in with the release OAuth client.

## Batch 15: negative availability message (2026-10-25)

- When available to budget is negative, Overview's goal section and the Goals
  summary now name the cause: cleared checking, savings and cash below zero,
  or more set aside than that cash. Found in an Android smoke test on
  LDPlayer (one −$4.50 expense, nothing set aside). Wording only; the
  availability equation is unchanged.

## Batch 15: sync lock and redesign start (2026-10-25)

- **#29 built.** Replacing the recovery code takes a lock file in the Drive
  app folder; other devices check before and after every write and show
  "Another device is replacing the recovery code" (`waiting`). 10-minute lock
  timeout, the replacing device gives up after 5, a 3-second settle wait, and
  a write-ahead `replaceIntent` (device-local sync state, stateVersion still
  1) so a crash is finished or undone on next load. Ordinary uploads are not
  locked. Still to do by the owner: the Drive list-timing check in
  SYNC_SETUP.md. A failed post-write lock lookup (e.g. offline) also shows
  `waiting`, on the safe side.
- **#97 first run.** A welcome ("Everything you enter stays on this device
  ...") with Set up an account / Import a statement; empty states instead of
  $0.00 on Overview, Goals, Plan, Investments and Reports; Reports opens on
  the latest month with cleared transactions. Sample data is not offered
  (the seed path is destructive).
- **#98 shell.** Icon sidebar 768-1023px, full sidebar from 1024px, phone bar
  only under 768px; telemetry rail gutter and phone height fixed; "—" with
  "no data yet" on a fresh ledger.
- **#99 icons** from `LogoFiles/`: favicon, apple-touch, PWA (with maskable),
  Android adaptive launcher and notification icon, sidebar mark. The Android
  splash still shows the old mark (`scripts/splash-mark.svg`). Android debug
  build checked locally.
- **#100** Phase 0b audit section and 32 more screenshots.
- Verified: typecheck, 1858 unit tests, build, E2E (sync spec in CI only),
  `assembleDebug`.

## Batch 14: follow-ups (2026-10-25)

- Budget and Goals now take the month from the shared Overview provider, so
  the telemetry rail always matches them (#94). Chart table number headers are
  right-aligned with their cells (#94).
- Budget leftovers from round 3 (#95): one category-to-colour mapping
  (`src/viz/category-colors.ts`, a stable hash onto the six series tokens, so
  two categories can share a colour; names always go with swatches), used by
  Budget and Overview's spending bar; the rollover choice is a row-end
  `DropdownMenu` that saves on choice; "left / over" text beside the meter.
  Choosing a rollover on a category with no amount saves a zero amount, which
  "Copy last month" then treats as filled.
- #29: design only, `docs/architecture/SYNC_KEY_REPLACEMENT.md` (lock file
  with write-then-check). `replaceKey` is unchanged and still has both races.
- #82: Phase 0 audit, `docs/archive/design-rounds/AUDIT_2026-10-25.md`, 36 screenshots. It
  was captured on `main` before #95, so its Budget item 4 is partly done.
- #84: S-08 accepted; `SECURITY_PRIVACY_REVIEW.md` sections 1 and 7.
- Verified: typecheck, all unit tests, build, E2E (the sync spec needs
  `VITE_GOOGLE_CLIENT_ID` at build, so it ran in CI only).

## Design round 3, batch 5: mobile (2026-10-25, PR #93)

- Under 768px the bottom bar is `MOBILE_NAV` (Home, Activity, a raised Add,
  Ask, More); the web keeps `PRIMARY_NAV` / `SECONDARY_NAV`, and every route
  and deep link is unchanged. `useIsPhone()` in `src/app/shell/useIsPhone.ts`
  is the switch (width only; an Android tablet at 768px or wider gets the web
  bar).
- Ask is primary on phones only (owner decision 2026-10-18); with no AI
  provider it opens a setup screen, and the built-in assistant is one tap
  away. Add opens add-by-typing, with "Scan a receipt instead" and "Type"
  between the two. The month picker is a bottom sheet on phones.
- The mobile home (`src/app/overview/MobileHome.tsx`) uses the existing
  Overview model; the per-day hint is an exact `Money.allocateEqually` share.
- Verified: typecheck, unit tests, E2E, and a browser check at 375px. Not
  verified on a phone: the captured-spending card with a real alert, and the
  raised Add above the gesture bar.

## Design round 3, batch 4: Budget (2026-10-24, PR #92)

- Ready to assign is Goals' signed `availableToBudget` (shared
  `availabilityPulse`); `BudgetMonthModel` gains `readyToAssign` and
  `copyable`, `BudgetRow` gains `usedBp`.
- Cover from Ready to assign (`coverAmount`, `coverFromReady` in
  `src/app/budget/commands.ts`) raises the assignment through
  `saveAssignment`; Undo restores or deletes. Copy last month
  (`copyAssignments`) is all or nothing.
- New shared `TFoot` in `src/components/ui/Table.tsx`.
- Left for later: category swatches, a row-end rollover menu, "left/over"
  meter wording, "Move to goals".

## Design round 3, batch 3: shell and Overview (2026-10-23, PR #91)

- Sidebar 256px with the Meridian mark; Settings pinned to the bottom of the
  secondary list. Telemetry rail is one text row: Net worth (neutral), Left to
  spend, Cash flow.
- `monthStatusLine` (`src/app/format/dates.ts`) gives the line under a month
  page's title; Overview uses it, Budget will in batch 4.
- Overview panels in rows of two. `OverviewModel.budgetPulse` gains
  `available` and `usedBp`. `Meter` has a neutral `meter` tone for budgets
  under 90% used.
- The phone More list opens in the header's flow.
- Left for later: net worth range and chart/table toggles, the per-day hint,
  the "needs a category" prompt, the sync chip, MonthNav range ends.

## Design round 3, batch 2b: primitives and the month picker (2026-10-21)

- **New in `src/components/ui/`**: `Popover`, `DropdownMenu` (non-modal by
  default), `Select`, `Tooltip` and `Drawer`, thin wrappers over
  `@radix-ui/react-*` and `vaul` (exact versions, approved 2026-10-18), styled
  with tokens; scale-in from the trigger, a fade only under reduced motion.
  Shown on `/design-system` ("Menus and sheets").
- **`MonthNav`**: same props; with `onSelect`, the month is a button
  (`aria-label` "Choose month, …", `id` = the MonthNav `id`) that opens a
  `Popover` month picker. The "Jump to month" input is gone; E2E tests use
  `pickMonth()` from `e2e/helpers.ts`.
- **CSP kept as is** (`style-src 'self'`): `src/security/inline-style-guard.ts`
  (in `vite.config.ts`) aliases `react-style-singleton` to
  `src/security/style-singleton.ts` (constructable stylesheets), removes
  vaul's CSS insert (rules in `Drawer.css`) and Radix Select's `<style>`, and
  fails the build if a package upgrade changes that code. It also aliases
  `aria-hidden` to `src/security/aria-hidden.ts`, so what Radix hides behind a
  modal surface is `inert` (axe aria-hidden-focus). Vitest does not apply the
  plugin; the patches are tested on the installed files.
- **Tests**: `month-nav`, `primitives`, `inline-style-guard`, `aria-hidden`
  unit tests; `e2e/primitives.spec.ts` (keyboard, axe while open, no CSP
  violations, scroll lock, 375px).
- **Bundle**: the shell chunk is 235.3 kB (76.2 kB gzip), was 164.5 kB
  (52.9 kB gzip), almost all Radix Popover for MonthNav. vaul and the unused
  primitives tree-shake away until a page uses them.
- **Not yet**: no page uses Select, Tooltip, Dropdown menu or Drawer (batches
  3–5); MonthNav arrows are not disabled at range ends (no range yet).

## Design round 3, batch 2: accent and text size (2026-10-18)

- `src/app/theme/accent.ts` and `text-size.ts` store the choices in
  localStorage (`meridian.accent.v1`, `meridian.textsize.v1`) and set
  `data-accent` / `data-text-size` on `<html>` in `main.tsx` before the first
  render. Device-only: not in backups or sync, no schema change.
- `tokens.css`: five `--c-accent-*` option tokens with a `data-accent` block
  each; `--font-scale` multiplies every `--font-size-*` token (floor 14px).
- Settings › Appearance has both pickers and a live preview. Tests:
  `accent`, `text-size`, `appearance-panel`, `tokens`, `e2e/appearance.spec.ts`.
- Known: Iris text is 7.5:1 on a panel (AA, under the 8:1 rule); the mobile tab
  labels do not scale (batch 5 replaces the bar).

## Design round 3, batch 1: foundations (2026-10-18, PR #87)

- **Tokens**: `src/design-system/tokens.css` is dark only with the round 3
  values; `fonts.css` self-hosts Plus Jakarta Sans and Sora from
  `public/fonts/` (OFL texts beside them, precached). No new network host.
- **Removed**: `src/app/theme/theme.ts`, the Theme control and its tests (the
  app has no light theme). `meridian.theme.v1` in localStorage is now unused.
- **New**: `ScrollRegion` (focusable only while a table scrolls sideways),
  `src/test/ui/tokens.test.ts` (dark only, 8:1 text contrast, 14px floor, no raw
  hex, fonts shipped and precached).
- **Known, kept as specified**: `--c-negative` is 7.2:1 on a panel and
  `--c-border-strong` is 1.5:1 (see the PR). The sidebar and Overview restyle is
  batch 3.

## Assistant on the shared AI providers

The assistant no longer has its own Claude key, model or provider entry. It
uses Settings → AI providers (Anthropic or OpenRouter, the model chosen there,
a session or remembered key) and sends through `src/ai/chat.ts`.

- **Consent** is per provider, model, session and feature (`AiPurpose`
  "assistant", stored as `assistant:provider:model`), so receipt consent does
  not count for the assistant. The text names the chosen provider and who sees
  the data (two companies for OpenRouter); the box can be unticked; forgetting
  a key withdraws both.
- **Page:** shows the provider and model in use, links to Settings, says what
  to set up next, and keeps the built-in no-key answers. Replies are labelled
  with the model (and "via OpenRouter"); errors name the provider.
- **Migration:** the first visit moves the old session key into the shared
  settings (session only), maps the old model to the same tier, never
  overrides Settings or switches to another company, and removes the old
  entries, readable or not. The old consent is not carried over. The assistant
  stores only AI-or-built-in (`meridian.assistant.settings.v2`).
- **Models** are the shared ones (Opus/Sonnet/Haiku 5.5 or the chosen
  OpenRouter model).
- **Verified (Node 24.19):** typecheck, build, unit tests, and Chromium E2E for
  the assistant, receipts, accessibility, hardening and keyboard specs
  (including a simulated-OpenRouter assistant run). **Not verified:** a real
  Anthropic or OpenRouter assistant answer, a phone, a screen reader.
- **Follow-ups:** a model picker on the assistant page, connection validation
  and further providers; `docs/security/SYNC_SECURITY_REVIEW.md` still cites
  the removed `claude.ts`.

## Purchase reminder switch (Android)

Captured spending has a "Remind me about purchases to confirm" switch, shown
only in the Android app and on by default, including for existing installs.
The setting is a device-only flag in the native SharedPreferences
(`meridian_capture`, `remindersEnabled`), not in the ledger, backups or sync.
When off, `CaptureNotifications.update` posts no reminder and clears one that
is showing; alert capture and the queue are unchanged, and the "Turn on
notifications" prompt is hidden. Android's notification permission still
applies on top. Tests: switch, bridge and web-gate tests in TypeScript,
`CaptureNotificationsTest` in Java. Debug APK builds. **Not verified on a
phone:** the reminder clearing and returning, and Android permission
interplay.

## Security leftovers: S-04 accepted, S-08 filed

- **S-04 settled: accepted and documented.** Web Sign out and Turn off sync
  stay local only (the Google token lasts about an hour; revoking needs a new
  CSP host). Settings → Sync now says so on the web build and links to Google
  Account permissions; the Android app says it also asks Google to revoke.
  Reasoning in `docs/SECURITY_PRIVACY_REVIEW.md`. No network or CSP change.
- **S-08 still open (#84), waiting for an owner decision.** Options (accept,
  Android Keystore AES-GCM, security-crypto) are written up in the issue; the
  recommendation is to accept. The debuggable `assembleDebug` build can be read
  with `adb run-as` without root.
- Not verified: the Settings wording on a phone.

---

# Security sweep fixes, batch 6 (2026-10-17, issues #77–#80)

The fixes for the 2026-10-14 sweep, each by an agent in Orca (Codex
gpt-6-luna for #77, Codex gpt-6.1-sol for #79, Claude Sonnet 5.5 for #78 and
#80), reviewed and combined by the lead session. No schema or backup-format
change, no new dependency, no new network host.

- **#77 capture allowlist (S-01).** One exact list in
  `NotificationCaptureListener.java` and `src/capture/alerts.ts`
  (`com.dbs.sg.dbsmbanking`, `com.dbs.sg.posbmbanking`, plus Google Wallet);
  the notification summary helper `CaptureNotificationText.java` reuses the
  listener's check (it had a third prefix match the issue did not mention).
  Both DBS names were confirmed from public Play listings, not from the
  phone. A real DBS app that uses another package name would now be dropped
  silently.
- **#78 PDF receipts (S-02).** Every provider request carries
  `RECEIPT_PDF_REQUEST_FILE_NAME` (`receipt.pdf`); the Anthropic document
  block has no name field. `ReceiptFile.fileName` stays in memory only (no
  screen shows it). The scan dialog and SECURITY_PRIVACY_REVIEW say a PDF is
  sent as chosen, with contents and metadata. The lead corrected the agent's
  claim that the name "stays on screen".
- **#79 Android CSP (S-03).** `npm run android:sync` now builds with
  `--mode android`; `src/security/android-csp-plugin.ts` prepends a meta CSP
  generated from `CONTENT_SECURITY_POLICY` minus `frame-ancestors`,
  `report-uri` and `sandbox` (`contentSecurityPolicyForMeta`). Web and e2e
  `index.html` are byte-identical to before. The PWA plugin now runs after
  Vite's HTML step (`enforce: 'post'`) so the service worker's cache name
  fingerprints the final HTML; on the web this changes the cache name once
  and nothing else (the lead compared the web `sw.js` against `main`: same
  precache list, same assets). No host or script permission was added.
- **#80 clean-ups (S-05, S-06, S-07).** `include_granted_scopes` is gone from
  the web sign-in URL, and web and native sign-in reject a token with a scope
  outside `drive.appdata`, `openid` and `email` (Google's
  `userinfo.email` form is accepted). The native request also opts out of
  previously granted scopes (`setOptOutIncludingGrantedScopes(true)`, found
  by Codex's review of #83), because Play services adds them by default and
  the check would otherwise reject a real sign-in. The FileProvider is kept, because
  Capacitor's file chooser uses it for camera captures, but
  `file_paths.xml` now maps only `Pictures/` under the app's own external
  files folder instead of all external storage. SYNC_DECISION names what
  Google can read on a conflict copy (file name, `savedAt`, `source`, size)
  and SECURITY_PRIVACY_REVIEW lists `@capacitor/core` and `uqr`.
- **Verified locally (Node 24.19):** typecheck, all 1,613 unit tests (163
  files), the production build (no meta CSP in the web `dist/index.html`),
  Android `assembleDebug` and `testDebugUnitTest` (by the agents). **Not
  verified:** a real DBS/POSB alert after #77; camera capture of a receipt
  photo after #80; Android boot, ledger and CSP console on a phone or
  emulator (#79); real Google sign-in on the web and the phone after the
  scope check (#80); Chromium E2E before CI.

---

# Restore dialog fix (2026-10-14, issue #75)

Found by the owner on the Android app after sync started working there.
`SyncEngine.restoreConflictCopy` now resolves once the replaced data is saved
as a copy and the restored data is in place; the follow-up sync runs in the
background and reports through the normal sync status (it used to hold the
dialog's busy state). The shared `Dialog` locks page scrolling while any modal
is open (reference-counted per dialog, released on close, late native close
events and unmount) and reserves the scrollbar gutter so nothing jumps.
Implemented by a Codex agent (gpt-6.1-sol) in Orca, reviewed by the lead.
Verified: typecheck, production build, sync/ui/app tests under Node 24 (702),
two Chromium scroll tests at 1280px and 375px. Not yet checked on the phone.

---

# Design round 2, batch 5 (2026-10-14, issues #69–#73 and #64)

P1–P2 of the design round 2 brief and a security sweep. Agents in Orca: Codex
(gpt-6.1-sol) for Budget and the ledger, Claude Sonnet for Settings, charts
and the sweep, Gemini 3.8 Flash (Antigravity) for Goals. Gemini also started
charts and the sweep but hit its weekly quota before changing anything; Claude
redid both. The lead reviewed every diff. No schema or backup-format change.

## Budget on the shared components (#69)
- `ReadoutRow` summary (Assigned, Carry in, Spent, Remaining): sums of the
  authoritative row results with `Money`, no new budget maths. Shared
  `MonthNav` with a month picker. Rows are plain inputs named "Assigned for
  <category>" and "Rollover for <category>"; no visible per-row labels and no
  "no assignment" badge. A category without a saved name is title-cased from
  its id.
- Save/Clear, rollover, validation and focus moving to Save after Clear are
  unchanged. Agent verified: 1,596 unit tests, typecheck, build, seven Budget
  Chromium tests including a new 375px test.

## Settings sections (#70)
- Titled "Settings"; section links with `aria-current="location"`; hash deep
  links (`#accounts`, `#categories`, `#rules`, `#data`, `#sync`,
  `#ai-providers`, `#appearance`, and the older `#sync-title`); a malformed
  hash is tolerated (lead review). Data now comes before Sync. No panel
  behaviour changed. The highlight follows clicks and the hash, not scrolling.

## Ledger header, import dialogs, CSS tokens (#71)
- One Import button opens a chooser (CSV or bank statement); Export CSV and
  Shortcuts sit in a More dialog; focus returns to the trigger. Import
  dialogs use `SelectField`, `TextField`, `Checkbox` and `Callout`;
  `SelectField` options can now be disabled. Transactions CSS uses tokens.
- Row Delete is hidden (opacity and `pointer-events`) until row hover or
  focus-within, and always visible on devices without hover. Lead review
  caught an invisible but tappable Delete on phones; fixed in `a0ed2d2`.
- Import parsing, dedupe, provenance, the currency-symbol guard, shortcuts,
  bulk actions and ordering are unchanged. Agent verified: 1,595 unit tests
  (four load-sensitive timeouts passed alone), 31 Chromium tests across the
  transactions and import specs. Not verified: a physical phone, a screen
  reader, Firefox/WebKit.

## Chart colours and labels (#72)
- `--c-series-1…5` now reference `--c-chart-1…5`; `--c-series-6` and
  `--c-series-other` are new muted values. The lowest contrast against the
  chart surface is 4.45:1. "Unknown category" is now "Deleted category"; the
  Reports Type column says "Spending" / "Refund" / "No net spending". No
  figures change. In the Overview category history, "Deleted category" may
  sort differently than "Unknown category" did.

## Goals quiet delete (#73)
- The goal card's Delete is a ghost button with the same accessible name; the
  confirm dialog and its destructive confirm are unchanged.

## Security sweep (#64)
- Report: [SECURITY_SWEEP_2026-10-14.md](docs/archive/audits/SECURITY_SWEEP_2026-10-14.md).
  No P0/P1. The lead checked every finding against the code and opened #77
  (DBS package prefix), #78 (PDF receipt name and metadata), #79 (Android
  CSP) and #80 (P3 clean-ups). Web sign-out not revoking the Google token
  (S-04) was accepted and documented on 2026-10-17 (see the batch 7 section
  above); S-08 is filed as #84.

## Agent notes
- Antigravity (`agy`) on Windows asks before almost every shell command,
  whatever its allow rules say, and its Starter quota lasted about an hour of
  three agents. Use it for small or read-only tasks.

---

# Persistence spike cleanup (2026-10-14, issue #67)

- The Stage 1F spike (`src/persistence/sqlite-repos.ts`, `backup.ts`,
  `open.ts`) is deleted. The app never imported it; the production Store in
  `src/store/` is unchanged, as are schema v8 and backup format 4.
- Before deleting, each spike test was mapped to production coverage
  ([PERSISTENCE_SPIKE_COVERAGE.md](docs/archive/stages/PERSISTENCE_SPIKE_COVERAGE.md)).
  Tests without an equivalent were ported to the Store, and several Store
  tests were strengthened (exact splits and currencies, int64 limits, split
  rollback). `migration-chain.test.ts` still migrates a database with data
  from every schema version, now comparing raw facts including splits.
- Verified by the Codex agent: typecheck, 1,579 unit tests in 162 files and
  the production build. Browser E2E runs in CI.

---

# Bug hunt decisions, batch 4 (2026-10-13, issues #65 and #66)

Two of the three decisions at the end of the bug hunt report, taken by the
owner on 2026-10-13 and each implemented by a Codex agent in Orca
(gpt-6.1-sol for #65, gpt-6-luna for #66), then reviewed and combined by the
lead session. The third (#67, deleting the dead persistence spike code) was
still being worked on and goes out as its own PR. No schema or backup-format
change.

- **#65 Budget uses signed net spending.** `Budget` reads
  `Ledger.categoryNetSpendingForMonth`, so `spent` is negative for a category
  whose refunds outweigh its charges and `remaining = available − spent`
  rises; rollover carries it like any surplus. This reverses Stage 8/14
  "Decision A" on purpose. `Ledger.categorySpendingByMonth` and its field are
  removed. The Budget page shows "Refunded $X" and its drill shows charges
  adding and refunds subtracting; Budget, Reports and Overview now agree. The
  lead added "refunded" wording to the Overview meters (0% used, not a negative
  share) and to the built-in assistant, which the agent had not touched.
- **#66 AccountSetup currencies.** The Currency field is a select over
  `TWO_DECIMAL_CURRENCIES` in `src/domain/money/currency.ts` (22 ISO 4217
  codes with a two-digit minor unit; HUF and IDR left out). A test checks each
  entry has exactly two fraction digits. Existing accounts are untouched.
- **Flaky test fixed.** `statement-import-ui.test.tsx` ("remembers column
  names") failed whenever the epoch milliseconds in `savedAt` contained "900"
  (a window of about 17 minutes at a time); the content check now ignores
  `savedAt`.
- **Verified locally (Node 24):** typecheck and all 1,592 unit tests (165
  files). **Not verified:** Chromium E2E before CI; the Budget page at 375px.

# Android app batch 3 (2026-10-12, issues #60–#62)

The Android capture spike plus three Codex agents in Orca (gpt-6-luna for
#60 and the logo, gpt-6.1-sol for #62 and sync), reviewed and combined by the
lead session. No schema or backup-format change.

- **#60 marketing filter:** the native listener and the web layer keep only
  alerts with a currency amount (upper-case ISO code, S$ or $ before a
  number); amount-bearing alerts no parser knows are still shown to fill in.
- **#62 notifications:** one local summary notification per queue state
  (amount + merchant for one readable alert, a count otherwise, generic text
  as fallback, private on the lock screen); POST_NOTIFICATIONS is requested
  from Captured spending; taps open Transactions → Captured spending on cold
  and warm start. Follow-up: an in-app on/off setting.
- **#61 sync:** in-app `GoogleAuthorization` plugin on Play services
  `AuthorizationClient` (`play-services-auth:22.0.0`, the batch's one new
  dependency), same scopes as the web flow, tokens never logged (Capacitor
  logging off), renewal pinned to the verified email. No new network hosts.
- **#61 logo:** adaptive, monochrome and legacy icons plus splash from
  `public/icons/icon-512.svg`; `scripts/regenerate-android-assets.ps1`
  regenerates the PNGs.
- **Merging DBS and Wallet alerts (Codex review of #63, 2026-10-13):** two
  alerts become one purchase only with the same amount, the same named
  currency, within 10 minutes, and a Wallet card name that fits the DBS card
  (same last four digits if it gives any, else a "DBS" or "POSB" name). A bare
  `$` or another bank's card stays a separate item. Reason: merged alerts are
  removed together, so a wrong merge would drop a purchase unreviewed.
- **Verified locally:** typecheck, 1,559 unit tests under Node 24 (the Toast
  timing test is load-sensitive and passes alone), Android JUnit tests and
  `assembleDebug`. **Not verified:** any of the three on a real phone, and
  sync until the Android OAuth client exists.

# Bug hunt batch 2: P2 fixes (2026-10-11, issues #31–#43, PRs #44–#56 and #58)

Thirteen P2 findings from the 2026-10-10 bug hunt, one PR each. Each was
re-checked on `main` by a Haiku pass before its issue was written, implemented
by a Claude or Codex agent in Orca, reviewed by the lead session (with a Haiku
checklist pass for larger diffs), and merged on green CI with a clean Codex
review. No schema or backup-format change in the batch.

## Sync: resolveConflict advances lastSequence (#31)
- `resolveConflict` sets `lastSequence` to max(local, `conflict.other.sequence`)
  for both choices, so the next upload never reuses a lower sequence. Test in
  `src/test/sync/engine.test.ts`.

## Budget Clear resets the row editor (#32)
- `RowEditor` in `src/app/budget/BudgetPage.tsx` resets its amount, rollover
  and validation when the persisted assignment changes (an effect, not a
  remount, so focus is kept). Clear moves focus to Save because its own button
  disappears. Tests in `src/test/app/budget-ui.test.tsx`.

## Plan trailing averages and goal completion (#33)
- `buildBaseline` leaves out a first month whose earliest fact isn't on day 1,
  unless it's the only complete month; `trailingMonths`/`trailingFrom` reflect
  the months averaged. This matches the Stage 15 "complete months" design.
- `completionBps` rounds down for negative saved amounts (−4000 of 12000 →
  −3334 bp). Tests in `plan-query.test.ts` and `goals.test.ts`.

## Transaction form fixes (#34)
- New entries default Account and To account to non-archived accounts.
- Switching Split on clears the single category. An archived category on an
  edited row shows as "Name (archived)" and is kept on save, in split-line
  selects too.
- With no categories the form shows a note pointing to Settings instead of a
  free-text Category field and saves uncategorized; Split is hidden until a
  category exists. Split Remove buttons are named "Remove split N".
- Tests: `src/test/app/transaction-form-defaults.test.tsx`.

## Settings rules: archived category and Move up/down names (#35)
- The rule edit form offers the rule's archived category as "Name (archived)",
  pre-selected and kept on save.
- Move up/down accessible names are "Move up: <pattern> rule" / "Move down:
  <pattern> rule" (WCAG 2.5.3). Tests in `settings-page.test.tsx`.

## Receipt comma decimal totals (#36)
- `cleanTotal` no longer strips every comma. A trailing comma plus exactly two
  digits with no dot after it is the decimal mark; comma thousands groups are
  kept; anything ambiguous leaves the total empty. Tests in
  `src/test/receipts/reading.test.ts`.

## CSV import safety (#37)
- A currency symbol that can't mean the account's currency blocks the whole
  CSV preview with a plain-language error (€ EUR; £ GBP; $ dollar and peso
  currencies; ¥ JPY/CNY). The check covers every mapped amount, debit and
  credit cell before row validation.
- Excluded-rows exports share the ledger export's `spreadsheetSafeText` guard
  (`src/security/spreadsheet.ts`). Dedupe and provenance unchanged. Tests in
  `src/test/import/`.

## Chart axis labels follow the ledger currency (#38)
- `shortAxisMoneyLabel` formats compact ticks with `Intl.NumberFormat` in
  `money.currency`, from the exact decimal string (€1.2K, £1.2K). Under 1,000
  keeps the exact text; table cells unchanged. Compact ticks now use "K" and
  round half-up. Tests in `src/test/viz/selectors.test.ts`.

## Backup restore currency validation (#39)
- `validateBackup` rejects mixed account currencies, mixed-currency splits and
  transfers, and goal-contribution currency mismatches before writing. Backup
  format stays 4; the test-only `persistence/backup.ts` parser is unchanged.
  Tests in `src/test/store/backup.test.ts`.

## Storage worker failures no longer hang startup (#40)
- `worker-client.ts` rejects pending requests and `ready()` with a
  plain-language `DatabaseOpenError` on a worker `error`/`messageerror`, or when
  `open` hasn't answered within 30 s (migrations run after `open`, outside the
  timeout). The worker is terminated and later requests fail fast; the existing
  failure screen and tab-lock release apply.
- Separate messages before and after a successful open (after open, it says
  the last change may not have been saved). Tests in
  `src/test/persistence/worker-failure.test.ts`.

## React error boundaries (#41)
- Top-level and routed-content boundaries (`src/app/ErrorBoundary.tsx`) show a
  focused heading, Reload, and an update note for failed JS/CSS chunks. Page
  failures keep the shell; navigating away recovers (`main` is keyed by path).
  No error details are sent. Tests in `error-boundary.test.tsx`.

## PWA update reload (#42)
- The update banner distinguishes a waiting update from an activated version
  that needs a reload (`reloadRequired`, set only when an existing controller
  is replaced). "Reload to update" works after another tab activates the
  worker. Tests in `pwa-lifecycle.test.ts` and `pwa-status-ui.test.tsx`; a real
  two-tab update isn't verified.

## Checkbox hints and inline confirmation focus (#43)
- `Checkbox` links its hint with `aria-describedby`.
- Import history Undo and Plan scenario Delete: focus to Keep on open, back to
  the trigger on Keep, to the heading/status message after confirming. Tests in
  `import-history-focus.test.tsx`, `plan-ui.test.tsx`, `design-system.test.tsx`.

---

# Shell key figures after same-page saves (2026-10-10, branch `Amaseko-Lab/fix-rail-refresh`, issue #22)

- `OverviewProvider` subscribes to `store.onChange` while the store is ready.
  A 200 ms trailing debounce coalesces writes into one background refresh,
  retaining the displayed figures and the existing stale-request guard.
  Cleanup unsubscribes and cancels the pending timer on unmount or when the
  store or selected month changes.
- Regression tests use the real SQLite memory store and shell rail: a saved
  transaction updates all three figures without navigation; ten staggered
  saves trigger exactly one refresh after the debounce (fake timers); unmount
  cancels a pending refresh and removes the subscription. All three failed
  before the fix and pass after it.
- Verification on Node 24: `npm run typecheck` passes;
  `npx vitest run src/test/app --maxWorkers 2` passes (**53 files / 459 tests**).
- Browser E2E, a production build and live deployment are not verified for
  this change.

---

# Stale edit form after bulk categorise (2026-10-10, branch `fix-stale-edit-save`)

- Issue #21: `saveTransaction` rebuilds a row from the form values, so an edit
  form opened before a bulk categorise would write the old (empty) category
  back and delete its manual provenance. `TransactionsPage` now re-reads the
  stored row and re-keys the open form when a bulk categorise touches the row
  being edited, and the toast says the row was reloaded (unsaved edits to it
  are discarded). Provenance from the bulk write is untouched.
  `commands.ts` and `TransactionForm.tsx` are unchanged.
- Regression test in `src/test/app/transactions-ui.test.tsx` follows the issue
  steps (edit, tick same row, bulk apply, Save changes).

---

# Split amounts signed like the parent (2026-10-10, branch `fix-split-signs`, issue #20)

- `TransactionForm` enters each split line as a magnitude in the parent's
  direction (`toDomainSplitAmount`, built on `toDomainAmount`: expense
  negative, income positive) and shows existing lines via `splitFieldText`.
  Domain split rules in `src/domain` are unchanged; no schema or backup change.
- A leading minus on a split line means the opposite direction to the parent
  (a refund line inside an expense), and such lines show with that minus when
  editing, so mixed-sign splits round-trip exactly.
- Tests: `src/test/app/transaction-form-splits.test.tsx` (new expense, income,
  edit round-trip, mixed-sign round-trip and entry, reconcile error). Verified on Node 22; browser E2E not run.

---

# Budget assignment currency (2026-10-10, branch `Amaseko-Lab/fix-budget-currency`, issue #19)

- Budget's inline validation and save parser both use `model.currency`.
  `saveAssignment` checks against the ledger currency before persisting,
  rejecting mismatched inserts and updates with a clear error.
- Regression coverage saves an exact EUR amount through the Budget page,
  remounts over persisted facts, and loads Budget, Goals, Plan and Overview
  queries with the same EUR amount. Guard tests verify rejection leaves both
  an empty assignment set and an existing EUR assignment unchanged.
- Verification on Node 24.19.0: `npm run typecheck` passes;
  `npx vitest run src/test/app` passes (**52 files / 459 tests**).
  The new page test and both guard cases failed for the reported bug before
  the fix. Money, currency semantics, schema and backup format are unchanged.
- Not verified: browser E2E, production build and deployment. Repairing
  assignments already saved with the wrong currency remains out of scope.

---

# Sync: replacing the recovery code is safe (2026-10-10, branch `fix-replacekey-conflict`, issue #18)

- `SyncEngine.replaceKey` refuses, changing nothing, while a conflict is
  pending or when the cloud head differs from `lastRevisionId`. The Sync panel
  shows the message in the confirm dialog.
- Conflict copies are re-encrypted under the new key (same name and
  properties) before the old vault and old copies are deleted. Copies that
  cannot be opened with the current key are left in place.
- Just before deleting the old vault the head is read again; if another device
  uploaded meanwhile, or any write fails before that delete, the files just
  created are removed (best effort) so no vault under an unseen key is left.
- Old conflict copies (encrypted under the revoked key) are listed in the new
  device-local `pendingDeletes` sync-state field (stateVersion stays 1; not the
  ledger DB or backup format) in the same save as the new key, deleted one by
  one, and retried at the start of every sync until Drive confirms (not-found
  counts). `SyncStatus.oldCopiesPending` drives a note in the Sync panel.
  "Turn off sync" first retries them and refuses while any remain, so the list
  is never forgotten while revoked-key copies are still in Drive.
- Tests: `src/test/sync/engine-replace-key.test.ts`. No schema or backup change.
- Not touched (other bug-hunt findings): `resolveConflict` sequence,
  `checkForRace`, midway-delete state write.

# Month navigation announcements (2026-10-10, branch `monthnav-live-region`)

- The shared `MonthNav` announces the selected month through a polite,
  atomic live region on the month label only; navigation buttons retain focus.
- Verification on Node 22: typecheck passes; the UI suite and related Overview,
  Net Worth, Goals, Reports and Stage 10 audit tests pass (**10 files / 86 tests**).
  The regression test failed on the missing live-region attribute before the fix.
- Existing E2E selectors still match the unchanged labels, buttons and input
  ids by source inspection. Browser E2E and manual screen-reader speech were
  not exercised for this change.

---

# Headings on loading and failure screens (2026-10-10, branch `loading-failure-h1`, issue #11)

- `EmptyState`, `Callout` and `ErrorNote` take `headingLevel` (`EmptyState`
  titles default to `h2`; `Callout`/`ErrorNote` stay plain text unless set).
  New `LoadingState` (`src/components/ui/States.tsx`) renders the one `h1` of a
  whole-page loading screen.
- `StoreFailure` (all cases), the store-open and route loading screens, and the
  Transactions loading and "couldn't read your accounts" states each render
  exactly one `h1`. Pages with a `PageHeader` keep that as their only `h1`.
- Tests: `src/test/ui/state-headings.test.tsx`. No schema or data change.
- Gates (Node 22 here): typecheck passes; full `vitest` run fails only the
  Web Locks persistence files, which need Node 24; E2E not run.

---

# Receipt scanning (2026-10-10, branch `feature/receipt-scanning`, merged to `main`)

- **Transactions → Scan receipt:** photo, image or PDF; read by the person's
  chosen AI provider after per-session consent naming provider and model, or
  typed in by hand; reviewed in a form before anything is saved; category from
  the person's own rules; possible duplicates (same account, exact amount,
  within 3 days) ask: don't add (default), fill in empty memo/category, or add
  anyway. Images are never stored; photos are re-encoded on the device (EXIF
  and location dropped).
- **Settings → AI providers** (`src/ai/`): Anthropic or OpenRouter with the
  person's own key; session-only by default, opt-in "Remember on this device"
  (unencrypted `localStorage`); never in the database, backups or sync.
  OpenRouter PDFs only to models that read them natively (`native` engine
  pinned). The assistant keeps its own Claude key entry for now.
- **Imports:** typed or scanned transactions now match statement/CSV rows
  within 3 days; imported ones keep the exact-date rule. No schema change.
- **CSP:** `connect-src` adds `https://openrouter.ai`.
- **Decision:** review is the gate, so no `ai_log` for receipts
  (`AI_ARCHITECTURE.md` updated). Security review table and CSP block brought
  up to date (it also lacked the Drive sync host).
- **Gates (2026-10-10):** typecheck and build pass; E2E **94/94** (new
  `e2e/receipts.spec.ts` against a simulated OpenRouter, receipt dialog added
  to the keyboard and axe checks); `npm test --maxWorkers=6` **1,224 / 1,225**
  in 134 files, the one failure being the known load-sensitive
  `sync-ui` "typo" lookup (F1), which passes alone (6/6) and touches no
  changed code; `git diff --check` clean.
- **Gates after rebasing onto design round 1 (2026-10-10):** typecheck and
  production build pass; E2E **101/101**; `npm test --maxWorkers=6`
  **1,328 / 1,350** in 144 files under Node 22.22. All 22 failures are the
  Web Locks tests that need Node 24 (see the top of this file); every
  receipt, AI provider and import test passes.
- Not verified: a real Anthropic/OpenRouter call; phone camera capture.
  [Report](docs/archive/release-1.0/RECEIPT_SCANNING_REPORT.md).

---

# Plain-language UI, second tab, data safety and ledger (2026-10-09, branch `feature/impeccable-round-1`)

Merged to `main` through PR #6 on 2026-10-10.

- **Data safety:** a failed storage install no longer deletes data. sqlite-wasm
  3.53's `installOpfsSAHPoolVfs()` cleans up a failed install with `removeVfs()`,
  which recursively deletes `.opfs-sahpool`. The build-time transform
  `src/persistence/browser/sahpool-install-guard.ts` replaces that call with a
  non-destructive release, and fails the build if the library code drifts from
  the reviewed 3.53 text. A presence marker (`.meridian.db.exists`) makes a
  missing or empty database fail with `DatabaseMissingError` until the user
  confirms "Start with an empty database". `WORKER_DATABASE_UNREADABLE` (not
  retried) is now separate from `WORKER_DATABASE_LOCKED` (retried).
- **Second tab:** an origin-wide Web Lock `meridian-db:<name>` admits one tab.
  A second tab gets `DatabaseInUseError` (`DATABASE_IN_USE`) and a "Use here"
  takeover over BroadcastChannel. The holder finishes in-flight transactions,
  closes, runs `pauseVfs`, then releases the lock. The worker probes the pool's
  access handles before installing and reports a busy file as
  `WORKER_DATABASE_LOCKED`. Browsers without Web Locks are refused. The
  telemetry rail shows "—" when figures are unavailable.
- **Audit follow-ups:** takeover ordering (the requester queues for the lock
  before asking; the holder hands over only while a request is pending); the
  worker refuses operations after close; `DatabaseTooNewError` with Reload; a
  transaction save and its provenance in one transaction; an import's commit
  and read-back in one transaction; the sync engine aborts when the store
  leaves `ready` and never marks synced once stopped.
- **Plain-language copy:** engine jargon removed from the UI. Shared helpers in
  `src/app/format/` (`formatDate`, `formatMonth`, `DateText`, account-type
  labels). "Available capacity" is now "Available for goals". The Budget and
  Overview empty states link to the next step. The Goals deadline warning uses
  `role="status"`.
- **Page consistency:** PageHeader on every page; shared `Readout`/`ReadoutRow`,
  `Callout` and `MonthNav` in `src/components/ui`; Settings on the shared Table;
  `.eyebrow` and decorative side stripes removed; type and radius tokens; the
  telemetry rail fits 375px.
- **Transactions ledger:** URL-synced query and page size 25/50/100; "Filters (n)"
  disclosure with chips; Category column; row selection and bulk bar (atomic
  bulk categorize; bulk delete confirms); single delete is immediate with an
  Undo toast (`deleteEntries`/`restoreEntries` snapshots restore splits,
  provenance and import rows); shortcuts `/` `n` `j`/`k` `x` `e` `?` and
  Ctrl/Cmd+Z, with a shortcut sheet and a single-key off switch (WCAG 2.1.4);
  "Save and add another"; [UX rules §4](docs/design/UX_RULES.md) updated.
- Gates: typecheck passes; `npm test` **136 files / 1,289 tests** (the known load-sensitive
  `sync-ui` join test can time out under full parallel load and passes alone);
  E2E **100/100**. Design critique: **30/40**, up from 21/40
  ([2026-10-09](.impeccable/critique/2026-10-09T09-08-43Z__src-app.md)).
  Next design work (from the critique): rebuild Budget on the shared
  components, trim the ledger header and row actions, move the import dialog
  onto the design system, split Settings into sections, mute chart colours.

### Remaining work and follow-ups

Full brief for the next round: [DESIGN_ROUND_2_CONTINUATION.md](docs/archive/design-rounds/DESIGN_ROUND_2_CONTINUATION.md).

- The net-worth chart still shows zero months before the first data.
- Transactions CSS still has hard-coded sizes and a 999px radius.
- Deferred ledger items: sortable headers, inline category edit, bulk
  mark-cleared, undo for bulk categorize, merging the two import buttons, and
  shift+x range select.
- A sqlite-wasm upgrade requires re-validating the install guard before it ships.
- Some UI tests are load-sensitive under full parallel runs (`sync-ui`,
  `shell.spec`).

---

# CSP tightening, assistant month comparison, E2E date fix (2026-10-08)

- **CSP:** `style-src 'unsafe-inline'` dropped; the policy is `style-src 'self'`.
  The offline page and persistence harness link `offline.css` / `harness.css`
  (`offline.css` is precached). Docs updated: security review §7, Stage 20
  deferred list, next-stages table.
- **E2E date fix:** `e2e/assistant.spec.ts` needed its clock pinned (the
  assistant answers for the current month; the portfolio corpus ends in
  2026-09). `main` already carried the same fix, so this branch's duplicate
  commit was dropped in the rebase.
- **Assistant:** answers "Which month did I spend the most?" (highest and
  lowest months in the recent window, exact difference, linked facts); added
  as a suggested question.
- **Gates after rebasing onto the Drive sync work (2026-10-08):** typecheck
  and build pass; E2E **93/93** (the hardening spec loads every page, sync
  included, with no CSP violations); `npm test` **1,162 / 1,167** in a full
  run, with the 5 failures being 5-second timeouts in untouched UI files that
  pass in isolation (38/38); `git diff --check` clean.
- **Dependency advisories:** `npm audit fix` (lockfile only) moved the
  dev-only `undici` (via jsdom) to 8.11.2 and `source-map-js` to 1.2.2;
  `npm audit` reports 0. Afterwards `npm test` **126 files / 1,167 tests** and
  E2E **93/93** pass.
- **Production verified (2026-10-08):** Vercel Production deployed `22e5baa`;
  the live CSP sends `style-src 'self'`, `/offline.css` is served, and
  `/assistant` loads with no console errors and shows the new suggestion.
- Branch `csp-and-assistant-month-comparison`, rebased onto the Drive sync
  work (the CSP keeps its `www.googleapis.com` connect source) and merged to
  `main`.

---

# Encrypted Google Drive sync (2026-10-08, branch `feature/drive-sync`)

The owner chose simple sync over the multi-phase Secure Sync programme:
G1 = **T1**, one AES-256-GCM-encrypted snapshot of the whole database in the
person's Google Drive app folder (`drive.appdata`), Google sign-in by redirect
(no Google script), a random recovery code / QR to add devices, and a
"which copy to keep" choice instead of merging (the other copy is kept as an
encrypted conflict copy). Racing uploads and an older copy put back in Drive
are detected and asked about. Code: `src/sync/` (engine, envelope, Drive
client, sign-in, recovery code, device state) and `src/app/sync/` (provider,
Settings panel, banner, conflict dialog, QR). Store gained `onChange` and
transactional export. CSP `connect-src` adds `www.googleapis.com`;
`Permissions-Policy` allows the camera for this origin (QR scan). New
dependency `uqr` (QR encoder, MIT, no dependencies). Sync is off unless the
build has `VITE_GOOGLE_CLIENT_ID` ([setup](docs/SYNC_SETUP.md)); the E2E build
(`vite build --mode e2e`) uses a placeholder id and a simulated Google.
[Decision, construction and accepted risks](docs/security/SYNC_DECISION.md).
Set up and working: the owner confirmed on 2026-10-10 that their Google
client ID is configured and sync runs. Still open: no independent crypto review.

---

# Accessibility and browser-hardening port (2026-10-08)

The unmerged repository Stage 16 branches were re-implemented on current
`main` (not merged; references kept as tags `archive/stage16-accessibility-wip`,
`archive/sharp-ptolemy-stage16`): accessible `Dialog`/`ConfirmDialog` replacing
`window.confirm`, modal import wizards, editor and route-change focus, keyboard
E2E, a clear refusal without OPFS (`StorageUnavailableError`), and an opt-in
Firefox/WebKit matrix (Chromium and Firefox durable; WebKit refused —
[results](docs/research/BROWSER_MATRIX_RESULTS.md); not a support claim).
Follow-ups **F-M2b/F-M2c are resolved**: headlines labelled "As of {month-end}"
show net worth through that date, with today's figure labelled separately,
and the Claude data slice scopes `endOfMonth` and `today` (adapted from
`archive/rc1-defect-repair`). Gates: typecheck and build pass; E2E **92/92**; matrix **6/6**;
`npm test` **118 files / 1,109 tests** with `--maxWorkers=6` (the default run
shows the known load-sensitive UI timeouts, follow-up F1, which pass alone).
Remaining work at the time: [POST_1.0_REMAINING_WORK.md](docs/archive/secure-sync/POST_1.0_REMAINING_WORK.md)
(archived 2026-10-10; the live list is [NEXT_STAGES_PLAN.md](docs/NEXT_STAGES_PLAN.md)).
