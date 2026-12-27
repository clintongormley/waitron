# A2479 · List installer drives and return to Waitron on NVMe and eMMC

## Reuse search

- `rg -n 'volatile-root|lsblk|by-id|readInstallerDrive' deploy/box scripts/box` — follow
  `firmware-image.sh:27` and `install-dev.sh:7–9` from the boot partition to its parent.
  Reuse `storage-host.mjs:29–53,129` for bounded commands and the flat parent list.
  Leave USB mounting and the emulator's serial and device restrictions alone.
- `rg -n 'attachment|classifyDisk|attachmentUnclear' scripts/box` — pass all observations to
  `classifyDisk` through `nextInstallerStep` in the policy suite. Keep selection in policy. Preboot also
  checks external copies (`preboot.mjs:72`).
- `rg -n 'installerReturn|installerNameNotice|waitronStart|bootnext' scripts/box deploy/box` —
  `install-dev.sh:20` calls the return command. It reads the notice before waiting and checks
  the boot partition afterwards. Share the path rule in the already packaged notice module
  (`firmware-image.sh:12–16`). Keep the inventory out of that command.

## Handoff to K

Row 13 first reads the list for policy, row 14 rechecks before writing. Neither caller
ships here. K keeps the emulator selector (virtio remains unknown) and the image recipe.
For the installer alone, add installer-inventory, installer-drive and storage-host beside
disk-state in box/ (all .mjs). Keep host-protocol, name-tag, wifi-boot-copy, wifi-record,
disk-key and upgrades/contracts there as in build.sh. Leave installed storage/ alone.
K confirmed packaging and the call on 27 December at 00:58. Pass the resolved boot partition before removal.

## Build and checks

Follow [B3 §§5.1–5.2, 7.6, 16](../specs/2026-10-21-b3-usb-installer-design.md).
For each named test, run `pnpm exec vitest run --maxWorkers=2 scripts/box/installer-<suite>.test.mjs`.
Watch the assertion fail, make the change and rerun to green. Stub Linux and firmware
commands. Use only regular files and links under `mktemp -d`.

- [ ] **name-notice — Tag on the same drive's third partition.** Expect a decoded tag
  on `nvme0n1p3` and `mmcblk0p3`. The current check expects a bare 3.
  Export `partitionPath(target, number)` from `installer-name-notice.mjs`. Insert `p` for
  NVMe and eMMC. Insert p after a final digit. Keep `sda3` and `vdb3`.
  Test occupied on unsupported return targets. Reject wrong nodes before either read-only
  `luksDump`. Retain `findNameTag` → `decodeNameTag`, absent-tag fallback and damaged-header refusal.
- [ ] **inventory — Boot stick among two USB drives.** First fail on the missing reader.
  Add `readInstallerInventory({sourceRoot, byId, sysBlock, run, compare} = {})` in `installer-inventory.mjs` for K, called before stick removal.
  Default to /dev/disk/by-id, /sys/class/block and storageCommand (12 seconds for listing,
  then a fresh budget per drive). The separate compare function defaults to unbounded cmp. Resolve sourceRoot (default `/run/systemd/volatile-root`) to one partition and its unique `lsblk` parent.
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
  Check lsblk RM and HOTPLUG and sysfs ancestry. Test SD as external and hot-plug
  NVMe or external PCI ancestry as never internal. Keep conflicting or unclear evidence
  unknown. Skip devices without a sysfs device link and firmware flash and eMMC auxiliary areas.
  Keep virtual NVMe subsystems unknown when they hide the physical connection.
  Two sticks sharing a single id stop the survey. Only internal drives get the full comparison,
  outside the small probe deadline (installer-drive.test.mjs). Row 13 runs it separately.
  Check all four attachments in installer-policy.test.mjs (watcher 01:02 on 27 December).
- [ ] **return — One boot after 15 seconds.** Extend the existing timing cases with importOriginal for the helper.
  In `installer-return.mjs` use `partitionPath(target, 1)` for both failing `p1` cases.
  Assert silence from firmware through 14,999 ms, then exact EFI partition and loader,
  verified `BootNext`, unchanged `BootOrder` and one reboot. Wrong node means no firmware call.

Run one combined check with `pnpm exec vitest run --maxWorkers=2 scripts/box/{installer-{inventory,name-notice,return,drive,policy},disk-state}.test.mjs`.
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
- scripts/box/installer-drive.mjs
- scripts/box/installer-drive.test.mjs
- scripts/box/installer-policy.test.mjs
- scripts/box/installer-inventory.mjs
- scripts/box/installer-inventory.test.mjs
- scripts/box/installer-name-notice.mjs
- scripts/box/installer-name-notice.test.mjs
- scripts/box/installer-return.mjs
- scripts/box/installer-return.test.mjs
