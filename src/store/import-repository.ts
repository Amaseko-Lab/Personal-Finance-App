import type { Transaction } from '../domain/ledger/transaction';
import type { SqliteConnection, SqlValue } from '../persistence/connection';
import { InvalidInputError, RecordNotFoundError } from '../persistence/errors';
import { assertStorableMinorUnits } from '../persistence/int64';

export interface ImportBatch {
  readonly id: string;
  readonly accountId: string;
  readonly sourceName: string;
  readonly adapterVersion: string;
  readonly importedAt: number;
  readonly acceptedCount: number;
  readonly acceptedTotalCents: bigint;
  readonly currency: string;
}

export interface ImportProvenance {
  readonly batchId: string;
  readonly transactionId: string;
  readonly sourceRecord: number;
  readonly sourceLine: number;
  readonly dedupeKey: string;
  readonly externalId?: string | undefined;
}

export interface ImportCommitInput {
  readonly batch: ImportBatch;
  readonly rows: readonly {
    readonly transaction: Transaction;
    readonly provenance: Omit<ImportProvenance, 'batchId' | 'transactionId'>;
  }[];
}

export interface ImportBatchRepository {
  get(id: string): Promise<ImportBatch | undefined>;
  list(): Promise<ImportBatch[]>;
  listRows(id: string): Promise<ImportProvenance[]>;
  findExistingDedupeKeys(keys: readonly string[]): Promise<Set<string>>;
  /** For each persisted dedupe key among `keys`, the ledger transaction that owns it. */
  findTransactionIdsByDedupeKeys(keys: readonly string[]): Promise<Map<string, string>>;
  /** Every ledger transaction that was written by an import batch. */
  listImportedTransactionIds(): Promise<Set<string>>;
  commit(input: ImportCommitInput): Promise<void>;
  undo(id: string): Promise<void>;
}

function required(value: string, name: string): void {
  if (!value) throw new InvalidInputError(`${name} must be non-empty`);
}

/**
 * A batch's count and net total are derived from the rows it still owns, never
 * read from the columns written at import time. Deleting or re-amounting an
 * imported transaction is normal use; the columns would go stale and every
 * backup or sync snapshot built from them would then fail validation. (The
 * stored columns are still written at commit, but only as the import-time
 * record.)
 */
const BATCH_SELECT = `SELECT b.id, b.account_id, b.source_name, b.adapter_version, b.imported_at, b.currency,
  (SELECT COUNT(*) FROM import_rows r WHERE r.batch_id = b.id) AS accepted_count,
  COALESCE((SELECT SUM(t.amount_cents) FROM import_rows r JOIN transactions t ON t.id = r.transaction_id WHERE r.batch_id = b.id), 0) AS accepted_total_cents
  FROM import_batches b`;

export class SqliteImportBatchRepository implements ImportBatchRepository {
  constructor(private readonly connection: SqliteConnection) {}

  async get(id: string): Promise<ImportBatch | undefined> {
    const row = await this.connection.get(`${BATCH_SELECT} WHERE b.id = ?`, [id]);
    return row === undefined ? undefined : this.toBatch(row);
  }

  async list(): Promise<ImportBatch[]> {
    const rows = await this.connection.all(`${BATCH_SELECT} ORDER BY b.imported_at, b.id`);
    return rows.map((row) => this.toBatch(row));
  }

  async listRows(id: string): Promise<ImportProvenance[]> {
    const rows = await this.connection.all(
      'SELECT * FROM import_rows WHERE batch_id = ? ORDER BY source_record',
      [id],
    );
    return rows.map((row) => ({
      batchId: String(row.batch_id),
      transactionId: String(row.transaction_id),
      sourceRecord: Number(row.source_record),
      sourceLine: Number(row.source_line),
      dedupeKey: String(row.dedupe_key),
      externalId: row.external_id == null ? undefined : String(row.external_id),
    }));
  }

  async findExistingDedupeKeys(keys: readonly string[]): Promise<Set<string>> {
    if (keys.length === 0) return new Set<string>();
    const uniqueKeys = [...new Set(keys)];
    const placeholders = uniqueKeys.map(() => '?').join(',');
    const rows = await this.connection.all(
      `SELECT dedupe_key FROM import_rows WHERE dedupe_key IN (${placeholders})`,
      uniqueKeys,
    );
    return new Set(rows.map((row) => String(row.dedupe_key)));
  }

  async findTransactionIdsByDedupeKeys(keys: readonly string[]): Promise<Map<string, string>> {
    if (keys.length === 0) return new Map<string, string>();
    const uniqueKeys = [...new Set(keys)];
    const placeholders = uniqueKeys.map(() => '?').join(',');
    const rows = await this.connection.all(
      `SELECT dedupe_key, transaction_id FROM import_rows WHERE dedupe_key IN (${placeholders})`,
      uniqueKeys,
    );
    return new Map(rows.map((row) => [String(row.dedupe_key), String(row.transaction_id)] as const));
  }

  async listImportedTransactionIds(): Promise<Set<string>> {
    const rows = await this.connection.all('SELECT transaction_id FROM import_rows');
    return new Set(rows.map((row) => String(row.transaction_id)));
  }

  async commit({ batch, rows }: ImportCommitInput): Promise<void> {
    required(batch.id, 'id');
    required(batch.accountId, 'accountId');
    required(batch.sourceName, 'sourceName');
    required(batch.adapterVersion, 'adapterVersion');
    required(batch.currency, 'currency');
    if (
      !Number.isSafeInteger(batch.importedAt) ||
      !Number.isSafeInteger(batch.acceptedCount) ||
      batch.acceptedCount < 0 ||
      batch.acceptedCount !== rows.length
    ) {
      throw new InvalidInputError('invalid import batch count/timestamp');
    }
    assertStorableMinorUnits(batch.acceptedTotalCents);

    const account = await this.connection.get(
      'SELECT currency, archived FROM accounts WHERE id = ?',
      [batch.accountId],
    );
    if (account === undefined) {
      throw new RecordNotFoundError('account', batch.accountId);
    }
    if (account.currency !== batch.currency) {
      throw new InvalidInputError('batch currency must match account');
    }
    if (account.archived === 1 || account.archived === '1') {
      throw new InvalidInputError('cannot import into an archived account');
    }

    const sourceRecords = new Set<number>();
    const dedupeKeys = new Set<string>();
    const transactionIds = new Set<string>();
    let total = 0n;
    for (const { transaction, provenance } of rows) {
      required(provenance.dedupeKey, 'dedupeKey');
      if (
        !Number.isSafeInteger(provenance.sourceRecord) ||
        provenance.sourceRecord <= 0 ||
        !Number.isSafeInteger(provenance.sourceLine) ||
        provenance.sourceLine <= 0 ||
        sourceRecords.has(provenance.sourceRecord) ||
        dedupeKeys.has(provenance.dedupeKey) ||
        transactionIds.has(transaction.id)
      ) {
        throw new InvalidInputError('invalid or duplicate import identity');
      }
      sourceRecords.add(provenance.sourceRecord);
      dedupeKeys.add(provenance.dedupeKey);
      transactionIds.add(transaction.id);

      if (
        transaction.accountId !== batch.accountId ||
        transaction.amount.currency !== batch.currency ||
        (transaction.kind !== 'income' && transaction.kind !== 'expense') ||
        (transaction.status !== 'pending' && transaction.status !== 'cleared') ||
        transaction.splits.length > 0 ||
        transaction.categoryId !== undefined ||
        transaction.transferId !== undefined ||
        transaction.amount.isZero() ||
        (transaction.kind === 'income' && transaction.amount.isNegative()) ||
        (transaction.kind === 'expense' && !transaction.amount.isNegative())
      ) {
        throw new InvalidInputError(`transaction '${transaction.id}' is not import-owned`);
      }
      assertStorableMinorUnits(transaction.amount.minorUnits);
      total += transaction.amount.minorUnits;
    }
    if (total !== batch.acceptedTotalCents) {
      throw new InvalidInputError('accepted total does not match rows');
    }

    await this.connection.transaction(async (tx) => {
      await tx.run(
        'INSERT INTO import_batches VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [
          batch.id,
          batch.accountId,
          batch.sourceName,
          batch.adapterVersion,
          batch.importedAt,
          batch.acceptedCount,
          batch.acceptedTotalCents,
          batch.currency,
        ],
      );
      for (const { transaction, provenance } of rows) {
        await tx.run(
          'INSERT INTO transactions(id, account_id, date, amount_cents, currency, status, kind, category_id, transfer_id, memo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [
            transaction.id,
            transaction.accountId,
            String(transaction.date),
            transaction.amount.minorUnits,
            transaction.amount.currency,
            transaction.status,
            transaction.kind,
            null,
            null,
            transaction.memo ?? null,
          ],
        );
        await tx.run(
          'INSERT INTO import_rows VALUES (?, ?, ?, ?, ?, ?)',
          [
            batch.id,
            transaction.id,
            provenance.sourceRecord,
            provenance.sourceLine,
            provenance.dedupeKey,
            provenance.externalId ?? null,
          ],
        );
      }
    });
  }

  async undo(id: string): Promise<void> {
    await this.connection.transaction(async (tx) => {
      const batch = await new SqliteImportBatchRepository(tx).get(id);
      if (batch === undefined) throw new RecordNotFoundError('import batch', id);

      const rows = await tx.all(
        'SELECT transaction_id FROM import_rows WHERE batch_id = ? ORDER BY source_record',
        [id],
      );
      const transactionIds = rows.map((row) => String(row.transaction_id));
      if (transactionIds.length !== batch.acceptedCount) {
        throw new InvalidInputError(`import batch '${id}' ownership is incomplete`);
      }
      if (transactionIds.length > 0) {
        const placeholders = transactionIds.map(() => '?').join(',');
        const ownedTransactions = await tx.all(
          `SELECT id FROM transactions WHERE id IN (${placeholders})`,
          transactionIds,
        );
        if (ownedTransactions.length !== transactionIds.length) {
          throw new InvalidInputError(`import batch '${id}' ownership is incomplete`);
        }
        // An imported row later linked into a transfer cannot be removed alone:
        // deleting one leg would orphan its pair. Refuse the whole undo instead.
        const linked = await tx.all(
          `SELECT id FROM transactions WHERE id IN (${placeholders}) AND transfer_id IS NOT NULL`,
          transactionIds,
        );
        if (linked.length > 0) {
          throw new InvalidInputError(
            `import batch '${id}' cannot be undone: ${linked.length} of its transactions are now part of a transfer`,
          );
        }
        await tx.run(
          `DELETE FROM transactions WHERE id IN (${placeholders})`,
          transactionIds,
        );
      }
      await tx.run('DELETE FROM import_batches WHERE id = ?', [id]);
    });
  }

  private toBatch(row: Record<string, SqlValue | undefined>): ImportBatch {
    return {
      id: String(row.id),
      accountId: String(row.account_id),
      sourceName: String(row.source_name),
      adapterVersion: String(row.adapter_version),
      importedAt: Number(row.imported_at),
      acceptedCount: Number(row.accepted_count),
      acceptedTotalCents: BigInt(row.accepted_total_cents as string | number | bigint),
      currency: String(row.currency),
    };
  }
}
