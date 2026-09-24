import { createAccount, type Account } from '../domain/ledger/account';
import { createTransaction, type Transaction } from '../domain/ledger/transaction';
import { createBudgetAssignment, type BudgetAssignment } from '../domain/budget/assignment';
import { Money } from '../domain/money/money';
import type { SqliteConnection, SqlRow, SqlValue } from './connection';
import { assertStorableMinorUnits, toBigIntMinorUnits } from './int64';

/**
 * Repository seam (ARCHITECTURE/DATABASE "real seam"): the domain (`Money`,
 * `Ledger`, `Budget`) never imports SQLite/OPFS/browser storage. Persistence
 * adapts to the domain here, at the repository layer. These interfaces are
 * what the engine would hold a reference to; the SQLite implementation below
 * is a thin row↔domain mapper.
 *
 * Domain-oriented, deliberately small — no generic repository framework.
 */

export interface AccountRepository {
  list(): Promise<Account[]>;
  save(account: Account): Promise<void>;
  delete(id: string): Promise<void>;
}

/** Optional, persistence-only fields that have no domain home yet (V2 column). */
export interface PersistedTransactionMeta {
  readonly importRowId?: string;
}

export interface TransactionRepository {
  list(): Promise<Transaction[]>;
  /** Persist one transaction and its splits (single record). */
  save(transaction: Transaction, meta?: PersistedTransactionMeta): Promise<void>;
  /** Persist a batch atomically (e.g. a transfer's two legs + splits). */
  saveMany(transactions: readonly Transaction[], meta?: PersistedTransactionMeta): Promise<void>;
  delete(id: string): Promise<void>;
}

export interface BudgetAssignmentRepository {
  list(): Promise<BudgetAssignment[]>;
  save(assignment: BudgetAssignment): Promise<void>;
  delete(categoryId: string, month: string): Promise<void>;
}

/**
 * A thin aggregate store exposing the per-entity repositories plus an atomic
 * transaction boundary, export/restore, and OPFS-integrity diagnostics.
 */
export interface PersistenceStore {
  readonly backend: string;
  readonly name: string;
  readonly accounts: AccountRepository;
  readonly transactions: TransactionRepository;
  readonly budgetAssignments: BudgetAssignmentRepository;
  /**
   * Run `fn` inside a single SQLite transaction (atomic multi-record writes).
   * `fn` receives `tx`, a store bound to that transaction; only writes made
   * through `tx` belong to it (RC1 B2).
   */
  transaction<T>(fn: (tx: PersistenceStore) => Promise<T>): Promise<T>;
  /** `PRAGMA integrity_check` report ('' when clean aside from 'ok'). */
  integrity(): Promise<string>;
  close(): Promise<void>;
}

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

export class SqlitePersistenceStore implements PersistenceStore {
  readonly backend: string;
  readonly name: string;
  readonly accounts: AccountRepository;
  readonly transactions: TransactionRepository;
  readonly budgetAssignments: BudgetAssignmentRepository;

  constructor(private readonly conn: SqliteConnection) {
    this.backend = conn.backend;
    this.name = conn.name;
    this.accounts = new SqliteAccountRepository(conn);
    this.transactions = new SqliteTransactionRepository(conn);
    this.budgetAssignments = new SqliteBudgetAssignmentRepository(conn);
  }

  transaction<T>(fn: (tx: PersistenceStore) => Promise<T>): Promise<T> {
    return this.conn.transaction((tx) => fn(new SqlitePersistenceStore(tx)));
  }

  async integrity(): Promise<string> {
    const report = await this.conn.integrityCheck();
    const lines = report.split('\n').filter((l) => l.trim().length > 0);
    const clean = lines.length === 1 && lines[0]!.trim() === 'ok';
    return clean ? '' : report;
  }

  close(): Promise<void> {
    return this.conn.close();
  }
}

// --- Accounts ---------------------------------------------------------------

class SqliteAccountRepository implements AccountRepository {
  constructor(private readonly conn: SqliteConnection) {}

  async list(): Promise<Account[]> {
    const rows = await this.conn.all(
      'SELECT id, name, type, currency FROM accounts ORDER BY name',
    );
    return rows.map((r) => createAccount(rowToAccount(r)));
  }

  async save(account: Account): Promise<void> {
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

// --- Transactions -----------------------------------------------------------

class SqliteTransactionRepository implements TransactionRepository {
  constructor(private readonly conn: SqliteConnection) {}

  async list(): Promise<Transaction[]> {
    const txnRows = await this.conn.all(
      'SELECT id, account_id, date, amount_cents, currency, status, kind, category_id, transfer_id, memo FROM transactions ORDER BY rowid',
    );
    const splitRows = await this.conn.all(
      'SELECT transaction_id, idx, category_id, amount_cents FROM transaction_splits ORDER BY transaction_id, idx',
    );
    const splitsByTxn = new Map<string, Array<{ categoryId: string; amount: Money }>>();
    for (const s of splitRows) {
      const key = String(s.transaction_id);
      const list = splitsByTxn.get(key) ?? [];
      list.push({
        categoryId: String(s.category_id),
        amount: Money.fromMinorUnits(toBigIntMinorUnits(s.amount_cents as bigint | number), String(s.currency ?? 'USD')),
      });
      splitsByTxn.set(key, list);
    }
    return txnRows.map((r) => {
      const splits = splitsByTxn.get(String(r.id)) ?? [];
      return createTransaction({
        id: String(r.id),
        accountId: String(r.account_id),
        date: String(r.date),
        amount: Money.fromMinorUnits(
          toBigIntMinorUnits(r.amount_cents as bigint | number),
          String(r.currency),
        ),
        status: r.status === 'pending' ? 'pending' : 'cleared',
        kind: r.kind as Transaction['kind'],
        ...(splits.length > 0
          ? { splits }
          : r.category_id !== null && r.category_id !== undefined
            ? { categoryId: String(r.category_id) }
            : {}),
        ...(r.transfer_id !== null && r.transfer_id !== undefined
          ? { transferId: String(r.transfer_id) }
          : {}),
        ...(r.memo !== null && r.memo !== undefined ? { memo: String(r.memo) } : {}),
      });
    });
  }

  async save(transaction: Transaction, meta?: PersistedTransactionMeta): Promise<void> {
    await this.insertTransaction(this.conn, transaction, meta);
  }

  async saveMany(
    transactions: readonly Transaction[],
    meta?: PersistedTransactionMeta,
  ): Promise<void> {
    await this.conn.transaction(async (tx) => {
      for (const t of transactions) {
        await this.insertTransaction(tx, t, meta);
      }
    });
  }

  async delete(id: string): Promise<void> {
    await this.conn.run('DELETE FROM transactions WHERE id = ?', [id]);
  }

  private async insertTransaction(
    conn: SqliteConnection,
    t: Transaction,
    meta: PersistedTransactionMeta | undefined,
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
    const hasMeta = (meta?.importRowId) !== undefined;
    const sql = hasMeta
      ? `INSERT INTO transactions (id, account_id, date, amount_cents, currency, status, kind, category_id, transfer_id, memo, import_row_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      : `INSERT INTO transactions (id, account_id, date, amount_cents, currency, status, kind, category_id, transfer_id, memo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    if (hasMeta) values.push(meta!.importRowId!);
    await conn.run(sql, values);

    if (t.splits.length === 0) return;
    const splitRows: Array<readonly SqlValue[]> = t.splits.map((s, idx) => [
      t.id,
      idx,
      s.categoryId,
      assertStorableMinorUnits(s.amount.minorUnits),
    ]);
    await conn.runMany(
      `INSERT INTO transaction_splits (transaction_id, idx, category_id, amount_cents) VALUES (?, ?, ?, ?)`,
      splitRows,
    );
  }
}

// --- Budget assignments -----------------------------------------------------

class SqliteBudgetAssignmentRepository implements BudgetAssignmentRepository {
  constructor(private readonly conn: SqliteConnection) {}

  async list(): Promise<BudgetAssignment[]> {
    const rows = await this.conn.all(
      'SELECT category_id, month, assigned_cents, currency, rollover FROM budget_assignments ORDER BY month',
    );
    return rows.map((r) =>
      createBudgetAssignment({
        categoryId: String(r.category_id),
        month: String(r.month),
        assigned: Money.fromMinorUnits(
          toBigIntMinorUnits(r.assigned_cents as bigint | number),
          String(r.currency),
        ),
        rollover: r.rollover as BudgetAssignment['rollover'],
      }),
    );
  }

  async save(assignment: BudgetAssignment): Promise<void> {
    await this.conn.run(
      `INSERT INTO budget_assignments (category_id, month, assigned_cents, currency, rollover)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(category_id, month) DO UPDATE SET
         assigned_cents = excluded.assigned_cents,
         currency = excluded.currency,
         rollover = excluded.rollover`,
      [
        assignment.categoryId,
        assignment.month,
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

// --- helpers ----------------------------------------------------------------

function rowToAccount(r: SqlRow): {
  id: string;
  name: string;
  type: Account['type'];
  currency: Account['currency'];
} {
  return {
    id: String(r.id),
    name: String(r.name),
    type: r.type as Account['type'],
    currency: String(r.currency),
  };
}
