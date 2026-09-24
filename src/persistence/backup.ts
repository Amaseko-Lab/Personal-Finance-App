import type { Account } from '../domain/ledger/account';
import type { Transaction } from '../domain/ledger/transaction';
import type { BudgetAssignment } from '../domain/budget/assignment';
import { createTransaction } from '../domain/ledger/transaction';
import { createBudgetAssignment } from '../domain/budget/assignment';
import { Money } from '../domain/money/money';
import type { PersistenceStore } from './sqlite-repos';
import { BackupError } from './errors';

/**
 * Logical JSON backup format (spike brief §14–§16).
 *
 * A full, restore-capable backup of every tested domain record, carrying
 * explicit metadata:
 *   - `formatVersion` — the backup-file format version (NOT the SQLite schema
 *     version); restore rejects unknown formats.
 *   - `schemaVersion` — the application/schema version that produced it
 *     (informational; the restore path re-runs migrations to the current
 *     schema, so it never depends on the source's schema).
 *   - `currency` — domain context; never used to format amounts.
 *   - `created` — export timestamp (metadata only; not required for restore).
 *
 * Money is serialized via `Money.toJSON()` — an exact integer minor-unit
 * string plus currency code — so no precision is lost and restore never
 * depends on formatted currency strings. IDs, transfer links (`transferId`),
 * splits, and budget assignments are all preserved.
 */
export const BACKUP_FORMAT_VERSION = 1;

interface BackupMoney {
  readonly minorUnits: string;
  readonly currency: string;
}

export interface BackupTransaction {
  readonly id: string;
  readonly accountId: string;
  readonly date: string;
  readonly amount: BackupMoney;
  readonly status: 'pending' | 'cleared';
  readonly kind: Transaction['kind'];
  readonly categoryId?: string;
  readonly transferId?: string;
  readonly memo?: string;
  readonly splits?: readonly { readonly categoryId: string; readonly amount: BackupMoney }[];
}

export interface BackupAssignment {
  readonly categoryId: string;
  readonly month: string;
  readonly assigned: BackupMoney;
  readonly rollover: BudgetAssignment['rollover'];
}

export interface BackupData {
  readonly formatVersion: number;
  readonly schemaVersion: number;
  readonly currency: string;
  readonly created?: string;
  readonly accounts: readonly Account[];
  readonly transactions: readonly BackupTransaction[];
  readonly budgetAssignments: readonly BackupAssignment[];
}

// --- Serialization ----------------------------------------------------------

function serializeMoney(money: Money): BackupMoney {
  const j = money.toJSON();
  return { minorUnits: j.minorUnits, currency: j.currency };
}

function serializeTransaction(t: Transaction): BackupTransaction {
  const opts: { categoryId?: string; transferId?: string; memo?: string } = {};
  if (t.splits.length === 0 && t.categoryId !== undefined) opts.categoryId = t.categoryId;
  if (t.transferId !== undefined) opts.transferId = t.transferId;
  if (t.memo !== undefined) opts.memo = t.memo;
  return {
    id: t.id,
    accountId: t.accountId,
    date: String(t.date),
    amount: serializeMoney(t.amount),
    status: t.status,
    kind: t.kind,
    ...opts,
    ...(t.splits.length > 0
      ? {
          splits: t.splits.map((s) => ({
            categoryId: s.categoryId,
            amount: serializeMoney(s.amount),
          })),
        }
      : {}),
  };
}

/** Read every domain record from `store` and wrap it in a versioned backup. */
export async function exportBackup(
  store: PersistenceStore,
  meta?: { readonly created?: string },
): Promise<BackupData> {
  const [accounts, transactions, budgetAssignments] = await Promise.all([
    store.accounts.list(),
    store.transactions.list(),
    store.budgetAssignments.list(),
  ]);
  const currency =
    accounts[0]?.currency ?? budgetAssignments[0]?.assigned.currency ?? 'USD';
  return {
    formatVersion: BACKUP_FORMAT_VERSION,
    schemaVersion: 2,
    currency,
    ...(meta?.created !== undefined ? { created: meta.created } : {}),
    accounts,
    transactions: transactions.map(serializeTransaction),
    budgetAssignments: budgetAssignments.map((a) => ({
      categoryId: a.categoryId,
      month: a.month,
      assigned: serializeMoney(a.assigned),
      rollover: a.rollover,
    })),
  };
}

/** Pretty-printed JSON string form of {@link exportBackup}. */
export async function exportBackupJSON(
  store: PersistenceStore,
  meta?: { readonly created?: string },
): Promise<string> {
  return JSON.stringify(await exportBackup(store, meta), null, 2);
}

// --- Deserialization --------------------------------------------------------

function parseBackup(data: unknown): BackupData {
  if (typeof data !== 'object' || data === null) {
    throw new BackupError('backup payload must be a JSON object');
  }
  const b = data as Record<string, unknown>;
  if (b.formatVersion !== BACKUP_FORMAT_VERSION) {
    throw new BackupError(
      `unsupported backup format version ${String(b.formatVersion)}; this build supports ${BACKUP_FORMAT_VERSION}`,
    );
  }
  if (!Array.isArray(b.transactions) || !Array.isArray(b.budgetAssignments)) {
    throw new BackupError('backup is missing transactions or budgetAssignments arrays');
  }
  return b as unknown as BackupData;
}

function fromMoney(m: BackupMoney): Money {
  return Money.fromJSON({ minorUnits: m.minorUnits, currency: m.currency });
}

function deserializeTransactions(backup: BackupData): Transaction[] {
  return backup.transactions.map((t) =>
    createTransaction({
      id: t.id,
      accountId: t.accountId,
      date: t.date,
      amount: fromMoney(t.amount),
      status: t.status,
      kind: t.kind,
      ...(t.categoryId !== undefined ? { categoryId: t.categoryId } : {}),
      ...(t.transferId !== undefined ? { transferId: t.transferId } : {}),
      ...(t.memo !== undefined ? { memo: t.memo } : {}),
      ...(t.splits !== undefined && t.splits.length > 0
        ? {
            splits: t.splits.map((s) => ({
              categoryId: s.categoryId,
              amount: fromMoney(s.amount),
            })),
          }
        : {}),
    }),
  );
}

function deserializeAssignments(backup: BackupData): BudgetAssignment[] {
  return backup.budgetAssignments.map((a) =>
    createBudgetAssignment({
      categoryId: a.categoryId,
      month: a.month,
      assigned: fromMoney(a.assigned),
      rollover: a.rollover,
    }),
  );
}

// --- Restore ---------------------------------------------------------------

/**
 * Restore a backup into `store`, replacing its contents. Runs as one atomic
 * write: the store is cleared (children before parents, respecting foreign
 * keys) and repopulated inside a single transaction, so a failure mid-restore
 * leaves no half-imported dataset.
 */
export async function restoreBackup(store: PersistenceStore, data: unknown): Promise<void> {
  const backup = parseBackup(data);
  const transactions = deserializeTransactions(backup);
  const assignments = deserializeAssignments(backup);

  await store.transaction(async (store) => {
    for (const a of await store.budgetAssignments.list()) {
      await store.budgetAssignments.delete(a.categoryId, a.month);
    }
    for (const t of await store.transactions.list()) {
      await store.transactions.delete(t.id);
    }
    for (const a of await store.accounts.list()) {
      await store.accounts.delete(a.id);
    }
    for (const account of backup.accounts) {
      await store.accounts.save(account);
    }
    await store.transactions.saveMany(transactions);
    for (const a of assignments) {
      await store.budgetAssignments.save(a);
    }
  });
}

/** Restore from a JSON string produced by {@link exportBackupJSON}. */
export async function restoreBackupJSON(store: PersistenceStore, json: string): Promise<void> {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new BackupError('backup JSON is not valid JSON');
  }
  await restoreBackup(store, data);
}
