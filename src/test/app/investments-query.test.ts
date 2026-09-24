import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { createBudgetAssignment } from '../../domain/budget/assignment';
import { createGoal, createGoalContribution } from '../../domain/goals';
import { createCategory } from '../../domain/categorization/category';
import { Money } from '../../domain/money/money';
import { Ledger } from '../../domain/ledger/ledger';
import { loadInvestments } from '../../app/investments/query';
import { formatQuantity, formatUnitPrice } from '../../app/investments/format';
import { Quantity, UnitPrice } from '../../domain/investments';
import {
  InvestmentInputError,
  deleteHolding,
  deletePrice,
  saveHolding,
  savePrice,
} from '../../app/investments/commands';
import { loadOverview } from '../../app/overview/query';
import { loadNetWorth } from '../../app/net-worth/query';
import { loadReports } from '../../app/reports/query';
import { loadBudgetMonth } from '../../app/budget/query';
import { loadGoals } from '../../app/goals/query';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');

let stores: Store[] = [];
afterEach(async () => {
  await Promise.all(stores.map((s) => s.close().catch(() => undefined)));
  stores = [];
});

/**
 * A ledger touching every semantic the Stage 15 boundary must not disturb:
 * opening balance, income, expense (split + refund), pending, a transfer into
 * the investment account, a credit card, budget assignments and a goal.
 */
async function ledgerStore(): Promise<Store> {
  const s = await createMemoryStore();
  stores.push(s);
  await s.accounts.create(createAccount({ id: 'chk', name: 'Checking', type: 'checking' }));
  await s.accounts.create(createAccount({ id: 'cc', name: 'Card', type: 'credit' }));
  await s.accounts.create(createAccount({ id: 'inv', name: 'Brokerage', type: 'investment' }));
  await s.accounts.create(createAccount({ id: 'ira', name: 'IRA', type: 'investment' }));
  await s.categories.create(createCategory({ id: 'food', name: 'Food' }));
  await s.categories.create(createCategory({ id: 'fun', name: 'Fun' }));
  const t = (over: Parameters<typeof createTransaction>[0]) => s.transactions.create(createTransaction(over));
  await t({ id: 'open', accountId: 'chk', date: '2026-07-01', amount: usd('2000.00'), kind: 'openingBalance' });
  await t({ id: 'inv-open', accountId: 'inv', date: '2026-07-01', amount: usd('250.00'), kind: 'openingBalance' });
  await t({ id: 'pay', accountId: 'chk', date: '2026-08-01', amount: usd('5000.00'), kind: 'income' });
  await t({ id: 'food', accountId: 'chk', date: '2026-08-02', amount: usd('-150.00'), kind: 'expense', categoryId: 'food' });
  await t({ id: 'refund', accountId: 'cc', date: '2026-08-03', amount: usd('20.00'), kind: 'expense', categoryId: 'food' });
  await t({
    id: 'split', accountId: 'cc', date: '2026-08-04', amount: usd('-100.00'), kind: 'expense',
    splits: [{ categoryId: 'food', amount: usd('-60.00') }, { categoryId: 'fun', amount: usd('-40.00') }],
  });
  await t({ id: 'pending', accountId: 'chk', date: '2026-08-05', amount: usd('-75.00'), kind: 'expense', categoryId: 'fun', status: 'pending' });
  await s.transactions.createTransfer([
    createTransaction({ id: 'to-inv', accountId: 'chk', date: '2026-08-06', amount: usd('-1000.00'), kind: 'transfer', transferId: 'tr' }),
    createTransaction({ id: 'from-chk', accountId: 'inv', date: '2026-08-06', amount: usd('1000.00'), kind: 'transfer', transferId: 'tr' }),
  ]);
  await s.budgetAssignments.upsert(createBudgetAssignment({ categoryId: 'food', month: '2026-08', assigned: usd('300.00'), rollover: 'full' }));
  await s.goals.create(createGoal({ id: 'g', name: 'Trip', target: usd('1200.00'), targetMonth: '2026-12' }));
  await s.goalContributions.create(createGoalContribution({ id: 'gc', goalId: 'g', date: '2026-08-07', amount: usd('100.00') }));
  return s;
}

async function readModels(s: Store) {
  // Roadmap Stage 17: the Overview's `market` and `investments` sections exist
  // to show holdings at market value, so they are the only fields allowed to
  // move; every ledger-derived Overview field must stay identical.
  const { market: _market, investments: _investments, ...overview } = await loadOverview(s, '2026-08');
  void _market; void _investments;
  return {
    overview,
    netWorth: await loadNetWorth(s, '2026-08'),
    reports: await loadReports(s, '2026-08'),
    budget: await loadBudgetMonth(s, '2026-08'),
    goals: await loadGoals(s, '2026-08'),
    transactions: await s.transactions.list(),
  };
}

async function addHoldings(s: Store): Promise<void> {
  const vti = await saveHolding(s, { accountId: 'inv', name: 'Total market', symbol: 'VTI', quantity: '10' });
  await savePrice(s, { holdingId: vti.id, date: '2026-08-31', price: '412.30' });
  const frac = await saveHolding(s, { accountId: 'inv', name: 'Fractional', symbol: '', quantity: '1.5' });
  await savePrice(s, { holdingId: frac.id, date: '2026-08-31', price: '123.456789' });
  await saveHolding(s, { accountId: 'ira', name: 'Unpriced fund', symbol: 'FUND', quantity: '3' });
}

describe('loadInvestments — separate holdings valuation', () => {
  it('values holdings exactly and keeps each account ledger balance separate', async () => {
    const s = await ledgerStore();
    await addHoldings(s);
    const model = await loadInvestments(s);

    expect(model.accounts.map((a) => a.account.id)).toEqual(['inv', 'ira']);
    const inv = model.accounts[0]!;
    // Ledger balance: opening 250 + transfer-in 1000 — exactly what net worth counts.
    expect(inv.ledgerClearedBalance.toDecimalString()).toBe('1250.00');
    expect(inv.holdings.map((h) => h.holding.name)).toEqual(['Fractional', 'Total market']);
    expect(inv.holdings[0]!.quantityText).toBe('1.5');
    expect(inv.holdings[0]!.currentPrice?.priceText).toBe('$123.456789');
    expect(inv.holdings[0]!.value?.toDecimalString()).toBe('185.19');
    expect(inv.holdings[1]!.currentPrice?.priceText).toBe('$412.30');
    expect(inv.holdings[1]!.value?.toDecimalString()).toBe('4123.00');
    expect(inv.holdingsValue.toDecimalString()).toBe('4308.19');

    const ira = model.accounts[1]!;
    expect(ira.ledgerClearedBalance.isZero()).toBe(true);
    expect(ira.holdings[0]!.value).toBeUndefined();
    expect(ira.unpricedCount).toBe(1);
    expect(ira.holdingsValue.isZero()).toBe(true);

    expect(model.total.toDecimalString()).toBe('4308.19');
    expect(model.unpricedCount).toBe(1);
    expect(model.holdingCount).toBe(3);

    // No double counting: the valuation total is not the ledger net worth, and
    // net worth is still exactly the ledger's.
    const ledger = Ledger.from(await s.accounts.list(), await s.transactions.list());
    const overview = await loadOverview(s, '2026-08');
    expect(overview.netWorth.equals(ledger.netWorth())).toBe(true);
    expect(overview.netWorth.toDecimalString()).toBe('7020.00');
  });

  it('is empty when there are no investment accounts', async () => {
    const s = await createMemoryStore();
    stores.push(s);
    await s.accounts.create(createAccount({ id: 'chk', name: 'Checking', type: 'checking' }));
    const model = await loadInvestments(s);
    expect(model.accounts).toEqual([]);
    expect(model.total.isZero()).toBe(true);
  });

  it('revalues deterministically when the price changes, and uses the latest date', async () => {
    const s = await ledgerStore();
    const h = await saveHolding(s, { accountId: 'inv', name: 'Fund', symbol: '', quantity: '3' });
    await savePrice(s, { holdingId: h.id, date: '2026-09-01', price: '0.335' });
    expect((await loadInvestments(s)).total.toDecimalString()).toBe('1.01');
    await savePrice(s, { holdingId: h.id, date: '2026-09-01', price: '0.334' });
    expect((await loadInvestments(s)).total.toDecimalString()).toBe('1.00');
    await savePrice(s, { holdingId: h.id, date: '2026-08-01', price: '100' }); // older: not current
    const model = await loadInvestments(s);
    expect(model.total.toDecimalString()).toBe('1.00');
    expect(model.accounts[0]!.holdings[0]!.prices.map((p) => String(p.date))).toEqual(['2026-09-01', '2026-08-01']);
    await deletePrice(s, h.id, '2026-09-01');
    expect((await loadInvestments(s)).total.toDecimalString()).toBe('300.00');
  });
});

describe('investment presentation text is exact at the precision limits', () => {
  it('formats quantities and unit prices from exact strings without rounding', () => {
    expect(formatQuantity(Quantity.fromDecimalString('92233720368.54775807'))).toBe('92,233,720,368.54775807');
    expect(formatQuantity(Quantity.fromDecimalString('0.00000001'))).toBe('0.00000001');
    expect(formatQuantity(Quantity.fromDecimalString('1.50000000'))).toBe('1.5');
    expect(formatQuantity(Quantity.fromDecimalString('0'))).toBe('0');
    expect(formatUnitPrice(UnitPrice.fromDecimalString('9223372036854.775807', 'USD'))).toBe('$9,223,372,036,854.775807');
    expect(formatUnitPrice(UnitPrice.fromDecimalString('0.000001', 'USD'))).toBe('$0.000001');
    expect(formatUnitPrice(UnitPrice.fromDecimalString('412.3', 'USD'))).toBe('$412.30');
    expect(formatUnitPrice(UnitPrice.fromDecimalString('0', 'USD'))).toBe('$0.00');
  });
});

describe('Stage 15 does not change any existing read model', () => {
  it('Overview, Net worth, Reports, Budget, Goals and ledger facts are identical with and without holdings', async () => {
    const s = await ledgerStore();
    const before = await readModels(s);
    await addHoldings(s);
    const withHoldings = await readModels(s);
    expect(withHoldings).toEqual(before);

    // …and after the holdings are deleted again.
    for (const h of await s.holdings.list()) await deleteHolding(s, h.id);
    expect(await s.holdingPrices.list()).toEqual([]);
    expect(await readModels(s)).toEqual(before);
  });

  it('the investment account ledger balance, transfers and pending semantics are untouched', async () => {
    const s = await ledgerStore();
    await addHoldings(s);
    const ledger = Ledger.from(await s.accounts.list(), await s.transactions.list());
    expect(ledger.clearedBalance('inv').toDecimalString()).toBe('1250.00');
    expect(ledger.clearedBalance('chk').toDecimalString()).toBe('5850.00');
    expect(ledger.accountBalance('chk').toDecimalString()).toBe('5775.00'); // pending included in current only
    expect(ledger.clearedBalance('cc').toDecimalString()).toBe('-80.00');
    expect(ledger.transferInflow().toDecimalString()).toBe('1000.00');
  });
});

describe('investment commands', () => {
  it('creates and updates a holding from trimmed text, with an optional symbol', async () => {
    const s = await ledgerStore();
    const created = await saveHolding(s, { accountId: 'inv', name: '  Index  ', symbol: '  ', quantity: ' 2.5 ' });
    expect(created.name).toBe('Index');
    expect(created.symbol).toBeUndefined();
    expect(created.quantity.toDecimalString()).toBe('2.50000000');
    expect(created.currency).toBe('USD');
    await saveHolding(s, { id: created.id, accountId: 'inv', name: 'Index', symbol: 'VTI', quantity: '3' });
    const stored = await s.holdings.get(created.id);
    expect(stored?.symbol).toBe('VTI');
    expect(stored?.quantity.toDisplayString()).toBe('3');
  });

  it('reports field-level input errors without writing', async () => {
    const s = await ledgerStore();
    const fail = async (p: Promise<unknown>, field: string, message: RegExp) => {
      const err = await p.then(() => null, (e: unknown) => e);
      expect(err).toBeInstanceOf(InvestmentInputError);
      expect((err as InvestmentInputError).field).toBe(field);
      expect((err as InvestmentInputError).message).toMatch(message);
    };
    await fail(saveHolding(s, { accountId: 'inv', name: ' ', symbol: '', quantity: '1' }), 'name', /name/);
    await fail(saveHolding(s, { accountId: 'inv', name: 'X', symbol: '', quantity: '' }), 'quantity', /Enter a quantity/);
    await fail(saveHolding(s, { accountId: 'inv', name: 'X', symbol: '', quantity: '-1' }), 'quantity', /must not be negative/);
    await fail(saveHolding(s, { accountId: 'inv', name: 'X', symbol: '', quantity: '1.123456789' }), 'quantity', /at most 8 decimal places/);
    await fail(saveHolding(s, { accountId: 'inv', name: 'X', symbol: '', quantity: '1,000' }), 'quantity', /invalid quantity/);
    expect(await s.holdings.list()).toEqual([]);

    const h = await saveHolding(s, { accountId: 'inv', name: 'X', symbol: '', quantity: '1' });
    await fail(savePrice(s, { holdingId: h.id, date: '2026-02-30', price: '1' }), 'date', /YYYY-MM-DD/);
    await fail(savePrice(s, { holdingId: h.id, date: '2026-09-01', price: '' }), 'price', /Enter a price/);
    await fail(savePrice(s, { holdingId: h.id, date: '2026-09-01', price: '-0.01' }), 'price', /must not be negative/);
    await fail(savePrice(s, { holdingId: h.id, date: '2026-09-01', price: '1.0000001' }), 'price', /at most 6 decimal places/);
    await fail(savePrice(s, { holdingId: h.id, date: '2026-09-01', price: '$5' }), 'price', /invalid price/);
    expect(await s.holdingPrices.list()).toEqual([]);
  });

  it('surfaces Store account rules (non-investment, archived) as write errors', async () => {
    const s = await ledgerStore();
    await expect(saveHolding(s, { accountId: 'chk', name: 'X', symbol: '', quantity: '1' })).rejects.toThrow(/not an investment account/);
    await s.accounts.archive('ira');
    await expect(saveHolding(s, { accountId: 'ira', name: 'X', symbol: '', quantity: '1' })).rejects.toThrow(/archived/);
  });

  it('accepts zero quantity and a zero price (value $0.00)', async () => {
    const s = await ledgerStore();
    const h = await saveHolding(s, { accountId: 'inv', name: 'Closed', symbol: '', quantity: '0' });
    await savePrice(s, { holdingId: h.id, date: '2026-09-01', price: '0' });
    const model = await loadInvestments(s);
    expect(model.accounts[0]!.holdings[0]!.value?.isZero()).toBe(true);
    expect(model.pricedCount).toBe(1);
  });
});
