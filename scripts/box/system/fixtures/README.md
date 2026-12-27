# Two recorded starts

Real starts of systems `a` and `b` on one emulated PC, recorded on 2026-12-26. The tests in
`../start-record.test.mjs` read them.

- **The PC:** qemu with Secure Boot on, an emulated chip (swtpm), and Debian 13's signed shim, GRUB
  2.12 and 6.12.122 kernels. System `b` used the `rt` kernel.
- **`boot/`:** the menu and `a/start.cfg` were written by the lines of `deploy/box/install-dev.sh`,
  with made-up disk identifiers. `b/start.cfg` has one more option, `nowatchdog`.
- **`record-*.bin` and `registers-*/`:** each system's own small start-up image printed the start's
  record and the chip's registers 8 and 9 over the serial line. `b` was started once on trial and
  once as the usual system, with the same registers both times.
- **`file-hashes.json`:** the kernels and start-up images, kept as hashes only.

A change to the installer's `grub.cfg` or `start.cfg` fails a test there: record both starts again.
