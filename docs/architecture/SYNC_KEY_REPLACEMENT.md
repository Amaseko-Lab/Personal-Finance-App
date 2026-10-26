# Replacing the sync key across devices (design)

**Status: built, 2026-10-25 (GitHub issue #29, follow-up from PR #23).**
Implements the owner's seven decisions below. The real-account list-lag check
is still manual; see [Checking a new build](../SYNC_SETUP.md#checking-a-new-build).

Background: [security/SYNC_DECISION.md](../security/SYNC_DECISION.md) (sync
model), [SYNC_SETUP.md](../SYNC_SETUP.md) (person-facing steps),
`src/sync/engine.ts` (`SyncEngine.replaceKey`).

## The problem in one paragraph

"Replace recovery code" must leave Google Drive holding nothing the old code
can open. Drive has no conditional update and no conditional delete, so while
one device replaces the key, another device can still write under the old key.
Two such writes are not handled today.

## The two races, traced through the code

Line numbers are for `src/sync/engine.ts` at commit `6ac0513`.

### Race 1: an upload lands between the last check and the delete

1. `replaceKey` reads the vault file `old` (line 431) and checks its head
   revision against `lastRevisionId` (432).
2. It writes the new vault and the re-encrypted copies (454-459), which takes
   several requests.
3. It reads the head again (464) and throws if it moved (465).
4. It deletes the old vault (467).

Another device's `upload` (line 710) is `updateFile` (715) on the same file.
If that request commits after step 3 and before step 4, Drive accepts it and
step 4 then deletes the file it landed in. The data is gone from Drive. The
other device does not know: `upload` calls `markSynced` (717) as soon as
`updateFile` returns.

The window is one round trip (the delete request), plus however long the
other device's request is in flight. It cannot be closed by reading again,
because any read is followed by another gap before the delete.

### Race 2: a conflict copy is created during the replace

`replaceKey` lists conflict copies once (440) and re-encrypts only those. A
copy is created by `saveConflictCopy` (784), which `resolveConflict` (749),
`restoreConflictCopy` (819) and `joinVault` (378) call before they change
local data. If another device creates a copy after line 440:

- it is not re-encrypted, so the new key never covers it;
- it is not in `pendingDeletes` (487), so nothing ever deletes it;
- it is under the revoked key, so the revoked code can open it. This defeats
  the point of replacing the key.

`saveConflictCopy` also lists and prunes copies beyond the newest ten
(790-795), so it can delete copies while `replaceKey` is working on them.

### Related: the normal upload

`syncOnce` reads the head (590), compares it with `lastRevisionId` (602) and
calls `upload` (603). Two devices can both pass that check and both call
`updateFile`. This is not new and is not specific to key replacement:
`checkForRace` (722) detects it afterwards from the revision list and turns it
into a `raced` conflict. See "Does it also cover normal uploads?" below.

## What Drive does and does not guarantee

What the sync code relies on today:

| Assumption | Where it is used |
|---|---|
| `files.get` after a write returns the new `headRevisionId`. | `upload`, `markSynced`, `replaceKey` |
| `revisions.list` returns earlier revisions, oldest first, including other devices' uploads. | `checkForRace` |
| `files.list` with `orderBy=createdTime` returns the oldest first. | `findVault` ("the oldest is the vault") |
| `DELETE /files/{id}` removes the file (and its revisions) for good, and answers 404 when it is already gone. | `replaceKey`, `removePendingDeletes` |

What Drive does **not** give us, so no design can rely on it:

- No "update only if the revision is still X" and no "delete only if the
  revision is still X". This is the root of race 1.
- No atomic "create if absent" for a name. Two devices can create the same
  name. The code already copes with this for the vault by taking the oldest.
- `files.list` with a query (`name contains ...`) may be a little behind a
  write that has just succeeded. `files.get` by id is not affected. The design
  below uses lists for locks, so this is the main assumption to confirm on a
  real account (open question 4).
- Drive's `Date` header is not readable from the browser (not exposed by CORS),
  so a device cannot ask Drive what time it is. Lock age is measured as
  Drive's `createdTime` against the device clock (see "Clocks").

## Proposed design: write, then check (a fence)

The idea: the replacing device marks its intent in Drive **first**, then looks
for writes. Every other writer writes **first**, then looks for the mark. Each
side checks after it acts, so whichever happened first, at least one device
notices the other. This needs no conditional operation.

### The intent file

A small file in `appDataFolder`:

- name `meridian-lock-<random>.msync` (prefix `LOCK_FILE_PREFIX =
  'meridian-lock-'`, a new constant beside `CONFLICT_FILE_PREFIX`);
- empty content;
- `appProperties`: `purpose = replace-key`, `holder = <random id for this
  attempt>`.

It holds no secret and no ledger data. Google can see that a replacement
happened and when, in the same way it can already see conflict copy names; the
accepted-risks list in SYNC_DECISION gets one line for this.

Drive additions (all within `drive.appdata`, no new host, no CSP change):
`createdTime` added to `FILE_FIELDS`/`DriveFile`; `listLocks()` (same query
style as `listConflictCopies`). Creating and deleting reuse `createFile` and
`deleteFile`.

A lock is **live** while its age (device clock minus Drive `createdTime`) is
under `LOCK_TIMEOUT_MS = 10 minutes`; older locks are **abandoned**. A normal
replacement takes seconds: at most eleven small files (the vault and at most
ten copies, `MAX_CONFLICT_COPIES`).

### What the replacing device (R) does

1. Existing checks: vault set up, no open conflict, head equals
   `lastRevisionId`.
2. **Take the lock.** List locks. A live lock from someone else: stop with
   "Another device is replacing the recovery code. Try again in a few
   minutes." Abandoned locks: delete them. Create the lock, list again, and if
   an older live lock exists (oldest `createdTime`, ties by file id), delete
   ours and stop. This is the same "oldest wins" rule `findVault` uses, so two
   replacements cannot both proceed.
3. **Settle.** Wait a few seconds (open question 4) so a slightly stale list
   on another device catches up.
4. **Fence, then read.** Only now re-read the head (stale head: delete the
   lock and stop, as today) and list the conflict copies. Reading after the
   lock is what makes the copy list trustworthy.
5. Write the new vault and the re-encrypted copies, tagging each with
   `appProperties.replaceLock = <lock id>`.
6. **Sweep until stable.** List the copies again. Any copy not yet handled is
   opened with the old key, re-encrypted, and added to the handled set.
   Repeat until a listing adds nothing (cap: three passes, then stop and roll
   back, which is safe because nothing has been deleted).
7. Re-read the head (changed: roll back and stop), then confirm **its own lock
   still exists and is less than half the timeout old**, measured on R's own
   clock from when it created the lock (not from Drive's time). If not, roll
   back and stop. This stops an R that slept for twenty minutes from deleting
   after others were already told the lock had expired.
8. Save, in device-local state, a write-ahead record
   `replaceIntent = { lockId, newKey, createdIds }` **before** the delete, then
   delete the old vault, then do today's state update (`vaultKey`, ids,
   `pendingDeletes`) and clear `replaceIntent`.
9. Delete the lock last. If that fails, it expires on its own.

Rolling back means deleting what R created (as today, line 470-476) and then
the lock.

### What every other device (O) does

There are four places an O device writes under the vault key:

| Write | Today | Change |
|---|---|---|
| Upload | `updateFile` (715) | before: check for a live lock; after: check again |
| Conflict copy | `createFile` in `saveConflictCopy` (789) | before and after, as above |
| Prune of old copies | `deleteFile` (794) | skip while a lock is live |
| Vault re-create when missing | `createFile` (597) | before: check for a live lock |

**Before** the write: list locks. If one is live, make no write. Status shows
"Waiting for another device to finish replacing the recovery code" (see
"Interface" below) and the sync tries again on the next run. Nothing local
changes.

**After** the write: list locks again. If one is live now, the write may have
been caught by R's delete (upload) or missed by R's sweep (copy), so:

- **Upload:** do not call `markSynced`. Leave `pending` true and
  `lastRevisionId` unchanged. This device still holds the data. On the next
  sync it either finds its own revision as the head (hash equal, line 613, so
  it marks itself synced) or finds the vault gone or replaced (see "Device
  that was offline").
- **Conflict copy:** delete the copy just created (its id is known), and stop
  the operation **before** anything local is restored. This is safe because
  `resolveConflict`, `restoreConflictCopy` and `joinVault` all save the copy
  *before* replacing local data (lines 387, 758, 824), so local data is still
  intact. If the delete fails, put its id in `pendingDeletes`, which is
  already retried at the start of every sync (573). It can be retried without
  a key.

If the second list call fails (offline), treat it as "a lock might exist" and
do the same.

The implementation also gets the original vault id directly after the
post-write lock check. A delayed response can arrive after replacement has
finished and the lock is gone; a missing original vault still fences that
write. The check never falls back to discovering a different vault. Loading
an interrupted replacement while offline or signed out defers recovery,
allowing a fresh Google token to be saved before retrying it.

### Why this closes the races (the argument)

Take any write `W` by O and the lock creation `L` by R.

- If O's after-check does not see the lock, then `L` happened after that check,
  so after `W`. R's step 4/6/7 reads happen after `L`, so R sees `W`: a copy
  is swept and re-encrypted (race 2), or the head moved and R rolls back
  (race 1). Nothing is lost.
- If O's after-check sees the lock, O knows its write may be lost or
  orphaned, and acts as above (does not claim "synced"; removes the copy).

The only hole is a list that does not yet show a write or lock that exists.
That is the "settle" wait and open question 4.

### Abandoned locks

R can crash, close the tab, lose power or go offline holding the lock.

- Any device that finds a lock older than the timeout deletes it and carries
  on. No coordination is needed to do this; deleting twice is harmless.
- Until then other devices wait. Worst case: ten minutes of paused sync,
  nothing lost.
- R's own device finishes or undoes the job on the next load using
  `replaceIntent`: if the old vault is gone, it adopts the new key it saved
  (so Settings → Sync can still show the code); if the old vault still exists,
  it deletes `createdIds` and the lock.
- Other devices never delete files tagged `replaceLock`. If R's device is
  lost mid-replace, the tagged files stay under a key nobody holds. An older
  orphan vault can obstruct discovery of a later vault; clearing hidden app
  data and setting sync up again is the manual recovery. Deleting tagged files
  automatically is not worth the risk of removing the only
  live vault in the case where R crashed *after* the old vault was deleted.

### Device that was offline during the replace

Nothing about the lock reaches an offline device; it learns afterwards:

- Back online, its first sync deletes any `pendingDeletes`, then finds the old
  vault missing (404), finds the new one with `findVault`, downloads it and
  gets `wrong-key`. The status becomes "The sync recovery code was changed on
  another device" (`key-changed`, line 671). Its local data is untouched,
  including changes it never uploaded.
- When the person enters the new code, `joinVault` (378) saves that device's
  local data as a conflict copy under the new key if it differs from the
  cloud, then replaces it. Nothing offline-made is lost.
- If it comes back while a lock is live it simply waits (rule above).
- If it had a conflict copy write in flight when it went offline and lands
  after the replace, it writes under the old key. That is the one remaining
  leak, see worst case.

### Clocks

Lock age uses Drive's `createdTime` against each device's clock. A device
whose clock is wrong by more than about five minutes could treat a live lock
as abandoned (clock ahead) or wait too long (clock behind, bounded by the
timeout). R's own "less than half the timeout" check in step 7 uses R's
monotonic clock, so a skewed *other* clock cannot make R unsafe when the skew
is under half the timeout. Larger skew is documented, not handled.

## Worst case that remains

Stated plainly, assuming the lock listing is accurate (open question 4):

1. **Another device's upload is accepted by Drive and then deleted with the
   old vault.** The data is then only on that device. It is not lost: that
   device did not mark itself synced, still holds the data, and saves it as a
   conflict copy when its person enters the new code. It is lost only if that
   device is itself lost or wiped before it joins. (For a lost device the key
   was being replaced to shut it out anyway; its unsynced edits are lost with
   it, as they would be without replacement.)
2. **A conflict copy created under the old key survives.** It requires the
   writing device to create the copy, and then both to fail the after-check
   delete (for instance it goes offline right then) and to be missed by R's
   sweeps. The device keeps the id in `pendingDeletes` and removes the copy the
   next time it is online. Until then the revoked code can open that one copy.
3. **A device running an older build** does not know about the lock and
   behaves as today. The first deployment of the lock protects only upgraded
   devices. The window ends as devices update; nothing worse than today.
4. **A device with a clock off by more than five minutes**, see Clocks.

None of these touches ledger data on a device: this design only changes what
is in Drive.

## Does it also cover normal uploads?

Partly, and on purpose not fully.

- The lock covers uploads **against a key replacement**: that is the race this
  design exists for.
- It does **not** cover two ordinary uploads at the same moment (the
  read-then-write at 590-603 / 715). Locking every upload would add a Drive
  create, list and delete to every sync, and a stuck lock would stop sync for
  ten minutes. Instead the existing `checkForRace` stays the control: it
  detects crossed uploads from the revision list and turns them into a
  `raced` conflict with the other copy available. Its remaining gap is the
  same shape as the one above (a write that lands after the check) and
  its worst case is the same too: the other device still has its data and a
  later sync detects the divergence (`diverged` or `older-cloud`).
- One cheap improvement is already in this design for free: moving
  `markSynced` after the post-write lock check.

Recommendation: leave ordinary uploads as they are.

## Interface

No new screen. `SyncStatus` needs one way to say "waiting for another device
to finish replacing the recovery code". Recommended: a new phase `waiting`
with a plain message and the same retry as `error`. Reusing `error` would show
a failure style for a normal, temporary state. Needs UX_RULES wording review.

## Implementation plan

Implemented with the owner's decisions recorded on issue #29 on 2026-10-25:
the small lock/intent design, ten-minute expiry and five-minute deletion
limit, a `waiting` phase, an injectable three-second settle wait, older builds
accepted, ordinary uploads retaining `checkForRace`, and orphaned tagged files
left alone. No heartbeats or renewal. `replaceIntent` also records the old
copy ids for cleanup after adopting the new key on reload.

Files to change:

- `src/sync/drive.ts`: `LOCK_FILE_PREFIX`, `createdTime` in `DriveFile` and
  `FILE_FIELDS`, `listLocks()` on `DriveApi` and `GoogleDrive`.
- `src/sync/engine.ts`: `liveLock()` helper; lock handling in `replaceKey`
  (steps 2-9); before/after checks in `upload`, `saveConflictCopy`,
  and the missing-vault `createFile` branch of `syncOnce`; `waiting` phase;
  recovery of `replaceIntent` in `load()`.
- `src/sync/state.ts`: optional `replaceIntent` field. Absent means none, so
  `stateVersion` stays 1 and no migration is needed. An older build ignores
  the field. The field holds the new vault key briefly; it lives in the same
  IndexedDB record as `vaultKey` and is cleared when the replace finishes, so
  it adds no new place for a key to reach a backup, a snapshot or a log.
- `src/test/sync/fake-drive.ts`: `createdTime`, `listLocks`, and a generic
  `before(op, hook)` so a test can run another device at an exact point
  (today there is only `beforeNextUpdate`). Optional `listLag` to model a
  stale list.
- Interface text for the `waiting` phase (Settings → Sync).
- Docs: SYNC_DECISION (one construction bullet, one accepted-risk line),
  SYNC_SETUP ("if something goes wrong"), CURRENT_STATE.

No ledger schema change, no backup-format change, no migration of existing
sync state, no new network host, no new dependency.

Tests to add in `src/test/sync/engine-replace-key-race.test.ts` (existing
`engine-replace-key.test.ts` keeps its checks; those that count Drive calls
will need updating because the lock adds calls; that task's summary should say so):

1. **Concurrent upload.** Device B passes its before-check, R takes the lock;
   hook R's delete so B's `updateFile` lands just before it. Assert: B's
   after-check sees the lock; B is not marked synced and `pending` stays true;
   Drive ends with only new-key files; B's next sync reports `key-changed`;
   after `joinVault(newKey)` B's data is a conflict copy readable with the
   new key.
2. **Upload before the lock.** B's upload lands before R's lock: R sees the
   moved head, rolls back, old vault intact, lock removed.
3. **Concurrent conflict copy, after the last sweep.** B creates a copy right
   after R's final sweep. Assert: B's after-check deletes it, B's local data is
   not restored, and no file in Drive opens with the old key.
4. **Same, delete fails.** The copy's id is in B's `pendingDeletes` and is
   removed on B's next sync.
5. **Concurrent conflict copy, before the sweep.** The copy is created
   between R's first listing and the sweep. Assert R re-encrypts it and the
   old one is deleted.
6. **Live lock blocks writers.** With a live lock, `sync`, `resolveConflict`,
   `restoreConflictCopy` and `joinVault` make no `updateFile`/`createFile`
   call, change nothing locally, and report `waiting`; they succeed once the
   lock is gone.
7. **Abandoned lock.** With the injected `now` past the timeout, another
   device deletes the lock and writes normally. A lock just under the timeout
   still blocks.
8. **R too slow.** `now` advances past half the timeout before the delete;
   R rolls back and the old vault is intact.
9. **Two replacers.** Both create locks; the older proceeds, the other stops
   and removes its lock.
10. **R crashes after the write-ahead record.** Simulate abort at each step;
    on reload R either adopts the new key (old vault gone) or cleans up (old
    vault present).
11. **Offline device.** B offline through the replace, then online: pending
    deletes run, `key-changed` shows, local edits survive a join.

The fake Drive is strongly consistent, so these tests prove the protocol,
not Drive's list behaviour; open question 4 covers that.

## Open questions for the owner

1. **Build this at all?** The races need two devices acting within seconds
   during a rare action. Recommended: **yes, but small**: the lock with
   write-then-check and the sweep loop. Skip any timer, heartbeat or
   lock-renewal machinery.
2. **Lock timeout.** Recommended: **10 minutes**, with R refusing to delete
   after 5. Long enough for a slow phone, short enough that a crashed R only
   pauses sync briefly.
3. **While waiting, what does the person see?** Recommended: a new
   `waiting` status ("Another device is replacing the recovery code. Sync
   will continue when it finishes.") instead of reusing `error`.
4. **Is Drive's list accurate enough for locks?** Cannot be shown from the
   fake. Recommended: one manual check on the owner's real account (create a
   lock on one device, list immediately on another, ten times) and a
   **3-second settle wait** in step 3 as insurance. If lists lag by more
   than that, switch to an id-based design (lock id recorded in the vault's
   `appProperties` and read with `files.get`) before building.
5. **Older builds.** Recommended: **accept** that devices on an older build
   ignore the lock; there is no way to force an update on a PWA, and the
   outcome is no worse than today.
6. **Ordinary uploads.** Recommended: **do not lock them**; keep
   `checkForRace` (see above).
7. **Orphaned tagged files after a lost replacing device.** Recommended:
   **leave them** and say so in SYNC_SETUP ("Delete hidden app data" clears
   them), rather than letting other devices delete anything of their own
   accord.
