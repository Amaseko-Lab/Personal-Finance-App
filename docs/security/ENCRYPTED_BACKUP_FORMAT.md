# Encrypted backup container: candidate specification

Status: **independently reviewed candidate; no format implemented or frozen**. Baseline
`e620b09e43a6c7e71e8196239bf1573cbb177f11`, 2026-10-02 Singapore.
[Plan, baseline, threats and gates](../roadmap/ENCRYPTED_BACKUP_PLAN.md).
Current logical backup version remains 4, schema remains 8. Numbers and identifiers
below describe a proposed future container, not changes to existing backups.
Human specialist approval and independent vectors are required before assignment
of final format identifiers or production use.

## 1. Scope and cryptographic claim

Wrap the existing validated logical JSON backup, without a second financial
serializer. Confidentiality/integrity protect a stolen file against someone who
lacks both its passphrase and optional recovery secret. Symmetric AEAD proves
consistency under the file's key, **not** author/device identity, truthful financial
content, latest state or freshness. Any unlock-secret holder can construct another
valid file. No signature, cloud account, persistent vault root, device membership,
compression, streaming chunks or sync journal is introduced in version 1.

Candidate design B: fresh random 32-byte data-encryption key (DEK) for each file;
AES-256-GCM payload encryption; passphrase-derived KEK wraps DEK; optional random
recovery-secret-derived KEK wraps the same DEK. User confirmed planning an optional
recovery key. A recovery-only file is an explicit alternative for devices where
the reviewed memory-hard KDF is unavailable; never silently substitute it for
passphrase mode. No raw key appears in the container.

## 2. Exact binary framing

All offsets are zero-based bytes. All unsigned integers use **big-endian** order.
No signed integers, varints, textual header/base64, extensions, alignment bytes,
duplicate fields or optional TLVs. Byte slices are half-open `[start,end)`.
`N` is the number of unlock slots, exactly 1 or 2. All reserved fields must be zero.

### Fixed prefix F: 40 bytes

| Offset | Bytes | Field | Required value/interpretation |
|---|---:|---|---|
| 0 | 8 | Magic | Hex `4d 52 44 42 4b 55 50 00` (ASCII `MRDBKUP` plus NUL) |
| 8 | 2 | Container version | `0x0001` |
| 10 | 2 | Suite | `0x0001`: AES-256-GCM, 96-bit nonces, 128-bit tags, HKDF-SHA-256 slot separation |
| 12 | 1 | Slot count N | 1 or 2 |
| 13 | 3 | Reserved | Zero |
| 16 | 4 | Header length Hlen | Exactly `40 + 96*N` (136 or 232) |
| 20 | 8 | Payload ciphertext length C | Includes final 16-byte tag; `17 <= C <= 104857616` |
| 28 | 12 | Payload nonce | Fresh CSPRNG bytes; authenticated as part of header |

After F come all N descriptors, then all N wrapped-DEK records, then payload.
No bytes after the payload are accepted. This order avoids circular header
authentication while binding the entire container when payload authentication
succeeds.

### Slot descriptor D_i: 48 bytes, start `40 + 48*i`

`i` is zero-based; permitted canonical kind lists are `[1]`, `[2]`, `[1,2]` only.
Two slots of one kind, `[2,1]` or unknown kinds fail before KDF.

| Relative offset | Bytes | Field | Passphrase slot kind 1 | Recovery slot kind 2 |
|---|---:|---|---|---|
| 0 | 1 | Kind | 1 | 2 |
| 1 | 1 | KDF | 1: Argon2id v1.3 then HKDF | 2: HKDF only, high-entropy input |
| 2 | 2 | Profile ID | 1: candidate A1 below | 1: R1 below |
| 4 | 4 | Argon memory KiB | 65536 for candidate A1 | 0 |
| 8 | 4 | Argon passes | 3 for candidate A1 | 0 |
| 12 | 2 | Argon lanes | 4 for candidate A1 | 0 |
| 14 | 2 | Reserved | 0 | 0 |
| 16 | 16 | Salt | Fresh CSPRNG bytes | Independent fresh CSPRNG bytes |
| 32 | 12 | Wrap nonce | Fresh CSPRNG bytes | Independent fresh CSPRNG bytes |
| 44 | 4 | Reserved | Zero | Zero |

`H0 = F || D_0 || ... || D_(N-1)` is exactly `40 + 48*N` bytes (88 or 136).
Wrapped record `W_i` starts at `40 + 48*N + 48*i`, is exactly 48 bytes and contains
32-byte encrypted DEK followed by 16-byte tag. `H = H0 || W_0 || ... || W_(N-1)`.
Payload starts at Hlen, ends at `Hlen+C`, and is ordinary AES-GCM ciphertext with
the 16-byte tag appended in the Web Crypto convention.

Hard container maxima: plaintext P = C−16, at most **104857600 bytes** (100 MiB);
file at most **104857848 bytes** (100 MiB + 248 bytes). One-slot overhead = 152
bytes; two-slot overhead = 248 bytes. Arithmetic is checked before allocation:
read uint64 as BigInt, bound it, verify exact file length, then convert bounded
values to Number. Never trust a declared Hlen/C to size an allocation or seek.
Operational browser limits can be lower only after explicit product approval;
see plan. These hard ceilings are not a claim that 100 MiB is mobile-safe.

## 3. Key derivation, associated data and sealing

All ASCII labels below are encoded as their exact UTF-8 bytes (no quote marks).
The `00` separator is one zero byte. `u32be(i)` is four bytes.

Passphrase input: exact UTF-8 encoding of the supplied string, no trimming,
case-folding, Unicode normalization or silent truncation. Reject unpaired UTF-16
surrogates before encoding; do not silently replace them. Encoded length 1–1024
bytes accepted by decoder; writer's stronger UX policy is a gate in the plan.
Empty/>1024-byte inputs are refused before derivation. Confirmation compares exact
strings. Changing keyboard normalization can change the secret; document this.

Candidate A1: Argon2id version `0x13`, type id, `m=65536 KiB`, `t=3`, `p=4`, salt
16 bytes, output 32 bytes; secret and Argon associated-data inputs empty. This is
RFC 9106's memory-constrained starting profile. **Not release-approved:** benchmark
and implementation review may change the proposal before freeze. Lanes are
algorithm semantics even if a WASM implementation computes them sequentially.
They must not be silently changed to match execution threads.

`K0 = Argon2id(passphraseBytes, slotSalt, A1)`.
`KEK = HKDF-SHA-256(IKM=K0, salt=slotSalt,
info="meridian-backup/v1/passphrase-kek", length=32)`.

Recovery R1: owner secret R is 32 independent CSPRNG bytes.
`KEK = HKDF-SHA-256(IKM=R, salt=slotSalt,
info="meridian-backup/v1/recovery-kek", length=32)`.
HKDF is appropriate for random input, not low-entropy passwords.

For both kinds:
`AADwrap_i = UTF8("meridian-backup/v1/wrap") || 00 || H0 || u32be(i)`.
`W_i = AES-256-GCM(KEK_i, wrapNonce_i, plaintext=DEK,
AAD=AADwrap_i, tagLength=128)`.

After all W records exist:
`AADpayload = UTF8("meridian-backup/v1/payload") || 00 || H`.
`payload = AES-256-GCM(DEK, payloadNonce, plaintext=Pbytes,
AAD=AADpayload, tagLength=128)`.
Output exactly `H || payload`. Decryption must authenticate both selected W and
payload; successful unwrap alone must not expose summary or enable restore.
Changing another slot's wrapper fails payload authentication even when the chosen
slot unwraps successfully. Changing any structurally valid H0 byte changes wrap
and payload authentication. Public parsing rejection can occur first for invalid
structure/unsupported profile; authentication need not be attempted then.

Use only `crypto.getRandomValues`/Web Crypto vetted primitives and a separately
reviewed Argon implementation. No Math.random, clock-derived keys/nonces, homemade
KDF/MAC/cipher or plain SHA password hash. Import runtime AES keys with minimal
usages and non-extractable where possible. Wrapping raw DEK bytes temporarily
requires handling/exportable generation before import; non-extractability does
not eliminate earlier copies or hostile-origin key use. Explicit raw-byte key
encryption uses the standard AEAD construction; its composition with this new
framing needs specialist review, not a claim it is an existing audited protocol.

## 4. Nonce and credential-change rules

Every export generates fresh DEK, each slot salt and each nonce. DEK is used for
exactly one payload encryption. Each derived KEK is used for one wrap per file;
fresh per-slot salt separates future files even when a passphrase/recovery secret
is reused. Retry download uses the same sealed bytes, not a new invocation with
reused nonce. No persistent counters or writer identities are required.

Version 1 **does not support in-place rewrapping**. H includes wrapped records in
payload AAD: changing a password/recovery slot changes AAD. Re-encrypting with the
same DEK/nonce and changed AAD would violate the GCM single-use rule. Changing
any credential or header requires fully authenticating/decrypting original file,
then constructing a **new file** with fresh DEK/salts/nonces and all intended
slots, and downloading it. Original copies remain decryptable under their old
secrets and cannot be revoked. Password-change tooling itself is deferred from
the initial implementation; creating another backup is the initial workflow.

AEAD nonce random collision is probabilistic, not impossible. Per-file fresh keys
and one encryption per key greatly constrain reuse; independence/CSPRNG failure
and wrap derivation composition still require review. File loss/restore does not
reset counters because none are used. Clone/export is another independent file.
No forward secrecy claim against later theft of a file's passphrase/recovery key.

## 5. Recovery-key encoding and limits

Candidate portable encoding: `MBR1-` followed by eight groups of eight hexadecimal
digits separated by hyphens, encoding the 32 raw bytes in order. Exactly 76 ASCII
characters; prefix uppercase; hex accepted upper/lowercase; surrounding ASCII
space/tab/CR/LF may be removed only for recovery input. No internal whitespace,
additional groups or silent character correction. Decoder rejects any other
syntax; there is no embedded recovery checksum in v1. Possession is verified by
the authenticated wrapper, not length/syntax. Confirm by re-entry and future
rehearsal; do not claim syntax catches all transcription errors.

Recovery material is not embedded raw in the backup, URL, filename or preferences.
Display/save separately with clear custody guidance. Default fresh recovery key
per backup if selected; reuse across backups must be a separate deliberate policy
because stolen common key unlocks every corresponding file. If passphrase and
recovery key are both gone, encrypted file is intentionally unrecoverable. The
provider/application cannot recover it; a surviving plaintext local database can
create a **new** backup, not decrypt the old one. This is not vault enrollment or
membership recovery.

## 6. Deterministic parser and resource policy

1. Check actual File.size before read; read only fixed prefix then bounded header.
   Ensure header truncation/type/range failure never starts Argon allocation.
2. Compare exact magic, version, suite, zero reserved bytes, N, canonical kinds,
   length formulas, profile/parameter agreement and actual total file length.
3. Allow only exact approved profile tuples, not arbitrary values beneath caps.
   Candidate parser A1 tuple above only. Recovery tuples must have zeros in Argon
   fields. Unknown slot/KDF/profile rejected even if another slot looks supported.
4. Require explicit secret kind; no automatic recovery/passphrase trial, no extra
   KDFs, no parameter fallback, no plaintext retry. KDF runs only after user action.
5. Read bounded ciphertext; derive selected KEK and authenticate W (DEK exactly
   32 bytes), then authenticate payload. No streaming unauthenticated plaintext.
6. P must be 1..100 MiB; decode **fatal UTF-8**, reject BOM/invalid encodings; parse
   exactly one JSON object. No compression/content-type sniffing or embedded HTML.
7. Apply additional resource-only JSON checks before domain validation: candidate
   max nesting 64, total array elements 250000, total object members 250000,
   individual decoded string/key UTF-8 length 1048576 bytes, numeric token length
   128 ASCII bytes, no duplicate object member names or prototype magic keys
   (`__proto__`, `prototype`, `constructor`). Aggregate counts include every nested
   array/object, including ignored logical fields. Compare decoded member names
   (so escaped and literal equivalent names duplicate). Bounds on decoded strings
   apply while scanning escapes, before allocating an oversized decoded string;
   numeric token bounds apply before JSON.parse/numeric conversion.
   For resource counting only, use TextEncoder/USVString-equivalent byte length:
   a valid surrogate pair counts its scalar's UTF-8 bytes; each unpaired surrogate
   counts three replacement-character bytes. Do **not** replace the decoded
   string/key or its code units. JSON-escaped lone surrogates remain accepted
   unchanged wherever existing logical validation accepts them; JSON.stringify
   preserves them as escapes. Fatal UTF-8 rejects raw surrogate encodings, not
   valid ASCII JSON `\uD800` escapes. This differs deliberately from rejecting
   unpaired surrogates in a passphrase. Duplicate/key checks compare exact decoded
   JavaScript UTF-16 code-unit sequences, with no Unicode normalization.
   A bounded lexical scan/decoder must enforce these before materializing the
   full object; JSON.parse alone does not reject duplicate members/depth. Values
   equal to these names remain ordinary permitted strings; restriction is keys.
   These are **candidate export/restore limits** needing corpus/compatibility review,
   not current logical backup invariants. Do not silently drop facts to meet them.
8. Reuse `store.backup.validate` without weakened checks. No SQL/restore before
   authenticated decode, logical validation and explicit REPLACE confirmation.
   Store restore revalidates and performs its existing atomic replacement.

Argon preflight candidate hard ceilings for experimental tuning: 128 MiB memory,
6 passes, 4 lanes, output 32 bytes; released parser must still accept **only**
reviewed named tuples. Do not turn these upper limits into a permissive parameter
range. Benchmarking happens offline/in review; incoming file cannot request it.
One active KDF/restore task, cancellation/timeout handled by terminating dedicated
KDF/container worker; stale task result ignored via request identity. Worker
termination cannot prove JS/WASM/OS memory was securely erased.

## 7. Plaintext compatibility, versioning and errors

Encrypted path is binary-only, extension `.meridian-backup`, MIME
`application/octet-stream`; recognition is by content, not MIME/extension alone.
Choose neutral filename `meridian-backup.meridian-backup` (browser can add a local
collision suffix); no creation time, account/name/currency/version in filename.
Filesystem/download times and ciphertext size remain visible.

Maintain an explicitly labelled legacy plaintext restore path for valid JSON
logical formats 1–5 with existing size policy/REPLACE warning. On encrypted mode,
missing magic rejects; on auto detection exact magic routes encrypted and locks
that route even if subsequent parsing/authentication fails. A partial magic prefix
or `.meridian-backup` name also routes to reject-as-encrypted, never to JSON.
Unknown binary never enters JSON. A separate user-confirmed plaintext selection
accepts optional UTF-8 BOM/whitespace only as defined by that compatibility path;
it never accepts a failed encrypted file merely because its bytes were reinterpreted.
Precisely certify supported BOM behavior during integration rather than changing
legacy semantics now. A wholly replaced valid plaintext file remains plaintext;
backward compatibility cannot prove it was once an encrypted file.

Container version, cryptographic suite, KDF profile and decrypted logical format
are independent gates. Reject unknown versions/suites/profiles before KDF, no
automatic weaker algorithm. Inner backup `formatVersion`, not local schema number,
is the existing restore-compatibility gate; do not add a future-schema rejection
that was rejected in the independent release review. New crypto versions require
new vectors/review and explicit supported-decoder policy. No extensibility fields
in v1; extension requires a new version rather than ignoring trailing bytes.

Typed proposed error categories: invalid/truncated framing; unsupported
container/suite/profile; size/resource policy; cancelled/unavailable capabilities;
**cannot unlock backup** (wrong secret or authenticated corruption); authenticated
invalid UTF-8/JSON; invalid logical backup; commit failure; committed but refresh
failed/commit outcome uncertain. Unlock error text must not say which secret/tag
failed, log inputs or offer plaintext fallback. Distinct public framing/capability
errors are useful and not a claim of constant-time behavior. Offline attackers
already have a key-guess success test: a generic UI message does not stop guessing.

## 8. Authenticated metadata and residual disclosure

Magic/version/suite, unlock-slot count/kinds, KDF parameters, salts/nonces and
ciphertext length are public and authenticated in AAD. No creation/application
version, monetary currency, entity count/IDs, username, vault ID or recovery hint
appears outside ciphertext. `created`, `schemaVersion` and logical format stay
inside the current payload. Header is not confidential; KDF parameters cannot be
hidden from a portable offline reader. No padding in v1: ciphertext size reveals
payload byte length exactly, correlations across files remain. Optional future
padding requires reviewed length framing/version, not ad hoc trailing bytes.

Old valid backup decrypts normally. Created time inside payload is authenticated
but supplied by its creator/clock; it is not a latest-state proof. Show date/counts
after validation and require replacement consent. No automatic anti-rollback
counter or persistent vault commitment in this standalone stage. File authentication
does not establish where it came from or whether someone with its secret altered
financial facts. No claims of zero knowledge, native key isolation or local OPFS
encryption.

## 9. Interoperability/test requirements and primary sources

Independent implementations must agree on offset math, full F/D/W/H bytes,
passphrase/recovery encoding, Argon output, HKDF outputs, AADs, tags and full file.
Fixed secret/randomness belongs only in non-sensitive tests; production random
generator cannot have a URL/test switch. Both slots must yield the same DEK and
payload, and mutation of unselected wrapper must fail payload authentication.
No encrypted fixture generated or cryptographic code run during this investigation.
See plan for adversarial corpus and financial preservation oracles.

The proposed composition is a new application container built from established
primitives; **not a new cryptographic primitive and not an audited existing
protocol**. Compare against standard reviewed containers at specialist gate A
before deciding whether this framing's bounded parsing benefit justifies its
composition burden.

- [NIST SP 800-38D](https://csrc.nist.gov/pubs/sp/800/38/d/final): AEAD/GCM and
  nonce/AAD obligations; primitive approval does not certify this container.
- [Web Crypto Recommendation](https://www.w3.org/TR/2017/REC-WebCryptoAPI-20170126/):
  AES-GCM, HKDF/PBKDF2, randomness and browser security/key limitations.
- [Argon2 RFC 9106](https://www.rfc-editor.org/rfc/rfc9106.html): Argon2id
  parameters and known-answer vectors, including memory-constrained profile.
- [HKDF RFC 5869](https://www.rfc-editor.org/rfc/rfc5869.html): high-entropy
  extraction/expansion, purpose labels and vectors; not a replacement password KDF.
