# AI_ARCHITECTURE.md — Local & Cloud AI

> Stage 0 foundation. Defines how AI plugs in without ever undermining the product's core promise: **your data stays local unless you choose otherwise, and AI proposes while the engine decides.**

## Principles

1. **Local-first provider by default.** The app comes with a working, deterministic path that never requires a model (rules-based categorization + the engine's own math). AI augments; it is never a hard dependency.
2. **Never-silently-sent.** Any byte of user data that could leave the device for a cloud model requires an explicit, per-feature consent (a documented toggle in AI settings, default off). Core product functions (budgeting, ledger, CSV import correctness) work with AI completely disabled.
3. **AI is a suggestion layer.** It produces *typed, validated proposals* (e.g. "category: Groceries, confidence 0.93") that flow through the same command surface as everything else. AI never writes numbers directly to the ledger; only user acceptance or a batch-rule acceptance does (see FINANCIAL_ENGINE invariant 5).
4. **Auditable:** every AI decision that lands on data carries a trace (`ai_log`: provider, model, input scope, output, consent state, timestamp, linked row ids), so a user can always answer "why did this get categorized as X and who did it."
5. **Deterministic floor:** rules engine always defined and equal to first-class (regex/glob payee rules) — AI is an optional refinement on top of the same interface.

## The seam

One **interface**, many **adapters** (local + cloud + null). This is a **real seam** (two+ real implementations vary now: on-device inference ≠ local server ≠ cloud).

```ts
// One interface under which local/cloud/null providers live.
interface AIProvider {
  id: string;                    // 'local-webgpu' | 'local-server' | 'cloud:anthropic' | 'null'
  capabilities: AICapabilities;  // categorize: boolean; summarize: boolean; chat: boolean (degrees)
  displayName: string;
  // structured, schema'd requests only — never free-form money strings
  suggestCategories(input: CategoryInput): Promise<CategorySuggestion[]>;
  summarize(txn: SummarizeInput): Promise<Summary>;
  // post-MVP chat/assistant is built on a similar typed envelope
}

interface CategoryInput { payee: string; memo?: string; amountCents: number; date: string; }
interface CategorySuggestion { categoryId: string | null; confidence: number; reason?: string; }
```

Providers:

| Provider type | Where it runs | Format | Use | Consent | Capabilities |
|---|---|---|---|---|---|
| **`local-webgpu`** | in the browser | Transformers.js / ONNX Runtime Web (WebGPU) | auto-categorization (small text-classification model); low latency, offline | never leaves device | categorize (basic), maybe summarize (byte) — tiered | 
| **`local-server`** (optional) | user's local process (Ollama-type) | structured JSON via local HTTP | richer categorization & summarize, post-MVP dialogue | never leaves device | broader |
| **`cloud:<provider>`** | a cloud provider (Anthropic/OpenAI-compatible), BYO-key | HTTPS, structured output | richer summarize/assistant, cross-device convenience | **explicit toggle per feature** | broad; chat |
| **`null`** | no-op | Ø | rules-only mode; graceful degrade | — | none |

## Routing & tiers

- **Categorization tier ladder** (always falls through to a working answer):
  1. Deterministic rules (`categorization/` engine) — always on.
  2. Local model (WebGPU) if available → suggestions, batched in the Categorization screen's "suggest" pass.
  3. A `null`/unavailable state is shown honestly ("Model unavailable") with zero loss of core function.

- **Capability gating:** only the `categorize` capability is a Core-MVP AI feature. `summarize` (of a cleaned query) is MVP-adjacent. A full conversational assistant, `chat`, is post-MVP and built on the *same* provider seam so it inherits the local/cloud/consent logic for free.

## Data & security

- Never-less scopes: the engine passes only *the minimal, anonymizable slice* an AI call needs (payee strings + category list; amount where required), not the whole ledger, to any provider — including local.
- Before a cloud call: the UI shows the exact data slice being sent and requires the user to turn on AI+cloud for that feature. Stored per-key (API key) in secure local storage, never in the store/DB, and never in app code.
- Persist an `ai_log` audit trail (as above), and allow clearing it.
- Release config: `AI_ALWAYS_LOCAL` (dev) as a hard guardrail flag.

## MVP scope (what Stage 1 builds)

1. Rules categorization engine (deep, deterministic) — **must**.
2. `AIProvider` seam + `null` provider + adapter wiring (so UI never couples to a vendor).
3. `local-webgpu` adapter producing category suggestions shown in the Categorization / Import confirm screen; accepted via the same command as manual category.
4. Audit `ai_log`; settings screen to select provider & consent.
(Dev cloud adapter may live behind an env-gated flag but is off by default.)

## Not now (post-MVP)

Conversational assistant, projection-narrative/AI "explain my future" text, schema-driven tool use, cloud-only modes, model fine-tuning/training.
## Roadmap Stage 18 — the assistant (as built)

The conversational assistant shipped on the principles above, with this shape:

- **Navigation:** Ask is a primary tab on mobile only (owner decision,
  2026-10-18). On the web (768px and up) the assistant is a round floating
  button at the bottom right of every page except `/assistant`, not a
  sidebar entry (design round 4); phones keep the Ask tab. With no provider, key
  or model set up, the phone tab opens a short setup screen linking to
  Settings → AI providers. Nothing is sent until setup and explicit consent.
  “Use the built-in assistant” opens the normal page and remembers that
  choice for the browser session, even across visits to the tab.

- **Deterministic floor first.** `src/app/assistant/engine.ts` answers from the
  Overview read model on the device: intent from the question's words, figures
  only from the model (or exact `Money` arithmetic on them), honest "nothing to
  go on" answers, and no advice. It is the default and needs no model.
- **Two layers per reply.** Prose (from the engine, or from Claude marked
  "AI-generated") and **fact cards** that are always computed by the engine,
  each with its source and a link. Model output never becomes a figure.
- **Optional cloud provider.** Through the shared providers (see "Shared
  providers" below; since 2026-10-17 the assistant has no key entry of its
  own): Anthropic via the official `@anthropic-ai/sdk`, loaded lazily, or
  OpenRouter via `fetch`, with the person's own key from Settings → AI
  providers, explicit per-session consent that names the chosen provider and
  model, and a preview of exactly what is sent (`src/ai/chat.ts`,
  `src/app/assistant/cloud.ts`). Refusals, failures and cut-off answers are
  handled, and the built-in answer is shown when the provider cannot answer.
- **Minimal slice.** `data-slice.ts` sends monthly aggregates and, since the
  owner's decision of 2026-12-29, the month's top shops and up to 20 of its
  largest spends (date, description, amount, category), named by short
  references. No account or institution names, notes, transaction ids or other
  transactions.
- **Changes are proposed, never made by the model.** A reply may end with a
  `meridian-changes` block that adds a transaction or moves some to another
  category. `proposals.ts` checks it against the person's own data on the
  device and drops anything that does not fit. Each change is a "Check before
  I do this" card listing every transaction; `changes.ts` writes only on
  Confirm, with Undo. Review is the gate and conversations are not stored, so
  no `ai_log` is needed. It is required once AI output can land on data
  without a person reviewing each item.
- **Deferred:** an on-device model (WebGPU) and a local model server adapter.

## Receipt scanning (shipped 2026-10-10)

The first feature where AI output can reach the ledger. Shape:

- **Shared providers.** `src/ai/` holds the provider seam used by receipt
  scanning: Anthropic (official SDK, loaded lazily) and OpenRouter (plain
  `fetch`; it allows cross-origin requests), each with the person's own key.
  Settings → AI providers chooses the provider and model. The assistant uses
  the same settings (`readiness(settings, 'assistant')`, `chat()` in
  `src/ai/chat.ts`) and has no key entry of its own.
- **Keys.** `sessionStorage` by default; `localStorage` (unencrypted) only when
  the person ticks "Remember on this device". Never in the database, backups,
  sync or logs.
- **Consent per session, per provider, model and feature.** The scan screen
  names where the image goes before anything is sent, including that
  OpenRouter passes it on to the model's own company. The assistant asks
  separately (`AiPurpose` "assistant"; stored as `assistant-v2:provider:model`;
  the version went up on 2026-12-29, when shops and spends were added, so an
  older agreement in an open session is asked again), because it sends a different thing, a monthly summary plus the questions, and
  agreeing to one never counts as agreeing to the other.
- **Minimal input.** One receipt image (shrunk and re-encoded on the device,
  which drops EXIF location) or PDF, plus fixed instructions. The category
  list is never sent: the category comes from the person's own rules on this
  device. A PDF goes to OpenRouter only for a model that reads PDFs itself,
  with the `native` file engine pinned, so no conversion service sees it.
- **Untrusted output.** The reply is constrained to a strict JSON schema where
  the provider supports one, then checked field by field
  (`src/receipts/reading.ts`); anything malformed is dropped, not repaired.
- **Review is the gate (decision, 2026-10-10).** The reading only pre-fills a
  form; nothing is written until the person checks and submits it, and a
  possible duplicate (same account, exact amount, within 3 days) needs their
  decision. Because a person confirms every value, no `ai_log` is kept for
  receipts; categorization provenance still records whether a rule or the
  person chose the category. `ai_log` remains required for any feature where
  AI output lands on data without a per-item review.

## Category suggestions (issue 133)

The first AI output that writes a category. Shape:

- **Where:** Transactions → More → "Suggest categories for uncategorized
  rows" (the uncategorized rows on the current page), and "Suggest
  categories" in the bulk bar (the selected rows). Code:
  `src/app/transactions/category-suggestions.ts` and
  `CategorySuggestions.tsx`.
- **Minimal input.** Each row's description (memo) and whether it is money
  in or out, numbered 1..n, plus the names of the active categories. No
  amounts, dates, balances, account names, notes or ids. Transfers, split
  rows, opening balances and rows with no description are not sent; at most
  100 rows per request.
- **Consent per session, per provider and model** (`AiPurpose`
  "categories", stored as `categories:provider:model`), separate from
  receipts and the assistant. The dialog previews exactly what is sent.
- **Untrusted output.** Sent through `chat()`; the reply must be JSON
  naming a sent row and an existing active category (case-insensitive). An
  unknown or archived category, an unknown row, a second answer for a row,
  or a name two categories share is dropped; a reply that is not that JSON
  is an error. A category is never created.
- **Review is the gate.** Each suggestion only pre-fills a picker; the
  person accepts, changes or skips each row, and only Accept saves it, as a
  manual edit (manual-decision provenance). Because a person confirms every
  value, no `ai_log` is kept, as for receipts.
