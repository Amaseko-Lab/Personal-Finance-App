import { describe, it, expect } from 'vitest';
import { createAccount, type Account } from '../../domain/ledger/account';
import { createTransaction, type Transaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import {
  DEFAULT_QUERY,
  applyQueryPatch,
  compareTransactions,
  hasActiveFilters,
  queryFromSearchParams,
  queryToSearchParams,
  queryTransactions,
  type TransactionQuery,
} from '../../app/transactions/query';
import { transactionsDrillLink } from '../../app/overview/links';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');

const checking = createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' });
const savings = createAccount({ id: 'acc-savings', name: 'Savings', type: 'savings' });
const accounts: readonly Account[] = [checking, savings];

const txns: readonly Transaction[] = [
  createTransaction({
    id: 't-salary',
    accountId: 'acc-checking',
    date: '2026-08-01',
    amount: usd('5000.00'),
    kind: 'income',
    categoryId: 'cat-salary',
    memo: 'Acme Payroll',
  }),
  createTransaction({
    id: 't-groceries',
    accountId: 'acc-checking',
    date: '2026-08-02',
    amount: usd('-150.00'),
    kind: 'expense',
    categoryId: 'cat-groceries',
    memo: 'Whole Foods',
  }),
  createTransaction({
    id: 't-transfer-out',
    accountId: 'acc-checking',
    date: '2026-08-03',
    amount: usd('-1000.00'),
    kind: 'transfer',
    transferId: 'tr-1',
  }),
  createTransaction({
    id: 't-transfer-in',
    accountId: 'acc-savings',
    date: '2026-08-03',
    amount: usd('1000.00'),
    kind: 'transfer',
    transferId: 'tr-1',
  }),
  createTransaction({
    id: 't-pending',
    accountId: 'acc-checking',
    date: '2026-08-04',
    amount: usd('-70.00'),
    kind: 'expense',
    categoryId: 'cat-groceries',
    status: 'pending',
    memo: 'Corner Store',
  }),
];

function q(patch: Partial<TransactionQuery> = {}): TransactionQuery {
  return { ...DEFAULT_QUERY, ...patch };
}

describe('transaction query — ordering & pagination', () => {
  it('counts Activity choices before paging, respecting search and all filters except status and category', () => {
    const unassigned = createTransaction({
      id: 't-new', accountId: checking.id, date: '2026-08-04', amount: usd('-12.00'),
      kind: 'expense', status: 'pending', memo: 'Market',
    });
    const rows = [...txns, unassigned];
    const result = queryTransactions(rows, accounts, q({
      search: ' CHECKING ', accountId: checking.id, fromDate: '2026-08-02',
      status: 'cleared', categoryId: 'cat-groceries', pageSize: 1,
    }));
    expect(result.items.map(({ transaction }) => transaction.id)).toEqual(['t-groceries']);
    expect(result.counts).toEqual({ all: 4, pending: 2, review: 1 });
    expect(queryTransactions(rows, accounts, q({ search: 'savings' })).counts)
      .toEqual({ all: 2, pending: 0, review: 0 });
    expect(queryTransactions(rows, accounts, q({ search: 'not found' })).counts)
      .toEqual({ all: 0, pending: 0, review: 0 });
  });

  it('orders newest first with a total, stable tiebreak on id', () => {
    const result = queryTransactions(txns, accounts, q());
    expect(result.total).toBe(5);
    // 2026-08-04, then the two 2026-08-03 legs (id ASC), then 08-02, 08-01.
    expect(result.items.map((i) => i.transaction.id)).toEqual([
      't-pending',
      't-transfer-in', // 'in' < 'out'
      't-transfer-out',
      't-groceries',
      't-salary',
    ]);
  });

  it('compareTransactions is a total order (no equal-but-different rows)', () => {
    const a = txns[2]!;
    const b = txns[3]!;
    expect(compareTransactions(a, a)).toBe(0);
    expect(compareTransactions(a, b)).not.toBe(0);
    expect(compareTransactions(b, a)).toBe(-compareTransactions(a, b));
  });

  it('paginates deterministically without repeating or dropping rows', () => {
    const pageSize = 2;
    const seen: string[] = [];
    let page = 1;
    for (;;) {
      const result = queryTransactions(txns, accounts, q({ page, pageSize }));
      seen.push(...result.items.map((i) => i.transaction.id));
      if (!result.hasNext) break;
      page += 1;
    }
    expect(seen).toHaveLength(5);
    expect(new Set(seen).size).toBe(5);
  });

  it('clamps an out-of-range page instead of serving an empty page', () => {
    const result = queryTransactions(txns, accounts, q({ page: 99, pageSize: 2 }));
    expect(result.page).toBe(3);
    expect(result.items).toHaveLength(1);
    expect(result.hasNext).toBe(false);
  });
});

describe('transaction query — filters', () => {
  it('filters by account', () => {
    const result = queryTransactions(txns, accounts, q({ accountId: 'acc-savings' }));
    expect(result.total).toBe(1);
    expect(result.items[0]!.transaction.id).toBe('t-transfer-in');
  });

  it('filters by kind (any-of)', () => {
    const result = queryTransactions(txns, accounts, q({ kinds: ['income', 'transfer'] }));
    expect(result.total).toBe(3);
  });

  it('separates transfers from ordinary rows', () => {
    expect(queryTransactions(txns, accounts, q({ transfer: 'only' })).total).toBe(2);
    expect(queryTransactions(txns, accounts, q({ transfer: 'exclude' })).total).toBe(3);
  });

  it('filters by amount direction', () => {
    const inflow = queryTransactions(txns, accounts, q({ direction: 'in' }));
    expect(inflow.items.every((i) => i.transaction.amount.isPositive())).toBe(true);
    expect(inflow.total).toBe(2); // salary + transfer in

    const outflow = queryTransactions(txns, accounts, q({ direction: 'out' }));
    expect(outflow.items.every((i) => i.transaction.amount.isNegative())).toBe(true);
    expect(outflow.total).toBe(3);
  });

  it('filters by inclusive date range', () => {
    const result = queryTransactions(
      txns,
      accounts,
      q({ fromDate: '2026-08-02', toDate: '2026-08-03' }),
    );
    expect(result.total).toBe(3);
  });

  it('filters by status', () => {
    expect(queryTransactions(txns, accounts, q({ status: 'pending' })).total).toBe(1);
    expect(queryTransactions(txns, accounts, q({ status: 'cleared' })).total).toBe(4);
  });
});

describe('transaction query — search', () => {
  it('matches memo case-insensitively', () => {
    expect(queryTransactions(txns, accounts, q({ search: 'whole' })).total).toBe(1);
    expect(queryTransactions(txns, accounts, q({ search: 'WHOLE FOODS' })).total).toBe(1);
  });

  it('matches kind and exact amount', () => {
    expect(queryTransactions(txns, accounts, q({ search: 'income' })).total).toBe(1);
    expect(queryTransactions(txns, accounts, q({ search: '5000.00' })).total).toBe(1);
  });

  it('matches a transfer by the *other* account, not just its own', () => {
    // 'savings' is the savings leg's own account AND the checking leg's
    // counterparty — so a search for it finds both halves of the movement.
    const hits = queryTransactions(txns, accounts, q({ search: 'savings' }));
    expect(hits.total).toBe(2);
    expect(hits.items.every((i) => i.transaction.transferId === 'tr-1')).toBe(true);
  });

  it('ignores surrounding whitespace and treats blank as no filter', () => {
    expect(queryTransactions(txns, accounts, q({ search: '   ' })).total).toBe(5);
    expect(queryTransactions(txns, accounts, q({ search: '  payroll  ' })).total).toBe(1);
  });
});

describe('transaction query — empty states', () => {
  it('distinguishes "no transactions" from "none match"', () => {
    const none = queryTransactions([], accounts, q());
    expect(none.isEmptySource).toBe(true);
    expect(none.isEmptyByFilter).toBe(false);

    const filtered = queryTransactions(txns, accounts, q({ search: 'zzzz-no-match' }));
    expect(filtered.isEmptySource).toBe(false);
    expect(filtered.isEmptyByFilter).toBe(true);
    expect(filtered.total).toBe(0);
  });

  it('reports whether any filter is active', () => {
    expect(hasActiveFilters(DEFAULT_QUERY)).toBe(false);
    expect(hasActiveFilters(q({ search: 'x' }))).toBe(true);
    expect(hasActiveFilters(q({ kinds: ['expense'] }))).toBe(true);
    expect(hasActiveFilters(q({ status: 'pending' }))).toBe(true);
  });
});

describe('transaction query — transfer presentation', () => {
  it('resolves the counterparty account for each transfer leg', () => {
    const result = queryTransactions(txns, accounts, q({ transfer: 'only' }));
    const out = result.items.find((i) => i.transaction.id === 't-transfer-out')!;
    const into = result.items.find((i) => i.transaction.id === 't-transfer-in')!;

    expect(out.account?.name).toBe('Checking');
    expect(out.counterpartyAccount?.name).toBe('Savings');
    expect(out.isTransferSource).toBe(true);

    expect(into.account?.name).toBe('Savings');
    expect(into.counterpartyAccount?.name).toBe('Checking');
    expect(into.isTransferSource).toBe(false);
  });

  it('flags split transactions', () => {
    const split = createTransaction({
      id: 't-split',
      accountId: 'acc-checking',
      date: '2026-08-05',
      amount: usd('-100.00'),
      kind: 'expense',
      memo: 'Dinner and a film',
      splits: [
        { categoryId: 'cat-dining', amount: usd('-60.00') },
        { categoryId: 'cat-entertainment', amount: usd('-40.00') },
      ],
    });
    const result = queryTransactions([...txns, split], accounts, q({ search: 'dinner' }));
    expect(result.total).toBe(1);
    expect(result.items[0]!.isSplit).toBe(true);
  });
});

describe('transaction query — URL contract', () => {
  const fromUrl = (search: string): TransactionQuery => queryFromSearchParams(new URLSearchParams(search));

  it('round-trips every filter, the page and the page size', () => {
    const query = q({
      search: 'coffee & co',
      accountId: 'acc-checking',
      kinds: ['expense', 'transfer'],
      transfer: 'exclude',
      direction: 'out',
      fromDate: '2026-08-01',
      toDate: '2026-08-31',
      status: 'pending',
      categoryId: 'none',
      page: 3,
      pageSize: 50,
    });
    const params = queryToSearchParams(query);
    expect(params.toString()).toBe(
      'accountId=acc-checking&kinds=expense%2Ctransfer&transfer=exclude&direction=out&status=pending&from=2026-08-01&to=2026-08-31&search=coffee+%26+co&category=none&page=3&size=50',
    );
    expect(fromUrl(params.toString())).toEqual(query);
  });

  it('writes the default query as no params at all', () => {
    expect(queryToSearchParams(DEFAULT_QUERY).toString()).toBe('');
    expect(fromUrl('')).toEqual({ ...DEFAULT_QUERY, categoryId: '' });
  });

  it('ignores unknown params and falls back on invalid values', () => {
    const query = fromUrl(
      'seed=1&kinds=expense,bogus,expense&status=void&transfer=sideways&direction=up&from=2026-13&to=yesterday&page=-2&size=30',
    );
    expect(query).toEqual({ ...DEFAULT_QUERY, kinds: ['expense'], categoryId: '' });
    expect(fromUrl('page=2.5').page).toBe(1);
    expect(fromUrl('size=100').pageSize).toBe(100);
  });

  it('is the same contract the drill links use', () => {
    const link = transactionsDrillLink({ accountId: 'acc-savings', kinds: ['income'], from: '2026-08-01', to: '2026-08-31', categoryId: 'none', page: 2 });
    expect(link).toBe('/transactions?accountId=acc-savings&kinds=income&from=2026-08-01&to=2026-08-31&category=none&page=2');
    expect(fromUrl(link.split('?')[1]!)).toMatchObject({ accountId: 'acc-savings', kinds: ['income'], categoryId: 'none', page: 2 });
    expect(transactionsDrillLink({})).toBe('/transactions');
  });
});

describe('transaction query — applyQueryPatch', () => {
  it('goes back to page 1 on any filter or page-size change, the category filter included', () => {
    const onPage4 = q({ page: 4 });
    for (const patch of [
      { search: 'x' },
      { accountId: 'acc-checking' },
      { kinds: ['income' as const] },
      { transfer: 'only' as const },
      { direction: 'in' as const },
      { fromDate: '2026-08-01' },
      { toDate: '2026-08-01' },
      { status: 'cleared' as const },
      { categoryId: 'cat-groceries' },
      { pageSize: 100 },
    ]) {
      expect(applyQueryPatch(onPage4, patch).page, JSON.stringify(patch)).toBe(1);
    }
  });

  it('keeps an explicit page change', () => {
    expect(applyQueryPatch(q({ page: 2, search: 'a' }), { page: 3 })).toEqual(q({ page: 3, search: 'a' }));
  });
});
describe('sort and amount range (phone Activity "Filter and sort")', () => {
  const ids = (query: Partial<TransactionQuery>): string[] =>
    queryTransactions(txns, accounts, { ...DEFAULT_QUERY, pageSize: 100, ...query }).items.map((i) => i.transaction.id);

  it('orders oldest first, or by the size of the amount either way, staying a total order', () => {
    const newest = ids({});
    expect(ids({ sort: 'newest' })).toEqual(newest);
    expect(ids({ sort: 'oldest' })[0]).toBe('t-salary');
    expect(ids({ sort: 'largest' })[0]).toBe('t-salary');
    const smallest = ids({ sort: 'smallest' });
    expect(smallest[smallest.length - 1]).toBe('t-salary');
    // Equal sizes (both transfer legs) fall back to the newest-first order, so pages never repeat a row.
    const legs = ids({ sort: 'largest' }).filter((id) => id.startsWith('t-transfer'));
    expect(legs).toEqual(newest.filter((id) => id.startsWith('t-transfer')));
  });

  it('keeps rows whose size is inside the inclusive range, money in or out', () => {
    expect(ids({ amountFrom: '1000', amountTo: '1000' }).sort()).toEqual(['t-transfer-in', 't-transfer-out']);
    expect(ids({ amountFrom: '4999.99' })).toEqual(['t-salary']);
    expect(ids({ amountTo: '150' })).toContain('t-groceries');
    expect(ids({ amountTo: '150' })).not.toContain('t-salary');
    // A half-typed or non-number bound is ignored rather than hiding everything.
    expect(ids({ amountFrom: '12.' })).toEqual(ids({}));
    expect(hasActiveFilters({ ...DEFAULT_QUERY, amountFrom: '10' })).toBe(true);
    expect(hasActiveFilters({ ...DEFAULT_QUERY, sort: 'largest' })).toBe(false);
  });

  it('round-trips sort, min and max through the URL, and drops bad values', () => {
    const query: TransactionQuery = { ...DEFAULT_QUERY, categoryId: '', sort: 'smallest', amountFrom: '10', amountTo: '99.5' };
    const params = queryToSearchParams(query);
    expect(params.toString()).toBe('sort=smallest&min=10&max=99.5');
    expect(queryFromSearchParams(params)).toEqual(query);
    const bad = queryFromSearchParams(new URLSearchParams('sort=sideways&min=abc&max=-5'));
    expect(bad).toEqual({ ...DEFAULT_QUERY, categoryId: '' });
    expect(queryToSearchParams({ ...DEFAULT_QUERY, sort: 'newest' }).toString()).toBe('');
  });

  it('goes back to page 1 when the sort or the range changes', () => {
    expect(applyQueryPatch({ ...DEFAULT_QUERY, page: 3 }, { sort: 'largest' }).page).toBe(1);
    expect(applyQueryPatch({ ...DEFAULT_QUERY, page: 3 }, { amountTo: '5' }).page).toBe(1);
  });
});
