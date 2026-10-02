# Secure sync architecture options

Status: planning candidates. Baseline and research sources in
[security review](SYNC_SECURITY_REVIEW.md). No provider, interface, library or
cryptographic format selected. All diagrams show future boundaries, not deployed
services. Shared key/conflict requirements are in [key management](E2EE_KEY_MANAGEMENT.md)
and [conflict model](SYNC_CONFLICT_MODEL.md).

## Security properties before algorithm/provider

Required: ciphertext-only remote financial payloads including names, provenance,
plans and historical deletes; authenticated vault/purpose/version/epoch; trusted
membership and device authorship; exact validated atomic financial changes;
offline durable local writes; honest stale/incomplete/conflict status; independent
recoverability. Untrusted remote storage must not receive decryption material.

Limits: endpoint/publisher compromise defeats unlocked browser secrecy; metadata
persists; malicious storage can withhold unseen data/deny service; revocation
does not retract copied plaintext/keys; loss of all keys and recovery paths means
intentional unrecoverability. Availability and strongest freshness cannot both
depend on a periodically powered-off home server without limiting sync.

## Option A — managed ciphertext mailbox plus local logical replicas

```mermaid
flowchart LR
  A["Laptop Store and vault"] --> C["Managed ciphertext mailbox"]
  C --> A
  B["Phone Store and vault"] --> C
  C --> B
  O["Owner membership authority"] --> A
  O --> B
  A --> R["Independent encrypted backup"]
```

| Dimension | Design |
|---|---|
| Trust boundaries | Endpoints own plaintext/keys/validation; mailbox authenticates namespace access and stores opaque bytes; separate static publisher remains trusted for executable code |
| Security properties | Remote copy alone cannot decrypt; client detects tampering, unauthorized author and remembered rollback; no proof of unseen-tail completeness |
| Key model | Epoch/object encryption, authorized device signatures, owner control chain, separate recovery; wrappers remotely stored only in protected form |
| Sync model | Immutable encrypted logical groups + authenticated checkpoint/frontier; deterministic revisions/conflicts; no raw DB upload |
| Backend | Scoped auth, opaque append/list/fetch, immutable object IDs, conditional frontier hints, quota, retention/delete and operational logs |
| Offline | Full local financial operation; durable outbox; retry while foreground/unlocked; auth/server outage delays replication only |
| Recovery | Surviving device or offline key + available ciphertext; independent backup for datastore disappearance; freshness unverified without current witness |
| Home compatibility | Same objects can later mirror to home or replace transport; no home dependency |
| Main attacks | Token deletion/flooding, namespace bugs, stale/forked delivery, weak recovery wrapper, malicious web update |
| Implementation / operations | High client protocol/key/conflict complexity; low–medium service operations but abuse/retention/auth still needed |
| Migration impact | Keep facts/schema authority; future journal/revisions/control metadata migrations and sync-aware restore; legacy backups remain local input |
| Advantages | Common always-reachable mailbox, convenient phone sync, provider migration plausible |
| Disadvantages | Provider metadata exposure, identity/hosting costs, web publisher remains trusted; not inherently zero knowledge |
| Open questions | Backend class, deletion authority, witness/fork policy, mobile/browser matrix, key recovery and retention |

## Option B — home ciphertext mailbox through Tailscale

```mermaid
flowchart LR
  A["Laptop Store and vault"] --> T["Private tailnet HTTPS boundary"]
  B["Phone Store and vault"] --> T
  T --> H["Home ciphertext mailbox"]
  H --> T
  T --> A
  T --> B
  A --> R["Independent encrypted backup"]
```

| Dimension | Design |
|---|---|
| Trust boundaries | OS Tailscale client/network access, private application HTTPS/auth, home filesystem; home server still untrusted for payload and freshness; publisher separate |
| Security properties | Same application-layer E2EE and signed changes as A plus reduced public service exposure; tailnet membership is not vault enrollment |
| Key model | Same epoch/device/recovery hierarchy; server never decrypts; no root secret on home server |
| Sync model | Same logical groups/revisions/checkpoints; power-off means queue locally; no server timestamp authority |
| Backend | Minimal private mailbox with A's object/conditional/retention semantics; strict tailnet grants and app namespace/token scope; HTTPS/cert and restart-safe durable storage |
| Offline | Local app remains usable when server or Tailscale is unavailable. Cross-device catch-up requires server online or separate manual transfer; peers cannot receive each other's unseen changes through an offline mailbox |
| Recovery | Keys + local encrypted backups/surviving peers; optional home copy. Loss of server with all clients lost needs independent copy |
| Home compatibility | Native fit; no port-forwarding/Funnel/public exposure proposed |
| Main attacks | Compromised tailnet device, home admin/ransomware, credential reuse, disk/power loss, stale server, malicious publisher |
| Implementation / operations | Same high client complexity as A; medium–high owner operations for server/cert/updates/disk backup and outage monitoring |
| Migration impact | Same future client metadata; private endpoint, CORS/CSP policy and device setup, no financial-engine replacement |
| Advantages | Owner-controlled location/retention, less public backend exposure, no always-on cloud requirement |
| Disadvantages | Catch-up unavailable while off; mobile must reach tailnet; home maintenance and possible single-copy loss; network privacy not storage confidentiality |
| Open questions | Actual tailnet policy/server runtime, uptime expectations, HTTPS/CORS/mobile behavior, backup location and independent authority |

## Option C — transport-independent protocol with managed delivery and home redundancy

```mermaid
flowchart LR
  A["Device Store keys and journal"] --> P["Sealed immutable protocol objects"]
  P --> C["Managed transport"]
  P --> H["Private home transport"]
  C --> V["Client verify and apply"]
  H --> V
  V --> A
  P --> R["Versioned independent backup"]
```

| Dimension | Design |
|---|---|
| Trust boundaries | Cryptographic object identity independent of endpoint locator/auth; each transport untrusted; client reconciles authenticated histories; publisher remains trusted |
| Security properties | Same payload/authenticity controls as A/B; redundancy tolerates one disappearance but does not automatically solve equivocation, rollback or correlated deletion |
| Key model | Same objects/epochs on both transports; no additional transport-specific decryption keys; separate namespace credentials and backup authority |
| Sync model | Client unions **verified** immutable objects by authenticated identity/digest, checks dependencies/conflicts/epochs; never chooses newest backend timestamp or blindly trusts one list |
| Backend | A/B adapters satisfy measured capability contract. No generic `SyncTransport` TypeScript interface frozen before size/list/CAS/auth behavior validated |
| Offline | Local edits work; managed delivery can proceed with home off. Home-only selected mode waits for home; don't silently enable cloud as failover without explicit consent |
| Recovery | Independent home snapshot can rebuild cloud under owner authorization; peers validate root/coverage/epoch. A stale home checkpoint must not roll live clients back |
| Home compatibility | Exact sealed bytes can be mirrored; initially home read/append redundancy, not authority for membership/revocation/conflict winner |
| Main attacks | Mixed-epoch mirror rollback, delete propagation, partial replica union hiding forks, credential overlap, two-provider metadata correlation, publisher compromise |
| Implementation / operations | Very high if two writable replicas launched together; staged single active delivery + separate backup reduces early complexity; operations medium–high |
| Migration impact | Same client journal/membership work plus locators/replica receipts; migration moves authenticated objects and verifies coverage, not re-import financial IDs |
| Advantages | Provider portability, availability with home off, owner-controlled backup copy, later managed-free operation possible |
| Disadvantages | Two transports multiply validation/retention/error paths; mirrored deletes aren't backup; no automatic globally authoritative head |
| Open questions | Mirror/GC/deletion policy, replica receipt meaning, independent credential custody, minimum witness policy, transport capability conformance |

## Option D — encrypted snapshot handoff with explicit single-writer workflow

```mermaid
flowchart LR
  A["Active writer Store and vault"] --> S["Authenticated logical snapshot"]
  S --> R["Encrypted file or opaque storage"]
  R --> B["Reader or explicit handoff device"]
  B --> F["Offline fork requiring manual review"]
```

| Dimension | Design |
|---|---|
| Trust boundaries | Devices hold keys; files/remote objects untrusted; explicit owner accepts writer handoff; publisher risk unchanged |
| Security properties | Same storage confidentiality if reviewed envelope; smaller mutation protocol; no concurrent-edit automatic merge and no latest-state proof from one service |
| Key model | Snapshot DEK, epoch/recovery wrappers, authorized snapshot signer; writer ownership signed/pinned, not server lease alone |
| Sync model | Logical versioned snapshots with expected predecessor. Import to empty/detached replica or deliberate handoff; concurrent offline edits remain separate forks, never overwritten |
| Backend | Versioned opaque object storage/file movement and conditional head hint; can be no server; limits/retention/recovery still matter |
| Offline | All devices can read their copies; only designated writer may publish automatic successor. Other offline edits become explicit local forks; a server lease cannot enforce offline single-writer certainty |
| Recovery | Independent encrypted file + key restores detached vault; ownership recovery explicit; stale file clearly labelled |
| Home compatibility | Home file/object storage optional, suitable backup redundancy |
| Main attacks | False latest snapshot, writer clone, malicious handoff, full replacement data loss, weak wrapping or publisher |
| Implementation / operations | Low–medium versus multi-writer protocol; no server option low operations; correct capture/keys still substantial |
| Migration impact | Coherent logical capture and sync-aware restore required; less journal/conflict machinery initially; no physical file merge |
| Advantages | Materially safer interim step; easy independent backup; simpler review/test surface |
| Disadvantages | Does not fulfill automatic multi-device offline-write reconciliation; large snapshots/bandwidth, explicit workflow restrictions |
| Open questions | Whether owner accepts single-writer interim behavior; coherent capture and handoff semantics; growth/retention limits |

### Stronger client delivery option

If resisting a compromised web publisher is part of the goal, evaluate a packaged,
independently signed client with reviewed update trust and platform key storage
before browser sync. This changes distribution/operations and needs evidence;
it is not a suggestion to package the current app now. It can still use C's
protocol and existing domain engine. A malicious trusted native update or malware
can still defeat it; the improvement is a separately enforced delivery/key
boundary, not absolute endpoint secrecy. Browser-only E2EE is suitable for the
stated **remote datastore alone** goal if endpoint/publisher trust is accepted.

## Protocol-derived backend requirements

These are capability requirements, not vendor endorsements. Check exact API and
deployment behavior at later procurement time; no vendor product was selected or
benchmarked here.

| Requirement | Why / minimized trust |
|---|---|
| Auth + server-side namespace authorization | Token can list/upload only intended vault namespace; ciphertext doesn't eliminate ACL needs. Login must not authorize device keys |
| Opaque immutable put/get and conflict-on-different-bytes | Stable object IDs, idempotent retry; retain authored bytes. Malicious violation still detected client-side |
| Append/discovery and cursor pagination | Find change/control objects with bounded pages; cursor is hint, incomplete list never considered proof of completeness |
| Conditional head/revision update or small index service | Efficient normal race detection; AEAD/signatures/revisions remain correctness authority |
| Atomic publish references / staged object completion | No checkpoint points to partial upload; immutable dependencies uploaded before activation. Clients verify full manifest anyway |
| Explicit blob/page/count/quota limits | Preflight/chunk/reject safely; bounded client staging/parser/KDF costs and server rate limiting |
| Retention/versioning/deletion policy | Independent backups/version history survive valid sync deletes; delete capability separate, documented erasure limits |
| TLS, scoped CORS, compatible auth | HTTPS on public and private endpoints; exact app origin, credentials only to selected endpoint; no generic arbitrary fetch proxy |
| Availability/durable writes/restart behavior | Queue locally, honest pending state. ACK does not replace independent backup or peer witness |
| Multi-region behavior | Measure consistency/CAS/list semantics; never use server clocks or region order for financial conflict wins |
| Minimal auditability | Namespace authorization, deletion, rejected upload/size, operational errors; no plaintext/key/token logs |
| Exit/export portability | Copy sealed objects plus authenticated control/checkpoint histories; verify recovered coverage before removing old target |

Plausible classes: (1) versioned object store plus small authenticated index/append
service; (2) managed transactional database used solely as a ciphertext mailbox
and cursor index; (3) minimal self-hosted durable blob/change service behind
Tailscale. Browser-direct object-store signing and auth design need scoped
credentials; never ship administrative provider keys in client bundles. A database
that depends on plaintext querying cannot serve this protocol without weakening
the goal. Object storage alone may lack convenient append/discovery/atomic heads;
SQL transactions on ciphertext simplify those logistics, not financial validation.

## Tailscale findings and browser integration gates

Tailscale encrypts the device-to-device network path using WireGuard; it does not
encrypt a file after the destination endpoint receives it. Keep application E2EE
and device membership independent of tailnet identity. Tailnet ACL/grants reduce
who can reach the service; Tailnet Lock can strengthen node-key admission against
coordination-plane compromise, with its own signing/recovery obligations.
[Encryption](https://tailscale.com/docs/concepts/tailscale-encryption),
[Tailnet Lock](https://tailscale.com/docs/features/tailnet-lock).

Initial home model: devices run normal Tailscale clients, connect via private
HTTPS name, no public port or Funnel. Current public-hosted PWA fetching home
endpoint needs strict CORS/CSP, credential scoping, reachable DNS/cert, browser
private-network permission behavior and mobile VPN/background tests. Present CSP
permits only self + Anthropic, so home/cloud destinations need deliberate later
policy changes. Hosting the shell at a different home origin creates a **different
OPFS/key identity**, not seamless access to the public origin's vault; enroll/migrate
explicitly and do not duplicate origins accidentally.

Tailscale HTTPS names used for issued public certificates appear in Certificate
Transparency; choose neutral names and account for that metadata. HTTPS is needed
for browser policies even though network path is encrypted. No live certificate
or tailnet behavior was checked. [Certificate documentation](https://tailscale.com/docs/how-to/set-up-https-certificates).

Server offline: existing device continues local use and queues work. A new/empty
device cannot fetch absent data. Both managed + home can coexist if object formats
and authenticated identity agree, but home mirror should initially be backup
redundancy without membership/head authority. Do not mirror destructive deletes
into the only historical backup. Compaction requires current coverage proof, not
"home was online once." Tailscale does not remove enrollment/recovery/rotation
requirements or prevent a home administrator copying ciphertext.

## Metadata budget

| Metadata | Reasonable minimization / remaining exposure |
|---|---|
| User identity/payment/login | Backend may know account; pseudonymous namespace reduces financial association but not identity provider/billing exposure |
| Vault/device count and relationships | Opaque routing IDs; keep actual roster encrypted where feasible. Tokens/connections still reveal some devices/association |
| Entity IDs/types, names, dates, provenance | Encrypt semantic fields; random storage IDs and encrypted manifests; no plaintext table/category paths or filenames |
| Record/object counts | Batch groups/checkpoints; objects not one-to-one records. Counts and growth still leak coarse scale |
| Ciphertext lengths | Bounded padding buckets and batched objects reduce precision; full padding/cover traffic costly, exact size still visible if not padded |
| Update frequency/timestamps | Batch foreground sync; encrypt financial dates. Provider sees arrivals and outages; do not claim it cannot infer activity |
| IP/network information | Service/identity layer and tailnet control observe metadata; TLS/E2EE does not hide endpoints. Home lowers managed payload visibility, not universal anonymity |
| Epoch/control/retention behavior | Some routing/version metadata required; bound minimal headers; rotations/backup growth can correlate lifecycle |

No zero-knowledge marketing claim. Payload confidentiality against datastore
compromise is narrower and demonstrable. Backup filename/manifest/log minimization
must follow the same policy as change payloads; payees/memos/plans/assistant facts
are sensitive even when not monetary amounts.

## Browser/PWA feasibility and limits

Web Crypto and workers are plausible foundations; actual target browser support,
Argon2 WASM cost, recipient/signature suite and PRF interoperability remain untested.
Origin-private storage prevents ordinary other websites reading data, not OS
malware/extensions/compromised origin. Current local database is plaintext; wrapping
a key or adding an app lock does not make OPFS encrypted. Private/incognito storage
and eviction are durability risks; never silently replace a failed OPFS store with
memory. Changing origins/browser profiles needs explicit enrollment/recovery.

Service-worker precache supports offline executable availability and user-mediated
updates reduce interruption. It is not publisher pinning: malicious SW/JS can
capture next unlock, use a non-extractable key, manipulate financial intent or
exfiltrate via allowed endpoints. CSP reduces injection and forbids foreign scripts,
but trusts own-origin updates and still allows own-origin and deliberate AI
connections. `wasm-unsafe-eval` is for compilation, not equivalent to general JS
eval. Browser updates and device/browser backup policies are outside app control.
Foreground sync only initially; do not promise immediate phone sync after network
returns if app is suspended. Persistent storage is a request, not a guarantee.

## Recommended direction and evidence still needed

Recommend **C as protocol direction**, implemented first with **one** delivery
transport, optional home as independent encrypted backup, and encrypted backups
as the first smaller security stage. A versus B for first transport is an owner
availability/operations decision, not a cryptographic one. Always-on managed
delivery best fits catch-up while home is off; home-only fits managed-free storage
if delayed catch-up is accepted. No default cloud activation.

Do not launch dual-writable transport or multi-writer sync before deterministic
conflicts, membership/revocation, restore and adversarial tests are proven.
Option D is the fallback/interim if those gates cannot be met. Specialist protocol
review, browser proof and threat acceptance are required before implementation;
these documents do not authorize any of those later stages.
