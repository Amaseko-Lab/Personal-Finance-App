import { afterEach, describe, expect, it } from 'vitest';
import {
  BACKUP_FORMAT_VERSION,
  BackupError,
  createMemoryStore,
  validateBackup,
  type BackupData,
  type Store,
} from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { Quantity, UnitPrice, createHolding, createHoldingPrice } from '../../domain/investments';

let stores: Store[] = [];
afterEach(async () => {
  await Promise.all(stores.map((s) => s.close().catch(() => undefined)));
  stores = [];
});

async function store(): Promise<Store> {
  const s = await createMemoryStore();
  stores.push(s);
  return s;
}

/** A store with two investment accounts (one archived), a checking account, ledger facts and holdings. */
async function populated(): Promise<Store> {
  const s = await store();
  await s.accounts.create(createAccount({ id: 'chk', name: 'Checking', type: 'checking' }));
  await s.accounts.create(createAccount({ id: 'inv', name: 'Brokerage', type: 'investment' }));
  await s.accounts.create(createAccount({ id: 'ira', name: 'Old IRA', type: 'investment' }));
  await s.transactions.createTransfer([
    createTransaction({ id: 'o', accountId: 'chk', date: '2026-09-01', amount: Money.fromDecimalString('-1000.00'), kind: 'transfer', transferId: 'tr' }),
    createTransaction({ id: 'i', accountId: 'inv', date: '2026-09-01', amount: Money.fromDecimalString('1000.00'), kind: 'transfer', transferId: 'tr' }),
  ]);
  const h = (id: string, accountId: string, name: string, qty: string, symbol?: string) =>
    s.holdings.create(createHolding({ id, accountId, name, ...(symbol !== undefined ? { symbol } : {}), quantity: Quantity.fromDecimalString(qty), currency: 'USD' }));
  await h('h-vti', 'inv', 'Total market', '1.5', 'VTI');
  await h('h-bnd', 'inv', 'Bonds', '0');
  await h('h-old', 'ira', 'Legacy fund', '12.12345678', 'VTI');
  const p = (holdingId: string, date: string, value: string) =>
    s.holdingPrices.upsert(createHoldingPrice({ holdingId, date, price: UnitPrice.fromDecimalString(value, 'USD') }));
  await p('h-vti', '2026-09-02', '412.3');
  await p('h-vti', '2026-09-01', '400');
  await p('h-old', '2026-08-31', '0.000001');
  await s.accounts.archive('ira');
  return s;
}

function withoutCreated(b: BackupData): BackupData {
  const { created: _created, ...rest } = b;
  void _created;
  return rest as BackupData;
}

async function investmentSnapshot(s: Store): Promise<string> {
  const [holdings, prices, accounts, transactions] = await Promise.all([
    s.holdings.list(), s.holdingPrices.list(), s.accounts.list(), s.transactions.list(),
  ]);
  return JSON.stringify({
    holdings: holdings.map((h) => ({ ...h, quantity: h.quantity.toDecimalString() })),
    prices: prices.map((p) => ({ ...p, price: p.price.toDecimalString(), currency: p.price.currency })),
    accounts,
    transactions: transactions.map((t) => t.id),
  });
}

describe('backup format 3 — export', () => {
  it('exports holdings and prices as exact canonical strings in deterministic order', async () => {
    const s = await populated();
    const b = await s.backup.export();
    // Roadmap Stage 15/16 bumped the format to 4; plan category changes made it 5, repeating bills (issue 130) 6 and transaction notes and receipt photos 7 (additive).
    expect(BACKUP_FORMAT_VERSION).toBe(8);
    expect(b.formatVersion).toBe(8);
    expect(b.schemaVersion).toBe(12);
    expect(b.holdings).toEqual([
      { id: 'h-bnd', accountId: 'inv', name: 'Bonds', quantity: '0.00000000', currency: 'USD' },
      { id: 'h-old', accountId: 'ira', name: 'Legacy fund', symbol: 'VTI', quantity: '12.12345678', currency: 'USD' },
      { id: 'h-vti', accountId: 'inv', name: 'Total market', symbol: 'VTI', quantity: '1.50000000', currency: 'USD' },
    ]);
    expect(b.holdingPrices).toEqual([
      { holdingId: 'h-old', date: '2026-08-31', price: '0.000001', currency: 'USD' },
      { holdingId: 'h-vti', date: '2026-09-01', price: '400.000000', currency: 'USD' },
      { holdingId: 'h-vti', date: '2026-09-02', price: '412.300000', currency: 'USD' },
    ]);
    // No derived valuation is exported: only authoritative fields per record.
    for (const h of b.holdings ?? []) {
      expect(Object.keys(h).every((k) => ['id', 'accountId', 'name', 'symbol', 'quantity', 'currency'].includes(k))).toBe(true);
    }
    for (const p of b.holdingPrices ?? []) {
      expect(Object.keys(p).sort()).toEqual(['currency', 'date', 'holdingId', 'price']);
    }
  });
});

describe('backup format 3 — round trip', () => {
  it('restores holdings (incl. an archived account) and prices exactly; export → restore → export is identical', async () => {
    const source = await populated();
    const first = await source.backup.export();
    const target = await store();
    await target.backup.restoreJSON(JSON.stringify(first));
    const second = await target.backup.export();
    expect(withoutCreated(second)).toEqual(withoutCreated(first));
    expect(await investmentSnapshot(target)).toBe(await investmentSnapshot(source));
    expect((await target.accounts.get('ira'))?.archived).toBe(true);
    expect((await target.holdings.get('h-old'))?.quantity.scaled).toBe(1_212_345_678n);
  });

  it('restore replaces existing holdings rather than merging', async () => {
    const source = await store();
    await source.accounts.create(createAccount({ id: 'inv2', name: 'Other', type: 'investment' }));
    await source.holdings.create(createHolding({ id: 'only', accountId: 'inv2', name: 'Only', quantity: Quantity.fromDecimalString('1'), currency: 'USD' }));
    const payload = await source.backup.export();

    const target = await populated();
    await target.backup.restore(payload);
    expect((await target.holdings.list()).map((h) => h.id)).toEqual(['only']);
    expect(await target.holdingPrices.list()).toEqual([]);
  });
});

describe('backup format 3 — legacy formats', () => {
  it('a format 1 backup restores with holdings and prices empty', async () => {
    const s = await populated();
    await s.backup.restore({
      formatVersion: 1, schemaVersion: 2, currency: 'USD',
      accounts: [{ id: 'inv', name: 'Brokerage', type: 'investment', currency: 'USD' }],
      transactions: [], budgetAssignments: [],
    });
    expect(await s.holdings.list()).toEqual([]);
    expect(await s.holdingPrices.list()).toEqual([]);
    expect((await s.accounts.list()).map((a) => a.id)).toEqual(['inv']);
  });

  it('a format 2 backup (Stage 14 export shape) restores with holdings and prices empty', async () => {
    const s = await populated();
    const v2 = { ...(await s.backup.export()) } as Record<string, unknown>;
    delete v2.holdings;
    delete v2.holdingPrices;
    delete v2.planScenarios; // format 4 section; a Stage 14 export never had it
    delete v2.recurringItems; // format 6 section
    delete v2.attachments; // format 7 section
    delete v2.owedItems; // format 8 section
    v2.formatVersion = 2;
    v2.schemaVersion = 6;
    expect(() => validateBackup(v2)).not.toThrow();
    await s.backup.restore(v2);
    expect(await s.holdings.list()).toEqual([]);
    expect(await s.holdingPrices.list()).toEqual([]);
    expect((await s.transactions.list()).length).toBe(2);
    expect((await s.accounts.list()).length).toBe(3);
  });

  it('formats 1/2 carrying holdings are rejected rather than silently dropped', async () => {
    const s = await populated();
    const base = await s.backup.export();
    expect(() => validateBackup({ ...base, formatVersion: 2 })).toThrow(/cannot carry holdings/);
    expect(() => validateBackup({ ...base, formatVersion: 1, holdings: undefined, holdingPrices: [] })).toThrow(/cannot carry holdings/);
  });

  it('a format 3+ payload must carry both arrays; format 9 is unsupported', async () => {
    const s = await populated();
    const base = await s.backup.export();
    expect(() => validateBackup({ ...base, holdings: undefined })).toThrow(/requires holdings and holdingPrices/);
    expect(() => validateBackup({ ...base, holdingPrices: 'x' })).toThrow(/requires holdings and holdingPrices/);
    expect(() => validateBackup({ ...base, formatVersion: 9 })).toThrow(/unsupported backup format version 9; this build supports 8/);
  });
});

describe('backup format 3 — validation rejects malformed investment facts before any write', () => {
  const holdingBase = { id: 'hx', accountId: 'inv', name: 'X', quantity: '1.00000000', currency: 'USD' };
  const priceBase = { holdingId: 'h-vti', date: '2026-09-03', price: '1.000000', currency: 'USD' };

  const cases: { name: string; mutate: (b: Record<string, unknown>) => void; message: RegExp }[] = [
    { name: 'float quantity', mutate: (b) => { b.holdings = [{ ...holdingBase, quantity: 1.5 }]; }, message: /canonical 8-decimal/ },
    { name: 'non-canonical quantity', mutate: (b) => { b.holdings = [{ ...holdingBase, quantity: '1.5' }]; }, message: /canonical 8-decimal/ },
    { name: '9-decimal quantity', mutate: (b) => { b.holdings = [{ ...holdingBase, quantity: '1.000000001' }]; }, message: /canonical 8-decimal/ },
    { name: 'negative quantity', mutate: (b) => { b.holdings = [{ ...holdingBase, quantity: '-1.00000000' }]; }, message: /canonical 8-decimal/ },
    { name: 'quantity above i64', mutate: (b) => { b.holdings = [{ ...holdingBase, quantity: '92233720368.54775808' }]; }, message: /exceeds the maximum/ },
    { name: 'unknown account', mutate: (b) => { b.holdings = [{ ...holdingBase, accountId: 'ghost' }]; }, message: /unknown account 'ghost'/ },
    { name: 'non-investment account', mutate: (b) => { b.holdings = [{ ...holdingBase, accountId: 'chk' }]; }, message: /non-investment account 'chk'/ },
    { name: 'holding currency mismatch', mutate: (b) => { b.holdings = [{ ...holdingBase, currency: 'EUR' }]; }, message: /currency does not match its account/ },
    { name: 'duplicate holding id', mutate: (b) => { b.holdings = [holdingBase, holdingBase]; }, message: /duplicate holding id 'hx'/ },
    { name: 'empty symbol', mutate: (b) => { b.holdings = [{ ...holdingBase, symbol: '' }]; }, message: /symbol must be omitted/ },
    { name: 'empty name', mutate: (b) => { b.holdings = [{ ...holdingBase, name: '' }]; }, message: /name must be a non-empty string/ },
    { name: 'float price', mutate: (b) => { b.holdingPrices = [{ ...priceBase, price: 1 }]; }, message: /canonical 6-decimal/ },
    { name: '7-decimal price', mutate: (b) => { b.holdingPrices = [{ ...priceBase, price: '1.0000001' }]; }, message: /canonical 6-decimal/ },
    { name: 'negative price', mutate: (b) => { b.holdingPrices = [{ ...priceBase, price: '-1.000000' }]; }, message: /canonical 6-decimal/ },
    { name: 'price for unknown holding', mutate: (b) => { b.holdingPrices = [{ ...priceBase, holdingId: 'ghost' }]; }, message: /unknown holding 'ghost'/ },
    { name: 'invalid price date', mutate: (b) => { b.holdingPrices = [{ ...priceBase, date: '2026-02-30' }]; }, message: /invalid date/ },
    { name: 'price currency mismatch', mutate: (b) => { b.holdingPrices = [{ ...priceBase, currency: 'EUR' }]; }, message: /currency does not match the holding/ },
    { name: 'duplicate price observation', mutate: (b) => { b.holdingPrices = [priceBase, priceBase]; }, message: /duplicate price for holding 'h-vti'/ },
    {
      name: 'value overflow',
      mutate: (b) => {
        b.holdings = [{ ...holdingBase, quantity: '92233720368.00000000' }];
        b.holdingPrices = [{ ...priceBase, holdingId: 'hx', price: '9223372036854.000000' }];
      },
      message: /exceeds the maximum supported holding value/,
    },
  ];

  for (const c of cases) {
    it(`rejects ${c.name} and leaves the live store (holdings included) untouched`, async () => {
      const s = await populated();
      const before = await investmentSnapshot(s);
      const payload = JSON.parse(JSON.stringify(await s.backup.export())) as Record<string, unknown>;
      c.mutate(payload);
      expect(() => validateBackup(payload)).toThrow(BackupError);
      expect(() => validateBackup(payload)).toThrow(c.message);
      await expect(s.backup.restore(payload)).rejects.toBeInstanceOf(BackupError);
      expect(await investmentSnapshot(s)).toBe(before);
    });
  }
});

describe('backup format 3 — atomic restore', () => {
  it('a write-time failure rolls back and existing holdings/prices survive', async () => {
    const s = await populated();
    const before = await investmentSnapshot(s);
    // Passes validation (provenance transaction ids are not cross-checked) but fails
    // the categorization_provenance → transactions FK inside the restore transaction,
    // after holdings would already have been cleared.
    const dangling = {
      ...(await s.backup.export()),
      transactions: [],
      categories: [{ id: 'cat', name: 'Cat', archived: false }],
      categorizationRules: [],
      categorizationProvenance: [{ transactionId: 'missing', categoryId: 'cat', origin: 'manual' }],
      importBatches: [],
      importRows: [],
    };
    expect(() => validateBackup(dangling)).not.toThrow();
    await expect(s.backup.restore(dangling)).rejects.toThrow();
    expect(await investmentSnapshot(s)).toBe(before);
    expect((await s.holdingPrices.list()).length).toBe(3);
  });
});
