/**
 * Production backup/export/restore.
 *
 * ## Format
 * A versioned logical JSON backup (`BACKUP_FORMAT_VERSION = 1`) carrying the
 * app schema version at export, the authoritative fact tables (accounts,
 * transactions — including transfer legs and split children — and budget
 * assignments) and exact Money as integer minor-unit strings. **No derived
 * values are stored** (balances, net worth, budget remaining are recomputed
 * after restore); IDs, dates, statuses, transfer links and split children are
 * all preserved.
 *
 * ## Restore semantics — REPLACE
 * Restore **replaces** the current database contents: the backup is validated
 * fully BEFORE any destructive write, then the store is cleared and
 * repopulated inside one atomic transaction. If validation fails or the
 * transaction fails, the existing user database is left untouched — a malformed
 * or incompatible backup can never destroy live data.
 *
 * ## Validation
 * Arbitrary imported JSON is never trusted. `validateBackup` checks structure,
 * version (rejecting unknown/future formats), enum values, Money strings,
 * dates/months, reference integrity (transactions→accounts), transfer pairing,
 * split reconciliation, and duplicate detection. Every failure is an explicit
 * {@link BackupError} with a specific message.
 */

import type { SqliteConnection } from '../persistence/connection';
import type { Account } from '../domain/ledger/account';
import type { Transaction } from '../domain/ledger/transaction';
import { createTransaction } from '../domain/ledger/transaction';
import type { BudgetAssignment } from '../domain/budget/assignment';
import { createBudgetAssignment } from '../domain/budget/assignment';
import {
  createGoal,
  createGoalContribution,
  type Goal,
  type GoalContribution,
} from '../domain/goals/goal';
import { month } from '../domain/budget/month';
import { calendarDate } from '../domain/ledger/calendar-date';
import { Money } from '../domain/money/money';
import { BackupError } from '../persistence/errors';
import type { AccountRepository, TransactionRepository, BudgetAssignmentRepository, GoalRepository, GoalContributionRepository } from './repositories';

export const BACKUP_FORMAT_VERSION = 1;

export interface BackupMoney {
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

export interface BackupGoal {
  readonly id: string;
  readonly name: string;
  readonly target: BackupMoney;
  readonly targetMonth?: string;
  readonly accountId?: string;
  readonly categoryId?: string;
}

export interface BackupGoalContribution {
  readonly id: string;
  readonly goalId: string;
  readonly date: string;
  readonly amount: BackupMoney;
}

export interface BackupData {
  readonly formatVersion: number;
  readonly schemaVersion: number;
  readonly currency: string;
  readonly created?: string;
  readonly accounts: readonly Account[];
  readonly transactions: readonly BackupTransaction[];
  readonly budgetAssignments: readonly BackupAssignment[];
  /**
   * Savings goals + their contribution records (authoritative inputs only —
   * never derived progress). Optional fields so a **pre-goals (v1) backup**
   * still validates: a missing array restores as empty. Format version stays 1
   * because the change is purely additive.
   */
  readonly goals?: readonly BackupGoal[];
  readonly goalContributions?: readonly BackupGoalContribution[];
}

// --- Export -----------------------------------------------------------------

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

/**
 * Export the full authoritative dataset as a versioned backup. Reads only
 * authoritative fact tables; never includes derived balances or totals.
 */
export async function exportBackup(
  accounts: AccountRepository,
  transactions: TransactionRepository,
  budgetAssignments: BudgetAssignmentRepository,
  sqliteSchemaVersion: number,
  meta?: { readonly created?: string },
  goals?: GoalRepository,
  goalContributions?: GoalContributionRepository,
): Promise<BackupData> {
  const [accountRows, txnRows, assignmentRows, goalRows, contributionRows] = await Promise.all([
    accounts.list(),
    transactions.list(),
    budgetAssignments.list(),
    goals !== undefined ? goals.list() : Promise.resolve([]),
    goalContributions !== undefined ? goalContributions.list() : Promise.resolve([]),
  ]);
  const currency =
    accountRows[0]?.currency ?? assignmentRows[0]?.assigned.currency ?? 'USD';
  return {
    formatVersion: BACKUP_FORMAT_VERSION,
    schemaVersion: sqliteSchemaVersion,
    currency,
    ...(meta?.created !== undefined ? { created: meta.created } : {}),
    accounts: accountRows,
    transactions: txnRows.map(serializeTransaction),
    budgetAssignments: assignmentRows.map((a) => ({
      categoryId: a.categoryId,
      month: a.month,
      assigned: serializeMoney(a.assigned),
      rollover: a.rollover,
    })),
    goals: goalRows.map(serializeGoal),
    goalContributions: contributionRows.map((c) => ({
      id: c.id,
      goalId: c.goalId,
      date: c.date,
      amount: serializeMoney(c.amount),
    })),
  };
}

function serializeGoal(g: Goal): BackupGoal {
  return {
    id: g.id,
    name: g.name,
    target: serializeMoney(g.target),
    ...(g.targetMonth !== undefined ? { targetMonth: String(g.targetMonth) } : {}),
    ...(g.accountId !== undefined ? { accountId: g.accountId } : {}),
    ...(g.categoryId !== undefined ? { categoryId: g.categoryId } : {}),
  };
}

/** Pretty-printed JSON form of {@link exportBackup}. */
export async function exportBackupJSON(
  accounts: AccountRepository,
  transactions: TransactionRepository,
  budgetAssignments: BudgetAssignmentRepository,
  sqliteSchemaVersion: number,
  meta?: { readonly created?: string },
  goals?: GoalRepository,
  goalContributions?: GoalContributionRepository,
): Promise<string> {
  const backup = await exportBackup(accounts, transactions, budgetAssignments, sqliteSchemaVersion, meta, goals, goalContributions);
  return JSON.stringify(backup);
}

// --- Validation -------------------------------------------------------------

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function moneyFromBackup(m: unknown, where: string): Money {
  if (!isRecord(m)) throw new BackupError(`invalid money in ${where}: not an object`);
  const { minorUnits, currency } = m as { minorUnits?: unknown; currency?: unknown };
  if (typeof minorUnits !== 'string' || !/^-?\d+$/.test(minorUnits)) {
    throw new BackupError(`invalid money in ${where}: minorUnits must be an integer string`);
  }
  if (typeof currency !== 'string' || currency.length === 0) {
    throw new BackupError(`invalid money in ${where}: currency must be a non-empty string`);
  }
  // Money.fromJSON validates the currency code strictly.
  return Money.fromJSON({ minorUnits, currency });
}

function asString(v: unknown, where: string): string {
  if (typeof v !== 'string' || v.length === 0) {
    throw new BackupError(`${where} must be a non-empty string`);
  }
  return v;
}

/**
 * Validate a backup payload completely. Throws {@link BackupError} with a
 * specific message on the first problem found. Checks: top-level shape and
 * version; enums; Money strings; dates/months; account reference integrity;
 * transfer pairing; split reconciliation; duplicate ids.
 */
export function validateBackup(data: unknown): BackupData {
  if (!isRecord(data)) throw new BackupError('backup must be a JSON object');
  if (data.formatVersion !== BACKUP_FORMAT_VERSION) {
    throw new BackupError(
      `unsupported backup format version ${String(data.formatVersion)}; this build supports ${BACKUP_FORMAT_VERSION}`,
    );
  }
  if (typeof data.schemaVersion !== 'number' || data.schemaVersion < 1) {
    throw new BackupError('backup must carry a positive numeric schemaVersion');
  }
  if (!Array.isArray(data.accounts)) throw new BackupError('backup is missing accounts array');
  if (!Array.isArray(data.transactions)) throw new BackupError('backup is missing transactions array');
  if (!Array.isArray(data.budgetAssignments)) throw new BackupError('backup is missing budgetAssignments array');

  const accounts = data.accounts as unknown[];
  const transactions = data.transactions as unknown[];
  const assignments = data.budgetAssignments as unknown[];

  // Account reference + duplicate-id set (used by transfer/id checks too).
  const accountIds = new Set<string>();
  for (const a of accounts) {
    if (!isRecord(a)) throw new BackupError('each account must be an object');
    const id = asString(a.id, 'account id');
    const name = asString(a.name, 'account name');
    const type = asString(a.type, 'account type');
    const currency = asString(a.currency, 'account currency');
    if (!['checking', 'savings', 'credit', 'cash', 'investment', 'liability'].includes(type)) {
      throw new BackupError(`invalid account type '${type}'`);
    }
    // currency validation via a throwaway Money-less check:
    if (!/^[A-Z]{3}$/.test(currency)) throw new BackupError(`invalid account currency '${currency}'`);
    if (accountIds.has(id)) throw new BackupError(`duplicate account id '${id}'`);
    accountIds.add(id);
    void name;
  }

  const txnIds = new Set<string>();
  const splitsById = new Map<string, { categoryId: string; amount: Money }[]>();
  const transferLegs = new Map<string, { id: string; accountId: string; amount: Money; currency: string }[]>();

  for (const t of transactions) {
    if (!isRecord(t)) throw new BackupError('each transaction must be an object');
    const id = asString(t.id, 'transaction id');
    if (txnIds.has(id)) throw new BackupError(`duplicate transaction id '${id}'`);
    txnIds.add(id);

    const accountId = asString(t.accountId, `transaction '${id}' accountId`);
    if (!accountIds.has(accountId)) {
      throw new BackupError(`transaction '${id}' references unknown account '${accountId}'`);
    }
    const date = asString(t.date, `transaction '${id}' date`);
    try {
      calendarDate(date);
    } catch {
      throw new BackupError(`transaction '${id}' has invalid date '${date}'`);
    }
    const amount = moneyFromBackup(t.amount, `transaction '${id}'`);
    const status = t.status;
    if (status !== 'pending' && status !== 'cleared') {
      throw new BackupError(`transaction '${id}' has invalid status '${String(status)}'`);
    }
    const kind = t.kind;
    if (!['income', 'expense', 'transfer', 'openingBalance'].includes(kind as string)) {
      throw new BackupError(`transaction '${id}' has invalid kind '${String(kind)}'`);
    }
    const categoryId = t.categoryId;
    const transferId = t.transferId;
    const memo = t.memo;
    if (categoryId !== undefined && typeof categoryId !== 'string') {
      throw new BackupError(`transaction '${id}' categoryId must be a string`);
    }
    if (transferId !== undefined && typeof transferId !== 'string') {
      throw new BackupError(`transaction '${id}' transferId must be a string`);
    }
    if (memo !== undefined && typeof memo !== 'string') {
      throw new BackupError(`transaction '${id}' memo must be a string`);
    }

    // Split children: validate reconciliation here (authoritative, no SQL).
    const rawSplits = t.splits;
    const splits: { categoryId: string; amount: Money }[] = [];
    if (rawSplits !== undefined) {
      if (!Array.isArray(rawSplits)) throw new BackupError(`transaction '${id}' splits must be an array`);
      let sum = Money.zero(amount.currency);
      for (const s of rawSplits) {
        if (!isRecord(s)) throw new BackupError(`transaction '${id}' has an invalid split`);
        const sc = asString(s.categoryId, `transaction '${id}' split categoryId`);
        const sm = moneyFromBackup(s.amount, `transaction '${id}' split`);
        sum = sum.plus(sm);
        splits.push({ categoryId: sc, amount: sm });
      }
      if (!sum.equals(amount)) {
        throw new BackupError(`transaction '${id}' splits do not reconcile to its amount`);
      }
    }
    splitsById.set(id, splits);

    if (transferId !== undefined) {
      const legs = transferLegs.get(transferId) ?? [];
      legs.push({ id, accountId, amount, currency: amount.currency });
      transferLegs.set(transferId, legs);
    }
  }

  // Transfer integrity: every transferId must have exactly two legs on
  // different accounts that are exact opposites.
  for (const [tid, legs] of transferLegs) {
    if (legs.length !== 2) {
      throw new BackupError(`transfer '${tid}' must have exactly two linked legs (found ${legs.length})`);
    }
    const [a, b] = legs;
    if (a!.accountId === b!.accountId) {
      throw new BackupError(`transfer '${tid}' links the same account twice`);
    }
    if (!a!.amount.plus(b!.amount).isZero()) {
      throw new BackupError(`transfer '${tid}' legs do not sum to zero`);
    }
  }

  const assignmentKeys = new Set<string>();
  for (const a of assignments) {
    if (!isRecord(a)) throw new BackupError('each budget assignment must be an object');
    const categoryId = asString(a.categoryId, 'assignment categoryId');
    const monthStr = asString(a.month, 'assignment month');
    try {
      month(monthStr);
    } catch {
      throw new BackupError(`assignment '${categoryId}' has invalid month '${monthStr}'`);
    }
    const assigned = moneyFromBackup(a.assigned, `assignment '${categoryId}/${monthStr}'`);
    if (assigned.isNegative()) {
      throw new BackupError(`assignment '${categoryId}/${monthStr}' assigned must be non-negative`);
    }
    const rollover = a.rollover;
    if (!['none', 'surplus_only', 'full'].includes(rollover as string)) {
      throw new BackupError(`assignment '${categoryId}/${monthStr}' has invalid rollover '${String(rollover)}'`);
    }
    const key = `${categoryId}\\u0000${monthStr}`;
    if (assignmentKeys.has(key)) {
      throw new BackupError(`duplicate budget assignment for '${categoryId}' in '${monthStr}'`);
    }
    assignmentKeys.add(key);
  }

  // --- Savings goals (optional section: a pre-goals v1 backup restores as empty) ---
  const goalsRaw = data.goals;
  if (goalsRaw !== undefined && !Array.isArray(goalsRaw)) {
    throw new BackupError('backup goals must be an array');
  }
  const contributionsRaw = data.goalContributions;
  if (contributionsRaw !== undefined && !Array.isArray(contributionsRaw)) {
    throw new BackupError('backup goalContributions must be an array');
  }
  const goalIds = new Set<string>();
  for (const g of goalsRaw ?? []) {
    if (!isRecord(g)) throw new BackupError('each goal must be an object');
    const id = asString(g.id, 'goal id');
    if (goalIds.has(id)) throw new BackupError(`duplicate goal id '${id}'`);
    goalIds.add(id);
    asString(g.name, `goal '${id}' name`);
    const target = moneyFromBackup(g.target, `goal '${id}' target`);
    if (target.isNegative()) {
      throw new BackupError(`goal '${id}' target must be non-negative`);
    }
    if (g.targetMonth !== undefined) {
      if (typeof g.targetMonth !== 'string') throw new BackupError(`goal '${id}' targetMonth must be a string`);
      try {
        month(g.targetMonth);
      } catch {
        throw new BackupError(`goal '${id}' has invalid target month '${g.targetMonth}'`);
      }
    }
    if (g.accountId !== undefined && typeof g.accountId !== 'string') {
      throw new BackupError(`goal '${id}' accountId must be a string`);
    }
    if (g.categoryId !== undefined && typeof g.categoryId !== 'string') {
      throw new BackupError(`goal '${id}' categoryId must be a string`);
    }
  }

  const contributionIds = new Set<string>();
  for (const c of contributionsRaw ?? []) {
    if (!isRecord(c)) throw new BackupError('each goal contribution must be an object');
    const id = asString(c.id, 'goal contribution id');
    if (contributionIds.has(id)) throw new BackupError(`duplicate goal contribution id '${id}'`);
    contributionIds.add(id);
    const goalId = asString(c.goalId, `goal contribution '${id}' goalId`);
    if (!goalIds.has(goalId)) {
      throw new BackupError(`goal contribution '${id}' references unknown goal '${goalId}'`);
    }
    const date = asString(c.date, `goal contribution '${id}' date`);
    try {
      calendarDate(date);
    } catch {
      throw new BackupError(`goal contribution '${id}' has invalid date '${date}'`);
    }
    moneyFromBackup(c.amount, `goal contribution '${id}'`);
  }

  return data as unknown as BackupData;
}

// --- Restore ---------------------------------------------------------------

function deserializeTransactions(backup: BackupData): Transaction[] {
  return backup.transactions.map((t) => {
    try {
      return createTransaction({
        id: t.id,
        accountId: t.accountId,
        date: t.date,
        amount: moneyFromBackup(t.amount, `transaction '${t.id}'`),
        status: t.status,
        kind: t.kind,
        ...(t.categoryId !== undefined ? { categoryId: t.categoryId } : {}),
        ...(t.transferId !== undefined ? { transferId: t.transferId } : {}),
        ...(t.memo !== undefined ? { memo: t.memo } : {}),
        ...(t.splits !== undefined && t.splits.length > 0
          ? {
              splits: t.splits.map((s) => ({
                categoryId: s.categoryId,
                amount: moneyFromBackup(s.amount, `transaction '${t.id}' split`),
              })),
            }
          : {}),
      });
    } catch (err) {
      throw new BackupError(
        `transaction '${t.id}' could not be reconstructed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  });
}

function deserializeAssignments(backup: BackupData): BudgetAssignment[] {
  return backup.budgetAssignments.map((a) => {
    try {
      return createBudgetAssignment({
        categoryId: a.categoryId,
        month: a.month,
        assigned: moneyFromBackup(a.assigned, `assignment '${a.categoryId}/${a.month}'`),
        rollover: a.rollover,
      });
    } catch (err) {
      throw new BackupError(
        `budget assignment '${a.categoryId}/${a.month}' could not be reconstructed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  });
}

function deserializeGoals(backup: BackupData): Goal[] {
  return (backup.goals ?? []).map((g) => {
    try {
      return createGoal({
        id: g.id,
        name: g.name,
        target: moneyFromBackup(g.target, `goal '${g.id}' target`),
        ...(g.targetMonth !== undefined ? { targetMonth: g.targetMonth } : {}),
        ...(g.accountId !== undefined ? { accountId: g.accountId } : {}),
        ...(g.categoryId !== undefined ? { categoryId: g.categoryId } : {}),
      });
    } catch (err) {
      throw new BackupError(
        `goal '${g.id}' could not be reconstructed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  });
}

function deserializeGoalContributions(backup: BackupData): GoalContribution[] {
  return (backup.goalContributions ?? []).map((c) => {
    try {
      return createGoalContribution({
        id: c.id,
        goalId: c.goalId,
        date: c.date,
        amount: moneyFromBackup(c.amount, `goal contribution '${c.id}'`),
      });
    } catch (err) {
      throw new BackupError(
        `goal contribution '${c.id}' could not be reconstructed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  });
}

/**
 * Restore a backup, **replacing** the current database contents.
 *
 * The backup is fully validated before any write; then the store is cleared
 * (children before parents for FK order) and repopulated inside one atomic
 * transaction, so a mid-restore failure rolls back and leaves the prior
 * database intact. `resetHook` and `afterCommit` allow a lifecycle-wrapped
 * restore to coordinate worker/database state (used by the Store).
 */
export async function restoreBackup(
  conn: SqliteConnection,
  accounts: AccountRepository,
  transactions: TransactionRepository,
  budgetAssignments: BudgetAssignmentRepository,
  data: unknown,
  goals?: GoalRepository,
  goalContributions?: GoalContributionRepository,
): Promise<void> {
  const backup = validateBackup(data);
  const txnDomains = deserializeTransactions(backup);
  const assignmentDomains = deserializeAssignments(backup);
  const goalDomains = deserializeGoals(backup);
  const contributionDomains = deserializeGoalContributions(backup);

  await conn.transaction(async () => {
    // Clear children before parents (respected by FK cascade but explicit).
    for (const c of goalContributions !== undefined ? await goalContributions.list() : []) {
      await goalContributions!.delete(c.id);
    }
    for (const g of goals !== undefined ? await goals.list() : []) {
      await goals!.delete(g.id);
    }
    for (const a of await budgetAssignments.list()) {
      await budgetAssignments.delete(a.categoryId, String(a.month));
    }
    // Transfer legs must be removed as atomic pairs (a generic leg delete is
    // rejected); delete every linked pair first, then the plain transactions.
    const allTxns = await transactions.list();
    const transferIds = new Set(
      allTxns.filter((t) => t.transferId !== undefined).map((t) => t.transferId!),
    );
    for (const tid of transferIds) {
      await transactions.deleteTransfer(tid);
    }
    for (const t of allTxns) {
      if (t.transferId === undefined) await transactions.delete(t.id);
    }
    for (const a of await accounts.list()) {
      await accounts.delete(a.id);
    }
    for (const account of backup.accounts) {
      await accounts.create(account);
    }
    await transactions.saveMany(txnDomains);
    for (const a of assignmentDomains) {
      await budgetAssignments.upsert(a);
    }
    for (const g of goalDomains) {
      await goals!.upsert(g);
    }
    for (const c of contributionDomains) {
      await goalContributions!.upsert(c);
    }
  });
}

/** Restore from a JSON string produced by {@link exportBackupJSON}. */
export async function restoreBackupJSON(
  conn: SqliteConnection,
  accounts: AccountRepository,
  transactions: TransactionRepository,
  budgetAssignments: BudgetAssignmentRepository,
  json: string,
  goals?: GoalRepository,
  goalContributions?: GoalContributionRepository,
): Promise<void> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new BackupError('backup JSON is not valid JSON');
  }
  await restoreBackup(conn, accounts, transactions, budgetAssignments, parsed, goals, goalContributions);
}