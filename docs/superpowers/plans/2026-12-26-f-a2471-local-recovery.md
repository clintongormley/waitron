# A2471 · Unlock the disk from the box’s keyboard

## Reuse search

- `rg 'unlock-master|ask-password|tty1|UNLOCK_DELAYS_MS' deploy/box scripts/box` found the prompt and proposed waits. Extend `unlock-master.sh`. Keep `decode-master-key.awk`, both derivations and per-slot `cryptsetup`. Check the shell waits against `UNLOCK_DELAYS_MS` in `scripts/box/preboot.mjs` in the disk-start test. Its Node gate has no disk adapter. Network recovery will need one shared wait across both routes.
- `rg 'preboot|console|master-key-input' DESIGN.md docs/developers` found `wt-master-key-input`, which needs a browser. Reuse the attached keyboard path and extend the emulator controls in `bench/box-installer/run.mjs`.

## Current design

- [B3 §§7.2–7.5](../specs/2026-10-21-b3-usb-installer-design.md) (owner, 26 Oct 2026). [One master key](../../backlog/box.md) (owner, 21 Nov, lines 1971–74) replaces the separate disk key in §7.
- No approved frame. Use main’s prompt as baseline ([DESIGN.md](../../../DESIGN.md#screens-with-no-approved-drawing), 7 Dec). Before building, get lane P’s review and owner approval of the drawing. Rebase onto A2412 PR A once landed (`git show` on `feat/a-a2412-two-systems`, plan at `381a29f9fd`).

## Pieces used

- `unlock-master.sh` prints the warning and wait, then repeats the visible `systemd-ask-password --echo=yes` prompt on `/dev/tty1` only. Check the shell label and refusal against `packages/recovery-pack/src/i18n/master-key-field.ts`.

**Proposals for the owner, 26 December.** We propose waits of 2, 4, 8, 16, 32 and then 60 seconds after failed attempts. The owner did not choose those numbers (B3 §7, lines 820–824). Lane P proposes dropping two of B3’s warnings (lines 843–846), that the startup files cannot be checked and that the startup image is unsigned. Neither changes the choices on this screen. B3’s third message, that the startup files have changed, is not built, because nothing here checks them. A modified startup image is one possible reason for this screen, and it could still steal a typed key without any warning. If the owner agrees, add a dated note to B3 in the implementation change.

Use the seven states in lane F’s `receipts/a2471/drawing.md`. Show the key as typed, spaces included. Clear the screen on each redraw and hide tool output. Check both in the emulator. Keep the refusal until the next Enter. Count down the wait, discard input during it without showing it and restore the empty prompt afterwards. Empty Enter redraws without a penalty. Clear the key as soon as Enter is pressed.

## Build and checks · one pull request

- [ ] **Fail first.** In `scripts/box/disk-start.test.mjs:489–535` replace tries left and restart after three failures. Assert visible typing without timeout, both languages, waits of 2, 4, 8, 16, 32, 60, 60 seconds and success with the grouped key. Keep exact slot and byte checks. A typo shows “No es una clave maestra completa. / Not a whole master key.” without checking a slot. Apply the same wait as for a wrong key. List changed checks in the PR.
- [ ] **Keep startup intact.** Extend `installed-start.test.mjs` around `unlock.sh`. Try the chip once without prompting, extend register 15 even on refusal, reboot if extension fails. Preserve `chip` and first-start `bootstrap`. Preserve A2412 B4’s trial restart without prompting and its test if landed. Keep recovery inside the usual system’s fallback. Record `master` only on success. Keep `rd.shell=0 rd.emergency=reboot`. No terminal or emergency shell.
- [ ] **Retry or switch off.** Count one failure when all slots reject the key. Cap waits at one minute until success or reboot. At each prompt, handle a single 0 followed by Enter before decoding. Package `poweroff` in `module-setup.sh`. If the disk or master slot cannot be verified, show state 6. Clear each attempt. Keep the typed key off serial output, logs, arguments, environment and files.
- [ ] **Verify.** Run `pnpm exec vitest run --maxWorkers=2 scripts/box/{disk-start,installed-start}.test.mjs` before and after. Implement `preboot-local` in QEMU with a virtual display, no desktop window, and QMP keyboard input and screen captures. Enrol a test key, replace the virtual chip, verify readable text including accented letters and the middle dot, no key on serial, startup after a wait and power off at the prompt. Update all five guides on waits and power off. Get lane P’s pass before requesting landing. No network recovery, Wi-Fi, resealing, Lenovo or real disks.

```
Land-check:
product: 70-150
tests: 350-500
files:
- deploy/box/dracut/95waitron/module-setup.sh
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
