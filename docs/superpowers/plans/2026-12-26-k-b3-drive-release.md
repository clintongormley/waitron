# Reuse search

- `git grep -nE 'classifyDisk|volatile-root|cmp -n' feat/k-b3-real -- deploy/box scripts/box` — extend `deploy/box/install-dev.sh:5–31`. Count all drives first. `scripts/box/disk-state.mjs:205–223` skips external ones.
- `rg -n 'signReleaseList|verifyReleaseList' scripts/release scripts/box` — reuse verification. Leave signing and upgrade offers alone. `scripts/box/release-list.mjs:49–89` lacks disk and installer fields.

## B3-REAL · Current design

Lane K `questions.md`, 26 December 19:57, [B3 §§5.2–5.4](../specs/2026-10-21-b3-usb-installer-design.md). Common first case for both routes, one tested model and one factory-blank internal drive. No erase override. Preserve the old disk and unsent records. A replacement grants no permission to file.

**Pieces used** — No UI. Keep serial refusals and the 15-second installed return. Keep observable NVMe, SATA and eMMC identities separate from permission to write, which stays virtio-only. Stack 2 then 3 on K1 (`feat/k-b3-real`, `e68adf6476` over A2412 A at `5156176e84`). Rebase as each lands. Preserve A’s layout and signed startup. Start 7 independently on main.

### PR 2 · Identify both drives · about 400 lines

- [ ] **Only the boot stick and its sole internal target qualify.** Trace the volatile root to one USB parent (`waitron-dev-stick`) and its unique payload partition. Use that partition for the copy. Require `Waitron-B3-dev` and one internal virtio `waitron-dev-target`. Keep every emulator check. Recheck both identities, size, mounts and holders immediately before `sfdisk`.
- [ ] **A changed drive stops the installer.** Refuse wrong model, missing or ambiguous parent, duplicate label, extra drive of any kind, failed survey or swap. Reorder devices and require the same target.

```
Land-check:
product: 120-200
tests: 170-260
files:
- docs/backlog.md
- deploy/box/install-dev.sh
- scripts/box/installed-start.test.mjs
- docs/superpowers/plans/2026-12-26-k-b3-drive-release.md
```

### PR 3 · Prove the whole target blank · about 450 lines

- [ ] **One nonzero byte prevents partitioning.** In `installer-blank.mjs` run `cmp -n` against zeroes for the measured size. Route differences to `scripts/box/installer-return.mjs` and stop on errors. Only a full match supplies blank evidence. Pass it and `readInstallerHardware()` from `scripts/box/installer-hardware.mjs` to `classifyDisk`. Require the selected ID, `recognised-other`, `blank` and no hardware refusal.
- [ ] **Only a complete zero read passes.** Use temporary files for first, middle and last byte changes and short reads. Cover read errors, Windows, BitLocker, damaged, unknown and partial installs. Keep K1’s refusals and installed return with protection off.

```
Land-check:
product: 115-200
tests: 215-310
files:
- docs/backlog.md
- deploy/box/install-dev.sh
- deploy/box/firmware-image.sh
- scripts/box/installer-blank.mjs
- scripts/box/installer-blank.test.mjs
- scripts/box/installed-start.test.mjs
```

### PR 7 · Check a local release before writing · about 500 lines

- [ ] **Only the signed disk passes.** Add read-only `verify-release.mjs --installer` to the command packaged by `deploy/box/build.sh:87–95`. Reuse bounded input, both retained public keys and `verifyReleaseList` with a strict installer variant. Preserve ordinary lists but refuse them here. Match the expected release, check the built-in version against the signed minimum with `compareReleaseVersions`, then stream the final labelled payload and match its length and SHA-256 to the signed values.
- [ ] **The minimum passes and older sticks stop.** Use existing signature checks unchanged. Test installer fields and bytes with the verified payload as input. On the command path reject missing keys, bad signature, wrong release, malformed fields, truncation, extra or altered bytes. The command is usable alone. Piece 6 supplies the signed bundle and wires this check to that same read-only source before any target write. Keep the unsigned emulator rehearsal separate.

```
Land-check:
product: 155-245
tests: 240-350
files:
- docs/backlog.md
- scripts/box/release-list.mjs
- scripts/box/verify-release.mjs
- scripts/box/installer-release.test.mjs
```

## Finish and limits

**TDD** — Run `pnpm exec vitest run --maxWorkers=2` with each PR’s test paths. See each named case fail as expected, implement minimally, rerun and check counts. Assert exact refusals and no writes. For 2 and 3 keep the successful stub write and headless `installed-refusals`, `installed-setup` and `existing-stick` checks, including unchanged hashes on refusal.

Emulator only. No tests of test tooling, real devices, hardware writes, key creation or publishing. Plan review and watcher clearance precede implementation. Use signed-off commits, `finish-branch` and a lane K landing request per PR.
