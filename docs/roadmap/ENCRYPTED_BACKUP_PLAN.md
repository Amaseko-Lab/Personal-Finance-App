# Encrypted backup / vault-format investigation

Status: **documentation-only candidate design and implementation plan**. No
encrypted backup, vault, authentication, sync, local encryption or dependency has
been implemented. The byte specification is [ENCRYPTED_BACKUP_FORMAT](../security/ENCRYPTED_BACKUP_FORMAT.md).
It is precise enough to implement in a separately authorized stage, but is not a
frozen or production-approved cryptographic protocol. Decision gates below remain.

## 1. Baseline and evidence

Inspected 2026-10-02, Singapore. Baseline HEAD/main/local origin/main:
`e620b09e43a6c7e71e8196239bf1573cbb177f11`
(`docs: design secure cross-device sync architecture`). Initial working tree clean.
Its predecessor is `c5fc2618d239c931c301550dbfe85a1bfac7a910`; release ancestry
includes `7ac76d7d8f77d2eb96f669f847b2cf08d22fdb9d`.
The six secure-sync documents are present in this committed baseline. User says
it was pushed; tracking ref agrees. Independent remote verification was attempted
with `git ls-remote origin refs/heads/main`, but SSH could not resolve
`github-personal`. Thus remote push is **not independently verified this run**;
no SSH configuration was changed.

| Property | Current repository |
|---|---|
| Application | v1.0.0, local-first Vite/React/TypeScript PWA |
| SQLite schema | 8; migrations run on store opening |
| Logical JSON export | format 4, plaintext |
| Accepted logical restore | 1, 2, 3, 4 |
| Encrypted container | None; proposed v1 is separate from logical format 4 |
| Remote financial store | None; synchronization remains a proposal |

Read product/context/current state, NEXT_STAGES_PLAN, architecture/database/
financial-engine documents, SECURITY_PRIVACY_REVIEW, roadmap Stage 18–20 reports,
release verification, Stage 11/12 backup/export reports and all six secure-sync
documents. Current code and completed audit override superseded historical
statements: notably format 4 supersedes the stale format-2 comment in
`data-commands.ts`; release audit rejected a new future-schema-number restore gate.
Historical release test results are historical, not checks rerun here.

Important source anchors (at this baseline):

| Evidence | What it establishes |
|---|---|
| `src/store/backup.ts:83,86,219,291,574,1218,1239,1311` | Formats, payload, serialization, validation and owned atomic restore |
| `src/store/store.ts`, `src/store/factory.ts` | Public backup contract and production persistence wiring |
| `src/persistence/transaction-ownership.ts:14,28,125` | FIFO ownership; only tx-bound operations inside transaction; rollback/commit limits |
| `src/app/settings/data-commands.ts:49,67,72` | Export/parse/validate/restore composition; no second serializer |
| `src/app/settings/useDataManagement.ts:42,191,236,251` | Size check, stale-read cancellation, REPLACE and refresh |
| `src/app/settings/backup-summary.ts`, `download.ts` | Counts/legacy warning, timestamped JSON filename, text Blob/download |
| `src/import/limits.ts` | Current 100 MiB backup-upload limit |
| `src/persistence/browser/{open-browser.ts,worker-client.ts,db.worker.js}` | OPFS worker boundary and persistent-store capability handling |
| `src/security/headers.ts`, `src/pwa/service-worker.template.js` | Existing CSP/offline boundary |
| Existing store, persistence, settings and E2E tests listed in section 12 | Financial and replacement-preservation oracles |

These are evidence paths, not a list of files changed during planning. Reconfirm
the baseline before the coding stage.

## 2. Method, scope and boundaries

Applied installed **security-threat-model**: source-grounded system model,
entrypoints/assets, concrete trust boundaries, attacker abuse paths, likelihood ×
impact prioritization and existing-versus-proposed mitigations. Used the existing
[cross-device model](../security/CROSS_DEVICE_THREAT_MODEL.md) as input, narrowing
to files and replacement rather than inventing a backend. Applied installed
**security-best-practices** JavaScript/TypeScript and React guidance: untrusted
parsing, CSP/worker boundaries, XSS, browser storage, dependency custody and
secret lifecycle. Artifact locations follow the user's requested documentation
layout instead of creating duplicate generic reports.

Owner confirmed **own devices only**, no sharing with others or public home-server
exposure. Owner confirmed **plan optional recovery key**. Neither response
authorizes implementation. There is no server-held decryption secret or account
recovery service in scope.

Assets: exact financial facts and their confidentiality, authoritative current
database integrity, availability of restore, passphrase/recovery secret/DEK/KEK,
and trusted application code/dependency artifacts. Primary entrypoints: selected
File, secret inputs, export/restore commands, worker messages, download boundary,
error/logging sinks, deployed shell/service worker. File origin, extension and
MIME are untrusted. An unlocked key holder can supply authenticated malicious
financial data; authentication is not validation or signer identity.

```mermaid
flowchart LR
  DB["Authoritative local DB"] --> SNAP["Coherent logical snapshot"]
  SNAP --> VAL["Existing backup validation"]
  VAL --> ENC["Local KDF / wrapping / AEAD"]
  ENC --> FILE["Untrusted external file custody"]
  FILE --> PAR["Bounded binary preflight"]
  PAR --> DEC["Authenticate both wrapper and payload"]
  DEC --> LVAL["Bounded JSON + existing validation"]
  LVAL --> CONF["Explicit REPLACE confirmation"]
  CONF --> TX["Existing owned atomic restore"]
  TX --> DB
```

Boundaries: (1) DB repositories → snapshot command, (2) browser UI → dedicated
crypto worker, (3) worker → externally stored bytes, (4) hostile file → bounded
decoder, (5) authenticated JSON → authoritative validator, (6) confirmed facts →
owned transaction, (7) committed store → mounted read models. Worker messages do
not create an isolation boundary against hostile same-origin application code.
Build/CDN/supply-chain compromise and hostile-origin execution are separate
high-impact threats; TLS or file encryption does not solve them.

File-theft attacker can copy unlimited files, enumerate public headers, modify or
replace bytes, and attempt offline guesses without a UI rate limit. Malicious
file author can cause bounded work after user selection; a secret holder can
create authenticated invalid or forged valid data. Without an unlock secret,
endpoint compromise or primitive failure, the model does not grant decryption or
valid ciphertext forgery. There is no remote financial API/multi-tenant authority
to attack in this stage. Endpoint/build compromise is assessed separately from
file theft, not silently assumed for every attacker.

| Boundary | Data/channel | Existing or proposed guarantee |
|---|---|---|
| Repositories → capture | Facts via Store/SQLite worker messages | Existing authoritative serializer; proposed owned coherent read capture |
| UI → crypto worker | Secret/JSON byte inputs via local postMessage | Proposed typed bounded task identity; not hostile-origin isolation |
| Worker → external file | Authenticated ciphertext via Blob/download | Proposed AEAD; custody/timestamps/durable save outside app guarantee |
| External file → decoder | Untrusted File slices | Proposed actual-size/header/profile preflight before allocation/KDF |
| Decrypt → validator | Authenticated UTF-8/JSON in local memory | Proposed resource scan plus existing domain validation; no author/freshness proof |
| Confirmation → transaction | Valid facts via Store-owned repositories | Existing explicit REPLACE, revalidation and ordinary rollback; uncertain COMMIT distinguished |
| Store → mounted read models | Committed facts via invalidation/read queries | Existing refresh path; proposed separate committed-refresh outcome |

Review observability uses non-sensitive phase/error codes and test spies, not
uploaded contents, secrets, derived keys, entity names or recovery material.
Quality coverage: file/UI/worker/download/error/build entrypoints and all seven
boundaries covered; runtime and dependency build risks distinguished; both user
clarifications recorded; device/size/KDF/specialist assumptions remain explicit.

## 3. Current logical backup and preservation contract

Production authority is `src/store/backup.ts`, not the earlier persistence spike.
Format 4 includes format/schema, currency and optional creation timestamp plus
accounts, transactions (splits/transfers/memos), budget assignments, goals and
contributions, import batches/rows, categories, categorization rules/provenance,
holdings/prices and plan scenarios/events (stored assumptions, not ledger facts).
Exact Money uses integer decimal
strings; holding quantity/price use exact 8/6 decimal-place strings, cost basis
and asset class retain current format-4 semantics. Encryption must preserve these
bytes/values rather than recompute totals. Derived balances, projections,
assistant facts/conversations/API-session keys/consent, and UI preferences are
not additional backup collections. No new network transmission is proposed.

Export currently reads repository collections via multiple queries and later
import-row queries. **It does not own one read transaction across the snapshot**.
Wrapping its JSON is safe for financial serialization and restore validation,
but coherent export capture must be proved before shipping encrypted export.
Future minimal change: invoke the existing serializer on repositories constructed
from an owned connection transaction; finish capture and release the transaction
before validation/KDF/encryption. Do not call root `store.backup.export()` inside
`Store.transaction(...)`: root operations wait on its FIFO gate and can deadlock.
This is a prerequisite, not a current guarantee or an unrelated repair performed
in this run. Only validated complete capture may become an encrypted download.

Validator checks accepted logical formats, structure/domain constructors, exact
money and supported references/transfer/split relationships. It is not replaced
by crypto or by a parallel financial schema. Some reference defects can still be
rejected by SQLite during restore; existing rollback test exercises that path.
Unknown future logical formats reject. A positive numeric schemaVersion is not
itself a supported-format gate; do not add the previously rejected schema check.

Restore validates again, constructs domains before writing, then uses tx-bound
repositories to delete/insert in FK-safe order in one owned SQLite transaction.
Formats 1–3 lacking newer collections deliberately clear those collections;
summary warns before REPLACE. Local schema migrations occur on store opening,
not by installing the schema number in a file. No DB migration is needed solely
to encrypt an exported file.

Current settings flow: export once → JSON.stringify → injected text download;
filename `meridian-backup-YYYY-MM-DD.json`, default MIME `application/json`.
Restore checks actual file size ≤100 MiB before whole-file `.text()`, parses JSON,
validates and shows counts/date/legacy warnings. REPLACE (after trimming) and a
current validated object are required. Cancellation bumps a read identity so old
async reads cannot resurrect confirmation. Successful Store replacement triggers
application-wide read invalidation. UI errors are presently generic and may
conflate refresh exceptions with transaction failure; preserve semantics but
separate those phases in the later integration. Download returns after browser
handoff, not proof a durable file was saved.

Current `runOwned` catches rollback exceptions and rethrows only the original
error (`src/persistence/transaction-ownership.ts:138–146`). The UI therefore
cannot infer successful rollback from a rejected restore promise. Likewise,
transport error text alone cannot identify a lost COMMIT acknowledgement. This
is an explicit **future persistence-outcome decision gate**, not evidence that
current failures always preserve the old state or an unrelated code repair now.

## 4. Backup-specific abuse paths

Priority is qualitative, assuming sensitive personal financial data and plausible
file theft. Mitigations below are **proposed**, except existing validation,
transaction ownership and explicit replacement which are already present.

| ID / priority | Attacker path; likelihood / impact | Required control and residual risk |
|---|---|---|
| B01 HIGH | Steal one/many files → offline guess weak passphrase; high / high | Argon2id approved profile, strong-secret guidance, independent salts. Unlimited offline attempts remain; recovery slot does not strengthen weak passphrase slot. |
| B02 HIGH | Alter header/salt/nonce/wrapper/ciphertext or truncate → misrestore; medium / high | Exact bounded framing then authenticate selected wrapper **and full payload including every wrapper**; no plaintext/summary before both; logical validation afterward. |
| B03 HIGH | Hostile size/length/KDF/depth/JSON → freeze/crash; high / medium-high | Actual size, fixed bounded header, exact named KDF tuple before allocation, one cancellable worker, bounded JSON preflight; real mobile memory gate. No compression. |
| B04 HIGH | Possess secret → authentic but invalid facts → erase current data; medium / high | Existing validation, confirmation, owned transaction and preservation oracles; authenticated does not mean valid. Holder can also forge valid financial facts; no signer claim. |
| B05 HIGH | Lost/forgotten secret or recovery co-stored/stolen; medium / high | Explicit irrecoverability warning, optional separately held recovery key and re-entry; either secret unlocks. No provider rescue; fresh key per file adds custody burden. |
| B06 HIGH | XSS/extension/malware/build compromise captures secrets/plaintext; medium / high | Existing trusted-origin/CSP boundary, no telemetry/storage of secrets, pinned self-hosted KDF review. Residual: endpoint compromise defeats file protection during use. |
| B07 HIGH | Failed replacement or lost COMMIT response misreported/retried → loss; medium / high | Phase-specific outcomes, rollback checks, no automatic retry for ambiguous commit, reopen/inspect on uncertainty; post-commit refresh cannot preserve old state. |
| B08 MEDIUM | Authentic old file → rollback accepted as latest; medium / high | Show decrypted date/counts, explicit replacement and optional pre-restore export. No freshness proof, anti-replay counter or latest-state guarantee. |
| B09 MEDIUM | Corrupt version/magic → legacy or weaker decrypt fallback; medium / high | Encrypted route locks, unsupported tuple rejects before KDF, explicit labelled plaintext path and warning. Entire valid plaintext substitution cannot be detected with legacy support. |
| B10 MEDIUM | Observe file size, suite, slots, filesystem timestamps → correlation; high / medium | Neutral filename, financial metadata inside payload. Length/KDF/slot kinds remain public; no padding/freshness claim. |
| B11 HIGH | Rewrap changed authenticated header with same key/nonce; medium / high | No in-place credential changes; fresh full seal for changed header/slots. No nonce counters tied to browser state; test production RNG boundary. |

## 5. Architecture alternatives, then recommendation

| Design | Envelope and keys | Recovery/password change/portability | Feasibility, strengths and cost |
|---|---|---|---|
| A: direct passphrase key | Bounded AEAD envelope; Argon2id then labelled HKDF yields payload key directly | Passphrase portable; changing it means full reseal. Independent alternative recovery needs another scheme or duplicate payload; forgetting secret loses file. | Fewest keys/records; same offline-guessing exposure. Web Crypto AEAD + reviewed KDF dependency. Good single-secret design but less suitable for requested optional independent recovery. No root migration. |
| B: per-file random DEK and slots | Proposed fixed binary H0/descriptors/wrapped DEKs/H + AEAD; separate Argon/HKDF passphrase and HKDF random-recovery KEKs | Either slot unlocks same payload; no root/device state needed. Full reseal on password/slot edits because H is payload AAD. Old copies never revoked. | Small constant overhead, natural independent recovery, portable file; additional wrapping/AAD composition and parser require review. Same guessing resistance as A, no security uplift merely from random DEK. Shared crypto adapter may later serve sync; file framing stays standalone. |
| C: persistent vault/root | Vault epoch/root derives purpose-separated backup wrapping key, fresh per-file DEK; authenticated membership/recovery wrappers per sync proposal | Device-assisted/root recovery can help once approved enrollment exists; credential/epoch rotation cannot revoke stolen old files. Portability needs owner recovery material plus protocol state. | Larger enrollment/pinning/revocation/key-persistence surface; compatible with eventual sync, unjustified for standalone files. No approved vault currently exists. Adds hidden prerequisites and local encryption policy. Defer. |
| D: standardized JWE container | JWE General JSON multi-recipient, A256GCM, reviewed JWA wrap/KDF selection | Multi-recipient DEK semantics can support recovery; serialization/recipient binding and password algorithm need full protocol review. | Serious interoperability alternative. Standard JWA PBES2 uses PBKDF2, not Argon2id; do not invent a private algorithm then claim standard compatibility. Base64 and general algorithm negotiation add parser/agility costs. Could beat B if reviewed ecosystem/portable offline decoder outweigh fixed-frame benefits. No dependency chosen. |

Evidence: [JWE RFC 7516](https://www.rfc-editor.org/rfc/rfc7516.html) and
[JWA RFC 7518](https://www.rfc-editor.org/rfc/rfc7518.html) define the established
container/algorithms; their existence does not approve a browser library or custom
Argon adaptation. Evidence for GCM/HKDF/Argon is in the specification.

**Recommend B conditionally**, because optional independent recovery is requested,
per-file keys avoid persistent vault prerequisites and fixed framing permits cheap
preflight. It does not improve weak-password entropy or certify a new protocol.
Human specialist must compare B's application composition against D/other reviewed
containers before final choice. C remains future sync research, not an implied
vault design commitment. A remains simpler if recovery is later removed by an
explicit product decision. No option removes endpoint compromise or rollback.

## 6. Proposed cryptographic and format contract

Authoritative candidate details: [byte specification](../security/ENCRYPTED_BACKUP_FORMAT.md).
Binary prefix 40 bytes, one/two descriptors 48 bytes each, one/two AEAD-wrapped
32-byte DEKs (48 bytes each), then payload ciphertext/tag. Header is 136/232
bytes; total overhead 152/248 bytes. Version/suite/profile IDs are candidate,
big-endian checked integers, no unknown fields/trailing bytes, compression,
streaming unauthenticated plaintext or extensibility in v1. All header bytes,
including the unselected wrapper, are payload AAD. H0 and slot index bind wraps.

Suite candidate: AES-256-GCM, 12-byte random nonces, 16-byte tags, HKDF-SHA-256
with exact purpose labels; fresh 32-byte DEK for every file, crypto.getRandomValues
for all random values. No hash-as-password-KDF, custom primitive, key shared with
local DB/device signing/sync, or persistent nonce state. DEK encrypts exactly one
payload. Download retry reuses sealed bytes. Header/credential edits require
fresh full seal, not GCM retagging with reused key/nonce.

Financial data, creation timestamp, logical version/schema/currency/counts stay
encrypted. Public: magic/container suite, slot kinds/count, KDF parameters, salts,
nonces, payload length. Size exactly exposes UTF-8 JSON byte count; external file
timestamps/storage history remain. Symmetric file integrity establishes neither
device/author identity nor truthful/latest data.

## 7. KDF, dependency and performance decision

Native Web Crypto supplies AES-GCM, HKDF/PBKDF2 and secure randomness, **not
Argon2id**. PBKDF2's native convenience is insufficient reason to replace a
reviewed memory-hard password design. HKDF alone is only for random secrets.
[Web Crypto Recommendation](https://www.w3.org/TR/2017/REC-WebCryptoAPI-20170126/).

Candidate A1 is Argon2id v1.3, 64 MiB, 3 passes, 4 lanes, 16-byte salt, 32-byte
output, followed by purpose-labelled HKDF. This is the memory-constrained RFC
profile, a **benchmark starting point, not approved constants**. Two-GiB RFC
profile is not assumed realistic for this PWA. Encoding/profile agreement and
hard bounds are checked before derivation; production accepts exact approved
named tuples only. Experimental caps: 128 MiB / 6 passes / 4 lanes; these are not
a permissive decoder range. [RFC 9106](https://www.rfc-editor.org/rfc/rfc9106.html).

Candidates to investigate without installing:

| Implementation route | Evidence and verification needed |
|---|---|
| [hash-wasm](https://github.com/Daninet/hash-wasm) Argon2id | Explicit API parameters/output; inspect pinned source/WASM, original code provenance, license, maintenance, audit coverage, vectors, build reproducibility and worker bundling. README examples are not security profiles. |
| [argon2-browser](https://github.com/antelle/argon2-browser) | Upstream Argon compiled to WASM; evaluate maintenance and self-hosted artifacts. Historical README browser/size measurements do not establish current bundle/platform feasibility. |
| [noble-hashes](https://github.com/paulmillr/noble-hashes) | JS Argon alternative worth comparison; verify actual pinned Argon audit coverage, performance/memory and lane semantics, rather than inheriting a repository-wide audit label. |
| Native PBKDF2 | Possible explicitly reviewed weaker product alternative only; no silent fallback and no current recommendation. Would require separate suite/profile and threat/benchmark review. |

No implementation is selected, added or endorsed as audited here. Review install
scripts/transitives, publisher provenance, exact lockfile/artifact hashes, license,
known vulnerabilities, updates and frozen-vector compatibility. Self-host worker
and WASM; no runtime CDN/fetch of cryptographic code. Existing CSP permits WASM
without allowing general JS eval; verify actual bundled loading under production
CSP. Avoid blob workers, inline loaders or unreviewed CSP broadening. No
SharedArrayBuffer/thread assumption; lanes must preserve Argon semantics even
when computed sequentially.

Benchmark protocol for separately authorized feasibility/implementation work:

1. Record actual device/OS/browser versions: low-end supported Android Chrome,
   supported iPhone/iPad Safari, Windows Edge/Chrome and Firefox. Decide supported
   minimum hardware/browser policy; do not claim universal mobile support.
2. Use the exact pinned production artifact/CSP/worker and PWA offline build.
   Synthetic inputs only, no real finances/secrets. Measure cold load/WASM compile,
   warm derivation and full export/restore separately; ≥20 sequential samples per
   class/profile, p50/p95 plus memory pressure/thermal repeats and backgrounding.
3. Measure binary parse, KDF, JSON decode/validation, DB capture/commit separately
   at small, 10 MiB and 100 MiB payloads. Record process memory where available;
   JS heap counters omit WASM/crypto/OS copies, so no exact peak-RAM claim.
4. Candidate UX budgets: p95 KDF ≤2 s desktop / ≤3 s supported mobile, cancel
   acknowledgement ≤250 ms; dedicated worker watchdog 30 s. These are proposed
   product budgets needing approval and measurement, not security proofs. Worker
   termination may stop late computation, not prove erasure. Crypto promises must
   not be allowed to revive cancelled UI/restore via stale messages.
5. Measure raw/gzip/Brotli added bundle/WASM bytes, precache install/cold boot,
   full offline unlock, responsiveness/accessibility and download handoff. No
   secrets in service-worker caches or persistent messages.
6. Specialist chooses a minimum safe profile from measured results; freeze one
   portable profile (or a small reviewed compatibility list) and independent
   vectors. Never auto-lower cost per device. If approved floor is unusable, stop
   passphrase release or explicitly offer random-key-only mode; do not quietly
   substitute PBKDF2/weak Argon.

Resource ceilings: encrypted P≤100 MiB, file≤100 MiB+248, current legacy plaintext
upload≤100 MiB; proposed parser nesting≤64, aggregate array elements≤250000,
aggregate object members≤250000, decoded string/key≤1 MiB, numeric token≤128 bytes,
duplicate/magic object keys rejected before materialization. Exact limits are
candidate compatibility/resource gates, not new current domain invariants.
For decoded JSON-string resource counting only, use TextEncoder-equivalent
USVString byte length; count escaped unpaired surrogates as three bytes without
replacing their stored UTF-16 code units. Existing accepted escaped lone surrogate
memos/names round-trip unchanged through JSON.stringify. Passphrase surrogate
rejection is a separate deliberate secret-encoding rule. Independent fixtures
must cover these differences, paired escapes and escaped/literal duplicate keys.
AEAD is whole-buffer: copies/UTF-16 strings/objects/KDF memory may greatly exceed
file size. Worker does not prevent process OOM. Certify actual maximum export
and cross-device restore size; choose an approved common writer cap no greater
than the smallest supported reader's safe cap. Any lower operational cap or
additional JSON restriction must be explicit and compatible with legitimate
datasets; no truncation/dropped facts or silent legacy-policy change. If 100 MiB
portability cannot be demonstrated, stop at a documented product decision.

## 8. Recovery, passphrase and export journey

First implementation recommendation: encrypted export default, intentional
plaintext JSON export retained in Settings as an explicit action with readable-
financial-data warning. Historical files remain usable. No automatic conversion
or plaintext fallback if capability/encryption fails. No DB migration or forced
account. Plaintext files already copied cannot be revoked by later encryption.

Passphrase setup: password-manager-compatible new-password fields and exact
confirmation, show/hide control, long-phrase guidance without composition rules.
Candidate writer minimum 15 Unicode code points and maximum 1024 UTF-8 bytes;
decoder accepts previously supported 1..1024-byte secrets. This minimum is a
product/specialist gate, not measured entropy or sufficient security by itself.
No trimming/normalization; explain spaces/keyboard normalization and allow paste.
Evaluate locally bundled strength estimation/weak-secret warnings and optional
random passphrase generation; no third-party query/telemetry. No estimator
dependency selected; do not claim a length rule proves guessing resistance.

Optional recovery selected by owner: fresh 32 random bytes per file, separately
derived recovery KEK and DEK wrapper. Encode exactly as format spec. Show and
let owner save to a password manager/offline separate location; confirmation by
re-entry before creating the recovery slot. Warn that either passphrase **or**
recovery key unlocks, and backup/recovery co-storage removes independent custody.
Do not email/upload, auto-copy clipboard, log, put in URLs/filenames, persist in
preferences/OPFS/localStorage/sessionStorage/IndexedDB, or reuse as a vault root.
Manual copy is explicit; OS clipboard retention cannot be guaranteed away.

Journey: choose encrypted → explain loss/custody → set/confirm passphrase →
optional recovery display/re-entry → capture coherent snapshot → existing
validation and resource checks → encode once → worker seal → binary download
handoff → clear secret fields/references and best-effort zero mutable buffers.
Do not embed secrets in React debugging state, analytics or exception text.
Avoid large secret-bearing DOM lifetime; typed fields must still exist while in
use. JS strings/GC/copies and underlying browser memory are not provably erased.
Keep a bounded sealed-byte buffer only for explicit download retry, with expiry/
cancel cleanup. Describe success as **download initiated**; encourage test restore
on a separate empty profile/device and preservation of original file. Do not
replace current data merely to rehearse a backup.

If both unlock secrets are gone, the file cannot be recovered by app/provider.
A surviving plaintext local DB permits making a new independent backup, not
decrypting old files. Device-only enrollment, WebAuthn, account-assisted recovery
and vault-root recovery remain later reviewed stages. Changing passphrase means
future backups use a new passphrase; first stage offers no existing-file password
editor. A later editor must authenticate old file and fully reseal fresh bytes;
old stolen files retain old-secret access. Key rotation cannot revoke copies.

## 9. Restore journey and phase-specific safety

Select file → actual size/fixed prefix/bounded header preflight → select offered
secret kind → explicit unlock action → worker KDF/unwrap + payload authentication
→ fatal UTF-8/bounded JSON → existing logical validation → date/count/legacy
warnings → REPLACE → existing Store revalidation/owned replacement → committed
result → mounted-surface invalidation. No summary/persistence/SQL or user facts
sent to optional assistant before authentication and validation. Secret mode is
explicit; no speculative retries of both slots.

Recognize encrypted content by exact magic; extension/MIME do not grant trust.
Encrypted mode, partial magic or encrypted extension locks fail-closed route.
Unsupported versions/suites/KDF profiles and corrupted encrypted files never
fall through to JSON. Explicit labelled plaintext restore accepts valid historical
logical formats 1–4 with readable-file/replacement warning. Retain existing BOM
behavior until compatibility tests/product decision; encrypted plaintext has
strict fatal UTF-8/no BOM. An entirely substituted valid legacy JSON file cannot
be distinguished from a real legacy file; show the plaintext route conspicuously.

Wrong secret or tag failure share **Cannot unlock backup** message; no selected-
tag explanation, raw exception/passphrase logging, network error reporting or
fallback. Public framing/unsupported/resource errors may be distinct. This does
not remove offline guess testing or claim constant-time browser execution.

| Failure phase | Database outcome and required response/oracle |
|---|---|
| File/preflight/capability/KDF/cancel/unwrap/payload/decode/JSON/validation/confirmation | No restore/write call; old logical export byte-identical; no summary from unauthenticated plaintext. Cancel clears secrets/results and invalidates task identity. |
| Domain construction before transaction | No financial writes; old export identical. |
| Write error with successful transaction rollback | Old export identical; integrity/FK checks clean; do not invalidate mounted facts. Existing dangling-reference rollback fixture is important. |
| COMMIT/worker/storage error with uncertain outcome or rollback failure | Cannot honestly promise old-state preservation. Stop further writes/retry, reopen persistent store, run integrity/FK checks and inspect authoritative facts; distinguish uncertainty. Never auto-delete/reseed or retry replacement. Requires recovery acceptance test and documented limitation. |
| Successful commit then refresh/render error | Replacement already occurred. Say restored but refresh failed; reopen/reload from committed DB. Never report that old state survived or undo automatically. Verify new export before/after reopen and refresh retry. |
| Browser crash/power interruption | SQLite atomicity/reopen integrity gate; commit acknowledgement may be lost. Durable-storage eviction/corruption is a separate limitation, not encryption protection. |

The requested preservation invariant holds for rejected inputs and rolled-back
transactions. A literal claim that **every error leaves old state** would be false
after successful commit. Test and report phases explicitly. Cancel is allowed
before commit; once Store replacement starts, disable cancellation and wait for
its known/uncertain result. Do not terminate the DB worker to cancel a KDF, mix
late decrypted results into another selection or re-run a commit automatically.
Optional pre-restore export is useful but does not replace atomicity and is not
forced before every restore. User controls destructive replacement after review.

Gate D needs a minimal persistence-owned outcome contract before the UI can make
these claims. Proposed typed outcomes: not-started/no financial writes;
pre-commit failure with **acknowledged rollback**; acknowledged commit; uncertain
BEGIN/COMMIT/rollback/transport result. Track phase in `runOwned`, retain rollback
failure as machine-readable uncertainty rather than suppressing it, and classify
worker termination/lost acknowledgement conservatively. When outcome is uncertain,
quarantine the owned connection **before releasing its FIFO gate**: fail queued
and future writes/transactions until explicit close/reopen inspection. An outer
transaction must not commit after an unresolved savepoint/rollback failure.
No message-based guess or React-only flag is sufficient. A new connection may
resume only after persistent reopen and integrity/FK/authoritative-state review;
the app must not reseed, recreate, or silently select a transient database.
Prove known rollback and uncertainty separately via fault injection. If this
minimal persistence work is outside separately approved coding scope, stop Gate D
and record the limitation; do not ship a falsely reassuring preservation message.

Transport settlement is part of that prerequisite, not the crypto watchdog.
Current `WorkerSqliteConnection.send/pump` awaits a matching message indefinitely,
and ordinary `close()` is a root FIFO operation. A silently lost COMMIT response
can therefore prevent rejection, quarantine and even normal close. Future worker
transport must handle `error`, `messageerror`, synchronous postMessage failure
and missing response with a separately measured/approved **finite DB-response
deadline** (candidate 30 s per worker request, not an entire restore budget).
Tune against worst supported legitimate SQL/capture/restore requests at Gate E;
do not use KDF timeouts to classify DB operations. Expiration is uncertainty,
never proof of rollback or a safe cancellation. Browser freeze can delay timers:
check outstanding deadlines on resume before accepting any further writes; no
hard wall-clock responsiveness claim while the page/process is suspended.

On terminal transport failure, atomically mark the connection unusable, settle
all in-flight/queued promises exactly once with typed uncertainty, fence late
responses with a disposed connection/task generation, and prevent gate admission
from reopening. Provide idempotent **out-of-band disposal** of a quarantined or
unresponsive DB worker which does not enqueue SQL close behind the wedged FIFO;
terminate/dispose the transport when normal close cannot complete. This may
interrupt an unacknowledged commit and must be treated like crash uncertainty,
not undo/safe-cancel. It is never used to cancel a crypto operation. Release the
single-owner persistence handle before verified same-DB reopen; if handle release
or persistent reopen cannot be established, stop for reload/manual recovery and
keep writes blocked. Integrity/state inspection remains mandatory; no automatic
retry, reseed, file deletion or transient fallback. Test silent no-response
BEGIN/COMMIT/ROLLBACK, worker error/messageerror, postMessage throw, late responses,
queued requests, hung ordinary close, idempotent disposal and reopen ownership.

## 10. Browser, local encryption and future sync boundaries

Web Crypto needs supported secure contexts/capabilities; detect crypto/RNG,
worker/WASM/File APIs and honest storage availability before offering modes.
HTTPS production/loopback testing are distinct. Mobile download/file handling,
background termination, private-profile storage and missing OPFS support need
real acceptance checks. Do not silently open a fresh transient database after
persistent-open failure. Existing single-owner DB-worker policy remains.

No secret persistence is introduced. Non-extractable CryptoKey prevents export
through that API, not malicious origin operations with the key or extraction of
prior raw copies. XSS/extensions/device malware may capture plaintext/secret
inputs. CSP reduces some injection paths but cannot certify origin integrity.
Keep new KDF/container worker static/self-hosted and offline-cached through the
normal reviewed build; service worker must not cache financial payloads/secrets.
No dependency/config/CSP change occurs during planning.

Export encryption does **not** encrypt OPFS `/meridian.db`, protect a copied
plaintext local DB, or solve at-rest encryption. Per-file DEKs/KEKs/recovery
secrets stay separate from potential future DB keys. Local key policy needs a
distinct review and purpose namespace; no key reuse just because algorithms match.

Safe future reuse: vetted crypto/KDF adapters, bounded decoder technique,
purpose-labelled derivation and vector harness; unchanged financial logical
serializer may provide a reviewed snapshot. Backup-specific: file framing,
download name, fresh per-file recovery, complete replacement/REPLACE, 100 MiB
limit. Do not reuse file passphrase/recovery/DEK as vault epoch/device/root key.
Future sync must independently bind vault/epoch/object/writer membership, signed
control, freshness/conflicts and admission rules; shared symmetric backup keys
cannot prove writer identity. An old valid backup is not automatic authoritative
sync state. Any conversion requires explicit verified enrollment and fresh sync
keys/envelopes, not aliasing container version with sync protocol version.

## 11. Exact proposed subsequent implementation boundary

Names below are proposed, not files added now. Cryptography stays out of React.
No other roadmap feature/backend/schema/auth/local encryption included.

| Layer | Add/change next, only with separate authorization |
|---|---|
| Pure | Add `src/security/encrypted-backup/{format,preflight,kdf,crypto,errors}.ts` and static dedicated `backup.worker.ts`/typed bridge. Raw bytes, secret-kind inputs, exact offsets/AAD, bounded worker operations; no Store/React/network/persistence imports. Argon dependency only after selection/review. Production RNG adapter inaccessible to URL/runtime test flags. |
| JSON preflight | Add bounded UTF-8/JSON lexical resource scan in backup application layer, independently test escapes/duplicate names/depth; resource policy separate from financial validator. Validate proposed limits against export corpus before freeze. |
| Store capture | Minimal owned-repository snapshot helper in `src/store/backup.ts`/`store.ts`; preserve serializer and API, release transaction before KDF. No root operations inside owned callback or schema migration. |
| Restore outcome prerequisite | Proposed narrowly scoped `src/persistence/transaction-ownership.ts` outcome tracking/quarantine, `src/persistence/errors.ts` typed uncertainty, and `browser/worker-client.ts` terminal transport settlement/response deadlines/out-of-band disposal. No new DB/schema/financial semantics; no swallowed rollback failure, stuck-response recovery deadlock or unsafe queued write after uncertain outcome. Separate scope approval and Gate D evidence required. |
| Application | Add binary encrypted commands beside `src/app/settings/data-commands.ts`; existing `store.backup.validate/restore` authoritative. Separate plaintext path; update summary/limit integration only as approved. |
| Download | Add binary `DownloadBytesAction`/Blob helper to `src/app/settings/download.ts`; retain text JSON/CSV callers. Object-URL cleanup and mobile handoff verified. |
| UI | Extend `useDataManagement.ts`, `DataManagementPanel.tsx` and styles: encryption default, plaintext deliberate action, secret/recovery fields, worker phases/cancel, exact replacement and committed/uncertain distinctions. Preserve keyboard/focus/live-region/password-manager behavior; no crypto in components. |
| Build/PWA | Pinned reviewed dependency/artifact and normal worker/WASM bundling/precache only after measured CSP/offline gate; no widening policy by default. Reconfirm real service-worker build entry. |
| Tests | Pure vectors/parser, application lifecycle/preservation, source-backed exact-financial round trip, real OPFS browser flow and offline/mobile performance. No new test or fixture written now. |
| Docs | Freeze reviewed spec/profile only after gate evidence; update user backup/recovery/security guidance, stage report and current state with implemented-versus-verified distinctions. |

Implementation sequence: approve/freeze design and measured profile → pure
adapter/container tested against independent vectors → coherent snapshot and
application integration → UI lifecycle/legacy restore → real production browser
and preservation gates → independent adversarial review/repairs/retest. Experimental
benchmark work is separately authorized and non-production; no coding begins as
an incidental outcome of this planning stage.

## 12. Verification and adversarial fixture design

Use primitive known-answer vectors from RFC 9106 (Argon2 including secret/AD
test cases), RFC 5869 HKDF and [NIST CAVP](https://csrc.nist.gov/projects/cryptographic-algorithm-validation-program/block-ciphers)
GCM vectors. Verify adapters handle vectors whose parameters differ from the
released decoder profile without widening production profile acceptance.
Create complete container vectors independently with a second implementation,
including candidate A1 with empty secret/AD, exact passphrase UTF-8/recovery text,
every F/D/H0/W/H/AAD and key intermediate, ciphertext/tag and complete hex file.
Independently compare all intermediate bytes, not just same-library round trips.
Published primitive vectors alone do not test this composition.

Future fixture directory `src/test/fixtures/encrypted-backup/`: synthetic accounts
and intentionally public fixture secrets only; manifest records expected phase,
KDF invocations, parse limit, byte hash and expected logical outcome. Check in
small independent valid passphrase-only, recovery-only and dual-slot vectors plus
wrong-secret/authenticated-invalid fixtures. Generate large length/size/depth,
parameter matrices, object-member/numeric-token bounds and truncation/one-bit
mutation cases during tests, not huge
committed files. Deterministic RNG injection is unit-test-only; no production
switch. No vector/crypto implementation is created in this run.

| Corpus / tests | Assertions |
|---|---|
| Passphrase/recovery/both round trip, Unicode/spaces/exact bytes, wrong secret | Independent bytes agree; each offered slot yields same DEK/logical payload; reject malformed recovery input and unpaired passphrase surrogates; no normalization/truncation; no plaintext on failure. |
| One-bit mutations in every ciphertext/tag/header/slot region | Authenticated mutation fails, including unselected W; structural-invalid mutations reject before KDF. Valid header mutation salt/nonce causes bounded auth failure. |
| Container version/suite/KDF/profile/reserved/kind/order/count | Unknown/duplicate/reversed tuple fails before KDF even if other slot could work; no algorithm/plaintext fallback. |
| uint64 max/overflow/short file/Hlen/C/off-by-one/trailing data; truncate every small vector offset | Exact length arithmetic checked before allocation; no seek/allocation based on unchecked values; no exceptions leak contents. |
| Excessive/mismatched m/t/p, huge actual file, total slot count, malformed encoding/JSON | KDF spy proves zero calls for invalid preflight; no large header read. No materialization before resource scan; invalid UTF-8/BOM/depth/duplicate escaped keys/magic keys/large strings/array counts reject appropriately. |
| Authenticated but invalid logical format, int64 overflow, split/transfer/references, scenario/holding defects | Must still fail existing validator or roll back DB writes; crypto success cannot bypass validation. |
| Legacy formats 1–4 and encrypted-looking malformed JSON/binary | Accepted legacy financial meaning unchanged; absent collections warning/clearing unchanged; encrypted route locks; entirely replaced valid plaintext is explicit plaintext. Certify BOM policy. |
| Fresh repeated exports and failed-download retry | Distinct random keys/salts/nonces per seal; same sealed bytes on download retry; no credential edit with retained DEK/nonce. RNG failure aborts without download. |
| Cancel/unmount/new selection/concurrent tasks/timeout/late worker result | At most one worker job, secret clearing best effort, no stale validation or commit, cancel disabled during replacement, no DB-worker termination for KDF cancellation. |
| Failure at each preservation phase in section 9 | Old normalized export byte-identical before/reopen after reject/rollback, FK/integrity clean; commit success + refresh error has **new** facts; ambiguous commit requires inspection, not claimed preservation/retry. |
| Rollback error, uncertain BEGIN/COMMIT, transport disconnect and nested savepoint failure | Typed outcome is uncertain rather than inferred from original error; ownership is quarantined before FIFO release, queued/future writes reject, reopen inspection is required; no outer commit after unresolved nested failure. |
| Silent no-response BEGIN/COMMIT/ROLLBACK, worker error/messageerror/postMessage throw, late response/hung-close | DB deadline/terminal state settles every pending promise once, fences late responses, blocks queued/new writes; out-of-band disposal bypasses wedged normal close, is idempotent and permits verified same-persistent-DB reopen only. Frozen-page resume is covered; timeout never means safe rollback. |
| Coherent capture with racing writes/import | Export entirely before or after transaction boundaries; no mixed collections; all exported logical facts validate; no gate deadlock. |
| Browser/PWA production CSP/offline and real download/upload | Both modes, restore REPLACE, reload OPFS durability, no financial/secret cache/log/network leakage; actual mobile file save/select/recovery paste; capability failure explicit. |

Financial oracle: seed synthetic full format-4 facts with multiple account kinds,
signed/min/max supported exact Money, category/rule/provenance/import rows,
transfer pair, reconciled splits, assignments, goals/contributions, holdings
(8-dp quantity, 6-dp price, cost basis, asset class), plan scenario assumptions/events.
Compare expected derived milestones through read models; they are not additional
serialized backup facts.
Compare original exported JSON bytes with decrypted bytes; compare canonical
post-restore export (excluding chosen created timestamp/order normalization) and
domain/read-model results with current plaintext round trip. Test empty backup,
legacy formats and intentionally invalid references separately. Never convert
Money to float to compare. Include Date/IDs/memos/unicode/category names and
optional fields, paired/lone surrogate JSON escapes and exact UTF-16 memo/name
preservation; do not treat derived totals alone as a full-facts oracle.

Reuse current meaningful tests and extend at their boundaries:
`src/test/store/{backup,restore-recovery,holdings-backup}.test.ts`,
`src/test/persistence/migration-chain.test.ts`,
`src/test/app/{data-management,data-invalidation}.test.ts(x)`,
`src/test/app/data-management-ui.test.tsx`, `e2e/data-management.spec.ts`,
production CSP/PWA suites. Confirm exact filenames before coding. Run typecheck,
unit integration, relevant E2E, build and dependency audit after implementation;
retain full release gates where conventions require. No current app tests run
solely to label a documentation investigation as a new release validation.

## 13. Explicit gates and review record

| Gate | Required evidence before passing |
|---|---|
| A — specification | Independent adversarial documentation review repaired; human crypto/security specialist compares standard containers vs proposed composition, AAD/nonce/key separation, recovery and downgrade model. Product signs off plaintext policy, secret UX, supported devices/limits. Measure and approve KDF implementation/profile; freeze identifiers and byte-level vectors. Internal agent review is not certification. |
| B — pure implementation | Independent complete vectors and primitive vectors agree; parser/crypto corpus passes; no custom primitive, invalid preflight does no KDF, implementation never emits unauthenticated plaintext; pinned dependency supply-chain review. |
| C — backup integration | Coherent capture proven, existing format 1–4 semantics/full exact financial oracle preserved, no schema/financial-serializer duplication, owned restore unchanged in authority. |
| D — restore safety | Persistence-owned acknowledged/rolled-back/uncertain outcomes and quarantine proven, including finite terminal transport settlement, late-message fences/out-of-band disposal, queued writes and nested failure; every reject/known-rollback preservation oracle passes; post-commit/uncertain recovery tested; confirmation/cancel/stale/concurrency gates hold. No literal every-error-preserves-old promise. |
| E — browser production | Target desktop/mobile actual performance/memory/cap caps, CSP/WASM/worker, download/File UX, offline PWA and persistent reopen/integrity all recorded against release artifact. Missing platform evidence remains unverified. |
| F — security release | Independent adversarial implementation review; human crypto/dependency/parameter sign-off, no unresolved BLOCKER/REQUIRED; substantive repairs reviewed again and meaningful tests rerun. Production authorization/deployment remain separate. |

Decisions requiring a human specialist: container composition or standard protocol
selection; KDF library/artifact/audit and approved guessing floor; exact profile
and interoperability vectors; nonce/AAD/wrapper and future reuse restrictions;
weak-secret UX/residual risk; recovery custody/reuse; resource policy versus
compatibility; storage/commit-failure recovery limits. None is waived by this plan.

First fresh independent documentation review: `backup_design_review`, completed
2026-10-03 Singapore; read-only source/document inspection, no crypto execution.

| ID | Classification / evidence | Repair and first-review disposition |
|---|---|---|
| EBR-01 | REQUIRED; initial format §6 / plan §§7,11,12 left object-member/numeric-token/escaped-duplicate tracking work insufficiently specified | Aggregate member and token limits, scan-time decoded-length checks and exact decoded-key handling added; repaired and reviewed. Browser/corpus gates remain. |
| EBR-02 | REQUIRED; source `transaction-ownership.ts:125–145` suppresses rollback failure; UI cannot infer acknowledged rollback/uncertain commit | Added persistence-owned outcomes/quarantine prerequisite, queue/nested-failure tests and explicit future-scope stop gate; repaired and reviewed. No current persistence implementation changed. |
| EBR-03 | REQUIRED; escaped lone-surrogate JSON strings accepted by current validator lacked precise resource-counting/preservation policy | Defined count-only USVString equivalence, exact UTF-16 value retention, passphrase distinction and vector/financial cases; repaired and reviewed. |
| EBR-04 | OPTIONAL wording | Narrowed test phrase to unpaired **passphrase** surrogates so it does not imply rejecting legitimate JSON escapes; repaired. |

First reviewer reported no unresolved BLOCKER/REQUIRED in revised draft, and no
additional actionable framing/AAD/nonce/profile-routing/recovery findings. This
is not cryptographic certification or Gate A specialist sign-off.

Second fresh independent review: `backup_second_review`, completed 2026-10-03
Singapore, with an additional read-only recheck after its required repair:

| ID | Classification / evidence | Repair and second-review disposition |
|---|---|---|
| EBR-05 | REQUIRED; `browser/worker-client.ts:171–198,227–234` can await a missing response indefinitely while ordinary close queues behind the same gate | Specified finite DB-response deadlines/terminal events, exact-once settlement/quarantine/late-message fencing and out-of-band disposal; no-response/hung-close/reopen cases added. Repaired and independently rechecked. |

Second reviewer also verified EBR-01/02/03/04 repairs and reported **no unresolved
BLOCKER or REQUIRED documentation findings** after EBR-05 recheck. Byte math,
full-header AAD, key separation, nonce rules and route/profile gates had no
additional actionable documentation findings. Neither reviewer ran cryptographic
code/tests or certified the composition. Human, vector, implementation, resource
and persistence recovery gates remain open; no finding is silently relabelled as
an approved implementation decision.

## 14. Documentation-only result and verification scope

Planned artifacts: this plan, precise format specification, narrow cross-reference
in E2EE key-management direction and current-state planning entry. Existing sync
hierarchy remains a separate research proposal. No source/config/dependency/test/
schema/current-backup change, fixture generation, encryption execution, infrastructure,
commit or push is part of this run. Final scope/links/whitespace/HEAD checks apply
to documentation; they are not encrypted-backup functional or specialist verification.

Documentation verification: relative Markdown links in all four changed/new
documents resolve; trailing whitespace checks and `git diff --check` pass. Final
scope check confirms only these Markdown artifacts changed and HEAD is unchanged.
No application build/typecheck/unit/E2E/audit rerun, browser benchmark, encrypted
fixture generation or live-service verification was performed during planning.
