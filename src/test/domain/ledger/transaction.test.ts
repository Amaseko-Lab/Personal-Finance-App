import { describe, it, expect } from 'vitest';
import { createTransaction } from '../../../domain/ledger/transaction';
import { InvalidSplitError, InvalidTransactionError } from '../../../domain/ledger/errors';
import { InvalidDateError } from '../../../domain/ledger/errors';
import { Money } from '../../../domain/money/money';

const USD = 'USD';
const money = (s: string) => Money.fromDecimalString(s, USD);

describe('createTransaction — basic shape', () => {
  it('builds a cleared income transaction by default', () => {
    const tx = createTransaction({
      id: 'txn-1',
      accountId: 'acc-checking',
      date: '2026-08-01',
      amount: money('5000.00'),
      kind: 'income',
      categoryId: 'cat-income',
    });
    expect(tx.status).toBe('cleared');
    expect(tx.kind).toBe('income');
    expect(tx.splits).toEqual([]);
    expect(tx.categoryId).toBe('cat-income');
    expect(tx.transferId).toBeUndefined();
    expect(tx.date).toBe('2026-08-01');
  });

  it('builds a pending expense with a memo', () => {
    const tx = createTransaction({
      id: 'txn-2',
      accountId: 'acc-checking',
      date: '2026-08-02',
      amount: money('-12.34'),
      kind: 'expense',
      status: 'pending',
      categoryId: 'cat-dining',
      memo: 'Lunch',
    });
    expect(tx.status).toBe('pending');
    expect(tx.memo).toBe('Lunch');
  });

  it('rejects an invalid status and invalid kind', () => {
    // @ts-expect-error 'settled' is not a valid TransactionStatus
    expect(() => createTransaction({ id: 'a', accountId: 'acc', date: '2026-01-01', amount: money('-1.00'), kind: 'expense', status: 'settled' })).toThrow(InvalidTransactionError);
    // @ts-expect-error 'salary' is not a valid TransactionKind
    expect(() => createTransaction({ id: 'a', accountId: 'acc', date: '2026-01-01', amount: money('-1.00'), kind: 'salary' })).toThrow(InvalidTransactionError);
  });

  it('rejects empty id / accountId', () => {
    expect(() =>
      createTransaction({ id: '', accountId: 'acc', date: '2026-01-01', amount: money('-1.00'), kind: 'expense' }),
    ).toThrow(InvalidTransactionError);
    expect(() =>
      createTransaction({ id: 'a', accountId: '', date: '2026-01-01', amount: money('-1.00'), kind: 'expense' }),
    ).toThrow(InvalidTransactionError);
  });

  it('rejects an invalid date', () => {
    expect(() =>
      createTransaction({ id: 'a', accountId: 'acc', date: '2026-02-30', amount: money('-1.00'), kind: 'expense' }),
    ).toThrow(InvalidDateError);
  });
});

describe('createTransaction — split invariants', () => {
  it('accepts a split that reconciles exactly to the parent', () => {
    const tx = createTransaction({
      id: 'txn-split',
      accountId: 'acc-checking',
      date: '2026-08-03',
      amount: money('-100.00'),
      kind: 'expense',
      splits: [
        { categoryId: 'cat-dining', amount: money('-60.00') },
        { categoryId: 'cat-ent', amount: money('-40.00') },
      ],
    });
    expect(tx.splits).toHaveLength(2);
    expect(tx.categoryId).toBeUndefined();
  });

  it('rejects a split whose total does not equal the parent', () => {
    expect(() =>
      createTransaction({
        id: 'txn-bad',
        accountId: 'acc-checking',
        date: '2026-08-03',
        amount: money('-100.00'),
        kind: 'expense',
        splits: [
          { categoryId: 'cat-dining', amount: money('-60.00') },
          { categoryId: 'cat-ent', amount: money('-30.00') },
        ],
      }),
    ).toThrow(InvalidSplitError);
  });

  it('rejects a split with no children (empty splits not counted as splits)', () => {
    // Empty splits array is a normal un-split transaction path.
    const tx = createTransaction({
      id: 'txn',
      accountId: 'acc',
      date: '2026-01-01',
      amount: money('-5.00'),
      kind: 'expense',
      categoryId: 'cat-x',
      splits: [],
    });
    expect(tx.splits).toHaveLength(0);
    expect(tx.categoryId).toBe('cat-x');
  });

  it('rejects a split transaction that carries its own categoryId', () => {
    expect(() =>
      createTransaction({
        id: 't',
        accountId: 'acc',
        date: '2026-01-01',
        amount: money('-10.00'),
        kind: 'expense',
        categoryId: 'cat-x',
        splits: [{ categoryId: 'cat-y', amount: money('-10.00') }],
      }),
    ).toThrow(InvalidSplitError);
  });

  it('rejects a split child in a different currency than the parent', () => {
    expect(() =>
      createTransaction({
        id: 't',
        accountId: 'acc',
        date: '2026-01-01',
        amount: money('-10.00'),
        kind: 'expense',
        splits: [{ categoryId: 'cat', amount: Money.fromMinorUnits(-1000n, 'EUR') }],
      }),
    ).toThrow(InvalidSplitError);
  });

  it('rejects a split child with an empty categoryId', () => {
    expect(() =>
      createTransaction({
        id: 't',
        accountId: 'acc',
        date: '2026-01-01',
        amount: money('-10.00'),
        kind: 'expense',
        splits: [{ categoryId: '', amount: money('-10.00') }],
      }),
    ).toThrow(InvalidSplitError);
  });

  it('rejects a transfer transaction being split', () => {
    expect(() =>
      createTransaction({
        id: 't',
        accountId: 'acc',
        date: '2026-01-01',
        amount: money('-100.00'),
        kind: 'transfer',
        transferId: 'tr-1',
        splits: [{ categoryId: 'cat', amount: money('-100.00') }],
      }),
    ).toThrow(InvalidSplitError);
  });

  it('rejects a split that is also a transfer leg', () => {
    expect(() =>
      createTransaction({
        id: 't',
        accountId: 'acc',
        date: '2026-01-01',
        amount: money('-100.00'),
        kind: 'expense',
        transferId: 'tr-1',
        splits: [{ categoryId: 'cat', amount: money('-100.00') }],
      }),
    ).toThrow(InvalidSplitError);
  });
});

describe('createTransaction — transfer & opening-balance restrictions', () => {
  it('allows a transfer leg without a category', () => {
    const tx = createTransaction({
      id: 'leg-a',
      accountId: 'acc-checking',
      date: '2026-08-04',
      amount: money('-1000.00'),
      kind: 'transfer',
      transferId: 'tr-1',
    });
    expect(tx.kind).toBe('transfer');
    expect(tx.transferId).toBe('tr-1');
    expect(tx.categoryId).toBeUndefined();
  });

  it('rejects a transfer leg that carries a category', () => {
    expect(() =>
      createTransaction({
        id: 't',
        accountId: 'acc',
        date: '2026-01-01',
        amount: money('-10.00'),
        kind: 'transfer',
        transferId: 'tr-1',
        categoryId: 'cat-x',
      }),
    ).toThrow(InvalidTransactionError);
  });

  it('rejects an opening-balance transaction that carries a category', () => {
    expect(() =>
      createTransaction({
        id: 't',
        accountId: 'acc',
        date: '2026-01-01',
        amount: money('500.00'),
        kind: 'openingBalance',
        categoryId: 'cat-x',
      }),
    ).toThrow(InvalidTransactionError);
  });

  it('allows a plain opening-balance transaction', () => {
    const tx = createTransaction({
      id: 't',
      accountId: 'acc',
      date: '2026-01-01',
      amount: money('500.00'),
      kind: 'openingBalance',
    });
    expect(tx.kind).toBe('openingBalance');
  });
});