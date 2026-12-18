import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCategory } from '../../domain/categorization/category';
import { createCategorizationRule } from '../../domain/categorization/rule';
import { createAccount } from '../../domain/ledger/account';
import { calendarDate } from '../../domain/ledger/calendar-date';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money';
import {
  fillMissingFromReceipt,
  findReceiptDuplicatesInStore,
  saveReceiptTransaction,
  suggestReceiptCategory,
} from '../../app/transactions/receipt-commands';
import { createMemoryStore, type Store } from '../../store';

const usd = (value: string): Money => Money.fromDecimalString(value, 'USD');
let store: Store;

beforeEach(async () => {
  store = await createMemoryStore();
  await store.accounts.create(createAccount({ id: 'card', name: 'Card', type: 'credit' }));
  await store.categories.create(createCategory({ id: 'groceries', name: 'Groceries' }));
  await store.categories.create(createCategory({ id: 'food', name: 'Food' }));
  await store.categorizationRules.create(createCategorizationRule({ id: 'rule-grocer', payeePattern: 'grocer', categoryId: 'groceries', order: 1 }));
});
afterEach(async () => { await store.close(); });

describe('receipt commands', () => {
  it('suggests a category from the person\'s own rules', async () => {
    expect(await suggestReceiptCategory(store, 'Corner GROCER Ltd')).toEqual({ categoryId: 'groceries', ruleId: 'rule-grocer', rulePattern: 'grocer' });
    expect(await suggestReceiptCategory(store, 'Hardware Store')).toBeUndefined();
    expect(await suggestReceiptCategory(store, undefined)).toBeUndefined();
  });

  it('saves the reviewed receipt and records that the rule chose its category', async () => {
    const saved = await saveReceiptTransaction(store, {
      accountId: 'card', date: '2026-05-01', amount: usd('-62.10'), kind: 'expense', status: 'cleared', categoryId: 'groceries', memo: 'Corner Grocer',
    }, { categoryId: 'groceries', ruleId: 'rule-grocer', rulePattern: 'grocer' });
    expect(await store.transactions.get(saved.id)).toMatchObject({ memo: 'Corner Grocer', categoryId: 'groceries', status: 'cleared' });
    expect(await store.categorizationProvenance.get(saved.id)).toMatchObject({ origin: 'rule', ruleId: 'rule-grocer' });
  });

  it('keeps a note with the saved receipt, and none when the note is blank', async () => {
    const withNote = await saveReceiptTransaction(store, {
      accountId: 'card', date: '2026-05-01', amount: usd('-5.00'), kind: 'expense', status: 'cleared', memo: 'Cafe',
    }, undefined, '  Team coffee  ');
    expect(await store.transactionAttachments.get(withNote.id)).toMatchObject({ note: 'Team coffee' });
    const blank = await saveReceiptTransaction(store, {
      accountId: 'card', date: '2026-05-01', amount: usd('-5.00'), kind: 'expense', status: 'cleared', memo: 'Cafe',
    }, undefined, '   ');
    expect(await store.transactionAttachments.get(blank.id)).toBeUndefined();
  });

  it('records a category the person changed as their own decision', async () => {
    const saved = await saveReceiptTransaction(store, {
      accountId: 'card', date: '2026-05-01', amount: usd('-62.10'), kind: 'expense', status: 'cleared', categoryId: 'food', memo: 'Corner Grocer',
    }, { categoryId: 'groceries', ruleId: 'rule-grocer', rulePattern: 'grocer' });
    expect(await store.categorizationProvenance.get(saved.id)).toMatchObject({ origin: 'manual', categoryId: 'food' });
  });

  it('finds the bank line posted after the purchase', async () => {
    await store.transactions.create(createTransaction({ id: 'bank', accountId: 'card', date: '2026-05-03', amount: usd('-62.10'), kind: 'expense', memo: 'CARD 1234' }));
    const found = await findReceiptDuplicatesInStore(store, { accountId: 'card', date: calendarDate('2026-05-01'), amount: usd('-62.10') });
    expect(found.map((t) => t.id)).toEqual(['bank']);
  });

  it('fills only the empty fields of an existing transaction', async () => {
    await store.transactions.create(createTransaction({ id: 'bank', accountId: 'card', date: '2026-05-03', amount: usd('-62.10'), kind: 'expense', memo: 'CARD 1234' }));
    const filled = await fillMissingFromReceipt(store, 'bank', { memo: 'Corner Grocer', categoryId: 'groceries' }, { categoryId: 'groceries', ruleId: 'rule-grocer', rulePattern: 'grocer' });
    expect(filled).toMatchObject({ memo: 'CARD 1234', categoryId: 'groceries' });
    expect(await store.transactions.get('bank')).toMatchObject({ memo: 'CARD 1234', categoryId: 'groceries' });
    expect(await store.categorizationProvenance.get('bank')).toMatchObject({ origin: 'rule' });
    expect(await fillMissingFromReceipt(store, 'bank', { memo: 'Corner Grocer', categoryId: 'groceries' })).toBeUndefined();
  });
});
