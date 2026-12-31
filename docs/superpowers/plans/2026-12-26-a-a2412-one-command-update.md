# Lane A · A2412 · Pull request 3 · Update a copy, try it, go back

Approved page: `~/waitron-campaign/a2412-plan.md`; its tests: `a2412-evidence.md` (E1 to E17). The screen: `~/waitron-campaign-p/designs/a2412/design.md` and `builder-notes.md`, lane P's drawing. **The owner approved the drawing on 26 December 2026, 22:38, "plus the 14 day alert".** Managers may press the button too. Facts here are marked **Ran**, **Read** or **Assumed**.

## Reuse search

`git grep` for `rootfs`, `tpm2`, `pcr`, `BootNext`, `flock`, `upgrade.lock`, `snapshot`, `grub`, `initrd`, `dracut`, `password` and `ssh`, in `deploy/`, `scripts/` and `bench/`; for `upgrade.status`, `storage.list`, `askHost`, `lastOfferedUpgrade`, `box_status.restart` and `PartId`, in `deploy/`, `scripts/` and `apps/`.

| Piece | Verdict |
| --- | --- |
| `deploy/box/install-dev.sh`, `firmware-image.sh`, `build.sh` | **Extended.** The disk layout and start files change here |
| `deploy/box/mkosi.conf` | **Changed in PR A:** it names `grub-common`, the package that holds `grub-editenv`, instead of `grub-efi-amd64-bin`, whose own files nothing uses any more. The signed start files are only copied, so `apt` on a box never touches them. **PR B2 adds `apt`:** the built system has `dpkg` but no `apt-get` (**Ran**, 26 December: listed `usr/bin` of the built system) |
| `scripts/box/disk-start.mjs` | **Extended.** Same key, same registers (5, 7, 8, 9, 15); it accepts one chip key per system. PR B1 follows `changeDiskMasterSlot` there, which writes down what it will change before it changes a key |
| `scripts/box/disk-recovery-key.mjs` | **Used** to add the second chip key |
| `deploy/box/dracut/95waitron/unlock.sh` | **Extended** by one case: a trial never waits for the master key |
| `deploy/waitron.sh`: `refuse_pending_upgrade`, `apt_get`, driver and module lists | **Used and extended.** Same lock, no new command. The copy's script takes `apt_get`'s tries, limits and switches; it cannot call it, because `waitron.sh` runs a command as soon as it is read |
| `scripts/box/upgrades/*` (A950) | **Not used** beyond that lock and `writeFileDurable`, for the state file. It copies the venue's data so it can put it back; this update must never touch that data. Its quiet check refuses pairs and open bills: the night update's matter, since here a person says yes |
| `scripts/box/release-list.mjs`, the signed release file | **Not changed.** Why: "The tested date" |
| `scripts/box/installer-return.mjs` | **Not used.** It sets the machine's "start this once" note. We keep the note on our own disk instead (below) |
| `bench/box-installer/run.mjs`, `upgrade.mjs` | **Extended** with the cases in PR B2 |
| Debian's `apt`, `dracut`, signed `shim` and GRUB, `grub-editenv` | **Used** as they are, except that `grub-editenv` only creates the notes (why: below) |
| The box's host service: `waitron-box.sh`, `scripts/box/host-protocol.mjs` | **Extended** by three requests, sent on to a module as the USB drive requests are (`waitron-box.sh:369-383`) |
| Server: `box-host-client.ts`, `askHost` in `box-host-api.ts`, `box-health.ts` | **Extended.** Same route pattern, permission and error codes; one more optional member in `GET /api/box/health`, as `lastOfferedUpgrade` is |
| Dashboard: Box status's rows, Restart the box's window, its "restarting" and "Can't reach the box." sentences | **Used.** PR C lists them by file |
| Automatic upgrades' window | **Not used** here. It holds the hours and the switch, which the night update will use |

## Read this first

1. **No restaurant can use it when it lands, because no box can be installed from the USB stick yet.** The installer refuses every machine except our emulator (Read: `install-dev.sh:5`). The installer for real machines (B3-REAL), now with lane K, must lift that.
2. **A tested date reaches a box only inside a Waitron release, and no release is published yet.** Nobody can log in to a box from the stick, but it installs a signed offer by itself at night (A950, #7431; Read: `waitron-upgrade.service` runs `install-offered-upgrade`). `docs/backlog/box.md` says what must be rehearsed before the first version is published.
3. **The stick for the first restaurant must contain PR B2.** An older box has no `apt`, and its `unlock.sh` knows no trial. No Waitron upgrade renews that script, so such a box must be installed again.
4. **A button on Box status starts the update, not a login at the box** (watcher, 2026-12-26 19:05). A manager or an administrator may press it, as with Restart the box: both hold `system.manage` (Read: `permissions.ts:23`).
5. **One mechanism differs from the approved page. What it does for the owner does not.** The page has the box tell the *machine* "start the copy, once". Instead, Debian's own signed start program keeps that note in a small file on our disk. It works on machines that ignore their start order (P48), and the box always knows whether it is on trial (E17). On the Lenovo, Debian's own menu has since kept and wiped such a note ("What the Lenovo showed").

## What works when it lands

After PR B2, only our emulator can run an update: its rehearsal starts the box's own script. After PR C, on a box installed from the stick, a manager or administrator presses **Prepare update** on Box status, and later **Update and restart**. The box returns to its old system by itself if the new one fails. The nine pictures and all the words are in lane P's two files; this plan does not repeat them.

## How the box is laid out

- Two system parts, `@rootfs-a` and `@rootfs-b`, on the encrypted disk. One runs; the other is the copy or the old one. Sales data, Docker's store, logs and host state are already on parts of their own.
- **A new shared part, `@opt`, mounted at `/opt`.** It holds Waitron's version setting, its upgrade folder and lock, and the box's Node, at today's paths. The copy leaves it out by itself, because a btrfs copy stops at another part. So an old system reads today's version setting.
- `/boot/a` and `/boot/b` each hold one `vmlinuz`, one `initrd.img` (the start-up image) and one `start.cfg` (that system's kernel options). Only the update writes them. Today an ordinary package can rewrite the start-up image and break the disk key (E7); that ends.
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

**What "on trial" means.** The running system is not the one in `usual.env`. That still holds for an ordinary trial, and when `once.env` could not be blanked: the usual system runs, so it is not on trial. PR B2 must handle three cases:

- **The note could not be blanked.** The usual system runs while `once.env` still names the copy. **Ran:** once the disk accepted writes again, the next start was the trial. So the usual system blanks `once.env` itself before it calls the trial failed.
- **`usual.env` does not hold `a` or `b`.** System `a` runs, or `b` if `a` has no start files, and the box counts as *not* on trial, so it can still ask for the master key.
- **The usual system does not load.** The other one runs while `usual.env` names the first, which looks like a trial but is not one. A box that took it for a trial would restart for ever instead of asking for the master key. So comparing with `usual.env` is not enough: `unlock.sh` also needs a mark on the boot part that says which system is on trial, written before `once.env` and removed when the trial ends.

`usual.env` decides who won: if the running system is the one the open trial names and is also the usual one, the update was accepted; otherwise it failed.

**How the notes must be written.** GRUB ignores the disk's journal (Read: `grub-core/fs/ext2.c`, "they will ignore the journal"). **Ran:** after a new file, `fsync` and rename, a reader without the journal still saw the *old* note; so it did after `grub-editenv set` with `fsync`. Written in place, 1,024 bytes over the same block, then `fsync`, it saw the new one. So the box always writes the whole note in place, which also replaces a damaged one. After copying the start files it runs `fsfreeze -f /boot; fsfreeze -u /boot`, which empties the journal, before it sets `once.env`.

## The steps on the box

Prepare update runs steps 1 to 6, and Update and restart runs step 7, each in a systemd service. So neither stops when Waitron restarts, or when a request's 14 seconds are over. A step that fails before the restart deletes the copy, records what failed, and leaves the running system as it was. The screen shows steps 2 to 6 as 1 to 4: copy; fetch; install and start-up files; disk key.

| Step | Command | What can go wrong | What the box does |
| --- | --- | --- | --- |
| 1. Check | `flock` on `/opt/waitron.upgrade.lock`, held until step 6 ends; no Waitron upgrade waiting; no trial open, by its record or its mark; the date is later than `/etc/waitron-system`; the chip opened the disk at this start; `df` shows 6 GB free (Assumed enough; the emulator run read it only between steps). Then write `usual.env` with the running system, before step 2 removes the other one | Not enough space, or something else running | Records which, stops. Another holder of the lock: records `busy`, if the request had recorded "preparing". An open trial: stops and records nothing |
| 2. Copy | Delete the old spare system and its boot folder, then `btrfs subvolume snapshot /@rootfs-a /@rootfs-b` | Power cut | The running system starts, and the next run deletes the half copy |
| 3. Fetch | In the copy: sources for that date, then `apt-get update` and `apt-get -y --download-only dist-upgrade`, bounded as `apt_get` is: three tries, 5 minutes for the lists, 30 for the packages | No internet, or Debian's store of past versions is down | Records `fetch`, stops |
| 4. Install | `apt-get -y dist-upgrade` without internet and with `--force-confold`, so a changed settings file never stops on a question; `dpkg --audit`, `apt-get -y autoremove` | A package fails, or hangs (30 minute limit) | The package's name goes to the log. Stops |
| 5. Start-up files | One `dracut --force --no-hostonly` that names the copy's newest kernel version, as `build.sh` does (without it, dracut builds for the running kernel); if the copy installed no kernel, use the running system's. Then copy the newest kernel and image to `/boot/b`, write `/boot/b/start.cfg` with the copy's own options, and empty the journal; change the system name in the copy's `fstab`; write the date in its `/etc/waitron-system`; put the scripts that made the copy in its `/usr/local/lib/waitron/box` | Boot part full | Stops |
| 6. Disk key | Work out registers 8 and 9 for the copy, add its chip key | This start cannot be reproduced from its own record | Stops. No weaker key is made. After a power cut in a key change, the next start removes a half-done key and keeps a finished one: "The disk key". The copy is not ready either way |
| 7. Restart | Take the lock again. Read for up to a minute which checks pass, and refuse unless Waitron's container and its `/health` do, which changes only the record. Then what can fail: write `usual.env` with the running system, which repairs a damaged one; copy Wi-Fi and Bluetooth settings again, because days may have passed. Then the trial's mark; `once.env` holds `once=b`; `sync`; `systemctl reboot` | A command fails | Clears `once.env`, records the failure, removes the mark |
| | | Power cut | Before `once.env`: old system. After it: the trial runs |
| 8. Trial | `waitron-system-trial.service`, ten minutes | Does not start; or starts, but Waitron does not | Restarts into the old system (below) |
| 9. Accept | `usual.env` holds `usual=b`, written in place, then close the trial's record and remove its mark | Power cut | Before it: the old system. After it: the new one, even if the record still says "trial". Never neither: the change sits in one disk sector |

**The copy's changes happen behind a wall:** `unshare --mount --pid --fork chroot`, with its own `/proc` and `/dev`, no `/sys`, no real `/boot`, `/opt` or sales data, and a `policy-rc.d` that starts no service. It runs under `nice` and `ionice`. `INITRD=No` stops packages building start-up images; step 5 builds one.

**The trial checks** the chip opened the disk, each kind of network that had an address (cable, Wi-Fi) has one again, the clock is synchronised, Docker answers, and Waitron's `/health` answers with the same containers as before. It checks only what passed on the old system just before the restart, so an internet fault that was already there does not fail a good update. Waitron's container and its `/health` must have passed: otherwise a copy in which Waitron never starts would be accepted.

**Going back:**

- The copy does not start: `panic=30` restarts it after a crash. For a disk the chip will not open, `unlock.sh` compares `rd.waitron.system` with `usual.env` and the trial's mark (above) and, on a trial, restarts instead of asking for the master key. A complete freeze needs the power button, as the approved page says.
- It starts but a check fails, or a disk part does not mount: `unlock.sh` writes `/run/waitron-trial` when this is a trial, and the service has `ConditionPathExists=/run/waitron-trial`, `DefaultDependencies=no`, `IgnoreOnIsolate=yes`, `WantedBy=sysinit.target`, `TimeoutStartSec=600` and `FailureAction=reboot-force`. **Ran** (reader): an ordinary service never started after a failed mount, and the box stayed in emergency mode; this one restarted it, and without the marker left the box alone.
- **The trial's script is on the system part,** in `/usr/local/lib/waitron/box`, where the copy step puts it, and runs with Debian's own `/usr/bin/node`, as the disk check does. A Waitron upgrade renews the set in `/opt/waitron-host/box/system-update`; every copy gets that set, so the same version writes and reads the record. It starts before `/opt` is there, so it waits for `/opt` itself, inside its ten minutes.
- The old system then starts with the trial's mark still on the boot part. A small service, `waitron-system-settle.service`, runs from that set in `/opt` at every start except a trial's. When there is a mark or the record says "trial", it blanks `once.env`, sees from `usual.env` who won (above), records the result and the reason unless the record is already closed, and removes the mark last.

**Left out on purpose.**

- **Going back later, by hand.** No person was found who needs it (lane P). The old system stays on the disk until the next Prepare update. Without this, a system that is weeks old starts only when the menu falls back, because `usual.env` or the usual system's start files are damaged. The approved page asks us to prove that such a system runs today's Waitron, so the rehearsal still proves it (B2.5, case 5), without product code.
- **A command in `waitron.sh`.** Nobody can reach one.
- **Docker** stays at its version: its package source is set aside in the copy. See the backlog. **2026-12-29:** replaced by [how a box updates Docker](2026-12-29-a-a2412-docker.md): the update also installs the Docker versions we tested.
- **New start-up scripts.** The copy keeps the running system's own (`95waitron`), and no Waitron upgrade renews them either (Read: `deploy/waitron.sh:1158-1194`). Nor does one renew the units of the trial and settle services. The first release that must change any of them on a box in use adds one copy step here.
- **A box that restarts for ever.** If the trial's mark is still there and the usual system's start files no longer load, each start is taken for a trial and never asks for the master key.
- **A Wi-Fi change made in the ten minutes of a trial that then fails** is lost with the copy.
- The start program does not change. No watchdog setting: the Lenovo's timer did not restart it. No Debian 14: this stays on 13 until 14 exists and Docker supports it.

## The tested date

**Each Waitron release carries it, and nobody types it** (watcher, 19:24).

- **Where:** one line in a new file, `scripts/box/system/tested-date.mjs`, built into the server as `host-protocol.mjs` is today (Read: `box-host-client.ts`). So the box always reads the date of the Waitron it *runs*, also after a Waitron upgrade went back. A file beside the host's scripts would be wrong then: they are renewed before the upgrade is tried, and stay (Read: `deploy/waitron.sh:1267` and `:1288`).
- **Who sets it:** an ordinary pull request, about once a month, for a day that is over, after the emulator has updated a box to that date.
- **The owner's approval:** `pnpm release prepare` prints `Box system: Debian fixes up to 25 December 2026` above "Type yes to sign" (`waitron-release.mjs:96-97`), so that yes covers it.
- **How a box knows a newer one exists:** the running system's own date is in `/etc/waitron-system`. The stick's recipe writes the day *before* it was built; step 5 writes the new one. A later tested date means an update. No network check. Waitron is upgraded first, then the system.
- **The signed file with the date and a list of versions, on the approved page, is not needed.** The release's file, signer and checks stay as they are. Debian signs its own lists and packages, and the date fixes the versions.
- **A serious hole:** change the date, rehearse, publish a release with the owner's yes. Boxes with automatic installation on take it the next night. Then managers and administrators get an alert, and somebody must press the button.

The box writes two package sources into the copy: Debian's ordinary servers, and `https://snapshot.debian.org/archive/debian/<date>T235959Z` with its security part, `Check-Valid-Until: no`. The ordinary servers have priority -1, so `apt` *chooses* only versions of that date but *downloads* a file from whichever server has it.

- The end of the day, because the screen says "up to". **Ran:** for 20 December, `T000000Z` and `T235959Z` give two different security lists, and both answer over https.
- Debian's own signatures are checked on both lists, as always. Nothing is trusted because of the address.
- **Ran** (container, date 20261210, `T000000Z`): the kernel, browser and everything else came at that date's version. 231 files, 342 MB: 228 from the ordinary servers, 3 from the store. It needs `ca-certificates`, which the box has.

## From the button to the box

| Request to the host service | Who | What it does |
| --- | --- | --- |
| `system.read` | person, server | Answers with the running system's date, the state, step, date and reason. "Not supported" without two systems |
| `system.prepare {date}` | person | Refuses `busy` while either step runs or is about to, during an open trial, or while something else holds the upgrade lock. Otherwise records "preparing", starts `waitron-system-update@prepare.service` with `--no-block` and answers at once, because a request is stopped after 14 seconds (Read: `waitron-box.sh:345-351`). The other refusals of step 1 arrive as a state, like a failed download |
| `system.restart {date}` | person | Refuses `busy` while either step runs or something else holds the upgrade lock, as a running Waitron upgrade does. Refuses if a Waitron upgrade waits, if Waitron's container or its `/health` does not answer, or if the copy is not of that date. Otherwise starts step 7 the same way and answers |

- **Permission:** `system.manage` (managers and administrators), checked by the server and named in the protocol's table, as for the network requests. The server sends its own tested date; the browser sends none. (31 December 2026: `system.prepare` and `system.restart` also accept the server, see [the spare's plan](2026-12-30-a-a2412-spare.md).)
- **State:** `/opt/waitron.system-update.json`, on the shared part. So a reload, another browser, a restart of Waitron and both systems see the same. A failed preparation's reason is `space`, `upgrade_pending`, `date`, `chip`, `check` or the step's own name: `copy`, `fetch`, `install` or `key`. An error whose own word the protocol does not know is recorded as the step's name. A failed step 7 gives `restart`; a failed trial, the first part of the check's name, or `start`. The service reads the date from `/run/waitron-system-date`, which the request writes first. "Preparing" while its service is not running counts as "available": the box was cut short. A step 7 that fails before the restart shows as a failed preparation, and the copy must be prepared again. If a service refuses after the request was accepted, it records that as failed too, with `busy`, `upgrade_pending`, `not_running` or no reason, but only while the record is still the one that request left. It never writes "ready" back: a Waitron upgrade may have deleted the record because the copy is then out of date.
- **Server:** a new `apps/server/src/box-system.ts`, because `boot.ts` is 9 lines under its cap (**Ran**: 4,613 of 4,622). `GET /api/box/health` gains an optional `system` member; `POST /api/box/system/prepare` and `POST /api/box/system/restart` use `askHost`. The server compares the dates and works out the end of "Updated" in venue time. There is no member on a spare or without two systems, so there is no row.
- **Refusals:** `box_host.*` as today, plus one new code, `box_system.upgrade_pending`, with lane P's sentence. A copy of another date is the general failure, and the page reads again.
- **After the restart** Waitron starts as after Restart the box: an ordinary stop writes the same mark (Read: `run-server.ts:87-121`). A trial that ends by force may raise today's alert for an unexpected stop.

**When a prepared copy goes stale:** a checked Waitron upgrade deletes the state file before it renews its host scripts (one line in `cmd_checked_install`), and a newer tested date no longer matches the copy's. Both show "Update available" again, and Prepare starts from the beginning.

## The disk key

The chip opens the disk only if the start looks exactly as recorded. The box works the copy's key out beforehand:

1. It reads this start's own record (`/sys/kernel/security/tpm0/binary_bios_measurements`) and replays registers 8 and 9 from the files and commands. The result must equal the chip's real registers. If not, it stops at step 6.
2. It replays again with the copy's kernel, start-up image, `start.cfg` and name. `start.cfg` counts twice: the file itself, and each command in it. Registers 5 and 7 stay as they are. Register 15 is given as zeros, the value the start finds: `unlock.sh` changes it once the disk is open.
3. It adds that as a second chip key. Two entries are easy to miss, because Linux itself adds them to register 9: a hash of its command line as two-byte text (UTF-16, starting `BOOT_IMAGE=`), and a hash of the start-up image.

**Ran**, with Debian's real signed start program: the replay of the running start equalled the chip's registers 8 and 9. The values worked out for the second system equalled its real ones when it then started. With both keys on one test disk, each system opened it, before and after the power cuts. Refused, as it should be: the second system with a changed start-up image, and any opening after the closing step (register 15).

**Two chip keys are the normal state**, one per system. As built in PR B1, one call wipes the other system's key and adds the new one, in step 6. So step 2 deletes the old spare system but leaves its key, which opens nothing without that system's exact start files.

**A power cut half-way through either would leave a box that restarts for ever.** `systemd-cryptenroll` writes the key's slot, then its token (Read: its source, version 257). The box wipes the old key in the same order, with `cryptsetup`. The disk check refuses both half-done states (**Ran**), and `waitron-disk-start.service` then restarts the box, every time. So PR B1 does this:

- **Before a change, the box writes down** the slots that *stay*, in a token of its own in the disk's header, beside the keys. The note goes last. The wiped slot is not among them, because `systemd-cryptenroll` may give its number to the new key (**Ran**), and a list with it would hide the half-done one. It cannot reserve a number, as the master key's code does: `systemd-cryptenroll` picks the slot itself. The running system's key is the one whose stored policy hash fits the registers of this start; exactly one must fit.
- **At the next start, before the disk check,** the box removes the half-done key: a slot without a token that is not on the list, or a token without its slot. It acts only on what one cut-off change can leave: with two such halves it removes nothing. If the repair fails, the disk check judges the disk as it is.
- **This never weakens the start.** It runs only when the chip opened the disk. It never touches the running system's key, the installer's slot or a master-key slot, and adds no key. If the chip refused as well, the start is refused as today, even with the master key.
- A key change holds the lock that a master-key change holds (`tag.lock`), so the two never change the disk's key list together. The repair takes no lock: the host service that takes it for a master key starts only after the disk check (Read: the unit files).

**The weaker fallback on the approved page is not built.** If the key turns out wrong on real hardware, the box returns to the old system. We would then ask the owner first, as promised.

**After a start with the master key,** Prepare update refuses, because the copy's key is worked out from a start the chip accepted. `/run/waitron-disk-opened` says which it was, and is written new at each start (Read: `unlock.sh`).

- **What clears it: the next start at which the chip opens the disk.** The chip's key is still there after a master-key start, so if the cause has gone, this happens by itself. Restart the box restarts only Waitron; Shut down this box and then the power button gives a real start. No code and no new screen.
- **What does not clear:** a lasting change, such as new firmware or changed Secure Boot settings. Then every start needs the master key, and that box gets no system updates. Nothing makes a new chip key for the running system today (Read: `disk-start.mjs:54-80`, `:245-275`). That gap is older than this plan. See Questions.

## What must never run together

- One lock, `/opt/waitron.upgrade.lock`, for preparing, for the restart step, a Waitron upgrade, `reset` and `restore`. It is on the shared part, so both systems see it.
- The lock ends at a restart, so an open trial also counts: `waitron.sh` refuses an upgrade or a reset while `waitron.system-update.json` says "trial"; preparing and restarting refuse while a Waitron upgrade waits for "restore" or "keep".
- The trial and settle services do **not** take the lock: Docker and Waitron need `upgrade-restart.sh` to start, and it refuses while another process holds it (**Ran**, reader: exit 75). The open trial already refuses the others.
- **Waitron upgrades install no Debian package on such a box.** `ensure_bluez`, `ensure_realtek_firmware` and `ensure_host_node_libraries` do nothing today because there is no `apt-get`. PR B2 brings it, so they must stop at `/etc/waitron-system`. Otherwise each upgrade would fetch package lists, and might install `firmware-realtek`, on the *running* system.
- Restart the box and Shut down this box are greyed while the box checks itself (lane P).

## Tasks

Four pull requests. Each leaves main working. B2 and C also wait for lane K's changes to the same installer: K1, then pieces 2 and 3 of B3-REAL (watcher, 22:27).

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
- [ ] **A3, the runs.** Run on 27 December 2026 in the emulated PC, on an image built from `39d3556639`, this branch's product code before its last rebases and before two longer time limits in `build.sh`. `installed-setup`, `installed-refusals`, `existing-stick`, `installed-usb-drive` and `upgrade-manual` passed. `upgrade-power-cut` has not passed. A cut while copying, the held upgrade and going back by hand all went right. After a second cut, while the old data was being put back, `waitron-upgrade-recovery.service` refused with "paired upgrades are not available" and Docker did not start. The refusal comes from the upgrade's own check for a second box (`scripts/box/upgrades/host.mjs`), which this pull request does not change; the cure is a pull request of its own, `fix/a-a950-restore-after-power-cut`. *27 December, later: with that cure, `upgrade-power-cut` passed.*
  - As built: the rig waits longer, because an emulated PC is slow. Inside it only, the rig also lengthens the box's limits for one network read (3 s), for a network request (12 s) and for a whole host request (14 s). The rig's last changes (every lifted limit counted, no network checks in the USB case, two longer deadlines) have not been run in the emulator.
- [x] **A4. Docs.** Dated pointers in the B3 design (§6, §7.4, §8, §15), `bench/box-installer/README.md`, `docs/backlog/box.md`.

### PR B1: The second system's disk key · `feat/a-a2412-second-disk-key` · needs PR A

After it, nobody can do anything new. A box survives a power cut in the middle of a chip-key change; nothing changes one yet.

- [x] **B1.1. Work out the key.** New `scripts/box/system/start-record.mjs` and test, with a real recorded start from the emulator in `fixtures/`, which the gate counts as test. `refuses when the chip's register is not the record's`; `works out the other system's registers` (expected values taken from the chip after that system really started, not from our own sum); `the sum covers /boot/b/start.cfg` (a changed option changes the result); `refuses a record with an entry it does not know`; `refuses when a file changed since the start`.
- [x] **B1.2. Change the other system's key, and finish a cut-off change.** `disk-start.mjs`. `notes the slots it keeps before it changes a key`; `wipes only the key that is not the running system's`; `a slot added without its token is removed and the box starts`; `a token left without its slot is removed and the box starts`; each with and without a master key. The opposite cases: `a half-done change is refused when the master key opened the disk`; `an unknown slot that no written change explains is refused, not removed`; `the running system's key, the installer's slot and a master-key slot are never removed`.

**Guards to run:** `disk-start`, `disk-recovery-key`, `installed-start` and `host-entry` in `scripts/box/`; `scripts/deploy-image-env.test.ts`, `scripts/english-only.test.ts`.

### PR B2: The box updates a copy and tries it · `feat/a-a2412-try-a-copy` · needs PR B1

After it, our emulator can update a whole box and see it return. Nobody at a restaurant can start an update.

- [x] **B2.1. Make the copy.** New `scripts/box/system/copy.sh`, `update.mjs` and `deploy/box/waitron-system-update@.service`, steps 1 to 6; `apt` in `mkosi.conf`; `build.sh` writes `/etc/waitron-system`. `a package that fails leaves the running system and deletes the copy`; `no internet is reported as a download failure`; `refuses without enough free space`; `refuses while a Waitron upgrade waits`; `refuses a date not newer than the system's`; `refuses when the master key opened the disk`; `a new version of a changed settings file asks nothing`; `the copy's package sources name the end of the date and rank the ordinary servers below it` (emulator case 1 shows the real choice); `an update without a new kernel uses the running system's`; `the start-up image is built for the copy's kernel, not the running one`; `writes the copy's own start.cfg`; `the copy's start.cfg keeps rd.waitron.not-locked on a disk that is not locked`; `the copy's start.cfg on a locked disk never holds rd.waitron.not-locked, even when the running system's file holds it` (A2511: `/boot` is not encrypted, so somebody can add the words there, and a key sealed to a line that holds them would no longer be kept back; decide from the disk's header mark, never from that file).
- [x] **B2.2. The notes and the disk.** New `notes.mjs`, step 7 in `update.mjs`, `unlock.sh`, and the boot part's id in `start.cfg` (`install-dev.sh`), because `unlock.sh` has to read the notes before the disk opens and nothing names that part today. `a restart step that fails leaves no trial open`; `a disk that is not locked gets no chip key in the restart step` (A2511); `the restart step repairs a damaged usual.env first`; `changes the start notes in place` (same file, same length: a rename is what GRUB does not see); `refuses to restart into a copy of another date`; `a usual.env that is damaged or names an unknown system is not a trial, so a refused disk asks for the master key`; `a system started because the usual one does not load is not a trial, so a refused disk asks for the master key`; `a refused disk on a trial restarts and never asks for the master key`; and its opposite, `a refused disk on the usual system still asks for the master key`. The boot part's id changes `start.cfg`, so record both starts in `scripts/box/system/fixtures/` again.
- [x] **B2.3. The two services.** `deploy/box/waitron-system-trial.service` and `waitron-system-settle.service`, `build.sh`. `a trial with a failing mount returns` (the service's start-up order, run in systemd in a container); `a trial whose /opt is mounted late is not failed`; `accepts only when every check that passed before passes again`; `a check that already failed before does not fail the trial`; `the usual system blanks a once.env that the menu could not`; `the old system reports the trial's reason`.
- [x] **B2.4. The upgrade tool.** `deploy/waitron.sh`: carry the new files to a box (a file missing from its lists never reaches one), refuse during a trial, delete a prepared state, install no Debian package. `an upgrade during a trial is refused`; `an upgrade deletes a prepared system update before it renews the host scripts`; `a checked upgrade on a two-system box installs no Debian package on the running system`, and its opposite, `a hand-installed box still gets them`; in `deploy-image-env.test.ts`, `the image and a checked upgrade carry the same system-update files`.
- [x] **B2.5. The emulator cases.** `run.mjs` and a new `bench/box-installer/system-update.mjs`, each case on a box holding one sale:
  1. Update to a newer date: accepted, and the sale and its fiscal record are unchanged.
  2. Waitron stopped in the copy: back on the old system within the limit, with the reason.
  3. Power cut during step 4, during the key change of step 6, and while the trial runs: old system each time.
  4. A copy with a wrong key; a copy with a disk part that does not mount; a copy without its kernel: old system each time, no question for the master key.
  5. After an accepted update, upgrade to a newer Waitron that also changes a file in `/usr/local/lib/waitron`; then the rehearsal itself writes the old system into `usual.env`: the old system, with its older file, runs today's Waitron. **This is the proof the approved page asks for.**
- [x] **B2.6. Docs.** B3 design §8 and §14, `bench/box-installer/README.md`, `docs/backlog/box.md`, `docs/backlog.md`.

**Guards to run:** `installed-start`, `disk-start`, `upgrade-rehearsal` and `host-entry` in `scripts/box/`; `scripts/waitron-sh.test.mjs`, `scripts/deploy-image-env.test.ts`, `scripts/english-only.test.ts`.

**Overlap:** lane F's A2471 also changes the `95waitron` folder and `disk-start.test.mjs`. Whoever lands second runs case 4 again.

### PR C: The button on Box status · `feat/a-a2412-update-button` · needs PR B2

After it, a manager or administrator can prepare and start an update on a box installed from the stick.

**Current design for the page:** `~/waitron-campaign-p/designs/box-status-2/`, approved by the owner on 28 December 2026, 22:14. Box status now has tabs, and **Box system** is the third row of **Upgrades**, after Waitron version and Automatic upgrades. A failed or undone update has an amber dot; its other states have none. Restart the box and Shut down this box are on the **Box** tab.

**Current design for the row and its window:** lane P's nine frames `1-available` to `9-refused` in `~/waitron-campaign-p/designs/a2412/pictures/`, with `design.md` and `builder-notes.md`, 26 December 2026. **Owner's approval: 26 December 2026, 22:38**, with the two alerts of question 1 added. **As built, after lane P's read of 29 December:** while the box restarts, the grey line is "The box is restarting." and the row is not greyed; when the check begins, open Restart the box and Shut down questions close.

**Pieces used:** the row list and `PartId` in `box-status-rows.ts`; `formMessage` for the red line; `wt-dialog`, `wt-form-actions` and Stop as in `#renderRestartDialog`; `#restartAccepted`, `#restartAnswered` and `box_status.restart.done` for the restart; `wt-button` with its spinner; `formatAbsoluteDate` (`packages/shared/src/date-time.ts`) for "25 Dec 2026"; a small file of its own beside `box-shutdown-actions.ts`. **New:** none; the row and window are made of these.

- [x] **C1. The three requests.** `host-protocol.mjs`, new `scripts/box/system/system-host.mjs`, `waitron-box.sh`, and the file lists in `waitron.sh` and `build.sh`. `only a person may prepare or restart`; `a prepare request answers before the copy is made`; `a preparation whose service is gone reads as available`; `a box without two systems answers unsupported`. One emulator case: case 1 again, started through the box's socket.
- [x] **C1, the run.** That case, `system-update-asked`, passed on 29 December, with longer request limits (see "What is proven").
- [x] **C2. The date and the release.** `tested-date.mjs`, `waitron-release.mjs`, `docs/operations/release.md`. `prepare shows the box system's date before it asks for yes`; `the tested date is a real day`.
- [x] **C3. The server.** New `box-system.ts` with the routes, the date rules and the wiring; `box-host-client.ts`, `box-host-api.ts`, `box-health.ts`, `boot.ts`, `errors.ts`, `box-scripts.d.ts`. `offers an update only when the release's date is later than the system's`; `a ready copy of an older date reads as available`; `updated ends with the next venue day`; `a failed trial's reason stays until the next prepare or a newer date`; `a spare has no system member`; `a manager and an administrator may prepare and restart, a waiter may not`; `a waiting Waitron upgrade refuses the restart`. Two alerts in `upgrade-alert.ts`, for `system.manage`: `upgrade.system_available` when an update becomes available, and `upgrade.system_waiting` instead of it 14 days after the end of the tested day. That day always counts, never the day Waitron was upgraded; a release with a later tested day starts the 14 days again. Until the night update exists, the first is sent whatever **Allow automatic installation** says (watcher, 26 December 23:14); the second does the same (our choice, not asked). They go when the update is installed.
- [x] **C4. The row and its window.** New `box-system-row.ts` and test; `box-status-rows.ts`, `box-status-screen.ts` (1,338 lines, cap 1,500), `servers-api.ts`, `client.ts`. One test for each of the nine frames, and `the page that pressed shows Updating before the next read`; `Restart the box and Shut down this box are greyed while the box checks itself`; `a refusal stays in the window`; `focus goes to the row's name when the button goes`; an accessibility case.
- [x] **C4, the pictures.** Lane P compared them with the frames, both themes, at 390 and 1280, and passed the build on 29 December.
- [x] **C5. The words.** About 26 sentences, and the two alerts, in all six staff languages: English and Spanish from `builder-notes.md`, the other four from words Box status already uses (`strings.ts`, `strings/box-status.ts`, `-gl.ts`, `-eu.ts`, `codes.ts`).
- [x] **C6. The guide and docs.** One section, `{#box-system}`, in the five guide languages (there is no Basque guide), saying "Managers and Admins" as Restart the box does, and its line in `guide-content.test.ts`; `docs/backlog/box.md`. Nothing in `deploy/README.md` or `docs/backlog.md` had become untrue. When it is opened, the PR carries lane P's `Design rule change:` line.

**Guards to run:** `host-protocol`, `host-entry` in `scripts/box/`; in `scripts/`, `waitron-box-sh`, `waitron-sh`, `deploy-image-env`, `staff-catalogues`, `root-scope-consumers`, `english-only`, `shared-refusal-lines`, `product-file-size`, `guide-links` and `release/waitron-release`; in `apps/server/src/`, `read-only-exemptions`, `boot.management-origin`, `boot.mirror-surface`, `guide-content` and `guide-box-word`; in the Dashboard, `i18n/box-word`.

## Rehearsal without a real box

`bench/box-installer` starts a whole installed box in an emulated PC with an emulated security chip and saved firmware settings. It can cut the power, and it already does this for Waitron upgrades (Read: `run.mjs`, `upgrade.mjs`). PR B2 added the second system and the cases above. It cannot show a real machine's firmware, real speed, or a real restart timer.

## What is proven, and what is not

| | |
| --- | --- |
| **Ran** | With the present menu: start once and return, either system as the usual one, every bad note above, a disk that refuses writes, a missing kernel. With Debian's real files, in an emulated PC. Registers 8 and 9 worked out for the other system equalled its real ones (PR B1's recordings) |
| **Ran**, with the first menu | A real power cut during a trial; each of two systems opening one disk with its own key. Not run again with the present menu |
| **Ran** | Packages of a chosen date; the store over https, at the start and the end of a day |
| **Ran** | In an emulated PC, the whole Lenovo evening from its USB stick, twice: both passes each time, a working emulated timer, and with an emulated chip and Secure Boot on, a start exactly as worked out |
| **Ran** | 27 December, in an emulated PC: whole Waitron boxes installed and started with the new layout (PR A, "A3, the runs") |
| **Ran** | The key change and its repair with Debian's real tools, an emulated chip and a file as the disk: stopped after every command of the change and of the repair, then started or changed again. Not tried: power lost inside one `cryptsetup` command |
| **Read only** | The rest of our own scripts, the host service, the server and the Dashboard. Line numbers are from this branch at `39d3556639`; those in PR A's tasks, from `origin/main` at `598c579f1e` |
| **Ran** | 29 December, in an emulated PC: a whole Waitron box updated from `a` to `b`, kept it, then updated again to a new `a`; its sale and fiscal record were unchanged (`system-update-accept`). Free space on the system part, read after each step of the first update, fell by at most 0.44 GB; the most used inside a step was not read. It passed again the same day on the finished code of PR B2 (`ac9b851b91`), with the longer limits of the next row |
| **Ran** | 29 December, in an emulated PC, on the finished code of PR B2 (`ac9b851b91`): the box returned to its old system each time. The causes: Waitron stopped in the copy (`system-update-stopped`); a wrong key, a disk entry that does not mount, a copy without its kernel (`system-update-broken-copy`); a power cut while installing, while changing the key and during the trial (`system-update-power-cut`). An old system also ran a newer Waitron after an upgrade (`system-update-old-system`). A first run of the power-cut case stopped because the emulated disk no longer answered; the second passed. An emulated PC is slow, so in these runs a patch that is not committed made the box's own time limits three times longer (the trial's ten minutes became thirty) |
| **Ran** | 29 December, in an emulated PC, on this pull request's code at `84a879e5af`: a whole Waitron box was asked for the update through its socket, as the server does it (`system-update-asked`). It refused a restart before the copy and a second prepare, prepared, restarted, kept the update, and its sale and fiscal record were unchanged. The first run failed: a box stops a request after 14 seconds, and the restart needed 14.4 in the emulated PC, where reading the state alone took about 8. The second had that limit, and the 10 seconds of the box's own commands, three times longer, beside the limits of the row above |
| **Assumed** | The settle service ending a failed trial: unit tests only. A person pressing the button on a whole box: the server and the page have their own tests, and the case speaks to the socket without them |
| **Not proven** | That a box returns within the real ten minutes: with Waitron stopped in the copy, the return took about 25 minutes in the emulated PC. Our own menu and disk layout on a real machine, and a disk that loses its last writes at a real power cut (killing the emulator does not). How long steps 3 to 5 take while a restaurant sells. That 6 GB is enough |

## What the Lenovo showed

**Ran**, 26 December 2026, on the Debian already there (ThinkCentre M710q, firmware M1AKT4DA, Secure Boot off), over the network, with two restarts and nothing erased:

- **The start program can keep the note.** With Debian's own menu and its "start once" note, GRUB blanked the note through the real firmware, the other installed kernel started once, and the next restart brought back the usual one. This was GRUB's `save_env` on Debian's menu, not on ours, and without a power cut.
- **The real chip records a start as worked out.** Registers 8 and 9 for the other kernel were written down before the restart and were equal after it. Registers 5 and 7 did not change. After the note file was put back, all four were again the same as before the first restart.
- **Its restart timer does not work.** The timer (`iTCO_wdt`, 30 seconds) was armed and not fed for 150 seconds, and nothing happened. The machine itself was not frozen. So PR B2 gets no `RuntimeWatchdogSec=` line, and a complete freeze needs the power button.

After PR C, one update on a real box installed from the stick, with the plug pulled twice, is still needed before the first restaurant.

## Land-check

### PR A: Room for two systems on the disk

Tests are 200-440, not the 70-190 first planned, because the disk start's refusals for two chip keys each have a case, and so does each bad note the start menu can meet. The rehearsal's own repairs (27 December) added more checks to existing cases.

```
Land-check:
product: 80-190
tests: 200-440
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
- bench/box-installer/upgrade.mjs
- scripts/box/upgrade-rehearsal.test.mjs
- bench/box-installer/README.md
- docs/superpowers/specs/2026-10-21-b3-usb-installer-design.md
- docs/superpowers/plans/2026-12-26-a-a2412-one-command-update.md
- docs/superpowers/plans/2026-10-26-b3-usb-installer.md
- docs/backlog/box.md
- docs/backlog.md
```

### PR B1: The second system's disk key

Product lines, beside real counts of like files (**Ran**): the key sum 170-260 (`installer-return.mjs` 158); the key change and its repair 90-160 (`disk-recovery-key.mjs` 116).

```
Land-check:
product: 260-420
tests: 450-600
files:
- scripts/box/system/*
- scripts/box/system/fixtures/*
- scripts/box/disk-start.mjs
- scripts/box/disk-start.test.mjs
- docs/superpowers/plans/2026-12-26-a-a2412-one-command-update.md
- docs/superpowers/specs/2026-10-21-b3-usb-installer-design.md
- docs/backlog/box.md
- bench/box-installer/README.md
```

The tests' range was 250-450. The last review added cases for cuts during the repair and for headers that the repair must leave alone.

### PR B2: The box updates a copy and tries it

The copy, trial and services 340-525 (`network-change.mjs` 421, `storage-host.mjs` 224); the upgrade tool and recipe 50-85 (#4415's `waitron.sh` 69); the rehearsal, which the gate counts as product, 150-220 (`upgrade.mjs` there, 172). The build passed those figures, and the watcher raised the limits to 1,000 and 1,260 lines.

```
Land-check:
product: 540-1000
tests: 420-1260
files:
- scripts/box/system/*
- scripts/box/*.test.mjs
- scripts/box/rig-contract.mjs
- scripts/box/network-host.mjs
- scripts/box/network-manager.mjs
- scripts/waitron-sh.test.mjs
- scripts/deploy-image-env.test.ts
- deploy/waitron.sh
- deploy/README.md
- .claude/rules/ci.md
- docs/developers/ci-and-gates.md
- deploy/box/build.sh
- deploy/box/install-dev.sh
- deploy/box/mkosi.conf
- deploy/box/waitron-system-*.service
- deploy/box/dracut/95waitron/*
- bench/box-installer/*
- docs/superpowers/specs/2026-10-21-b3-usb-installer-design.md
- docs/superpowers/plans/2026-12-26-a-a2412-one-command-update.md
- docs/backlog/box.md
- docs/backlog.md
```

### PR C: The button on Box status

Product lines, beside real counts (**Ran**): the host requests, the date, the release prompt and one rehearsal case 140-240 (#4415's `host-protocol.mjs` 53 and `waitron-box.sh` 26; `name-tag-host.mjs` 101); the server 110-200 (#3972: 58 and 38; #3954: 40); the Dashboard without its words 180-280 (#3977: a window of 256, 44 around it); the words in six languages 190-240 (#5937: 218 for two languages and three features). The gate does not count the guide pages, which are Markdown. The two alerts are not in these figures.

```
Land-check:
product: 620-1150
tests: 500-1320
files:
- scripts/box/system/*
- scripts/box/host-*.mjs
- scripts/release/waitron-release*.mjs
- scripts/waitron-*.test.mjs
- scripts/deploy-image-env.test.ts
- deploy/waitron.sh
- deploy/README.md
- deploy/box/build.sh
- deploy/box/waitron-box.sh
- bench/box-installer/*
- apps/server/src/box-*
- apps/server/src/boot.ts
- apps/server/src/boot.*.test.ts
- apps/server/src/errors.ts
- apps/server/src/guide-content.test.ts
- apps/server/src/guide/*/box-status.md
- apps/server/src/upgrade-alert*.ts
- apps/dashboard/src/i18n/alert-messages.ts
- scripts/ongoing-alert-codes.test.ts
- apps/dashboard/src/api/*
- apps/dashboard/src/i18n/*.ts
- apps/dashboard/src/i18n/strings/box-status*.ts
- apps/dashboard/src/screens/box-s*
- docs/operations/release.md
- docs/superpowers/plans/2026-12-26-a-a2412-one-command-update.md
- docs/backlog/box.md
- docs/backlog.md
- apps/dashboard/src/navigation.ts
- apps/dashboard/src/widgets/alert-format*.ts
- scripts/box/rig-contract*.mjs
- scripts/changed-scope.mjs
- docs/developers/conventions-data.md
- docs/superpowers/plans/2026-12-27-a-a950-nightly-install.md
- docs/superpowers/specs/2026-10-21-b3-usb-installer-design.md
```

The sizes are the watcher's of 29 December: 1,150 product lines (13:31) and 1,320 test lines (14:41). The last seven files were added as the build and its review needed them.

## Questions

**For the owner**

1. **May the screen be built as lane P drew it?** Yes, 26 December 22:38, with two alerts for managers and administrators: when an update becomes available, and again when it has waited 14 days. Managers may press the button, as with Restart the box. The update at night comes later; it uses the hours and the switch that Automatic upgrades already has.
2. **After a repair or new firmware, may the box go back to starting by itself once somebody has typed the master key, if its own start files are unchanged?** Today it asks for the key at every start. The approved USB design says yes (`2026-10-21-b3-usb-installer-design.md`, "Changed-startup warning and limits"); a later note leaves it to him (`docs/backlog/box.md`, "Returning to unattended starts"). Recommended: yes, as a small piece of its own. It blocks nothing here.
3. **The Lenovo:** he chose the check that erases nothing (22:35). Done; results above.

**For the watcher**

4. **May B2 and C wait only for K1 and then pieces 2 and 3 of B3-REAL,** which change the same installer, and not for all of B3-REAL? Yes (watcher, 26 December 22:27). A restaurant still needs all of it.
5. **How does a new release reach a box from the stick?** By automatic installation, now on main (#7431); it must work before the first restaurant.
6. **Who updates Docker itself?** A backlog line, "before the first restaurant" (`docs/backlog/box.md`, A2412). **2026-12-29:** now [this plan](2026-12-29-a-a2412-docker.md).

A spare box is already a backlog line, "before the first restaurant with two boxes" (`docs/backlog/box.md`, A2412). (31 December 2026: a spare now does this by itself, see [its plan](2026-12-30-a-a2412-spare.md).)
