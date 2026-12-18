/**
 * The review step of a scanned receipt: what the model read (or nothing, when
 * the details are typed by hand) pre-fills an ordinary form, and nothing is
 * saved until the person submits it.
 *
 * Money follows the transaction form's rules: the amount is a magnitude parsed
 * by the domain parser in the chosen account's currency, and the type sets its
 * direction. When the receipt's currency differs from the account's, the
 * amount is left empty for the person to enter what was actually charged.
 */

import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { Category } from '../../domain/categorization/category';
import type { Account } from '../../domain/ledger/account';
import type { TransactionStatus } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import type { ReceiptReading } from '../../receipts';
import { Button, SelectField, TextArea, TextField, useFocusFirstFieldOnMount, useFocusInvalidOnFailure } from '../../components/ui';
import { useIsPhone } from '../shell/useIsPhone';
import type { CategorySuggestion } from './receipt-commands';

export interface ReceiptReviewValues {
  readonly accountId: string;
  readonly date: string;
  /** Signed: negative for an expense, positive for a refund. */
  readonly amount: Money;
  readonly kind: 'expense' | 'income';
  readonly status: TransactionStatus;
  readonly categoryId: string;
  readonly memo: string;
  /** A note kept apart from the memo (Captured review only). */
  readonly note?: string;
}

export interface ReceiptReviewFormProps {
  readonly accounts: readonly Account[];
  readonly categories: readonly Category[];
  readonly reading: ReceiptReading;
  readonly suggestion?: CategorySuggestion | undefined;
  readonly initialAccountId: string;
  readonly busy: boolean;
  readonly onSubmit: (values: ReceiptReviewValues) => void;
  readonly onCancel: () => void;
  /** Phone scanner: the header's X already cancels. Captured spending keeps it (Cancel goes back to the list). */
  readonly hideCancel?: boolean;
  /** Consecutive purchase review only. Later leaves the original alert queued. */
  readonly onLater?: () => void;
  readonly hasNext?: boolean;
}

interface Errors { account?: string; date?: string; amount?: string }

export function currencyMismatch(reading: ReceiptReading, account: Account | undefined): boolean {
  return reading.currency !== undefined && account !== undefined && reading.currency !== account.currency;
}

export function ReceiptReviewForm({ accounts, categories, reading, suggestion, initialAccountId, busy, onSubmit, onCancel, onLater, hasNext, hideCancel = false }: ReceiptReviewFormProps): ReactElement {
  // Phone (under 768px): no helper lines, "Save" (issue 139).
  const phone = useIsPhone();
  const activeAccounts = accounts.filter((a) => !a.archived);
  const [accountId, setAccountId] = useState(activeAccounts.some((a) => a.id === initialAccountId) ? initialAccountId : '');
  const account = accounts.find((a) => a.id === accountId);
  const [date, setDate] = useState<string>(reading.date ?? '');
  const [amount, setAmount] = useState(reading.total !== undefined && !currencyMismatch(reading, account) ? reading.total : '');
  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const [status, setStatus] = useState<TransactionStatus>('cleared');
  const [categoryId, setCategoryId] = useState(suggestion?.categoryId ?? '');
  const [memo, setMemo] = useState(reading.merchant ?? '');
  const [errors, setErrors] = useState<Errors>({});
  const formRef = useRef<HTMLFormElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  useFocusFirstFieldOnMount(formRef);
  const reportFailure = useFocusInvalidOnFailure(formRef, errorRef);
  const mismatch = currencyMismatch(reading, account);

  // Choosing an account in another currency clears an amount still copied from the receipt.
  useEffect(() => {
    if (mismatch && reading.total !== undefined) setAmount((current) => (current === reading.total ? '' : current));
  }, [mismatch, reading.total]);

  function submit(event: React.FormEvent): void {
    event.preventDefault();
    const next: Errors = {};
    if (account === undefined) next.account = 'Choose the account this was paid from.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) next.date = 'Enter the purchase date.';
    let parsed: Money | undefined;
    const raw = amount.trim().replace(/^\+/, '');
    if (raw === '') next.amount = 'Enter the amount paid.';
    else {
      try {
        parsed = Money.fromDecimalString(raw, account?.currency);
        if (parsed.isZero()) next.amount = 'Amount must not be zero.';
      } catch {
        next.amount = 'Enter a valid amount with up to two decimals, e.g. 42.18.';
      }
    }
    setErrors(next);
    if (Object.keys(next).length > 0 || parsed === undefined || account === undefined) {
      reportFailure();
      return;
    }
    const magnitude = parsed.abs();
    onSubmit({ accountId: account.id, date, amount: kind === 'expense' ? magnitude.negated() : magnitude, kind, status, categoryId, memo: memo.trim() });
  }

  const typeField = (
      <SelectField label="Type" value={kind} onChange={(e) => setKind(e.target.value === 'income' ? 'income' : 'expense')}
        options={[{ value: 'expense', label: 'Expense' }, { value: 'income', label: 'Income (refund)' }]} />
  );
  const memoAndStatus = <>
      <TextArea label="Memo" rows={2} value={memo} onChange={(e) => setMemo(e.target.value)} helper={phone ? undefined : 'The merchant name from the receipt; edit freely.'} />
      <SelectField label="Status" value={status} onChange={(e) => setStatus(e.target.value === 'pending' ? 'pending' : 'cleared')}
        options={[{ value: 'cleared', label: 'Cleared' }, { value: 'pending', label: 'Pending' }]} />
  </>;

  return (
    <form ref={formRef} className="txn-form receipt-scan__form" aria-label="Receipt details" onSubmit={submit} noValidate={true}>
      <SelectField label="Account" value={accountId} onChange={(e) => setAccountId(e.target.value)}
        options={[{ value: '', label: 'Choose an account' }, ...activeAccounts.map((a) => ({ value: a.id, label: a.name }))]}
        validation={errors.account !== undefined ? 'invalid' : 'default'} {...(errors.account !== undefined ? { error: errors.account } : {})} />
      {mismatch && account !== undefined && (
        <p className="receipt-scan__warning" role="note">
          This receipt is in {reading.currency}, but {account.name} is in {account.currency}. Enter the amount actually charged in {account.currency}, from your bank app or statement.
        </p>
      )}
      <TextField label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)}
        validation={errors.date !== undefined ? 'invalid' : 'default'} {...(errors.date !== undefined ? { error: errors.date } : {})} />
      <TextField label="Amount" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)}
        {...(account !== undefined ? { suffix: account.currency } : {})}
        helper={phone ? undefined : 'The final total paid. The type below sets whether money went out or came back.'}
        validation={errors.amount !== undefined ? 'invalid' : 'default'} {...(errors.amount !== undefined ? { error: errors.amount } : {})} />
      {!onLater && typeField}
      <SelectField label="Category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}
        options={[{ value: '', label: 'Uncategorized' }, ...categories.filter((c) => !c.archived).map((c) => ({ value: c.id, label: c.name }))]}
        {...(suggestion !== undefined && categoryId === suggestion.categoryId ? { helper: `Suggested by your rule "${suggestion.rulePattern}".` } : {})} />
      {onLater ? (
        <details className="capture__details" open={!reading.merchant}>
          <summary>{kind === 'expense' ? 'Expense' : 'Refund'} · {status === 'cleared' ? 'Cleared' : 'Pending'} · Edit details</summary>
          {typeField}
          {memoAndStatus}
        </details>
      ) : memoAndStatus}
      <div ref={errorRef} tabIndex={-1} />
      <div className="txn-form__actions">
        <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Checking…' : hasNext ? 'Save & next' : phone ? 'Save' : 'Check and save'}</Button>
        {onLater ? <Button type="button" onClick={onLater} disabled={busy}>Later</Button>
          : !(phone && hideCancel) && <Button type="button" onClick={onCancel} disabled={busy}>Cancel</Button>}
      </div>
    </form>
  );
}
