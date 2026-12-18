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
import { observeWrites } from './write-observer';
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
import type { RecurringItemRepository } from './recurring-repository';
import type { TransactionAttachmentRepository } from './attachment-repository';
import type { OwedItemRepository } from './owed-repository';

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
  /** Repeating bills (issue 130): schedules, never ledger facts. */
  readonly recurringItems: RecurringItemRepository;
  /** Each transaction's own note and receipt photo (schema v11). */
  readonly transactionAttachments: TransactionAttachmentRepository;
  readonly owedItems: OwedItemRepository;

  /**
   * Run `fn` inside a single SQLite transaction (atomic multi-record writes).
   *
   * `fn` receives `tx`: the repositories bound to this transaction. Only
   * writes made through `tx` belong to it. This Store's own repositories are
   * independent operations that wait until the transaction has ended, so `fn`
   * must not await them.
   */
  transaction<T>(fn: (tx: TransactionStore) => Promise<T>): Promise<T>;
  /** `PRAGMA integrity_check` report ('' when clean). */
  integrity(): Promise<string>;

  /** Current storage capability + durability status (for future UI). */
  status(): Promise<StorageStatus>;
  /** Explicit request for persistent storage (never auto-invoked at startup). */
  requestPersistentStorage(): Promise<boolean | null>;

  /**
   * Subscribe to "data may have changed": called after every committed write
   * through this Store (including a restore). Returns an unsubscribe function.
   */
  onChange(listener: () => void): () => void;

  backup: {
    /** Export the full authoritative dataset (no derived values), read in one transaction. */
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
  /** Called once the connection has closed (or failed to), e.g. to release the tab lock. */
  readonly onClosed?: () => void | Promise<void>;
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
  readonly recurringItems: RecurringItemRepository;
  readonly transactionAttachments: TransactionAttachmentRepository;
  readonly owedItems: OwedItemRepository;

  private readonly conn: SqliteConnection;
  private closed = false;
  private readonly changeListeners = new Set<() => void>();

  constructor(
    rawConnection: SqliteConnection,
    schemaVersion: number,
    private readonly onClosed?: () => void | Promise<void>,
  ) {
    const connection = observeWrites(rawConnection, () => {
      for (const listener of [...this.changeListeners]) {
        try {
          listener();
        } catch {
          /* a listener's failure must not fail the write that already committed */
        }
      }
    });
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
    this.recurringItems = repos.recurringItems;
    this.transactionAttachments = repos.transactionAttachments;
    this.owedItems = repos.owedItems;
  }

  private assertOpen(): void {
    if (this.closed) {
      throw new InvalidStoreStateError('this store has been closed');
    }
  }

  transaction<T>(fn: (tx: TransactionStore) => Promise<T>): Promise<T> {
    this.assertOpen();
    // A transaction admitted while the store was open runs to completion:
    // close() waits for it (and hands the database to another tab only after),
    // so it commits or rolls back whole instead of failing midway. Its handle
    // expires when it ends.
    return this.conn.transaction((tx) => fn(createRepositorySet(tx, () => undefined)));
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

  onChange(listener: () => void): () => void {
    this.changeListeners.add(listener);
    return () => {
      this.changeListeners.delete(listener);
    };
  }

  // Exports read inside one transaction, so a write that lands mid-export can
  // never produce a snapshot mixing before and after (sync uploads these).
  backup = {
    export: (meta?: { readonly created?: string }): Promise<BackupData> =>
      this.transaction((tx) =>
        exportBackup(tx.accounts, tx.transactions, tx.budgetAssignments, this.schemaVersion, meta, tx.goals, tx.goalContributions, tx.importBatches, tx.categories, tx.categorizationRules, tx.categorizationProvenance, tx.holdings, tx.holdingPrices, tx.planScenarios, tx.recurringItems, tx.transactionAttachments, tx.owedItems)),
    exportJSON: (meta?: { readonly created?: string }): Promise<string> =>
      this.transaction((tx) =>
        exportBackupJSON(tx.accounts, tx.transactions, tx.budgetAssignments, this.schemaVersion, meta, tx.goals, tx.goalContributions, tx.importBatches, tx.categories, tx.categorizationRules, tx.categorizationProvenance, tx.holdings, tx.holdingPrices, tx.planScenarios, tx.recurringItems, tx.transactionAttachments, tx.owedItems)),
    validate: (data: unknown): BackupData => validateBackup(data),
    restore: (data: unknown): Promise<void> =>
      restoreBackup(this.conn, this.accounts, this.transactions, this.budgetAssignments, data, this.goals, this.goalContributions, this.importBatches, this.categories, this.categorizationRules, this.categorizationProvenance, this.holdings, this.planScenarios, this.recurringItems, this.transactionAttachments, this.owedItems),
    restoreJSON: (json: string): Promise<void> =>
      restoreBackupJSON(this.conn, this.accounts, this.transactions, this.budgetAssignments, json, this.goals, this.goalContributions, this.importBatches, this.categories, this.categorizationRules, this.categorizationProvenance, this.holdings, this.planScenarios, this.recurringItems, this.transactionAttachments, this.owedItems),
  };

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    try {
      await this.conn.close();
    } finally {
      await this.onClosed?.();
    }
  }
}

/**
 * Initialize a raw SQLite connection into a ready {@link Store}: enable FK
 * enforcement, run migrations, and wrap in the repository/backup aggregate.
 * Returns the store and the schema version it migrated to.
 */
export async function createStore(options: StoreOptions): Promise<Store> {
  const { connection, onClosed } = options;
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
  await repairTransactionCurrencies(conn);
  await repairImportBatchCounters(conn);
  return new SqliteStore(conn, schemaVersion, onClosed);
}

/**
 * Before the transaction form parsed amounts in the selected account's
 * currency, it labelled every entered amount with the default currency (USD).
 * The amount was typed for that account, so only the label is wrong; relabel
 * such rows to their account's currency. The ledger refuses to load a
 * mismatched row, which would otherwise keep every ledger page from loading.
 * Repository writes now reject the mismatch, so this finds nothing once run.
 */
export async function repairTransactionCurrencies(conn: SqliteConnection): Promise<void> {
  await conn.run(
    `UPDATE transactions
     SET currency = (SELECT a.currency FROM accounts a WHERE a.id = transactions.account_id)
     WHERE currency <> (SELECT a.currency FROM accounts a WHERE a.id = transactions.account_id)`,
  );
}

/**
 * An import batch's `accepted_count` / `accepted_total_cents` describe the rows
 * it owns, so they are derived: recompute them from `import_rows` joined to
 * `transactions`. Versions before this one let deleting an imported
 * transaction leave them stale, which made backups, sync snapshots and import
 * undo refuse the batch. One write; only batches whose stored values differ are
 * touched, so a correct database is left alone and re-running it is a no-op.
 */
export async function repairImportBatchCounters(conn: SqliteConnection): Promise<void> {
  const count = '(SELECT COUNT(*) FROM import_rows r WHERE r.batch_id = import_batches.id)';
  const total =
    '(SELECT COALESCE(SUM(t.amount_cents), 0) FROM import_rows r JOIN transactions t ON t.id = r.transaction_id WHERE r.batch_id = import_batches.id)';
  await conn.transaction(async (tx) => {
    await tx.run(
      `UPDATE import_batches SET accepted_count = ${count}, accepted_total_cents = ${total}
       WHERE accepted_count <> ${count} OR accepted_total_cents <> ${total}`,
    );
  });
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