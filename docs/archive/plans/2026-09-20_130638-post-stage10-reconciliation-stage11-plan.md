# Post-Stage-10 Repository Reconciliation and Next-Stage Planning

**Status:** planning/reconciliation artifact only. No production code changed, no
stage authorized, no commit made. Stage 11 has not begun.

**Author:** lead agent, 2026-09-20. Independent read-only review: see §10.

---

## 1. Verified baseline

| Check | Command | Result |
|---|---|---|
| HEAD | `git rev-parse HEAD` | `411e6cf923a66d468c722308f096e2c3da1001d1` ✅ matches the authorized baseline |
| Subject | `git log -1 --format=%s` | `feat: deliver Stage 10 overview and financial read models` ✅ |
| Status | `git status --short` | `?? .hermes/` only — untracked planning artifacts, **no** tracked modification ✅ |
| Whitespace | `git diff --check` | clean (exit 0) ✅ |
| Typecheck | `npm run typecheck` | PASS (freshly run this session) |
| Unit/component | `npm test` | **68 files / 617 tests, 0 failures** (freshly run) ✅ matches the documented Stage 10 baseline |
| E2E | `npm run test:e2e` | **35 passed in 9 spec files** (freshly run; runs `npm run build` first, so build PASS is implied) ✅ |
| Branch | `git branch` | `main` tracking `origin/main` |

Newly-run evidence (this session): typecheck, `npm test`, build (via `test:e2e`),
`npm run test:e2e`. Historical Stage 10 evidence: the counts recorded in
`docs/archive/stages/STAGE10_REPORT.md`. Both agree exactly.

`.hermes/` is **untracked, not ignored** (`.gitignore` lists `dist/`,
`node_modules/`, `test-results/`, `playwright-report/`, `.env*`, `.vercel` but not
`.hermes/`). Per the established repository workflow it stays uncommitted. This
planning artifact lives there deliberately so the tree stays clean.

**No unexplained tracked changes. The baseline is the expected Stage 10 commit.**

---

## 2. Actual capability matrix

Legend — **D** domain, **P** persistence, **S** Store/application, **U** UI,
**E** production E2E.

| Capability | D | P | S | U | E | Completed-stage status | Intentionally deferred |
|---|---|---|---|---|---|---|---|
| Accounts | ✅ `src/domain/ledger/account.ts` | ✅ `accounts` table | ✅ `store.accounts` | ⚠️ Settings only | ✅ stage7 | Stage 7 (+5 first-run setup) | destructive delete (no approved policy), hide/sort, dedicated Accounts section, per-account history page |
| Transactions | ✅ | ✅ | ✅ incl. atomic transfer/split/`saveMany` | ✅ `/transactions` add/edit/delete, transfer mode, split editor, search/filters/pagination | ✅ 8 specs | Stages 5, 7 | bulk edit, recurring, virtualised table, delete-confirmation UX |
| CSV import | ✅ `src/import/csv.ts` | ✅ schema V4 provenance | ✅ `store.importBatches` atomic commit/undo | ✅ 5-step `ImportCsvPanel` | ✅ 2 specs | Stage 6 | OFX/QIF/PDF, split/transfer import, saved mappings, streaming, import-history management |
| Categories / categorization | ✅ | ✅ | ✅ | ✅ Settings + per-row categorize | ✅ stage7 | Stage 7 | hierarchies/groups, merge, bulk categorize UI |
| Rules | ✅ deterministic, ordered | ✅ + provenance | ✅ | ✅ preview → apply | ✅ stage7 (1 journey) | Stage 7 | regex, auto-apply at import commit (import lands uncategorized by design) |
| Splits | ✅ | ✅ | ✅ | ✅ | ✅ | Stages 5, 7 | split templates |
| Transfers | ✅ paired legs, zero-sum | ✅ | ✅ atomic pair | ✅ transfer mode | ✅ | Stage 5 | cross-currency |
| Budget | ✅ Stage 1C engine | ✅ | ✅ | ✅ `/budget` | ✅ 6 specs | Stage 8 | forecasting, templates, recommendations |
| Savings goals | ✅ Stage 3 | ✅ V3 | ✅ | ✅ `/goals` | ✅ 2 specs | Stage 9 | goal↔transaction attribution |
| Available-funds planning | n/a (application rule) | ✅ derived only | ✅ `src/app/goals/availability.ts` single-sourced | ✅ | ✅ | Stage 9, re-homed Stage 10 | budget/goal provenance link |
| Overview | n/a | ✅ derived only | ✅ `loadOverview` one snapshot | ✅ `/` | ✅ 8 specs | Stage 10 | app-wide cache |
| Net worth / history | ✅ `HistoricalBalances` | ✅ derived only | ✅ | ✅ `/` + `/net-worth` deep link | ✅ 2 specs | Stage 10 | shared snapshot |
| Visualization | ✅ neutral models `src/viz` | n/a | ✅ selectors, no money arithmetic | ✅ custom SVG + exact data table | ✅ | Stage 10 | `CategorySeries`/`ProjectionSeries`/`ScenarioSeries`/`RangeSeries` unbuilt; no canvas renderer; no tooltip/legend/annotation primitives |
| **Reports** | ❌ | ❌ | ❌ | ❌ | ❌ | **NOT IMPLEMENTED** | entire MVP-adjacent tier |
| **Export** | ✅ JSON backup export exists | ✅ format v2 | ✅ `exportBackup`/`exportBackupJSON` | ❌ **no user-facing export at all** | ❌ | mechanism complete, product surface absent | CSV/ledger export |
| **Backup/restore** | ✅ | ✅ | ✅ `validateBackup`, atomic REPLACE restore, legacy v1 accepted | ❌ **no UI** | ❌ (only the opt-in `?seed=` reporter calls `store.backup.restore`) | mechanism complete and tested, product surface absent | scheduled/automatic backup |
| **Investments** | ⚠️ account type only | ⚠️ account rows with balances | ⚠️ included in net worth at signed value | ❌ | ❌ | **NOT IMPLEMENTED** beyond the account type | holdings, manual prices, cost basis, valuation, growth |
| **PWA / offline / installability** | n/a | OPFS durable | non-durable storage refused | ❌ no manifest, no service worker, no `public/`, no PWA plugin | ❌ | **NOT IMPLEMENTED** | installability, offline asset strategy |
| **AI** | ❌ no `AIProvider` seam | ❌ no `ai_log` | ❌ | ❌ | ❌ | **NOT IMPLEMENTED**; deterministic rules engine is the shipped floor | local inference, cloud BYO-key, consent, assistant |
| Projections / scenarios | ❌ | ❌ | ❌ | placeholder `/plan` | ❌ | **NOT IMPLEMENTED (post-MVP)** | whole tier |
| Settings | n/a | n/a | ✅ | ⚠️ Accounts + Categories + Rules only, headed "Accounts & categories" | ✅ stage7 | Stage 7; IA in `ARCHITECTURE.md` is aspirational | AI provider settings, security, budget defaults, import/export section |
| Persistence / storage UX | ✅ `StorageStatus` classifier | ✅ | ✅ `status()`, `integrity()`, `requestPersistentStorage()` | ❌ **zero consumers**; `AppShell.tsx:137` holds only the comment "Future home of a quiet persistence/durability status entry (§37)" | ❌ | **NOT IMPLEMENTED** | quota/usage display |
| Accessibility / keyboard | n/a | n/a | n/a | ✅ labels, alerts, focus, reduced-motion, chart table equivalent + keyboard point selection | ✅ keyboard journeys | Stages 4–10 | **no automated a11y (axe) checks** — `RISK_REGISTER.md` R20 names them as the mitigation |
| Responsive | n/a | n/a | n/a | ✅ one-DOM compact <1024px, no horizontal overflow at 360/390 | ✅ compact specs | Stages 5–10 | real-device projects |
| Performance | n/a | ✅ | ✅ measured | observational | ⚠️ loose bounds only | Stage 10 measurements | the ~200 ms product target remains unproven and unasserted |
| Browser coverage | n/a | browser baseline documented | OPFS requires worker + secure context | — | ⚠️ **Chromium only** | pre-existing | Firefox/WebKit projects; Safari baseline unverified in-repo |

---

## 3. Core-MVP completion assessment

Every **Core MVP** bullet in `PRODUCT.md` (lines 49–57) plus every **Definition of
done** clause (lines 75–81):

| Requirement | Classification | Evidence |
|---|---|---|
| Accounts — CRUD, typings, per-account balances, archiving | **COMPLETE** | `src/domain/ledger/account.ts`; `store.accounts`; `SettingsPage.tsx` create/edit/archive/restore; balances on the Overview; `e2e/stage7.spec.ts`, `e2e/persistence-reload.spec.ts` |
| Transactions — CRUD/split/transfer/date/payee/amount/category/pending-vs-settled/filters+search/dedup | **COMPLETE** | `TransactionForm.tsx` (kinds, pending/cleared, splits), transfer command path, `TransactionsPage.tsx` (search, kind/transfer/direction/status/date filters, pagination), import dedupe |
| CSV import — mapping wizard, validation, duplicate detection, undo | **COMPLETE** | Stage 6 report §Locked CSV policy; `e2e/import.spec.ts` |
| Categorization — manual + user-defined payee rules; **optional local AI auto-suggestion** | **PARTIAL** | manual + rules COMPLETE (`settings-page.test.tsx`, `e2e/stage7.spec.ts`). AI auto-suggestion **NOT IMPLEMENTED** — there is no `AIProvider` seam anywhere. `PRODUCT.md:52` marks it "optional"; `docs/architecture/AI_ARCHITECTURE.md:60` calls `categorize` a Core-MVP AI feature. **Documentation conflict, not a hidden blocker** — but it must be decided, not silently dropped |
| Budgets (envelope/rollover) | **COMPLETE** | `src/domain/budget/*`, `/budget`, 6 E2E journeys |
| Savings goals — target, progress, contribution suggestion from available balance | **COMPLETE** | `src/domain/goals/*`, `src/app/goals/*`, 2 E2E journeys |
| Overview dashboard — net worth, balances by account, month income/spending, budget pulse, cash flow, recent transactions | **COMPLETE** | `src/app/overview/OverviewPage.tsx` sections: net-worth headline + history, account balances, income/spending/ordinary net flow, monthly flow series, budget pulse, goal/availability pulse, recent transactions |
| Net worth tracking — derived line over time | **COMPLETE** | `src/domain/ledger/historical.ts`; `/net-worth`; `HistoricalBalances.asOf(≥ all facts).netWorth === Ledger.netWorth()` reconciliation guard |
| Local-first storage, deterministic all-holds, ints, no drift | **COMPLETE** | OPFS SQLite-WASM worker; **no `fetch`/network call exists anywhere in `src/`** (verified by grep); integer-exact `Money`; nothing derived is persisted |
| DoD — money integer-exact, no float drift | **COMPLETE** | `src/domain/money/*`; only `lineChartGeometry` converts to `number`, for SVG coordinates only |
| DoD — every screen that reports a number links to the underlying transactions | **PARTIAL (named)** | Overview figures drill, Budget spent drills, net-worth points drill, Settings rule preview lists affected rows. The Stage 9 goal/availability equation has **no** drill: goal contributions are deliberately not ledger transactions and no provenance link exists (`docs/archive/stages/STAGE9_REPORT.md` §Deferred). Repository-sanctioned, but it is a named gap against this clause |
| DoD — local-first by default, renders/computes with the network yanked | **COMPLETE** | zero network calls in `src/`; no external asset dependency beyond the bundled bundles |
| DoD — zero regressions breaking balance equality across reload | **COMPLETE** | `e2e/persistence-reload.spec.ts` |
| DoD — core journeys navigable without a mouse | **COMPLETE** | keyboard E2E journeys: budget Enter-to-save, keyboard chart/table journey, keyboard-operated import at 390×844 |
| DoD — no silently-sent data | **COMPLETE** | no AI, no telemetry endpoint, no network |
| DoD — design does not regress to a generic dashboard | **COMPLETE** | `src/design-system/tokens.css` single source; custom SVG charts; `/design-system` preview |

**Conclusion: Core MVP is substantively COMPLETE.** No Core-MVP bullet in
`PRODUCT.md` is NOT IMPLEMENTED. Two entries are PARTIAL for reasons the product
document itself permits: "optional local AI auto-suggestion" (explicitly optional
at `PRODUCT.md:52`) and the DoD audibility clause, which is a named,
repository-documented partial (the recent-transaction drill contains but does not
uniquely identify its source row — no transaction-id URL contract exists).

**Three items are explicitly NOT Core-MVP gaps** (the independent reviewer
corrected an earlier mis-framing of them):

- **No dedicated Accounts section / per-account history route.** The Accounts
  Core-MVP bullet (`PRODUCT.md:49` — CRUD, typings, per-account balances,
  archiving) is fully satisfied: balances render on the Overview with a
  per-account drill, and account CRUD/archive/restore live in `/settings`. A
  dedicated Accounts primary surface is an `ARCHITECTURE.md` Stage-0 **IA
  aspiration**, not a PRODUCT.md requirement → **FOLLOW-UP IA enhancement**.
- **No local-AI categorization.** `PRODUCT.md:52` marks it optional;
  `AI_ARCHITECTURE.md:49,58-64` calling it "Core-MVP AI" is the **stale** side of
  the conflict → **deferred-optional**, not a gap.
- **No PWA manifest / service worker.** `PRODUCT.md:63` places "PWA offline
  install" in the **MVP-adjacent** tier → **expected-absent**, correctly not
  Core-MVP.

Neither partial and none of the three reclassified items is a stop condition, and
none is a reason to hold back MVP-adjacent work — but the AI documentation
conflict should be reconciled, not left to drift.

**Documentation-stale classifications:** `README.md` (claims Stage 0.5 / no
production code, and its summary line lists investments and projections/scenarios
as supported), `docs/NEXT_STAGES_PLAN.md` (Stage 5 baseline framing),
`docs/architecture/DATABASE.md` §"Core schema (provisional)" (a `categories`
table, `carryoverCents`, and other columns that do not match
`src/persistence/schema.ts`), `docs/architecture/AI_ARCHITECTURE.md`
§"MVP scope (what Stage 1 builds)" (never built),
`docs/architecture/ARCHITECTURE.md` §Technology stack (Radix/Tailwind/zustand/
TanStack Query are all provisional and unused — the shipped stack is bespoke CSS
tokens + React Router + lucide-react), `docs/design/COMPONENT_LIBRARY.md`
§Deferred (chart primitives now exist — stale).

---

## 4. Stage 10 follow-up disposition

Every item the task listed, re-checked against the implementation:

| # | FOLLOW-UP | Re-checked evidence | Disposition |
|---|---|---|---|
| 1 | `README.md` describes Stage 0.5 / no production code | `README.md:5` — "Current stage: 0.5 … No production code" | **documentation-only**; objectively stale; recommend update at the next stage closeout (or an authorized docs pass), not inside this planning task |
| 2 | unconditional `${aria-current="page"}` on every `NavLink` | `src/app/shell/AppShell.tsx:114-116` sets it literally; still present | **dedicated hardening/polish candidate** (accessibility correctness, not a stage) |
| 3 | `lineChartGeometry` finite-number guard | `src/viz/selectors.ts` geometry conversion has no `Number.isFinite`; unreachable (would need ~1e306 minor units); no displayed value derives from geometry | **still safely deferred**; hardening of a provably unreachable path |
| 4 | drill-period-vs-fold reconciliation coverage | no test reconciles a date-filtered `queryTransactions` period total against `HistoricalBalances`; the fold itself is reconciled against `Ledger` + an independent reference fold (`src/test/audit/stage10-financial-audit.test.ts`) | **dedicated test-hardening candidate**; not a behavioural defect |
| 5 | `/net-worth` takes its own snapshot instead of a shared app-wide cache | `src/app/net-worth/query.ts` `loadNetWorth` re-reads the six repositories; rule-identical | **still safely deferred**; closing it requires an app-wide cache the approved scope forbids |
| 6 | transaction-id-free recent-transaction drill | `src/app/overview/links.ts` uses account + status + single day | **still safely deferred**; would need a new transaction-id URL contract |
| 7 | page-level Net Worth stale-async test placement | covered in `src/test/audit/stage10-ui-audit.test.tsx`, not `src/test/app/` | **obsolete / no longer applicable** — the guard is implemented and covered; only the test's home differs |
| 8 | compact-overflow component coverage | browser E2E covers overflow at 360/390 for overview/budget/transactions/import; no page-level jsdom overflow test | **still safely deferred** (browser E2E is the stronger evidence) |
| 9 | accounts-exist-but-zero-transactions sparse state | Overview renders honest `$0.00` + chart empty message + "No transactions yet" (`OverviewPage.tsx:434`) | **still safely deferred**; honest and non-misleading |
| 10 | cosmetic `INEFFECTIVE_DYNAMIC_IMPORT` build warning | `state-reporter.ts` dynamically imports `src/domain/goals/index.ts` also statically imported elsewhere; build exits 0 | **obsolete/no longer applicable as a stage item** — cosmetic; fold into any future build-hygiene polish |
| 11 | ~200 ms product performance target not established | Stage 10 measured 101.7 ms median Node-WASM `loadOverview`; browser smoke 1455–2032 ms | **dedicated hardening candidate (unapproved)** — a measurement/perf stage would be a separate, explicitly authorized initiative; do not smuggle it into the next functional stage |

**No Stage 10 FOLLOW-UP is promoted to REQUIRED by this exercise.** None of them
is a blocker, and none is a precondition for the recommended next stage.

---

## 5. Candidate next stages

Candidates derived from repository evidence (not from stage numbering):

**A. Local data ownership — export, backup/restore UI, storage durability UX.**
Mechanism complete at the Store layer, product surface entirely missing.

**B. PWA installation / offline productization.** No manifest, no service worker,
no `public/`; `Definition of done` "renders with the network yanked" is satisfied
in practice by a static SPA but not guaranteed by an offline asset strategy.

**C. Reports beyond the Overview** — category mix, spending over time. No code
exists; the neutral viz models for `CategorySeries` are explicitly unbuilt.

**D. Investment holdings / manual valuation.** Only the account type exists; a
holdings + price model needed a schema migration and new valuation semantics
(cost basis, unrealized gain, sign conventions) that the repository does not
settle → a new financial semantic decision.

**E. Persistent-storage UX alone.** Small: consume `status()`, expose
`requestPersistentStorage()`, surface `integrity()`. Too small for its own stage
and it is the recovery surface for a restore path.

**F. Accessibility / browser hardening.** Axe automation, Firefox/WebKit
projects, real-device checks, `aria-current` correctness, delete-confirmation UX,
`npm audit`. Cross-cutting and valuable, but no single user-visible product
objective and it touches every screen.

**G. Core-MVP closeout stage.** Not needed: Core MVP is substantively complete
(§3); a closeout stage would be manufacturing work.

### Dependency reasoning

- Nothing depends on A, and A depends on nothing new: `src/store/backup.ts` and
  `src/store/capability.ts` are complete, tested, and already exercised in a real
  browser by the `?seed=` reporter (`store.backup.restore`).
- E is a strict subset of A, and A's restore path **is** the corruption-recovery
  surface `RISK_REGISTER.md` R10 names — so E belongs inside A, by dependency
  evidence rather than by convenience.
- C and D are purely additive product value; D additionally needs a new semantic
  decision and a migration.
- B is build/config-level and carries its own risk profile (service-worker
  caching of the OPFS-backed app, E2E interference).
- F has no coherent single objective and would touch every completed journey.

---

## 6. Recommended next stage and rationale

**Recommendation: Stage 11 — Local Data Ownership: backup export, validated
restore, and storage durability UX.**

Rationale, all from repository evidence:

1. **It closes the highest-ranked unmitigated risk.** `RISK_REGISTER.md` R8
   (likelihood Med / impact **High**) says "Storage is not a backup … build
   primary backup/export UX (MVP-adjacent)"; R10 (impact High) requires a
   surfaced restore path on integrity failure. Both mitigations are
   *unimplemented in the product surface* despite being listed as the mitigation
   in the project's own register.
2. **`PRODUCT.md` product principle 1** — "Your data is yours and stays local" —
   is only half true today: a user can put data in and cannot get it out.
3. `docs/architecture/DATABASE.md` §"Backup / export / import / corruption
   recovery" states a full export "is a first-class feature and the user's real
   safety net against storage eviction — storage is not a backup (RISK R8)."
4. **The mechanism already exists, complete and independently tested**: 
   `BACKUP_FORMAT_VERSION = 2` with `exportBackup`, `exportBackupJSON`,
   `validateBackup`, `restoreBackup`, `restoreBackupJSON`; validate-fully-before-
   write; atomic REPLACE restore; legacy format v1 still accepted; goals,
   goal contributions, categories, rules, categorization provenance and import
   provenance all carried; no derived value persisted
   (`src/test/persistence/backup-format.test.ts`, `src/test/store/backup.test.ts`).
5. **Durability facts already exist and are unused**: `StorageStatus`
   (`backend` / `durability: durable|best_effort|unavailable|unknown` /
   `capability` / `privateModeRisk`), `store.status()`, `store.integrity()`,
   `requestPersistentStorage()`. Zero consumers. `AppShell.tsx:137` even marks
   the intended home.
6. **Lowest-risk MVP-adjacent stage available**: no schema change, no migration,
   no new dependency, no new financial arithmetic, no change to any Stage 8/9/10
   semantics, and the destructive path is already locked and tested.
7. `docs/NEXT_STAGES_PLAN.md` §"Work not assigned to these stages" lists
   "export UI; backup/restore UI; … persistent-storage UX" as exactly these
   unassigned candidates.

**Is a Core-MVP closeout stage needed first?** No. §3 shows Core MVP is
substantively complete. Two named partials are documented, non-blocking, and
each is either explicitly optional in `PRODUCT.md` (AI auto-suggestion) or a
repository-sanctioned model limitation (no goal↔transaction provenance). Neither
is a precondition for this stage.

**Post-MVP items are not promoted.** Projections/scenarios, Monte Carlo,
contextual AI assistant, cloud/bank sync, desktop packaging, multi-tab sync and
encryption remain post-MVP and are explicit non-goals of the proposed stage.

---

## 7. Proposed Stage 11 contract

> This is a *proposal*. It becomes an implementation authorization only when a
> human approves it. §9 lists the one open decision.

### 7.1 Objective

A user can see where their data lives and how durable it is, download a complete
portable copy of it, and restore that copy — replacing the current data — safely,
offline, with no new dependency and no change to any existing financial semantic.

### 7.2 Repository evidence for being next

See §6 items 1–7. Additionally: `docs/archive/stages/STAGE6_REPORT.md` §Known/Deferred
Limitations records "there is no user-facing backup UI yet", and
`docs/archive/stages/STAGE9_REPORT.md` / `CURRENT_STATE.md` carry the same gap forward.

### 7.3 Prerequisites (true at `411e6cf`)

- `src/store/backup.ts` at `BACKUP_FORMAT_VERSION = 2` with `validateBackup`,
  atomic REPLACE `restoreBackup`, legacy v1 acceptance.
- `src/store/capability.ts` `StorageStatus` + `requestPersistentStorage`.
- `store.status()`, `store.integrity()`, `store.backup.{export, validate, restore}`.
- Store gate + one-DOM responsive + design-system primitives
  (`Button`, `Badge`, `ErrorNote`, `EmptyState`, `Table`, `MoneyText`).
- `src/app/store/StateProvider`/`useStore` and the feature-local
  command/query + reload-after-write pattern.
- No schema/migration change is pending; schema version is 4.

### 7.4 Exact scope

1. **Backup export (JSON, exact).** A user-initiated action that produces the
   existing format-2 backup payload (`store.backup.export`) as a downloaded
   `.json` file via a Blob object URL, named deterministically (e.g.
   `meridian-backup-<ISO-date>.json`). The exported payload is the Store's own
   `exportBackup` output — no second serializer, no reformatting, no
   re-computation. Reported size/counts must equal what the Store returned.
2. **A data-management surface.** A section of `/settings` (the existing
   Settings route) titled for data ownership, containing: export, restore,
   durability status, and the integrity/restore path. No new primary nav entry
   (primary nav stays at five items; Settings remains the quiet footer entry).
3. **Validated restore with an explicit destructive confirmation.** File picker
   → parse → `store.backup.validate` **before any write** → show the user what
   the payload contains (accounts, transactions, budget assignments, goals,
   categories, rules, provenance, format version, source schema version) and
   state plainly that restoring **replaces** everything currently stored → a
   confirmation step that cannot be completed accidentally (exact typed
   confirmation, keyboard-operable) → atomic restore via `store.backup.restore`
   → **post-restore invalidation of every fact-reading surface** (see 7.9).
   - A malformed, unknown-version or schema-incompatible payload produces an
     explicit `BackupError` message and **writes nothing** (this is already the
     Store's contract; the UI must prove it, not assume it).
   - Legacy format v1 payloads are accepted and restore with empty import
     provenance — and the confirmation must say so: a v1 payload carries no
     categories, rules, categorization provenance, goals or import history, so
     REPLACE deletes those current collections and repopulates them empty. The
     destructive copy must state "replaces the **entire** dataset", never only
     "your ledger".
4. **Durability + persistent-storage UX.** Consume `store.status()` and surface,
   without overclaiming: the backend actually in use, the durability
   classification, whether persistent storage is granted, quota/usage where the
   browser reports it, and the private-mode best-effort signal (the classifier
   already refuses to claim certainty — the UI must not upgrade that to a
   guarantee). A user-initiated "Request durable storage" action calling
   `store.requestPersistentStorage()`, with its real result (granted / denied /
   API unavailable) reported honestly. No automatic call at startup.
5. **Integrity surface.** A user-initiated integrity check via `store.integrity()`
   reporting pass/fail, and a failure state that points at the restore path
   (`RISK_REGISTER.md` R10). No automatic destructive action, ever.
6. **States.** Loading, load-error, write-error, empty (a brand-new store with
   nothing to export), stale-async protection for any async status read, and
   busy states that block repeat writes — mirroring `useBudget`/`useGoals`/
   `useNetWorth`.

### 7.5 Explicit non-goals (strict)

- **CSV/ledger export.** A spreadsheet export needs a locked row-shape contract
  (one row per transaction vs. split children vs. transfer legs; signed decimal
  formatting; whether the file must be re-importable by the Stage 6 CSV adapter
  and therefore round-trip its dedupe identity). The repository does not settle
  that, so it is **not** in this stage. It becomes its own candidate.
- No scheduled, automatic or cloud backup; no sync, no encryption layer, no
  password-protected archives; no multi-tab coordination.
- No new dependency (no file-saver, no zip, no date library).
- No schema, migration or backup-format change. Format stays v2.
- No change to any financial semantic: no new money arithmetic, no change to
  `Money`, transfers, splits, pending/cleared, opening balances, budget rollover,
  signed Stage 9 `availableToBudget`, or Stage 10 net-worth semantics.
- No PWA/manifest/service-worker work; no reports; no investments/projections.
- No opportunistic repair of the §4 follow-ups (including the `aria-current`
  item and the delete-confirmation UX).
- No redesign of Settings; the existing primitives and one-DOM compact strategy
  are reused.

### 7.6 Architecture to reuse

- **Persistence/Store seam:** `store.backup.{export, exportJSON, validate,
  restore}` and `store.{status, integrity, requestPersistentStorage}` — consumed
  as-is. No new repository, no new SQL, no direct `SqliteConnection` access.
- **Application seam:** a `src/app/settings/data-*`-style feature-local
  query/command module holding all composition (parse → validate → describe →
  confirm → restore → reload), plus a `use*` hook with the request-identity /
  stale-async guard pattern from `useBudget`/`useGoals`/`useNetWorth`.
- **File boundary:** the file read/write stays in the application layer (Blob +
  object URL + `input[type=file]`), never in `src/domain`, never in `src/store`.
- **Design system:** `Button` (incl. `variant="destructive"`), `Badge`,
  `ErrorNote`, `EmptyState`, `Table`, `MoneyText` (display only, no money math).
- **Test seams:** `createMemoryStore()` for Store integration; the real
  production store for E2E.

### 7.7 Financial/domain invariants that must remain unchanged

Preserved by construction (this stage adds no arithmetic), and each must be
proved unchanged by the existing suites:

- integer-exact `Money` (BigInt minor units), signed-64-bit rejection at the
  adapter boundary;
- derived balances, never stored;
- transfer neutrality (paired, same-currency, distinct-account, exact zero-sum);
- split parent/child semantics (parent moves balance once, children classify);
- pending vs cleared (pending can never move net worth, income, spending);
- opening-balance semantics (counted in balances/net worth, excluded from income);
- budget rollover semantics (`rolloverCarry(policyOf(prev), remaining(prev))`);
- signed Stage 9 `availableToBudget = L − B_remaining(m) − G` with only
  `availableCapacity` clamped;
- Stage 10 all-account cleared signed net-worth semantics
  (`sum of cleared signed balances across every account in the validated
  Ledger`, archived included);
- no persisted derived value (no balance, series, chart or history row written);
- **restore is REPLACE and validate-before-write** — a malformed or incompatible
  payload can never destroy live data, and a failed restore leaves the existing
  database untouched.

### 7.8 Persistence implications

**None.** No schema change, no migration, no backup-format bump. `src/persistence/**`
must be untouched. The stage consumes the shipped format-2 contract; a
`formatVersion` above 2 must be rejected by the existing validation and surfaced
to the user as such.

### 7.9 UI/application implications

- Accessibility: real labels, keyboard-completable export/restore/confirm
  journeys, `role="alert"` on errors, `role="status"` on results, focus moved to
  the error summary on failure, no colour-only signalling for destructive state,
  reduced-motion safe.
- Responsive: the existing single-DOM compact strategy below 1024px; no
  horizontal overflow at 360/390px (proved in production).
- Loading/error/empty states for every async surface; a busy state that blocks
  repeat export/restore.
- Stale-async: a durability/integrity read started before a later one cannot
  overwrite the newer result (request-identity guard).
- Honesty: every durability/quota/private-mode statement must be the classifier's
  actual value, including "unknown". No "your data is safe" claim beyond what
  `durability` says. `unknown` is a neutral state, not a danger state, and the
  absence of the StorageManager API must not be presented as a failure.
- **Post-restore invalidation contract (required).** Restore replaces the live
  Store the mounted UI is reading. The app has **no app-wide cache** (the
  approved Stage 10 scope forbids one), so after a successful restore every
  fact-reading surface must be invalidated and re-read from the Store: the
  Overview page **and** the shell telemetry rail (`OverviewProvider`), the
  transactions ledger, the budget page, the goals page, and the settings page's
  account/category/rule/transaction lists. The stage must define this contract
  explicitly (one reload-after-write path per surface, driven from the restore
  command) and prove it — otherwise the UI shows pre-restore balances next to
  post-restore data. This is the reviewer's REQUIRED finding.

### 7.10 Required coverage

- **Unit/application:** payload summary composition (counts per collection,
  format version, source schema version) from a real exported payload; export
  naming; validation-failure messaging for malformed JSON, unknown
  `formatVersion`, broken reference integrity, split/transfer imbalance; legacy
  v1 labelling; no money math in the new modules.
- **Store integration:** export → parse → `validate` → `restore` round trip equal
  to the source store (accounts, transactions incl. transfer links and split
  children, budget assignments + rollover, goals + contributions, categories,
  rules, categorization provenance, import batches/rows); a failed validation
  leaves the live database byte-identical; a forced failure mid-restore leaves
  the live database intact; restore on a non-empty store removes exactly the
  replaced content and nothing else; export of an empty store; legacy v1
  restore.
- **Component:** the confirmation gate cannot be bypassed (no restore call
  without a validated payload + confirmation); the destructive intent is stated
  in text; each state renders; keyboard completion; no React-side money math.
- **Production E2E (Chromium, real OPFS):** export from a seeded store →
  deterministic filename; restore that payload into a **non-empty** store and
  prove the persisted result after navigating away from the seed URL and
  reloading; **after the restore completes in-session, every fact-reading
  surface re-reads the Store — the Overview headline and account rows, the
  shell telemetry rail, the transactions ledger, the budget page, the goals
  page and the settings lists all show post-restore data with no pre-restore
  value left on screen**; a malformed payload is rejected with a visible error
  and nothing changes; durability status renders the real backend/durability;
  the integrity check reports pass; export/restore keyboard journey; compact
  viewport no-overflow.
- **Adversarial:** truncated JSON; `formatVersion: 3`; a payload whose
  transactions reference a missing account; a split whose children do not sum to
  the parent; an unpaired transfer leg; a duplicate id; a payload with
  out-of-range minor units; an empty-object payload; a payload that is valid JSON
  but not a backup.

### 7.11 Acceptance criteria

1. A user can export a complete backup and the exported payload equals
   `store.backup.export()` output for the same state (no second serializer), with
   all persisted collections present and no derived value included.
2. Restoring that payload into a different non-empty store reproduces every
   persisted fact exactly, proven after a page reload and after navigating away
   from any seed URL.
3. After a successful restore, every fact-reading surface re-reads the Store and
   shows post-restore values with no stale pre-restore number visible anywhere
   (Overview page + telemetry rail, transactions, budget, goals, settings),
   proved in production E2E rather than assumed.
4. No restore can begin before full validation; every malformed/incompatible
   payload is rejected with a specific, actionable message and leaves the
   existing data unchanged (proved by a Store test).
5. Restore requires an explicit, keyboard-completable confirmation whose copy
   states that the **entire** dataset (not only ledger rows) is replaced, and
   that a legacy v1 payload restores with empty categories/rules/goals/import
   provenance.
6. The durability surface reports the classifier's actual values — backend,
   durability, whether persistence is granted, quota/usage where available, and
   the best-effort private-mode signal — and never claims more; `unknown` is
   presented neutrally.
7. A user-initiated persist request reports its real outcome; nothing calls it at
   startup.
8. Integrity check is user-initiated and non-destructive.
9. All four gates pass with no existing test weakened, deleted, retimed,
   relaxed or skipped; the tracked-test diff contains only additions;
   `src/persistence/**` and `package.json` are untouched.
10. `git diff --check` clean; diff contains only approved Stage 11 scope.

### 7.12 Risks

- **Destructive-action UX.** The only real project risk: a restore that a user
  triggers accidentally. Mitigation: validate-before-write (already atomic),
  an explicit typed confirmation, and the plain statement of replacement.
  Repository evidence does not settle whether a pre-restore automatic safety
  export is required → see §9 open decision.
- **Backup coverage drift.** If a future stage adds a persisted table, format v2
  must be extended; a restore of an older payload must keep working. The stage
  must not weaken `validateBackup` to make a new case pass.
- **Overclaiming durability.** The classifier deliberately refuses certainty in
  private sessions; the UI must not "helpfully" upgrade it.
- **File API surface in E2E.** Playwright download/file-chooser handling must be
  deterministic; no flaky "wait for download" sleeps.
- **Post-restore staleness.** The reviewer's REQUIRED finding: without an explicit
  invalidation contract the mounted UI keeps pre-restore values after a REPLACE
  restore. Mitigation is specified in §7.9/§7.11 and must be proved in production
  E2E, not assumed from the Store write succeeding.
- **Seeded-store interference.** The `?seed=` path restores a payload on boot; an
  E2E restore journey must navigate away from the seed URL before asserting
  persistence (the established repo rule).

### 7.13 Deferred work (prevents scope creep)

CSV/ledger export; scheduled/automatic backup; encrypted or password-protected
backups; backup retention/history; import of non-backup JSON; any change to the
Stage 6 CSV import contract; PWA/offline; reports; investments; persistent-storage
adjacent performance work; and every §4 follow-up item.

---

## 8. Proposed later-stage sequence (dependency-aware, not approved)

| Order | Stage | Objective | Why here | Principal scope | Explicit non-goals | Dependencies | Main risks | Verification shape |
|---|---|---|---|---|---|---|---|---|
| 11 | **Local data ownership** (recommended) | Export / restore / durability | Highest-ranked unmitigated risk R8/R10; mechanism already complete; no new semantics | §7 | CSV export, sync, encryption, schema change | none beyond `411e6cf` | destructive-action UX; durability overclaiming | 4 gates + Store round-trip + production restore-after-reload E2E |
| 12 | **Ledger CSV/spreadsheet export** | Get the ledger out in a form other tools read | Natural follow-on once the backup story exists; needs the row-shape decision 11 deliberately declines | one locked row-shape contract (transactions, split children, transfer legs, signed decimal, date format, column set), export of the current filtered view, no import round-trip guarantee unless explicitly locked | re-import fidelity unless approved; bank-specific formats | 11 (shared download/UI seam) | row-shape ambiguity; re-importability expectations | unit (shape/exactness) + production E2E |
| 13 | **PWA install / offline productization** | Installable app that opens with the network yanked | Satisfies the DoD's local-first clause with a guarantee rather than browser-cache luck; independent of 11/12 | manifest, icons, service worker + cache strategy, offline/update UX, boot honesty | cloud sync, background sync, push | none (build/config) | SW caching of the OPFS app; E2E interference; update staleness | gates + production offline E2E (network disabled) |
| 14 | **Reports beyond the Overview** | Category mix and spending over time | Additive product value over already-authoritative folds | `CategorySeries` neutral model + a category breakdown primitive + a report route, all drilling to source transactions | projections, forecasting, Monte Carlo | Stage 10 viz seam + folds | re-deriving money in the viz layer (the Stage 10 R1 failure mode) | viz purity test + exact-table equivalence + drill E2E |
| 15 | **Investment holdings & manual valuation** | Holdings, manual prices, current value | Needs a new financial semantic decision (cost basis, unrealized gain, sign convention, valuation date) and a schema migration | holdings + prices tables (migration V5), valuation read model, backup format bump, holdings UI | market data feeds, growth simulation, Monte Carlo | 11 (backup format bump coordination), Stage 10 net-worth | new semantics; migration/backup compatibility | migration forward+rollback evidence, valuation exactness, round-trip backup |
| 16 | **Accessibility & browser hardening** | WCAG automation + real multi-engine coverage | Cross-cutting; best done once the screen set is stable | axe automation in E2E, Firefox/WebKit projects, `aria-current` correctness, focus-audit pass, delete-confirmation UX | redesign, new features | stable UI set (after 14/15 ideally) | flaky automation; scope creep into redesign | gates + new projects green + documented remaining gaps |

**Post-MVP / separate future work — explicitly NOT approved by this listing:**
long-run projection/scenario engine (ProjectionLab-style), Monte Carlo,
contextual AI financial assistant and the `AIProvider` seam, automated bank sync,
desktop packaging (Tauri/Electron), multi-tab sync, cloud sync, and an encryption
architecture. Also unapproved: multi-currency, category hierarchies, and a real
performance stage for the ~200 ms target.

---

## 9. Open decision for the human approver (single item)

`src/store/backup.ts` locks restore semantics (validate fully → atomic REPLACE)
and `validateBackup` is the authority for what a valid payload is. One UI-level
policy is **not** settled by the repository:

> On restore over a non-empty store, should the app (a) require the explicit
> typed confirmation only, (b) additionally offer a one-click "export current
> data first" as the recommended path before confirming, or (c) refuse to
> overwrite a non-empty store unless the user exports first?

Recommendation: **(b)** — it is the smallest change that makes data loss
recoverable, it uses the export already in scope, and it needs no new semantics.
This is a UI policy, not a financial rule, so it does not block planning; it
should be settled when the stage is authorized.

---

## 9a. Documentation reconciliation recommendations

No document was changed by this task (see §11). Each objectively stale document,
with its recommended treatment:

| Document | Exactly what is stale | Treatment |
|---|---|---|
| `README.md:5` | "Current stage: 0.5 (Foundation + Review) … No production code" — contradicted by a shipped Stage 10 application | **Update at the next implementation stage's closeout.** A one-paragraph truthful rewrite (current stage, gate counts, how to run) plus a pointer to `CURRENT_STATE.md` as the start-here document. Not done now: an updated README is a tracked change with no authorized commit, and §13 of the task expects a planning deliverable, not a doc landing |
| `README.md:3` | Summary lists "investments, projections/scenarios" among supported features; neither exists (only an `investment` account type) | **Same edit as above** — reword to the vision, or move those to an explicit "planned" clause |
| `README.md:9` | The doc-index link `[STAGE05_REPORT.md](../../../docs/archive/stages/STAGE05_REPORT.md)` points at the repository root, where no such file exists — the file is `docs/archive/stages/STAGE05_REPORT.md` (the adjacent root-level `PRODUCT.md` / `CONTEXT.md` / `CURRENT_STATE.md` links are correct) | **Same edit as above** |
| `docs/NEXT_STAGES_PLAN.md:5-11` | Opens from the Stage 5 baseline (`0cb684f`, 40 files / 419 tests); ends at Stage 10 | **Retained as historical context, with an explicit note** — the document itself already says implementation prevails over it (line 14). When a stage is authorized, append the Stage 11+ entries as a clearly-marked new section; do **not** rewrite the historical Stage 6–10 entries |
| `docs/architecture/AI_ARCHITECTURE.md:49,58-64` | Calls `categorize` "Core-MVP AI" and lists an `AIProvider` seam / `null` provider / `webgpu` adapter / `ai_log` / provider-settings screen as "what Stage 1 builds". None exists; `PRODUCT.md:52` says the AI suggestion is optional | **Retained as the AI design record, with an explicit note** that none of it is implemented and that the deterministic rules engine is the shipped floor; reconcile the "Core-MVP AI" wording against `PRODUCT.md` so the conflict is not inherited by a future AI stage |
| `docs/architecture/ARCHITECTURE.md:50-59` | Nav table lists an Accounts primary surface and a Settings containing import/export, security and AI provider configuration; `App.tsx`/`nav.ts` have neither | **Retained as Stage-0 design intent, with an explicit note** — per the repository's own authority rule, implementation prevails. The "future home" comments in `AppShell.tsx:137` are the live version of this intent |
| `docs/architecture/ARCHITECTURE.md:132-148` | Provisional stack (Next.js/Tailwind/Radix/zustand/TanStack Query/Transformers.js) — the shipped stack is Vite + React 19 + React Router + bespoke CSS tokens + lucide-react, no state library | **Retained as historical, with an explicit note** pointing at `package.json` |
| `docs/architecture/DATABASE.md:32-119` | "Core schema (provisional)" — `payee`, `carryoverCents`, `parentId`, `plannedAwayContributionCents`, `hidden`, `sortOrder` columns that do not exist in `src/persistence/schema.ts` | **Retained as historical; already superseded** by the document's own "shipped (actual)" sections and `NEXT_STAGES_PLAN.md` authority correction #5. Do not "fix" the provisional block into a second schema description |
| `docs/architecture/DATABASE.md:13`, `ARCHITECTURE.md:141` | An IndexedDB fallback is described as the OPFS fallback; no adapter exists and unsupported OPFS is a surfaced boot failure | **Left untouched** (already captured by `NEXT_STAGES_PLAN.md` authority correction #6) |
| `docs/design/COMPONENT_LIBRARY.md` §Deferred | Lists "chart primitives" as deferred; `src/components/charts/*` has shipped `FinancialLineChart` + `ChartDataTable` | **Update when convenient** (low stakes) — or fold into a single small docs-reconciliation task |
| `docs/DEVELOPMENT_POLISH_NOTES.md` | Its "revisit during Stage 10" timing has passed; its "Current decision: no dependency or design-system change is approved" still holds | **Retained as a non-binding research backlog.** Re-scope its trigger to "a future visual-polish stage, if one is ever authorized"; see §5/§7 for why no polish stage is currently justified |
| `CURRENT_STATE.md` | Accurate as of Stage 10 — no staleness found | **Left untouched** |
| `docs/STAGE*.md` | Historical stage reports | **Left untouched**, per the workflow's "keep historical reports historical" rule |

**No document needed changing for this planning deliverable itself**, and none was
changed: the only document that must move when work resumes is `CURRENT_STATE.md`
+ the new stage report, which belongs to the next stage's closeout.

**Dedicated polish stage?** Not justified by repository evidence today. The design
system is implemented, token-single-sourced, and defended by tests and a preview
route; `DEVELOPMENT_POLISH_NOTES.md` states plainly that no dependency or design
change is approved. Motion.dev / Manus / Bklit UI / Kokonut UI remain
**reference-only research candidates**; none is tied to a measured defect or a
product goal in the current tree, and adopting any of them would introduce a
second component/motion system against the document's own evaluation rules.
Recommendation: keep the note as backlog; if a polish stage is ever approved, gate
it on named screen-level defects (starting from the §4 accessibility follow-ups:
`aria-current` correctness, delete-confirmation UX, axe automation) rather than on
library adoption.

---

## 10. Independent planning review

A fresh read-only reviewer that wrote none of this analysis (different model
instance, repository-evidence-first, forbidden from modifying the repo)
independently inspected `src/store/*`, `src/app/**`, `src/persistence/schema.ts`,
`e2e/**`, `src/test/**` and every relevant document, and challenged the
capability classifications, the Core-MVP assessment, the stage boundary,
post-MVP promotion, dependencies and stale-document assumptions.

### 10.1 Findings

**Reclassifications (3) — all accepted and applied in §3 above.** The reviewer
rejected the framing passed to it that "no Accounts section", "no local AI" and
"no PWA manifest" were Core-MVP exceptions. Its reasoning, with evidence, is
correct: the Accounts Core-MVP bullet is satisfied by Overview balances + drill
plus Settings CRUD (a dedicated Accounts surface is an `ARCHITECTURE.md` Stage-0
IA aspiration); `PRODUCT.md:52` marks AI auto-suggestion optional, and
`AI_ARCHITECTURE.md:49,58-64` is the stale side of the conflict; `PRODUCT.md:63`
places PWA in the MVP-adjacent tier. My §2 matrix already recorded these as
UI-support gaps rather than Core-MVP gaps, and §3 now states that explicitly.

**REQUIRED (1) — accepted and incorporated into §7.** The proposed scope named no
**post-restore invalidation contract**. Restore replaces the Store instance the
mounted UI is reading, and the app deliberately has no app-wide cache, so without
an explicit invalidation the Overview page, the shell telemetry rail, the
transactions ledger, the budget page, the goals page and the settings lists would
keep rendering pre-restore values. Now specified in §7.9, covered in §7.10, and
made acceptance criterion 3 in §7.11.

**FOLLOW-UP (3) — accepted.**
1. A legacy v1 payload carries no categories/rules/provenance/goals/import
   history; REPLACE deletes those current collections and restores them empty, so
   the destructive copy must say "the entire dataset", not "your ledger" (§7.4).
2. The durability surface must treat `unknown` as neutral, not as danger, and must
   not issue a second heavy Store query from the `AppShell.tsx:137` entry (§7.9).
3. The CSV-export exclusion is a **deliberate scope decision** that must be
   recorded as such, because `PRODUCT.md:62` and `DATABASE.md:242,244` include
   "structured JSON/CSV export" in the export story — it is not implied by
   absence (§7.5, §7.13).

**AGREEMENTS (independently confirmed).** The Store-layer claims (§6 items 4–5)
are exact: `BACKUP_FORMAT_VERSION = 2`, validate-before-write, atomic REPLACE
restore, legacy v1 accepted, and the only `store.backup.restore` consumers are the
three `?seed=` seeding functions; no app code consumes `status()`, `integrity()`
or `requestPersistentStorage()`. The recommended boundary is the correct first
MVP-adjacent stage on cost/value/dependency grounds, no Core-MVP closeout stage is
needed, the one-stage/three-slice breadth matches the Stage-10 precedent, and no
post-MVP work is promoted. The reviewer also independently reconfirmed the
transaction CRUD/delete/split/transfer/pending/search behaviours and every
Overview dashboard bullet, and independently surfaced one additional stale-document
item (README.md:3).

### 10.2 Verdict

```text
VERDICT: AGREE | DISAGREE=3 (all reclassifications, accepted) | BLOCKER=0 REQUIRED=1 (accepted, incorporated) FOLLOW-UP=3 (accepted) |
The recommended Stage 11 is the correct first MVP-adjacent stage — the mechanism already exists and is tested, so it is the
lowest-cost/highest-value next boundary — with the post-restore live-store reload contract specified and the CSV-export
exclusion recorded as a deliberate scope decision.
```

### 10.3 Limits of the review

Not re-run by the reviewer (reported honestly): the 68/617 unit and 35 E2E suites
(git-state check only; the lead ran both), SQLite row-level validation of every
restore branch beyond the authored Store tests, the full `src/app/**` test tree
(spot-checked), and the Stage 10 performance figures (taken from its own labelled
observational table). The v1-payload-restore-onto-a-populated-store path is
covered structurally, not by a dedicated test the reviewer could read — it is
named as a Stage 11 coverage item (§7.10).

---

## 11. Files changed by this planning task

None in the tracked tree. This document is the only artifact written:

```text
docs/archive/plans/2026-09-20_130638-post-stage10-reconciliation-stage11-plan.md   (untracked)
```

It lives in the untracked `docs/archive/plans/` directory per the established
repository workflow, so `git status --short` still reports a single `?? .hermes/`
entry and no tracked file has been touched. No production file, test, doc,
`package.json`, schema or test fixture was modified.

## 12. `git diff --check`

Clean (exit 0) — re-run after this artifact was written.

## 13. Working-tree status

`?? .hermes/` only (untracked planning artifacts). No tracked modification, no
staged change, no commit, no push.

## 14. Confirmation

**No next-stage production implementation has begun.** No Stage 11 file, plan
scaffold, route, module or behaviour exists in this tree. No commit and no push
were performed. Work stops here pending human approval.