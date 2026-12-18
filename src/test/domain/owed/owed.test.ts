import { describe, expect, it } from 'vitest';
import { Money } from '../../../domain/money/money';
import { compareOwed, createOwedItem, reminderTime, reopen, settle, InvalidOwedItemError, type CreateOwedItemInput } from '../../../domain/owed';

const sgd = (s: string): Money => Money.fromDecimalString(s, 'SGD');
const item = (over: Partial<CreateOwedItemInput> = {}) => createOwedItem({
  id: 'o1', person: '  Sam ', direction: 'owed_to_me', amount: sgd('20'), createdOn: '2026-12-18', ...over,
});

describe('money owed items', () => {
  it('trims the name and note, and drops an empty note', () => {
    const a = item({ note: '  Dinner  ' });
    expect(a.person).toBe('Sam');
    expect(a.note).toBe('Dinner');
    expect('note' in item({ note: '   ' })).toBe(false);
  });

  it('needs a name, a direction and an amount above zero', () => {
    expect(() => item({ person: ' ' })).toThrow(InvalidOwedItemError);
    expect(() => item({ person: 'x'.repeat(81) })).toThrow(/at most 80/);
    expect(() => item({ direction: 'sideways' as never })).toThrow(/direction/);
    expect(() => item({ amount: sgd('0') })).toThrow(/more than zero/);
    expect(() => item({ amount: sgd('-5') })).toThrow(/more than zero/);
    expect(() => item({ note: 'n'.repeat(201) })).toThrow(/at most 200/);
    expect(() => item({ createdOn: '2026-02-30' })).toThrow();
  });

  it('takes a reminder as a real date and a 24-hour time to the minute', () => {
    expect(item({ remindAt: '2026-12-25T09:00' }).remindAt).toBe('2026-12-25T09:00');
    expect(reminderTime('2026-12-31T23:59')).toBe('2026-12-31T23:59');
    for (const bad of ['2026-12-25', '2026-12-25T24:00', '2026-12-25T9:00', '2026-02-30T09:00', '2026-12-25T09:00:00']) {
      expect(() => reminderTime(bad), bad).toThrow(InvalidOwedItemError);
    }
  });

  it('settles with or without a linked transaction, and opens again', () => {
    const settled = settle(item({ remindAt: '2026-12-25T09:00' }), '2026-12-20', 'txn-1');
    expect(settled.settledOn).toBe('2026-12-20');
    expect(settled.settledTransactionId).toBe('txn-1');
    expect(settled.remindAt).toBe('2026-12-25T09:00');
    expect('settledTransactionId' in settle(item(), '2026-12-20')).toBe(false);
    const open = reopen(settled);
    expect(open.settledOn).toBeUndefined();
    expect(open.settledTransactionId).toBeUndefined();
    expect(() => item({ settledTransactionId: 'txn-1' })).toThrow(/only a settled item/);
  });

  it('lists open items by soonest reminder (none last), then settled newest first', () => {
    const items = [
      item({ id: 'none', createdOn: '2026-12-01' }),
      item({ id: 'late', remindAt: '2026-12-30T09:00' }),
      item({ id: 'soon', remindAt: '2026-12-19T18:30' }),
      item({ id: 'old-settled', settledOn: '2026-12-02' }),
      item({ id: 'new-settled', settledOn: '2026-12-10' }),
      item({ id: 'none-later', createdOn: '2026-12-05' }),
    ];
    expect([...items].sort(compareOwed).map((i) => i.id)).toEqual(['soon', 'late', 'none', 'none-later', 'new-settled', 'old-settled']);
  });
});
