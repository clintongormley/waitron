# A2479 · List installer drives and return to Waitron on NVMe and eMMC

## Reuse search

- `rg -n 'volatile-root|lsblk|by-id|readInstallerDrive' deploy/box scripts/box` — follow
  `firmware-image.sh:27` and `install-dev.sh:7–9` from the boot partition to its parent.
  Reuse `storage-host.mjs:29–53,129` for bounded commands and the flat parent list.
  Leave USB mounting and the emulator's serial and device restrictions alone.
- `rg -n 'attachment|classifyDisk|attachmentUnclear' scripts/box` — pass all observations to
  `classifyDisk` through `nextInstallerStep` in tests. Keep selection in policy. Preboot also
  checks external copies (`preboot.mjs:72`).
- `rg -n 'installerReturn|installerNameNotice|waitronStart|bootnext' scripts/box deploy/box` —
  `install-dev.sh:20` calls the return command. It reads the notice before waiting and checks
  the boot partition afterwards. Share the path rule in the already packaged notice module
  (`firmware-image.sh:12–16`). Keep the inventory out of that command.

## Build and checks

Follow [B3 §§5.1–5.2, 7.6, 16](../specs/2026-10-21-b3-usb-installer-design.md).
For each named test, run `pnpm exec vitest run --maxWorkers=2 scripts/box/installer-<suite>.test.mjs`.
Watch the assertion fail, make the change and rerun to green. Stub Linux and firmware
commands. Use only regular files and links under `mktemp -d`.

- [ ] **name-notice — Tag on the same drive's third partition.** Expect a decoded tag
  on `nvme0n1p3` and `mmcblk0p3`. The current check expects a bare 3.
  Export `partitionPath(target, number)` from `installer-name-notice.mjs`. Insert `p` for
  NVMe and eMMC. Keep `sda3` and `vdb3`. Reject wrong nodes before either read-only
  `luksDump`. Retain `findNameTag` → `decodeNameTag`, absent-tag fallback and damaged-header refusal.
- [ ] **inventory — Boot stick among two USB drives.** First fail on the missing reader.
  Add `readInstallerInventory()` in `installer-inventory.mjs` for K, called before stick removal.
  Resolve `/run/systemd/volatile-root` to one partition and its unique `lsblk` parent.
  Only that disk is `installer`. Reject missing or ambiguous ancestry. Return one
  `{path, partitionPaths, maker, model, sizeBytes, contents, observation}` per whole drive.
  Key actual children by partition number, checking `partitionPath` and preserving gaps.
  Exclude eMMC boot areas. Pass the first sorted `/dev/disk/by-id` basename resolving to
  each disk as `diskId` to row 1's `readInstallerDrive`. **Missing or retargeted link**
  must reject the survey. Recheck chosen links after probing. Never omit an unidentified disk.
- [ ] **inventory — Fixed USB and unclear second drive.** Prove a USB bridge stays external
  even with the removable flag off. Test all three `internal` cases. Require fixed media,
  no hot-plug or external evidence and matching SATA or NVMe transport or MMC type in sysfs
  for eMMC. Use `lsblk` transport and USB ancestry to detect external drives.
  Keep missing or conflicting evidence `unknown`. Check `disk-none` for stick and external
  only, `disk-multiple` for two internal or internal plus unknown, and `confirm-erase` for
  a lone unclear blank or Windows drive (`installer-policy.mjs:193–237`).
- [ ] **return — One boot after 15 seconds.** Keep the real helper in the notice mock.
  In `installer-return.mjs` use `partitionPath(target, 1)` for both failing `p1` cases.
  Assert silence from firmware through 14,999 ms, then exact EFI partition and loader,
  verified `BootNext`, unchanged `BootOrder` and one reboot. Wrong node means no firmware call.

Rerun the three suites plus `installer-drive`, `disk-state` and `installer-policy`.
Update `docs/backlog/box.md:444–449` to leave integration open. Preserve the lost-entry test
and row 13 rule (watcher, 27 December 00:35). Only blank and Windows including BitLocker
qualify for unattended erase. Other systems need the word. No screen, wording, disk writes,
unlock, signing, image, K bench, recipe or emulator changes.

Land-check:
product: 120-190
tests: 170-260
files:
- docs/backlog/box.md
- docs/superpowers/plans/2026-12-27-a2479-drive-inventory.md
- scripts/box/installer-inventory.mjs
- scripts/box/installer-inventory.test.mjs
- scripts/box/installer-name-notice.mjs
- scripts/box/installer-name-notice.test.mjs
- scripts/box/installer-return.mjs
- scripts/box/installer-return.test.mjs
