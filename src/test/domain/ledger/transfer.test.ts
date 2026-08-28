import { describe, it, expect } from 'vitest';
import { Ledger } from '../../../domain/ledger/ledger';
import { createAccount } from '../../../domain/ledger/account';
import { createTransaction } from '../../../domain/ledger/transaction';
import { InvalidTransferError, IncompatibleCurrencyError } from '../../../domain/ledger/errors';
import { Money } from '../../../domain/money/money';

const USD = 'USD';
const money = (s: string) => Money.fromDecimalString(s, USD);

const checking = createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' });
const savings = createAccount({ id: 'acc-savings', name: 'Savings', type: 'savings' });

function transferLegs() {
  return [
    createTransaction({ id: 'a', accountId: 'acc-checking', date: '2026-08-01', amount: money('-1000.00'), kind: 'transfer', transferId: 'tr-1' }),
    createTransaction({ id: 'b', accountId: 'acc-savings', date: '2026-08-01', amount: money('1000.00'), kind: 'transfer', transferId: 'tr-1' }),
  ];
}

describe('Ledger — transfers', () => {
  it('valid transfer: balances move and net worth is unchanged', () => {
    const income = createTransaction({ id: 'c', accountId: 'acc-checking', date: '2026-08-02', amount: money('2000.00'), kind: 'income', categoryId: 'x' });
    const ledger = Ledger.from([checking, savings], [...transferLegs(), income]);
    expect(ledger.accountBalance('acc-checking').minorUnits).toBe(100000n); // 2000 - 1000
    expect(ledger.accountBalance('acc-savings').minorUnits).toBe(100000n); // +1000
    expect(ledger.netWorth().minorUnits).toBe(200000n); // only income (2000)
  });

  it('exposes the validated transfer pair', () => {
    const ledger = Ledger.from([checking, savings], transferLegs());
    expect(ledger.transfers()).toHaveLength(1);
    expect(ledger.transfers()[0]!.sourceAccountId).toBe('acc-checking');
    expect(ledger.transfers()[0]!.targetAccountId).toBe('acc-savings');
    expect(ledger.transfers()[0]!.transferId).toBe('tr-1');
  });

  it('same-account transfer is rejected', () => {
    const legs = [
      createTransaction({ id: 'a', accountId: 'acc-checking', date: '2026-08-01', amount: money('-1000.00'), kind: 'transfer', transferId: 'tr-1' }),
      createTransaction({ id: 'b', accountId: 'acc-checking', date: '2026-08-01', amount: money('1000.00'), kind: 'transfer', transferId: 'tr-1' }),
    ];
    expect(() => Ledger.from([checking], legs)).toThrow(InvalidTransferError);
  });

  it('mismatched amounts are rejected', () => {
    const legs = [
      createTransaction({ id: 'a', accountId: 'acc-checking', date: '2026-08-01', amount: money('-1000.00'), kind: 'transfer', transferId: 'tr-1' }),
      createTransaction({ id: 'b', accountId: 'acc-savings', date: '2026-08-01', amount: money('999.00'), kind: 'transfer', transferId: 'tr-1' }),
    ];
    expect(() => Ledger.from([checking, savings], legs)).toThrow(InvalidTransferError);
  });

  it('incomplete transfer (single leg) is rejected', () => {
    const legs = [
      createTransaction({ id: 'a', accountId: 'acc-checking', date: '2026-08-01', amount: money('-1000.00'), kind: 'transfer', transferId: 'tr-1' }),
    ];
    expect(() => Ledger.from([checking, savings], legs)).toThrow(InvalidTransferError);
  });

  it('an over-complete transfer (three legs) is rejected', () => {
    const legs = [
      createTransaction({ id: 'a', accountId: 'acc-checking', date: '2026-08-01', amount: money('-1000.00'), kind: 'transfer', transferId: 'tr-1' }),
      createTransaction({ id: 'b', accountId: 'acc-savings', date: '2026-08-01', amount: money('500.00'), kind: 'transfer', transferId: 'tr-1' }),
      createTransaction({ id: 'c', accountId: 'acc-savings', date: '2026-08-01', amount: money('500.00'), kind: 'transfer', transferId: 'tr-1' }),
    ];
    expect(() => Ledger.from([checking, savings], legs)).toThrow(InvalidTransferError);
  });

  it('cross-currency transfers are rejected (currency must match across a ledger)', () => {
    const eur = createAccount({ id: 'acc-eur', name: 'EUR', type: 'savings', currency: 'EUR' });
    const legs = [
      createTransaction({ id: 'a', accountId: 'acc-checking', date: '2026-08-01', amount: money('-1000.00'), kind: 'transfer', transferId: 'tr-1' }),
      createTransaction({ id: 'b', accountId: 'acc-eur', date: '2026-08-01', amount: Money.fromMinorUnits(100000n, 'EUR'), kind: 'transfer', transferId: 'tr-1' }),
    ];
    // The single-currency ledger boundary rejects it before transfer validation.
    expect(() => Ledger.from([checking, eur], legs)).toThrow(IncompatibleCurrencyError);
  });

  it('a transaction with kind=transfer but no transferId is rejected', () => {
    const tx = createTransaction({ id: 'a', accountId: 'acc-checking', date: '2026-08-01', amount: money('-1000.00'), kind: 'transfer' });
    expect(() => Ledger.from([checking, savings], [tx])).toThrow(InvalidTransferError);
  });

  it('a transaction carrying transferId but kind != transfer is rejected', () => {
    const tx = createTransaction({ id: 'a', accountId: 'acc-checking', date: '2026-08-01', amount: money('-1000.00'), kind: 'expense', transferId: 'tr-1' });
    expect(() => Ledger.from([checking], [tx])).toThrow(InvalidTransferError);
  });

  it('a broken transfer cannot silently produce a misleading report', () => {
    // Even a single-leg transfer (kind transfer, no pair) must not create a
    // ledger; it throws instead of reporting a wrong balance.
    const leg = createTransaction({ id: 'a', accountId: 'acc-checking', date: '2026-08-01', amount: money('-1000.00'), kind: 'transfer', transferId: 'tr-1' });
    expect(() => Ledger.from([checking, savings], [leg])).toThrow();
  });

  it('a valid transfer is net-worth neutral even with other income present', () => {
    const income = createTransaction({ id: 'c', accountId: 'acc-checking', date: '2026-08-02', amount: money('5000.00'), kind: 'income', categoryId: 'x' });
    const withTransfer = Ledger.from([checking, savings], [...transferLegs(), income]);
    const withoutTransfer = Ledger.from([checking, savings], [income]);
    expect(withTransfer.netWorth().equals(withoutTransfer.netWorth())).toBe(true);
  });
});