# Synchronization and financial conflict model

Status: candidate logical protocol requirements, not code or a frozen interface.
Baseline: `c5fc2618d239c931c301550dbfe85a1bfac7a910`.
See [evidence](SYNC_SECURITY_REVIEW.md) and [keys](E2EE_KEY_MANAGEMENT.md).

## Financial authorities and merge units

Never sync live raw SQLite/OPFS files: a physical file copy neither carries
domain conflict intent nor safely merges concurrent writers/WAL/SAH handles.
Retain SQLite as the local validated materialization. Derived results are
recomputed locally, not reconciled from remote cached balances.

| Actual invariant / evidence | Unit and consequence for sync |
|---|---|
| `Money` uses BigInt minor units; strict decimal parser; persistence signed int64 (`domain/money`, `persistence/int64.ts`) | Serialize exact canonical decimal/integer strings, currency included. Validate int64 on persisted individual facts; aggregates may exceed it. Never JSON number amounts |
| `Ledger.from` requires all accounts share one currency and every transaction matches its referenced account (`ledger.ts:137`) | Run full-candidate Ledger validation or a reviewed equivalent before commit, beyond per-record checks. Concurrent account edits must not leave a mixed-currency or unreadable ledger |
| Explicit kind; pending contributes current balance but not cleared reports/net worth; opening balance is not income (`ledger.ts`, `transaction.ts`) | Kind/status/date are fact revisions, not sign inference. Do not convert pending to cleared while syncing |
| Transfer exactly two linked legs, different accounts, same currency, opposite amounts (`repositories.ts:294`, transfer command pair) | One create/edit/delete group contains both legs and transfer identity; cannot merge a leg independently |
| Splits sum exactly to parent; parent affects balance once (`createTransaction`, repository split writes) | Whole parent plus ordered child allocations is one group; no independent split-child last-write-wins |
| Account archive blocks new writes; account/holding type and currency guards; deletion dependencies (`repositories.ts`, schema) | Recheck referenced account lifecycle in candidate state; archive/create and type/currency/holding changes can conflict across IDs. Rename can usually be independent only if no dependent precondition changes |
| Categories are soft-archived; repository uniqueness checked case-sensitively; rule/category/provenance references (`repositories.ts:1009`, categorization commands) | Concurrent exact-name creates conflict even with distinct IDs; categorize + provenance atomic; rule reorders/applications treated as explicit groups. Do not introduce case-folding semantics through sync |
| One assignment per category/month; nonnegative exact amount; spending comes from cleared ledger; carry uses prior effective policy (`budget/`) | Assignment `(category, month)` is revision unit. Transaction spending and assignment can coexist if valid; recompute historical carry, remaining and overspend |
| Goal saved is signed sum of explicit contributions; no auto attribution from account transfers; exact ceiling guidance (`goals/`) | Independent unique contributions may coexist if parent exists; edit same contribution conflicts; deletion of goal versus contribution conflicts; reallocation between goals is atomic if introduced |
| Holding quantity 8 dp, price 6 dp; nonnegative; int64 scales/product range; round half-up once per holding (`investments/valuation.ts`) | Dated price key `(holding,date)` revision; holdings + prices/account dependencies checked as one candidate state. Concurrent valid individual values can combine into an overflow, which is a conflict |
| Cost basis/asset class, investment flows and separately named market-value adjustment (`investments/performance.ts`, roadmap Stage 16) | Cost basis is a fact, gains/market value read models; never overwrite ledger netWorth with a cached portfolio total |
| Import unique row/dedupe keys, batch/source provenance and reversible application (`import-repository.ts`, import commands) | Batch commit includes accepted transactions + batch/row metadata; concurrent duplicate imports cannot silently both count. Undo applies guarded semantics against subsequent edits |
| Scenario factory validates rates/months/horizon; save replaces scenario and all events (`plan-repository.ts`) | Scenario + full event list is one revision unit; plans are assumptions, never ledger writes |
| Goal lists order by local `created_at,rowid`; projection sorts equal deadline/name goals with no ID tie-break; new scenarios allocate `MAX(sort_order)+1` (`repositories.ts:800`, `projection.ts:183`, `plan-repository.ts:126`) | Identical fact sets do not alone prove identical plan output/selected scenario. Future design must specify authenticated order facts or reviewed stable-ID ties; never use receive-order local metadata as financial priority |
| Backup validate-before-write atomic REPLACE (`store/backup.ts:1218`) | Full replacement valid locally but is not a remote mutation. Default synchronized restore is detached/new-vault, not propagate missing rows as deletes |
| Local migrations atomic; newer schema refused (`migrations.ts`) | Separate protocol/payload compatibility from local SQL schema. Unsupported mandatory semantics stop apply/write and preserve encrypted pending objects |

Repositories do not constitute one universal aggregate validator: some guards are
in feature commands, some in factories, some SQL/repository checks. The future
apply coordinator must inventory/extract reusable guarded domain commands; merely
calling `upsert`, `restore` or raw SQL after AEAD success is insufficient.
Category/provenance references and parent dependencies require full-state checks,
not an assumption that existing foreign keys cover every logical reference.
Rebuild each individual transaction through `createTransaction` to validate its
fields and split reconciliation. Then whole-candidate
`Ledger.from(accounts, transactions)` or an extracted equivalent must reject
duplicate IDs, missing accounts, mixed account currencies,
transaction/account currency mismatch and invalid transfer sets. Ledger itself
assumes factory-validated transactions; it is not the split validator.
Apply other domain authorities for budget/goals/investments/plans and
logical references. Transition guards and persistent-state invariants differ:
an archived account may retain valid historical transactions and holdings;
blocking a new write to it must not invalidate its already accepted history.
Category names are not a SQL UNIQUE constraint in the current schema; backup
validation checks IDs, while repository creation checks exact names. Keep this
logical uniqueness in the future candidate-state validator without claiming the
existing database/backup parser already enforces it universally.
For example `src/app/goals/commands.ts` checks goal/contribution currency across
separate reads/writes; `categorization-commands.ts` builds manual provenance from
a read before entering its write transaction. A sync coordinator must re-read and
validate those dependencies under its owned commit boundary, rather than copying
the current UI helper mechanically. This is a future concurrency prerequisite,
not an unrelated repair performed in this investigation.

## Candidate synchronization algorithm

Prefer immutable encrypted **change groups with entity revisions and dependency
preconditions**, plus periodic encrypted logical checkpoints. This is not a full
event-sourcing rewrite: existing facts and query authorities remain. Do not replay
opaque UI commands like "add $100" repeatedly. A group records stable IDs and
validated intended facts/deletes and causal preconditions; exact journal encoding
is not selected. Avoid default CRDT/field-wise/LWW merging because valid financial
intent and cross-entity constraints dominate convenience.

Conceptual authenticated fields (many can remain inside ciphertext): vault and
epoch, format/suite, writer signing identity, unique group ID, per-writer sequence
and predecessor digest, causal dependency frontier, target aggregate IDs and
expected base revisions, intended change, capability floor. Membership control
has separate authority/history. Wall-clock timestamps are display information,
not authorship, order, revocation cutoff or conflict resolution authority.

### Local mutation and crash consistency

Future local write coordinator validates a candidate change against local facts,
then atomically commits facts, durable immutable intent/outbox, revisions and
writer progression using `Store.transaction(async tx => ...)`. Existing command
paths need a deliberate journal integration inventory: no schema change now.
An intent may be encrypted/signed after commit and uploaded later; crash between
commit and sealing must resume from durable intent with defined fresh-object/nonce
rules. Seal once, persist ciphertext, retry identical bytes. Never claim a fact
synced just because it was saved locally or an HTTP request started.

Receive: bounded header/length check → resolve approved epoch/suite → verify
cryptographic binding and authorized author → bounded plaintext parse → causal/
duplicate/compatibility checks → candidate-state validation → owned atomic
facts + applied IDs + revisions/frontier/conflict outcome → commit → global
data invalidation once. Expensive network/decrypt work stays outside the DB
transaction; recheck revisions/membership before commit because local work can
change during verification. No root-repository awaits inside the owned callback.

No second worker/service-worker database owner. Initial sync occurs while the
app is open, unlocked and durable. Mobile OS/background scheduling may stop it;
connectivity returning means retry on resume/open, not guaranteed background sync.

### Hostile delivery and freshness

- Duplicate exact object/group: idempotent no-op. Same identity with different
  bytes/digest: equivocation/security error, not overwrite.
- Reordering: stage missing-dependency groups within quotas; no apply until known
  predecessors/dependencies exist. Bound staging to avoid endless resource use.
- Invalid tag/signature, cross-vault/purpose/epoch substitution, truncated chunk
  set, invalid payload: quarantine; no financial writes or cursor advance.
- Known chain gap: explicit incomplete state; last accepted state retained.
- Replay/rollback relative to persistent accepted frontier/epoch: reject older
  activation/checkpoint, preserve local facts and outbox.
- Hidden unseen tail or fork: signatures and hash chains cannot reveal facts the
  client has never witnessed. Peers compare authenticated frontiers/checkpoint
  commitments; independent witness strengthens detection but adds availability
  and trust. Do not promise immediate fork detection or global latest state.
- Brand-new recovery has no trusted freshness anchor unless kit/peer/witness
  provides one. Even a saved old anchor proves a minimum, not newest remote data.

Backend conditional write/cursors help normal concurrency, but are untrusted
delivery hints. Server ACK does not prove indefinite durability/completeness.
Distinguish locally committed, uploaded, verified by this device, witnessed by
peer, and independently backed up. Never delete the only local intent based on an
unverified server ACK. Retention/compaction needs authenticated checkpoint coverage
and explicit replica/offline-device policy.

## Deterministic conflicts rather than arrival-order winners

Concurrent groups must converge to the **same conflict set and same accepted
materialization** regardless of delivery order. It is insufficient for A to accept
A's edit first while B accepts B's edit first and both say "the other conflicted".
Candidate: retain causal base and all incompatible branches; on detection present
the shared last non-conflicted base with an explicit unresolved marker, and keep
both intents encrypted locally. A temporary local view before discovery is
tentative; after discovery neither branch is silently authoritative. Conflict
resolution is a new signed group referencing every resolved branch/base and a
fully validated selected replacement. No losing intention is discarded silently.

This demands a deterministic reducer and durable revisions/history. Exact
dependency closure for a branch's later descendants and reports is a **blocking
design gate**: quarantine dependent descendants, clearly mark totals derived only
from accepted state, never show a contested projection as final. Independent edits
may continue only where they don't depend on conflicted state. If the reducer
cannot implement this safely, restrict initial sync to explicit single-writer
snapshot handoff rather than shipping arrival-order reconciliation.

Disjoint changes can merge only when their combined candidate state is valid.
Conflict read/write sets include logical uniqueness and lifecycle dependencies,
not just object IDs. Jointly invalid concurrent groups (identical category names,
same import dedupe key, holding quantity × new price overflow) enter a deterministic
conflict component even though each was valid on its own. Sequential causal edits
do not create artificial concurrency; the later validated revision supersedes its
specified base.

Convergence must cover derived output and user intent ordering, not only rows.
For example two distinct goals with the same name/deadline and insufficient
monthly surplus may receive different planned allocations/milestones because the
projection's equal-key sort preserves input order. Goal creation timestamps/rowid
and scenario append order are generated locally and not fully represented in the
current logical backup shape. Inventory every insertion-order/local-time dependence,
including rule priority and default scenario selection. Approve stable total
tie-breaks or explicit synchronized order facts before multi-writer operation.
This may require a later financial-semantics decision; it is not authorized as a
production change here. Test opposite insert/delivery orders with equal-name,
equal-deadline goals and tied/concurrent scenario creation, comparing per-goal
funding, milestones, chosen plan and exact totals, not only serialized facts.

### Required scenario outcomes

| Scenario | Required result |
|---|---|
| A edits X amount; B edits X category from same base | Whole-transaction conflict initially. Field merge only after separately proved semantic independence; never automatic amount/category hybrid |
| A deletes X; B edits X | Explicit tombstone/edit conflict; no automatic resurrection or deletion of B intent |
| A creates transfer; B renames involved account | May commute if dependencies/lifecycle unchanged; rename not full account revision blocker by default |
| A creates transfer; B archives/deletes/changes currency of account | Validate combined state; conflict/quarantine whole relevant group; never one-leg application or cascade erasure |
| A edits budget; B adds relevant expense | Independent fact changes if parents valid; recompute spent/rollover, permit genuine overspending; no stored balance merge |
| A edits goal; B adds contribution | Allowed only if combined parent/currency valid; target decrease need not erase savings; delete/currency mismatch conflicts |
| A changes quantity; B changes latest price | Validate combined range/valuation; otherwise conflict, never overflow/truncate |
| A/B import same bank fact offline | Check approved provenance/dedup rules; preserve candidate batches as conflict, no phantom extra spending or arbitrary first arrival |
| A applies rule; B manually categorizes X | Transaction/category + provenance conflict; no rule-only provenance overwrite |
| A restores old backup; B produces newer groups | Restore detached/new vault. Existing vault/newer groups unchanged; explicit selective import proposed as new valid changes only |
| A schema/semantic version N; B older | Compatibility barrier for unsupported mandatory operations/epochs. No stripping unknown fields/re-exporting incomplete snapshots |
| Revoked device sends late old-epoch work | Only accepted cutoff is automatic. Preserve/quarantine work for current owner review; signature date cannot establish pre-revocation authorship |

## Restore, tombstones, compaction and clones

Current `store.backup.restore` replaces everything and has no sync identity. Future
sync-enabled restore needs explicit policy before rollout. Preferred restore to
detached/new vault with fresh writer identity, epoch/key context and immutable
provenance; preserve old source vault/lineage for explanation. Do not reuse old
writer counters/nonces/cursors from a backup. For same-vault selective recovery,
diff preview and owner-approved forward groups only; global historical reset
requires its own authority/epoch and stale-client handling, deferred initially.

Detached identity alone does not preserve the restoring device: the current
worker uses fixed `/meridian.db`, so calling its REPLACE path would erase local
facts and potentially future pending/conflict/key state. Require a durable,
validated export of the existing vault **including** unsent intent, unresolved
branches and required keys/control history before replacement, or separately
staged durable storage with an explicit recoverable switch. The staged-storage
design is not supplied by today's `name` argument/factory. Quota failure or a
crash must leave the original vault usable and recoverable; no automatic outbox
discard, key deletion or upload of restored state as the old vault's head.

Tombstones retain causal deletion identity until authenticated checkpoint/retention
policy makes old offline replay safe; compacting before accounting for offline
devices causes resurrection. Consider expiration requiring stale-device reenrollment
and explicit import of its pending intents. Logical sync backups/checkpoints must
carry their coverage, unresolved conflicts and membership context, not only
accepted visible facts. User standalone backup semantics must label whether it
preserves unresolved work. Sync is not a backup: propagating valid deletes may
remove all replicas unless independent retention exists.

Copied profiles can duplicate signing keys/counters. Detect same-writer divergent
sequence as equivocation; require a new device identity on intentional migration
or restore. Randomized object keys/nonces limit accidental reuse, but do not solve
writer identity equivocation. Never assume localStorage/counter cannot roll back.

## Implementation prerequisites

No new schema/interfaces selected here. Later design needs durable atomic journal,
revisions/dependency graph, conflict records, authenticated membership/frontiers,
bounded staging and key-envelope state integrated with existing owned Store;
coherent backup/checkpoint capture; pure deterministic merge/replay test harness;
complete command integration including settings, imports/rules, goals/investments,
plans and restore. The repository seam supports local authority, not a drop-in
replacement with a remote database. Cross-device and multi-tab sync are different
problems; keep current single-owner OPFS lifecycle unless separately redesigned.
