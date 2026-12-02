# E2EE key-management direction

Status: research proposal, not an approved wire format or implementation.
Baseline/sources: [security review](SYNC_SECURITY_REVIEW.md).
Scope: one owner across own devices; remote-storage compromise alone must not
expose financial plaintext. Protecting copied local OPFS is a separate gate.

## Standalone encrypted-backup proposal (2026-10-02)

The narrower [encrypted-backup plan](../archive/secure-sync/ENCRYPTED_BACKUP_PLAN.md) and
[candidate byte specification](../archive/secure-sync/ENCRYPTED_BACKUP_FORMAT.md) propose a fresh
per-file DEK, passphrase-derived wrapper and optional independent recovery-key
wrapper. Owner requested planning the optional recovery key. This does not
implement or approve the persistent vault/epoch hierarchy below. Backup keys and
recovery material must not become sync-root/device/local-database keys by reuse.
Specialist composition/KDF/dependency/browser gates remain open.

Unlike a future reviewed vault wrapping protocol, the candidate backup binds
all wrappers in payload AAD: **changing a backup credential/header requires a
fresh full seal with new DEK/nonces**, not in-place rewrapping. Old files remain
unlockable with old secrets. Losing both file unlock secrets is permanent;
existing plaintext OPFS can produce a new backup but cannot decrypt the old one.
No encrypted-backup or local OPFS encryption implementation was made.

## Recommended hierarchy, subject to specialist review

Use randomly generated vault secrets, independent of login credentials. A
passphrase, if offered, derives a **wrapping** key rather than directly encrypting
records. Password change can then rewrap a secret without re-encrypting every
record; this does not revoke copied old wrappers or old data keys.

```mermaid
flowchart TD
  RNG["Secure random generation"] --> E["Independent epoch secret"]
  E --> K["Purpose separated wrapping keys"]
  K --> D["Random object data keys"]
  D --> P["Encrypted facts snapshots and backups"]
  E --> W["Authenticated device wrappers"]
  E --> R["Offline recovery wrapper"]
  PASS["Optional passphrase KDF"] --> R
  DEV["Device unlock protection"] --> W
  OWNER["Owner membership authority"] --> M["Authorized device roster"]
  M --> W
```

This is a hierarchy of responsibilities, not a serialization spec. Do not put a
stable root on every device that can derive all **future** epochs: revocation
requires new randomness unreachable with old material. Evaluate vault root as a
recovery/wrapping capability, with independently generated epoch secrets. Separate
owner membership authority from routine writer keys; a compromised writer must
not automatically be able to enroll another device. Exact custody of that
authority is an unresolved gate (designated owner device versus offline recovery
authority and witnessed control history). General writers may still author valid
malicious financial edits if compromised.

| Material | Local/custody | Remote allowed | Purpose and constraint |
|---|---|---|---|
| Vault identifier / public trust anchor | Pinned during verified enrollment or recovery | Opaque vault ID, public key/certificate | Public identity is not a secret; bind every envelope to this vault |
| Epoch secret | Unlocked trusted endpoints; encrypted recovery/device wrappers | Wrapped ciphertext only | Encrypt/wrap that epoch's data keys; new random secret on revocation |
| Per-object DEK | Random, transient use; wrapped for authorized access | Wrapped DEK + AEAD ciphertext | Separate objects/purposes; not one long-lived GCM key for all writers |
| Device signing private key | Device-local protected key; never sync as ordinary data | Public verification key only | Author identity; roster binds public key, rights and epoch |
| Device recipient/unlock secret | Device-local, protected according to approved browser policy | Public recipient key / wrapped secret | Receive epoch key via reviewed wrapping/enrollment protocol |
| Owner membership signing authority | Explicit protected owner/recovery custody | Public root and signed control records | Only authority can grant/revoke/rotate; not backend login admin |
| High-entropy recovery secret | Offline owner custody, tested second copy | Authenticated wrapper and public parameters | Decrypt recoverable epoch/root material; separate from storage login |
| Optional password-derived KEK | Derived locally, do not retain raw password | Salt, bounded KDF parameters, wrapped secret | Offline guessing possible against copied wrapper |
| Transport credential | Short-lived memory/session policy or secure cookie if compatible | Backend necessarily verifies it | Namespace access only, not decryption or membership grant |

Remote must **never** receive raw vault/epoch/DEK/private-device/recovery keys,
passphrase or derived KEK, plaintext facts/entity names, or a wrapper unlockable
using only a colocated remote secret. Login password must not double as a
server-visible vault passphrase. Public keys and encrypted key material may be
remote. Public keys returned by the backend must be checked against pinned trust
and authenticated membership; downloading one is not proof of trust.

## Primitive and protocol candidates

Use vetted implementations and published constructions; do not invent an AEAD,
KDF, password exchange, signature encoding or QR key exchange. Protocol
composition still requires review even when primitives are standard.

| Candidate | Evidence / use | Decision boundary |
|---|---|---|
| Web Crypto AES-GCM | Authenticated object/file encryption with bound header | Candidate AES-256 and full tag; nonce strategy/object chunk rules reviewed, interoperability measured |
| HKDF-SHA-256 | Purpose-specific derivation from high-entropy secrets | Explicit version/vault/epoch/purpose labels; not a password KDF |
| Web Crypto signature suites | Device/control authentication separate from shared decryption key | Evaluate supported ECDSA P-256 or Ed25519; exact browser matrix, encoding and canonical bytes not locked |
| HPKE RFC 9180 | Evaluate established recipient wrapping for device/recovery envelopes | Needs vetted library and suite review; browser Web Crypto support is not built-in HPKE; base mode does not prove authorized sender |
| Argon2id RFC 9106 | Optional passphrase-based KEK | Not supplied by standard Web Crypto; reviewed WASM implementation, CSP/worker/memory feasibility and UX measurements required |
| PBKDF2 | Native compatibility candidate | Not memory-hard; no silent downgrade from approved Argon2 profile; accept only as explicit, reviewed weaker option if product requires |
| WebAuthn PRF | Candidate local credential-derived wrapping/unlock | Not ordinary assertion signatures; feature/credential/backup behavior must be demonstrated; optional rather than sole recovery |

Web Crypto offers low-level operations, not complete vault policy or guaranteed
hardware key storage. [Web Crypto specification](https://www.w3.org/TR/webcrypto/).
Recipient-encryption evaluation should follow the established construction and
its limitations. [HPKE](https://www.rfc-editor.org/rfc/rfc9180).

### Password policy and bounded KDF handling

Prefer a randomly generated offline recovery key for remote wrappers. If a
passphrase wrapper is stored remotely, even a perfect AEAD tag gives attackers
an offline success test. Provider throttling/MFA does not stop copied-file
guessing. Long generated phrases help but do not remove this threat.

Evaluate Argon2id in an isolated future browser research stage: RFC 9106 includes
a memory-constrained 64 MiB / three-pass profile, which is a benchmark starting
point, **not** an approved mobile default. Measure the supported low-end phone,
parallelism, tab cancellation, WASM memory, battery and accessibility; choose
published interoperable profiles with a measured security floor and upper
resource caps. Salt unique/random per wrapper; authenticate suite, version and
parameters. Reject oversized/out-of-policy KDF headers before allocation and never
accept a lower profile merely because a remote file requests it. Parameter
upgrades rewrap after successful local unlock and explicit version handling.
Unicode/password encoding and recovery transcription rules need test vectors.
[RFC 9106](https://www.rfc-editor.org/rfc/rfc9106).

### Nonces, retry and canonical envelope requirements

Candidate random DEK per object limits shared-key nonce coordination. Encrypt
once, persist the exact sealed bytes, and retry upload using the same immutable
object; never reuse a nonce with changed plaintext. AES-GCM still requires nonce
uniqueness under each key. Chunked objects need authenticated chunk index/count,
total length and final manifest: valid individual chunks do not prove completeness.
Nonce allocation limits and restore/profile-clone rules require specialist review.
[AES-GCM parameters](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams).

Envelope authenticated context must bind vault, protocol/suite, purpose (backup,
operation, checkpoint, membership, key wrapper), epoch, object identity and lengths;
device/sequence/dependencies are covered by the signature/authenticated body.
Keep semantic IDs and types encrypted when routing does not need them. Do not
use unauthenticated fields to select arbitrary parsers/algorithms. Reject unknown
mandatory fields, duplicate keys, ambiguous encodings and downgrade. Cryptographic
signatures operate on a specified canonical byte encoding, never ad hoc JSON
stringification. Exact fields/encoding are a design gate, not introduced here.

## Device enrollment

Preferred candidate: a trusted, unlocked owner device verifies a new device's
public recipient/signing keys through an authenticated one-time ceremony. A QR
can convey an ephemeral invitation/public fingerprint, not a reusable vault
secret. Bind both device keys, vault, invitation ID, expiry, role, protocol and
epoch; verify possession, require existing-device confirmation and recognizable
fingerprint/code comparison, and record owner-signed membership. Relay can be
hostile; login/token or possession of a URL alone must not grant keys.

Select a reviewed enrollment/recipient-encryption construction; do not hand-roll
ECDH authentication or assume a QR scan alone provides mutual authentication.
Expiry is UX/abuse protection, not the only replay defense; persist invitation
consumption and bind a single candidate. Enrollment into an existing vault does
not silently merge the candidate device's existing unrelated local ledger.
Recovery enrollment has a separate, reviewed root-authorization path.

Repository constraint: current Permissions-Policy sets `camera=()`. QR scanning
would need a deliberately reviewed camera policy/UX change later, or initial
manual pairing code/file fallback. No change is made now. Existing key import
and the real device matrix need tests before selecting QR/passkeys.

Authentication passkeys may secure backend login; they do not inherently decrypt
a vault. PRF support is an optional wrapping mechanism with RP/origin binding,
credential migration and synced-passkey trust implications. A synchronized
passkey can bring platform-cloud recovery into the threat model; that is an
explicit owner decision, not free E2EE recovery.
[WebAuthn PRF specification](https://www.w3.org/TR/webauthn-3/).

## Browser key persistence and lock

Candidate persist encrypted key bundles in origin storage; retain derived unlock
keys only during an unlocked session. Non-extractable CryptoKeys can reduce raw
export through API use, but same-origin hostile script can invoke permitted
operations. Their persistence is not proof of hardware or copied-profile
resistance. Initial distribution/wrapping must be planned before setting keys
non-extractable: Web Crypto wrap/export requires export permission on the wrapped
key. Safely importing a secret into a non-extractable runtime key does not erase
every earlier JS buffer; zeroization in JS is best-effort.

Lock must close key use, clear derived/UI references, stop queued decryption and
handle tab sleep/reload; enforce unlock before decrypt/apply. This **does not**
encrypt the existing plaintext SQLite database. A copied OPFS file remains
readable. Choose whether OS/profile protection is accepted, or a separate vetted
encrypted local persistence design/packaged client is required. OPFS and Worker
isolation are not a hostile-origin boundary. Browser profile sync/backup behavior
is platform-specific and unverified; do not assume keys cannot be copied/synced.

## Rotation and revocation

Distinguish password rewrap, data epoch rotation, device signing-key replacement,
owner-authority replacement and full compromise recovery. Each has different
effects. Candidate revocation transition:

1. Owner authorizes a new roster and fresh independent epoch; retain authenticated
   cutoff frontier of the old epoch and control-parent link.
2. Wrap new epoch secret only for surviving authorized devices and approved
   recovery mechanism; publish immutable control/key objects, then authenticated
   activation checkpoint. Do not use an old-key-only wrapper for the new secret.
3. Surviving devices verify pinned authority, transition and frontier; adopt new
   epoch atomically, remember it durably; rotate transport credentials separately.
4. Retain old epoch read keys as needed for history, with clear retention risk.
   Re-encrypt a new checkpoint if desired; old remote copies cannot be erased
   cryptographically. Garbage collection waits for verified recovery/replicas.
5. Interrupted transitions resume idempotently from local intent; incomplete
   activation cannot discard old recoverability or accept half-rotated state.

Offline creates a hard limit: a stale device can continue using old keys until
it learns the transition. A revoked attacker can produce old-epoch signatures
and lie about timestamps. Therefore only the agreed cutoff frontier is accepted
automatically; late old-epoch work, including honest offline work, is quarantined
for explicit reauthorization/rebase by a current trusted owner. No trusted clock
or backend timestamp can prove it preceded revocation. Control-chain equivocation,
fork choice and authority succession require review. Revocation is not retroactive
confidentiality, automatic remote wipe, or instantaneous protection of offline peers.

## Recovery and intentionally impossible cases

| Event | Expected behavior / limit |
|---|---|
| One device lost | A surviving device with membership authority, or a usable recovery authority, can revoke/rotate and enroll replacement. A surviving ordinary writer alone may be unable to do so; authority succession is G3/G5. Old copied plaintext/keys remain compromised |
| All devices lost, recovery material retained | Recover authenticated keys plus available encrypted backup/remote data; independently validate vault trust and latest known checkpoint |
| All devices lost, no recovery secret/passphrase/usable credential | Vault intentionally unrecoverable; support/email reset cannot decrypt |
| Login password forgotten | Restore account access through provider; does not change vault encryption authority |
| Vault passphrase forgotten, trusted device unlocks | Rewrap/reissue recovery material; remember old wrappers remain guessable if copied |
| Passphrase forgotten and no other unlock/recovery path | Intentionally unrecoverable |
| Recovery key lost, trusted device remains | Explicitly replace recovery key/wrapper and export/test new kit; old key can decrypt old retained wrappers |
| Cloud ciphertext gone | Restore independent encrypted backup or verified device/home copy; key alone cannot recover deleted data |
| Home server gone | Devices continue; managed target/backup can rebuild. Home-only lost last copy is unrecoverable |
| Recovery material stolen | Assume authorized recovery capability compromised; rotate appropriate root/epochs and login credentials, not just password |

Recovery kit should capture vault trust anchor, versioned recovery information and
an authenticated last-known checkpoint/frontier in addition to secret material.
It is not proof no newer state exists. A new device given only old-but-valid
remote data and a secret cannot detect a hidden later tail; require surviving
peer/current independent witness or label freshness unverified. Provider-side
password-reset recovery that silently unwraps the vault defeats the security goal.

## Backup relationship

Recommend encrypted logical backups first. Preserve the existing format-4 logical
payload internally under a new, separately versioned envelope after future review;
do not change the current format in this task. Reuse audited envelope machinery,
purpose-separated keys and test vectors, not identical raw keys/nonces for backup
and sync. Evaluate independent recovery-key wrapping for backups so a local
backup can recover without a live sync account or server. A recovery wrapper
must be updated/tested for new epochs and authority transitions; retaining only
the initial epoch's wrapper is insufficient.

Encrypted backups test unlock, wrong-key/corruption, bounds, format/version and
recovery UX with less protocol complexity. They do **not** establish multi-device
authenticity, freshness, membership, conflict handling or forward secrecy. Proposed
epoch/object encryption does not promise forward secrecy against later theft of
historical epoch/recovery keys. Deleting keys may improve history erasure but
conflicts with backup/recovery retention; choose policy explicitly.

## Required specialist gates

Approve primitive/library/suite and canonical envelope; nonce/chunk lifecycle;
KDF profiles and encoding; authenticated enrollment/HPKE mode and sender proof;
membership authority/cutoff/forks; non-extractable key wrapping lifecycle; recovery
trust anchor/epoch coverage; local-at-rest boundary; compromise rotation and
retention. No immutable format or dependency is selected by this proposal.
