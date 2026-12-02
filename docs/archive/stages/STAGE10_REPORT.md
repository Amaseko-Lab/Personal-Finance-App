# Stage 10 Report — Financial Read Models, Visualization, and Overview

## Status

Stage 10 is complete against the approved acceptance boundary. The approved
Stage 10 closeout was executed against the Stage 9 baseline; no Stage 11 work
was started and Stage 11 has not begun.

## Baseline

- **HEAD:** `edc14e4f217c133e0b97af8398aab8c3cf8fae0c`
- **Subject:** `feat: deliver Stage 9 savings goals application`
- **Branch:** `main`, tracking `origin/main`
- The Stage 10 implementation is delivered on top of that commit; the baseline
  itself was not rewritten, amended, or squashed.

## Delivered scope

Three internally gated vertical slices, one stage (plan §4; the roadmap's
"one stage or two" decision was resolved as **one** stage with internal
checkpoints).

### Slice A — authoritative financial read models

- `src/domain/ledger/historical.ts` — pure `HistoricalBalances`: one bounded,
  deterministic fold over cleared facts, with `asOf`, `asOfBefore`,
  `netWorthBefore`, `delta`, `flow`, `clearedDates` and `earliestDate`. Cleared
  events are sorted once by `(date asc, id asc)`; per-account cumulative arrays
  and ascending income/expense prefix arrays are built once; every query is a
  binary search. No React, DOM, renderer or Store import.
- `src/app/overview/query.ts` — `loadOverview`: one fact snapshot (six
  repositories in a single `Promise.all`), one validated `Ledger`, one
  `Budget`, one goal composition.
- `src/app/net-worth/query.ts` — `loadNetWorth`: the same composition rules for
  the focused historical/drill model.
- `src/app/goals/availability.ts` — the Stage 9 liquid/availability arithmetic
  extracted verbatim into one pure helper so Overview and `/goals` share one
  rule.
- `src/domain/budget/month.ts` — additive pure `monthStartDate`/`monthEndDate`
  (leap-year correct, timezone-free).

### Slice B — accessible renderer-neutral visualization

- `src/viz/models.ts` — the frozen neutral contract (`MoneyTimeSeries`,
  `MonthlyFlowSeries`, `ChartTableModel`, `toneOf`), written before the
  builders started and not modified afterwards.
- `src/viz/selectors.ts` — pure mapping to table models plus the single
  geometry adapter. No money arithmetic: `grep` for `.minus(/.plus(/.times(/.div(`
  in `src/viz/` and `src/components/charts/` returns nothing.
- `src/viz/format.ts` — exact signed cell text and display-only axis labels.
- `src/components/charts/{FinancialLineChart,ChartDataTable,charts.css,index}` —
  custom SVG only; no chart dependency, no canvas, no third-party library.

### Slice C — Overview / net-worth journey

- `/` is now the Store-gated Overview (`src/app/overview/*`); the placeholder is
  gone. `/transactions`, `/budget`, `/goals`, `/settings` are unchanged in
  structure; `/plan` remains the reserved post-MVP placeholder.
- `/net-worth` is a **non-primary** deep link (primary nav `src/app/shell/nav.ts`
  was not modified) that continues the same read model for the historical
  journey.
- The telemetry rail reads the single `OverviewProvider` context
  (`src/app/shell/AppShell.tsx` → `ShellTelemetry`), so the rail and the page
  can never disagree; it degrades to clearly-labelled placeholders while the
  Store is booting.

## Authoritative financial / read-model semantics

### Current versus cleared balances

- **Current** balance = sum of **all** transactions for the account, including
  `pending`.
- **Cleared** balance = cleared transactions only.
- Both are signed; negative balances stay negative. The two are separately
  exposed (`OverviewAccountRow.currentBalance` / `clearedBalance`) and
  separately labelled in the UI ("Current includes pending; cleared is
  authoritative for reporting"). Pending can never move net worth, reporting,
  income or spending.

### Current net worth

```text
sum of cleared signed Ledger balances across every account in the validated Ledger
```

That is all six account types — checking, savings, cash, credit, investment,
liability — **including archived accounts**, with no assets-only filter, no
account-type sign inversion and no debt normalisation. This reproduces
`Ledger.netWorth()` exactly; the audit and E2E both reconcile against it
(seeded production Overview net worth `$36,405`).

### Historical / as-of semantics

```text
for point D: cleared transactions with date <= D (inclusive end-of-day)
```

- Timezone-free `CalendarDate` only; no wall-clock arithmetic anywhere in the
  domain or read-model path.
- Pending rows are excluded at every historical point.
- Opening balances count toward balances and net worth, never toward income.
- Split parents move the account balance **once**; children only classify
  reporting (no parent/child double count).
- A cross-date transfer pair is respected at **each leg's own recorded date**
  (NW-3 default); no logical date is invented, and full-range net worth stays
  transfer-neutral.
- Requested periods are generated from the month sequence **independently** of
  whether facts exist in them; empty months remain honest samples and are never
  dropped.
- Series points are `id = nw-YYYY-MM`, `date = monthEndDate`, `value =
  asOf(monthEnd).netWorth`, `sourcePeriod = { monthStartDate, monthEndDate }`,
  `tone = toneOf(value)`. History is 24 monthly points by default
  (`DEFAULT_HISTORY_MONTHS`), oldest first.

### Monthly income / spending / net flow

- **Income** = signed sum of cleared `kind === 'income'` amounts — mirrors
  `Ledger.ordinaryIncome()`. Sign never determines classification; opening
  balances, transfers, expenses and pending rows are excluded.
- **Spending** = net-then-magnitude of the signed sum of cleared
  `kind === 'expense'` amounts — mirrors `Ledger.ordinarySpending()`, preserving
  the existing refund / opposite-signed semantics. Absolute transaction
  magnitudes are never summed.
- **Ordinary net flow** = income + signed expense movement. Transfers and
  opening balances are excluded. This is a labelled ordinary-flow summary, not
  a general bank-statement cash-flow report.
- Split children classify spending; un-split expenses use the parent.
- The **monthly flow series** reuses the same month sequence as the net-worth
  series, so both charts cover an identical period set.

### Budget pulse

`Budget.monthResults(selectedMonth)` unchanged — rollover is never
reconstructed in the read model. `remaining` stays **signed** (overspending is
negative, not clamped); overspent count and category count are exposed for
labelling. The pulse links to `/budget` at the selected month.

### Stage 9 availability preservation

Reused exactly, now single-sourced in `src/app/goals/availability.ts`:

```text
L = cleared balances of non-archived checking + savings + cash accounts
B_remaining(m) = signed sum of Budget.monthResults(m)[].remaining
G = signed sum of calculateGoals(...).progress.saved

availableToBudget = L - B_remaining(m) - G
availableCapacity = max(availableToBudget, 0)
```

`availableToBudget` remains authoritative, signed and never clamped;
`availableCapacity` is the only clamped value. `git diff src/app/goals/query.ts`
shows the arithmetic moved verbatim: same liquid universe, same goal/
contribution ordering passed to `calculateGoals`, same equation. `GoalsModel`
and `loadGoals` are shape- and behaviour-compatible and every existing goals
test passes untouched.

**Net worth is a separately named rule from Stage 9 available funds.** The
Stage 9 liquid universe deliberately excludes archived, credit, liability and
investment accounts; the net-worth universe deliberately includes all of them.
Neither redefines the other.

### Persistence of derived values

**None.** No balance, snapshot, series, chart or read-model value is persisted.
Everything historical is derived from Store facts at read time.

## Visualization architecture and the Money precision boundary

```text
Store facts
  → Ledger / Budget / Goal authorities
  → application read models (exact Money)
  → visualization-neutral models (exact Money)
  → renderer-only geometry adapter (finite number, coordinates only)
  → SVG + exact accessible table
```

- Every financial value in the neutral models is an exact `Money` (BigInt minor
  units). `lineChartGeometry` is the **only** place a `Money` becomes a
  `number`, and it does so purely to compute SVG coordinates; the exact `Money`
  rides along on every point and is returned as `minValue`/`maxValue`/
  per-point `value` so nothing ever has to be recovered from geometry.
- The geometry numbers are never used for aggregation, comparison, rounding or
  displayed values. Min/max are computed by **integer** comparison of
  `minorUnits`.
- `renderer` boundary is replaceable: the neutral models carry no SVG, DOM,
  colour, pixel or layout type.
- Explicit zero baseline is always present, including for all-positive data;
  negative points render below it.

## Accessibility behavior

- Every chart has an exact table equivalent (`ChartDataTable`) whose numeric
  cells carry **both** the formatted text and the exact `Money`, so the chart
  and the table provably hold the same authoritative value.
- The SVG carries `role="img"` with an accessible name and `aria-describedby`
  pointing at its table, plus a visually-hidden textual summary of the first/
  last/min/max exact values. The SVG is never the sole representation.
- Point selection is keyboard-complete: `ArrowLeft`/`ArrowRight`/`Home`/`End`
  move a selection index exposed via `aria-activedescendant` /
  `aria-selected`. No interaction depends on hover.
- Colour is never the sole carrier of sign or meaning: a sign glyph and a
  distinct marker pattern accompany tone.
- Empty and sparse series render an honest message instead of a fabricated flat
  line; the sparse note names the earliest cleared transaction and explains why
  earlier requested months read `$0.00`.
- The one-DOM responsive strategy below 1024px is reused; no horizontal
  overflow at the existing compact widths (verified in production at 360px and
  390px).
- Stale async results cannot render under a newly selected month: the request
  identity / loading gate modelled on `useBudget`/`useGoals` is applied to the
  Overview and Net Worth loaders.

## Drill-through URL behavior

One locked URL contract, reused from the existing transaction query — no second
filter language, no new param. All links are built in one place
(`src/app/overview/links.ts`) over `accountId`, `kinds`, `status`, `from`, `to`,
`search`, `page`; the transactions route **initialises** from those params and
never writes them back, so with no params the behaviour is byte-identical to
before Stage 10.

| Summary | Destination |
|---|---|
| Account balance row | `/transactions` with `accountId` and `status=cleared` |
| Month income | `/transactions` with `kinds=income`, `status=cleared`, the month's exact `from`/`to` |
| Month spending | `/transactions` with `kinds=expense`, `status=cleared`, the month's exact `from`/`to` |
| Recent transaction | that row's account, status and exact single day |
| Budget pulse | `/budget` at the selected month |
| Goal / availability pulse | `/goals` at the selected month |
| Net-worth point | selected period → per-account `opening`/`closing`/`delta` rows (archived included and marked) → per-account filtered transactions, plus a period-wide link |

The transaction-id-free contract is a known limitation, recorded below rather
than worked around.

## Adversarial coverage

- **Financial/read-model:** assets-only, liabilities-only, mixed, zero and
  negative net worth; credit, investment, archived and account-created-
  mid-history accounts; pending versus cleared; opening balances counted in
  balances/net worth but never income; same-date and cross-date transfer pairs;
  split expenses with no parent/child double count; refunds and opposite-signed
  expenses with net-then-magnitude reconciliation; empty and sparse months
  retained; month, year-rollover and leap-day (`2028-02-29`) boundaries; current
  versus prior month; deterministic repeats and stable equal-date/equal-id
  ordering; exact BigInt/Money assertions (never floats); budget overspending
  and missing assignments; positive, negative, completed and overfunded goal
  contributions; negative availability with capacity-only clamp.
- **Reconciliation guard:** `HistoricalBalances.asOf(<date ≥ all facts>).netWorth`
  equals `Ledger.from(accounts, transactions).netWorth()` and every per-account
  value equals `ledger.clearedBalance(id)` — the historical fold provably cannot
  drift from the authority.
- **Store discipline:** each of the six repositories is read exactly once per
  load (spied call counts); a Store load failure rejects without returning
  partial values; close/reopen reproduces the model.
- **Component/jsdom:** populated, loading, error, empty (brand-new), sparse,
  negative, and stale-range states; exact rendered amounts and signs; chart/
  table value equivalence; keyboard point selection; drill URLs and
  selected-month retention; negative-value sign rendering.
- **Independent adversarial artifacts preserved in-repo:** `src/test/audit/`
  holds the audit's own tests — a 120-scenario seeded fuzz reconciling the
  historical fold against `Ledger` and an independent hand reference fold, the
  R1 identity pass-through test (a supplied `change` that deliberately
  *disagrees* with a naive `value − previous` derivation must be rendered
  verbatim), the R3 `fromValidated ≡ from` equivalence probe at nine dates, the
  `netWorthBefore` strictly-before boundary, the Net Worth page stale-async
  guard, and the Overview single-DOM assertion.
- **Production Chromium E2E (`e2e/overview.spec.ts`, `e2e/net-worth.spec.ts`):**
  brand-new empty Overview; seeded Overview exact net worth and month values;
  account-balance drill to filtered transactions; historical point → period
  account deltas → filtered transactions; budget/goal pulse month retention;
  reload persistence; keyboard-only chart/table journey; compact-viewport
  no-overflow; the Overview production **boot-failure journey**
  (`/?forceBootFailure=1`); and a measured large-corpus smoke with loose sanity
  bounds only.

## Independent audit findings and repairs

Two fresh read-only audits were run against the approved plan (financial
semantics; UI/accessibility/E2E), followed by a third fresh agent that
re-verified the repairs from source and live command output.

**Financial audit: 0 BLOCKER / 3 REQUIRED / 2 FOLLOW-UP.
UI audit: 0 BLOCKER / 0 REQUIRED / 7 FOLLOW-UP.**

All three REQUIRED findings were repaired and independently re-verified
`REPAIRED-CORRECT`, leaving **0 BLOCKER / 0 REQUIRED**:

- **R1 — the visualization layer recalculated authoritative money.**
  `netWorthTable` derived its Change column with `Money.minus`, violating
  "`src/viz/selectors.ts` must not recalculate money".
  *Repair:* `MoneyTimeSeriesPoint` now carries a **required
  application-supplied** `change: Money`; both read models populate it from the
  new exact `HistoricalBalances.netWorthBefore(date)`; `NetWorthPoint.delta` is
  now defined as `point.change`, so one rule feeds both surfaces; the em-dash
  cell is gone and no money cell can render without an exact value.
  *Regression coverage:* an object-identity pass-through test that fails on the
  old implementation, plus a direct `netWorthBefore` test. No expectation was
  weakened — one expectation changed from "em dash" to an exact `$0.00`, and
  two assertions were added.
- **R2 — the Overview production boot-failure journey was missing**
  (plan §11 item 9).
  *Repair:* `e2e/overview.spec.ts` navigates `/?forceBootFailure=1` and asserts
  the explicit failure surface, a retry action, and that no financial summary
  renders. Verified passing in a real Chromium run (E2E 34 → 35).
- **R3 — the transaction set was folded twice per Overview load**
  (`Ledger.from` plus `HistoricalBalances.from`, which re-ran `Ledger.from`
  internally).
  *Repair:* added `HistoricalBalances.fromValidated(ledger, accounts,
  transactions)` and switched both application load paths to it, so one
  validated ledger is folded once. Validation was **not** weakened:
  `Ledger`'s constructor is private and `fromValidated` is only reachable
  through a `Ledger.from`-built ledger; `from()` still validates through
  `Ledger.from`. Re-verified byte-identical results at nine probe dates. The doubled fold
  remains measured in the performance test so its cost stays visible rather
  than assumed away.

One FOLLOW-UP raised by the re-verification — a header comment in
`src/viz/selectors.ts` that the R1 repair had made false — was corrected as
part of that repair (comment only; no behaviour change). It is present in the
final tree.

## Remaining FOLLOW-UP items

Deferred at closeout; each was re-checked against the actual implementation
during closeout and each is outside the Stage 10 acceptance boundary (per
`docs/VERIFICATION_PROTOCOL.md`: a valid improvement outside the agreed
boundary; a desirable enhancement is not REQUIRED without evidence tying it to
an acceptance criterion, regression or invariant).

1. `lineChartGeometry` converts minor units to `number` without an explicit
   `Number.isFinite` guard. Unreachable in practice (it would require values
   above ~1e306 minor units) and no displayed value derives from the geometry
   numbers. Hardening of a provably unreachable path only — deliberately not
   changed at closeout, because that would alter correct production behaviour
   for cleanup (the non-archived order of magnitude is safe).
2. No test reconciles a **date-filtered** transactions-query period total
   against the historical fold for the same period (plan §11's conditional
   "if used" clause). The fold itself is reconciled against `Ledger` and an
   independent reference fold; this specific cross-check between the drill
   query and the fold does not exist.
3. `/net-worth` issues its own fact snapshot rather than literally continuing
   the app-wide Overview load. The rules are identical and the model is
   correct, but it is a second read rather than a shared one. Closing this
   would require an app-wide cache, which the approved scope explicitly
   forbids.
4. The recent-transaction drill filters account + status + a single day, which
   truthfully *contains* the source row but is not unique to it; the account
   drill carries an explicit status scope but no date scope. Closing this
   would require a new transaction-id URL contract, which the approved scope
   explicitly forbids.
5. The Net Worth page-level stale-async guard test lives in the preserved
   audit suite (`src/test/audit/stage10-ui-audit.test.tsx`, which mounts
   `NetWorthRoute` against a gated real Store and proves a stale month cannot
   overwrite a newer one) rather than in the shipped `src/test/app` suite where
   the Overview equivalent sits (`src/test/app/overview-ui.test.tsx`). The guard
   itself is implemented and covered; only its test home differs. There is also
   no page-level jsdom 360/390 no-overflow test (browser E2E covers overflow).
6. The "accounts exist but zero transactions" Overview state renders an honest
   `$0.00` with the chart's own empty message and "No transactions yet", but
   no dedicated sparse note and no dedicated test. It is honest and
   non-misleading, so no behaviour change was made.
7. Pre-existing and untouched by Stage 10: `aria-current="page"` is set
   unconditionally on every `NavLink` in `AppShell`.
8. Cosmetic build warning: `INEFFECTIVE_DYNAMIC_IMPORT` for
   `src/domain/goals/index.ts` (dynamically imported by the seed reporter but
   also statically imported elsewhere). The build exits 0.
9. Documentation staleness outside Stage 10's contract change: `README.md`
   still claims "Current stage: 0.5", and `docs/NEXT_STAGES_PLAN.md` retains its
   historical Stage 5 baseline framing. Both predate Stage 10 and are recorded
   here rather than opportunistically rewritten.

## Documentation reconciliation performed at closeout

- `docs/archive/stages/STAGE10_REPORT.md` (this file) — created.
- `CURRENT_STATE.md` — updated to Stage 10 with the delivered scope, semantics,
  exact gate counts, the independent-audit record, and the deferred items.
- `docs/architecture/VISUALIZATION_ARCHITECTURE.md` — the provisional
  `number`-based neutral money samples were written when no chart existed and
  the document itself deferred their refinement ("*The exact types are refined
  when the first real chart is built*"). Stage 10 built the first real chart and
  changed that authoritative contract to exact `Money`. Per
  `docs/DEVELOPMENT_WORKFLOW.md` §9 ("update architecture docs only where the
  approved stage changed an authoritative contract"), that section is now
  reconciled and marked as implemented.
- No other roadmap/status document was changed; the established closeout
  workflow requires only `CURRENT_STATE.md` plus the stage report.
  Historical stage reports were left historical.

## Schema / migration / dependency status

- **No schema or migration change.** `src/persistence/**` is untouched
  (`git status --porcelain src/persistence` → 0 entries) and no derived value is
  persisted.
- **No dependency change.** `package.json` and `package-lock.json` are
  untouched; the chart layer is custom SVG with no chart library and no canvas.
- No centralized engine façade was introduced; feature-local query seams were
  reused as required by `docs/NEXT_STAGES_PLAN.md:27-35`.

## Performance measurements (observational evidence only)

Deterministic corpus: **10,059 transactions**, 36 months, 164 transfers,
531 split parents, 7 accounts (including archived and mid-history), leap day and
year rollover; seed `20260920`. Method: 9 timed runs after 1 warm-up, Node-WASM
in-memory SQLite, median / p95.

| Step | median | p95 |
|---|---|---|
| Store batch insert (`saveMany`) | 276.6 ms | 298.5 ms |
| Full fact load (6 repos, one `Promise.all`) | 89.7 ms | 101.2 ms |
| `Ledger.from` | 2.5 ms | 5.5 ms |
| `HistoricalBalances.from` | 3.6 ms | 5.6 ms |
| 24-point monthly series | 0.2 ms | 0.2 ms |
| **`loadOverview` end-to-end** | **101.7 ms** | **108.4 ms** |
| Budget composition (`Budget.from` + `monthResults`) | 0.1 ms | 0.1 ms |
| Goal composition (pulse + `calculateGoals`) | 0.1 ms | 0.1 ms |
| Drill query (`queryTransactions`) | 1.0 ms | 2.2 ms |

Browser smoke: the `?seed=large` production journey reported boot + seed +
render to headline in 1455–2032 ms across runs, with loose sanity bounds only.

**Limitations of this evidence.**

- These are measurements, not gates. **The ~200 ms product statement was not
  asserted and was not reproduced**; the Node-WASM end-to-end median is ~102 ms
  but the browser figure is an order of magnitude above the product statement,
  and the two are not comparable (browser boot, OPFS, production bundling and
  chart render are included there). The ~200 ms target remains a hypothesis.
- No millisecond threshold was invented or committed; the only committed
  performance bounds remain the pre-existing loose 10k persistence sanity
  bounds.
- The corpus is synthetic and deterministic; it is not a real user's ledger.
- The single-fold benefit (R3) was proven by *equivalence*, not by a timing
  bound.
- The Store insert dominates the measured pipeline and the fact load dominates
  `loadOverview`; optimising either would require measured evidence and an
  explicit scope decision that Stage 10 does not make.

## Exact final verification results

Run on the final tree in this closeout, after the documentation changes:

- `npm run typecheck` — PASS (exit 0; app, node and e2e configs clean).
- `npm test` — **68 test files / 617 tests, 0 failures** (Stage 9 baseline was
  56 files / 527 tests).
- `npm run build` — PASS.
- `npm run test:e2e` — **35 tests passing** (Chromium, production build against
  the real OPFS path; Stage 9 baseline was 25).
- `git diff --check` — PASS.

No existing test was weakened, deleted, retimed, relaxed or skipped. The
tracked-test diff is empty: every Stage 10 test is new. Fixture updates that
supply a newly required field are additions, not weakening.

## Independent verification

The repairs were re-verified by a fresh agent that did not write the code:

```text
VERDICT: R1=REPAIRED-CORRECT R2=REPAIRED-CORRECT R3=REPAIRED-CORRECT | BLOCKER=0 REQUIRED=0 FOLLOW-UP=1
```

The single FOLLOW-UP it raised was the stale header comment noted above, which
was corrected as part of the R1 repair. The closeout documentation and the final
tree were then handed to a further fresh read-only verification pass; its
findings and verdict are recorded in the **Closeout verification** section
below.

## Closeout verification

The documentation and the final tree were then handed to a further fresh
read-only verification pass (an agent that wrote none of this code and was
forbidden from modifying the repository). It independently re-ran every gate and
reproduced the recorded counts exactly — typecheck PASS, `npm test` 68 files /
617 tests, build PASS, `npm run test:e2e` 35 passed in 9 spec files, `git diff
--check` PASS — and re-derived the financial semantics, the three repairs, the
Stage 9 equation, the drill URL contract, the untouched persistence/dependency
surface and the untouched test expectations from source. Its verdict:

```text
VERDICT: BLOCKER=0 REQUIRED=0 FOLLOW-UP=1 | PASS — Stage 10 satisfies the approved acceptance boundary.
```

Its single FOLLOW-UP was a documentation inaccuracy **in this report**: item 5
below had claimed no page-level jsdom test exists for the Net Worth stale-async
guard while simultaneously citing the audit test that is exactly that. The
wording is corrected below. The same agent separately noted a harmless
source-comment drift — `MonthlyFlowPeriod.income` was commented as a
"non-negative magnitude" although the application supplies the **signed** income
sum — which is corrected in `src/viz/models.ts` (comment only; no shape or
behaviour change, and the exact-Money contract is unaffected).

It could not independently re-produce the synthetic corpus counts or the
per-step millisecond medians of the performance table (the deterministic fixture
is only reachable through the repository's own Vitest include, and the verifier
was not permitted to add files to the repo). Those figures remain
authoritative-from-measurement and are labelled observational evidence, not
gates; the absence of an independent re-measurement does not change the verdict.

## Explicit non-goals honoured

No projection/scenario modelling, Monte Carlo or forecast flags; no investment
holdings, market prices, valuation or growth semantics; no AI, bank or cloud
sync, no authentication; no export/backup UI or PWA work; no schema migration,
derived table, persistent balance/history or speculative cache; no broad
redesign or unrelated transaction/budget/goals cleanup; no category-mix report,
treemap or waterfall; no automatic goal-to-transaction attribution; **no change
to the Stage 9 available-funds equation**; no second transaction filter
language; no chart-library adoption; no Playwright project beyond Chromium; no
opportunistic repair of pre-existing stale documentation.

## Next boundary

The Stage 10 commit is the new known-good baseline. Documentation, commit and
working-tree closeout follow the authorised staged workflow.

**Stage 11 has not begun.** No Stage 11 file, plan, scaffold or behavior exists
in this tree, and no work on a later stage was started under this
authorization.