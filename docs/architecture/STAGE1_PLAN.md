# STAGE1_PLAN.md — Dependency-Aware Implementation Sequence

> Stage 0.5. The dependency-aware order for Stage 1. This is the *shape* of the work, not a mandate that every numbered line is its own phase — items are grouped into phases where that is more efficient. Each item lists its **purpose / dependencies / tests / completion criteria**.

## The financial engine acceptance scenario (what the engine must prove first)

Before any UI, the engine must pass this end-to-end domain scenario as an automated test (seeded ledger → asserted outputs):

**Start:** checking balance $0.

| Step | Effect |
|------|--------|
| Salary | +$5,000 checking (income) |
| Groceries | −$150 checking (expense) |
| Transfer | −$1,000 checking / +$1,000 savings |
| Split | −$100 checking → $60 dining, $40 entertainment |

**Expected outputs:**

| Output | Value |
|--------|-------|
| Checking balance | $3,750 |
| Savings balance | $1,000 |
| Net worth | $4,750 |
| Budget spend — Groceries | $150 |
| Budget spend — Dining | $60 |
| Budget spend — Entertainment | $40 |
| Transfer spending | $0 |
| Total ordinary spending | $250 |

**Critical (invariant) assertions:** the $1,000 transfer must NOT create $1,000 income or $1,000 expense, and must NOT change net worth. Splits sum exactly to the parent (−$100). This locks transfer + split semantics (§7) before UI. (In `$` here, but tested in integer cents.)

---

## Implementation sequence (dependency-aware)

### Phase 0 — Tooling scaffold (foundation)
- **Items:** Vite + React + TypeScript SPA, Tailwind + design-token wiring, Vitest, testing-library, Playwright, ESLint/Prettier, strict TS.
- **Purpose:** minimal, correct local-first SPA scaffold on Vercel before domain code. **Decision first:** Vite SPA (recommended) vs Next.js.
- **Dependencies:** none (decision gate: build target + component strategy).
- **Tests:** a trivial smoke test + CI running Vitest/Playwright.
- **Done when:** `npm run dev`/`build`/`test` all green on Vercel; empty shell renders.

### Phase 1 — Core financial types & Money (engine spine)
- **Items:** `Money` primitive, integer minor-units arithmetic, safe split math (quotient + leftover), currency formatting (tabular, signed, compact).
- **Purpose:** the single, integer-exact place money math lives; everything derives from it.
- **Dependencies:** Phase 0.
- **Tests:** unit + property tests: no floats; exact arithmetic; overflow behavior; split leftover; formatting (tabular/signed/compact/percent).
- **Done when:** `Money` is integer-exact and fully tested; no float anywhere in money paths.

### Phase 2 — Ledger model + balance derivation
- **Items:** transaction/split model; account model; transfer linking; **balance folding** (derived, never stored); segmented/b-tree fast balance at arbitrary dates.
- **Purpose:** the fact tables and the deterministic derivation of balances.
- **Dependencies:** Phase 1.
- **Tests:** property (balance == slow reference on arbitrary sequence); account starting-balance as an anchored opening transaction; determinism.
- **Done when:** `balance(account, asOf)` correct and deterministic; balances never stored.

### Phase 3 — Transfer + split semantics (the hard correctness core)
- **Items:** transfers as single logical txn → two account legs (net zero); split reconciliation (sum == parent); excluded from ordinary income/expense; no net-worth effect.
- **Purpose:** lock the two most error-prone financial semantics before anything else.
- **Dependencies:** Phase 2.
- **Tests:** **the acceptance scenario above**; transfer/CC-payment/cash-withdrawal no income/expense; splits reconcile exactly.
- **Done when:** the acceptance scenario passes; transfer/split invariants enforced on every write.

### Phase 4 — Transaction editing/deletion + reconciliation adjustments
- **Items:** add/update/delete transaction; deterministic recompute of affected derived values; edit/delete semantics; opening-balance + reconciliation adjustment transactions.
- **Purpose:** safe mutation with deterministic recompute.
- **Dependencies:** Phase 3.
- **Tests:** edit/delete → derived values recomputed deterministically; reconciliation adjustment correctness.
- **Done when:** any edit/delete deterministically recalcs balances/budgets; no drift.

### Phase 5 — Budget engine + rollover
- **Items:** envelope budget (allocated/spent/remaining); rollover policies (`none`/`surplus_only`/`full`); overspend semantics; carryover snapshot.
- **Purpose:** monthly budget discipline (Actual-inspired).
- **Dependencies:** Phase 4.
- **Tests:** rollover policy-table test (policy × surplus/deficit); overspend infection vs cap rule locked; month-sequencing determinism.
- **Done when:** budgetHealth correct; rollover policy table passes for all documented policies.

### Phase 6 — Savings goals ✅ (implemented as Stage 3 — see `SAVINGS_GOALS_REPORT.md`)
- **Items:** goals (target + optional deadline); contributions; suggested monthly (remaining/months, capped by availableToBudget).
- **Purpose:** goal progress + contribution suggestion.
- **Dependencies:** Phase 2 (availableToBudget), Phase 5 (budget link).
- **Tests:** progress = saved/target; suggestion math; `GoalDeadlineImpossible` surfacing.
- **Done when:** goalState + suggestion correct and deterministic.
- **Stage 3 note:** the *domain* portion is done (explicit-contribution model,
  month-precision deadlines, ceiling required-contribution, derived-only
  progress, V3 persistence + backup). The `availableToBudget` suggestion cap
  and `GoalDeadlineImpossible` warning are application/query-layer items and
  remain open there (they need the composed accounts+budget view).

### Phase 7 — Persistence: repository abstraction + fakes
- **Items:** `Store` interface + `FakeStore` in-memory adapter; schema v1 (DATABASE.md).
- **Purpose:** the storage seam (engine tests cross it).
- **Dependencies:** Phases 1–6 (types stable).
- **Tests:** engine runs identically against FakeStore (the interface is the test surface).
- **Done when:** engine test suite green on FakeStore.

### Phase 8 — Local DB spike (de-risk storage)
- **Items:** the SQLite-WASM/OPFS spike proving: create DB → create schema → write accounts/transactions → reload browser → recover → query history → export → restore → migrate → migration failure safety → supported-browser persistence (DATABASE.md).
- **Purpose:** choose/confirm SQLite-WASM+OPFS vs IndexedDB before the app depends on it.
- **Dependencies:** Phase 7.
- **Done when:** the 12-item spike checklist passes for the chosen adapter; risks documented.

### Phase 9 — Real repository adapter
- **Items:** SQLite (or chosen) adapter implementing `Store`; transactional batch (`withTxn`); indexing for 100k+ rows; compaction/backup hooks.
- **Purpose:** canonical storage.
- **Dependencies:** Phases 7–8.
- **Tests:** same suite against real adapter + fake; corruption/integrity checks.
- **Done when:** both adapters pass the engine suite; persistence verified across reload.

### Phase 10 — CSV import architecture
- **Items:** `Importer` seam; CSV default adapter; mapping; validation; dedupe keys; preview; commit/rollback; undo/re-import; provenance.
- **Purpose:** the most failure-prone MVP flow, done with preview-before-commit + deterministic reviewable dedup; no AI required.
- **Dependencies:** Phase 7 (transactional store), Phase 3 (dedupe semantics).
- **Tests:** golden CSV fixtures → mapped/validated snapshots; dedupe determinism; partial-failure rollback.
- **Done when:** a user can preview an import, catch dupes, commit, and undo.

### Phase 11 — Application/query layer
- **Items:** engine-backed query/derived selectors; memoization/invalidation; application state (TanStack Query + light zustand); optimistic mutation snapshots.
- **Purpose:** the read path UI consumes; keeps money math out of React.
- **Dependencies:** Phases 1–10.
- **Tests:** derived-state determinism; invalidation correctness; optimistic-then-reconciled.
- **Done when:** UI can subscribe to derived snapshots that reconcile with the engine.

### Phase 12 — Design-system tokens
- **Items:** lock token values from approved direction (currently DESIGN_SYSTEM.md structure; concrete values pending direction approval); TS + CSS var exports.
- **Purpose:** the visual language is a decision before components.
- **Dependencies:** Phase 0.
- **Done when:** tokens exported; WCAG-AA contrast checked; "not-generic" review passes.

### Phase 13 — Base component primitives
- **Items:** bespoke primitives: `Button`, `IconButton`, `Table`, `Number`/`Amount`, `MoneyInput`, `Input`, `Badge`/`Chip`, `Tooltip`, `Modal`/`Sheet`, `Toast`/`UndoSurface`, `EmptyState`, `Skeleton`, `CommandPalette`.
- **Purpose:** token-consuming, tested building blocks.
- **Dependencies:** Phase 12.
- **Tests:** each ships a Testing-Library test + story; a11y floor tested.
- **Done when:** primitives reusable, tested, token-only, accessible.

### Phase 14 — Application shell + navigation
- **Items:** `AppShell` (sidebar / bottom-tab responsive), routing/deep links, keyboard-first happy path, one primary CTA per screen.
- **Purpose:** the instrument's frame.
- **Dependencies:** Phases 11, 13.
- **Done when:** shell navigable by keyboard; responsive at all breakpoints; deep links stable.

### Phase 15 — Transaction UI + import UI
- **Items:** Transaction list (search/filter/page/virtualized at 10k), add/edit/split, categorize (manual + rules), CSV import wizard (mapping/preview/commit/undo).
- **Purpose:** the core daily surface.
- **Dependencies:** Phases 11, 14, 10 (import), 5 (categorize).
- **Tests:** journeys via Playwright; 10k-row density; a11y; WCAG.
- **Done when:** J1/J2/J6 core journeys run through Playwright.

### Phase 16 — Budget UI
- **Items:** envelope rows, rollover, over/under, drill-to-transactions.
- **Purpose:** monthly budget discipline surface.
- **Dependencies:** Phase 15, Phase 5.
- **Done when:** J3 runs; drill ≤10s.

### Phase 17 — Visualization-neutral models + adapter
- **Items:** the neutral models (TimeSeries, CategorySeries, ProjectionSeries, ScenarioSeries, RangeSeries, Annotation, FinancialAxisFormat — VISUALIZATION_ARCHITECTURE §2); viz selectors translating engine output.
- **Purpose:** the hard domain↔viz boundary; Graphify stays out.
- **Dependencies:** Phase 11.
- **Done when:** selectors produce neutral models; no chart lib in engine.

### Phase 18 — Financial chart primitives
- **Items:** `FinancialLineChart`, `Sparkline`, `CashFlowChart`, `BudgetProgress`, `GoalProgress`, shared `FinancialTooltip`/`Legend`/`ProjectionBoundary`.
- **Purpose:** the initial viz set (SVG, bespoke).
- **Dependencies:** Phase 17, Phase 13.
- **Done when:** primitives render from neutral models; accessible (chart + table/summary).

### Phase 19 — Overview dashboard + net worth
- **Items:** net-worth area/line, balances by account, income/expense, budget pulse, cash flow, recent transactions; the drill "why" thread.
- **Purpose:** the financial overview (J5).
- **Dependencies:** Phases 15–18.
- **Done when:** J5 works; every number drills to its transactions.

### Phase 20 — Goals UI
- **Items:** goal progress + contribution surface.
- **Purpose:** goals surface (J4).
- **Dependencies:** Phase 16, Phase 6.
- **Done when:** J4 runs; progress visible + auditable.

### Phase 21 — AI provider layer (categorize only, MVP)
- **Items:** `AIProvider` seam; `null` provider; rules engine (deterministic, always-on); optional local-webgpu suggestion adapter; `ai_log`; consent UI. Cloud off by default.
- **Purpose:** AI suggests; engine decides; never silent.
- **Dependencies:** Phase 15 (categorize), Phase 20.
- **Tests:** rules-engine determinism; provider seam swaps; consent/audit; no unauthorized writes.
- **Done when:** categorization suggestions are proposals with Accept/Dismiss; ai_log recorded.

### Phase 22 — Projection engine (post-MVP, do NOT build now)
- **Deferred** to a later stage. The only prerequisite kept from day one: **assumptions are separate from history** (§ historical-truth vs planning, FINANCIAL_ENGINE update) so nothing here retrofits the data model.

---

## Grouping note

Phases map to sensible delivery slices; do not treat each number as a separate ship. Natural groupings: **0** (scaffold); **1–4** (engine correctness core + acceptance scenario); **5–6** (budget/goals math); **7–9** (storage); **10** (import); **11** (query layer); **12–14** (design foundation + shell); **15–20** (UI journeys, batchable); **21** (AI). **22 is deliberately out of Stage 1.**

## Tests required (aggregate)

- Property tests (money, balance-vs-reference, determinism fuzz).
- Golden ledger tests (fixed CSV → exact budget/net-worth/goal snapshots).
- Rollover policy-table test.
- Feature-journey tests (Playwright): J1–J6.
- Both-adapter engine suite (FakeStore + real adapter).
- Accessibility checks in E2E (contrast, focus, reduced-motion, chart a11y).
- Import golden fixtures.
- Engine **acceptance scenario** (above) as a first-class test.