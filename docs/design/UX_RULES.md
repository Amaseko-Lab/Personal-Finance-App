# UX_RULES.md — Interface Rules for Meridian

> Stage 0 foundation. Abstract, product-specific rules distilled from the Web Interface Guidelines + WCAG 2.2 AA floor, tuned for a **calm, dense, trustworthy finance tool**. These are commitments the UI must obey in every screen. Concrete values and the look live only in [meridian-ds/DESIGN.md](../../meridian-ds/DESIGN.md); this doc is the "why" and the musts (behaviour, accessibility, density).

## 1. Accessibility (hard floor, WCAG 2.2 AA)

- **Contrast ≥ 4.5:1** for normal text, 3:1 for large text and UI component boundaries. Semantic colors (positive/negative/amber) get a dedicated accessible pair; never rely on color alone to signal (pair with an icon or +/- sign).
- **Keyboard-first happy path**: every core journey navigable with Tab alone; visible focus ring on all interactive elements (2–4px, not removed); `focus` never obscured by sticky rails/overlays.
- **Focus management**: after failed submit or navigation, move focus to the error summary / the first invalid field (forms) or the main content region (route change).
- **Forms**: real, visible labels (never placeholder-only); errors inline near the field with `aria-describedby`; helper text persists where input is complex; validate on blur; state cause + fix; `autocomplete` on money/payee/date fields so password managers & autofill work.
- **Motion**: respect `prefers-reduced-motion`; never block input during an animation; animations interruptible.
- **Screen readers**: aria-label on icon-only controls; meaningful alt / `aria-hidden` for decorative marks; toasts live in `aria-live="polite"` and do not steal focus; keep a sensible heading hierarchy (no skips).
- **Feedback and identity**: repeated help (a "?" or the AI assist affordance) stays in the same relative place across screens; icon language stays one consistent set.

## 2. Density & data (our signature tension: dense but calm)

- **Tabular numerals** for every amount column (no layout shift when the ledger updates live). This is the #1 typography rule.
- Numbers are **live and drillable**: clicking any aggregate surfaces the transaction set that produced it ("why is groceries over?" under 10s).
- **Rows are tight** (data-dense), whitespace is used to group, not to pad. Avoid the "giant centered floating card + margin vacuum" layout.
- **No more than one primary CTA per screen**; everything else subordinate.
- When truncating long payees/names: ellipsis + full text on hover; prefer wrapping over truncation; don't cram so much that essential labels disappear.

## 3. Navigation & IA (per WebUI guidelines)

- Large screens (≥1024px): persistent sidebar. Small screens: bottom tab bar, **max 5 primary items, icon + label together**; no mixing tab + sidebar + bottom nav at one level.
- Current location always visually highlighted (color is not the only indicator).
- Every key screen is a **stable URL / deep link**; back preserves scroll and filter state.
- Search reachable from a constant place (top bar) on the ledger; offers recent/suggested.
- Modals/sheets are not primary navigation; provide a clear close/escape.

## 4. Candor & trust (finance-specific)

- **Errors say cause + fix**, in the app's voice, never blame-y, never vague ("Invalid input" is banned; "We couldn't match 3 rows — download the mismatched rows (CSV)" is good).
- **Destructive actions** are proportionate to what they put at risk:
  - **Single delete is immediate with Undo.** Deleting one ledger entry (a transaction, or a transfer with both its legs) happens at once and a toast offers **Undo** ("Deleted “Whole Foods” (2026-08-02). → Undo"). The delete is real straight away — balances, reports and sync never see a pretend state — and Undo puts back exactly what was removed or, if that is no longer possible, nothing, saying why.
  - **Bulk delete confirms, then offers Undo.** Two or more entries confirm up-front in a dialog that names the count, the transfers (both sides) and the net, with Cancel as the default; the toast then offers Undo as well.
  - **A typed word only for restore.** Replacing the whole database from a backup is the one action gated by typing a word (REPLACE); nothing else asks for one.
  - Other deletes outside the ledger (goal, holding, account) keep their up-front confirmation until they have an Undo path.
- Empty states encourage action ("Add your bank's export (CSV)" → opens import), never a bare "no data".
- AI suggestions are shown *as suggestions* with a confidence/reason and an explicit **Accept / Dismiss**; never silently applied. A "why" affordance explains the model that produced it (AI_ARCHITECTURE).

## 5. Color & theming (semantic, not decorative)

- Semantic tokens only (surface / on-surface / net / income / expense / attention / success / danger), no raw hex in components.
- **Dark + light are designed together** from the start (desaturated light variants, not inverted); test contrast separately.
- One discretionary **accent** reserved for the signature + the one CTA; everywhere else, muted.
- Green/red/pushing the net + movement; amber for attention (e.g. an unreviewed queue); never color-only (pair glyph/arrow).

## 6. Motion (tasteful)

- Animate only transform/opacity (no width/height/layout); one or two key elements per view.
- Shared tokens: enter slower, exit ~60% of enter; springs/ease; consistent across the app.
- Motion expresses cause-effect (a balance nudging up with a transfer, a sticky CTA), never decoration.
- Respect reduced-motion: downgrade to opacity-only 150ms crossfade.

## 7. Progressive disclosure & empty states (first run / import)

- Reveal bank-complex options (multicurrency, rollover policy, AI provider) progressively — don't overwhelm first-run.
- Long forms auto-save drafts and confirm dismissal with unsaved changes.
- Skeleton screens for >1s operations; keep input latency low; disable buttons during async, show spinner.
- Consistent breakpoints (e.g. n375/768/1024/1440), min 16px body, ≤65-75 chars per line, no horizontal scroll on mobile, `min-h-dvh`, safe-area aware on native.

## Interaction model & exceptions

When the user interacts with a number or row, prefer: **direct manipulation** (type-to-filter, inline edit, optimistic renders that reconcile against the engine), **keyboard shortcuts for heavy daily paths** (add transaction `N`, jump to budget `B`, search `/`), and **shared-element transitions on drilldown** to keep the audit thread visually continuous. Escalate to a confirmation dialog only for irreversible/destructive outcomes.