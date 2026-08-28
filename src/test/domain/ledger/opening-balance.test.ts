import { describe, it, expect } from 'vitest';
import { Ledger } from '../../../domain/ledger/ledger';
import { createAccount } from '../../../domain/ledger/account';
import { createTransaction } from '../../../domain/ledger/transaction';
import { Money } from '../../../domain/money/money';

const USD = 'USD';
const money = (s: string) => Money.fromDecimalString(s, USD);

const checking = createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' });
const savings = createAccount({ id: 'acc-savings', name: 'Savings', type: 'savings' });

/**
 * Opening-balance semantics: the starting balance enters the ledger as an
 * explicit `openingBalance` **transaction** (not hidden account metadata). This
 * keeps every cent auditable — the opening sum is a first-class record in the
 * transaction set, works identically with imported ledgers, and remains fully
 * deterministic. It counts toward account balance and net worth but is never
 * reported as ordinary income.
 */
describe('Ledger — opening-balance semantics', () => {
  it('opening balance contributes to account balance but not income', () => {
    const opening = createTransaction({ id: 'o', accountId: 'acc-checking', date: '2026-01-01', amount: money('1200.00'), kind: 'openingBalance' });
    const ledger = Ledger.from([checking], [opening]);
    expect(ledger.accountBalance('acc-checking').minorUnits).toBe(120000n);
    expect(ledger.ordinaryIncome().minorUnits).toBe(0n);
    expect(ledger.ordinarySpending().minorUnits).toBe(0n);
  });

  it('opening balances are included in net worth across accounts', () => {
    const cOpen = createTransaction({ id: 'o1', accountId: 'acc-checking', date: '2026-01-01', amount: money('800.00'), kind: 'openingBalance' });
    const sOpen = createTransaction({ id: 'o2', accountId: 'acc-savings', date: '2026-01-01', amount: money('200.00'), kind: 'openingBalance' });
    const ledger = Ledger.from([checking, savings], [cOpen, sOpen]);
    expect(ledger.netWorth().minorUnits).toBe(100000n);
  });

  it('opening balance composes with later income and expenses', () => {
    const opening = createTransaction({ id: 'o', accountId: 'acc-checking', date: '2026-01-01', amount: money('500.00'), kind: 'openingBalance' });
    const income = createTransaction({ id: 'i', accountId: 'acc-checking', date: '2026-01-10', amount: money('2000.00'), kind: 'income', categoryId: 'x' });
    const expense = createTransaction({ id: 'e', accountId: 'acc-checking', date: '2026-01-20', amount: money('-300.00'), kind: 'expense', categoryId: 'x' });
    const ledger = Ledger.from([checking], [opening, income, expense]);
    expect(ledger.accountBalance('acc-checking').minorUnits).toBe(220000n); // 500+2000-300
    expect(ledger.ordinaryIncome().minorUnits).toBe(200000n);
    expect(ledger.ordinarySpending().minorUnits).toBe(30000n);
  });

  it('works as an imported-style record (deterministic, no stored balance)', () => {
    // Opening balance is just another transaction in the set — it survives any
    // import that materializes transactions, and nothing about it is hidden.
    const opening = createTransaction({ id: 'o', accountId: 'acc-checking', date: '2026-01-01', amount: money('42.01'), kind: 'openingBalance' });
    const ledger = Ledger.from([checking], [opening]);
    expect(ledger.clearedBalance('acc-checking').minorUnits).toBe(4201n);
  });
});