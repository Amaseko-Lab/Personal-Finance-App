/**
 * The production Store — the application-facing persistence boundary.
 *
 * A coherent aggregate of focused repositories (accounts, transactions incl.
 * splits + transfers, budget assignments) plus explicit lifecycle, backup,
 * storage-capability/durability status, and an atomic write boundary.
 *
 * ## Lifecycle
 * A `Store` is `createMemoryStore()` (Node in-memory SQLite, for tests) or
 * `createBrowserStore()` (OPFS via the dedicated worker). Initialization is:
 * verify capabilities → start/connect the DB worker → open the database →
 * enable foreign keys → run migrations → return a usable Store, or throw an
 * explicit failure. There is no partially-initialized global state.
 *
 * ## Backend contract
 * The Store holds a `SqliteConnection` and its own repository + backup set.
 * `close()` releases the connection (and terminates the browser worker).
 * Calling a repository after close throws {@link InvalidStoreStateError}.
 *
 * The application layer never sees SQL, table names, OPFS, workers, WASM or
 * SQLite row shapes — it only receives and sends domain values.
 */

import type { SqliteConnection } from '../persistence/connection';
import { runMigrations } from '../persistence/migrations';
import { InvalidStoreStateError } from '../persistence/errors';
import {
  createRepositorySet,
  type AccountRepository,
  type TransactionRepository,
  type BudgetAssignmentRepository,
  type GoalRepository,
  type GoalContributionRepository,
  type CategoryRepository,
  type CategorizationRuleRepository,
  type CategorizationProvenanceRepository,
  type HoldingRepository,
  type HoldingPriceRepository,
} from './repositories';
import {
  exportBackup,
  exportBackupJSON,
  validateBackup,
  restoreBackup,
  restoreBackupJSON,
  type BackupData,
} from './backup';
import {
  inspectStorage,
  requestPersistentStorage,
  type StorageBackend,
  type StorageStatus,
} from './capability';
import type { ImportBatchRepository } from './import-repository';
import type { PlanScenarioRepository } from './plan-repository';

/** The repositories bound to one open Store transaction (see {@link Store.transaction}). */
export type TransactionStore = ReturnType<typeof createRepositorySet>;

/** The application-facing persistence boundary. */
export interface Store {
  /** Storage backend this store is bound to. */
  readonly backend: StorageBackend;
  /** Human-readable DB identity (filename / path). */
  readonly name: string;
  /** Schema version the database was migrated to on open. */
  readonly schemaVersion: number;

  readonly accounts: AccountRepository;
  readonly transactions: TransactionRepository;
  readonly budgetAssignments: BudgetAssignmentRepository;
  readonly goals: GoalRepository;
  readonly goalContributions: GoalContributionRepository;
  readonly importBatches: ImportBatchRepository;
  readonly categories: CategoryRepository;
  readonly categorizationRules: CategorizationRuleRepository;
  readonly categorizationProvenance: CategorizationProvenanceRepository;
  /** Stage 15 manual investment holdings and dated manual prices. */
  readonly holdings: HoldingRepository;
  readonly holdingPrices: HoldingPriceRepository;
  /** Roadmap Stage 15 planning scenarios (assumptions, never ledger facts). */
  readonly planScenarios: PlanScenarioRepository;

  /**
   * Run `fn` inside a single SQLite transaction (atomic multi-record writes).
   *
   * `fn` receives `tx`: repositories bound to this transaction. Only writes
   * made through `tx` belong to it (RC1 B2). Calls on this Store's own
   * repositories are independent operations that wait until the transaction
   * has ended — they never join it, so they must not be awaited inside `fn`.
   */
  transaction<T>(fn: (tx: TransactionStore) => Promise<T>): Promise<T>;
  /** `PRAGMA integrity_check` report ('' when clean). */
  integrity(): Promise<string>;

  /** Current storage capability + durability status (for future UI). */
  status(): Promise<StorageStatus>;
  /** Explicit request for persistent storage (never auto-invoked at startup). */
  requestPersistentStorage(): Promise<boolean | null>;

  backup: {
    /** Export the full authoritative dataset (no derived values). */
    export(meta?: { readonly created?: string }): Promise<BackupData>;
    exportJSON(meta?: { readonly created?: string }): Promise<string>;
    /** Fully validate an untrusted backup payload; throws {@link BackupError}. */
    validate(data: unknown): BackupData;
    /** Replace the current contents with the (validated) backup, atomically. */
    restore(data: unknown): Promise<void>;
    restoreJSON(json: string): Promise<void>;
  };

  /** Release the connection (terminates the browser worker). */
  close(): Promise<void>;
}

/** Open a connection under schema control and return a configured Store. */
export interface StoreOptions {
  readonly connection: SqliteConnection;
}

class SqliteStore implements Store {
  readonly backend: StorageBackend;
  readonly name: string;
  readonly schemaVersion: number;
  readonly accounts: AccountRepository;
  readonly transactions: TransactionRepository;
  readonly budgetAssignments: BudgetAssignmentRepository;
  readonly goals: GoalRepository;
  readonly goalContributions: GoalContributionRepository;
  readonly importBatches: ImportBatchRepository;
  readonly categories: CategoryRepository;
  readonly categorizationRules: CategorizationRuleRepository;
  readonly categorizationProvenance: CategorizationProvenanceRepository;
  /** Stage 15 manual investment holdings and dated manual prices. */
  readonly holdings: HoldingRepository;
  readonly holdingPrices: HoldingPriceRepository;
  readonly planScenarios: PlanScenarioRepository;

  private readonly conn: SqliteConnection;
  private closed = false;

  constructor(connection: SqliteConnection, schemaVersion: number) {
    this.conn = connection;
    this.schemaVersion = schemaVersion;
    this.name = connection.name;
    // The worker reports 'unavailable' when OPFS is not usable; the Node
    // connection reports 'memory' / 'file'. Normalize to the StorageBackend set.
    this.backend = normalizeBackend(connection.backend);
    const assertOpen = (): void => this.assertOpen();
    const repos = createRepositorySet(connection, assertOpen);
    this.accounts = repos.accounts;
    this.transactions = repos.transactions;
    this.budgetAssignments = repos.budgetAssignments;
    this.goals = repos.goals;
    this.goalContributions = repos.goalContributions;
    this.importBatches = repos.importBatches;
    this.categories = repos.categories;
    this.categorizationRules = repos.categorizationRules;
    this.categorizationProvenance = repos.categorizationProvenance;
    this.holdings = repos.holdings;
    this.holdingPrices = repos.holdingPrices;
    this.planScenarios = repos.planScenarios;
  }

  private assertOpen(): void {
    if (this.closed) {
      throw new InvalidStoreStateError('this store has been closed');
    }
  }

  transaction<T>(fn: (tx: TransactionStore) => Promise<T>): Promise<T> {
    this.assertOpen();
    return this.conn.transaction((tx) => fn(createRepositorySet(tx, () => this.assertOpen())));
  }

  async integrity(): Promise<string> {
    this.assertOpen();
    const report = await this.conn.integrityCheck();
    const lines = report.split('\n').filter((l) => l.trim().length > 0);
    const clean = lines.length === 1 && lines[0]!.trim() === 'ok';
    return clean ? '' : report;
  }

  async status(): Promise<StorageStatus> {
    this.assertOpen();
    return inspectStorage(this.backend);
  }

  requestPersistentStorage(): Promise<boolean | null> {
    return requestPersistentStorage();
  }

  backup = {
    export: (meta?: { readonly created?: string }): Promise<BackupData> =>
      exportBackup(this.accounts, this.transactions, this.budgetAssignments, this.schemaVersion, meta, this.goals, this.goalContributions, this.importBatches, this.categories, this.categorizationRules, this.categorizationProvenance, this.holdings, this.holdingPrices, this.planScenarios),
    exportJSON: (meta?: { readonly created?: string }): Promise<string> =>
      exportBackupJSON(this.accounts, this.transactions, this.budgetAssignments, this.schemaVersion, meta, this.goals, this.goalContributions, this.importBatches, this.categories, this.categorizationRules, this.categorizationProvenance, this.holdings, this.holdingPrices, this.planScenarios),
    validate: (data: unknown): BackupData => validateBackup(data),
    restore: (data: unknown): Promise<void> =>
      restoreBackup(this.conn, this.accounts, this.transactions, this.budgetAssignments, data, this.goals, this.goalContributions, this.importBatches, this.categories, this.categorizationRules, this.categorizationProvenance, this.holdings, this.planScenarios),
    restoreJSON: (json: string): Promise<void> =>
      restoreBackupJSON(this.conn, this.accounts, this.transactions, this.budgetAssignments, json, this.goals, this.goalContributions, this.importBatches, this.categories, this.categorizationRules, this.categorizationProvenance, this.holdings, this.planScenarios),
  };

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.conn.close();
  }
}

/**
 * Initialize a raw SQLite connection into a ready {@link Store}: enable FK
 * enforcement, run migrations, and wrap in the repository/backup aggregate.
 * Returns the store and the schema version it migrated to.
 */
export async function createStore(options: StoreOptions): Promise<Store> {
  const { connection } = options;
  const conn = connection;
  // Foreign keys are off by default per-connection — turn them on explicitly.
  await conn.exec('PRAGMA foreign_keys = ON');
  // WAL is best-effort (no-op on some backends/transient DBs).
  try {
    await conn.exec('PRAGMA journal_mode = WAL');
  } catch {
    /* WAL unavailable (e.g. some OPFS variants) — not fatal. */
  }
  const schemaVersion = await runMigrations(conn);
  return new SqliteStore(conn, schemaVersion);
}

function normalizeBackend(raw: string): StorageBackend {
  switch (raw) {
    case 'opfs':
    case 'opfs-sahpool':
    case 'file':
    case 'memory':
    case 'unavailable':
      return raw as StorageBackend;
    default:
      return 'unavailable';
  }
}