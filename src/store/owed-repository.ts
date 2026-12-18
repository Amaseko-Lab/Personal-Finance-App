/**
 * Money owed persistence (schema v12).
 *
 * Rows are notes, never ledger facts. Values are revalidated through the domain
 * factory on write and on read, so a corrupted row surfaces as an explicit error.
 */

import { Money } from '../domain/money/money';
import { compareOwed, createOwedItem, type OwedDirection, type OwedItem } from '../domain/owed';
import type { SqliteConnection, SqlRow } from '../persistence/connection';
import { InvalidStoredValueError } from '../persistence/errors';
import { assertStorableMinorUnits } from '../persistence/int64';
import { minorUnitsColumn, nullableTextColumn, textColumn } from './row-mapping';

export interface OwedItemRepository {
  /** Every item: open ones first (soonest reminder first), then settled ones, newest first. */
  list(): Promise<OwedItem[]>;
  get(id: string): Promise<OwedItem | undefined>;
  /** INSERT or REPLACE the item. */
  save(item: OwedItem): Promise<void>;
  /** DELETE the item. No error if absent; the ledger is never touched. */
  delete(id: string): Promise<void>;
}

const COLS = 'id, person, direction, amount_cents, currency, note, created_on, remind_at, settled_on, settled_transaction_id';

function itemFromRow(row: SqlRow): OwedItem {
  try {
    return createOwedItem({
      id: textColumn(row, 'id'),
      person: textColumn(row, 'person'),
      direction: textColumn(row, 'direction') as OwedDirection,
      amount: Money.fromMinorUnits(minorUnitsColumn(row, 'amount_cents'), textColumn(row, 'currency')),
      note: nullableTextColumn(row, 'note'),
      createdOn: textColumn(row, 'created_on'),
      remindAt: nullableTextColumn(row, 'remind_at'),
      settledOn: nullableTextColumn(row, 'settled_on'),
      settledTransactionId: nullableTextColumn(row, 'settled_transaction_id'),
    });
  } catch (err) {
    throw new InvalidStoredValueError(`stored owed item failed to map: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Write one item on `conn` (also used by restore, inside its transaction). */
export async function writeOwedItem(conn: Pick<SqliteConnection, 'run'>, item: OwedItem): Promise<void> {
  const valid = createOwedItem(item);
  await conn.run(
    `INSERT OR REPLACE INTO owed_items (${COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      valid.id,
      valid.person,
      valid.direction,
      assertStorableMinorUnits(valid.amount.minorUnits),
      valid.amount.currency,
      valid.note ?? null,
      valid.createdOn,
      valid.remindAt ?? null,
      valid.settledOn ?? null,
      valid.settledTransactionId ?? null,
    ],
  );
}

export class SqliteOwedItemRepository implements OwedItemRepository {
  constructor(private readonly conn: SqliteConnection) {}

  async list(): Promise<OwedItem[]> {
    return (await this.conn.all(`SELECT ${COLS} FROM owed_items`)).map(itemFromRow).sort(compareOwed);
  }

  async get(id: string): Promise<OwedItem | undefined> {
    const row = await this.conn.get(`SELECT ${COLS} FROM owed_items WHERE id = ?`, [id]);
    return row === undefined ? undefined : itemFromRow(row);
  }

  async save(item: OwedItem): Promise<void> {
    await writeOwedItem(this.conn, item);
  }

  async delete(id: string): Promise<void> {
    await this.conn.run('DELETE FROM owed_items WHERE id = ?', [id]);
  }
}
