/**
 * First-account setup.
 *
 * The ledger is account-relative: a transaction must reference an account, so
 * an empty database has nothing to book against. This is the minimum honest
 * path from "no data" to "can record a transaction" — it creates one account
 * and nothing else. Full account management is a later stage.
 */

import { useRef, useState, type ReactElement } from 'react';
import { createAccount, type AccountType } from '../../domain/ledger/account';
import { Button, EmptyState, SelectField, TextField, useFocusInvalidOnFailure } from '../../components/ui';
import type { Store } from '../../store';

const ACCOUNT_TYPES: readonly { readonly value: AccountType; readonly label: string }[] = [
  { value: 'checking', label: 'Checking' },
  { value: 'savings', label: 'Savings' },
  { value: 'credit', label: 'Credit card' },
  { value: 'cash', label: 'Cash' },
  { value: 'investment', label: 'Investment' },
  { value: 'liability', label: 'Liability' },
];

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
  const [currency, setCurrency] = useState('USD');
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const reportFailure = useFocusInvalidOnFailure(formRef, errorRef);

  async function handleSubmit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (name.trim() === '') {
      setNameError('Give the account a name.');
      reportFailure();
      return;
    }
    setNameError(null);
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
      await onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      reportFailure();
    } finally {
      setSaving(false);
    }
  }

  return (
    <EmptyState
      title="Add your first account"
      guidance="Transactions belong to an account. Create one to start recording — you can add more later."
      action={
        <form
          ref={formRef}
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
            {...(nameError !== null ? { validation: 'invalid' as const, error: nameError } : {})}
          />
          <SelectField
            label="Type"
            value={type}
            onChange={(e) => setType(e.target.value as AccountType)}
            options={ACCOUNT_TYPES}
          />
          <TextField
            label="Currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value.toUpperCase())}
            helper="ISO 4217 code. The MVP ledger is single-currency."
          />
          {error !== null && (
            <div ref={errorRef} className="txn-form__error" role="alert" tabIndex={-1}>
              {error}
            </div>
          )}
          <Button type="submit" variant="primary" disabled={saving}>
            {saving ? 'Creating…' : 'Create account'}
          </Button>
        </form>
      }
    />
  );
}