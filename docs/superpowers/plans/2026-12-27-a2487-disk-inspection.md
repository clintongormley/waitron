# A2487 · Read an old Waitron disk before reinstalling

## Reuse search

- `rg 'last sale|disk key is folded'` found [B3 §5.1](../specs/2026-10-21-b3-usb-installer-design.md) and its key change (`docs/backlog/box.md:1963`). `rg 'masterSlotTokens|diskKey\('` found the per-box key and slot reader. Export the reader from `disk-start.mjs`. Skip startup.
- `rg 'openWalInPlace|copyVenueFiles|desc\(sales.issuedAt' apps/server/src` found `readRecoveryDatabase`, Start again’s private copy and Box status’s sale query. Reuse both readers and extract the query from `box-health.ts:110`.
- `rg 'unsentNotices|pendingCount|readOutbox' packages/fiscal-verifactu/src` — share the notice count before its fault check. Retry skips blocked records. `pendingCount` covers one box’s pending records.

## Lane L’s fiscal review before building

Confirm B3’s unit. One invoice can have several **records**. Count waiting, sending, stopped and held records across all Live chains, including corrections and cancellations. Exclude both acceptance states and rejections. “Never sent” overstates the evidence. Attempts are stamped before sending (`drain.ts:613–615`).

## Tests first · one pull request

After Claude review, lane L’s read and watcher clearance, run each file alone with `pnpm --filter @waitron/<package> exec vitest run --maxWorkers=2 src/<file>`. See each case fail, implement and rerun.

- [ ] **fiscal-verifactu · staff-notices.test.ts** — “counts four of seven states without an incident”. Span two chains and include two records for one invoice. Expose the count through `FiscalOutboxSeat.countUnsent` in `contribution.ts` and `slot.ts`.
- [ ] **server · installer-disk-inspection.test.ts** — “reads the newest correction and filing from the write-ahead log (WAL)”. Use `useVenueDb`. Show both answers change without the WAL. Test with and without `-shm` (shared memory). If absent beside a nonempty WAL, use `copyVenueFiles` and create `-shm` only on the private copy in memory.
- [ ] **Same suite** — “distinguishes empty Live, practice, fiscal-none and unreadable data” and “leaves no trace”. Check success, wrong keys and read failures. Require read-only flags, no secrets in arguments or logs, complete cleanup, unchanged names and bytes, and zero sectors written on a disposable encrypted Linux guest disk.

## Row 12 · local inspection only

Add `inspectInstallerDisk(target, masterKey)` in `installer-disk-inspection.ts`. Recheck the selected Waitron partition’s UUID through a read-only loop device. Use `decodeMasterKeyCode`, `diskKey`, `diskRecoveryKeyPassphrase` and `runDiskCommand`’s private key input. Open the matching slot with `cryptsetup open --readonly`. Mount only `@volumes` with `ro,nologreplay` ([Btrfs](https://btrfs.readthedocs.io/en/latest/ch-mount-options.html) warns “the tree log is replayed even with a read-only mount”). Refuse pending recovery, links and rollback journals.

Verify the current key inside `readRecoveryDatabase` on `waitron_state/_data/venue/venue.db`. Give lane E’s row 11 only `lastSaleAt` (latest `sales.issued_at` including corrections, null if empty) and `unsentRecords` (use the saved environment and `fiscalSlot`, null for practice or no filing). Return `unavailable` on failure. Always close, unmount, detach and clear secrets and copies. No screen, public status, erase, migration, filing or image changes.

```
Land-check:
product: 210-270
tests: 350-410
files:
- docs/superpowers/plans/2026-12-27-a2487-disk-inspection.md
- scripts/box/disk-start.mjs
- apps/server/src/box-scripts.d.ts
- apps/server/src/box-health.ts
- apps/server/src/installer-disk-inspection.ts
- apps/server/src/installer-disk-inspection.test.ts
- packages/fiscal/src/contribution.ts
- packages/fiscal-verifactu/src/slot.ts
- packages/fiscal-verifactu/src/staff-notices.ts
- packages/fiscal-verifactu/src/staff-notices.test.ts
```
