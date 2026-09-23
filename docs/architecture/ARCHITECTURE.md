# ARCHITECTURE.md — System, Modules, Navigation, Journeys, Stack

> Stage 0 foundation. Uses the deep-module vocabulary (see `codebase-design` skill): **module / interface / implementation / seam / adapter / depth / leverage / locality**.

## Design posture

We favor **deep modules at clean seams, testable through their interfaces**. Money math and domain logic live behind a small command/query surface; the UI is a thin, rich shell over it. The **financial engine is the deepest module** and is shared unchanged across web, PWA, and any future desktop shell.

```
┌──────────────────────────── Layers ────────────────────────────┐
│  UI layer (React)  — thin, dense, presentational               │
│        ▲ commands & queries (small interface, no business logic)│
│  ┌─────────────────────────────────────────────────────────┐   │
│  │  FINANCIAL ENGINE (core) — pure, framework-agnostic     │   │
│  │  · ledger / budget / goals / projections / reports      │   │
│  └─────────────────────────────────────────────────────────┘   │
│        ▲ repository interfaces (adapter seams)                  │
│  ┌──────────────┬───────────────┬───────────────┐            │
│  │ SQLite store │ CSV importers │ AI provider   │  (adapters)│
│  └──────────────┴───────────────┴───────────────┘            │
└───────────────────────────────────────────────────────────────┘
```

### Seam discipline (from codebase-design)

- **One adapter = hypothetical seam; two adapters = real.** Where the MVP solves a problem one way, prefer an in-memory fake (small implementation, large adapter) for tests rather than premature interfaces — unless a real second implementation is imminent.
- The three **real seams** in the foundation are:
  1. **Storage seam** — `Store`/`Repository` interface between the engine and the persistence. One real adapter (SQLite/OPFS) + one in-memory fake for tests → **real seam**.
     *Concrete (Stage 2): the production boundary lives in `src/store` — `createBrowserStore()` (OPFS worker) and `createMemoryStore()` (in-memory SQLite) share one `SqliteConnection` seam. Repositories are domain-oriented (accounts / transactions incl. splits+transfers / budget assignments) with deterministic write semantics, atomic transfer & split writes, validated replace-restore backup, and explicit lifecycle + durability status.*
  2. **AI-provider seam** — `AIProvider` interface (local vs cloud providers, plus `:null` no-op). Real because local and cloud vary now.
  3. **Import seam** — `Importer` interface per file format, a default CSV adapter, plus fakes (deterministic CSV) for tests. Real because formats multiply.
- **Hypothetical seams we will NOT build yet:** sync transport, bank aggregation, desktop shell packaging.

---

## Data flow

- **Write path (command):** UI → `engine.commands.*` → engine computes & validates → writes via repository. Optimistic update: engine returns a deterministic next-state snapshot the UI can render immediately; persistence is async and reconciled.
- **Read path (query):** UI subscribes to engine-derived projection snapshots (derived, memoized, cacheable). The engine owns derived state (balances, budget envelopes, projections, net-worth series); the UI never derives money math itself.
- **Derived-state philosophy:** balances, budget health, savings, projections are **derived values**, recomputed deterministically from the transaction set, never hand-stored and allowed to drift. Caching is an optimization with an invalidation by the engine.

---

## Application navigation (information architecture)

Primary nav (left sidebar, desktop; bottom nav/tab bar mobile, ≤5 with icons+labels per guidelines).

| Section | Purpose | MVP Tier |
|---|---|---|
| **Overview** | Current net worth, balances by account, month's income/expense, budget pulse, cash flow, recent transactions | Core |
| **Accounts** | List, per-account detail + transaction history, balances | Core |
| **Transactions** | Full searchable/filterable ledger, (add/edit/mark) | Core |
| **Budget** | Monthly envelopes by category, rollover, allocation, spend/buffers | Core |
| **Goals** | Savings goals, progress, contributions | Core |
| **Investments** | Holdings, current value, growth — *Stage 15 shipped `/investments` as a non-primary route: manual holdings, dated manual prices and current value (not in net worth); growth remains post-MVP* | MVP-adjacent |
| **Plan / Projections** (post-MVP) | Long horizon, scenarios, timelines | Non-MVP |
| **Reports** | Category mix, spending over time | MVP-adjacent |
| **AI** | Assistant surface; model/provider settings; consent controls | AI core; assistant non-MVP |
| **Settings** | Accounts defaults, categories, budget defaults, import/export, security, AI provider configuration | Core |

Secondary, lower-level nav: Category editor, Account settings, Import/Export, Help.

**Navigation principles** (grounded in web-design-guidelines):
- Large screens ≥1024px use a persistent sidebar; small screens use a bottom tab bar (max 5 primary items, icons+labels). No mixing at the same hierarchy level.
- Every screen reachable via a stable URL/deep link; back behavior preserves scroll/filter state.
- One primary CTA per screen; it is asymmetric and visually dominant. Secondary actions subordinate.
- Consistent placement of nav across every screen; badges on Budget/Transactions only (categorization queue etc.).

---

## Core user journeys

**J1 — First run → first budget (Core MVP, happy path).**
1. Welcome → add first account (checking, opening balance).
2. Import pre-exported CSV from bank → mapping wizard → validate → dedup → commit.
3. Auto-categorize (rules/local AI suggestion) → bulk-accept with one action.
4. Set a monthly budget for the largest recurring categories (or "set for me" default).
5. See the Overview reflect net worth + this month's budget pulse.
Metric: under 5 minutes; every step undoable.

**J2 — Daily transaction capture.**
Create a transaction (or it arrives via import) → categorize → balance visibly updates on Overview/Budget instantly (optimistic). Payee within, amount lives; a repeat → proposed mask "Payee + Category" recollection.

**J3 — Monthly budget pulse.**
Budget screen shows current month: allocated / spent / remaining per envelope, rollover from last month, overspend surfacing. Click any number → drill to the transactions that compose it.

**J4 — Goal contribution.**
Define a goal (target, date) → see suggested monthly contribution → accept: it becomes a line in the budget / a tracked transfer to the goal pool.

**J5 — Net-worth the "why".**
Overview net worth click → Net Worth time series → any point down → that month's balance deltas by account → the transactions. (Post-MVP, same inner model extends to projection/plan.)

**J6 — Counterday: trust drill.** "Why am I over on groceries?" → click → categorized & transaction-led, ≤10 seconds.

---

## Component architecture

Layer: **feature modules → domain engine → store adapters**, wrapped in a small vertical-slice layout (a "Overview" slice owns its dashboard widgets + their engine queries, not a shared mega-dashboard component), following composition patterns (Vercel) — colocate UI + data near each feature; keep shared primitives in `components/ui/…` only — not a grab-bag of all logic.

Proposed directories (`src/` is empty today; this is a design of the shape to confirm in Stage 1):

```
src/
  app/                 # routing shells (desktop + mobile nav) — SPA
  engine/              # FINANCIAL ENGINE: pure TS, zero React
    money/             # Money, MoneyAmount, currency formatting
    ledger/            # transactions, splits, transfers, balances
    budget/            # envelopes, rollover policies
    goals/             # goals, contribution suggestion
    forecast/          # (post-MVP) projections/scenarios
    reports/           # aggregates: sankey-ish, category, cash flow
    store/             # repository ADAPTERS + in-memory fake
    import/            # CSV mapping, validation, dedup, undo
    ai/                # AIProvider interface + local/cloud/null
  app/features/        # Overview, Accounts, Budget, Goals, … vertical slices
  components/ui/       # bespoke primitives (Table, Card, Input, Number…)
  components/charts/   # viz primitives over the adapter (see VISUALIZATION_ARCHITECTURE.md)
  viz/                 # viz-neutral models + selectors + adapter (domain-uncoupled; see VISUALIZATION_ARCHITECTURE.md)
  design-system/       # tokens, MASTER.md (ui-ux-pro-max persist target)
  styles/              # theme (Tailwind/CSS vars, NOT stock dashboard)
```

Testability (see `tdd` skill, Stage 1 test gates):
- Engine: pure functions, unit-tested with Vitest; money math property-tested.
- Stores: tested against both the real adapter and the fake.
- Import: golden CSV fixtures → mapped/validated snapshots.
- UI: Testing Library per journey; Playwright E2E on the 6 core journeys.

---

## Technology stack — provisional

| Concern | Choice (provisional) | Why | Risk to confirm |
|---|---|---|---|
| Language | TypeScript (strict) | shared engine for web/mobile | — |
| Framework | **Vite + React SPA** (VM) (Next fallback) | local-first, deterministic rendering, no server needed; Next.js optional mainly for PWA/SEO/SSR | confirm RSC vs SPA |
| Styling | Tailwind CSS **+ a custom design-token system** (CSS vars) | force our visual language; not stock shadcn visuals | keep tokens singular |
| Primitives | Radix UI primitives + **custom components**, or optionally restyled shadcn | accessibility + no generic look | decide: own components vs theming shadcn |
| State | Engine as source of truth; TanStack Query + zustand for cache/UI state | optimistic, cached | — |
| Persistence | SQLite WASM (OPFS) via repository seam; IndexedDB fallback | real DB for real queries | storage seam |
| Charts | **Bespoke viz adapter + primitives** (SVG; canvas for high-point-count) over viz-neutral models — **see `VISUALIZATION_ARCHITECTURE.md`**. Not a stock chart lib; **Graphify is a dev/research tool, not a chart layer** | precise, dense, bespoke, domain-uncoupled | — |
| Tests | Vitest + Testing Library; Playwright E2E; Property-based for money | deterministic | — |
| AI inference (local) | Transformers.js / ONNX WebGPU for categorization; optional local model server (Ollama-compatible) for dialogue | structured output, local | hardware floor |
| AI cloud (optional) | Bring-your-own-key provider adapter (Anthropic/OpenAI-compatible) | never-silent, gated | costs |
| Deploy | Vercel (static/PWA + optional relay) | present | — |

*Finalize the stack in Stage 1 before scaffolding.*