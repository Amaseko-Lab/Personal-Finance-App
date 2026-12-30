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
- **Ownership:** JSON backup and validated restore, CSV export, integrity check, an installable offline PWA, a dark theme, optional encrypted Google Drive sync and an Android app that captures bank notifications.

> **Current:** Meridian is in active development on `main` (web package version `1.0.0`; the Android app is released separately, latest tag `v1.5.1`). Design round 4 is merged and the app is dark only. `npm run typecheck`, `npx vitest run`, `npm run build` and `npm run test:e2e` run in CI. What changed is in [`CHANGELOG.md`](CHANGELOG.md); what is verified and what is open is in [`CURRENT_STATE.md`](CURRENT_STATE.md). Finished stage reports, audits and old plans are in [`docs/archive/`](docs/archive/README.md).

## Docs (source of truth)

Live docs:

- [`AGENTS.md`](AGENTS.md) — rules and commands for coding agents
- [`CURRENT_STATE.md`](CURRENT_STATE.md) — **start here**: what is on `main`, what is verified, known issues
- [`docs/ANDROID_APP.md`](docs/ANDROID_APP.md) — the Android app (notification capture, native sign-in, releases)
- [`meridian-ds/DESIGN.md`](meridian-ds/DESIGN.md) — the design system (the only source for how the app looks)
- [`docs/NEXT_STAGES_PLAN.md`](docs/NEXT_STAGES_PLAN.md) — candidate work
- [`docs/architecture/ARCHITECTURE.md`](docs/architecture/ARCHITECTURE.md) — system, modules, seams, navigation, journeys, stack
- [`docs/architecture/DATABASE.md`](docs/architecture/DATABASE.md) — entities and schema, local-first storage
- [`docs/architecture/FINANCIAL_ENGINE.md`](docs/architecture/FINANCIAL_ENGINE.md) — the deep module: money model, invariants, interface
- [`docs/architecture/AI_ARCHITECTURE.md`](docs/architecture/AI_ARCHITECTURE.md) — local vs cloud AI, provider seam, privacy
- [`docs/architecture/VISUALIZATION_ARCHITECTURE.md`](docs/architecture/VISUALIZATION_ARCHITECTURE.md) — charting, viz boundary, semantics
- [`docs/design/UX_RULES.md`](docs/design/UX_RULES.md) — interface, accessibility and motion rules
- [`docs/SECURITY_PRIVACY_REVIEW.md`](docs/SECURITY_PRIVACY_REVIEW.md) — security and privacy review
- [`PRODUCT.md`](PRODUCT.md) — vision, principles, personas, feature tiers
- [`CHANGELOG.md`](CHANGELOG.md) — what changed

Archived (history only, see [`docs/archive/README.md`](docs/archive/README.md)):

- [`docs/archive/stages/`](docs/archive/stages/) — Stage 0 to 15 reports, the original dependency plan, risk register, reversibility notes, design directions and references
- [`docs/archive/release-1.0/`](docs/archive/release-1.0/) — Stage 13 to 20 reports and the release verification
- [`docs/archive/foundation/CONTEXT.md`](docs/archive/foundation/CONTEXT.md) — Stage 0 context and provisional decisions
- [`docs/archive/design-rounds/`](docs/archive/design-rounds/) — design rounds 2 and 3 and the design audits

## Run it

```bash
npm install
npm run dev            # local development
npm run typecheck      # strict TypeScript
npm test               # unit + component tests (Vitest)
npm run test:e2e       # production build + Playwright (Chromium, real OPFS)
```

All data is stored locally in the browser (SQLite-WASM over OPFS) and stays on your device. The only exception is one you choose: if you set up an AI provider in Settings (Anthropic or OpenRouter, with your own API key), turn it on in the Assistant and agree, a summary of your figures (including your category, goal and plan names, and the month's top shops and up to 20 of its biggest spends, but no account names or notes) is sent to that provider with each question; scanning a receipt with the same provider sends the receipt image after a separate agreement. The Assistant previews exactly what is sent. See [`docs/SECURITY_PRIVACY_REVIEW.md`](docs/SECURITY_PRIVACY_REVIEW.md). **Where implementation and a Stage 0 design document disagree, the implementation and the completed-stage reports (`CURRENT_STATE.md` and the reports in `docs/archive/`) prevail.**

## Install and offline use

The production build (`npm run build`, served from `dist/`) is an installable PWA. After **one online visit** in a browser, the service worker caches the complete application shell (HTML, JS/CSS, the SQLite worker and `sqlite3.wasm`, manifest and icons), and Meridian can then be installed from the browser's install control and relaunched **without a network**, opening your existing local database.

- Your financial data lives in the browser's origin-private file system (SQLite-WASM over OPFS). The offline cache holds application files only, never financial data. Optional sync keeps an encrypted copy in your own Google Drive app folder ([setup](docs/SYNC_SETUP.md), [how it works](docs/security/SYNC_DECISION.md)).
- While offline, a banner says you are using the cached app and this device's local data.
- A first-ever launch with no network cannot work: the app files have never been downloaded. If the cached app is unavailable, Meridian shows a page asking you to reconnect; this does not mean your local data was lost.
- Updates never interrupt you: when a new version is ready, a banner offers **Reload to update**, and Meridian reloads only when you choose it.
- The service worker is registered only in the production build, not under `npm run dev`.
