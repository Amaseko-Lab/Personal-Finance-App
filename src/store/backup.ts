/**
 * Production backup/export/restore.
 *
 * ## Format
 * A versioned logical JSON backup (`BACKUP_FORMAT_VERSION = 6`) carrying the
 * app schema version at export, the authoritative fact tables (accounts,
 * transactions — including transfer legs and split children — and budget
 * assignments), CSV import provenance, Stage 15 investment holdings and dated
 * manual prices, roadmap Stage 16 holding cost basis / asset class, roadmap
 * Stage 15 planning scenarios, repeating bills (issue 130), and exact Money
 * as integer minor-unit strings.
 * Legacy format v1 backups are accepted and restore with empty import
 * provenance; formats v1 and v2 restore with empty holdings and prices;
 * formats v1–v3 restore with no planning scenarios; format 5 adds each
 * scenario's per-category spending changes (`categoryChanges`), an optional CPF
 * Ordinary Account (`cpf`) and each event's `payFromCpfFirst`; format 4
 * backups restore with no changes, no CPF and `payFromCpfFirst` false; formats v1–v5
 * restore with no repeating bills (format 6); formats v1–v6 restore with no
 * transaction notes or receipt photos (format 7, base64 picture bytes); formats v1–v7
 * restore with no money owed (format 8). **No derived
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
import { INT64_MAX, INT64_MIN } from '../persistence/int64';
import type {
  AccountRepository,
  TransactionRepository,
  BudgetAssignmentRepository,
  GoalRepository,
  GoalContributionRepository,
} from './repositories';
import type { ImportBatchRepository, ImportProvenance } from './import-repository';
import { createRepositorySet, type HoldingRepository, type HoldingPriceRepository } from './repositories';
import type { PlanScenarioRepository } from './plan-repository';
import { createPlanScenario, type PlanScenario } from '../domain/planning/scenario';
import type { RecurringItemRepository } from './recurring-repository';
import { createRecurringItem, type RecurringFrequency, type RecurringItem } from '../domain/recurring';
import { isAssetClass } from '../domain/investments';
import { createTransactionAttachment, type TransactionAttachment } from '../domain/ledger/attachment';
import { writeAttachment, type TransactionAttachmentRepository } from './attachment-repository';
import { writeOwedItem, type OwedItemRepository } from './owed-repository';
import { createOwedItem, type OwedDirection, type OwedItem } from '../domain/owed';
import { base64ToBytes, bytesToBase64 } from './base64';
import {
  Quantity,
  UnitPrice,
  assertHoldingValuable,
  type Holding,
  type HoldingPrice,
} from '../domain/investments';
import { createCategory } from '../domain/categorization/category';
import { createCategorizationRule } from '../domain/categorization/rule';
import type { CategorizationProvenance } from '../domain/categorization/provenance';
import { createCategorizationProvenance } from '../domain/categorization/provenance';
import type {
  CategoryRepository,
  CategorizationRuleRepository,
  CategorizationProvenanceRepository,
} from './repositories';
export type BackupImportBatch = Omit<
  import('./import-repository').ImportBatch,
  'acceptedTotalCents'
> & { readonly acceptedTotalCents: string };

export const BACKUP_FORMAT_VERSION = 8;

/**
 * Formats this build restores: legacy 1, 2 (import provenance), 3 (holdings),
 * 4 (cost basis, asset class, planning scenarios), 5 (plan category changes),
 * 6 (repeating bills), 7 (transaction notes and receipt photos) and current 8
 * (money owed).
 */
export const SUPPORTED_BACKUP_FORMAT_VERSIONS: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8];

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

/** Backup shape of a ledger category (Stage 7). */
export interface BackupCategory {
  readonly id: string;
  readonly name: string;
  readonly archived: boolean;
}

/** Backup shape of a categorization rule (Stage 7). */
export interface BackupCategorizationRule {
  readonly id: string;
  readonly payeePattern: string;
  readonly categoryId: string;
  readonly enabled: boolean;
  readonly order: number;
}

/** Backup shape of a categorization provenance record (Stage 7). */
export interface BackupCategorizationProvenance {
  readonly transactionId: string;
  readonly categoryId: string;
  readonly origin: 'manual' | 'rule';
  readonly ruleId?: string;
  readonly previous?: {
    readonly categoryId: string;
    readonly origin: 'manual' | 'rule';
    readonly ruleId?: string;
  };
}

/**
 * Backup shape of a Stage 15 holding. `quantity` is the canonical fixed
 * 8-decimal string (e.g. `"1.50000000"`) — exact, never a float.
 */
export interface BackupHolding {
  readonly id: string;
  readonly accountId: string;
  readonly name: string;
  readonly symbol?: string;
  readonly quantity: string;
  readonly currency: string;
  /** Format 4 (roadmap Stage 16): optional total cost of the position. */
  readonly costBasis?: BackupMoney;
  /** Format 4 (roadmap Stage 16): optional asset class. */
  readonly assetClass?: string;
}

/** Backup shape of a roadmap Stage 15 planned event (format 4). */
export interface BackupPlanEvent {
  readonly id: string;
  readonly label: string;
  readonly month: string;
  readonly amount: BackupMoney;
  readonly recurrence: string;
  readonly endMonth?: string;
  /** Format 5: pay a money-out event from the CPF OA first. Required in format 5, absent in format 4. */
  readonly payFromCpfFirst?: boolean;
}

/** Backup shape of a plan scenario's CPF Ordinary Account (format 5, optional). */
export interface BackupPlanCpf {
  readonly startBalance: BackupMoney;
  readonly monthlyContribution: BackupMoney;
  readonly interestBp: number;
}

/** Backup shape of a plan scenario's per-category spending change (format 5). */
export interface BackupPlanCategoryChange {
  readonly categoryId: string;
  /** Signed monthly change in today's money; never zero. */
  readonly change: BackupMoney;
}

/** Backup shape of a roadmap Stage 15 planning scenario (format 4). Assumptions only. */
export interface BackupPlanScenario {
  readonly id: string;
  readonly name: string;
  readonly currency: string;
  readonly horizonYears: number;
  readonly expectedReturnBp: number;
  readonly returnBandBp: number;
  readonly cashReturnBp: number;
  readonly inflationBp: number;
  readonly incomeGrowthBp: number;
  readonly monthlyIncome?: BackupMoney;
  readonly spendingBasis: string;
  readonly monthlySpending?: BackupMoney;
  readonly investSurplusBp: number;
  readonly fundGoals: boolean;
  readonly payDebtFirst: boolean;
  readonly retirementMonth?: string;
  readonly retirementIncome: BackupMoney;
  readonly withdrawalRateBp: number;
  readonly events: readonly BackupPlanEvent[];
  /** Format 5: per-category spending changes. Required in format 5, absent in format 4. */
  readonly categoryChanges?: readonly BackupPlanCategoryChange[];
  /** Format 5: optional CPF Ordinary Account; absent means the plan has no CPF. */
  readonly cpf?: BackupPlanCpf;
}

/** Backup shape of a repeating bill (format 6): a schedule, never a ledger fact. */
export interface BackupRecurringItem {
  readonly id: string;
  readonly accountId: string;
  readonly payee: string;
  /** Money going out each time (negative). */
  readonly amount: BackupMoney;
  readonly categoryId?: string;
  readonly frequency: string;
  readonly nextDate: string;
  readonly dayOfMonth: number;
}

/**
 * Backup shape of one transaction's note and receipt photo (format 7). The
 * photo's bytes are standard base64.
 */
export interface BackupAttachment {
  readonly transactionId: string;
  readonly note?: string;
  readonly receipt?: { readonly mime: string; readonly data: string };
}

/**
 * Backup shape of one money-owed item (format 8). `amount` is positive; the
 * direction says which way it goes. `settledTransactionId` is kept as written:
 * it is a link, not a reference the restore must resolve.
 */
export interface BackupOwedItem {
  readonly id: string;
  readonly person: string;
  readonly direction: OwedDirection;
  readonly amount: BackupMoney;
  readonly note?: string;
  readonly createdOn: string;
  readonly remindAt?: string;
  readonly settledOn?: string;
  readonly settledTransactionId?: string;
}

/**
 * Backup shape of a Stage 15 dated manual price observation. `price` is the
 * canonical fixed 6-decimal unit price string (e.g. `"412.300000"`).
 */
export interface BackupHoldingPrice {
  readonly holdingId: string;
  readonly date: string;
  readonly price: string;
  readonly currency: string;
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
   * never derived progress). Optional fields allow legacy format v1 backups to
   * validate; missing goal or import-provenance arrays restore as empty. Current
   * format v2 carries import provenance explicitly.
   */
  readonly goals?: readonly BackupGoal[];
  readonly goalContributions?: readonly BackupGoalContribution[];
  readonly importBatches?: readonly BackupImportBatch[];
  readonly importRows?: readonly ImportProvenance[];
  /**
   * Stage 7 categorization facts. Optional so legacy format v1 backups and
   * pre-Stage 7 format v2 backups still validate; missing arrays restore as
   * empty. No new format version was needed — these are additive optional
   * sections of format v2, exactly like the goal/import sections before them.
   */
  readonly categories?: readonly BackupCategory[];
  readonly categorizationRules?: readonly BackupCategorizationRule[];
  readonly categorizationProvenance?: readonly BackupCategorizationProvenance[];
  /**
   * Stage 15 investment facts. Required in format 3; absent from formats 1/2,
   * which restore them as empty (restore is a complete REPLACE).
   */
  readonly holdings?: readonly BackupHolding[];
  readonly holdingPrices?: readonly BackupHoldingPrice[];
  /** Roadmap Stage 15 planning scenarios. Required in format 4; absent before. */
  readonly planScenarios?: readonly BackupPlanScenario[];
  /** Repeating bills (issue 130). Required in format 6; absent before. */
  readonly recurringItems?: readonly BackupRecurringItem[];
  /** Transaction notes and receipt photos. Required in format 7; absent before. */
  readonly attachments?: readonly BackupAttachment[];
  /** Money owed, with reminders. Required in format 8; absent before. */
  readonly owedItems?: readonly BackupOwedItem[];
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
  importBatches?: ImportBatchRepository,
  categories?: CategoryRepository,
  categorizationRules?: CategorizationRuleRepository,
  categorizationProvenance?: CategorizationProvenanceRepository,
  holdings?: HoldingRepository,
  holdingPrices?: HoldingPriceRepository,
  planScenarios?: PlanScenarioRepository,
  recurringItems?: RecurringItemRepository,
  transactionAttachments?: TransactionAttachmentRepository,
  owedItems?: OwedItemRepository,
): Promise<BackupData> {
  const [accountRows, txnRows, assignmentRows, goalRows, contributionRows, batches, categoryRows, ruleRows, provenanceRows, holdingRows, priceRows, scenarioRows, recurringRows, attachmentRows, owedRows] = await Promise.all([
    accounts.list(),
    transactions.list(),
    budgetAssignments.list(),
    goals !== undefined ? goals.list() : Promise.resolve([]),
    goalContributions !== undefined ? goalContributions.list() : Promise.resolve([]),
    importBatches !== undefined ? importBatches.list() : Promise.resolve([]),
    categories !== undefined ? categories.list() : Promise.resolve([]),
    categorizationRules !== undefined ? categorizationRules.list() : Promise.resolve([]),
    categorizationProvenance !== undefined ? categorizationProvenance.list() : Promise.resolve([]),
    holdings !== undefined ? holdings.list() : Promise.resolve([]),
    holdingPrices !== undefined ? holdingPrices.list() : Promise.resolve([]),
    planScenarios !== undefined ? planScenarios.list() : Promise.resolve([]),
    recurringItems !== undefined ? recurringItems.list() : Promise.resolve([]),
    transactionAttachments !== undefined ? transactionAttachments.list() : Promise.resolve([]),
    owedItems !== undefined ? owedItems.list() : Promise.resolve([]),
  ]);
  const importRows = importBatches
    ? (await Promise.all(batches.map((batch) => importBatches.listRows(batch.id)))).flat()
    : [];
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
      id: c.id, goalId: c.goalId, date: c.date, amount: serializeMoney(c.amount),
    })),
    importBatches: batches.map((batch) => ({
      ...batch,
      acceptedTotalCents: String(batch.acceptedTotalCents),
    })),
    importRows,
    categories: categoryRows.map((c) => ({ id: c.id, name: c.name, archived: c.archived })),
    categorizationRules: ruleRows.map((r) => ({
      id: r.id,
      payeePattern: r.payeePattern,
      categoryId: r.categoryId,
      enabled: r.enabled,
      order: r.order,
    })),
    categorizationProvenance: provenanceRows.map(serializeProvenance),
    // Deterministic order: holdings by (name, id); prices by (holdingId, date).
    holdings: holdingRows.map(serializeHolding),
    holdingPrices: priceRows.map(serializeHoldingPrice),
    planScenarios: scenarioRows.map(serializePlanScenario),
    recurringItems: recurringRows.map(serializeRecurringItem),
    attachments: attachmentRows.map(serializeAttachment),
    owedItems: owedRows.map(serializeOwedItem),
  };
}

function serializeOwedItem(o: OwedItem): BackupOwedItem {
  return {
    id: o.id,
    person: o.person,
    direction: o.direction,
    amount: serializeMoney(o.amount),
    ...(o.note !== undefined ? { note: o.note } : {}),
    createdOn: o.createdOn,
    ...(o.remindAt !== undefined ? { remindAt: o.remindAt } : {}),
    ...(o.settledOn !== undefined ? { settledOn: o.settledOn } : {}),
    ...(o.settledTransactionId !== undefined ? { settledTransactionId: o.settledTransactionId } : {}),
  };
}

/**
 * Validate format 8's money owed. None refers to an account; each amount must
 * use the backup currency, like every other money value in the ledger.
 */
function validateOwedItems(raw: unknown[] | undefined, currency: unknown): OwedItem[] {
  const seen = new Set<string>();
  return (raw ?? []).map((value) => {
    if (!isRecord(value)) throw new BackupError('each money owed item must be an object');
    const id = asString(value.id, 'money owed id');
    if (seen.has(id)) throw new BackupError(`duplicate money owed item '${id}'`);
    seen.add(id);
    const optionalText = (key: string): string | undefined => {
      const v = value[key];
      if (v === undefined) return undefined;
      if (typeof v !== 'string') throw new BackupError(`money owed item '${id}' ${key} must be a string`);
      return v;
    };
    if (typeof value.person !== 'string') throw new BackupError(`money owed item '${id}' person must be a string`);
    if (typeof value.createdOn !== 'string') throw new BackupError(`money owed item '${id}' createdOn must be a string`);
    try {
      const item = createOwedItem({
        id,
        person: value.person,
        direction: value.direction as OwedDirection,
        amount: moneyFromBackup(value.amount, `money owed item '${id}'`),
        note: optionalText('note'),
        createdOn: value.createdOn,
        remindAt: optionalText('remindAt'),
        settledOn: optionalText('settledOn'),
        settledTransactionId: optionalText('settledTransactionId'),
      });
      if (typeof currency === 'string' && item.amount.currency !== currency) {
        throw new BackupError(`money owed item '${id}' currency ${item.amount.currency} differs from the backup currency ${currency}`);
      }
      return item;
    } catch (err) {
      if (err instanceof BackupError) throw err;
      throw new BackupError(`money owed item '${id}' is invalid: ${err instanceof Error ? err.message : String(err)}`);
    }
  });
}

function serializeAttachment(a: TransactionAttachment): BackupAttachment {
  return {
    transactionId: a.transactionId,
    ...(a.note !== undefined ? { note: a.note } : {}),
    ...(a.receipt !== undefined ? { receipt: { mime: a.receipt.mime, data: bytesToBase64(a.receipt.data) } } : {}),
  };
}

/** Validate format 7's notes and photos against the backup's own transactions. */
function validateAttachments(raw: unknown[] | undefined, txnIds: ReadonlySet<string>): TransactionAttachment[] {
  const seen = new Set<string>();
  return (raw ?? []).map((value) => {
    if (!isRecord(value)) throw new BackupError('each note or receipt photo must be an object');
    const transactionId = asString(value.transactionId, 'note or receipt photo transactionId');
    if (seen.has(transactionId)) throw new BackupError(`duplicate note or receipt photo for transaction '${transactionId}'`);
    seen.add(transactionId);
    if (!txnIds.has(transactionId)) {
      throw new BackupError(`note or receipt photo references unknown transaction '${transactionId}'`);
    }
    if (value.note !== undefined && typeof value.note !== 'string') {
      throw new BackupError(`transaction '${transactionId}' note must be a string`);
    }
    let receipt: { mime: string; data: Uint8Array } | null = null;
    if (value.receipt !== undefined) {
      if (!isRecord(value.receipt)) throw new BackupError(`transaction '${transactionId}' receipt photo must be an object`);
      const mime = asString(value.receipt.mime, `transaction '${transactionId}' receipt photo mime`);
      if (typeof value.receipt.data !== 'string') {
        throw new BackupError(`transaction '${transactionId}' receipt photo data must be base64 text`);
      }
      const data = base64ToBytes(value.receipt.data);
      if (data === null) throw new BackupError(`transaction '${transactionId}' receipt photo data is not valid base64`);
      receipt = { mime, data };
    }
    let attachment: TransactionAttachment | undefined;
    try {
      attachment = createTransactionAttachment({ transactionId, note: (value.note as string | undefined) ?? null, receipt });
    } catch (err) {
      throw new BackupError(`transaction '${transactionId}' note or receipt photo is invalid: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (attachment === undefined) throw new BackupError(`transaction '${transactionId}' has an empty note and no receipt photo`);
    return attachment;
  });
}

function serializeRecurringItem(r: RecurringItem): BackupRecurringItem {
  return {
    id: r.id,
    accountId: r.accountId,
    payee: r.payee,
    amount: serializeMoney(r.amount),
    ...(r.categoryId !== undefined ? { categoryId: r.categoryId } : {}),
    frequency: r.frequency,
    nextDate: String(r.nextDate),
    dayOfMonth: r.dayOfMonth,
  };
}

/**
 * Every repeating bill is valid, ids are unique, and each one's account exists
 * in the backup in the bill's currency, as does its category (if any).
 */
function validateRecurringItems(
  raw: unknown[] | undefined,
  accountCurrencies: ReadonlyMap<string, string>,
  categoryIds: ReadonlySet<string>,
): RecurringItem[] {
  const ids = new Set<string>();
  return (raw ?? []).map((value) => {
    if (!isRecord(value)) throw new BackupError('each repeating item must be an object');
    const id = asString(value.id, 'repeating item id');
    if (ids.has(id)) throw new BackupError(`duplicate repeating item id '${id}'`);
    ids.add(id);
    const accountId = asString(value.accountId, `repeating item '${id}' accountId`);
    const amount = moneyFromBackup(value.amount, `repeating item '${id}' amount`);
    if (!accountCurrencies.has(accountId)) throw new BackupError(`repeating item '${id}' references unknown account '${accountId}'`);
    if (accountCurrencies.get(accountId) !== amount.currency) {
      throw new BackupError(`repeating item '${id}' currency ${amount.currency} differs from its account's`);
    }
    const categoryId = value.categoryId === undefined ? undefined : asString(value.categoryId, `repeating item '${id}' categoryId`);
    if (categoryId !== undefined && !categoryIds.has(categoryId)) {
      throw new BackupError(`repeating item '${id}' references unknown category '${categoryId}'`);
    }
    if (typeof value.dayOfMonth !== 'number') throw new BackupError(`repeating item '${id}' dayOfMonth must be a number`);
    try {
      return createRecurringItem({
        id,
        accountId,
        payee: asString(value.payee, `repeating item '${id}' payee`),
        amount,
        categoryId,
        frequency: asString(value.frequency, `repeating item '${id}' frequency`) as RecurringFrequency,
        nextDate: asString(value.nextDate, `repeating item '${id}' nextDate`),
        dayOfMonth: value.dayOfMonth,
      });
    } catch (err) {
      throw new BackupError(`repeating item '${id}' is invalid: ${err instanceof Error ? err.message : String(err)}`);
    }
  });
}

function serializePlanScenario(p: PlanScenario): BackupPlanScenario {
  return {
    id: p.id,
    name: p.name,
    currency: p.currency,
    horizonYears: p.horizonYears,
    expectedReturnBp: p.expectedReturnBp,
    returnBandBp: p.returnBandBp,
    cashReturnBp: p.cashReturnBp,
    inflationBp: p.inflationBp,
    incomeGrowthBp: p.incomeGrowthBp,
    ...(p.monthlyIncome !== undefined ? { monthlyIncome: serializeMoney(p.monthlyIncome) } : {}),
    spendingBasis: p.spendingBasis,
    ...(p.monthlySpending !== undefined ? { monthlySpending: serializeMoney(p.monthlySpending) } : {}),
    investSurplusBp: p.investSurplusBp,
    fundGoals: p.fundGoals,
    payDebtFirst: p.payDebtFirst,
    ...(p.retirementMonth !== undefined ? { retirementMonth: String(p.retirementMonth) } : {}),
    retirementIncome: serializeMoney(p.retirementIncome),
    withdrawalRateBp: p.withdrawalRateBp,
    events: p.events.map((e) => ({
      id: e.id,
      label: e.label,
      month: String(e.month),
      amount: serializeMoney(e.amount),
      recurrence: e.recurrence,
      ...(e.endMonth !== undefined ? { endMonth: String(e.endMonth) } : {}),
      payFromCpfFirst: e.payFromCpfFirst,
    })),
    ...(p.cpf !== undefined
      ? { cpf: { startBalance: serializeMoney(p.cpf.startBalance), monthlyContribution: serializeMoney(p.cpf.monthlyContribution), interestBp: p.cpf.interestBp } }
      : {}),
    categoryChanges: p.categoryChanges.map((c) => ({ categoryId: c.categoryId, change: serializeMoney(c.change) })),
  };
}

/** Format 5 requires a boolean `payFromCpfFirst`; format 4 has none and means false. */
function payFromCpfFirstOf(event: Record<string, unknown>, eventId: string, formatVersion: number): boolean {
  if (formatVersion < 5) {
    if (event.payFromCpfFirst !== undefined) {
      throw new BackupError(`plan event '${eventId}' cannot carry payFromCpfFirst in format ${formatVersion} (introduced in format 5)`);
    }
    return false;
  }
  if (typeof event.payFromCpfFirst !== 'boolean') throw new BackupError(`plan event '${eventId}' payFromCpfFirst must be true or false`);
  return event.payFromCpfFirst;
}

/** Rebuild a validated domain scenario from its backup shape (throws on anything invalid). */
function planScenarioFromBackup(raw: unknown, formatVersion: number): PlanScenario {
  if (!isRecord(raw)) throw new BackupError('each plan scenario must be an object');
  const id = asString(raw.id, 'plan scenario id');
  try {
    const currency = asString(raw.currency, `plan scenario '${id}' currency`);
    const optionalMoney = (value: unknown, what: string): Money | undefined =>
      value === undefined ? undefined : moneyFromBackup(value, `plan scenario '${id}' ${what}`);
    const events = raw.events;
    if (!Array.isArray(events)) throw new BackupError(`plan scenario '${id}' requires an events array`);
    let categoryChanges: { categoryId: string; change: Money }[] = [];
    if (formatVersion >= 5) {
      if (!Array.isArray(raw.categoryChanges)) throw new BackupError(`plan scenario '${id}' requires a categoryChanges array`);
      categoryChanges = raw.categoryChanges.map((entry: unknown) => {
        if (!isRecord(entry)) throw new BackupError(`plan scenario '${id}' categoryChanges must be objects`);
        return {
          categoryId: asString(entry.categoryId, `plan scenario '${id}' category change categoryId`),
          change: moneyFromBackup(entry.change, `plan scenario '${id}' category change`),
        };
      });
    } else if (raw.categoryChanges !== undefined) {
      throw new BackupError(`plan scenario '${id}' cannot carry categoryChanges in format ${formatVersion} (introduced in format 5)`);
    }
    if (formatVersion < 5 && raw.cpf !== undefined) {
      throw new BackupError(`plan scenario '${id}' cannot carry cpf in format ${formatVersion} (introduced in format 5)`);
    }
    let cpf: { startBalance: Money; monthlyContribution: Money; interestBp: number } | undefined;
    if (raw.cpf !== undefined) {
      if (!isRecord(raw.cpf)) throw new BackupError(`plan scenario '${id}' cpf must be an object`);
      if (typeof raw.cpf.interestBp !== 'number') throw new BackupError(`plan scenario '${id}' cpf interestBp must be a number`);
      cpf = {
        startBalance: moneyFromBackup(raw.cpf.startBalance, `plan scenario '${id}' cpf startBalance`),
        monthlyContribution: moneyFromBackup(raw.cpf.monthlyContribution, `plan scenario '${id}' cpf monthlyContribution`),
        interestBp: raw.cpf.interestBp,
      };
    }
    const bool = (value: unknown, what: string): boolean => {
      if (typeof value !== 'boolean') throw new BackupError(`plan scenario '${id}' ${what} must be true or false`);
      return value;
    };
    const num = (value: unknown, what: string): number => {
      if (typeof value !== 'number') throw new BackupError(`plan scenario '${id}' ${what} must be a number`);
      return value;
    };
    return createPlanScenario({
      id,
      name: asString(raw.name, `plan scenario '${id}' name`),
      currency,
      horizonYears: num(raw.horizonYears, 'horizonYears'),
      expectedReturnBp: num(raw.expectedReturnBp, 'expectedReturnBp'),
      returnBandBp: num(raw.returnBandBp, 'returnBandBp'),
      cashReturnBp: num(raw.cashReturnBp, 'cashReturnBp'),
      inflationBp: num(raw.inflationBp, 'inflationBp'),
      incomeGrowthBp: num(raw.incomeGrowthBp, 'incomeGrowthBp'),
      monthlyIncome: optionalMoney(raw.monthlyIncome, 'monthlyIncome'),
      spendingBasis: asString(raw.spendingBasis, `plan scenario '${id}' spendingBasis`) as PlanScenario['spendingBasis'],
      monthlySpending: optionalMoney(raw.monthlySpending, 'monthlySpending'),
      investSurplusBp: num(raw.investSurplusBp, 'investSurplusBp'),
      fundGoals: bool(raw.fundGoals, 'fundGoals'),
      payDebtFirst: bool(raw.payDebtFirst, 'payDebtFirst'),
      retirementMonth: raw.retirementMonth === undefined ? undefined : asString(raw.retirementMonth, `plan scenario '${id}' retirementMonth`),
      retirementIncome: moneyFromBackup(raw.retirementIncome, `plan scenario '${id}' retirementIncome`),
      withdrawalRateBp: num(raw.withdrawalRateBp, 'withdrawalRateBp'),
      categoryChanges,
      ...(cpf !== undefined ? { cpf } : {}),
      events: events.map((event) => {
        if (!isRecord(event)) throw new BackupError(`plan scenario '${id}' events must be objects`);
        const eventId = asString(event.id, `plan scenario '${id}' event id`);
        return {
          id: eventId,
          label: asString(event.label, `plan event '${eventId}' label`),
          month: asString(event.month, `plan event '${eventId}' month`),
          amount: moneyFromBackup(event.amount, `plan event '${eventId}' amount`),
          recurrence: asString(event.recurrence, `plan event '${eventId}' recurrence`) as PlanScenario['events'][number]['recurrence'],
          ...(event.endMonth !== undefined ? { endMonth: asString(event.endMonth, `plan event '${eventId}' endMonth`) } : {}),
          payFromCpfFirst: payFromCpfFirstOf(event, eventId, formatVersion),
        };
      }),
    });
  } catch (err) {
    if (err instanceof BackupError) throw err;
    throw new BackupError(`plan scenario '${id}' is invalid: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Every scenario is valid, ids (scenario and event) are unique, currencies match
 * the backup, and every category change refers to a category in the backup.
 */
function validatePlanScenarios(
  raw: unknown[] | undefined,
  currency: unknown,
  formatVersion: number,
  categoryIds: ReadonlySet<string>,
): PlanScenario[] {
  const scenarios = (raw ?? []).map((entry) => planScenarioFromBackup(entry, formatVersion));
  const ids = new Set<string>();
  const eventIds = new Set<string>();
  for (const scenario of scenarios) {
    if (ids.has(scenario.id)) throw new BackupError(`duplicate plan scenario id '${scenario.id}'`);
    ids.add(scenario.id);
    if (typeof currency === 'string' && scenario.currency !== currency) {
      throw new BackupError(`plan scenario '${scenario.id}' currency ${scenario.currency} differs from the backup currency ${currency}`);
    }
    for (const event of scenario.events) {
      if (eventIds.has(event.id)) throw new BackupError(`duplicate plan event id '${event.id}'`);
      eventIds.add(event.id);
    }
    for (const entry of scenario.categoryChanges) {
      if (!categoryIds.has(entry.categoryId)) {
        throw new BackupError(`plan scenario '${scenario.id}' changes category '${entry.categoryId}', which is not in the backup`);
      }
    }
  }
  return scenarios;
}

function serializeHolding(h: Holding): BackupHolding {
  return {
    id: h.id,
    accountId: h.accountId,
    name: h.name,
    ...(h.symbol !== undefined ? { symbol: h.symbol } : {}),
    quantity: h.quantity.toDecimalString(),
    currency: h.currency,
    ...(h.costBasis !== undefined ? { costBasis: serializeMoney(h.costBasis) } : {}),
    ...(h.assetClass !== undefined ? { assetClass: h.assetClass } : {}),
  };
}

function serializeHoldingPrice(p: HoldingPrice): BackupHoldingPrice {
  return {
    holdingId: p.holdingId,
    date: String(p.date),
    price: p.price.toDecimalString(),
    currency: p.price.currency,
  };
}

function serializeProvenance(p: CategorizationProvenance): BackupCategorizationProvenance {
  return {
    transactionId: p.transactionId,
    categoryId: p.categoryId,
    origin: p.origin,
    ...(p.ruleId !== undefined ? { ruleId: p.ruleId } : {}),
    ...(p.previous !== undefined
      ? {
          previous: {
            categoryId: p.previous.categoryId,
            origin: p.previous.origin,
            ...(p.previous.ruleId !== undefined ? { ruleId: p.previous.ruleId } : {}),
          },
        }
      : {}),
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
  importBatches?: ImportBatchRepository,
  categories?: CategoryRepository,
  categorizationRules?: CategorizationRuleRepository,
  categorizationProvenance?: CategorizationProvenanceRepository,
  holdings?: HoldingRepository,
  holdingPrices?: HoldingPriceRepository,
  planScenarios?: PlanScenarioRepository,
  recurringItems?: RecurringItemRepository,
  transactionAttachments?: TransactionAttachmentRepository,
  owedItems?: OwedItemRepository,
): Promise<string> {
  const backup = await exportBackup(accounts, transactions, budgetAssignments, sqliteSchemaVersion, meta, goals, goalContributions, importBatches, categories, categorizationRules, categorizationProvenance, holdings, holdingPrices, planScenarios, recurringItems, transactionAttachments, owedItems);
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
  if (typeof data.formatVersion !== 'number' || !SUPPORTED_BACKUP_FORMAT_VERSIONS.includes(data.formatVersion)) {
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
  if (data.formatVersion >= 2 && (!Array.isArray(data.importBatches) || !Array.isArray(data.importRows))) throw new BackupError(`format ${data.formatVersion} backup requires importBatches and importRows arrays`);
  if (data.formatVersion >= 3 && (!Array.isArray(data.holdings) || !Array.isArray(data.holdingPrices))) throw new BackupError('format 3 backup requires holdings and holdingPrices arrays');
  if (data.formatVersion < 3 && (data.holdings !== undefined || data.holdingPrices !== undefined)) throw new BackupError(`format ${data.formatVersion} backup cannot carry holdings or holdingPrices (introduced in format 3)`);
  if (data.formatVersion >= 4 && !Array.isArray(data.planScenarios)) throw new BackupError('format 4 backup requires a planScenarios array');
  if (data.formatVersion < 4 && data.planScenarios !== undefined) throw new BackupError(`format ${data.formatVersion} backup cannot carry planScenarios (introduced in format 4)`);
  if (data.formatVersion >= 6 && !Array.isArray(data.recurringItems)) throw new BackupError('format 6 backup requires a recurringItems array');
  if (data.formatVersion < 6 && data.recurringItems !== undefined) throw new BackupError(`format ${data.formatVersion} backup cannot carry recurringItems (introduced in format 6)`);
  if (data.formatVersion >= 7 && !Array.isArray(data.attachments)) throw new BackupError('format 7 backup requires an attachments array');
  if (data.formatVersion < 7 && data.attachments !== undefined) throw new BackupError(`format ${data.formatVersion} backup cannot carry attachments (introduced in format 7)`);
  if (data.formatVersion >= 8 && !Array.isArray(data.owedItems)) throw new BackupError('format 8 backup requires an owedItems array');
  if (data.formatVersion < 8 && data.owedItems !== undefined) throw new BackupError(`format ${data.formatVersion} backup cannot carry owedItems (introduced in format 8)`);

  const accounts = data.accounts as unknown[];
  const transactions = data.transactions as unknown[];
  const assignments = data.budgetAssignments as unknown[];

  // Account reference + duplicate-id set (used by transfer/id checks too).
  const accountIds = new Set<string>();
  const accountCurrencies = new Map<string, string>();
  const accountTypes = new Map<string, string>();
  let accountCurrency: string | undefined;
  for (const a of accounts) {
    if (!isRecord(a)) throw new BackupError('each account must be an object');
    const id = asString(a.id, 'account id');
    const name = asString(a.name, 'account name');
    const type = asString(a.type, 'account type');
    const currency = asString(a.currency, 'account currency');
    if (a.archived !== undefined && typeof a.archived !== 'boolean') {
      throw new BackupError(`account '${id}' archived must be a boolean`);
    }
    if (!['checking', 'savings', 'credit', 'cash', 'investment', 'liability'].includes(type)) {
      throw new BackupError(`invalid account type '${type}'`);
    }
    // currency validation via a throwaway Money-less check:
    if (!/^[A-Z]{3}$/.test(currency)) throw new BackupError(`invalid account currency '${currency}'`);
    if (accountIds.has(id)) throw new BackupError(`duplicate account id '${id}'`);
    if (accountCurrency !== undefined && currency !== accountCurrency) {
      throw new BackupError('All accounts in a backup must use the same currency.');
    }
    accountCurrency = currency;
    accountIds.add(id);
    accountCurrencies.set(id, currency);
    accountTypes.set(id, type);
    void name;
  }

  const txnIds = new Set<string>();
  const splitsById = new Map<string, { categoryId: string; amount: Money }[]>();
  const transferLegs = new Map<string, { id: string; accountId: string; amount: Money; currency: string }[]>();
  const transactionsById = new Map<string, {
    accountId: string;
    amount: Money;
    status: unknown;
    kind: unknown;
    categoryId: unknown;
    transferId: unknown;
    splitCount: number;
  }>();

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
        if (sm.currency !== amount.currency) {
          throw new BackupError(`The split amounts for transaction '${id}' must use the same currency as the transaction.`);
        }
        sum = sum.plus(sm);
        splits.push({ categoryId: sc, amount: sm });
      }
      if (!sum.equals(amount)) {
        throw new BackupError(`transaction '${id}' splits do not reconcile to its amount`);
      }
    }
    splitsById.set(id, splits);
    transactionsById.set(id, {
      accountId,
      amount,
      status,
      kind,
      categoryId,
      transferId,
      splitCount: splits.length,
    });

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
    if (a!.currency !== b!.currency) {
      throw new BackupError(`Both sides of transfer '${tid}' must use the same currency.`);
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
  const goalCurrencies = new Map<string, string>();
  for (const g of goalsRaw ?? []) {
    if (!isRecord(g)) throw new BackupError('each goal must be an object');
    const id = asString(g.id, 'goal id');
    if (goalIds.has(id)) throw new BackupError(`duplicate goal id '${id}'`);
    goalIds.add(id);
    asString(g.name, `goal '${id}' name`);
    const target = moneyFromBackup(g.target, `goal '${id}' target`);
    goalCurrencies.set(id, target.currency);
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
    const amount = moneyFromBackup(c.amount, `goal contribution '${id}'`);
    if (amount.currency !== goalCurrencies.get(goalId)) {
      throw new BackupError(`Contribution '${id}' must use the same currency as goal '${goalId}'.`);
    }
  }

  // --- Stage 7 categorization sections (optional: legacy backups restore as empty) ---
  const categoriesRaw = data.categories;
  if (categoriesRaw !== undefined && !Array.isArray(categoriesRaw)) {
    throw new BackupError('backup categories must be an array');
  }
  const categoryIds = new Set<string>();
  for (const c of categoriesRaw ?? []) {
    if (!isRecord(c)) throw new BackupError('each category must be an object');
    const id = asString(c.id, 'category id');
    if (categoryIds.has(id)) throw new BackupError(`duplicate category id '${id}'`);
    categoryIds.add(id);
    asString(c.name, `category '${id}' name`);
    if (typeof c.archived !== 'boolean') {
      throw new BackupError(`category '${id}' archived must be a boolean`);
    }
  }

  const rulesRaw = data.categorizationRules;
  if (rulesRaw !== undefined && !Array.isArray(rulesRaw)) {
    throw new BackupError('backup categorizationRules must be an array');
  }
  const ruleIds = new Set<string>();
  for (const r of rulesRaw ?? []) {
    if (!isRecord(r)) throw new BackupError('each categorization rule must be an object');
    const id = asString(r.id, 'categorization rule id');
    if (ruleIds.has(id)) throw new BackupError(`duplicate categorization rule id '${id}'`);
    ruleIds.add(id);
    asString(r.payeePattern, `categorization rule '${id}' payeePattern`);
    const categoryId = asString(r.categoryId, `categorization rule '${id}' categoryId`);
    if (!categoryIds.has(categoryId)) {
      throw new BackupError(`categorization rule '${id}' references unknown category '${categoryId}'`);
    }
    if (typeof r.enabled !== 'boolean') {
      throw new BackupError(`categorization rule '${id}' enabled must be a boolean`);
    }
    if (typeof r.order !== 'number' || !Number.isSafeInteger(r.order)) {
      throw new BackupError(`categorization rule '${id}' order must be a safe integer`);
    }
  }

  const provenanceRaw = data.categorizationProvenance;
  if (provenanceRaw !== undefined && !Array.isArray(provenanceRaw)) {
    throw new BackupError('backup categorizationProvenance must be an array');
  }
  const provenanceTxnIds = new Set<string>();
  for (const p of provenanceRaw ?? []) {
    if (!isRecord(p)) throw new BackupError('each categorization provenance record must be an object');
    const transactionId = asString(p.transactionId, 'categorization provenance transactionId');
    if (provenanceTxnIds.has(transactionId)) {
      throw new BackupError(`duplicate categorization provenance for transaction '${transactionId}'`);
    }
    provenanceTxnIds.add(transactionId);
    const categoryId = asString(p.categoryId, `categorization provenance '${transactionId}' categoryId`);
    if (!categoryIds.has(categoryId)) {
      throw new BackupError(`categorization provenance '${transactionId}' references unknown category '${categoryId}'`);
    }

    const origin = p.origin;
    if (origin !== 'manual' && origin !== 'rule') {
      throw new BackupError(`categorization provenance '${transactionId}' has invalid origin '${String(origin)}'`);
    }
    if (origin === 'rule') {
      const ruleId = asString(p.ruleId, `categorization provenance '${transactionId}' ruleId`);
      if (!ruleIds.has(ruleId)) {
        throw new BackupError(`categorization provenance '${transactionId}' references unknown rule '${ruleId}'`);
      }
    } else if (p.ruleId !== undefined) {
      throw new BackupError(`categorization provenance '${transactionId}' with manual origin must not carry a ruleId`);
    }
    if (p.previous !== undefined) {
      if (!isRecord(p.previous)) {
        throw new BackupError(`categorization provenance '${transactionId}' previous must be an object`);
      }
      const prevCategoryId = asString(
        p.previous.categoryId,
        `categorization provenance '${transactionId}' previous categoryId`,
      );
      if (!categoryIds.has(prevCategoryId)) {
        throw new BackupError(
          `categorization provenance '${transactionId}' previous references unknown category '${prevCategoryId}'`,
        );
      }
      const prevOrigin = p.previous.origin;
      if (prevOrigin !== 'manual' && prevOrigin !== 'rule') {
        throw new BackupError(
          `categorization provenance '${transactionId}' previous has invalid origin '${String(prevOrigin)}'`,
        );
      }
      if (prevOrigin === 'rule') {
        const prevRuleId = asString(
          p.previous.ruleId,
          `categorization provenance '${transactionId}' previous ruleId`,
        );
        if (!ruleIds.has(prevRuleId)) {
          throw new BackupError(
            `categorization provenance '${transactionId}' previous references unknown rule '${prevRuleId}'`,
          );
        }
      }
    }
  }

  const rawBatches = (data.importBatches ?? []) as unknown[];
  const rawRows = (data.importRows ?? []) as unknown[];
  const batchesById = new Map<string, {
    accountId: string;
    currency: string;
    acceptedCount: number;
    acceptedTotalCents: bigint;
  }>();
  for (const rawBatch of rawBatches) {
    if (!isRecord(rawBatch)) throw new BackupError('each import batch must be an object');
    const id = asString(rawBatch.id, 'import batch id');
    if (batchesById.has(id)) throw new BackupError(`duplicate import batch id '${id}'`);
    const accountId = asString(rawBatch.accountId, `import batch '${id}' accountId`);
    const currency = asString(rawBatch.currency, `import batch '${id}' currency`);
    if (!accountIds.has(accountId)) {
      throw new BackupError(`import batch '${id}' references unknown account '${accountId}'`);
    }
    if (!/^[A-Z]{3}$/.test(currency) || accountCurrencies.get(accountId) !== currency) {
      throw new BackupError(`import batch '${id}' currency does not match its account`);
    }
    if (
      typeof rawBatch.acceptedTotalCents !== 'string' ||
      !/^-?\d+$/.test(rawBatch.acceptedTotalCents)
    ) {
      throw new BackupError(`import batch '${id}' accepted total must be an integer string`);
    }
    const acceptedTotalCents = BigInt(rawBatch.acceptedTotalCents);
    if (acceptedTotalCents < INT64_MIN || acceptedTotalCents > INT64_MAX) {
      throw new BackupError(`import batch '${id}' accepted total is outside signed i64`);
    }
    if (
      !Number.isSafeInteger(rawBatch.acceptedCount) ||
      (rawBatch.acceptedCount as number) < 0 ||
      !Number.isSafeInteger(rawBatch.importedAt)
    ) {
      throw new BackupError(`invalid import batch '${id}' count or timestamp`);
    }
    asString(rawBatch.sourceName, `import batch '${id}' sourceName`);
    asString(rawBatch.adapterVersion, `import batch '${id}' adapterVersion`);
    batchesById.set(id, {
      accountId,
      currency,
      acceptedCount: rawBatch.acceptedCount as number,
      acceptedTotalCents,
    });
  }

  const ownedTransactions = new Set<string>();
  const dedupeKeys = new Set<string>();
  const sourceRecords = new Set<string>();
  const counts = new Map<string, number>();
  const totals = new Map<string, bigint>();
  for (const rawRow of rawRows) {
    if (!isRecord(rawRow)) throw new BackupError('each import row must be an object');
    const batchId = asString(rawRow.batchId, 'import row batchId');
    const transactionId = asString(rawRow.transactionId, 'import row transactionId');
    const dedupeKey = asString(rawRow.dedupeKey, 'import row dedupeKey');
    const batch = batchesById.get(batchId);
    const transaction = transactionsById.get(transactionId);
    const sourceRecordKey = `${batchId}\0${String(rawRow.sourceRecord)}`;
    if (
      batch === undefined ||
      transaction === undefined ||
      ownedTransactions.has(transactionId) ||
      dedupeKeys.has(dedupeKey) ||
      sourceRecords.has(sourceRecordKey) ||
      !Number.isSafeInteger(rawRow.sourceRecord) ||
      (rawRow.sourceRecord as number) <= 0 ||
      !Number.isSafeInteger(rawRow.sourceLine) ||
      (rawRow.sourceLine as number) <= 0
    ) {
      throw new BackupError('invalid or duplicate import row');
    }
    if (
      rawRow.externalId !== undefined &&
      (typeof rawRow.externalId !== 'string' || rawRow.externalId.length === 0)
    ) {
      throw new BackupError(`import row '${dedupeKey}' externalId must be a non-empty string`);
    }
    // A category is NOT part of an import row's identity: people (and rules)
    // categorize imported rows as normal use, so an imported row may carry one.
    if (
      transaction.accountId !== batch.accountId ||
      transaction.amount.currency !== batch.currency ||
      (transaction.status !== 'pending' && transaction.status !== 'cleared') ||
      (transaction.kind !== 'income' && transaction.kind !== 'expense') ||
      transaction.transferId !== undefined ||
      transaction.splitCount > 0 ||
      transaction.amount.isZero() ||
      (transaction.kind === 'income' && transaction.amount.isNegative()) ||
      (transaction.kind === 'expense' && !transaction.amount.isNegative())
    ) {
      throw new BackupError(`transaction '${transactionId}' is not import-owned`);
    }
    ownedTransactions.add(transactionId);
    dedupeKeys.add(dedupeKey);
    sourceRecords.add(sourceRecordKey);
    counts.set(batchId, (counts.get(batchId) ?? 0) + 1);
    totals.set(batchId, (totals.get(batchId) ?? 0n) + transaction.amount.minorUnits);
  }
  // A batch's count and total are DERIVED from the rows it owns. Older versions
  // let a deleted imported row leave them stale, so the recorded values are not
  // trusted: recompute them from the rows present (every per-row check above
  // still applies) and restore the batch with the exact recomputed values.
  for (const id of batchesById.keys()) {
    const total = totals.get(id) ?? 0n;
    if (total < INT64_MIN || total > INT64_MAX) {
      throw new BackupError(`import batch '${id}' accepted total is outside signed i64`);
    }
  }
  const recomputedBatches = rawBatches.map((rawBatch) => {
    const id = (rawBatch as { id: string }).id;
    return {
      ...(rawBatch as Record<string, unknown>),
      acceptedCount: counts.get(id) ?? 0,
      acceptedTotalCents: String(totals.get(id) ?? 0n),
    };
  });
  validateHoldingSections(
    data.holdings as unknown[] | undefined,
    data.holdingPrices as unknown[] | undefined,
    accountTypes,
    accountCurrencies,
    data.formatVersion,
  );
  validatePlanScenarios(data.planScenarios as unknown[] | undefined, data.currency, data.formatVersion, categoryIds);
  validateRecurringItems(data.recurringItems as unknown[] | undefined, accountCurrencies, categoryIds);
  validateAttachments(data.attachments as unknown[] | undefined, txnIds);
  validateOwedItems(data.owedItems as unknown[] | undefined, data.currency);
  return (data.importBatches === undefined
    ? data
    : { ...data, importBatches: recomputedBatches }) as unknown as BackupData;
}

const CANONICAL_QUANTITY_RE = /^\d+\.\d{8}$/;
const CANONICAL_PRICE_RE = /^\d+\.\d{6}$/;

/** Parse a backup quantity: canonical fixed 8-decimal string within range. */
function quantityFromBackup(value: unknown, where: string): Quantity {
  if (typeof value !== 'string' || !CANONICAL_QUANTITY_RE.test(value)) {
    throw new BackupError(`${where} quantity must be a canonical 8-decimal string (e.g. "1.50000000")`);
  }
  try {
    return Quantity.fromDecimalString(value);
  } catch (err) {
    throw new BackupError(`${where} quantity is invalid: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Parse a backup unit price: canonical fixed 6-decimal string within range. */
function unitPriceFromBackup(value: unknown, currency: string, where: string): UnitPrice {
  if (typeof value !== 'string' || !CANONICAL_PRICE_RE.test(value)) {
    throw new BackupError(`${where} price must be a canonical 6-decimal string (e.g. "412.300000")`);
  }
  try {
    return UnitPrice.fromDecimalString(value, currency);
  } catch (err) {
    throw new BackupError(`${where} price is invalid: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Stage 15 holdings + prices: every reference, account type, currency, key and
 * exact value is checked before restore writes anything.
 */
function validateHoldingSections(
  rawHoldings: unknown[] | undefined,
  rawPrices: unknown[] | undefined,
  accountTypes: ReadonlyMap<string, string>,
  accountCurrencies: ReadonlyMap<string, string>,
  formatVersion: number,
): void {
  const holdings = new Map<string, { currency: string; quantity: Quantity }>();
  for (const h of rawHoldings ?? []) {
    if (!isRecord(h)) throw new BackupError('each holding must be an object');
    const id = asString(h.id, 'holding id');
    if (holdings.has(id)) throw new BackupError(`duplicate holding id '${id}'`);
    const accountId = asString(h.accountId, `holding '${id}' accountId`);
    const type = accountTypes.get(accountId);
    if (type === undefined) throw new BackupError(`holding '${id}' references unknown account '${accountId}'`);
    if (type !== 'investment') {
      throw new BackupError(`holding '${id}' belongs to non-investment account '${accountId}'`);
    }
    asString(h.name, `holding '${id}' name`);
    if (h.symbol !== undefined && (typeof h.symbol !== 'string' || h.symbol.length === 0)) {
      throw new BackupError(`holding '${id}' symbol must be omitted or a non-empty string`);
    }
    const currency = asString(h.currency, `holding '${id}' currency`);
    if (accountCurrencies.get(accountId) !== currency) {
      throw new BackupError(`holding '${id}' currency does not match its account`);
    }
    if (formatVersion < 4 && (h.costBasis !== undefined || h.assetClass !== undefined)) {
      throw new BackupError(`holding '${id}' cannot carry costBasis or assetClass in format ${formatVersion} (introduced in format 4)`);
    }
    if (h.costBasis !== undefined) {
      const cost = moneyFromBackup(h.costBasis, `holding '${id}' costBasis`);
      if (cost.currency !== currency) throw new BackupError(`holding '${id}' costBasis currency does not match the holding`);
      if (cost.isNegative()) throw new BackupError(`holding '${id}' costBasis must not be negative`);
    }
    if (h.assetClass !== undefined && !isAssetClass(h.assetClass)) {
      throw new BackupError(`holding '${id}' has an unknown assetClass '${String(h.assetClass)}'`);
    }
    holdings.set(id, { currency, quantity: quantityFromBackup(h.quantity, `holding '${id}'`) });
  }

  const keys = new Set<string>();
  for (const p of rawPrices ?? []) {
    if (!isRecord(p)) throw new BackupError('each holding price must be an object');
    const holdingId = asString(p.holdingId, 'holding price holdingId');
    const holding = holdings.get(holdingId);
    if (holding === undefined) throw new BackupError(`holding price references unknown holding '${holdingId}'`);
    const date = asString(p.date, `holding '${holdingId}' price date`);
    try {
      calendarDate(date);
    } catch {
      throw new BackupError(`holding '${holdingId}' price has invalid date '${date}'`);
    }
    const key = `${holdingId}\u0000${date}`;
    if (keys.has(key)) throw new BackupError(`duplicate price for holding '${holdingId}' on ${date}`);
    keys.add(key);
    const currency = asString(p.currency, `holding '${holdingId}' price currency`);
    if (currency !== holding.currency) {
      throw new BackupError(`holding '${holdingId}' price on ${date} currency does not match the holding`);
    }
    const price = unitPriceFromBackup(p.price, currency, `holding '${holdingId}' on ${date}`);
    try {
      assertHoldingValuable(holding.quantity, [price]);
    } catch (err) {
      throw new BackupError(`holding '${holdingId}' on ${date}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

// --- Restore ---------------------------------------------------------------

function deserializeTransactions(backup: BackupData): Transaction[] {
  const accountCurrencies = new Map(backup.accounts.map((a) => [a.id, a.currency]));
  return backup.transactions.map((t) => {
    // See repairTransactionCurrencies: an older form labelled amounts with the
    // default currency instead of the account's, and the ledger refuses those.
    const inAccountCurrency = (m: Money): Money => {
      const currency = accountCurrencies.get(t.accountId);
      return currency === undefined || currency === m.currency ? m : Money.fromMinorUnits(m.minorUnits, currency);
    };
    try {
      return createTransaction({
        id: t.id,
        accountId: t.accountId,
        date: t.date,
        amount: inAccountCurrency(moneyFromBackup(t.amount, `transaction '${t.id}'`)),
        status: t.status,
        kind: t.kind,
        ...(t.categoryId !== undefined ? { categoryId: t.categoryId } : {}),
        ...(t.transferId !== undefined ? { transferId: t.transferId } : {}),
        ...(t.memo !== undefined ? { memo: t.memo } : {}),
        ...(t.splits !== undefined && t.splits.length > 0
          ? {
              splits: t.splits.map((s) => ({
                categoryId: s.categoryId,
                amount: inAccountCurrency(moneyFromBackup(s.amount, `transaction '${t.id}' split`)),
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
  importBatches?: ImportBatchRepository,
  categories?: CategoryRepository,
  categorizationRules?: CategorizationRuleRepository,
  categorizationProvenance?: CategorizationProvenanceRepository,
  holdings?: HoldingRepository,
  planScenarios?: PlanScenarioRepository,
  recurringItems?: RecurringItemRepository,
  transactionAttachments?: TransactionAttachmentRepository,
  owedItems?: OwedItemRepository,
): Promise<void> {
  void importBatches;
  // Always-restored sections are written through repositories bound to the
  // restore transaction (see below), not through these root repositories.
  void accounts;
  void transactions;
  void budgetAssignments;
  const backup = validateBackup(data);
  const scenarioDomains = validatePlanScenarios(
    backup.planScenarios as unknown[] | undefined,
    backup.currency,
    backup.formatVersion,
    new Set((backup.categories ?? []).map((c) => c.id)),
  );
  const recurringDomains = validateRecurringItems(
    backup.recurringItems as unknown[] | undefined,
    new Map(backup.accounts.map((a) => [a.id, a.currency])),
    new Set((backup.categories ?? []).map((c) => c.id)),
  );
  const txnDomains = deserializeTransactions(backup);
  const attachmentDomains = validateAttachments(
    backup.attachments as unknown[] | undefined,
    new Set(backup.transactions.map((t) => t.id)),
  );
  const owedDomains = validateOwedItems(backup.owedItems as unknown[] | undefined, backup.currency);
  const assignmentDomains = deserializeAssignments(backup);
  const goalDomains = deserializeGoals(backup);
  const contributionDomains = deserializeGoalContributions(backup);
  const categoryDomains = (backup.categories ?? []).map((c) => {
    try {
      return createCategory({ id: c.id, name: c.name, archived: c.archived });
    } catch (err) {
      throw new BackupError(
        `category '${c.id}' could not be reconstructed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  });
  const ruleDomains = (backup.categorizationRules ?? []).map((r) => {
    try {
      return createCategorizationRule({
        id: r.id,
        payeePattern: r.payeePattern,
        categoryId: r.categoryId,
        enabled: r.enabled,
        order: r.order,
      });
    } catch (err) {
      throw new BackupError(
        `categorization rule '${r.id}' could not be reconstructed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  });
  const provenanceDomains = (backup.categorizationProvenance ?? []).map((p) => {
    try {
      return createCategorizationProvenance({
        transactionId: p.transactionId,
        categoryId: p.categoryId,
        origin: p.origin,
        ...(p.ruleId !== undefined ? { ruleId: p.ruleId } : {}),
        ...(p.previous !== undefined ? { previous: p.previous } : {}),
      });
    } catch (err) {
      throw new BackupError(
        `categorization provenance '${p.transactionId}' could not be reconstructed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  });

  // Stage 15 holdings/prices were fully validated above; rebuild their exact
  // scaled values before the destructive transaction starts.
  const holdingRows = (backup.holdings ?? []).map((h) => ({
    id: h.id,
    accountId: h.accountId,
    name: h.name,
    symbol: h.symbol ?? null,
    quantityScaled: Quantity.fromDecimalString(h.quantity).scaled,
    currency: h.currency,
    costBasisCents: h.costBasis === undefined ? null : BigInt(h.costBasis.minorUnits),
    assetClass: h.assetClass ?? null,
  }));
  const priceRows = (backup.holdingPrices ?? []).map((p) => ({
    holdingId: p.holdingId,
    date: p.date,
    priceScaled: UnitPrice.fromDecimalString(p.price, p.currency).scaled,
    currency: p.currency,
  }));

  const restoreGoals = goals !== undefined;
  const restoreGoalContributions = goalContributions !== undefined;
  const restoreCategories = categories !== undefined;
  const restoreCategorizationRules = categorizationRules !== undefined;
  const restoreCategorizationProvenance = categorizationProvenance !== undefined;
  const restoreHoldings = holdings !== undefined;
  const restorePlanScenarios = planScenarios !== undefined;
  const restoreRecurringItems = recurringItems !== undefined;
  const restoreAttachments = transactionAttachments !== undefined;
  const restoreOwedItems = owedItems !== undefined;
  await conn.transaction(async (tx) => {
    // Every write below belongs to this restore's transaction, so it goes
    // through repositories bound to `tx` (finding B2); the caller's optional
    // repositories only say which sections this restore covers.
    const owned = createRepositorySet(tx, () => undefined);
    const accounts = owned.accounts;
    const transactions = owned.transactions;
    const budgetAssignments = owned.budgetAssignments;
    const goals = restoreGoals ? owned.goals : undefined;
    const goalContributions = restoreGoalContributions ? owned.goalContributions : undefined;
    const categories = restoreCategories ? owned.categories : undefined;
    const categorizationRules = restoreCategorizationRules ? owned.categorizationRules : undefined;
    const categorizationProvenance = restoreCategorizationProvenance ? owned.categorizationProvenance : undefined;
    const holdings = restoreHoldings ? owned.holdings : undefined;
    const planScenarios = restorePlanScenarios ? owned.planScenarios : undefined;
    const recurringItems = restoreRecurringItems ? owned.recurringItems : undefined;
    // Repeating bills reference accounts and categories, so they are cleared
    // first and written last. Formats 1–5 carry none, so they become empty.
    if (recurringItems !== undefined) await tx.run('DELETE FROM recurring_items');
    // Notes and photos hang off transactions; they would cascade with them, but
    // are cleared explicitly first. Formats 1–6 carry none, so they become empty.
    if (restoreAttachments) await tx.run('DELETE FROM transaction_attachments');
    // Money owed refers to nothing it must resolve. Formats 1–7 carry none, so it becomes empty.
    if (restoreOwedItems) await tx.run('DELETE FROM owed_items');
    // Roadmap Stage 15 planning assumptions reference nothing in the ledger
    // except (format 5) categories; clear them first, before categories are
    // replaced below. Formats 1–3 carry none, so they become empty.
    if (planScenarios !== undefined || categories !== undefined) {
      await tx.run('DELETE FROM plan_category_changes');
    }
    if (planScenarios !== undefined) {
      await tx.run('DELETE FROM plan_events');
      await tx.run('DELETE FROM plan_scenarios');
    }
    // Stage 15 investment facts are cleared first (children before parents).
    // Every format restores them: formats 1/2 carry none, so they become empty.
    if (holdings !== undefined) {
      await tx.run('DELETE FROM holding_prices');
      await tx.run('DELETE FROM holdings');
    }
    // Provenance children must be cleared before ledger parents.
    await tx.run('DELETE FROM import_rows');
    await tx.run('DELETE FROM import_batches');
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
    for (const batch of backup.importBatches ?? []) {
      await tx.run('INSERT INTO import_batches VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
        batch.id,
        batch.accountId,
        batch.sourceName,
        batch.adapterVersion,
        batch.importedAt,
        batch.acceptedCount,
        BigInt(batch.acceptedTotalCents),
        batch.currency,
      ]);
    }
    for (const row of backup.importRows ?? []) {
      await tx.run('INSERT INTO import_rows VALUES (?, ?, ?, ?, ?, ?)', [
        row.batchId,
        row.transactionId,
        row.sourceRecord,
        row.sourceLine,
        row.dedupeKey,
        row.externalId ?? null,
      ]);
    }
    for (const a of assignmentDomains) {
      await budgetAssignments.upsert(a);
    }
    for (const g of goalDomains) {
      await goals!.upsert(g);
    }
    for (const c of contributionDomains) {
      await goalContributions!.upsert(c);
    }
    // Stage 7 categorization facts (optional sections — legacy backups are
    // empty here). Provenance references transactions + categories + rules, so
    // it is written last; restore clears in the same order it clears other
    // provenance (children before parents).
    if (categories !== undefined) {
      await tx.run('DELETE FROM categorization_provenance');
      await tx.run('DELETE FROM categorization_rules');
      await tx.run('DELETE FROM categories');
      for (const c of categoryDomains) {
        await categories.upsert(c);
      }
      for (const r of ruleDomains) {
        await categorizationRules!.upsert(r);
      }
      for (const p of provenanceDomains) {
        await categorizationProvenance!.upsert(p);
      }
    }
    // Stage 15: written directly (like import provenance) because a restore must
    // also recreate holdings of archived accounts, which the repository
    // deliberately treats as read-only. FK/CHECK/trigger constraints still apply.
    if (holdings !== undefined) {
      for (const h of holdingRows) {
        await tx.run(
          'INSERT INTO holdings (id, account_id, name, symbol, quantity_scaled, currency, cost_basis_cents, asset_class) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [h.id, h.accountId, h.name, h.symbol, h.quantityScaled, h.currency, h.costBasisCents, h.assetClass],
        );
      }
      for (const p of priceRows) {
        await tx.run(
          'INSERT INTO holding_prices (holding_id, price_date, price_scaled, currency) VALUES (?, ?, ?, ?)',
          [p.holdingId, p.date, p.priceScaled, p.currency],
        );
      }
    }
    if (planScenarios !== undefined) {
      for (const scenario of scenarioDomains) await planScenarios.save(scenario);
    }
    if (recurringItems !== undefined) {
      for (const item of recurringDomains) await recurringItems.save(item);
    }
    if (restoreAttachments) {
      for (const attachment of attachmentDomains) await writeAttachment(tx, attachment);
    }
    if (restoreOwedItems) {
      for (const item of owedDomains) await writeOwedItem(tx, item);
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
  importBatches?: ImportBatchRepository,
  categories?: CategoryRepository,
  categorizationRules?: CategorizationRuleRepository,
  categorizationProvenance?: CategorizationProvenanceRepository,
  holdings?: HoldingRepository,
  planScenarios?: PlanScenarioRepository,
  recurringItems?: RecurringItemRepository,
  transactionAttachments?: TransactionAttachmentRepository,
  owedItems?: OwedItemRepository,
): Promise<void> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new BackupError('backup JSON is not valid JSON');
  }
  await restoreBackup(conn, accounts, transactions, budgetAssignments, parsed, goals, goalContributions, importBatches, categories, categorizationRules, categorizationProvenance, holdings, planScenarios, recurringItems, transactionAttachments, owedItems);
}
