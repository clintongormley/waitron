# Reuse search

- `git grep -nE 'classifyDisk|volatile-root|cmp -n|WAITRON_PAYLOAD' feat/k-b3-real -- deploy/box scripts/box` found the existing disk count, size and serial recheck, whole-disk comparison and return. Extend the shell checks. Feeding only a confirmed blank disk to the classifier again adds no decision.
- `rg -n 'signReleaseList|verifyReleaseList' scripts/release scripts/box` found the exact container list format. Preserve the three upgrade files at `deploy/waitron.sh:1130–1139`. The current list has no disk digest or minimum installer version.

## B3-REAL · Current design and pieces used

[B3 §§5.2–5.4 and §18 Q1](../specs/2026-10-21-b3-usb-installer-design.md) keep the unattended download. The desk alternative awaits the owner. This step covers only the blank case common to both. Leave the other erase decisions open. No UI. Keep serial refusals, installed return and every emulator restriction. No physical drives, signing keys or publication.

## Pieces 2 and 3 · One drive check on K1

Stack on `feat/k-b3-real`. A2412 A (`5156176e84`) uses signed startup, enrolled firmware and an emulated chip. K1 checks the chip and Secure Boot before writing. Rebase as each lands. No changes to the layout or real-device support.

- [ ] **The payload belongs to the boot stick.** Trace the volatile root to one USB disk with the expected serial and its own unique payload partition. Use that partition for the copy. Refuse missing or ambiguous identity, duplicate labels, foreign payloads and extra disks. Count disk devices as today, including zram if reported as disk. Loop and optical devices cannot qualify.
- [ ] **A read error never authorises a write.** Keep `cmp -n` over the measured size. Only success proceeds. Exit 1, including early EOF, takes the non-writing occupied path. Other errors stop immediately. Repeat identity, size, mounts and holders checks just before partitioning. Fail closed on failed queries.
- [ ] In `scripts/box/installed-start.test.mjs` run the named cases with `pnpm exec vitest run --maxWorkers=2`. Watch wrong payload, changed mount or holder, and failed comparison fail first. Require the reason and zero writes. Keep the healthy first partition call even with reordered drives, and existing return. Implement in `deploy/box/install-dev.sh`, rerun, then run headless `installed-refusals`, `installed-setup` and `existing-stick`. No tests of the rig.

About 90 product and 160 test lines. Use signed-off commits, finish-branch and the watcher gate after clearance.

```
Land-check:
product: 45-135
tests: 95-210
files:
- deploy/box/install-dev.sh
- scripts/box/installed-start.test.mjs
- docs/backlog.md
- docs/backlog/box.md
- docs/superpowers/plans/2026-12-26-k-b3-drive-release.md
```

## Piece 7 · Release check awaiting direction

Before a separate PR, settle the installer version scheme and source with the watcher. Keep the signer and verifier together for a separate installer document, outside the upgrade trust files. Check the signature, release, minimum installer version, exact length and digest of the bytes retained for copying before any target write. Exclude partition padding. Test a valid minimum, an older stick, untrusted or altered input, wrong release, truncation and extra bytes. No implementation or signing authorised by this page. Add exact paths, size and a Land-check block when the input is settled.

**26 December 2026, 22:40.** The owner chose the whole list before opening. Restaurants install
their own boxes from day one. The watcher released piece 7 for planning with a download.
The installer version scheme remains open.
