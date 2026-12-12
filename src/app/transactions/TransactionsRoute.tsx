/**
 * The `/transactions` route entry.
 *
 * Keeps the "is there an account yet?" decision out of the page: a brand-new
 * database has no accounts, so there is nothing a transaction could belong to.
 * Only once at least one account exists does the real transaction screen mount.
 */

import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { useStore } from '../store/StoreProvider';
import { PageHeader } from '../shell/AppShell';
import { TransactionsPage } from './TransactionsPage';
import { AccountSetup } from './AccountSetup';
import { CapturedSpendingPanel } from './CapturedSpendingPanel';
import { isNativeApp } from '../../capture/native';
import { ErrorNote, LoadingState } from '../../components/ui';
import { QUERY_PARAM_NAMES, queryFromSearchParams, queryToSearchParams, type TransactionQuery } from './query';
import type { QueryControl } from './useTransactions';

/**
 * The URL is the ledger's query: filters, search, page and page size are read
 * from it (`queryFromSearchParams`) and every change is written back
 * (`queryToSearchParams`), so Back restores the previous view and a view can
 * be bookmarked. Params this contract does not own (e.g. `?seed=1`) are kept.
 */
function useUrlQuery(): QueryControl {
  const [searchParams, setSearchParams] = useSearchParams();
  const query = useMemo(() => queryFromSearchParams(searchParams), [searchParams]);
  const onQueryChange = useCallback(
    (next: TransactionQuery, options: { readonly replace: boolean }) => {
      setSearchParams(
        (current) => {
          const merged = new URLSearchParams(current);
          for (const name of QUERY_PARAM_NAMES) merged.delete(name);
          for (const [name, value] of queryToSearchParams(next)) merged.set(name, value);
          return merged;
        },
        { replace: options.replace },
      );
    },
    [setSearchParams],
  );
  return useMemo(() => ({ query, onQueryChange }), [query, onQueryChange]);
}

export function TransactionsRoute(): ReactElement {
  const location = useLocation();
  const navigate = useNavigate();
  const store = useStore();
  const control = useUrlQuery();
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
        headingLevel="h1"
        detail={`${error.message} Reload to try again.`}
      />
    );
  }

  if (hasAccount === null) {
    return <LoadingState title="Loading transactions…" />;
  }

  if (!hasAccount) {
    return (
      <>
        <PageHeader
          title="Transactions"
          context="Add an account to start recording transactions"
        />
        <AccountSetup store={store} onCreated={check} />
        {isNativeApp() && <CapturedSpendingPanel store={store} accounts={[]} categories={[]} reload={check}
          openRequest={location.state?.openCapturedSpending === true ? location.key : undefined} />}
      </>
    );
  }

  return <TransactionsPage control={control}
    importRequest={location.state?.importTransactions === true ? location.key : undefined}
    onImportRequestHandled={() => void navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null })}
    detailsRequest={typeof location.state?.openTransactionId === 'string' ? (location.state.openTransactionId as string) : undefined}
    onDetailsRequestHandled={() => void navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null })}
    addRequest={location.state?.addTransaction === true ? location.key : undefined}
    // Drop the one-off request from history, so a reload or Back does not open the form again.
    onAddRequestHandled={() => void navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null })}
    captureOpenRequest={location.state?.openCapturedSpending === true ? location.key : undefined} />;
}
