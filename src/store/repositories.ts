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
 * - `deleteEntries` removes many rows and whole transfers in one write and
 *   returns a snapshot; `restoreEntries` puts that snapshot back exactly (ids,
 *   splits, provenance, import ownership) or writes nothing.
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
import type { Category } from '../domain/categorization/category';
import type { CategorizationRule } from '../domain/categorization/rule';
import type { CategorizationProvenance } from '../domain/categorization/provenance';
import type { CategorizationOrigin } from '../domain/categorization/provenance';
import { assertHoldingValuable, type Holding, type HoldingPrice } from '../domain/investments';
import {
  SqliteImportBatchRepository,
  type ImportBatchRepository,
  type ImportProvenance,
} from './import-repository';
import { SqlitePlanScenarioRepository, type PlanScenarioRepository } from './plan-repository';
import { SqliteRecurringItemRepository, type RecurringItemRepository } from './recurring-repository';
import { SqliteOwedItemRepository, type OwedItemRepository } from './owed-repository';
import { ATTACHMENT_COLS, attachmentFromRow, SqliteTransactionAttachmentRepository, writeAttachment, type TransactionAttachmentRepository } from './attachment-repository';
import type { TransactionAttachment } from '../domain/ledger/attachment';
import {
  DuplicateRecordError,
  RecordNotFoundError,
  TransferIntegrityError,
  InvalidStoreStateError,
  RestoreConflictError,
} from '../persistence/errors';
import {
  accountFromRow,
  assignmentFromRow,
  categorizationProvenanceFromRow,
  categorizationRuleFromRow,
  categoryFromRow,
  goalContributionFromRow,
  goalFromRow,
  groupSplitRows,
  holdingFromRow,
  holdingPriceFromRow,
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
  /** Archive without deleting historical transactions. */
  archive(id: string): Promise<void>;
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
  /**
   * DELETE non-transfer transactions (`ids`) and whole transfers
   * (`transferIds`) in one write, returning everything needed to put them back
   * exactly: each row with its splits, `import_row_id`, categorization
   * provenance and import ownership row. All-or-nothing: a missing id, a lone
   * transfer leg in `ids` or an unknown transfer rejects the whole call and
   * deletes nothing.
   */
  deleteEntries(selection: DeletionSelection): Promise<DeletionSnapshot>;
  /**
   * Re-INSERT a {@link deleteEntries} snapshot with the same ids, in one write.
   * Refuses with {@link RestoreConflictError} — writing nothing — when any id
   * or import identity is in use again, an account is missing or archived, an
   * import batch or category is gone. Every check runs inside the write, so a
   * concurrent change cannot slip between check and insert.
   */
  restoreEntries(snapshot: DeletionSnapshot): Promise<void>;
}

/** What {@link TransactionRepository.deleteEntries} removes. */
export interface DeletionSelection {
  /** Non-transfer transaction ids. A transfer leg here is rejected. */
  readonly ids?: readonly string[];
  /** Transfers, removed with every leg. */
  readonly transferIds?: readonly string[];
}

/** One deleted ledger row and everything that hung off it. */
export interface DeletedEntry {
  /** The row as stored, splits included. */
  readonly transaction: Transaction;
  /** The persistence-only `import_row_id` marker, when the row carried one. */
  readonly importRowId?: string;
  /** Categorization provenance and when it was recorded. */
  readonly provenance?: { readonly record: CategorizationProvenance; readonly recordedAt: number };
  /** Import-batch ownership, so the batch can still be undone after a restore. */
  readonly importRow?: ImportProvenance;
  /** The row's note and receipt photo, so Undo brings them back too. */
  readonly attachment?: TransactionAttachment;
}

/**
 * The in-memory record of one deletion. Opaque to the application beyond
 * reading `entries` for wording; it is only ever handed back to
 * `restoreEntries`.
 */
export interface DeletionSnapshot {
  readonly entries: readonly DeletedEntry[];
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

/**
 * Repository contract for authoritative ledger categories (Stage 7).
 *
 * There is deliberately **no delete** — categories are soft-archived, because
 * transactions, split legs, budget assignments, rules and provenance all hold
 * a category id that must keep resolving to its historical meaning. Name
 * uniqueness across categories is enforced here (explicit DuplicateRecordError,
 * case-sensitive), mirroring account creation.
 */
export interface CategoryRepository {
  /** All categories, archived ones included, ordered by name. */
  list(): Promise<Category[]>;
  get(id: string): Promise<Category | undefined>;
  /** INSERT. Throws {@link DuplicateRecordError} on a duplicate id or name. */
  create(category: Category): Promise<void>;
  /** UPDATE (rename / archive flag). Throws {@link RecordNotFoundError} if absent. */
  update(category: Category): Promise<void>;
  /** INSERT-OR-UPDATE by id (explicit upsert). */
  upsert(category: Category): Promise<void>;
}

/**
 * Repository contract for deterministic categorization rules (Stage 7).
 *
 * Evaluation order is authoritative in the domain (`order` ascending, id
 * tie-break); this repository only persists and lists. There is deliberately
 * **no delete**: disable a rule (`enabled: false`) instead — deleting would
 * erase the provenance `rule_id` references. `updatedAt` bookkeeping is
 * supplied by the caller (or defaults to now) and never affects matching.
 */
export interface CategorizationRuleRepository {
  /** All rules, disabled ones included, in authoritative order (order, id). */
  list(): Promise<CategorizationRule[]>;
  get(id: string): Promise<CategorizationRule | undefined>;
  /** INSERT. Throws {@link DuplicateRecordError} if the id already exists. */
  create(rule: CategorizationRule, updatedAt?: number): Promise<void>;
  /** UPDATE. Throws {@link RecordNotFoundError} if the id does not exist. */
  update(rule: CategorizationRule, updatedAt?: number): Promise<void>;
  /** INSERT-OR-UPDATE by id (explicit upsert). */
  upsert(rule: CategorizationRule, at?: number): Promise<void>;
}

/**
 * Repository contract for categorization provenance (Stage 7) — the single
 * current fact of *how* each categorized transaction's category was decided.
 *
 * One row per transaction (upsert on `transactionId`). Writing a new record
 * replaces the prior one in place; the replaced decision is captured in the
 * new record's `previous` snapshot by the caller, so manual → rule transitions
 * stay auditable while deterministic rule reapplication overwrites instead of
 * appending duplicates. Independent of Stage 6 import provenance.
 */
export interface CategorizationProvenanceRepository {
  /** All provenance records, ordered by transaction id. */
  list(): Promise<CategorizationProvenance[]>;
  /** The provenance record for one transaction, when its category is decided. */
  get(transactionId: string): Promise<CategorizationProvenance | undefined>;
  /** All provenance records carrying the given category id. */
  listByCategory(categoryId: string): Promise<CategorizationProvenance[]>;
  /** All provenance records with the given origin. */
  listByOrigin(origin: CategorizationOrigin): Promise<CategorizationProvenance[]>;
  /**
   * INSERT-OR-REPLACE on the transaction natural key. Throws
   * {@link RecordNotFoundError} if the transaction does not exist (provenance
   * never dangles).
   */
  upsert(provenance: CategorizationProvenance, recordedAt?: number): Promise<void>;
  /** Remove a transaction's provenance (used by backup restore reset). */
  delete(transactionId: string): Promise<void>;
}

/**
 * Repository contract for manually authored investment holdings (Stage 15).
 *
 * A holding belongs to one **investment** account in that account's currency
 * for its lifetime (`accountId` never changes on update). While the account is
 * archived its holdings are read-only (create/update/delete are rejected with
 * {@link InvalidStoreStateError}); they stay listed and valued. Deleting a
 * holding cascades its price observations (FK); deleting its account cascades
 * both. Every write keeps each (quantity × stored price) within the valuation
 * range, so persisted holdings are always valuable.
 */
export interface HoldingRepository {
  /** All holdings (or one account's), ordered by name then id. */
  list(accountId?: string): Promise<Holding[]>;
  get(id: string): Promise<Holding | undefined>;
  /**
   * INSERT. Throws {@link DuplicateRecordError} on a duplicate id,
   * {@link RecordNotFoundError} for an unknown account, and
   * {@link InvalidStoreStateError} for a non-investment/archived account or a
   * currency that differs from the account's.
   */
  create(holding: Holding): Promise<void>;
  /** UPDATE name/symbol/quantity. Throws if absent, archived, moved or out of valuation range. */
  update(holding: Holding): Promise<void>;
  /** DELETE (cascades its prices). No error if absent; rejected while the account is archived. */
  delete(id: string): Promise<void>;
}

/**
 * Repository contract for dated manual price observations (Stage 15). One
 * observation per holding per date: `upsert` replaces the same-date value.
 */
export interface HoldingPriceRepository {
  /** All observations (or one holding's), ordered by holding id then date. */
  list(holdingId?: string): Promise<HoldingPrice[]>;
  get(holdingId: string, date: string): Promise<HoldingPrice | undefined>;
  /**
   * INSERT-OR-REPLACE on `(holdingId, date)`. Throws {@link RecordNotFoundError}
   * for an unknown holding and {@link InvalidStoreStateError} for an archived
   * account or a currency mismatch; rejects a value outside the valuation range.
   */
  upsert(price: HoldingPrice): Promise<void>;
  /** DELETE one observation. No error if absent; rejected while the account is archived. */
  delete(holdingId: string, date: string): Promise<void>;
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
    const rows = await this.conn.all('SELECT id, name, type, currency, archived FROM accounts ORDER BY name');
    return rows.map(accountFromRow);
  }

  async get(id: string): Promise<Account | undefined> {
    const row = await this.conn.get('SELECT id, name, type, currency, archived FROM accounts WHERE id = ?', [id]);
    return row === undefined ? undefined : accountFromRow(row);
  }

  async create(account: Account): Promise<void> {
    const existing = await this.get(account.id);
    if (existing !== undefined) throw new DuplicateRecordError('account', account.id);
    await this.conn.run('INSERT INTO accounts (id, name, type, currency, archived) VALUES (?, ?, ?, ?, ?)', [
      account.id,
      account.name,
      account.type,
      account.currency,
      account.archived ? 1 : 0,
    ]);
  }

  async update(account: Account): Promise<void> {
    const existing = await this.get(account.id);
    if (existing === undefined) throw new RecordNotFoundError('account', account.id);
    await assertHoldingsPermitAccountChange(this.conn, existing, account);
    await this.conn.run(
      'UPDATE accounts SET name = ?, type = ?, currency = ?, archived = ? WHERE id = ?',
      [account.name, account.type, account.currency, account.archived ? 1 : 0, account.id],
    );
  }

  async upsert(account: Account): Promise<void> {
    const existing = await this.get(account.id);
    if (existing !== undefined) await assertHoldingsPermitAccountChange(this.conn, existing, account);
    await this.conn.run(
      `INSERT INTO accounts (id, name, type, currency, archived) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, type = excluded.type, currency = excluded.currency, archived = excluded.archived`,
      [account.id, account.name, account.type, account.currency, account.archived ? 1 : 0],
    );
  }

  async delete(id: string): Promise<void> {
    await this.conn.run('DELETE FROM accounts WHERE id = ?', [id]);
  }

  async archive(id: string): Promise<void> {
    const existing = await this.get(id);
    if (existing === undefined) throw new RecordNotFoundError('account', id);
    await this.conn.run('UPDATE accounts SET archived = 1 WHERE id = ?', [id]);
  }
}

/**
 * Stage 15: an account that owns holdings must stay an investment account in
 * the same currency (a schema trigger backs up the type rule).
 */
async function assertHoldingsPermitAccountChange(
  conn: SqliteConnection,
  existing: Account,
  next: Account,
): Promise<void> {
  if (next.type === existing.type && next.currency === existing.currency) return;
  const held = await conn.get('SELECT 1 AS present FROM holdings WHERE account_id = ? LIMIT 1', [existing.id]);
  if (held === undefined) return;
  if (next.type !== 'investment') {
    throw new InvalidStoreStateError(
      `account '${existing.id}' has holdings and must remain an investment account; delete its holdings first`,
    );
  }
  throw new InvalidStoreStateError(`account '${existing.id}' has holdings; its currency cannot change`);
}

/**
 * The ledger refuses to load a transaction whose currency differs from its
 * account's, so a mismatched row must never be written: it would make every
 * ledger-backed page fail to load.
 */
async function assertTransactionCurrencyMatchesAccount(conn: SqliteConnection, t: Transaction): Promise<void> {
  const row = await conn.get('SELECT currency FROM accounts WHERE id = ?', [t.accountId]);
  if (row === undefined) return; // the foreign key reports an unknown account
  assertSameCurrency(t.amount.currency, String(row.currency), `transaction '${t.id}'`);
}

/** Load the owning account of a holding write and enforce the Stage 15 account rules. */
async function writableInvestmentAccount(
  conn: SqliteConnection,
  accountId: string,
  action: string,
): Promise<Account> {
  const row = await conn.get('SELECT id, name, type, currency, archived FROM accounts WHERE id = ?', [accountId]);
  if (row === undefined) throw new RecordNotFoundError('account', accountId);
  const account = accountFromRow(row);
  if (account.type !== 'investment') {
    throw new InvalidStoreStateError(`account '${accountId}' is not an investment account; holdings require one`);
  }
  if (account.archived === true) {
    throw new InvalidStoreStateError(`account '${accountId}' is archived; restore it before ${action}`);
  }
  return account;
}

class SqliteHoldingRepository implements HoldingRepository {
  constructor(private readonly conn: SqliteConnection) {}

  private static readonly COLS = 'id, account_id, name, symbol, quantity_scaled, currency, cost_basis_cents, asset_class';

  async list(accountId?: string): Promise<Holding[]> {
    const rows = accountId === undefined
      ? await this.conn.all(`SELECT ${SqliteHoldingRepository.COLS} FROM holdings ORDER BY name, id`)
      : await this.conn.all(
          `SELECT ${SqliteHoldingRepository.COLS} FROM holdings WHERE account_id = ? ORDER BY name, id`,
          [accountId],
        );
    return rows.map(holdingFromRow);
  }

  async get(id: string): Promise<Holding | undefined> {
    const row = await this.conn.get(`SELECT ${SqliteHoldingRepository.COLS} FROM holdings WHERE id = ?`, [id]);
    return row === undefined ? undefined : holdingFromRow(row);
  }

  async create(holding: Holding): Promise<void> {
    await this.conn.transaction(async (tx) => {
      if ((await new SqliteHoldingRepository(tx).get(holding.id)) !== undefined) throw new DuplicateRecordError('holding', holding.id);
      const account = await writableInvestmentAccount(tx, holding.accountId, 'adding holdings');
      assertSameCurrency(holding.currency, account.currency, `holding '${holding.id}'`);
      await tx.run(
        `INSERT INTO holdings (${SqliteHoldingRepository.COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          holding.id,
          holding.accountId,
          holding.name,
          holding.symbol ?? null,
          assertStorableMinorUnits(holding.quantity.scaled),
          holding.currency,
          holding.costBasis === undefined ? null : assertStorableMinorUnits(holding.costBasis.minorUnits),
          holding.assetClass ?? null,
        ],
      );
    });
  }

  async update(holding: Holding): Promise<void> {
    await this.conn.transaction(async (tx) => {
      const existing = await new SqliteHoldingRepository(tx).get(holding.id);
      if (existing === undefined) throw new RecordNotFoundError('holding', holding.id);
      if (existing.accountId !== holding.accountId) {
        throw new InvalidStoreStateError(`holding '${holding.id}' cannot move to another account`);
      }
      const account = await writableInvestmentAccount(tx, holding.accountId, 'changing holdings');
      assertSameCurrency(holding.currency, account.currency, `holding '${holding.id}'`);
      const prices = await listPrices(tx, holding.id);
      assertHoldingValuable(holding.quantity, prices.map((p) => p.price));
      await tx.run(
        'UPDATE holdings SET name = ?, symbol = ?, quantity_scaled = ?, currency = ?, cost_basis_cents = ?, asset_class = ? WHERE id = ?',
        [
          holding.name,
          holding.symbol ?? null,
          assertStorableMinorUnits(holding.quantity.scaled),
          holding.currency,
          holding.costBasis === undefined ? null : assertStorableMinorUnits(holding.costBasis.minorUnits),
          holding.assetClass ?? null,
          holding.id,
        ],
      );
    });
  }

  async delete(id: string): Promise<void> {
    await this.conn.transaction(async (tx) => {
      const existing = await new SqliteHoldingRepository(tx).get(id);
      if (existing === undefined) return;
      await writableInvestmentAccount(tx, existing.accountId, 'deleting holdings');
      await tx.run('DELETE FROM holdings WHERE id = ?', [id]); // prices cascade (FK)
    });
  }
}

async function listPrices(conn: SqliteConnection, holdingId?: string): Promise<HoldingPrice[]> {
  const cols = 'holding_id, price_date, price_scaled, currency';
  const rows = holdingId === undefined
    ? await conn.all(`SELECT ${cols} FROM holding_prices ORDER BY holding_id, price_date`)
    : await conn.all(`SELECT ${cols} FROM holding_prices WHERE holding_id = ? ORDER BY price_date`, [holdingId]);
  return rows.map(holdingPriceFromRow);
}

class SqliteHoldingPriceRepository implements HoldingPriceRepository {
  constructor(private readonly conn: SqliteConnection) {}

  list(holdingId?: string): Promise<HoldingPrice[]> {
    return listPrices(this.conn, holdingId);
  }

  async get(holdingId: string, date: string): Promise<HoldingPrice | undefined> {
    const row = await this.conn.get(
      'SELECT holding_id, price_date, price_scaled, currency FROM holding_prices WHERE holding_id = ? AND price_date = ?',
      [holdingId, date],
    );
    return row === undefined ? undefined : holdingPriceFromRow(row);
  }

  async upsert(price: HoldingPrice): Promise<void> {
    await this.conn.transaction(async (tx) => {
      const holdingRow = await tx.get(
        'SELECT id, account_id, name, symbol, quantity_scaled, currency FROM holdings WHERE id = ?',
        [price.holdingId],
      );
      if (holdingRow === undefined) throw new RecordNotFoundError('holding', price.holdingId);
      const holding = holdingFromRow(holdingRow);
      await writableInvestmentAccount(tx, holding.accountId, 'changing prices');
      assertSameCurrency(price.price.currency, holding.currency, `price for holding '${holding.id}'`);
      assertHoldingValuable(holding.quantity, [price.price]);
      await tx.run(
        `INSERT INTO holding_prices (holding_id, price_date, price_scaled, currency) VALUES (?, ?, ?, ?)
         ON CONFLICT(holding_id, price_date) DO UPDATE SET price_scaled = excluded.price_scaled, currency = excluded.currency`,
        [price.holdingId, String(price.date), assertStorableMinorUnits(price.price.scaled), price.price.currency],
      );
    });
  }

  async delete(holdingId: string, date: string): Promise<void> {
    await this.conn.transaction(async (tx) => {
      const holding = await tx.get('SELECT account_id FROM holdings WHERE id = ?', [holdingId]);
      if (holding === undefined) return;
      await writableInvestmentAccount(tx, String(holding.account_id), 'changing prices');
      await tx.run('DELETE FROM holding_prices WHERE holding_id = ? AND price_date = ?', [holdingId, date]);
    });
  }
}

function assertSameCurrency(actual: string, expected: string, what: string): void {
  if (actual !== expected) {
    throw new InvalidStoreStateError(`${what} uses currency ${actual}, but its account uses ${expected}`);
  }
}

/**
 * Whether an edit changes what an imported row *is*: its amount, income/expense
 * kind, account (or currency), or gives it splits. Backup restore and import
 * undo both require an import-owned row to still look like the bank row its
 * batch counted, so such an edit takes the row out of its import. Category,
 * memo, date and pending/cleared do not.
 */
function changesImportedIdentity(before: Transaction, after: Transaction): boolean {
  return (
    !before.amount.equals(after.amount) ||
    before.kind !== after.kind ||
    before.accountId !== after.accountId ||
    (after.splits.length > 0 && before.splits.length === 0)
  );
}

/**
 * Release `before` (the stored row, pre-edit) from its import, inside the
 * caller's write: drop its `import_rows` entry and take its ORIGINAL amount out
 * of the batch's count and total, so the batch still describes exactly the rows
 * it owns. A batch that loses its last row stays as an empty batch (count 0,
 * total 0) so the import history keeps its record; undoing it removes it.
 * No-op for a transaction that is not import-owned.
 */
async function detachFromImport(conn: SqliteConnection, before: Transaction): Promise<void> {
  const row = await conn.get('SELECT batch_id FROM import_rows WHERE transaction_id = ?', [before.id]);
  if (row === undefined) return;
  const batchId = String(row.batch_id);
  const batch = await conn.get(
    'SELECT accepted_count, accepted_total_cents FROM import_batches WHERE id = ?',
    [batchId],
  );
  if (batch === undefined) throw new InvalidStoreStateError(`import batch '${batchId}' is missing`);
  const count = Number(batch.accepted_count) - 1;
  if (count < 0) throw new InvalidStoreStateError(`import batch '${batchId}' ownership is incomplete`);
  const total = assertStorableMinorUnits(
    BigInt(batch.accepted_total_cents as string | number | bigint) - before.amount.minorUnits,
  );
  await conn.run('DELETE FROM import_rows WHERE transaction_id = ?', [before.id]);
  await conn.run('UPDATE import_batches SET accepted_count = ?, accepted_total_cents = ? WHERE id = ?', [
    count,
    total,
    batchId,
  ]);
}

/** The inverse of {@link detachFromImport}'s counters: put one row back into its batch's count and total. */
async function reattachToImport(conn: SqliteConnection, batchId: string, minorUnits: bigint): Promise<void> {
  const batch = await conn.get(
    'SELECT accepted_count, accepted_total_cents FROM import_batches WHERE id = ?',
    [batchId],
  );
  if (batch === undefined) throw new InvalidStoreStateError(`import batch '${batchId}' is missing`);
  const total = assertStorableMinorUnits(
    BigInt(batch.accepted_total_cents as string | number | bigint) + minorUnits,
  );
  await conn.run('UPDATE import_batches SET accepted_count = ?, accepted_total_cents = ? WHERE id = ?', [
    Number(batch.accepted_count) + 1,
    total,
    batchId,
  ]);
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
    const account = await this.conn.get('SELECT archived FROM accounts WHERE id = ?', [transaction.accountId]);
    if (account !== undefined && (account.archived === 1 || account.archived === '1')) {
      throw new InvalidStoreStateError(`account '${transaction.accountId}' is archived; restore it before adding transactions`);
    }
    await this.conn.transaction(async (tx) => {
      await this.insertTransaction(tx, transaction, meta);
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
    await this.conn.transaction(async (tx) => {
      await this.updateTransactionRow(tx, transaction, meta);
      if (changesImportedIdentity(existing, transaction)) await detachFromImport(tx, existing);
      if (hasSplit) {
        await tx.run('DELETE FROM transaction_splits WHERE transaction_id = ?', [transaction.id]);
        await this.insertSplits(tx, transaction);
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
    await this.conn.transaction(async (tx) => {
      const existing = await new SqliteTransactionRepository(tx).get(id);
      // An import-owned row leaves its batch's count and total with it.
      if (existing !== undefined) await detachFromImport(tx, existing);
      await tx.run('DELETE FROM transactions WHERE id = ?', [id]);
    });
  }

  async createTransfer(pair: readonly [Transaction, Transaction]): Promise<void> {
    assertConsistentTransferPair(pair);
    const [a, b] = pair;
    await this.conn.transaction(async (tx) => {
      await this.insertTransaction(tx, a);
      await this.insertTransaction(tx, b);
    });
  }

  async updateTransfer(pair: readonly [Transaction, Transaction]): Promise<void> {
    assertConsistentTransferPair(pair);
    const [a, b] = pair;
    await this.conn.transaction(async (tx) => {
      await this.updateTransactionRow(tx, a);
      await this.updateTransactionRow(tx, b);
    });
  }

  async deleteTransfer(transferId: string): Promise<void> {
    await this.conn.run('DELETE FROM transactions WHERE transfer_id = ?', [transferId]);
  }

  async saveMany(transactions: readonly Transaction[]): Promise<void> {
    await this.conn.transaction(async (tx) => {
      for (const t of transactions) {
        await this.insertTransaction(tx, t);
      }
    });
  }

  async deleteEntries(selection: DeletionSelection): Promise<DeletionSnapshot> {
    const ids = [...new Set(selection.ids ?? [])];
    const transferIds = [...new Set(selection.transferIds ?? [])];
    if (ids.length === 0 && transferIds.length === 0) return { entries: [] };
    return this.conn.transaction(async (tx) => {
      const rows: SqlRow[] = [];
      for (const id of ids) {
        const row = await tx.get(`SELECT ${SNAPSHOT_TXN_COLS} FROM transactions WHERE id = ?`, [id]);
        if (row === undefined) throw new RecordNotFoundError('transaction', id);
        if (row.transfer_id !== null && row.transfer_id !== undefined) {
          throw new TransferIntegrityError(
            `transaction '${id}' is a transfer leg; delete its transfer so both legs are removed together`,
          );
        }
        rows.push(row);
      }
      for (const transferId of transferIds) {
        const legs = await tx.all(
          `SELECT ${SNAPSHOT_TXN_COLS} FROM transactions WHERE transfer_id = ? ORDER BY rowid`,
          [transferId],
        );
        if (legs.length === 0) throw new RecordNotFoundError('transfer', transferId);
        rows.push(...legs);
      }

      const rowIds = rows.map((row) => String(row.id));
      const splitRows = await selectIn(
        tx,
        'SELECT transaction_id, idx, category_id, amount_cents FROM transaction_splits WHERE transaction_id IN (?) ORDER BY transaction_id, idx',
        rowIds,
      );
      const provenanceRows = await selectIn(
        tx,
        `SELECT ${PROVENANCE_COLS}, recorded_at FROM categorization_provenance WHERE transaction_id IN (?)`,
        rowIds,
      );
      const importRows = await selectIn(tx, 'SELECT * FROM import_rows WHERE transaction_id IN (?)', rowIds);
      const attachmentRows = await selectIn(
        tx,
        `SELECT ${ATTACHMENT_COLS} FROM transaction_attachments WHERE transaction_id IN (?)`,
        rowIds,
      );

      const splitGroups = groupSplitRows(splitRows);
      const provenanceById = new Map(provenanceRows.map((row) => [String(row.transaction_id), row] as const));
      const importById = new Map(importRows.map((row) => [String(row.transaction_id), row] as const));
      const attachmentById = new Map(attachmentRows.map((row) => [String(row.transaction_id), attachmentFromRow(row)] as const));
      const entries: DeletedEntry[] = rows.map((row) => {
        const id = String(row.id);
        const provenance = provenanceById.get(id);
        const importRow = importById.get(id);
        const attachment = attachmentById.get(id);
        return {
          transaction: transactionFromRow(row, splitGroups),
          ...(row.import_row_id !== null && row.import_row_id !== undefined
            ? { importRowId: String(row.import_row_id) }
            : {}),
          ...(provenance !== undefined
            ? {
                provenance: {
                  record: categorizationProvenanceFromRow(provenance),
                  recordedAt: Number(provenance.recorded_at),
                },
              }
            : {}),
          ...(importRow !== undefined ? { importRow: importProvenanceFromRow(importRow) } : {}),
          ...(attachment !== undefined ? { attachment } : {}),
        };
      });

      // Take each import-owned row out of its batch's count and total first
      // (reads import_rows), so the batch keeps describing the rows it owns.
      for (const entry of entries) {
        if (entry.importRow !== undefined) await detachFromImport(tx, entry.transaction);
      }
      // Splits, provenance, import ownership, notes and photos cascade with the row (FK).
      for (const chunk of chunks(rowIds)) {
        await tx.run(`DELETE FROM transactions WHERE id IN (${placeholders(chunk)})`, chunk);
      }
      return { entries };
    });
  }

  async restoreEntries(snapshot: DeletionSnapshot): Promise<void> {
    if (snapshot.entries.length === 0) return;
    await this.conn.transaction(async (tx) => {
      // Every check first, against the live database inside this write: the
      // store gate serialises writers, so nothing can change between a check
      // and the inserts below.
      const accountIds = [...new Set(snapshot.entries.map((e) => e.transaction.accountId))];
      for (const accountId of accountIds) {
        const account = await tx.get('SELECT name, archived FROM accounts WHERE id = ?', [accountId]);
        if (account === undefined) {
          throw new RestoreConflictError('the account these records belonged to has been deleted');
        }
        if (account.archived === 1 || account.archived === '1') {
          throw new RestoreConflictError(`the account “${String(account.name)}” is archived`);
        }
      }
      for (const entry of snapshot.entries) {
        const id = entry.transaction.id;
        if ((await tx.get('SELECT 1 AS present FROM transactions WHERE id = ?', [id])) !== undefined) {
          throw new RestoreConflictError('one of these records is already back in the ledger');
        }
        const provenance = entry.provenance;
        if (
          provenance !== undefined &&
          (await tx.get('SELECT 1 AS present FROM categories WHERE id = ?', [provenance.record.categoryId])) ===
            undefined
        ) {
          throw new RestoreConflictError('a category these records used no longer exists');
        }
        const importRow = entry.importRow;
        if (importRow === undefined) continue;
        if ((await tx.get('SELECT 1 AS present FROM import_batches WHERE id = ?', [importRow.batchId])) === undefined) {
          throw new RestoreConflictError('the import these records came from has been undone');
        }
        const taken = await tx.get(
          'SELECT 1 AS present FROM import_rows WHERE dedupe_key = ? OR (batch_id = ? AND source_record = ?)',
          [importRow.dedupeKey, importRow.batchId, importRow.sourceRecord],
        );
        if (taken !== undefined) {
          throw new RestoreConflictError('the same bank rows have been imported again since');
        }
      }

      for (const entry of snapshot.entries) {
        await this.insertTransaction(
          tx,
          entry.transaction,
          entry.importRowId !== undefined ? { importRowId: entry.importRowId } : undefined,
        );
      }
      for (const { transaction, provenance, importRow, attachment } of snapshot.entries) {
        if (attachment !== undefined) await writeAttachment(tx, attachment);
        if (provenance !== undefined) {
          const p = provenance.record;
          await tx.run(
            `INSERT INTO categorization_provenance
               (transaction_id, category_id, origin, rule_id, previous_category_id, previous_origin, previous_rule_id, recorded_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              transaction.id,
              p.categoryId,
              p.origin,
              p.ruleId ?? null,
              p.previous?.categoryId ?? null,
              p.previous?.origin ?? null,
              p.previous?.ruleId ?? null,
              provenance.recordedAt,
            ],
          );
        }
        if (importRow !== undefined) {
          await tx.run('INSERT INTO import_rows VALUES (?, ?, ?, ?, ?, ?)', [
            importRow.batchId,
            transaction.id,
            importRow.sourceRecord,
            importRow.sourceLine,
            importRow.dedupeKey,
            importRow.externalId ?? null,
          ]);
          await reattachToImport(tx, importRow.batchId, transaction.amount.minorUnits);
        }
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
    await assertTransactionCurrencyMatchesAccount(conn, t);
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
    await assertTransactionCurrencyMatchesAccount(conn, t);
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

// --- categorization (Stage 7) ----------------------------------------------

class SqliteCategoryRepository implements CategoryRepository {
  constructor(private readonly conn: SqliteConnection) {}

  async list(): Promise<Category[]> {
    const rows = await this.conn.all('SELECT id, name, archived FROM categories ORDER BY name');
    return rows.map(categoryFromRow);
  }

  async get(id: string): Promise<Category | undefined> {
    const row = await this.conn.get(
      'SELECT id, name, archived FROM categories WHERE id = ?',
      [id],
    );
    return row === undefined ? undefined : categoryFromRow(row);
  }

  async create(category: Category): Promise<void> {
    const existing = await this.get(category.id);
    if (existing !== undefined) throw new DuplicateRecordError('category', category.id);
    await this.assertNameAvailable(category);
    await this.conn.run('INSERT INTO categories (id, name, archived) VALUES (?, ?, ?)', [
      category.id,
      category.name,
      category.archived ? 1 : 0,
    ]);
  }

  async update(category: Category): Promise<void> {
    const existing = await this.get(category.id);
    if (existing === undefined) throw new RecordNotFoundError('category', category.id);
    await this.assertNameAvailable(category);
    await this.conn.run('UPDATE categories SET name = ?, archived = ? WHERE id = ?', [
      category.name,
      category.archived ? 1 : 0,
      category.id,
    ]);
  }

  async upsert(category: Category): Promise<void> {
    const existing = await this.get(category.id);
    if (existing === undefined) {
      await this.create(category);
      return;
    }
    await this.update(category);
  }

  /** A second category must not claim an already-used name (case-sensitive). */
  private async assertNameAvailable(category: Category): Promise<void> {
    const row = await this.conn.get(
      'SELECT id FROM categories WHERE name = ? AND id != ?',
      [category.name, category.id],
    );
    if (row !== undefined) {
      throw new DuplicateRecordError('category', category.name);
    }
  }
}

class SqliteCategorizationRuleRepository implements CategorizationRuleRepository {
  constructor(private readonly conn: SqliteConnection) {}

  private static readonly COLS =
    'id, payee_pattern, category_id, enabled, order_num';

  async list(): Promise<CategorizationRule[]> {
    const rows = await this.conn.all(
      `SELECT ${SqliteCategorizationRuleRepository.COLS} FROM categorization_rules ORDER BY order_num, id`,
    );
    return rows.map(categorizationRuleFromRow);
  }

  async get(id: string): Promise<CategorizationRule | undefined> {
    const row = await this.conn.get(
      `SELECT ${SqliteCategorizationRuleRepository.COLS} FROM categorization_rules WHERE id = ?`,
      [id],
    );
    return row === undefined ? undefined : categorizationRuleFromRow(row);
  }

  async create(rule: CategorizationRule, updatedAt?: number): Promise<void> {
    const existing = await this.get(rule.id);
    if (existing !== undefined) throw new DuplicateRecordError('categorization rule', rule.id);
    await this.assertCategoryExists(rule.categoryId);
    await this.conn.run(
      `INSERT INTO categorization_rules (id, payee_pattern, category_id, enabled, order_num, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [rule.id, rule.payeePattern, rule.categoryId, rule.enabled ? 1 : 0, rule.order, updatedAt ?? Date.now()],
    );
  }

  async update(rule: CategorizationRule, updatedAt?: number): Promise<void> {
    const existing = await this.get(rule.id);
    if (existing === undefined) throw new RecordNotFoundError('categorization rule', rule.id);
    await this.assertCategoryExists(rule.categoryId);
    await this.conn.run(
      `UPDATE categorization_rules SET payee_pattern = ?, category_id = ?, enabled = ?, order_num = ?, updated_at = ?
       WHERE id = ?`,
      [rule.payeePattern, rule.categoryId, rule.enabled ? 1 : 0, rule.order, updatedAt ?? Date.now(), rule.id],
    );
  }

  async upsert(rule: CategorizationRule, at?: number): Promise<void> {
    const existing = await this.get(rule.id);
    if (existing === undefined) {
      await this.create(rule, at);
      return;
    }
    await this.update(rule, at);
  }

  private async assertCategoryExists(categoryId: string): Promise<void> {
    const row = await this.conn.get('SELECT id FROM categories WHERE id = ?', [categoryId]);
    if (row === undefined) throw new RecordNotFoundError('category', categoryId);
  }
}

class SqliteCategorizationProvenanceRepository implements CategorizationProvenanceRepository {
  constructor(private readonly conn: SqliteConnection) {}

  private static readonly COLS =
    'transaction_id, category_id, origin, rule_id, previous_category_id, previous_origin, previous_rule_id';

  async list(): Promise<CategorizationProvenance[]> {
    const rows = await this.conn.all(
      `SELECT ${SqliteCategorizationProvenanceRepository.COLS} FROM categorization_provenance ORDER BY transaction_id`,
    );
    return rows.map(categorizationProvenanceFromRow);
  }

  async get(transactionId: string): Promise<CategorizationProvenance | undefined> {
    const row = await this.conn.get(
      `SELECT ${SqliteCategorizationProvenanceRepository.COLS} FROM categorization_provenance WHERE transaction_id = ?`,
      [transactionId],
    );
    return row === undefined ? undefined : categorizationProvenanceFromRow(row);
  }

  async listByCategory(categoryId: string): Promise<CategorizationProvenance[]> {
    const rows = await this.conn.all(
      `SELECT ${SqliteCategorizationProvenanceRepository.COLS} FROM categorization_provenance WHERE category_id = ? ORDER BY transaction_id`,
      [categoryId],
    );
    return rows.map(categorizationProvenanceFromRow);
  }

  async listByOrigin(origin: CategorizationOrigin): Promise<CategorizationProvenance[]> {
    const rows = await this.conn.all(
      `SELECT ${SqliteCategorizationProvenanceRepository.COLS} FROM categorization_provenance WHERE origin = ? ORDER BY transaction_id`,
      [origin],
    );
    return rows.map(categorizationProvenanceFromRow);
  }

  async upsert(provenance: CategorizationProvenance, recordedAt?: number): Promise<void> {
    const txn = await this.conn.get('SELECT id FROM transactions WHERE id = ?', [
      provenance.transactionId,
    ]);
    if (txn === undefined) {
      throw new RecordNotFoundError('transaction', provenance.transactionId);
    }
    await this.conn.run(
      `INSERT INTO categorization_provenance
         (transaction_id, category_id, origin, rule_id, previous_category_id, previous_origin, previous_rule_id, recorded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(transaction_id) DO UPDATE SET
         category_id = excluded.category_id,
         origin = excluded.origin,
         rule_id = excluded.rule_id,
         previous_category_id = excluded.previous_category_id,
         previous_origin = excluded.previous_origin,
         previous_rule_id = excluded.previous_rule_id,
         recorded_at = excluded.recorded_at`,
      [
        provenance.transactionId,
        provenance.categoryId,
        provenance.origin,
        provenance.ruleId ?? null,
        provenance.previous?.categoryId ?? null,
        provenance.previous?.origin ?? null,
        provenance.previous?.ruleId ?? null,
        recordedAt ?? Date.now(),
      ],
    );
  }

  async delete(transactionId: string): Promise<void> {
    await this.conn.run('DELETE FROM categorization_provenance WHERE transaction_id = ?', [
      transactionId,
    ]);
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
  categories: CategoryRepository;
  categorizationRules: CategorizationRuleRepository;
  categorizationProvenance: CategorizationProvenanceRepository;
  holdings: HoldingRepository;
  holdingPrices: HoldingPriceRepository;
  planScenarios: PlanScenarioRepository;
  recurringItems: RecurringItemRepository;
  transactionAttachments: TransactionAttachmentRepository;
  owedItems: OwedItemRepository;
} {
  const accounts = new SqliteAccountRepository(conn);
  const transactions = new SqliteTransactionRepository(conn);
  const budgetAssignments = new SqliteBudgetAssignmentRepository(conn);
  const goals = new SqliteGoalRepository(conn);
  const goalContributions = new SqliteGoalContributionRepository(conn);
  const importBatches = new SqliteImportBatchRepository(conn);
  const categories = new SqliteCategoryRepository(conn);
  const categorizationRules = new SqliteCategorizationRuleRepository(conn);
  const categorizationProvenance = new SqliteCategorizationProvenanceRepository(conn);
  const holdings = new SqliteHoldingRepository(conn);
  const holdingPrices = new SqliteHoldingPriceRepository(conn);
  const planScenarios = new SqlitePlanScenarioRepository(conn);
  const recurringItems = new SqliteRecurringItemRepository(conn);
  const transactionAttachments = new SqliteTransactionAttachmentRepository(conn);
  const owedItems = new SqliteOwedItemRepository(conn);
  return {
    accounts: guard(accounts, assertOpen) as AccountRepository,
    transactions: guard(transactions, assertOpen) as TransactionRepository,
    budgetAssignments: guard(budgetAssignments, assertOpen) as BudgetAssignmentRepository,
    goals: guard(goals, assertOpen) as GoalRepository,
    goalContributions: guard(goalContributions, assertOpen) as GoalContributionRepository,
    importBatches: guard(importBatches, assertOpen) as ImportBatchRepository,
    categories: guard(categories, assertOpen) as CategoryRepository,
    categorizationRules: guard(categorizationRules, assertOpen) as CategorizationRuleRepository,
    categorizationProvenance: guard(
      categorizationProvenance,
      assertOpen,
    ) as CategorizationProvenanceRepository,
    holdings: guard(holdings, assertOpen) as HoldingRepository,
    holdingPrices: guard(holdingPrices, assertOpen) as HoldingPriceRepository,
    planScenarios: guard(planScenarios, assertOpen) as PlanScenarioRepository,
    recurringItems: guard(recurringItems, assertOpen) as RecurringItemRepository,
    transactionAttachments: guard(transactionAttachments, assertOpen) as TransactionAttachmentRepository,
    owedItems: guard(owedItems, assertOpen) as OwedItemRepository,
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

/** The transaction columns a deletion snapshot keeps (`import_row_id` included). */
const SNAPSHOT_TXN_COLS =
  'id, account_id, date, amount_cents, currency, status, kind, category_id, transfer_id, memo, import_row_id';

const PROVENANCE_COLS =
  'transaction_id, category_id, origin, rule_id, previous_category_id, previous_origin, previous_rule_id';

/** Bound-parameter batches comfortably under SQLite's variable limit. */
const IN_CHUNK = 500;

function chunks<T>(values: readonly T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < values.length; i += IN_CHUNK) out.push(values.slice(i, i + IN_CHUNK));
  return out;
}

function placeholders(values: readonly unknown[]): string {
  return values.map(() => '?').join(',');
}

/** Run a `… IN (?)` select over `ids` in chunks; the single `(?)` is expanded. */
async function selectIn(conn: SqliteConnection, sql: string, ids: readonly string[]): Promise<SqlRow[]> {
  const rows: SqlRow[] = [];
  for (const chunk of chunks(ids)) {
    rows.push(...(await conn.all(sql.replace('IN (?)', `IN (${placeholders(chunk)})`), chunk)));
  }
  return rows;
}

function importProvenanceFromRow(row: SqlRow): ImportProvenance {
  return {
    batchId: String(row.batch_id),
    transactionId: String(row.transaction_id),
    sourceRecord: Number(row.source_record),
    sourceLine: Number(row.source_line),
    dedupeKey: String(row.dedupe_key),
    ...(row.external_id !== null && row.external_id !== undefined ? { externalId: String(row.external_id) } : {}),
  };
}