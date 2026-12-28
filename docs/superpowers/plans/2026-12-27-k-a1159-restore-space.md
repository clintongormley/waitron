# A1159 · Free space at startup and refuse a restore that won’t fit

## Reuse search

Ran `rg` across server and setup sources.

- `clearReplacedDatabases|freeSpaceAtStart` and `readRestoreFlowPhase|changeUnfinished` found
  #7581’s integrity check and the markers in `other-box-check.ts`. Share just the marker
  checks so Go live and reset still block every restore phase.
- `validateArchiveForStaging|stageStreamRestore|writeValidated` traced `setup-operation-routes.ts`
  through `boot-setup.ts`. Under `/setup-api/`, `restore` (file, USB, scheduled) and
  `cloud-recovery/restore` validate archives. `restore-bucket` stages a live database.
- `requireBackupReadSpace|restore.archive_resource_limit` found the space check and refusal.
  Keep `decodeArchiveFile`’s compressed archive limit. It misses raw files and separate disks.
- **Current design** follows DESIGN.md:5457–5474, A1612 restore check (13 December),
  A2309 date lines (23 December) and A1612 location frames 1–6 (26 December).
- **Pieces used** are the existing `wt-form-actions` error line in setup’s
  `screens/restore-check.ts` and `screens/restore-bucket-screen.ts`, with the existing translation.

## Failing tests first

See each failure, then rerun its file with `pnpm --filter @waitron/server exec vitest run src/<file> --maxWorkers=2`
(`@waitron/setup` for the last case).

- [ ] `node-entry.test.ts` — “first count sees the folder gone” on ordinary and recovery
  starts, with no restore or `first-start`. Require one scan even on timeout, unchanged
  saved bytes in each blocked state below and all #7581 protections.
- [ ] `restore-artifact-file.test.ts` and `restore-stream.test.ts` — “refuses before staging”
  and “refuses before placement”. Try a raw archive, separate full destination and live
  backup with room for one of two copies. One byte short or unknown must prevent restart
  or replacement. Exact fit and retry succeed. In `restore-full-disk.e2e.test.ts` fake ample
  space via an optional `statfs` on `PlacementDeps` for the two real write failures.
  Keep both rollback checks.
- [ ] `setup-app.test.ts` — live backup shows the translated sentence instead of the raw code.

## Changes and limits

- [ ] In `node-entry.ts` schedule cleanup only on the first `freeSpaceAtStart`, after path
  checks and before `lowestFreeBytes`. For matching folders take the venue lock. Require
  `assertNoStartAgainDeletion`, no Move, swap, adoption or reset marker, and restore absent
  or placed (`first-start`). Skip failed Moves, `staged`, `placing`, uncertainty or lock failure.
  Call `clearReplacedDatabases` directly. On error keep the folders and continue. Always
  release the lock. The scan can delay recovery by two minutes before failure counting.
  Update startup rules 1, 2 and 5. Leave folders created during this start for the next one.
  Keep the final locked `restore.database_set_aside` refusal for a missing, empty or tableless
  database before `assertNotAhead`. No second integrity scan or deletion.
- [ ] Move `requireBackupReadSpace` into `restore-space.ts`. In both staging callbacks in
  `restore-request.ts` check before key enrolment and publication. Even a compressed archive
  can pass the unpacking check on one disk while the venue disk lacks room. Use `stat(databasePath).size`
  and `nodeDump.byteLength`. Group extra writes by disk (`realOrNearest`, `stat.dev`), adding
  `START_FREE_SPACE_FLOOR` (256 MiB) once per disk. Count live `placement.db` in state,
  both working files for `checkBeforePlacement`, and the final `node.db` when written.
  Count the final `venue.db` only for a cross-disk copy.
- [ ] On restart check live copy space before `runHeld` copies the saved database. In
  `restore.ts`’s locked `writeValidated`, check only remaining writes before copying or changing
  identity. This also covers both command routes via `restoreFromArtifactFile` and
  `restoreFromStream` → `writeStreamRestore`. Map only `backup.staging_space_low` to
  `capacity()` (507, `restore.archive_resource_limit`). In `bucket-errors.ts` reuse
  `shell.restore.archive_resource_limit` above the buttons per `DESIGN.md`’s restore check
  and shared `wt-form-actions`.

K’s `questions.md`, watcher 27 December 21:42, point 3, “clear replaced databases before
the space count” and “before a restore begins, ask for room for the unpacked restaurant
and refuse when it does not fit”. Update lock and restore notes.
Never delete saved history or backups to make room. No copy limit or changes to manual
discard, fiscal rules or wording. Estimated additions beyond #7581 follow.

```text
Land-check:
product: 75-135
tests: 105-185
files:
- apps/server/src/node-entry.ts
- apps/server/src/node-entry-deps.ts
- apps/server/src/node-entry.test.ts
- apps/server/src/start-space.ts
- apps/server/src/other-box-check.ts
- apps/server/src/restore-file-placement.ts
- apps/server/src/admin-shutdown-backup.ts
- apps/server/src/backup-master-key-check.ts
- apps/server/src/restore-space.ts
- apps/server/src/restore-request.ts
- apps/server/src/restore.ts
- apps/server/src/restore-artifact-file.test.ts
- apps/server/src/restore-stream.test.ts
- apps/server/src/restore-full-disk.e2e.test.ts
- apps/setup/src/bucket-errors.ts
- apps/setup/src/setup-app.test.ts
- deploy/README.md
- docs/developers/conventions-data.md
- docs/superpowers/plans/2026-12-27-k-a1159-restore-space.md
```
