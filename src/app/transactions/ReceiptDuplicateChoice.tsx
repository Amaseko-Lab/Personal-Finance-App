/**
 * When a scanned receipt looks like a transaction already in the ledger, the
 * person decides: leave it out (the default), copy the receipt's memo and
 * category into the existing transaction's empty fields, or add it anyway.
 */

import { useState, type ReactElement } from 'react';
import type { Category } from '../../domain/categorization/category';
import type { Transaction } from '../../domain/ledger/transaction';
import { Button, MoneyText } from '../../components/ui';

export type DuplicateDecision =
  | { readonly action: 'skip' }
  | { readonly action: 'fill'; readonly transactionId: string }
  | { readonly action: 'add' };

export interface ReceiptDuplicateChoiceProps {
  readonly matches: readonly Transaction[];
  readonly accountName: string;
  readonly categories: readonly Category[];
  readonly busy: boolean;
  readonly onDecide: (decision: DuplicateDecision) => void;
  readonly onBack: () => void;
}

export function ReceiptDuplicateChoice({ matches, accountName, categories, busy, onDecide, onBack }: ReceiptDuplicateChoiceProps): ReactElement {
  const [action, setAction] = useState<DuplicateDecision['action']>('skip');
  const [target, setTarget] = useState(matches[0]?.id ?? '');
  const categoryName = (id: string | undefined): string => (id === undefined ? 'Uncategorized' : categories.find((c) => c.id === id)?.name ?? id);
  return (
    <div className="receipt-scan__duplicates">
      <p>
        {matches.length === 1 ? 'This looks like a transaction already in ' : `This looks like ${matches.length} transactions already in `}
        {accountName}: same amount, dated within 3 days of the receipt.
      </p>
      <ul className="receipt-scan__matches" aria-label="Possible duplicates">
        {matches.map((tx) => (
          <li key={tx.id}>
            <span>{tx.date}</span> <MoneyText value={tx.amount} sign="signed" /> <span>{tx.memo ?? 'No memo'}</span> <span>· {tx.kind === 'transfer' ? 'Transfer' : categoryName(tx.categoryId)}</span>
          </li>
        ))}
      </ul>
      <fieldset className="receipt-scan__choice">
        <legend>What should happen?</legend>
        <label><input type="radio" name="receipt-duplicate" checked={action === 'skip'} onChange={() => setAction('skip')} />Already recorded: don't add</label>
        <label><input type="radio" name="receipt-duplicate" checked={action === 'fill'} onChange={() => setAction('fill')} />Fill in missing details (memo and category, only where empty)</label>
        {action === 'fill' && matches.length > 1 && (
          <label className="receipt-scan__target">Transaction to fill in
            <select value={target} onChange={(e) => setTarget(e.target.value)}>
              {matches.map((tx) => <option key={tx.id} value={tx.id}>{tx.date} · {tx.memo ?? 'No memo'}</option>)}
            </select>
          </label>
        )}
        <label><input type="radio" name="receipt-duplicate" checked={action === 'add'} onChange={() => setAction('add')} />Add anyway (it is a separate purchase)</label>
      </fieldset>
      <div className="txn-form__actions">
        <Button variant="primary" disabled={busy} onClick={() => onDecide(action === 'fill' ? { action, transactionId: target } : { action })}>Confirm</Button>
        <Button disabled={busy} onClick={onBack}>Back to details</Button>
      </div>
    </div>
  );
}
