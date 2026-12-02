# Persistence spike removal coverage (#67)

The Stage 1F repository, open and backup implementations were replaced by the
production Store. This mapping was made before deleting their tests. Production
behavior, schema v8, migrations and backup format 4 are unchanged.

Paths below are relative to `src/test/`.

| Original file / test | Production coverage after removal |
|---|---|
| `persistence/acceptance-roundtrip.test.ts`: acceptance balances, income, spending, category totals and every budget field | `store/acceptance.test.ts`: acceptance dataset after export/restore, with the same exact Ledger/Budget assertions |
| Same: every transaction type, exact amounts/currencies, status, split amounts/categories, pending exclusion and transfer reconstruction | `store/store.test.ts`: every-type round-trip (strengthened split and currency checks); `store/acceptance.test.ts`: essential types after restore (strengthened income/spending, assignments and exact record checks) |
| Same: backup to a fresh store, collection counts, exact Money and reconstructed Ledger/Budget | `store/backup.test.ts`: JSON round-trip (strengthened empty-store, restored counts and exact Money checks), plus `store/acceptance.test.ts` |
| `persistence/atomicity.test.ts`: both transfer legs commit | `store/store.test.ts`: createTransfer persists both legs atomically |
| Same: throw after first transfer leg leaves no orphan | `store/store.test.ts`: forced transfer-leg failure rolls back the whole transaction |
| Same: throw after writing split parent/children rolls both back | Ported to `store/store.test.ts`, checking the raw split table as well as the repository |
| Same: split parent/children commit and reconcile | `store/store.test.ts`: create split transaction, exact round-trip and domain rejection of a mis-reconciled split |
| `persistence/backup-format.test.ts`: format/schema/created/currency metadata, exact salary, transfer link and splits | `store/backup.test.ts`: versioned metadata test (strengthened created check) |
| Same: JSON round-trip, five transactions, every exact amount | `store/backup.test.ts`: JSON restore/rebuild test (strengthened counts and exact amounts) |
| Same: invalid JSON and future format rejected | `store/backup.test.ts`: malformed/future inputs rejected without touching existing data |
| Same: populated-store REPLACE removes later writes | `store/backup.test.ts`: replaces an already-populated store; `store/restore-recovery.test.ts`: populated-store replace and mid-write rollback |
| `persistence/constraints.test.ts`: unknown-account rejection | Retained, rewired to production Store; strengthened with direct SQL FK rejection |
| Same: raw duplicate budget natural key rejected | Retained on the production connection |
| Same: raw unknown rollover CHECK rejected | Retained on the production connection |
| Same: signed-int64 max accepted, high/low overflow rejected, transaction and budget overflow leave no writes | `store/store.test.ts`: boundary test strengthened with direct max/high/low checks and budget overflow |
| Same: INT64_MAX exact round-trip | `store/store.test.ts`: zero, negative, INT64_MAX exact round-trip |
| Same: account deletion cascades transactions/splits, leaves unrelated account/leg | Retained, rewired to production Store; strengthened with raw split-table check |
| Same: clean integrity_check | `store/lifecycle.test.ts`: fresh-store integrity; `store/restore-recovery.test.ts`: integrity/status surfaces |
| `persistence/migration.test.ts`: V1 migrates once with data; current schema no-op; failed V2 preserves prior schema; V3 import provenance/FKs/indexes; forced V4 collision rolls back DDL; future DB refused untouched | All six retained, using `createStore` / `runMigrations` on the production connection. Historical data is inserted directly with V1 columns, without an obsolete repository |
| `persistence/migration-chain.test.ts`: ordered migration list; data-bearing DB at each version migrates to current, same schema as fresh, data/FKs/integrity intact, newest features writable and backup restores identically | All nine retained on production Store; direct historical fixture writes and before/after raw fact snapshots replace the spike dependency |
| `persistence/performance.test.ts`: ~10k inserts, full load and Ledger reconstruction under 30s/5s/5s, transfers recovered | Ported unchanged in corpus and thresholds to `store/performance.test.ts`, using `createMemoryStore()` |
| `persistence/spike-fixtures.ts` (helper, no tests) | Deleted duplicate; `store/fixtures.ts` already contains both datasets and production seeding. `persistence/legacy-fixtures.ts` inserts V1-compatible facts solely to build historical migration databases |

No other persistence test imports the removed implementation. Browser worker,
tab-lock, concurrent-transaction and investment migration tests stay in place.
The persistence barrel retains only `INT64_MAX`, its sole remaining import.

Historical Node-WASM performance and browser reload results remain historical
evidence; this cleanup's unit suite does not rerun browser/OPFS durability.
