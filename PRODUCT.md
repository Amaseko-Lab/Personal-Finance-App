# PRODUCT.md — Local-First Personal Finance App

> Stage 0 foundation. Working title: **Meridian** (provisional — naming is an open question; see `CURRENT_STATE.md`). This document defines what we are building and why before any code.

## Position

A **local-first personal financial operating system**: the discipline of a budget, the clarity of a net-worth dashboard, and the foresight of a long-run projection — with your data and the AI that reads it living on your machine unless you choose otherwise.

We pair three reference products' strengths without cloning any of them:

| From | We adopt | We deliberately reject |
|------|----------|------------------------|
| **Actual Budget** | Transaction-first ledger; envelope-style monthly budgets; rollover of unspent funds; local-first ownership of your data | Its utilitarian, low-polish visual finish |
| **Monarch Money** | Dashboard hierarchy and "financial overview at a glance"; daily usability; net-worth as the organizing metric | Cloud-account aggregation as a hard requirement; subscription SaaS posture |
| **ProjectionLab** | Long-horizon planning, timelines, and scenario exploration | Its tool-first, spreadsheet-flavored density without calm |

## Product principles (in priority order)

1. **Your data is yours and stays local.** No account for the core app. Data lives on-device. Cloud is never a prerequisite and never silently enabled.
2. **Calm.** The interface should be porcelain, not confetti. Numbers dominate; decoration retreats. Dense but never loud.
3. **Trustworthy and explainable.** Every number is deterministic and auditable. Budgets and projections show *where a figure came from*. No black-box money math.
4. **Information-dense and precise.** More signal per screen than a generic dashboard, with tabular numerals, tight density, and no wasteful whitespace. Respect the *information-per-pixel* the domain rewards.
5. **Modern & interactive.** Live recalculation, optimistic mutations, contextual AI, keyboard-first, zero perceived latency.
6. **Visually distinctive.** A bespoke data-dense financial visual language — *not* a stock shadcn dashboard, *not* crypto, *not* glassmorphism, *not* gradient soup.
7. **AI is a helper, not the source of truth.** AI suggests; the engine decides. No AI-generated numbers reach the ledger without review, and nothing is sent to a cloud model without explicit consent.

## Anti-principles (explicit non-goals)

- **Not** an automated bank-sync / aggregation tool in the MVP (manual + CSV import first; aggregation is a post-MVP bridge).
- **Not** a crypto card / not crypto-aesthetic even though we track investments.
- **Not** a generic AI-SaaS marketing page; the app is the product, not a wrapper.
- **Not** a bank, an advisor, or a substitute for a human financial planner. We do not promise tax, legal, or investment advice. We present math and scenarios, not recommendations presented as advice.
- **Not** a multi-tenant paid SaaS as the default deployment shape. Shared vaults via export/import, optional self-host sync later.

## Personas & use cases

| Persona | Core need | Primary surfaces |
|---|---|---|
| **The Planner/Shaper** (30-50, wants to see decades ahead) | Projections, scenario comparison, "am I on track for X?" | Projections, Goals, Reports |
| **The Disciplined Budgeter** (25-45, Daily) | Stick to monthly budgets, rollover, no overspend | Transactions, Budget, Overview |
| **The Investor/Hoarder** (35-60) | Track holdings, net worth over time, why movements happen | Accounts (investment), Investments, Net Worth |
| **The Newcomer** (22-30) | Import a couple CSV banks, see where the fixed costs, set first budget + goal | Onboarding, CSV Import, Budget, Goals |

## Feature catalog → prioritization

Tiers: **Core-MVP** (must ship for a credible first release), **MVP-adjacent** (likely but deferred), **Post-MVP / v2**, and a **stretch** tier.

### Core MVP
- **Accounts** — CRUD, typings (checking, savings, credit card, cash, investment placeholder), per-account balances, archiving.
- **Transactions** — create/edit/delete/split, transfer-to-account, date/payee/amount/category, pending vs settled, filters & search, dedup.
- **CSV import** — mapping wizard, validation, duplicate detection, undo.
- **Categorization** — manual + user-defined rules (payee patterns); optional local AI auto-suggestion (see AI doc).
- **Budgets (envelope/rollover)** — monthly budget per category, rollover policies, over/under by month.
- **Savings goals** — target amount + date, progress, contribution suggestion from available balance.
- **Overview dashboard** — current net worth, balances by account, current-month income/spending, budget pulse, cash flow, recent transactions.
- **Net worth tracking** — line over time from balances (derived).
- **Local-first storage**, deterministic all-holds: money ints, no drift.

### MVP-adjacent (deferred until after Core MVP, pre-1.0)
- Investment holdings & current value (manual price entry), basic projection inputs.
- Reports: category mix, spending over time, income/expense by device.
- Export (CSV/JSON), backup/restore.
- PWA offline install.

### Non-MVP / Future / Stretch
- **Long-run projections & scenario modeling** (the ProjectionLab-style projection engine, timelines).
- **Investment projections** (growth simulations) and **Monte Carlo** variants.
- **Contextual AI financial assistance** — Q&A/summary grounded in local data; local small-model for categorization; optional cloud AI.
- **Automated bank sync** (Plaid/GoCardless style), scheduled currency refresh.
- **Multi-platform desktop (Tauri/Electron)** sharing the same core.

## Definition of done (Quality bar)

A **CoreMVP** ships only when all items hold:
- Money math is integer-exact; no float drift anywhere in any cash amount.
- Every screen that reports a number links to the underlying transactions that produced it (audibility).
- **Local-first by default**: app renders and computes with the network connection yanked.
- Zero **regressions** breaking equality in balances across reload.
- Core journeys are navigable without a mouse in the happy path (keyboards).
- No silently-sent data; anything that leaves the device for AI is an explicit per-profile consent.
- The design does not regress to a generic dashboard default in any screen.

## Success signals (MVP stage)

- First-time-to-first-budget < 5 minutes with a CSV import.
- A user can explain "why is my budget over" in under 10 seconds from any dashboard number.
- App stays calm & dense at 10k transactions (cached engine hypothesis ≤ 200ms).
- Every number is deterministically reproducible from the stored transaction set.