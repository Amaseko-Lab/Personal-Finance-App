# Receipt scanning (2026-10-10, branch `feature/receipt-scanning`)

Scan a receipt into a transaction, and check it against transactions already
in the ledger so a purchase is not recorded twice. Designed in an interview
with the owner on 2026-10-10; every decision below is the owner's.

## What shipped

- **Transactions → Scan receipt** (`src/app/transactions/ReceiptScanPanel.tsx`):
  a modal dialog. Take a photo (phone camera through a file input, so no new
  camera permission), or choose an image or a PDF. One receipt at a time.
- **Photos are prepared on the device** (`src/receipts/file.ts`): resized so
  the longest side is at most 1,600 px and re-encoded as JPEG through a
  canvas, which also drops EXIF metadata including GPS location. The image is
  held in memory only while the dialog is open and is never stored.
- **Settings → AI providers** (`src/app/settings/AiProvidersPanel.tsx`,
  `src/ai/`): Anthropic or OpenRouter, each with the person's own key. Keys
  are kept for the browser session; "Remember on this device" stores one
  unencrypted in `localStorage`. Keys never go into the database, backups,
  sync or logs. Anthropic offers its current models (Opus 5.5 by default);
  OpenRouter's public model list is fetched without the key and filtered to
  models that read images, marked when they read PDFs themselves.
- **Consent once per session, per provider and model**: before anything is
  sent, the scan screen names the destination ("OpenRouter → model") and says
  who sees it (OpenRouter passes it to the model's own company).
- **The model reads** merchant, date, final total paid (tax and tip included)
  and currency, under a strict JSON schema where supported. The reply is
  checked field by field as untrusted data (`src/receipts/reading.ts`);
  malformed fields are dropped, never repaired. A PDF goes to OpenRouter only
  for a model that reads PDFs itself, with the `native` file engine pinned, so
  no paid or third-party conversion service sees it.
- **Review before save** (`ReceiptReviewForm.tsx`): the reading pre-fills an
  ordinary form (account, date, amount, type, category, memo, status). The
  category is suggested by the person's own categorization rules on the
  merchant name; the category list is never sent to the model. The account
  defaults to the one last used for a receipt. Status defaults to cleared.
  If the receipt's currency differs from the account's, a warning is shown
  and the amount is left for the person to enter. Without a provider, or when
  reading fails, the same form is filled in by hand.
- **Duplicates** (`src/receipts/duplicates.ts`, `ReceiptDuplicateChoice.tsx`):
  same account, exact amount, dated within 3 days. The person chooses
  "Already recorded: don't add" (default), "Fill in missing details" (memo
  and category, only where empty, never on a transfer leg), or "Add anyway".
- **Imports match typed and scanned purchases within 3 days**
  (`src/import/review.ts`): a statement or CSV row now also flags a possible
  duplicate when a transaction that did not come from an import has the same
  amount within 3 days. Imported transactions keep the exact-date rule, so a
  daily same-price purchase on consecutive statements is not flagged. No
  schema change: imported transactions are known from `import_rows`.
- **Provenance**: a category kept from a rule is recorded as set by that rule;
  one the person picked is recorded as theirs.
- **CSP**: `connect-src` adds `https://openrouter.ai`.

## Decisions

- Review is the gate for AI output reaching the ledger, so no `ai_log` is kept
  for receipts; `AI_ARCHITECTURE.md` now says `ai_log` is required where AI
  output lands on data without a per-item review.
- The assistant kept its own Claude key entry at first and moved onto the
  shared providers on 2026-10-17 (see
  [the Stage 18 report](STAGE18_ASSISTANT_REPORT.md#update-2026-10-17-shared-ai-providers)).

## Out of scope (recorded in NEXT_STAGES_PLAN.md)

A custom OpenAI-compatible address
(for example a local Ollama model, which needs the CSP to allow `localhost`);
several receipts at once; keeping receipt images; line items as splits.

## Tests

- Unit: near-date import matching and `daysBetween`; reading validation;
  receipt duplicates and fill-in; the exact Anthropic and OpenRouter request
  bodies, PDF handling and errors; key storage and consent; receipt commands
  and provenance; the scan dialog (manual entry, consent, pre-fill,
  foreign currency, read failure, PDF refusal, all three duplicate choices);
  the Settings section.
- E2E (`e2e/receipts.spec.ts`): Settings → scan → consent → review → save
  against a simulated OpenRouter (no request leaves the browser), with no
  console errors or CSP violations, and the saved transaction surviving a
  reload. `e2e/keyboard.spec.ts` covers the dialog's focus, Escape, and axe.
- Not verified: a real Anthropic or OpenRouter call, and the camera capture
  on a phone.
