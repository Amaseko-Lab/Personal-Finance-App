import { describe, it, expect } from 'vitest';
import { Ledger } from '../../../domain/ledger/ledger';
import { createAccount } from '../../../domain/ledger/account';
import { createTransaction } from '../../../domain/ledger/transaction';
import { Money } from '../../../domain/money/money';

const USD = 'USD';
const money = (s: string) => Money.fromDecimalString(s, USD);

/**
 * The Stage 0.5 / FINANCIAL_ENGINE.md acceptance scenario, as one end-to-end
 * financial-engine test. Start checking $0.
 *
 *   Salary     +$5,000 checking (income)
 *   Groceries  −$150   checking (expense)
 *   Transfer   −$1,000 checking / +$1,000 savings
 *   Split      −$100   checking → $60 dining / $40 entertainment
 *
 * Expected: Checking $3,750 · Savings $1,000 · Net worth $4,750 ·
 * Categories Groceries $150 / Dining $60 / Entertainment $40 ·
 * Ordinary income $5,000 · Ordinary spending $250.
 * The $1,000 transfer must create no income, no spending, and no net-worth
 * change; the split must reconcile exactly to the parent.
 */
describe('engine acceptance scenario (Stage 0.5)', () => {
  it('produces the exact expected balances, net worth, income, spending and categories', () => {
    const checking = createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' });
    const savings = createAccount({ id: 'acc-savings', name: 'Savings', type: 'savings' });

    const txs = [
      createTransaction({
        id: 't-salary',
        accountId: 'acc-checking',
        date: '2026-08-01',
        amount: money('5000.00'),
        kind: 'income',
        categoryId: 'cat-salary',
      }),
      createTransaction({
        id: 't-groceries',
        accountId: 'acc-checking',
        date: '2026-08-02',
        amount: money('-150.00'),
        kind: 'expense',
        categoryId: 'cat-groceries',
      }),
      // Transfer: two linked legs on different accounts, net zero.
      createTransaction({
        id: 't-transfer-out',
        accountId: 'acc-checking',
        date: '2026-08-03',
        amount: money('-1000.00'),
        kind: 'transfer',
        transferId: 'tr-1',
      }),
      createTransaction({
        id: 't-transfer-in',
        accountId: 'acc-savings',
        date: '2026-08-03',
        amount: money('1000.00'),
        kind: 'transfer',
        transferId: 'tr-1',
      }),
      // Split: parent −$100, children $60 / $40, all on checking.
      createTransaction({
        id: 't-split',
        accountId: 'acc-checking',
        date: '2026-08-04',
        amount: money('-100.00'),
        kind: 'expense',
        splits: [
          { categoryId: 'cat-dining', amount: money('-60.00') },
          { categoryId: 'cat-entertainment', amount: money('-40.00') },
        ],
      }),
    ];

    const ledger = Ledger.from([checking, savings], txs);

    // Account balances.
    expect(ledger.accountBalance('acc-checking').minorUnits).toBe(375000n); // $3,750
    expect(ledger.accountBalance('acc-savings').minorUnits).toBe(100000n); // $1,000

    // Net worth.
    expect(ledger.netWorth().minorUnits).toBe(475000n); // $4,750

    // Category spending from splits and un-split transactions.
    expect(ledger.categorySpending('cat-groceries').minorUnits).toBe(15000n); // $150
    expect(ledger.categorySpending('cat-dining').minorUnits).toBe(6000n); // $60
    expect(ledger.categorySpending('cat-entertainment').minorUnits).toBe(4000n); // $40

    // Ordinary income / spending — the transfer contributes $0 to each.
    expect(ledger.ordinaryIncome().minorUnits).toBe(500000n); // $5,000 (NOT $6,000)
    expect(ledger.ordinarySpending().minorUnits).toBe(25000n); // $250 (150 + 100 split, NOT $350)

    // Transfer net-worth neutrality — an internal transfer changes nothing.
    // Remove the transfer legs and net worth is identical to with them.
    const withoutTransfer = Ledger.from(
      [checking, savings],
      txs.filter((t) => t.transferId !== 'tr-1'),
    );
    expect(withoutTransfer.netWorth().minorUnits).toBe(ledger.netWorth().minorUnits);

    // Splits reconcile exactly to the parent.
    const split = txs.find((t) => t.id === 't-split')!;
    const splitSum = split.splits.reduce((sum, s) => sum.plus(s.amount), Money.zero(USD));
    expect(splitSum.equals(split.amount)).toBe(true);
  });
});