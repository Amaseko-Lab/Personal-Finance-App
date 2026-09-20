# Meridian — Local-First Personal Finance App (working title)

A local-first personal financial operating system, inspired by the product principles of Actual Budget (budget discipline), Monarch Money (dashboard hierarchy & daily usability) and ProjectionLab (long-term projections & scenario exploration). Shipped today: accounts, a transactional ledger with splits and transfers, safe CSV import, categorization with rules, monthly/rollover envelopes, savings goals with signed availability planning, a net-worth/Overview read model with accessible charts, local data ownership (JSON backup export, validated restore, storage-durability status and an integrity check), and local ledger CSV/spreadsheet export. Investments/holdings, reports beyond the Overview, PWA install, projections/scenarios and AI assistance are **planned, not implemented**.

> **Current stage: 12 — Ledger CSV / Spreadsheet Export (complete).** The application is production code: `npm run typecheck`, `npm test` (74 files / 685 tests), `npm run build` and `npm run test:e2e` (40 Chromium journeys) all pass. See [`CURRENT_STATE.md`](CURRENT_STATE.md) for the implemented state and [`docs/STAGE12_REPORT.md`](docs/STAGE12_REPORT.md) for the latest stage report.

## Docs (source of truth)

- [`docs/STAGE05_REPORT.md`](docs/STAGE05_REPORT.md) — Stage 0.5 review: issues, decisions, invariants, risks, plan
- [`docs/STAGE12_REPORT.md`](docs/STAGE12_REPORT.md) — **latest stage report: ledger CSV / spreadsheet export**
- [`PRODUCT.md`](PRODUCT.md) — vision, principles, personas, feature tiers/MVP boundaries
- [`CONTEXT.md`](CONTEXT.md) — context, constraints, provisional decisions
- [`CURRENT_STATE.md`](CURRENT_STATE.md) — **start here**: decisions, open questions, next steps
- [`docs/architecture/ARCHITECTURE.md`](docs/architecture/ARCHITECTURE.md) — system, modules, seams, navigation, journeys, stack
- [`docs/architecture/DATABASE.md`](docs/architecture/DATABASE.md) — entities & schema, local-first storage, persistence spike
- [`docs/architecture/FINANCIAL_ENGINE.md`](docs/architecture/FINANCIAL_ENGINE.md) — the deep module: money model, invariants, interface
- [`docs/architecture/AI_ARCHITECTURE.md`](docs/architecture/AI_ARCHITECTURE.md) — local vs cloud AI, provider seam, privacy
- [`docs/architecture/VISUALIZATION_ARCHITECTURE.md`](docs/architecture/VISUALIZATION_ARCHITECTURE.md) — charting, Graphify assessment, viz boundary, semantics
- [`docs/architecture/STAGE1_PLAN.md`](docs/architecture/STAGE1_PLAN.md) — dependency-aware implementation sequence
- [`docs/architecture/RISK_REGISTER.md`](docs/architecture/RISK_REGISTER.md) — architecture risk register
- [`docs/architecture/REVERSIBILITY.md`](docs/architecture/REVERSIBILITY.md) — cost of reversing decisions
- [`docs/design/REFERENCES.md`](docs/design/REFERENCES.md) — references, rejected aesthetics, design exploration
- [`docs/design/DESIGN_DIRECTIONS.md`](docs/design/DESIGN_DIRECTIONS.md) — three visual directions + recommendation
- [`docs/design/UX_RULES.md`](docs/design/UX_RULES.md) — interface, accessibility & motion rules

## Run it

```bash
npm install
npm run dev            # local development
npm run typecheck      # strict TypeScript
npm test               # unit + component tests (Vitest)
npm run test:e2e       # production build + Playwright (Chromium, real OPFS)
```

All data is stored locally in the browser (SQLite-WASM over OPFS) and stays on your device; nothing is sent anywhere. **Where implementation and a Stage 0 design document disagree, the implementation and the completed-stage reports (`CURRENT_STATE.md`, `docs/STAGE*_REPORT.md`) prevail.**
