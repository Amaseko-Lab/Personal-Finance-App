import { describe, it, expect } from 'vitest';
import { Ledger } from '../../../domain/ledger/ledger';
import { createAccount } from '../../../domain/ledger/account';
import { createTransaction } from '../../../domain/ledger/transaction';
import {
  DuplicateAccountIdError,
  DuplicateTransactionIdError,
  IncompatibleCurrencyError,
  UnknownAccountError,
} from '../../../domain/ledger/errors';
import { Money } from '../../../domain/money/money';

const USD = 'USD';
const money = (s: string) => Money.fromDecimalString(s, USD);

const checking = createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' });
const savings = createAccount({ id: 'acc-savings', name: 'Savings', type: 'savings' });

describe('Ledger.from — identity & integrity', () => {
  it('produces a valid empty ledger (no accounts, no transactions)', () => {
    const ledger = Ledger.from([], []);
    expect(ledger.netWorth().minorUnits).toBe(0n);
    expect(ledger.ordinaryIncome().minorUnits).toBe(0n);
    expect(ledger.ordinarySpending().minorUnits).toBe(0n);
  });

  it('rejects duplicate account ids', () => {
    expect(() =>
      Ledger.from([checking, { ...checking, name: 'Duplicate' }], []),
    ).toThrow(DuplicateAccountIdError);
  });

  it('rejects duplicate transaction ids within a ledger', () => {
    const tx = createTransaction({
      id: 'txn-1',
      accountId: 'acc-checking',
      date: '2026-08-01',
      amount: money('10.00'),
      kind: 'income',
    });
    expect(() => Ledger.from([checking], [tx, tx])).toThrow(DuplicateTransactionIdError);
  });

  it('rejects a transaction referencing an unknown account', () => {
    const tx = createTransaction({
      id: 'txn-1',
      accountId: 'acc-nope',
      date: '2026-08-01',
      amount: money('10.00'),
      kind: 'income',
    });
    expect(() => Ledger.from([checking], [tx])).toThrow(UnknownAccountError);
  });

  it('rejects a transaction whose currency mismatches its account', () => {
    const tx = createTransaction({
      id: 'txn-1',
      accountId: 'acc-checking',
      date: '2026-08-01',
      amount: Money.fromDecimalString('10.00', 'EUR'),
      kind: 'income',
    });
    expect(() => Ledger.from([checking], [tx])).toThrow(IncompatibleCurrencyError);
  });

  it('rejects a ledger that aggregates accounts in different currencies (MVP single-currency)', () => {
    const eurAccount = createAccount({ id: 'acc-eur', name: 'EUR', type: 'savings', currency: 'EUR' });
    expect(() => Ledger.from([checking, eurAccount], [])).toThrow(IncompatibleCurrencyError);
  });

  it('throws UnknownAccountError from balance queries for a missing account', () => {
    const ledger = Ledger.from([checking], []);
    expect(() => ledger.accountBalance('acc-nope')).toThrow(UnknownAccountError);
    expect(() => ledger.clearedBalance('acc-nope')).toThrow(UnknownAccountError);
  });
});

describe('Ledger — explicit financial meaning, not amount sign', () => {
  it('distinguishes income from a positive transfer received', () => {
    // A positive checking transaction is income here; a positive savings leg is a
    // transfer received. Both are positive amounts yet classified differently.
    const income = createTransaction({
      id: 't-income',
      accountId: 'acc-checking',
      date: '2026-08-01',
      amount: money('1000.00'),
      kind: 'income',
      categoryId: 'cat-salary',
    });
    const transferInto = createTransaction({
      id: 't-in',
      accountId: 'acc-savings',
      date: '2026-08-02',
      amount: money('500.00'),
      kind: 'transfer',
      transferId: 'tr-1',
    });
    const transferOut = createTransaction({
      id: 't-out',
      accountId: 'acc-checking',
      date: '2026-08-02',
      amount: money('-500.00'),
      kind: 'transfer',
      transferId: 'tr-1',
    });
    const ledger = Ledger.from([checking, savings], [income, transferInto, transferOut]);
    // Same positive sign, different meaning: income counted, transfer not.
    expect(ledger.ordinaryIncome().minorUnits).toBe(100000n);
    expect(ledger.categorySpending('cat-salary').minorUnits).toBe(0n);
  });

  it('never classifies a transfer leg as income or spending regardless of sign', () => {
    const out = createTransaction({
      id: 't-out',
      accountId: 'acc-checking',
      date: '2026-08-02',
      amount: money('-300.00'),
      kind: 'transfer',
      transferId: 'tr-1',
    });
    const into = createTransaction({
      id: 't-into',
      accountId: 'acc-savings',
      date: '2026-08-02',
      amount: money('300.00'),
      kind: 'transfer',
      transferId: 'tr-1',
    });
    const ledger = Ledger.from([checking, savings], [out, into]);
    expect(ledger.ordinaryIncome().minorUnits).toBe(0n);
    expect(ledger.ordinarySpending().minorUnits).toBe(0n);
  });
});