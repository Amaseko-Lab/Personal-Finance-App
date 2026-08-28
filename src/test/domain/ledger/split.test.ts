import { describe, it, expect } from 'vitest';
import { Ledger } from '../../../domain/ledger/ledger';
import { createAccount } from '../../../domain/ledger/account';
import { createTransaction } from '../../../domain/ledger/transaction';
import { InvalidSplitError } from '../../../domain/ledger/errors';
import { Money } from '../../../domain/money/money';

const USD = 'USD';
const money = (s: string) => Money.fromDecimalString(s, USD);

const checking = createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' });

describe('Ledger — split transactions', () => {
  function splitTx(opts: { amount: string; splits: Array<{ categoryId: string; amount: string }>; id?: string }) {
    return createTransaction({
      id: opts.id ?? 't-split',
      accountId: 'acc-checking',
      date: '2026-08-01',
      amount: money(opts.amount),
      kind: 'expense',
      splits: opts.splits.map((s) => ({ categoryId: s.categoryId, amount: money(s.amount) })),
    });
  }

  it('valid exact split affects the account balance once', () => {
    const tx = splitTx({ amount: '-100.00', splits: [
      { categoryId: 'dining', amount: '-60.00' },
      { categoryId: 'entertainment', amount: '-40.00' },
    ] });
    const ledger = Ledger.from([checking], [tx]);
    // Balance moves by the parent once: -100 (NOT -100 + -60 + -40).
    expect(ledger.accountBalance('acc-checking').minorUnits).toBe(-10000n);
    // Ordinary spending also counts the parent once.
    expect(ledger.ordinarySpending().minorUnits).toBe(10000n);
    // Category spending from children.
    expect(ledger.categorySpending('dining').minorUnits).toBe(6000n);
    expect(ledger.categorySpending('entertainment').minorUnits).toBe(4000n);
  });

  it('a one-split transaction still reconciles and balances once', () => {
    const tx = splitTx({ amount: '-100.00', splits: [{ categoryId: 'dining', amount: '-100.00' }] });
    const ledger = Ledger.from([checking], [tx]);
    expect(ledger.accountBalance('acc-checking').minorUnits).toBe(-10000n);
    expect(ledger.categorySpending('dining').minorUnits).toBe(10000n);
  });

  it('a multiple-split transaction distributes among all categories', () => {
    const tx = splitTx({ amount: '-200.00', splits: [
      { categoryId: 'a', amount: '-80.00' },
      { categoryId: 'b', amount: '-70.00' },
      { categoryId: 'c', amount: '-50.00' },
    ] });
    const ledger = Ledger.from([checking], [tx]);
    expect(ledger.categorySpending('a').minorUnits).toBe(8000n);
    expect(ledger.categorySpending('b').minorUnits).toBe(7000n);
    expect(ledger.categorySpending('c').minorUnits).toBe(5000n);
    expect(ledger.ordinarySpending().minorUnits).toBe(20000n);
  });

  it('handles negative expense split semantics (all children negative)', () => {
    // Parent negative; children also negative; magnitude is reported positive.
    const tx = createTransaction({
      id: 't',
      accountId: 'acc-checking',
      date: '2026-08-01',
      amount: money('-123.45'),
      kind: 'expense',
      splits: [
        { categoryId: 'dining', amount: money('-100.00') },
        { categoryId: 'dining', amount: money('-23.45') },
      ],
    });
    const ledger = Ledger.from([checking], [tx]);
    expect(ledger.accountBalance('acc-checking').minorUnits).toBe(-12345n);
    expect(ledger.categorySpending('dining').minorUnits).toBe(12345n);
    expect(ledger.ordinarySpending().minorUnits).toBe(12345n);
  });

  it('preserves exact minor-unit values (no cents lost)', () => {
    // 100.00 split three ways using deterministic allocation.
    const cents = Money.fromMinorUnits(10000n, USD);
    const parts = cents.allocateEqually(3); // 3334, 3333, 3333
    const tx = createTransaction({
      id: 't',
      accountId: 'acc-checking',
      date: '2026-08-01',
      amount: cents.negated(),
      kind: 'expense',
      splits: parts.map((p, i) => ({ categoryId: `cat-${i}`, amount: p.negated() })),
    });
    const sum = tx.splits.reduce((acc, s) => acc.plus(s.amount), Money.zero(USD));
    expect(sum.minorUnits).toBe(-10000n); // reconciles exactly
    const ledger = Ledger.from([checking], [tx]);
    const catTotal = ['cat-0', 'cat-1', 'cat-2'].reduce(
      (acc, c) => acc.plus(ledger.categorySpending(c)),
      Money.zero(USD),
    );
    expect(catTotal.minorUnits).toBe(10000n); // no unit created or lost
  });

  it('allows explicit manual split amounts (not just allocation)', () => {
    // Users may supply exact manual splits; they need not originate from allocate.
    const tx = createTransaction({
      id: 't',
      accountId: 'acc-checking',
      date: '2026-08-01',
      amount: money('-99.99'),
      kind: 'expense',
      splits: [
        { categoryId: 'cat-a', amount: money('-59.99') },
        { categoryId: 'cat-b', amount: money('-40.00') },
      ],
    });
    expect(Ledger.from([checking], [tx]).ordinarySpending().minorUnits).toBe(9999n);
  });

  it('invalid total is rejected at construction', () => {
    expect(() =>
      splitTx({ amount: '-100.00', splits: [
        { categoryId: 'a', amount: '-60.00' },
        { categoryId: 'b', amount: '-40.10' },
      ] }),
    ).toThrow(InvalidSplitError);
  });

  it('account balance is not doubled by split children', () => {
    // Many children, still one parent amount in the balance.
    const tx = splitTx({
      amount: '-100.00',
      splits: [
        { categoryId: 'a', amount: '-30.00' },
        { categoryId: 'b', amount: '-30.00' },
        { categoryId: 'c', amount: '-30.00' },
        { categoryId: 'd', amount: '-10.00' },
      ],
    });
    const ledger = Ledger.from([checking], [tx]);
    expect(ledger.accountBalance('acc-checking').minorUnits).toBe(-10000n);
  });

  it('net worth reflects a split expense exactly once', () => {
    const tx = splitTx({ amount: '-100.00', splits: [
      { categoryId: 'a', amount: '-40.00' },
      { categoryId: 'b', amount: '-60.00' },
    ] });
    const ledger = Ledger.from([checking], [tx]);
    expect(ledger.netWorth().minorUnits).toBe(-10000n);
  });
});