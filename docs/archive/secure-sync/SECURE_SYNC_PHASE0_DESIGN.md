> **Superseded as the active direction (2026-10-08).** The owner chose a
> simple encrypted Google Drive sync instead: one encrypted whole-database
> snapshot, no merging, T1 threat model. It is implemented; see
> [SYNC_DECISION.md](../../security/SYNC_DECISION.md) and [SYNC_SETUP.md](../../SYNC_SETUP.md). This document
> remains the record of the larger multi-writer design that was considered.

# Secure Sync Phase 0 design record

Date: 2026-10-03 (Asia/Singapore). **Design/research only. Phase 0 exit is NOT
satisfied. Phase 1 is NOT authorized.** This is a candidate protocol contract,
not an implemented system, frozen wire format, crypto audit or release approval.

## Package and precedence

- [Authoritative facts and ordering](SECURE_SYNC_STATE_INVENTORY.md).
- [Durable protocol and convergence state machines](SECURE_SYNC_PROTOCOL.md).
- [Adversarial fixtures and review adjudication](SECURE_SYNC_PHASE0_VERIFICATION.md).
- [Isolated browser evidence and remaining platform work](research/README.md).
- [Original delivery gates](SECURE_SYNC_PLAN.md),
  [security investigation](../../security/SYNC_SECURITY_REVIEW.md),
  [prior conflict model](../../security/SYNC_CONFLICT_MODEL.md) and
  [prior key design](../../security/E2EE_KEY_MANAGEMENT.md).

Current source outranks Stage 0 architecture proposals. This package refines the
previous investigation; where it proposes a stronger contract, it does not
retroactively assert that contract exists. Existing encrypted-backup drafts are
separate work and do not authorize Phase 1 or freeze G4.

## Exact starting baseline and discrepancy

| Check | Observed on this run |
|---|---|
| Branch, local main, HEAD | `main`, `e620b09e43a6c7e71e8196239bf1573cbb177f11` |
| Expected commit | Exactly HEAD; its seven changed files are Markdown only, 1,230 inserted lines |
| Application / schema / backup | `package.json` 1.0.0; `SCHEMA_VERSION` 8; `BACKUP_FORMAT_VERSION` 4; accepted logical backups 1–4 |
| Working tree | **Not clean**: three tracked modifications and two untracked documents, below |
| Production sync | No vault/device/control/operation journal, sync transport, authentication service, encrypted container or crypto dependencies found in production paths |
| Git/network boundary | Local refs inspected; no fetch, remote-tip verification, push, commit or deployment |
| Access | Sandbox denied workspace reads; approved escalated read/write commands used within the requested scope |

Discrepancy was reported before continuing. These pre-existing files were
preserved; only a separate Phase 0 notice is added to `CURRENT_STATE.md`:

| Existing file | Starting SHA-256 |
|---|---|
| `CURRENT_STATE.md` | `BBADCF009929B1515E5D2880DB40596E32BBA195968CBE23E02A8E50740658EB` |
| `docs/NEXT_STAGES_PLAN.md` | `95D3609177C0B90AD33AC4A586BD49F83699AEB7558BDC37528CEF2710086EA5` |
| `docs/security/E2EE_KEY_MANAGEMENT.md` | `5016762460C21D0AD70C29FB7F6A7C116FEA50740861820391C371F7F0BA5964` |
| `docs/archive/secure-sync/ENCRYPTED_BACKUP_PLAN.md` | `E01023F43699C521EFBE8E8976282E84F736F2F7427DBE8A48F1B8BA5B4CA7FA` |
| `docs/archive/secure-sync/ENCRYPTED_BACKUP_FORMAT.md` | `21D5B979B25F58DA1E994B10DCC52C98FDF01FDE99C3A5BC62B5C233924FE123` |

Search boundaries: production `src/app`, `src/domain`, `src/store`,
`src/persistence`, package/configuration files; broader repository file inventory
and sync/crypto identifier searches. `async` is not evidence of synchronization.
The old `src/persistence/sqlite-repos.ts`, `src/persistence/backup.ts` and
`src/spike` are legacy/spike seams, not a second production sync implementation.
The existing graph was queried using its actual vocabulary (`ledger`,
`repository`, `transactions`, `rule`); it maps foundation documents and lacks
current implementation coverage, so direct source inspection is authoritative.

## G1–G6 decision register

A resolved preference is different from a reviewed implementation design.

| Gate | Status | Evidence, remaining exit work |
|---|---|---|
| G1 threat acceptance | **decided 2026-10-08: T1** | Owner chose T1 with a simple snapshot design; accepted risks in [SYNC_DECISION.md](../../security/SYNC_DECISION.md). (Previously: owner answered “not sure”.) |
| G2 platform/origin | **blocked; device target resolved** | Owner chose desktop PWA and Android PWA, both Chrome. One Windows HeadlessChrome capability run measured; installed desktop/Android PWA, origin and lifecycle floor unverified |
| G3 recovery | **resolved product direction; external-review-required construction** | Owner chose random offline kit restoring data AND owner authority, optional passphrase wrapping. Custody/rehearsal, kit updates and succession construction remain required |
| G4 composition | **external-review-required** | Requirements below; no suite, library, encoding, KDF profile or production format frozen |
| G5 membership/freshness | **external-review-required; policy blocked** | Candidate signed chain, explicit cutoff and control-fork stop specified; owner must accept revoked and survivor old-epoch late-work quarantine and freshness limitation |
| G6 convergence | **blocked; external-review-required** | Exact source inventory, conservative reducer candidate, ordering alternatives and fixtures specified. Owner semantic decisions, importer compatibility blocker and distributed proof remain |

G7–G9 remain future gates from the delivery plan. No provider or infrastructure
choice follows from this package. Phase 0 exit requires an actually measured
supported matrix, not merely an honest list of unmeasured platforms. Explicit
blocking gates satisfy the decision-register part of that exit, but cannot
substitute for platform evidence.

## G1 concrete choices

| Option | Protect against | Trusted boundary / consequence |
|---|---|---|
| T1 storage/transport privacy | Stolen backend token, copied ciphertext store, malicious delivery altering/replaying financial/control data | Trust shipped origin code, unlocked OS/browser/extension environment. Plaintext OPFS and existing plaintext exports remain readable. Requires independent recovery copies; server still learns selected routing/size/timing metadata |
| T2 copied local profile protection as well | T1 plus theft of locked local financial storage under a reviewed local encryption/unlock design | Requires separately designed encrypted local persistence and key unlock; current OPFS does not qualify. An unlocked compromised endpoint can still read/use keys. Browser key API alone proves neither OS-backed isolation nor theft resistance |
| T3 malicious publisher resistance | T1/T2 plus a compromised web publisher delivering hostile code | Needs a separately trusted distribution/update boundary (for example a reviewed packaged client), not a claim that a PWA can hide unlocked secrets from its own code. Different scope/platform costs; endpoints and authorized malicious writers remain risks |

Consequence of “not sure”: keep T1/T2/T3 visible; do not silently choose T1.
Security, recoverability and financial correctness remain primary. A malicious
writer with legitimate keys can author plausible lies within its authority;
cryptography authenticates origin, not whether an expense really happened.

## G3 recovery reachability and failure table

Candidate kit: cryptographically random high-entropy offline secret; authenticated
vault/genesis identifier, recovery-generation identifier, trusted checkpoint/control
anchor, compatibility profile, and protected data-key/authority material. Data
unwrap authority and control-signing authority are purpose-separated. The kit
secret may unlock both, as requested, but is not uploaded raw. A stored wrapped
kit is offline-guessable if protected only by a weak passphrase. Optional
passphrase wrapping does not add entropy to weak user input. No recovery via
email/backend account reset or backend-held decryption key is assumed.

| Event | Required outcome |
|---|---|
| One writer lost, live owner survives | Owner revokes/cuts off writer, rotates epoch and enrolls replacement. Lost device's historical plaintext/key knowledge cannot be erased |
| Owner device lost, writer survives | Writer can use already-held data; cannot promote itself. Offline authority kit or preauthorized successor required to regain original membership control |
| All devices lost, intact current kit + ciphertext backup | Recover exactly the key/checkpoint coverage in kit, rehearse data validation and authority succession; original-vault writing also requires freshness/fork checks |
| All devices and kit/key material lost | **Irrecoverable**, even if server retains ciphertext |
| Kit lost while live owner remains | Generate new recovery generation, rewrap reachable historical keys, revoke old recovery authority through current valid control chain; export/rehearse replacement kit before declaring old kit retired |
| Kit stolen | Treat as compromise of data and owner recovery authority. Live uncontested owner can rotate future data/recovery/authority material; copied old ciphertext remains exposed. Competing valid recovery/control branches stop, never timestamp-select |
| Device replacement/profile clone | New signing/wrapping identity, fresh writer incarnation. No copied outbox/counter silently becomes a second writer; pending intent imported only through guarded recovery |
| Old kit, newer key epoch | Old kit recovers only keys actually retained/wrapped for it. Fresh random epochs must not be derivable from stolen old kit by default; update kit/independent key archive or lose recovery coverage |
| Recovery authority lost but data readable | Export local readable financial facts to a new detached vault is possible; control of original vault remains unavailable without authorized succession |

Alternative A (chosen direction): one offline kit unlocks purpose-separated data
and recovery-authority bundles; convenient all-device rescue, larger theft impact.
Alternative B: separate authority and data secrets; stronger custody separation,
more material to lose. Alternative C: devices only; smallest recovery surface but
all-device key loss is final. Optional passphrase wrapping is an overlay, not a
replacement for availability of kit/ciphertext. No split-secret or threshold
scheme is chosen without specialist review.

A kit anchored at checkpoint C is not proof that C is latest. With all peers lost
and no independent newer witness, recovery can reliably open C and a detached
vault; safe resumption of original membership authority at the latest history
cannot be promised. A recovery successor signature can fork an unseen successor;
see protocol control-fork rules. This qualifies, rather than contradicts, the
owner's chosen authority-recovery goal.

## Candidate key reachability (roles, not a frozen construction)

Each arrow below is an authorized unwrap/use path that the G4 specialist must
realize with a vetted construction; it is not permission to implement homemade
wrapping. No single master key automatically derives all future epochs.

| Material / holder | Can reach | Cannot confer / coverage limits |
|---|---|---|
| Device signing secret, local D/I | Authorship signatures for enrolled financial writer | No data decryption, owner controls, recovery authority or enrollment by itself |
| Device receiving secret, local device | Owner-approved device wrappers for explicitly granted epoch data keys | No signing authority; no epoch not granted by accepted roster/control |
| Live owner control signing secret | Signed roster, closing-head policy, successor and epoch commitments | Not inherently a data key; owner must separately have reader epoch coverage to read facts |
| Epoch data wrapping material, authorized readers | Per-object content keys for that epoch | No device/owner identity, no future independent epoch or kit-authority secret |
| Object content key, approved reader | That authenticated object/chunks only | No general signing or arbitrary other object; nonce/usage safety includes wrappers |
| Random offline kit secret R(g), held offline | Purpose-separated protected epoch-key archive AND recovery-authority bundle of generation g | Not latest-history evidence; cannot unwrap future epochs unless deliberately updated/rewrapped |
| Recovery-authority secret in protected bundle; verifier pinned in control/root policy | Reviewed authority succession transcript under allowed recovery-generation policy | No ordinary writer promotion or claim of latest control; may cause discoverable fork on stolen/stale kit |
| Optional passphrase-derived wrapping key | Protected offline kit package only | No independent authority/entropy guarantee; offline guessing/resource policy required |
| Backend authentication token/server blob/index/log copies | Routing, storage operations, selected metadata and ciphertext | No raw R, epoch/content/device/owner/recovery secrets; server-side unwrap forbidden |

`R(g) → protected data-key archive → covered epoch keys → object keys → facts`.
Separately `R(g) → protected recovery-authority secret → candidate succession`.
The two branches use separate purposes and authorization checks. An enrolled
writer gets only its device keys and granted epoch data material, never R or
recovery-authority secret. A designated owner may also be a writer/reader, but
those are separate grants. Kit recovery creates a new device identity, never
restores a copied original writer signing/counter state.

Kit-required recovery-authority material must be generated in a reviewed form
that can actually be exported into the protected kit; marking that sole secret
non-exportable and then promising an offline copy would be contradictory.
Device signing/receiving keys can be non-exportable because replacements enroll
fresh identities; this capability probe proves only synthetic AES key persistence.
The kit contains or can recover the independent recovery-authority secret, not
an assertion that a non-exportable ordinary device key has magically been backed up.
New recovery generation R(g+1) and independent epoch e+1 are unreachable from a
stolen R(g) unless deliberately wrapped to g; do not do so after compromise.
Historical secrets/objects copied before rotation remain compromised. Future kit
updates must state exact epoch/checkpoint coverage and prove both data and
succession-secret reachability before activation/rehearsal is acknowledged.

## G4 requirements for an independently reviewed construction

These are review obligations, not a custom cipher recipe:

1. **Authenticated envelopes.** An AEAD construction must authenticate full framing
   and ciphertext completeness. Signature/authorship binding must cover encrypted
   content commitment plus vault, identity, epoch, control anchor and semantic
   version. Symmetric group-key possession alone cannot confer owner authority.
2. **Canonical bytes.** Select a reviewed deterministic encoding profile, reject
   duplicate keys, ambiguous integers/Unicode/optional fields, noncanonical bytes,
   unknown mandatory extensions and trailing data. Exact i64/BigInt values must
   remain decimal strings or reviewed integer encoding; never JSON number money.
   Specify canonical arrays as ordered vectors versus sorted sets. Include
   algorithm identifiers, lengths and purpose labels in authenticated framing.
3. **AAD.** Bind format/protocol/semantic profile, vault/genesis, object kind/ID,
   author/incarnation/sequence, predecessor/dependencies/control digest, epoch,
   wrapper context, chunk index/count/final marker and exact declared sizes as
   applicable. Outer routing fields must match authenticated inner values.
   No untrusted timestamp can modify authority, key choice or financial order.
4. **Nonce safety at every layer.** Payload, key wrapping, recovery wrapping and
   chunk AEAD each need independent uniqueness/usage-budget analysis. Epoch keys
   must not be naively reused directly for all payload encryption. A sealing job
   must reserve irreversible key/nonce use before invocation, persist exact sealed
   bytes before send, and retry those bytes. Crash-uncertain sealing burns its
   reservation; regenerate a fresh object key/context, never reuse for new text.
   Cloned/rolled-back profiles require new writer incarnation or a construction
   proven safe under that model. Local counters alone do not survive rollback.
5. **Purpose separation/hierarchy.** Separate device signing, device receiving,
   owner controls, recovery authority, per-epoch data wrapping, per-object data,
   backup-only wrapping and passphrase unlock domains. Specify a reachability
   graph, allowed key usages, salts/labels and key rotation scope. An offline
   recovery secret may unlock protected owner material only via the reviewed kit
   path. Backend auth tokens, AI credentials and device identity keys are not
   interchangeable. No guarantee of JS heap/key secure erasure.
6. **Wrappers.** Bind receiver/purpose/epoch/object commitment, authorized
   membership, expiry/cutoff context and suite; distinguish data recovery from
   authority succession. Changing a passphrase wrapper does not revoke an already
   copied kit or old DEK. Independent backups require retained decrypting material.
7. **KDF.** Compare vetted Argon2id implementations/profiles with browser-native
   PBKDF2 compatibility; review strength tradeoffs, bounded memory/work inputs,
   worker cancellation/deadline/late-response fencing and target Android latency.
   HKDF is for high-entropy key separation, not password hardening. No numeric
   production profile copied from earlier planning; malicious parameters rejected
   before allocation. No server rate limit stops offline password guessing.
8. **Resource/chunk bounds.** Freeze parser depth, counts, dependency/DAG limits,
   byte sizes, chunk sequence/completeness, key usage budgets and memory limits
   only after measurements. The existing 100 MiB logical backup input limit is a
   source fact, not a safe encrypted or streaming budget. Stage complete
   authenticated objects off the financial DB; stop on quota exhaustion.
9. **Negotiation.** Suites/versions are explicit authenticated choices under the
   vault profile and trusted control upgrades. No algorithm trial/fallback after
   auth failure. Old clients preserve opaque input/outbox, become read-only or
   quarantine rather than parse-and-reexport newer semantic data lossily.
10. **Vectors/review.** Require published primitive vectors, cross-implementation
    canonical/envelope vectors, malformed/negative vectors, AAD/substitution and
    restart/clone/wrapper/chunk vectors plus specialist composition review. Local
    encrypt/decrypt round trips are capability evidence only.

| Approach to evaluate | Benefit | Unclosed obligation |
|---|---|---|
| Native WebCrypto primitives | Existing browser APIs, restricted CryptoKey usages, structured clone capability measured locally | APIs are low-level; no native complete vault/HPKE/journal protocol. Composition, key storage and crash safety require review |
| Maintained RFC 9180 HPKE library for device wrapping | Standard public-key encryption construction and vectors | Base mode alone does not authorize a sender. Browser implementation/dependency/suite compatibility and control binding need review |
| Reviewed library envelope/streaming AEAD | Can supply established chunk/framing handling | Audit exact library/version/browser support, nonce/limits and message-signature composition; streaming decrypt must not stream unverified facts into SQL |

Canonical JCS (RFC 8785) and deterministic CBOR (RFC 8949) are candidates only;
JCS integer constraints require exact-string money, CBOR needs a single pinned
profile and duplicate-key rejection. No production library added or suite frozen.

## Primary research and verification boundary

Consulted 2026-10-03: [stable WebCrypto recommendation](https://www.w3.org/TR/2017/REC-WebCryptoAPI-20170126/)
(key usages/structured cloning/security limits),
[WebCrypto Level 2 draft](https://www.w3.org/TR/webcrypto/) (draft status, not a
support guarantee), [HPKE RFC 9180](https://www.rfc-editor.org/rfc/rfc9180),
[Argon2 RFC 9106](https://www.rfc-editor.org/rfc/rfc9106),
[JCS RFC 8785](https://www.rfc-editor.org/rfc/rfc8785),
[CBOR RFC 8949](https://www.rfc-editor.org/rfc/rfc8949),
[Storage Standard](https://storage.spec.whatwg.org/),
[File System Standard](https://fs.spec.whatwg.org/),
[Chrome lifecycle guidance](https://developer.chrome.com/docs/web-platform/page-lifecycle-api),
[SQLite WASM persistence](https://sqlite.org/wasm/doc/trunk/persistence.md).
Standards do not certify our construction. No KDF benchmark, provider evaluation,
production application test rerun or live-service check is claimed.

## Exact owner decisions still required

- G1: choose T1, T2 or T3, accepting its trust boundary. “Not sure” stays blocked.
- G2: approve deployment origin continuity and a tested Chrome version/Android/OS
  floor after installed-PWA measurements; foreground retry only is proposed.
- G3: approve offline custody/rehearsal and kit-update policy: rotation cannot be
  called fully recoverable until the replacement kit decrypts the covered epochs.
- G5: accept named signed cutoff heads and conservative closure of each old epoch;
  first closing policy is pinned per verified branch, later widening rejected, and
  conflicting fork policies block admission pending reviewed reconciliation;
  unanchored late offline work from revoked **or surviving old-epoch** devices is quarantined, with explicit owner-reviewed forward recovery. Accept
  that a new/all-device-recovered client cannot prove an unseen latest tail.
- G6: approve goal tie ordering, explicit synchronized scenario ordering/selection
  and legacy order capture; approve conservative whole-aggregate conflicts,
  provisional accepted views, and guarded import undo/duplicate handling.
- G6: approve explicit handling of legacy invalid-calendar contributions, stale
  provenance and foreign-currency goal/scenario reader failures; no silent
  correction, FX or loss during transition.
- G6: choose how supported edits of import-owned transactions relate to immutable
  batch receipts and legacy backup validation. Current code has contradictory
  acceptance boundaries; choosing one is a product/compatibility decision.

No unanswered decision is treated as approval. Specialists must additionally
review G3–G6 construction/proofs. **Phase 1 requires separate authorization even
if all Phase 0 gates later close.** The owner subsequently authorized committing
and pushing this documentation package; that authorization does not open Phase 1.
