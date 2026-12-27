# A2511 · Disk not locked

## Reuse search

`rg 'no-tpm|secure-boot-off|installerStatus|diskStartupAction|diskDetails'` — extend policy, public status, startup and the existing row. Keep `classifyDisk` and K1’s reader (`git show feat/k-b3-real:docs/superpowers/plans/2026-12-26-k-b3-real.md`).

- **Current design** — Owner, 27 Dec 2026 11:37. P’s `designs/a2486-2` frames 12, 12b–d and p1 replace A2486 and [B3 §7.7](../specs/2026-10-21-b3-usb-installer-design.md#77-a-box-with-no-security-chip-or-with-secure-boot-off) refusals. Keep DESIGN.md’s Box status row and 23 Dec sheet.
- **Pieces used** — `installer-page.mts` reuses `guide-pages.ts` (shell, chooser, buttons), `danger-icon-paths.ts` (amber sign) and `qr.ts`. Use P’s six-language `source/words.mts`.

The watcher cleared the plan and the opening method on 27 Dec 2026 at 14:58, with four corrections that are included below. Lane A builds PRs 1 and 3, lane E PR 2. PR 1 adds the emulator case for startup, PR 2 shows the installed state there and PR 3 builds the page and the installer's decisions; the connection comes with K's installer program (see the note under PR 3). A venue needs all three and K’s real installer.

## PR 1 · Start and reset

After Continue, the writer marks the newly formatted LUKS2 header: a token `{"type":"waitron-disk-not-locked","keyslots":[]}`, written before the encrypted part is opened. It also ends the `linux` line of `/boot/a/start.cfg` with the option `rd.waitron.not-locked`. Until PR 3 asks the question, only the rehearsal can choose this, through the installer unit's environment. `disk-start.mjs` reads the mark: only that mark with the existing empty opening slot and no chip slot permits unattended startup as an exception to B3 §7.3 item 3. Never infer consent from a failed chip or call this mode encrypted. Test an unmarked incomplete install still stops. `unlock.sh` reads the option, never the mark. With the option it never tries the chip key, always tries to extend register 15, and carries on if that fails; otherwise a box without a chip would restart for ever. Without the option it does what it did before this plan, whatever the header says.

The option and not the mark, because a fake disk can carry the mark: with a chip that was silent only while the script ran, the first version of this pull request let such a disk start with register 15 still at zero, and the chip then gave the locked disk's key. The command line is measured into register 8, so a start with the option cannot get that key.

There is no second key: a ready marked disk has the empty slot and its master-key slots, no chip slot and no stored recovery key. A change of the master key is authorised through the empty slot.

In `disk-start.test.mjs` and `installed-start.test.mjs` check two automatic starts without A2471’s prompt. Teach `changeDiskMasterSlot` the marked layout. Test adding, rotating and retiring the master key and resetting without changing mode. Keep the recovery sheet. Enabling the chip or Secure Boot changes nothing until reinstall. Whichever lands second adds A2412’s `update` and `trial` checks through rollback. Both systems must open in the installed mode, skipping chip enrolment only on marked disks.

Land-check:
product: 100-220
tests: 160-340
files:
- scripts/box/disk-start*.mjs
- deploy/box/install-dev.sh
- scripts/box/recipe-setup*.mjs
- docs/backlog/box.md
- scripts/box/installed-start.test.mjs
- scripts/box/system/update*.mjs
- scripts/box/system/trial*.mjs
- deploy/box/dracut/95waitron/unlock.sh
- scripts/box/system/start-record*.mjs
- packages/shared/src/environment-variables.ts
- scripts/waitron-sh.test.mjs
- scripts/box/rig-contract*.mjs
- bench/box-installer/run.mjs
- bench/box-installer/README.md
- docs/superpowers/specs/2026-10-21-b3-usb-installer-design.md
- docs/superpowers/plans/2026-12-27-a2511-disk-not-locked.md
- docs/superpowers/plans/2026-12-26-a-a2412-one-command-update.md
- docs/backlog.md

## PR 2 · Box status

`box-health.test.ts` and `box-status-rows.test.ts` — pass only the installed mode through the host socket to `BoxHealth.disk`. Only unlocked disks get this final grey **Disk space** detail, even without sizes. “Disk not locked: anybody who steals it can read everything on it.” No dot change, alert or email.

Use P’s `boxStatus` verbatim (`source/words.mts:75`).

Land-check:
product: 45-115
tests: 65-150
files:
- scripts/box/host-protocol*.mjs
- scripts/box/name-tag-host*.mjs
- deploy/box/waitron-box.sh
- scripts/waitron-box-sh.test.mjs
- apps/server/src/box-host-client*.ts
- apps/server/src/boot.ts
- apps/server/src/box-health*.ts
- apps/dashboard/src/api/servers-api.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/screens/box-status-rows*.ts
- apps/dashboard/src/i18n/strings/box-status*.ts
- apps/server/src/guide/*/box-status.md
- docs/backlog.md

## PR 3 · Ask before downloading or erasing

`installer-policy.test.mjs` — keep refusing small or unreadable disks even without a chip. Existing Waitron starts normally unless you confirm Reinstall first. In `installer-page.browser.test.ts` check “This box does not have a security chip.” (wins if both) or “Secure Boot is switched off on this box.” Then only “Anybody who steals its disk can read everything on it.”

Wait indefinitely. Keyboard, mouse or touch selects **Cancel** (power off untouched) or **Continue**. Without input show the cable or hotspot QR code. The phone status page offers **Continue** only, before Wi-Fi. Resume both screens once. Continue permits download only. Keep typed checks, the unattended 60-second countdown and final target recheck.

Keep disk errors separate from chip warnings. Only disk errors hide Reinstall. Give each button its own action. Test Tab, focused Enter and Space, clicks and unrelated keys. The page with Continue is one page, served to the box's screen and to the phone. During the wait allow cable or hotspot discovery for K’s row 10 phone page. Hold a matching online result until Continue, then resume network setup once. Test a cable arriving during the wait.

Coordinate with K before connecting its reader (K1), phone and memory loop. K’s writer must carry the same choice as the emulator. Replace K1’s two `installed-refusals` expectations (no chip, Secure Boot off). Check unchanged disk hashes while waiting and after Cancel, then separately Continue to automatic restart. Keep the protected control. Get P’s pass on PRs 2–3.

Date B3 §§1, 5 including 5.6, 7.3, 7.5, 7.7, 8, 13, 15 and 16 with the 27 Dec 2026 decision. PR 1 records the opening method in §7.3.

*27 December, later: the pull request holds the page and the installer's decisions. No program on main runs the installer's screen yet, so the connection comes with that program (B3-REAL), together with the unchanged-disk checks and the two `installed-refusals` cases. What it must pass to the page is in [the box backlog](../../backlog/box.md).*

Land-check:
product: 160-320
tests: 200-520
files:
- scripts/box/installer-policy*.mjs
- scripts/box/installer-memory*.mjs
- scripts/box/installer-status*.mjs
- scripts/box/recipe-setup*.mjs
- scripts/box/installer-screen*.mjs
- scripts/box/installer-page.mts
- scripts/box/i18n/installer-page.mjs
- apps/server/src/installer-page.browser.test.ts
- scripts/box/installed-start.test.mjs
- deploy/box/install-dev.sh
- bench/box-installer/run.mjs
- bench/box-installer/README.md
- docs/superpowers/specs/2026-10-21-b3-usb-installer-design.md
- docs/backlog/box.md
- docs/backlog.md
