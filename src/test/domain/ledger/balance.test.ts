import { describe, it, expect } from 'vitest';
import { Ledger } from '../../../domain/ledger/ledger';
import { createAccount } from '../../../domain/ledger/account';
import { createTransaction } from '../../../domain/ledger/transaction';
import { Money } from '../../../domain/money/money';

const USD = 'USD';
const money = (s: string) => Money.fromDecimalString(s, USD);

const checking = createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' });

describe('Ledger — account balances', () => {
  it('is zero with no transactions', () => {
    const ledger = Ledger.from([checking], []);
    expect(ledger.accountBalance('acc-checking').minorUnits).toBe(0n);
    expect(ledger.clearedBalance('acc-checking').minorUnits).toBe(0n);
  });

  it('reflects an opening balance', () => {
    const opening = createTransaction({
      id: 't-open',
      accountId: 'acc-checking',
      date: '2026-08-01',
      amount: money('500.00'),
      kind: 'openingBalance',
    });
    const ledger = Ledger.from([checking], [opening]);
    expect(ledger.accountBalance('acc-checking').minorUnits).toBe(50000n);
    // An opening balance is NOT income.
    expect(ledger.ordinaryIncome().minorUnits).toBe(0n);
  });

  it('adds income, subtracts expense', () => {
    const income = createTransaction({ id: 't1', accountId: 'acc-checking', date: '2026-08-01', amount: money('5000.00'), kind: 'income', categoryId: 'cat' });
    const expense = createTransaction({ id: 't2', accountId: 'acc-checking', date: '2026-08-02', amount: money('-150.00'), kind: 'expense', categoryId: 'cat' });
    const ledger = Ledger.from([checking], [income, expense]);
    expect(ledger.accountBalance('acc-checking').minorUnits).toBe(485000n);
  });

  it('handles a combination of positive and negative transactions', () => {
    const txs = [
      createTransaction({ id: 't1', accountId: 'acc-checking', date: '2026-08-01', amount: money('100.00'), kind: 'income', categoryId: 'c' }),
      createTransaction({ id: 't2', accountId: 'acc-checking', date: '2026-08-02', amount: money('-40.00'), kind: 'expense', categoryId: 'c' }),
      createTransaction({ id: 't3', accountId: 'acc-checking', date: '2026-08-03', amount: money('-10.00'), kind: 'expense', categoryId: 'c' }),
      createTransaction({ id: 't4', accountId: 'acc-checking', date: '2026-08-04', amount: money('-100.00'), kind: 'expense', categoryId: 'c' }),
    ];
    const ledger = Ledger.from([checking], txs);
    // 100 - 40 - 10 - 100 = -50
    expect(ledger.accountBalance('acc-checking').minorUnits).toBe(-5000n);
  });

  it('can go negative (overdraft) and reports a signed balance', () => {
    const out = createTransaction({ id: 't1', accountId: 'acc-checking', date: '2026-08-01', amount: money('-25.00'), kind: 'expense', categoryId: 'c' });
    const ledger = Ledger.from([checking], [out]);
    expect(ledger.accountBalance('acc-checking').isNegative()).toBe(true);
    expect(ledger.accountBalance('acc-checking').minorUnits).toBe(-2500n);
  });
});

describe('Ledger — pending vs cleared semantics', () => {
  it('current balance includes pending; cleared balance excludes it', () => {
    const cleared = createTransaction({ id: 't-c', accountId: 'acc-checking', date: '2026-08-01', amount: money('100.00'), kind: 'income', categoryId: 'c' });
    const pending = createTransaction({ id: 't-p', accountId: 'acc-checking', date: '2026-08-02', amount: money('-50.00'), kind: 'expense', status: 'pending', categoryId: 'c' });
    const ledger = Ledger.from([checking], [cleared, pending]);
    expect(ledger.accountBalance('acc-checking').minorUnits).toBe(5000n);
    expect(ledger.clearedBalance('acc-checking').minorUnits).toBe(10000n);
  });

  it('pending is excluded from reporting (income/spending/net worth)', () => {
    const clearedIncome = createTransaction({ id: 't-1', accountId: 'acc-checking', date: '2026-08-01', amount: money('5000.00'), kind: 'income', categoryId: 'c' });
    const pendingExpense = createTransaction({ id: 't-2', accountId: 'acc-checking', date: '2026-08-02', amount: money('-150.00'), kind: 'expense', status: 'pending', categoryId: 'groceries' });
    const ledger = Ledger.from([checking], [clearedIncome, pendingExpense]);
    // Spending: the pending grocery expense does not count.
    expect(ledger.ordinaryIncome().minorUnits).toBe(500000n);
    expect(ledger.ordinarySpending().minorUnits).toBe(0n);
    expect(ledger.categorySpending('groceries').minorUnits).toBe(0n);
    // Net worth uses cleared balances only.
    expect(ledger.netWorth().minorUnits).toBe(500000n);
  });

  it('pending income is not counted until it clears', () => {
    const pendingIncome = createTransaction({ id: 't', accountId: 'acc-checking', date: '2026-08-01', amount: money('9000.00'), kind: 'income', status: 'pending', categoryId: 'c' });
    const ledger = Ledger.from([checking], [pendingIncome]);
    expect(ledger.ordinaryIncome().minorUnits).toBe(0n);
    expect(ledger.accountBalance('acc-checking').minorUnits).toBe(900000n);
  });

  it('cleared-only ledger has identical current and cleared balances', () => {
    const a = createTransaction({ id: 'a', accountId: 'acc-checking', date: '2026-08-01', amount: money('10.00'), kind: 'income', categoryId: 'c' });
    const b = createTransaction({ id: 'b', accountId: 'acc-checking', date: '2026-08-02', amount: money('-4.00'), kind: 'expense', categoryId: 'c' });
    const ledger = Ledger.from([checking], [a, b]);
    expect(ledger.accountBalance('acc-checking').equals(ledger.clearedBalance('acc-checking'))).toBe(true);
  });
});