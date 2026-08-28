import { describe, it, expect } from 'vitest';
import { createAccount } from '../../../domain/ledger/account';
import { InvalidAccountError } from '../../../domain/ledger/errors';
import { InvalidMoneyError } from '../../../domain/money/errors';

describe('createAccount', () => {
  it('builds a minimal USD account', () => {
    const acct = createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' });
    expect(acct).toEqual({
      id: 'acc-checking',
      name: 'Checking',
      type: 'checking',
      currency: 'USD',
    });
  });

  it('preserves an explicit currency code', () => {
    expect(createAccount({ id: 'a', name: 'A', type: 'savings', currency: 'EUR' }).currency).toBe(
      'EUR',
    );
  });

  it('accepts every account type', () => {
    for (const type of ['checking', 'savings', 'credit', 'cash', 'investment', 'liability'] as const) {
      expect(createAccount({ id: type, name: type, type }).type).toBe(type);
    }
  });

  it('rejects an empty id or name', () => {
    expect(() => createAccount({ id: '', name: 'A', type: 'checking' })).toThrow(InvalidAccountError);
    expect(() => createAccount({ id: 'a', name: '', type: 'checking' })).toThrow(InvalidAccountError);
  });

  it('rejects an unknown account type', () => {
    // @ts-expect-error intentionally invalid type
    expect(() => createAccount({ id: 'a', name: 'A', type: 'cash-money' })).toThrow(
      InvalidAccountError,
    );
  });

  it('rejects an invalid currency code', () => {
    expect(() => createAccount({ id: 'a', name: 'A', type: 'checking', currency: 'usd' })).toThrow(
      InvalidMoneyError,
    );
    expect(() => createAccount({ id: 'a', name: 'A', type: 'checking', currency: 'USD1' })).toThrow(
      InvalidMoneyError,
    );
  });
});