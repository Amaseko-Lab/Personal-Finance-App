import { describe, expect, it } from 'vitest';
import { createAccount } from '../../../domain/ledger/account';
import { Ledger } from '../../../domain/ledger/ledger';
import { createTransaction } from '../../../domain/ledger/transaction';
import { Money } from '../../../domain/money/money';
import {
  Quantity,
  UnitPrice,
  createHolding,
  createHoldingPrice,
  investmentFlows,
  investmentPerformance,
  valueInvestments,
} from '../../../domain/investments';
import { marketNetWorth } from '../../../app/investments/market-value';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
const accounts = [
  createAccount({ id: 'chk', name: 'Checking', type: 'checking' }),
  createAccount({ id: 'brk', name: 'Brokerage', type: 'investment' }),
  createAccount({ id: 'ira', name: 'IRA', type: 'investment' }),
  createAccount({ id: 'cash-inv', name: 'Cash account', type: 'investment' }),
];
const transactions = [
  createTransaction({ id: 'ob', accountId: 'chk', date: '2026-01-01', amount: usd('10000'), kind: 'openingBalance' }),
  createTransaction({ id: 'to-brk', accountId: 'chk', date: '2026-01-05', amount: usd('-5000'), kind: 'transfer', transferId: 't1' }),
  createTransaction({ id: 'in-brk', accountId: 'brk', date: '2026-01-05', amount: usd('5000'), kind: 'transfer', transferId: 't1' }),
  createTransaction({ id: 'out-brk', accountId: 'brk', date: '2026-06-01', amount: usd('-1000'), kind: 'transfer', transferId: 't2' }),
  createTransaction({ id: 'back-chk', accountId: 'chk', date: '2026-06-01', amount: usd('1000'), kind: 'transfer', transferId: 't2' }),
  createTransaction({ id: 'div', accountId: 'brk', date: '2026-07-01', amount: usd('40'), kind: 'income' }),
  createTransaction({ id: 'fee', accountId: 'brk', date: '2026-07-02', amount: usd('-5'), kind: 'expense' }),
  createTransaction({ id: 'pending', accountId: 'brk', date: '2026-07-03', amount: usd('999'), kind: 'income', status: 'pending' }),
  createTransaction({ id: 'ira-ob', accountId: 'ira', date: '2026-01-01', amount: usd('2000'), kind: 'openingBalance' }),
  createTransaction({ id: 'cash-ob', accountId: 'cash-inv', date: '2026-01-01', amount: usd('300'), kind: 'openingBalance' }),
];
const holdings = [
  createHolding({ id: 'vti', accountId: 'brk', name: 'Total market', quantity: Quantity.fromDecimalString('20'), currency: 'USD', costBasis: usd('4000'), assetClass: 'stocks' }),
  createHolding({ id: 'bnd', accountId: 'brk', name: 'Bonds', quantity: Quantity.fromDecimalString('10'), currency: 'USD', assetClass: 'bonds' }),
  createHolding({ id: 'ira-fund', accountId: 'ira', name: 'Target date', quantity: Quantity.fromDecimalString('5'), currency: 'USD' }),
];
const prices = [
  createHoldingPrice({ holdingId: 'vti', date: '2026-01-05', price: UnitPrice.fromDecimalString('200', 'USD') }),
  createHoldingPrice({ holdingId: 'vti', date: '2026-09-01', price: UnitPrice.fromDecimalString('230', 'USD') }),
  createHoldingPrice({ holdingId: 'bnd', date: '2026-09-01', price: UnitPrice.fromDecimalString('70.5', 'USD') }),
];

describe('investment performance (roadmap Stage 16)', () => {
  const ledger = Ledger.from(accounts, transactions);
  const valuation = valueInvestments(accounts, holdings, prices);
  const perf = investmentPerformance(valuation, transactions, (id) => ledger.clearedBalance(id));
  const byId = (id: string) => perf.accounts.find((a) => a.account.id === id)!;

  it('classifies cleared ledger flows so they reconcile to the ledger balance', () => {
    const flows = investmentFlows(transactions, 'brk', 'USD');
    expect(flows.contributions.toDecimalString()).toBe('5000.00');
    expect(flows.withdrawals.toDecimalString()).toBe('1000.00');
    expect(flows.income.toDecimalString()).toBe('40.00');
    expect(flows.fees.toDecimalString()).toBe('-5.00');
    const reconciled = flows.contributions.minus(flows.withdrawals).plus(flows.income).plus(flows.fees);
    expect(reconciled.equals(ledger.clearedBalance('brk'))).toBe(true);
  });

  it('values fully priced accounts at market, partial and empty ones at the ledger balance', () => {
    const brk = byId('brk');
    expect(brk.mode).toBe('market');
    expect(brk.marketValue.toDecimalString()).toBe('5305.00'); // 20 × 230 + 10 × 70.50
    expect(brk.netContributions.toDecimalString()).toBe('4000.00');
    expect(brk.gain.toDecimalString()).toBe('1305.00');
    expect(brk.gainBp).toBe(3263n);
    expect(brk.costBasis.toDecimalString()).toBe('4000.00');
    expect(brk.unrealizedGain.toDecimalString()).toBe('600.00');
    const vti = brk.holdings.find((h) => h.valuation.holding.id === 'vti')!;
    expect(vti.unrealizedGainBp).toBe(1500n);
    expect(vti.priceChangeBp).toBe(1500n);
    expect(brk.holdings.find((h) => h.valuation.holding.id === 'bnd')!.unrealizedGain).toBeUndefined();
    const ira = byId('ira');
    expect(ira.mode).toBe('partial');
    expect(ira.marketValue.equals(ledger.clearedBalance('ira'))).toBe(true);
    expect(byId('cash-inv').mode).toBe('book');
  });

  it('adds only the explicit market adjustment to the unchanged ledger net worth', () => {
    expect(perf.marketAdjustment.toDecimalString()).toBe('1270.00'); // 5305.00 − 4035.00
    expect(perf.marketAccountCount).toBe(1);
    expect(perf.partialAccountCount).toBe(1);
    const view = marketNetWorth(ledger, accounts, transactions, holdings, prices);
    expect(view.ledgerNetWorth.equals(ledger.netWorth())).toBe(true);
    expect(view.marketNetWorth.equals(ledger.netWorth().plus(view.marketAdjustment))).toBe(true);
    expect(view.ledgerNetWorth.toDecimalString()).toBe('12335.00'); // 6000 + 4035 + 2000 + 300
    expect(view.marketNetWorth.toDecimalString()).toBe('13605.00');
  });

  it('reports allocation by asset class from priced holdings, largest first', () => {
    expect(perf.allocation.map((s) => [s.assetClass, s.value.toDecimalString()])).toEqual([['stocks', '4600.00'], ['bonds', '705.00']]);
    expect(perf.income.toDecimalString()).toBe('40.00');
    expect(perf.fees.toDecimalString()).toBe('-5.00');
  });

  it('has no gain percentage without positive net contributions', () => {
    const empty = investmentPerformance(valueInvestments([accounts[1]!], [], []), [], () => usd('0'));
    expect(empty.gainBp).toBeNull();
    expect(empty.accounts[0]!.mode).toBe('book');
    expect(empty.marketAdjustment.isZero()).toBe(true);
  });
});
