# Roadmap Stage 20 — Production Hardening / Release

## Objective

Performance, backup and recovery, a security and privacy review, migration
testing, broad end-to-end coverage, documentation and release readiness.

## What shipped

### Performance
- **Route-level code splitting.** Every page except the Overview (the landing
  page, which the shell's telemetry needs anyway) loads on demand behind a
  skeleton. The service worker still precaches every chunk, so offline use is
  unchanged.

  | Build output | Before | After |
  |---|---|---|
  | Main JS | 605.4 kB (171.3 kB gzip) | 272.0 kB (80.6 kB gzip) |
  | Main CSS | 88.3 kB (13.8 kB gzip) | 30.8 kB (6.1 kB gzip) |
  | Vite "chunk larger than 500 kB" warning | yes | no |

  The Anthropic SDK is a separate 48 kB gzip chunk, loaded only when Claude is
  used (Stage 18).
- **Read-model cost at scale** (existing 10,000-record measurement, Node WASM,
  median of 9): the full `loadOverview` including the Stage 17 dashboard
  sections takes **121.9 ms**, against 101.7 ms at repository Stage 10. The
  extra time is mostly reading three more collections (fact load 102.0 ms);
  the folds stay single-digit milliseconds (`Ledger.from` 4.3 ms,
  `HistoricalBalances` 6.3 ms).

### Security and privacy
- **Production security headers** in one module (`src/security/headers.ts`),
  served by the new `vercel.json` and by `vite preview`, so **the whole E2E
  suite now runs under the production CSP**. The CSP allows no inline or eval
  scripts (only `wasm-unsafe-eval` for SQLite), connects only to the app's own
  origin and the opt-in assistant API, and forbids framing. `vercel.json` also
  sets `no-cache` on the service worker, immutable caching on hashed assets,
  and deep-link fallback to the app.
- **File-size limits** before reading: 10 MB for CSV and statement imports
  (about 100,000 rows) and 100 MB for backups, with advice in the message.
- **Review document:** [`docs/SECURITY_PRIVACY_REVIEW.md`](../../SECURITY_PRIVACY_REVIEW.md)
  covers assets, the network boundary, injection surfaces, the assistant,
  data at rest, supply chain (`npm audit`: 0 vulnerabilities) and residual
  risks with recommendations.

### Backup, recovery and migrations
- **Migration chain test** (`src/test/persistence/migration-chain.test.ts`):
  for every schema version 1 to 8, a database built exactly as that release
  left it, holding data, is opened through the production path and must end
  with the same schema as a fresh database, keep every row, pass integrity and
  foreign-key checks, accept the newest features (cost basis, plan scenarios),
  and restore identically from its own backup. A guard test fails if a
  migration is added without a matching version.

### Broad end-to-end coverage
- `e2e/hardening.spec.ts`: production headers are served, and every route
  loads under the CSP with no console errors, page errors or CSP violations.
- Roadmap stages added `statement-import`, `reports-analytics`, `portfolio`,
  `plan`, `dashboard`, `assistant` and `accessibility` (19 axe audits) specs.
  The suite grew from 48 journeys (repository Stage 15) to 82.

### Documentation and release
- README, `CURRENT_STATE.md`, `docs/NEXT_STAGES_PLAN.md` and the roadmap index
  describe the product as built.
- Version `1.0.0-rc.1` and a `CHANGELOG.md`.

## Release checklist

| Check | Result |
|---|---|
| `npm run typecheck` | pass |
| `npm test` | pass (see CURRENT_STATE for the count) |
| `npm run build` | pass, no chunk-size warning |
| `npm run test:e2e` | pass except `pwa-offline.spec.ts:50` in this sandbox: Chromium reports the installability error `in-incognito` because the test browser profile is incognito. It fails identically without these changes, after its manifest and precache assertions pass. Verify on a normal browser profile before release. |
| Accessibility (axe, WCAG 2.2 AA) | 0 serious/critical across 19 audits |
| `npm audit` | 0 vulnerabilities |
| Migrations v1 to v8 | pass with data, integrity, FK and backup round trip |

**Owner decisions before 1.0.0:** confirm the PWA install check on a normal
browser profile, deploy the preview to Vercel and check the headers live
(`curl -I`), then promote `1.0.0-rc.1` to `1.0.0`.

**Follow-up (after this report):** the release-candidate verification ran the
PWA check on a normal profile (pass) and repaired a data-wipe defect in the
test seed links. The deployment gate is still open. See
[RC1_VERIFICATION_REPORT.md](RC1_VERIFICATION_REPORT.md).

## Deferred

Passphrase-encrypted backups, a performance budget in CI, and cross-browser
E2E (Firefox, WebKit OPFS). (Dropping `style-src 'unsafe-inline'` was done
later, on 2026-10-08.)
