# Meridian — Local-First Personal Finance App (working title)

A local-first personal financial operating system, inspired by the product principles of Actual Budget (budget discipline), Monarch Money (dashboard hierarchy & daily usability) and ProjectionLab (long-term projections & scenario exploration). Shipped today: accounts, a transactional ledger with splits and transfers, safe CSV import, categorization with rules, monthly/rollover envelopes, savings goals with signed availability planning, a net-worth/Overview read model with accessible charts, local data ownership (JSON backup export, validated restore, storage-durability status and an integrity check), local ledger CSV/spreadsheet export, an installable offline-capable PWA, spending reports (category mix and spending over time, drilling to source transactions), and manual investment holdings with dated manual prices and exact current value (kept separate from net worth). Projections/scenarios, market data and AI assistance are **planned, not implemented**.

> **Current stage: 16 — Accessibility and Browser Hardening (complete on Chromium; Firefox/WebKit projects opt-in, not yet run).** The application is production code: `npm run typecheck`, `npm run build` and `npm run test:e2e` (82 Chromium journeys, including axe WCAG A/AA scans of every screen) pass; `npm test` has 90 files / 878 tests (see the load-sensitivity note in [`CURRENT_STATE.md`](CURRENT_STATE.md)). See [`docs/STAGE16_REPORT.md`](docs/STAGE16_REPORT.md) for the latest stage report.

## Docs (source of truth)

- [`docs/STAGE05_REPORT.md`](docs/STAGE05_REPORT.md) — Stage 0.5 review: issues, decisions, invariants, risks, plan
- [`docs/STAGE16_REPORT.md`](docs/STAGE16_REPORT.md) — **latest stage report: accessibility and browser hardening**
- [`docs/STAGE15_REPORT.md`](docs/STAGE15_REPORT.md) — investment holdings and manual valuation
- [`docs/STAGE14_REPORT.md`](docs/STAGE14_REPORT.md) — reports beyond the Overview
- [`docs/STAGE13_REPORT.md`](docs/STAGE13_REPORT.md) — PWA install / offline productization
- [`docs/STAGE12_REPORT.md`](docs/STAGE12_REPORT.md) — ledger CSV / spreadsheet export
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
npm run test:e2e       # production build + Playwright (Chromium, real OPFS, axe WCAG scans)
MERIDIAN_E2E_ENGINES=firefox,webkit npm run test:e2e   # opt-in extra engines (npx playwright install firefox webkit first)
```

All data is stored locally in the browser (SQLite-WASM over OPFS) and stays on your device; nothing is sent anywhere. **Where implementation and a Stage 0 design document disagree, the implementation and the completed-stage reports (`CURRENT_STATE.md`, `docs/STAGE*_REPORT.md`) prevail.**

## Install and offline use

The production build (`npm run build`, served from `dist/`) is an installable PWA. After **one online visit** in a browser, the service worker caches the complete application shell (HTML, JS/CSS, the SQLite worker and `sqlite3.wasm`, manifest and icons), and Meridian can then be installed from the browser's install control and relaunched **without a network**, opening your existing local database.

- Your financial data lives only in the browser's origin-private file system (SQLite-WASM over OPFS). The offline cache holds application files only, never financial data. There is no cloud sync.
- While offline, a banner says you are using the cached app and this device's local data.
- A first-ever launch with no network cannot work: the app files have never been downloaded. If the cached app is unavailable, Meridian shows a page asking you to reconnect; this does not mean your local data was lost.
- Updates never interrupt you: when a new version is ready, a banner offers **Reload to update**, and Meridian reloads only when you choose it.
- The service worker is registered only in the production build, not under `npm run dev`.
