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

For each drive K supplies, the installer can read its maker, model, byte size and contents
([B3 §§5.1–5.2, 6](../specs/2026-10-21-b3-usb-installer-design.md), K’s `receipts/b3-real/parallel.md` row 1 and `left.md`).
Report `other-system` and `damaged-waitron` separately. Both remain `unknown` to the erase policy.
Watcher decision requested. Keep §5.2’s unattended erase of another system outside this reader.

## Build and checks

Watch each case fail before adding its reader in `scripts/box/installer-drive.mjs`.
Stub Linux queries and read regular files under `mktemp -d` only. Run
`pnpm exec vitest run --maxWorkers=2 scripts/box/installer-drive.test.mjs`.

- **Named drive, unchanged bytes.** `readInstallerDrive({path, diskId, attachment}, run)` returns
  maker (trimmed VENDOR or null), model, sizeBytes, contents and the exact DiskObservation
  with nameTag null. Require the resolved by-id link (scratch link in tests), path and one
  lsblk disk row to agree. Reject mismatches. Allow only lsblk and sfdisk --json, never
  cryptsetup on the target. Check read-only opens, bytes and closure even on failure.
- **Zero start, used disk.** For a zero first sector (lsblk LOG-SEC), read directly in 1 MiB
  chunks outside the command timeout until nonzero or EOF. Only positive all-zero length
  exactly matching reported size earns blank (512 GB at assumed 500 MB/s takes 17 minutes).
  Test both size mismatches, lost tables with late data, short reads, failed queries and invalid
  partition bounds. Keep uncertain drives in the survey as unknown.
- **Windows and BitLocker at partition offsets.** Read whole and partition signatures using
  table sector size. Cover GPT with EFI, Microsoft reserved and NTFS or BitLocker, and MBR
  with NTFS. Keep misleading labels, mixed layouts and foreign encryption unknown.
  **Another system** needs a [Linux GPT type](https://github.com/systemd/systemd/blob/main/src/systemd/sd-gpt.h)
  (`SD_GPT_LINUX_GENERIC` or `SD_GPT_ROOT_X86_64`) and [ext magic](https://www.kernel.org/doc/html/latest/filesystems/ext4/super.html)
  (“0xEF53” at partition byte 1080) in the reader before mapping to other.
- **Either good Waitron header survives.** Follow [cryptsetup’s header](https://github.com/mbroz/cryptsetup/blob/master/lib/luks2/luks2.h)
  (LUKS/SKUL plus BA BE, UUID at 168, subsystem at 208). With a bad first header probe
  LUKS2_HDR2_OFFSETS (powers of two from 16 KiB through 4 MiB) within the partition.
  Check offset, size and SHA-256 over hdr_size bytes [“with zeroed checksum field”](https://github.com/mbroz/cryptsetup/blob/master/lib/luks2/luks2_disk_metadata.c).
  Independently check a scratch regular file formatted by real cryptsetup on Linux, corrupting
  each copy in turn. Keep it outside git. Record a gap if unavailable. Expect waitron-found
  from nextInstallerStep with passing hardware and matching WAITRON_LAYOUTS markers.
  **Damaged Waitron needs a keyboard.** Conflicting good copies, both damaged with markers
  left, or a Waitron partition name alone on NTFS among Windows partitions must yield
  damaged-waitron and confirm-erase.

Rerun the named suite and the sibling `disk-state`, `installer-policy` and `preboot` suites
separately. K keeps drive selection, hardware checks, bench and shared recipe. Row 2 owns
NVMe/eMMC tag reading and return. No real disks, mounts, unlock, repair, writes, screens,
new wording, signing or image work. One pull request, at most 750 product and test lines.

Land-check:
product: 240-400
tests: 200-350
files:
- docs/superpowers/plans/2026-12-27-a2479-drive-identification.md
- scripts/box/disk-state.mjs
- scripts/box/installer-drive.mjs
- scripts/box/installer-drive.test.mjs
