import { afterEach, describe, expect, it } from 'vitest';
import {
  createMemoryStore,
  DuplicateRecordError,
  InvalidStoreStateError,
  RecordNotFoundError,
  type Store,
} from '../../store';
import { createAccount, archiveAccount, restoreAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import {
  Quantity,
  UnitPrice,
  createHolding,
  createHoldingPrice,
  HoldingValueOutOfRangeError,
  type Holding,
} from '../../domain/investments';

let stores: Store[] = [];
afterEach(async () => {
  await Promise.all(stores.map((s) => s.close().catch(() => undefined)));
  stores = [];
});

async function freshStore(): Promise<Store> {
  const store = await createMemoryStore();
  stores.push(store);
  await store.accounts.create(createAccount({ id: 'inv', name: 'Brokerage', type: 'investment' }));
  await store.accounts.create(createAccount({ id: 'chk', name: 'Checking', type: 'checking' }));
  return store;
}

const holding = (over: Partial<Parameters<typeof createHolding>[0]> = {}): Holding =>
  createHolding({
    id: 'h1',
    accountId: 'inv',
    name: 'Index fund',
    symbol: 'VTI',
    quantity: Quantity.fromDecimalString('1.5'),
    currency: 'USD',
    ...over,
  });
const price = (date: string, value: string, holdingId = 'h1', currency = 'USD') =>
  createHoldingPrice({ holdingId, date, price: UnitPrice.fromDecimalString(value, currency) });

describe('Store holdings (Stage 15)', () => {
  it('creates, reads, lists in (name, id) order, and updates a holding exactly', async () => {
    const store = await freshStore();
    await store.holdings.create(holding());
    await store.holdings.create(holding({ id: 'h0', name: 'Bonds', symbol: undefined, quantity: Quantity.fromDecimalString('0') }));
    await store.holdings.create(holding({ id: 'h2', name: 'Apple', symbol: 'VTI', quantity: Quantity.fromDecimalString('92233720368.54775807') }));

    const got = await store.holdings.get('h1');
    expect(got?.quantity.scaled).toBe(150_000_000n);
    expect(got?.symbol).toBe('VTI');
    expect((await store.holdings.get('h0'))?.symbol).toBeUndefined();
    expect((await store.holdings.get('h2'))?.quantity.toDecimalString()).toBe('92233720368.54775807');
    expect((await store.holdings.list()).map((h) => h.id)).toEqual(['h2', 'h0', 'h1']);
    expect((await store.holdings.list('inv')).length).toBe(3);
    expect(await store.holdings.list('chk')).toEqual([]);

    await store.holdings.update(holding({ name: 'Total market', symbol: undefined, quantity: Quantity.fromDecimalString('2.12345678') }));
    const updated = await store.holdings.get('h1');
    expect(updated).toMatchObject({ name: 'Total market' });
    expect(updated?.symbol).toBeUndefined();
    expect(updated?.quantity.toDecimalString()).toBe('2.12345678');
  });

  it('duplicate symbols are allowed; duplicate ids are rejected', async () => {
    const store = await freshStore();
    await store.holdings.create(holding());
    await store.holdings.create(holding({ id: 'h-dup-symbol' }));
    await expect(store.holdings.create(holding())).rejects.toBeInstanceOf(DuplicateRecordError);
  });

  it('rejects holdings on unknown, non-investment or archived accounts, and currency mismatch', async () => {
    const store = await freshStore();
    await expect(store.holdings.create(holding({ accountId: 'ghost' }))).rejects.toBeInstanceOf(RecordNotFoundError);
    await expect(store.holdings.create(holding({ accountId: 'chk' }))).rejects.toThrow(/not an investment account/);
    await expect(store.holdings.create(holding({ currency: 'EUR' }))).rejects.toBeInstanceOf(InvalidStoreStateError);
    await store.accounts.archive('inv');
    await expect(store.holdings.create(holding())).rejects.toThrow(/archived/);
    expect(await store.holdings.list()).toEqual([]);
  });

  it('update rejects a missing holding and moving between accounts', async () => {
    const store = await freshStore();
    await expect(store.holdings.update(holding())).rejects.toBeInstanceOf(RecordNotFoundError);
    await store.accounts.create(createAccount({ id: 'inv2', name: 'IRA', type: 'investment' }));
    await store.holdings.create(holding());
    await expect(store.holdings.update(holding({ accountId: 'inv2' }))).rejects.toThrow(/cannot move/);
  });

  it('archived account: holdings stay readable but are read-only; restore re-enables writes', async () => {
    const store = await freshStore();
    await store.holdings.create(holding());
    await store.holdingPrices.upsert(price('2026-09-01', '10'));
    const account = (await store.accounts.get('inv'))!;
    await store.accounts.update(archiveAccount(account));

    expect((await store.holdings.list()).length).toBe(1);
    expect((await store.holdingPrices.list()).length).toBe(1);
    await expect(store.holdings.update(holding({ name: 'x' }))).rejects.toThrow(/archived/);
    await expect(store.holdings.delete('h1')).rejects.toThrow(/archived/);
    await expect(store.holdingPrices.upsert(price('2026-09-02', '11'))).rejects.toThrow(/archived/);
    await expect(store.holdingPrices.delete('h1', '2026-09-01')).rejects.toThrow(/archived/);
    expect((await store.holdings.get('h1'))?.name).toBe('Index fund');

    await store.accounts.update(restoreAccount((await store.accounts.get('inv'))!));
    await store.holdingPrices.upsert(price('2026-09-02', '11'));
    expect((await store.holdingPrices.list('h1')).length).toBe(2);
  });

  it('an account with holdings cannot change type or currency; without holdings it can', async () => {
    const store = await freshStore();
    await store.holdings.create(holding());
    const account = (await store.accounts.get('inv'))!;
    await expect(store.accounts.update({ ...account, type: 'savings' })).rejects.toThrow(/must remain an investment account/);
    await expect(store.accounts.upsert({ ...account, type: 'checking' })).rejects.toThrow(/must remain an investment account/);
    await expect(store.accounts.update({ ...account, currency: 'EUR' })).rejects.toThrow(/currency cannot change/);
    // Renaming and archiving still work.
    await store.accounts.update({ ...account, name: 'Brokerage 2' });
    expect((await store.accounts.get('inv'))?.type).toBe('investment');

    await store.holdings.delete('h1');
    await store.accounts.update({ ...account, type: 'savings' });
    expect((await store.accounts.get('inv'))?.type).toBe('savings');
  });

  it('delete removes the holding and cascades its prices; deleting an absent id is a no-op', async () => {
    const store = await freshStore();
    await store.holdings.create(holding());
    await store.holdingPrices.upsert(price('2026-09-01', '10'));
    await store.holdingPrices.upsert(price('2026-09-02', '11'));
    await store.holdings.delete('h1');
    expect(await store.holdings.get('h1')).toBeUndefined();
    expect(await store.holdingPrices.list()).toEqual([]);
    await store.holdings.delete('h1');
  });

  it('deleting the account (repository/restore path) cascades holdings and prices', async () => {
    const store = await freshStore();
    await store.holdings.create(holding());
    await store.holdingPrices.upsert(price('2026-09-01', '10'));
    await store.accounts.delete('inv');
    expect(await store.holdings.list()).toEqual([]);
    expect(await store.holdingPrices.list()).toEqual([]);
  });
});

describe('Store holding prices (Stage 15)', () => {
  it('stores dated observations exactly and replaces a same-date observation', async () => {
    const store = await freshStore();
    await store.holdings.create(holding());
    await store.holdingPrices.upsert(price('2026-09-02', '412.3'));
    await store.holdingPrices.upsert(price('2026-09-01', '0.000001'));
    await store.holdingPrices.upsert(price('2026-09-03', '0'));
    expect((await store.holdingPrices.list('h1')).map((p) => [String(p.date), p.price.toDecimalString()])).toEqual([
      ['2026-09-01', '0.000001'],
      ['2026-09-02', '412.300000'],
      ['2026-09-03', '0.000000'],
    ]);
    await store.holdingPrices.upsert(price('2026-09-02', '500'));
    expect((await store.holdingPrices.get('h1', '2026-09-02'))?.price.toDecimalString()).toBe('500.000000');
    expect((await store.holdingPrices.list()).length).toBe(3);
  });

  it('rejects a price for an unknown holding or in another currency', async () => {
    const store = await freshStore();
    await expect(store.holdingPrices.upsert(price('2026-09-01', '1', 'ghost'))).rejects.toBeInstanceOf(RecordNotFoundError);
    await store.holdings.create(holding());
    await expect(store.holdingPrices.upsert(price('2026-09-01', '1', 'h1', 'EUR'))).rejects.toThrow(/currency/);
    expect(await store.holdingPrices.list()).toEqual([]);
  });

  it('deletes a single observation', async () => {
    const store = await freshStore();
    await store.holdings.create(holding());
    await store.holdingPrices.upsert(price('2026-09-01', '1'));
    await store.holdingPrices.upsert(price('2026-09-02', '2'));
    await store.holdingPrices.delete('h1', '2026-09-01');
    expect((await store.holdingPrices.list()).map((p) => String(p.date))).toEqual(['2026-09-02']);
    await store.holdingPrices.delete('h1', '2026-01-01');
    await store.holdingPrices.delete('ghost', '2026-01-01');
  });

  it('keeps every persisted (quantity, price) pair within the valuation range', async () => {
    const store = await freshStore();
    await store.holdings.create(holding({ quantity: Quantity.fromDecimalString('92233720368') }));
    await expect(store.holdingPrices.upsert(price('2026-09-01', '9223372036854'))).rejects.toBeInstanceOf(HoldingValueOutOfRangeError);
    expect(await store.holdingPrices.list()).toEqual([]);

    await store.holdings.update(holding({ quantity: Quantity.fromDecimalString('1') }));
    await store.holdingPrices.upsert(price('2026-09-01', '9223372036854'));
    await expect(
      store.holdings.update(holding({ quantity: Quantity.fromDecimalString('92233720368') })),
    ).rejects.toBeInstanceOf(HoldingValueOutOfRangeError);
    expect((await store.holdings.get('h1'))?.quantity.toDisplayString()).toBe('1');
  });

  it('holdings and prices survive a close-free re-read and never touch ledger facts', async () => {
    const store = await freshStore();
    await store.transactions.createTransfer([
      createTransaction({ id: 'o', accountId: 'chk', date: '2026-09-01', amount: Money.fromDecimalString('-100.00'), kind: 'transfer', transferId: 'tr' }),
      createTransaction({ id: 'i', accountId: 'inv', date: '2026-09-01', amount: Money.fromDecimalString('100.00'), kind: 'transfer', transferId: 'tr' }),
    ]);
    const before = await store.transactions.list();
    await store.holdings.create(holding());
    await store.holdingPrices.upsert(price('2026-09-01', '99.99'));
    await store.holdings.delete('h1');
    expect(await store.transactions.list()).toEqual(before);
    expect(await store.integrity()).toBe('');
  });

  it('closed store rejects holding repository calls', async () => {
    const store = await freshStore();
    await store.close();
    await expect(store.holdings.list()).rejects.toBeInstanceOf(InvalidStoreStateError);
    await expect(store.holdingPrices.list()).rejects.toBeInstanceOf(InvalidStoreStateError);
  });
});
