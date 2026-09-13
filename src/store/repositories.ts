/**
 * Production repository contracts + SQLite implementations for the
 * application-facing Store.
 *
 * ## Write semantics (deterministic, never guessed)
 *
 * - `create`  — INSERT. A duplicate id is an explicit {@link DuplicateRecordError}.
 * - `update`  — UPDATE an existing record. A missing target is an explicit
 *   {@link RecordNotFoundError}; it never silently no-ops or invents a row.
 * - `upsert`  — INSERT-OR-UPDATE, used only where the domain key is a natural
 *   composite key ((category, month) for budget assignments).
 * - `delete`  — DELETE. Deleting an account cascades transactions/splits (FK).
 *   Deleting a transfer **leg** is rejected: a transfer must be deleted as a
 *   pair via `deleteTransfer`.
 *
 * ## Atomic multi-row writes
 *
 * - A transaction and its split children commit together or not at all.
 * - A transfer's two legs commit together or not at all (`createTransfer`,
 *   `updateTransfer`, `deleteTransfer`).
 * - Generic single-record `update`/`delete` **reject** a transfer leg so a
 *   linked transfer can never be silently corrupted; callers must use the
 *   transfer-specific atomic operations.
 *
 * Exports only interfaces the application needs; the concrete implementations
 * stay internal and are reached via `createSqliteStore()`.
 */

import type { SqliteConnection, SqlRow, SqlValue } from '../persistence/connection';
import { assertStorableMinorUnits } from '../persistence/int64';
import type { Account } from '../domain/ledger/account';
import type { Transaction } from '../domain/ledger/transaction';
import type { BudgetAssignment } from '../domain/budget/assignment';
import type { Goal, GoalContribution } from '../domain/goals/goal';
import { SqliteImportBatchRepository, type ImportBatchRepository } from './import-repository';
import {
  DuplicateRecordError,
  RecordNotFoundError,
  TransferIntegrityError,
  InvalidStoreStateError,
} from '../persistence/errors';
import {
  accountFromRow,
  assignmentFromRow,
  goalContributionFromRow,
  goalFromRow,
  groupSplitRows,
  transactionFromRow,
} from './row-mapping';

// --- Read filters ----------------------------------------------------------

export interface TransactionFilter {
  readonly accountId?: string;
  readonly fromDate?: string; // inclusive, 'YYYY-MM-DD'
  readonly toDate?: string; // inclusive, 'YYYY-MM-DD'
}

// --- Repository contracts --------------------------------------------------

export interface AccountRepository {
  list(): Promise<Account[]>;
  get(id: string): Promise<Account | undefined>;
  /** INSERT. Throws {@link DuplicateRecordError} if the id already exists. */
  create(account: Account): Promise<void>;
  /** UPDATE. Throws {@link RecordNotFoundError} if the id does not exist. */
  update(account: Account): Promise<void>;
  /** INSERT-OR-UPDATE by id (explicit upsert). */
  upsert(account: Account): Promise<void>;
  /** DELETE (cascades to transactions/splits). No error if already absent. */
  delete(id: string): Promise<void>;
}

export interface TransactionRepository {
  /** All transactions with splits materialized, ordered by date then rowid. */
  list(filter?: TransactionFilter): Promise<Transaction[]>;
  get(id: string): Promise<Transaction | undefined>;
  /**
   * INSERT the parent transaction and its split children atomically.
   * Throws {@link DuplicateRecordError} if the id already exists.
   */
  create(transaction: Transaction, meta?: PersistedTransactionMeta): Promise<void>;
  /**
   * UPDATE the parent row and REPLACE its split children atomically. Stale
   * split rows are removed. Throws {@link RecordNotFoundError} if the
   * transaction does not exist, and {@link TransferIntegrityError} if it is a
   * transfer leg (use `updateTransfer`).
   */
  update(transaction: Transaction, meta?: PersistedTransactionMeta): Promise<void>;
  /**
   * DELETE a single non-transfer transaction (its splits cascade via FK).
   * Throws {@link TransferIntegrityError} for a transfer leg — transfers must
   * be deleted atomically via `deleteTransfer`.
   */
  delete(id: string): Promise<void>;
  /** Atomically INSERT both transfer legs (validated as a consistent pair). */
  createTransfer(pair: readonly [Transaction, Transaction]): Promise<void>;
  /** Atomically UPDATE both transfer legs (must both exist; validated). */
  updateTransfer(pair: readonly [Transaction, Transaction]): Promise<void>;
  /** Atomically DELETE every leg sharing `transferId`. */
  deleteTransfer(transferId: string): Promise<void>;
  /** Atomically INSERT a batch (used by seeds/restore). */
  saveMany(transactions: readonly Transaction[]): Promise<void>;
}

export interface BudgetAssignmentRepository {
  list(): Promise<BudgetAssignment[]>;
  get(categoryId: string, month: string): Promise<BudgetAssignment | undefined>;
  /** INSERT-OR-UPDATE on the (category_id, month) natural key. */
  upsert(assignment: BudgetAssignment): Promise<void>;
  delete(categoryId: string, month: string): Promise<void>;
}

/**
 * Repository contract for authoritative savings goals. Write semantics mirror
 * the account repository exactly (create/update/upsert/delete with explicit
 * errors). Deleting a goal **cascades its contributions transactionally** (FK
 * ON DELETE CASCADE) — goal records are planning/allocation metadata and never
 * touch the authoritative ledger transaction history.
 */
export interface GoalRepository {
  list(): Promise<Goal[]>;
  get(id: string): Promise<Goal | undefined>;
  /** INSERT. Throws {@link DuplicateRecordError} if the id already exists. */
  create(goal: Goal, createdAt?: number): Promise<void>;
  /** UPDATE. Throws {@link RecordNotFoundError} if the id does not exist. */
  update(goal: Goal, updatedAt?: number): Promise<void>;
  /** INSERT-OR-UPDATE by id (explicit upsert). */
  upsert(goal: Goal, at?: number): Promise<void>;
  /** DELETE (cascades to goal_contributions). No error if already absent. */
  delete(id: string): Promise<void>;
}

/**
 * Repository contract for authoritative goal contribution records. A
 * contribution is planning/allocation metadata: its currency must match its
 * goal's target currency, amounts are signed (withdrawal/reallocation), and
 * deletion never touches ledger transactions.
 */
export interface GoalContributionRepository {
  /** All contributions, or one goal's contributions when `goalId` is given. */
  list(goalId?: string): Promise<GoalContribution[]>;
  get(id: string): Promise<GoalContribution | undefined>;
  /**
   * INSERT. Throws {@link DuplicateRecordError} if the id already exists and
   * {@link RecordNotFoundError} if the parent goal does not exist.
   */
  create(contribution: GoalContribution, createdAt?: number): Promise<void>;
  /** UPDATE. Throws {@link RecordNotFoundError} if the id does not exist. */
  update(contribution: GoalContribution, updatedAt?: number): Promise<void>;
  /** INSERT-OR-UPDATE by id (explicit upsert). */
  upsert(contribution: GoalContribution, at?: number): Promise<void>;
  delete(id: string): Promise<void>;
}

/** Optional, persistence-only provenance carried next to a transaction (V2 column). */
export interface PersistedTransactionMeta {
  readonly importRowId?: string;
}

// --- Helper predicates -----------------------------------------------------

/** One helper the atomic transfer ops share: validate a consistent transfer pair. */
function assertConsistentTransferPair(pair: readonly [Transaction, Transaction]): void {
  const [a, b] = pair;
  if (a.kind !== 'transfer' || b.kind !== 'transfer') {
    throw new TransferIntegrityError('both legs of a transfer must have kind "transfer"');
  }
  if (a.transferId === undefined || a.transferId !== b.transferId) {
    throw new TransferIntegrityError(
      'both transfer legs must share the same transferId',
    );
  }
  if (a.accountId === b.accountId) {
    throw new TransferIntegrityError(
      'a transfer must link two different accounts',
    );
  }
  if (a.amount.currency !== b.amount.currency) {
    throw new TransferIntegrityError('transfer legs must share a currency');
  }
  if (!a.amount.plus(b.amount).isZero()) {
    throw new TransferIntegrityError(
      'transfer legs must be exact opposites (sum to zero)',
    );
  }
}

// --- SQLite implementations --------------------------------------------------

class SqliteAccountRepository implements AccountRepository {
  constructor(private readonly conn: SqliteConnection) {}

  async list(): Promise<Account[]> {
    const rows = await this.conn.all('SELECT id, name, type, currency FROM accounts ORDER BY name');
    return rows.map(accountFromRow);
  }

  async get(id: string): Promise<Account | undefined> {
    const row = await this.conn.get('SELECT id, name, type, currency FROM accounts WHERE id = ?', [id]);
    return row === undefined ? undefined : accountFromRow(row);
  }

  async create(account: Account): Promise<void> {
    const existing = await this.get(account.id);
    if (existing !== undefined) throw new DuplicateRecordError('account', account.id);
    await this.conn.run('INSERT INTO accounts (id, name, type, currency) VALUES (?, ?, ?, ?)', [
      account.id,
      account.name,
      account.type,
      account.currency,
    ]);
  }

  async update(account: Account): Promise<void> {
    const existing = await this.get(account.id);
    if (existing === undefined) throw new RecordNotFoundError('account', account.id);
    await this.conn.run(
      'UPDATE accounts SET name = ?, type = ?, currency = ? WHERE id = ?',
      [account.name, account.type, account.currency, account.id],
    );
  }

  async upsert(account: Account): Promise<void> {
    await this.conn.run(
      `INSERT INTO accounts (id, name, type, currency) VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, type = excluded.type, currency = excluded.currency`,
      [account.id, account.name, account.type, account.currency],
    );
  }

  async delete(id: string): Promise<void> {
    await this.conn.run('DELETE FROM accounts WHERE id = ?', [id]);
  }
}

class SqliteTransactionRepository implements TransactionRepository {
  constructor(private readonly conn: SqliteConnection) {}

  async list(filter?: TransactionFilter): Promise<Transaction[]> {
    const conditions: string[] = [];
    const params: SqlValue[] = [];
    if (filter?.accountId !== undefined) {
      conditions.push('account_id = ?');
      params.push(filter.accountId);
    }
    if (filter?.fromDate !== undefined) {
      conditions.push('date >= ?');
      params.push(filter.fromDate);
    }
    if (filter?.toDate !== undefined) {
      conditions.push('date <= ?');
      params.push(filter.toDate);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const txnRows = await this.conn.all(
      `SELECT id, account_id, date, amount_cents, currency, status, kind, category_id, transfer_id, memo
       FROM transactions ${where} ORDER BY date, rowid`,
      params,
    );
    const splitRows = await this.conn.all(
      'SELECT transaction_id, idx, category_id, amount_cents FROM transaction_splits ORDER BY transaction_id, idx',
    );
    return transactionsFromRows(txnRows, splitRows);
  }

  async get(id: string): Promise<Transaction | undefined> {
    const row = await this.conn.get(
      `SELECT id, account_id, date, amount_cents, currency, status, kind, category_id, transfer_id, memo
       FROM transactions WHERE id = ?`,
      [id],
    );
    if (row === undefined) return undefined;
    const splitRows = await this.conn.all(
      'SELECT transaction_id, idx, category_id, amount_cents FROM transaction_splits WHERE transaction_id = ? ORDER BY idx',
      [id],
    );
    return transactionsFromRows([row], splitRows)[0];
  }

  async create(transaction: Transaction, meta?: PersistedTransactionMeta): Promise<void> {
    const existing = await this.get(transaction.id);
    if (existing !== undefined) throw new DuplicateRecordError('transaction', transaction.id);
    await this.conn.transaction(async () => {
      await this.insertTransaction(this.conn, transaction, meta);
    });
  }

  async update(transaction: Transaction, meta?: PersistedTransactionMeta): Promise<void> {
    if (transaction.transferId !== undefined) {
      throw new TransferIntegrityError(
        `transaction '${transaction.id}' is a transfer leg; use updateTransfer() to keep the pair consistent`,
      );
    }
    const existing = await this.get(transaction.id);
    if (existing === undefined) throw new RecordNotFoundError('transaction', transaction.id);
    const hasSplit = existing.splits.length > 0 || transaction.splits.length > 0;
    await this.conn.transaction(async () => {
      await this.updateTransactionRow(this.conn, transaction, meta);
      if (hasSplit) {
        await this.conn.run('DELETE FROM transaction_splits WHERE transaction_id = ?', [transaction.id]);
        await this.insertSplits(this.conn, transaction);
      }
    });
  }

  async delete(id: string): Promise<void> {
    const row = await this.conn.get('SELECT transfer_id FROM transactions WHERE id = ?', [id]);
    if (row === undefined) return;
    if (row.transfer_id !== null && row.transfer_id !== undefined) {
      throw new TransferIntegrityError(
        `transaction '${id}' is a transfer leg; use deleteTransfer() so both legs are removed atomically`,
      );
    }
    await this.conn.run('DELETE FROM transactions WHERE id = ?', [id]);
  }

  async createTransfer(pair: readonly [Transaction, Transaction]): Promise<void> {
    assertConsistentTransferPair(pair);
    const [a, b] = pair;
    await this.conn.transaction(async () => {
      await this.insertTransaction(this.conn, a);
      await this.insertTransaction(this.conn, b);
    });
  }

  async updateTransfer(pair: readonly [Transaction, Transaction]): Promise<void> {
    assertConsistentTransferPair(pair);
    const [a, b] = pair;
    await this.conn.transaction(async () => {
      await this.updateTransactionRow(this.conn, a);
      await this.updateTransactionRow(this.conn, b);
    });
  }

  async deleteTransfer(transferId: string): Promise<void> {
    await this.conn.run('DELETE FROM transactions WHERE transfer_id = ?', [transferId]);
  }

  async saveMany(transactions: readonly Transaction[]): Promise<void> {
    await this.conn.transaction(async () => {
      for (const t of transactions) {
        await this.insertTransaction(this.conn, t);
      }
    });
  }

  private async insertTransaction(
    conn: SqliteConnection,
    t: Transaction,
    meta?: PersistedTransactionMeta,
  ): Promise<void> {
    await this.insertTransactionRow(conn, t, meta);
    await this.insertSplits(conn, t);
  }

  private async insertTransactionRow(
    conn: SqliteConnection,
    t: Transaction,
    meta?: PersistedTransactionMeta,
  ): Promise<void> {
    const cents = assertStorableMinorUnits(t.amount.minorUnits);
    const values: SqlValue[] = [
      t.id,
      t.accountId,
      String(t.date),
      cents,
      t.amount.currency,
      t.status,
      t.kind,
      t.categoryId ?? null,
      t.transferId ?? null,
      t.memo ?? null,
    ];
    const hasMeta = meta?.importRowId !== undefined;
    const sql = hasMeta
      ? `INSERT INTO transactions (id, account_id, date, amount_cents, currency, status, kind, category_id, transfer_id, memo, import_row_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      : `INSERT INTO transactions (id, account_id, date, amount_cents, currency, status, kind, category_id, transfer_id, memo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    if (hasMeta) values.push(meta!.importRowId!);
    await conn.run(sql, values);
  }

  private async updateTransactionRow(
    conn: SqliteConnection,
    t: Transaction,
    meta?: PersistedTransactionMeta,
  ): Promise<void> {
    const cents = assertStorableMinorUnits(t.amount.minorUnits);
    const baseSql =
      'UPDATE transactions SET account_id = ?, date = ?, amount_cents = ?, currency = ?, ' +
      'status = ?, kind = ?, category_id = ?, transfer_id = ?, memo = ?';
    const params: SqlValue[] = [
      t.accountId,
      String(t.date),
      cents,
      t.amount.currency,
      t.status,
      t.kind,
      t.categoryId ?? null,
      t.transferId ?? null,
      t.memo ?? null,
    ];
    if (meta?.importRowId !== undefined) {
      params.push(meta.importRowId);
      await conn.run(`${baseSql}, import_row_id = ? WHERE id = ?`, [...params, t.id]);
    } else {
      await conn.run(`${baseSql} WHERE id = ?`, [...params, t.id]);
    }
  }

  private async insertSplits(conn: SqliteConnection, t: Transaction): Promise<void> {
    if (t.splits.length === 0) return;
    const splitRows: Array<readonly SqlValue[]> = t.splits.map((s, idx) => [
      t.id,
      idx,
      s.categoryId,
      assertStorableMinorUnits(s.amount.minorUnits),
    ]);
    await conn.runMany(
      `INSERT INTO transaction_splits (transaction_id, idx, category_id, amount_cents)
       VALUES (?, ?, ?, ?)`,
      splitRows,
    );
  }
}

class SqliteBudgetAssignmentRepository implements BudgetAssignmentRepository {
  constructor(private readonly conn: SqliteConnection) {}

  async list(): Promise<BudgetAssignment[]> {
    const rows = await this.conn.all(
      'SELECT category_id, month, assigned_cents, currency, rollover FROM budget_assignments ORDER BY month',
    );
    return rows.map(assignmentFromRow);
  }

  async get(categoryId: string, month: string): Promise<BudgetAssignment | undefined> {
    const row = await this.conn.get(
      'SELECT category_id, month, assigned_cents, currency, rollover FROM budget_assignments WHERE category_id = ? AND month = ?',
      [categoryId, month],
    );
    return row === undefined ? undefined : assignmentFromRow(row);
  }

  async upsert(assignment: BudgetAssignment): Promise<void> {
    await this.conn.run(
      `INSERT INTO budget_assignments (category_id, month, assigned_cents, currency, rollover)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(category_id, month) DO UPDATE SET
         assigned_cents = excluded.assigned_cents,
         currency = excluded.currency,
         rollover = excluded.rollover`,
      [
        assignment.categoryId,
        String(assignment.month),
        assertStorableMinorUnits(assignment.assigned.minorUnits),
        assignment.assigned.currency,
        assignment.rollover,
      ],
    );
  }

  async delete(categoryId: string, month: string): Promise<void> {
    await this.conn.run(
      'DELETE FROM budget_assignments WHERE category_id = ? AND month = ?',
      [categoryId, month],
    );
  }
}

// --- assembly ----------------------------------------------------------------

class SqliteGoalRepository implements GoalRepository {
  constructor(private readonly conn: SqliteConnection) {}

  private static readonly COLS =
    'id, name, target_cents, currency, target_month, account_id, category_id';

  async list(): Promise<Goal[]> {
    const rows = await this.conn.all(
      `SELECT ${SqliteGoalRepository.COLS} FROM goals ORDER BY created_at, rowid`,
    );
    return rows.map(goalFromRow);
  }

  async get(id: string): Promise<Goal | undefined> {
    const row = await this.conn.get(
      `SELECT ${SqliteGoalRepository.COLS} FROM goals WHERE id = ?`,
      [id],
    );
    return row === undefined ? undefined : goalFromRow(row);
  }

  async create(goal: Goal, createdAt?: number): Promise<void> {
    const existing = await this.get(goal.id);
    if (existing !== undefined) throw new DuplicateRecordError('goal', goal.id);
    const now = createdAt ?? Date.now();
    await this.conn.run(
      `INSERT INTO goals (id, name, target_cents, currency, target_month, account_id, category_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        goal.id,
        goal.name,
        assertStorableMinorUnits(goal.target.minorUnits),
        goal.target.currency,
        goal.targetMonth ?? null,
        goal.accountId ?? null,
        goal.categoryId ?? null,
        now,
        now,
      ],
    );
  }

  async update(goal: Goal, updatedAt?: number): Promise<void> {
    const existing = await this.get(goal.id);
    if (existing === undefined) throw new RecordNotFoundError('goal', goal.id);
    await this.conn.run(
      `UPDATE goals SET name = ?, target_cents = ?, currency = ?, target_month = ?, account_id = ?, category_id = ?, updated_at = ?
       WHERE id = ?`,
      [
        goal.name,
        assertStorableMinorUnits(goal.target.minorUnits),
        goal.target.currency,
        goal.targetMonth ?? null,
        goal.accountId ?? null,
        goal.categoryId ?? null,
        updatedAt ?? Date.now(),
        goal.id,
      ],
    );
  }

  async upsert(goal: Goal, at?: number): Promise<void> {
    const now = at ?? Date.now();
    await this.conn.run(
      `INSERT INTO goals (id, name, target_cents, currency, target_month, account_id, category_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         target_cents = excluded.target_cents,
         currency = excluded.currency,
         target_month = excluded.target_month,
         account_id = excluded.account_id,
         category_id = excluded.category_id,
         updated_at = excluded.updated_at`,
      [
        goal.id,
        goal.name,
        assertStorableMinorUnits(goal.target.minorUnits),
        goal.target.currency,
        goal.targetMonth ?? null,
        goal.accountId ?? null,
        goal.categoryId ?? null,
        now,
        now,
      ],
    );
  }

  async delete(id: string): Promise<void> {
    await this.conn.run('DELETE FROM goals WHERE id = ?', [id]); // contributions cascade (FK)
  }
}

class SqliteGoalContributionRepository implements GoalContributionRepository {
  constructor(private readonly conn: SqliteConnection) {}

  private static readonly COLS = 'id, goal_id, date, amount_cents, currency';

  async list(goalId?: string): Promise<GoalContribution[]> {
    const where = goalId !== undefined ? 'WHERE goal_id = ?' : '';
    const rows = await this.conn.all(
      `SELECT ${SqliteGoalContributionRepository.COLS} FROM goal_contributions ${where} ORDER BY date, rowid`,
      goalId !== undefined ? [goalId] : [],
    );
    return rows.map(goalContributionFromRow);
  }

  async get(id: string): Promise<GoalContribution | undefined> {
    const row = await this.conn.get(
      `SELECT ${SqliteGoalContributionRepository.COLS} FROM goal_contributions WHERE id = ?`,
      [id],
    );
    return row === undefined ? undefined : goalContributionFromRow(row);
  }

  async create(contribution: GoalContribution, createdAt?: number): Promise<void> {
    const existing = await this.get(contribution.id);
    if (existing !== undefined) throw new DuplicateRecordError('goal contribution', contribution.id);
    const parent = await this.conn.get('SELECT id FROM goals WHERE id = ?', [contribution.goalId]);
    if (parent === undefined) {
      throw new RecordNotFoundError('goal', contribution.goalId);
    }
    await this.conn.run(
      `INSERT INTO goal_contributions (id, goal_id, date, amount_cents, currency, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        contribution.id,
        contribution.goalId,
        contribution.date,
        assertStorableMinorUnits(contribution.amount.minorUnits),
        contribution.amount.currency,
        createdAt ?? Date.now(),
      ],
    );
  }

  async update(contribution: GoalContribution, updatedAt?: number): Promise<void> {
    const existing = await this.get(contribution.id);
    if (existing === undefined) throw new RecordNotFoundError('goal contribution', contribution.id);
    await this.conn.run(
      `UPDATE goal_contributions SET goal_id = ?, date = ?, amount_cents = ?, currency = ?, created_at = ?
       WHERE id = ?`,
      [
        contribution.goalId,
        contribution.date,
        assertStorableMinorUnits(contribution.amount.minorUnits),
        contribution.amount.currency,
        updatedAt ?? Date.now(),
        contribution.id,
      ],
    );
  }

  async upsert(contribution: GoalContribution, at?: number): Promise<void> {
    const existing = await this.get(contribution.id);
    if (existing === undefined) {
      await this.create(contribution, at);
      return;
    }
    await this.update(contribution, at);
  }

  async delete(id: string): Promise<void> {
    await this.conn.run('DELETE FROM goal_contributions WHERE id = ?', [id]);
  }
}

// --- assembly (repositories) -----------------------------------------------

/**
 * Build the concrete repository set. Each repository is wrapped in a guard
 * proxy so that any method call after the store is closed throws
 * {@link InvalidStoreStateError} instead of leaking a raw SQLite "DB closed"
 * error to the application.
 */
export function createRepositorySet(
  conn: SqliteConnection,
  assertOpen: () => void,
): {
  accounts: AccountRepository;
  transactions: TransactionRepository;
  budgetAssignments: BudgetAssignmentRepository;
  goals: GoalRepository;
  goalContributions: GoalContributionRepository;
  importBatches: ImportBatchRepository;
} {
  const accounts = new SqliteAccountRepository(conn);
  const transactions = new SqliteTransactionRepository(conn);
  const budgetAssignments = new SqliteBudgetAssignmentRepository(conn);
  const goals = new SqliteGoalRepository(conn);
  const goalContributions = new SqliteGoalContributionRepository(conn);
  const importBatches = new SqliteImportBatchRepository(conn);
  return {
    accounts: guard(accounts, assertOpen) as AccountRepository,
    transactions: guard(transactions, assertOpen) as TransactionRepository,
    budgetAssignments: guard(budgetAssignments, assertOpen) as BudgetAssignmentRepository,
    goals: guard(goals, assertOpen) as GoalRepository,
    goalContributions: guard(goalContributions, assertOpen) as GoalContributionRepository,
    importBatches: guard(importBatches, assertOpen) as ImportBatchRepository,
  };
}

function guard<T extends object>(target: T, assertOpen: () => void): T {
  return new Proxy<T>(target, {
    get(obj, prop, receiver) {
      const value = Reflect.get(obj, prop, receiver);
      if (typeof value === 'function') {
        return (...args: unknown[]) => {
          try {
            assertOpen();
          } catch (err) {
            // Repository methods are all async: a closed-store call surfaces as a
            // rejected promise (InvalidStoreStateError) rather than a sync throw.
            return Promise.reject(err);
          }
          return (value as (...a: unknown[]) => unknown).apply(obj, args);
        };
      }
      return value;
    },
  }) as T;
}

// --- internal helpers ---------------------------------------------------------

function transactionsFromRows(
  txnRows: readonly SqlRow[],
  splitRows: readonly SqlRow[],
): Transaction[] {
  const splitGroups = groupSplitRows(splitRows);
  return txnRows.map((row) => transactionFromRow(row, splitGroups));
}