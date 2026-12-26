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

## Build and checks

Watch each case fail, add its reader, then rerun. Stub Linux queries and read real bytes from
regular files under `mktemp -d` only. Run one suite at a time with
`pnpm exec vitest run --maxWorkers=2 scripts/box/installer-drive.test.mjs`.

- [ ] **“Reads the named drive without changing a byte.”** Add `readInstallerDrive({path, diskId, attachment}, run)`
  in `scripts/box/installer-drive.mjs`. Return `{maker, model, sizeBytes, contents, observation}`.
  Read the matching `lsblk` row. Preserve identity and attachment in
  the exact `DiskObservation` with `nameTag: null`. Check read-only opens, allowed commands,
  unchanged bytes and closure on success and failure.
- [ ] **“A zero start can hide a used disk.”** For a zero first block, read in chunks until a
  nonzero byte or the reported end. Only a complete, positive-length all-zero drive is `blank`.
  Otherwise inspect `sfdisk --json`. A late nonzero byte with lost tables
  (`docs/backlog/box.md:927–929`), short read, failed query or invalid partition bounds
  keeps the drive in the survey as `unknown`.
- [ ] **“Reads Windows and BitLocker at partition offsets.”** Read whole-drive and partition
  signatures using the table’s sector size. Cover GPT with EFI, Microsoft reserved and NTFS
  or BitLocker, and MBR with NTFS. Assert `windows` or `bitlocker`. Keep misleading labels, mixed layouts
  and foreign encryption unknown. **“Identifies another system”** uses a Linux root partition with
  an ext4 signature. An unfamiliar signature alone stays unknown.
- [ ] **“One good Waitron header survives an interrupted write.”** Check both LUKS2 encryption
  headers independently, including checksums, subsystem and UUID. Use `WAITRON_LAYOUTS`
  and the shared decision in `disk-state.mjs`. Feed the result to `nextInstallerStep` with
  passing hardware. Either good copy with matching partition markers gives `waitron-found`.
  **“Damaged Waitron needs a keyboard”** covers conflicting valid copies, both damaged with
  markers left, and a Waitron marker among Windows partitions. Expect `damaged-waitron`
  in the description and `confirm-erase` from policy.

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
