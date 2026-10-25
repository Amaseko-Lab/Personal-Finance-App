/**
 * First-account setup.
 *
 * The ledger is account-relative: a transaction must reference an account, so
 * an empty database has nothing to book against. This is the minimum honest
 * path from "no data" to "can record a transaction" — it creates one account
 * and nothing else. Full account management is a later stage.
 */

import { useState, type ReactElement } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { createAccount, type AccountType } from '../../domain/ledger/account';
import { DEFAULT_CURRENCY, TWO_DECIMAL_CURRENCIES } from '../../domain/money/currency';
import { Button, EmptyState, SelectField, TextField } from '../../components/ui';
import type { Store } from '../../store';
import { ACCOUNT_TYPE_OPTIONS } from '../format/account-types';
import { FirstRunWelcome } from './FirstRunWelcome';

const CURRENCY_OPTIONS = TWO_DECIMAL_CURRENCIES.map((currency) => ({ value: currency, label: currency }));

function newAccountId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `acc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function AccountSetup({
  store,
  onCreated,
}: {
  readonly store: Store;
  readonly onCreated: () => Promise<void>;
}): ReactElement {
  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>('checking');
  const [currency, setCurrency] = useState(DEFAULT_CURRENCY);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const setup = params.get('setup');
  const importing = setup === 'import';

  async function handleSubmit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (name.trim() === '') {
      setError('Give the account a name.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const account = createAccount({
        id: newAccountId(),
        name: name.trim(),
        type,
        currency,
      });
      await store.accounts.create(account);
      if (importing) void navigate('/transactions', { replace: true, state: { importTransactions: true } });
      await onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  if (setup !== 'account' && !importing) return <FirstRunWelcome />;

  return (
    <EmptyState
      title="Add your first account"
      guidance={importing
        ? 'First, name the account this statement belongs to. Then choose a CSV, OFX, QFX or QIF file to review on this device before importing.'
        : 'Transactions belong to an account. Create one to start recording — you can add more later.'}
      action={
        <form
          className="txn-firstrun"
          aria-label="Add your first account"
          onSubmit={(e) => void handleSubmit(e)}
          noValidate={true}
        >
          <TextField
            label="Account name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Everyday Checking"
            autoComplete="off"
          />
          <SelectField
            label="Type"
            value={type}
            onChange={(e) => setType(e.target.value as AccountType)}
            options={ACCOUNT_TYPE_OPTIONS}
          />
          <SelectField
            label="Currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            options={CURRENCY_OPTIONS}
            helper="This choice applies to all accounts."
          />
          {error !== null && (
            <div className="txn-form__error" role="alert">
              {error}
            </div>
          )}
          <Button type="submit" variant="primary" disabled={saving}>
            {saving ? 'Creating…' : importing ? 'Create account and import' : 'Create account'}
          </Button>
        </form>
      }
    />
  );
}
