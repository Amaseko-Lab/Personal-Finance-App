/**
 * Two parts of the approved Ask board (`meridian-ds/board/Ask.dc.html`) that
 * sit under an answer, shared by the phone and desktop pages:
 *
 *   - {@link AnswerList}: the month's biggest spends as rows (shop, date and
 *     category, amount), worked out on this device, with a link to the
 *     filtered transactions.
 *   - {@link ProposalCard}: "Check before I do this", one per change the AI
 *     proposed. A move lists every transaction it would touch, each with its
 *     own tick; an add shows its date, amount and category and lets the
 *     person pick the account. Nothing is written until Confirm. Once done, a
 *     green row says what changed, with Undo; "Not now" leaves a note that
 *     nothing changed.
 */

import { useId, useState, type ReactElement } from 'react';
import { Link } from 'react-router';
import { Check, ChevronRight } from 'lucide-react';
import { MoneyText, formatMoney } from '../../components/ui';
import { formatDate } from '../format/dates';
import type { AssistantProposal } from './proposals';
import type { AssistantReply } from './types';
import type { AssistantData } from './useAssistant';
import './AssistantCards.css';

export function AnswerList({ list }: { readonly list: NonNullable<AssistantReply['list']> }): ReactElement {
  return (
    <div className="ask-list-block">
      <ul className="ask-list" aria-label={list.title}>
        {list.items.map((item) => (
          <li key={item.id} className="ask-list__row">
            <span className="ask-list__text"><span className="ask-list__name">{item.name}</span><span className="ask-list__sub">{item.sub}</span></span>
            <span className="ask-list__amount"><MoneyText value={item.amount} /></span>
          </li>
        ))}
      </ul>
      {list.href !== undefined
        ? <Link className="ask-list__source m-press" to={list.href}>{list.source}<ChevronRight size={16} aria-hidden={true} /></Link>
        : <span className="ask-list__source">{list.source}</span>}
    </div>
  );
}

function plural(n: number, one: string): string {
  return `${n} ${one}${n === 1 ? '' : 's'}`;
}

function title(proposal: AssistantProposal, ticked: number): string {
  if (proposal.kind === 'recategorise') return `Move ${plural(ticked, 'transaction')} to ${proposal.categoryName}`;
  return proposal.direction === 'out' ? `Add a spend: ${proposal.shop}` : `Add money in: ${proposal.shop}`;
}

export function ProposalCard({ proposal, data }: { readonly proposal: AssistantProposal; readonly data: AssistantData }): ReactElement {
  const status = data.proposalStatus(proposal.id);
  const titleId = useId();
  const accountId = useId();
  const [ticked, setTicked] = useState<ReadonlySet<string>>(
    () => new Set(proposal.kind === 'recategorise' ? proposal.rows.map((r) => r.transactionId) : []),
  );
  const [account, setAccount] = useState<string>(data.defaultAccountId ?? '');

  if (status.state === 'dismissed') {
    return <p className="ask-proposal-note" role="status">Okay, nothing changed.</p>;
  }
  if (status.state === 'done' || status.state === 'undoing') {
    return (
      <div className="ask-proposal-done" role="status">
        <span className="ask-proposal-done__tick"><Check size={16} aria-hidden={true} /></span>
        <span className="ask-proposal-done__text">
          {status.doneText}
          {status.error !== undefined && <span className="ask-proposal__error">{status.error}</span>}
        </span>
        <button type="button" className="ask-proposal-done__undo m-press" disabled={status.state === 'undoing'} onClick={() => data.undoProposal(proposal.id)}>
          Undo
        </button>
      </div>
    );
  }

  const saving = status.state === 'saving';
  const chosenAccount = account !== '' ? account : (data.defaultAccountId ?? '');
  const canConfirm = !saving && (proposal.kind === 'recategorise' ? ticked.size > 0 : chosenAccount !== '');
  const confirm = (): void => {
    if (!canConfirm) return;
    data.confirmProposal(proposal, proposal.kind === 'recategorise' ? { transactionIds: [...ticked] } : { accountId: chosenAccount });
  };

  return (
    <section className="ask-proposal" aria-labelledby={titleId}>
      <span className="ask-proposal__eyebrow">Check before I do this</span>
      <h3 id={titleId} className="ask-proposal__title">{title(proposal, proposal.kind === 'recategorise' ? ticked.size : 1)}</h3>
      {proposal.kind === 'recategorise' ? (
        <ul className="ask-proposal__rows" aria-label="Transactions to move">
          {proposal.rows.map((row) => {
            const on = ticked.has(row.transactionId);
            return (
              <li key={row.transactionId}>
                <label className="ask-proposal__pick">
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={saving}
                    onChange={() => setTicked((prev) => {
                      const next = new Set(prev);
                      if (next.has(row.transactionId)) next.delete(row.transactionId);
                      else next.add(row.transactionId);
                      return next;
                    })}
                    aria-label={`${row.shop}, ${formatDate(row.date)}, ${formatMoney(row.amount)}, now ${row.from}`}
                  />
                  <span className="ask-proposal__pick-text">
                    <span className="ask-proposal__pick-name">{row.shop}</span>
                    <span className="ask-proposal__pick-sub">{formatDate(row.date)} · now {row.from}</span>
                  </span>
                  <span className="ask-proposal__pick-amount"><MoneyText value={row.amount} /></span>
                </label>
              </li>
            );
          })}
        </ul>
      ) : (
        <dl className="ask-proposal__facts">
          <div><dt>Date</dt><dd>{formatDate(proposal.date)}</dd></div>
          <div><dt>{proposal.direction === 'out' ? 'Money out' : 'Money in'}</dt><dd><MoneyText value={proposal.amount} /></dd></div>
          <div><dt>Category</dt><dd>{proposal.categoryName}</dd></div>
          <div>
            <dt><label htmlFor={accountId}>Account</label></dt>
            <dd>
              {data.proposalAccounts.length === 0
                ? 'No open account to add it to'
                : (
                  <select id={accountId} className="ask-proposal__select" value={chosenAccount} disabled={saving} onChange={(e) => setAccount(e.target.value)}>
                    {data.proposalAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                )}
            </dd>
          </div>
        </dl>
      )}
      {status.error !== undefined && <p className="ask-proposal__error" role="alert">{status.error}</p>}
      <div className="ask-proposal__buttons">
        <button type="button" className="ask-button ask-button--quiet m-press" disabled={saving} onClick={() => data.dismissProposal(proposal.id)}>Not now</button>
        <button type="button" className="ask-button ask-button--primary ask-proposal__confirm m-press" disabled={!canConfirm} onClick={confirm}>
          <Check size={18} aria-hidden={true} />{saving ? 'Saving…' : 'Confirm'}
        </button>
      </div>
    </section>
  );
}

/** The proposals under one answer, and a line when some were dropped as invalid. */
export function Proposals({ proposals, dropped, data }: {
  readonly proposals: readonly AssistantProposal[];
  readonly dropped: number;
  readonly data: AssistantData;
}): ReactElement | null {
  if (proposals.length === 0 && dropped === 0) return null;
  return (
    <>
      {proposals.map((p) => <ProposalCard key={p.id} proposal={p} data={data} />)}
      {dropped > 0 && (
        <p className="ask-proposal-note" role="status">
          {plural(dropped, 'suggested change')} could not be checked against your data, so {dropped === 1 ? 'it is' : 'they are'} not shown.
        </p>
      )}
    </>
  );
}
