/**
 * Centralized, validated SQL row ⇄ domain-value mapping for the production
 * Store.
 *
 * The application-facing Store receives and returns domain values
 * (`Account`, `Transaction`, `Money`, `BudgetAssignment`). All conversion from
 * raw SQLite rows happens here, in exactly one place, so field handling, enum
 * validation, currency/date/month validation, Money reconstruction and
 * optional/null semantics are consistent across every repository.
 *
 * Persisted values are **never trusted** just because the app wrote them. A
 * row that cannot be mapped back to a valid domain value throws
 * {@link InvalidStoredValueError} rather than constructing an invalid object.
 * Only this module knows the raw column shape; repositories and the app never
 * touch `account_id`/`amount_cents` etc. directly.
 */

import type { SqlRow } from '../persistence/connection';
import { toBigIntMinorUnits } from '../persistence/int64';
import {
  createAccount,
  type Account,
  type AccountType,
} from '../domain/ledger/account';
import {
  createTransaction,
  type Transaction,
  type TransactionKind,
  type TransactionSplit,
  type TransactionStatus,
} from '../domain/ledger/transaction';
import { Money } from '../domain/money/money';
import {
  createBudgetAssignment,
  type BudgetAssignment,
} from '../domain/budget/assignment';
import type { RolloverPolicy } from '../domain/budget/rollover-policy';
import {
  createGoal,
  createGoalContribution,
  type Goal,
  type GoalContribution,
} from '../domain/goals/goal';
import { InvalidStoredValueError } from '../persistence/errors';
import {
  createCategory,
  type Category,
} from '../domain/categorization/category';
import {
  createCategorizationRule,
  type CategorizationRule,
} from '../domain/categorization/rule';
import {
  createCategorizationProvenance,
  type CategorizationProvenance,
} from '../domain/categorization/provenance';
import {
  Quantity,
  UnitPrice,
  createHolding,
  createHoldingPrice,
  type Holding,
  type HoldingPrice,
} from '../domain/investments';

const ACCOUNT_TYPES: readonly AccountType[] = [
  'checking',
  'savings',
  'credit',
  'cash',
  'investment',
  'liability',
];
const TRANSACTION_KINDS: readonly TransactionKind[] = [
  'income',
  'expense',
  'transfer',
  'openingBalance',
];
const TRANSACTION_STATUSES: readonly TransactionStatus[] = ['pending', 'cleared'];
const ROLLOVER_POLICIES: readonly RolloverPolicy[] = ['none', 'surplus_only', 'full'];

// --- raw column readers ----------------------------------------------------

/**
 * Read a column that must be present and non-null; reject anything else.
 * A null/undefined column in a row that named it is stored-data corruption.
 */
export function textColumn(row: SqlRow, column: string): string {
  const value = row[column];
  if (typeof value !== 'string' || value.length === 0) {
    throw new InvalidStoredValueError(`stored column '${column}' is not a non-empty string`);
  }
  return value;
}

/** Read a nullable column as `string | undefined`. */
export function nullableTextColumn(row: SqlRow, column: string): string | undefined {
  const value = row[column];
  if (value === null || value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new InvalidStoredValueError(`stored column '${column}' is not a string or null`);
  }
  return value;
}

/** Read a column that must be a non-null integer minor-unit value (bigint). */
export function minorUnitsColumn(row: SqlRow, column: string): bigint {
  const value = row[column];
  if (typeof value !== 'bigint' && typeof value !== 'number') {
    throw new InvalidStoredValueError(
      `stored column '${column}' is not an integer`,
    );
  }
  // Reading reconstructs the exact bigint (the 64-bit range was already
  // validated on write); a `number` from the driver is exact below 2^53.
  return toBigIntMinorUnits(value);
}

function assertEnum<T extends string>(value: string, allowed: readonly T[]): T {
  const match = allowed.find((a) => a === value);
  if (match === undefined) {
    throw new InvalidStoredValueError(`invalid enum value '${value}'`);
  }
  return match;
}

// --- Account ---------------------------------------------------------------

/** Map an `accounts` row to a domain {@link Account}, validating type + currency. */
export function accountFromRow(row: SqlRow): Account {
  const type = assertEnum(textColumn(row, 'type'), ACCOUNT_TYPES);
  const currency = textColumn(row, 'currency');
  const archivedRaw = row['archived'];
  if (archivedRaw !== undefined && archivedRaw !== null && archivedRaw !== 0 && archivedRaw !== 1 && archivedRaw !== '0' && archivedRaw !== '1') {
    throw new InvalidStoredValueError("stored column 'archived' is not a 0/1 boolean");
  }
  try {
    return createAccount({
      id: textColumn(row, 'id'),
      name: textColumn(row, 'name'),
      type,
      currency,
      ...(archivedRaw === 1 || archivedRaw === '1' ? { archived: true } : {}),
    });
  } catch (err) {
    throw mapDomainFailure('account', err);
  }
}

// --- Transaction & splits --------------------------------------------------

/** Raw split data still keyed to its parent; currency is supplied by the parent row. */
interface RawSplit {
  readonly categoryId: string;
  readonly amountCents: bigint;
}

/**
 * Group `transaction_splits` rows by parent transaction id. Because split rows
 * carry no currency column (it lives on the parent transaction), we keep them
 * raw here and apply the parent's currency during `transactionFromRow`.
 */
export function groupSplitRows(rows: readonly SqlRow[]): Map<string, RawSplit[]> {
  const byParent = new Map<string, RawSplit[]>();
  for (const raw of rows) {
    const parentId = textColumn(raw, 'transaction_id');
    const splits = byParent.get(parentId) ?? [];
    splits.push({
      categoryId: textColumn(raw, 'category_id'),
      amountCents: minorUnitsColumn(raw, 'amount_cents'),
    });
    byParent.set(parentId, splits);
  }
  return byParent;
}

/**
 * Map a `transactions` row (with its split rows keyed by parent id) to a
 * domain {@link Transaction}. The row's own `currency` supplies the parent and
 * children currency. Validates status/kind enums, date, currency, and split
 * reconciliation (the latter via `createTransaction`).
 */
export function transactionFromRow(
  row: SqlRow,
  splitGroups: ReadonlyMap<string, ReadonlyArray<RawSplit>>,
): Transaction {
  const id = textColumn(row, 'id');
  const currency = textColumn(row, 'currency');
  const status = assertEnum(textColumn(row, 'status'), TRANSACTION_STATUSES);
  const kind = assertEnum(textColumn(row, 'kind'), TRANSACTION_KINDS);
  const amount = Money.fromMinorUnits(minorUnitsColumn(row, 'amount_cents'), currency);

  const childSplits: TransactionSplit[] = (splitGroups.get(id) ?? []).map((s) => ({
    categoryId: s.categoryId,
    amount: Money.fromMinorUnits(s.amountCents, currency),
  }));
  const categoryId = nullableTextColumn(row, 'category_id');
  const transferId = nullableTextColumn(row, 'transfer_id');
  const memo = nullableTextColumn(row, 'memo');

  try {
    return createTransaction({
      id,
      accountId: textColumn(row, 'account_id'),
      date: textColumn(row, 'date'),
      amount,
      status,
      kind,
      ...(childSplits.length > 0 ? { splits: childSplits } : {}),
      ...(categoryId !== undefined ? { categoryId } : {}),
      ...(transferId !== undefined ? { transferId } : {}),
      ...(memo !== undefined ? { memo } : {}),
    });
  } catch (err) {
    throw mapDomainFailure('transaction', err);
  }
}

// --- Budget assignment -----------------------------------------------------

/** Map a `budget_assignments` row to a domain {@link BudgetAssignment}. */
export function assignmentFromRow(row: SqlRow): BudgetAssignment {
  const rollover = assertEnum(textColumn(row, 'rollover'), ROLLOVER_POLICIES);
  try {
    return createBudgetAssignment({
      categoryId: textColumn(row, 'category_id'),
      month: textColumn(row, 'month'),
      assigned: Money.fromMinorUnits(
        minorUnitsColumn(row, 'assigned_cents'),
        textColumn(row, 'currency'),
      ),
      rollover,
    });
  } catch (err) {
    throw mapDomainFailure('budget assignment', err);
  }
}

// --- Goal & contribution ---------------------------------------------------

/** Map a `goals` row to a domain {@link Goal}, validating target/month/currency. */
export function goalFromRow(row: SqlRow): Goal {
  try {
    return createGoal({
      id: textColumn(row, 'id'),
      name: textColumn(row, 'name'),
      target: Money.fromMinorUnits(minorUnitsColumn(row, 'target_cents'), textColumn(row, 'currency')),
      ...(nullableTextColumn(row, 'target_month') !== undefined
        ? { targetMonth: nullableTextColumn(row, 'target_month')! }
        : {}),
      ...(nullableTextColumn(row, 'account_id') !== undefined
        ? { accountId: nullableTextColumn(row, 'account_id')! }
        : {}),
      ...(nullableTextColumn(row, 'category_id') !== undefined
        ? { categoryId: nullableTextColumn(row, 'category_id')! }
        : {}),
    });
  } catch (err) {
    throw mapDomainFailure('goal', err);
  }
}

/** Map a `goal_contributions` row to a domain {@link GoalContribution}. */
export function goalContributionFromRow(row: SqlRow): GoalContribution {
  try {
    return createGoalContribution({
      id: textColumn(row, 'id'),
      goalId: textColumn(row, 'goal_id'),
      date: textColumn(row, 'date'),
      amount: Money.fromMinorUnits(
        minorUnitsColumn(row, 'amount_cents'),
        textColumn(row, 'currency'),
      ),
    });
  } catch (err) {
    throw mapDomainFailure('goal contribution', err);
  }
}

// --- Category / categorization rule / categorization provenance (Stage 7) --

/** Map a `categories` row to a domain {@link Category}. */
export function categoryFromRow(row: SqlRow): Category {
  const archivedRaw = row['archived'];
  if (archivedRaw !== 0 && archivedRaw !== 1 && archivedRaw !== '0' && archivedRaw !== '1') {
    throw new InvalidStoredValueError(`stored column 'archived' is not a 0/1 boolean`);
  }
  try {
    return createCategory({
      id: textColumn(row, 'id'),
      name: textColumn(row, 'name'),
      archived: Number(archivedRaw) === 1,
    });
  } catch (err) {
    throw mapDomainFailure('category', err);
  }
}

/** Map a `categorization_rules` row to a domain {@link CategorizationRule}. */
export function categorizationRuleFromRow(row: SqlRow): CategorizationRule {
  const enabledRaw = row['enabled'];
  if (enabledRaw !== 0 && enabledRaw !== 1 && enabledRaw !== '0' && enabledRaw !== '1') {
    throw new InvalidStoredValueError(`stored column 'enabled' is not a 0/1 boolean`);
  }
  const orderRaw = row['order_num'];
  if (typeof orderRaw !== 'number' && typeof orderRaw !== 'bigint') {
    throw new InvalidStoredValueError(`stored column 'order_num' is not an integer`);
  }
  try {
    return createCategorizationRule({
      id: textColumn(row, 'id'),
      payeePattern: textColumn(row, 'payee_pattern'),
      categoryId: textColumn(row, 'category_id'),
      enabled: Number(enabledRaw) === 1,
      order: Number(orderRaw),
    });
  } catch (err) {
    throw mapDomainFailure('categorization rule', err);
  }
}

/** Map a `categorization_provenance` row to a domain {@link CategorizationProvenance}. */
export function categorizationProvenanceFromRow(row: SqlRow): CategorizationProvenance {
  const previousCategoryId = nullableTextColumn(row, 'previous_category_id');
  const previousOriginRaw = nullableTextColumn(row, 'previous_origin');
  const previousRuleId = nullableTextColumn(row, 'previous_rule_id');
  try {
    return createCategorizationProvenance({
      transactionId: textColumn(row, 'transaction_id'),
      categoryId: textColumn(row, 'category_id'),
      origin: assertEnum(textColumn(row, 'origin'), ['manual', 'rule'] as const),
      ...(nullableTextColumn(row, 'rule_id') !== undefined
        ? { ruleId: nullableTextColumn(row, 'rule_id')! }
        : {}),
      ...(previousCategoryId !== undefined && previousOriginRaw !== undefined
        ? {
            previous: {
              categoryId: previousCategoryId,
              origin: assertEnum(previousOriginRaw, ['manual', 'rule'] as const),
              ...(previousRuleId !== undefined ? { ruleId: previousRuleId } : {}),
            },
          }
        : {}),
    });
  } catch (err) {
    throw mapDomainFailure('categorization provenance', err);
  }
}

// --- Holdings / manual prices (Stage 15) -----------------------------------

/** Map a `holdings` row to a domain {@link Holding}, revalidating quantity + currency. */
export function holdingFromRow(row: SqlRow): Holding {
  try {
    const symbol = nullableTextColumn(row, 'symbol');
    const currency = textColumn(row, 'currency');
    const costBasis = row.cost_basis_cents === null || row.cost_basis_cents === undefined
      ? undefined
      : Money.fromMinorUnits(minorUnitsColumn(row, 'cost_basis_cents'), currency);
    const assetClass = nullableTextColumn(row, 'asset_class');
    return createHolding({
      id: textColumn(row, 'id'),
      accountId: textColumn(row, 'account_id'),
      name: textColumn(row, 'name'),
      ...(symbol !== undefined ? { symbol } : {}),
      quantity: Quantity.fromScaled(minorUnitsColumn(row, 'quantity_scaled')),
      currency,
      ...(costBasis !== undefined ? { costBasis } : {}),
      ...(assetClass !== undefined ? { assetClass: assetClass as NonNullable<Holding['assetClass']> } : {}),
    });
  } catch (err) {
    throw mapDomainFailure('holding', err);
  }
}

/** Map a `holding_prices` row to a domain {@link HoldingPrice}, revalidating date + price. */
export function holdingPriceFromRow(row: SqlRow): HoldingPrice {
  try {
    return createHoldingPrice({
      holdingId: textColumn(row, 'holding_id'),
      date: textColumn(row, 'price_date'),
      price: UnitPrice.fromScaled(minorUnitsColumn(row, 'price_scaled'), textColumn(row, 'currency')),
    });
  } catch (err) {
    throw mapDomainFailure('holding price', err);
  }
}

// --- helpers ---------------------------------------------------------------

function mapDomainFailure(kind: string, err: unknown): InvalidStoredValueError {
  const detail = err instanceof Error ? err.message : String(err);
  return new InvalidStoredValueError(
    `stored ${kind} failed to map to a domain value: ${detail}`,
  );
}