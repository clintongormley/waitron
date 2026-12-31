# Running a Waitron node

A node runs the Waitron app, the print agent and the staff tunnel companion. Practice boxes also run a local mail capture. Back up the named
Docker volumes below. During a held upgrade, also retain `/opt/waitron.upgrades` and
`/opt/waitron-host`: they hold the stopped copy and the runtime that can restore it.

**The venue's own database is a folder inside the `state` volume.** The app opens
`/var/lib/waitron/state/venue/`, which holds `venue.db`, `node.db`, their write-ahead sidecars,
Litestream's `.venue.db-litestream/` folder once the box has streamed to a bucket,
the `migrations.lock` file two migrating processes queue on, and the `venue.lock` file that refuses
a second process opening the folder with the lock, and `venue.holder.json`, which names the process
holding the folder (a killed holder leaves it behind for the next holder to overwrite). The state
folder itself holds `recovery.lock`, which serialises changes to `recovery.json`. While any of these
lock files is held a `-journal` appears beside it, and a crash can leave that behind. None of the
lock files holds data; do not delete them, because a process that finds one missing takes a new
lock beside the one still held.
`venue.db` is the venue's data; `node.db` is what this box remembers about itself (its role, its
signing key, its handover records, and on a spare the main box's address
and key). Only `venue.db`
streams to a bucket; a backup file carries both.
There is no database server in the app's path, no connection string and no database password.

| volume           | mounted at                                                               | holds                                                                                                                                                                       |
| ---------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `state`          | `/var/lib/waitron/state`                                                 | the box's identity and its database: `venue/`, `secrets.env`, `trading.env`, `backup.env`, `stream/` (Litestream's configuration and process-id file), the CA and leaf PEMs |
| `logs`           | `/var/lib/waitron/logs`                                                  | the rotating log file, and `crash-reports/`: one JSON file per process the venue watchdog killed                                                                            |
| `backups`        | `/var/lib/waitron/backups`                                               | local encrypted backup archives, when they are switched on                                                                                                                  |
| `mailpit`        | `/data`                                                                  | the Demo/development test inbox; Prepare and Live send venue mail through their own mail server or Waitron Cloud                                                            |
| `print_agent`    | `/var/lib/waitron-print-agent`                                           | the print agent's join token, saved config, and the last one or two box certificate authorities it took (`server-ca.crt`)                                                   |
| `tunnel_control` | `/var/lib/waitron/tunnel` in the app, `/control` in the tunnel companion | the staff socket, peer public key and connection configuration                                                                                                              |
| `tunnel_keys`    | `/keys` in the tunnel companion only                                     | the box's private WireGuard key                                                                                                                                             |
| `box_socket`     | `/run/waitron-box`                                                       | nothing: an empty stand-in until `waitron.sh install` names the host's socket folder in `.env`                                                                              |
| `box_drives`     | `/run/waitron-drives`, read-only                                         | nothing: an empty stand-in until `.env` names the host's USB drive folder                                                                                                   |

A box installed before the box ran its own database server was retired also carries a `waitron_db`
volume holding that old database. Nothing reads it and nothing on the box removes it, including
`reset`. Once such a box has been upgraded, `docker volume rm waitron_db` reclaims the space.

The development USB recipe writes `WAITRON_INSTALLATION_ORIGIN=usb` into its
`/opt/waitron/.env`. Compose passes it to setup, which offers Prepare, Live and
Join or recover. Hand-installed deployments leave it unset and also offer Demo.
A production setup offers Live and Join or recover. See the
[recipe rehearsal](../bench/box-installer/README.md) for the emulator check.

## Development image rehearsal

You can [build a development image, install onto a virtual disk and open setup](../bench/box-installer/README.md).
The installed-setup rehearsal checks virtual-TPM sealing, a first-start restart with Docker stopped,
then two chip-unlocked boots to Prepare’s administrator form after removing the empty password.
It independently checks the retained recovery key. Use disposable disks with no venue data.
Secure Boot on physical machines, failure and recovery screens, key sheets, update resealing and
physical-box checks remain B3 release gates. This development image carries no theft-protection claim.

## Setting up a box

Once per box, by whoever prepares it — never by the restaurant. From nothing but a fresh
Debian/Ubuntu box with internet, fetch and run one script in one line:

```bash
curl -fsSL https://raw.githubusercontent.com/clintongormley/waitron/main/deploy/waitron.sh -o waitron.sh
sudo bash waitron.sh install
```

`install` installs Docker Engine and the compose plugin if they are missing (Debian and Ubuntu only;
on anything else it says so and exits 2), except on a box installed from the USB stick, where it stops
and installs nothing, and enables the daemon at boot. It then fetches `compose.yml`
from the ref you are installing, replacing your local copy only after the download succeeds and
printing a line to say so. It removes an old `.env.example` from the box and keeps `.env`.
Read `deploy/.env.example` in the repository at the installed ref. The running image
reports its own commit below. The installer pulls the app, print agent and tunnel images from
GHCR, along with the practice inbox image from Docker Hub when enabled. It starts the box once
the images are available.

On Debian, also [turn on Debian's own fixes](#debians-fixes-on-a-box-installed-by-hand).

For a fresh development installation or a development `--reset install`, unless the copy you ran is inside a git checkout, `install` fetches
`deploy/waitron.sh` itself from the ref you are installing and compares it with the copy you ran.
When there is a `.git` in the copy's folder or a folder above it, `install` says so on stderr and
uses that copy as it is. If the fetched script differs, `install` moves it into place over the copy you ran, keeping that
copy's mode and, run as root as above, its owner and group; says so; and runs `install` again from
it with the same arguments, once — so a fix to `install`'s own steps takes effect on the install
that fetches it, with no need to download the script again by hand. If something stops it fetching,
comparing or replacing the script, it says so on stderr and carries on with the copy you ran. One
such case: systemd's `fs.protected_regular` setting (from its `50-default.conf`) stops root writing
to a file another user owns in `/tmp`, so a copy you downloaded there is not updated by
`sudo bash waitron.sh install`, which reports that it could not fetch the script; download it to
your home folder instead. Installing a ref whose
`waitron.sh` predates this step leaves the box with a copy that does not update itself; download it
again with the `curl` line above before the next install. With `--reset` (below), when `install`
fetches the ref's `waitron.sh`, finds it differs from the copy you ran, and the fetched copy predates
`--reset install`, it stops before anything on the box changes; run `waitron.sh reset`, then
`waitron.sh install <ref>`, instead. Wherever it carries on with the copy you ran, that copy does the
wipe and the install.

On a box with AppArmor switched on, `install` also
fetches the print agent's AppArmor profile from the same ref, `deploy/apparmor/waitron-print-agent`,
writes it to `/etc/apparmor.d/`, loads it, and names it in `.env` as `WAITRON_PRINT_AGENT_APPARMOR`.
Docker's own default profile keeps a container off the system bus, and the print agent reaches the
box's Bluetooth service through that bus, so under Docker's default no Bluetooth printer can appear.
If the profile does not load, `install` says so and leaves the line out, and the agent runs under
Docker's default: its USB and network printers work and Bluetooth does not. The line is never written
before the profile has loaded, because Docker refuses to start a container that names a profile the
box has not loaded. It goes in `/etc/apparmor.d/` because that is the folder the boot-time
`apparmor.service` loads profiles from. On the owner's box, 2026-09-29, a restart reloaded it:
afterwards `.env` still named the profile and `bluetoothctl list` inside the print agent still
reached the Bluetooth service.

On a host with apt and systemd where the `bluez` package (the Linux Bluetooth service) is missing,
`install` first installs it and tries to start Bluetooth; if apt cannot install it, `install` says
it is carrying on without Bluetooth and that Bluetooth printers will not be found until BlueZ is
installed.

On Debian, `install` also installs `firmware-realtek` if it is missing. That package provides
firmware for USB Bluetooth adapters such as the TP-Link UB500. If the installer warns that it
could not install the package, check your network connection and enable `non-free-firmware` in
your Debian APT sources. To add just the firmware on an existing Debian box, run `sudo apt update`
and `sudo apt install firmware-realtek` there. If the adapter was already plugged in, unplug it and
plug it back in so it can load the firmware.

On a box whose Bluetooth service runs under systemd (`bluetooth.service`), `install` also writes
`/etc/systemd/system/bluetooth.service.d/waitron-noautopair.conf`. It runs the unit's own Bluetooth
daemon command with `--noplugin=autopair` added. On the owner's box (BlueZ 5.82, 2026-09-29),
BlueZ's `autopair` plugin answered a printer's PIN request with `0000` by itself, before the PIN
the operator typed could be asked for. BlueZ's retry then went over Low Energy, which that printer
refuses, so the printer, whose PIN is 1234, never paired. With the plugin off it paired. Where the
file is in effect, the operator types the PIN for every printer, `0000` included. `install` restarts Bluetooth only when
the file changed, so installing again does not interrupt it. A box still with no `bluetooth.service` gets one line saying
so. If the file cannot be written or Bluetooth will not restart, `install`
says so, removes the file again and restarts Bluetooth without it, and carries on; the next
`install` tries again. If Bluetooth will not restart even without the file, `install` says Bluetooth
may be stopped and to run `systemctl restart bluetooth` or restart the box. It leaves alone a unit that already passes `--noplugin` or `-P`, and says
so. It also changes nothing — no file written, no reload, no restart — when another drop-in of
`bluetooth.service` sets the daemon command (`ExecStart`), or cannot be read, and names that file:
writing its own could drop that file's options. If a `waitron-noautopair.conf` from an earlier
`install` is still there, `install` leaves it in place too, says that which command Bluetooth runs
depends on both files (or may, when the other file could not be read; `systemctl cat bluetooth`
shows them), and says to delete `waitron-noautopair.conf`, then run `systemctl daemon-reload` and
`systemctl restart bluetooth`, to keep only the other file's command. To undo it, delete the file, then run `systemctl daemon-reload` and
`systemctl restart bluetooth`.

Every `install`, upgrades included, also runs `timedatectl set-ntp true` as root, with a 60-second
limit where `timeout` is installed, to ask the system to keep its clock in step with internet time, and prints one line either
way. Where that fails, or the system has no `timedatectl`, the line says that unless another time
service runs on the machine nothing keeps its clock right, and to check the clock and install a
time service such as `systemd-timesyncd`; `install` carries on. It matters because at every start a box
that files invoices takes no payment until the system reports its clock in step with internet time
(`timedatectl`'s `NTPSynchronized`, read through the box's clock service), two tills or handhelds
that are switched on and connected agree with its clock, or someone confirms it. It is also what
lets setup, restore and promotion check the time without another device on the venue's
network, and a Go live is refused without it. `install` switches synchronisation back on even where someone switched it off. So does the
running server: whenever it reads the box's clock service and finds synchronisation switched off, it
asks the clock service to switch it back on. While the server trades it reads the clock service about
once a minute, and every 15 seconds while payments wait for its time to be confirmed, so a test box whose clock is set wrong on purpose cannot keep synchronisation switched
off for long. After a try that fails, the server waits a minute before trying again, and twice as
long after each further failure in a row, up to an hour. A try that works, or a reading of
synchronisation switched on, starts that wait again at a minute. `reset` does not touch it.

Before `set-ntp true`, every `install` runs `timedatectl set-local-rtc 0` as root, with the same
limit. That configures the system to keep the hardware clock in UTC, so the kernel copies the time
into it while the system clock is synchronised. On a box whose hardware clock kept local time, such
as one that came with Windows, that install switches it to UTC, systemd attempts to copy the current
system time into it, and `install` restarts `systemd-timesyncd` if it is running, since it reads the
setting only when it starts. While the hardware clock keeps local time, `systemd-timesyncd` leaves
it alone, so a box that starts after a summer/winter change without a correction can be an hour
out. It prints one line either way, and a second if that restart fails; each failure line says what
to run as root, and `install` carries on. `reset` does not touch it.

On a host with systemd, every `install` also installs the box's clock service, which lets Waitron
set this machine's clock when a confirmed time shows it is wrong; the app's container cannot set it
itself. `install` fetches three files from the same ref and writes them as root, owned
`root:root`: `deploy/box/waitron-box.sh` to `/usr/local/lib/waitron/waitron-box.sh` (mode `0755`),
and `waitron-box.socket` and `waitron-box@.service` to `/etc/systemd/system/` (mode `0644`). The
socket, `/run/waitron-box/box.sock`, belongs to a host group `waitron-box` with number 10001, the
app's own group number in its container; `install` creates the group with
`groupadd --system --gid 10001 waitron-box` when neither that name nor that number is taken. If the
name exists with another number, or another group has the number, `install` says so and installs no
service, because that group's members could then set the clock. Then it runs
`systemctl daemon-reload` and `systemctl enable --now waitron-box.socket`, restarts the socket when
its file changed, and writes `WAITRON_BOX_SOCKET_DIR=/run/waitron-box` to `.env`, so the app's
container mounts that folder. On a host without systemd, or when a step fails, it prints one line
saying Waitron cannot set this machine's clock itself or see whether it keeps internet time, so at
every start a box that files invoices takes no payment until two tills or handhelds that are
switched on and connected agree with its clock or someone confirms it; it removes that `.env` line
and carries on.
Once the socket has started, `install` also installs the box's USB drive module: it copies
`scripts/box/storage-host.mjs` and the modules it imports from the ref into a folder of their own,
`/opt/waitron-host/box/storage/` (mode `0644`), and changes no other host module, not even the
copies of the same modules that other host code in `/opt/waitron-host/box/` imports. The new set
goes in beside the old one and replaces it in one step, so a failure part way leaves the old set
in use. Then it writes `WAITRON_BOX_DRIVES_MOUNT=/run/waitron-drives:/run/waitron-drives:ro,rslave`
to `.env`, so the app's container sees, read-only, the USB drives the host mounts under
`/run/waitron-drives`. A checked upgrade does the same. The module runs on Node.js, so `install`
does this only when the machine has it where the box's request service looks: in systemd's
service path (`/usr/local/sbin`, `/usr/local/bin`, `/usr/sbin` or `/usr/bin`), or the copy a
checked upgrade keeps in `/opt/waitron-host/node/`. Without it, `install` says so, and
running `install` again once the box is running, which is a checked upgrade, brings it. When there
is no Node.js, a step fails, or the clock service was not installed, `install` removes that `.env`
line, and the app sees no drive.
`reset` leaves the service and the group alone.

`/opt/waitron-host/node` is a link to the version `scripts/box/upgrades/bootstrap.sh` installed. When
Dependabot proposes a new Node in `deploy/Dockerfile`, `scripts/deploy-image-env.test.ts` fails until
that pull request also changes the version and its two checksum lines in `bootstrap.sh`, and the
version in `deploy/third-party/README.md`. The test does not check the checksum values: copy them from
that version's `SHASUMS256.txt`.

The service runs only when the app asks, and sets the clock only while the system says its clock is
not synchronised. To set it, it stops the running time service (such as `systemd-timesyncd` or
chrony) with `systemctl stop`, sets the clock with `timedatectl set-time`, and starts the time
service again, also when the request is killed at its 15-second limit. It never disables the time
service, so after a power cut part way through, the time service starts at the next boot as usual.
Each set it begins writes one line, naming the time asked for and the ids of who asked, to the
system journal: `journalctl -t waitron-box` shows them. When the app asks it to switch time
synchronisation back on, the service runs `timedatectl set-ntp true` and writes a `clock.sync-on`
line to the same journal. While payments wait for the box's time to be confirmed and the time
service runs unsynchronised, the app asks at most every 30 seconds for a `systemctl restart` of
it, so it tries its servers at once rather than after its own growing wait. It stops asking once someone has asked to set the time,
even if the set was refused, or has confirmed it, and the service refuses while the time service's saved clock is ahead of now. A restart
writes no `waitron-box` line.

The box has no secret it needs before it boots: the venue's databases are files in the `state`
volume that open with no password, and every other setting has a default in the image that suits a
box reached at `waitron.local`. So `.env` holds only lines `install` writes: the AppArmor line,
the clock service's line and the USB drives line above, and, for a branch or a commit, the image tags it built there. A
plain `install` on a box with neither AppArmor nor systemd writes no `deploy/.env` at all. So `install` is non-interactive
and idempotent, and running it again later to update the box does nothing destructive, apart from deleting the
images it ran before (see Updating and operating).

It finishes by printing a setup address and, where the `qrencode` program is installed, its QR code,
also shown on an attached monitor:
`http://waitron.local/setup/trust`. Open that guide on the device you will use, install this box's
connection certificate, then continue to the secure site. The guide covers common operating systems
and browsers, and walks through removing any old certificate first and fully quitting the browser.
Below that address it prints the box's own addresses at the same path, one line each, for example
`http://192.168.1.20/setup/trust`, under the words "If this venue already has a Waitron box,
waitron.local reaches that box instead. Use this box's own address:". Use one when the name does not
resolve, or when the venue already has a Waitron box. To join or recover, you do not need to install this box's certificate:
open its `https://` address (the guide's **Continue to Waitron** link), accept the browser's warning
and choose **Join or recover**. When another box answers waitron.local and this box has a
numbered address, the guide leads with that address. Otherwise, before setup, the guide warns
you not to install this certificate if the venue already uses Waitron for real sales.
The box's own addresses are the addresses of the network
connection carrying the box's default route; when there is no default route, or that connection
has no address, they are every address except loopback and those on connections whose names start
`docker`, `br-`, `veth`, `virbr`, `cni`, `flannel` or `cali`. When the box's addresses cannot be
read, nothing is printed there. The QR code always stays `http://waitron.local/setup/trust`.
On a host with apt, a first install or one with `--reset` adds `qrencode` if it is missing; if apt
cannot install it, `install` says so and carries on without the QR code. A box installed from the USB
stick does not add it, and nor does running `install` again on an existing box.

A browser may upgrade HTTP to HTTPS before the guide opens. Both listeners serve the guide and
certificate downloads at matching paths, but HTTPS can still show a certificate warning. Use the
browser's option to visit the local HTTP site if offered, or transfer the certificate from another
device that can reach the box. Opening the wizard directly also offers certificate help before you
enter setup details. Its Continue to setup and Join or recover buttons check communication with the
box, not installed trust.
Once a box has joined as a spare, its plain-HTTP listener answers only the box itself while the
server runs (the recovery page's listener still answers the network); from another device, use the
spare's `https://` address.

If an older preproduction box opens **Set up secure connection** after the certificate change, finish
repair and follow the guide on each device to remove the old certificate and install the new one.
For a preproduction pair made with the old certificates, reset and rejoin the spare after the main
box has its new certificate. Take a new backup from the updated box so backup verification can
check the new certificate chain.

On a box that already has a checkout of this repository, run the checkout's own script instead of
downloading it. Because the folder above that copy holds the checkout's `.git`, `install` uses it as
it is rather than fetching the ref's `waitron.sh`:

```bash
sudo deploy/waitron.sh install
```

An existing box uses the installer you ran for host package steps throughout its checked upgrade.
Candidate preparation uses a retained script from the fixed driver revision. An older running copy
can skip the new firmware step even when it fetches the updated retained script. Use the current
installer with the ref you intend to deploy. For numbered releases, use the retained installer at
`/opt/waitron-host/waitron.sh`. `install` defaults to `main` if you omit the ref. To add just the
firmware, use the APT commands above.

Set `WAITRON_DIR` to install somewhere other than `/opt/waitron` (that is how the script is
exercised on a developer machine without touching `/opt`).

The practice email inbox (Mailpit) runs under the `practice-inbox` compose profile. On a first
installation, `waitron.sh install` enables it when the box is not production, including one awaiting
setup. It disables and removes it when retained state says production, or when that state cannot
be read. A reset turns it on for the new setup. Other profiles in `.env` are kept, so a manual
`docker compose up -d` uses the same selection.

Changing Demo to Live leaves an already-running inbox up. Updates of existing installations keep
the inbox profile, whether you use `waitron.sh` or the USB recipe's updater. These updates do not
run the production selector.

Configure backup destinations, schedule and retention on the dashboard's **Backups** screen.
Backups previously configured in `deploy/.env` stop until you configure them there. Keep the old recovery
key from `deploy/.env` to open existing archives. The dashboard keeps its backup key in
`backup.env`; the backups it makes open with the master key in your recovery pack.

The compose project is named `waitron`. On a developer machine that is also running the repository's
dev stack (`docker-compose.yml`, started by `wa-wt`, which sets `COMPOSE_PROJECT_NAME=waitron`) the
two collide. A `docker compose up` here would then reconcile that running project, and because
`waitron.sh` passes `--remove-orphans` on every `up` and `down` it runs, it stops and removes the dev
stack's containers rather than warning about them. That dev stack declares no volume at all, and a
dev venue is a directory of SQLite files on the host rather than a container resource, so the seeded
venue is untouched and `wa-wt` brings the containers back. Pass
`COMPOSE_PROJECT_NAME=waitron-<something>` when exercising this file on such a machine; on a box the
collision cannot arise.

If HTTP is disabled, use the installer's **Secure help** address, `https://waitron.local/setup/trust`.
On a second box in a venue that already has one, use `https://` and one of this box's own addresses
at the same path.
The main listener serves this guide during setup, trading, pending adoption and boot recovery.
While the listener presents your own TLS certificate, the guide directs you to whoever installed
it. It does not offer the box's fallback CA, which cannot certify that connection.

The [staff tunnel companion](tunnel/README.md) starts with the box. Connect your Prepare box to
Cloud and use the Remote access switch under **System → Cloud services** to control its connection.

## Checked manual upgrades

Use the current `waitron.sh` on a Linux host running systemd. For an existing
venue, `sudo bash waitron.sh install <ref>` pins the old images and tries the candidate’s
database changes on a fresh copy while the current version keeps selling. A failed online
trial ends the attempt before selling stops and names the failed check.

If you keep a backup outside the box, the installer allows up to 20 minutes for the live copy
to catch up or for a fresh scheduled backup to reach S3 or Waitron Cloud. Waitron can still take
sales. The installer asks whether to proceed if the check fails, someone issues or cancels a
receipt or invoice, or Waitron adds a tax agency record while you wait. Only type `upgrade`
if you accept that you could lose those changes if the box fails. Without a terminal or confirmation within 60 seconds, the
upgrade stops. An older server that cannot answer the check also needs confirmation.

If the installer detects one of these changes after stopping Waitron, it reopens the old
version. The installer skips the check during setup before you have a venue or if the
running server reports that you have no backup outside the box.

If Waitron is already stopped, the installer cannot confirm your backup settings. It asks
you to type `upgrade` without waiting for a backup. Without a terminal, the upgrade stops.
The copy on the box cannot protect you if its disk fails.

With a spare box, install the version on the spare first. You can do that at any time, and the spare asks for no
backup, because its data is a copy of the main box's. Before it closes, the spare waits 100 seconds and looks at its main box again. It stops
with `The main box is being upgraded.` if the main box fell silent within three hours of naming the version
that the spare runs, which it does before its own upgrade, for up to an hour after its last answer. A main box that
broke in that time gives the same message. The main box installs a version by hand only once
its spare runs that version; before that it stops with `The spare box does not run this version yet.`
It stops with `The spare box has not finished updating.` when the spare runs that version but has not finished
that upgrade or an update of its own system.
It compares numbered releases only. If the other box does not answer, type `upgrade` to go on without
it. The main box may then wait for its spare before it sells. The installer looks for up to about four minutes, does not
put the old version back for this, and says `This box waits for the spare box before it sells.` A
spare that never finished joining, or Waitron being stopped or showing the recovery page on the box you upgrade,
still stops the upgrade. So does a main box whose installed version is too old to answer these questions.

Once the upgrade goes ahead, the command stops the writers and keeps
a copy of their data and configuration. It checks a disposable copy, including a real primary
cash sale with the copy told that its time is synchronised, before reopening the candidate. The
test sale never reaches the live venue.

`install` treats a box as existing when its folder holds a `compose.yml` and Docker either has the
box's state volume or cannot list volumes. The volume is `waitron_state`, or `<project>_state` when
`COMPOSE_PROJECT_NAME` is set in the environment `waitron.sh` runs in; a `COMPOSE_PROJECT_NAME` line
in the box's `.env` is not read. Where there is a `compose.yml` and no such volume, `install` says
so and installs from the beginning instead. A first start that failed can already have left the
volume, and `install` then treats the box as existing; `--reset install`, described under "Wiping
and installing in one run", does not take the upgrade path on such a box: once its production check
and confirmation pass, it wipes the box as `reset` does and installs. On a host with apt, an upgrade
installs the `libatomic1` package when it is missing, because the host runtime needs it, and, on a
host that also has systemd, the `bluez` package when it is missing, so the print agent can find
Bluetooth printers. The current installer also installs missing Realtek firmware on Debian, as
described above. On a box installed from the USB stick, an upgrade installs no Debian packages.
On a host without apt, install the library that provides `libatomic.so.1` before upgrading, and BlueZ if the
box uses Bluetooth printers.

An upgrade, by hand or offered, is refused from a Go live until the live restaurant has opened:
while the box's state folder holds a `go-live/swap.json` that does not say `"opened": true`, or one
that cannot be read.

An already-stopped app skips the online trial, so you can repair a broken version through
the same stopped-copy checks and mandatory sale. The trial copy is discarded and is never
used for Restore. A leftover trial folder from an interrupted attempt is removed on the next attempt.

On a box you’ve set up, Waitron checks that the copy holds `trading.env`, `venue.db` and
`node.db` and that both databases open before installing the new version. If this check
fails, Waitron starts the old version with the original data. Keep is unavailable.

If the final check fails on a box you’ve set up, Waitron restores the old version and its
copy automatically. This also applies if the check was interrupted or Waitron was already
stopped. If the check passes but the new version fails to open, Waitron uses the
[same comparison as an overnight upgrade](#the-overnight-timer). It keeps the new version
if Waitron was already stopped, a sale or other record changed, or it cannot compare the
databases. The comparison covers database records. Changes to separate files, such as a
certificate you replace while Waitron opens, can be lost when the copy goes back.
Once the decision is complete, you can install a later version.

Restore puts back the copied data, Compose configuration and old images. The host clock
service, USB drive module, AppArmor policy and upgrade runtime stay updated. An interrupted
restore starts again from its copy. On a configured box, Restore first checks the copy for
`trading.env`, `venue.db` and `node.db`. If a file is missing, empty or unreadable, Restore
names it and leaves Waitron closed.

Run `sudo bash waitron.sh status` to see an unfinished attempt. During setup, a failed check
leaves you the choice of `sudo bash waitron.sh restore` or `sudo bash waitron.sh keep`.
On a configured box you can choose Keep only if the installed candidate failed its checks
and the copy is no longer usable before restoration starts. Type `keep` when asked to accept the version that failed its check.
Keep still applies the usual startup checks and refuses a change of software producer.
Install and reset refuse while an attempt is pending. They also refuse while a box
installed from the USB stick is trying an updated copy of its Debian system. An offered
upgrade then waits with the reason `system-update-trial`. A checked upgrade forgets a copy
that is prepared but not yet tried, so you must prepare it again.

The USB recipe installs the script at `/opt/waitron-host/waitron.sh`. Status, Restore and
Keep use the retained host runtime and make no bootstrap downloads. For upgrades the box installs by
itself, see [The overnight timer](#the-overnight-timer).

## Updating and operating

Run `sudo bash waitron.sh status` to see any unfinished upgrade
(`upgrade: none waiting` when there is none), then the commit, requested ref, local build time and GitHub
commit link for each running Waitron image. `install` and its `update` alias print the same lines
after the box becomes healthy. Status reads the containers' image IDs, so pulling a newer tag
does not change the reported version until you replace the containers. An image without the
source labels prints `unknown — built before A490`; a service without a running container prints
`not running`. A development image without a source commit prints `development — source unknown`.
If a Docker lookup fails, the script prints `version unavailable` for that service and carries on
to the other service and the setup links.

```bash
cd /opt/waitron
sudo bash waitron.sh install                  # checked upgrade to the published main image
docker compose ps                             # all the services, with health
docker compose logs -f app                    # the server's JSON lines
```

`docker compose pull` alone installs no clock service and updates none, because only `install` does
(see Setting up a box). A box set up before the service existed has none until `waitron.sh install`
runs again, and until then Waitron cannot set its clock or see whether it keeps internet time, so at
every start a box that files invoices takes no payment until two tills or handhelds that are
switched on and connected agree with its clock or someone confirms it.

Docker restarts individual containers. `waitron-app.service` checks recovery each time it
starts, before opening the group; it does not monitor running containers. It starts at boot, and
`waitron-upgrade-interrupted.service` restarts it when an overnight upgrade fails or is cut off once
Waitron is closing, or about to. An upgrade disables the
existing containers' restart policies before recording its attempt, and restores the
Compose-declared policies when it reopens Waitron. During a checked upgrade, the new server gets its
policy back only once it has opened, or once the box decides to stay on it. `waitron-upgrade-recovery.service` runs
before Docker after a restart. If a manual command exits with an unfinished attempt, it asks
the service to recover it.

After a fresh installation or `--reset install` whose box comes up healthy, `install`
deletes each image the app, print agent and tunnel companion ran before it that Docker still holds and
no Waitron container runs now, with `docker image rm` (never forced), and prints one line for
each. A deletion Docker refuses is reported with the command to run later, and does not stop the
install. On Docker's containerd image store, the default for a fresh Docker Engine 29 install,
Docker has already deleted the old pulled image and freed its space when the container was
replaced, so nothing is printed. Not deleted: images left by upgrades before this one, the mail
capture's old images, and Docker's build cache from branch installs. `docker image prune` and
`docker builder prune` delete those by hand, and also delete what other software on the machine
left. A box that does not come up healthy keeps its old images, and `reset` deletes no image. The
`docker compose pull && docker compose up` shown above deletes nothing.

### When the app will not boot

The box serves a recovery page instead of the app, with fixed text for the restaurant. **Report a
problem** on that page, opened from another device, then **Download report**, saves a file with the error CODE, why the last
start failed and the tail of `waitron.log`. Why it failed also goes to the container's output:

```bash
cd /opt/waitron
docker compose logs app | tail -50    # the failed boot's error, its cause chain, and its stack
```

Both carry the caught error's own words — a missing column, a database file that would not open, the
counts behind `migrations.incomplete`, the migration hashes behind `provisioning.database_ahead` —
with any credentials embedded in a URL masked before it is written. A person's name, email or tax
number in an error's details is partly masked in the server's own log lines, in the saved file and in
`docker compose logs`, under the detail names Waitron lists: each word, each tax number, and
an email's part before the `@` and its domain name keep only their first and last character
around `***`, with the `@` and the ending after the last dot left whole, as in
`m***r@e***e.test`, `J***i P***g F***r` and `1***Z`; the names of things, such as a table's
label or a device's name, stay visible. The command-line tools still print an error's details on
their own terminal: the setup and credentials tools, and the restore command's venue confirmation,
which prints the venue's name and tax number on purpose so that you can type the tax number back.
The container's output also holds what happens before a start is counted, such as a start refused
for being given arguments. `docker compose logs` keeps it across the container's own restart loop,
but `docker compose up -d` on a fresh image starts a new container and the previous boot's output
goes with the old one, so read it before pulling a new image. The failed start's report is also in
`waitron.log` on the `logs` volume, which a new container keeps.

After three failed starts, the box normally tries again by itself once five minutes pass without a
page visit, report download or form submission. A numbered release does not do that for a cause that
the same version meets again at every start: `provisioning.database_ahead`,
`provisioning.schema_mismatch`, `migrations.set_missing`, `migrations.incomplete`,
`sif.producer_unset`, `sif.producer_invalid`, `sif.producer_changed` and `software_producer.invalid`.
A build without a release number, such as one that stops with `server.unreleased_build`, still tries
again after those five minutes. A version with a different release number starts at once, as does a
change between a numbered release and a build without a number, unless Waitron stopped itself while
trading (next section). The same numbered version tries once more after the machine restarts. If you corrected a setting, restart the machine or ask for a new start from the
box's terminal:

```bash
curl -k -X POST https://127.0.0.1/recovery-api/retry
```

#### When the report names `append_only.triggers_changed`

Some of the venue's records, such as its tax filings and staff clock-ins, must never be changed or
deleted. The database enforces that with a pair of triggers on each of those tables: small rules
stored in the database itself that reject every update and every delete. While a trigger is gone or
changed, the records on its table can be changed too, so Waitron checks the triggers every 10
seconds while it is trading, and stops and shows this page when one is missing or its text has
changed. A start checks them too: it first puts back any that are missing from a table that is still
there, then refuses to start if one is still missing or has changed. Find out what changed a trigger
before you go on.

The same check covers the payment rules `payments_guard_update` and `payments_no_delete`, even
when Payments is Off. These keep recorded payment facts fixed and refuse deletion; normal payment
capture still updates the row. The report uses the same missing and altered lists for these rules.

The report names the triggers in two lists: `missing`, the ones that were not there, and `altered`,
the ones whose text is not the text Waitron writes. Where they appear depends on when Waitron
noticed:

- When a start was refused, they are under "Why the last start failed", on the line that begins
  `params:`.
- When Waitron stopped while it was trading, the report
  says "Stopped while running." instead of a count of failed starts and has no "Why the last start
  failed" section. Just below "Stopped while running.", `missing` is the line that begins "Missing
  triggers:" and `altered` the line that begins "Changed triggers:", their names separated by
  commas. A list with no names has no line.

A trigger in `missing` whose table is still there needs nothing from you. When Waitron stopped while
trading and none is in `altered`, the page has **Try again**: press it, and the start
that follows puts it back and carries on trading. That start also shows a warning,
`append_only.triggers_restored`, among the dashboard's alerts until the next restart, so whoever
reads the alerts knows it happened. When a restore put the trigger back instead, the same warning
stays among the alerts until somebody marks it as handled.

A trigger in `altered` stays as it is through every start, so the page has no **Try again** and another
start alone brings you back to it. Stop the app, drop each altered trigger by name, and start the app again. The command below
prints each trigger's current text before it drops it, so keep that output for whoever investigates.
Replace `sales_append_only_update` with the names from the `altered` list, separated by spaces:

```bash
cd /opt/waitron
docker compose stop app
docker compose run --rm --entrypoint node app -e '
const { DatabaseSync } = require("node:sqlite");
const db = new DatabaseSync("/var/lib/waitron/state/venue/venue.db");
for (const name of process.argv.slice(1)) {
  if (!/^[a-z0-9_]+_append_only_(update|delete)$/.test(name) && !["payments_guard_update", "payments_no_delete"].includes(name)) throw new Error(`not a watched trigger: ${name}`);
  const row = db.prepare("select sql from sqlite_master where type = ? and name = ? collate nocase").get("trigger", name);
  console.log(row === undefined ? `${name}: not there` : `dropping: ${row.sql}`);
  db.exec(`drop trigger if exists "${name}"`);
}
db.close();
' sales_append_only_update
docker compose start app
```

The app comes back on this page, still without **Try again**, because the refusal is still recorded.
Ask for a new start from the box's terminal:

```bash
curl -k -X POST https://127.0.0.1/recovery-api/retry
```

It answers `{"ok":true}`.

That start puts the dropped triggers back, checks them, carries on trading, and shows the same dashboard warning.
Never edit rows in the database to repair it.

#### When the report names `storage.disk_full`

The box's disk is full, so Waitron cannot save anything. Every start empties `scratch/` in the
state folder, where backups, restores and setup checks keep their working copies. It leaves them
while another process holds the venue folder. If taking that lock fails for another reason, it
keeps them while the holder note shows a heartbeat less than 30 seconds old.

Every start also deletes crash reports more than a week old from `logs/crash-reports`. When the
state folder or database folder has under 256 MiB free, it deletes rotated logs except the newest
(`waitron.log.2` and later; `waitron.log` and `waitron.log.1` stay). It can also remove old backups
and release the spare file, as described below. It never deletes the database, lock files or
`recovery.json`. If `logs`, `crash-reports` or `scratch` is a symbolic link, the start skips it.

If that frees enough, the box starts as usual. If the start still cannot write, the page appears at
once, without counting the start, headed "The box's disk is full". The
report has the free space on the box's disk, read again each time you download it. A start that fails later because the disk filled is named `storage.disk_full`
as well, and deletes the same files before it records the failure.

Free space on the disk. The page has no **Try again**: the box tries by itself after five minutes in which nobody
opens the page, downloads its report or sends a form from it. To try sooner, run the `curl` command above on the box.

Before it deletes the spare file (below), a start deletes old backups when the database's folder has
under 16 MiB free and the state folder holds a `backup-room-note.json` that passes the start's
checks, among them that it was written for the `venue.db` still in place. It deletes the oldest
backups in local backup folders on the database's disk: never the newest in a folder, one taken at
or before the moment the current installation began, or one in a bucket. For a while after the box steps its own clock, it deletes
the backups made before the step last. It deletes toward 256 MiB
free or, when that is out of reach, toward the spare plus 16 MiB (24 MiB), and deletes none when
even that is out of reach. Once
the server is running it raises the same alert a backup run raises.

The box also keeps an 8 MiB spare file, `spare-space`, in the state folder. It is not venue data. Within the server, only a start deletes it:
after the clean-up above and before it reads the setup state, when the state folder or the database's folder has under 8 MiB free,
or under 16 MiB after a start that failed on a full disk. `waitron.sh reset` deletes it too. The room lets the box
take the database's locks and start normally instead of serving the full-disk page.

Deleting the spare writes a small marker beside it, `spare-space.released`. While the marker exists
the tills stay stopped, as on a full disk, also across restarts. A start with at least 24 MiB free,
the running box's free-space check (once a minute) or Box status's **Free** button writes the spare
back whole and deletes the marker, and the tills can save again. The running box writes the spare
back only while the marker exists. `waitron.sh reset` deletes the marker with the rest of the state
folder. A repair-stage start that releases the spare serves the repair page, which itself says when the
disk is full.

### Installing a release

A production box needs a numbered release that carries its declaration. To install one, run the
installer already on the box.

```bash
sudo bash /opt/waitron-host/waitron.sh install v1.2.3
```

The installer checks the release file against the two public keys retained under
`/opt/waitron-host` before downloading the release's files. The file names the commit and
identifies the app, print agent and tunnel by digest, a fingerprint of each exact image. If the box has
venue data, the checked manual upgrade uses those images for the trial and for restart. You
can reinstall the same version or move forward. An install that keeps the data refuses an
older release. For example, a box on `v1.3.0-rc.1` can move to `v1.3.0`. A confirmed reset wipes the venue and can install an older signed release with
all three image digests.
Fresh and reset installs use the retained installer's steps and keep its verifier and keys.
With the current installer, a checked upgrade to a numbered release loads the driver,
verifier and keys from the signed commit. The old and new verifiers must both accept the same
release file. If a new trust file is missing or the two verifiers disagree, the installer
keeps the installed trust and stops before applying the upgrade. If the upgrade later holds for
**Restore** or **Keep**, either choice keeps the verified driver and trust files. Restore
returns your venue to the previous app and data.

The USB recipe seeds release trust when built with both keys. Numbered releases require the verifier that reads all three image digests. If your box has an
earlier verifier, upgrade it to the published main image before you install the release. Download a new copy of
the main installer and use that copy for the first checked upgrade to main. The old retained
installer cannot seed the keys. The checked upgrade reports whether it loaded the verifier and
keys.

```bash
curl -fsSL https://raw.githubusercontent.com/clintongormley/waitron/main/deploy/waitron.sh -o waitron.sh
sudo bash ./waitron.sh install main
```

On plain Debian, first [install main](#setting-up-a-box). Then run the checked upgrade to main
as shown above. Use the retained installer for numbered releases after the upgrade.

Before installing a prerelease, refresh both the retained installer and its verifier to a
version that reads prerelease suffixes. On a production box, first install a stable release
that includes suffix support. On a test box, use the checked upgrade shown above with a
published main image that includes suffix support. Then run the retained installer with
the full tag. An older installer may treat the tag as a source reference and build an
unstamped image. A production start refuses that image with `server.unreleased_build`.

```bash
sudo bash /opt/waitron-host/waitron.sh install v1.3.0-rc.1
```

If `/opt/waitron-host/release-trust` is missing or its link is broken on a development box,
repeat the checked main upgrade to reload the verifier and keys. If an early test image
created a directory at that path, reinstall the test box with the current recipe.

If verification fails, check that the release includes `waitron-release.json` and that the
box has both public keys. A release may carry a database migration. Keep the installation on
numbered releases when the box holds production data.

### Checking the signed upgrade offer

Once you install a numbered release that includes the offer check, you can see which upgrade the
publisher is offering to this box.

```bash
sudo bash /opt/waitron-host/waitron.sh check-upgrade-offer
```

```json
{ "status": "offered", "version": "1.3.0" }
```

The check leaves the app running and installs nothing. It prints one JSON line and exits zero for
an offer or for `{"status":"none"}`. A deferred check includes a reason and exits with status 75, or
with 1 when the upgrade tool downloads the offer but then gives no answer about it. If a manual upgrade
is held, resolve it before checking again.

Once the installed image supports the Cloud check, a connected box asks Waitron Cloud about
the exact version before offering a numbered upgrade and again before installing it. A paused
release gives you `{"status":"none"}` when you check offers. An offered install defers with
`release-unavailable`. A manual install reports “Waitron Cloud has paused this release.”
The box checks each new offer, so a later fix can appear as usual.

If the box gets no answer, what happens next depends on who asked. An automatic install defers with
`release-check-unavailable` and tries again later, because nobody is there to decide whether to
install a release that may be paused. A manual check or install goes on, and prints why there was no
answer. A box with no Cloud address, or one that finds it is not connected to Waitron Cloud, has
nobody to ask, so its upgrades go on as usual. If the box has a Cloud address and its installed
version cannot run the check, an automatic install waits and you can still install by hand. The box
allows up to three seconds for Cloud and 60 seconds overall. A pause leaves your running version
alone. Reinstalling that same version, Keep and Restore skip the Cloud check. First installs and
reset installs (`--reset install`) also skip it.

The box remembers the newest verified offer, including a pause, in
`/opt/waitron.upgrade-offer.json`. Keep this file on the host so the box can reject older offers.
If the check reports `offer-state-unreadable`, it keeps deferring until it can read the file again.
Restore the latest intact copy if you have one. Otherwise, move the unreadable file aside before
checking again. The box then starts with the first verified offer it reads and loses its earlier
replay history. A fresh-identity restore or a full reset can change which rollout group matches
this box.

#### The overnight timer

Within the saved hours, a quiet box on a numbered release installs the version it
is offered. The USB recipe switches the timer on. On a box set up with `waitron.sh`, the first
[checked upgrade](#checked-manual-upgrades) switches it on; the first install does not. Read its
results in the system log.

```bash
sudo journalctl -u waitron-upgrade.service
```

The timer wakes every half hour. While Waitron is running and the time is within the saved hours, it
runs [`install-offered-upgrade`](#rehearsing-an-offered-install), which may take up to 60 minutes.

When its main box names a version, a spare box installs that one at any hour, even with its own
automatic installation turned off. It skips the backup, the ten quiet minutes and the test sale. Just
before it closes Waitron, it checks that the main box still names that version. A main box with a spare
names a version once it has tried it on a copy, and installs it on the same or a later night, once the
spare runs it. Until then it defers with `spare-not-ready`.

A deferred attempt exits with status 75, which the service does not count as a failure. The timer
tries again in half an hour unless it deferred for a failed backup. In that case it waits until the next night, unless the
box shows the recovery page ([what it then skips](#rehearsing-an-offered-install)). In **System → Box status → Upgrades → Automatic upgrades**, set the hours in the venue’s
local time. The default is 03:00–05:00. Turning off **Allow automatic installation** keeps the saved
hours and installs no new version of Waitron. A spare box still updates its own system between 03:00 and 05:00. Clearing both hours also stops installation.

If the box’s `/opt/waitron-host/waitron.sh` predates `waitron-upgrade-interrupted.service`, install the
same version twice with it. The old script does not bring that service or switch the timer on; the
first install replaces the script, and the second does both.

#### Recover the overnight upgrade settings

Check the saved settings from the box console:

```bash
sudo bash /opt/waitron-host/waitron.sh check-upgrade-window
```

If the command says `the saved upgrade settings are unreadable`, stop the timer with
`sudo systemctl stop waitron-upgrade.timer`.
The file is `/opt/waitron.upgrade-settings.json` on a default installation. If you kept an intact
copy, restore it there. Otherwise move the unreadable file aside.
The box uses the defaults in the absence of that file. Reopen **Automatic upgrades**, set your
intended hours or pause, and save before restarting the timer with
`sudo systemctl start waitron-upgrade.timer`.

#### Rehearsing an offered install

On a numbered standalone test box, allow installation in **Automatic upgrades**. Run the
retained installer during the saved window and leave at least 30 minutes before the end for it to
start applying the upgrade.

```bash
sudo bash /opt/waitron-host/waitron.sh install-offered-upgrade
```

The installer checks the signed offer and requires ten minutes without trading activity.
An open order or unresolved payment or refund puts off the attempt.

A box without a spare that shows the recovery page cannot sell, settle a bill or confirm a backup, so the installer
waits for none of these. It asks the page itself, and waits as usual if the answer is anything else,
if Waitron stopped itself while trading (`append_only.triggers_changed`), or if another part of Waitron still holds the data
(`provisioning.database_holder_stalled`). The hours, the pause and Waitron Cloud's pause still apply.
If the box opens again, or a sale is recorded, or an order or payment dated after the installer's look
appears before the stop is complete, the old version stays. If the clock went back, an order or payment
can carry an earlier time and not stop the upgrade. It is kept, because the box copies its data after
the stop.

The installer checks the offer again after the migration trial. It asks the running server to
confirm a current backup outside the box, as for a manual upgrade. With no remote backup configured,
it carries on.
It allows up to 20 minutes for the backup, reserving the last half hour of the venue’s window
and the installation service’s hour. If it cannot confirm the backup, the old version normally keeps
running and the bell warns managers.

For an urgent upgrade, open **System → Box status** and choose **Upgrade without a new backup**.
Check the version and hours, then choose **Allow upgrade**. The installer still tries the backup
during the allowed hours. If that fails, it can install this version anyway. If the disk fails,
you could lose sales made since the last backup outside the box. Choose **Wait for a backup**
to withdraw permission before installation starts. Turning off automatic installation or clearing
both hours also cancels permission.

The installer checks the offer, time and trading activity
again before stopping. If trading resumes during shutdown, the old version
reopens before Waitron copies any data. The old version has up to 25 seconds to close, or 8 if it
is a release from before this longer limit. If the old version does not confirm that it closed,
Waitron copies nothing, reopens it and records the result as `rolled-back`. Before the new version
is put in place, the box's own copy must pass [Restore's check](#checked-manual-upgrades); if it does
not, the old version reopens and that version is not offered again. If the candidate fails
its checks, Waitron restores the old version automatically. If the saved copy then fails
[Restore's check](#checked-manual-upgrades), Waitron
stays closed. Waitron also restores the old version when the candidate passes its checks but does not open: the
server stops, or after three minutes Docker does not call the server and the print agent healthy. If the saved
copy then fails Restore's check, nothing is put back, and each start tries the new version again. The box
stays on the new version if a record changed since the copy, if it cannot compare the databases, or if the
server is running and only parts that were already not healthy before the upgrade are not healthy now.
When devices were last seen, their battery readings, the sealed copy of the settings, the counter that
Litestream keeps in the database for the bucket copy and the declaration that a release keeps at its first
start do not count as changes. For the first ten minutes after a start, the box puts off the daily tidy-up,
the backup record with its two emails, and the emails about low disk space and invoices that the tax agency
may not have. It does not put off the backup record when an email about a stopped backup is still waiting
and is no longer true: it cancels that email, and then the box stays on the new version.

On the main box of a pair the new version has also not opened while it still waits for a silent spare after
those three minutes. If a healthy server does not answer the installer's question, it has one more minute;
if it never answers, it counts as opened. If nothing was written, Waitron puts the old version back. If no
other part failed that was healthy before the upgrade, `/opt/waitron.upgrade-result.json` also gets a
`reason`: `spare` if the old version, asked for as long, says even once that it waits for the spare,
otherwise `version`. After `spare` the same
version is tried again on another night, at most once a night. The main box
of a pair names a version to its spare for three hours; after that, its next look in the same or a later night tries the version on a copy
and names it again.

The JSON result says `none`, `deferred`, `deferred-at-stop`, `rolled-back`, `not-opened` or `upgraded`.
`not-opened` means that the new version did not open and the box stays on it. Every result except `none`
and `upgraded` includes a reason. After `not-opened`, if the server itself did not start properly
or still waited for the spare,
**Waitron version** and the bell say so for up to 14 days, once Waitron opens. After that, the
row says that the box was upgraded. There is no warning if the server was already not healthy before
the upgrade and is still running, or if only the print agent is not healthy; the row then says only
that the box was upgraded. If a copy fails partway, the result is `rolled-back`. If the installer
cannot prepare or complete an attempt, it prints an error. Check **Waitron version** in **Box
status** for the most recent completed offered upgrade or rollback.

After a rollback, including a manual upgrade from a numbered release to a stable release
that reached the candidate checks,
the box defers that version with `version-returned` and waits for a newer one, or after the saved reason
`spare` for the next night. An automatic upgrade interrupted as Waitron closes also counts as a rollback if its checks had not ended.
A manual upgrade counts only after the copy is complete. If you retry that version by hand and it opens
successfully, the box clears the rollback warning for that version. The box remembers only the latest result, so an older version
that failed gets one more attempt if you offer it again. It keeps that result in
`/opt/waitron.upgrade-result.json`. Beside it, `/opt/waitron.upgrade-waiting.json` holds the offered
version the box has not installed, the first night it saw one, why it is waiting and, for an unconfirmed
backup, the time of the failure. Removing the file loses that warning and restarts the 14-day
wait for other reasons. The box keeps the version a manager allowed, their person ID and the
time they agreed in `/opt/waitron.upgrade-permission.json`.

### Trying a branch before it merges

CI does not publish an image for a pull request (only the nightly run, a manual run on `main` and
`v*` tags publish to GHCR), so there is no PR image to `pull`. Give `install` a ref — a branch name or a commit SHA —
instead of relying on the default `main`, and it builds that ref's image on the box instead of
pulling. A release tag such as `v1.2.3` is the exception: it pulls the published release (see
Installing a release above). The script resolves the ref once through GitHub's commit API, then builds
the app, print agent and tunnel from that commit. You can pass a branch or commit directly without a local checkout.

```bash
sudo bash waitron.sh install <branch-or-ref>
```

The image it builds is not a release, so a box set to production refuses to start
(`server.unreleased_build`, "Waitron is not installed correctly on this box"); try branches on a preproduction box.

It tags the image after the ref (`waitron:<ref>`, with unsafe characters dashed and the name capped
to a valid length). The app, print agent and tunnel image tags go into `.env`, so the box stays on
that build across reboots and a bare `docker compose up -d`. Run `install` with no ref to go back to
the published `main` images and remove the overrides. Add `sudo` if
your user is not in the `docker` group; the first build takes several minutes (it builds the whole
app).

**It can migrate the box's database one way.** If the ref you install carries a database migration,
running it changes the box's database, and there is no backward migration — installing an older ref
afterwards (a plain `install` back to `main` included) can then fail to boot with
`provisioning.database_ahead`. On a box you use for testing, `waitron.sh --reset install <ref>`
(below) clears this by wiping the database and installing the ref in one run; on a box holding a
real venue's records, take a backup first and install the ref that last migrated the database
instead of resetting.

### The health check accepts either endpoint

`GET /health` is **503 by design** on a box that has not been provisioned yet — no duty loop means
not trading-healthy — and `GET /setup-api/status` exists **only** in setup mode. The compose
healthcheck therefore passes when EITHER returns 200. A probe on one alone would restart-loop one of
the two modes forever, so do not "simplify" it.

## Debian's fixes on a box installed by hand

`waitron.sh install` does not turn on Debian's own security fixes. On a Debian box that you
installed by hand, run this once to have Debian install them daily, even if
`/etc/apt/apt.conf.d/20auto-upgrades` switches them off:

```bash
sudo apt-get update && sudo apt-get install -y unattended-upgrades
printf '%s\n' 'APT::Periodic::Update-Package-Lists "1";' 'APT::Periodic::Unattended-Upgrade "1";' |
  sudo tee /etc/apt/apt.conf.d/99-daily-fixes
apt-config dump APT::Periodic::Unattended-Upgrade
```

The last line should print `APT::Periodic::Unattended-Upgrade "1";`.

By default these fixes do not restart the box, and a new Debian kernel is used only after a
restart. So restart the box once a month while the venue is closed, with `sudo systemctl reboot`.
They do not update the Docker that `waitron.sh` installs, because it comes from Docker's own
repository. Running `waitron.sh install` again does not update it either.

To put Docker's newest version on the box, wait until the venue is closed. Then copy a new backup off
the box and have its master key ready: the box cannot go back by itself, and we may not have tested
that version. Do not leave it for many months: containerd, one of the packages below, supports going
from 2.4 to 2.5, but not straight from 2.4 to 2.6. Docker and Waitron stop while this installs:

```bash
sudo apt-get update && sudo apt-get install -y --only-upgrade \
  docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
```

Then check that Waitron opens on a till. If it does not, reinstall the box and restore its backup.

To move to Debian 14, you reinstall the box, which erases its disk. First copy a backup off the box
and have its master key ready. Then reinstall the box and
[restore the backup](../docs/operations/hour-recovery.md).

## Switching Bookings

On **Modules**, an administrator can turn Bookings on or off, then open **Box status** in System
and choose **Restart the box** separately when service can pause. **Waiting for restart** means the saved change
has not taken effect yet. Tills reconnect; check and resend any kitchen send interrupted by the restart.
Bookings stay saved while the module is off. The other optional module switches remain unavailable.

After repeated failed starts with no known cause, open the main box’s secure address.
If it offers **Start in safe mode**, choose it, enter an administrator’s email and password or the master key and confirm.
You can take cash, but connected card readers, bookings, online orders and Waitron Cloud services
are off. In the Dashboard, select **Choose what to turn on** as an administrator. Select the parts
to try, then **Turn on and restart**. If the start fails, Waitron tries the previous settings once.

## Resetting a box

On a standalone Demo or Preparation box, open the Servers page at the box's own address and
choose **Reset this box** from the current box's menu. You need **Manage boxes**. The box
keeps its certificate and opens Setup after the restart.

From the terminal, `reset` wipes a box back to a clean state — the database, the wizard's settings, and the box's local
backups — then brings it straight back up, so the next thing anyone opens is the setup wizard, as if
the box had just been installed. Use it to get a demo or test box back to a known state. It is not a
recovery tool for a box holding real trading data — see the refusal below.

```bash
sudo bash waitron.sh reset          # wipe the database and settings, keep the certificate (unless the box joined another server) and the Start-again records
sudo bash waitron.sh reset --all    # also wipe those, so a new certificate is minted on next boot
```

Both forms stop the staff tunnel companion and remove its control and key volumes. A reset box
re-pairs with Cloud and makes a new WireGuard key. Both forms clear the venue databases and wizard settings, logs, local backups, the captured mail inbox and print-agent settings. Plain `reset` keeps two folders inside the box's
`state` volume:

- `tls/`, which holds the public root your devices already trust in `ca.crt`, the limited signing
  certificate and key in `ca.key`, and the box's serving chain and private key in `server.pem`. A certificate repair keeps its latest old
  files in `tls/repair/` until the next start stays healthy for two minutes. Because that folder survives, a device that has already been told to
  trust this box does not need to trust it again after a plain `reset`. The exception is a box that
  joined another server as a spare (its `tls/` holds `joined.json`): joining replaced this box's
  certificate authority with that server's, so a plain `reset` removes `tls/` there, and the box
  mints a new authority on its next boot. Devices then have to trust it again. A linked `tls/` is
  only emptied, keeping its link, and the box then asks for connection repair instead. A plain `reset`
  also removes a `tls/` folder it finds empty, since it holds no certificate; a link is kept.
- `records/`, the record of each Keep or Move choice made at Start again (`records/choices/`)
  and the files a Move set aside or unreadable module records that Start again kept
  (`records/set-aside/`). Each Move's folder also holds
  `secrets.env`, a copy of the key ring the box was using at the Move, because the moved
  databases' sealed rows open only with it. Anyone who copies this folder off the box copies that
  key ring too.
  Before a plain reset deletes the venue, it copies local module records and handover files into
  a new folder under `records/set-aside/`. It also tries to save problem reports. If the box cannot
  copy them, the reset can still finish and you may lose those reports. Archived names no longer
  block reuse.

`reset --all` removes the whole `state` volume, both folders included, so the box mints a brand-new
certificate authority on its next boot and every device has to go through the trust step again. That includes any device with a dashboard or till tab left open across the reset:
take it through the trust step, then reopen the dashboard or till. Neither form touches `.env`, so if
a branch install pinned an image there, the box comes back on that same image. Only the data in the
volumes is wiped, and that includes the venue's databases, because they live in the `state` volume.

After a reset during an unfinished first setup, the clock check and setup’s 90–150 second wait, counted from when the setup page was last opened, still apply (outside the preproduction
throwaway, a new name is the current UTC minute, taken only after the box's internet time service says it
is synchronised, or a clock on another machine agrees with the box's within 30 seconds and the
person on the setup page confirms both times or sets the box's clock from it with **This device**), unless the box and the machine that confirms its clock are wrong
by the same amount.

In a folder with a `compose.yml` and no state volume in Docker, `reset` stops with an error and
tells you to run `install`.

At a terminal, `reset` asks you to type the word `reset` to confirm before it wipes anything; run
without a terminal (an unattended script) it needs `--yes` instead.

**`reset` refuses on a box stamped for production.** A box that has gone live holds real records
filed with the Spanish tax agency that cannot be recreated, and `reset` would destroy them — see
`CLAUDE.md` §5 on why that data is unrecoverable. Demo and Preparation stamp your box for
preproduction, so you can reset it without `--force-production`. A half-finished setup may have
created the database file before creating its stamp table. You can reset that box just as you can
reset one you have never set up. If `reset` cannot read the venue file, it refuses because it
cannot establish the environment. The only way past the refusal on a genuinely production box is to pass
`--force-production`, and, when run at a terminal, also type the word `production` when asked.
The command was designed and built in #314.

A box whose join to another server stopped partway can also be reset from the setup wizard, without
a terminal and with no sign-in. This interrupted-join reset is refused in any other state. The box
restarts and, before the server opens the database, removes the venue's databases (`venue.db`,
`node.db` and their side files, and Litestream's folder beside them),
`pending-adoption.json`, the record of the stopped join and, last, its own request file,
`reset-request.json`. If the join got far enough to write `tls/joined.json`, the box may already
hold the other server's certificate authority and key ring, so it also removes `tls/` (a linked `tls/` is
only emptied) and `secrets.env`, and the next boot makes a new set; devices then have to trust the box again. It
also removes `backup.env`, which may hold the other server's backup settings and recovery key; the
box then has no backup settings until someone sets them. Otherwise the box's own files in `tls/`,
`secrets.env` and `backup.env` are kept. It does nothing if the box has meanwhile got a `trading.env` or
holds a venue. It does not remove this box from the other server's list of machines, nor release
the installation number reserved for it there. To take the box off that list, open the other
server's dashboard, then System, then Servers, and in the box's row menu choose Remove from venue
and then Clear from list (only Clear from list if the row already says Removed), before joining
the box again.

If the main box removed the spare before its first copy arrived, choose **Start again** on the
spare's removal notice and confirm. The next start clears the ended join, including its local
copy store. Open setup on the spare again to ask for a new join code. If the box holds restaurant
data or a staged copy, it keeps them and refuses Start again.

### Wiping and installing in one run

`--reset` before `install` wipes the box the way `reset` does and installs a ref on it, in one run.
It is the way to put a branch on a test box whose database that branch cannot use:

```bash
sudo bash waitron.sh --reset install <branch-or-ref>
sudo bash waitron.sh --reset --all install <branch-or-ref>   # also wipe the certificate, the start-again records, and the files Start again set aside
```

The full form is `waitron.sh --reset [--all] [--yes] [--force-production] install [ref]`. The script
may first update its own copy from the ref, as described under setting up a box. If it fetches the
ref's `waitron.sh`, finds it differs from its own and predates `--reset install`, it stops there,
before replacing its own copy, wiping or building anything, and tells you to run `waitron.sh reset`,
then `waitron.sh install <ref>`. If it carries on with its own copy instead, for example because it
could not fetch the ref's or runs from a git checkout, that copy does the wipe. It then
checks for production and asks for confirmation, reading the box with its current `compose.yml` and
image, before it fetches the box's other files or builds or pulls any image. Next it fetches the ref's files
and builds or pulls its images while the old box keeps running. Those include every other image the
ref's `compose.yml` names, such as Mailpit, pulled if missing, so an image it cannot get stops the
run before anything is wiped, though by then the box's `compose.yml` and `.env` are already set for
the ref; re-run the command. Only then does it take the box down, wipe it exactly as `reset` does,
and start it on the new images. `--yes` and `--force-production` mean what they mean for `reset`.
In a folder with no `compose.yml`, or with a `compose.yml` and no state volume in Docker, it wipes
nothing, says so and installs.

## Moving to a new tax ID

A new tax ID makes a new taxpayer — a sole trader forming a company, or the business being sold. A
new taxpayer has its own fiscal records, invoice numbering and certificate, so it needs a new venue
on a fresh database. Its menus, layouts, staff and settings can come from the old venue:

1. Install the same Waitron release on the new box as on the old one. The import refuses an export
   whose modules are at different versions, and one whose list of modules differs from the new box's.
2. After the old venue's last sale, open its dashboard, go to Backups, open More, and use
   Configuration export. Note the passphrase.
3. Leave the old box and its backups as they are, and do not reset it (see
   [Resetting a box](#resetting-a-box)). Keep it switched on and online so it can send its last sales
   to AEAT; its dashboard raises an alert once a sale has waited four hours to be sent, or at
   once when AEAT refuses a whole sending with a code that is not a technical fault of its own.
4. In the new box's setup wizard, choose **Start a new restaurant**, then on Import a configuration load the export with
   its passphrase. On Whose restaurant is this?, choose New tax ID, then enter the new taxpayer's
   tax ID, legal name, registered business address and AEAT certificate.
5. Once it is running, check what came over that may still name the old business: the receipt
   header, footer, logo, phone and email (the venue's and each department's), the privacy notice
   web page and privacy email (Venue settings → Venue → Privacy), and the staff. Staff
   arrive suspended, with no PIN or password.

The country must match: an export cannot be imported into a venue in another country. How long the
old database must be kept, and in what form, has not been checked.

## The operator CLIs — two different invocation forms

The image has an `ENTRYPOINT` (`node /app/node-entry.js`) and no `CMD`, and the two ways of running a
command against it treat that entrypoint differently:

- **`docker compose exec` IGNORES the entrypoint.** A command that needs the server RUNNING is just:

  ```bash
  # break-glass resets the first admin's dashboard password (the lockout IS the password). Its
  # secrets come from the ENVIRONMENT, never argv (an argv element leaks into `ps`): the new password
  # is WAITRON_BREAKGLASS_PASSWORD. It needs no connection setting at all — it finds the venue
  # directory at `venue` under WAITRON_STATE_DIR,
  # and the image already sets the latter. `--person <id>` only disambiguates a venue with more than
  # one admin; WAITRON_BREAKGLASS_PIN also resets the PIN.
  docker compose exec -e WAITRON_BREAKGLASS_PASSWORD="a-new-dashboard-password" \
    app node /app/bin-break-glass.js
  ```

- **`docker compose run` APPENDS its arguments to the entrypoint.** The commands that need the
  server STOPPED must override it explicitly. The entrypoint takes no arguments and refuses any it
  is given: it exits non-zero with `server.entry_arguments_refused` before it opens anything,
  printing the first argument it received, how many more followed (never their values), and the
  form below:

  ```bash
  docker compose stop app
  docker compose run --rm --entrypoint node app /app/bin-restore.js <args>
  docker compose start app
  ```

  A restore from the command line does not clear the failed starts the box saved. If it was waiting
  at the recovery page for another version, the page comes back; ask for a new start:

  ```bash
  curl -k -X POST https://127.0.0.1/recovery-api/retry
  ```

  The same `--entrypoint node` applies to `docker compose run app /app/bin-rejoin.js …` and to
  any bare `docker run` against this image.

- **A restore takes one of two sources.** `restore <backup-file>` restores an encrypted backup
  file, such as an archive you download from the bucket yourself, signed in at your storage
  provider. A recovery pack printed from Backups gives the bucket name, region and folder, and the
  storage address unless it is Amazon S3, as they were when it was printed; if they could not be
  read or printed, it says so. The pack from first setup names no copies. No pack says how to sign
  in, so keep your own way to sign in to that bucket away from the box. The box writes each archive directly inside the bucket folder chosen on the
  dashboard's Backups screen, named `waitron-<UTC time>-<node id>-<nonce>.backup.enc` with the time
  to the second, so the names sort oldest first; the order of two taken in the same second means
  nothing. The file opens with the master key, set in `WAITRON_MASTER_KEY` or given with `--master-key-file <path>`, where `<path>` is a
  text file holding the key or the venue's
  recovery pack PDF when it holds the key. That file must be visible inside the container and
  readable by the image's user, as for the bucket form's file below, or the command stops with
  `cannot read the master key file`, without naming the path, so a key pasted in its place is
  not printed. Giving both is refused, and the key itself is never a
  command-line value. A master key that is not the backup's stops the command with
  `promotion.break_glass_invalid` and the date of the master key the backup needs. A Waitron
  Cloud copy opens instead with its recovery key in `WAITRON_BACKUP_RECOVERY_KEY`; that variable
  opens only a version 1 file such as a Cloud copy, never a backup file the box keeps in its backup
  folders or bucket, which opens only with the master key.
  To rebuild from the live backup, use `restore --from-bucket` with the bucket's name and
  region. Use `--prefix` for the folder and `--endpoint` for a storage provider's custom address.
  If the command asks for a specific folder, give that copy's full folder in `--prefix`.

  Set `WAITRON_RESTORE_BUCKET_ACCESS_KEY_ID` and `WAITRON_RESTORE_BUCKET_SECRET_ACCESS_KEY` in the
  restore process's environment, or put both as `NAME=value` lines in a private file and give its
  path with `--bucket-credentials-file`. Supply the master key through `WAITRON_MASTER_KEY` or
  `--master-key-file`. The latter can read the key from the recovery pack PDF. Mount files
  read-only and make them readable by the image's `waitron` user (uid 10001). Keep the files private.

  **A filing node also needs its fiscal recovery operation.** Follow
  [Recover a filing box](../docs/developers/offline-fiscal-restore.md) to supply the selected
  backup's master key in `WAITRON_MASTER_KEY`, a fresh allocation and current outside evidence. The bucket example below
  shows bucket access only; add that procedure's recovery override and credentials
  when restoring Veri*Factu.
  When the command cannot confirm the box's time (`sif.allocation_invalid` with reason
  `second_clock_missing` or `clock_unconfirmed`), the command prints one line naming the code and
  that reason. Check that `timedatectl` shows
  "System clock synchronized: yes" before running the command again.

  ```bash
  docker compose run --rm \
    -v "$PWD/bucket-credentials.env:/bucket-credentials.env:ro" \
    -v "$PWD/recovery-pack.pdf:/recovery-pack.pdf:ro" --entrypoint node app \
    /app/bin-restore.js restore --from-bucket --bucket restaurant-backups --region eu-west-1 \
    --prefix main-room --bucket-credentials-file /bucket-credentials.env \
    --master-key-file /recovery-pack.pdf
  ```

  Check the printed business name, tax id, venue name and mode, which says whether the copy is of a
  Live restaurant or of a Preparation, demo or development one. To restore that copy, run the command
  again with `--confirm-venue` and the tax id you confirmed. If the old box wrote to the bucket in the last ten
  minutes, or that cannot be checked, it stops and says so; add `--confirm-old-box-gone` only when
  the old box is switched off for good. A backup file whose box was copying to a bucket gets the
  same check. If this disk still records a handover from the box that made the backup,
  either command requires a recovery operation authorised with the master key
  and separate confirmation with `--confirm-successor-gone`. Give that confirmation
  only when the replacement is switched off for good. You lose all work since the backup.

  Each form takes only its own flags, each once: `--confirm-venue` belongs to the
  bucket form alone, and a backup file given together with `--from-bucket` is refused. Anything
  else prints the usage line and exits 2.

  **Keep older master keys.** Restoring a backup that files invoices needs the master key that was
  current when the backup was made, and the restored box then answers to that key again, not to a
  master key made after the backup. Keep each older master key until every backup made before its
  replacement has been deleted. When the restored copy contains a key name,
  `restore.recovery_key_selected` names it. Normally the same master key opens the backup file and
  authorises the recovery. When those keys differ, the command takes only one, so restore that
  backup through setup's Restore from backup.

  A restore that fails while it writes the backup's secrets or moves its database into place
  leaves the box's database, identity file (`trading.env`) and other secrets as they were. One that
  fails after its fiscal step has committed keeps the restored database and the box's old secrets,
  with no `trading.env`. One that fails in between (while migrating the restored database, or in a module's
  restore step) keeps the restored database, with the box's old identity set aside as
  `trading.env.replaced`. Running the same command again once the cause is gone (for a failed
  migration, a version of Waitron that fixes it) starts the restore over. A saved staged request always runs from its source again
  at the next start. Once it is marked `placing`, that start deletes the unfinished database
  files and restores the old identity copy before retrying. Any failure, including Cloud's
  completion step, keeps the request and prevents the server from starting. Completion removes
  the request last, leaving only the separate first-start checks. If the staged restore cannot
  finish, use **Discard this recovery** on the HTTPS recovery page with an administrator
  password from the selected backup. Before copying, this keeps the destination database;
  afterwards it removes the partial databases and restored configuration, including the old
  identity copy. You can then restore again or set up. Command-line restores do not offer this
  button: run the command again with the backup and its recovery credentials.
  Outside "as they were": a restore that is killed; a folder made to hold a
  secret (such as `tls/`) on a box that had none; the backup room note, deleted before anything
  changes and written again by the next backup; Litestream's `.venue.db-litestream/` folder beside
  the old database, which is not put back if the move fails after removing it; a move that could
  not put all of the old database back, covered in the next paragraph; an identity that could not
  be renamed back (`restore.identity.put_back_failed` in the log), left as `trading.env.replaced`
  with no `trading.env`; a secret that could not be renamed back after a failed publish
  (`restore.secrets.put_back_failed`), which leaves the backup's file in its place and the box's
  own beside it as `<name>.restore-previous`; and an older `trading.env.replaced` from an earlier
  restore, which a failed move that put the old database back does not keep.

  Before setup saves your restore request, the box checks for room for the unpacked
  database files and their working copies. It keeps 256 MiB in reserve on each disk
  that needs space. Before replacing your files it checks the space for the remaining
  database writes again. Other writes can still fill the disk during a restore.

  A restore moves the old database into a hidden folder in the venue folder
  (`/var/lib/waitron/state/venue/` inside the container), named `.venue.db-replaced-` and six
  random characters, and deletes that folder once the restored database is in place. If the command
  reports `restore.placement_failed` and says the previous database could not all be put back,
  move everything in the folder it names back into the venue folder before
  `docker compose start app`. If the restore succeeded but its output shows
  `restore.db.aside_kept`, the named folder may still contain the old `venue.db` and
  `node.db`. The next start checks the current `venue.db` before trying to delete the
  folder. It does this before measuring free space, even on a recovery start. It skips
  cleanup during a pending move, reset or restore. If setup is unresolved, its record cannot
  be read or Start again is still deleting files, the box keeps the folder and logs
  `storage.start_cleanup_failed` with the error code. A restore that has placed its files
  and reached its first start permits cleanup. This check covers only `venue.db`. The box skips the full check and keeps
  the folder if SQLite is outside write-ahead mode. If the check fails, reaches its
  two-minute limit or the deletion fails, the box logs `restore.db.aside_kept` and tries again on
  the next start. A damaged database can still stop startup later. Keep the folder
  because it may hold your only readable copy. A successful deletion logs
  `restore.db.aside_removed`.
  If the folder holds files and the current `venue.db` is missing, empty or has no tables,
  the box keeps the folder and refuses to start with
  `restore.database_set_aside`, naming the folder in its output. Run the restore again,
  or move the current `venue.db` and any accompanying `-wal`, `-shm` and `-journal` files
  together to a separate folder before moving the saved files back into the venue folder. After a restore, the box also refuses to start with
  `restore.membership_invalid` when the restored copy's list of machines is damaged (cannot be
  read, or is not shaped as a list of machines), or does not pass its signature check against the
  node keys in that same copy. A box that comes up fenced or as a mirror runs only the first of
  those checks, and one still waiting to finish an adoption runs neither. The copy is left
  unchanged, so restarting reads it again: run the restore again from an older archive, or from the
  bucket if the refused copy came from an archive.

  Restore and rejoin are refused while another process, usually the running server, is using the
  venue folder (`provisioning.database_in_use`): rejoin before it reads or wipes anything, restore
  before it downloads, decrypts or changes anything. A restore holds the venue folder from then
  until it ends, so the server cannot start while one runs. On a box with no venue folder yet, a
  restore makes an empty one first, holding only its lock file `venue.lock`, and leaves it there
  even when it is then refused. A run makes its own working folders (`stream-restore-` inside
  `state/scratch/` or, inside `state/scratch/restore/`, `archive-validate-` or
  `restore-admission-`, each followed by six random characters) and removes them when it ends. A
  run that is killed leaves them, holding a full copy of the venue's database, and the next server
  start removes them. Beside the secrets in the
  state folder it can also leave `<name>.tmp`, `<name>.incoming`, `<name>.incoming.tmp` and
  `<name>.restore-previous` files. Once recovery has finished, a later server start removes them
  beside live regular files. It waits while a restore or its first start is pending, or the old
  identity remains set aside; the first recovery start may leave cleanup to the next start.
  Linked folders and files, and working files with no live target, are kept with a warning.
  If a live file is missing, run the restore again. Break-glass is the exception by design: it runs beside the server
  and takes no lock. Whatever holds the folder keeps a small file beside it,
  `venue.holder.json`, naming what kind of program it is and rewriting a heartbeat time every five
  seconds. A server start refused while that heartbeat is under 30 seconds old — a second copy of
  the app beside the running one — does not count toward the three failed starts that put the box
  on its recovery page. A refusal by a holder whose heartbeat is older, or that left no such file,
  does count. The recovery page then says that part of Waitron is stuck, and its report names which kind of program holds the folder. A holder
  whose main thread has not run for two minutes is ended by its own watchdog thread. Before the
  kill, the watchdog writes a one-line report to the program's own output, which is
  `docker compose logs` for the app. The report includes the main thread's stack when it can be
  read. It could not be read in a test where that thread was running one long database statement. The server,
  restore and rejoin (the programs in the box's image that take the folder) also append that line
  to `waitron.log` and write it as a JSON file in the `logs` volume's `crash-reports` folder. `GET /health` reports the same holder file, without the
  process id or host.

## The box's environment — `deploy/.env`

The repository's `deploy/.env.example` at your installed ref documents every line.
A box reached at `waitron.local` needs none of them set by
hand. On first installation, `install` records the practice inbox profile in `.env` for a box that is not production. Where AppArmor is on,
listing, pairing, forgetting and printing to Bluetooth printers needs the `WAITRON_PRINT_AGENT_APPARMOR` line `waitron.sh install` writes
there once it has loaded the profile. Where systemd runs, setting the box's clock needs the
`WAITRON_BOX_SOCKET_DIR` line `waitron.sh install` writes once the clock service's socket has
started, and seeing USB drives the `WAITRON_BOX_DRIVES_MOUNT` line it writes after that (see Setting
up a box).
The box holds no database credential, because there is no database server to hold one for. Its own secrets, the vault key ring and the CA and leaf
certificates, are minted on the first setup boot into the `state` volume and never appear here. A
box restored from a backup brings them back and, at its first trading start, replaces the leaf with
one naming its own addresses, signed by the same CA, so devices that trusted the old box need no new
trust step. A restored box that comes up fenced, as a mirror, or still waiting to finish an
adoption leaves the leaf as it is; if the replacement fails, the dashboard raises an alert and the
next start tries again. A restored copy whose list of machines is damaged (cannot be read, or is
not shaped as a list of machines) or fails its signature check stops the start before the leaf is
replaced (`restore.membership_invalid`, described under
[The operator CLIs](#the-operator-clis--two-different-invocation-forms)).

**`WAITRON_BOX_ADDRESSES`** is a comma-separated list of IPv4 literals that REPLACES interface
sniffing in the server: the SANs in the leaf certificate it presents, the reach URLs and QR the
setup wizard shows, the mDNS responder's answers, and the addresses a new box sends when it asks
to join a main box (unset, that list is every interface address that is not loopback). The check that a box in setup, or a
pre-production main box that is trading, makes for another box answering `waitron.local` counts both
these and every interface address as this box's own. The
addresses `waitron.sh` prints on the console do not use it. Leave it empty on a
real box — unset, the box advertises only its **default-route interface** (its real uplink), so the
Docker bridge interfaces every box carries (`docker0`/`br-*`, on 172.x) are not advertised and
`waitron.local` resolves to a reachable address without any override. Set it where the container
cannot see the LAN itself: a bridge or cloud profile, and Docker Desktop,
whose `--network host` puts the container on the Linux VM's network (`192.168.65.x`), not on the
Mac's. Loopback addresses are refused, and a non-IPv4 entry fails the boot with
`server.config_invalid`.

**`WAITRON_MANAGEMENT_RP_ID` and `WAITRON_MANAGEMENT_ORIGIN`** are the passkey relying party and the
origin every till is handed. The image bakes `waitron.local` and `https://waitron.local`, which is
right for an on-prem box and wrong for anything reached at another name — a cloud node on this same
image, say. **A box reached at any name other than `waitron.local` MUST set both in `.env`.** They
have to be set there rather than in the box's own state, because the image's `ENV` wins over
`trading.env` (`box-env.ts` merges the process environment last). Getting this wrong does not fail
the boot: the box comes up, and then no passkey can ever be registered, because the browser checks
the relying party against the name in the address bar and raises `SecurityError` at registration.

If you change `WAITRON_MANAGEMENT_ORIGIN` on a joined spare, the main box still looks for it at
the previous address and may wait on startup with sales closed. If you can still use the previous
address, restore the spare’s previous origin in `.env`, along with its previous relying party if
you changed it. Run `docker compose up -d` from the directory with the spare’s `compose.yml`.
The main box checks the saved address again while it waits. If you cannot
restore the old address, switch the spare off. An administrator can then
[take over as the main box](../apps/server/src/guide/en/servers.md#take-over-as-the-main-box-carry-on).

To stop the main box waiting for the old address at future starts, follow
[Remove a spare box](../apps/server/src/guide/en/servers.md#remove-a-spare-box-remove-a-spare).
For a permanent change, set the new origin and relying party in `.env` as described above, then follow
[Add a spare box](../apps/server/src/guide/en/servers.md#add-a-spare-box-adding-a-spare).

The image also sets `WAITRON_VENUE_DOMAIN=waitron.local`, so a till's device cookie names the
venue's domain and still reaches each server at its own name (`box-….waitron.local`) after a
switch. It can be overridden in `.env`, like the two above. A till that reaches the box at a name or
address outside that domain gets a cookie for that name or address only.

`WAITRON_ENV` is deliberately NOT in this file. The wizard decides whether a box is a demo or a live
one and writes that into the `state` volume, so "`production` must be typed out" keeps its one home:
the wizard, not a file on the box. A box that joins another as its spare takes the main box's
environment the same way; if `WAITRON_ENV` is set on the joining box, the environment it names
(`dev` names preproduction) must match the main box's, or the join is refused.

### Offer Cloud sign-in in Setup

Set `WAITRON_CLOUD_ORIGIN` to your Cloud portal's address, such as `https://cloud.example.com`, in
the `.env` file beside `compose.yml`, then run `docker compose up -d`. Prepare then offers Cloud
sign-in, in Setup and later from **System → Cloud services**. The Cloud you name must accept sign-in
from Prepare boxes. Set the same address on the Live box that takes the venue live: a different one
is refused.

To offer sign-in in Demo setup too, also set `WAITRON_DEMO_CLOUD_SIGN_IN=enabled`. A box installed
from USB does not offer it in Demo.

Follow the box's certificate guide, then open Setup at the box's own HTTPS address,
`https://waitron.local` unless you changed `WAITRON_MANAGEMENT_ORIGIN`. Cloud accepts only a
`.local` name or a private IPv4 address there, and refuses sign-in from any other. After you enter your
administrator details, you can sign in to Cloud and return to Setup in the same browser tab. Choose
**Skip** to carry on without Cloud.

## Building and running the image locally

```bash
pnpm build:image              # docker build -f deploy/Dockerfile -t waitron:dev .
pnpm build:image:print-agent  # docker build -f deploy/Dockerfile --target print-agent -t waitron-print-agent:dev .
docker build -f deploy/tunnel/Dockerfile -t waitron-tunnel:dev .
```

These development builds carry no release floor. To build a pinned image, pass the source commit
and its committer time together; the image build does not fetch them:

```bash
commit_sha=$(git rev-parse HEAD)
commit_metadata=$(git show -s --format='%H:%ct' "$commit_sha")
docker build -f deploy/Dockerfile -t waitron:pinned \
  --build-arg "WAITRON_BUILD_ID=$commit_sha" \
  --build-arg "WAITRON_SOURCE_METADATA=$commit_metadata" .
```

CI prepares the same metadata in its build context. `waitron.sh install <ref>` supplies it for
both image targets and needs `jq` to read the commit response; it installs `jq` through apt when
absent. On a host without apt, install `jq` before using a branch or commit ref. A checked upgrade to a release also needs `jq` to read the metadata for the signed commit.

An image you build yourself names you as the software's producer: pass
`--build-arg WAITRON_PRODUCER_NAME=…`, `--build-arg WAITRON_PRODUCER_TAX_ID=…` and
`--build-arg WAITRON_PRODUCER_ADDRESS=…` (the address on one line); a release build (below) fails
without them (`sif.producer_unset`). A fork's publish job reads three repository secrets of those names and
stops when any is empty, so a fork sets its own.

An image is a release only when built with `--build-arg WAITRON_RELEASE_VERSION=<version>` and
the three producer arguments above. Use the full version, such as `1.3.0-rc.1` or `1.3.0`.
That renders the version's declaration into `/app/declaration/`. The build fails unless
`packages/fiscal-verifactu/declarations/v<version>.md` is in the folder being
built, has no release-blocker line, and names that version. Built without it, the image is a
test build: it has no `/app/declaration/`, and its production start refuses with
`server.unreleased_build`.

Point Compose at your local images in `.env`. Set `WAITRON_IMAGE=waitron:dev`,
`WAITRON_PRINT_AGENT_IMAGE=waitron-print-agent:dev` and `WAITRON_TUNNEL_IMAGE=waitron-tunnel:dev`.
Compose uses the published `:main` tag for any image you leave unset.

On a Mac, Docker Desktop cannot put a container on the LAN, so the shipped host-networking profile
does not give you a reachable box. Run the bridge shape instead with an override file — which is
also the first exercise of the cloud profile:

```yaml
# compose.mac.yml
services:
  app:
    network_mode: bridge
    ports:
      - "443:443"
```

```bash
docker compose -f compose.yml -f compose.mac.yml up -d
```

with `WAITRON_BOX_ADDRESSES` set to the Mac's own LAN address in `.env`, so the certificate the
phone is asked to trust carries an address the phone can actually reach.
