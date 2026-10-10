# Candidate durable protocol and financial convergence

Phase 0 only, 2026-10-03. [Gates and crypto requirements](SECURE_SYNC_PHASE0_DESIGN.md)
apply throughout. All records/states here are **future protocol requirements**,
not new SQL tables, interfaces or an implemented wire suite. G4/G5/G6 remain
unclosed. Storage transport is an untrusted mailbox, never a financial sequencer.

## Notation, durable records and trust inputs

- `V`: random vault ID pinned to authenticated genesis `G` (root hash, semantic
  profile, initial owner public key, recovery verifier/policy, first roster).
- `D,I`: device key identity and writer incarnation. Device signing and key
  receiving keys are distinct; copied profile/restore is not enrollment.
- `C`: ordinary control record with vault/genesis, parent control digest, generation,
  action, roster/key commitments, accepted epoch and signed cutoff heads;
  authorized current owner or explicitly pinned recovery/successor signature.
  A **merge control** is a distinct kind with sorted parent-tip control digests,
  common ancestor, explicit reconciled roster/authority/closing heads/epoch/profile
  and authority proof satisfying every named parent branch; see merge rule below.
- `O`: immutable operation with random ID, V/G, D/I, sequence, predecessor digest,
  control digest, epoch/profile, aggregate effects, expected base revisions,
  read/absence/index claims, causal dependencies and content commitment.
  `intentDigest` commits canonical immutable O content (including metadata and
  semantic effects), excluding seal nonces/wrappers/ciphertext and randomized
  signature bytes. Every predecessor, allowed cutoff head, causal revision and
  conflict component commits this **intentDigest**. `sealedObjectDigest` commits
  exact transport envelope bytes and is used only for blob delivery receipts.
  A reviewed author signature binds intentDigest and envelope context/content
  commitment; the exact signature composition is a G4 gate. Resealing may change
  sealedObjectDigest but never O identity, intentDigest or chain predecessor.
- `F`: verified dependency frontier, expressed by per-writer chain heads including
  hashes, not just max numeric sequence. Applied projection has its own frontier;
  download/list cursor is merely transport progress, not proof of completeness.
- `Q`: checkpoint committing control anchor, causal closure F, exact accepted
  facts/revisions, conflict components/branches, tombstones/claims, pending intent
  according to its declared recovery scope, compatibility profile and key coverage.
- `R`: resolution operation committing exact conflict basis and replacement facts
  or explicit discard decisions, authored by authorized resolution authority.

Durable future records: pinned genesis/control heads, highest trusted anchors,
key epoch/wrapper lifecycle, local intent and writer progression, seal reservations
and sealed bytes, outbox receipts, staging blobs/manifests, verified ID→digest
map, dependency graph, accepted-view generation, unresolved/rejected/opaque
branches, checkpoint anchors, restore preservation/switch marker and recovery
ceremony markers. Secrets do not enter plaintext server records/logs. These
records require a persistence design before schema implementation.

All transitions below persist their next state before UI success/transport ACK.
A transaction-uncertain timeout enters `IO_UNCERTAIN`: quarantine that connection,
fence late replies, out-of-band terminate/dispose, reopen one owner and inspect
durable state. Do not report success/failure solely from Promise timeout or retry
an unknown commit blindly. Current worker deadlines/disposal are insufficient;
this is future persistence-owned work, not certification of current restore.

## Common security and failure rules

Authenticated input is explicit in the transition tables; unsigned delivery
headers/cursors/timestamps/HTTP auth never satisfy it. State changes use typed
and bounded local intents, not remote SQL, code or arbitrary UI callbacks.
Malformed/auth-invalid objects go to bounded diagnostics/rejection; retain
acknowledged local intent. Unknown mandatory format/profile goes to opaque
quarantine; never attempt plaintext fallback. Quota failure stops intake/sealing,
keeps last committed view and outbox, and reports recovery/export options.
Large hostile queues can deny availability; protection is bounded processing,
not a guarantee of eventual delivery or a license to delete unsent work.

## Vault, identity and control state machines

| Machine / durable transition | Preconditions and authenticated inputs | Failure / restart behavior |
|---|---|---|
| Vault `ABSENT → PREPARED` | Explicit local creation; chosen G1–G4 profile, CSPRNG IDs/keys, supported runtime; validated coherent source facts if adopting existing local data | Do not modify existing vault; preparation records reserved identity, detached source and recovery generation. Failure leaves no activated half-vault |
| `PREPARED → RECOVERY_REHEARSED → ACTIVE` | Offline kit actually exported/confirmed and round-trip material tested; self-authenticated genesis + initial owner/roster/epoch + coherent initial checkpoint verified against locally pinned public root | Activation pointer, root anchor and bootstrap facts commit coherently. Crash reopens PREPARED or ACTIVE by durable marker; never silently regenerate root of an existing namespace |
| Identity `NONE → KEY_PREPARED → ENROLLED → WRITER_READY` | Separate local signing/receiving key custody; proof of key possession; owner control names D/I, roles and key digests; trusted anchor and epoch coverage confirmed | Key persistence failure means not writer-ready. Non-exportability limits export API, not origin use or hardware protection. Reinstall/clone makes a new D/I before publishing new intent |
| Identity `WRITER_READY → LOCKED / IO_UNCERTAIN / REVOKED` | Local lock, unknown durable progression, or authenticated revocation | Locked cannot seal/apply secret data until authorized unlock; uncertain cannot create new sequence; revoked gets no new keys and cannot publish accepted new work |
| Enrollment `NONE → INVITED → PROOF_VERIFIED` | Owner-started one-use invitation tied to V/G, approved control anchor, purpose, candidate public keys, fresh challenge and bounded validity policy; independent comparison of authenticated transcript/QR on trusted devices, proof of possession | Relay alone provides no authority. Swapped public key/wrong vault/replayed challenge rejected. Wall-clock expiry is defense-in-depth; consumed challenge/control precondition is durable replay defense |
| `PROOF_VERIFIED → CONTROL_COMMITTED → KEYS_STAGED → READY` | Current uncontested owner signs add-device control; new device verifies pinned root/control extension and its key digest, receives purpose-bound authorized epoch wrappers and coherent Q/dependencies | Lost ACK retries same control/wrapper bytes. Crash before READY resumes stages; key release after accepted control only. Device activation waits for facts/frontier validation. Writer flag granted separately from read replica |
| Removal `REQUESTED → CONTROL_PREPARED → REVOKED_ANCHORED` | Current owner authority; explicit permitted old-device chain head(s) and successor epoch/roster commitments, old epoch policy | No backend ACL-only removal. Control+epoch transition intents durable; cutoff not a timestamp. Missing chain heads block rather than use server newest |
| Control `ANCHORED(C) → ANCHORED(Cnext)` | Signature by authority valid at parent C, exact parent/root/policy, supported generation and verified record closure | Older/non-extending chain is rollback/quarantine. Siblings enter `CONTROL_FORKED` even if same signer or action. Neither receive order nor greatest generation chooses winner |
| `CONTROL_FORKED → RECONCILED` | Dedicated merge control explicitly acknowledges all observed branch tips/roles/cutoffs and chooses a reconciled roster/authority/epoch; conservative candidate requires authority accepted by every branch, or an explicitly preauthorized recovery-fork policy | No common authorized signer/policy means blocked; recovery creates detached vault. Another unseen sibling reopens fork. Writers/apply touching disputed control branches stop; readable pre-fork state remains |
| Owner succession `REQUESTED → SUCCESSOR_PREPARED → COMMITTED → REHEARSED` | Current uncontested owner names successor verification key and revokes/retires old control authority, or pinned recovery policy authorizes exact succession transcript; new authority proves possession | Normal writer/session not owner. Kit generation and checkpoint/key coverage updated. Competing successors are a control fork. Losing old owner mid-preparation must resume from accepted parent and ceremony record |

Backend authentication can permit upload/download/delete in a namespace; clients
still require signed device/owner authority. A stolen session can cause storage
availability loss, not legitimate membership changes. A compromised enrolled
writer can author financial changes under writer authority, but cannot add devices,
rotate owner authority or resolve control forks unless explicitly designated.

### Control merge ancestry contract

Normal C has one parent and extends one uncontested branch. Merge C has
`kind=merge`, sorted unique `parentControlDigests` naming every observed branch tip,
`commonAncestorDigest`, complete resulting roster/authority/epoch/closing-head
policy, and signatures binding the entire canonical merge content. Its graph
generation is one plus max(parent generations), which denotes DAG depth only,
never chooses authority or financial truth. Controls have their own canonical
control digest (not a transport seal digest), separately domain-separated from O.

Verify each complete signed parent path from pinned genesis/common ancestor;
verify authority proofs under **each parent's** current authority policy and
compatibility. Candidate permits a common signer authorized by every branch;
if no common signer exists, signatures/policy satisfying all branches must be
explicitly approved and reviewed, otherwise original membership remains blocked.
A pinned recovery policy cannot be invented by the backend or at merge time.
Conflicting permitted-head commitments for an equivocating D/I cannot be unioned
into eligibility: writer remains frozen until explicit reviewed adjudication.

A replica on either parent accepts the same valid merge as extending its retained
anchor through DAG ancestry, retaining the other parent proof too. Every retained
known control anchor must be an ancestor of a named parent or the merge is
incomplete and stays forked. Never erase a disagreeing anchor to make it pass.
A newly discovered sibling not covered by the merge reopens the fork. Merge is
atomic with resulting key/roster activation and requires fresh independent epoch
material for the reconciled authorized readers. If authority cannot be reconciled,
only detached recovery is available under the candidate policy. Test two replicas
anchored at opposite siblings: both verify identical merge digest, retain both
histories, and reject an incomplete or single-parent “merge”. G5/G4 review remains.

## Key epochs and revocation eligibility

Candidate epoch lifecycle:
`CURRENT(e,C) → ROTATION_PREPARED(e+1,Cparent) → CONTROL_ANCHORED →
WRAPPERS_READY → CURRENT(e+1,Cnext)`, with old epoch `RETAINED_FOR_HISTORY`.
Generate independent future key material and roster-specific wrappers; never
publish raw epoch keys. Prepare durable wrappers/recovery coverage before
activation; do not use next epoch for operations before the authorizing control
is anchored. Signature/control/key commitments are checked on receive. Restart
resumes exact preparation; a second valid child control is a fork, not a newer
rotation. Unsupported/missing keys wait; wrong keys reject, not fallback.

**Proposed cutoff**: revocation lists exact `(D,I,sequence,digest)` permitted heads.
An old-device operation is eligible only if it is on an authenticated predecessor
chain at or before one of those heads and otherwise satisfies the controls valid
for its authoring context. A bare smaller sequence is insufficient (equivocation).
Old-key signatures/backdated timestamps cannot extend the head. A currently
anchored receiver rejects/quarantines later old-device operations; a receiver
that has not learned revocation cannot be guaranteed to reject them yet. On
learning revocation it recomputes eligibility and quarantines affected branches
and dependent descendants coherently, retaining previously visible intent/audit.

Late offline work excluded by cutoff is preserved in a rejected-intent branch.
Owner can preview and author **new** operations under current identity after
checking domain/read-set constraints; cannot grandfather it by server receipt
time. This restrictive cutoff needs G5 owner acceptance. Exact heads may reject
legitimate previously unknown offline work, which is the stated tradeoff.
**Surviving offline writers at epoch transition:** conservative candidate
closes the old writing epoch for every incarnation, including survivors, using
a signed permitted-head list for all old-epoch writers. Known old-epoch prefix
remains admissible; work beyond a permitted head is quarantined even if the
device itself is not revoked. Survivors resume under the new epoch after key/
control verification and may explicitly rebase quarantined intent. A missing
head policy must be explicit (candidate: no additional old-epoch work admitted),
never server receipt time. This sacrifices some late offline convenience and
requires owner G5 acceptance; the alternative of continued authorized survivor
old-epoch writes is **not selected** and needs a separate reviewed policy.
Each transition signs the complete closing-head policy and roster, including
which absent writers have no permitted head. Historical admission uses the first
authenticated closing policy for that epoch on the verified control branch; pin
its control digest and complete permitted heads. A later ordinary control cannot
widen, replace or erase that closed policy, including for surviving writers.
Before learning the closing control a replica can show a provisional view; after
learning it recomputes cutoff eligibility. No new operation is authored to a
closed epoch. For example, C2 closes epoch e at writer B5; C3 attempting B8 is
invalid even if correctly signed. B6-B8 remain quarantined and require new
current-epoch intent after explicit review. Retain C2 and the rejected C3 evidence.

A control fork may contain different first closing policies. Do not silently pick
one or use a larger head. A merge must retain both policy commitments and their
branch evidence; differing closing policies leave historical admission and
affected descendants blocked until an explicitly specified, specialist-reviewed
reconciliation rule is approved. This candidate supplies no widening exception.
Replay of an incomplete control prefix cannot replace a retained closing anchor.

Delayed old-epoch ciphertext, including an admitted prefix or rejected offline
work already sealed under that epoch, remains decryptable to anyone retaining
that epoch key, including a removed device. Rotation protects newly sealed
new-epoch content, not that delayed upload. Candidate does not upload beyond-cutoff
sealed work automatically; authorized forward rebase is a **new intent** sealed
under the new epoch with fresh object key/nonce reservations and links to the
quarantined original. Rewrapping an old ciphertext does not revoke its old-key
copy, and cannot turn the old intent into a permitted predecessor retroactively.

History-key retention allows reading old ciphertext and the explicitly allowed
old prefix, not arbitrary writing in a closed epoch. Revocation cannot erase
already-copied plaintext or old epoch keys.

## Local creation, sealing and outbound states

| Transition | Preconditions / input / atomic effects | Failure and idempotence |
|---|---|---|
| `DRAFT → INTENT_COMMITTED` | Active authorized D/I, supported profile, uncontested C, typed validated command and expected local revisions; re-read all dependencies/claims under owned transaction. Atomically save immutable O intent, sequence+predecessor, fact/view effects, revisions and pending state | Nothing committed on known rollback. No UI acknowledgement before durable boundary. Gaps after intent persistence are durable operations, not numbers reused. Unsynchronized local operations also participate in reducer |
| `INTENT_COMMITTED → SEAL_RESERVED` | Immutable bytes/version, current allowed crypto context, one-time sealing job; durable nonce/key usage reservation for **each** payload/wrapper/chunk layer | Reservation burns on uncertainty; restore/clone cannot reuse progress to encrypt different content |
| `SEAL_RESERVED → SEALED_PENDING` | G4 reviewed sealing/signing, verify output against fixed intent, durably store exact sealed bytes and digest | Crash after invocation but before durable output uses fresh key/context on new attempt; same O intent cannot change. No speculative bytes uploaded before persisted |
| `SEALED_PENDING → SEND_ATTEMPT → STORED_RECEIPT` | Same ciphertext bytes, bounded transport request; server ACK can only be a storage receipt | Timeout/lost ACK resends same bytes. Auth expiration queues foreground retry; no intent deletion. A receipt is not peer verification or financial finality |
| `STORED_RECEIPT → PEER_VERIFIED / CHECKPOINT_COVERED` | Authenticated peer/checkpoint acknowledgement names exact digest and frontier, valid membership and retention policy | Hidden peers/tail cannot be inferred complete. Do not garbage collect ciphertext/tombstones/outbox simply on HTTP success; G8 retention decision later |
| Any outbound state → `CONFLICTED / INELIGIBLE / OPAQUE` | Reducer outcome, anchored cutoff or compatibility gate | Preserve immutable intent/sealed bytes and causal graph; may require explicit new resolution/recovery command, never rewrite original O |

A local accepted projection is **provisional with respect to unseen concurrency**.
It is not legal or globally final truth. Late conflicts can restore a common base
view while keeping every acknowledged operation in the journal/conflict UI. G6
owner approval is needed for this visible behavior; no silent rollback of intent.

## Receive/verify/stage/apply and interruptions

| Durable transition | Authenticated inputs / preconditions | Failure and restart |
|---|---|---|
| `UNKNOWN → STAGED_BOUNDED` | Untrusted framing passes strict size/count/version resource checks; immutable blob stored separately | No financial writes or claimed trusted cursor. Quota/resource refusal stops download; already acknowledged outbox preserved |
| `STAGED → AUTH_VERIFIED` | Exact vault/genesis, suite/profile, author signature, ciphertext commitment, epoch/control ancestry/role; decrypt/authenticate full bounded object | Bad tag/signature/context goes `REJECTED_AUTH`; unsupported mandatory profile goes `OPAQUE`; missing C/key goes `WAIT_CONTROL_OR_KEY`. Expensive checks outside financial transaction |
| `AUTH_VERIFIED → WAIT_DEPENDENCIES / CAUSALLY_READY` | Every named predecessor/base/claim dependency loaded and verified; per-writer chain contiguous by intentDigest and acyclic; bounded typed-edge DAG | Missing predecessor is stalled, not implicitly deleted. Request by authenticated digest through any transport; no server ordering assumed. Wrong same-ID digest gives equivocation |
| `CAUSALLY_READY → CANDIDATE_READY / CONFLICTED / REJECTED_DOMAIN` | Deterministic reducer computes exact outcome; recompute scopes rather than trust manifest; validate authorized command at its causal base, then joined state | Invalid authored operation quarantined with reason. Individually valid incompatible concurrent operations form conflicts, not first-arrival rejection. Unknown semantic object quarantines dependent closure |
| `CANDIDATE_READY → VIEW_COMMITTED` | Under owned transaction recheck accepted C, key/profile eligibility, all input revisions and full reducer generation; atomic view facts + revisions + applied IDs/outcomes + conflict graph + applied frontier | Raced local write/control change restages/recomputes. Crash before commit retains prior view; after commit reopened durable marker proves applied. IO_UNCERTAIN stops writers until inspection; UI invalidation once per committed generation |
| `VIEW_COMMITTED → ACK_READY` | Exact committed digest/frontier/outcomes, local signing authority | Authenticated ACK follows durability; lost ACK causes idempotent resend, not a second fold |

Duplicate `(V,O.id)` with same canonical intent commitment: idempotent no extra
money effect. A different sealing attempt for the same immutable intent is only
allowed if the reviewed format exposes/verifies the same signed intent commitment;
reducer deduplicates by intent, transport deduplicates by sealed-object digest.
Same operation ID or `(D,I,sequence)` with **different intent** is equivocation:
freeze that writer branch and descendant closure; no overwrite. Preserve both
proofs. Numeric sequence alone is never a checkpoint.

Transport pagination cursor may advance only when its retrieved bytes are
durably staged or a durable explicit rejection is recorded under limits. Verified
frontier never skips missing causal/control objects; applied frontier separately
excludes unresolved/ineligible/opaque branches. Server hiding a tail cannot be
proven by a completed page or empty poll. Peer comparison can reveal divergence,
not prove no unseen operation exists.

## G6 deterministic reducer candidate

This is a precise **conservative model to prove**, not a production algorithm or
claim of completed convergence. Domain/state compatibility gates in the inventory
must close first. Scope sizing/performance and property tests are external domain/
distributed review requirements.

### Typed edges: verification is not financial dependency

`authorPrev` links per-writer sequence/intentDigest for signature, continuity and
equivocation verification; it establishes author order but **does not require
the predecessor financial effect to apply**. `observed` frontier links establish
happened-before for concurrency, without claiming every observed fact was read.
`semanticDepends` links exact accepted revisions/read predicates consumed by the
command; only these edges propagate financial blocking. `resolutionEvidence`
links disputed/blocked operations acknowledged by an authorized R without
consuming their financial effects. All edge classes are authenticated, bounded
and verified before apply, including missing authorPrev records. Recompute
semanticDepends from the typed command; an author cannot omit a read to escape
blocking. Unsupported predecessor semantics stop classification until upgrade;
this exception is not a way to route around opaque mandatory data.

An authenticated authorPrev record may be known valid as a signed immutable
intent but have a conflicted/ineligible financial outcome. A current eligible
operation can continue verification past that record without reviving its effect;
current role/control/epoch checks still apply. Revoked authors cannot use this
distinction to regain authority. A rejected signature/equivocating predecessor
is an authenticity failure, not a traversable financial conflict.

Counterexample/oracle: A1/B1 conflict, A2/B2 consume those facts and are blocked,
then an authorized A3 resolution has authorPrev=A2 and resolutionEvidence={A1,
B1,A2,B2}. Verify the intact signed chain, apply R replacement only, keep A2/B2
blocked until explicit rebase. Unrelated A2 that merely follows A1 and has no
semantic read of it may remain accepted; temporal succession is not consumption.
Two A3/B3 resolutions remain a conflict; the exception never gives arrival priority.

### Identity, aggregates, causality and claims

Operation identity is V+random O.id with authenticated D/I/sequence/predecessor.
Entity identity is typed existing domain ID; revisions are commitments to base
fact versions. No amount is an increment replayed twice; O carries intended exact
facts or tombstones. A compound command cannot be split across independent O IDs.

Aggregates: transfer pair; ordinary transaction+ordered split vector+provenance;
import batch+row ownership+all accepted rows; scenario+complete events; holding
record and price natural keys with cross-record valuation constraints; goal plus
contribution dependency semantics; assignment amount+policy. Account/category
lifecycle and cascades explicitly enumerate affected aggregates. Multi-row rule
reorder/apply is one reviewed change group or fails entirely.

Two operations are concurrent if neither is in the other's authenticated causal
closure. Scope derivation includes: exact aggregate base; account existence,
archive/type/currency predicates; global single-ledger currency plus goal-availability/plan-reader currency compatibility; exact category
name claims; goal contribution membership/currency; holding quantity/all-price
valuation predicates; scenario-global event-ID claims; import account+dedupe+
ownership/possible-match predicates; rule roster/order decisions. Query-only
financial sums do not unnecessarily serialize independent expense/contribution
appends. Predicate scopes include concurrent creates (phantoms), not only IDs
already visible to the author.

### Conflict graph and deterministic accepted projection

Given **the same trusted genesis/control closure, compatibility profile, checkpoint
base and eligible immutable operation set**, reduce as follows:

1. Classify authenticated authored operations against their **causal base**.
   Invalid commands are rejected; commands depending on absent/opaque/ineligible
   bases are blocked. Check declared scope equality to recomputed typed scopes.
   Do not let a replica's current arrival-dependent view decide authored validity.
2. Build an undirected conflict graph over concurrent valid groups. Add an edge
   for competing writes to same aggregate/base, read/write predicate interference,
   overlapping exact uniqueness claims with distinct IDs, cascade/edit overlap,
   or simultaneous resolution choices. An identical intended value with distinct
   IDs is still a competing group unless an explicit domain rule permits coalescing.
   Shared reads alone are not a conflict.
3. Each connected component with an incompatibility seed is unresolved as a whole.
   Component identity is a commitment to the **sorted set of operation IDs/intentDigests**
   and semantic profile/base; a later bridge expands component identity. Keep all
   alternatives, do not pick a lowest ID, timestamp or arrival winner.
4. Block the transitive **semanticDepends** descendants of unresolved/rejected/opaque/ineligible
   facts. A descendant cannot sneak in simply by producing a valid standalone row.
   Do not broaden to unrelated expense appends merely because a chart recomputes.
5. Reconstruct unaffected causal chains from checkpoint base. For unresolved edits,
   retain last uncontested ancestor/base; for unresolved creates include neither
   competing create. Concurrent delete/edit retains pre-conflict base. If retained
   base has dependent metadata, preserve it as the same validated base generation.
   No field-wise merge of alternatives and no unverified partial transfer/split.
6. Validate joined candidate against all inventory authorities. If individually
   valid concurrent groups violate a joined invariant (e.g. quantity+price exceeds
   range or global event-ID collision), seed a conflict spanning **all concurrent
   contributors in that invariant's defined scope**, then repeat descendant closure
   and reconstruction to a fixed point. Conservative escalation may quarantine
   extra intent; it may never choose a subset by arrival to make SQL pass.
   Escalation adds unresolved groups monotonically during one reduction; finite
   bounded operation set terminates. An invalid causal chain cannot be repaired
   by arbitrarily treating a later writer as a winner.
7. Topological traversal among remaining compatible concurrent groups uses a
   pinned ordinal operation-ID order for reproducibility only; all such groups
   must commute under the validation model. If traversal order changes validity
   or outputs, it demonstrates missing scope/conflict detection: G6 fails, do not
   resolve it by letting ordinal order determine money.
8. Publish exact accepted facts/revisions, unresolved component alternatives,
   blocked descendants and rejection reasons atomically. Convergence oracle
   includes all of these and complete derived output for the same query context,
   not just totals. Adding previously hidden valid concurrency may reopen a
   component and change the provisional view; intent remains durable/auditable.

Defining every invariant's contributor scope and proving this fixed-point model
against causal resolutions are outstanding G6 work. A resource limit reached
cannot fall back to partial apply; retain current complete generation and report
stalled state. Global account-currency change conservatively conflicts with all
concurrent currency-dependent facts; it is not an FX migration.

### Resolution, descendants and tombstones

Candidate financial resolution authority: enrolled writer explicitly authorized
by the owner policy (owner-only is an alternative product choice); membership
fork resolution remains owner/recovery-only. R names component basis, all known
competing tips, expected base, rejected/retained alternatives and complete valid
replacement effects. It depends on the conflicting groups as **evidence**, rather
than requiring them to have been applied. This is the sole deliberate exception
to semantic blocked-descendant rules; ordinary operations cannot consume unresolved facts.
R may have a verified authorPrev chain through financially blocked operations,
but must not consume their unaccepted effects outside its explicit evidence/replacement.

`UNRESOLVED → RESOLUTION_PROPOSED → RESOLVED` only after basis verified and
replacement passes full validation. Two concurrent differing resolutions form a
new unresolved component; neither timestamp nor greater sequence chooses winner.
A new overlapping operation outside R's causal basis reopens conflict. Even if a
previously blocked descendant's desired values happen to match replacement,
it remains blocked: require an explicit new rebase operation against resolved
revisions (retaining link to original intent). Discard is an explicit resolution,
not garbage collection. The model must prove resolution-chain closure/fixed-point
behavior before implementation; unknown cases stay blocked.

Tombstones bind typed identity, prior revision, delete O and causal closure. No
implicit SQL cascade is a distributed tombstone. Child scope is enumerated or an
authenticated range predicate captures unseen concurrent children. Categories
and rules preserve current archive/disable-only policy. Resurrection needs
explicit owner-approved new identity/recreate policy, never forgotten delete
metadata. No tombstone GC in this design until G8 names coverage/expired-device
rules; a stale replica beyond retained history must reenroll, not merge blindly.

### Domain-specific conflict obligations

| Domain | Candidate joined-state behavior |
|---|---|
| Transfer | Both legs/IDs/accounts/base required; full pair edit or delete. Account delete/archival/currency change interferes through scopes. Net-zero and explicit status/kind semantics retained; do not add equality-of-dates/status invariant not present in current Ledger |
| Split/provenance | Whole parent/vector and category provenance decision; exact signed sum. Manual/rule competing changes unresolved. Generic editor currently can leave stale provenance; decide admissibility/repair policy before claiming universal provenance consistency |
| Imports | Different batch/transaction IDs sharing dedupe key conflict. Cross-adapter equal-value match remains a possible duplicate requiring reviewed decision; record reviewed candidate frontier/override. Immutable receipt versus edited current row is unresolved G6 compatibility gate. Undo must recheck exact owned versions and require review/rebase after remote edits; no delete of remote recategorization by unnoticed replay |
| Goals | Independent signed contributions can commute under unchanged goal currency/existence; currency/delete versus contributions conflict. Preserve explicit reservations, not goal→account or transfer→goal inference. Goal tie order is owner gate; projections never write a contribution |
| Budgets | Natural-key amount+policy revision, full historical carry recompute. Concurrent expense append changes derived spend, not stored assignment conflict by itself. Competing reset/edit or same-row policies unresolved |
| Holdings/prices | Quantity, every price and account metadata validated together; same-date values conflict, quantity+price product/archival predicate conflicts detected. Symbol not unique; exact current selection and rounding remain |
| Plans/scenarios/events | Scenario/events replaced atomically; global event ID claim checked. Order/default selection represented as authenticated explicit semantic facts after approval. No local max+1 on replay. Unknown profile blocks calculation, not reinterpretation as defaults |
| Account/category metadata | Names/archival/type/currency affect labels, eligibility/classification. Account names remain nonunique; category exact-name collision conflicts. Historical archival state admissible; no automatic deletion or category remap. Global Ledger currency checks required |

## Checkpoints, rollback, unsupported clients and restore

Checkpoint machine:
`CAPTURE_REQUESTED → OWNED_CAPTURE → SEALED_STAGED → VERIFIED_LOCAL → PUBLISHED`.
Hold coherent fact+journal/control read boundary; freeze exact causal closure,
view generation, claims/conflicts/tombstones and declared pending/recovery scope.
A checkpoint is not latest merely because owner signed it; verify ancestry and
compare retained anchors. A checkpoint omitting required conflict/outbox data is
not a recovery backup. Pending local secrets/state may be device-specific and
must be included in a protected local recovery capsule, not blindly shared with
all peers. Do not reuse current `backup.export()` as coherent capture.

Rollback machine `TRUSTED_ANCHOR → EXTENSION_VERIFIED` or `ROLLBACK_SUSPECTED /
FORKED / WAIT_HISTORY`. A known newer control/chain/checkpoint anchor cannot be
replaced by an older valid signature. Store anchors outside replaceable received
snapshot state; preserve them through restart and normal restore flow. A copied
or fully rolled-back local profile may lose all anchors: require fresh identity
and witness/recovery caution, not an unsupported hardware monotonic guarantee.

Peer witnesses/checkpoints: compare authenticated hashes of control and per-writer
heads over independently authenticated peer channels/copies; sign observations
with domain-separated witness purpose. Intersection agrees only on observed
history. Witness quorum/availability/recovery trust policy is not selected.
Without a trustworthy external/newer anchor a new client cannot distinguish a
valid old prefix from current state. `FRESHNESS_UNPROVEN` permits detached/read-only
recovery at named checkpoint; original-vault writer activation is blocked pending
approved freshness/reconciliation policy. Backend claims “latest” do not lift it.

Unsupported machine `STAGED → OPAQUE_WAIT_UPGRADE`: preserve bytes and pending
local intents, block dependent application, refuse newer semantic writes and
lossy re-export/checkpoint. SQL schema 8, logical backup 4, envelope version,
protocol profile and minimum semantic client are distinct. Unknown optional
extensions may be ignored only under an explicitly authenticated optionality rule;
unknown mandatory fields stop. No automatic downgrade/migration; approved future
migration must have a protected before-image and profile transition controls.

Detached restore machine:
`REQUESTED → INPUT_VERIFIED → CURRENT_VAULT_PRESERVED → DETACHED_STAGED →
DETACHED_VERIFIED → SWITCH_PREPARED → DETACHED_ACTIVE`.
Full envelope/logical/domain validation precedes writes. Preserve current facts,
unsent intent, conflicts, key coverage and anchors in a durable validated
independent export, OR retain original vault in a separate recoverable store;
quota/export failure stops. Current fixed `/meridian.db` and REPLACE cannot offer
coexisting vaults; implementing safe staging/switch is future gated work.
Validate detached facts and assign new V/G/D/I; strip original membership/write
identity from activation, retain source provenance as provenance only. Switching
requires explicit user confirmation and recoverable pointer before/after markers.
Crash before switch leaves original active; after switch retains original capsule
or store and keys for recovery. Deleting original is a separate action, not cleanup.
Never emit old snapshot as new operations/tombstones in original vault.

Selective forward recovery into original vault is a **new reviewed command**:
preview current peer/base revisions versus restored intent, receive latest verified
control/witness evidence, enforce cutoff/profile/dependencies and explicit
conflicts, write with current identity. Restoring encrypted standalone backups
never automatically reenrolls or rewinds another device.

Recovery/succession machine:
`KIT_VERIFIED → COVERAGE_VERIFIED → DATA_RECOVERED_DETACHED →
AUTHORITY_SUCCESSION_PROPOSED → CONTROL_RECONCILED → ORIGINAL_WRITER_READY`.
Kit must match genesis/recovery generation and actually unwrap required keys;
valid kit does not supply missing ciphertext or unseen epoch keys. Authority
successor must be valid under pinned recovery policy and uncontested known
controls. New-device freshness limitation applies after all-device loss. Interrupted
recovery persists ceremony marker and generated successor identity; no automatic
second successor on every retry. Competing recovery/owner controls freeze original
writing. Honest detached recovery remains possible for covered data without
pretending original latest authority is known.
