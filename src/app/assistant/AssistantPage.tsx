/**
 * The Assistant page (roadmap Stage 18).
 *
 * A conversation over the person's own numbers. Two strictly separated
 * layers per reply:
 *
 *   - prose, labelled with who wrote it (the built-in engine on this device,
 *     or an AI model when the person opted in, marked "AI-generated");
 *   - fact cards, always computed on this device from the Overview read
 *     model, each naming its source and linking to the page that owns it.
 *
 * AI answers are off by default. They use the provider and key the person set
 * up in Settings → AI providers (this page has no key entry), need explicit
 * consent naming that provider and model, and the exact data that would be
 * sent is previewed first.
 *
 * On a phone (under 768px) the page says less: icon buttons, "Who answers" in
 * a sheet, linked fact cards. Their longer wording stays reachable behind a
 * tap or in accessible names; nothing about what is sent is cut.
 */

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactElement } from 'react';
import { Link } from 'react-router';
import { ChevronRight, SendHorizontal, Settings, Settings2, Trash2 } from 'lucide-react';
import { AI_PROVIDERS } from '../../ai';
import { Badge, Button, Callout, Checkbox, Drawer, ErrorNote, IconButton, InfoTip, MoneyText, Skeleton } from '../../components/ui';
import { SYSTEM_PROMPT } from './cloud';
import { dataSliceJson } from './data-slice';
import { monthName, STARTER_QUESTIONS } from './engine';
import type { AssistantFact, AssistantMessage } from './types';
import type { AssistantData } from './useAssistant';
import { PageHeader } from '../shell/AppShell';
import { useIsPhone } from '../shell/useIsPhone';
import './AssistantPage.css';
import './AssistantSetup.css';

/** On a phone a fact that has a page is one tap target (a chevron link over the card); its source is read out through the link's description. */
function FactCard({ fact }: { readonly fact: AssistantFact }): ReactElement {
  const phone = useIsPhone();
  const sourceId = useId();
  const phoneHref = phone ? fact.href : undefined;
  const value = fact.value.kind === 'money'
    ? <MoneyText value={fact.value.money} sign={fact.value.signed === true ? 'signed' : 'auto'} tone={fact.value.money.isNegative() ? 'negative' : 'neutral'} />
    : <strong className="num">{fact.value.text}</strong>;
  return (
    <li className="assistant-fact" data-testid={`fact-${fact.id}`}>
      <span className="assistant-fact__label">{fact.label}</span>
      <span className="assistant-fact__value">{value}</span>
      <span id={sourceId} className={phoneHref === undefined ? 'assistant-fact__source' : 'assistant-fact__source assistant-visually-hidden'}>
        {fact.source}
        {!phone && fact.href !== undefined && <> · <Link to={fact.href}>Open</Link></>}
      </span>
      {phoneHref !== undefined && <Link className="assistant-fact__open" to={phoneHref} aria-label={`Open ${fact.label}`} aria-describedby={sourceId}><ChevronRight size={20} aria-hidden={true} /></Link>}
    </li>
  );
}

function Reply({ message, onAsk, disabled }: { readonly message: AssistantMessage; readonly onAsk: (q: string) => void; readonly disabled: boolean }): ReactElement | null {
  const phone = useIsPhone();
  const reply = message.reply;
  if (reply === undefined) return null;
  return (
    <article className="assistant-msg assistant-msg--assistant" aria-label={`Answer from ${reply.provider.label}`}>
      <header className="assistant-msg__by">
        <Badge tone={reply.provider.generated ? 'attention' : 'neutral'}>{reply.provider.generated ? 'AI-generated' : 'Calculated'}</Badge>
        {!phone && <span>{reply.provider.label}</span>}
      </header>
      {message.error !== undefined && (
        <Callout tone="negative" role="alert">{message.errorFrom ?? 'The AI provider'} could not answer: {message.error}{phone ? null : ' Showing the built-in answer instead.'}</Callout>
      )}
      <div className="assistant-msg__text">
        {reply.text.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
      </div>
      {reply.provider.generated && (
        phone
          ? <div className="assistant-msg__caution meridian-with-info"><span>AI text can be wrong.</span><InfoTip label="AI text">{AI_CAUTION}</InfoTip></div>
          : <p className="assistant-msg__caution">{AI_CAUTION}</p>
      )}
      {reply.facts.length > 0 && (
        <ul className="assistant-facts" aria-label="Figures from your data">
          {reply.facts.map((fact) => <FactCard key={fact.id} fact={fact} />)}
        </ul>
      )}
      {reply.suggestions.length > 0 && (
        <div className="assistant-suggestions" role="group" aria-label="Follow-up questions">
          {reply.suggestions.map((s) => (
            <button key={s} type="button" className="assistant-chip" disabled={disabled} onClick={() => onAsk(s)}>{s}</button>
          ))}
        </div>
      )}
    </article>
  );
}

const SETTINGS_LINK = '/settings/ai-providers';
const BUILT_IN_SESSION_KEY = 'meridian.assistant.builtInSession.v1';
/** Starter questions shown on a phone. */
const PHONE_STARTERS = 4;
const AI_CAUTION ='AI-generated text can be wrong. The figures below are calculated by Meridian from your ledger.';

/** The next step in Settings when the shared provider cannot answer yet; `short` is the phone wording. */
function nextStep(ai: Extract<AssistantData['ai'], { readonly state: 'no-provider' | 'no-key' | 'no-model' }>, short: boolean): string {
  switch (ai.state) {
    case 'no-provider': return short ? 'No AI provider yet.' : 'No AI provider is set up yet. Choose one and add your API key in Settings, under AI providers.';
    case 'no-key': return short ? `Add your ${AI_PROVIDERS[ai.provider].label} API key.` : `Add your ${AI_PROVIDERS[ai.provider].label} API key in Settings, under AI providers.`;
    case 'no-model': return short ? `Choose an ${AI_PROVIDERS[ai.provider].label} model.` : `Choose an ${AI_PROVIDERS[ai.provider].label} model in Settings, under AI providers.`;
  }
}

/** `onLeave` closes the phone sheet before a link in it navigates away. */
function AiProviderDetails({ data, onLeave }: { readonly data: AssistantData; readonly onLeave?: () => void }): ReactElement {
  const phone = useIsPhone();
  const { ai } = data;
  const preview = (
    <details className="assistant-preview">
      <summary>Preview exactly what is sent</summary>
      <p>Instructions:</p>
      <pre>{SYSTEM_PROMPT}</pre>
      <p>Your data:</p>
      <pre data-testid="assistant-data-preview">{data.slice === null ? 'Loading…' : dataSliceJson(data.slice)}</pre>
      {!phone && <p>Plus your question and up to six earlier questions and answers from this conversation.</p>}
    </details>
  );
  if (ai.state !== 'needs-consent' && ai.state !== 'ready') {
    return (
      <div className="assistant-settings__ai">
        <Callout tone="attention" role="note" testId="assistant-provider-status">
          {nextStep(ai, phone)}{phone ? ' ' : ' Until then, the built-in assistant answers. '}<Link to={SETTINGS_LINK} onClick={onLeave}>Open AI providers in Settings</Link>
        </Callout>
        {preview}
      </div>
    );
  }
  const provider = AI_PROVIDERS[ai.provider];
  return (
    <div className="assistant-settings__ai">
      <p className="assistant-settings__provider">
        {phone
          ? <><strong>{provider.label} · {ai.model.label}</strong>{' '}
            <Link className="assistant-icon" to={SETTINGS_LINK} aria-label="Change in Settings" onClick={onLeave}><Settings size={22} aria-hidden={true} /></Link></>
          : <>Provider: <strong>{provider.label} → {ai.model.label}</strong>, with your own API key. <Link to={SETTINGS_LINK}>Change in Settings</Link></>}
      </p>
      <Checkbox
        label={`Send the data summary below to ${provider.label} (${ai.model.label}) with each question`}
        hint={`For this browser session. A summary of your figures: totals, balances by account type, and budget, goal and plan figures. It includes your category, goal and plan names, but no account names, payees or individual transactions. Your questions and up to six earlier answers go too. It is seen by ${provider.recipients}`}
        checked={ai.state === 'ready'}
        onChange={(e) => data.setConsent(e.target.checked)}
      />
      {preview}
      {!phone && (
        <p className="assistant-settings__status" data-testid="assistant-provider-status">
          {data.cloudReady
            ? `Questions go to ${provider.label}. Figures still come from this device.`
            : 'Until the box is ticked, the built-in assistant answers.'}
        </p>
      )}
    </div>
  );
}

/** Built-in or an AI provider. On a phone it fills the "Who answers" sheet (`sheet`), which names it, so there is no heading or frame. */
function ProviderSettings({ data, sheet = false, onLeave }: { readonly data: AssistantData; readonly sheet?: boolean; readonly onLeave?: () => void }): ReactElement {
  const body = (
    <>
      <fieldset className="assistant-settings__choice">
        <legend className="assistant-visually-hidden">Answer with</legend>
        <label>
          <input type="radio" name="assistant-provider" checked={data.answerWith === 'built-in'} onChange={() => data.setAnswerWith('built-in')} />
          <span><strong>Built-in</strong> <small>{sheet ? 'Nothing leaves this device.' : 'Answers calculated on this device. Nothing leaves it.'}</small></span>
        </label>
        <label>
          <input type="radio" name="assistant-provider" checked={data.answerWith === 'ai'} onChange={() => data.setAnswerWith('ai')} />
          <span><strong>AI provider</strong>{!sheet && <> <small>Conversational answers from the provider and model you set up in Settings, using your own API key.</small></>}</span>
        </label>
      </fieldset>
      {data.answerWith === 'ai' && <AiProviderDetails data={data} {...(onLeave !== undefined ? { onLeave } : {})} />}
    </>
  );
  if (sheet) return <div className="assistant-settings assistant-settings--sheet">{body}</div>;
  return (
    <section className="assistant-settings m-card" aria-labelledby="assistant-settings-title">
      <h2 id="assistant-settings-title">Who answers</h2>
      {body}
    </section>
  );
}

export function AssistantPage({ data }: { readonly data: AssistantData }): ReactElement {
  const isPhone = useIsPhone();
  const [builtInSession, setBuiltInSession] = useState(() => {
    try { return sessionStorage.getItem(BUILT_IN_SESSION_KEY) === 'true'; } catch { return false; }
  });
  const questionRef = useRef<HTMLTextAreaElement>(null);
  const focusQuestion = useRef(false);
  const [draft, setDraft] = useState('');
  const [whoOpen, setWhoOpen] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const log = logRef.current;
    if (log !== null && typeof log.scrollTo === 'function') log.scrollTo({ top: log.scrollHeight });
  }, [data.messages.length, data.busy]);
  useEffect(() => {
    if (focusQuestion.current && questionRef.current !== null) {
      questionRef.current.focus();
      focusQuestion.current = false;
    }
  }, [builtInSession, data.model]);

  const submit = (event?: FormEvent): void => {
    event?.preventDefault();
    if (draft.trim() === '') return;
    data.ask(draft);
    setDraft('');
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  // On a phone, "Who answers" and Clear are icons beside the title, once the chat is there.
  const phoneActions = (
    <>
      <IconButton icon={Settings2} label="Who answers" aria-haspopup="dialog" onClick={() => setWhoOpen(true)} />
      {data.messages.length > 0 && (
        <IconButton icon={Trash2} label="Clear conversation" tip="Clear conversation (not saved)" disabled={data.busy} onClick={data.clear} />
      )}
    </>
  );
  const header = (
    <PageHeader
      title="Ask about your money"
      description={isPhone ? 'Not financial advice.' : (
        <>
          Questions about your own numbers, answered from your ledger{data.model !== null ? ` for ${monthName(data.model.month)}` : ''}.
          Information, not financial advice.
        </>
      )}
      {...(isPhone && data.model !== null ? { actions: phoneActions } : {})}
    />
  );

  const { ai } = data;
  if (isPhone && !builtInSession && (ai.state === 'no-provider' || ai.state === 'no-key' || ai.state === 'no-model')) {
    return <>
      <PageHeader title="Ask about your money" />
      {/* Meridian redesign: each way to get answers on its own card. */}
      <div className="assistant-page assistant-setup">
        <section className="assistant-setup__card m-card" aria-labelledby="assistant-setup-provider">
          <h2 id="assistant-setup-provider" className="assistant-setup__title">Your AI provider</h2>
          <p>Nothing is sent until you set one up.</p>
          <Callout tone="attention">{nextStep(ai, true)}</Callout>
          <Link className="meridian-btn meridian-btn--primary meridian-btn--md" to={SETTINGS_LINK}>Set up an AI provider</Link>
        </section>
        <section className="assistant-setup__card m-card" aria-labelledby="assistant-setup-built-in">
          <h2 id="assistant-setup-built-in" className="assistant-setup__title">Built-in assistant</h2>
          <p className="assistant-setup__note">Answers from your own numbers, worked out on this device.</p>
          <Button onClick={() => {
            data.setAnswerWith('built-in');
            focusQuestion.current = true;
            setBuiltInSession(true);
            try { sessionStorage.setItem(BUILT_IN_SESSION_KEY, 'true'); } catch { /* Choice still works on this page. */ }
          }}>Use the built-in assistant</Button>
        </section>
      </div>
    </>;
  }

  if (data.error !== null && data.model === null) {
    return <>{header}<div className="assistant-page"><ErrorNote title="Your data could not be loaded" detail={data.error.message} /></div></>;
  }
  if (data.model === null) {
    return <>{header}<div className="assistant-page" aria-busy="true"><Skeleton width="100%" height={240} /></div></>;
  }

  return (
    <>
    {header}
    <div className="assistant-page">
      <div className="assistant-layout">
        <div className="assistant-chat">
          <div ref={logRef} className="assistant-log" role="log" aria-live="polite" aria-label="Conversation">
            {data.messages.length === 0 ? (
              <div className="assistant-empty">
                {!isPhone && <p>Try one of these, or ask your own:</p>}
                <div className="assistant-suggestions" role="group" aria-label="Suggested questions">
                  {STARTER_QUESTIONS.slice(0, isPhone ? PHONE_STARTERS : undefined).map((q) => (
                    <button key={q} type="button" className="assistant-chip" onClick={() => data.ask(q)}>{q}</button>
                  ))}
                </div>
              </div>
            ) : (
              data.messages.map((message) => message.role === 'user'
                ? <p key={message.id} className="assistant-msg assistant-msg--user"><span className="assistant-visually-hidden">You asked: </span>{message.question}</p>
                : <Reply key={message.id} message={message} onAsk={data.ask} disabled={data.busy} />)
            )}
            {data.busy && <p className="assistant-thinking" role="status">Getting an answer…</p>}
          </div>
          <form className="assistant-composer" onSubmit={submit} aria-label="Ask a question">
            <label htmlFor="assistant-question" className="assistant-visually-hidden">Your question</label>
            <textarea
              ref={questionRef}
              id="assistant-question"
              className="meridian-input assistant-composer__input"
              rows={2}
              placeholder={isPhone ? 'Ask about your money' : 'Ask about spending, budgets, goals, investments or your plan…'}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
            />
            <div className="assistant-composer__actions">
              {isPhone ? (
                <IconButton icon={SendHorizontal} label="Ask" variant="primary" type="submit" disabled={data.busy || draft.trim() === ''} />
              ) : (
                <>
                  <Button type="submit" variant="primary" disabled={data.busy || draft.trim() === ''}>Ask</Button>
                  {data.messages.length > 0 && <Button type="button" variant="ghost" disabled={data.busy} onClick={data.clear}>Clear conversation</Button>}
                </>
              )}
            </div>
            {!isPhone && <p className="assistant-composer__hint">Enter to send, Shift+Enter for a new line. The conversation is not saved.</p>}
          </form>
        </div>
        {!isPhone && <ProviderSettings data={data} />}
      </div>
    </div>
    {isPhone && (
      <Drawer open={whoOpen} onOpenChange={setWhoOpen} title="Who answers">
        <ProviderSettings data={data} sheet={true} onLeave={() => setWhoOpen(false)} />
      </Drawer>
    )}
    </>
  );
}
