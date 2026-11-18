/**
 * The bills still to pay this month (issue 130), shared by Overview and the
 * phone home. Every figure comes from the Overview model's
 * {@link UpcomingBills}; nothing here does money arithmetic.
 *
 * A due bill (next date today or earlier) offers Confirm, which adds it to
 * the ledger as an expense, and Skip, which moves it on without adding
 * anything. Nothing reaches the ledger any other way. Each payee opens the
 * bill's form (edit, or stop repeating).
 */

import { useState, type ReactElement } from 'react';
import { Button, ErrorNote, MoneyText, useToast } from '../../components/ui';
import type { Account } from '../../domain/ledger/account';
import type { RecurringItem, UpcomingBill, UpcomingBills } from '../../domain/recurring';
import { localDate } from '../../capture/alerts';
import { DateText } from '../format/DateText';
import { formatDate } from '../format/dates';
import { useStoreState } from '../store/StoreProvider';
import { confirmBill, skipBill } from './commands';
import { FREQUENCY_LABELS, RecurringItemDialog, seedFromItem, type RecurringSeed } from './RecurringItemDialog';
import './UpcomingBills.css';

export interface UpcomingBillsListProps {
  readonly bills: UpcomingBills;
  readonly accounts: readonly Account[];
  readonly categories: readonly { readonly id: string; readonly name: string; readonly archived: boolean }[];
  /** The phone home is a glance: show the first few bills, the rest behind one button, and no "Later" list. */
  readonly compact?: boolean;
}

const COMPACT_ROWS = 3;

/** One row: the payee (opens the edit form) over one faint detail line, the amount on the right. */
function BillFacts({ item, onEdit, children }: { item: RecurringItem; onEdit: () => void; children: ReactElement }): ReactElement {
  return (
    <div className="upcoming-bills__facts">
      <span className="upcoming-bills__main">
        <button type="button" className="upcoming-bills__payee" aria-haspopup="dialog" aria-label={`Edit ${item.payee}`} onClick={onEdit}>{item.payee}</button>
        <span className="upcoming-bills__detail">{children}</span>
      </span>
      <MoneyText value={item.amount} sign="auto" tone="spending" align="right" />
    </div>
  );
}

export function UpcomingBillsList({ bills, accounts, categories, compact = false }: UpcomingBillsListProps): ReactElement {
  // The Overview model only exists once the Store is ready; read it without
  // throwing so the card also renders where no provider is mounted.
  const storeState = useStoreState();
  const toast = useToast();
  const [editing, setEditing] = useState<RecurringSeed | null>(null);
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = accounts.filter((a) => a.archived !== true);
  const firstAccount = open.find((a) => a.type === 'checking') ?? open[0];

  async function act(bill: UpcomingBill, action: 'confirm' | 'skip'): Promise<void> {
    const { id, payee, nextDate } = bill.item;
    if (storeState.status !== 'ready') return;
    const store = storeState.store;
    setBusy(true);
    setError(null);
    try {
      if (action === 'confirm') {
        await confirmBill(store, id, nextDate);
        toast.show({ message: `Added “${payee}” (${formatDate(nextDate)}) to your transactions.` });
      } else {
        await skipBill(store, id, nextDate);
        toast.show({ message: `Skipped “${payee}” for ${formatDate(nextDate)}. Nothing was added.` });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const shown = compact && !showAll ? bills.bills.slice(0, COMPACT_ROWS) : bills.bills;
  const hidden = bills.bills.length - shown.length;

  return (
    <div className="upcoming-bills">
      <p className="upcoming-bills__total">
        <span>Still to pay this month</span>
        <MoneyText value={bills.stillToPay} testId="bills-still-to-pay" />
      </p>
      {bills.bills.length === 0 ? (
        <p className="upcoming-bills__empty">
          {bills.later.length === 0
            ? 'No repeating bills yet. Add rent, subscriptions or loan payments to see what is still to pay.'
            : 'Nothing else is due this month.'}
        </p>
      ) : (
        <ul className="upcoming-bills__list" aria-label="Bills this month">
          {shown.map((bill) => (
            <li key={bill.item.id} data-testid="upcoming-bill">
              <BillFacts item={bill.item} onEdit={() => setEditing(seedFromItem(bill.item))}>
                <>
                  {bill.isDue ? 'Due ' : ''}<DateText value={bill.item.nextDate} />
                  {bill.dates.length > 1 && ` and ${bill.dates.length - 1} more this month`}
                </>
              </BillFacts>
              {bill.isDue && (
                <div className="upcoming-bills__actions">
                  <Button disabled={busy} aria-label={`Confirm ${bill.item.payee}, ${formatDate(bill.item.nextDate)}`} onClick={() => void act(bill, 'confirm')}>Confirm</Button>
                  <Button variant="ghost" disabled={busy} aria-label={`Skip ${bill.item.payee}, ${formatDate(bill.item.nextDate)}`} onClick={() => void act(bill, 'skip')}>Skip</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {hidden > 0 && (
        <Button variant="ghost" aria-expanded={false} onClick={() => setShowAll(true)}>Show {hidden} more</Button>
      )}
      {!compact && bills.later.length > 0 && (
        <details className="upcoming-bills__later">
          <summary>Later ({bills.later.length})</summary>
          <ul className="upcoming-bills__list">
            {bills.later.map((item) => (
              <li key={item.id}>
                <BillFacts item={item} onEdit={() => setEditing(seedFromItem(item))}>
                  <>{FREQUENCY_LABELS[item.frequency]}, next <DateText value={item.nextDate} /></>
                </BillFacts>
              </li>
            ))}
          </ul>
        </details>
      )}
      {error !== null && <ErrorNote title="That bill didn't change" detail={error} />}
      {firstAccount !== undefined && (
        <Button
          variant="ghost"
          aria-haspopup="dialog"
          onClick={() => setEditing({ payee: '', amount: '', accountId: firstAccount.id, categoryId: '', frequency: 'monthly', nextDate: localDate(Date.now()) })}
        >
          Add a repeating bill
        </Button>
      )}
      {editing !== null && (
        <RecurringItemDialog seed={editing} accounts={accounts} categories={categories} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}
