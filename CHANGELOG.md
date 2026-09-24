# Changelog

## Unreleased: release-candidate verification

### Security
- Test-data links (`?seed=…`) and the developer persistence page no longer
  replace the local database on a real deployment; they work only on a local
  development host. See `docs/roadmap/RC1_VERIFICATION_REPORT.md`.

## 1.0.0-rc.1 — Roadmap Stages 13–20

Reports for each stage are in [`docs/roadmap/`](docs/roadmap/README.md).

### Added
- **Import (Stage 13):** OFX/QFX and QIF statements, more CSV formats
  (separators, date and amount formats, debit/credit columns), duplicate
  detection against the ledger and across sources, saved column mappings,
  statement reconciliation, and an import history with undo.
- **Reports (Stage 14):** income mix, cash flow, category trends and
  net-worth breakdown views, with period selection and drill-down to the
  transactions behind every figure.
- **Plan (Stage 15):** long-term projections from your real starting point
  with saved, comparable scenarios, planned events, milestones and financial
  independence, all computed exactly on the device.
- **Investments (Stage 16):** cost basis, asset classes, contributions and
  withdrawals, gains, allocation, and net worth at market value beside the
  book figure.
- **Dashboard (Stage 17):** the Overview now brings together market-value net
  worth, a six-month cash-flow chart, savings rate, spending by category,
  budget and goal progress, the portfolio and your plan.
- **Assistant (Stage 18):** ask questions about your own numbers. Answers are
  calculated on the device with linked sources; Claude can be used with your
  own key, explicit consent and a preview of exactly what is sent.
- **Appearance (Stage 19):** light, dark or match the device.

### Changed
- Phones reach Reports, Investments, Assistant and Settings through a More
  menu (Stage 19).
- Text and control colours meet WCAG 2.2 AA in both themes (Stage 19).
- Pages load on demand; the initial download is less than half its previous
  size (Stage 20).
- Imports over 10 MB and backups over 100 MB are refused with advice
  (Stage 20).

### Security
- Production security headers including a strict Content Security Policy
  (Stage 20). See `docs/SECURITY_PRIVACY_REVIEW.md`.

### Data
- Schema v8 and backup format 4 (formats 1–3 still restore).
