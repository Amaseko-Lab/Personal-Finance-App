# PERSISTENCE_SPIKE_REPORT.md — SQLite-WASM + OPFS Feasibility

**Historical report:** the results below describe Stage 1F. The production
Store replaced the spike in Stage 2. On 2026-10-14 (#67), the unused
`src/persistence/sqlite-repos.ts`, `open.ts` and `backup.ts` were deleted.
Current repositories/factories/backup live in `src/store`; the low-level
connection, migrations and browser worker remain in `src/persistence`.
Unique coverage was ported and duplicate tests mapped to production equivalents
before removal: [per-test mapping](PERSISTENCE_SPIKE_COVERAGE.md). Schema v8,
backup format 4 and financial behavior are unchanged by the cleanup. Browser
reload and timing results below are historical, not new verification.

> Stage 1F · Persistence spike (Phase 8). Validates whether **SQLite-WASM +
> OPFS** is a safe and practical local-first persistence foundation for Meridian.
> This is a **validation spike**, not the final persistence architecture. It
> proves — with real code, tests, and a real browser reload — that the approach
> is worth adopting behind the repository seam, and records the constraints that
> must be accepted.

**Testing posture note:** all persistence logic is exercised twice — under Vitest
(Node, in-memory) for deterministic unit coverage, and in a real Chromium browser
(Playwright against the production build) for the OPFS durability proof that unit
tests cannot provide (§10). The two share one `SqliteConnection` seam.

---

## 1. SQLite implementation selected

**`@sqlite.org/sqlite-wasm` v3.53.0-build1** — the **official SQLite WASM
distribution**, wrapped by the sqlite-wasm project and published to npm. It is
used directly (no ORM, no query-builder), via two thin layers:

- `Oo1SqliteConnection` (`src/persistence/sqlite/oo1-connection.ts`) — adapts the
  library's `sqlite3.oo1.Database` to our own `SqliteConnection` seam.
- The former repository layer (`src/persistence/sqlite-repos.ts`, deleted in
  #67) mapped `SqliteConnection` to domain records. The current layer is
  `src/store/repositories.ts`.

### Why this one (alternatives evaluated)

| Option | Verdict | Reason |
|--------|---------|--------|
| **`@sqlite.org/sqlite-wasm` (chosen)** | ✅ | Official build; Apache-2.0; zero runtime deps; actively maintained; full OPFS VFS support; clean `oo1` + worker APIs; Node + browser builds; great Vitest compat; exact `bigint` `INTEGER` round-trip (verified in the spike). |
| **wa-sqlite** | ⚠️ looked at, not needed | Credible minimal wrapper with pluggable VFS and a `OPFSCoopSyncVFS`; would work, but the official build already covers every spike goal and preserves the "official SQLite" default the brief prefers. No practical advantage for the MVP. |
| **@sql.js** | ✗ | In-memory only — no OPFS persistence. Not a durable store. |
| **absurd-sql** | ✗ | IndexedDB-backed, not OPFS; bespoke; unmaintained. |
| **PGlite / other embedded Wraps** | ✗ | Postgres-flavored, not SQLite; heavier; not the designated canonical store. |

Only one SQLite library was added (the official one).

### Bundle / footprint

Production build emits a **864 kB** `sqlite3.wasm` (405 kB gzip) plus the bundled
worker chunk and the OPFS async-proxy (only used by the `opfs` VFS). The WASM is
served separately and loaded async — a one-time cost, cached by the browser.

---

## 2. OPFS result

**Works.** Proven in a real Chromium browser against the production build:
`OPFS reload-durability OK via backend 'opfs-sahpool'`.

- **Worker requirement:** OPFS **requires a Web Worker** — `createSyncAccessHandle`
  and the OPFS VFSes are only available in worker contexts. SQL is therefore run
  on a dedicated worker (`src/persistence/browser/db.worker.js`), which also keeps
  the DB off the main UI thread (§11). We intentionally did **not** build a heavy
  worker-RPC framework — a tiny, serialized message protocol over `postMessage`.
- **Backend actually used:** `opfs-sahpool` (the “OPFS SharedAccessHandle pool”
  VFS). It needs **no COOP/COEP headers**, **no `SharedArrayBuffer`**, and **no
  async-proxy sub-worker**, and supports Safari ≥ 16.4. Trade-off: it is
  **single-tab** (one connection at a time). See §4.
- The default `opfs` VFS (multi-tab concurrency) is also supported by the worker
  when the document is cross-origin isolated (`globalThis.crossOriginIsolated`),
  and the build emits the async-proxy it needs — but it requires COOP/COEP (§4).
- **Browser support limitations:** Safari **< 17** is incompatible with the `opfs`
  VFS; `opfs-sahpool` covers Safari 16.4+. OPFS itself requires a secure context
  (HTTP**S** or localhost) — a plain-HTTP non-localhost deploy won't persist.

---

## 3. Vercel requirements

For the **`opfs-sahpool` backend (MVP default): NO special headers and NO
cross-origin isolation are required.** The static production build (worker + WASM
as separate assets) deploys to Vercel as-is. This was validated by building to
`dist/` and serving it for the browser test.

For the **`opfs` VFS (optional multi-tab)** you must serve these headers (Vercel
`vercel.json`) and accept that COEP affects how cross-origin resources load (a real
architectural risk the brief asked us to flag):

```jsonc
// vercel.json (ONLY needed if you choose the `opfs` VFS over `opfs-sahpool`)
{
  "headers": [
    {
      "source": "/(.*)",
      "headers": [
        { "key": "Cross-Origin-Opener-Policy", "value": "same-origin" },
        { "key": "Cross-Origin-Embedder-Policy", "value": "require-corp" }
      ]
    }
  ]
}
```

Static-asset rules: **none special.** Vite emits `dist/assets/*.js`,
`*.wasm`, and the worker chunk; Vercel serves them with correct MIME from the
`dist/` output. The `.wasm` must be served with `application/wasm` (Vercel does).

> **Vite-specific finding (important):** the SQLite worker must be authored as a
> **`.js` worker imported via Vite's `?worker` suffix**, and the `sqlite3.wasm`
> imported via `?url` and handed to the engine through `locateFile`. Two build
> traps were hit and fixed:
> 1. a **`.ts`-suffixed worker chunk is served with the wrong MIME type**
>    (`video/mp2t` on `vite preview`/static hosts), which breaks module workers;
> 2. the WASM is **not auto-emitted** — it must be imported as an asset.
> These fixes are required to keep the persistence worker bundling working in
> production.

---

## 4. Worker strategy

- **Chosen:** a dedicated Web Worker hosts the entire SQLite-WASM engine, so no
  SQL runs on the UI thread (§11). OPFS requires a worker anyway.
- **Why this shape:** simplest correct design that shares one `SqliteConnection`
  interface with the Node test backend. The worker is a thin serialized RPC
  (`open/exec/all/get/run/runMany/userVersion/setUserVersion/integrityCheck/
  close`); no over-engineered framework.
- **Ordering:** all ops are executed strictly FIFO on the worker's single DB
  handle, so a client's `BEGIN → writes → COMMIT` sequence runs in order. Nested
  transactions use savepoints (called the same way the Node backend does).
- **Error propagation:** the worker returns `{ id, ok:false, error }` and the main
  thread re-throws; a worker crash surfaces as a rejected promise. A failed
  `open` reports `backend:'unavailable'`.
- **Limitation:** single worker → single DB connection (fine for local-first
  single-tab MVP; the `opfs` VFS + COOP/COEP is the multi-tab upgrade path).

---

## 5. Schema

Provisional, covering exactly the current domain (§6 spike brief). Key tables and
constraints:

| Table | Columns (key fields) | Constraints |
|-------|----------------------|-------------|
| `accounts` | `id`, `name`, `type`, `currency` | `id` PK; `type` CHECK (6 known types) |
| `transactions` | `id`, `account_id`, `date`, `amount_cents`, `currency`, `status`, `kind`, `category_id`, `transfer_id`, `memo`, (+v2 `import_row_id`) | `id` PK; `account_id` → accounts ON DELETE CASCADE; `status`/`kind` CHECK |
| `transaction_splits` | `transaction_id`, `idx`, `category_id`, `amount_cents` | PK `(transaction_id, idx)`; → transactions cascade |
| `budget_assignments` | `category_id`, `month`, `assigned_cents`, `currency`, `rollover` | PK `(category_id, month)`; `rollover` CHECK |

Indexes (explanation): `transactions(account_id)` — the per-account lookup our
load uses; `transactions(date)` — date-ordered ledger reconstruction; 
`transactions(transfer_id)` — re-linking transfer pairs; `transaction_splits
(transaction_id)` — split lookup when materializing; `budget_assignments(month)` —
monthly budget iteration. Each maps to a query this spike actually runs; no
speculative indexes.

Foreign keys are **enabled explicitly** per-connection (`PRAGMA foreign_keys =
ON`) because SQLite (and the WASM build) default them off. They are defense-in-depth
behind the authoritative domain. The transfer relationship is stored as two linked
legs sharing a `transfer_id` (no separate table) — matching the domain model.

---

## 6. Money storage

**Option A — SQLite `INTEGER`, validated at the adapter boundary.** Minor units
are stored as a signed 64-bit `INTEGER`, and any `bigint` outside that range is
**rejected** (throws `MoneyOutOfRangeError`), never truncated, never coerced to
`number`.

**Why A over B (decimal text):** the driver round-trips `INTEGER` columns exactly
as JS `bigint` across the whole signed-64-bit range (positive, negative, above
2^53 — verified in the spike probe), so Option A loses nothing; it also gives
native sorting/aggregation/indexing, a smaller, clearer schema, simpler
migrations, and matches `DATABASE.md`'s `amount_cents INTEGER`. Option B (TEXT)
would only matter for values *beyond* 64-bit, which the MVP cannot hit; it stays
documented in `FINANCIAL_ENGINE.md` as the escape hatch. `bigint` is never turned
into a JS `number`; reading reconstructs `Money.fromMinorUnits(bigint, currency)`.

Round-trip tests prove exact equality, including at `INT64_MAX`.

---

## 7. Round-trip proof (§8/§9)

The acceptance dataset (§9) — Checking $0 · Salary +$5,000 · Groceries −$150 ·
Transfer −$1,000/+$1,000 · Split −$100 → $60/$40 — plus one budget assignment per
rollover policy, was persisted and reloaded. After reload, the **same `Ledger` and
`Budget` derivation produced byte-identical values** (all asserted in
`acceptance-roundtrip.test.ts`):

| Metric | Expected |
|--------|----------|
| Checking | $3,750 ✓ |
| Savings | $1,000 ✓ |
| Net worth | $4,750 ✓ |
| Ordinary income | $5,000 ✓ |
| Ordinary spending | $250 ✓ |
| Groceries / Dining / Entertainment | $150 / $60 / $40 ✓ |
| Transfer outflow/inflow (not income/spending) | $1,000 / $1,000 ✓ |
| Budget `spent`/`remaining` for all four categories | identical before/after ✓ |

An extended §8 dataset (income, expense, **pending**, **cleared**, **opening
balance**, linked transfer, split) also round-trips every type exactly, and pending
is still excluded from cleared/authoritative reporting after reload. Persistence
creates **no alternate financial semantics**.

---

## 8. Reload proof (§10)

Proven **in a real browser** (`e2e/persistence-reload.spec.ts`, Chromium, against
the production `dist/` build served by `vite preview`):

1. load `/?seed=1` → opens OPFS, writes a known marker record (+$5,000 income);
2. re-open the same origin (fresh JS context + fresh worker) → reopens the **same
   OPFS file**;
3. asserts the marker is present and the exact checking balance (`500000` minor
   units) survived.

Result: **pass** — `OPFS reload-durability OK via backend 'opfs-sahpool'`.
Unit tests alone cannot prove OPFS durability, which is exactly why this browser
test exists.

---

## 9. Migration proof (§12/§13)

Schema versioning uses **`PRAGMA user_version`**. `SCHEMA_VERSION = 2`. Tests
(`migration.test.ts`):

- V1 database → `openPersistence` migrates to V2 exactly once; **data survives**;
  the V2 column (`transactions.import_row_id`) appears; `user_version` becomes 2.
- Opening a V2 database does **not** re-run V1 (run-once; second `runMigrations`
  is a no-op — proven, because re-running V2's `ALTER` would collide and throw).
- **Migration failure**: each migration runs inside its own transaction and bumps
  `user_version` only *after* success. A simulated failure (column already exists)
  throws `MigrationError` and **leaves the DB openable at its prior version** —
  never half-applied. A DB stamped newer than this build is refused (no silent
  downgrade).

**Failure rule (documented):** a failed migration rolls back and keeps the prior
version openable; the app must surface the error and refuse to operate on an
unversioned DB, guiding the user to restore from backup. Destructive
/data-altering migrations (a future release) must require an explicit backup first.

---

## 10. Export / restore (§14–§16)

**Historical logical JSON backup** (former `src/persistence/backup.ts`, deleted
in #67; current implementation: `src/store/backup.ts`), explicitly versioned:

```jsonc
{
  "formatVersion": 1,     // backup-file format, versioned independently
  "schemaVersion": 2,     // app schema at export (informational)
  "currency": "USD",
  "created": "…",         // metadata only
  "accounts": [ … ],
  "transactions": [ … ],  // includes transfers (transferId) + splits
  "budgetAssignments": [ … ]
}
```

Money is serialized via `Money.toJSON()` (exact integer minor-unit **string** +
currency) — no precision loss, no dependence on formatted currency. Restore
clears and repopulates **atomically** (one transaction; children cleared before
parents for FK order) and re-runs migrations to the current schema. Tests prove:
export → fresh/empty store → restore → identical `Ledger`/`Budget` results; exact
Money preserved through the JSON string form; and garbage / wrong-format-version
backups are rejected (`BackupError`). A full **raw-database** or CSV export was
deferred (logical JSON is the complete backup format for the spike).

---

## 11. Atomicity (§21)

Verified at Stage 1F (former `atomicity.test.ts` + restore/`saveMany`;
current coverage: `src/test/store/store.test.ts` and
`src/test/store/restore-recovery.test.ts`):
- an internal transfer's two **legs commit atomically** simulator — a failure
  after the first leg rolls back the whole transfer (no orphaned leg);
- a **split's parent + children** commit atomically — a mid-write failure removes
  both;
- restore's nested write (saveMany inside the restore transaction) is handled
  via **savepoints**, so "a transaction within a transaction" does not deadlock.

---

## 12. Relational integrity & constraints (§22/§23)

Tested: foreign-key enforcement rejects a transaction referencing an unknown
account; the `(category_id, month)` primary key rejects a raw duplicate; the
`rollover` CHECK rejects an unknown policy; deleting an account cascades its
transactions/splits. `PRAGMA integrity_check` is verified clean on a fresh store.

**Corruption posture (§20):** `integrity_check` is available via
`store.integrity()` and is cheap enough to run at startup or manually, but we
would NOT run it on every hot path. MVP strategy: on open failure or a failed
`integrity_check`, surface a clear restore path (backup), offer to export the
readable subset, and only then reset. Backup/export is the user's real safety net
against eviction/corruption — storage is not a backup.

---

## 13. Browser compatibility

| Browser | OPFS | Worker | MVP persistence | Notes |
|---------|:----:|:------:|:---------------:|-------|
| Chromium desktop (≥108) | ✅ | ✅ | ✅ Concurrent-OS-sync | Proven by e2e in this spike. `opfs-sahpool` works. |
| Edge desktop (Chromium) | ✅ | ✅ | ✅ | Same engine as Chrome. |
| Firefox desktop (≥111) | ✅ | ✅ | ✅ (test recommended) | OPFS supported; `opfs-sahpool` single-tab; Firefox storage quirks historically warrant a hand-check. |
| Safari desktop (≥16.4) | ✅ | ✅ | ✅ (test recommended) | `opfs-sahpool` works on 16.4+; **Safari < 17 cannot use the `opfs` VFS**. |
| Chromium-based mobile | ✅ | ✅ | ✅ | Secure-context + worker required; check private-mode. |
| Safari iOS (≥16.4) | ✅ | ✅ | ✅ (test recommended) | Sync access handles in workers; private-mode caveats below. |

**Baseline for MVP (if adopted):** Chromium-family desktop & mobile, Firefox ≥
111, Safari/Safari-iOS ≥ 16.4 — all over **HTTPS (or localhost)**, with OPFS +
Web Worker available.

**Private/incognito (§18):** OPFS exists but may be **ephemeral / evicted on
close** in private modes (Firefox and Safari treat private storage as
non-durable; Chrome private keeps it for the session). The app must detect
reduced durability and warn; **the user must never unknowingly use non-durable
storage** (see §14).

---

## 14. OPFS-unavailable & eviction (§17–§19)

- **OPFS unavailable:** the worker reports `backend:'unavailable'`; the app must
  then **refuse to initialize durable local persistence** (or explicitly enter a
  labeled in-memory mode), never silently fall back to a non-durable store. The
  spike detects this and refuses.
- **Eviction:** browser-managed storage can be evicted; we promise nothing better.
  The app should call `navigator.storage.persist()` (best-effort) and read
  `navigator.storage.persisted()` / `navigator.storage.estimate()` to inform the
  user. **Recommended:** request persistent-storage permission at first
  meaningful save, and treat **backup/export as the primary safety net** (a small,
  primary export UI is MVP-adjacent — designed now, built later).
- The storage is **local only**; nothing is sent to the network. Browser-local
  storage is **not encrypted at rest** beyond what the browser/OS provide — we do
  not claim encryption (none is implemented in the spike).

---

## 15. Performance sanity (§25)

Environment: Node-WASM `@sqlite.org/sqlite-wasm`, in-memory DB. 10,000
transactions (income/expense/transfer-pairs/splits, 12 months):

| Operation | Time |
|-----------|-----:|
| Bulk insert (one atomic transaction) | ~450 ms |
| Load / query (all transactions incl. splits) | ~125 ms |
| **Ledger reconstruction** (authoritative derivation) | **~10 ms** |

Indicates the architecture is not remotely near a practical limit; OPFS disk I/O
in-browser will be slower than in-memory but well within MVP budget (the 200 ms
engine-rebuild hypothesis in PRODUCT.md is comfortably met). No premature
caching/indexing added.

---

## 16. Risks discovered (real findings)

1. **Vite/static-hosting worker+MIME traps** (resolved): a `.ts` worker chunk is
   served with the wrong MIME and breaks module workers on static hosts; and the
   `sqlite3.wasm` must be imported as an asset (`?url`) and located via
   `locateFile`. Both fixed and must be preserved in production.
2. **`opfs-sahpool` is single-tab** — no multi-tab DB concurrency. Fine for
   local-first single-window MVP; multi-tab needs the `opfs` VFS + COOP/COEP (an
   architectural coupling to cross-origin isolation worth flagging).
3. **Safari < 17 / `opfs` VFS incompatibility** and **OPFS requires a secure
   context + worker** — constrains minimum-browser baseline and hosting.
4. **Private/incognito durability** is reduced/undefined — needs user-visible
   detection and refusal/warning.
5. **Storage eviction** is real; backup/export must be the safety net, not the
   storage layer.
6. **Node-WASM is in-memory only** (no OS-file VFS in `@sqlite.org/sqlite-wasm`
   Node build) — unit tests can't prove on-disk durability; the browser test is
   the durability evidence.
7. **No encryption at rest** beyond the browser/OS — documented, not a blocker.
8. `sqlite3Worker1Promiser` (the official wrapped-worker RPC) is **deprecated as
   of 2026-04-15**; we avoided it with our own tiny worker, but future library
   versions may change APIs.

---

## 17. Recommendation

### ADOPT WITH CONSTRAINTS

**SQLite-WASM + OPFS is suitable for the MVP's canonical local store.** It is
real, durable (proven across a browser reload), exact for money (`bigint` ↔ 64-bit
`INTEGER`), transactional, FK-enforced, migrateable, exportable/restorable, and
performs far beyond needs. The repository seam held — the domain never touched
SQLite/OPFS, and no domain model was changed to fit SQL.

The **constraints to accept** are:
- **Browser baseline:** Chromium ≥ 108, Firefox ≥ 111, Safari/Safari-iOS ≥ 16.4,
  always over HTTPS/localhost, with Web Workers available.
- **Single-tab by default** (`opfs-sahpool`); multi-tab requires COOP/COEP + the
  `opfs` VFS (documented; treat as a follow-on, not MVP).
- **Private/incognito and eviction:** detect, warn, refuse non-durable storage,
  and make **backup/export the primary safety net** (request
  `navigator.storage.persist()`, MVP-adjacent export UI).
- **Build discipline:** keep the worker `.js`-authored + `?worker`-imported and the
  WASM `?url`-imported so it keeps bundling for Vercel.
- **No encryption at rest** is provided by the browser beyond what the OS/browser
  give; acceptable for MVP but documented.

There is no evidence to **REJECT**; the alternative (IndexedDB) would be a
downgrade in query capability, exactness, and future sync-ability, and the
documented IndexedDB/OPFS factors did not surface anything that makes OPFS
unsafe. (IndexedDB stays the documented fallback/adapter if a browser genuinely
lacks OPFS — but the app must not silently degrade.)

---

## 18. Exact next task (NOT begun)

**Recommendation: the production repository implementation.** The spike proves the
architecture; the next step is to turn the spike's repository layer into the
production-backed `Store` the engine interface (`FINANCIAL_ENGINE.md` commands &
queries) was designed around, wire it behind the existing `FakeStore`-style seam,
add the remaining MVP repositories (categories, goals), connect the engine
write path, and build the primary backup/export + private-mode/eviction detection
UX. This de-risks the storage layer first, exactly as Stage 1C's report argued for
running this spike before UI.

The nearest alternatives were considered: **savings goals** (builds on money
available, which benefits from a real store) and **design-system/UI foundation**
(independent of storage). Persistence-first remains the highest-value next step
because the engine is authored against a store that does not yet exist in
production.

*Stopped here. No production persistence, UI, goals, savings, charts, AI, sync, or
later stages were begun.*
