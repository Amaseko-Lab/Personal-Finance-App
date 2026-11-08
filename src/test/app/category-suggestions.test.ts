import { describe, expect, it } from 'vitest';
import { AiProviderError, type FetchLike } from '../../ai';
import {
  buildSuggestionRequest,
  MAX_SUGGESTION_ROWS,
  parseSuggestions,
  suggestCategories,
} from '../../app/transactions/category-suggestions';
import { archiveCategory, createCategory } from '../../domain/categorization/category';
import { createTransaction, type Transaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money';

const usd = (value: string): Money => Money.fromDecimalString(value, 'USD');
const groceries = createCategory({ id: 'cat-groceries', name: 'Groceries' });
const salary = createCategory({ id: 'cat-salary', name: 'Salary' });
const old = archiveCategory(createCategory({ id: 'cat-old', name: 'Old stuff' }));
const categories = [groceries, salary, old];

function expense(id: string, memo: string | undefined, amount = '-12.34'): Transaction {
  return createTransaction({ id, accountId: 'acct-secret-name', date: '2026-11-01', amount: usd(amount), kind: 'expense', ...(memo !== undefined ? { memo } : {}) });
}

describe('building the suggestion request', () => {
  it('sends only the description, money in or out, and active category names', () => {
    const pay = createTransaction({ id: 'pay', accountId: 'acct-secret-name', date: '2026-11-01', amount: usd('2500.00'), kind: 'income', memo: 'ACME PAYROLL' });
    const request = buildSuggestionRequest([expense('t1', ' FairPrice '), pay], categories);
    expect(request.rows.map((t) => t.id)).toEqual(['t1', 'pay']);
    expect(JSON.parse(request.input.context)).toEqual({
      categories: ['Groceries', 'Salary'],
      transactions: [{ n: 1, text: 'FairPrice', direction: 'out' }, { n: 2, text: 'ACME PAYROLL', direction: 'in' }],
    });
    // No ids, amounts, dates or account names leave the device.
    for (const secret of ['t1', 'pay', 'acct-secret-name', '12.34', '2500', '2026-11-01', 'cat-groceries', 'Old stuff']) {
      expect(request.input.context).not.toContain(secret);
    }
  });

  it('leaves out rows a single category cannot go on, and rows with no description', () => {
    const transfer = createTransaction({ id: 'tr', accountId: 'a', date: '2026-11-01', amount: usd('-5.00'), kind: 'transfer', transferId: 'x', memo: 'To savings' });
    const split = createTransaction({ id: 'sp', accountId: 'a', date: '2026-11-01', amount: usd('-5.00'), kind: 'expense', memo: 'Mixed',
      splits: [{ amount: usd('-5.00'), categoryId: 'cat-groceries' }] });
    const otherLeg = createTransaction({ id: 'tr2', accountId: 'b', date: '2026-11-01', amount: usd('5.00'), kind: 'transfer', transferId: 'x', memo: 'To savings' });
    const request = buildSuggestionRequest([expense('t1', 'Shop'), expense('blank', '  '), expense('none', undefined), transfer, otherLeg, split], categories);
    expect(request.rows.map((t) => t.id)).toEqual(['t1']);
    expect(request.skipped).toBe(4);
    expect(request.overLimit).toBe(0);
  });

  it(`sends at most ${MAX_SUGGESTION_ROWS} rows`, () => {
    const many = Array.from({ length: MAX_SUGGESTION_ROWS + 3 }, (_, i) => expense(`t${i}`, `Shop ${i}`));
    const request = buildSuggestionRequest(many, categories);
    expect(request.rows).toHaveLength(MAX_SUGGESTION_ROWS);
    expect(request.overLimit).toBe(3);
  });
});

describe('reading the reply', () => {
  it('maps row numbers to existing active categories, ignoring case and surrounding text', () => {
    const reply = 'Here you go:\n```json\n{"suggestions":[{"n":1,"category":"groceries"},{"n":2,"category":"Salary"}]}\n```';
    expect([...parseSuggestions(reply, 2, categories)]).toEqual([[1, 'cat-groceries'], [2, 'cat-salary']]);
  });

  it('drops unknown, archived, null, out-of-range, repeated and malformed entries', () => {
    const reply = JSON.stringify({ suggestions: [
      { n: 1, category: 'Groceries' },
      { n: 1, category: 'Salary' },
      { n: 2, category: 'Restaurants' },
      { n: 3, category: 'Old stuff' },
      { n: 4, category: null },
      { n: 9, category: 'Groceries' },
      { n: 1.5, category: 'Groceries' },
      { n: '5', category: 'Groceries' },
      'nonsense',
      null,
    ] });
    expect([...parseSuggestions(reply, 5, categories)]).toEqual([[1, 'cat-groceries']]);
  });

  it('drops a name two active categories share', () => {
    const twin = createCategory({ id: 'cat-groceries-2', name: 'groceries' });
    expect(parseSuggestions('{"suggestions":[{"n":1,"category":"Groceries"}]}', 1, [groceries, twin]).size).toBe(0);
  });

  it('rejects a reply that is not the expected JSON', () => {
    for (const reply of ['Sorry, I cannot help.', '{"suggestions": "Groceries"}', '{"suggestions":[', '[]']) {
      expect(() => parseSuggestions(reply, 1, categories)).toThrow(AiProviderError);
    }
  });
});

describe('asking the provider', () => {
  it('sends the request and returns transaction id to category id', async () => {
    const bodies: string[] = [];
    const fetch: FetchLike = async (_url, init) => {
      bodies.push(String(init?.body));
      return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '{"suggestions":[{"n":2,"category":"Groceries"}]}' } }] }), { status: 200 });
    };
    const request = buildSuggestionRequest([expense('t1', 'Bus'), expense('t2', 'FairPrice')], categories);
    const found = await suggestCategories({ provider: 'openrouter', model: { id: 'acme/m', label: 'Acme', readsPdf: false, structuredOutput: true }, apiKey: 'k', request, categories }, { fetch });
    expect([...found]).toEqual([['t2', 'cat-groceries']]);
    expect(bodies[0]).toContain('FairPrice');
    expect(bodies[0]).not.toContain('acct-secret-name');
  });
});
