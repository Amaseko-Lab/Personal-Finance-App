/**
 * The `/transactions` route entry.
 *
 * Keeps the "is there an account yet?" decision out of the page: a brand-new
 * database has no accounts, so there is nothing a transaction could belong to.
 * Only once at least one account exists does the real transaction screen mount.
 */

import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { useStore } from '../store/StoreProvider';
import { PageHeader } from '../shell/AppShell';
import { TransactionsPage } from './TransactionsPage';
import { AccountSetup } from './AccountSetup';
import { ErrorNote } from '../../components/ui';

export function TransactionsRoute(): ReactElement {
  const store = useStore();
  const [hasAccount, setHasAccount] = useState<boolean | null>(null);
  const [error, setError] = useState<Error | null>(null);

  const check = useCallback(async () => {
    try {
      const accounts = await store.accounts.list();
      setHasAccount(accounts.length > 0);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err : new Error(String(err)));
    }
  }, [store]);

  useEffect(() => {
    void check();
  }, [check]);

  if (error !== null) {
    return (
      <ErrorNote
        title="We couldn't read your accounts"
        detail={`${error.message} Reload to try again.`}
      />
    );
  }

  if (hasAccount === null) {
    return (
      <div className="meridian-store-state" aria-busy="true" aria-live="polite">
        Loading…
      </div>
    );
  }

  if (!hasAccount) {
    return (
      <>
        <PageHeader
          title="Transactions"
          context="Add an account to start the ledger"
        />
        <AccountSetup store={store} onCreated={check} />
      </>
    );
  }

  return <TransactionsPage />;
}