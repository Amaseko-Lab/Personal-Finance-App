/**
 * Transaction notes and receipt photos (schema v11).
 *
 * One optional row per ledger transaction, kept in its own table so every
 * existing transaction write leaves it alone. Values are revalidated through
 * the domain factory on write and on read, so a corrupted row surfaces as an
 * explicit error. A row is removed with its transaction (FK cascade).
 */

import { createTransactionAttachment, type TransactionAttachment } from '../domain/ledger/attachment';
import type { SqliteConnection, SqlRow } from '../persistence/connection';
import { InvalidStoredValueError, RecordNotFoundError } from '../persistence/errors';
import { nullableTextColumn, textColumn } from './row-mapping';

/** What a list needs to know about a row's attachment, without loading the photo. */
export interface AttachmentSummary {
  readonly note?: string;
  readonly hasReceipt: boolean;
}

export interface TransactionAttachmentRepository {
  /** Every note and photo, by transaction id (photos included; used by backup). */
  list(): Promise<TransactionAttachment[]>;
  get(transactionId: string): Promise<TransactionAttachment | undefined>;
  /** Each row's note and whether it has a photo, without reading any photo. */
  summaries(): Promise<Map<string, AttachmentSummary>>;
  /**
   * Keep exactly this note and photo for the transaction. An attachment with
   * neither (`undefined`, or both empty) removes the row. Throws
   * {@link RecordNotFoundError} when the transaction does not exist.
   */
  save(transactionId: string, attachment: { readonly note?: string | null; readonly receipt?: TransactionAttachment['receipt'] | null }): Promise<TransactionAttachment | undefined>;
  /** Remove the note and photo. No error if there are none. */
  delete(transactionId: string): Promise<void>;
}

export const ATTACHMENT_COLS = 'transaction_id, note, receipt_mime, receipt_data';

function blobColumn(row: SqlRow, column: string): Uint8Array | undefined {
  const value = row[column];
  if (value === null || value === undefined) return undefined;
  if (value instanceof Uint8Array) return value;
  throw new InvalidStoredValueError(`stored column ${column} is not a picture`);
}

/** Map a `transaction_attachments` row (all of {@link ATTACHMENT_COLS}). */
export function attachmentFromRow(row: SqlRow): TransactionAttachment {
  const transactionId = textColumn(row, 'transaction_id');
  const data = blobColumn(row, 'receipt_data');
  const mime = nullableTextColumn(row, 'receipt_mime');
  let attachment: TransactionAttachment | undefined;
  try {
    attachment = createTransactionAttachment({
      transactionId,
      note: nullableTextColumn(row, 'note') ?? null,
      receipt: data !== undefined && mime !== undefined ? { mime, data } : null,
    });
  } catch (err) {
    throw new InvalidStoredValueError(`stored note or photo for '${transactionId}' failed to map: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (attachment === undefined) throw new InvalidStoredValueError(`stored attachment for '${transactionId}' is empty`);
  return attachment;
}

/** INSERT OR REPLACE one validated attachment (the caller has checked the transaction exists). */
export async function writeAttachment(conn: SqliteConnection, attachment: TransactionAttachment): Promise<void> {
  await conn.run(
    `INSERT OR REPLACE INTO transaction_attachments (${ATTACHMENT_COLS}) VALUES (?, ?, ?, ?)`,
    [attachment.transactionId, attachment.note ?? null, attachment.receipt?.mime ?? null, attachment.receipt?.data ?? null],
  );
}

export class SqliteTransactionAttachmentRepository implements TransactionAttachmentRepository {
  constructor(private readonly conn: SqliteConnection) {}

  async list(): Promise<TransactionAttachment[]> {
    return (await this.conn.all(`SELECT ${ATTACHMENT_COLS} FROM transaction_attachments ORDER BY transaction_id`)).map(attachmentFromRow);
  }

  async get(transactionId: string): Promise<TransactionAttachment | undefined> {
    const row = await this.conn.get(`SELECT ${ATTACHMENT_COLS} FROM transaction_attachments WHERE transaction_id = ?`, [transactionId]);
    return row === undefined ? undefined : attachmentFromRow(row);
  }

  async summaries(): Promise<Map<string, AttachmentSummary>> {
    const rows = await this.conn.all(
      'SELECT transaction_id, note, receipt_data IS NOT NULL AS has_receipt FROM transaction_attachments',
    );
    const out = new Map<string, AttachmentSummary>();
    for (const row of rows) {
      const note = nullableTextColumn(row, 'note');
      out.set(textColumn(row, 'transaction_id'), {
        ...(note !== undefined ? { note } : {}),
        hasReceipt: Number(row.has_receipt) === 1,
      });
    }
    return out;
  }

  async save(
    transactionId: string,
    input: { readonly note?: string | null; readonly receipt?: TransactionAttachment['receipt'] | null },
  ): Promise<TransactionAttachment | undefined> {
    const attachment = createTransactionAttachment({ transactionId, note: input.note ?? null, receipt: input.receipt ?? null });
    if ((await this.conn.get('SELECT 1 AS present FROM transactions WHERE id = ?', [transactionId])) === undefined) {
      throw new RecordNotFoundError('transaction', transactionId);
    }
    if (attachment === undefined) {
      await this.delete(transactionId);
      return undefined;
    }
    await writeAttachment(this.conn, attachment);
    return attachment;
  }

  async delete(transactionId: string): Promise<void> {
    await this.conn.run('DELETE FROM transaction_attachments WHERE transaction_id = ?', [transactionId]);
  }
}
