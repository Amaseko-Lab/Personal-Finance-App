# Roadmap Stage 18 — AI Financial Assistant

## Objective

Chat over the person's own data: questions, explanations, summaries,
budgeting insights and projection help, with a strict boundary between AI
suggestions and authoritative calculations.

## The boundary

Every reply has two separate layers:

1. **Prose.** From the built-in engine (labelled "Calculated") or, only when
   the person opts in, from Claude (labelled "AI-generated", with a note that
   it can be wrong).
2. **Fact cards.** Always computed on this device by the built-in engine from
   the Overview read model, whoever wrote the prose. Each names its source
   (for example "Budget · this month") and links to the page that owns it or
   to a filtered ledger.

Model output is never parsed into a number, never written anywhere, and never
replaces a figure. The assistant does not write to the ledger at all.

## What shipped

- **Built-in assistant** (`src/app/assistant/engine.ts`), deterministic and on
  device: net worth (book, market, monthly and 12-month change), spending
  (overall or for a named category, compared with its recent average and its
  budget), income and savings rate, budget (overall, overspent, nearly used up,
  or one category), goals (progress and the monthly amount each needs),
  investments (value, gain, allocation), the saved plan (horizon net worth,
  financial independence), affordability ("Can I afford $1,200?" against
  available capacity), insights (overspent categories, categories well above
  their average, uncategorized spending, a negative month, overdue or
  underfunded goals) and a monthly summary. Unknown questions get a list of
  what it can answer, and an empty ledger gets a plain explanation.
- **Read model.** The Overview snapshot gains six months of spending by
  category and each goal's required monthly amount, so the assistant and the
  dashboard share one source.
- **Optional Claude** (as first built, in `src/app/assistant/claude.ts`; now on
  the shared providers, see the 2026-10-17 update below), using the official
  `@anthropic-ai/sdk`, loaded lazily (a separate 48 kB gzip chunk):
  - off by default; needs the person's own API key (kept in `sessionStorage`
    for the session only, with a "Forget key") and a consent tick per session;
  - "Preview exactly what is sent" shows the instructions and the exact data
    JSON; the data is monthly aggregates only (`data-slice.ts`), with no
    account names, payees, memos or individual transactions (the names the
    person gave categories, goals and the plan are included, and the consent
    text says so);
  - default model `claude-opus-5` (Sonnet 5 and Haiku 4.5 selectable), medium
    effort, server-side refusal fallbacks on Opus, the data block marked for
    prompt caching, the last six turns as history;
  - refusals, empty or cut-off answers and API errors (typed SDK error
    classes) are reported, and the built-in answer is shown instead.
- **UI** (`/assistant`, in the secondary navigation, since AI stays optional):
  a conversation log (`role="log"`), starter and follow-up question chips, a
  composer (Enter sends, Shift+Enter adds a line), fact cards, the provider
  settings panel and a one-column layout on phones. The conversation is kept
  in memory only.

## Update 2026-10-17: shared AI providers

The assistant's own Claude key entry is gone. It now uses Settings → AI
providers like receipt scanning does:

- **Provider, model and key** come from the shared settings (`src/ai/`):
  Anthropic or OpenRouter, the model chosen there, a session or remembered key.
  The page shows which provider and model are in use, links to Settings, and
  says what to do next when none is set up (no provider, no key, no model).
- **Its own consent**, per provider, model and session (`AiPurpose`
  "assistant"), with wording that names the chosen provider and who sees the
  data (for OpenRouter, two companies), the exact preview, and a checkbox that
  can be unticked. Receipt consent does not count for the assistant.
- **The request** is `src/ai/chat.ts` (`chat()`): Anthropic through the SDK as
  before, OpenRouter through `fetch` with the same instructions and data block
  in one system message. `src/app/assistant/cloud.ts` builds the input
  (instructions, data slice, up to six earlier turns). Models are the shared
  ones (Claude Opus 5.5, Sonnet 5.5, Haiku 5.5, or the chosen OpenRouter model),
  replacing the assistant-only list (Opus 5, Sonnet 5, Haiku 4.5).
- **What the assistant stores**: only whether the person wants AI or built-in
  answers (`meridian.assistant.settings.v2`). The old key, consent and
  provider/model entries are moved or removed on the first visit
  (`src/app/assistant/preferences.ts`); see SECURITY_PRIVACY_REVIEW §4.
- **Unchanged**: the data slice, the built-in engine and its fact cards, the
  no-key path (built-in answers), and the rule that model output never becomes
  a figure or a write. No schema or backup change, no new dependency, no new
  network host.

## Decisions

- **No OpenAI-compatible local server adapter.** The repository's Claude
  integration guidance calls for the official Anthropic SDK and rules out
  OpenAI-compatible shims, so a local-server adapter was left for a separate,
  explicit decision rather than shipped here.
- **No `ai_log` yet.** Nothing AI-generated lands on data, and conversations
  are not stored; the audit log in AI_ARCHITECTURE applies once AI output can
  change records.

## Adapted tests

`investments-ui.test.tsx`: the secondary navigation gained Assistant (between
Investments and Settings); the primary navigation still has five items.

## Verification

- Unit: `assistant-engine.test.ts` (intent and entity recognition, exact
  answers on `?seed=portfolio` for every intent, empty ledger),
  `assistant-claude.test.ts` (now `assistant-cloud.test.ts`; data slice contents and exclusions, request
  shape per model, history limit, refusal/empty/failure/no-key/cut-off
  handling with a fake client) and `assistant-ui.test.tsx` (starter question,
  composer, consent gating, key only in session storage, AI-generated label
  with on-device figures, history sent, forget key, fallback on failure).
- E2E: `e2e/assistant.spec.ts` (answers in the production build with **no
  request to anthropic.com**, fact link navigation, 375 px without horizontal
  scroll).

## Deferred

Streaming replies, an on-device model (WebGPU), a local model server adapter,
tool use (letting a model query the read models on demand instead of a fixed
slice), and saved conversations.
