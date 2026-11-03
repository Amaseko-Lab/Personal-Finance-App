/**
 * Repeating bills persistence (issue #130, schema v9).
 *
 * A row is a schedule, never a ledger fact. Values are revalidated through
 * the domain factory on write and on read, so a corrupted row surfaces as an
 * explicit error, and a bill's currency must match its account's so a
 * confirmed bill can always be written to the ledger.
 */

import { Money } from '../domain/money/money';
import { createRecurringItem, type RecurringFrequency, type RecurringItem } from '../domain/recurring';
import type { SqliteConnection, SqlRow } from '../persistence/connection';
import { InvalidInputError, InvalidStoredValueError, RecordNotFoundError } from '../persistence/errors';
import { assertStorableMinorUnits } from '../persistence/int64';
import { minorUnitsColumn, nullableTextColumn, textColumn } from './row-mapping';

export interface RecurringItemRepository {
  /** Every repeating item, soonest next date first. */
  list(): Promise<RecurringItem[]>;
  get(id: string): Promise<RecurringItem | undefined>;
  /** INSERT or REPLACE the item. */
  save(item: RecurringItem): Promise<void>;
  /** DELETE the item. No error if absent; the ledger is never touched. */
  delete(id: string): Promise<void>;
}

const COLS = 'id, account_id, payee, amount_cents, currency, category_id, frequency, next_date, day_of_month';

function itemFromRow(row: SqlRow): RecurringItem {
  try {
    return createRecurringItem({
      id: textColumn(row, 'id'),
      accountId: textColumn(row, 'account_id'),
      payee: textColumn(row, 'payee'),
      amount: Money.fromMinorUnits(minorUnitsColumn(row, 'amount_cents'), textColumn(row, 'currency')),
      categoryId: nullableTextColumn(row, 'category_id'),
      frequency: textColumn(row, 'frequency') as RecurringFrequency,
      nextDate: textColumn(row, 'next_date'),
      dayOfMonth: Number(row.day_of_month),
    });
  } catch (err) {
    throw new InvalidStoredValueError(`stored repeating item failed to map: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export class SqliteRecurringItemRepository implements RecurringItemRepository {
  constructor(private readonly conn: SqliteConnection) {}

  async list(): Promise<RecurringItem[]> {
    return (await this.conn.all(`SELECT ${COLS} FROM recurring_items ORDER BY next_date, payee, id`)).map(itemFromRow);
  }

  async get(id: string): Promise<RecurringItem | undefined> {
    const row = await this.conn.get(`SELECT ${COLS} FROM recurring_items WHERE id = ?`, [id]);
    return row === undefined ? undefined : itemFromRow(row);
  }

  async save(item: RecurringItem): Promise<void> {
    // Revalidate so no caller can persist an unchecked value.
    const valid = createRecurringItem(item);
    const account = await this.conn.get('SELECT currency FROM accounts WHERE id = ?', [valid.accountId]);
    if (account === undefined) throw new RecordNotFoundError('account', valid.accountId);
    if (String(account.currency) !== valid.amount.currency) {
      throw new InvalidInputError(`repeating item '${valid.id}' is in ${valid.amount.currency} but its account is in ${String(account.currency)}`);
    }
    await this.conn.run(
      `INSERT OR REPLACE INTO recurring_items (${COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        valid.id,
        valid.accountId,
        valid.payee,
        assertStorableMinorUnits(valid.amount.minorUnits),
        valid.amount.currency,
        valid.categoryId ?? null,
        valid.frequency,
        valid.nextDate,
        valid.dayOfMonth,
      ],
    );
  }

  async delete(id: string): Promise<void> {
    await this.conn.run('DELETE FROM recurring_items WHERE id = ?', [id]);
  }
}
