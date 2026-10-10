# Personal Finance App — Remaining Work Plan (Post-v1.0.0)

> **Archived 2026-10-10.** Superseded by the simple encrypted Google Drive sync
> ([decision](../../security/SYNC_DECISION.md)), which is implemented, set up
> and working. The product candidates in section 16 are tracked in
> [NEXT_STAGES_PLAN.md](../../NEXT_STAGES_PLAN.md). Kept for reference if
> multi-writer merging is ever wanted.

> **Update 2026-10-08 — sync direction changed.** The owner asked for "a really
> simple and safe sync" and chose **T1** plus a simple design: one encrypted
> snapshot of the whole database in their Google Drive app folder, synced
> automatically, with a conflict choice instead of merging. It is implemented
> on branch `feature/drive-sync`
> ([decision and construction](../../security/SYNC_DECISION.md),
> [setup](../../SYNC_SETUP.md)). Sections 1–15 below (Phase 0 gates and Phases
> 1–8) describe the larger multi-writer design and are **no longer the active
> plan**; keep them for reference if real merging is ever wanted.
>
> **Current next steps:** create the Google client ID and deploy
> ([SYNC_SETUP.md](../../SYNC_SETUP.md)); run the on-device checks listed there;
> then the independent product work in section 16.

> ~~**Current next milestone:** Secure Sync Phase 0 closure — not Phase 1 implementation.~~

## Current status

- v1.0.0 is released and deployed.
- Historical roadmap Stages 13–20 are complete.
- Current `main` baseline:
  - Commit: `6b67906e46b835480cebc763ba3b03f84d611e47`
  - `docs: specify secure sync Phase 0 protocol and research gates`
- Current application:
  - Version: 1.0.0
  - Database schema: 8
  - Backup format: 4
  - Local-first storage: SQLite-WASM + OPFS
- The Secure Sync work currently consists of architecture, protocol design, threat modelling, research gates, and verification plans only.
- There is no production sync, authentication, encrypted remote storage, device enrollment, key lifecycle, or multi-device conflict implementation yet.
- Secure Sync Phase 0 is not complete.
- Phase 1 is not authorized until Phase 0 exits successfully.

Related documents:

- [`CURRENT_STATE.md`](../../../CURRENT_STATE.md)
- [Secure sync plan](SECURE_SYNC_PLAN.md)
- [Phase 0 design and decision gates](SECURE_SYNC_PHASE0_DESIGN.md)
- [Protocol state machines](SECURE_SYNC_PROTOCOL.md)
- [State inventory](SECURE_SYNC_STATE_INVENTORY.md)
- [Phase 0 verification record](SECURE_SYNC_PHASE0_VERIFICATION.md)

---

## 1. Immediate priority — finish Secure Sync Phase 0

The next work should remain focused on closing the unresolved Secure Sync design and research gates.

### G1 — Threat model decision

A final protection target must be chosen.

**T1 — Storage and transport privacy**

Protect against:

- cloud/storage provider reading finance data
- network observers
- leaked remote ciphertext
- stolen backend credentials alone

Trust remains in:

- the shipped application
- the browser
- the operating system
- an already-unlocked local profile

Local OPFS data can remain plaintext under this model.

**T2 — Protect copied local browser profiles**

Adds protection against theft or copying of local browser/profile storage. This would require a separate design for:

- encrypted local persistence
- local unlock
- key storage
- idle/session locking
- recovery interaction

This significantly expands scope beyond remote synchronization.

**T3 — Malicious publisher resistance**

Protect against a compromised application publisher or malicious future application update. A normal web/PWA deployment cannot credibly provide this property by itself. It would likely require a separately trusted distribution/update boundary such as a packaged application with independently verifiable releases.

**Required decision:** choose the intended security level and explicitly document the risks that remain accepted.

**Exit condition:** G1 has an owner-approved threat model and clearly documented trust boundaries.

## 2. G2 — Supported devices, browsers and origin

The intended device target has already been narrowed to:

- Desktop Chrome installed PWA
- Android Chrome installed PWA

Current evidence is insufficient because the existing capability work does not represent the complete production installed-PWA environment.

### Remaining work

Perform real installed-PWA testing covering:

- Desktop Chrome using a normal browser profile.
- Android Chrome on the intended Android/device range.
- OPFS persistence across:
  - browser restart
  - PWA restart
  - operating-system restart
  - suspension
  - resume
- Storage quota and quota-error behavior.
- OPFS failure handling.
- Cryptographic key persistence.
- Indexed/browser key-store behavior where applicable.
- PWA/application update behavior.
- Offline launch behavior.
- Version changes.
- Production HTTPS origin.
- Origin migration implications.
- PWA reinstall behavior.
- Browser-data clearing behavior.
- OS backup/restore implications where measurable.

The supported environment should then be explicitly documented, for example:

```text
Desktop
- Chrome >= supported measured version
- Installed PWA
- Windows version(s) tested

Mobile
- Chrome >= supported measured version
- Installed PWA
- Android version(s) tested
```

Avoid declaring support solely from API availability.

**Exit condition:** a measured, documented production support matrix exists for both desktop and Android installed PWAs.

## 3. G3 — Recovery design and custody

The selected product direction is: a random high-entropy offline recovery kit capable of recovering both encrypted financial data and owner authority, with optional passphrase wrapping.

The conceptual direction is settled, but the operational system is not.

### Remaining work

Define the complete lifecycle for the recovery kit:

- How it is generated.
- Required entropy.
- What exact secrets it contains or protects.
- Encoding and serialization.
- Optional passphrase wrapping.
- KDF behavior for passphrase protection.
- Offline storage recommendations.
- Multiple-copy policy.
- Kit verification.
- Recovery rehearsal.
- Rotation.
- Expiration/supersession.
- Device enrollment after recovery.
- Owner-authority succession.
- How revoked devices are handled after recovery.
- How recovery interacts with encryption epochs.
- Whether old kits can access newer epochs.
- How checkpoints affect recoverability.
- How a lost/stolen recovery kit is handled.
- What happens if:
  - every device is lost
  - every device and the recovery kit are lost
  - the kit is stale
  - the kit is damaged
  - the user remembers the passphrase but loses the kit
  - the kit survives but all remote storage is lost

Recovery must produce a new device identity rather than cloning the writer identity of a lost device.

The system must clearly communicate:

- A recovery kit cannot prove that recovered remote history is the newest available history.
- Loss of all devices and all recovery material is intentionally unrecoverable.
- Adding a passphrase does not magically add entropy if the passphrase is weak.

### Verification

Create synthetic recovery scenarios covering:

- clean recovery
- lost primary device
- revoked device recovery
- stale recovery kit
- interrupted recovery
- corrupt kit
- incorrect passphrase
- authority succession
- data recovery followed by new device enrollment

A specialist security review should cover the final construction.

**Exit condition:** the recovery protocol, custody procedure and authority succession model are documented, rehearsed, and independently reviewed.

## 4. G4 — Cryptographic composition

No production cryptographic format should be frozen until this gate is resolved.

### Remaining decisions

Select a vetted cryptographic implementation and specify the following.

**Encryption.** Define:

- authenticated encryption primitive
- key length
- nonce length
- tag requirements
- message limits
- ciphertext framing

**Canonical encoding.** The protocol needs deterministic canonical bytes for anything that is:

- encrypted
- signed
- hashed
- compared
- versioned

Avoid relying on incidental JavaScript object ordering or ambiguous serialization.

**Associated authenticated data.** Define exactly what context is authenticated, potentially including:

- vault ID
- protocol version
- object type
- object ID
- device ID
- encryption epoch
- sequence information
- parent/control references

**Key hierarchy.** Separate keys by purpose. For example:

```text
Root / recovery material
    ↓
Vault master material
    ↓
Separate derived keys
    ├── data encryption
    ├── metadata authentication
    ├── recovery wrapping
    ├── device/member control
    └── other protocol-specific purposes
```

Do not reuse one raw key indiscriminately.

**Nonce safety.** Specify:

- nonce generation
- nonce uniqueness requirements
- retry behavior
- crash behavior
- cloned-state behavior
- counter exhaustion
- device identity interaction

Nonce safety must remain valid after:

- restart
- interrupted write
- backup restore
- device cloning attempts
- concurrent writers

**Passphrase KDF.** Evaluate realistic parameters on the supported Android hardware. Candidates may include appropriate modern memory-hard constructions, while compatibility alternatives need documented reasoning. Measure:

- latency
- memory usage
- low-end-device behavior
- denial-of-service limits

**Resource limits.** Define hard limits for:

- encrypted object size
- chunk size
- object counts
- parser depth
- metadata size
- recovery-kit size
- decompression, if any
- version negotiation

**Protocol versions.** Unknown or unsupported versions must fail safely. Do not silently interpret future protocol data using old semantics.

**Published test vectors.** Create deterministic positive and negative vectors covering:

- successful decrypt
- wrong key
- modified ciphertext
- modified metadata/AAD
- wrong vault
- wrong object identity
- truncated object
- unsupported version
- invalid nonce
- corrupted recovery wrapper

**Review.** Commission an independent cryptography/security review before production use.

**Exit condition:** the complete cryptographic construction is frozen, test-vector-backed and externally reviewed.

## 5. G5 — Membership, revocation and freshness

The system needs an explicit authority model rather than treating possession of an encryption key as unlimited device authority.

### Required design work

Define:

- owner authority
- ordinary writer authority
- read-only devices if supported
- enrollment
- revocation
- key epochs
- authority transitions
- control-history ordering
- device identity
- signed membership state

### Owner guarantees

Prove that an ordinary writer cannot:

- declare itself owner
- enroll arbitrary owner devices
- undo revocation
- rewrite trusted membership history

### Revoked offline devices

A critical unresolved policy is: what happens when a device was offline before revocation, creates legitimate work, and reconnects after it has been revoked?

A deterministic policy is required. Potential treatment may include quarantine of late work rather than blindly accepting or deleting it. The policy must distinguish between:

- known-valid work created before the revocation cutoff
- work whose creation time cannot be securely established
- data created beyond the accepted closing state
- malicious replay

### Forks

Define handling for conflicting signed control histories. Never resolve authority conflicts with:

```text
whichever update arrived last
```

### Freshness

Cryptographic validity does not prove that remote storage contains the newest state. A newly enrolled or recovering device therefore needs explicit freshness semantics.

The UI should distinguish concepts such as:

- verified history
- latest state known to this device
- remote state not yet cross-checked
- conflict/fork detected

### Testing

Include:

- replay
- rollback
- revoked writer reconnect
- competing enrollment
- competing owner changes
- stale device
- old encryption epoch
- unknown member
- forged membership
- forked control chain

**Exit condition:** membership, revocation, cutoff and freshness policy are formally specified and pass independent protocol-security review.

## 6. G6 — Financial convergence and import compatibility

This is the most important correctness gate for multi-device editing.

The system cannot use simplistic conflict rules such as:

```text
latest timestamp wins
```

Financial state has relationships and invariants that must survive arbitrary synchronization order.

### Required work

Define deterministic distributed semantics for the following.

**Transactions**

- simultaneous edits
- edit versus delete
- duplicate creation
- status changes
- category changes
- memo changes

**Transfers.** Both legs must remain semantically atomic. Prevent states such as:

```text
source leg exists
destination leg missing
```

**Splits.** Preserve:

- exact allocation totals
- stable split identity
- parent/child relationships
- edit/delete behavior
- deterministic conflicts

**Money.** Retain exact integer/BigInt semantics throughout synchronization. No synchronization layer may introduce floating-point money.

**Categories.** Handle:

- rename
- archive
- delete
- reuse
- stale references

**Budgets and goals.** Preserve existing signed financial semantics.

**Holdings and plans.** Define merge rules for investment and planning facts.

**Imports.** Resolve:

- duplicate imports across devices
- provenance identity
- importer version differences
- repeated CSV ingestion
- stale import metadata
- conflicting import edits

Import behavior must remain compatible with the current application's importer and provenance guarantees.

**Read dependencies.** Some operations depend on earlier state. The distributed protocol needs explicit handling for:

- uniqueness checks
- referenced objects
- parent records
- descendant records
- transfer relationships
- category references
- ordering-sensitive mutations

**Unsupported semantics.** An old client receiving a mutation it does not understand should quarantine it rather than guessing.

### Deterministic reducer

Create a single well-specified reducer that produces the same state from the same set of valid operations regardless of arrival order. Conceptually:

```text
same valid operation set
        +
arbitrary delivery order
        ↓
same final financial state
```

This should hold across:

- duplicated messages
- interrupted synchronization
- retries
- different download ordering
- application restart
- partial batches

### Property / model testing

Generate operation histories and replay them under many permutations. Verify:

```text
reduce(order A) == reduce(order B)
```

for all valid delivery permutations.

Test combinations involving:

- transaction edit/edit
- edit/delete
- simultaneous transfer changes
- split changes
- category changes
- budget changes
- goal changes
- holding changes
- plan changes
- imports
- device revocation
- stale writers
- restart during apply

Run complete domain validation against every candidate resulting state.

**Exit condition:** deterministic convergence is demonstrated through model/property testing and independent financial/domain/distributed-systems review.

## 7. Formal Phase 0 exit

Phase 0 should only close when:

- [ ] G1 threat model is approved.
- [ ] G2 target installed-PWA environments are measured.
- [ ] G3 recovery system is complete enough for implementation.
- [ ] G4 cryptographic composition has specialist approval.
- [ ] G5 membership/revocation/freshness design has specialist approval.
- [ ] G6 deterministic financial convergence is demonstrated.
- [ ] Required adversarial fixtures are specified.
- [ ] Remaining risks are explicitly documented and accepted.

Until then: **do not begin production Secure Sync Phase 1 implementation.**

---

## 8. Phase 1 — Encrypted standalone backups

Once Phase 0 closes, implement encrypted backups before remote synchronization. This creates a small, independently useful security boundary.

### Scope

Encrypt the existing logical backup format while preserving:

- exact monetary integers
- transactions
- transfers
- splits
- categories
- accounts
- budgets
- goals
- investments
- plans
- imports
- provenance
- assistant-related persistent facts where applicable

### Required capabilities

- Random recovery material.
- Optional passphrase wrapping.
- Versioned encrypted container.
- Authenticated metadata.
- Legacy plain backup compatibility.
- Clear distinction between encrypted and legacy backup files.
- Safe corruption handling.
- Safe truncation handling.
- Unsupported-version handling.

### Critical restore property

Failures such as:

- wrong key
- wrong recovery kit
- wrong passphrase
- corrupt ciphertext
- truncated file
- malformed metadata

must never partially replace the user's current database. Restore should remain atomic.

### Verification

- exact export → encrypted backup → restore round trips
- maximum/minimum monetary values
- all supported domain entities
- wrong-key rejection
- corruption rejection
- bit-flip testing
- truncation testing
- unsupported-version testing
- published crypto test vectors
- independent envelope review

**Phase 1 exit:** encrypted offline backups are production-ready with no remote synchronization dependency.

## 9. Phase 2 — Key lifecycle, recovery and device controls

Implement the control plane established during Phase 0.

### Work

- vault creation
- lock/unlock
- recovery-kit creation
- recovery-kit verification
- recovery-kit rotation
- recovery rehearsal
- device identity
- owner identity
- enrollment
- device authorization
- revocation
- encryption epochs
- authority succession
- key rotation
- old-key retirement

### Required failure scenarios

Test:

- lost device
- stolen device
- stolen recovery kit
- stale recovery kit
- interrupted key rotation
- interrupted enrollment
- tampered enrollment
- recovery followed by device replacement
- revoked device reconnect
- lost owner device
- owner succession

**Phase 2 exit:** key/device lifecycle is independently reviewed and resilient to the defined failure cases.

## 10. Phase 3 — Single-writer encrypted remote snapshot

Introduce remote storage with only one authorized writer. Do not introduce multi-writer conflict resolution yet.

### Architecture

Remote storage receives only sealed protocol objects. Do not upload raw SQLite databases.

Keep **backend authentication** separate from **data encryption / owner authority**.

Compromise of a backend token must not automatically allow an attacker to:

- decrypt financial data
- enroll a device
- become owner

### Required behavior

- authenticated upload
- encrypted snapshots
- encrypted manifests
- compare-and-swap/version controls
- retry behavior
- interrupted upload handling
- retention policy
- deletion semantics
- rollback/freshness indicators

Maintain an independent backup mechanism outside the live synchronization store.

**Phase 3 exit:** one device can safely write encrypted remote state and recover from expected failures without exposing plaintext.

## 11. Phase 4 — Enrollment and read-replica pilot

Add a second device, but keep it read-only initially.

### Work

- authenticated device pairing
- enrollment verification
- vault identity confirmation
- snapshot download
- verification
- local reconstruction
- revocation
- detached-device handling

### Adversarial scenarios

Test:

- MITM during pairing
- replayed pairing material
- wrong vault
- public-key substitution
- unknown device
- revoked device
- stale manifest
- rollback attempt
- corrupted remote snapshot

**Phase 4 exit:** a second device can safely read verified financial state. Second-device writes remain disabled.

## 12. Phase 5 — Deterministic logical journal and conflict engine

Introduce the operation layer needed for multi-writer synchronization.

### Work

- atomic local financial fact + journal creation
- durable outbox
- immutable operation identity
- authenticated operation envelopes
- duplicate detection
- bounded validation
- deterministic reducer
- conflict representation
- quarantine path
- unsupported semantic-version path

The operation format must correctly represent all existing financial semantics.

### Requirements

- No arrival-order winner.
- No implicit `last network response wins`.
- No partially applied financial aggregates.

Operations involving aggregates such as transfers or splits need appropriate atomic semantics.

### Verification

Re-run generated histories through:

- random delivery orders
- duplicates
- retries
- dropped/recovered batches
- application restarts
- database reload
- stale client versions

Every valid permutation must converge.

**Phase 5 exit:** the journal/reducer system satisfies the Phase 0 convergence proof in implementation.

## 13. Phase 6 — Limited multi-writer pilot

Enable writing from multiple devices only after Phase 5 is independently verified.

### Pilot sequence

Start with synthetic/test vaults. Then move to explicitly approved real usage.

Exercise:

- Desktop offline edit → Android edit → reconnect.
- Android offline edit → Desktop edit → reconnect.
- Both devices edit the same item.
- Edit/delete conflicts.
- Transfer conflicts.
- Split conflicts.
- Duplicate imports.
- Revoked device with queued work.
- App restart during synchronization.
- Network interruption.
- Restore while another device has newer history.
- Recovery followed by synchronization.

### UI

Users need visible state for:

- pending synchronization
- offline work
- incomplete synchronization
- conflicts
- quarantined operations
- stale device state
- recovery state

Do not silently hide unresolved financial conflicts.

**Phase 6 exit:** limited real multi-writer use passes security, financial-domain and distributed-systems review.

## 14. Phase 7 — Optional Tailscale / home redundancy adapter

Only add this after the synchronization protocol itself is stable.

The storage transport should not redefine the encrypted data model. The same encrypted protocol objects should work across storage backends.

### Potential scope

- private HTTPS service
- tailnet-only access
- authenticated endpoints
- same encrypted snapshots/journal
- restart/recovery behavior
- storage loss handling
- Android VPN lifecycle
- permission handling
- CORS
- CSP
- production origin constraints

### Testing

- home server offline
- server restart
- disk loss
- stale replica
- mixed encryption epochs
- conflicting remote histories

Initially treat home storage as redundancy, not as an independent second authority.

## 15. Phase 8 — Independent adversarial release gate

Before calling Secure Sync production-ready, conduct a separate final review.

### Required reviews

**Cryptography review.** Cover:

- algorithms
- key derivation
- nonce usage
- encoding
- AAD
- recovery
- version negotiation
- ciphertext handling

**Application security review.** Cover:

- authentication
- CSP
- PWA update path
- browser storage
- enrollment
- token theft
- origin controls
- malicious input
- resource exhaustion

**Financial/distributed review.** Cover:

- deterministic convergence
- transfers
- splits
- imports
- exact money
- goals
- budgets
- investments
- planning
- stale writers
- revocation

### Operational testing

Perform a real recovery rehearsal. Test on production-like:

- Desktop Chrome installed PWA
- Android Chrome installed PWA
- real CSP
- real OPFS
- realistic interruption/failure scenarios

Document:

- measured resource limits
- protocol limits
- supported versions
- rollback plan
- application-update compatibility
- emergency recovery procedure
- residual risks

**Secure Sync release gate:** no unresolved blocker-level findings and explicit acceptance of remaining risks.

---

## 16. Other post-v1.0 product work

These are useful future features but should not be mixed into the Secure Sync security-critical path unless intentionally prioritized.

### Recurring transactions and upcoming bills

Potential work:

- recurring transaction rules
- scheduled bills
- upcoming transaction view
- recurrence editing
- skip occurrence
- automatic materialization policy
- reminders
- monthly planning integration

### Cross-browser E2E

After Chrome support is stable, investigate:

- Firefox
- WebKit/Safari
- OPFS compatibility
- PWA behavior
- browser-specific storage constraints

Do not claim browser support before measurement.

### AI categorization suggestions

Potential implementation:

- suggest transaction category
- confidence score
- explicit user approval
- never silently change financial facts
- provenance
- model/version metadata

Add an `ai_log` or equivalent audit trail covering:

- input/reference
- suggestion
- model/provider
- timestamp
- user acceptance/rejection
- resulting action

### Planning — Monte Carlo / sequence-of-returns risk

Extend planning beyond deterministic projections. Potential work:

- configurable return assumptions
- volatility
- inflation
- Monte Carlo trials
- percentile outcomes
- retirement failure probability
- sequence-of-returns visualization

Keep assumptions clearly visible.

### Investments

Potential additions:

- lots
- trade history
- cost basis
- realized gains
- unrealized gains
- corporate-action handling where eventually supported

Tax reporting should be treated as a separate explicitly scoped feature.

### Local / on-device assistant model

Investigate:

- local model server
- on-device inference
- offline operation
- permission boundaries
- finance-data exposure
- fallback behavior
- model updates

### CSP tightening

Eventually remove reliance on `style-src 'unsafe-inline'` where practical. Audit:

- inline styles
- third-party dependencies
- dynamically generated style rules
- PWA production headers

## 17. Documentation cleanup needed now

There is a documentation inconsistency that should be cleaned up before more implementation work.

`CURRENT_STATE.md` correctly represents the post-release state. However, the top of [`docs/NEXT_STAGES_PLAN.md`](../../NEXT_STAGES_PLAN.md) still contains historical pre-release wording such as the "Before promoting to 1.0.0" section and an item implying deployment/header verification remains open. That is stale because v1.0.0 has already been released and production verification was completed.

### Recommended cleanup

Update `docs/NEXT_STAGES_PLAN.md` so that:

- Its opening reflects post-v1.0.0 status.
- Historical completed stages remain as historical records.
- The old promotion-to-v1.0 gate is marked completed or removed from active work.
- Secure Sync Phase 0 becomes the single current major engineering priority.
- `6b67906e46b835480cebc763ba3b03f84d611e47` is recorded as the current published Secure Sync Phase 0 package baseline.
- Phase 1 remains explicitly blocked pending Phase 0 exit.

Do not rewrite historical reports merely to make them sound current.

## 18. Recommended execution order

1. Reconcile the roadmap/status documentation.
2. Close G1 by selecting the required threat-protection level.
3. Perform the real Desktop Chrome + Android Chrome installed-PWA capability investigation for G2.
4. Finish the operational G3 recovery design.
5. Obtain specialist review for G4 cryptography.
6. Finish and review G5 membership/revocation/freshness.
7. Finish the G6 importer/convergence design and property-model proof.
8. Formally close Secure Sync Phase 0.
9. Implement Phase 1 encrypted standalone backups.
10. Implement Phase 2 key/recovery/device lifecycle.
11. Implement Phase 3 single-writer encrypted remote snapshots.
12. Implement Phase 4 read-replica enrollment.
13. Implement Phase 5 deterministic journal/conflict engine.
14. Run Phase 6 limited multi-writer pilot.
15. Add Phase 7 Tailscale/home redundancy only if still desirable.
16. Complete Phase 8 independent adversarial release review.
17. Schedule unrelated post-v1.0 product features independently.

## Definition of remaining work complete

The major post-v1.0 program can be considered complete when:

- Secure Sync has progressed through the production phases selected for release.
- Financial data remains exact and deterministic across supported devices.
- Encryption protects remote data according to the approved threat model.
- Recovery works without weakening device or owner authority.
- Revocation and stale-device behavior are deterministic.
- Multiple devices converge under arbitrary valid delivery ordering.
- Remote-provider compromise alone cannot reveal financial plaintext.
- Authentication-token compromise alone cannot grant encryption or owner authority.
- Wrong keys, corrupt data and incomplete synchronization cannot silently damage the local financial database.
- Recovery and rollback limitations are clearly communicated.
- Independent cryptographic, security and financial/distributed reviews have passed.
- Production-like Desktop Chrome and Android Chrome installed-PWA testing has passed.
- `CURRENT_STATE.md`, roadmap documents and implementation state agree.
- Any separately selected post-v1.0 features have their own plans, tests and review gates.

**Current next milestone:** Secure Sync Phase 0 closure — not Phase 1 implementation.
