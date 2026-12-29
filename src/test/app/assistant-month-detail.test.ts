// The assistant's month in detail and the changes it may propose (owner decision, 2026-12-29).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { month } from '../../domain/budget/month';
import { createCategory } from '../../domain/categorization/category';
import { createTransaction, type Transaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { addProposed, moveToCategory, undoAdd, undoMove } from '../../app/assistant/changes';
import { buildDataSlice, dataSliceJson } from '../../app/assistant/data-slice';
import { answerLocally } from '../../app/assistant/engine';
import { buildMonthDetail } from '../../app/assistant/month-detail';
import { parseReply, type AssistantProposal, type ProposalContext } from '../../app/assistant/proposals';
import { loadOverview } from '../../app/overview/query';
import { seedPortfolio } from '../../app/store/seed-portfolio';
import { createMemoryStore, type Store } from '../../store';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
const tx = (id: string, date: string, amount: string, extra: Partial<Parameters<typeof createTransaction>[0]> = {}): Transaction =>
  createTransaction({ id, accountId: 'a', date, amount: usd(amount), kind: 'expense', memo: 'Shop', ...extra });

const categories = [createCategory({ id: 'dining', name: 'Dining' }), createCategory({ id: 'transport', name: 'Transport' }), createCategory({ id: 'old', name: 'Old', archived: true })];

describe('buildMonthDetail', () => {
  const rows = [
    tx('big', '2026-12-03', '-120.00', { memo: 'Din Tai Fung', categoryId: 'dining' }),
    tx('small', '2026-12-04', '-9.45', { memo: '  din tai  FUNG ', categoryId: 'dining' }),
    tx('grab1', '2026-12-05', '-15.00', { memo: 'Grab' }),
    tx('grab2', '2026-12-06', '-15.00', { memo: 'GRAB' }),
    tx('pending', '2026-12-07', '-500.00', { status: 'pending' }),
    tx('refund', '2026-12-08', '30.00'),
    tx('income', '2026-12-01', '4000.00', { kind: 'income' }),
    tx('nov', '2026-11-30', '-999.00'),
    createTransaction({ id: 'tr', accountId: 'a', date: '2026-12-09', amount: usd('-800'), kind: 'transfer', transferId: 'x' }),
    createTransaction({ id: 'blank', accountId: 'a', date: '2026-12-10', amount: usd('-40.00'), kind: 'expense' }),
  ];
  const detail = buildMonthDetail(rows, categories, month('2026-12'), 'USD');

  it('lists only cleared spends in the month, largest first, with short references', () => {
    expect(detail.biggest.map((s) => [s.ref, s.transactionId])).toEqual([['t1', 'big'], ['t2', 'blank'], ['t3', 'grab2'], ['t4', 'grab1'], ['t5', 'small']]);
    expect(detail.biggest[0]).toMatchObject({ shop: 'Din Tai Fung', category: 'Dining', date: '2026-12-03' });
    expect(detail.biggest[0]!.amount.toDecimalString()).toBe('120.00');
    expect(detail.biggest[1]).toMatchObject({ shop: 'No description', category: 'Uncategorized' });
    expect(detail.spendCount).toBe(5);
  });

  it('adds up shops whose descriptions differ only in case and spacing, named as their largest (then newest) spend', () => {
    expect(detail.shops.map((s) => [s.shop, s.count, s.total.toDecimalString()])).toEqual([['Din Tai Fung', 2, '129.45'], ['GRAB', 2, '30.00']]);
  });
});

describe('parseReply', () => {
  const rows = [
    tx('a1', '2026-12-03', '-120.00', { memo: 'Din Tai Fung', categoryId: 'dining' }),
    tx('g1', '2026-12-05', '-15.00', { memo: 'Grab' }),
    tx('g2', '2026-12-06', '-15.00', { memo: 'grab ' }),
    tx('g-nov', '2026-11-06', '-15.00', { memo: 'Grab' }),
    tx('split', '2026-12-07', '-20.00', { memo: 'Grab', splits: [{ categoryId: 'dining', amount: usd('-20.00') }] }),
  ];
  const ctx: ProposalContext = {
    detail: buildMonthDetail(rows, categories, month('2026-12'), 'USD'),
    transactions: rows,
    categories,
    month: month('2026-12'),
    currency: 'USD',
  };
  const block = (json: string): string => `Here you go.\n\n\`\`\`meridian-changes\n${json}\n\`\`\``;

  it('leaves a reply without a changes block as prose', () => {
    expect(parseReply('Just words.', ctx)).toEqual({ prose: 'Just words.', proposals: [], dropped: 0 });
  });

  it('takes the block out of the prose and resolves a move by shop within the month only', () => {
    const parsed = parseReply(block('{"changes":[{"type":"recategorise","shop":"GRAB","category":"transport"}]}'), ctx);
    expect(parsed.prose).toBe('Here you go.');
    expect(parsed.dropped).toBe(0);
    const p = parsed.proposals[0] as Extract<AssistantProposal, { kind: 'recategorise' }>;
    expect(p).toMatchObject({ kind: 'recategorise', categoryId: 'transport', categoryName: 'Transport' });
    // November's Grab and the split purchase are not touched.
    expect(p.rows.map((r) => r.transactionId).sort()).toEqual(['g1', 'g2']);
  });

  it('resolves a move by reference and skips rows already in that category', () => {
    const ref = ctx.detail.biggest.find((s) => s.transactionId === 'g1')!.ref;
    const parsed = parseReply(block(`{"changes":[{"type":"recategorise","refs":["t1","${ref}"],"category":"Dining"}]}`), ctx);
    const p = parsed.proposals[0] as Extract<AssistantProposal, { kind: 'recategorise' }>;
    expect(p.rows.map((r) => r.transactionId)).toEqual(['g1']);
  });

  it('drops unknown or archived categories, unknown references, bad amounts and bad dates, and never creates anything', () => {
    const parsed = parseReply(block(JSON.stringify({ changes: [
      { type: 'recategorise', refs: ['t1'], category: 'Holidays' },
      { type: 'recategorise', refs: ['t1'], category: 'Old' },
      { type: 'recategorise', refs: ['t99'], category: 'Transport' },
      { type: 'add', date: '2026-12-28', amount: '-5', shop: 'Kopi', category: 'Dining' },
      { type: 'add', date: '2026-13-40', amount: '5.00', shop: 'Kopi', category: 'Dining' },
      { type: 'add', date: '2026-12-28', amount: '5.001', shop: 'Kopi', category: 'Dining' },
      { type: 'delete', id: 'a1' },
    ] })), ctx);
    expect(parsed.proposals).toEqual([]);
    expect(parsed.dropped).toBe(7);
  });

  it('resolves an add with an exact amount', () => {
    const parsed = parseReply(block('{"changes":[{"type":"add","date":"2026-12-28","amount":"12.50","direction":"out","shop":"Kopi & Toast","category":"Dining"}]}'), ctx);
    const p = parsed.proposals[0] as Extract<AssistantProposal, { kind: 'add' }>;
    expect(p).toMatchObject({ kind: 'add', date: '2026-12-28', direction: 'out', shop: 'Kopi & Toast', categoryId: 'dining' });
    expect(p.amount.equals(usd('12.50'))).toBe(true);
  });

  it('reads at most five changes, and treats a broken block as dropped', () => {
    const many = Array.from({ length: 7 }, () => ({ type: 'add', date: '2026-12-28', amount: '1.00', shop: 'X', category: 'Dining' }));
    expect(parseReply(block(JSON.stringify({ changes: many })), ctx)).toMatchObject({ dropped: 2 });
    expect(parseReply(block('{not json'), ctx)).toEqual({ prose: 'Here you go.', proposals: [], dropped: 1 });
  });
});

describe('with the seeded ledger', () => {
  let store: Store;
  beforeEach(async () => {
    store = await createMemoryStore();
    await seedPortfolio(store);
  });
  afterEach(async () => { await store.close(); });

  async function detailFor(m: string) {
    const [model, transactions, cats] = await Promise.all([loadOverview(store, m), store.transactions.list(), store.categories.list()]);
    return { model, detail: buildMonthDetail(transactions, cats, model.month, model.currency) };
  }

  it('sends the biggest spends by reference, never account names or transaction ids', async () => {
    const { model, detail } = await detailFor('2026-09');
    const json = dataSliceJson(buildDataSlice(model, detail));
    const slice = JSON.parse(json) as { biggestSpends: { ref: string; shop: string; amount: string; category: string }[]; categories: string[] };
    expect(slice.biggestSpends[0]).toEqual({ ref: 't1', date: '2026-09-02', shop: 'Seed portfolio rent', amount: '2000.00', category: 'Rent' });
    expect(slice.categories).toEqual(['Dining', 'Groceries', 'Rent', 'Salary', 'Utilities']);
    expect(json).not.toContain('Everyday Checking');
    expect(json).not.toContain('Rewards Card');
    expect(json).not.toContain('p-2026-09');
  });

  it('lists the biggest spends under a built-in spending answer', async () => {
    const { model, detail } = await detailFor('2026-09');
    const reply = answerLocally('Where did my money go this month?', model, detail);
    expect(reply.list?.items.map((i) => i.name)).toEqual(['Seed portfolio rent', 'Seed portfolio groceries', 'Seed portfolio dining', 'Seed portfolio utilities']);
    expect(reply.list?.source).toBe('From 4 spends');
    expect(reply.text.join(' ')).toContain('Most went to Seed portfolio rent $2,000.00');
    // A category question keeps its own answer.
    expect(answerLocally('How much did I spend on Dining?', model, detail).list).toBeUndefined();
  });

  it('moves rows with manual provenance in one write, and undo puts category and provenance back', async () => {
    const before = await store.categorizationProvenance.get('p-2026-09-dining');
    const snapshot = await moveToCategory(store, ['p-2026-09-dining', 'p-2026-09-groceries'], 'utilities');
    expect((await store.transactions.get('p-2026-09-dining'))?.categoryId).toBe('utilities');
    expect((await store.categorizationProvenance.get('p-2026-09-dining'))?.origin).toBe('manual');
    await undoMove(store, snapshot);
    expect((await store.transactions.get('p-2026-09-dining'))?.categoryId).toBe('dining');
    expect((await store.transactions.get('p-2026-09-groceries'))?.categoryId).toBe('groceries');
    expect(await store.categorizationProvenance.get('p-2026-09-dining')).toEqual(before);
  });

  it('changes nothing when one row cannot be moved, and refuses to undo over a later edit', async () => {
    await expect(moveToCategory(store, ['p-2026-09-dining', 'p-2026-09-card-out'], 'utilities')).rejects.toThrow('Nothing was changed');
    expect((await store.transactions.get('p-2026-09-dining'))?.categoryId).toBe('dining');
    const snapshot = await moveToCategory(store, ['p-2026-09-dining'], 'utilities');
    const moved = (await store.transactions.get('p-2026-09-dining'))!;
    await store.transactions.update({ ...moved, categoryId: 'rent' });
    await expect(undoMove(store, snapshot)).rejects.toThrow('nothing was undone');
    expect((await store.transactions.get('p-2026-09-dining'))?.categoryId).toBe('rent');
  });

  it('adds a proposed spend as a cleared expense with its category, and undo removes it', async () => {
    const proposal: Extract<AssistantProposal, { kind: 'add' }> = { kind: 'add', id: 'p', date: '2026-09-28', amount: usd('12.50'), direction: 'out', shop: 'Kopi & Toast', categoryId: 'dining', categoryName: 'Dining' };
    const added = await addProposed(store, proposal, 'p-card');
    const stored = await store.transactions.get(added.id);
    expect(stored).toMatchObject({ accountId: 'p-card', kind: 'expense', status: 'cleared', categoryId: 'dining', memo: 'Kopi & Toast', date: '2026-09-28' });
    expect(stored?.amount.equals(usd('-12.50'))).toBe(true);
    expect((await store.categorizationProvenance.get(added.id))?.origin).toBe('manual');
    await undoAdd(store, added);
    expect(await store.transactions.get(added.id)).toBeUndefined();
  });
});
