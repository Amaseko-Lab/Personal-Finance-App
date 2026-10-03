# Phase 0 adversarial mapping and independent review

Date: 2026-10-03. [Design](SECURE_SYNC_PHASE0_DESIGN.md),
[protocol](SECURE_SYNC_PROTOCOL.md), [inventory](SECURE_SYNC_STATE_INVENTORY.md).
The [original matrix](../roadmap/SECURE_SYNC_PLAN.md) supplies the test families.
**These are future fixtures/oracles, not tests reported passing.** Only isolated
browser capability probes have run; no production code/schema/dependency change.

## Test-layer contract

P = pure/property model later; B = actual browser/OPFS required later;
C = external cryptographic review; S = protocol/distributed/domain specialist.
“P yes” means amenable to modeling, not proved. Browser tests exercise durable
storage, lifecycle, quotas and integration; they cannot prove cryptographic
composition. Internal reviewer is not any of C/S external release review.

Each fixture uses exact integer strings/scaled BigInts, synthetic immutable
operations, named trusted control/frontiers and snapshots with all 15 table
families. Compare complete accepted facts, immutable intent retention, unresolved
components/blocked descendants, chain anchors and derived output under identical
asOfMonth/scenario/profile. Generate message permutations, causal gaps, duplicate
encodings and restart schedules at every durable transition. No server clocks in
oracle. Invalid fixtures must assert **zero unauthorized financial writes**.

| Original family | Layer / proposed fixture | Exact oracle | P / B / specialist |
|---|---|---|---|
| Wrong password/key | Envelope/key manager; kit/wrapper for wrong V, purpose, epoch, passphrase | Controlled authentication failure before any switch/apply; old facts/outbox/keys unchanged | P yes / B unlock integration / C |
| Corruption/truncation | Envelope; flip framing/cipher/tag, remove/repeat final chunk, wrong length | No plaintext facts applied; full object completeness authenticated | P yes / B bounded staging / C |
| Crypto context | Canonical parser/signatures/AAD; duplicate keys, unknown mandatory fields, cross-vault/device/purpose/epoch swap | Single canonical meaning or reject; no downgrade/trial fallback | P yes / B runtime vectors / C |
| Nonce/clone | Sealing state; kill before reservation/after invocation/before sealed-byte persistence, restore old profile/counter, change plaintext on retry, crash→reseal same intent→successor chain | All AEAD layers' usage budgets respected; unknown reservation burned, persisted retransmits byte-identical, new writer identity for divergent clone | P yes / B mandatory crash schedules / C+S |
| KDF/guessing | Parser/KDF worker; absurd memory/work profile, weak wrapping passphrase | Reject before allocation, resource/deadline bounds; offline guessing remains admitted risk | P yes / B target Android memory/latency / C |
| Replay/rollback | Anchor/control/chain; old valid prefix, hidden tail, split valid histories, opposite anchored siblings receiving the same complete/incomplete merge-control DAG, restored local profile | Known-anchor rollback rejected; fork freeze; new client labels freshness unproven and cannot auto-write original vault | P yes / B anchor restart / C+S |
| Duplicates/order | Journal/apply; identical intent under duplicate blob, different intent same ID or writer sequence, reversed pagination/dependency delivery | One money effect; equivocation freezes branch; no verified/applied frontier crosses gaps | P yes / B facts+frontier durability / S |
| Concurrent writes | Reducer; same-base edits and different-ID uniqueness claims, later bridge linking components, all resolver chains behind blocked semantic operations | Same accepted common base and whole conflict components on every complete replica, no lost branch; resolution verifies blocked author predecessor without applying it | P yes / B atomic persistence / S |
| Delete/edit | Tombstone reducer; concurrent edit, unseen child create, compacted stale writer | Base retained as unresolved, explicit cascades, no resurrection; expired history forces reenrollment | P yes / B retention metadata / S |
| Transfer atomicity | Aggregate/apply; drop leg, same account, wrong currency, net +1 cent, account cascade/archive race | Both legs or neither; exact net zero; domain predicate conflicts explicit; no UI half-balance | P yes / B SQL/OPFS crash / S |
| Split integrity | Factory/apply; partial vectors, repeated/ambiguous idx, child mismatch ±1 cent, parent change | Parent once, signed categories exactly reconcile, vector indivisible | P yes / B atomic group / S |
| Financial extremes | Fact parser/domain/i64; i64 endpoints/outside, huge aggregate sum, invalid date/month/currency, largest scaled quantity×price | Scalar persistence rejects overflow; aggregate BigInt exact; no float coercion; join conflict if individually valid price/quantity incompatible | P yes / B driver exactness / S |
| Budget/goals | Domain/reducer; expense+policy, nearest-prior policy reset, pending refund, currency/delete+contribution, goal and budget explicit overlapping reservations, individually factory-valid foreign-currency goals/scenarios | Current carry/spending/contribution semantics; no inferred funding link or new global cap; availability/buildBaseline/project reader currency contracts enforced or explicit legacy quarantine | P yes / B commit/query integration / S |
| Holdings/plans | Domain/claims; same-date prices, account type/quantity race, two scenarios reuse event ID, simultaneous scenario replacement | All-price product and global event-ID claims; atomic scenario/events; no historical ledger mutation | P yes / B constraints / S |
| Ordering/selection | Pure readers + legacy transition; equal-name/deadline goals 100-cent surplus, opposite scenario creates, tied rule order, Unicode/locale labels, residual-cent recipient permutation | Same **per-goal milestones**, selected default plan, priority and complete chart/report rows for approved profile; authored vectors retain positional meaning | P yes / B transition capture / S + owner G6 |
| Import provenance | Import/undo reducer; duplicate bank external ID with different local IDs, same-value cross-adapter candidates, remote recategorization/amount edit before undo | Exact dedupe distinct from possible-match review; no double count; original receipt/current edit contract explicit; stale undo blocked/reviewed | P yes / B provenance FKs/snapshot / S + owner compatibility gate |
| Stale clients/migrations | Compatibility state; supported envelope but unknown mandatory financial profile, schema >8, lossy re-export attempt | Opaque state and outbox retained, dependent apply stops, no replace/downgrade/default interpretation | P yes / B old PWA/update / C+S |
| Revoked device | Controls/cutoff; backdated signed O after permitted head, survivor late old-epoch work, C2 closes at B5 then C3 attempts B8, conflicting branch closing policies, same sequence different branch, unenrolled writer signs roster | Only committed allowed chain prefix eligible; no future keys, late intent quarantined/reviewed; closed policy pinned and retroactive widening rejected; incompatible merge admission blocked; ordinary writer cannot enroll | P yes / B cutoff recomputation / C+S + owner G5 |
| Authority succession | Kit/controls; owner lost with normal writer, stolen kit, interrupted successor, concurrent successor controls | Data access ≠ membership authority; chosen kit coverage works; control fork has no timestamp winner | P yes / B restart/key custody / C+S |
| Auth-only theft | Transport/control boundary; valid upload/delete/ACL session, no device signing keys | Availability abuse possible, no accepted financial or roster change, independent backup remains usable | P yes malicious mailbox / B future transport integration / C+S |
| Datastore compromise | Envelope/metadata; all blobs/indexes/wrappers/logs copied | No raw financial facts/decryption/authority secrets; list exact exposed routing/length/epoch/timing fields | P parser model / B logging integration / C |
| Deletion/loss | Recovery; server wipe, home loss, site clear, lost kit/all keys | Covered ciphertext+keys restore exact named checkpoint; all key loss explicitly irrecoverable | P coverage graph / B real site-data/platform loss / C+S |
| Interrupted sync | Durable coordinator; upload ACK lost, apply commit uncertain, epoch activation/checkpoint/restore interruption | Same durable intent, no duplicated effects, facts/frontier/control activation agree; uncertain connection fenced | P yes / B mandatory OPFS/reopen / C+S |
| Offline edits | Reducer/outbox; desktop/Android author offline, auth expires, suspended app resumes in either order | Local intent stays pending, foreground retry, deterministic complete-set conflict outcome | P yes / B actual Android lifecycle mandatory / S |
| Restore versus newer peer | Restore/apply; old Q on A, newer accepted/pending work B, cloned profile identity | Detached V/G/D/I, B untouched, no old snapshot written into original journal | P yes / B identity/restore integration / C+S |
| Restore on nonempty device | Preservation/switch; original keys+unsent/conflicts, export failure/quota, kill before/after pointer switch | Original entire recovery scope retained and verifiably reopenable; no switch until preservation succeeded | P state model / B mandatory dual-store/capsule test / C+S |
| Malformed input/resource | Framing/DAG/staging; oversize/deep/unknown fields, cycle/huge deps, disk full | Bounded parse/decrypt/work, no partial generation, no acknowledged intent discard | P yes / B quota/deadline / C+S |
| Backup round trip/capture | Snapshot/restore; mutations between old export list calls, conflicts/outbox/rotating epoch, timestamps/order metadata, legacy 1–4 | Future coherent Q binds exact closure/control/view/coverage; backup-only compatibility separate; edited import/provenance ambiguity is gate, not asserted pass | P yes / B snapshot ownership / C+S |
| Publisher/PWA | Delivery/key capability; own-origin hostile JS, privileged extension, stale SW | State threat boundary truthfully: origin can use key, plaintext OPFS exposed; stale semantic client stops | P boundary model / B CSP/update/oracle use / C+S + owner G1 |
| Home/cloud combination | Untrusted mirror; stale mirror after rotation, valid control siblings, deleted copies | Same authenticated root/anchors, no server-time newest, fork stop; independent retained ciphertext/key coverage | P yes / B future adapters only / C+S |

## Independent review and explicit adjudication

Fresh reviewer: separate read-only agent, supplied the completed initial package,
current source and challenge scope, with no authorship, edits or tests. It challenged
server trust, key reachability, nonce/restart safety, recovery, authority/cutoffs,
freshness, convergence/ordering, restore, compatibility and browser assumptions.
This is internal design review, **not an external cryptographic audit**.

| Finding | Severity / adjudication | Candidate documentation repair |
|---|---|---|
| Stable writer commitment ambiguous across resealing | P1, accepted | Immutable canonical intentDigest distinct from sealedObjectDigest; predecessors, revisions and cutoffs use intent identity |
| Resolution behind blocked writer predecessors unspecified | P1, accepted | Separate authorPrev/observed verification, semanticDepends consumption and resolutionEvidence; A1/B1 → A2/B2 → A3 fixture; blocked effects never silently applied |
| Surviving writers' old-epoch work eligibility unclear | P2, accepted | Signed closing heads for all writers, missing-head policy, no automatic beyond-cutoff upload, current-epoch new-intent forward rebase; explicit owner G5 gate |
| Control merge parent/anchor ancestry incomplete | P2, accepted | Distinct merge control, sorted parentControlDigests, common ancestor and each-branch authority proof; both retained anchors covered; unseen fork reopens stop |
| Data and authority key reachability unspecified | P2, accepted | Holder/wrapper matrix separates epoch archive, device keys, owner/recovery authority and kit generations; no automatic future-epoch coverage |
| Cross-domain reader currency requirements missing | P2, accepted | availabilityPulse/buildBaseline/project currency contracts and predicate read sets; legacy failure quarantine/correction requires owner decision |
| Recheck: later control could widen closed epoch heads | P2, accepted | Pin first authenticated closing policy per verified branch; C2 B5 → C3 B8 rejected, B6–B8 quarantined; differing fork policies blocked pending reviewed reconciliation |
| Recheck: merge parents called intent commitments | P3, accepted | Consistent domain-separated control digest terminology |

First focused recheck accepted five original repairs and requested the last two
clarifications above. Final focused recheck accepted both: **all six original
findings and both recheck issues adequately addressed at candidate-design level;
no further material contradiction identified**. Reviewer performed no tests and
did not close G1/G2/G6 or specialist gates. No finding was dismissed or deferred
as though already solved in production. Model properties, crypto composition,
platform durability and owner policy remain unproven/blocked as registered.

## Verification scope

Required: local links and symbol evidence, documentation whitespace, unchanged
production tracked/untracked paths, baseline versions, preserved starting edits,
isolated experiment status and independent challenge. Do not rerun the historical
1,068-unit/82-E2E suite just to suggest a design is certified. No new financial
regression/property tests implemented; matrix prescribes future implementation
oracles. G2 is still blocked because target installed Chrome/Android matrix is
not measured. Other explicit gates remain in the design register.


## Final verification record (2026-10-03)

| Check | Actual result / boundary |
|---|---|
| Local documentation links | 50 local Markdown targets across the five new documents, CURRENT_STATE and roadmap exist; 11 inline source/document evidence paths exist. Path existence checked; section anchors not automatically validated. Financial claims were traced against source during investigation |
| Tracked whitespace | git diff --check passed; only expected LF/CRLF conversion warnings |
| New untracked whitespace | git diff --no-index --check against a generated empty temporary file: all seven new Phase 0 files have no whitespace diagnostics; status 1 means content differs, not a whitespace failure |
| Scoped changes | All tracked/untracked changes are CURRENT_STATE.md or docs/. No production src, tests, schema, dependencies, configuration or deployment edits; explicit tracked production/config diff empty |
| Starting work preservation | Four other pre-existing planning documents match their recorded starting SHA-256; the entire original CURRENT_STATE byte suffix matches its recorded SHA-256. Only a new notice precedes it |
| Baseline unchanged | main and HEAD still e620b09e43a6c7e71e8196239bf1573cbb177f11; app 1.0.0, src/persistence/migrations.ts schema 8, src/store/backup.ts logical format 4, supported 1–4. Prior commit still seven Markdown files, +1,230 lines |
| Isolated probe | Existing Playwright/Chromium run recorded 2026-10-03T12:48:18.454Z; subsequent node --check passed, results JSON parsed. No second browser run claimed; no code changes to the probe after its recorded run |
| Independent review | All six original findings and two focused-recheck issues accepted and repaired; final read-only recheck adequate for candidate design. No external specialist audit or test proof |
| Application checks | Historical unit/build/E2E results not rerun or represented as current certification. No new production model/financial regression tests implemented |
| Git and release | Starting tree was already dirty and remains deliberately scoped dirty/uncommitted; no staging, commit, fetch, push, provisioning or deployment |

**Exit verdict: Phase 0 exit NOT satisfied.** Installed Chrome desktop/Android
PWA matrix is not measured; G1 and G6 owner decisions, G3 custody/construction,
G4 crypto composition and G5 cutoff/freshness/reconciliation review remain open.
Candidate state machines and future fixtures are documentation, not proofs.
**Phase 1 encrypted standalone backups is NOT authorized to begin.**


Publication authorization (2026-10-03): after the pre-publication verification
record above, the owner requested commit and push. Only the Phase 0 package and
its notices are included; the pre-existing encrypted-backup planning edits remain
local. Publication does not satisfy Phase 0 exit or authorize Phase 1.
