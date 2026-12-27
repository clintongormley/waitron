# A2488 · USB reinstall rules · Row 13 · feat/e-a2488-reinstall-rules

## Reuse search

- `rg -l 'readInstallerInventory|installerNameNotice|classifyDisk\(|createInstallerState|nextInstallerStep|installerStatus\(' --glob '!*.md'` traced the callers. In `scripts/box/`, `installer-inventory.test.mjs`, `installer-drive.test.mjs` and `installer-name-notice.test.mjs` cover drive identity, signatures and tags. Keep `disk-state.mjs` shared with `preboot.mjs`. Leave `installer-return.mjs` with the development image. Its keyboard only pauses startup.
- Searched [B3 §§5.1–5.2](../specs/2026-10-21-b3-usb-installer-design.md) and the [policy plan](2026-11-03-b3-3-installer-policy.md) for `BORRAR` and `128 GB`. Keep one policy in `installer-policy.mjs`. Its `installer-policy.test.mjs` covers exact typing, deadlines, hardware refusals, stopped choices and verification before writing. Connect the survey and optional inspection to those decisions.

## Rules only · One pull request

K’s installer loop owns time, keys and calls to `nextInstallerStep`. Row 13 supplies its survey event and optional read-only inspection. No screen, writer, hardware probe or second loop. For each change below run `pnpm exec vitest run --maxWorkers=2 scripts/box/<file>.test.mjs`, see the new assertion fail, implement and rerun. Use scratch files and simulated commands or a headless emulator only.

- [ ] **Survey.** In `installer-reinstall.mjs` export installerObserved for K’s loop. Take the result of readInstallerHardware from scripts/box/installer-hardware.mjs on feat/k-b3-drive-checks as input without importing it, and the result of `readInstallerInventory` from K’s worker. Match `classifyDisk`’s selected ID to the drive for both size and `installerNameNotice`. Keep raw nameTag null and send the decoded tag separately. Run the blocking name read off the controls in K’s worker and stamp the event after the read. Test with the existing fixtures in `installer-policy.test.mjs` with a decoy USB and an unreadable tag. Pass zero or multiple targets through to policy. Map a failed survey, including worker failure, to an invalid observation for the existing refusal.
- [ ] **Minimum size.** Require selected size in bytes or null on `observed` in `installer-policy.mjs`. Update fixtures in the three callers below. In `installer-policy.test.mjs` check refusal through public status before download for unknown size (observation-invalid) and one byte below 121,000,000,000 (disk-too-small), and acceptance at and one byte above that boundary. Preserve installed startup, refusing an undersized reinstall at typed confirmation like a hardware fault (watcher 02:32 clearance, both disk-too-small pictures requested via watcher).
- [ ] **Interrupted install.** K will withhold the partition name until completion. The existing wrong-name case in `disk-state.test.mjs:209` covers this missing match. Reuse the damaged-disk word prompt. Leave USB removal to A2486. Run the existing suites for typing, 15-second return, 120-second idle return, Linux, Windows, blank disks and stopping the 60-second countdown.
- [ ] **Inspection.** Follow A2487’s plan at ffbd7f6a51, row 12. In the reinstall module only on explicit request in reinstall-screen, run `installer-disk-inspection.mjs <partition> <UUID>` for the selected encrypted partition with the master key on stdin, never as submit text. Test the call with a substitute command in the survey suite. Return only local lastSaleAt and unsentRecords on ok. Wrong-key, no-master-slot and unavailable leave confirmation unchanged, as does skipping. G tests disk access. Inspection does not extend the idle deadline. K’s loop ignores stale replies and waits for command cleanup before startup or writing.

Update the B3 backlog. Rerun the named suites together. Lane P’s screens and K’s packaging and loop integration follow separately.

Land-check:
product: 100-160
tests: 100-170
files:
- docs/superpowers/plans/2026-12-27-a2488-reinstall-rules.md
- docs/backlog.md
- docs/backlog/box.md
- scripts/box/installer-reinstall.mjs
- scripts/box/installer-policy.mjs
- scripts/box/installer-policy.test.mjs
- scripts/box/installer-drive.test.mjs
- scripts/box/name-tag.test.mjs
