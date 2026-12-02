# STAGE05_REPORT.md — Stage 0.5 Review Deliverables

> Stage 0.5 of Meridian: architecture, financial-correctness, design-system, visualization, and implementation-readiness review of the Stage 0 foundation. No production UI was built. No commit was made, and none is implied — **Stage 1 begins only on your approval.**

## 1. Issues discovered

**Contradictions & corrections**
1. **Graphify misinterpretation (the biggest correction).** Stage 0 called the chart approach "custom SVG engine (visx primitives)" and the project has since added **Graphify**. On inspection, Graphify is a **codebase knowledge-graph / GraphRAG tool** (it built `graphify-out/`, exposes `query|path|explain|export`) — it has **no chart-rendering capability**. Any plan to render financial charts with it would be a category error. Resolved: Graphify stays a **developer/research tool**; financial visualization is a bespoke adapter over neutral models. See `VISUALIZATION_ARCHITECTURE.md`.
2. **`README.md` / doc map** did not yet list the three new architecture docs (now linked).
3. **Minor doc duplication:** `DATA_VISUALIZATION.md` duplicated chart intent that now lives authoritatively in `VISUALIZATION_ARCHITECTURE.md` — rewritten as an index.

**Missing domain concepts / gaps found**
4. **Transfer semantics not locked as an invariant** in the engine doc — now invariant #6 (transfers never create income/expense, never change net worth).
5. **Split reconciliation** was implied but not an explicit engine invariant — now invariant #7 (splits sum exactly to parent; no silent leftover absorption).
6. **Historical-truth vs planning vs projections boundary** was implicit, not defined — now invariant #10 + documented (see §6 of the brief).
7. **Import provenance & AI provenance, deterministic dedupe** were principles but not invariants — now invariants #11/#12.
8. **Balances-derived-everything recompute on edit/delete** — now invariant #8.
9. **Backup/restore/export/import + corruption recovery + compaction** were not explicit in DATABASE.md — added. Storage is explicitly *not* a backup; backup/export is the user's real safety net against eviction.
10. **A persistence spike** is now mandated (12-item checklist) before depending on SQLite-WASM/OPFS.

**Unnecessary complexity / premature abstraction**
11. **No new hypothetical seams introduced.** The three real seams (storage, AI, import) stand; sync/aggregation/desktop remain deferred. The viz seam is a genuine fourth because a second rendering approach (canvas) is already anticipated and domain-coupling must be blocked. This is treated as a *boundary*, not a premature abstraction — it uses neutral models that are only as rich as the first real charts need.

**Boundary / coupling risks confirmed & mitigated**
12. React components must not do finance math → the engine owns it (unchanged, now load-bearing via invariant #8/#9).
13. Database code must not determine financial semantics → engine-derived balances unchanged.
14. Graphify not part of the domain → documented hard rule.
15. AI never necessary for correctness → rules floor + `null` provider (unchanged, reaffirmed).

**Financial-correctness stress (conceptual walkthrough)**
Walked the requested ~22 scenarios: income/expense, transfer, split, refund, reimbursement, credit-card purchase & payment, cash withdrawal, edit/delete, duplicate import, pending/cleared, starting balance, reconciliation adjustment, rollover, overspend, goal contribution, investment valuation/contribution/withdrawal/gain-loss/fees/interest. Key stack: **internal transfers/CC-payments/cash-withdrawals/goal-funding** are the classical leak — all handled by the transfer-legs-net-zero + `category.type='transfer'` model (invariants #6/#3). Refunds and reimbursements are ordinary transactions with correct sign; net-worth effect is accounted by the account-type treatment. Investment gain/loss/fees/interest are post-MVP but designed as ordinary signed transactions so derivation holds. Balances remain **derived** (invariant #3) — no independent conflicting balance values. Reconciliation adjustments are anchored transactions. Duplicate import is deterministic + reviewable (#12); pending/cleared are status flags that don't change authoritative math.

## 2. Documents changed (all under Stage 0.5)

| Document | Change | Why |
|----------|--------|-----|
| `docs/archive/stages/RISK_REGISTER.md` | **new** | The requested risk register (see §5). |
| `docs/archive/stages/REVERSIBILITY.md` | **new** | Where to spend design effort vs. where to allow cheap experimentation (§25). |
| `docs/architecture/VISUALIZATION_ARCHITECTURE.md` | **new** | Graphify assessment, the viz boundary + neutral models, chart semantics, primitive library, performance (§13/14/15/16/17). |
| `docs/archive/stages/DESIGN_DIRECTIONS.md` | **new** | Three visual directions + recommendation (§12). |
| `docs/archive/stages/STAGE1_PLAN.md` | **new** | Dependency-aware implementation sequence + engine acceptance scenario (§22/23). |
| `docs/architecture/FINANCIAL_ENGINE.md` | updated | Invariants strengthened to 13 (+#6–13); historical-truth boundary; engine acceptance scenario. |
| `docs/architecture/DATABASE.md` | updated | Persistence spike, backup/restore/export/import, corruption recovery, compaction. |
| `docs/architecture/ARCHITECTURE.md` | updated | Stack table chart row corrected; `src/viz/` added; graphify note. |
| `docs/design/DESIGN_SYSTEM.md` | updated | Placeholder → token foundation (spacing, type, semantic color, surface, radius, shadows, focus/hover/pressed/disabled/selected, density/table/form, chart text, breakpoints, reduced motion, financial-number presentation). |
| `docs/architecture/VISUALIZATION_ARCHITECTURE.md` | updated | Rewritten as index pointing to VISUALIZATION_ARCHITECTURE.md. |
| `CURRENT_STATE.md` | updated | Stage 0.5 decisions / open questions / next step. |

*(COMPONENT_LIBRARY.md and MOTION.md were reviewed and left consistent with Decision A / existing rules — no contradiction requiring change this stage.)*

## 3. Skills used (materially influencing decisions)

- **graphify** — the decisive input for §13/14: confirmed (by exercising `graphify query` and reading `GRAPH_REPORT.md`) what Graphify actually is, and that it is not a chart library.
- **codebase-design** — deep-module / seam / adapter / "two adapters = real seam" vocabulary; used to place the viz boundary (neutral models) and the three+one real seams; the "one adapter is a hypothetical seam" discipline avoided premature seams.
- **frontend-design** — the three distinct visual directions methodology (distinctiveness, signature element, restraint; avoid the three AI-cluster default looks).
- **ui-ux-pro-max** — accessibility/touch/perf/typography/chart guidelines used for DESIGN_SYSTEM foundation and chart-a11y (§18); its contrast and tabular-numeral emphasis.
- **web-design-guidelines (Vercel)** — nav (bottom bar ≤5), focus, table/form rules woven into DESIGN_SYSTEM/UX_RULES.
- **design-md** — token-file structure/contrast-lint approach informing DESIGN_SYSTEM "acceptance" (named tokens, AA pairs, light/dark siblings).
- **tdd / test-driven-development** — engine-first, property/golden/policy-table test shape in STAGE1_PLAN.

Skills were applied as *guidance* and consciously overridden where they conflicted with this product's requirements (e.g. charts must be bespoke and accessibly paired with tables even where a generic lib would be easier; density over dashboard-whitespace).

## 4. Decisions resolved

| Decision | Recommendation |
|----------|----------------|
| **Vite vs Next.js** | **Vite + React SPA.** Local-first app, not a content/SSR site; deterministic rendering, no server needed. Next.js only if PWA/SEO/SSR wins concretely (defer that call). |
| **UI primitive strategy** | **Own Radix-based primitives** consumed by named tokens (not themed shadcn). Small composable primitives; no large UI framework; no stock dashboard visuals. |
| **Local database strategy** | **SQLite-WASM + OPFS behind the repository seam**, confirmed the strongest fit (relational joins for finance, easy extension to sync). Mandate the 12-item persistence spike before depending on it; IndexedDB remains the documented fallback. |
| **Graphify's role** | **Developer/research tool only** — NOT a chart layer. It has no chart primitives. Keep it out of the product bundle and out of the financial pipeline. |
| **Visualization architecture** | Engine/query → **viz selectors → viz-neutral models → chart adapter → chart primitives**. Bespoke SVG (canvas for high-point-count); no big chart lib; charts always paired with an accessible table/summary. |

## 5. Financial invariants (authoritative — implementation must preserve)

1. **Integer/monetary determinism:** money is integer minor units; no floats for money anywhere. *(invariants #1/#13)*
2. **Ledger consistency:** every txn has ≥1 split; `sum(splits) == parent`. *(#1/#7)*
3. **No money created/destroyed:** transfers are two legs net-zero; write violations rejected. *(#2/#6)*
4. **Balances derived, never stored.** *(#3)*
5. **Determinism:** identical inputs ⇒ identical derived output; budget/rollover deterministic. *(#4/#9)*
6. **No unreviewed AI money mutation**; edits/deletes deterministically recompute. *(#5/#8)*
7. **History never modified by projections; assumptions independent; projections derived.** *(#10)*
8. **Provenance retained** for imports and AI categorization; dedupe deterministic + reviewable. *(#11/#12)*

Full list: FINANCIAL_ENGINE.md invariants #1–13.

## 6. Highest-priority architecture risks

Ranked (detail + mitigations in RISK_REGISTER.md): **R1/R2/R3** money math + transfer + split correctness (High); **R7/R8/R9** storage loss, eviction, migration (High); **R12** Graphify misinterpretation (corrected, High likelihood of misuse otherwise); **R22** scope creep (High); **R11** large-history performance (Med); **R15/R16** AI privacy & hallucination (Med/High) — all mitigated by the seams and invariants.

## 7. Design directions (three) and the recommendation

Defined in DESIGN_DIRECTIONS.md:
- **A — The Instrument:** precision ledger, very high density, near-monochrome + one accent, hairline surfaces, cause-effect motion; signature = **live telemetry rail**.
- **B — The Statement:** warm editorial statement; medium density; grouped whitespace reading order; signature = **month statement moment** (this month vs last).
- **C — The Horizon:** charts-forward; uncertainty bands + scenario timelines as hero; signature = **forecast horizon line**.

**Recommended: A (The Instrument)** as the identity — it best fits trust + density + desktop-first for finance, passes the rejected-aesthetics bar hardest, and gives a calm home to AI. B's warmth informs the light-mode tone; C's projection treatment becomes the future "Plan" surface. **This is a recommendation awaiting your approval** before tokens are locked in Stage 1.

## 8. Graphify assessment (summary)

- **Use it:** developer navigation & architecture auditing of this codebase (already valuable via `graphify-out/`).
- **Do not use it:** as the end-user financial chart layer — it cannot render charts.
- **Keep it isolated:** it lives entirely outside the runtime and domain; the viz boundary (viz-neutral models + adapter) guarantees the rendering approach stays replaceable without touching financial logic.

## 9. Stage 1 implementation plan (summary)

Full detail in STAGE1_PLAN.md. Sequence: **0** scaffold → **1** Money → **2** ledger+balances → **3** transfer+split (acceptance scenario) → **4** edit/delete → **5** budget+rollover → **6** goals → **7** store seam+FakeStore → **8** persistence spike → **9** real adapter → **10** CSV import → **11** query layer → **12** design tokens → **13** primitives → **14** shell → **15** txn/import UI → **16** budget UI → **17** viz-neutral models → **18** chart primitives → **19** overview/net-worth → **20** goals UI → **21** AI provider. **22 (projection engine) is post-MVP — not in Stage 1.**

**Tests aggregate:** property tests; golden ledger; rollover policy-table; engine acceptance scenario; feature-journey Playwright (J1–J6); both-adapter engine suite; a11y in E2E; import fixtures.

## 10. Exact first implementation task

> **Accept the design direction + build target, then scaffold the Vite+React+TS SPA, then implement the `Money` primitive and its tests (integer minor units: add/sub/neg/abs/isZero/multiply/compare + split quotient/leftover + tabular/signed/compact/percent formatting), all before any other domain code.**

Rationale: Money is the cheapest-to-build, most-foundational, and *expensive-to-reverse* primitive; every other engine component (ledger, balances, budget, goals, import, AI input slices, formatting) depends on it. Scaffolding first (with Vitest + CI) gives the test harness that all subsequent pure-engine work runs in. This matches the recommended dependency order and de-risks the most load-bearing invariant (integer-exact money) first.

---

*Stage 0.5 complete. Waiting for your approval before beginning Stage 1.*