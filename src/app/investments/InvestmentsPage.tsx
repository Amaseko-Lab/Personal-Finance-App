/**
 * The Investments page (Stage 15): manual holdings, dated manual prices and the
 * current holdings value per investment account.
 *
 * Every financial figure is text from the `loadInvestments` read model — exact
 * `Money` via `MoneyText`, exact quantity/price strings — and nothing here adds,
 * multiplies or rounds. The page states plainly that holdings value is manual,
 * current-price only and **not included in net worth**, and shows each
 * account's ledger balance (what net worth counts) beside — never summed with —
 * its holdings value. No chart: the tables are the representation.
 */

import { useEffect, useId, useRef, useState, type FormEvent, type ReactElement, type RefObject } from 'react';
import { Link } from 'react-router';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorNote,
  MoneyText,
  Skeleton,
  TextField,
  focusFirstField,
  useFocusInvalidOnFailure,
  useFocusOnMount,
  useReturnFocus,
} from '../../components/ui';
import type { HoldingInput, InvestmentField, PriceInput } from './commands';
import type { InvestmentAccountSection, InvestmentHoldingRow, InvestmentsModel } from './query';
import type { InvestmentsData, WriteResult } from './useInvestments';
import './InvestmentsPage.css';

/** The local calendar day, used only as the price form's default value. */
function todayLocal(now: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

type FieldErrors = Partial<Record<InvestmentField, string>>;

/**
 * Field/form feedback for one form. A failed write marks the field (or shows
 * the form error) and then moves focus to the first invalid field, else to the
 * form error (UX_RULES §1).
 */
function useFormFeedback(): {
  readonly fieldErrors: FieldErrors;
  readonly formError: string | null;
  readonly apply: (result: WriteResult) => boolean;
  readonly formRef: RefObject<HTMLFormElement | null>;
  readonly errorRef: RefObject<HTMLDivElement | null>;
} {
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const reportFailure = useFocusInvalidOnFailure(formRef, errorRef);
  const apply = (result: WriteResult): boolean => {
    if (result.ok) {
      setFieldErrors({});
      setFormError(null);
      return true;
    }
    if (result.field !== undefined) {
      setFieldErrors({ [result.field]: result.message });
      setFormError(null);
    } else {
      setFieldErrors({});
      setFormError(result.message);
    }
    reportFailure();
    return false;
  };
  return { fieldErrors, formError, apply, formRef, errorRef };
}

function fieldProps(errors: FieldErrors, field: InvestmentField) {
  const error = errors[field];
  return error === undefined ? {} : { error, validation: 'invalid' as const };
}

function HoldingForm({
  accountId,
  accountName,
  holding,
  onSave,
  onDone,
}: {
  readonly accountId: string;
  readonly accountName: string;
  readonly holding?: InvestmentHoldingRow;
  readonly onSave: (input: HoldingInput) => Promise<WriteResult>;
  readonly onDone: (message: string) => void;
}): ReactElement {
  const editing = holding !== undefined;
  const [name, setName] = useState(holding?.holding.name ?? '');
  const [symbol, setSymbol] = useState(holding?.holding.symbol ?? '');
  const [quantity, setQuantity] = useState(holding?.holding.quantity.toDisplayString() ?? '');
  const [busy, setBusy] = useState(false);
  const feedback = useFormFeedback();
  const formLabel = editing ? `Edit ${holding.holding.name}` : `Add a holding to ${accountName}`;

  // An edit form is opened by its row's Edit button: move focus into it. The
  // add form is always on the page and never takes focus on its own.
  useEffect(() => {
    if (editing) focusFirstField(feedback.formRef.current);
    // Mount only: an edit form is keyed by the holding it edits.
  }, []);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    const result = await onSave({
      ...(editing ? { id: holding.holding.id } : {}),
      accountId,
      name,
      symbol,
      quantity,
    });
    setBusy(false);
    if (feedback.apply(result)) {
      if (!editing) {
        setName('');
        setSymbol('');
        setQuantity('');
      }
      onDone(editing ? 'Holding updated.' : 'Holding added.');
    }
  };

  return (
    <form ref={feedback.formRef} className="investments-form" aria-label={formLabel} onSubmit={(e) => void submit(e)} aria-busy={busy || undefined}>
      <div className="investments-form__grid">
        <TextField label="Holding name" value={name} onChange={(e) => setName(e.target.value)} {...fieldProps(feedback.fieldErrors, 'name')} />
        <TextField label="Symbol (optional)" value={symbol} onChange={(e) => setSymbol(e.target.value)} helper="Free text; not required to be unique." />
        <TextField
          label="Quantity"
          value={quantity}
          inputMode="decimal"
          onChange={(e) => setQuantity(e.target.value)}
          helper="Units held, 0 or more, up to 8 decimals."
          {...fieldProps(feedback.fieldErrors, 'quantity')}
        />
      </div>
      {feedback.formError !== null && <div ref={feedback.errorRef} className="investments-form__error" role="alert" tabIndex={-1}>{feedback.formError}</div>}
      <div className="investments-form__actions">
        <Button type="submit" variant="primary" disabled={busy}>{editing ? 'Save holding' : 'Add holding'}</Button>
        {editing && <Button type="button" onClick={() => onDone('')}>Cancel</Button>}
      </div>
    </form>
  );
}

function PricePanel({
  row,
  readOnly,
  statusRef,
  onSavePrice,
  onDeletePrice,
  onClose,
  onMessage,
}: {
  readonly row: InvestmentHoldingRow;
  readonly readOnly: boolean;
  /** The page status that names a deletion and receives focus after it. */
  readonly statusRef: RefObject<HTMLParagraphElement | null>;
  readonly onSavePrice: (input: PriceInput) => Promise<WriteResult>;
  readonly onDeletePrice: (holdingId: string, date: string) => Promise<WriteResult>;
  readonly onClose: () => void;
  readonly onMessage: (message: string) => void;
}): ReactElement {
  const [date, setDate] = useState(todayLocal());
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const [pendingDate, setPendingDate] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const deletedRef = useRef(false);
  const feedback = useFormFeedback();
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  // Opened from the row's "Prices" button: announce the panel by focusing it.
  useFocusOnMount(headingRef);
  const name = row.holding.name;
  const pendingPrice = row.prices.find((p) => String(p.date) === pendingDate);
  const pendingIsCurrent = pendingPrice !== undefined && row.currentPrice?.date === pendingPrice.date;

  /** The confirmed deletion: the existing command, run once. */
  const confirmDelete = async (): Promise<void> => {
    if (pendingDate === null) return;
    setDeleteBusy(true);
    setDeleteError(null);
    const result = await onDeletePrice(row.holding.id, pendingDate);
    setDeleteBusy(false);
    if (!result.ok) {
      setDeleteError(result.message);
      return;
    }
    deletedRef.current = true;
    onMessage(`Price for ${name} on ${pendingDate} deleted.`);
    setPendingDate(null);
  };

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    const result = await onSavePrice({ holdingId: row.holding.id, date, price });
    setBusy(false);
    if (feedback.apply(result)) {
      setPrice('');
      onMessage(`Price for ${name} on ${date} saved.`);
    }
  };

  return (
    <section className="investments-prices" aria-labelledby={headingId}>
      <div className="investments-prices__header">
        <h3 id={headingId} ref={headingRef} tabIndex={-1}>Prices for {name}</h3>
        <Button size="sm" onClick={onClose}>Close prices</Button>
      </div>
      <p className="investments-note">
        The latest-dated price is the current price. Older prices are kept for reference and are not used to value
        past dates.
      </p>
      {row.prices.length === 0 ? (
        <p className="investments-note">No prices recorded yet — this holding is not valued.</p>
      ) : (
        <ul className="investments-prices__list" aria-label={`Price history for ${name}`}>
          {row.prices.map((p) => (
            <li key={String(p.date)}>
              <span className="num">{String(p.date)}</span>
              <span className="num">{p.priceText}</span>
              {row.currentPrice?.date === p.date && <Badge tone="info">Current</Badge>}
              {!readOnly && (
                <Button
                  size="sm"
                  aria-label={`Delete price for ${name} on ${String(p.date)}`}
                  onClick={() => {
                    setDeleteError(null);
                    setPendingDate(String(p.date));
                  }}
                >
                  Delete
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <form ref={feedback.formRef} className="investments-form" aria-label={`Record a price for ${name}`} onSubmit={(e) => void submit(e)} aria-busy={busy || undefined}>
          <div className="investments-form__grid">
            <TextField label="Price date" type="date" value={date} onChange={(e) => setDate(e.target.value)} {...fieldProps(feedback.fieldErrors, 'date')} />
            <TextField
              label={`Price per unit (${row.holding.currency})`}
              value={price}
              inputMode="decimal"
              onChange={(e) => setPrice(e.target.value)}
              helper="0 or more, up to 6 decimals. Saving the same date replaces that day's price."
              {...fieldProps(feedback.fieldErrors, 'price')}
            />
          </div>
          {feedback.formError !== null && <div ref={feedback.errorRef} className="investments-form__error" role="alert" tabIndex={-1}>{feedback.formError}</div>}
          <div className="investments-form__actions">
            <Button type="submit" variant="primary" disabled={busy}>Save price</Button>
          </div>
        </form>
      )}
      <ConfirmDialog
        open={pendingDate !== null}
        title="Delete price?"
        confirmLabel="Delete price"
        busy={deleteBusy}
        error={deleteError}
        onCancel={() => setPendingDate(null)}
        onConfirm={() => void confirmDelete()}
        finalFocus={() => {
          const target = deletedRef.current ? statusRef.current : null;
          deletedRef.current = false;
          return target;
        }}
      >
        <p>
          <strong>{pendingPrice?.priceText ?? ''}</strong> per unit for <strong>“{name}”</strong> on {pendingDate}.
        </p>
        <p>
          {pendingIsCurrent
            ? `It is the current price: the next most recent price becomes current, and with no price left “${name}” is not valued.`
            : 'It is an older price; the current price and the holding’s value do not change.'}{' '}
          This cannot be undone.
        </p>
      </ConfirmDialog>
    </section>
  );
}

function HoldingRow({
  row,
  readOnly,
  onEdit,
  onPrices,
  onDelete,
}: {
  readonly row: InvestmentHoldingRow;
  readonly readOnly: boolean;
  readonly onEdit: () => void;
  readonly onPrices: () => void;
  /** Opens the confirmation; nothing is deleted from this click alone. */
  readonly onDelete: () => void;
}): ReactElement {
  const name = row.holding.name;
  return (
    <tr>
      <th scope="row" className="investments-table__name" data-label="Holding">
        {name}
        {row.holding.symbol !== undefined && <span className="investments-symbol">{row.holding.symbol}</span>}
      </th>
      <td className="num investments-table__numeric" data-label="Quantity">{row.quantityText}</td>
      <td className="investments-table__numeric" data-label="Current price">
        {row.currentPrice === undefined ? (
          <span className="investments-missing">No price</span>
        ) : (
          <>
            <span className="num">{row.currentPrice.priceText}</span>
            <small className="investments-asof">as of {String(row.currentPrice.date)}</small>
          </>
        )}
      </td>
      <td className="investments-table__numeric" data-label="Value">
        {row.value === undefined ? (
          <span className="investments-missing">Not valued</span>
        ) : (
          <MoneyText value={row.value} testId={`holding-value-${row.holding.id}`} />
        )}
      </td>
      <td className="investments-table__actions" data-label="Actions">
        <Button size="sm" aria-label={`Prices for ${name}`} onClick={onPrices}>Prices</Button>
        {!readOnly && (
          <>
            <Button size="sm" aria-label={`Edit ${name}`} onClick={onEdit}>Edit</Button>
            <Button size="sm" aria-label={`Delete ${name}`} onClick={onDelete}>Delete</Button>
          </>
        )}
      </td>
    </tr>
  );
}

function AccountSection({
  section,
  data,
  statusRef,
  onMessage,
}: {
  readonly section: InvestmentAccountSection;
  readonly data: InvestmentsData;
  readonly statusRef: RefObject<HTMLParagraphElement | null>;
  readonly onMessage: (message: string) => void;
}): ReactElement {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [pricesFor, setPricesFor] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<InvestmentHoldingRow | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const deletedRef = useRef(false);
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const panelFocus = useReturnFocus();
  const readOnly = section.archived;
  const { account } = section;
  const editing = section.holdings.find((h) => h.holding.id === editingId);
  const priced = section.holdings.find((h) => h.holding.id === pricesFor);

  /** The confirmed deletion: the existing command, run once. */
  const confirmDelete = async (): Promise<void> => {
    const row = pendingDelete;
    if (row === null) return;
    setDeleteBusy(true);
    setDeleteError(null);
    const result = await data.deleteHolding(row.holding.id);
    setDeleteBusy(false);
    if (!result.ok) {
      setDeleteError(result.message);
      return;
    }
    if (editingId === row.holding.id) setEditingId(null);
    if (pricesFor === row.holding.id) setPricesFor(null);
    deletedRef.current = true;
    onMessage(`${row.holding.name} deleted.`);
    setPendingDelete(null);
  };

  return (
    <section className="investments-account" aria-labelledby={headingId}>
      <div className="investments-account__header">
        <h2 id={headingId} ref={headingRef} tabIndex={-1}>
          {account.name} {section.archived && <Badge>Archived</Badge>}
        </h2>
        <dl className="investments-account__figures">
          <div>
            <dt>Ledger balance (counted in net worth)</dt>
            <dd><MoneyText value={section.ledgerClearedBalance} sign="auto" tone={section.ledgerClearedBalance.isNegative() ? 'negative' : 'neutral'} testId={`ledger-balance-${account.id}`} /></dd>
          </div>
          <div>
            <dt>Holdings value (not in net worth)</dt>
            <dd><MoneyText value={section.holdingsValue} testId={`holdings-value-${account.id}`} /></dd>
          </div>
        </dl>
      </div>
      {readOnly && (
        <p className="investments-note" role="note">
          This account is archived, so its holdings are read-only. Restore the account in Settings to change them.
        </p>
      )}
      {section.holdings.length === 0 ? (
        <p className="investments-note">No holdings in this account yet.</p>
      ) : (
        <div className="investments-table-wrap">
          <table className="investments-table">
            <caption className="investments-visually-hidden">Holdings in {account.name}</caption>
            <thead>
              <tr>
                <th scope="col">Holding</th>
                <th scope="col" className="investments-table__numeric">Quantity</th>
                <th scope="col" className="investments-table__numeric">Current price</th>
                <th scope="col" className="investments-table__numeric">Value</th>
                <th scope="col"><span className="investments-visually-hidden">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {section.holdings.map((row) => (
                <HoldingRow
                  key={row.holding.id}
                  row={row}
                  readOnly={readOnly}
                  onEdit={() => { panelFocus.capture(); setEditingId(row.holding.id); setPricesFor(null); }}
                  onPrices={() => { panelFocus.capture(); setPricesFor(row.holding.id); setEditingId(null); }}
                  onDelete={() => { setDeleteError(null); setPendingDelete(row); }}
                />
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" colSpan={3} data-label="Account holdings value">
                  Holdings value
                  {section.unpricedCount > 0 && (
                    <small className="investments-asof">
                      excludes {plural(section.unpricedCount, 'holding', 'holdings')} without a price
                    </small>
                  )}
                </th>
                <td className="investments-table__numeric" data-label="Holdings value">
                  <MoneyText value={section.holdingsValue} />
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {priced !== undefined && (
        <PricePanel
          key={priced.holding.id}
          row={priced}
          readOnly={readOnly}
          statusRef={statusRef}
          onSavePrice={data.savePrice}
          onDeletePrice={data.deletePrice}
          onClose={() => { setPricesFor(null); panelFocus.restore(() => headingRef.current); }}
          onMessage={onMessage}
        />
      )}

      {!readOnly && (
        editing !== undefined ? (
          <HoldingForm
            key={editing.holding.id}
            accountId={account.id}
            accountName={account.name}
            holding={editing}
            onSave={data.saveHolding}
            onDone={(message) => {
              setEditingId(null);
              if (message !== '') onMessage(message);
              panelFocus.restore(() => headingRef.current);
            }}
          />
        ) : (
          <HoldingForm accountId={account.id} accountName={account.name} onSave={data.saveHolding} onDone={onMessage} />
        )
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete holding?"
        confirmLabel="Delete holding"
        busy={deleteBusy}
        error={deleteError}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => void confirmDelete()}
        finalFocus={() => {
          const target = deletedRef.current ? statusRef.current : null;
          deletedRef.current = false;
          return target;
        }}
      >
        {pendingDelete !== null && (
          <>
            <p>
              <strong>“{pendingDelete.holding.name}”</strong>
              {pendingDelete.holding.symbol !== undefined && ` (${pendingDelete.holding.symbol})`} ·{' '}
              {pendingDelete.quantityText} units in {account.name}
              {pendingDelete.value !== undefined && (
                <>
                  {' '}· valued <MoneyText value={pendingDelete.value} />
                </>
              )}
            </p>
            <p>
              Its {plural(pendingDelete.prices.length, 'recorded price is', 'recorded prices are')} deleted with it. The
              account’s ledger balance and net worth are not affected. This cannot be undone.
            </p>
          </>
        )}
      </ConfirmDialog>
    </section>
  );
}

function Summary({ model }: { readonly model: InvestmentsModel }): ReactElement {
  return (
    <section className="investments-summary" aria-labelledby="investments-total-heading">
      <h2 id="investments-total-heading" className="investments-summary__label">Total holdings value</h2>
      <MoneyText value={model.total} testId="investments-total" />
      <p className="investments-note">
        {plural(model.pricedCount, 'holding', 'holdings')} valued at the latest manual price
        {model.unpricedCount > 0 && (
          <> · <strong>{plural(model.unpricedCount, 'holding', 'holdings')} without a price {model.unpricedCount === 1 ? 'is' : 'are'} not included</strong></>
        )}
        .
      </p>
      <p className="investments-note" data-testid="investments-net-worth-note">
        Holdings value is entered by you and is <strong>not included in net worth</strong>. Net worth counts each
        account&apos;s ledger balance, shown with every account below.
      </p>
    </section>
  );
}

export function InvestmentsPage({ data }: { readonly data: InvestmentsData }): ReactElement {
  const [message, setMessage] = useState<string | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const { model } = data;

  return (
    <div className="investments-page">
      <header className="investments-page__header">
        <h1>Investments</h1>
        <p className="investments-page__intro">
          Record what each investment account holds and a manual price per unit. Current value is quantity × the
          latest price, rounded to the cent. No market data, projections or gains.
        </p>
      </header>

      {message !== null && message !== '' && (
        <p ref={statusRef} role="status" tabIndex={-1} className="investments-status">
          {message}
        </p>
      )}

      {data.error !== null && model === null && (
        <div>
          <ErrorNote title="Your investments could not be loaded" detail={data.error.message} />
          <Button onClick={data.retry}>Retry</Button>
        </div>
      )}

      {model === null && data.error === null && (
        <section aria-busy="true" aria-label="Loading investments">
          <Skeleton />
          <Skeleton />
        </section>
      )}

      {model !== null && (
        <>
          <Summary model={model} />
          {model.accounts.length === 0 ? (
            <EmptyState
              title="No investment accounts yet"
              guidance="Create an account with the Investment type, then record its holdings and prices here."
              action={<Link className="investments-link" to="/settings">Open Settings →</Link>}
            />
          ) : (
            model.accounts.map((section) => (
              <AccountSection key={section.account.id} section={section} data={data} statusRef={statusRef} onMessage={setMessage} />
            ))
          )}
        </>
      )}
    </div>
  );
}
