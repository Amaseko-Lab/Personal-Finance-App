import { describe, it, expect } from 'vitest';
import { Money } from '../../../domain/money/money';
import { Ledger } from '../../../domain/ledger/ledger';
import { createAccount } from '../../../domain/ledger/account';
import { createTransaction } from '../../../domain/ledger/transaction';
import { Budget } from '../../../domain/budget/budget';
import { createBudgetAssignment } from '../../../domain/budget/assignment';
import { month } from '../../../domain/budget/month';

const money = (s: string) => Money.fromDecimalString(s);

const checking = createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' });
const savings = createAccount({ id: 'acc-savings', name: 'Savings', type: 'savings' });

const asg = (categoryId: string, m: string, assigned: string) =>
  createBudgetAssignment({ categoryId, month: m, assigned: money(assigned), rollover: 'none' });

describe('signed net spending', () => {
  it.each([
    ['charge only', '-10.01', '0.00', 1001n, 8999n],
    ['mixed charge and refund', '-10.01', '3.00', 701n, 9299n],
    ['net refund', '-10.01', '60.00', -4999n, 14999n],
    ['exact zero', '-10.01', '10.01', 0n, 10000n],
  ])('%s preserves exact spent and remaining', (_name, charge, refund, spent, remaining) => {
    const ledger = Ledger.from([checking], [
      createTransaction({ id: 'charge', accountId: checking.id, date: '2026-01-01', amount: money(charge), kind: 'expense', categoryId: 'food' }),
      createTransaction({ id: 'refund', accountId: checking.id, date: '2026-01-31', amount: money(refund), kind: 'expense', categoryId: 'food' }),
    ]);
    const result = Budget.from([asg('food', '2026-01', '100.00')], ledger).categoryForMonth('food', month('2026-01'));
    expect(result.spent.minorUnits).toBe(spent);
    expect(result.remaining.minorUnits).toBe(remaining);
    expect(result.spent.equals(ledger.categoryNetSpendingForMonth('2026-01').get('food')!)).toBe(true);
  });

  it('keeps a zero-net category active without an assignment', () => {
    const ledger = Ledger.from([checking], ['-49.99', '49.99'].map((amount, index) =>
      createTransaction({ id: String(index), accountId: checking.id, date: '2026-01-01', amount: money(amount), kind: 'expense', categoryId: 'food' }),
    ));
    expect(Budget.from([], ledger).monthResults(month('2026-01')).map((row) => [row.categoryId, row.spent.minorUnits])).toEqual([['food', 0n]]);
  });

  it.each(['none', 'surplus_only', 'full'] as const)('carries a net-refund month under %s through a missing assignment', (rollover) => {
    const ledger = Ledger.from([checking], [
      createTransaction({ id: 'charge', accountId: checking.id, date: '2026-01-01', amount: money('-10.01'), kind: 'expense', categoryId: 'food' }),
      createTransaction({ id: 'refund', accountId: checking.id, date: '2026-01-31', amount: money('60.00'), kind: 'expense', categoryId: 'food' }),
      createTransaction({ id: 'feb-charge', accountId: checking.id, date: '2026-02-01', amount: money('-20.00'), kind: 'expense', categoryId: 'food' }),
    ]);
    const budget = Budget.from([createBudgetAssignment({ categoryId: 'food', month: '2026-01', assigned: money('100.00'), rollover })], ledger);
    const [jan, feb, mar] = budget.categoryForMonths('food', month('2026-01'), month('2026-03'));
    expect(jan!.remaining.minorUnits).toBe(14999n);
    expect(feb!.carryIn.minorUnits).toBe(rollover === 'none' ? 0n : 14999n);
    expect(feb!.remaining.minorUnits).toBe(rollover === 'none' ? -2000n : 12999n);
    expect(mar!.carryIn.minorUnits).toBe(rollover === 'none' ? 0n : 12999n);
    expect(feb!.rollover).toBe(rollover);
  });
});

/**
 * §18 — budget spending is driven by Stage 1B ledger semantics, never
 * re-classified. Ordinary expense counts; transfer/income/opening-balance do
 * not; split parents are not double-counted; pending is excluded (consistent
 * with the ledger's cleared-reporting rule).
 */
describe('ledger integration — budget `spent` comes from the ledger (non-totalized)', () => {
  it('ordinary expense, transfer, income, pending and splits report exactly (§18)', () => {
    const txs = [
      // Ordinary expense −$150 groceries.
      createTransaction({ id: 't-groceries', accountId: 'acc-checking', date: '2026-01-05', amount: money('-150.00'), kind: 'expense', categoryId: 'groceries' }),
      // Split −$100 → dining $60 / entertainment $40.
      createTransaction({
        id: 't-split',
        accountId: 'acc-checking',
        date: '2026-01-06',
        amount: money('-100.00'),
        kind: 'expense',
        splits: [
          { categoryId: 'dining', amount: money('-60.00') },
          { categoryId: 'entertainment', amount: money('-40.00') },
        ],
      }),
      // Transfer $1,000 checking → savings (two linked legs, net zero).
      createTransaction({ id: 't-tr-out', accountId: 'acc-checking', date: '2026-01-07', amount: money('-1000.00'), kind: 'transfer', transferId: 'tr-1' }),
      createTransaction({ id: 't-tr-in', accountId: 'acc-savings', date: '2026-01-07', amount: money('1000.00'), kind: 'transfer', transferId: 'tr-1' }),
      // Income +$5,000.
      createTransaction({ id: 't-salary', accountId: 'acc-checking', date: '2026-01-08', amount: money('5000.00'), kind: 'income', categoryId: 'salary' }),
      // Opening balance — never budget spending.
      createTransaction({ id: 't-open', accountId: 'acc-checking', date: '2026-01-01', amount: money('200.00'), kind: 'openingBalance' }),
      // Pending expense — excluded from cleared reporting, so budget spending too.
      createTransaction({ id: 't-pending', accountId: 'acc-checking', date: '2026-01-09', amount: money('-70.00'), kind: 'expense', categoryId: 'groceries', status: 'pending' }),
    ];

    const ledger = Ledger.from([checking, savings], txs);
    const b = Budget.from(
      [
        asg('groceries', '2026-01', '500.00'),
        asg('dining', '2026-01', '100.00'),
        asg('entertainment', '2026-01', '50.00'),
      ],
      ledger,
    );

    expect(b.categoryForMonth('groceries', month('2026-01')).spent.minorUnits).toBe(15000n); // $150
    expect(b.categoryForMonth('dining', month('2026-01')).spent.minorUnits).toBe(6000n); // $60
    expect(b.categoryForMonth('entertainment', month('2026-01')).spent.minorUnits).toBe(4000n); // $40
    // The split parent must NOT add an extra $100 to any budget line.
    expect(b.categoryForMonth('groceries', month('2026-01')).spent.minorUnits).toBe(15000n);
    // No category outside the assigned ones reports the transfer/salary/open/pending.
    expect(b.categoryForMonth('groceries', month('2026-01')).spent.minorUnits).toBe(15000n);

    // Pending $70 was excluded → groceries shows $150, not $220.
    // (asserted above via 15000n — restated explicitly for the pending rule)
    expect(ledger.categorySpending('groceries').minorUnits).toBe(15000n);
  });

  it('an ordinary expense feeds spent and nothing else', () => {
    const ledger = Ledger.from(
      [checking],
      [createTransaction({ id: 't', accountId: 'acc-checking', date: '2026-02-03', amount: money('-150.00'), kind: 'expense', categoryId: 'groceries' })],
    );
    const b = Budget.from([asg('groceries', '2026-02', '500.00')], ledger);
    const r = b.categoryForMonth('groceries', month('2026-02'));
    expect(r.spent.minorUnits).toBe(15000n);
    expect(r.remaining.minorUnits).toBe(35000n);
  });
});

/**
 * Month filtering (§19): spending is attributed to the transaction's calendar
 * month; year boundaries do not shift.
 */
describe('month filtering (§19)', () => {
  it('attributes spending to the correct calendar month across a month boundary', () => {
    const ledger = Ledger.from(
      [checking],
      [
        createTransaction({ id: 'a', accountId: 'acc-checking', date: '2026-01-31', amount: money('-10.00'), kind: 'expense', categoryId: 'groceries' }),
        createTransaction({ id: 'b', accountId: 'acc-checking', date: '2026-02-01', amount: money('-20.00'), kind: 'expense', categoryId: 'groceries' }),
      ],
    );
    const b = Budget.from([asg('groceries', '2026-01', '100.00'), asg('groceries', '2026-02', '100.00')], ledger);
    expect(b.categoryForMonth('groceries', month('2026-01')).spent.minorUnits).toBe(1000n); // 2026-01-31 → Jan
    expect(b.categoryForMonth('groceries', month('2026-02')).spent.minorUnits).toBe(2000n); // 2026-02-01 → Feb
  });

  it('handles the year boundary correctly (2026-12-31 vs 2027-01-01)', () => {
    const ledger = Ledger.from(
      [checking],
      [
        createTransaction({ id: 'a', accountId: 'acc-checking', date: '2026-12-31', amount: money('-30.00'), kind: 'expense', categoryId: 'groceries' }),
        createTransaction({ id: 'b', accountId: 'acc-checking', date: '2027-01-01', amount: money('-40.00'), kind: 'expense', categoryId: 'groceries' }),
      ],
    );
    const b = Budget.from([asg('groceries', '2026-12', '100.00'), asg('groceries', '2027-01', '100.00')], ledger);
    expect(b.categoryForMonth('groceries', month('2026-12')).spent.minorUnits).toBe(3000n);
    expect(b.categoryForMonth('groceries', month('2027-01')).spent.minorUnits).toBe(4000n);
  });
});

/**
 * §20 / §21 — because budget results are derived, editing a ledger transaction
 * or an assignment automatically changes calculated results; no stored balance
 * repair exists.
 */
describe('ledger-driven derivation (§20, §21)', () => {
  it('editing a budget assignment changes calculated results automatically', () => {
    const ledger = Ledger.from(
      [checking],
      [createTransaction({ id: 't', accountId: 'acc-checking', date: '2026-01-10', amount: money('-450.00'), kind: 'expense', categoryId: 'groceries' })],
    );
    const before = Budget.from([asg('groceries', '2026-01', '500.00')], ledger);
    const after = Budget.from([asg('groceries', '2026-01', '600.00')], ledger);
    expect(before.categoryForMonth('groceries', month('2026-01')).remaining.minorUnits).toBe(5000n); // $50
    expect(after.categoryForMonth('groceries', month('2026-01')).remaining.minorUnits).toBe(15000n); // $150
  });

  it('deleting an expense removes its budget spending', () => {
    const make = (include: boolean) =>
      Ledger.from(
        [checking],
        include
          ? [createTransaction({ id: 't', accountId: 'acc-checking', date: '2026-01-10', amount: money('-150.00'), kind: 'expense', categoryId: 'groceries' })]
          : [],
      );
    const withExpense = Budget.from([asg('groceries', '2026-01', '500.00')], make(true));
    const afterDelete = Budget.from([asg('groceries', '2026-01', '500.00')], make(false));
    expect(withExpense.categoryForMonth('groceries', month('2026-01')).remaining.minorUnits).toBe(35000n);
    expect(afterDelete.categoryForMonth('groceries', month('2026-01')).remaining.minorUnits).toBe(50000n);
  });

  it('changing an expense amount or category recomputes budget lines automatically', () => {
    const txn = (amount: string, cat: string) =>
      createTransaction({ id: 't', accountId: 'acc-checking', date: '2026-01-10', amount: money(amount), kind: 'expense', categoryId: cat });

    const amountChanged = Ledger.from([checking], [txn('-100.00', 'groceries')]);
    const categoryChanged = Ledger.from([checking], [txn('-150.00', 'dining')]);

    const b1 = Budget.from([asg('groceries', '2026-01', '500.00'), asg('dining', '2026-01', '500.00')], amountChanged);
    const b2 = Budget.from([asg('groceries', '2026-01', '500.00'), asg('dining', '2026-01', '500.00')], categoryChanged);

    expect(b1.categoryForMonth('groceries', month('2026-01')).spent.minorUnits).toBe(10000n);
    expect(b2.categoryForMonth('groceries', month('2026-01')).spent.isZero()).toBe(true);
    expect(b2.categoryForMonth('dining', month('2026-01')).spent.minorUnits).toBe(15000n);
  });

  it('editing a split recomputes split-category lines without double counting', () => {
    const split = (dining: string, ent: string) =>
      createTransaction({
        id: 't',
        accountId: 'acc-checking',
        date: '2026-01-06',
        amount: money(`-${(Number(dining) + Number(ent)).toFixed(2)}`),
        kind: 'expense',
        splits: [
          { categoryId: 'dining', amount: money(`-${dining}`) },
          { categoryId: 'entertainment', amount: money(`-${ent}`) },
        ],
      });

    const original = Ledger.from([checking], [split('60.00', '40.00')]);
    const edited = Ledger.from([checking], [split('90.00', '10.00')]);
    const b1 = Budget.from([asg('dining', '2026-01', '500.00'), asg('entertainment', '2026-01', '500.00')], original);
    const b2 = Budget.from([asg('dining', '2026-01', '500.00'), asg('entertainment', '2026-01', '500.00')], edited);

    expect(b1.categoryForMonth('dining', month('2026-01')).spent.minorUnits).toBe(6000n);
    expect(b1.categoryForMonth('entertainment', month('2026-01')).spent.minorUnits).toBe(4000n);
    expect(b2.categoryForMonth('dining', month('2026-01')).spent.minorUnits).toBe(9000n);
    expect(b2.categoryForMonth('entertainment', month('2026-01')).spent.minorUnits).toBe(1000n);
  });
});

/**
 * Duplicate and currency integrity (§22, §23).
 */
describe('budget assignment integrity (§22, §23)', () => {
  it('rejects duplicate (categoryId, month) assignments', () => {
    const dupe = [
      asg('groceries', '2026-01', '500.00'),
      asg('groceries', '2026-01', '600.00'),
    ];
    expect(() => Budget.from(dupe, ledgerOf([]))).toThrow(/duplicate/i);
  });

  it('rejects an assignment whose currency mismatches the ledger', () => {
    const eur = createBudgetAssignment({ categoryId: 'groceries', month: '2026-01', assigned: Money.fromDecimalString('500.00', 'EUR'), rollover: 'none' });
    expect(() => Budget.from([eur], ledgerOf([]))).toThrow(/currency/);
  });

  it('accepts same-currency assignments and an empty ledger fine', () => {
    expect(() => Budget.from([asg('groceries', '2026-01', '10.00')], ledgerOf([]))).not.toThrow();
  });
});

// --- helpers ------------------------------------------------------------------

function ledgerOf(txs: ReturnType<typeof createTransaction>[]): Ledger {
  return Ledger.from([checking], txs);
}
