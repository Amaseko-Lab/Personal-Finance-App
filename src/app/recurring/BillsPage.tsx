/**
 * Upcoming bills (approved board: meridian-ds/board/Bills.dc.html), opened from Home's "Coming up".
 *
 * A hero with what is still to pay in the next 30 days, Upcoming and Paid as two pills, the bills grouped
 * "This week", "Later in <month>" and by later month, and each row opening to its last payments with
 * "Mark as paid" (which adds the expense, as Confirm does on Home) and "Edit bill". Nothing reaches the
 * ledger any other way. A payment just marked can be undone from the toast.
 */

import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { Check, Pencil } from 'lucide-react';
import { ErrorNote, FitFigure, MoneyText, useToast } from '../../components/ui';
import { localDate } from '../../capture/alerts';
import { PageHeader } from '../shell/AppShell';
import { useStore } from '../store/StoreProvider';
import { useDataRevision } from '../store/data-revision';
import { useOverviewOptional } from '../overview/OverviewProvider';
import { formatDate } from '../format/dates';
import { billTint } from './UpcomingBills';
import { confirmBill, undoConfirmBill } from './commands';
import { RecurringItemDialog, seedFromItem, type RecurringSeed } from './RecurringItemDialog';
import { loadBills, type BillEntry, type BillsModel } from './bills-query';
import type { RecurringItem } from '../../domain/recurring';
import type { Transaction } from '../../domain/ledger/transaction';
import './BillsPage.css';

/** "7 Dec": the day and short month, read in UTC so the date never shifts. */
export function dayMonth(date: string): string {
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
}

/** The row's second line: "Due 7 Dec · tomorrow · Credit card". Soon or missed bills are marked. */
export function dueLine(entry: BillEntry, account: string | undefined): { text: string; soon: boolean } {
  const when = entry.inDays < 0 ? `missed ${entry.inDays === -1 ? 'yesterday' : `${-entry.inDays} days ago`}`
    : entry.inDays === 0 ? 'today' : entry.inDays === 1 ? 'tomorrow' : entry.inDays <= 2 ? `in ${entry.inDays} days` : '';
  const parts = [`Due ${dayMonth(entry.date)}`, when, account ?? ''].filter((part) => part !== '');
  return { text: parts.join(' · '), soon: entry.inDays <= 2 };
}

/** The expanded row's history line: the last three payments' amounts, or that none is recorded yet. */
export function historyLine(payments: readonly Transaction[]): string {
  if (payments.length === 0) return 'No payments recorded for this bill yet.';
  const last = payments.slice(0, 3).map((payment) => payment.amount.abs().toDecimalString().replace(/\B(?=(\d{3})+(?!\d))/g, ','));
  return `Last ${last.length === 1 ? 'payment' : `${last.length} payments`}: ${last.join(', ')}`;
}

function useBills(): { model: BillsModel | null; error: Error | null; reload: () => void } {
  const store = useStore();
  const revision = useDataRevision();
  const [model, setModel] = useState<BillsModel | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let active = true;
    loadBills(store, localDate(Date.now()))
      .then((next) => { if (active) { setModel(next); setError(null); } })
      .catch((caught: unknown) => { if (active) setError(caught instanceof Error ? caught : new Error(String(caught))); });
    return () => { active = false; };
  }, [store, revision, tick]);
  return { model, error, reload: useCallback(() => setTick((t) => t + 1), []) };
}

function BillRow({ entry, model, open, onToggle, onPay, onEdit, busy }: {
  entry: BillEntry; model: BillsModel; open: boolean; onToggle: () => void; onPay: () => void; onEdit: () => void; busy: boolean;
}): ReactElement {
  const { item } = entry;
  const account = model.accounts.find((a) => a.id === item.accountId)?.name;
  const due = dueLine(entry, account);
  const panel = `bill-${item.id}-${entry.date}`;
  return <li className="bills__item" data-testid="bill-row">
    <button type="button" className="bills__row" aria-expanded={open} aria-controls={panel} onClick={onToggle}>
      <span className={`bills__avatar m-tint--${billTint(item.payee)}`} aria-hidden="true">{item.payee.trim().charAt(0).toUpperCase() || '?'}</span>
      <span className="bills__text">
        <span className="bills__name">{item.payee}</span>
        <span className={due.soon ? 'bills__sub bills__sub--soon' : 'bills__sub'}>{due.text}</span>
      </span>
      <MoneyText value={item.amount.abs()} quietCode={true} />
    </button>
    {open && <div className="bills__more" id={panel}>
      <p className="bills__history">{historyLine(model.history.get(item.id) ?? [])}</p>
      <div className="bills__actions">
        {entry.payable && <button type="button" className="bills__action bills__action--primary m-press" disabled={busy} onClick={onPay}
          aria-label={`Mark ${item.payee}, ${formatDate(entry.date)}, as paid`}><Check size={16} aria-hidden={true} />Mark as paid</button>}
        <button type="button" className="bills__action m-press" aria-haspopup="dialog" onClick={onEdit}><Pencil size={16} aria-hidden={true} />Edit bill</button>
      </div>
      {!entry.payable && <p className="bills__note">Mark the {dayMonth(item.nextDate)} payment first.</p>}
    </div>}
  </li>;
}

export function BillsPage(): ReactElement {
  const store = useStore();
  const overview = useOverviewOptional();
  const toast = useToast();
  const { model, error, reload } = useBills();
  const [tab, setTab] = useState<'upcoming' | 'paid'>('upcoming');
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [editing, setEditing] = useState<RecurringSeed | null>(null);

  const changed = useCallback(() => { reload(); void overview?.reload(); }, [reload, overview]);

  async function pay(item: RecurringItem, date: string): Promise<void> {
    setBusy(true);
    setFailure(null);
    try {
      const transaction = await confirmBill(store, item.id, date);
      setOpen(null);
      changed();
      toast.show({ message: `${item.payee} marked as paid`, action: { label: 'Undo', onAction: () => {
        void undoConfirmBill(store, item, transaction.id).then(changed, (caught: unknown) => setFailure(caught instanceof Error ? caught.message : String(caught)));
      } } });
    } catch (caught) {
      setFailure(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  let body: ReactElement;
  if (error !== null) body = <ErrorNote title="We couldn't load your bills" detail={`${error.message} Reload to try again.`} />;
  else if (model === null) body = <div className="m-skeleton bills__skeleton" aria-busy="true"><span className="meridian-visually-hidden">Loading your bills…</span></div>;
  else {
    const through = dayMonth(model.through);
    body = <>
      <section className="m-card m-card--hero bills__hero m-fit-box" aria-labelledby="bills-total">
        <h2 id="bills-total" className="bills__hero-label">Still to pay in the next 30 days</h2>
        <FitFigure value={model.total} className="bills__total"><MoneyText value={model.total} quietCode={true} testId="bills-total" /></FitFigure>
        <p className="bills__hero-sub">{model.count} {model.count === 1 ? 'bill' : 'bills'}, up to {through}</p>
      </section>
      <div className="bills__tabs" role="group" aria-label="Show">
        {(['upcoming', 'paid'] as const).map((name) => <button key={name} type="button" className="bills__tab" aria-pressed={tab === name} onClick={() => setTab(name)}>
          {name === 'upcoming' ? 'Upcoming' : 'Paid'}</button>)}
      </div>
      {tab === 'upcoming' && (model.groups.length === 0
        ? <p className="bills__empty">{model.items.length === 0 ? 'No repeating bills yet.' : 'Nothing is due in the next 30 days.'}</p>
        : model.groups.map((group) => <section key={group.title} className="bills__group" aria-labelledby={`bills-${group.title}`}>
          <h2 id={`bills-${group.title}`} className="bills__group-title">{group.title}</h2>
          <ul className="m-card bills__list">
            {group.entries.map((entry) => {
              const key = `${entry.item.id}:${entry.date}`;
              return <BillRow key={key} entry={entry} model={model} open={open === key} busy={busy}
                onToggle={() => setOpen(open === key ? null : key)} onPay={() => void pay(entry.item, entry.date)}
                onEdit={() => setEditing(seedFromItem(entry.item))} />;
            })}
          </ul>
        </section>))}
      {tab === 'paid' && (model.paid.length === 0
        ? <p className="bills__empty">Nothing marked as paid this month yet. Tap a bill, then Mark as paid.</p>
        : <section className="bills__group" aria-labelledby="bills-paid">
          <h2 id="bills-paid" className="bills__group-title">Paid this month</h2>
          <ul className="m-card bills__list">
            {model.paid.map(({ item, transaction }) => <li key={transaction.id} className="bills__item" data-testid="bill-paid">
              <div className="bills__row bills__row--static">
                <span className={`bills__avatar m-tint--${billTint(item.payee)}`} aria-hidden="true">{item.payee.trim().charAt(0).toUpperCase() || '?'}</span>
                <span className="bills__text">
                  <span className="bills__name">{item.payee}</span>
                  <span className="bills__sub">Paid · {dayMonth(transaction.date)}</span>
                </span>
                <MoneyText value={transaction.amount.abs()} quietCode={true} />
              </div>
            </li>)}
          </ul>
        </section>)}
      {failure !== null && <ErrorNote title="That bill didn't change" detail={failure} />}
      <p className="bills__foot">Bills come from your repeating payments. Tap a bill for its history.</p>
      {editing !== null && <RecurringItemDialog seed={editing} accounts={model.accounts} categories={model.categories}
        onClose={() => { setEditing(null); changed(); }} />}
    </>;
  }
  return <div className="bills-page m-app">
    <PageHeader title="Upcoming bills" back="home" />
    {body}
  </div>;
}
