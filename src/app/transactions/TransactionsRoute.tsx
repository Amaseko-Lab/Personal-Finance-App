/**
 * The `/transactions` route entry.
 *
 * Keeps the "is there an account yet?" decision out of the page: a brand-new
 * database has no accounts, so there is nothing a transaction could belong to.
 * Only once at least one account exists does the real transaction screen mount.
 */

import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { useSearchParams } from 'react-router';
import { useStore } from '../store/StoreProvider';
import { PageHeader } from '../shell/AppShell';
import { TransactionsPage } from './TransactionsPage';
import { AccountSetup } from './AccountSetup';
import { ErrorNote } from '../../components/ui';
import { DEFAULT_QUERY, type TransactionQuery } from './query';
import type { TransactionKind } from '../../domain/ledger/transaction';

const KIND_SET = new Set<TransactionKind>(['income', 'expense', 'transfer', 'openingBalance']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isKind(value: string): value is TransactionKind {
  return (KIND_SET as ReadonlySet<string>).has(value);
}

/**
 * Build the initial {@link TransactionQuery} from the locked drill-through URL
 * contract (`accountId`, `kinds`, `status`, `from`/`to`, `search`, `page`, and
 * the roadmap Stage 14 `category`).
 * Unknown params (e.g. `?seed=1`) are ignored, and invalid values fall back to
 * the neutral default, so a normal load is byte-identical to today. The query
 * is never written back to the URL.
 */
function initialQueryFromSearch(search: string): TransactionQuery {
  const params = new URLSearchParams(search);
  const kinds = (params.get('kinds') ?? '')
    .split(',')
    .map((k) => k.trim())
    .filter(isKind);
  const statusRaw = params.get('status');
  const status = statusRaw === 'cleared' || statusRaw === 'pending' ? statusRaw : '';
  const from = params.get('from');
  const fromDate = from !== null && ISO_DATE_RE.test(from) ? from : '';
  const to = params.get('to');
  const toDate = to !== null && ISO_DATE_RE.test(to) ? to : '';
  const pageRaw = Number(params.get('page'));
  const page = Number.isInteger(pageRaw) && pageRaw > 0 ? Math.floor(pageRaw) : 1;
  return {
    ...DEFAULT_QUERY,
    accountId: params.get('accountId') ?? '',
    kinds,
    status,
    fromDate,
    toDate,
    search: params.get('search') ?? '',
    categoryId: params.get('category') ?? '',
    page,
  };
}

export function TransactionsRoute(): ReactElement {
  const store = useStore();
  const [searchParams] = useSearchParams();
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
          context="Add an account to start recording transactions"
        />
        <AccountSetup store={store} onCreated={check} />
      </>
    );
  }

  const initialQuery = initialQueryFromSearch(searchParams.toString());

    return <TransactionsPage initialQuery={initialQuery} />;
  }