/**
 * The Assistant page (roadmap Stage 18).
 *
 * A conversation over the person's own numbers. Two strictly separated
 * layers per reply:
 *
 *   - prose, labelled with who wrote it (the built-in engine on this device,
 *     or Claude when the person opted in, marked "AI-generated");
 *   - fact cards, always computed on this device from the Overview read
 *     model, each naming its source and linking to the page that owns it.
 *
 * Claude is off by default. Turning it on needs the person's own API key
 * (kept for this browser session only) and explicit consent, and the exact
 * data that would be sent is previewed first.
 */

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactElement } from 'react';
import { Link } from 'react-router';
import { Badge, Button, Checkbox, ErrorNote, MoneyText, SelectField, Skeleton, TextField } from '../../components/ui';
import { CLAUDE_MODELS, SYSTEM_PROMPT, isClaudeModel } from './claude';
import { dataSliceJson } from './data-slice';
import { monthName, STARTER_QUESTIONS } from './engine';
import type { AssistantFact, AssistantMessage } from './types';
import type { AssistantData } from './useAssistant';
import './AssistantPage.css';

function FactCard({ fact }: { readonly fact: AssistantFact }): ReactElement {
  const value = fact.value.kind === 'money'
    ? <MoneyText value={fact.value.money} sign={fact.value.signed === true ? 'signed' : 'auto'} tone={fact.value.money.isNegative() ? 'negative' : 'neutral'} />
    : <strong className="num">{fact.value.text}</strong>;
  return (
    <li className="assistant-fact" data-testid={`fact-${fact.id}`}>
      <span className="assistant-fact__label">{fact.label}</span>
      <span className="assistant-fact__value">{value}</span>
      <span className="assistant-fact__source">
        {fact.source}
        {fact.href !== undefined && <> · <Link to={fact.href}>Open</Link></>}
      </span>
    </li>
  );
}

function Reply({ message, onAsk, disabled }: { readonly message: AssistantMessage; readonly onAsk: (q: string) => void; readonly disabled: boolean }): ReactElement | null {
  const reply = message.reply;
  if (reply === undefined) return null;
  return (
    <article className="assistant-msg assistant-msg--assistant" aria-label={`Answer from ${reply.provider.label}`}>
      <header className="assistant-msg__by">
        <Badge tone={reply.provider.generated ? 'attention' : 'neutral'}>{reply.provider.generated ? 'AI-generated' : 'Calculated'}</Badge>
        <span>{reply.provider.label}</span>
      </header>
      {message.error !== undefined && (
        <p className="assistant-msg__error" role="alert">Claude could not answer: {message.error} Showing the built-in answer instead.</p>
      )}
      <div className="assistant-msg__text">
        {reply.text.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
      </div>
      {reply.provider.generated && (
        <p className="assistant-msg__caution">AI-generated text can be wrong. The figures below are calculated by Meridian from your ledger.</p>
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

function ProviderSettings({ data }: { readonly data: AssistantData }): ReactElement {
  const { settings } = data;
  return (
    <section className="assistant-settings" aria-labelledby="assistant-settings-title">
      <h2 id="assistant-settings-title">Who answers</h2>
      <fieldset className="assistant-settings__choice">
        <legend className="assistant-visually-hidden">Answer with</legend>
        <label>
          <input type="radio" name="assistant-provider" checked={settings.provider === 'built-in'} onChange={() => data.updateSettings({ provider: 'built-in' })} />
          <span><strong>Built-in</strong> <small>Answers calculated on this device. Nothing leaves it.</small></span>
        </label>
        <label>
          <input type="radio" name="assistant-provider" checked={settings.provider === 'claude'} onChange={() => data.updateSettings({ provider: 'claude' })} />
          <span><strong>Claude</strong> <small>Conversational answers from Anthropic, using your own API key.</small></span>
        </label>
      </fieldset>
      {settings.provider === 'claude' && (
        <div className="assistant-settings__claude">
          <TextField
            label="Anthropic API key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={settings.apiKey}
            onChange={(e) => data.updateSettings({ apiKey: e.target.value })}
            helper="Kept only for this browser session. Never saved to your data or backups."
          />
          <SelectField
            label="Model"
            value={settings.model}
            onChange={(e) => { if (isClaudeModel(e.target.value)) data.updateSettings({ model: e.target.value }); }}
            options={CLAUDE_MODELS.map((m) => ({ value: m.id, label: m.label }))}
          />
          <Checkbox
            label="Send the data summary below to Anthropic with each question"
            hint="For this session only. Aggregates only: no account names, payees or transaction details."
            checked={settings.consent}
            onChange={(e) => data.updateSettings({ consent: e.target.checked })}
          />
          <details className="assistant-preview">
            <summary>Preview exactly what is sent</summary>
            <p>Instructions:</p>
            <pre>{SYSTEM_PROMPT}</pre>
            <p>Your data:</p>
            <pre data-testid="assistant-data-preview">{data.slice === null ? 'Loading…' : dataSliceJson(data.slice)}</pre>
            <p>Plus your question and up to six earlier questions and answers from this conversation.</p>
          </details>
          <div className="assistant-settings__actions">
            {settings.apiKey !== '' && <Button size="sm" variant="ghost" onClick={data.forgetKey}>Forget key</Button>}
          </div>
          <p className="assistant-settings__status" data-testid="assistant-provider-status">
            {data.claudeReady
              ? 'Questions go to Claude. Figures still come from this device.'
              : 'Until a key is entered and the box is ticked, the built-in assistant answers.'}
          </p>
        </div>
      )}
    </section>
  );
}

export function AssistantPage({ data }: { readonly data: AssistantData }): ReactElement {
  const [draft, setDraft] = useState('');
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const log = logRef.current;
    if (log !== null && typeof log.scrollTo === 'function') log.scrollTo({ top: log.scrollHeight });
  }, [data.messages.length, data.busy]);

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

  const header = (
    <header className="assistant-page__header">
      <p className="eyebrow">Assistant</p>
      <h1>Ask about your money</h1>
      <p className="assistant-page__intro">
        Questions about your own numbers, answered from your ledger{data.model !== null ? ` for ${monthName(data.model.month)}` : ''}.
        Information, not financial advice.
      </p>
    </header>
  );

  if (data.error !== null && data.model === null) {
    return <div className="assistant-page">{header}<ErrorNote title="Your data could not be loaded" detail={data.error.message} /></div>;
  }
  if (data.model === null) {
    return <div className="assistant-page" aria-busy="true">{header}<Skeleton width="100%" height={240} /></div>;
  }

  return (
    <div className="assistant-page">
      {header}
      <div className="assistant-layout">
        <div className="assistant-chat">
          <div ref={logRef} className="assistant-log" role="log" aria-live="polite" aria-label="Conversation">
            {data.messages.length === 0 ? (
              <div className="assistant-empty">
                <p>Try one of these, or ask your own:</p>
                <div className="assistant-suggestions" role="group" aria-label="Suggested questions">
                  {STARTER_QUESTIONS.map((q) => (
                    <button key={q} type="button" className="assistant-chip" onClick={() => data.ask(q)}>{q}</button>
                  ))}
                </div>
              </div>
            ) : (
              data.messages.map((message) => message.role === 'user'
                ? <p key={message.id} className="assistant-msg assistant-msg--user"><span className="assistant-visually-hidden">You asked: </span>{message.question}</p>
                : <Reply key={message.id} message={message} onAsk={data.ask} disabled={data.busy} />)
            )}
            {data.busy && <p className="assistant-thinking" role="status">Claude is answering…</p>}
          </div>
          <form className="assistant-composer" onSubmit={submit} aria-label="Ask a question">
            <label htmlFor="assistant-question" className="assistant-visually-hidden">Your question</label>
            <textarea
              id="assistant-question"
              className="meridian-input assistant-composer__input"
              rows={2}
              placeholder="Ask about spending, budgets, goals, investments or your plan…"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
            />
            <div className="assistant-composer__actions">
              <Button type="submit" variant="primary" disabled={data.busy || draft.trim() === ''}>Ask</Button>
              {data.messages.length > 0 && <Button type="button" variant="ghost" disabled={data.busy} onClick={data.clear}>Clear conversation</Button>}
            </div>
            <p className="assistant-composer__hint">Enter to send, Shift+Enter for a new line. The conversation is not saved.</p>
          </form>
        </div>
        <ProviderSettings data={data} />
      </div>
    </div>
  );
}
