# Lane A · A2412 · Pull request 3 · Update a copy, try it, go back

Approved page: `~/waitron-campaign/a2412-plan.md`; its tests: `a2412-evidence.md` (E1 to E17). Facts here are marked **Ran**, **Read** or **Assumed**.

## Reuse search

`git grep` for `rootfs`, `tpm2`, `pcr`, `BootNext`, `flock`, `upgrade.lock`, `snapshot`, `grub`, `initrd`, `dracut`, `password` and `ssh`, in `deploy/`, `scripts/` and `bench/`.

| Piece | Verdict |
| --- | --- |
| `deploy/box/install-dev.sh`, `firmware-image.sh`, `build.sh` | **Extended.** The disk layout and start files change here |
| `deploy/box/mkosi.conf` | **Changed in PR A:** it names `grub-common`, the package that holds `grub-editenv`, instead of `grub-efi-amd64-bin`, whose own files nothing uses any more. The signed start files are only copied, so `apt` on a box never touches them. **PR B adds `apt`:** the built system has `dpkg` but no `apt-get` (**Ran**, 26 December: listed `usr/bin` of the built system) |
| `scripts/box/disk-start.mjs` | **Extended.** Same key, same registers (5, 7, 8, 9, 15); it accepts one chip key per system |
| `scripts/box/disk-recovery-key.mjs` | **Used** to add the second chip key |
| `deploy/box/dracut/95waitron/unlock.sh` | **Extended** by one case: a trial never waits for the master key |
| `deploy/waitron.sh`: `lock_host`, `refuse_pending_upgrade`, `status`, driver lists | **Used and extended.** Same lock, one new verb |
| `scripts/box/upgrades/*` (A950) | **Not used** beyond that lock. It copies the venue's data so it can put it back; this command must never touch that data. Its quiet check refuses pairs and open bills: PR 4's matter, since here a person says yes |
| `scripts/box/installer-return.mjs` | **Not used.** It sets the machine's "start this once" note. We keep the note on our own disk instead (below) |
| `bench/box-installer/run.mjs`, `upgrade.mjs` | **Extended** with the cases in PR B |
| Debian's `apt`, `dracut`, signed `shim` and GRUB, `grub-editenv` | **Used** as they are, except that `grub-editenv` only creates the notes (why: below) |

## Read this first

1. **No restaurant can use it when it lands, because no box can be installed from the USB stick yet.** The installer refuses every machine except our emulator (Read: `install-dev.sh:5`). The installer for real machines (B3-REAL), now with lane K, must lift that.
2. **An administrator starts the update with a button on Box status, not a login at the box** (watcher, 2026-12-26 19:05). `deploy/box` creates no login (Ran: `git grep`). The button runs the command below through the box's host service. **PR B waits for two things:** lane P's drawing of the button, and lane K's installer for real machines (B3-REAL). PR A waits for neither.
3. **One mechanism differs from the approved page. What the owner sees does not.** The page has the box tell the *machine* "start the copy, once". Instead, Debian's own signed start program keeps that note in a small file on our disk. It works on machines that ignore their start order (P48), and the box always knows whether it is on trial (E17). So building **need not wait for the Lenovo trial**.

## What works when it lands

On a box installed from the USB stick, in our emulator until point 1 is lifted, the button on Box status runs this command. The messages below are the command's own; lane P's drawing decides what the administrator sees and how they say yes:

```
/opt/waitron-host/waitron.sh update-system 20261225
```

| They see | |
| --- | --- |
| `Copying the system. Waitron keeps running.` | Then `Downloading`, `Installing`, `Working out the disk key`, each with the time |
| `Ready: 38 packages change. Waitron stops for a few minutes. Type yes to restart.` | Anything else leaves the copy unused |
| After the restart: `System of 25 December 2026. All checks passed.` | On the box's screen, and in `waitron.sh status` |
| Or: `The update did not work: Docker did not start. This box is running its old system of 25 November 2026.` | They need do nothing: the box is selling again. The copy's log is kept for us |

`waitron.sh update-system back` tries the other system in the same way. It is for a fault our checks do not see. First it copies into the old system what Waitron upgrades write to the system part, not to `/opt`: `/usr/local/lib/waitron`, Waitron's services and the print agent's AppArmor profile, and the Wi-Fi and Bluetooth settings. If the old system cannot run today's Waitron, the box returns by itself.

## How the box is laid out

- Two system parts, `@rootfs-a` and `@rootfs-b`, on the encrypted disk. One runs; the other is the copy or the old one. Sales data, Docker's store, logs and host state are already on parts of their own.
- **A new shared part, `@opt`, mounted at `/opt`.** It holds Waitron's version setting, its upgrade folder and lock, and the box's Node, at today's paths. The copy leaves it out by itself, because a btrfs copy stops at another part. So an old system reads today's version setting.
- `/boot/a` and `/boot/b` each hold one `vmlinuz`, one `initrd.img` (the start-up image) and one `start.cfg` (that system's kernel options). Only this command writes them. Today an ordinary package can rewrite the start-up image and break the disk key (E7); that ends.
- One start menu, `grub.cfg`, written once by the installer. The disk key covers it, so it stays the same for the life of the box:

```
search --no-floppy --fs-uuid --set=root <boot part>
load_env --skip-sig --file /usual.env usual
load_env --skip-sig --file /once.env once
for trial in "$once"; do unset once; done
if save_env --file /once.env once; then
  for start in $trial; do source /$start/start.cfg; reboot; done
fi
for start in $usual a b; do source /$start/start.cfg; done
reboot
```

- Each system's `start.cfg`. It says `$start`, not a letter, so a copy of it is right for the other system. An update can still give its copy other kernel options:

```
linux /$start/vmlinuz … rootflags=subvol=@rootfs-$start … panic=30 rd.waitron.system=$start
if initrd /$start/initrd.img; then boot; fi
```

`usual.env` holds `usual=a` or `usual=b`. `once.env` is blank, or holds `once=b` to start that system one time. The menu blanks it **before** it starts that system, so a power cut or a freeze leads back to the usual one, provided the disk kept that write (not proven on a real machine).

**Why the menu is written this way.** GRUB adds the text of each command it runs to register 8, with the variables filled in. Each system has one key, which must fit whether that system is on trial or is the usual one. So the commands may depend only on which system starts, never on why. A `test` or a `set` would break that; `if`, `for` and a loop's own variable are not recorded. **Ran:** read from the chip's own record of these starts.

What the menu does when something is wrong:

| What is wrong | What starts | Does its key fit? |
| --- | --- | --- |
| `once.env` cannot be blanked, because the disk refuses writes | The usual system, at every start | Yes |
| `once.env` is missing, damaged or has an empty value | The usual system | Yes |
| `once.env` names an unknown system | Nothing; the PC restarts, and then the usual system starts | Yes |
| The trial's kernel or start-up image is missing | Nothing; the PC restarts, and then the usual system starts | Yes |
| `usual.env` is missing, damaged or has an empty value | System `a`; or `b`, if `a` has no start files | `a`: yes, if it has a key. `b`: no, the box asks for the master key |
| `usual.env` names an unknown system | System `a` | No: the box asks for the master key |
| The usual system's kernel, start-up image or `start.cfg` is missing | The other system | No: the box asks for the master key |
| Neither system's files can be loaded | Nothing; the PC restarts again and again | |

**Ran**, 26 December, in an emulated PC with Secure Boot on, an emulated chip and Debian's signed files. The rows about notes ran before two late changes: the last loop also tries `b`, and `start.cfg` checks that the start-up image loads. With both changes, the rows about missing start files ran, and an ordinary start kept its register 8. A damaged start-up image that still loads was not tried. "Fits" means that registers 8 and 9 equalled those of an ordinary start of that system; no disk was opened in these runs. Each system also had the same two registers on trial as when it was the usual one. That the box then asks for the master key is **Read**, from `unlock.sh`.

**What "on trial" means.** The running system is not the one in `usual.env`. That still holds for an ordinary trial, and when `once.env` could not be blanked: the usual system runs, so it is not on trial. PR B must handle three cases:

- **The note could not be blanked.** The usual system runs while `once.env` still names the copy. **Ran:** once the disk accepted writes again, the next start was the trial. So the usual system blanks `once.env` itself before it calls the trial failed.
- **`usual.env` does not hold `a` or `b`.** System `a` runs, or `b` if `a` has no start files, and the box counts as *not* on trial, so it can still ask for the master key.
- **The usual system does not load.** The other one runs while `usual.env` names the first, which looks like a trial but is not one. A box that took it for a trial would restart for ever instead of asking for the master key. So comparing with `usual.env` is not enough: `unlock.sh` also needs a mark on the boot part that says which system is on trial, written before `once.env` and removed when the trial ends.

`usual.env` decides who won: if the running system is the one the open trial names and is also the usual one, the update was accepted; otherwise it failed.

**How the notes must be written.** GRUB ignores the disk's journal (Read: `grub-core/fs/ext2.c`, "they will ignore the journal"). **Ran:** after a new file, `fsync` and rename, a reader without the journal still saw the *old* note; so it did after `grub-editenv set` with `fsync`. Written in place, 1,024 bytes over the same block, then `fsync`, it saw the new one. So the box writes both notes in place, and recreates a damaged one. After copying the start files it runs `fsfreeze -f /boot; fsfreeze -u /boot`, which empties the journal, before it sets `once.env`.

## The steps on the box

All in one script on the host; the ordinary work of a sale is never touched. A step that fails before the restart deletes the copy, says what failed, and leaves the running system as it was.

| Step | Command | What can go wrong | What the box does |
| --- | --- | --- | --- |
| 1. Check | `flock` on `/opt/waitron.upgrade.lock`; no Waitron upgrade waiting; no trial open; date not in the future and not older than `/etc/waitron-system`; disk opened by the chip at this start; `df` shows 6 GB free (Assumed enough; the emulator run measures it) | Not enough space, or something else running | Says which, stops |
| 2. Copy | Delete the old spare system, its chip key and boot folder, then `btrfs subvolume snapshot /@rootfs-a /@rootfs-b` | Power cut | The running system starts, and the next run deletes the half copy. A cut while the old chip key is being wiped may stop the start: see B2 |
| 3. Fetch | In the copy: sources for that date, then `apt-get update` and `apt-get -y --download-only dist-upgrade`; three tries, 20 minutes each | No internet, or Debian's store of past versions is down | `Could not download the update.` Stops |
| 4. Install | `apt-get -y dist-upgrade` without internet, `dpkg --audit`, `apt-get -y autoremove` | A package fails, or hangs (30 minute limit) | `<package> could not be installed.` Stops |
| 5. Start-up files | One `dracut --force --no-hostonly` that names the copy's newest kernel version, as `build.sh` does (without it, dracut builds for the running kernel); if the copy installed no kernel, use the running system's. Then copy the newest kernel and image to `/boot/b`, write `/boot/b/start.cfg` with the copy's own options, and empty the journal; change the system name in the copy's `fstab`; write the date | Boot part full | Stops |
| 6. Disk key | Work out registers 8 and 9 for the copy, add its chip key | This start cannot be reproduced from its own record | Stops. No weaker key is made |
| 7. Ask, restart | `Type yes`; copy Wi-Fi and Bluetooth settings again; the trial's mark; `once.env` holds `once=b`; `sync`; `reboot` | Power cut | Before `once.env`: old system. After it: the trial runs |
| 8. Trial | `waitron-system-trial.service`, ten minutes | Does not start; or starts, but Waitron does not | Restarts into the old system (below) |
| 9. Accept | `usual.env` holds `usual=b`, written in place, then close the trial's record | Power cut | Before it: the old system. After it: the new one, even if the record still says "trial". Never neither: the change sits in one disk sector |

**The copy's changes happen behind a wall:** `unshare --mount --pid --fork chroot`, with its own `/proc` and `/dev`, no `/sys`, no real `/boot`, `/opt` or sales data, and a `policy-rc.d` that starts no service. It runs under `nice` and `ionice`. `INITRD=No` stops packages building start-up images; step 5 builds one.

**The trial checks** the chip opened the disk, the network has an address, the clock is synchronised, Docker answers, and Waitron's `/health` answers with the same containers as before. It checks only what passed on the old system just before the restart, so an internet fault that was already there does not fail a good update.

**Going back:**

- The copy does not start: `panic=30` restarts it after a crash. For a disk the chip will not open, `unlock.sh` compares `rd.waitron.system` with `usual.env` and the trial's mark (above) and, on a trial, restarts instead of asking for the master key. A complete freeze needs the power button, as the approved page says.
- It starts but a check fails, or a disk part does not mount: `unlock.sh` writes `/run/waitron-trial` when this is a trial, and the service has `ConditionPathExists=/run/waitron-trial`, `DefaultDependencies=no`, `IgnoreOnIsolate=yes`, `WantedBy=sysinit.target`, `TimeoutStartSec=600` and `FailureAction=reboot-force`. **Ran** (reader): an ordinary service never started after a failed mount, and the box stayed in emergency mode; this one restarted it, and without the marker left the box alone.
- The old system then finds the trial still open in `/opt/waitron.system-update.json`, records the reason there, and shows it.

**Left out on purpose.** Docker stays at its version: its package source is set aside in the copy, and versions come with PR 4's signed file. The start program does not change. No watchdog setting unless the Lenovo shows a working timer. No Debian 14: this command stays on 13 until 14 exists and Docker supports it.

## The tested date, in this part

A person types it. The box writes two package sources into the copy: Debian's ordinary servers, and `snapshot.debian.org/archive/debian/<date>T000000Z` with its security part, `Check-Valid-Until: no`. The ordinary servers have priority -1, so `apt` *chooses* only versions of that date but *downloads* a file from whichever server has it.

- Debian's own signatures are checked on both lists, as always. Nothing is trusted because of the address.
- **Ran** (container, date 20261210): the kernel, browser and everything else came at that date's version. 231 files, 342 MB: 228 from the ordinary servers, 3 from the store. It needs `ca-certificates`, which the box has.
- The signed file with our date and list of versions is PR 4.

## The disk key

The chip opens the disk only if the start looks exactly as recorded. The box works the copy's key out beforehand:

1. It reads this start's own record (`/sys/kernel/security/tpm0/binary_bios_measurements`) and replays registers 8 and 9 from the files and commands. The result must equal the chip's real registers. If not, it stops at step 6.
2. It replays again with the copy's kernel, start-up image, `start.cfg` and name. `start.cfg` counts twice: the file itself, and each command in it. Registers 5, 7 and 15 stay as they are.
3. It adds that as a second chip key. Two entries are easy to miss, because Linux itself adds them to register 9: a hash of its command line as two-byte text (UTF-16, starting `BOOT_IMAGE=`), and a hash of the start-up image.

**Ran**, with Debian's real signed start program: the replay of the running start equalled the chip's registers 8 and 9. The values worked out for the second system equalled its real ones when it then started. With both keys on one test disk, each system opened it, before and after the power cuts. Refused, as it should be: the second system with a changed start-up image, and any opening after the closing step (register 15).

**Two chip keys are the normal state**, one per system. The box records which key slot belongs to which system in `/var/lib/waitron-host`. Before adding one it wipes every chip key except the running system's, so the running system's key stays. **A power cut can still stop the box from starting:** it can fall between writing a chip key's slot and its token, or between wiping them, and the disk check refuses both half-done states. B2 must deal with that. The master key still opens the disk, but the same check then refuses the start.

**The weaker fallback on the approved page is not built.** If the key turns out wrong on real hardware, the box returns to the old system. We would then ask the owner first, as promised.

## What must never run together

- One lock, `/opt/waitron.upgrade.lock`, for this command, a Waitron upgrade, `reset` and `restore`. It is on the shared part, so both systems see it.
- The lock ends at a restart, so an open trial also counts: `waitron.sh` refuses an upgrade, a reset or a second update while `waitron.system-update.json` says "trial"; this command refuses while a Waitron upgrade waits for "restore" or "keep".
- The trial service does **not** take the lock: Docker and Waitron need `upgrade-restart.sh` to start, and it refuses while another process holds it (**Ran**, reader: exit 75). The open trial already refuses the other commands.

## Tasks

Two pull requests. Each leaves main working. None waits for the Lenovo trial.

### PR A: Room for two systems on the disk · `feat/a-a2412-two-systems`

Nobody can use it until B3's installer accepts real machines. Then a stick-installed box starts through Debian's signed start program, so Secure Boot can stay on, and a package that rewrites the start files at the top of `/boot` no longer changes what the box starts. It must come before the first real box, because the layout cannot be changed afterwards without reinstalling.

- [x] **A1. One chip key per system.** `scripts/box/disk-start.mjs`, `disk-start.test.mjs`. Accept one or two chip keys (`keySlots = 1 + chip keys + master keys`) and `/@rootfs-a` or `/@rootfs-b`; keep refusing the rest. Failing tests first:
  - `starts with a second chip key for the other system`: today this is refused, and the box restarts for ever.
  - `checks the encrypted host-state binding: on-b` (the second system part starts), and `on-c`, which is refused.
  - `reports the registers of every chip key`: a second key bound to fewer registers must not go unnoticed. The emulator's checks require all five for each key.
  - `refuses three chip keys` and `refuses two chip keys while the empty password still opens the disk`: the check is still a check.
  - `changing the master key keeps both chip keys`: otherwise the other system can no longer start.
- [x] **A2. The layout.** `install-dev.sh`, `firmware-image.sh`, `build.sh`, `installed-start.test.mjs`. Five parts become six (`@rootfs-a`, `@opt`); `/boot/a`; the menu above beside Debian's `shimx64.efi` (as `BOOTX64.EFI`), `grubx64.efi` and `mmx64.efi`, which `build.sh` takes out of `shim-signed`, `shim-helpers-amd64-signed` and `grub-efi-amd64-signed`; the stick starts the same way. `RequiresMountsFor=/opt` on the two disk services, whose script is there. Copy shim's licence into `/app/third-party/`. Tests, run against the real script text with stub commands: `the installer writes a menu that blanks the start-once note before it starts a system, and restarts when the kernel does not load`; `the shared part is mounted before the disk key check`.
  - As built: `once.env` starts blank and `usual.env` names system `a`. The kernel and start-up image are moved into `/boot/a`, not copied, because the boot part has to hold two systems' files.
  - As built, after review: the kernel options are in `/boot/a/start.cfg`, not in the menu, and the menu starts system `a` when `usual.env` is damaged.
  - As built, after the second review: the notes hold `usual=` and `once=`. A trial starts only if its note was blanked, and a note with an empty or unknown value no longer makes the box restart for ever. Tests: `the menu starts the usual system, not the trial, while the start-once note cannot be blanked`, and one for each bad note.
  - As built, after the second review: `the menu runs the same commands however a system comes to start, so its disk key fits`. Its stand-ins for GRUB's commands follow what the signed GRUB did in the emulator.
  - As built, after review: `build.sh` asks `apt` for amd64 packages with package lists of its own, so it also works on an ARM machine, and adds the versions of Debian's signed start files to `packages.txt`.
- [x] **A3. The emulator.** `bench/box-installer/run.mjs`, `scripts/box/recipe-setup.mjs`, `recipe-setup.test.mjs`. Switch to the firmware with Microsoft's keys and Secure Boot on (`OVMF_CODE_4M.secboot.fd`, `OVMF_VARS_4M.ms.fd`, both in the `ovmf` package already used); new paths at `run.mjs:492` and `:586`; six areas; one or two chip keys.
- [ ] **A3, the runs.** Run the existing install, power-cut and Waitron-upgrade cases, and put their results in the PR.
- [x] **A4. Docs.** Dated pointers in the B3 design (§6, §7.4, §8, §15), `bench/box-installer/README.md`, `docs/backlog/box.md`.

### PR B: The command · `feat/a-a2412-one-command-update` · needs PR A, lane P's drawing and B3-REAL

**Settle first, before any of this is built** (watcher, 26 December 19:24). The owner is being shown the drawing; nothing of PR B starts before the answer.

- **Each Waitron release carries the tested date.** Nobody types it. "The tested date, in this part" and the command's argument change to match.
- **The size counts the screen and its server part.** Over about 1,000 product lines, this becomes two pull requests: the command, then the screen.
- **A disk opened with the master key at this start:** say what lets the box prepare again, by itself if it can (the chip enrolled again at the next good start). No new screen.
- **A spare box** gets its updates in a later piece, before the first restaurant with two boxes. Until then its screen says nothing about them.
- **`apt` joins the box's packages** (see the reuse table).

No task below builds the button itself. Add one, and correct the Land-check, once lane P has drawn it.

- [ ] **B1. Work out the key.** New `scripts/box/system/start-record.mjs` and test, with a real recorded start from the emulator as fixture. `reproduces the running start's registers from its own record`; `works out the other system's registers` (expected values taken from the chip after that system really started, not from our own sum); `the sum covers /boot/b/start.cfg` (a changed option changes the result); `refuses a record with an entry it does not know`; `refuses when a file changed since the start`.
- [ ] **B2. The other system's key.** In `disk-start.mjs`: add the key, record its slot. `wipes only keys that are not the running system's`; `a cut between adding and recording leaves the running system's key`; `refuses when the master key opened the disk`.
  - **A power cut half-way through a key change.** `diskStartupAction` refuses 3 key slots with 1 chip token, and 2 key slots with 2 chip tokens (**Ran**, with no master key and the empty password gone). Not tested: whether a cut during `systemd-cryptenroll` can leave either state. Test it here. If it can, the system the chip has just opened must repair the state before the disk check refuses it; otherwise the box is refused at every start.
  - **A chip token with no key slot must not count as a chip key.** A cut while a key is being removed can leave one (**Ran**, reviewer: `cryptsetup luksKillSlot` leaves the token). `diskStartupAction` and the master-key change count tokens today. `a chip token without a slot is not a chip key`.
- [ ] **B3. Make the copy.** New `scripts/box/system/copy.sh` and `update.mjs`, steps 1 to 6. `a package that fails leaves the running system and deletes the copy`; `no internet is reported as a download failure`; `refuses without enough free space`; `refuses while a Waitron upgrade waits`; `refuses a date older than the system's`; `the copy's package sources name the date and rank the ordinary servers below it` (emulator case 1 shows the real choice); `an update without a new kernel uses the running system's`; `the start-up image is built for the copy's kernel, not the running one`; `writes the copy's own start.cfg`.
- [ ] **B4. Try, accept, return.** New `trial.mjs` and `deploy/box/waitron-system-trial.service`; `unlock.sh`; `build.sh`. `a trial with a failing mount returns` (the service's start-up order, run in systemd in a container); `accepts only when every check that passed before passes again`; `a check that already failed before does not fail the trial`; `changes the start notes in place` (same file, same length: a rename is what GRUB does not see); `recreates a damaged once.env`; `a usual.env that is damaged or names an unknown system is not a trial, so a refused disk asks for the master key`; `a system started because the usual one does not load is not a trial, so a refused disk asks for the master key`; `the usual system blanks a once.env that the menu could not`; `the old system reports the trial's reason`; `a refused disk on a trial restarts and never asks for the master key`; and its opposite, `a refused disk on the usual system still asks for the master key`.
  - **A Wi-Fi change made during a trial that then fails** is saved only in the copy, so the old system comes back without it. Step 7 copies settings the other way, before the restart. Recommended: refuse Wi-Fi changes while a trial is open, at most ten minutes. `a Wi-Fi change is refused during a trial`.
- [ ] **B5. The verb.** The Box status button runs it through the host service. `deploy/waitron.sh`: `update-system <date>`, `update-system back`, a line in `status`, refusals during a trial, and the new files in `fetch_upgrade_driver` and `install_upgrade_driver` (a file missing there never reaches a box). `scripts/waitron-sh.test.mjs`.
- [ ] **B6. The emulator cases** in `run.mjs` and a new `bench/box-installer/system-update.mjs`, each on a box holding one sale:
  1. Update to a newer date: accepted, and the sale and its fiscal record are unchanged.
  2. Waitron stopped in the copy: back on the old system within the limit, with the reason.
  3. Power cut during step 4, and again while the trial runs: old system both times.
  4. A copy with a wrong key; a copy with a disk part that does not mount; a copy without its kernel: old system each time, no question for the master key.
  5. Upgrade Waitron after an accepted update, the upgrade also changing one host script, then `back`: the old system has that script, and runs today's Waitron. **This is the proof the approved page asks for.**
- [ ] **B7. Docs.** `deploy/README.md` (the command and what each message means), B3 design §8 and §14, `docs/backlog/box.md`, `docs/backlog.md`.

## Rehearsal without a real box

`bench/box-installer` starts a whole installed box in an emulated PC with an emulated security chip and saved firmware settings. It can cut the power, and it already does this for Waitron upgrades (Read: `run.mjs`, `upgrade.mjs`). It lacks the second system and the cases above. It cannot show a real machine's firmware, real speed, or a real restart timer.

## What is proven, and what is not

| | |
| --- | --- |
| **Ran** | With the present menu: start once and return, either system as the usual one, every bad note above, a disk that refuses writes, a missing kernel. With Debian's real files, in an emulated PC |
| **Ran**, with the first menu | A real power cut during a trial; the key worked out for a system that then really started; two keys on one disk. Not run again with the present menu |
| **Ran** | Packages of a chosen date |
| **Ran** | The whole Lenovo evening from its USB stick, twice: both passes each time, a working timer, and with an emulated chip and Secure Boot on, a start exactly as worked out |
| **Read only** | Everything about our own scripts: line numbers above are from `origin/main` at `598c579f1e` |
| **Not proven** | Any real machine: its firmware, chip, restart timer, and a disk that loses its last writes at a real power cut (killing the emulator does not). A whole Waitron box through this command. An old system running a newer Waitron (B6 case 5). How long steps 3 to 5 take while a restaurant sells. That 6 GB is enough |

## What the Lenovo decides

Both pull requests can be built without it. Three facts need a real machine before the command is offered on one: that GRUB can write its note through real firmware, that a real chip's record can be replayed, and whether the restart timer works (if so, one line, `RuntimeWatchdogSec=`, joins PR B). **Recommended:** we check all three over the network on the Debian already on the Lenovo, with a few restarts and nothing erased (Assumed possible; needs the owner's go). The erasing trial he approved belonged to the machine's own "start this once" note, which this plan no longer uses. Both are in `~/waitron-campaign/a2412-lenovo-trial.md`.

After PR B, one update on a real box installed from the stick, with the plug pulled twice, is still needed before the first restaurant.

## Land-check

### PR A: Room for two systems on the disk

Tests are 200-400, not the 70-190 first planned, because the disk start's refusals for two chip keys each have a case, and so does each bad note the start menu can meet.

```
Land-check:
product: 80-190
tests: 200-400
files:
- scripts/box/disk-start.mjs
- scripts/box/disk-start.test.mjs
- scripts/box/recipe-setup.mjs
- scripts/box/recipe-setup.test.mjs
- scripts/box/installed-start.test.mjs
- deploy/box/install-dev.sh
- deploy/box/firmware-image.sh
- deploy/box/mkosi.conf
- deploy/box/build.sh
- deploy/box/waitron-disk-start.service
- deploy/box/waitron-disk-ready.service
- deploy/third-party/README.md
- deploy/README.md
- bench/box-installer/run.mjs
- bench/box-installer/README.md
- docs/superpowers/specs/2026-10-21-b3-usb-installer-design.md
- docs/superpowers/plans/2026-12-26-a-a2412-one-command-update.md
- docs/superpowers/plans/2026-10-26-b3-usb-installer.md
- docs/backlog/box.md
- docs/backlog.md
```

### PR B: The command

```
Land-check:
product: 700-1250
tests: 420-850
files:
- scripts/box/system/*
- scripts/box/disk-start.mjs
- scripts/box/disk-start.test.mjs
- scripts/box/installed-start.test.mjs
- scripts/box/upgrade-rehearsal.test.mjs
- scripts/waitron-sh.test.mjs
- deploy/waitron.sh
- deploy/README.md
- deploy/box/build.sh
- deploy/box/mkosi.conf
- deploy/box/waitron-system-trial.service
- deploy/box/dracut/95waitron/unlock.sh
- deploy/box/dracut/95waitron/module-setup.sh
- bench/box-installer/run.mjs
- bench/box-installer/system-update.mjs
- bench/box-installer/README.md
- docs/superpowers/specs/2026-10-21-b3-usb-installer-design.md
- docs/superpowers/plans/2026-12-26-a-a2412-one-command-update.md
- docs/backlog/box.md
- docs/backlog.md
```

## Questions for the owner

For the design, none. With the owner now: for the Lenovo, the check that erases nothing, or the trial that erases it. Answered by the watcher (2026-12-26 19:05): a Box status button, not a login; lane K builds the installer for real machines (B3-REAL) before PR B.
