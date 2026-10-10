/**
 * The Transactions page data hook.
 *
 * Owns the *only* piece of mutable application state for this screen: the
 * authoritative transaction + account set read from the Store. Mutations go
 * through the command layer and then reload from the Store — the UI never keeps
 * a parallel in-memory ledger, so what is rendered is what is persisted.
 *
 * The query is either **controlled** (the route keeps it in the URL, so Back
 * restores a view and a view can be shared) or, without a `control`, kept in
 * local state (isolated component tests).
 *
 * A restore replaces the live database, so the load effect also depends on the
 * application data revision (see `../store/data-revision`): after a restore this
 * screen re-reads the Store instead of showing pre-restore rows.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Account } from '../../domain/ledger/account';
import type { Transaction } from '../../domain/ledger/transaction';
import type { Category } from '../../domain/categorization/category';
import type { Store } from '../../store';
import { useDataRevision } from '../store/data-revision';
import {
  applyQueryPatch,
  DEFAULT_QUERY,
  queryTransactions,
  type TransactionQuery,
  type TransactionQueryResult,
} from './query';

/** A query owned by the caller (the route keeps it in the URL). */
export interface QueryControl {
  readonly query: TransactionQuery;
  /**
   * `replace` is true for search typing, so every keystroke does not become a
   * history entry; every other change pushes, so Back restores the last view.
   */
  readonly onQueryChange: (next: TransactionQuery, options: { readonly replace: boolean }) => void;
}

export interface TransactionsData {
  readonly accounts: readonly Account[];
  readonly transactions: readonly Transaction[];
  readonly categories: readonly Category[];
  readonly result: TransactionQueryResult;
  readonly loading: boolean;
  readonly error: Error | null;
  readonly query: TransactionQuery;
  readonly patchQuery: (patch: Partial<TransactionQuery>) => void;
  readonly reload: () => Promise<void>;
  /** Bumps on the application data revision (a restore replaced the database). */
  readonly revision: number;
}

/**
 * Load the transaction set and apply the current query.
 *
 * `reload` is the single refresh path used after every mutation, so a failed
 * write can never leave the list showing an optimistic row that was not
 * persisted.
 */
export function useTransactions(
  store: Store,
  initialQuery?: TransactionQuery,
  control?: QueryControl,
): TransactionsData {
  const [accounts, setAccounts] = useState<readonly Account[]>([]);
  const [transactions, setTransactions] = useState<readonly Transaction[]>([]);
  const [categories, setCategories] = useState<readonly Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [localQuery, setLocalQuery] = useState<TransactionQuery>(initialQuery ?? DEFAULT_QUERY);
  const query = control?.query ?? localQuery;
  // A restore replaces the live database; this hook re-reads when it bumps.
  const revision = useDataRevision();

  const reload = useCallback(async () => {
    try {
      const [nextAccounts, nextTransactions, nextCategories] = await Promise.all([
        store.accounts.list(),
        store.transactions.list(),
        store.categories.list(),
      ]);
      setAccounts(nextAccounts);
      setTransactions(nextTransactions);
      setCategories(nextCategories);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setLoading(false);
    }
  }, [store]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void (async () => {
      try {
        const [nextAccounts, nextTransactions, nextCategories] = await Promise.all([
          store.accounts.list(),
          store.transactions.list(),
          store.categories.list(),
        ]);
        if (cancelled) return;
        setAccounts(nextAccounts);
        setTransactions(nextTransactions);
        setCategories(nextCategories);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err : new Error(String(err)));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [store, revision]);

  const onQueryChange = control?.onQueryChange;
  const patchQuery = useCallback(
    (patch: Partial<TransactionQuery>) => {
      if (onQueryChange === undefined) {
        setLocalQuery((current) => applyQueryPatch(current, patch));
        return;
      }
      const replace = Object.keys(patch).every((key) => key === 'search');
      onQueryChange(applyQueryPatch(query, patch), { replace });
    },
    [onQueryChange, query],
  );

  const result = useMemo(
    () => queryTransactions(transactions, accounts, query),
    [transactions, accounts, query],
  );

  return { accounts, transactions, categories, result, loading, error, query, patchQuery, reload, revision };
}
