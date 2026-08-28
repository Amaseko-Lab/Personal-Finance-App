# CURRENT_STATE.md — Stage 2 (Production Persistence Store) Complete

> Stage 0 / 0.5 (product + architecture), Stage 1A (`Money`), Stage 1B (ledger
> semantics), Stage 1C (budget engine + rollover) and Stage 1G (SQLite-WASM +
> OPFS **persistence spike**, ADOPT WITH CONSTRAINTS) are approved. **Stage 2 —
> the production persistence Store — is complete.** The spike proved feasibility;
> this stage productionized the boundary into a stable, application-facing
> `src/store` Store. **Next: the savings-goals domain** (then design-system +
> application shell). See `docs/PRODUCTION_PERSISTENCE_REPORT.md`.

## What Stage 2 produced

- **`src/store/**` — the production application-facing persistence boundary**
  (the only module app code imports):
  - `store.ts` + `factory.ts` — a coherent `Store` aggregate with explicit
    lifecycle: `createMemoryStore()` (Node in-memory SQLite, tests / explicit
    demo) and `createBrowserStore()` (OPFS `opfs-sahpool` in a dedicated worker).
    Init = verify capabilities → start/connect worker → open → enable FKs → run
    migrations → return a usable Store, or throw clearly (no silent non-durable
    fallback for the real app).
  - `repositories.ts` — `AccountRepository`, `TransactionRepository`
    (splits + transfers), `BudgetAssignmentRepository` with **deterministic write
    semantics**: `create` (INSERT, duplicate → error), `update` (requires
    existing, missing → error), `upsert` (explicit), `delete`. Explicit
    `createTransfer` / `updateTransfer` / `deleteTransfer` (atomic pair);
    generic `update`/`delete` of a transfer leg is **rejected**
    (`TransferIntegrityError`) so a linked transfer can never be silently
    corrupted. Split edit replaces children atomically with stale-row removal and
    exact domain-verified reconciliation.
  - `row-mapping.ts` — centralized validated row ⇄ domain mapping (enums,
    currency, date/month, Money, optional semantics) that fails loudly on
    invalid persisted values.
  - `backup.ts` — production export/restore: versioned JSON, **full validation**
    (structure, version, enums, Money, dates/months, references, split
    reconciliation, transfer pairing, duplicates), and **replace** restore inside
    one transaction that leaves the existing DB intact on failure.
  - `capability.ts` — storage capability + **durability** classification
    (`durable`/`best_effort`/`unavailable`/`unknown`) plus explicit
    `requestPersistentStorage()` (never auto-invoked at startup).
- **Worker hardening** — typed `{ id, op, value/error, code }` messages with
  **structured error codes** (`WORKER_INIT_FAILED`,
  `WORKER_UNSUPPORTED_ENVIRONMENT`, `WORKER_MIGRATION_FAILED`,
  `WORKER_CONSTRAINT_VIOLATION`, `WORKER_INVALID_INPUT`,
  `WORKER_PERSISTENCE_FAILED`, `WORKER_CLOSED`) decoded into matching
  `PersistenceError` subclasses. Fixed a latent bug: worker `backend` field is
  now actually populated (it was documented as such but never assigned).
- **Spike separation** — the app depends only on `src/store`; the spike harness
  (`src/spike/`) remains developer-only (isolated Vite entry, not linked from
  production nav) and now drives the production Store. `SqlitePersistenceStore`
  (`src/persistence/sqlite-repos.ts`) stays as the spike seam, still passing its
  266 tests, but is not re-exported to the app.
- **Playwright reload test refactored** to the production Store API — still
  proves a real OPFS cross-reload with exact Money.

## Key decisions (Stage 2)

1. **Write semantics are explicit per call.** `create ≠ update ≠ upsert`;
   duplicate-create and missing-update are typed errors, never silent guesses.
2. **Transfer integrity is enforced at the boundary.** A transfer is deleted or
   edited only as an atomic pair; a generic single-record write on a transfer leg
   is rejected.
3. **Split integrity is enforced by the domain before persistence.** Updating a
   split replaces children in one transaction with exact reconciliation; the
   parent amount stays authoritative.
4. **Backup/restore is REPLACE, validate-first.** A malformed or future-version
   backup can never destroy live data.
5. **Durability is reported honestly.** OPFS working ≠ evictable-proof; the Store
   distinguishes backend, persist-grant, and durability, and never silently
   degrades to non-durable storage for the real app.

## Verification (all green)

- `npm run typecheck` → 0 errors (strict, `noUncheckedIndexedAccess`,
  `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `noUnused*`).
- `npm test` (vitest run) → **34 files / 305 tests, 0 failures** (266 existing
  unaffected + 39 new Store tests: repositories, atomic transfers/splits,
  rollback-on-failure, backup validation/restore, Money 64-bit boundary,
  lifecycle/capability, domain-reconstruction acceptance).
- `npm run build` → production build succeeds → static `dist/` (Vercel-ready);
  `sqlite3.wasm` + DB worker chunk emitted correctly.
- `npm run test:e2e` → Playwright OPFS reload-durability **pass** via the
  production Store (`[browser] OPFS reload-durability OK via backend 'opfs-sahpool'`).

## Files (important)

```text
src/store/{index,store,factory,repositories,row-mapping,backup,capability}.ts
src/test/store/{store,backup,acceptance,lifecycle,capability,fixtures}.test.ts  (39 tests)
src/persistence/errors.ts                 # + RecordNotFound/DuplicateTransfer/Split/State/data/backend errors
src/persistence/browser/{worker-client,db.worker}.js   # structured cross-boundary error codes
src/spike/harness-main.ts                 # now drives createBrowserStore()
docs/PRODUCTION_PERSISTENCE_REPORT.md     # full Stage 2 report
```

## Next recommended task (Stage 3 — NOT started)

**Savings-goals domain** (builds directly on Money-available and the now-present
production Store), then design-system + application shell, then the first real
transaction-management UI. See `PRODUCTION_PERSISTENCE_REPORT.md` §12.