# Graph Report - Personal Finance App  (2026-08-27)

## Corpus Check
- Corpus is ~9,112 words - fits in a single context window. You may not need a graph.

## Summary
- 53 nodes · 77 edges · 13 communities (6 shown, 7 thin omitted)
- Extraction: 82% EXTRACTED · 18% INFERRED · 0% AMBIGUOUS · INFERRED: 14 edges (avg confidence: 0.79)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Product Foundation & Data Store
- AI Suggestion Guardrails
- Reference & Design System Docs
- Financial Engine Architecture
- Calm Premium Visual Language
- Component Primitives
- Custom SVG Viz Engine
- Signature Element Candidates
- Cause + Fix Error Messaging
- Direct Manipulation Interaction
- Keyboard-First Access
- Tabular Numerals Rule

## God Nodes (most connected - your core abstractions)
1. `Financial Engine (Deep Module)` - 11 edges
2. `Derived Balances (No Drift)` - 4 edges
3. `AI Suggestion Layer` - 4 edges
4. `Calm Dense Visual Language` - 3 edges
5. `Integer Money Model` - 3 edges
6. `Ledger-Style Transactions` - 3 edges
7. `AIProvider Seam` - 3 edges
8. `Rejected Aesthetics Filters` - 3 edges
9. `Actual Budget` - 3 edges
10. `Monarch Money` - 3 edges

## Surprising Connections (you probably didn't know these)
- `Auditability and Explainability` --semantically_similar_to--> `Derived Balances (No Drift)`  [INFERRED] [semantically similar]
  PRODUCT.md → docs/architecture/FINANCIAL_ENGINE.md
- `Local-First Data Ownership` --semantically_similar_to--> `Local-First AI Default`  [INFERRED] [semantically similar]
  PRODUCT.md → docs/architecture/AI_ARCHITECTURE.md
- `Local-First Data Ownership` --semantically_similar_to--> `Never-Silently-Sent Consent`  [INFERRED] [semantically similar]
  PRODUCT.md → docs/architecture/AI_ARCHITECTURE.md
- `Calm Dense Visual Language` --semantically_similar_to--> `Cause-Effect Motion`  [INFERRED] [semantically similar]
  PRODUCT.md → docs/design/MOTION.md
- `Calm Dense Visual Language` --semantically_similar_to--> `Premium Financial Instrument North Star`  [INFERRED] [semantically similar]
  PRODUCT.md → docs/design/REFERENCES.md

## Hyperedges (group relationships)
- **The Three Real Seams** — docs_architecture_architecture_seam, docs_architecture_database_store, docs_architecture_ai_architecture_ai_provider [EXTRACTED 1.00]
- **Local-First and Privacy** — product_local_first, docs_architecture_ai_architecture_local_first, docs_architecture_ai_architecture_never_silently_sent, docs_architecture_database_sqlite_store [INFERRED 0.85]
- **Derived-State Determinism** — docs_architecture_financial_engine_derived_balances, docs_architecture_architecture_derived_state, docs_architecture_database_ledger, docs_architecture_financial_engine_invariants [INFERRED 0.85]

## Communities (13 total, 7 thin omitted)

### Community 0 - "Product Foundation & Data Store"
Cohesion: 0.25
Nodes (6): Integer Money in Schema, SQLite-WASM Store, Store Repository Seam, Integer Money Model, WCAG 2.2 AA + WebUI Floor, Meridian

### Community 1 - "AI Suggestion Guardrails"
Cohesion: 0.22
Nodes (10): AI Audit Trail, AIProvider Seam, Local-First AI Default, Never-Silently-Sent Consent, AI Suggestion Layer, AI Suggestion Gate (Invariant 5), Engine Invariants, AI as a Helper, Not the Source of Truth (+2 more)

### Community 2 - "Reference & Design System Docs"
Cohesion: 0.36
Nodes (3): Actual Budget, Monarch Money, ProjectionLab

### Community 3 - "Financial Engine Architecture"
Cohesion: 0.32
Nodes (7): Deep Module at Clean Seams, Derived-State Philosophy, Real Seams and Adapters, Ledger-Style Transactions, Derived Balances (No Drift), Financial Engine (Deep Module), Budget Rollover Semantics

### Community 4 - "Calm Premium Visual Language"
Cohesion: 0.50
Nodes (5): Design Token System, Cause-Effect Motion, Premium Financial Instrument North Star, Rejected Aesthetics Filters, Calm Dense Visual Language

## Knowledge Gaps
- **6 isolated node(s):** `Budget Rollover Semantics`, `SQLite-WASM Store`, `Signature Element Candidates`, `WCAG 2.2 AA + WebUI Floor`, `Custom SVG Viz Engine` (+1 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **7 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Financial Engine (Deep Module)` connect `Financial Engine Architecture` to `Product Foundation & Data Store`, `AI Suggestion Guardrails`, `Reference & Design System Docs`?**
  _High betweenness centrality (0.220) - this node is a cross-community bridge._
- **Why does `Rejected Aesthetics Filters` connect `Calm Premium Visual Language` to `Reference & Design System Docs`?**
  _High betweenness centrality (0.121) - this node is a cross-community bridge._
- **Why does `Derived Balances (No Drift)` connect `Financial Engine Architecture` to `AI Suggestion Guardrails`?**
  _High betweenness centrality (0.053) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `Derived Balances (No Drift)` (e.g. with `Derived-State Philosophy` and `Ledger-Style Transactions`) actually correct?**
  _`Derived Balances (No Drift)` has 3 INFERRED edges - model-reasoned connections that need verification._
- **Are the 2 inferred relationships involving `AI Suggestion Layer` (e.g. with `AI Suggestion Gate (Invariant 5)` and `AI as a Helper, Not the Source of Truth`) actually correct?**
  _`AI Suggestion Layer` has 2 INFERRED edges - model-reasoned connections that need verification._
- **Are the 3 inferred relationships involving `Calm Dense Visual Language` (e.g. with `Cause-Effect Motion` and `Premium Financial Instrument North Star`) actually correct?**
  _`Calm Dense Visual Language` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `Budget Rollover Semantics`, `SQLite-WASM Store`, `Signature Element Candidates` to the rest of the system?**
  _6 weakly-connected nodes found - possible documentation gaps or missing edges._