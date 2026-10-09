/**
 * Ledger row selection for bulk actions.
 *
 * A selection holds *entries*, not rows: an ordinary transaction is `t:<id>`
 * and a transfer is `tr:<transferId>`, so ticking either leg selects the whole
 * movement — a bulk action can never touch one leg of a transfer. The page
 * clears the selection when the query, page or page size changes and prunes it
 * after every reload, so it never names a row that is no longer there.
 */

import { useCallback, useMemo, useState } from 'react';
import type { Transaction } from '../../domain/ledger/transaction';
import type { DeletionSelection } from '../../store';

export function selectionKeyOf(transaction: Transaction): string {
  return transaction.transferId !== undefined ? `tr:${transaction.transferId}` : `t:${transaction.id}`;
}

/** The selected entries resolved against the loaded ledger (every transfer leg included). */
export interface ResolvedSelection {
  /** One per entry: the row, or the outgoing leg of a transfer. */
  readonly entries: readonly Transaction[];
  /** Every row the entries cover (both legs of each transfer). */
  readonly rows: readonly Transaction[];
  readonly transfers: number;
  readonly deletion: DeletionSelection;
}

export function resolveSelection(keys: ReadonlySet<string>, transactions: readonly Transaction[]): ResolvedSelection {
  const entries: Transaction[] = [];
  const rows: Transaction[] = [];
  const ids: string[] = [];
  const transferIds: string[] = [];
  const seen = new Set<string>();
  for (const t of transactions) {
    const key = selectionKeyOf(t);
    if (!keys.has(key)) continue;
    rows.push(t);
    if (seen.has(key)) {
      // The second leg: report the outgoing one as the entry.
      if (t.amount.isNegative()) entries[entries.findIndex((e) => e.transferId === t.transferId)] = t;
      continue;
    }
    seen.add(key);
    entries.push(t);
    if (t.transferId !== undefined) transferIds.push(t.transferId);
    else ids.push(t.id);
  }
  return { entries, rows, transfers: transferIds.length, deletion: { ids, transferIds } };
}

export interface Selection {
  readonly keys: ReadonlySet<string>;
  readonly has: (transaction: Transaction) => boolean;
  readonly toggle: (transaction: Transaction) => void;
  /** Select (or unselect) every given row, e.g. "Select all on this page". */
  readonly setMany: (transactions: readonly Transaction[], selected: boolean) => void;
  readonly clear: () => void;
  /** Drop keys that no longer match a loaded row. */
  readonly prune: (transactions: readonly Transaction[]) => void;
}

const EMPTY: ReadonlySet<string> = new Set();

export function useSelection(): Selection {
  const [keys, setKeys] = useState<ReadonlySet<string>>(EMPTY);

  const toggle = useCallback((transaction: Transaction) => {
    setKeys((current) => {
      const next = new Set(current);
      const key = selectionKeyOf(transaction);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const setMany = useCallback((transactions: readonly Transaction[], selected: boolean) => {
    setKeys((current) => {
      const next = new Set(current);
      for (const t of transactions) {
        if (selected) next.add(selectionKeyOf(t));
        else next.delete(selectionKeyOf(t));
      }
      return next;
    });
  }, []);

  const clear = useCallback(() => setKeys((current) => (current.size === 0 ? current : EMPTY)), []);

  const prune = useCallback((transactions: readonly Transaction[]) => {
    setKeys((current) => {
      if (current.size === 0) return current;
      const present = new Set(transactions.map(selectionKeyOf));
      const next = new Set([...current].filter((key) => present.has(key)));
      return next.size === current.size ? current : next;
    });
  }, []);

  const has = useCallback((transaction: Transaction) => keys.has(selectionKeyOf(transaction)), [keys]);

  return useMemo(() => ({ keys, has, toggle, setMany, clear, prune }), [keys, has, toggle, setMany, clear, prune]);
}
