# Meridian: Local-First Personal Finance App (working title)

A local-first personal financial operating system, inspired by the product principles of Actual Budget (budget discipline), Monarch Money (dashboard hierarchy & daily usability) and ProjectionLab (long-term projections & scenario exploration).

What it does today:

- **Ledger:** accounts, transactions with splits and transfers, categories and rules.
- **Import:** CSV (many bank formats), OFX/QFX and QIF statements, duplicate detection, reconciliation, import history with undo.
- **Budget and goals:** monthly envelopes with rollover, savings goals with signed availability planning.
- **Dashboard:** net worth (book and market value), cash flow and savings rate, spending by category, budget and goal progress, portfolio and plan snapshot.
- **Reports:** spending, income, cash flow, category trends and net worth, each drilling to its transactions.
- **Investments:** holdings with manual prices, cost basis, asset classes, contributions, gains and allocation.
- **Plan:** exact long-term projections and comparable scenarios from your real numbers.
- **Assistant:** questions about your own numbers, answered on the device with linked sources; optionally an AI model from the provider you set up in Settings (Anthropic or OpenRouter, your own API key), with explicit consent.
- **Ownership:** JSON backup and validated restore, CSV export, integrity check, an installable offline PWA, light and dark themes.

> **Current: roadmap Stage 20 (production hardening) complete, version `1.0.0`.** `npm run typecheck`, `npm test`, `npm run build` and `npm run test:e2e` pass (see [`docs/archive/release-1.0/STAGE20_RELEASE_REPORT.md`](docs/archive/release-1.0/STAGE20_RELEASE_REPORT.md) for the release checklist and the one sandbox-only PWA exception). Release-candidate verification: [`docs/archive/release-1.0/RC1_VERIFICATION_REPORT.md`](docs/archive/release-1.0/RC1_VERIFICATION_REPORT.md) (normal-profile PWA check passed in headless Chromium; Vercel deployment and a manual install check still open). Stage reports for the product roadmap are in [`docs/roadmap/`](docs/roadmap/README.md); [`CHANGELOG.md`](CHANGELOG.md) summarises them.

## Docs (source of truth)

- [`docs/roadmap/README.md`](docs/roadmap/README.md) — **product roadmap Stages 13–20 (latest)**: import, reporting, planning, investments, dashboard, assistant, UX polish, release
- [`docs/SECURITY_PRIVACY_REVIEW.md`](docs/SECURITY_PRIVACY_REVIEW.md) — security and privacy review
- [`CHANGELOG.md`](CHANGELOG.md) — what changed in `1.0.0`
- [`docs/archive/stages/STAGE05_REPORT.md`](docs/archive/stages/STAGE05_REPORT.md) — Stage 0.5 review: issues, decisions, invariants, risks, plan
- [`docs/archive/stages/STAGE15_REPORT.md`](docs/archive/stages/STAGE15_REPORT.md) — repository Stage 15: investment holdings and manual valuation
- [`docs/archive/stages/STAGE14_REPORT.md`](docs/archive/stages/STAGE14_REPORT.md) — reports beyond the Overview
- [`docs/archive/stages/STAGE13_REPORT.md`](docs/archive/stages/STAGE13_REPORT.md) — PWA install / offline productization
- [`docs/archive/stages/STAGE12_REPORT.md`](docs/archive/stages/STAGE12_REPORT.md) — ledger CSV / spreadsheet export
- [`PRODUCT.md`](PRODUCT.md) — vision, principles, personas, feature tiers/MVP boundaries
- [`CONTEXT.md`](docs/archive/foundation/CONTEXT.md) — context, constraints, provisional decisions
- [`CURRENT_STATE.md`](CURRENT_STATE.md) — **start here**: decisions, open questions, next steps
- [`docs/architecture/ARCHITECTURE.md`](docs/architecture/ARCHITECTURE.md) — system, modules, seams, navigation, journeys, stack
- [`docs/architecture/DATABASE.md`](docs/architecture/DATABASE.md) — entities & schema, local-first storage, persistence spike
- [`docs/architecture/FINANCIAL_ENGINE.md`](docs/architecture/FINANCIAL_ENGINE.md) — the deep module: money model, invariants, interface
- [`docs/architecture/AI_ARCHITECTURE.md`](docs/architecture/AI_ARCHITECTURE.md) — local vs cloud AI, provider seam, privacy
- [`docs/architecture/VISUALIZATION_ARCHITECTURE.md`](docs/architecture/VISUALIZATION_ARCHITECTURE.md) — charting, Graphify assessment, viz boundary, semantics
- [`docs/archive/stages/STAGE1_PLAN.md`](docs/archive/stages/STAGE1_PLAN.md) — dependency-aware implementation sequence
- [`docs/archive/stages/RISK_REGISTER.md`](docs/archive/stages/RISK_REGISTER.md) — architecture risk register
- [`docs/archive/stages/REVERSIBILITY.md`](docs/archive/stages/REVERSIBILITY.md) — cost of reversing decisions
- [`docs/archive/stages/REFERENCES.md`](docs/archive/stages/REFERENCES.md) — references, rejected aesthetics, design exploration
- [`docs/archive/stages/DESIGN_DIRECTIONS.md`](docs/archive/stages/DESIGN_DIRECTIONS.md) — three visual directions + recommendation
- [`docs/design/UX_RULES.md`](docs/design/UX_RULES.md) — interface, accessibility & motion rules

## Run it

```bash
npm install
npm run dev            # local development
npm run typecheck      # strict TypeScript
npm test               # unit + component tests (Vitest)
npm run test:e2e       # production build + Playwright (Chromium, real OPFS)
```

All data is stored locally in the browser (SQLite-WASM over OPFS) and stays on your device. The only exception is one you choose: if you set up an AI provider in Settings (Anthropic or OpenRouter, with your own API key), turn it on in the Assistant and agree, a summary of your figures (including your category, goal and plan names, but no account names, payees or individual transactions) is sent to that provider with each question; scanning a receipt with the same provider sends the receipt image after a separate agreement. The Assistant previews exactly what is sent. See [`docs/SECURITY_PRIVACY_REVIEW.md`](docs/SECURITY_PRIVACY_REVIEW.md). **Where implementation and a Stage 0 design document disagree, the implementation and the completed-stage reports (`CURRENT_STATE.md`, `docs/STAGE*_REPORT.md`) prevail.**

## Install and offline use

The production build (`npm run build`, served from `dist/`) is an installable PWA. After **one online visit** in a browser, the service worker caches the complete application shell (HTML, JS/CSS, the SQLite worker and `sqlite3.wasm`, manifest and icons), and Meridian can then be installed from the browser's install control and relaunched **without a network**, opening your existing local database.

- Your financial data lives in the browser's origin-private file system (SQLite-WASM over OPFS). The offline cache holds application files only, never financial data. Optional sync keeps an encrypted copy in your own Google Drive app folder ([setup](docs/SYNC_SETUP.md), [how it works](docs/security/SYNC_DECISION.md)).
- While offline, a banner says you are using the cached app and this device's local data.
- A first-ever launch with no network cannot work: the app files have never been downloaded. If the cached app is unavailable, Meridian shows a page asking you to reconnect; this does not mean your local data was lost.
- Updates never interrupt you: when a new version is ready, a banner offers **Reload to update**, and Meridian reloads only when you choose it.
- The service worker is registered only in the production build, not under `npm run dev`.
