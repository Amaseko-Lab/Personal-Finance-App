import { describe, it, expect } from 'vitest';
import { Ledger } from '../../../domain/ledger/ledger';
import { createAccount } from '../../../domain/ledger/account';
import { createTransaction } from '../../../domain/ledger/transaction';
import { InvalidTransferError, InvalidSplitError } from '../../../domain/ledger/errors';
import { Money } from '../../../domain/money/money';

const USD = 'USD';
const money = (s: string) => Money.fromDecimalString(s, USD);

const checking = createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' });
const savings = createAccount({ id: 'acc-savings', name: 'Savings', type: 'savings' });

/**
 * Because there is no persistence layer yet, edits/deletes are expressed as
 * construction over a **modified immutable input set**; the derived values must
 * match recomputation from the remaining authoritative records. This is exactly
 * the derivation-based property the brief demands (§15, §18, §19).
 */
describe('Ledger — editing & deletion is deterministic', () => {
  it('editing an amount updates the account balance', () => {
    const original = createTransaction({ id: 't', accountId: 'acc-checking', date: '2026-08-01', amount: money('-100.00'), kind: 'expense', categoryId: 'groceries' });
    const edited = createTransaction({ id: 't', accountId: 'acc-checking', date: '2026-08-01', amount: money('-250.00'), kind: 'expense', categoryId: 'groceries' });

    const before = Ledger.from([checking], [original]);
    const after = Ledger.from([checking], [edited]);
    expect(before.accountBalance('acc-checking').minorUnits).toBe(-10000n);
    expect(after.accountBalance('acc-checking').minorUnits).toBe(-25000n);
  });

  it('editing a category updates category totals', () => {
    const original = createTransaction({ id: 't', accountId: 'acc-checking', date: '2026-08-01', amount: money('-50.00'), kind: 'expense', categoryId: 'groceries' });
    const edited = createTransaction({ id: 't', accountId: 'acc-checking', date: '2026-08-01', amount: money('-50.00'), kind: 'expense', categoryId: 'dining' });

    const before = Ledger.from([checking], [original]);
    const after = Ledger.from([checking], [edited]);
    expect(before.categorySpending('groceries').minorUnits).toBe(5000n);
    expect(after.categorySpending('groceries').minorUnits).toBe(0n);
    expect(after.categorySpending('dining').minorUnits).toBe(5000n);
  });

  it('deleting an expense restores the account balance and spending total', () => {
    const income = createTransaction({ id: 'i', accountId: 'acc-checking', date: '2026-08-01', amount: money('500.00'), kind: 'income', categoryId: 'x' });
    const expense = createTransaction({ id: 'e', accountId: 'acc-checking', date: '2026-08-02', amount: money('-150.00'), kind: 'expense', categoryId: 'groceries' });

    const withExpense = Ledger.from([checking], [income, expense]);
    const afterDelete = Ledger.from([checking], [income]);
    expect(withExpense.accountBalance('acc-checking').minorUnits).toBe(35000n);
    expect(withExpense.ordinarySpending().minorUnits).toBe(15000n);
    expect(afterDelete.accountBalance('acc-checking').minorUnits).toBe(50000n);
    expect(afterDelete.ordinarySpending().minorUnits).toBe(0n);
  });

  it('deleting income removes it from the ledger', () => {
    const income = createTransaction({ id: 'i', accountId: 'acc-checking', date: '2026-08-01', amount: money('3000.00'), kind: 'income', categoryId: 'x' });
    const withIncome = Ledger.from([checking], [income]);
    const afterDelete = Ledger.from([checking], []);
    expect(withIncome.ordinaryIncome().minorUnits).toBe(300000n);
    expect(afterDelete.ordinaryIncome().minorUnits).toBe(0n);
  });

  it('modifying a transfer does not create false income/spending', () => {
    const salary = createTransaction({ id: 's', accountId: 'acc-checking', date: '2026-08-01', amount: money('2000.00'), kind: 'income', categoryId: 'x' });

    const legs = (amount: string): ReturnType<typeof createTransaction>[] => [
      createTransaction({ id: 'a', accountId: 'acc-checking', date: '2026-08-02', amount: money(`-${amount}`), kind: 'transfer', transferId: 'tr-1' }),
      createTransaction({ id: 'b', accountId: 'acc-savings', date: '2026-08-02', amount: money(amount), kind: 'transfer', transferId: 'tr-1' }),
    ];

    const small = Ledger.from([checking, savings], [salary, ...legs('500.00')]);
    const large = Ledger.from([checking, savings], [salary, ...legs('1500.00')]);

    // The transfer size changes balances and net worth-neutral flows, but never
    // leaks into income or spending.
    expect(small.ordinaryIncome().minorUnits).toBe(200000n);
    expect(large.ordinaryIncome().minorUnits).toBe(200000n);
    expect(small.ordinarySpending().minorUnits).toBe(0n);
    expect(large.ordinarySpending().minorUnits).toBe(0n);
    expect(small.transferOutflow().minorUnits).toBe(50000n);
    expect(large.transferOutflow().minorUnits).toBe(150000n);
    expect(small.netWorth().minorUnits).toBe(200000n);
    expect(large.netWorth().minorUnits).toBe(200000n);
  });

  it('editing a transfer into a malformed pair is rejected, not silently reported', () => {
    // Editing one leg's amount so the pair no longer reconciles → invalid.
    const goodOut = createTransaction({ id: 'a', accountId: 'acc-checking', date: '2026-08-02', amount: money('-1000.00'), kind: 'transfer', transferId: 'tr-1' });
    const goodIn = createTransaction({ id: 'b', accountId: 'acc-savings', date: '2026-08-02', amount: money('1000.00'), kind: 'transfer', transferId: 'tr-1' });
    expect(() => Ledger.from([checking, savings], [goodOut, goodIn])).not.toThrow();

    const badIn = createTransaction({ id: 'b', accountId: 'acc-savings', date: '2026-08-02', amount: money('999.00'), kind: 'transfer', transferId: 'tr-1' });
    expect(() => Ledger.from([checking, savings], [goodOut, badIn])).toThrow(InvalidTransferError);

    // Deleting one leg entirely (incomplete transfer) is also rejected.
    expect(() => Ledger.from([checking, savings], [goodOut])).toThrow(InvalidTransferError);
  });

  it('deleting a split parent removes its children from reporting', () => {
    const split = createTransaction({
      id: 't',
      accountId: 'acc-checking',
      date: '2026-08-01',
      amount: money('-100.00'),
      kind: 'expense',
      splits: [
        { categoryId: 'dining', amount: money('-60.00') },
        { categoryId: 'entertainment', amount: money('-40.00') },
      ],
    });
    const withSplit = Ledger.from([checking], [split]);
    const afterDelete = Ledger.from([checking], []);
    expect(withSplit.ordinarySpending().minorUnits).toBe(10000n);
    expect(afterDelete.ordinarySpending().minorUnits).toBe(0n);
    expect(afterDelete.categorySpending('dining').minorUnits).toBe(0n);
  });

  it('removing a split cannot leave a partial invalid state that reports', () => {
    // A split edited so its children no longer reconcile → the transaction
    // factory itself rejects it (InvalidSplitError), so no ledger is built.
    expect(() =>
      createTransaction({
        id: 't',
        accountId: 'acc-checking',
        date: '2026-08-01',
        amount: money('-100.00'),
        kind: 'expense',
        splits: [{ categoryId: 'dining', amount: money('-60.00') }],
      }),
    ).toThrow(InvalidSplitError);
  });

  it('removing a transaction equals recomputation from the remaining authoritative set', () => {
    const txs = [
      createTransaction({ id: 'a', accountId: 'acc-checking', date: '2026-08-01', amount: money('100.00'), kind: 'income', categoryId: 'c' }),
      createTransaction({ id: 'b', accountId: 'acc-checking', date: '2026-08-02', amount: money('-40.00'), kind: 'expense', categoryId: 'c' }),
      createTransaction({ id: 'c', accountId: 'acc-checking', date: '2026-08-03', amount: money('-10.00'), kind: 'expense', categoryId: 'c' }),
    ];
    const full = Ledger.from([checking], txs);
    const removed = Ledger.from([checking], txs.filter((t) => t.id !== 'b'));

    // Removing 'b' (which contributed -40.00) must reverse exactly that:
    // full = 100 - 40 - 10 = 50.00; removed = 100 - 10 = 90.00.
    expect(full.accountBalance('acc-checking').minorUnits).toBe(5000n);
    expect(removed.accountBalance('acc-checking').minorUnits).toBe(9000n);
    expect(removed.accountBalance('acc-checking').minorUnits).toBe(10000n + -1000n);
    // And the fold agrees with a direct sum of the remaining amounts.
    const direct = txs
      .filter((t) => t.id !== 'b')
      .reduce((acc, t) => acc.plus(t.amount), Money.zero(USD));
    expect(removed.accountBalance('acc-checking').equals(direct)).toBe(true);
  });
});