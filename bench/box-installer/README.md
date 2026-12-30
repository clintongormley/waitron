# Boot the development recipe

Use this rehearsal to build a Debian 13 amd64 root and open Waitron’s setup screen in
QEMU. The check requires the recipe’s USB origin in setup status, checks that Demo
is absent and Prepare, Live and Join or recover are offered, then opens Prepare’s
administrator form. It does not complete setup.
CI runs the pure evidence/parser tests, but does not rebuild or boot this recipe.

Run from the repository root on a Mac with Docker Desktop. Allow about 8 GiB of
container memory and several GiB of disk space. All guest disks and Docker data stay
inside a disposable tool container. Use new names and empty output directories for
each run. Build the app from a clean, signed commit that includes the installation-origin
consumer; the older published app used by the initial rehearsal does not include it.
Keep the commit and image metadata with your results.

```sh
inputs=$(mktemp -d)
test -z "$(git status --porcelain)" || { printf '%s\n' "Stop: commit or set aside your changes before building." >&2; exit 1; }
git rev-parse HEAD > "$inputs/source-commit.txt"
source_commit=$(git rev-parse HEAD)
source_epoch=$(git show -s --format=%ct HEAD)
app="waitron-b3-app:$(git rev-parse --short HEAD)"
docker build --platform linux/amd64 --target runtime \
  --build-arg WAITRON_BUILD_ID="$source_commit" \
  --build-arg WAITRON_SOURCE_METADATA="$source_commit:$source_epoch" \
  -f deploy/Dockerfile -t "$app" .
agent=ghcr.io/clintongormley/waitron-print-agent@sha256:650a9d69b217cb2f713cb6209539e3799f42bf4fb107d13f5d2798bb79ef37d9
docker pull --platform linux/amd64 "$agent"
mailpit=$(docker compose -f deploy/compose.yml config --images mailpit)
docker pull --platform linux/amd64 "$mailpit"
docker tag "$agent" waitron-b3-agent:rehearsal
tunnel=waitron-b3-tunnel:rehearsal
docker build --platform linux/amd64 -f deploy/tunnel/Dockerfile -t "$tunnel" .
docker image inspect --platform linux/amd64 "$app" "$agent" "$tunnel" "$mailpit" > "$inputs/sources.json"
docker save --platform linux/amd64 -o "$inputs/app.tar" "$app"
docker save --platform linux/amd64 -o "$inputs/agent.tar" waitron-b3-agent:rehearsal
docker save --platform linux/amd64 -o "$inputs/tunnel.tar" "$tunnel"
docker save --platform linux/amd64 -o "$inputs/mailpit.tar" "$mailpit"

docker build -f bench/box-installer/Containerfile -t waitron-b3-tools:rehearsal .
docker run -d --name waitron-b3-rehearsal --cpus 4 --memory 8g --memory-swap 8g \
  --privileged --tmpfs /run:rw,mode=0700,size=512m --tmpfs /tmp:rw,size=2g \
  waitron-b3-tools:rehearsal
git ls-files -co --exclude-standard -z | tar --null -T - -cf "$inputs/source.tar"
docker cp "$inputs/source.tar" waitron-b3-rehearsal:/work/source.tar
docker exec waitron-b3-rehearsal tar -xf /work/source.tar -C /source
docker cp "$inputs" waitron-b3-rehearsal:/inputs
docker exec -w /source waitron-b3-rehearsal pnpm install --frozen-lockfile
docker exec -w /source/apps/setup waitron-b3-rehearsal \
  pnpm exec playwright install --with-deps chromium
docker exec -w /source waitron-b3-rehearsal \
  bash deploy/box/build.sh /inputs /work/output
docker exec -w /source -e B3_RECIPE_IMAGE=/work/output/waitron-box-dev.img \
  waitron-b3-rehearsal node bench/box-installer/run.mjs \
  --case recipe-setup --run-dir /work/check
mkdir "$inputs/results"
docker cp waitron-b3-rehearsal:/work/output/inventory.json "$inputs/results/"
docker cp waitron-b3-rehearsal:/work/output/packages.txt "$inputs/results/"
docker cp waitron-b3-rehearsal:/work/output/SHA256SUMS "$inputs/results/"
docker cp waitron-b3-rehearsal:/work/check/. "$inputs/results/"
```

Stop on a failed command and read its output before continuing. Keep `sources.json`,
which records image digests and source labels, alongside the results. The recipe
pins mkosi and guest Docker versions; `packages.txt` records the Debian package
versions actually selected, including the signed start files, which are copied and not installed. It is not a byte-for-byte reproducible build.

The output contains `waitron-box-dev.img`, its kernel/initrd, root UUID and image
inventory, plus the GPT firmware image `waitron-install-dev.img`. The networkless loading boot checks each archive’s configuration hash
against `docker save` inside the guest. Docker and containerd data are embedded in
the ext4 root. The acceptance boot uses QEMU’s temporary writes, checks that the
base image hash stays unchanged, verifies the mounted UUID, embedded images and
three running services, and renders setup over a loopback-only port forward. Guest
outbound networking is restricted. Screenshots, serial output (including the last 100 Docker log lines per service), status,
a timing receipt and the CA
fingerprint are retained in the check directory. The throwaway browser ignores
certificate errors for rendering; this does not qualify certificate trust.

## Remove the installer stick

Use a fresh tool container with the source in `/source`. You can skip the application
images and Playwright for this case. Run these commands inside the container.
The two extra packages let the container act as a second machine on a virtual cable.

```sh
cd /source
apt-get update
apt-get install -y --no-install-recommends iproute2 python3-dnspython
bash deploy/box/build.sh --installer /work/memory
B3_INSTALLER_IMAGE=/work/memory/waitron-installer.img \
  node bench/box-installer/run.mjs --case installer-memory --run-dir /work/unplug
```

The first boot must report a failed copy when the stick comes out during startup.
The second must allow removal and open Waitron-Instalar offline. The cable peer
asks for `waitron-instalar.local` over multicast so the hotspot’s own DNS cannot
answer for it. Reinserting the stick must set `usbPresent` again. Look in
`/work/unplug` for the two serial logs, the address reply and `memory.json`.
The last file requires both disk hashes to stay unchanged across both boots.
Allow time to read the entire 121 GB blank virtual disk, even though its empty
blocks take little space on the host.

## Return to an existing installation

Run `--case existing-stick` with `B3_INSTALLER_IMAGE` set as below. It installs and starts
an encrypted development disk, completes Prepare through the real setup route, then boots
the stick again. After Prepare, it waits for the server's existing startup counter to clear
before powering off, so the rehearsal's rapid restarts do not send it into recovery.
The console shows Spanish and English together, names the taxpayer and warns when the
disk tag marks it Live. An unavailable tag leaves the name and Live status unknown.
The installed disk starts after 15 seconds. Press any key to pause; it returns after
120 seconds without further typing. Reinstall, erase and
recovery-key inspection remain unavailable on this console.

The rig sends keys, observes the guest's restart with USB still attached and first, pauses
QEMU to compare the target's whole-disk hash, then requires the unchanged TPM seal to open
the disk and the app to answer `/health`. It also checks the selected EFI entry, consumed
BootNext, unchanged BootOrder, root identity, boot bytes, unlock material, host clock and
rejection of a socket connection from an unrelated user. Unit tests cover the silent
countdown and repeated typing. Keep the JSON and serial logs with your source commit.
Graphics and physical-device qualification remain later work.

## Install onto a virtual disk

To rehearse installation and independent startup, use the same tool container and output:

```sh
docker exec -w /source -e B3_INSTALLER_IMAGE=/work/output/waitron-install-dev.img \
  waitron-b3-rehearsal node bench/box-installer/run.mjs \
  --case installed-refusals --run-dir /work/refusals
docker exec -w /source -e B3_INSTALLER_IMAGE=/work/output/waitron-install-dev.img \
  waitron-b3-rehearsal node bench/box-installer/run.mjs \
  --case installed-setup --run-dir /work/installed
docker exec waitron-b3-rehearsal sh -c 'cd /work/refusals && tar -cf /work/refusal-evidence.tar -- *.json *.log'
docker cp waitron-b3-rehearsal:/work/refusal-evidence.tar "$inputs/results/"
docker exec waitron-b3-rehearsal sh -c 'cd /work/installed && tar -cf /work/installed-evidence.tar -- *.json *.log *.png'
docker cp waitron-b3-rehearsal:/work/installed-evidence.tar "$inputs/results/"
```

The first case uses fresh firmware settings for each boot.
With both protections on, it runs the packaged reader alone and expects `ready`.
On a blank target without the unlocked choice the installer must refuse a missing chip (`no-tpm`) and firmware
in setup mode (`secure-boot-off`). It must also refuse the occupied test disk.
Each boot uses a writable disposable target. The rig checks the serial response
and compares the whole disk before and after each boot.
The second creates a blank 12 GiB virtual disk, firmware-boots the installer, installs,
then detaches the source image. The first disk boot retains a recovery key, seals a key to the virtual
TPM and requests its own restart while Docker stays stopped. Two subsequent boots must open
through that seal, remove the empty password and reach setup. The rig checks setup choices,
opens Prepare, compares the installed images and services, and checks that the machine
identity, certificate authority and separate filesystem/LUKS identities survive the second boot.
On both disk boots it reads network status through the shipped host socket as uid/gid 10001 and compares the connected address with Node’s independent interface observation. It also sends canonical scan/join requests requiring `no_wifi` and forget requiring `not_saved` on the VM without a radio. Each boot waits for the observer’s initial worker pass to finish, then creates a saved Wi-Fi profile, changes its password under the same id and deletes it outside Waitron. The rig looks for up to three minutes for the running monitor to update the boot copy and host status, without starting the worker by hand. It then stops observation for the worker and socket-forget checks, so a background pass cannot take their lock. Before leaving a changed password for the next boot, it stops and disables the monitor and waits for the worker to finish. The next boot checks startup publication before enabling the monitor again, so that check still exercises independent boot repair. The probe compares measured boot files before and after these operations. This checks saved-profile handling without a radio; real Wi-Fi reachability and physical restart/power-cut qualification wait for the Box status buttons. It checks the 512 MiB EFI and 1 GiB boot partitions and the six btrfs areas.
The rig compares registers 8 and 9 between stick and disk, requires one extension of register 15,
and compares the kernel, startup image, start menu, kernel options and Debian's signed loader files across the disk boots. It
copies the retained record to a private scratch disk inside the container’s `/run` and uses its
key to independently open the installed LUKS container read-only; only the pass/fail receipt leaves
that private folder. A successful install must also report its systemd unit as successful. Serial logs and QEMU
arguments show each phase; screenshots and observed JSON sit beside them.
Copy the small evidence files you need, leaving target.img and firmware-variable copies
inside the disposable container.

`--case installed-not-locked` installs on an emulated PC with no security chip and marks the disk as
not locked, which also puts the option `rd.waitron.not-locked` on the installed box's kernel command line. The box must then start twice by itself, up to setup. The rig checks that the disk's header
holds one key slot and the mark, the same before and after those starts, and that each start reports
the empty password. It skips the register and recovery-key checks.

The source is attached read-only. Its installer runs with a temporary overlay, so boot-time
writes stay in memory. The writer takes no device argument. It requires the rig’s machine name, exactly one
non-source disk, the target’s virtio serial, no mounts or holders and an all-zero disk. Before partitioning, it checks the security chip and Secure Boot.
Only `WAITRON_DISK_NOT_LOCKED=yes` accepts the reader’s `no-tpm` or `secure-boot-off`
answer. A failed command or unrecognised answer stops the writer even then.
It writes EFI and boot partitions, then a marked LUKS2 container holding btrfs with six areas:
the system (`@rootfs-a`), `/opt`, images, volumes, logs and host state. The kernel, startup image
and kernel options (`start.cfg`) go in `/boot/a`. A system update makes the second system, `b` (below). The EFI partition
holds Debian's signed shim (as `BOOTX64.EFI`), GRUB and MokManager, with the start menu, `grub.cfg`,
beside them. The USB stick starts through the same signed files with a menu of its own. The startup image attempts the chip once and extends register 15 before any empty-password
bootstrap fallback. With `rd.waitron.not-locked` on the kernel command line it skips the chip attempt, still tries to extend register 15, and carries on if that fails. It does not read the mark in the disk's header. The first-start service accepts bootstrap, completed chip enrolment and an
opened disk with the expected slots, including one chip key for each of two systems.
On a disk marked as not locked it accepts only the empty key and master-key slots.
When the chip opened the disk, it first removes a chip key that a cut-off change left half-done. The rig requires every chip key to be bound to registers 5, 7, 8, 9 and 15. It counts an enrolled master slot only when a token names
its slot, box and master key.
A separate read-only gate holds both Docker’s service and socket until the empty password is gone, except on a disk marked as not locked.
Startup also checks the mounted filesystem and its encrypted backing before Compose. Disk boots
use the shipped kernel, startup image and boot arguments. The rig adds observation commands to
the shipped first-start and app-start units without replacing their startup commands.
The installed payload contains no installer writer or installer unit. Startup uses `/health`
after you complete setup; the setup-only evidence is emitted only while that route exists.
Guest package notices are kept under `/app/third-party`.

Both routes are development rehearsals in QEMU. Every case except `recipe-setup` uses firmware holding
Microsoft's keys, with Secure Boot on. `recipe-setup` still supplies a temporary startup
unit and boots its kernel directly, so it does not test Secure Boot. The startup image, the start
menu and `start.cfg` are not signed: the disk key's registers 8 and 9 cover them.
An emulated PC is slower than a real box, so before its network checks the rehearsal lengthens the installed box's own time limits
for network commands and host requests, inside the emulated box only (`liftedLimits` in `run.mjs`).
The USB drive requests keep the shipped limits, and so do the upgrade cases, except `upgrade-goes-back` with a
bucket (below).
The network checks say nothing about whether a real box meets the shipped limits.
Use only disposable disks with no venue data. A disk with an enrolled master slot can use the
master key on its attached console when the chip refuses. Reinstall a rehearsal disk whose
initial chip enrolment failed before it could gain a master slot.
Virtual TPM startup is a development check. Secure Boot on physical machines, another-stick refusal,
missing-container/no-console behavior, the failure page, recovery screen and key sheets,
update resealing, kiosk and physical box/stick/Android qualification remain release gates.
This development image carries no theft-protection or release-readiness claim.
Protected encryption before go-live remains required.

## Read a USB drive

Run `--case installed-usb-drive` in the same tool container after building the recipe:

```sh
docker exec -w /source -e B3_INSTALLER_IMAGE=/work/output/waitron-install-dev.img \
  waitron-b3-rehearsal node bench/box-installer/run.mjs \
  --case installed-usb-drive --run-dir /work/usb-drive
docker cp waitron-b3-rehearsal:/work/usb-drive/usb-drive.json "$inputs/results/"
```

It installs and starts the box as `installed-setup` does, without the setup screen checks. Before
the disk boot it makes an exFAT image in the run folder holding one file named like a backup
archive, 4.4 GB of random bytes by default (set `B3_USB_FILE_BYTES` for a quicker run), and records
its SHA-256. Once the box serves, the rig plugs the image in as a USB disk through QEMU's monitor.
Inside the guest, user 10001 asks the box's host socket to list drives, and the rig requires one
exFAT drive marked readable. User 10001 in the app container then reads the file and its hash must
match. The rig then asks the host to release the drives and requires at least one released and the
file gone from the container. `usb-drive.json` holds the answers. The image needs about 4.5 GB of
free space in the tool container; it goes when the container does.

## Check a manual upgrade and interrupted recovery

Supply a synthetic preproduction state archive as `B3_UPGRADE_STATE`, with its producer
and operator TLS environment in the adjacent `<archive>.json`. Keep operator TLS settings
in that deployment environment rather than the credentials file. The fixture must contain one fiscal sale
and one open order with a line; the rig checks those facts and compares their rows after
each operation. Build the fixture with the same migration set as the image.

After building the recipe above, run `upgrade-manual` or `upgrade-power-cut` with
`B3_INSTALLER_IMAGE=/work/output/waitron-install-dev.img` and
`B3_UPGRADE_STATE=/inputs/source-state.tar`. Use a separate `--run-dir` for each case.
The manual case first injects a failed online trial and checks that the app’s container and
start time, issued sales and open order stay unchanged. It then requires a real online capture
through the read-only Linux mount and a successful disposable-copy sale. It forces the next
test sale to fail, checks automatic rollback and checks the restart policies after reboot.
The power-cut case kills QEMU during the initial copy and during restore, then checks that
Waitron recovers by itself both times.
The guest needs real internet time synchronisation.

`upgrade-goes-back` takes the same inputs and runs the step that applies an offered version at night
(`apply-offered-upgrade`), with throw-away signing keys and stand-ins for the download. The timer and
`waitron.sh` do not run. The new version is the installed app with the files that a
release build changes, which `B3_UPGRADE_RELEASE` names. The rig first marks the archive's open order
abandoned. It kills the new server once that listens and
has kept its declaration, and requires the old version, with the same sales and orders and without
that declaration. It then offers the same build again as 0.0.3, cuts the power while that opens, and
requires Waitron to open on it by itself at the next start.

Make those files from a throw-away copy of the source, not a git checkout, because the script adds a
declaration that must never be committed. Run `pnpm install --frozen-lockfile` in this checkout first, and
pass the same producer as the state archive's `.json`:

```sh
source_copy=$(mktemp -d)
tar -xf "$inputs/source.tar" -C "$source_copy"
WAITRON_PRODUCER_NAME='PRODUCER PERSON' WAITRON_PRODUCER_TAX_ID=00000000T \
  WAITRON_PRODUCER_ADDRESS='1 Example Street, 00000 Nowhere (Province), Spain' \
  bash bench/box-installer/release-files.sh "$source_copy" "$inputs"
docker cp "$inputs/release-0.0.2.tar" waitron-b3-rehearsal:/inputs/
# Copy your state archive to /inputs/source-state.tar in the same way, with its .json beside it.
docker exec -w /source -e B3_INSTALLER_IMAGE=/work/output/waitron-install-dev.img \
  -e B3_UPGRADE_STATE=/inputs/source-state.tar -e B3_UPGRADE_RELEASE=/inputs/release-0.0.2.tar \
  waitron-b3-rehearsal node bench/box-installer/run.mjs \
  --case upgrade-goes-back --run-dir /work/goes-back
```

For the manual rollback check, run the same command with `--case upgrade-manual` and a fresh
run directory. With `B3_UPGRADE_RELEASE` set, this case runs the host's manual apply command,
kills the new server and compares the old images, sales, orders and fiscal records.
Leave that variable unset for the manual trial and sale checks above.

Add `-e B3_UPGRADE_BUCKET=1` to run the first half of `upgrade-goes-back` with a bucket. The state
archive must then name the bucket `rehearsal` at `http://127.0.0.1:7070`, region `us-east-1`, with
the access key `rehearsal` and the secret `SYNTHETIC-bucket-secret`; an S3 server from the app's own
image answers there inside the emulated PC. The new version never answers healthy, and it is killed
only once Litestream has written a new folder to the bucket and moved its counter in `venue.db`. The
box waits ten minutes for it instead of three.

The repository has no script that builds either state archive.

Each `upgrade-goes-back` run leaves about 160 MB in the tool container's `/run`, which holds 512 MB. When
no run is going, delete the `/run/waitron-b3-tpm-*` folders there before the next one.

These current-build synthetic checks create no qualified historical release in the index.

## Update a copy of the system and try it

Eight cases in `system-update.mjs` drive the box's own update: its two services
(`waitron-system-update@prepare` and `@restart`), the trial and the return. All but
`system-update-asked` start the services directly; the button is not part of them. Seven cases start
from a copy of one installed disk, which the eighth makes.

An update installs something only if the image is older than the day it updates to. So build an image
with Debian's packages of an earlier day and with the oldest Docker still in use on a box, in a tool
container that stays up (its own command ends after three hours):

```sh
docker run -d --name waitron-b3-rehearsal --cpus 4 --memory 8g --memory-swap 8g \
  --privileged --tmpfs /run:rw,mode=0700,size=512m --tmpfs /tmp:rw,size=2g \
  waitron-b3-tools:rehearsal sleep infinity
# Copy in the source and the inputs and install the packages, as in the first section. Then:
docker exec -w /source waitron-b3-rehearsal sh -c 'printf "%s\n" "[Distribution]" \
  "LocalMirror=https://snapshot.debian.org/archive/debian/20261101T235959Z" \
  > deploy/box/mkosi.local.conf'
docker exec -i waitron-b3-rehearsal \
  sh -c 'cat > /source/scripts/box/system/docker-packages.txt' <<'EOF'
docker-ce=5:29.9.3-1~debian.13~trixie
docker-ce-cli=5:29.9.3-1~debian.13~trixie
containerd.io=2.4.2-3~debian.13~trixie
docker-compose-plugin=5.7.0-1~debian.13~trixie
docker-buildx-plugin=0.39.0-1~debian.13~trixie
EOF
docker exec -w /source waitron-b3-rehearsal bash deploy/box/build.sh /inputs /work/output
# Put this checkout's Docker versions back: the cases below install them.
docker cp scripts/box/system/docker-packages.txt \
  waitron-b3-rehearsal:/source/scripts/box/system/
```

Never commit `mkosi.local.conf`. Between 1 November and 25 December 2026 Debian released 13.8 and
new kernels. The recipe still writes yesterday's date on the box, so `B3_SYSTEM_FROM` corrects it.

Make the base disk once. It needs the state archive and release files of `upgrade-goes-back` (above):

```sh
docker exec -w /source -e B3_INSTALLER_IMAGE=/work/output/waitron-install-dev.img \
  -e B3_UPGRADE_STATE=/inputs/source-state.tar -e B3_UPGRADE_RELEASE=/inputs/release-0.0.2.tar \
  -e B3_SYSTEM_FROM=2026-11-01 \
  waitron-b3-rehearsal node bench/box-installer/run.mjs \
  --case system-update-base --run-dir /work/system-base
```

It installs onto a 20 GiB virtual disk, starts the box, loads the archive with its one sale, and
keeps the disk, the firmware's settings and the emulated chip in `/work/system-base`. Then run any
case by itself, one at a time, each with a new folder. `B3_SYSTEM_DATE` is the day in
`scripts/box/system/tested-date.mjs`. All but `system-update-asked` first give the
box this checkout's Docker versions, as a Waitron upgrade would:

```sh
system_case() {
  docker exec -w /source -e B3_INSTALLER_IMAGE=/work/output/waitron-install-dev.img \
    -e B3_SYSTEM_BASE=/work/system-base -e B3_SYSTEM_DATE=2026-12-28 \
    waitron-b3-rehearsal node bench/box-installer/run.mjs --case "$1" --run-dir "/work/$1"
}
system_case system-update-accept
```

- `system-update-accept`: the update is accepted, and the sale and its fiscal record are unchanged.
  The case also requires each check by name, the trial's mark and notes that `grub-editenv` reads. Its
  log gives the free bytes of the system part and the boot part after each step (`A2412_FREE`).
  Then the box updates once more, from `b` to a new `a`, to the day after `B3_SYSTEM_DATE`, so that
  day must be over too.
- `system-update-asked`: the same update, prepared and started through the box's socket as the server
  does it. It also asks out of turn: a restart before the copy, and a second prepare at once.
- `system-update-stopped`: Waitron is kept stopped in the copy. The box must return within the
  trial's limit, with the reason.
- `system-update-power-cut`: the power goes while packages are unpacked, once the new disk key's slot
  is written, and during the trial. That last cut comes only once the new Docker runs every container
  that ran before. The copy's internet time service is switched off, so its clock check cannot pass
  and the box cannot keep the update first. The old system must then have its old Docker packages and
  run the same containers from the same images, with the sale and its fiscal record unchanged. The box
  starts Waitron with `--pull never`, so it cannot have downloaded an image.
- `system-update-broken-copy`: a copy with a key for other registers, one with a disk part that does
  not mount, and one without its kernel. Each time the PC must restart by itself, so a question for
  the master key fails the case.
- `system-update-old-system`: after an accepted update, the offered version 0.0.2 is installed and a
  file in `/usr/local/lib/waitron` changed. The old system, with its older file, must then run 0.0.2.
  The new system must have this checkout's Docker versions, and the old one those it had before.
  `waitron.sh` does not run: the rehearsal changes that file itself.
- `system-update-record`: records a start of each system for `scripts/box/system/fixtures/`. Copy
  everything in the run's `evidence` folder there, except `lost+found`, and update the dates and
  versions in its README. One case in `start-record.test.mjs` quotes the start of the boot part's id.

`system-update-old-system` and `system-update-power-cut` fail if the image already holds this
checkout's Docker versions. The passes of 29 December 2026 had one Docker on both
systems. On 30 December both passed from Docker 29.9.3 to 29.10.2.

The emulated PC gets 4 processors and keeps the box's own time limits. The passes of 29 and
30 December 2026 did not: a patch that is not committed made those limits three times longer, so the trial had thirty
minutes instead of ten. The return in `system-update-stopped` took about 25 minutes, so a return
within the real ten minutes has not been shown. For `system-update-asked` three more limits had to be
three times longer: the box's 14 seconds for one request (`waitron-box.sh`), the 10 seconds of its
commands (`system-host.mjs`) and the case's own 15. The restart needed 14.4 seconds, and with the real
limits it got no answer. These cases, like the upgrade cases, run with QEMU's `restrict=off`, which
opens the whole network to the emulated PC. The box needs Debian's servers and internet time.

Each run prints how long it took, keeps its logs, and deletes its disk, also when it
fails. The base stays until you delete `/work/system-base`. Allow room for two more copies of its disk
during `system-update-broken-copy`.

## Remove the rehearsal resources

After retaining the small results, remove your rehearsal resources. Do not remove
shared images, volumes or build caches. Export the image first with `docker cp`
if you need it; otherwise deleting this container also deletes the built image.

```sh
docker stop waitron-b3-rehearsal
docker rm waitron-b3-rehearsal
docker image rm waitron-b3-tools:rehearsal "$app" waitron-b3-agent:rehearsal waitron-b3-tunnel:rehearsal
docker image rm waitron-b3-release:rehearsal # only after upgrade-goes-back
rm -rf "$inputs" "$source_copy"
```

## Enter a master key on the box

Run the installed-setup command with `--case preboot-local` and a fresh run directory.
The rehearsal adds the public test key from `scripts/box/disk-start.test.mjs` to the
virtual disk, then starts it with a different virtual security chip.

Connect to `keyboard-monitor.sock` in the run directory with a Unix socket client.
Use QEMU’s `screendump` to check the Spanish and English prompt. Send each character
with `sendkey`, using lowercase letters, `spc` between groups and `ret` to submit.
Try a typo and the wrong key from the test. Check that each leaves the same refusal
and an empty field. Enter the test’s grouped master key. Check `keyboard.json` for
a ready disk opened by the master key and inspect the serial log for any typed text.
Use only these public fixtures. The monitor can echo its commands.
