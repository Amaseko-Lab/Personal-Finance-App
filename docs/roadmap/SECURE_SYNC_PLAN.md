> **Superseded as the active direction (2026-10-08).** The owner chose a
> simple encrypted Google Drive sync instead: one encrypted whole-database
> snapshot, no merging, T1 threat model. It is implemented; see
> [SYNC_DECISION.md](../security/SYNC_DECISION.md) and [SYNC_SETUP.md](../SYNC_SETUP.md). This document
> remains the record of the larger multi-writer design that was considered.

# Secure sync security-first delivery plan

2026-10-03 follow-up: [Phase 0 candidate design, source inventory, protocol,
browser evidence and decision gates](../security/SECURE_SYNC_PHASE0_DESIGN.md).
Phase 0 exit remains **unsatisfied**; Phase 1 is **not authorized**. The baseline
and review history below describe the earlier investigation.

Status: **investigation complete only; implementation not started or authorized
by this plan**. Baseline `main` at
`c5fc2618d239c931c301550dbfe85a1bfac7a910`, version 1.0.0, schema 8,
backup format 4. See [review/index](../security/SYNC_SECURITY_REVIEW.md).
Current local production behavior is unchanged.

## Proposed direction

Preserve the local SQLite-WASM/OPFS Store and domain calculations. Design an
authenticated encrypted logical protocol independent of delivery provider.
Start with encrypted standalone backups, then one ciphertext transport;
optional Tailscale home backup/transport later. Treat conflict handling,
revocation and restore semantics as prerequisites to multi-writer launch,
not features added after exposing financial data. No CRDT by default.

## Decision register

| Gate | Decision / evidence required | Owner / timing |
|---|---|---|
| G1 threat acceptance | Storage-only privacy versus malicious publisher/extension/endpoint resistance; accept OS/profile at rest or require protected local persistence/packaged client | Owner + security reviewer, before cryptographic implementation |
| G2 devices/browser/origin | Supported desktop/mobile engines, foreground behavior, OPFS durability, suite/key persistence/KDF/PRF experiments; exact existing origin versus new endpoint | Product + platform engineer, phase 0–1 |
| G3 recovery | Offline random-key custody, optional passphrase profile, authority succession and kit checkpoint/epoch coverage; losing all material intentionally irrecoverable | Owner + cryptographer, phase 0–2 |
| G4 cryptographic composition | Vetted library/suite, envelope/canonical bytes/AAD/nonce/chunk limits, authenticated enrollment and purpose-separated hierarchy; no unreviewed custom construction | Independent specialist, before format freeze |
| G5 membership/freshness | Owner versus writer authority, signed control-chain forks, cutoff/late offline work, peer witness/new-device rollback limits | Protocol security reviewer, before remote/multi-device pilot |
| G6 financial convergence | Deterministic conflict component/reducer, descendants, uniqueness/read sets, coherent snapshots, full Store validation inventory and insertion-order/priority-dependent read models; property tests with permutations | Domain + distributed-systems reviewers, before any automatic multi-writer sync |
| G7 first transport | Managed availability versus home-only delayed catch-up, namespace/auth/deletion/retention capabilities and limits; no vendor selection by popularity | Owner + operations engineer, after protocol requirements |
| G8 independent retention | Backup authority/keys/copies, tombstone GC/expired-device policy, cloud/home deletion and erasure expectations | Owner + security reviewer, before remote write pilot |
| G9 restore/migration | Detached restore default, selective forward recovery, local SQL versus protocol/backup compatibility, legacy import/clone identity | Domain/platform reviewers, before enabling a synchronized vault |

Confirmed in this investigation: single owner, own devices, no public home endpoint.
Recovery custody not confirmed; no deadline/approval inferred from unanswered
optional input. No decision chooses a cloud/auth provider, production KDF profile,
wire encoding, migration or transport interface.

## Phase gates

Every phase requires separate implementation authorization. Entry means previous
exit evidence and named decisions, not merely a prior document. Unit tests are
necessary but not proof of cryptographic security. Avoid production data in pilots.

| Phase | Entry criteria | Scope | Exit criteria and adversarial evidence |
|---|---|---|---|
| 0 — design and research | This baseline confirmed; G1–G3 owner context | Threat model, exact protocol state machines, temporary isolated browser capabilities, invariant/command inventory, independent design review | G1–G6 have explicit decisions or blocking gates; supported matrix measured; no prototype silently promoted to production |
| 1 — encrypted standalone backups | G4 reviewed candidate envelope/KDF; recovery UX policy; coherent logical capture design | Encrypt existing logical backup payload; bounds/versioning, random recovery, optional wrapping; no remote sync | Published primitive test vectors, wrong-key/corrupt/truncated/no-write tests, exact backup round trips including int64 extremes and all fact collections; independent envelope review; legacy JSON compatibility explicit |
| 2 — key lifecycle, recovery and device controls | Phase 1 exit; G3/G5/G8 | Unlock/lock, recovery kit + rehearsal, authority/roster, enrollment/revocation/epoch transition design and isolated tests | Lost-one/all-device cases, offline guessing policy, tampered invitations, key substitution, authority separation, interrupted rotation/recovery vectors; specialist approval before multi-device keys |
| 3 — one-device encrypted remote snapshot | G7 backend class/capability check, G8 retention, G9 detached restore; phase 2 exit | Single writer uploads sealed logical snapshots/manifest; remote auth separate from keys; no automatic merge | Stolen token cannot decrypt/enroll; copied datastore confidentiality; CAS/rate/size/cursor faults; server deletion recovers via independent backup; brand-new freshness limit shown; no raw DB upload |
| 4 — enrollment and read replica pilot | Phase 3 exit; approved membership/enrollment/revocation and compatibility rules | Trusted-device pairing, empty/detached read replica, revocation controls; foreground only | MITM QR/relay, replayed invitation, wrong vault, unknown roster, revoked device and public-key substitution tests; old-key exposure stated; no automatic second writer yet |
| 5 — deterministic logical journal and conflicts | G6 proven reducer, G9 restore/version policy; phase 4 exit | Local atomic fact+journal and remote bounded verify/apply; financial aggregate groups, explicit unresolved branches, durable pending and dedupe | All arrival permutations/restart schedules converge; transfer/split/import/holding/goal invariants; delete/edit and distinct-ID uniqueness; unsupported clients quarantine; independent domain/distributed review |
| 6 — limited multi-writer pilot | Phase 5 exit; epochs/frontiers/cutoffs/retention integrated and independently reviewed | Synthetic then owner-approved test vaults, both offline writers, observable pending/incomplete/conflict state | Offline reconnection, revoked stale writer, interruption and restore newer-peer tests; security/financial review has no unresolved release blockers; export/recovery drills with conflicts included |
| 7 — optional Tailscale adapter and home redundancy | Protocol conformance frozen by evidence; owner chooses private target; phase 6 exit | Same sealed bytes; private HTTPS/CORS/CSP and tailnet setup; initially redundancy rather than dual authoritative heads | Home off/restart/loss, mobile permissions/VPN, strict origins, independent retention and mixed-epoch mirror/fork tests; no public exposure or automatic cloud failover |
| 8 — independent adversarial release gate | All selected phases complete; G1–G9 decisions recorded; dependencies/delivery posture reviewed | External cryptographic + application + distributed/financial review, threat-model refresh, recovery rehearsal | Findings repaired/retested; target browsers production-like CSP/OPFS tested; measured limits; owner acceptance of residual risks; rollback/update plan preserves keys/intent and never downgrades protocol |

Conflict semantics and revocation are designed in phase 0–2 and proven before
phase 6; they are not deferred until after concurrent users exist. A narrower
encrypted backup/snapshot product may ship separately if clearly labelled and
authorized; it does not count as automatic multi-device sync.

## Adversarial verification matrix

Test the pure reducer and state machines with generated financial facts, arbitrary
message permutations, crashes at each durable boundary and deliberate malicious
transport. Then test real WASM/OPFS browsers, not only an in-memory fake. Expected
outcome includes **zero unauthorized financial writes** and no acknowledged
local intent loss; compare exact accepted facts/derived reports/conflict sets.

| Test family | Injection | Required oracle |
|---|---|---|
| Wrong password/key | Wrong secret, wrong wrapper/epoch, invalid salt | Controlled failure before restore/apply; current facts/key bundles unchanged; no accidental plaintext fallback |
| Corruption/truncation | Flip header/body/tag, omit/repeat/final chunk, incorrect manifest lengths | Authenticate full envelope/chunk completeness; no partial plaintext applied |
| Crypto context | Swap users/vaults/devices/purposes/epochs/format, unknown suite/mandatory field, duplicate encoding keys | Reject substitution/downgrade/ambiguity; never choose insecure parser/algorithm |
| Nonce/clone | Crash before/after sealing, retransmit, clone profile, restore old counter, rotate near usage budget | Retry identical sealed bytes; no nonce reuse with changed plaintext; divergent writer detected/new identity required |
| KDF/guessing | Weak input policy, massive attacker parameters, unsupported profile | Bounded pre-allocation, explicit profile policy, published vectors; offline attack documented rather than pretended rate-limited |
| Replay/rollback | Old valid checkpoint/control/operations, fork peers, hide final tail | Known-anchor rollback refused; dependencies stall; fork discovery surfaced; unseen tail/new recovery limitation explicitly asserted |
| Duplicates/order | Same ID twice, different bytes same ID, reversed dependencies/pagination | Idempotence or equivocation error; no double money effect; no cursor advance past missing required state |
| Concurrent writes | Same base edits, disjoint IDs with uniqueness conflict, arbitrary receive orders | Same conflict component/accepted base on all replicas; no first-arrival winner or branch intent loss |
| Delete/edit | Tombstone concurrent edit; compact then reconnect old writer | Explicit unresolved conflict/reenrollment policy; no silent resurrection or deletion |
| Transfer atomicity | Drop/corrupt one leg, combine edits/account archive, crash at commit | Both legs or neither; exact net zero, same currency/different accounts; no misleading derived balances |
| Split integrity | Partial children, duplicate child, changed parent, ±1-cent mismatch | Whole aggregate reject/conflict; balance once, exact category reconciliation |
| Financial extremes | int64 min/max and beyond, huge aggregate BigInt, wrong currency/sign/date/month, maximum scaled quantity × price | Domain exactness; persistence boundary rejects overflow; independently valid concurrent operands can still conflict |
| Budget/goals | Assignment and expense concurrency, policy carry history, pending, contribution/goal deletion or currency change | Derived totals follow engine; no auto transfer→goal attribution; no stored balance merge |
| Holdings/plans | Same dated price, quantity/price overflow, account type change; conflicting scenario/event replacement | Whole valid candidate; exact scales/rounding; scenario events atomic; plan never changes historical facts |
| Ordering/selection | Equal-name/equal-deadline goals under limited surplus; concurrent scenario creation delivered in opposite orders; rule-priority ties | Same per-goal allocation/milestones and selected plan/priority as well as exact totals; approved total ordering never depends on local rowid/receive-time |
| Import provenance | Same bank fact imported on both devices, undo after remote recategorization, rule/manual overlap | Approved duplicate contract, batch/row identities preserved; explicit guarded conflict, no duplicate totals or provenance lies |
| Stale clients/migrations | New semantic payload to old app, local schema downgrade, unknown envelope | Stop/quarantine without clearing outbox; no lossy re-export or unsupported automatic migration; distinguish SQL schema from backup format |
| Revoked device | Stale roster, forged old date, post-cutoff old-key signed group, enrollment by normal writer | Current anchored epoch rejects/quarantines; no future epoch key granted; old plaintext confidentiality not claimed |
| Authority succession | Designated authority device lost while writer survives; recovery secret stolen; replacement interrupted; conflicting valid successor controls | Explicit authority/recovery path or honest inability to revoke; no automatic promotion of ordinary writer or backend session; fork detection/owner recovery verified |
| Auth-only theft | Read/upload/delete/ACL request with valid token but no device keys | Ciphertext/metadata only; no accepted signed financial/membership changes; availability abuse limited/detected, backup survives |
| Datastore compromise | Full blob/index/wrapper snapshot plus service logs | No raw decryption secret or financial plaintext; metadata inventory reconciles actual headers/logs |
| Deletion/loss | Managed wipe, home disk gone, browser eviction, all keys lost | Independent backup restores with retained key; unavailable recovery/no keys labelled unrecoverable |
| Interrupted sync | Drop upload ACK/list pages, restart at apply/outbox/rotation/checkpoint boundary | Durable intent + idempotence; facts/frontier commit together; no phantom synced status or partial rotation |
| Offline edits | A/B edit offline, app suspended/auth expires, reconnect in either order | Local operation continues; foreground retry; conflicts deterministic; never silently replace local with remote snapshot |
| Restore versus newer peer | A restores older backup while B has new work; restore clone identity | Detached vault default; B/old vault unchanged; selective forward recovery preview guarded |
| Restore on nonempty local device | Existing unsent outbox/conflicts/keys, quota failure while staging, crash before/after switch | Original vault and pending/conflicted work preserved in durable validated recovery export or separate staged store; fresh identity alone insufficient |
| Malformed input/resource | Oversized blob/KDF/chunk/page/dependency DAG, invalid JSON, deep nesting, quota/full disk | Bounded staging/parse/decrypt; last valid local state remains; explicit retry/error without data discard |
| Backup round trip/capture | All collections and legacy payloads, concurrent mutations during export, unresolved branches and rotating epochs | Coherent authenticated checkpoint frontier, exact fact round trip; no mixed generation; recovery includes promised pending/conflict data |
| Publisher/PWA | Malicious own-origin JS/SW, stale shell, CSP variations, hostile extension | Confirm stated limits; no false claim of non-extractable isolation. Trusted build/update/permissions changes reviewed; financial DB not placed in shell cache |
| Home/cloud combination | Stale home after cloud rotation, conflicting valid control branches, mirror deletion | Never choose server-time newest; verify common root/history; no automatic stale rollback or loss of independent retained backup |

## Independent review record

Initial documents must be challenged by a fresh reviewer who did not author them,
with read-only access to source and draft. Scope: keys unexpectedly reachable by
backend, recovery/offline guessing, hidden backend trust, conflict convergence,
revocation cutoffs, new-device freshness, restore destruction, metadata/browser
claims, custom crypto and provider-specific assumptions. The reviewer is not an
external cryptographic auditor; external review remains mandatory before release.

Fresh read-only reviewer completed an independent challenge on 2026-10-02 against
the exact baseline and initial drafts. Reviewer read source directly and made no
file changes, ran no application tests and did not implement a prototype. The
author verified each finding against source and repaired documentation only.

| Finding | Priority / evidence | Documentation repair |
|---|---|---|
| IR-01 identical facts can yield different plan results | high design prerequisite; goals `created_at,rowid`, `projection.ts:183` tied goal sort/greedy allocation; scenario local append order and overview first selection | Added semantic ordering inventory, stable-order/authenticated-order gate and opposite-arrival per-goal/milestone/selected-plan tests in conflict model/G6/matrix; no financial change |
| IR-02 full ledger currency validation omitted | high design prerequisite; `Ledger.from` rejects mixed account currencies and transaction/account mismatch; account repositories only have partial guards | Explicit whole-candidate Ledger validation plus all other domain authorities before owned commit; distinguish archival transition guards from valid historical state |
| IR-03 category uniqueness misdescribed | medium baseline documentation defect; exact repository name comparison, no schema name UNIQUE and no backup name-uniqueness validator | Corrected case-sensitive current semantics and future combined-state validator scope; no normalization or schema decision smuggled into sync |
| IR-04 surviving device recovery overstated | medium design contradiction; ordinary writer may lack designated owner membership authority | Conditioned recovery on surviving membership/recovery authority; authority loss/theft/interruption/successor fork tests added |
| IR-05 detached restore did not guarantee local preservation | medium design gap; current worker fixed `/meridian.db`, backup restore REPLACE | Require durable validated existing-vault export with unsent/conflicted/key state or separate recoverable staged store; added quota/crash/nonempty-device tests; old peers unchanged is insufficient |

These findings are not newly exploitable sync bugs: sync does not exist. IR-01
and IR-02 are concrete reasons not to treat today's repository seam as a complete
distributed apply/replay contract. Protocol eligibility for historical authors,
control forks, concurrent conflict resolutions and descendant closure remain
blocking G5/G6 design questions. Simultaneous resolutions must themselves converge
or remain an explicit conflict; no resolution timestamp/arrival-order winner.

A focused reviewer recheck confirmed all five repairs adequately represented.
It caught one additional precision issue: `Ledger.from` assumes validated
transactions and does not itself reconcile splits. The final text now requires
`createTransaction` first, followed by whole-candidate Ledger checks. The reviewer
reported no further material contradictory promise in this focused recheck.
This verifies documentation treatment, not cryptographic security or release
readiness; the blocking gates and required external review remain.

## This investigation's completion checks

Documentation-only diff; no `src/`, `e2e/`, tests, schema, dependency/lockfile,
configuration or deployment edits. Check links to real evidence/files, exact
baseline/version, all alternatives with diagrams, named gates, financial scenario
coverage, fresh independent review adjudication and `git diff --check`.
Historical release checks stay labelled historical; architecture is not called
secure merely because documentation checks pass. No commit or deployment required.
