import { describe, expect, it } from 'vitest';
import { calendarDate } from '../../domain/ledger/calendar-date';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money';
import { fillMissingDetails, findReceiptDuplicates } from '../../receipts';

const usd = (value: string): Money => Money.fromDecimalString(value, 'USD');
const tx = (id: string, date: string, amount: string, extra: Partial<{ accountId: string; memo: string; categoryId: string }> = {}) =>
  createTransaction({ id, accountId: extra.accountId ?? 'card', date, amount: usd(amount), kind: 'expense', ...(extra.memo !== undefined ? { memo: extra.memo } : {}), ...(extra.categoryId !== undefined ? { categoryId: extra.categoryId } : {}) });

describe('receipt duplicates', () => {
  const ledger = [
    tx('same-day', '2026-05-01', '-62.10'),
    tx('posted-later', '2026-05-04', '-62.10'),
    tx('too-late', '2026-05-05', '-62.10'),
    tx('other-account', '2026-05-01', '-62.10', { accountId: 'checking' }),
    tx('other-amount', '2026-05-01', '-62.11'),
  ];

  it('finds the same account and exact amount within three days, closest first', () => {
    const found = findReceiptDuplicates(ledger, { accountId: 'card', date: calendarDate('2026-05-01'), amount: usd('-62.10') });
    expect(found.map((t) => t.id)).toEqual(['same-day', 'posted-later']);
  });

  it('finds nothing when no transaction is close enough', () => {
    expect(findReceiptDuplicates(ledger, { accountId: 'card', date: calendarDate('2026-04-20'), amount: usd('-62.10') })).toEqual([]);
  });
});

describe('filling in missing details', () => {
  it('fills only empty fields', () => {
    const bare = tx('bank', '2026-05-04', '-62.10');
    const filled = fillMissingDetails(bare, { memo: 'Corner Grocer', categoryId: 'groceries' });
    expect(filled).toMatchObject({ id: 'bank', memo: 'Corner Grocer', categoryId: 'groceries' });
    expect(filled!.amount.equals(bare.amount)).toBe(true);
  });

  it('never overwrites a memo or category the transaction already has', () => {
    const kept = tx('bank', '2026-05-04', '-62.10', { memo: 'CARD 1234 GROCER', categoryId: 'food' });
    expect(fillMissingDetails(kept, { memo: 'Corner Grocer', categoryId: 'groceries' })).toBeUndefined();
    const half = tx('bank', '2026-05-04', '-62.10', { memo: 'CARD 1234 GROCER' });
    expect(fillMissingDetails(half, { memo: 'Corner Grocer', categoryId: 'groceries' })).toMatchObject({ memo: 'CARD 1234 GROCER', categoryId: 'groceries' });
  });

  it('never fills a transfer leg', () => {
    const transfer = createTransaction({ id: 't', accountId: 'card', date: '2026-05-04', amount: usd('-62.10'), kind: 'transfer', transferId: 'x' });
    expect(fillMissingDetails(transfer, { categoryId: 'groceries' })).toBeUndefined();
    // A transfer leg's memo is shared with its pair, so it is not filled here either.
    expect(fillMissingDetails(transfer, { memo: 'Grocer' })).toBeUndefined();
  });
});
