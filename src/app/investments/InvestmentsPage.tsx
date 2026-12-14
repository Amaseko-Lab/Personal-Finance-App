/**
 * The Investments page (Stage 15, extended by roadmap Stage 16): manual
 * holdings, dated manual prices, cost basis and asset class, and portfolio
 * tracking — contributions and withdrawals from the ledger, market value,
 * gains, allocation and net worth at market value.
 *
 * Every financial figure is text from the `loadInvestments` read model — exact
 * `Money` via `MoneyText`, exact quantity/price strings, basis-point
 * percentages — and nothing here adds, multiplies or rounds. The ledger's net
 * worth is unchanged (holdings value is **not included in net worth**); the
 * market-value figure is a separately named view that adds an explicit,
 * shown adjustment.
 */

import { billTint } from '../recurring/UpcomingBills';
import { initialOf } from '../format/initial';
import { useId, useMemo, useRef, useState, type FormEvent, type ReactElement } from 'react';
import { Link } from 'react-router';
import { ChevronDown, ChevronUp, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { Badge, Button, Callout, ConfirmDialog, EmptyState, ErrorNote, IconButton, InfoTip, FitFigure, MoneyText, Readout, ReadoutRow, ScrollRegion, SelectField, Skeleton, TextField } from '../../components/ui';
import { CompositionBar } from '../../components/charts';
import { ASSET_CLASSES, type AccountPerformance, type HoldingPerformance } from '../../domain/investments';
import { basisPointsText } from '../../viz/format';
import { transactionsDrillLink } from '../overview/links';
import { shareTexts } from '../reports/shares';
import { ASSET_CLASS_LABELS } from './labels';
import { DateText } from '../format/DateText';
import { formatDate } from '../format/dates';
import type { HoldingInput, InvestmentField, PriceInput } from './commands';
import { investedShareBp, type InvestmentAccountSection, type InvestmentHoldingRow, type InvestmentsModel } from './query';
import type { InvestmentsData, WriteResult } from './useInvestments';
import type { PriceSyncState } from './usePriceSync';
import { PageHeader } from '../shell/AppShell';
import { useIsPhone } from '../shell/useIsPhone';
import { ActionButton, MoreFigures } from '../phone-ui/PhoneUi';
import '../calculation-details.css';
import './InvestmentsPage.css';

/** The local calendar day, used only as the price form's default value. */
function todayLocal(now: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function pct(bp: bigint | null | undefined): string {
  return bp === null || bp === undefined ? '—' : basisPointsText(bp, { showPlus: true });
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
  cancellable = false,
}: {
  readonly accountId: string;
  readonly accountName: string;
  readonly holding?: InvestmentHoldingRow;
  /** The add form can be closed (it opens from a + button on a phone). */
  readonly cancellable?: boolean;
  readonly onSave: (input: HoldingInput) => Promise<WriteResult>;
  readonly onDone: (message: string) => void;
}): ReactElement {
  const editing = holding !== undefined;
  const [name, setName] = useState(holding?.holding.name ?? '');
  const [symbol, setSymbol] = useState(holding?.holding.symbol ?? '');
  const [quantity, setQuantity] = useState(holding?.holding.quantity.toDisplayString() ?? '');
  const [costBasis, setCostBasis] = useState(holding?.holding.costBasis?.toDecimalString() ?? '');
  const [assetClass, setAssetClass] = useState<string>(holding?.holding.assetClass ?? '');
  const [busy, setBusy] = useState(false);
  const feedback = useFormFeedback();
  const phone = useIsPhone();
  const formLabel = editing ? `Edit ${holding.holding.name}` : `Add a holding to ${accountName}`;

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    const result = await onSave({
      ...(editing ? { id: holding.holding.id } : {}),
      accountId,
      name,
      symbol,
      quantity,
      costBasis,
      assetClass,
    });
    setBusy(false);
    if (feedback.apply(result)) {
      if (!editing) {
        setName('');
        setSymbol('');
        setQuantity('');
        setCostBasis('');
        setAssetClass('');
      }
      onDone(editing ? 'Holding updated.' : 'Holding added.');
    }
  };

  return (
    <form className="investments-form" aria-label={formLabel} onSubmit={(e) => void submit(e)} aria-busy={busy || undefined}>
      <div className="investments-form__grid">
        <TextField label="Holding name" value={name} onChange={(e) => setName(e.target.value)} {...fieldProps(feedback.fieldErrors, 'name')} />
        <TextField label="Symbol (optional)" value={symbol} onChange={(e) => setSymbol(e.target.value)} {...(phone ? {} : { helper: 'Free text; not required to be unique.' })} />
        <TextField
          label="Quantity"
          value={quantity}
          inputMode="decimal"
          onChange={(e) => setQuantity(e.target.value)}
          {...(phone ? {} : { helper: 'Units held, 0 or more, up to 8 decimals.' })}
          {...fieldProps(feedback.fieldErrors, 'quantity')}
        />
        <TextField
          label="Cost basis (optional)"
          value={costBasis}
          inputMode="decimal"
          onChange={(e) => setCostBasis(e.target.value)}
          helper={phone ? 'Total paid. Used for unrealized gain.' : 'Total paid for the current position, e.g. 1250.00. Used for unrealized gain.'}
          {...fieldProps(feedback.fieldErrors, 'costBasis')}
        />
        <SelectField
          label="Asset class"
          value={assetClass}
          onChange={(e) => setAssetClass(e.target.value)}
          options={[{ value: '', label: 'Unclassified' }, ...ASSET_CLASSES.map((c) => ({ value: c, label: ASSET_CLASS_LABELS[c] }))]}
          {...fieldProps(feedback.fieldErrors, 'assetClass')}
        />
      </div>
      {feedback.formError !== null && <div className="investments-form__error" role="alert">{feedback.formError}</div>}
      <div className="investments-form__actions">
        <Button type="submit" variant="primary" disabled={busy}>{editing ? 'Save holding' : 'Add holding'}</Button>
        {(editing || cancellable) && <ActionButton icon={X} label="Cancel" type="button" onClick={() => onDone('')} />}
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
  const phone = useIsPhone();
  const name = row.holding.name;

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    const result = await onSavePrice({ holdingId: row.holding.id, date, price });
    setBusy(false);
    if (feedback.apply(result)) {
      setPrice('');
      onMessage(`Price for ${name} on ${formatDate(date)} saved.`);
    }
  };

  return (
    <section className="investments-prices" aria-labelledby={headingId}>
      <div className="investments-prices__header">
        <h3 id={headingId}>Prices for {name}</h3>
        <ActionButton icon={X} label="Close prices" size="sm" onClick={onClose} />
      </div>
      {!phone && (
        <p className="investments-note">
          The latest-dated price is the current price. Older prices are kept for reference and are not used to value
          past dates.
        </p>
      )}
      {row.prices.length === 0 ? (
        <p className="investments-note">{phone ? 'No prices yet.' : 'No prices recorded yet — this holding is not valued.'}</p>
      ) : (
        <ul className="investments-prices__list" aria-label={`Price history for ${name}`}>
          {row.prices.map((p) => (
            <li key={String(p.date)}>
              <DateText className="num" value={String(p.date)} />
              <span className="num">{p.priceText}</span>
              {row.currentPrice?.date === p.date && <Badge tone="info">Current</Badge>}
              {!readOnly && (
                <ActionButton
                  icon={Trash2}
                  size="sm"
                  label={`Delete price for ${name} on ${formatDate(String(p.date))}`}
                  onClick={() =>
                    void onDeletePrice(row.holding.id, String(p.date)).then((r) => {
                      if (feedback.apply(r)) onMessage(`Price for ${name} on ${formatDate(String(p.date))} deleted.`);
                    })
                  }
                >
                  Delete
                </ActionButton>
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
              helper={phone ? "Same date replaces that day's price." : "0 or more, up to 6 decimals. Saving the same date replaces that day's price."}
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
  perf,
  readOnly,
  onEdit,
  onPrices,
  onDelete,
}: {
  readonly row: InvestmentHoldingRow;
  readonly perf: HoldingPerformance | undefined;
  readonly readOnly: boolean;
  readonly onEdit: () => void;
  readonly onPrices: () => void;
  /** Opens the confirmation; nothing is deleted from this click alone. */
  readonly onDelete: () => void;
}): ReactElement {
  const name = row.holding.name;
  const phone = useIsPhone();
  // On a phone cost basis, gain, price date and class sit behind a tap.
  const [detailsOpen, setDetailsOpen] = useState(false);
  const compact = phone && !detailsOpen;
  // Board row on a phone: "SYM · N units" under the name, and the gain as a ▲ or ▼ line under the value.
  const meta = [row.holding.symbol, `${row.quantityText} ${row.quantityText === '1' ? 'unit' : 'units'}`].filter((part) => part !== undefined).join(' · ');
  const gainBp = perf?.unrealizedGainBp ?? null;
  return (
    <tr className={phone ? 'investments-holding' : undefined}>
      <th scope="row" className="investments-table__name" data-label="Holding">
        {phone ? (
          <>
            {/* Board: a tinted ticker tile before each holding; decorative, the name says it. */}
            <span className={`investments-tile m-tint--${billTint(name)}`} aria-hidden="true">{(row.holding.symbol ?? initialOf(name)).slice(0, 4)}</span>
            <span className="investments-holding__text">
              <span className="investments-holding__name">{name}</span>
              <span className="investments-holding__meta">{meta}</span>
              {!compact && row.holding.assetClass !== undefined && <span className="investments-class">{ASSET_CLASS_LABELS[row.holding.assetClass]}</span>}
            </span>
          </>
        ) : (
          <>
            {name}
            {row.holding.symbol !== undefined && <span className="investments-symbol">{row.holding.symbol}</span>}
            {row.holding.assetClass !== undefined && <span className="investments-class">{ASSET_CLASS_LABELS[row.holding.assetClass]}</span>}
          </>
        )}
      </th>
      <td className="num investments-table__numeric" data-label="Quantity" hidden={compact}>{row.quantityText}</td>
      <td className="investments-table__numeric" data-label="Current price" hidden={compact}>
        {row.currentPrice === undefined ? (
          <span className="investments-missing">No price</span>
        ) : (
          <>
            <span className="num">{row.currentPrice.priceText}</span>
            {!compact && <small className="investments-asof">as of <DateText value={String(row.currentPrice.date)} /></small>}
          </>
        )}
      </td>
      <td className="investments-table__numeric" data-label="Value">
        {row.value === undefined ? (
          <span className="investments-missing">Not valued</span>
        ) : (
          <MoneyText value={row.value} testId={`holding-value-${row.holding.id}`} quietCode={phone} />
        )}
        {phone && gainBp !== null && gainBp !== 0n && (
          <small className={`investments-holding__change investments-holding__change--${gainBp > 0n ? 'up' : 'down'}`}>
            <span aria-hidden="true">{gainBp > 0n ? '▲' : '▼'} </span>
            <span className="investments-visually-hidden">{gainBp > 0n ? 'Gain ' : 'Loss '}</span>
            {basisPointsText(gainBp > 0n ? gainBp : -gainBp)}
          </small>
        )}
      </td>
      <td className="investments-table__numeric" data-label="Cost basis" hidden={compact}>
        {row.holding.costBasis === undefined ? <span className="investments-missing">—</span> : <MoneyText value={row.holding.costBasis} />}
      </td>
      <td className="investments-table__numeric" data-label="Unrealized gain" data-testid={`holding-gain-${row.holding.id}`} hidden={compact}>
        {perf?.unrealizedGain === undefined ? (
          <span className="investments-missing">—</span>
        ) : (
          <>
            <MoneyText value={perf.unrealizedGain} sign="signed" tone={perf.unrealizedGain.isNegative() ? 'negative' : perf.unrealizedGain.isPositive() ? 'positive' : 'neutral'} />
            <small className="investments-asof">{pct(perf.unrealizedGainBp)}</small>
          </>
        )}
      </td>
      <td className="investments-table__actions" data-label="Actions">
        <Button size="sm" aria-label={`Prices for ${name}`} onClick={onPrices}>Prices</Button>
        {!readOnly && (
          <>
            <ActionButton icon={Pencil} size="sm" label={`Edit ${name}`} onClick={onEdit}>Edit</ActionButton>
            <ActionButton icon={Trash2} size="sm" label={`Delete ${name}`} onClick={onDelete}>Delete</ActionButton>
          </>
        )}
        {phone && (
          <IconButton icon={detailsOpen ? ChevronUp : ChevronDown} label={`Details for ${name}`} aria-expanded={detailsOpen}
            onClick={() => setDetailsOpen((v) => !v)} />
        )}
      </td>
    </tr>
  );
}

function AccountFlows({ performance }: { readonly performance: AccountPerformance }): ReactElement {
  const { flows } = performance;
  const phone = useIsPhone();
  const modeText = performance.mode === 'market'
    ? 'Valued at market: every holding has a price.'
    : performance.mode === 'partial'
      ? 'Some holdings have no price, so this account stays at its ledger balance until they do.'
      : 'No holdings recorded, so this account is valued at its ledger balance.';
  return (
    <details className="investments-flows">
      <summary>Contributions, withdrawals and gain</summary>
      {!phone && <p className="investments-note" data-testid={`account-mode-${performance.account.id}`}>{modeText}</p>}
      <dl className="investments-flows__grid">
        <div><dt>Contributions (transfers in and opening balance)</dt><dd><MoneyText value={flows.contributions} /></dd></div>
        <div><dt>Withdrawals (transfers out)</dt><dd><MoneyText value={flows.withdrawals} /></dd></div>
        <div><dt>Income (dividends, interest)</dt><dd><MoneyText value={flows.income} sign="auto" /></dd></div>
        <div><dt>Fees and other expenses</dt><dd><MoneyText value={flows.fees} sign="auto" /></dd></div>
        <div><dt>Net contributions</dt><dd><MoneyText value={performance.netContributions} sign="auto" testId={`net-contributions-${performance.account.id}`} /></dd></div>
        <div><dt>Gain (value − net contributions)</dt><dd><MoneyText value={performance.gain} sign="signed" tone={performance.gain.isNegative() ? 'negative' : 'neutral'} testId={`account-gain-${performance.account.id}`} /> <small className="investments-asof">{pct(performance.gainBp)}</small></dd></div>
      </dl>
      <Link className="investments-link" to={transactionsDrillLink({ accountId: performance.account.id })}>
        View this account&apos;s transactions →
      </Link>
    </details>
  );
}

function AccountSection({
  section,
  performance,
  data,
  onMessage,
}: {
  readonly section: InvestmentAccountSection;
  readonly performance: AccountPerformance | undefined;
  readonly data: InvestmentsData;
  readonly onMessage: (message: string) => void;
}): ReactElement {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [pricesFor, setPricesFor] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<InvestmentHoldingRow | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const phone = useIsPhone();
  // On a phone the add-holding form opens from a + button.
  const [adding, setAdding] = useState(false);
  const addRef = useRef<HTMLButtonElement>(null);
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  // Set by a confirmed deletion: the row (and its Delete button) is gone.
  const deletedRef = useRef(false);
  const readOnly = section.archived;
  const { account } = section;
  const performanceById = useMemo(() => new Map(
    performance?.holdings.map((h) => [h.valuation.holding.id, h]),
  ), [performance]);

  // Filtering changes only the list. Totals and the editor always use the whole account.
  const [filter, setFilter] = useState('all');
  const classes = useMemo(() => [...new Set(section.holdings.map(
    (row) => row.holding.assetClass ?? 'unclassified',
  ))], [section.holdings]);
  const selectedClass = phone && classes.length > 1 && classes.some((id) => filter === id) ? filter : 'all';
  const visibleHoldings = selectedClass === 'all' ? section.holdings
    : section.holdings.filter((row) => (row.holding.assetClass ?? 'unclassified') === selectedClass);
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
    <section className="investments-account m-card" aria-labelledby={headingId}>
      <div className="investments-account__header">
        <div className="investments-account__title">
          <h2 id={headingId} ref={headingRef} tabIndex={-1}>
            {account.name} {section.archived && <Badge>Archived</Badge>}
          </h2>
        </div>
        <dl className="investments-account__figures">
          <div>
            <dt>{phone ? 'Ledger balance' : 'Ledger balance (counted in net worth)'}</dt>
            <dd><MoneyText value={section.ledgerClearedBalance} sign="auto" tone={section.ledgerClearedBalance.isNegative() ? 'negative' : 'neutral'} testId={`ledger-balance-${account.id}`} /></dd>
          </div>
          <div>
            <dt>{phone ? 'Holdings value' : 'Holdings value (not in net worth)'}</dt>
            <dd><MoneyText value={section.holdingsValue} testId={`holdings-value-${account.id}`} /></dd>
          </div>
        </dl>
      </div>
      {!phone && performance !== undefined && <AccountFlows performance={performance} />}
      {readOnly && (
        <p className="investments-note" role="note">
          {phone ? 'Read-only.' : 'This account is archived, so its holdings are read-only. Restore the account in Settings to change them.'}
        </p>
      )}

      {phone && section.holdings.length > 0 && (
        <div className="investments-list-head">
          <h3>Holdings</h3>
          <span>{plural(section.holdings.length, 'holding', 'holdings')}</span>
          {classes.length > 1 && (
            <div role="group" aria-label={`Filter holdings in ${account.name}`} className="investments-filters">
              {(['all', ...classes] as const).map((id) => (
                <button key={id} type="button" className="m-press" aria-pressed={selectedClass === id}
                  onClick={() => setFilter(id)}>
                  {id === 'all' ? 'All' : ASSET_CLASS_LABELS[id]}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {section.holdings.length === 0 ? (
        <p className="investments-note">No holdings in this account yet.</p>
      ) : (
        <ScrollRegion className="investments-table-wrap" label="Holdings table, scrolls sideways">
          <table className="investments-table">
            <caption className="investments-visually-hidden">Holdings in {account.name}</caption>
            <thead>
              <tr>
                <th scope="col">Holding</th>
                <th scope="col" className="investments-table__numeric">Quantity</th>
                <th scope="col" className="investments-table__numeric">Current price</th>
                <th scope="col" className="investments-table__numeric">Value</th>
                <th scope="col" className="investments-table__numeric">Cost basis</th>
                <th scope="col" className="investments-table__numeric">Unrealized gain</th>
                <th scope="col"><span className="investments-visually-hidden">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {visibleHoldings.map((row) => (
                <HoldingRow
                  key={row.holding.id}
                  row={row}
                  perf={performanceById.get(row.holding.id)}
                  readOnly={readOnly}
                  onEdit={() => { setEditingId(row.holding.id); setPricesFor(null); }}
                  onPrices={() => { setPricesFor(row.holding.id); setEditingId(null); }}
                  onDelete={() => {
                    setDeleteError(null);
                    setPendingDelete(row);
                  }}
                />
              ))}
            </tbody>
            {!phone && <tfoot>
              <tr>
                <th scope="row" colSpan={3} data-label="Account holdings value">
                  Total
                  {section.unpricedCount > 0 && (
                    <small className="investments-asof">
                      excludes {plural(section.unpricedCount, 'holding', 'holdings')} without a price
                    </small>
                  )}
                </th>
                <td />
                <td className="investments-table__numeric" data-label="Cost basis">
                  {performance !== undefined && performance.costBasis.isNonZero() ? <MoneyText value={performance.costBasis} /> : null}
                </td>
                <td className="investments-table__numeric" data-label="Unrealized gain">
                  {performance !== undefined && performance.costBasis.isNonZero() ? <MoneyText value={performance.unrealizedGain} sign="signed" /> : null}
                </td>
                <td />
              </tr>
            </tfoot>}
          </table>
        </ScrollRegion>
      )}
      {phone && performance !== undefined && <AccountFlows performance={performance} />}
      {/* Board: "Add holding" is a full-width row under the holdings on a phone. */}
      {phone && !readOnly && (
        <Button ref={addRef} variant="ghost" fullWidth className="investments-add-row" aria-expanded={adding} onClick={() => setAdding((v) => !v)}>
          <Plus size={18} aria-hidden="true" />Add holding
        </Button>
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

      {!readOnly && (phone && !adding && editing === undefined ? null : (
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
          <HoldingForm
            accountId={account.id}
            accountName={account.name}
            onSave={data.saveHolding}
            cancellable={phone}
            onDone={(message) => { onMessage(message); setAdding(false); if (phone) addRef.current?.focus(); }}
          />
        )
      ))}

      <ConfirmDialog
        open={pendingDelete !== null}
        title={`Delete ${pendingDelete?.holding.name ?? ''}?`}
        confirmLabel={phone ? 'Delete' : `Confirm delete ${pendingDelete?.holding.name ?? ''} and its prices`}
        cancelLabel="Keep"
        busy={deleteBusy}
        error={deleteError === null ? null : `That holding was not deleted: ${deleteError}`}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => void confirmDelete()}
        finalFocus={() => {
          // The row is gone: land on its account's heading.
          const target = deletedRef.current ? headingRef.current : null;
          deletedRef.current = false;
          return target;
        }}
      >
        {pendingDelete !== null && phone && (
          <p>{pendingDelete.prices.length === 0 ? 'No recorded prices.' : `Its ${plural(pendingDelete.prices.length, 'price', 'prices')} ${pendingDelete.prices.length === 1 ? 'goes' : 'go'} too.`}</p>
        )}
        {pendingDelete !== null && !phone && (
          <p>
            <strong>“{pendingDelete.holding.name}”</strong> in {account.name} and its{' '}
            {plural(pendingDelete.prices.length, 'recorded price', 'recorded prices')} are deleted. Ledger transactions
            and balances are not changed.
          </p>
        )}
      </ConfirmDialog>
    </section>
  );
}

/** The allocation bar by asset class, shared by the phone's own card and the web's gains section. */
function AllocationBar({ model }: { readonly model: InvestmentsModel }): ReactElement | null {
  const allocationItems = model.performance.allocation.map((slice) => ({ id: slice.assetClass, value: slice.value }));
  const shares = shareTexts(allocationItems, model.currency);
  if (allocationItems.length === 0) return null;
  return <CompositionBar
    title="Allocation by asset class"
    testId="allocation-by-class"
    items={allocationItems.map((item) => ({ id: item.id, label: ASSET_CLASS_LABELS[item.id], value: item.value, shareText: shares.get(item.id) ?? null }))}
  />;
}

/**
 * The phone's Portfolio hero (Meridian phone redesign, Portfolio screen): total value centred, the
 * total gain with an arrow and a sign, and how much of net worth is invested; then the allocation card.
 */
function PhoneSummary({ model }: { readonly model: InvestmentsModel }): ReactElement {
  const p = model.performance;
  const share = investedShareBp(model);
  const arrow = p.gain.isNegative() ? '▼' : p.gain.isZero() ? '' : '▲';
  return (
    <>
      <section className="investments-summary investments-hero m-card m-card--hero m-fit-box" aria-labelledby="investments-total-heading">
        <div className="meridian-with-info investments-hero__head">
          <h2 id="investments-total-heading" className="investments-summary__label">Total value</h2>
          <InfoTip label="net worth">
            <span data-testid="investments-net-worth-note">
              Holdings value is entered by you and is <strong>not included in net worth</strong> (the ledger&apos;s book
              figure, which counts each account&apos;s ledger balance, shown with every account below).
            </span>
          </InfoTip>
        </div>
        <FitFigure value={model.total} className="investments-hero__figure"><MoneyText quietCode value={model.total} testId="investments-total" /></FitFigure>
        <p className="investments-hero__change" data-testid="investments-hero-gain">
          {arrow !== '' && <span aria-hidden="true">{arrow} </span>}
          <MoneyText value={p.gain} sign="signed" tone={p.gain.isNegative() ? 'negative' : p.gain.isPositive() ? 'positive' : 'neutral'} />
          {p.gainBp !== null && <> ({pct(p.gainBp)})</>} total gain
        </p>
        {model.unpricedCount > 0 && (
          <p className="investments-note">{plural(model.unpricedCount, 'holding', 'holdings')} {model.unpricedCount === 1 ? 'has' : 'have'} no price</p>
        )}
        {share !== null && <p className="investments-hero__chip" data-testid="investments-invested-share">{basisPointsText(share)} of your net worth is invested</p>}
      </section>
      {p.allocation.length > 0 && (
        <section className="investments-allocation-card m-card" aria-labelledby="investments-allocation-heading">
          <h2 id="investments-allocation-heading">Allocation</h2>
          <div className="investments-allocation"><AllocationBar model={model} /></div>
        </section>
      )}
    </>
  );
}

function Summary({ model }: { readonly model: InvestmentsModel }): ReactElement {
  const phone = useIsPhone();
  if (phone) return <PhoneSummary model={model} />;
  return (
    <section className="investments-summary m-card" aria-labelledby="investments-total-heading">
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
        Holdings value is entered by you and is <strong>not included in net worth</strong> (the ledger&apos;s book
        figure, which counts each account&apos;s ledger balance, shown with every account below).
      </p>
    </section>
  );
}

function Portfolio({ model }: { readonly model: InvestmentsModel }): ReactElement {
  const p = model.performance;
  const allocationItems = p.allocation.map((slice) => ({ id: slice.assetClass, value: slice.value }));
  const accountItems = p.accounts.filter((a) => a.marketValue.isPositive()).map((a) => ({ id: a.account.id, value: a.marketValue }));
  const accountShares = shareTexts(accountItems, model.currency);
  const phone = useIsPhone();
  const note = (text: string): string | undefined => (phone ? undefined : text);
  // Shown only when it says something the lead value does not (an unpriced account kept at its ledger balance).
  const marketValueDiffers = !p.marketValue.equals(model.total);
  const marketValue = <Readout label="Market value" value={<MoneyText value={p.marketValue} sign="auto" testId="portfolio-market-value" />} note={note('holdings value where every holding is priced, else ledger balance')} />;
  const netContributions = <Readout label="Net contributions" value={<MoneyText value={p.netContributions} sign="auto" testId="portfolio-net-contributions" />} note={note('money in − money out, from the ledger')} />;
  const totalGain = (
    <Readout
      label="Total gain"
      value={<MoneyText value={p.gain} sign="signed" tone={p.gain.isNegative() ? 'negative' : p.gain.isPositive() ? 'positive' : 'neutral'} testId="portfolio-gain" />}
      note={<span data-testid="portfolio-gain-pct">{pct(p.gainBp)} on net contributions</span>}
    />
  );
  const unrealized = <Readout label="Unrealized gain on cost basis" value={<MoneyText value={p.unrealizedGain} sign="signed" testId="portfolio-unrealized" />} note={note('holdings with a recorded cost basis')} />;
  const income = <Readout label="Income received" value={<MoneyText value={p.income} sign="auto" />} note={note('dividends and interest recorded as income')} />;
  const netWorthRow = (
    <ReadoutRow minWidth="11rem" testId="investments-market-net-worth">
      <Readout label="Net worth (ledger)" value={<MoneyText value={model.ledgerNetWorth} sign="auto" />} />
      <Readout label="Market adjustment" value={<MoneyText value={p.marketAdjustment} sign="signed" testId="market-adjustment" />} />
      <Readout label="Net worth at market value" value={<MoneyText value={model.marketNetWorth} sign="auto" testId="market-net-worth" />} />
    </ReadoutRow>
  );
  return (
    <section className="investments-portfolio m-card" aria-labelledby="investments-portfolio-heading">
      <h2 id="investments-portfolio-heading">{phone ? 'Gains' : 'Gains and allocation'}</h2>
      {phone ? (
        <>
          <ReadoutRow minWidth="11rem">{marketValueDiffers && marketValue}{totalGain}</ReadoutRow>
          <MoreFigures>
            <ReadoutRow minWidth="11rem">{netContributions}{unrealized}{income}</ReadoutRow>
            {netWorthRow}
          </MoreFigures>
        </>
      ) : (
        <>
          <ReadoutRow minWidth="11rem">{marketValueDiffers && marketValue}{netContributions}{totalGain}{unrealized}{income}</ReadoutRow>
          {netWorthRow}
        </>
      )}
      {p.partialAccountCount > 0 && (
        <Callout tone="attention" role="note">
          {plural(p.partialAccountCount, 'account has', 'accounts have')} holdings without a price and {p.partialAccountCount === 1 ? 'stays' : 'stay'} at the ledger balance in these figures.
        </Callout>
      )}
      {/* On a phone the allocation has its own card under the total (the redesign's Portfolio screen). */}
      {!phone && allocationItems.length > 0 && (
        <div className="investments-allocation">
          <h3>Allocation by asset class</h3>
          <AllocationBar model={model} />
        </div>
      )}
      {accountItems.length > 1 && (
        <div className="investments-allocation">
          <h3>By account</h3>
          <CompositionBar
            title="Market value by account"
            testId="allocation-by-account"
            items={accountItems.map((item) => ({ id: item.id, label: p.accounts.find((a) => a.account.id === item.id)!.account.name, value: item.value, shareText: accountShares.get(item.id) ?? null }))}
          />
        </div>
      )}
    </section>
  );
}

/**
 * Where prices come from: the automatic fetch's status and per-holding
 * problems. One callout, always the same live region, so a change in its
 * content is announced rather than the region being replaced.
 */
function PricesStatus({ prices }: { readonly prices: PriceSyncState }): ReactElement {
  const flagged = prices.hasKey && !prices.running && prices.flagged.length > 0;
  let body: ReactElement | string;
  if (prices.running) body = 'Updating prices…';
  else if (!prices.hasKey) {
    body = (
      <>
        Prices are entered by you. To fetch daily closing prices automatically, add a free Twelve Data key in{' '}
        <Link className="investments-link" to="/settings/ai-providers">Settings</Link>.
      </>
    );
  } else if (flagged) {
    body = <ul className="investments-price-flags">{prices.flagged.map((f) => <li key={f.holdingId}>{f.name}: {f.message}</li>)}</ul>;
  } else if (prices.coolingDown) body = 'Prices were just updated.';
  else if (prices.lastFetch === null) body = 'Prices have not been fetched yet.';
  else body = `Prices updated ${formatDate(prices.lastFetch.date)}. These are closing prices, so the latest can be a day behind.`;
  return <Callout tone={flagged ? 'attention' : 'info'} role="status" title="Prices">{body}</Callout>;
}

export function InvestmentsPage({ data, prices }: { readonly data: InvestmentsData; readonly prices?: PriceSyncState }): ReactElement {
  const [message, setMessage] = useState<string | null>(null);
  const { model } = data;
  const phone = useIsPhone();

  return (
    <>
    <PageHeader
      title={phone ? 'Portfolio' : 'Investments'}
      {...(phone ? { back: 'more' as const } : {})}
      {...(prices !== undefined && prices.hasKey && !phone
        ? { actions: <ActionButton icon={RefreshCw} label={prices.running ? 'Refreshing…' : 'Refresh prices'} variant="ghost"
            onClick={() => { if (!prices.running) prices.refresh(); }} aria-disabled={prices.running || undefined}>
            <RefreshCw size={16} aria-hidden={true} /> {prices.running ? 'Refreshing…' : 'Refresh prices'}
          </ActionButton> }
        : {})}
    />
    <div className="investments-page">
      {prices !== undefined && (!phone || prices.hasKey) && model !== null && model.accounts.length > 0 && <PricesStatus prices={prices} />}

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
          {model.accounts.length > 0 && <Summary model={model} />}
          {model.accounts.length === 0 ? (
            <EmptyState
              title="No investment accounts yet"
              guidance={phone ? 'Add an investment account in Settings.' : 'Create an account with the Investment type, then record its holdings and prices here.'}
              action={<Link className="investments-link" to="/settings/accounts">{phone ? 'Open Settings' : 'Open Settings →'}</Link>}
            />
          ) : (
            model.accounts.map((section) => (
              <AccountSection
                key={section.account.id}
                section={section}
                performance={model.performance.accounts.find((a) => a.account.id === section.account.id)}
                data={data}
                onMessage={setMessage}
              />
            ))
          )}
          {phone && prices && !prices.hasKey && model.accounts.length > 0 && <PricesStatus prices={prices} />}
          {/* Holdings come straight after the one value; gains, allocation and the method follow. */}
          {model.accounts.length > 0 && <Portfolio model={model} />}
          <details className="calculation-details">
            <summary>How this is calculated</summary>
            <p>Record what each investment account holds, a manual price per unit and, optionally, what you paid. Current value is quantity × the latest price, rounded to the cent. Contributions, withdrawals, income and fees come from each account's ledger. Prices are yours, or fetched once a day from Twelve Data if you add a key in Settings; a price you enter for a date is never replaced by a fetched one.</p>
            <p>The market-value view beside it swaps in holdings value for accounts whose holdings are all priced, and shows the difference.</p>
          </details>
        </>
      )}
    </div>
    </>
  );
}
