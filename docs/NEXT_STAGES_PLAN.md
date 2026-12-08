# Next Stages Plan

## Status (2026-12-02)

Version 1.0.0 is released and verified in production. Repository Stages 5–15
and the owner's roadmap Stages 13–20 are complete (see
[`CURRENT_STATE.md`](../CURRENT_STATE.md) and [`docs/roadmap/`](roadmap/README.md)).
Since 1.0.0, `main` has gained encrypted Google Drive sync (set up and working;
[decision](security/SYNC_DECISION.md), [setup](SYNC_SETUP.md)), design round 1
(PR #6) and [receipt scanning](archive/release-1.0/RECEIPT_SCANNING_REPORT.md).
The table below is the live list of candidate next work; the design system is
[meridian-ds/DESIGN.md](../meridian-ds/DESIGN.md) (it replaced design round 4,
PRs #153 and #154). Work arrives as GitHub issues
([AGENT_WORKFLOW.md](AGENT_WORKFLOW.md)); this list does not select it.
The earlier multi-phase Secure Sync plan was superseded by the Drive sync
decision and is archived in [archive/secure-sync/](archive/secure-sync/).
The historical plan below is kept for its reasoning; it no longer describes
what is next.

### Before promoting to 1.0.0 (completed)

1. ~~Run `e2e/pwa-offline.spec.ts` on a normal (non-incognito) Chromium
   profile.~~ Done: 3 / 3 pass in headless Chromium 141 on a persistent
   profile; the install control itself is still a manual check, see
   [`roadmap/RC1_VERIFICATION_REPORT.md`](archive/release-1.0/RC1_VERIFICATION_REPORT.md).
2. ~~Deploy the commit carrying the seed-link repair to Vercel and confirm
   the headers and deep links live.~~ Done 2026-09-30 (PR #3, `b2c209c`).
3. ~~Promote the version from `1.0.0-rc.1` to `1.0.0`.~~ Done 2026-09-30.

### Candidate next stages (from the roadmap reports' deferred lists)

| Candidate | Why | Source |
|---|---|---|
| ~~Passphrase-encrypted backups~~ | Superseded: synced data is encrypted (Google Drive sync); exported backup files stay plain JSON (accepted, T1) | Security review §7 |
| ~~Recurring transactions and upcoming bills~~ | Done (#158): recurring bills and upcoming bills on Overview | Stage 17 deferred |
| Cross-browser E2E (Firefox, WebKit OPFS) | Firefox is done: the whole suite runs and passes (#131, [CROSS_BROWSER_E2E.md](roadmap/CROSS_BROWSER_E2E.md)). WebKit is blocked: Playwright's WebKit has no OPFS, so it runs only the engine spec | Stage 20 deferred |
| AI categorization suggestions with an `ai_log` audit trail | First AI output that lands on data; needs the audit log | AI_ARCHITECTURE, Stage 18 |
| AI assistant chat UI/UX and user-supplied provider keys | Improve the chat experience and let users connect OpenRouter or other providers and select their models. Partly done: Settings → AI providers (Anthropic, OpenRouter, model choice, session or remembered keys) exists (2026-10-10, receipt scanning), and the assistant uses it with no key entry of its own (2026-10-17). Still open: the chat UI/UX work and other providers | Owner request (2026-10-03); Stage 18 assistant; [receipt scanning](archive/release-1.0/RECEIPT_SCANNING_REPORT.md) |
| Custom OpenAI-compatible provider address (e.g. a local Ollama model) | Lets receipts be read entirely on the person's machine; needs the CSP to allow `localhost` | Receipt scanning follow-up |
| Receipt scanning follow-ups | Several receipts at once; keeping receipt images (schema, backup and sync size); line items as category splits | Receipt scanning, out of scope for v1 |
| Monte Carlo / sequence-of-returns risk in Plan | Deterministic runs only today | Stage 15 deferred |
| Lots, realized gains and trade history | Quantity is authoritative today | Stage 16 deferred |
| Local model server or on-device model for the assistant | Needs an explicit provider decision | Stage 18 decisions |
| ~~Drop `style-src 'unsafe-inline'`~~ | Done 2026-10-08: CSP is `style-src 'self'` | Security review §7 |
| Android app that captures bank alerts into transactions | Turns the DBS app, SMS (Google Messages), Google Wallet and Gmail alerts on the phone into transactions to confirm, without typing; see [below](#android-app-capturing-bank-alerts) | Owner request (2026-10-10) |

### AI assistant chat UI/UX and provider connections

Requested by the owner on 2026-10-03. The provider part is done (2026-10-17): the
assistant uses Settings → AI providers (Anthropic or OpenRouter, the chosen model,
the key, switching and removing a key) and asks for its own consent naming the
provider and model. What follows is still future work: chat UI/UX, loading and
retry states, and further providers.

- Improve the assistant's conversation layout, reply readability, composer,
  mobile experience, and loading, error and retry states.
- ~~Let users connect OpenRouter with their own API key and select a model~~
  (done: shared providers). Extend this to other API providers through
  explicit provider integrations.
- ~~Make the active provider and model clear in the chat~~ (done: the page
  and each reply name them). Still open: connection validation, and a model
  picker on the assistant page itself (today the model is chosen in Settings).
- Preserve explicit consent and the preview of data sent to cloud models,
  keep keys out of the ledger, backups and logs, and retain locally calculated
  fact cards and the built-in assistant fallback.
- Before implementation, agree the UI design, additional supported providers,
  model-selection behavior, key-storage policy and browser connection approach.
  Build on the existing Claude integration described in
  [the Stage 18 report](archive/release-1.0/STAGE18_ASSISTANT_REPORT.md).

### Android app capturing bank alerts

Requested by the owner on 2026-10-10; recorded as future work, not
implemented. The owner has DBS set to send several alerts per card
transaction: the DBS app's own notification, an SMS to Google Messages, a
Google Wallet notification when paying with Google Pay, and an email to Gmail.

A web app cannot read other apps' notifications or SMS, so this needs a
native Android app. Lighter options considered and set aside by the owner:
sharing an alert into the PWA (Web Share Target), reading DBS alert emails
through the Gmail API when the app opens, and bridging through MacroDroid or
Tasker.

Shape of the work:

- **Native shell.** Package the existing app in an Android wrapper (for
  example Capacitor) with a small native plugin built on Android's
  `NotificationListenerService`. The person grants notification access once
  in Android settings. Reading notifications avoids the `READ_SMS`
  permission, which Google Play restricts.
- **Capture only what was chosen.** The listener keeps notifications only
  from an allowlist of apps the person turns on (DBS digibank, Google
  Messages filtered to DBS senders, Google Wallet, Gmail filtered to DBS
  senders). Everything else is dropped immediately, never stored or logged.
  Captured text stays on the device: no network access is involved.
- **Queue, then hand over.** The native side writes each kept alert to a
  small app-private queue, so alerts are not lost while the app is closed.
  When the app opens, the web layer reads the queue and turns each alert
  into a transaction to confirm.
- **Exact parsers, not AI.** Each alert format gets its own tested parser
  that reads the amount (as `Money`, never a float), currency, merchant,
  card or account last four digits and time. Text that no parser recognises
  is shown as-is for the person to complete or dismiss, never guessed at.
- **One purchase, one transaction.** The 3–4 alerts for the same purchase
  are merged: same amount and currency, same card or account, times a few
  minutes apart. Each source contributes what it does best (Google Wallet
  for the merchant name, DBS for the exact amount and account). Merged
  captures must also match against existing transactions, so a later CSV
  import of the same statement does not create a duplicate.
- **Review before saving.** Captures land in a "to confirm" list, and
  nothing is added to the ledger until the person accepts it. Each saved
  transaction records where it came from (provenance: which alerts).
- **Settings.** A per-source on/off switch, a status line showing whether
  notification access is granted, and a way to clear the queue.

Facts that shape the design:

- **Separate storage on the phone.** The Android app's WebView has its own
  storage, separate from the PWA installed in Chrome. Its ledger is a second
  copy that stays in step through Google Drive sync, as the desktop does
  today. Expect to use the Android app instead of the phone PWA, not
  alongside it.
- **Android only.** iOS has no equivalent of the notification listener.
- **Installing outside the Play Store.** On Android 13 and later, a
  sideloaded app cannot be granted notification access until the person
  allows "restricted settings" for it in App info. The setup guide must
  cover this.
- **Background reliability.** Some phone makers' battery optimisation stops
  the listener. The setup guide needs an "exclude from battery optimisation"
  step, and the app should show when the listener last ran.

Decisions needed before implementation (each is an "ask first" item under
AGENTS.md):

1. **New dependencies and tooling:** the wrapper (e.g. Capacitor), the
   Android SDK and Gradle, and how the APK is built and signed. CI changes
   are made by the owner, not by agents.
2. **Schema and backup format:** a table for captures waiting to be
   confirmed, plus a migration. Do unconfirmed captures go into backups and
   sync, or stay on the phone? Recommended: they stay on the phone, and only
   confirmed transactions sync.
3. **Dedupe semantics:** the merge rule for alerts (including the time
   window) and how it combines with the existing import dedupe.
4. **Distribution:** sideloaded APK only, or Google Play as well. Play
   reviews apps that use notification access, which needs a stated use.
5. **Sample alerts:** one real example of each format (DBS app, SMS, Google
   Wallet, email) with card digits and balances masked, to build parsers and
   test fixtures from.

Recommended first step: a spike that proves (a) SQLite-WASM on OPFS and the
service worker run inside the Android WebView, and (b) the listener receives
the full text of DBS, Google Messages and Google Wallet notifications on the
owner's phone, before any of the parsing or review UI is built.

Each should follow the same pattern as the roadmap stages: a report under
`docs/roadmap/` (or a new series), tests first-class, all gates green.

---

# Historical plan (from the Stage 5 baseline)


## Status and planning basis

This plan begins from the verified Stage 5 known-good baseline:

- commit `0cb684fe30f4ba77d48d78bd8929f59ff5f2ebf7` (`feat: complete Stage 5 transaction application UI`);
- `npm run typecheck` passes;
- `npm test` passes: 40 files / 419 tests;
- `npm run build` passes;
- `npm run test:e2e` passes: 14 tests;
- working tree clean before this planning-only change.

`CURRENT_STATE.md` and `docs/archive/stages/STAGE5_REPORT.md` describe the current implementation. `docs/archive/stages/STAGE1_PLAN.md` is useful dependency evidence, not a current stage contract. Stage 0 architecture documents contain aspirational and stale details; implementation and completed-stage reports prevail where they conflict.

The roadmap keeps stages independently verifiable and does not treat every Stage 5 deferred limitation as a Stage 6 requirement. A later stage may be approved only after its predecessor is a verified clean commit.

## Evidence that determines the sequence

- CSV import is Core-MVP and the original dependency plan puts its architecture before the remaining transaction/import UI (`PRODUCT.md`, Core MVP; `docs/archive/stages/STAGE1_PLAN.md`, Phases 10 and 15).
- Stage 5 deliberately omitted CSV mapping, preview, deduplication, commit/undo, split authoring, categorization rules, full account management, and category management (`docs/archive/stages/STAGE5_REPORT.md`, Scope Completed and Explicitly Out of Scope).
- The production Store, atomic transaction boundary, exact-money mapping, OPFS lifecycle, and transaction command/query pattern now exist and can support import without replacing the architecture (`CURRENT_STATE.md`, What Stage 5 produced).
- Budget and goals capabilities exist through domain, persistence, Store, backup, and tests but have no application UI (`src/domain/budget`, `src/domain/goals`, `src/store/repositories.ts`, `src/store/backup.ts`, and placeholder routes in `src/app/App.tsx`).
- Overview and net-worth presentation need composed selectors and visualization-neutral models; the original plan places those after transaction and budget journeys (`docs/archive/stages/STAGE1_PLAN.md`, Phases 17–20).
- Product priority favors a newcomer importing bank data and reaching a first budget quickly (`PRODUCT.md`, Personas and Success signals).

## Authority corrections future stages must respect

1. Unsplit transactions are valid and may use the parent `categoryId`; only authored split transactions require children whose sum equals the parent. The universal-split wording in `docs/architecture/FINANCIAL_ENGINE.md` is stale relative to `src/domain/ledger/transaction.ts` and `src/persistence/schema.ts`.
2. There is no general `engine.commands.*` / `engine.queries.*` façade. Reuse and extend narrow feature application services like `src/app/transactions/commands.ts` and `query.ts`; do not invent a centralized façade merely to match Stage 0 diagrams.
3. The shipped mutation model reloads authoritative Store state after writes. Optimistic snapshots remain aspirational, not a required invariant.
4. `createMemoryStore()` is SQLite in memory, not a fake adapter. Do not claim a FakeStore conformance suite exists.
5. `src/persistence/schema.ts` and migrations are authoritative. Provisional schema examples in `docs/architecture/DATABASE.md`, including a categories table and stored carryover, are not implemented.
6. There is no IndexedDB fallback; unsupported OPFS is currently a surfaced boot failure.
7. The persistence spike labels 1F and 1G refer to the same historical work, not two missing stages.

---

## Stage 6 — Safe CSV Import

### Objective

Deliver a complete, review-before-write CSV import journey over the production Store: file parsing, column mapping, row validation, deterministic duplicate review, preview, atomic commit, and bounded undo/re-import safety. Imported transactions must retain sufficient provenance to make deduplication auditable and deterministic.

### Why this comes next

CSV import is an explicit Core-MVP requirement and the highest-risk remaining onboarding flow (`PRODUCT.md`, Core MVP). The original dependency plan places import architecture before the completed transaction/import surface (`docs/archive/stages/STAGE1_PLAN.md`, Phases 10 and 15). Stage 5 supplied the prerequisites: shared Store boot, first-account setup, validated transaction commands, authoritative reload, and browser-tested OPFS persistence. Import also unlocks the product's stated “first budget with a CSV import” success path without prematurely building budget presentation.

Stage 5's pagination, browser-matrix, confirmation-dialog, transfer-row, and audit limitations are not automatically in scope unless a change required for import touches them.

### Prerequisites

- Baseline commit and all gates verified clean under `docs/DEVELOPMENT_WORKFLOW.md`.
- An approved Stage 6 implementation plan that locks the CSV dialect policy, dedupe identity, undo lifetime, importable transaction kinds, and malformed-row behavior before coding.
- Repository inspection confirms the current schema/migration version and the actual behavior of optional `import_row_id`; no plan may assume it is readable or sufficient without extending the Store contract.

### Exact scope

1. Add a pure import/application module, outside React and outside the financial domain, with typed stages for:
   - CSV decoding and header discovery;
   - user-selected mapping for required date/payee-or-memo/amount fields and optional status/external-id fields;
   - explicit date and amount normalization into existing domain factories;
   - row-level validation with stable source-row identity and actionable errors;
   - preview groups for valid, invalid, duplicate, and excluded rows;
   - deterministic dedupe against both the current file and previously imported provenance;
   - a commit-ready immutable result that cannot bypass validation.
2. Extend persistence/Store only as necessary to persist and query import batches and row provenance. Use a migration; do not overload opaque memo/category fields. Preserve existing backup/restore compatibility through explicit format handling.
3. Commit accepted rows in one Store transaction. Any row/write failure rolls back the complete batch.
4. Support undo of the most recently committed import batch from the import-result view, including after a page reload in the same browser profile. Closing that result view ends the Stage 6 undo affordance; longer-lived import-history management is deferred. Undo must delete only rows owned by that batch and must be atomic.
5. Add an application route or transaction-adjacent flow for file selection, mapping, validation, duplicate review, preview totals, commit, result, and undo. All final money totals are derived from validated `Money`, never CSV floats or React arithmetic.
6. Refresh the transaction ledger from authoritative Store data after commit/undo.
7. Include checked-in CSV fixtures covering supported formats and failures; fixtures must contain no real financial or personal data.

### Explicit non-goals

- OFX/QIF/PDF parsing, bank sync, remote import services, or automatic format recognition beyond a small documented CSV policy.
- AI categorization or automatic rule creation.
- Full account CRUD, category mapping/management, split authoring, budget UI, overview, goals UI, charts, projections, or investment import. Stage 6 imports transactions as uncategorized because the authoritative category model lands in Stage 7.
- Silent duplicate merging or silent correction of malformed values.
- Importing transfers as ordinary signed rows without an explicitly approved paired-leg format.
- Broad performance refactors, dependency upgrades, IndexedDB fallback, multi-tab coordination, encryption, or unrelated Stage 5 hardening.

### Existing architecture to reuse

- `Money` strict decimal parsing and exact minor units in `src/domain/money`.
- Canonical calendar dates and transaction construction in `src/domain/ledger`.
- Production Store transaction and repository seams in `src/store` and schema migrations in `src/persistence`.
- Shared Store lifecycle in `src/app/store`.
- Feature-local command/query pattern and authoritative post-mutation reload in `src/app/transactions`.
- Existing design-system primitives and one-DOM responsive/accessibility approach.

The importer is a real format seam identified by `docs/architecture/ARCHITECTURE.md`; keep CSV-specific parsing behind a narrow adapter. Do not move import parsing into the pure financial domain or React components.

### Financial/domain invariants affected

- Every authoritative amount is parsed without floating-point arithmetic and fits the SQLite signed-64-bit boundary before write.
- Transaction kind, not amount sign alone, determines financial meaning.
- Dates are canonical valid calendar dates.
- Unsplit transactions remain valid; imported splits, if excluded by this stage, must not be synthesized.
- Transfers stay exact opposite, same-currency, distinct-account atomic pairs and never become ordinary income/spending. Unsupported transfer rows are rejected or excluded visibly.
- Pending rows keep existing balance/reporting semantics.
- Duplicate detection is deterministic and reviewable; provenance survives reload, backup, and restore.
- Balances and reports remain derived. Preview totals and post-commit totals must reconcile from the same accepted facts.

### Persistence implications

- Define an explicit import-batch identity and per-row provenance/dedupe key. A migration must be forward-only and safely fail without partial schema/data changes.
- Add read APIs needed to compare provenance; the current write-only `import_row_id` hint is not a complete dedupe contract.
- Batch commit and batch undo are atomic Store operations.
- Backup validation and restore must preserve or deliberately version the new provenance records. Older supported backups must remain defined.
- Foreign keys, exact bigint mapping, close guards, worker ordering, and integrity checks remain active.

### UI/application implications

- The user must see mapping before validation and validation/dedupe decisions before commit.
- Every excluded or invalid row has a stable row number and reason. Duplicate status is reviewable; defaults must not silently import duplicates.
- Preview shows accepted row count and exact signed total, plus clear account/status and uncategorized-import assumptions.
- Commit/undo failures are visible and leave the current screen recoverable.
- Keyboard completion and a compact responsive layout are required; file parsing must not expose raw local content outside the device.

### Required coverage

**Unit**
- CSV quoting, escaped delimiters, blank lines, headers, line endings, Unicode, and documented encoding behavior.
- Mapping validation and required-column conflicts.
- Strict amount/date/status parsing, including whitespace, symbols, decimal precision, invalid dates, zero policy, and signed-64-bit bounds.
- Stable provenance and dedupe keys across repeated runs; same-file duplicates; false-positive controls.
- Deterministic preview ordering and exact totals.

**Integration / Store**
- Migration forward path and failure rollback.
- Atomic all-or-nothing batch commit and undo.
- Provenance lookup after close/reopen.
- Re-import behavior after commit and after undo.
- Backup/export/validate/restore round-trip with import metadata and legacy-backup behavior.
- Ledger re-derivation proving transfers, pending rows, opening balances, income, and spending remain correct for supported imported kinds.

**Component**
- Mapping, row-error presentation, duplicate review, preview, commit, failure, success, and undo states.
- No write can be triggered before a valid preview.
- No money calculation in React.

**E2E**
- Fresh user creates/selects an account, imports a checked-in CSV, previews, commits, reloads, and sees exact records.
- Re-import detects the committed rows without duplicating them.
- Undo removes only the batch and survives reload.
- A mixed valid/invalid file cannot partially commit under the selected policy.
- Production bundle and real OPFS backend are used.

### Acceptance criteria

- An approved fixture can complete map → validate → duplicate review → preview → atomic commit → reload → deterministic re-import review → undo.
- No invalid or duplicate row is silently written.
- A forced mid-batch failure leaves zero rows from that batch.
- Preview accepted counts/totals equal persisted accepted counts/totals after reload.
- Provenance is queryable and preserved by supported backup/restore.
- Existing financial acceptance tests remain green, and targeted import tests prove exact money, classification, pending, and transfer boundaries.
- Stage gates and independent verification pass; the diff contains only approved Stage 6 implementation/tests/docs.

### Dependencies

- Depends on Stage 5's Store-backed transaction application and Store transaction boundary.
- Enables Stage 7's categorization workflow and realistic high-volume transaction data.
- Provides realistic data for Stage 8 budgets and later overview/net-worth selectors.

### Risks

- Ambiguous bank CSV signs/date formats can misclassify transactions; lock a narrow mapping policy and show assumptions.
- Weak provenance can create duplicates or make undo destructive; batch and row identities need adversarial tests.
- Large files can block the UI; measure before introducing workers or streaming complexity.
- Importing transfer-shaped rows without a formal pairing policy can corrupt reporting; reject unsupported semantics.
- Browser file APIs and OPFS failures require independent production-bundle E2E evidence.

### Intentionally deferred

Additional bank adapters, saved mapping templates, split import, transfer-pair import, background/streaming import, automatic categorization, full import history management, and generalized export remain later decisions unless the approved Stage 6 plan explicitly promotes one with evidence.

---

## Stage 7 — Complete the Daily Ledger Model in the Application

### Objective

Complete the remaining user-authored ledger capabilities needed before budgets: account management, an authoritative category model and manual categorization, deterministic user rules with preview, and split transaction authoring/editing.

### Repository evidence and prerequisites

These are Core-MVP capabilities omitted by Stage 5 (`PRODUCT.md`, Accounts/Transactions/Categorization; `docs/archive/stages/STAGE5_REPORT.md`, Explicitly Out of Scope). Domain and Store already support account CRUD and split persistence, but there is no categories table, account-management surface, split editor, or rules engine. Stage 6 should land first so category/rule behavior can be applied consistently to manual and imported facts.

### Scope

- Account create/edit/archive behavior with explicit handling of referenced facts; destructive deletion requires a separately approved policy.
- Minimal authoritative category persistence, migration, Store API, backup compatibility, and management UI.
- Manual transaction categorization and split create/edit with exact reconciliation.
- Deterministic ordered payee-pattern rules that produce a preview/impact report before applying changes through validated commands; provenance records whether the user or a rule categorized a row.
- Transaction query/display updates needed to inspect categories and splits.

### Non-goals

No AI provider, cloud consent, budget UI, charts, overview, goals UI, projection, investment account valuation, arbitrary regex unless explicitly security-reviewed, or unrelated transaction UX redesign.

### Architecture and invariants

Reuse `src/domain/ledger`, Store transactions, feature-local commands/queries, authoritative reload, and existing UI primitives. Never follow the provisional categories/splits schema in `DATABASE.md` blindly. Split children classify reporting and reconcile exactly; the parent affects account balance once. Account archive/delete must not orphan transactions. Rule application is deterministic, previewed, auditable, and never edits amount/kind/date. Money remains exact and derived outputs remain authoritative.

### Coverage and acceptance

- Unit/property tests for split reconciliation, negative amounts, remainder allocation where offered, rule order, matching, determinism, and provenance.
- Migration/Store/reload/backup-and-restore tests for categories, rules, archived accounts, split edits, and categorization provenance. Tests must cover manual-to-rule provenance changes and deterministic rule reapplication without duplicate audit records.
- Component tests for accessible split editing, validation, category/rule preview, and referenced-account policies.
- E2E for account lifecycle, manual categorize, split create/edit/reload, rule preview/apply, and import-to-categorize continuity.
- Acceptance: a user can maintain accounts/categories, author and edit an exact split, and preview/apply a deterministic rule without changing ledger totals or silently recategorizing outside the preview.

### Dependencies, risks, deferred work

Depends on Stage 6 and enables Stage 8's category envelopes. Main risks are destructive account operations, split double-counting, category migration/backup compatibility, and overly broad rules. AI suggestions, bulk-edit ergonomics, category hierarchies, account reconciliation, and investment-specific account behavior remain deferred.

---

## Stage 8 — Budget Application UI

### Objective

Expose the implemented envelope budget engine as an auditable monthly workflow: assignments, effective rollover, available/spent/remaining/overspent state, month navigation, and drill-through to underlying transactions.

### Evidence, prerequisites, and scope

Budget is Core-MVP; the domain, persistence, Store, backup, and tests already exist, while `/budget` is a placeholder. The original dependency plan places it after the daily transaction/import journey. Stage 7 must provide stable categories and inspectable splits.

Build feature-local budget commands and composed queries over Store facts plus `Budget.from`; render category rows, exact assignment editing, rollover policy, over/under states, month navigation, and a transaction drill that reuses transaction query semantics. Explain carry-in and spending sources without duplicating financial math in React.

### Non-goals and invariants

No forecasting, automatic budget recommendations, goals allocation, overview charts, or stored derived carryover. Preserve timezone-free `YYYY-MM`, non-negative assignments, exact equations, prior-month policy timing, ledger-authoritative cleared expense spending, pending exclusion, and derived-only results.

### Coverage and acceptance

Add command/query/component tests and E2E for first assignment, each rollover policy, missing months, surplus/deficit carry, split spending, pending exclusion, edit/reload, and drill-through. Acceptance requires every displayed budget amount to match the domain result after reload and link to the transactions that produced `spent`. Risks include reimplementing rollover in UI, month-boundary errors, and stale derived state. Budget templates, recurring assignments, forecasting, and goals coupling remain deferred.

---

## Stage 9 — Goals Application and Available-Funds Composition

### Objective

Expose savings goals and explicit contributions, then add the smallest application-level accounts+budget composition needed for auditable contribution guidance and impossible-deadline warnings.

### Evidence, prerequisites, and scope

Goals domain/persistence are complete but `/goals` is a placeholder. The repository explicitly defers `availableToBudget`, global allocation limits, suggestion caps, and `GoalDeadlineImpossible` to an application/query layer (`docs/architecture/FINANCIAL_ENGINE.md`, Stage 3 goals section; `docs/archive/stages/SAVINGS_GOALS_REPORT.md`). This stage depends on Stage 8's budget application semantics.

Provide goal CRUD, contribution/withdrawal history, derived progress, target-month state, exact required monthly amount, account/category metadata selection, and contribution audit links; link to ledger transactions only where an explicit association exists. Define and approve the available-funds equation before implementation; compose it outside the pure goals module. Surface an impossible warning rather than silently clamping or changing history.

### Non-goals, invariants, and acceptance

No automatic account-transfer attribution, investment growth, recurring transfer scheduling, AI advice, or projection engine. Progress remains the signed sum of explicit goal contributions; shared accounts do not double-count; metadata is not authoritative; target months are timezone-free; ceiling division remains exact; global allocation constraints are deterministic and tested.

Tests must cover multi-goal isolation, withdrawals, overfunding, deadline boundaries, cap/warning behavior, contribution persistence/backup, and E2E create/contribute/reload/audit. Acceptance requires every displayed value to reproduce from goal facts plus the approved composed available-funds query. Main risk is an ambiguous “available” definition; stop for human review if repository evidence cannot yield one without a product decision.

---

## Stage 10 — Financial Read Models, Visualization, and Overview

### Objective

At roadmap level, build visualization-neutral historical selectors, accessible chart primitives, and the Overview/net-worth journey over the completed ledger, budget, and goal surfaces.

### Direction, not a fixed implementation contract

Repository evidence calls for current net worth, account balances, current-month income/spending, budget pulse, cash flow, recent transactions, and derived net worth over time (`PRODUCT.md`; `docs/archive/stages/STAGE1_PLAN.md`, Phases 17–19). Exact Stage 10 boundaries must be re-planned after Stages 6–9 reveal query/performance needs.

Preserve the domain→neutral model→renderer boundary in `docs/architecture/VISUALIZATION_ARCHITECTURE.md`; charts must not enter `src/domain`. Every number needs an accessible text/table equivalent and a drill to source transactions. Historical facts, planning assumptions, and projections remain separate. No projection engine, Monte Carlo, investment simulation, or AI belongs here.

Likely acceptance themes are deterministic as-of/time-series selectors, current overview cards, accessible neutral chart primitives, production-browser drill-through, 10k-record measurement, and no duplicated financial derivation. Whether this is one stage or two is an approval-time decision; splitting it requires an explicit later roadmap revision and does not silently approve a sixth stage. Do not over-specify storage, caching, renderer, or chart APIs now.

---

## Work not assigned to these stages

MVP-adjacent export UI, backup/restore UI, PWA installation, investment holdings, reports beyond the overview, persistent-storage UX, browser expansion, and broad accessibility automation remain candidates for later approved stages. Projection/scenario modeling, Monte Carlo, bank sync, contextual AI, desktop packaging, multi-tab persistence, and encryption remain post-MVP or separate hardening initiatives. Pre-existing documentation contradictions listed above should be corrected only in an explicitly approved documentation/architecture reconciliation task; they are not permission to change production behavior.


---

## Approved roadmap status after Stage 12 (appended at Stage closeout)

This section **adds** current status; it does not rewrite the historical Stage 6–10
entries above, which remain the record of how those stages were reasoned about.

### Completed since this document was written

| Stage | Objective | Status |
|---|---|---|
| 6 | Safe CSV import | Complete |
| 7 | Account/category lifecycle and categorization | Complete |
| 8 | Monthly budget application UI | Complete |
| 9 | Savings goals application UI and available-funds planning | Complete |
| 10 | Financial read models, visualization and the Overview journey | Complete |
| 11 | **Local data ownership** — backup export, validated atomic restore, storage durability UX, integrity check | **Complete** — see `docs/archive/stages/STAGE11_REPORT.md` |
| 12 | **Ledger CSV / spreadsheet export** — complete filtered ledger view with a locked allocation-row contract | **Complete** — see `docs/archive/stages/STAGE12_REPORT.md` |

Stage 11 was selected from this document's "work not assigned to these stages"
list (export UI; backup/restore UI; persistent-storage UX) because repository
evidence ranked it the highest-value, lowest-risk MVP-adjacent boundary: the
Store-level backup/validate/restore mechanism already existed, complete and
tested, and only the product surface was missing. It added **no** schema,
migration, backup-format change, dependency or financial semantics.

Stage 12 fulfilled the approved ledger-export row-shape contract without a
schema, migration, backup-format, dependency, Store-write, Stage 6 import or
financial-semantic change. It exports the full active filtered result rather than
the visible page; splits use child allocation rows only; transfers retain paired
legs; `Money.toDecimalString()` supplies signed decimal amounts; and the local
UTF-8/LF CSV dialect records spreadsheet-formula escaping explicitly. It remains
an export projection, not a re-import contract or a replacement for Stage 11 JSON
backup/restore.

### Approved sequence for the next stages (dependency-aware; each still requires its own authorization)

| Order | Stage | Objective | Principal scope | Explicit non-goals | Main risks |
|---|---|---|---|---|---|
| 12 | **Ledger CSV/spreadsheet export** | Get the ledger out in a form other tools read | one locked row-shape contract (transactions, split children, transfer legs, signed decimal formatting, date format, column set), export of the current filtered view | re-import round-trip fidelity unless explicitly locked; bank-specific formats | row-shape ambiguity; re-importability expectations |
| 13 | **PWA install / offline productization** | An installable app that opens with the network yanked | manifest, icons, service worker + cache strategy, offline/update UX, boot honesty | cloud sync, background sync, push | service-worker caching of the OPFS app; E2E interference; update staleness |
| 14 | **Reports beyond the Overview** | Category mix and spending over time | `CategorySeries` neutral model, a category-breakdown primitive, a report route, all drilling to source transactions | projections, forecasting, Monte Carlo | re-deriving money in the viz layer (the Stage 10 R1 failure mode) |
| 15 | **Investment holdings and manual valuation** | Holdings, manual prices, current value | holdings + prices tables (a migration), a valuation read model, a backup-format bump, holdings UI | market data feeds, growth simulation, Monte Carlo | new financial semantics; migration/backup compatibility |
| 16 | **Accessibility and browser hardening** | WCAG automation and real multi-engine coverage | axe automation in E2E, Firefox/WebKit projects, `aria-current` correctness, a focus audit, delete-confirmation UX | redesign, new features | flaky automation; scope creep into redesign |

**Still not approved by this listing (post-MVP or separate initiatives):** the
long-run projection/scenario engine, Monte Carlo, the contextual AI assistant and
an `AIProvider` seam, automated bank sync, desktop packaging, multi-tab
synchronization, cloud sync, encryption architecture, multi-currency, category
hierarchies, and a dedicated performance stage for the unproven ~200 ms target.


---

## Roadmap status after Stage 13 (appended at Stage closeout)

| Stage | Objective | Status |
|---|---|---|
| 13 | **PWA install / offline productization** — manifest, icons, build-generated service worker, offline/update UX, boot honesty | **Complete** — see `docs/archive/stages/STAGE13_REPORT.md` |

Stage 13 delivered exactly the row planned above: an installable manifest and
icons, a dependency-free build-generated service worker that precaches the
complete versioned application shell (including the SQLite worker chunks and
`sqlite3.wasm`), cache-first offline navigation for every BrowserRouter route, an
honest shell-unavailable fallback, user-mediated updates with no automatic reload,
and an offline/update/registration status surface that never relabels Store/OPFS
failures. Cache Storage holds only application-shell resources; SQLite-WASM over
OPFS remains the sole financial store. The central production E2E proves an
online-visited app relaunches offline, reopens the real OPFS Store and recovers
the same facts and derived state across `/`, `/transactions`, `/budget` and
`/goals`. It added **no** schema, migration, backup-format, Store, domain,
dependency or cloud/sync/push/telemetry change. Deferred follow-ups (multi-tab
update banner, first-install failure status, raster/maskable icons, cache-version
fingerprint scope and load-sensitive jsdom test timeouts) are listed in the stage
report; multi-tab synchronization remains a separate non-goal.

**Next approved candidate:** Stage 14 — reports beyond the Overview (see the
sequence table above). It still requires its own authorization and has not begun.


---

## Roadmap status after Stage 14 (appended at Stage closeout)

| Stage | Objective | Status |
|---|---|---|
| 14 | **Reports beyond the Overview** — category mix and spending over time, drilling to source transactions | **Complete** — see `docs/archive/stages/STAGE14_REPORT.md` |

Stage 14 delivered the planned row: a `CategorySeries` neutral model on exact
`Money`, an accessible category-breakdown primitive, a `/reports` route, and
drill-through from every category and month to its source transactions/split
allocations. Investigation found that existing authorities disagree when a
category nets to a refund (Budget `spent` is a per-category magnitude; Overview
spending is the magnitude of the month net); the human approver chose **signed
net spending** for reports so categories reconcile exactly, leaving Budget and
Ledger semantics unchanged. `/reports` is a non-primary route (primary nav stays
at five). No schema, migration, backup-format, dependency or financial-semantic
change; the main risk (re-deriving money in the visualization layer) was guarded
by read-model-supplied totals, identity table mappings and a single geometry
conversion point.

**Next approved candidate:** Stage 15 — investment holdings and manual valuation
(see the sequence table above). It still requires its own authorization and has
not begun.


---

## Roadmap status after Stage 15 (appended at Stage closeout)

| Stage | Objective | Status |
|---|---|---|
| 15 | **Investment holdings and manual valuation** — holdings, dated manual prices, exact current value | **Complete** — see `docs/archive/stages/STAGE15_REPORT.md` |

Stage 15 delivered the planned row: a forward schema migration (v7: `holdings`,
`holding_prices`), an exact valuation read model (quantity × latest manual
price, half-up to the cent once per holding), a backup-format bump (format 3;
formats 1/2 still restore with empty holdings) and the non-primary
`/investments` UI. The repository did not settle the financial semantics, so the
human approver chose, before planning: holdings value is **separate from net
worth** (Stage 10 semantics unchanged), dated manual prices per holding, 8-dp
quantities / 6-dp prices with half-up rounding, and permissive-zero /
strict-sign lifecycle rules. No market data, projections, cost basis, gains,
multi-currency or historical portfolio valuation.

**Next approved candidate:** Stage 16 — accessibility and browser hardening (see
the sequence table above). It still requires its own authorization and has not
begun.
