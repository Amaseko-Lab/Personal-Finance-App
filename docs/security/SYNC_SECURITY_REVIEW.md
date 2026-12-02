# Secure sync investigation: baseline and security review

Status: **planning only; no sync, authentication, cryptographic format, schema,
dependency or infrastructure implemented**. Inspection date: 2026-10-02
(Asia/Singapore). This is a design review, not a cryptographic audit.

## Baseline and evidence precedence

| Item | Inspected result |
|---|---|
| Root | `D:\Self Projects\Personal Finance App` |
| Branch / HEAD / local main | `main`; `c5fc2618d239c931c301550dbfe85a1bfac7a910` |
| Starting working tree | Clean, including untracked files |
| Release | `package.json` version `1.0.0`; local `v1.0.0` resolves to `7ac76d7d8f77d2eb96f669f847b2cf08d22fdb9d` |
| Current HEAD | Post-release repository cleanup; HEAD is after the release tag |
| Persistence | Schema 9; logical backup format 5; formats 1–5 accepted |
| Verification boundary | Source and documentation inspected here. Historical release checks are not newly executed or live deployment verification |

Git printed a permission warning for the user's global ignore file; status itself
returned no changes. No upstream fetch was performed. Local `main`, not an
assumed current remote tip, defines this investigation's exact baseline.

Current implementation and the later completed reports take precedence over
Stage 0 proposals. `docs/archive/foundation/CONTEXT.md` still describes an empty source tree and
provisional Vite/Next.js, IndexedDB and local-model choices. The app is now a
Vite/React/TypeScript SPA. `DATABASE.md`'s provisional SQL is not current schema;
`src/persistence/schema.ts` is. Old repository Stage 15 describes holdings outside
net worth; roadmap Stage 16 and `investments/performance.ts` define a separate
market-value net-worth adjustment. The original release-verification heading and
older roadmap sections retain pending deployment text; the later closeout in
`CURRENT_STATE.md` and the end of the independent verification report supersede
it. Do not interpret those historical passages as current failures.

Read: `PRODUCT.md`, `docs/archive/foundation/CONTEXT.md`, `CURRENT_STATE.md`,
`docs/NEXT_STAGES_PLAN.md`, architecture/database/financial-engine documents,
`docs/archive/stages/PRODUCTION_PERSISTENCE_REPORT.md`, `docs/archive/stages/STAGE11_REPORT.md`,
`docs/SECURITY_PRIVACY_REVIEW.md`, roadmap Stage 18–20 reports and
`docs/archive/release-1.0/INDEPENDENT_RELEASE_VERIFICATION.md`. Historical release evidence reports
1,068 unit tests and 82 E2E journeys after B4; no claim of a fresh pass is made.

## Method and assumptions

Applied the installed `security-threat-model` workflow: evidence-grounded system
model, explicit assets/edges, attacker capabilities/non-capabilities, abuse paths,
qualitative likelihood/impact, controls, residual risks and review paths. Applied
`security-best-practices` with its JavaScript general frontend and TypeScript/React
references: XSS sinks, secret storage, CSP/headers, network destinations, worker
messages, service-worker privilege, parsing and supply-chain trust.

Owner confirmed: one owner, own devices only. No household collaboration or
public home-server exposure. Offline recovery-key custody remains a decision gate
unless the owner separately confirms it. Both random-key and passphrase recovery
are evaluated; no unattended or provider-assisted decryption is assumed.

Skill adaptation: server-side validation of plaintext cannot secure an E2EE
payload the server cannot read; it must validate routing/size/authorization while
clients validate plaintext. Dedicated Worker RPC is not cross-window messaging:
the generic `targetOrigin` recipe does not apply to `Worker.postMessage`.
The existing BYOK Claude flow intentionally uses sessionStorage, contrary to the
generic secret-storage recommendation; this is a documented local-browser risk,
not permission to replace it with a cloud proxy. No new backend framework exists
to audit. The owner's requested filenames and scope replace the skill's generic
report filename and implementation suggestions.

## Source evidence map

Line references describe this baseline; symbols are the more durable anchors.

| Evidence | What actually exists / implication |
|---|---|
| `src/store/store.ts:92`, `Store.transaction`, `SqliteStore.transaction` | Explicit `tx` repository handle; financial sync must commit facts plus its future journal/cursor with that handle |
| `src/persistence/transaction-ownership.ts:1`, `TransactionOwnership`, `TransactionHandle` | Per-connection root gate, owned savepoints, expiring handles; awaiting root repositories from a transaction can deadlock |
| `src/store/factory.ts:39`, `createBrowserStore` | OPFS required; failed initialization closes/terminates worker; no silent memory fallback |
| `src/persistence/browser/db.worker.js:38`, `init`, `handle` | SQLite-WASM; primary `opfs-sahpool`, conditional isolated `opfs`; FIFO RPC; fixed `/meridian.db` filename |
| `src/persistence/browser/worker-client.ts`, `WorkerSqliteConnection` | Main-thread typed worker client and lifecycle; inspect crash/timeout and retry behavior before sync |
| `src/persistence/migrations.ts:8`, `runMigrations` | Schema 8, per-migration atomicity, rejects a newer local database; not a distributed schema agreement |
| `src/persistence/int64.ts`, `assertStorableMinorUnits` | Signed 64-bit persistence boundary; domain BigInt is wider |
| `src/store/repositories.ts:294`, `assertConsistentTransferPair`; `:635`, `createTransfer` | Exact two-leg transfers, repository guards, owned atomic operations; constraints alone do not express every domain rule |
| `src/store/repositories.ts:381`, `assertHoldingsPermitAccountChange`; `:1009`, `assertNameAvailable` | Cross-entity account/holding constraints and category name uniqueness; distinct entity IDs can still conflict |
| `src/app/transactions/commands.ts:1`, transaction/transfer commands | Domain factories and re-read of stored record guard transfer mutation; not a ready-made network apply API |
| `src/store/backup.ts:83`, `BACKUP_FORMAT_VERSION`; `:291`, `exportBackup`; `:574`, `validateBackup`; `:1218`, `restoreBackup` | Logical exact facts, validation, atomic REPLACE restore. Export collects lists using Promise.all and later import rows: no explicit whole-export read transaction |
| `src/app/settings/useDataManagement.ts:42`, `RESTORE_CONFIRMATION_WORD`; `data-commands.ts` | Local restore has typed REPLACE confirmation and app invalidation; unsuitable as automatic sync restore |
| `src/store/import-repository.ts`, `src/import/`; `src/app/transactions/import-commands.ts` | Batch/row identity, deduplication and undo provenance are financial facts, not disposable sync metadata |
| `src/store/plan-repository.ts:1`, `PlanScenarioRepository.save` | Scenario plus all events saved atomically; one merge unit |
| `src/domain/money/`, `ledger/`, `budget/`, `goals/`, `investments/`, `planning/` | Financial validation/calculation authorities; see conflict model for exact invariants |
| `src/ai/chat.ts`, `src/app/assistant/cloud.ts` (`buildAssistantInput`); `useAssistant.ts`; `data-slice.ts` | Optional aggregate slice (with category, goal and plan names) plus question/history leaves device; the key comes from the shared AI settings (`sessionStorage`, or `localStorage` if the person chose to remember it) and the assistant's consent is in `sessionStorage`; conversation in memory; AI does not write facts. Updated 2026-10-17: the assistant moved onto the shared providers (this row first cited `claude.ts` and `SESSION_KEY`) |
| `src/security/headers.ts:18`, `CONTENT_SECURITY_POLICY`; `vercel.json` | Self-hosted scripts/worker, wasm compilation permission, self + Anthropic connections, no framing; no sync destination allowlist yet |
| `src/pwa/service-worker.template.js:16`, install/activate/fetch; `vite-plugin.ts`; `src/app/pwa/lifecycle.ts` | Versioned shell precache, user-mediated updates, no financial caching/background sync; cache digest is not a publisher signature |
| `src/app/store/seed-hosts.ts`; `src/spike/` | Loopback-only destructive test seeds; separate developer harness remains shipped |

Search found identifier generation (`randomUUID`, some time/random fallbacks)
and build-time hashing, not a production vault/encryption/KDF utility. Sync must
use cryptographic identifiers and fresh randomness; existing non-secure-context
ID fallbacks are not suitable key/nonce sources.

## Relevant existing security posture

Positive controls: React text rendering for imports and assistant output;
parameterized SQL values; domain factories; validated rows; foreign keys/CHECKs
and holding lifecycle triggers; size caps before file read (10 MB statements,
100 MB backups); atomic validated restore; typed persistence failure; persistent
storage request only on action; CSP/network restriction; app-shell-only caching.
These reduce attack surface but do not establish vault/device authentication.

| ID / priority | Finding and concrete impact | Evidence / recommendation |
|---|---|---|
| SR-01 / high conditional | Database and exported JSON are plaintext. A copied readable profile/database or backup exposes financial history, regardless of future E2EE transport | `SECURITY_PRIVACY_REVIEW.md` §5; Store factory/backup. Separate local-at-rest decision; encrypted backup before remote storage |
| SR-02 / high conditional | Own-origin malicious release, XSS or privileged extension can read facts and use unlocked keys. Non-extractable keys do not prevent decryption as an oracle | headers, SW, React boundaries. Separate publisher from blob service, review delivery/build access, consider packaged client if publisher resistance is required |
| SR-03 / medium | Claude consent sends the aggregate slice **and** free-form question and six turns; the slice includes category labels, goal names and plan name, although it excludes account names and individual transaction records. User-entered detail can also leave. Session key readable to origin script | `data-slice.ts`, `claude.ts`, `useAssistant.ts`. Keep consent/key local and exclude from sync; accurately describe this exception |
| SR-04 / medium design prerequisite | Backup export has no explicit coherent read snapshot. Concurrent writes between list reads can mix generations; do not assume every export is a sync checkpoint | `backup.ts:291–322`, `store.ts` backup wrappers. Record separately; future snapshot capture must own a read boundary and include journal frontier. No fix made here |
| SR-05 / medium follow-up | SAH pool assumes single active owner, browser eviction/private profiles remain non-durable, worker crash recovery deserves verification | factory/worker/capability and release review. Sync never introduces a second DB worker or writes from the SW; retain offline failure honesty |
| SR-06 / low contextual | Loopback seeding and diagnostic harness remain destructive for real local-host data; stale docs can mislead implementers | seed-hosts, release reports. Separate production build exclusion/docs cleanup; not repaired here |
| SR-07 / high sync prerequisite | Arrival-dependent goal/scenario ordering can produce divergent planning outputs from otherwise identical financial facts | `repositories.ts:800`, `projection.ts:183`, `plan-repository.ts:126`. Gate deterministic ordering/selection and permutation tests before multi-writer sync; no current production behavior altered |

No newly demonstrated exploitable remote vulnerability is asserted. Priorities
reflect consequences under stated compromise models, not a penetration-test result.
Do not rerun or broaden application gates just to imply this design is verified.

## Investigation index

- [Threat model](CROSS_DEVICE_THREAT_MODEL.md): assets, boundaries and attackers.
- [Key management](E2EE_KEY_MANAGEMENT.md): hierarchy, enrollment, rotation, recovery.
- [Conflict model](SYNC_CONFLICT_MODEL.md): financial correctness and hostile delivery.
- [Architecture options](SYNC_ARCHITECTURE_OPTIONS.md): backend classes and Tailscale.
- [Delivery plan](../archive/secure-sync/SECURE_SYNC_PLAN.md): phases, adversarial tests, decision gates.

## Research basis and verification limits

Primary sources consulted on 2026-10-02. Standards describe available primitives,
not proof of browser/device interoperability or of a secure composition:

- [W3C Web Crypto](https://www.w3.org/TR/webcrypto/): key operations, AEAD,
  derivation and API security boundaries.
- [Argon2 RFC 9106](https://www.rfc-editor.org/rfc/rfc9106): memory-hard KDF,
  test vectors and parameter-selection guidance.
- [HPKE RFC 9180](https://www.rfc-editor.org/rfc/rfc9180): established encryption
  construction to evaluate for device/recovery wrapping; no assumption of a
  built-in browser HPKE API or of sender authorization from base mode.
- [WebAuthn Level 3](https://www.w3.org/TR/webauthn-3/): PRF extension is a
  candidate unlock mechanism; support must be tested.
- [SQLite WASM persistence](https://www.sqlite.org/wasm/doc/trunk/persistence.md):
  OPFS VFS/concurrency constraints.
- [Tailscale encryption](https://tailscale.com/docs/concepts/tailscale-encryption),
  [Tailnet Lock](https://tailscale.com/docs/features/tailnet-lock),
  [HTTPS certificates](https://tailscale.com/docs/how-to/set-up-https-certificates):
  network trust and deployment implications.

No browser capability experiment, provider deployment, cryptographic prototype,
application test rerun or live-service verification was performed in this study.
Independent review results are recorded in the delivery plan after draft review.

## Addendum, 2026-10-17: web sign-out is local only (sweep finding S-04)

The review above is the 2026-10-02 baseline and was written before sync existed.
This addendum records one decision about the sync that was built later; it does
not change the findings above.

**Decision (owner, 2026-10-17): on the web, signing out of Google or turning off
sync is local only.** It deletes the access token and sign-in state from the
device but does not call Google's revoke endpoint. Android does revoke, through
Play services. The finding is S-04 in
[the 2026-10-14 sweep](../archive/audits/SECURITY_SWEEP_2026-10-14.md); the full reasoning is in
[SECURITY_PRIVACY_REVIEW.md](../SECURITY_PRIVACY_REVIEW.md#google-sign-out-on-the-web-is-local-only-2026-10-17-s-04-accepted).
In short:

- The web token is an implicit-flow access token that lasts about an hour, with
  `drive.appdata`, `openid` and `email` scopes, and no refresh token.
- Sync data in Drive is encrypted under the vault key, which Google and the token
  never see. A token leaked before sign-out could therefore delete or replace the
  cloud copy for up to an hour but not read the ledger. This sits inside the T1
  model in [SYNC_DECISION.md](SYNC_DECISION.md) ("a stolen Drive token alone").
- Revoking would add `https://oauth2.googleapis.com` to the CSP, which needs an
  owner decision under `AGENTS.md`, and would shorten exposure by at most an hour.
- The Google Account keeps a list entry for Meridian until the person removes it
  at [myaccount.google.com/permissions](https://myaccount.google.com/permissions).
  Settings → Sync tells them so on the web build.
- Revisit if the CSP is widened for another reason, the web build gains a
  long-lived grant or refresh token, or the threat model changes.
