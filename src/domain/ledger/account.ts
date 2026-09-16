import type { CurrencyCode } from '../money/currency';
import { assertValidCurrency } from '../money/currency';
import { InvalidAccountError } from './errors';

/**
 * The smallest Account model the Stage 1B ledger needs: identity, a display
 * name, an account **type**, and a **currency**.
 *
 * We deliberately omit UI metadata (colors, sort hints) and derived values
 * (balances) — balances are always derived by the `Ledger`, never stored on the
 * account. The **opening / starting balance** is *not* a field here; it enters
 * the ledger as an explicit opening-balance transaction (see the ledger model),
 * which keeps every cent auditable through the transaction set alone.
 *
 * Account currency must be compatible with `Money`. The MVP is single-currency,
 * so cross-currency transactions are not supported; the `Ledger` rejects a
 * transaction whose currency differs from its account's currency, and rejects a
 * ledger that aggregates accounts in different currencies.
 */
export type AccountType =
  | 'checking'
  | 'savings'
  | 'credit'
  | 'cash'
  | 'investment'
  | 'liability';

const ACCOUNT_TYPES: readonly AccountType[] = [
  'checking',
  'savings',
  'credit',
  'cash',
  'investment',
  'liability',
];

export interface Account {
  readonly id: string;
  readonly name: string;
  readonly type: AccountType;
  readonly currency: CurrencyCode;
  readonly archived?: boolean;
}

export interface CreateAccountInput {
  readonly id: string;
  readonly name: string;
  readonly type: AccountType;
  readonly currency?: CurrencyCode;
  readonly archived?: boolean;
}

/**
 * Constructs an {@link Account}, validating the id/name are non-empty, the type
 * is known, and the currency is a valid ISO 4217 code. Throws
 * {@link InvalidAccountError} (and the money module's `InvalidMoneyError` for a
 * bad currency) rather than coercing.
 */
export function createAccount(input: CreateAccountInput): Account {
  if (!input.id || !input.name) {
    throw new InvalidAccountError('an account requires a non-empty id and name');
  }
  if (!ACCOUNT_TYPES.includes(input.type)) {
    throw new InvalidAccountError(`invalid account type '${input.type}'`);
  }
  const currency = input.currency ?? 'USD';
  assertValidCurrency(currency); // throws InvalidMoneyError on a bad code
  const archived = input.archived ?? false;
  if (typeof archived !== 'boolean') {
    throw new InvalidAccountError(`account '${input.id}' archived flag must be a boolean`);
  }
  return { id: input.id, name: input.name, type: input.type, currency, ...(archived ? { archived: true } : {}) };
}

export function archiveAccount(account: Account): Account {
  return { ...account, archived: true };
}

export function restoreAccount(account: Account): Account {
  return { ...account, archived: false };
}