/**
 * The Transactions page data hook.
 *
 * Owns the *only* piece of mutable application state for this screen: the
 * authoritative transaction + account set read from the Store. Mutations go
 * through the command layer and then reload from the Store — the UI never keeps
 * a parallel in-memory ledger, so what is rendered is what is persisted.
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
  DEFAULT_QUERY,
  queryTransactions,
  type TransactionQuery,
  type TransactionQueryResult,
} from './query';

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
}

/**
 * Load the transaction set and apply the current query.
 *
 * `reload` is the single refresh path used after every mutation, so a failed
 * write can never leave the list showing an optimistic row that was not
 * persisted.
 */
export function useTransactions(store: Store, initialQuery?: TransactionQuery): TransactionsData {
  const [accounts, setAccounts] = useState<readonly Account[]>([]);
  const [transactions, setTransactions] = useState<readonly Transaction[]>([]);
  const [categories, setCategories] = useState<readonly Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [query, setQuery] = useState<TransactionQuery>(initialQuery ?? DEFAULT_QUERY);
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

  const patchQuery = useCallback((patch: Partial<TransactionQuery>) => {
    setQuery((current) => {
      const next = { ...current, ...patch };
      // Any filter change resets to page 1 — staying on page 7 of a filter that
      // now has 2 pages is the classic empty-page pagination bug.
      const filterChanged =
        patch.search !== undefined ||
        patch.accountId !== undefined ||
        patch.kinds !== undefined ||
        patch.transfer !== undefined ||
        patch.direction !== undefined ||
        patch.fromDate !== undefined ||
        patch.toDate !== undefined ||
        patch.status !== undefined ||
        patch.pageSize !== undefined;
      return filterChanged ? { ...next, page: 1 } : next;
    });
  }, []);

  const result = useMemo(
    () => queryTransactions(transactions, accounts, query),
    [transactions, accounts, query],
  );

  return { accounts, transactions, categories, result, loading, error, query, patchQuery, reload };
}