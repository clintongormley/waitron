# A2471 · Unlock the disk from the box’s keyboard

## Reuse search

- `rg 'unlock-master|ask-password|tty1|UNLOCK_DELAYS_MS' deploy/box scripts/box` found the prompt and proposed waits. Extend `unlock-master.sh`. Keep `decode-master-key.awk`, both derivations and per-slot `cryptsetup`. Have `build.sh` take `UNLOCK_DELAYS_MS` from `scripts/box/preboot.mjs`. Its 32-byte checker has no disk adapter.
- `rg 'preboot|console|master-key-input' DESIGN.md docs/developers` found `wt-master-key-input`, which needs a browser. Reuse the attached keyboard path and extend the emulator controls in `bench/box-installer/run.mjs`.

## Current design

- [B3 §§7.2–7.5](../specs/2026-10-21-b3-usb-installer-design.md) (owner, 26 Oct 2026). [One master key](../../backlog/box.md) (owner, 21 Nov, lines 1971–74) replaces the separate disk key in §7.
- No approved frame. Use main’s prompt as baseline ([DESIGN.md](../../../DESIGN.md#screens-with-no-approved-drawing), 7 Dec). Before building, get lane P’s review and owner approval of the drawing. A2412 PR A goes first (`git show` on `feat/a-a2412-two-systems`, plan at `381a29f9fd`).

## Pieces used

- `unlock-master.sh` draws the warning, hidden field, refusal, countdown and controls on `/dev/tty1` only. Use the label and refusal from `packages/recovery-pack/src/i18n/master-key-field.ts`.

```text
Waitron · Disco bloqueado / Disk locked
El servidor no pudo abrir el disco automáticamente.
The box could not unlock the disk automatically.

La imagen de arranque no está firmada. No se puede verificar.
The startup image is unsigned. It cannot be verified.

Clave maestra / Master key  [                            ]
[Intro / Enter] Desbloquear / Unlock     [Ctrl+X] Apagar / Power off
```

During the first wait these lines replace the field and controls.

```text
Clave maestra incorrecta. / Wrong master key.
Nuevo intento en / Retry in 0:02         [Ctrl+X] Apagar / Power off
```

## Build and checks · one pull request

- [ ] **Fail first.** In `scripts/box/disk-start.test.mjs:489–535` replace `--echo=yes`, tries left and restart after three failures. Assert no echo or timeout, both languages, waits of 2, 4, 8, 16, 32, 60, 60 seconds and success with the grouped key. Keep exact slot and byte checks. A typo shows “Error de escritura. / Typing error.” without checking a slot. Apply the same wait as for a wrong key. List changed checks in the PR.
- [ ] **Keep startup intact.** Extend `installed-start.test.mjs` around `unlock.sh`. Try the chip once without prompting, extend register 15 even on refusal, reboot if extension fails. Preserve `chip` and first-start `bootstrap`. A2412 B4 owns trial restart without prompting. Keep recovery inside the usual system’s fallback. Record `master` only on success. Keep `rd.shell=0 rd.emergency=reboot`. No terminal or emergency shell.
- [ ] **Retry or switch off.** Count one failure when all slots reject the key. Cap waits at one minute until success or reboot. Discard typing during waits. Package silent input and power off in `module-setup.sh`. Ctrl+X powers off during entry or a wait. If the disk or master slot cannot be verified, show only the failure and Power off. Clear each attempt. No secrets in output, logs, arguments, environment or files.
- [ ] **Verify.** Run `pnpm exec vitest run --maxWorkers=2 scripts/box/{disk-start,installed-start}.test.mjs` before and after. Run the reserved `preboot-local` case (scripts/box/rig-contract.mjs) by implementing it in headless QEMU. Enrol a test key, replace the virtual chip, inspect the screen and serial log for leaks, verify startup after a wait and separately power off mid-wait. Correct all five guides on hidden typing. Get lane P’s pass before requesting landing. No network recovery, Wi-Fi, resealing, Lenovo or real disks.

```
Land-check:
product: 150-250
tests: 350-500
files:
- deploy/box/build.sh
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
- docs/superpowers/plans/2026-12-26-f-a2471-local-recovery.md
```
