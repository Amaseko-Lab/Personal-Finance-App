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
  /**
   * `rows` is the phone redesign's "Coming up" card: a tinted letter, the payee, "Due Fri, 5 Dec · account"
   * and the amount, with no month total. Due bills still offer Confirm and Skip under their row.
   */
  readonly variant?: 'card' | 'rows';
  /** Rows only: dots in place of each amount while Home's balances are hidden. */
  readonly hideAmounts?: boolean;
}

/** The redesign's soft tint pairs, picked by the payee's name so a bill keeps its colour. */
const TINTS = ['teal', 'amber', 'indigo', 'green', 'rose', 'violet'] as const;
export function billTint(payee: string): (typeof TINTS)[number] {
  let hash = 0;
  for (const char of payee) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  return TINTS[hash % TINTS.length]!;
}

/** "Fri, 5 Dec": a short day and date, read in UTC so the calendar date never shifts. */
export function shortDue(date: string): string {
  const at = new Date(`${date}T00:00:00Z`);
  const part = (options: Intl.DateTimeFormatOptions): string => new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(at);
  return `${part({ weekday: 'short' })}, ${part({ day: 'numeric' })} ${part({ month: 'short' })}`;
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

export function UpcomingBillsList({ bills, accounts, categories, compact = false, variant = 'card', hideAmounts = false }: UpcomingBillsListProps): ReactElement {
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

  const shown = (compact || variant === 'rows') && !showAll ? bills.bills.slice(0, COMPACT_ROWS) : bills.bills;
  const hidden = bills.bills.length - shown.length;
  const accountName = (id: string): string | undefined => accounts.find((a) => a.id === id)?.name;
  const dueActions = (bill: UpcomingBill): ReactElement => (
    <div className="upcoming-bills__actions">
      <Button disabled={busy} aria-label={`Confirm ${bill.item.payee}, ${formatDate(bill.item.nextDate)}`} onClick={() => void act(bill, 'confirm')}>Confirm</Button>
      <Button variant="ghost" disabled={busy} aria-label={`Skip ${bill.item.payee}, ${formatDate(bill.item.nextDate)}`} onClick={() => void act(bill, 'skip')}>Skip</Button>
    </div>
  );

  if (variant === 'rows') {
    return (
      <div className="upcoming-bills upcoming-bills--rows">
        {bills.bills.length === 0 ? (
          <p className="upcoming-bills__empty">
            {bills.later.length === 0 ? 'No repeating bills yet.' : 'Nothing else is due this month.'}
          </p>
        ) : (
          <ul className="upcoming-bills__list" aria-label="Bills this month">
            {shown.map((bill) => {
              const account = accountName(bill.item.accountId);
              return (
                <li key={bill.item.id} data-testid="upcoming-bill">
                  <div className="upcoming-bills__row">
                    <span className={`upcoming-bills__avatar m-tint--${billTint(bill.item.payee)}`} aria-hidden="true">{bill.item.payee.trim().charAt(0).toUpperCase() || '?'}</span>
                    {/* The payee and its due line are one button, so the tap target is 44px or more (WCAG 2.5.8). */}
                    <button type="button" className="upcoming-bills__main upcoming-bills__payee" aria-haspopup="dialog" aria-label={`Edit ${bill.item.payee}`}
                      aria-describedby={`bill-due-${bill.item.id}`} onClick={() => setEditing(seedFromItem(bill.item))}>
                      <span className="upcoming-bills__name">{bill.item.payee}</span>
                      <span className="upcoming-bills__detail" id={`bill-due-${bill.item.id}`}>
                        Due {shortDue(bill.item.nextDate)}{account !== undefined && ` · ${account}`}
                        {bill.dates.length > 1 && `, and ${bill.dates.length - 1} more this month`}
                      </span>
                    </button>
                    {hideAmounts ? <span className="num" aria-label="Hidden">••••••</span> : <MoneyText value={bill.item.amount.abs()} quietCode={true} />}
                  </div>
                  {bill.isDue && dueActions(bill)}
                </li>
              );
            })}
          </ul>
        )}
        {(hidden > 0 || firstAccount !== undefined) && (
          <div className="upcoming-bills__foot">
            {hidden > 0 && <Button variant="ghost" aria-expanded={false} onClick={() => setShowAll(true)}>Show {hidden} more</Button>}
            {firstAccount !== undefined && (
              <Button variant="ghost" aria-haspopup="dialog"
                onClick={() => setEditing({ payee: '', amount: '', accountId: firstAccount.id, categoryId: '', frequency: 'monthly', nextDate: localDate(Date.now()) })}>
                Add a bill
              </Button>
            )}
          </div>
        )}
        {error !== null && <ErrorNote title="That bill didn't change" detail={error} />}
        {editing !== null && (
          <RecurringItemDialog seed={editing} accounts={accounts} categories={categories} onClose={() => setEditing(null)} />
        )}
      </div>
    );
  }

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
              {bill.isDue && dueActions(bill)}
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
