# PRODUCTION_PERSISTENCE_REPORT.md — The Application-Facing Store

> Stage 2 · Production Persistence Layer. Turns the approved SQLite-WASM + OPFS
> persistence spike (Stage 1F, `PERSISTENCE_SPIKE_REPORT.md` — **ADOPT WITH
> CONSTRAINTS**) into a stable, production application-facing Store. This stage
> **productionizes the boundary**; it adds no new financial features and no
> product UI.

---

**Maintenance update (2026-10-14, #67):** the unused Stage 1F repository,
open and backup implementations have been removed. Their unique test coverage
now exercises the production Store or its connection; duplicate tests were
removed only after mapping their production equivalents. See
[the per-test coverage mapping](PERSISTENCE_SPIKE_COVERAGE.md). The Stage 2
verification counts and version examples below remain historical evidence.

## 1. What changed (spike → production)

The spike proved feasibility behind a clean-ish seal. This stage **separates the
proven low-level engine from a clean, explicit, application-facing Store**, and
hardens the write semantics, atomicity, backup, capabilities, and lifecycle.

### `src/persistence/**` — the low-level engine (retained, production-worthy)

| File | Role | Status |
|---|---|---|
| `connection.ts` | `SqliteConnection` storage-backend seam | **Production** (unchanged contract) |
| `int64.ts` | Money ⇄ signed-64-bit `INTEGER` boundary | **Production** |
| `errors.ts` | persistence error hierarchy (+ new typed errors) | **Production** (extended) |
| `schema.ts` / `migrations.ts` | `PRAGMA user_version` V1→V2, transactional, rollback-safe | **Production** |
| `sqlite/oo1-connection.ts` | `oo1.Database` adapter | **Production** |
| `node/open-node.ts` | Node in-memory/file connection (tests) | **Production** (test backend) |
| `browser/db.worker.js` | OPFS worker (hosts SQLite-WASM, `opfs-sahpool`) | **Production** (+ structured error codes) |
| `browser/worker-client.ts` | main-thread `PostMessage` client + **typed error codes** | **Production** (extended) |
| `sqlite-repos.ts` (removed in #67) | former spike Store | **Removed**; coverage mapped to the production Store |
| `open.ts` / `backup.ts` (removed in #67) | former spike open/export/restore | **Removed**; production factories and `src/store/backup.ts` remain authoritative |
| `index.ts` | shared integer-limit export | **Trimmed** to `INT64_MAX`, the only remaining imported export |

**Application code imports `src/store` for persistence.** The obsolete spike
Store no longer exists. The retained dev harness, Playwright fixtures and test
helpers are not imported by application code.

### `src/store/**` — the NEW production Store

| File | Role |
|---|---|
| `index.ts` | public surface (the only module app code imports) |
| `store.ts` | `Store` interface + `SqliteStore` implementation + lifecycle init |
| `factory.ts` | `createMemoryStore()` / `createBrowserStore()` |
| `repositories.ts` | `AccountRepository`, `TransactionRepository` (splits+transfers), `BudgetAssignmentRepository` |
| `row-mapping.ts` | **centralized** validated row ⇄ domain mapping |
| `backup.ts` | production export/restore with **full validation** + replace semantics |
| `capability.ts` | storage capability + durability + `requestPersistentStorage` |

### `src/spike/**` — developer diagnostic harness (retained, isolated)

`harness.html` / `harness-main.ts` remain a **developer-only diagnostic route**
(`src/spike/harness.html`, a separate Vite build entry — never linked from
production navigation). It now drives the **production Store**
(`createBrowserStore()`) so it simultaneously smoke-tests the real API. Its
`?seed=1` load, reload, and marker check are what the Playwright reload test
asserts on.

---

## 2. Public API and lifecycle

```ts
// The only import application code needs:
import { createBrowserStore, createMemoryStore, type Store } from './store';

// Two bounded ways to open:
const store = await createMemoryStore();   // Node in-memory SQLite (tests / explicit demo)
const store = await createBrowserStore();  // OPFS in a dedicated worker (browser)

// Lifecycle
store.schemaVersion;      // schema version after migrations (2)
store.backend;            // 'opfs-sahpool' | 'opfs' | 'memory' | 'file' | 'unavailable'
store.status();           // async: StorageStatus { backend, durability, capability, privateModeRisk }
store.integrity();        // PRAGMA integrity_check ('' when clean)
store.requestPersistentStorage(); // explicit navigator.storage.persist() — never auto-invoked
await store.close();      // releases the connection (terminates the browser worker)

// Repositories (each guards a closed store with typed InvalidStoreStateError)
store.transaction(async () => { /* atomic multi-row writes */ });
```

Initialization is explicit and never leaves partial global state:

1. **verify capabilities** — the factory checks OPFS availability before opening;
2. **start/connect the DB worker** — browser factory spins the worker,
   `ready()` gates on backend known;
3. **open the database** — `WorkerSqliteConnection` / `Oo1SqliteConnection`;
4. **enable foreign keys** — `PRAGMA foreign_keys = ON` (SQLite defaults off);
5. **run migrations** — `runMigrations` to `SCHEMA_VERSION = 2`;
6. **return a usable Store** — or the factory throws an explicit
   `DatabaseOpenError`/`MigrationError`. **No silent in-memory fallback for the
   real app** (a finance app must not appear durable when it is not).

A **browser store does not silently degrade**: if OPFS is unavailable the worker
reports `backend:'unavailable'` and `createBrowserStore()` **throws**; the only
way into a non-durable store is the explicit `createMemoryStore()`.

---

## 3. Repositories

### `AccountRepository`
`list() · get(id) · create(a) · update(a) · upsert(a) · delete(id)`

- `create` is an **INSERT**; a duplicate id → `DuplicateRecordError`.
- `update` requires an existing record; a missing target → `RecordNotFoundError` (never silently no-ops or invents a row).
- `upsert` is the explicit INSERT-OR-UPDATE.
- `delete` cascades to transactions/splits via foreign keys.

### `TransactionRepository`
`list(filter?) · get(id) · create(t, meta?) · update(t, meta?) · delete(id) ·
createTransfer(pair) · updateTransfer(pair) · deleteTransfer(transferId) · saveMany(ts)`

- `filter` supports `{ accountId?, fromDate?, toDate? }` (used by near-term
  screens; no analytics SQL here — the domain engine stays the source of truth).
- `create` writes parent + split children **atomically**.
- `update` writes the parent and **replaces** the split set **atomically**
  (removes stale children then inserts the new set) inside one transaction,
  enforcing exact reconciliation via the domain before any write.
- A transfer **leg** is only editable/deletable through the dedicated atomic
  operations: generic `update`/`delete` on a leg **throw
  `TransferIntegrityError`** rather than silently allowing a stranded leg.

### `BudgetAssignmentRepository` (list · get(cat,month) · upsert · delete)
- `upsert` on the natural `(category_id, month)` key.
- `delete` by `(categoryId, month)`.

## Atomicity rules (exact)

- **A transfer** = two linked legs sharing one `transferId`, different accounts,
  exact opposite amounts. `createTransfer`/`updateTransfer`/`deleteTransfer`
  commit all affected rows **or none**. An inconsistent pair is rejected
  (`TransferIntegrityError`) before any rows are written.
- **A split** = parent + children. parent stays authoritative; children reconcile
  **exactly** (domain-verified); stale rows are removed on update.
- **Rollback on induced failure** is unit-tested (a mid-write throw leaves no
  orphaned leg or dangling parent).
- The Store's `transaction(fn)` is the application-level atomic boundary for
  imports/bulk writes; nested calls use **savepoints** (no "transaction within a
  transaction" deadlock).

---

## 4. Money boundary

Domain `Money` is an unbounded `bigint`. SQLite `INTEGER` is signed 64-bit.
**Every** write path funnels through `assertStorableMinorUnits(bigint)` which
**rejects** out-of-range values (`MoneyOutOfRangeError`) — never truncates, never
coerces `bigint`→`number`. Reads rebuild exact `bigint` via `toBigIntMinorUnits`.

Tests cover **zero, positive, negative, INT64_MAX, overflow-high, overflow-low**
at both the raw boundary and through the transaction/budget repositories.
Authoritative Money is never converted through a JavaScript `number`.

---

## 5. Backup / restore

- **Format**: `BACKUP_FORMAT_VERSION = 1` JSON carrying `formatVersion`,
  `schemaVersion` (app schema at export, informational), `currency`, and the
  authoritative fact tables — accounts, transactions (with transfer links and
  split children), budget assignments. Money is exact minor-unit strings. **No
  derived values** (balances, net worth, budget remaining) are stored — they are
  recomputed after restore by the domain engines.

- **Validation**: `validateBackup(data)` (also run before every restore) rejects
  malformed structure, unknown/future format versions, bad enums, invalid
  Money/date/month, transactions referencing unknown accounts, split sets that
  do not reconcile to the parent, transfer ids with ≠ 2 legs / same-account /
  non-zero net, and duplicate ids.

- **Restore semantics — REPLACE**. Restore is safe: it validates fully, then
  clears (children before adults, FK-safe) and re-populates inside **one**
  transaction. If validation or application fails, the existing user database is
  left untouched. Tests cover malformed input, wrong version, and restore into an
  already-populated store (proving replace).

- Rebuild: after restore, the app reload-account/ledger/budget from the store;
  tests prove the hit numbers are identical to the pre-persistence acceptance
  dataset (see §9).

---

## 6. Storage capability / durability

`store.status()` returns `StorageStatus` — the three facts your UI will need,
**kept honestly distinct**:

- **backend** (`opfs-sahpool` / `opfs` / `file` / `memory` / `unavailable`);
- **capability** — `opfsSupported`, `secureContext`, `workerSupported`,
  `persistentGranted` (true/false/unknown), `persistAvailable`,
  quota/usage when available;
- **durability** — `durable` | `best_effort` | `unavailable` | `unknown`.

Critical consumer-facing rule: **OPFS working ≠ safe from eviction.** A
`opfs-sahpool` backend classifies as `durable` only when
`navigator.storage.persisted()` is granted; otherwise `best_effort`; a `memory`
backend is `best_effort` (transient by design); an unavailable backend is
`unavailable`. Private/incognito is reported as a best-effort
`unknown`/`likely`/`unlikely` signal — never a guarantee.

`requestPersistentStorage()` invokes `navigator.storage.persist()` explicitly,
returns the result or `null`; the Store never auto-asks at startup — the slice
UI decides when to call it.

---

## 7. Worker architecture

- SQL runs in a dedicated **Web Worker** (OPFS requires one; also keeps SQLite
  off the main thread). The main thread and worker talk typed JSON
  `{ id, op, value/error, code }` `request`/`response` messages executed strictly
  FIFO on a single `oo1` DB handle, so `BEGIN → writes → COMMIT` runs in order.
- The application **never sends raw SQL** — it calls domain-oriented Store
  methods; SQL is internal to the worker/adapters.
- **Structured cross-boundary errors** (§27): the worker classifies failures
  into `WORKER_INIT_FAILED` / `WORKER_UNSUPPORTED_ENVIRONMENT` /
  `WORKER_MIGRATION_FAILED` / `WORKER_CONSTRAINT_VIOLATION` /
  `WORKER_INVALID_INPUT` / `WORKER_PERSISTENCE_FAILED` / `WORKER_CLOSED`, and the
  client reconstructs the matching typed `PersistenceError` subclass — the
  application switches on `.code`, never on raw message strings.

---

## 8. Browser durability (real reload)

Refactored to use the **production Store** API. `e2e/persistence-reload.spec.ts`
(Chromium against the production build served by `vite preview`) loads
`/?seed=1`, writes the marker through `createBrowserStore`, then re-opens the
same origin (fresh JS context/worker) and verifies the marker and the exact
`500000`-minor-unit checking balance survived:

```
[browser] OPFS reload-durability OK via backend 'opfs-sahpool'
```

This is not a unit test — it proves the production Store + OPFS backend in a
real browser, and that the emitted worker chunk + `sqlite3.wasm` + async-asset
URLs all bundle correctly for static/Vercel hosting.

---

## 9. Verification

| Gate | Result |
|---|---|
| `npm run typecheck` | 0 errors (strict, exact-optional, verbatim, noUnused…) |
| `npm test` (vitest) | **305 tests · 0 failures** (266 inherited spike/domain tests untouched + 39 new Store tests) |
| `npm run build` | production build succeeds → `dist/`; `sqlite3.wasm` + bundled worker chunk emitted |
| `npm run test:e2e` | Playwright reload-durability passes with the production Store |

No existing test was weakened or removed.

---

## 10. Spike code — removed / retained

- **Retained as production engine:** `connection`, `int64`, `errors`, `schema`,
  `migrations`, `oo1-connection`, `node/open-node`, `browser/*` (worker/client).
- **Removed in #67:** `sqlite-repos.ts` (`SqlitePersistenceStore`), `open.ts`,
  `backup.ts`; the barrel now exports only the still-used `INT64_MAX`.
  [Coverage mapping](PERSISTENCE_SPIKE_COVERAGE.md) records each removed or
  ported test and its production equivalent.
- **Retained as dev-only diagnostic harness:** `src/spike/` (isolated entry;
  not linked from production nav).
- **Not used by the app:** the retained diagnostic harness, Playwright fixtures
  and test helpers. The spike initializers and Store were deleted in #67.

## 11. Risks (remaining, material)

1. **Eviction / lifetime persistence** — unchanged by this stage; OPFS may be
   evicted. Mitigation: `persist()` can reduce risk; **backup/export is the real
   safety net** and is MVP-adjacent (designed now, built as a screen later).
2. **`opfs-sahpool` is single-tab** — no multi-tab DB concurrency. The app must
   surface a clear error if the SQLite layer reports a concurrent open. Multi-tab
   needs the `opfs` VFS + COOP/COEP (a follow-on, not MVP).
3. **Browser baseline** — Chromium ≥ 108, Firefox ≥ 111, Safari/iPad ≥ 16.4,
   always over HTTPS/localhost (OPFS requires a secure context + worker).
4. **Private/incognito** — durability is reduced or undefined; detection is
   best-effort and the store reports `unknown`/`likely` honestly.
5. **No encryption at rest** beyond what the browser/OS provide — documented,
   not a blocker.
6. **Raw node-WASM is in-memory only** — unit tests cannot prove on-disk
   durability; the Playwright reload test is the durability evidence.
7. **SQLite-WASM upstream API churn** — `sqlite3Worker1Promiser` was deprecated
   in 2026-04; we use our own worker, but future library changes should be
   watched.

---

## 12. Next steps (exact next task — NOT begun)

**Build order recommendation (summary):**

1. **Savings Goals domain** (deep benefit: builds on Money available and the
   production store present) — my preference for the immediate next task,
   unless the store work surfaces a stronger reason to stand UI up earlier.
2. Then **design-system + application shell** so the goals/ledger/budget
   surfaces have a place to render.
3. Then **transaction-management UI** (the first real screen over the Store).

Nothing here begins goals, dashboards, design-system screens, charts,
projections, AI, cloud sync, or authentication. This stage is complete —
persistence is a stable, tested, production boundary that preserves Money /
Ledger / Budget semantics end to end and still passes a real OPFS reload.
