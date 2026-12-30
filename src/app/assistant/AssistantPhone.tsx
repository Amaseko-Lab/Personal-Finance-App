/**
 * Ask Meridian on a phone, as on the approved board (`meridian-ds/board/Ask.dc.html`).
 *
 * The Meridian mark and "Ask Meridian" as the title; a chip that says who answers and opens the
 * "Answer with" sheet; a New chat button once there is a conversation. With no conversation the
 * page asks "What do you want to know?" over four suggested questions. Questions go in a round
 * field above the tab bar with a round Send button.
 *
 * Answers keep the two layers of the desktop page: the prose, labelled with who wrote it, and the
 * figures, always worked out on this device, each naming its source and linking to its page.
 *
 * Choosing an AI provider never sends anything by itself: the first question of a session shows
 * the "Before I send anything" card in the conversation, saying what is sent and to whom, with the
 * exact text behind "See what is sent". Agree sends the waiting question; Use built-in answers it
 * on this device instead.
 *
 * A spending answer lists the month's biggest spends (worked out on this device). When the AI
 * proposes a change, each one shows as the board's "Check before I do this" card
 * (`AssistantCards.tsx`): nothing is written until Confirm, and Undo follows. The board's Speak
 * button is not built: there is no speech input yet.
 */

import { useEffect, useRef, useState, type FormEvent, type ReactElement } from 'react';
import { Link } from 'react-router';
import { Check, ChevronDown, ChevronRight, Send, SquarePen, Sparkles } from 'lucide-react';
import { AI_PROVIDERS } from '../../ai';
import { Callout, Drawer, InfoTip, MoneyText, formatMoney } from '../../components/ui';
import { SYSTEM_PROMPT } from './cloud';
import { dataSliceJson } from './data-slice';
import { STARTER_QUESTIONS } from './engine';
import type { AssistantFact, AssistantMessage } from './types';
import type { AssistantData } from './useAssistant';
import { AnswerList, Proposals } from './AssistantCards';
import './AssistantPhone.css';

const SETTINGS_LINK = '/settings/ai-providers';
const STARTERS = 4;
const AI_CAUTION = 'AI-generated text can be wrong. The figures below are calculated by Meridian from your ledger.';

function Mark({ width, height }: { readonly width: number; readonly height: number }): ReactElement {
  return (
    <svg width={width} height={height} viewBox="260 360 740 490" aria-hidden="true" focusable="false">
      <path d="M 315 822 L 395 822 Q 415 822 430 805 L 555 640 Q 590 605 625 632 L 668 662 L 602 582 Q 542 528 480 582 L 296 785 Q 285 822 315 822 Z" fill="var(--m-mark)" />
      <path d="M 578 822 L 660 822 Q 680 822 695 805 L 878 568 Q 912 532 938 558 C 930 520 905 490 865 490 C 840 490 818 500 800 518 L 562 790 Q 552 822 578 822 Z" fill="var(--m-mark)" />
      <circle cx="934" cy="429" r="44" fill="var(--m-mint)" />
    </svg>
  );
}

/** Who will answer the next question: an AI model only once one is set up and chosen. */
function answerer(data: AssistantData): { readonly ai: boolean; readonly short: string; readonly long: string } {
  const { ai } = data;
  if (data.answerWith === 'ai' && (ai.state === 'ready' || ai.state === 'needs-consent')) {
    return { ai: true, short: ai.model.label, long: `AI provider, ${AI_PROVIDERS[ai.provider].label} ${ai.model.label}` };
  }
  return { ai: false, short: 'Built-in', long: 'Built-in, on this device' };
}

/** What the AI choice needs before it can answer, in a few words. */
function aiStatus(data: AssistantData): string {
  const { ai } = data;
  switch (ai.state) {
    case 'no-provider': return 'No AI provider yet. Set one up in Settings.';
    case 'no-key': return `Add your ${AI_PROVIDERS[ai.provider].label} API key in Settings.`;
    case 'no-model': return `Choose an ${AI_PROVIDERS[ai.provider].label} model in Settings.`;
    default: return `${AI_PROVIDERS[ai.provider].label} · ${ai.model.label}, with your own key`;
  }
}

function FactRow({ fact }: { readonly fact: AssistantFact }): ReactElement {
  const value = fact.value.kind === 'money'
    ? <MoneyText value={fact.value.money} sign={fact.value.signed === true ? 'signed' : 'auto'} tone={fact.value.money.isNegative() ? 'negative' : 'neutral'} />
    : <span className="num">{fact.value.text}</span>;
  // The link's name carries everything the row shows, so a screen reader hears the figure and its source too.
  const spoken = fact.value.kind === 'money' ? formatMoney(fact.value.money, fact.value.signed === true ? 'signed' : 'auto') : fact.value.text;
  const body = (
    <>
      <span className="ask-fact__text"><span className="ask-fact__name">{fact.label}</span><span className="ask-fact__source">{fact.source}</span></span>
      <span className="ask-fact__value">{value}</span>
      {fact.href !== undefined && <ChevronRight className="ask-fact__chevron" size={18} aria-hidden={true} />}
    </>
  );
  return (
    <li data-testid={`fact-${fact.id}`}>
      {fact.href !== undefined
        ? <Link className="ask-fact ask-fact--link" to={fact.href} aria-label={`Open ${fact.label}, ${fact.source}, ${spoken}`}>{body}</Link>
        : <span className="ask-fact">{body}</span>}
    </li>
  );
}

function Answer({ message, onAsk, disabled, data }: { readonly message: AssistantMessage; readonly onAsk: (q: string) => void; readonly disabled: boolean; readonly data: AssistantData }): ReactElement | null {
  const reply = message.reply;
  if (reply === undefined) return null;
  const generated = reply.provider.generated;
  return (
    <>
      <article className="ask-answer" aria-label={`Answer from ${reply.provider.label}`}>
        <span className="ask-answer__by" data-ai={generated || undefined}>
          <Sparkles size={13} aria-hidden={true} />{generated ? reply.provider.label : 'Built-in'}
        </span>
        {message.error !== undefined && (
          <Callout tone="negative" role="alert">{message.errorFrom ?? 'The AI provider'} could not answer: {message.error}</Callout>
        )}
        {reply.text.map((paragraph, index) => <p key={index} className="ask-answer__text">{paragraph}</p>)}
        {generated && (
          <div className="ask-answer__caution meridian-with-info"><span>AI text can be wrong.</span><InfoTip label="AI text">{AI_CAUTION}</InfoTip></div>
        )}
        {reply.list !== undefined && <AnswerList list={reply.list} />}
        {reply.facts.length > 0 && (
          <ul className="ask-facts" aria-label="Figures from your data">
            {reply.facts.map((fact) => <FactRow key={fact.id} fact={fact} />)}
          </ul>
        )}
      </article>
      <Proposals proposals={message.proposals ?? []} dropped={message.droppedProposals ?? 0} data={data} />
      {reply.suggestions.length > 0 && (
        <div className="ask-actions" role="group" aria-label="Follow-up questions">
          {reply.suggestions.map((s) => (
            <button key={s} type="button" className="ask-action m-press" disabled={disabled} onClick={() => onAsk(s)}>
              <Sparkles size={14} aria-hidden={true} />{s}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** "Before I send anything": asked once per session, before the first question goes to the provider. */
function Consent({ data, onAgree, onBuiltIn }: { readonly data: AssistantData; readonly onAgree: () => void; readonly onBuiltIn: () => void }): ReactElement | null {
  const [showSent, setShowSent] = useState(false);
  const { ai } = data;
  if (ai.state !== 'needs-consent' && ai.state !== 'ready') return null;
  const provider = AI_PROVIDERS[ai.provider];
  return (
    <section className="ask-consent" aria-labelledby="ask-consent-title">
      <h2 id="ask-consent-title" className="ask-consent__eyebrow">Before I send anything</h2>
      <p className="ask-consent__text">
        To answer with {ai.model.label}, Meridian sends {provider.label} a summary with each question: totals, balances by
        account type, and budget, goal and plan figures, with your category, goal and plan names. It also sends this
        month's top shops and up to 20 of its biggest spends, each with its date, shop, amount and category. No account
        names or notes. Your question and up to six earlier answers go too. It is seen by {provider.recipients} If it
        suggests a change, nothing is saved until you check and confirm it. This is asked once per session.
      </p>
      {showSent && (
        <pre className="ask-consent__sent" data-testid="assistant-data-preview">
          {SYSTEM_PROMPT}{'\n\n'}{data.slice === null ? 'Loading…' : dataSliceJson(data.slice)}
        </pre>
      )}
      <button type="button" className="ask-consent__toggle" aria-expanded={showSent} onClick={() => setShowSent((v) => !v)}>
        {showSent ? 'Hide what is sent' : 'See what is sent'}
      </button>
      <div className="ask-consent__buttons">
        <button type="button" className="ask-button ask-button--quiet m-press" onClick={onBuiltIn}>Use built-in</button>
        <button type="button" className="ask-button ask-button--primary m-press" onClick={onAgree}>Agree for this session</button>
      </div>
    </section>
  );
}

function ModeSheet({ data, open, onOpenChange }: { readonly data: AssistantData; readonly open: boolean; readonly onOpenChange: (open: boolean) => void }): ReactElement {
  const options = [
    { id: 'built-in' as const, title: 'Built-in', sub: 'Worked out on this device. Nothing leaves it.' },
    { id: 'ai' as const, title: 'AI provider', sub: aiStatus(data) },
  ];
  return (
    <Drawer open={open} onOpenChange={onOpenChange} title="Answer with">
      <div className="ask-modes" role="radiogroup" aria-label="Answer with">
        {options.map((o) => {
          const on = data.answerWith === o.id;
          return (
            <button key={o.id} type="button" role="radio" aria-checked={on} className="ask-mode m-press"
              onClick={() => { data.setAnswerWith(o.id); onOpenChange(false); }}>
              <span className="ask-mode__text">
                <span className="ask-mode__title">{o.title}</span>
                <span className="ask-mode__sub" {...(o.id === 'ai' ? { 'data-testid': 'assistant-provider-status' } : {})}>{o.sub}</span>
              </span>
              {on ? <Check size={22} aria-hidden={true} /> : <span />}
            </button>
          );
        })}
      </div>
      {data.cloudReady && (
        <button type="button" className="ask-sheet-link" onClick={() => { data.setConsent(false); onOpenChange(false); }}>
          Stop sending for this session
        </button>
      )}
      <Link className="ask-sheet-link m-press" to={SETTINGS_LINK} onClick={() => onOpenChange(false)}>
        <span>Change provider, model or key</span><ChevronRight size={18} aria-hidden={true} />
      </Link>
    </Drawer>
  );
}

export function AssistantPhone({ data }: { readonly data: AssistantData }): ReactElement {
  const [draft, setDraft] = useState('');
  const [modeOpen, setModeOpen] = useState(false);
  /** A question that waits for the person to agree to sending, or to choose the built-in answers. */
  const [waiting, setWaiting] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const who = answerer(data);
  const needsConsent = data.answerWith === 'ai' && data.ai.state === 'needs-consent';

  // Ask the waiting question once sending is agreed to, or the built-in answers are chosen.
  useEffect(() => {
    if (waiting === null || data.busy) return;
    if (data.cloudReady || data.answerWith === 'built-in') {
      data.ask(waiting);
      setWaiting(null);
    }
  }, [waiting, data]);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [data.messages.length, data.busy, waiting]);

  const ask = (question: string): void => {
    const q = question.trim();
    if (q === '' || data.busy || waiting !== null) return;
    if (needsConsent) setWaiting(q);
    else data.ask(q);
  };
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (draft.trim() === '') return;
    ask(draft);
    setDraft('');
  };

  const intro = who.ai
    ? `Answers come from ${who.short} using a summary of your figures. I'll ask before sending anything. Not financial advice.`
    : 'Answers are worked out on this device from your own numbers. Nothing leaves your phone. Not financial advice.';
  const inChat = data.messages.length > 0 || waiting !== null;

  let body: ReactElement;
  if (data.error !== null && data.model === null) {
    body = <Callout tone="negative" role="alert">Your data could not be loaded: {data.error.message}</Callout>;
  } else if (data.model === null) {
    body = <p className="ask-thinking-text" role="status">Loading…</p>;
  } else {
    body = (
      <>
        {!inChat && (
          <div className="ask-start">
            <div className="ask-start__hello">
              <span className="ask-start__tile"><Mark width={44} height={29} /></span>
              <h2 className="ask-start__title">What do you want to know?</h2>
              <p className="ask-start__intro">{intro}</p>
            </div>
            <div className="ask-starters" role="group" aria-label="Suggested questions">
              {STARTER_QUESTIONS.slice(0, STARTERS).map((q) => (
                <button key={q} type="button" className="ask-starter m-press" onClick={() => ask(q)}>
                  <span className="ask-starter__icon"><Sparkles size={18} aria-hidden={true} /></span>
                  <span>{q}</span>
                  <ChevronRight size={18} aria-hidden={true} />
                </button>
              ))}
            </div>
          </div>
        )}
        {inChat && (
          <div className="ask-log" role="log" aria-live="polite" aria-label="Conversation">
            {data.messages.map((message) => message.role === 'user'
              ? <p key={message.id} className="ask-user"><span className="assistant-visually-hidden">You asked: </span>{message.question}</p>
              : <Answer key={message.id} message={message} onAsk={ask} disabled={data.busy || waiting !== null} data={data} />)}
            {waiting !== null && (
              <>
                <p className="ask-user"><span className="assistant-visually-hidden">You asked: </span>{waiting}</p>
                <Consent data={data} onAgree={() => data.setConsent(true)} onBuiltIn={() => data.setAnswerWith('built-in')} />
              </>
            )}
            {data.busy && (
              <div className="ask-thinking" role="status" aria-label="Meridian is thinking"><span /><span /><span /></div>
            )}
          </div>
        )}
        <div ref={endRef} />
      </>
    );
  }

  return (
    <div className="ask-phone">
      <header className="ask-phone__header">
        <div className="ask-phone__brand"><Mark width={32} height={21} /><h1 className="ask-phone__title">Ask Meridian</h1></div>
        <div className="ask-phone__tools">
          <button type="button" className="ask-mode-chip m-press" aria-haspopup="dialog" aria-label={`Answer with: ${who.long}. Change`}
            onClick={() => setModeOpen(true)}>
            <span className="ask-mode-chip__dot" data-ai={who.ai || undefined} /><span className="ask-mode-chip__label">{who.short}</span><ChevronDown size={16} aria-hidden={true} />
          </button>
          {inChat && (
            <button type="button" className="ask-icon m-press" aria-label="New chat" disabled={data.busy}
              onClick={() => { setWaiting(null); data.clear(); }}>
              <SquarePen size={20} aria-hidden={true} />
            </button>
          )}
        </div>
      </header>
      <div className="ask-phone__body">{body}</div>
      <form className="ask-phone__composer" onSubmit={submit} aria-label="Ask a question">
        <label className="ask-field">
          <span className="assistant-visually-hidden">Your question</span>
          <input className="ask-field__input" type="text" enterKeyHint="send" autoComplete="off" placeholder="Ask about your money"
            value={draft} onChange={(e) => setDraft(e.target.value)} disabled={data.model === null} />
        </label>
        {/* Pressing Send keeps focus in the field, so the keyboard stays up for the next question
            and the page does not move under the finger mid-press (the tab bar returns on blur). */}
        <button type="submit" className="ask-send m-press" aria-label="Send" disabled={data.busy || waiting !== null || draft.trim() === ''}
          onMouseDown={(event) => event.preventDefault()}>
          <Send size={20} aria-hidden={true} />
        </button>
      </form>
      <ModeSheet data={data} open={modeOpen} onOpenChange={setModeOpen} />
    </div>
  );
}
