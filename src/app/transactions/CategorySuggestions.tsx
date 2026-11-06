/**
 * "Suggest categories": ask the AI provider chosen in Settings for a category
 * per row, then review them one by one (issue 133).
 *
 * First step: who receives what, a preview of exactly what is sent, and
 * consent for this session (separate from receipts and the assistant). Second
 * step: each row with its suggestion in a category picker, to accept (saved
 * at once, like a manual edit), change, or skip. Nothing is written without
 * that per-row Accept.
 */

import { useEffect, useId, useMemo, useRef, useState, type ReactElement } from 'react';
import { Link } from 'react-router';
import { AI_PROVIDERS, aiSettingsStore, readiness, useAiSettings, type AiSettingsStore, type ChatDeps } from '../../ai';
import { Button, Callout, Checkbox, Dialog, MoneyText, SelectField } from '../../components/ui';
import type { Category } from '../../domain/categorization/category';
import type { Transaction } from '../../domain/ledger/transaction';
import type { Store } from '../../store';
import { formatDate } from '../format/dates';
import { categorizeTransactions } from './categorization-commands';
import { buildSuggestionRequest, MAX_SUGGESTION_ROWS, SUGGESTION_INSTRUCTIONS, suggestCategories } from './category-suggestions';
import './CategorySuggestions.css';

export interface CategorySuggestionsProps {
  readonly open: boolean;
  /** The rows to suggest for: the selection, or the uncategorized rows in view. */
  readonly rows: readonly Transaction[];
  readonly categories: readonly Category[];
  readonly store: Store;
  readonly onClose: () => void;
  /** Called with the transaction's id after each accepted suggestion is saved. */
  readonly onSaved: (id: string) => void | Promise<void>;
  readonly finalFocus?: () => HTMLElement | null;
  readonly settingsStore?: AiSettingsStore;
  readonly chatDeps?: ChatDeps;
}

type RowState = { readonly categoryId: string; readonly suggested: boolean; readonly done?: 'saved' | 'skipped' };

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function CategorySuggestions({ open, rows, categories, store, onClose, onSaved, finalFocus, settingsStore, chatDeps }: CategorySuggestionsProps): ReactElement {
  const titleId = useId();
  const aiStore = settingsStore ?? aiSettingsStore();
  const ai = readiness(useAiSettings(aiStore), 'categories');
  // Fixed while the dialog is open, so a reload after a save does not reshuffle the list.
  const request = useMemo(() => (open ? buildSuggestionRequest(rows, categories) : null), [open]);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<Map<string, RowState> | null>(null);
  const reviewHeadingRef = useRef<HTMLHeadingElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const doneRef = useRef<HTMLButtonElement>(null);
  // After Accept or Skip removes the row's controls: the next undecided row's picker, or Done.
  const [focusTarget, setFocusTarget] = useState<string | null>(null);

  useEffect(() => {
    if (!open) { setConsent(false); setBusy(false); setError(null); setReview(null); setFocusTarget(null); }
  }, [open]);
  useEffect(() => { if (review !== null) reviewHeadingRef.current?.focus(); }, [review !== null]);
  useEffect(() => {
    if (focusTarget === null) return;
    const row = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-row-id]') ?? [])].find((el) => el.dataset.rowId === focusTarget);
    (row?.querySelector('select') ?? doneRef.current)?.focus();
    setFocusTarget(null);
  }, [focusTarget]);

  const active = categories.filter((c) => !c.archived);
  const options = [{ value: '', label: 'Choose…' }, ...active.map((c) => ({ value: c.id, label: c.name }))];
  const nameOf = (id: string): string => categories.find((c) => c.id === id)?.name ?? 'that category';

  async function ask(): Promise<void> {
    if (request === null || (ai.state !== 'ready' && ai.state !== 'needs-consent')) return;
    if (ai.state === 'needs-consent') {
      if (!consent) return;
      aiStore.grantConsent(ai.provider, ai.model.id, 'categories');
    }
    setBusy(true); setError(null);
    try {
      const found = await suggestCategories({ provider: ai.provider, model: ai.model, apiKey: ai.apiKey, request, categories }, chatDeps);
      setReview(new Map(request.rows.map((t) => {
        const suggestion = found.get(t.id);
        return [t.id, { categoryId: suggestion ?? '', suggested: suggestion !== undefined }];
      })));
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  function update(id: string, next: RowState): void {
    setReview((current) => (current === null ? current : new Map(current).set(id, next)));
  }

  /** The first undecided row after `id` (wrapping round), or Done when every row is decided. */
  function focusAfter(id: string): void {
    const rows = request?.rows ?? [];
    const at = rows.findIndex((t) => t.id === id);
    const next = [...rows.slice(at + 1), ...rows.slice(0, at)].find((t) => review?.get(t.id)?.done === undefined);
    setFocusTarget(next?.id ?? 'done');
  }

  function skip(t: Transaction, state: RowState): void {
    update(t.id, { ...state, done: 'skipped' });
    focusAfter(t.id);
  }

  async function accept(t: Transaction, state: RowState): Promise<void> {
    if (busy || state.categoryId === '') return;
    setBusy(true); setError(null);
    try {
      await categorizeTransactions(store, [t.id], state.categoryId);
      update(t.id, { ...state, done: 'saved' });
      focusAfter(t.id);
      await onSaved(t.id);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  function sendStep(): ReactElement {
    if (request === null) return <></>;
    if (request.rows.length === 0) {
      return <p>None of these rows can take a suggestion. Only income and spending with a description can; transfers and split rows are left out.</p>;
    }
    if (ai.state === 'no-provider' || ai.state === 'no-key' || ai.state === 'no-model') {
      return (
        <Callout tone="attention" role="note">
          Suggestions need an AI provider. <Link to="/settings/ai-providers">Set one up in Settings, under AI providers</Link>.
        </Callout>
      );
    }
    const provider = AI_PROVIDERS[ai.provider];
    const count = request.rows.length;
    return <>
      <p>
        The descriptions of {count} {count === 1 ? 'transaction' : 'transactions'}, whether each is money in or out, and your
        category names will be sent to <strong>{provider.label} → {ai.model.label}</strong>. It is seen by {provider.recipients} No
        amounts, dates, balances, account names or notes are sent.
      </p>
      {request.skipped > 0 && <p>{request.skipped} selected {request.skipped === 1 ? 'row is' : 'rows are'} left out: transfers, split rows and rows with no description.</p>}
      {request.overLimit > 0 && <p>Only the first {MAX_SUGGESTION_ROWS} are sent; {request.overLimit} more can be done next time.</p>}
      <details className="cat-suggest__preview">
        <summary>Preview exactly what is sent</summary>
        <p>Instructions:</p>
        <pre>{SUGGESTION_INSTRUCTIONS}</pre>
        <p>Your data:</p>
        <pre data-testid="cat-suggest-preview">{request.input.context}</pre>
      </details>
      {ai.state === 'needs-consent' && (
        <Checkbox
          label={`Send these to ${provider.label} (${ai.model.label}) for category suggestions, for this browser session`}
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
        />
      )}
    </>;
  }

  function reviewStep(current: Map<string, RowState>): ReactElement {
    const rowsInView = request?.rows ?? [];
    const suggestedCount = [...current.values()].filter((s) => s.suggested).length;
    return <>
      <p role="status">
        {suggestedCount === rowsInView.length
          ? 'Check each suggestion. Accept saves it; nothing is saved otherwise.'
          : `${suggestedCount} of ${rowsInView.length} got a suggestion. Check each one. Accept saves it; nothing is saved otherwise.`}
      </p>
      <ul ref={listRef} className="cat-suggest__list">
        {rowsInView.map((t) => {
          const state = current.get(t.id)!;
          const date = formatDate(String(t.date));
          // The date tells apart rows with the same description, for every control's name too.
          const text = `${t.memo ?? ''}, ${date}`;
          return (
            <li key={t.id} className="cat-suggest__row" data-testid="cat-suggest-row" data-row-id={t.id}>
              <div className="cat-suggest__what">
                <span className="cat-suggest__text">{t.memo} <span className="cat-suggest__date">{date}</span></span>
                <MoneyText value={t.amount} />
              </div>
              {state.done === 'saved' ? (
                <p className="cat-suggest__done">Saved as {nameOf(state.categoryId)}.</p>
              ) : state.done === 'skipped' ? (
                <p className="cat-suggest__done">Skipped.</p>
              ) : (
                <div className="cat-suggest__decide">
                  <SelectField
                    label={`Category for ${text}`}
                    {...(state.suggested ? {} : { helper: 'No suggestion' })}
                    value={state.categoryId}
                    onChange={(e) => update(t.id, { ...state, categoryId: e.target.value })}
                    options={options}
                  />
                  <Button size="sm" variant="primary" aria-label={`Accept for ${text}`}
                    aria-disabled={busy || state.categoryId === '' ? true : undefined}
                    onClick={() => void accept(t, state)}>Accept</Button>
                  <Button size="sm" variant="ghost" aria-label={`Skip ${text}`} onClick={() => skip(t, state)}>Skip</Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>;
  }

  const canAsk = request !== null && request.rows.length > 0 && (ai.state === 'ready' || (ai.state === 'needs-consent' && consent));

  return (
    <Dialog open={open} labelledBy={titleId} onDismiss={onClose} dismissible={!busy} {...(finalFocus !== undefined ? { finalFocus } : {})}>
      <h2 id={titleId} className="meridian-dialog__title">Suggest categories</h2>
      <div className="meridian-dialog__body">
        {error !== null && <p role="alert" className="meridian-dialog__error">{error}</p>}
        {review === null ? sendStep() : <>
          <h3 ref={reviewHeadingRef} tabIndex={-1} className="meridian-visually-hidden">Review suggestions</h3>
          {reviewStep(review)}
        </>}
      </div>
      <div className="meridian-dialog__actions">
        {review === null && ai.state !== 'no-provider' && ai.state !== 'no-key' && ai.state !== 'no-model' && request !== null && request.rows.length > 0 && (
          <Button variant="primary" disabled={busy || !canAsk} onClick={() => void ask()}>{busy ? 'Asking…' : 'Get suggestions'}</Button>
        )}
        <Button ref={doneRef} variant="ghost" disabled={busy} onClick={onClose}>{review === null ? 'Cancel' : 'Done'}</Button>
      </div>
    </Dialog>
  );
}
