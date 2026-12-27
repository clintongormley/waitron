# A2471 · Unlock the disk from the box’s keyboard

On the usual system, you can retry the master key immediately, even after three wrong entries. If there is no usable master slot, the box shows why it has stopped without asking for a key.

## Current design

- [B3 §7](../specs/2026-10-21-b3-usb-installer-design.md) (26 October) and [one master key](../../backlog/box.md) (owner, 21 November). Lane P read the drawing twice. The owner chose “Yes, simpler (Recommended)” on 26 December. Lane F’s questions.md at 22:53 supersedes the drawing and B3’s proposed waits for this screen. The watcher cleared the disk failure text at 23:08.
- First show **Waitron**, “Waitron necesita la clave maestra para arrancar.”, “Waitron needs the master key to start.”, “Está en tu paquete de recuperación.”, “It is in your recovery pack.” and “Clave maestra / Master key: ”. After a wrong or mistyped key show only “Clave maestra incorrecta. / Wrong master key.” and the empty field. Without a usable slot, show **Waitron** and “Waitron no puede abrir el disco. / Waitron cannot open the disk.” alone. The power button turns the box off. No countdown, warnings, chip explanation or shutdown command.

## Pieces used

- [A2412](2026-12-26-a-a2412-one-command-update.md) PR A (#7510, 6affd2dae8) gives both systems the same encrypted disk. Keep the existing fallback in deploy/box/dracut/95waitron/unlock.sh after the chip and first-start key. Keep the restart if register 15 cannot be extended and preserve lane A’s trial restart when it lands. Record master only on success. No shell, network recovery, Wi-Fi or chip changes.
- Searching deploy/box and scripts/box for unlock-master, ask-password and tty1 found the local prompt. Extend unlock-master.sh on /dev/tty1 with visible systemd-ask-password input, decode-master-key.awk, both derivations and per-slot cryptsetup. Clear the screen on submission, suppress tool diagnostics and keep keys out of logs, arguments, files and serial output. The browser’s wt-master-key-input needs a browser. Leave the separate preboot.mjs gate alone.

## Build and checks

- [ ] In scripts/box/disk-start.test.mjs around masterConsole, first fail on the old restart. Check the two languages, identical retries for typos and rejected keys, grouped input succeeding after three rejections, exact slot and bytes, and no prompt on missing or unreadable slot details. Exercise the fallback in installed-start.test.mjs. Run both with pnpm exec vitest run --maxWorkers=2. Name changed checks in the PR.
- [ ] Run preboot-local in headless QEMU using the installed disk, a test key, a replacement virtual chip and the existing monitor. Send keyboard input, inspect screen captures including accents, check serial output and verify startup. No real disks or Lenovo. Get lane P’s read. Correct the five guides and add a dated note to B3.
- [ ] Rebase the second branch to land. Lane A’s A2511 at b25cb137c9 also changes unlock.sh, disk-start.mjs, both suites and the emulator. The watcher confirmed on 27 December at 16:18 that if a disk marked “not locked” fails to open automatically, show the disk failure without a key field. You recover from a backup. Whichever branch lands second keeps this check.

```
Land-check:
product: 30-100
tests: 100-500
files:
- deploy/box/dracut/95waitron/unlock.sh
- deploy/box/dracut/95waitron/unlock-master.sh
- scripts/box/disk-start.test.mjs
- scripts/box/installed-start.test.mjs
- bench/box-installer/run.mjs
- bench/box-installer/README.md
- apps/server/src/guide/*/backup-recovery.md
- docs/backlog.md
- docs/backlog/box.md
- docs/superpowers/specs/2026-10-21-b3-usb-installer-design.md
- docs/superpowers/plans/2026-12-26-f-a2471-local-recovery.md
```
