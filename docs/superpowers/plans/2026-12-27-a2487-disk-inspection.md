# A2487 · Read an old Waitron disk before reinstalling

## Reuse search

- `rg 'last sale|disk key is folded'` found [B3 §5.1](../specs/2026-10-21-b3-usb-installer-design.md) and its key change (`docs/backlog/box.md:1963`). `rg 'masterSlotTokens|diskKey\('` found the per-box key and slot reader. Export the reader from `disk-start.mjs`. Skip startup.
- `rg 'openWalInPlace|copyVenueFiles|desc\(sales.issuedAt' apps/server/src` found `readRecoveryDatabase`, Start again’s private copy and Box status’s sale query. Reuse the recovery reader, skip the private copy on the writable snapshot and extract the query from `box-health.ts:110`.
- `rg 'unsentNotices|pendingCount|readOutbox' packages/fiscal-verifactu/src` — share the notice count before its fault check. Retry skips blocked records. `pendingCount` covers one box’s pending records.

## Fiscal count

The watcher settled the count on 27 December at 01:59 (lane G questions) and waived the lane L read. Count records, including two for one invoice. Count waiting, sending, stopped and held across chains on a production disk even when filing is paused. Exclude both acceptance states and rejections. An attempt can precede delivery (drain.ts:613–615), so avoid “never sent”.

## Tests first · one pull request

The watcher cleared the startup guard, snapshot proof and Node handoff on 27 December at 01:21. Run each file alone with `pnpm --filter @waitron/<package> exec vitest run --maxWorkers=2 src/<file>`. See each case fail, implement and rerun.

- [ ] **fiscal-verifactu · staff-notices.test.ts** — “counts four of seven states without an incident”. Span two chains and include two records for one invoice. Expose the count through `FiscalOutboxSeat.countUnsent` in `contribution.ts` and `slot.ts`.
- [ ] **server · installer-disk-inspection.test.ts** — “reads the newest correction and filing from the write-ahead log (WAL)”. Use `useVenueDb`. Show both answers change without the WAL. Test with and without `-shm` (shared memory). If absent beside a nonempty WAL, create `-shm` only on the snapshot before calling `openWalInPlace` (which refuses a missing file).
- [ ] **Same suite** — “distinguishes empty Live, practice, fiscal-none and unreadable data” and “leaves no trace”. Check success, wrong keys and read failures. Require read-only flags, no secrets in arguments or logs, complete cleanup and unchanged original names and bytes.
- [ ] **Root · scripts/box/host-entry.test.mjs** — bundle the disk reader as the inspection command. Require exit 0 with one JSON answer and empty stderr and keep the direct startup refusal through a linked folder. Require both the resolved entry path and the name disk-start.mjs for startup.
- [ ] **Disposable encrypted guest disk** — reset after a committed sale with SQLite open. Compare a no-replay control with the command. Require the latest sale, an unchanged whole-disk hash and no increase in sectors written (/sys/block/<dev>/stat). Record this run in the PR.

## Row 12 · local inspection only

Run `pnpm --filter @waitron/server build:disk-inspection` for `dist/installer-disk-inspection.mjs` and its notices. Run the built command outside the checkout in a private guest. Lane K packs the bundle and the snapshot module with dmsetup. The reinstall step in row 13 runs `/opt/waitron-host/node/bin/node installer-disk-inspection.mjs <partition> <UUID>` with Node 26. It passes the selected partition and UUID, master key on stdin, and closes stdin. On cancellation wait for the command to finish. Do not kill it. A forced stop can leave the disk open and temporary keys in memory. Restart the installer before erasing if cleanup cannot finish. Return one JSON result. Keep the shared recipe and rig untouched.

Recheck UUID, read slots and run cryptsetup open --readonly exclusively through a read-only loop device to prevent even header repair. Use decodeMasterKeyCode, diskKey, diskRecoveryKeyPassphrase and runDiskCommand’s private input. Distinguish no master slot from a failed unlock. Mount @volumes through a temporary dm-snapshot over the read-only mapping. Keep its writes in a private tmpfs file so Btrfs can replay its log. Refuse links and rollback journals. Unmount and release mappings before removing scratch files.

Report what this disk holds, even on a spare. Its copy may lag behind the main box. Read both values together with `readRecoveryDatabase` on `waitron_state/_data/venue/venue.db`. Give row 13 only `lastSaleAt` (latest `sales.issued_at` including corrections, null if empty) and `unsentRecords` (use the saved environment and `fiscalSlot`, null for practice or no filing). JSON for the caller: `{"status":"ok","lastSaleAt":null,"unsentRecords":0}`, `{"status":"no-master-slot"}`, `{"status":"wrong-key"}` or `{"status":"unavailable"}` for other failures. Always close, unmount, detach and clear secrets and copies. No screen, public status, erase, migration, filing or image changes.

```
Land-check:
product: 230-300
tests: 350-430
files:
- docs/superpowers/plans/2026-12-27-a2487-disk-inspection.md
- docs/backlog.md
- docs/backlog/box.md
- scripts/box/host-entry.test.mjs
- apps/server/package.json
- scripts/box/disk-start.mjs
- apps/server/src/box-scripts.d.ts
- apps/server/src/box-health.ts
- apps/server/src/installer-disk-inspection.ts
- apps/server/src/installer-disk-inspection.test.ts
- packages/fiscal/src/contribution.ts
- packages/fiscal-verifactu/test/drain-fixtures.ts
- packages/fiscal-verifactu/src/slot.ts
- packages/fiscal-verifactu/src/staff-notices.ts
- packages/fiscal-verifactu/src/staff-notices.test.ts
```
