# RISK_REGISTER.md — Architecture Risk Register

> Stage 0.5. A concise register of the highest-priority architectural risks for Meridian. Each risk is ranked by **likelihood** and **impact** as Low / Medium / High (no fake numerical precision). Mitigations are concrete and owned by a stage.

Categories:
- **L** likelihood, **I** impact, **M** mitigation.

---

## Core financial risks

| # | Risk | L | I | Mitigation |
|---|------|---|---|-------------|
| R1 | Financial calculation incorrectness (money math, balances, budgets) | Med | High | Integer–minor-unit `Money` (no floats); property- and golden-ledger tests (FINANCIAL_ENGINE.md); balances derived, never stored. |
| R2 | Transfer semantics leak into income/spending or alter net worth | Med | High | A transfer is one logical transaction with two account legs whose net is zero; categorized as `transfer` (part of `category.type` enum), so it is excluded from ordinary income/expense and from net-worth movement. Locked by the engine acceptance scenario (§23). |
| R3 | Split-transaction reconciliation breaks (splits ≠ parent) | Med | High | Invariant: `sum(splits.amountCents) == parent.amountCents`, enforced on every write; split math returns explicit leftover. Property-tested. |
| R4 | Investment modeling complexity/fidelity creep | Med | Med | Post-MVP. Holdings engine deferred; MVP tracks only manual-price valuations as a derived series. No Monte Carlo in MVP. |
| R5 | Projection correctness (compounding, scenarios) | Med | High | Post-MVP. Projection engine is pure + deterministic; assumptions are separately editable; output is derived, never written to history. Spike a single compound scenario before building. |
| R6 | Duplicate import detection false positives/negatives | Med | Med | Deterministic dedupe key (accountId + external id/hash) + reviewable preview; dedup is a reviewable step, not silent. |

## Persistence risks (local-first)

| # | Risk | L | I | Mitigation |
|---|------|----|----|------|
| R7 | Database persistence failure / data loss in browser storage | Low | High | **Spike (Stage 1G): ADOPT WITH CONSTRAINTS; production Store (Stage 2) done.** OPFS durability proven across a real browser reload (Playwright, `opfs-sahpool`); `bigint`↔64-bit money exact; migrations/export/restore tested; app depends only on the production `src/store` boundary (atomic transfers/splits, deterministic write semantics, backup-replace). Remaining: accept browser baseline (Chromium≥108, Firefox≥111, Safari≥16.4), refuse non-durable storage when OPFS is unavailable (`createBrowserStore` throws; only explicit `createMemoryStore` opts into non-durable), and keep backup as the safety net. |
| R8 | Browser storage eviction or opaque-origin data loss | Med | High | Storage is not a backup. Request `navigator.storage.persist()` (best-effort; exposed as `store.requestPersistentStorage()`); read `persisted()`/`estimate()` to warn; read `store.status()` durability (durable/best_effort/unavailable/unknown); build primary backup/export UX (MVP-adjacent). Detect private/incognito reduced-durability and warn — never silently use non-durable storage. |
| R9 | Schema migration failure (incl. migrations altering stored money) | Med | High | Versioned via `PRAGMA user_version`; each migration transactional + rollback-safe (proven). **Pre-release policy:** migrations V1→V2 stay as-is and frozen; no further edits to released migrations after first public release (immutable). "Don't alter stored money without a recompute pass"; destructive migrations require an explicit backup first. Refuse a DB newer than the build. |
| R10 | Database corruption | Low | High | `PRAGMA integrity_check` (available via store `integrity()`; run at startup/manual, not every hot path); on open/check failure surface a backup-restore path and export the readable subset; reset only as last resort. |
| R11 | Performance at large transaction histories (100k+ rows) | Med | Med | Indexing; derived folding cached & invalidated; segmentation/fast-balance; keep query boundaries so workers/virtualization can be added (performance §). 10k-txn sanity: ~450 ms bulk insert / ~125 ms load / ~10 ms ledger rebuild (Node-WASM). The production Store reuses the same indexes/paths. |

## Post-spike new risks

| # | Risk | L | I | Mitigation |
|---|------|----|----|------|
| R23 | `opfs-sahpool` is single-tab (no multi-tab DB concurrency) | Med | Med | Accept for local-first MVP; multi-tab upgrade = the `opfs` VFS + COOP/COEP (+ cross-origin-isolation coupling) or app-level WebLocks coordination. |
| R24 | Vite/static-host worker+MIME traps (`.ts` worker chunk wrong MIME; `sqlite3.wasm` not auto-emitted) | Med | High | **Resolved in the spike**: author the worker as `.js` + `?worker` import; import `sqlite3.wasm` via `?url` + `locateFile`. Preserve this Vite discipline in production or reload durability breaks in the built app. |
| R25 | OPFS requires a Web Worker + secure context; Safari < 17 can't use the `opfs` VFS | Med | Med | Enforce browser baseline (worker + HTTPS); use `opfs-sahpool` (Safari 16.4+); document. |

## Visualization

| # | Risk | L | I | Mitigation |
|---|------|----|----|------|
| R12 | Graphify interpreted as a chart library (misuse) | High | Med | **Correction at Stage 0.5:** Graphify is a codebase knowledge-graph / GraphRAG tool, NOT a chart renderer. It must not be wrapped into the financial chart pipeline. See VISUALIZATION_ARCHITECTURE.md. |
| R13 | Visualization performance jank (net-worth/projection series) | Med | Med | Memoized selectors; deterministic downsample; series count bounded; canvas for high-point-count charts; documented budget (VISUALIZATION_ARCHITECTURE.md). |
| R14 | Visualization coupling back into domain logic | Med | High | Viz-neutral models + adapter boundary: engine output → viz selector → neutral model (TimeSeries etc.) → chart. Engine never imports viz libs; domain models never carry chart-specific shape (VISUALIZATION_ARCHITECTURE.md). |

## AI & vendor

| # | Risk | L | I | Mitigation |
|---|------|----|----|------|
| R15 | AI privacy/spill (cloud inference without consent) | Low | High | `AIProvider` seam; local-first default; never-silently-sent consent; minimal data slice; `ai_log` audit (AI_ARCHITECTURE.md). |
| R16 | AI hallucination (fabricated numbers / wrong categorization) | Med | High | AI is a **proposal** layer, never authoritative; rules-categorization floor; AI never writes to ledger without user/rule accept. |
| R17 | Provider/vendor dependency | Med | Med | Vendor-agnostic `AIProvider` seam + BYO-key; cheap to swap. |
| R18 | Local AI hardware floor (WebGPU missing) | Med | Med | Always-on deterministic rules path; honest "model unavailable" state; local inference is strictly optional refinement. |

## Platform & other

| # | Risk | L | I | Mitigation |
|---|------|----|----|------|
| R19 | Mobile usability / touch + responsive fidelity | Med | Med | Responsive tokens (≥64px tap targets, bottom nav ≤5); Playwright at mobile widths; safe-area. |
| R20 | Accessibility regressions (charts as only representation, contrast, focus) | Med | Med | WCAG 2.2 AA floor; charts always paired with an accessible data table/summary; keyboard-first journeys; automated a11y checks in E2E. |
| R21 | Future cloud sync / multi-device complexity | Med | Med | Sync is post-MVP; the repository seam and deterministic derived-state model are the foundation for it; no premature sync transport. |
| R22 | Scope creep turning Core MVP into a full Monarch+ProjectionLab clone | High | Med | Explicit Core/MVP-adjacent/Post-MVP boundaries (PRODUCT.md); revisit at each stage; challenge unbudgeted features. |

---

*Maintain this register as the Stage passes.* Each Stage: re-scope likelihood/impact, remove retired risks, add new ones. Highest-priority now: **R1/R2/R3 (money math + transfers + splits)**, **R7/R8/R9 (storage + eviction + migration)**, **R12 (Graphify misinterpretation)**, **R22 (scope creep)**.