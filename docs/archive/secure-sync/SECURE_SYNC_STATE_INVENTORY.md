# Synchronized-state inventory and deterministic ordering

Phase 0 source record, 2026-10-03, HEAD `e620b09e43a6c7e71e8196239bf1573cbb177f11`.
No proposed rule below is implemented. [Design gates](SECURE_SYNC_PHASE0_DESIGN.md)
and [candidate apply contract](SECURE_SYNC_PROTOCOL.md) qualify this inventory.

## Authority and coverage

Authoritative current DDL: [schema](../../../src/persistence/schema.ts), migrations
v1–v8. Application Store: [store](../../../src/store/store.ts),
[repositories](../../../src/store/repositories.ts),
[import repository](../../../src/store/import-repository.ts),
[plan repository](../../../src/store/plan-repository.ts),
[row mapping](../../../src/store/row-mapping.ts),
[backup](../../../src/store/backup.ts). These are the **15 fact tables** below.
Opening balances are transactions; transfers are two linked transactions, not a
separate table. Budget policy is on monthly assignments, not a global table.
Plans/scenarios are assumptions, not entries in historical ledger facts.

Legend: R = causal read/version/absence predicate; W = aggregate write; U =
uniqueness/index read. Every future command also reads the supported semantic
profile, accepted membership/control anchor and dependencies. Proposed aggregate
keys are typed tuples, not concatenated strings vulnerable to delimiter ambiguity.
Current command checks often happen outside the write transaction; future apply
must re-read and validate under ownership, not invoke them as a network API.

## Complete fact/command register

| Object and every current persisted field | Commands / validation / uniqueness | Atomic group, dependencies, derived effects and replay safety |
|---|---|---|
| **accounts**: `id,name,type,currency,archived` | `accounts.create/update/upsert/delete/archive`; app AccountSetup/Settings and `createStatementAccount`; `createAccount`, enum/currency validation, row mapping; PK id only, **names are not unique** | R account version, global ledger currency, holdings/account type/currency; delete reads all child transactions/transfer peers/import batches/holdings. W account lifecycle and explicitly enumerated cascade closure. Current delete is one SQL cascade statement and can remove a transfer leg on only one account; import-batch FK may block deletion. A distributed delete cannot inherit this implicit behavior. Influences balances, cash/debt/investment classification, availability, valuation and plan baseline. `ORDER BY name` incomplete on ties. Not a safe replay command |
| **transactions**: `id,account_id,date,amount_cents,currency,status,kind,category_id,transfer_id,memo,import_row_id` | app `addTransaction/editTransaction/removeTransaction` and transfer commands; repo `create/update/delete/saveMany`; `createTransaction`, `calendarDate`, Money/i64; whole-set `Ledger.from`; PK id, transfer cardinality is domain/repository logic, not SQL UNIQUE | R account existence/currency/archive, stored record/transfer group, split/category/provenance/import ownership. W ordinary parent + all splits + any associated provenance mutation. Parent amount counted once. Pending affects current balance but not cleared reports/net worth; explicit kind decides classification, sign alone does not. Local `date,rowid`; query callers often re-sort date/id. `import_row_id` is legacy persistence-only metadata omitted from current logical export. Unsafe as raw replay |
| **transfer semantic aggregate**: two transaction IDs + shared `transfer_id`, accounts, signed amounts, dates/statuses/memos | app `addTransfer/editTransfer/removeTransfer`; repo `createTransfer/updateTransfer/deleteTransfer`; pair guard and `Ledger.from.validateTransfers`: exactly two, different accounts, same currency, exact opposite amounts; app pair creation aligns date/status, but Ledger does not require their equality | R both accounts, both leg versions, transfer-ID membership/absence, imports/provenance if present. W both legs or tombstones together. Net zero; no ordinary income/expense. Generic edit checks stored transferId at app layer; passing a modified ordinary object to repository is insufficient. Zero-amount source-leg first-match is ambiguous in app edit and Ledger pair projection; synchronize explicit source/target identities for new commands, gate canonical legacy zero-leg role ordering, never rerun receiver-first selection |
| **transaction_splits**: `transaction_id,idx,category_id,amount_cents` | No independent public command; replaced by transaction update, created with parent, cascade delete. `createTransaction` exact sum/currency/classification; i64 per child; PK `(transaction_id,idx)` | Ordered vector belonging to parent; `idx` is semantic position, no child global ID. R parent revision and category metadata where command needs it. W complete vector+parent. Signed categories reconcile exactly; no second balance fold. Preserve authored vector order; no per-child merge. `ORDER BY transaction_id,idx` is safe if vector is atomic |
| **categories**: `id,name,archived` | Settings factory + `categories.create/update/upsert`; archive/restore via flag; no public delete. `createCategory`; repository exact case-sensitive name lookup across archived and active rows; PK id, **no SQL name UNIQUE** | R U exact name claim and target revision. W category. Referenced historical labels, reports, rules, assignments and goal metadata remain available. Do not normalize case/Unicode or dedupe IDs silently. Concurrent different-ID equal-name creates/renames conflict. `ORDER BY name` tie is not total; backup validator checks duplicate IDs but not duplicate names |
| **budget_assignments**: `category_id,month,assigned_cents,currency,rollover` | app `saveAssignment/resetAssignment`; `createBudgetAssignment`, month, `assertRolloverPolicy`, i64; `Budget.from` duplicate key/currency; PK `(category_id,month)` | W amount+policy for one natural-key row, delete explicit tombstone. R target base revision/absence and ledger currency; history is a query dependency, not a reason to turn expenses into assignment operations. Derived month chain: previous month's remaining under previous effective policy, nearest preceding assignment, no invented carry. Local `ORDER BY month` ties across categories; Budget monthResults sorts category IDs. Concurrent expense append normally commutes; competing amount/policy changes conflict, never sum |
| **goals**: `id,name,target_cents,currency,target_month,account_id,category_id,created_at,updated_at` | app `saveGoal/deleteGoal`; repo create/update/upsert/delete. `createGoal`, month, i64; saveGoal checks all contribution currencies before currency change; PK id, equal names permitted | R goal, contribution set/currencies; optional account/category links are planning metadata, not balance-derived funding and not schema FKs. W goal; delete includes contribution tombstone closure. Progress/availability/projection milestones affected; ledger untouched. Local `created_at,rowid`; factories/export omit both timestamps. Replaying create uses receiver Date.now and changes ties. **Unsafe** for distributed plan allocation |
| **goal_contributions**: `id,goal_id,date,amount_cents,currency,created_at` | app `saveContribution/deleteContribution`; repo create/update/upsert/delete. Factory checks date shape; backup additionally establishes valid calendar date; app checks matching goal currency but does not strengthen the factory date-shape check; `groupContributionsByGoal` duplicate/currency checks. PK id, goal FK cascade | R parent goal revision/currency/existence and own revision; W signed allocation. Negative and zero valid; explicit sum, not ledger transfer attribution. Independent contributions can commute if parent constraints hold. Parent currency change/deletion versus contribution conflict. Date,rowid history order; update rewrites created_at; backup omits timestamp. Contribution totals commute, history bytes do not |
| **import_batches**: `id,account_id,source_name,adapter_version,imported_at,accepted_count,accepted_total_cents,currency` | `commitImport` (CSV/OFX/QIF), repo `commit/undo`; initial exact count/total/currency/account/archive/sign/kind validation, i64 total; PK id, account FK (no delete cascade) | W batch+all accepted transaction parents+import rows atomically; R destination, adapter profile, dedupe claims and cross-source preview set. These totals are an initial receipt, not automatically rewritten on later edits. Undo reads complete ownership and transfer links, deletes transactions+batch atomically. Imported-at timestamp preserved in backup; it orders history only, not conflict truth. Replay requires explicit reviewed row identities and preview frontier |
| **import_rows**: `batch_id,transaction_id,source_record,source_line,dedupe_key,external_id` | No independent app CRUD; initial batch commit and undo/cascade/restore. Positive safe integer source coordinates, nonempty dedupe key; PK `(batch_id,source_record)`; UNIQUE transaction_id and dedupe_key; transaction/batch FKs cascade | R U transaction ownership, adapter+account external-ID or normalized tuple claim; W together with batch. Source record order is authored provenance. Dedupe identity is not all fuzzy same-value transactions; `review.ts` chooses candidate existing matches by date then ID. Concurrent equal dedupe claims with different IDs conflict; cross-adapter possible duplicates require review, not automatic deletion |
| **categorization_rules**: `id,payee_pattern,category_id,enabled,order_num,updated_at` | Settings create/update/upsert/enable/disable/reorder; no delete. `createCategorizationRule`: nonempty literal substring, safe integer order; repository category existence; PK id | R rule, category and rule roster on reorder/apply. W one rule or entire reorder group (owner-approved batch). `orderRules`: order then JS ordinal ID; first enabled matching rule, case-insensitive literal memo matching, eligible unsplit income/expense only. Disabled retained. Rule changes do not automatically replay historical categorization. Timestamp omitted from logical backup and irrelevant to priority. Safe deterministic matching with fixed facts/profile, not safe raw concurrent update |
| **categorization_provenance**: `transaction_id,category_id,origin,rule_id,previous_category_id,previous_origin,previous_rule_id,recorded_at` | `categorizeTransaction`, `applyCategorizationRules`; generic transaction edit currently does not clear/reconcile stale provenance; repo upsert/delete. `createCategorizationProvenance`; repository transaction existence; SQL current/previous shape checks, categories FK; rule_id is not SQL FK | W transaction category + current provenance + complete previous snapshot as one logical command; rule application can mutate multiple transactions in one existing Store transaction. R target transaction+provenance+rule decision versions. It records current decision, not append-only event audit. Provenance must agree with accepted transaction/category and referenced rule meaning. Ordinal transaction ID listing; recorded_at omitted from backup. Manual versus rule concurrent edits conflict |
| **holdings**: `id,account_id,name,symbol,quantity_scaled,currency,cost_basis_cents,asset_class` | app `saveHolding/deleteHolding`; repo create/update/delete; `createHolding`, Quantity (8 dp), Money/costBasis/asset class, i64, account type/currency/archive guards, `assertHoldingValuable` for **every stored price**; PK id; symbol/name not unique | R holding, owning account lifecycle/currency, all price versions. W holding; deletion includes all price tombstones. Cannot move accounts. Cost basis is explicit current-position metadata, not inferred lots. Valuation rounds quantity×price half-up once per holding; exact summed market-value net worth is separate from Ledger.netWorth. Name,id order. Independently valid concurrent quantity and price may combine beyond range; pair must conflict |
| **holding_prices**: `holding_id,price_date,price_scaled,currency` | app `savePrice/deletePrice`; repo upsert/delete; `createHoldingPrice`, UnitPrice (6 dp), calendar date, i64, account archive/currency and product range; PK `(holding_id,price_date)` | R holding quantity/currency/version and owning account archive; W natural-key price. Latest calendar date selected after uniqueness validation. Same-date changes are competing values, not newest receive timestamp. Delete latest price can change selected earlier price and valuation. Parent tombstone blocks descendant price |
| **plan_scenarios**: `id,name,currency,horizon_years,expected_return_bp,return_band_bp,cash_return_bp,inflation_bp,income_growth_bp,monthly_income_cents,spending_basis,monthly_spending_cents,invest_surplus_bp,fund_goals,pay_debt_first,retirement_month,retirement_income_cents,withdrawal_rate_bp,sort_order` | app `saveScenario/createScenario/deleteScenario`; repo save/delete. `createPlanScenario`: exact Money/currency, enums/booleans, bounded safe-integer rates/horizon, month and manual-spending consistency; i64 persisted amounts; PK id | W full scenario+all events. R scenario base, event-ID uniqueness, explicit order register/selection (future). Historical ledger/budget/goals are read only to **calculate**, not mutated by saving an assumption. Current save assigns new sort_order = local max+1 or retains old; value not exposed on domain object/export, only list order. Main dashboard chooses first. **Unsafe** deterministic replay using current save |
| **plan_events**: `id,scenario_id,label,month,amount_cents,currency,recurrence,end_month` | `withEvent/withoutEvent` produce complete scenario; `createPlanEvent`, nonzero signed Money, once/monthly/yearly, end≥start and absent for once; scenario factory rejects repeated IDs locally; PK id globally, scenario FK cascade | W parent scenario+complete event set, never separate generic event merge. R cross-scenario event-ID claim. Two independently valid scenarios can reuse an event ID and violate SQL globally. Month,id listing safe after global uniqueness validation; eventsInMonth exact signed sum, only projections affected |

All table fields are considered, including fields currently described as
bookkeeping. SQL `rowid`/driver iteration order are **not portable financial
facts**. SQLite indexes, `user_version`, WAL/SAH pool files, worker RPC IDs,
cache keys and in-memory data revisions are local infrastructure. A future
protocol's journal/control/key/checkpoint state would be additional authority;
it does not currently exist and is specified separately, not hidden in backup 4.

## Non-database persistence and exclusion policy

| Location | Existing content | Candidate synchronization treatment |
|---|---|---|
| `src/app/transactions/import-preferences.ts`, localStorage | Header/delimiter/column mapping/orientation/date format and savedAt; not file contents | Device UI preference by default; choice affects a **new command**, whose adapter/orientation/review results must be recorded before sync. Never replay parsing from another device's preferences |
| ImportCsvPanel/ImportStatementPanel, sessionStorage | Latest batch ID for undo affordance | Local pointer only; authoritative batches/ownership remain synchronized |
| `src/app/theme/theme.ts`, localStorage | Theme | Local UI preference, optional separate user preference product later |
| assistant `useAssistant.ts`, localStorage/sessionStorage | Provider/model; API key and session consent; conversation in memory | Keep credentials/consent local, no key/consent propagation. Optional Claude network flow already exists, unrelated to sync |
| PWA shell CacheStorage / lifecycle | Versioned assets/update state | Local distribution state; financial facts never placed in shell cache |
| URL/current month/draft forms | Selected scenario/month/filter, unsaved assumptions | Caller query inputs; same facts only promise same output **with same query context**. Proposal: synchronize default scenario selection separately, preserve explicit URL override |

## Validation chain required for future apply

1. Verify envelope/control/authorship/version/bounds first, then reconstruct
   domain values (`Money`, `calendarDate`, `month`, `createAccount`,
   `createTransaction`, `createBudgetAssignment`, `createGoal`,
   `createGoalContribution`, category/rule/provenance factories,
   Quantity/UnitPrice/holding/price and scenario/event factories).
2. Validate **whole candidate**: `Ledger.from` (single-currency ledger,
   transaction-account pairing, transfer group), `Budget.from`,
   `calculateGoals`/grouping, `valueInvestments` plus all-price product bounds;
   identities/references/claims/cascade closures and provenance consistency.
   Also validate cross-domain **reader** contracts: `availabilityPulse` sums
   goal saved allocations in ledger currency, `buildBaseline` sums goal remaining
   into ledger currency, and `project` requires baseline Money in scenario currency.
   Independently valid goals/scenarios in other currencies can pass their own
   factories/grouping but break these readers; proposed supported synchronized
   state requires matching reader currencies with explicit predicate scopes.
   `Ledger.from` assumes factory-valid transactions; it does not validate splits.
3. Recompute command read/write/index scopes from the typed command; reject
   understated authenticated manifests. Include absence/predicate reads so
   concurrent create/delete/uniqueness phantoms cannot bypass validation.
4. Distinguish **state** validity from **transition** policy: historical archived
   holdings/transactions are valid, though new local writes to archived accounts
   may be refused. Legacy anonymous category IDs are allowed by parts of today's
   ledger/backup; stricter universal references need an explicit compatibility
   profile, not retroactive invalidation or invented categories. Goal metadata
   links are optional planning references, not automatic funding constraints.
5. Validate i64 at each stored scalar and scaled product boundary. BigInt
   aggregate totals may exceed i64 and remain exact; do not introduce an
   aggregate cap into Money semantics. No global goal-funding limit or goal/budget
   reservation dedupe exists: keep current explicit reservations and warnings.
6. Commit through an owned future apply adapter with state+frontier/journal
   atomicity. Current repositories, backup validator and SQL constraints
   **individually do not satisfy this chain**. Do not call root repositories
   inside `Store.transaction(fn(tx))` (deadlock/ownership hazard).

### G6 blocker: edited import-owned facts versus logical backup validation

Source-only counterexample, not a newly executed exploit/test: initial import
owns uncategorized unsplit signed rows. `categorizeTransaction` can subsequently
set `categoryId` with provenance, and transaction editing can change its amount
or split state. `import_rows` continues owning the row; batch initial total/count
are not recomputed. `validateBackup` (`backup.ts`, import-row checks around
960–1011) rejects categorized/split rows and totals differing from the receipt.
`undo` checks complete ownership/transfer links, not intervening recategorization
or edits, and can delete edited rows. Transaction delete cascades import_rows but
can leave accepted_count stale. Thus copying the existing backup validator as the
universal sync-state oracle would reject locally supported states or lose intent.

Before G6 closes, choose immutable import receipt plus separate current versions
and guarded undo, or a different owner-approved domain policy. Specify legacy
format behavior and tests separately; do not “fix” backup 4 semantics here or
silently forbid today's supported editing. This is an implementation prerequisite,
not a claim that encrypted backup implementation has begun.

Cross-domain currency is another compatibility gate: per-goal calculations allow
their own target currency, but availability/overview/plan composition sums into
ledger currency (`src/app/goals/availability.ts`, `src/app/plan/query.ts`,
`src/domain/planning/projection.ts`). Per-scenario factory validity is not
plan-reader validity. At transition, foreign-currency local inputs must be surfaced
for explicit reviewed correction/quarantine or supported separate context; do
not silently convert amounts, change backup 4 validation or apply FX. This also
affects empty-ledger currency context, which must be an explicit profile fact.

Two additional acceptance gaps need explicit historical-state policy: generic
`editTransaction` replaces category/splits without reconciling existing
categorization provenance, and the goal-contribution factory/app command accept
calendar-shaped invalid dates (the backup validator is stricter). Proposed full
apply validation must surface such legacy states for reviewed correction or
quarantine, never silently drop them or assert every local state is already valid.

## Ordering and selection register

Common proposed semantic comparator: pin existing JS ordinal UTF-16 comparison
for legacy names/IDs, not localeCompare/SQL collation; new protocol IDs use a
reviewed fixed ASCII encoding. Do not Unicode-normalize identifiers/labels or
change rule matching without a semantic-profile decision. Crypto canonical bytes
and domain sort comparisons are different contracts.

| Path / existing behavior | Risk / proposed future rule | Product gate |
|---|---|---|
| repos accounts/categories name-only; legacy spike transactions rowid | Equal labels depend on insertion/SQL order; use name then stable ID in canonical views, retain all distinct accounts | Presentation-only candidate; test first-account defaults and empty currency fallback, never claim label uniqueness for accounts |
| repos transaction date,rowid and contribution date,rowid | History/export order varies; date then stable ID, authored split idx preserved | Query callers often already sort date/id; canonical export order may change bytes, not balances |
| goals created_at,rowid → `buildBaseline` preserves input → `projection.runOnce` sorts targetMonth,name without ID | Equal-deadline/equal-name greedy funds/milestones depend on receiver-created timestamps/insertion | **Owner approval required**: append stable goal ID tie-break, OR synchronize explicit authored tie-order. Capture legacy order once at transition if preservation is chosen; neither implemented |
| plan save local max(sort_order)+1; list sort_order,id; overview scenarios[0]; loadPlan selectedId or scenarios[0] | A then B versus B then A produces different first/default plan despite same domain scenario objects | **Owner approval required**: synchronized explicit scenario order/default-selection register, or stable ID ordering as semantic change. Never recompute append order on receipt. Legacy list order must be captured in coherent transition checkpoint |
| scenario events month,id; input vector passed through factory; eventsInMonth sum | Numeric event sum commutes, view/event serialization order can differ | Canonical event month,id; global event-ID claims checked; replace full vector |
| rules domain order,id and first match; Settings display uses localeCompare | Domain winner is already deterministic; display/priority tie presentation can differ by locale | Preserve domain ordinal comparator/matching; synchronized reorder is an atomic roster revision, competing reorders conflict |
| Money.allocate equal residual chooses input index | Reordered recipients change which gets leftover cent | Preserve authenticated recipient vector, not delivery-derived iteration; no allocator currently used as a generic distributed balance merge |
| Budget indexing month, monthResults categoryId | Unique category/month gives deterministic carry chain | Retain policy equations; presentation list sorting is separate |
| price latest date; performance earliest valid date | Safe only when natural-key uniqueness checked; same-date conflict cannot reach first-match selector | Explicit price conflict; no array first wins |
| investment performance allocation value-only ties | Equal values retain fixed `ALLOCATION_ORDER` input (not arrival order), so current allocation tie behavior is deterministic | Preserve documented fixed asset-class order; no semantic repair claimed |
| overview categoryHistory label-only; assistant rising-spend bp-only; dashboard goal meters complete/incomplete then input order | Unknown-category equal labels can retain ledger Map insertion order; assistant top-two ties inherit it. Goal top-N can inherit goal order; totals alone miss these divergences | Proposed label/key and explicit approved goal tie order; complete narrative/row/milestone oracles required |
| historical/date drill/reports/overview queries mostly date,id/name,id/value,key sorted | Many protections already exist; Maps and equal comparator results still preserve input order | Feed canonical sets/vectors and assert complete row order, selected plan and milestones in permutations |
| import batches imported_at,id; UI newest first; cross-source reviewer date,id | Saved source timestamp is history metadata, not authenticity or authority | Preserve importedAt exactly; same bank external dedupe claims conflict even if batch IDs/timestamps differ |
| IDs fallback Date.now/Math.random; goal/provenance timestamps generated by receiver on create | Not cryptographic identity and not stable replay metadata | Future protocol IDs use CSPRNG; do not reuse these fallbacks for device keys, op IDs or nonces |
| local currentMonth/selectedId | Facts alone cannot equalize deliberately different query contexts | Specify asOfMonth/scenario ID/profile in comparison fixtures; explicit URL choice stays local |

Concrete prior-review oracle: two goals `gA`,`gB`, equal names and deadlines,
remaining 100 cents each, final-month surplus 100 cents. Stable JS sort preserves
input tie order; first goal gets funded milestone, second does not. Reversing
insertion can exchange goal-funded identity while total toGoals remains 100.
Two scenarios created on clean peers in opposite orders give each first insert
sort_order 0: dashboard chooses different plans. Source-grounded proof obligations;
no production behavior or semantics changed by documenting them.

## Backup/snapshot mismatch register

Backup 4 exports all 15 table families logically (transfers implicit; events
nested) but omits goal/contribution timestamps, rule updated_at, provenance
recorded_at, transaction import_row_id, and scenario sort_order. Goal and scenario
array order can **implicitly** carry an order through one sequential restore, but
that is not an explicit portable replay protocol. Equal receiver timestamps and
rowid are not an authenticated order. Current export uses Promise.all list reads
and later import-row reads without an owned coherent read transaction. Do not
sign it as a checkpoint with an unrelated journal frontier.

Future transition must explicitly capture the chosen legacy order/metadata
policy, exact facts, claims, tombstones, unresolved branches and pending intent
under one coherent boundary. Keep encrypted standalone backup's existing logical
format contract separate from future synchronized recovery/checkpoint format.
