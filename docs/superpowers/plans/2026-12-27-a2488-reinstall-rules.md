# A2488 · USB reinstall rules · Row 13 · feat/e-a2488-reinstall-rules

## Reuse search

- `rg -l 'readInstallerInventory|installerNameNotice|classifyDisk\(|createInstallerState|nextInstallerStep|installerStatus\(' --glob '!*.md'` traced the callers. In `scripts/box/`, `installer-inventory.test.mjs`, `installer-drive.test.mjs` and `installer-name-notice.test.mjs` cover drive identity, signatures and tags. Keep `disk-state.mjs` shared with `preboot.mjs`. Leave `installer-return.mjs` with the development image. Its keyboard only pauses startup.
- Searched [B3 §§5.1–5.2](../specs/2026-10-21-b3-usb-installer-design.md) and the [policy plan](2026-11-03-b3-3-installer-policy.md) for `BORRAR` and `128 GB`. Keep one policy in `installer-policy.mjs`. Its `installer-policy.test.mjs` covers exact typing, deadlines, hardware refusals, stopped choices and verification before writing. Connect the survey and optional inspection to those decisions.

## Rules only · One pull request

For each new behaviour, add a case to `scripts/box/installer-reinstall.test.mjs`. Run `pnpm exec vitest run --maxWorkers=2 scripts/box/installer-reinstall.test.mjs`. Watch it fail for the expected reason, change only `scripts/box/installer-reinstall.mjs` and rerun to green. Keep existing policy cases as regression checks.

- [ ] **Survey before USB removal.** Run `readInstallerInventory({sourceRoot})` in a child process so checking for an empty disk leaves controls responsive. Combine all observations with K’s hardware readings. Match `classifyDisk`’s ID back to one drive. Test no target, two targets and a decoy USB. Refuse installation below 128,000,000,000 bytes before download and accept that boundary (watcher 02:18). Call `installerNameNotice` only for the selected Waitron drive. Give K’s loop one `observed` event with the observations and tag or null.
- [ ] **Return or reinstall.** Drive `nextInstallerStep` with that event. Expect installed startup at 15 seconds. A key opens reinstall. Each keystroke renews the 120-second idle wait, then startup is immediate. Check a wrong name and the erase word fail with a readable tag, the exact accented name works, and an unreadable tag requires the configured word (`BORRAR`). Preserve A2486’s immediate startup on USB removal during those first 15 seconds (97587449f2) and its test when the branches meet.
- [ ] **Erase permission.** Linux, unknown or damaged contents and Windows on an unclear connection require the word. Omit K’s final marker to model an interrupted install (watcher 02:18, row 14b). Expect damaged, with no automatic startup. After release verification, typed paths may write immediately. Only internal blank and Windows disks, including BitLocker, qualify unattended. Expect wait at 59,999 ms and write at 60,000 ms. A key stops the countdown indefinitely until Install now or Power off.
- [ ] **Optional inspection.** Only on request during keyboard reinstall, call G’s `installer-disk-inspection.mjs` with the selected partition and encryption identifier (UUID), master key on standard input only (watcher 01:31). Test skip, wrong key, missing slot, failure and success. Keep last sale and unsent record count local. Every outcome still allows and requires typed confirmation. Discard late replies and await cleanup before restart.

Rerun the named suites together. Use scratch files, simulated commands and headless emulation only. No physical devices. K owns packaging, writing and restart. Lane P’s DESIGN-A2486-ROW13 screens and words follow separately. Update the survey gap in `docs/backlog/box.md`.

Land-check:
product: 100-160
tests: 150-230
files:
- docs/superpowers/plans/2026-12-27-a2488-reinstall-rules.md
- docs/backlog/box.md
- scripts/box/installer-reinstall.mjs
- scripts/box/installer-reinstall.test.mjs
