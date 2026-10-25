# Sync decision: simple encrypted Google Drive sync (2026-10-08)

**Decided by the owner, 2026-10-08.** This replaces the multi-phase Secure Sync
programme ([plan](../archive/secure-sync/SECURE_SYNC_PLAN.md), [Phase 0 design](../archive/secure-sync/SECURE_SYNC_PHASE0_DESIGN.md))
as the active direction. Those documents stay as the record of the larger
design that was considered; their gates G2–G6 apply to that design, not to this one.

## What the owner asked for

"A really simple and safe sync between my devices", automatic, with no manual
export/import. Editing on two devices while both are offline is rare and may
be resolved by choosing one copy.

## Decisions

| Question | Decision |
|---|---|
| G1 threat model | **T1 — storage and transport privacy.** Protect against Google (or anyone with the stored files, a network observer, or a stolen Drive token alone) reading financial data. |
| Storage | The person's own Google Drive, hidden app folder only (`drive.appdata` scope). |
| Sign-in | Google OAuth for client-side web apps, by full-page redirect. No Google JavaScript is loaded into the app. |
| Data model | One encrypted snapshot of the whole database (the backup format), not an operation log. |
| Merging | **None.** If both sides changed, the person chooses one copy; the other is kept as an encrypted conflict copy. |
| Key | One random 32-byte vault key per sync, shown as a recovery code and a QR code. Not derived from a password. |
| Revoking a device | Replace the recovery code (re-encrypts the cloud copy under a new key). Cross-device coordination: [architecture/SYNC_KEY_REPLACEMENT.md](../architecture/SYNC_KEY_REPLACEMENT.md) (built, 2026-10-25). |

## Construction

- **Recovery-code replacement**: an empty intent lock in `appDataFolder`,
  before/after write checks, three-second settle wait and up to three sweep
  passes fence other upgraded devices. Locks expire after ten minutes; the
  replacing device refuses deletion after five. A device-only write-ahead
  `replaceIntent` recovers interrupted replacement. Ordinary uploads keep
  revision-based race detection and do not acquire locks.
- **Envelope** (`src/sync/envelope.ts`): `MRDNSYNC` ‖ format 1 ‖ 16-byte key
  check ‖ 12-byte random nonce ‖ AES-256-GCM(gzip(JSON)). The full header is
  the associated data. Keys are separated with HKDF-SHA-256 (encryption key,
  key check). Open refuses unknown formats, a mismatched key, any tampering or
  truncation, and decompressed payloads over 256 MiB, before returning anything.
- **Payload**: `{ kind, payloadVersion: 1, createdAt, sequence, backup }`.
  `backup` is the existing logical backup (format 4), validated by the normal
  restore path, which replaces the database atomically or not at all.
- **Recovery code** (`src/sync/recovery-code.ts`): Crockford base32 of the key
  plus a 2-byte SHA-256 checksum, 11 groups of 5. The checksum catches typos
  before any network work.
- **Change detection**: a SHA-256 of the canonical backup content (record
  lists sorted, `created` ignored) compared with the hash at the last sync.
- **Cloud change detection**: Drive's `headRevisionId` compared with the
  revision this device last uploaded or applied.
- **Sync rules** (`src/sync/engine.ts`): only local changed → upload; only
  cloud changed → replace local; both → conflict. A local edit made during a
  download is re-checked just before replacing, so it becomes a conflict
  rather than being overwritten.
- **Racing uploads**: Drive has no conditional update, so after every upload
  the engine lists revisions; one between its starting revision and its own
  means another device uploaded at the same moment, which is reported as a
  conflict with that device's copy available.
- **Rollback**: every upload carries `sequence` = highest seen + 1. A cloud
  copy with a lower sequence than this device has already synced is never
  applied automatically; it is a conflict (`older-cloud`).
- **Conflict-copy restore**: saves the data being replaced as an encrypted
  conflict copy before local replacement and invalidation. Restore completion
  closes its confirmation; the following sync runs in the background, with
  failures reported through the normal sync status and retried as usual.
- **Device state** (`src/sync/state.ts`): key, token, revision, hash and
  sequence live in IndexedDB, outside SQLite, so they never enter a backup
  export or a synced snapshot.
- **Sign-in** (`src/sync/google-auth.ts`): a random `state` is checked on
  return; the token fragment is removed from the address bar before the app
  renders; the granted scopes must include `drive.appdata`. On app open with
  an expired token the app makes one silent `prompt=none` round trip (skipped
  offline or when Google is unreachable within 2.5 s), otherwise it shows
  "Sign in again".
- **Headers**: CSP `connect-src` adds `https://www.googleapis.com`;
  `Permissions-Policy` allows the camera for this origin only, used when the
  person chooses "Scan QR code".

## Accepted risks (T1)

- Replacement lock names, timing, `purpose`/`holder` and `replaceLock` tags
  reveal replacement activity to Google, but contain no key or ledger data.
  Protection assumes timely Drive lists and clocks within five minutes;
  older builds ignore locks. An in-flight upload may remain only on its
  originating device until it joins again, and an old-key conflict copy can
  remain readable until its writer retries deletion. Orphaned tagged files
  are left alone if the replacing device is lost.
- Data on each device (OPFS) and exported backup files stay unencrypted. Use
  the operating system's disk encryption and screen lock.
- Malware or a malicious browser extension on an unlocked device can read the
  data and the vault key.
- The app code served from the deployment is trusted (a malicious update could
  read the key). This is inherent to a web app.
- Google can see that a Meridian sync exists, its approximate size, and when
  devices sync. It cannot read the contents or alter them undetected.
- Sync conflict copies (kept when two devices disagree) are separate files
  whose name and Drive `appProperties` are not encrypted, because only the file
  content is. Google can read the name (a fixed prefix, the save time and which
  side it came from, `this-device` or `other-device`) and the two properties,
  `savedAt` and `source`, as well as the file's size. The ledger inside is
  still encrypted.
- Anyone with the recovery code **and** access to the Google account can read
  the data. Treat the code like a password; replace it if it may have leaked.
- Losing every device and the recovery code means the synced data cannot be
  decrypted. That is intentional.
- Someone with the Google account can delete the synced files or put an older
  copy back. Deletion is repaired from any device on its next sync; an older
  copy is detected and the person is asked.
- Two devices editing offline produce a conflict; the person chooses one copy
  and can restore the other from Settings → Sync.
- On the web, Sign out of Google and Turn off sync are local only (decided
  2026-10-17, sweep finding S-04): the access token is deleted from the device
  but not revoked at Google, so it stays valid for the rest of its hour and
  Meridian stays on the Google Account's list of apps with access until the
  person removes it at myaccount.google.com/permissions. The Android app asks
  Google to revoke. See [SECURITY_PRIVACY_REVIEW.md](../SECURITY_PRIVACY_REVIEW.md#google-sign-out-on-the-web-is-local-only-2026-10-17-s-04-accepted).

## Not covered

- Encrypting data on the device (T2) or protection from a malicious publisher (T3).
- Background sync while the app is closed (a web app cannot rely on it); sync
  runs when the app opens, after changes, on return to the foreground and every
  minute while visible.
- Measured behaviour of installed PWAs on real Android and desktop devices
  (G2 in the old plan). The sign-in redirect leaving and re-entering an
  installed PWA must be checked on the owner's devices after deployment
  (see [SYNC_SETUP.md](../SYNC_SETUP.md#check-on-your-devices)).
- An independent cryptographic review. The construction uses only standard
  primitives through the browser's Web Crypto API, but has not been reviewed
  by a third party.
