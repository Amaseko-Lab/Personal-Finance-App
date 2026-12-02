# REVERSIBILITY.md — Cost of Reversing Key Decisions

> Stage 0.5. Classifies the most important architectural decisions by how expensive they are to reverse. **Use this to decide where to spend design effort now (expensive-to-reverse decisions) vs. where experimentation is cheap and should be encouraged.**

## The classification

| Decision | Cost to reverse | Why | Where to invest |
|----------|-----------------|-----|------------------|
| **Financial data model** (ledger, splits, accounts, categories) | **Expensive** | Underpins every derived value, query, migration, and the import/dedupe keys. Re-shaping later means data migrations + recompute passes + re-validated invariants. | Get the core shape right now; lock invariants; prototype schema against the acceptance scenario before UI. |
| **Money representation** (integer minor-units) | **Expensive** | Permeates engine, DB columns, formatting, AI input slices. | Lock now; property-tests; bigint strategy for overflow. |
| **Transfer semantics** (single logical txn, two account legs, net zero) | **Expensive** | Determines net-worth, income/expense, budget math. A wrong transfer model corrupts every derived number. | Stress-test with the transfer acceptance scenario before building UI. |
| **Split-transaction reconciliation** | **Expensive** | Must always equal parent; shapes schema + engine. | Invariant + property tests now. |
| **Database abstraction (repository seam)** | **Important** (moderately expensive) | The seam is cheap to keep, but a storage engine change behind it costs migration + adapter work. | Keep the seam; require two adapters. |
| **Local DB engine choice** (SQLite-WASM/OPFS vs IndexedDB) | **Moderately expensive** | Behind the repository seam, so swappable — but data migration across engines is real work. | The persistence spike de-risks this before the app depends on it. |
| **React/UI styling approach** | **Cheap** | Styling is token-driven CSS; a visual pivot is a token/stylesheet change, not a domain change. | Design directions can iterate freely; tokens, not hard-coded styles. |
| **Graphify** (knowledge-graph tool) | **Cheap/moderate** | It is *not* in the financial pipeline at all (it's a dev/research tool). Replacing it touches nothing in the product runtime. | Keep it out of the chart stack entirely (VISUALIZATION_ARCHITECTURE.md). |
| **Chart rendering engine** | **Cheap/moderate** | Behind the viz adapter + neutral models; swappable (SVG vs canvas vs a lib) without touching domain. | Keep the doman/viz seam; choose rendering per plot type. |
| **AI provider** | **Cheap** | One `AIProvider` interface with many adapters; local/cloud/null. | Keep adapter + BYO-key; AI is never authoritative. |
| **Importer format support** | **Cheap** | Per-format `Importer` adapters behind one seam. | Add formats incrementally. |
| **State management / data-fetching lib (TanStack Query etc.)** | **Cheap** | UI-layer only; engine is the source of truth. | Don't over-couple UI to it. |
| **Projection/scenario engine** | **Moderately expensive** | Post-MVP; new module over existing derived data. | Defer; but keep assumptions separate from history from day one. |
| **Multi-currency model** | **Expensive-ish (deferred)** | Touches money, schema, engine, formatting. | MVP single-currency per budget; keep currency per-row in schema so the column exists (scope-only deferral, already in DATABASE.md). |

## Consequences for where to spend effort now

**High design/validation effort now (expensive-to-reverse):**
- Core data model + money representation + transfer + split semantics.
- Derived-state rules (effects of every mutation) — get the fold/recompute model right.
- The repository seam (two adapters).

**Cheap-to-reverse → experiment freely:**
- Visual design & tokens, component architecture, chart rendering choice, AI providers, importer formats.
- These can iterate later without a re-migration.

> Rule of thumb: **put your careful thought into the model and its invariants; put your velocity into the reversible parts.** Anything that would require a data migration or a recompute to undo is "expensive"; style, libraries, and providers are cheap.