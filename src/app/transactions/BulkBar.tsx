/**
 * The bulk-action bar, shown while ledger rows are selected.
 *
 * It names the selection ("3 selected · net −$310.00") and offers Categorize,
 * Delete and Clear. The net is exact domain Money summed per currency; when the
 * selection spans currencies it shows the count only — amounts in different
 * currencies are never added together. Sticky above the rows, so it stays in
 * reach while the selection is built with `j`/`k`/`x`.
 */

import { useId, useState, type ReactElement } from 'react';
import { Check, Sparkles, Trash2, X } from 'lucide-react';
import { Button, IconButton, MoneyText, SelectField } from '../../components/ui';
import { useIsPhone } from '../shell/useIsPhone';
import type { Category } from '../../domain/categorization/category';
import type { Transaction } from '../../domain/ledger/transaction';
import type { Money } from '../../domain/money/money';

/** The exact net of `rows`, or `null` when they are in more than one currency. */
export function selectionNet(rows: readonly Transaction[]): Money | null {
  let net: Money | null = null;
  for (const row of rows) {
    if (net !== null && net.currency !== row.amount.currency) return null;
    net = net === null ? row.amount : net.plus(row.amount);
  }
  return net;
}

export interface BulkBarProps {
  /** Selected entries (a transfer is one entry). */
  readonly count: number;
  /** Every selected row, both legs of each transfer. */
  readonly rows: readonly Transaction[];
  readonly categories: readonly Category[];
  readonly busy: boolean;
  readonly onCategorize: (categoryId: string) => void;
  /** Ask the AI provider for a category per selected row (reviewed one by one). */
  readonly onSuggest?: () => void;
  readonly onDelete: () => void;
  readonly onClear: () => void;
}

export function BulkBar({ count, rows, categories, busy, onCategorize, onSuggest, onDelete, onClear }: BulkBarProps): ReactElement {
  const summaryId = useId();
  const [categoryId, setCategoryId] = useState('');
  const phone = useIsPhone();
  const net = selectionNet(rows);
  const active = categories.filter((c) => !c.archived);

  return (
    <div className="txn-bulkbar" role="region" aria-label="Bulk actions" aria-describedby={summaryId}>
      {/* Phone: the count only. The net is still on the delete confirmation. */}
      <p id={summaryId} className="txn-bulkbar__summary num" role="status" aria-live="polite" aria-atomic="true">
        {count} selected
        {!phone && (net !== null ? (
          <>
            {' · net '}
            <MoneyText value={net} sign="signed" />
          </>
        ) : (
          ' · mixed currencies'
        ))}
      </p>
      <div className="txn-bulkbar__actions">
        {active.length > 0 && (
          <form
            className="txn-bulkbar__categorize"
            onSubmit={(event) => {
              event.preventDefault();
              if (categoryId !== '' && !busy) onCategorize(categoryId);
            }}
          >
            <SelectField
              label={phone ? 'Category' : 'Set category'}
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              options={[{ value: '', label: 'Choose…' }, ...active.map((c) => ({ value: c.id, label: c.name }))]}
            />
            {/* aria-disabled, not disabled: a focused button that goes busy must keep focus. */}
            {phone
              ? <IconButton type="submit" label="Apply" icon={Check} variant="secondary" aria-disabled={busy || categoryId === '' ? true : undefined} />
              : <Button type="submit" size="sm" aria-disabled={busy || categoryId === '' ? true : undefined}>Apply</Button>}
          </form>
        )}
        {active.length > 0 && onSuggest !== undefined && (phone
          ? <IconButton label="Suggest categories" icon={Sparkles} aria-haspopup="dialog" aria-disabled={busy ? true : undefined} onClick={() => { if (!busy) onSuggest(); }} />
          : <Button size="sm" variant="secondary" aria-haspopup="dialog" aria-disabled={busy ? true : undefined} onClick={() => { if (!busy) onSuggest(); }}>Suggest categories</Button>)}
        {phone ? (
          <IconButton label={`Delete ${count}`} icon={Trash2} text={count} variant="destructive"
            aria-disabled={busy ? true : undefined} onClick={() => { if (!busy) onDelete(); }} />
        ) : (
          <Button
            size="sm"
            variant="destructive"
            aria-disabled={busy ? true : undefined}
            onClick={() => {
              if (!busy) onDelete();
            }}
          >
            Delete {count}
          </Button>
        )}
        {phone
          ? <IconButton label="Clear selection" icon={X} onClick={onClear} />
          : <Button size="sm" variant="ghost" onClick={onClear}>Clear selection</Button>}
      </div>
    </div>
  );
}
