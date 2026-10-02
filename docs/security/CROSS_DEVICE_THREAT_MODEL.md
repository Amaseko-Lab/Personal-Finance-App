# Cross-device threat model

## Executive summary

The target is confidential remote storage with offline financial correctness,
not immunity to compromised endpoints or publishers. Keep the local Store and
domain authorities; authenticate encrypted logical changes and membership, retain
local freshness anchors, quarantine conflicts, and keep recoverable independent
backups. A hostile server can still deny service or hide an unseen fork. All
controls below are **proposed**, except those explicitly tied to current source.

## Scope and assumptions

Baseline: `c5fc2618d239c931c301550dbfe85a1bfac7a910`, version 1.0.0,
schema 8 / backup 4. See [source review](SYNC_SECURITY_REVIEW.md).
One owner and own devices was confirmed. Cloud provider, browser/device matrix,
recovery custody, local encryption and freshness guarantees remain open.
Home server is sometimes off; no public exposure. Planning only; no household
sharing, bank aggregation, authentication implementation or unrelated repair.

## System model

### Primary components

Current: Vite/React shell → feature commands → domain factories/Store → dedicated
SQLite-WASM worker → OPFS. Service worker caches executable shell, not financial
facts. Local JSON backups cross a file boundary. Optional Claude has a distinct
plaintext network boundary. Future: vault/key manager, membership authority,
logical journal/apply coordinator and ciphertext transport. None currently exists.

### Data flows and trust boundaries

| Edge | Data / channel | Existing guarantees and required future controls |
|---|---|---|
| File/user → UI/domain | Statements, backup, edits; file APIs/React | Size caps, text rendering, parsing/domain validation; encrypted files also need bounded pre-decrypt headers |
| Commands → Store → worker | Domain facts; owned repositories then worker RPC | Local typed/domain/SQL constraints and root gate; sync must never forward remote SQL or treat worker as a security enclave |
| Browser → OS/profile | Plain OPFS, session/local storage | Origin/OS protections only; no vault-at-rest encryption today |
| Publisher/build → browser/SW | Executable JS/WASM via HTTPS, shell cache | CSP, precache, update prompt; trusted publisher can replace code and controls |
| Browser → Claude | API key, aggregate slice, user question/history via HTTPS | Explicit provider/key/consent; no write authority; separate from E2EE sync |
| Trusted device → new device | Public device keys, enrollment proof, wrapped epoch material | Proposed verified ceremony, independent confirmation, bounded one-time invitation; authentication alone insufficient |
| Browser → blob service | Ciphertext, opaque routing, session via TLS | Proposed backend ACL/rate/size checks, device signatures and membership verification on clients; backend is untrusted for plaintext/integrity/freshness |
| Browser → home service | Same ciphertext via HTTPS over tailnet | Tailscale network access plus app auth/E2EE; not an availability or cryptographic authority |
| Devices ↔ recovery/backup | Wrapped secret/checkpoint and offline files | Proposed high-entropy material, authenticated envelopes, independent copies; file custody outside browser |

#### Diagram

```mermaid
flowchart LR
  subgraph Endpoint["Trusted endpoint while uncompromised"]
    UI["UI and domain"] --> ST["Owned Store transaction"]
    ST --> DB["SQLite worker and OPFS"]
    ST --> VA["Proposed vault and journal"]
  end
  PUB["Trusted code publisher"] --> UI
  SW["Shell service worker"] --> UI
  FILE["Untrusted import or backup"] --> UI
  VA --> CLOUD["Untrusted managed ciphertext storage"]
  VA --> HOME["Untrusted home ciphertext storage"]
  VA --> NEW["Enrollment and recovery"]
  UI --> AI["Optional plaintext AI provider"]
```

## Assets and security objectives

| Asset | Why it matters | Objective |
|---|---|---|
| Transactions, memo/payee text, import provenance | Reveals purchases, identity, bank sources; duplicate/undo errors change finances | Confidentiality, integrity, authenticity |
| Balances, account/institution names, categories | Reveals resources and financial relationships | Encrypt facts/names; derive balances locally; never send plaintext identifiers |
| Budgets, goals and contributions | Spending intent and savings progress; coupling errors double-count | Confidentiality and exact, validated facts |
| Holdings, dated prices, cost basis, asset classes | Portfolio and wealth | Confidentiality, exact scales, atomic dependencies |
| Plans/scenarios/events | Future income, retirement and personal intentions | Confidentiality, whole-scenario integrity; separate assumptions from history |
| Assistant facts, questions/history, API key and consent | Financial details and network capability | Facts remain encrypted if stored; current conversation not persisted; key/consent never sync |
| Backups, journals, tombstones, conflicts | Full history, including deleted facts; recovery | Encryption, authentication, independent retention; explicit deletion policy |
| Vault/device/recovery keys; membership | Decryption and authority to change state | Secrecy, authenticated enrollment, epoch separation, recoverability |
| Sequence/frontier/checkpoint/format | Prevent silent replay, rollback, partial state or downgrade | Integrity/authenticity; freshness relative to trusted anchors |
| Executable shell/dependencies | Can access all unlocked data | Release/publisher integrity; provenance and isolated operational credentials |
| Metadata / durable local copies | Reveals use patterns; eviction/deletion loses work | Minimize disclosure; local-first availability and recovery |

Authentication proves an account/session to a transport. Authorization limits
that account's namespace and devices' write rights. Encryption hides plaintext.
AEAD integrity rejects modified ciphertext, but shared-key AEAD does not identify
which device authored it. Signatures plus trusted membership provide device
authenticity. Device trust is an enrollment/revocation policy. Recovery restores
keys and data; login/password reset must not silently grant vault access.
Availability is bounded by endpoints/storage; freshness is bounded by independent
knowledge. None substitutes for another.

## Attacker model

### Capabilities

Assume attacker can copy all managed/home ciphertext, steal transport tokens,
maliciously omit/reorder/replay/corrupt/fork server responses, copy browser files,
steal locked or unlocked devices, install privileged extensions/malware, or serve
malicious application updates through a compromised publisher/supply chain.
Different cases are separated; they need not occur together.

### Non-capabilities

A storage-only attacker without keys or publisher control cannot defeat approved
AEAD by assumption. A token-only attacker is not an enrolled signing device. An
ordinary public web visitor cannot directly read another origin's OPFS or reach
a private tailnet endpoint. A locked device is not assumed to have hardware vault
isolation: OS lock quality and current plaintext OPFS determine exposure.

## Entry points and attack surfaces

| Surface | How reached | Boundary | Notes / evidence |
|---|---|---|---|
| Imports/backups | User selects potentially hostile file | External data → parser | `src/import/limits.ts`, `src/store/backup.ts`, data-management hook |
| Remote envelopes/control records | Transport fetch | Remote → decrypt/validate/apply | Future; bounded input, authenticated header, membership and domain checks required |
| Enrollment/recovery | QR, file or typed secret | Untrusted candidate → vault | Future; key substitution and offline guesses |
| Session/routing | Login/renew/delete | Account → transport ACL | Future; server must enforce namespaces even though contents opaque |
| Executable update/cache | Publisher/dependency/SW | Code delivery → endpoint | `headers.ts`, SW template, Vite plugin, lockfile |
| Worker RPC | Same app worker reference | App → local DB | `worker-client.ts`, `db.worker.js`; never expose network RPC to SQL |
| AI/session preferences | Opt-in page and storage | Local → AI/origin script | `claude.ts`, `useAssistant.ts`; question/history is plaintext too |
| Local profile/OS/export | Storage access | Device → copied material | `factory.ts`, `backup.ts`, `download.ts`; currently unencrypted |
| Debug links | Loopback browser navigation | URL → local destructive commands | `seed-hosts.ts`, spike harness; no repair in this run |

## Top abuse paths

1. Copy remote data → identify login/vault and traffic patterns → attempt to guess
   passphrase against a wrapped key → decrypt entire history if passphrase weak.
2. Steal account token → overwrite/delete blobs or invite unauthorized device →
   ACL alone accepts it → data loss or disclosure if enrollment trusts login.
3. Return old valid signed checkpoint → no retained anchor on recovered device →
   accepted old balances appear current, despite valid encryption.
4. Deliver two concurrent changes in opposite orders → naive last-write-wins or
   SQL upsert → transfer/split/provenance becomes invalid or one intent disappears.
5. Hide a new member/revocation → old device signs more changes → client trusts
   obsolete membership → unauthorised future writes or false revocation claims.
6. Restore old local backup → exporter treats missing rows as live deletions →
   other devices lose newer history. Avoid by new vault/fork restore default.
7. Publish malicious same-origin JS/SW → prompt legitimate unlock → use key or
   plaintext store → upload through allowed origin or AI endpoint.
8. Copy browser profile → read current plaintext OPFS and cached unlocked/wrapped
   key material → local financial exposure without attacking remote encryption.
9. Delete managed data while home server is off → both replicas inherit deletion
   or same credential controls backups → discover there is no independent recovery.

## Threat model table

Likelihood is qualitative for this personal app, not a measured frequency.
Impacts assume real financial data. Controls marked proposed are not deployed.

| ID | Source / prerequisite | Action / impact / assets | Existing controls | Gap / mitigation / detection | Likelihood | Impact severity | Priority |
|---|---|---|---|---|---|---|
| TM-001 | Storage compromise; full remote copy | Read payload or guess weak key wrapper; all facts/backups | Local-only today | Proposed high-entropy keys, reviewed AEAD, optional calibrated KDF; no server key. Monitor recovery attempts but offline guesses unobservable | medium: storage copies credible | high: entire vault | high |
| TM-002 | Malicious service; controls delivery | Replay/rollback/fork/omit valid records; stale or incomplete finances | No remote boundary today | Signed chains/frontiers and persistent anchors; peer comparison; missing dependencies stall. New client/hidden tail limit explicit. Show incomplete/last witnessed status | medium: primary hostile-service case | high: financial misstatement | high |
| TM-003 | Token stolen; no encryption/signing keys | Read ciphertext metadata, delete/flood, tamper ACL; availability loss | No login today | Scoped short-lived transport authority, namespace ACL, separate deletion/recovery; client rejects unsigned changes. Audit uploads/deletes without plaintext | medium: token theft plausible | high: data loss, not automatic plaintext | high |
| TM-004 | Unlocked stolen device, XSS, extension or malware | Read plaintext/use keys/sign valid harmful changes | React escaping, CSP | Local lock policy, OS hygiene, limited key use; browser cannot protect against privileged endpoint. Detect enrollment/key use changes, cannot undo copied data | medium: endpoint risk credible | high: full local/remote access | high |
| TM-005 | Locked stolen device/profile/DB/key copy | Read OPFS; guess locally wrapped key | OS/profile access control only | Separate local-at-rest gate; wrapped secrets and lock lifecycle do not encrypt OPFS by themselves. No hardware-isolation claim | medium: plaintext copied files accessible | high: financial history | high |
| TM-006 | Enrollment MITM or compromised auth | Substitute public key/recovery path; impersonate device | None yet | Trusted-device verification, authenticated invitation and owner membership authorization; reject account-reset vault grants. Show/verify device fingerprint | medium: enrollment exposed to service | high: vault takeover | high |
| TM-007 | Lost/revoked device with copied old keys | Read old ciphertext/write from stale epoch; revocation understated | None yet | New independent epoch keys and new authorized roster; freeze stale-device submissions pending review; cryptographic cutoff and peer witnessing. Old confidentiality irrecoverable | medium: loss is normal lifecycle | high: old history/future integrity | high |
| TM-008 | Malformed envelope/KDF/huge input | Allocation/parse exhaustion, downgrade, cross-vault substitution, nonce reuse | File size caps, exact factories | Proposed pre-auth bounds, canonical encodings/AAD, suite allowlist, purpose/epoch binding, replay IDs, nonce budgets and clone/reset rules. Count reject reasons | medium: remote input attacker-controlled | high: DoS or confidentiality failure | high |
| TM-009 | Concurrent edits, restore, stale schema | Partial transfer/split or silent loss/duplicate imports | Owned transactions, pair APIs, backup validation | Proposed atomic journal units, explicit deterministic conflicts, full candidate-state validation, compatibility quarantine, detached restore; inspect invariant failures | high: offline concurrency expected | high: financial corruption | high |
| TM-010 | Publisher/build dependency compromise | Serve legitimate-origin hostile JS/SW; exfiltrate/unlock | CSP, self-hosting, update mediation | Publisher isolation, restricted releases, provenance/independent artifacts; packaged signed client gate for stronger threat. Detect unexpected releases; CSP not proof | medium: lower frequency, decisive capability | high: all unlocked assets | high |
| TM-011 | Storage deletion/eviction/server loss | Loss of ciphertext or only keys, stalled sync | Persistence request, local backup, offline shell | Independent encrypted backups + recovery key; retention separated from sync deletion; test restore from each copy. Report local pending and last verified backup | medium: home off/eviction credible | high: unrecoverable loss | high |
| TM-012 | Provider/observer; valid encrypted traffic | Correlate identity/IP/devices/counts/sizes/timing; infer activity | No sync today | Opaque IDs, encrypt types/entity IDs/times, batch/pad within limits; avoid zero-knowledge claim. Audit metadata inventory | high: ordinary service observation | medium: indirect financial inference | medium |

## Criticality calibration

Critical: deterministic mass key disclosure in chosen design (e.g. raw vault key
beside ciphertext); backend-controlled enrollment yielding keys; accepting
untrusted remote SQL. These are disqualifying candidate designs, not findings in
the current local app.

High: copied unlocked profile exposes the vault; authenticated rollback misstates
balances; concurrent transfer merge breaks net zero. Medium: metadata identifies
financial activity; bounded corrupt blob blocks one sync; auth outage delays
delivery with durable local work. Low: a rejected duplicate without effect;
non-sensitive theme disclosure; a historical doc inconsistency when source is clear.

## Focus paths for security review

| Path | Why / related threats |
|---|---|
| `src/store/store.ts`, `repositories.ts` | Preserve owned atomicity and guards; TM-009 |
| `src/persistence/transaction-ownership.ts` | Never mix independent local/remote transactions; TM-009 |
| `src/store/backup.ts` | Coherent capture, untrusted decode, detached restore; TM-002/008/009/011 |
| `src/store/import-repository.ts`, `src/import/` | Uniqueness/provenance/undo conflicts; TM-009 |
| `src/store/plan-repository.ts`, `src/domain/` | Atomic aggregate and exact invariants; TM-009 |
| `src/persistence/browser/`, `src/store/factory.ts`, `capability.ts` | Lifecycle, profile exposure and durability; TM-004/005/011 |
| `src/persistence/schema.ts`, `migrations.ts` | Constraints and stale-client compatibility; TM-009 |
| `src/security/headers.ts`, `vercel.json` | New transport/camera policy reviewed narrowly; TM-004/010 |
| `src/pwa/`, `src/app/pwa/` | Update/executable trust and single DB owner; TM-010 |
| `src/app/assistant/` | Existing deliberate plaintext exception; TM-004/010/012 |
| `package-lock.json`, `vite.config.ts`, build/release config | Dependency/artifact/publisher compromise; TM-010 |

## Notes on use

Covered file, URL/debug, local storage/RPC, publisher/SW, assistant, future remote,
enrollment and recovery entry points. Each boundary maps to threats above. Runtime
data paths are separate from build/release and developer harnesses. Confirmed
single-owner context is reflected; other uncertainties remain decision gates.
Monitoring must not log financial plaintext, keys, recovery secrets or full tokens.
For cryptographic research sources see the source review. Revisit this model when
the protocol, browser matrix, transport or recovery policy changes.
