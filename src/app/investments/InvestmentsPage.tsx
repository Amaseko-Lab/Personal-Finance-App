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

import { useEffect, useId, useRef, useState, type FormEvent, type ReactElement } from 'react';
import { Link } from 'react-router';
import { Badge, Button, EmptyState, ErrorNote, MoneyText, Skeleton, TextField, focusFallback, useEditorFocus } from '../../components/ui';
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

function useFormFeedback(): {
  readonly fieldErrors: FieldErrors;
  readonly formError: string | null;
  readonly apply: (result: WriteResult) => boolean;
} {
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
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
    return false;
  };
  return { fieldErrors, formError, apply };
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
  // Only the edit form opens on demand; the add form is always present.
  const formRef = useEditorFocus<HTMLFormElement>(editing);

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
    <form ref={formRef} tabIndex={editing ? -1 : undefined} className="investments-form" aria-label={formLabel} onSubmit={(e) => void submit(e)} aria-busy={busy || undefined}>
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
      {feedback.formError !== null && <div className="investments-form__error" role="alert">{feedback.formError}</div>}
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
  onSavePrice,
  onDeletePrice,
  onClose,
  onMessage,
}: {
  readonly row: InvestmentHoldingRow;
  readonly readOnly: boolean;
  readonly onSavePrice: (input: PriceInput) => Promise<WriteResult>;
  readonly onDeletePrice: (holdingId: string, date: string) => Promise<WriteResult>;
  readonly onClose: () => void;
  readonly onMessage: (message: string) => void;
}): ReactElement {
  const [date, setDate] = useState(todayLocal());
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const feedback = useFormFeedback();
  const headingId = useId();
  const headingRef = useEditorFocus<HTMLHeadingElement>();
  const name = row.holding.name;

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
                  onClick={() =>
                    void onDeletePrice(row.holding.id, String(p.date)).then((r) => {
                      if (feedback.apply(r)) onMessage(`Price for ${name} on ${String(p.date)} deleted.`);
                    })
                  }
                >
                  Delete
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <form className="investments-form" aria-label={`Record a price for ${name}`} onSubmit={(e) => void submit(e)} aria-busy={busy || undefined}>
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
          {feedback.formError !== null && <div className="investments-form__error" role="alert">{feedback.formError}</div>}
          <div className="investments-form__actions">
            <Button type="submit" variant="primary" disabled={busy}>Save price</Button>
          </div>
        </form>
      )}
      {readOnly && feedback.formError !== null && <div className="investments-form__error" role="alert">{feedback.formError}</div>}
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
  readonly onDelete: () => Promise<void>;
}): ReactElement {
  const [confirming, setConfirming] = useState(false);
  const deleteRef = useRef<HTMLButtonElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);
  // The inline confirmation replaces the Delete button, so focus follows it:
  // into the safe "Keep" action on open, back to Delete when kept.
  useEffect(() => {
    if (confirming) keepRef.current?.focus();
    else if (wasConfirming.current) deleteRef.current?.focus();
    wasConfirming.current = confirming;
  }, [confirming]);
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
        {!readOnly && !confirming && (
          <>
            <Button size="sm" aria-label={`Edit ${name}`} onClick={onEdit}>Edit</Button>
            <Button ref={deleteRef} size="sm" aria-label={`Delete ${name}`} onClick={() => setConfirming(true)}>Delete</Button>
          </>
        )}
        {!readOnly && confirming && (
          <>
            <Button size="sm" variant="destructive" onClick={() => {
              void onDelete().then(() => {
                // A successful delete unmounts this row and its focused button.
                if (document.activeElement === null || document.activeElement === document.body) focusFallback(null);
              });
            }}>Confirm delete {name} and its prices</Button>
            <Button ref={keepRef} size="sm" onClick={() => setConfirming(false)}>Keep</Button>
          </>
        )}
      </td>
    </tr>
  );
}

function AccountSection({
  section,
  data,
  onMessage,
}: {
  readonly section: InvestmentAccountSection;
  readonly data: InvestmentsData;
  readonly onMessage: (message: string) => void;
}): ReactElement {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [pricesFor, setPricesFor] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const headingId = useId();
  const readOnly = section.archived;
  const { account } = section;
  const editing = section.holdings.find((h) => h.holding.id === editingId);
  const priced = section.holdings.find((h) => h.holding.id === pricesFor);

  return (
    <section className="investments-account" aria-labelledby={headingId}>
      <div className="investments-account__header">
        <h2 id={headingId}>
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
      {deleteError !== null && <ErrorNote title="That holding was not deleted" detail={deleteError} />}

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
                  onEdit={() => { setEditingId(row.holding.id); setPricesFor(null); }}
                  onPrices={() => { setPricesFor(row.holding.id); setEditingId(null); }}
                  onDelete={async () => {
                    const result = await data.deleteHolding(row.holding.id);
                    if (result.ok) {
                      setDeleteError(null);
                      onMessage(`${row.holding.name} deleted.`);
                    } else setDeleteError(result.message);
                  }}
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
          onSavePrice={data.savePrice}
          onDeletePrice={data.deletePrice}
          onClose={() => setPricesFor(null)}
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
            onDone={(message) => { setEditingId(null); if (message !== '') onMessage(message); }}
          />
        ) : (
          <HoldingForm accountId={account.id} accountName={account.name} onSave={data.saveHolding} onDone={onMessage} />
        )
      )}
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

      {message !== null && message !== '' && <p role="status" className="investments-status">{message}</p>}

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
              <AccountSection key={section.account.id} section={section} data={data} onMessage={setMessage} />
            ))
          )}
        </>
      )}
    </div>
  );
}
