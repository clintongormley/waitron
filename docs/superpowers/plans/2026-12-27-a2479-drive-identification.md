# A2479 · Identify one installer drive without writing to it

## Reuse search

Searched `scripts/box`, `deploy/box`, `bench/box-installer` and the B3 plans for
`lsblk`, `sfdisk`, `BitLocker`, `luksDump` and `classifyDisk`.

- Reuse `storageCommand` from `storage-host.mjs` without its USB mounting flow. Use the table
  query from `installer-name-notice.mjs:20`. Its tag reader assumes partition 3 and declines damage.
- Extend `disk-state.mjs:139–202` to share its marker and single-disk decisions. Keep
  `classifyDisk`, `preboot.mjs` and `installer-policy.mjs:193–237` decisions unchanged.
- Keep the whole-drive zero check from `deploy/box/install-dev.sh:19` for possible blanks.
  Its virtual-drive selector and writer stay out. `disk-state.test.mjs` supplies example layouts
  but starts with decoded observations. The new tests start with bytes.

## Finish line

For each supplied drive, the installer can read its maker, model, byte size and contents
([B3 §§5.1–5.2, 6](../specs/2026-10-21-b3-usb-installer-design.md), K’s `receipts/b3-real/parallel.md` row 1 and `left.md`).
Report blank, windows, bitlocker, other-system, waitron, damaged-waitron or unknown.
The watcher cleared this scope at 00:21 on 27 December. At 00:35 the watcher clarified §5.2
for row 13. Only blank and Windows (including BitLocker) qualify for unattended erase.
Other-system is a display label. Test that losing the Waitron partition entry still leaves
the installer asking for the erase word. Erase decisions stay unchanged here.

## Build and checks

Watch each case fail before adding its reader in `scripts/box/installer-drive.mjs`.
Stub Linux queries and read regular files under `mktemp -d` only. Run
`pnpm exec vitest run --maxWorkers=2 scripts/box/installer-drive.test.mjs`.

- **Named drive, unchanged bytes.** `readInstallerDrive({path, diskId, attachment}, run)` returns
  maker (trimmed VENDOR or null), model, sizeBytes, contents and the exact DiskObservation
  with nameTag null. Require the resolved by-id link (scratch link in tests), path and one
  lsblk disk row to agree. Reject mismatches. Row 2 handles vanished by-id links. Use lsblk, sfdisk --json, blkid -p and cmp. Check read-only opens,
  bytes and closure even on failure.
- **Zero start, used disk.** For an unrecognised whole disk compare its full positive length
  with /dev/zero using cmp outside the probe timeout. A blank 512 GB disk can take many
  minutes. Row 14 runs this in a separate process beside the download.
  Test both size mismatches, lost tables with late data, short reads, failed queries and invalid
  partition bounds. Invalid bounds invalidate the table. Report unknown.
- **Windows and BitLocker at partition offsets.** Use blkid -p for NTFS, BitLocker, FAT and ext using
  table sector size. Cover GPT with EFI, Microsoft reserved and NTFS or BitLocker, and MBR
  with NTFS. Keep misleading labels, mixed layouts and foreign encryption unknown.
  **Another system** needs a [Linux GPT type](https://github.com/systemd/systemd/blob/main/src/systemd/sd-gpt.h)
  (`SD_GPT_LINUX_GENERIC` or `SD_GPT_ROOT_X86_64`) and an ext filesystem. A failed partition probe stays unreadable.
  A Waitron marker elsewhere then means damaged-waitron. Erase policy sees unknown either way.
- **Either good Waitron header survives.** Follow [cryptsetup’s header](https://github.com/mbroz/cryptsetup/blob/master/lib/luks2/luks2.h)
  (LUKS/SKUL plus BA BE, UUID at 168, subsystem at 208). With a bad first header probe
  LUKS2_HDR2_OFFSETS (powers of two from 16 KiB through 4 MiB) within the partition.
  Check offset, size and SHA-256 over hdr_size bytes [“with zeroed checksum field”](https://github.com/mbroz/cryptsetup/blob/master/lib/luks2/luks2_disk_metadata.c).
  Check a real cryptsetup scratch file in a container,
  corrupting each copy in turn. Keep it outside git.
- **Damaged Waitron.** Conflicting good copies, both damaged with markers
  left, or a Waitron partition name alone on NTFS must yield damaged-waitron.

Rerun the named suite and the sibling `disk-state`, `installer-policy` and `preboot` suites
separately. K keeps the bench and shared recipe. Row 2 owns drive listing, attachment and
NVMe/eMMC tag reading and return. No real disks, mounts, unlock, repair, writes, screens,
new wording, signing or image work. One pull request, at most 480 product and test lines.

Land-check:
product: 160-260
tests: 140-220
files:
- docs/backlog/box.md
- docs/superpowers/plans/2026-12-27-a2479-drive-identification.md
- scripts/box/disk-state.mjs
- scripts/box/installer-drive.mjs
- scripts/box/installer-drive.test.mjs
