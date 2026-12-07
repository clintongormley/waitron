# A950-LATER unsigned spare-box rehearsal

Time a checked commit upgrade on the M710q spare. The owner selected
“Unsigned test now (Recommended)”. The 6 December 09:09 relay in Lane F `questions.md` asks to
“measure how long an upgrade takes on the real hardware and whether it fits the overnight window”.
Run after watcher clearance.

**Set up the spare.** Book the box and console with its operator. Get the intended venue's saved
upgrade hours and time zone from the operator. If the hours are unknown, label the 03:00–05:00
default comparison. Cleared hours give no install window. Disconnect the normal disk and venue LAN.
Boot dedicated test storage on an isolated lab subnet with internet for public builds and time
service. Record any difference in disk type or connection. Use a standalone **Prepare** venue
with synthetic data. Verify the saved environment is `preproduction` and the upgrade timer is off
before and after each attempt.
[Checked installs](../../../deploy/README.md#checked-manual-upgrades)

**Time a cold image download.** Before installing A, use an empty Docker data directory on the test
disk. Time `docker pull` for the public `main` images `waitron`, `waitron-print-agent` and
`waitron-tunnel` under `ghcr.io/clintongormley/`. Record elapsed time and the returned digests.
[Image names](../../../deploy/compose.yml)

**Measure a fresh candidate.** On the test disk only, boot the box recipe, then run the retained
installer with `--reset install 490f6335edf7f1812e2e9eedb76fe17584a64315` before setting up Prepare.
Seed a synthetic fiscal sale and open order with a line, or reuse an existing synthetic fixture
with those rows near the venue's state size. Record state size.
Run the retained `/opt/waitron-host/waitron.sh install 7ac2d7d8c0d09efc7d4c4487eb91020daf27a475`
as root with no B image and A's cache in place. Record which retained installer ran. Require
exit 0, a passed online trial, readiness, the disposable copy sale and healthy B.
[Commit builds](../../../deploy/README.md#trying-a-branch-before-it-merges) ·
[1 December checks](2026-12-01-a950-branch-prerelease-rehearsal.md#1-december-2026-two-commit-rehearsal)

**Time recovery.** Reset the test disk to A with the same command and reseed. Repeat B with the
cache left in place. Give the bench's port blocker a deadline and use
it at the stopped copy step. Require exit 1 for readiness, with `awaiting-choice` and `copied=true`
in the installed command's `status`.
Release the blocker and run `restore`. Require healthy A at the first start. If the blocker misses,
reset to A and repeat the held attempt once. Record a named failure if it misses again.
[Existing copy probe](../../../bench/box-installer/README.md#check-a-manual-upgrade-and-interrupted-recovery)

**Judge the window.** Time source download and build, online trial, stopped copy, final checks and
Restore from the logs, Docker events and read-only markers. Project from the first half-hour tick
inside the intended window. For offered preparation, use the public image pull time plus the fresh
trial time. Report the local commit build time separately. Preparation through trial completion
must finish by 30 minutes before closing. Add the successful run's remaining time for healthy B.
For healthy A, add the held run's stopped time and manual Restore. Both must fit before closing.
Report operator wait separately, both margins and any missing timing. This is a projection from
matching migrations, public image downloads and manual Restore. The first two signed releases
supply evidence for the signed path.
[Timer](../../../deploy/box/waitron-upgrade.timer) · [Offered install](../../../scripts/box/upgrades/cli.mjs#L304)

Keep raw logs outside Git and add the measured result here. Have the operator restore the venue
disk and network and confirm the spare starts and reaches ready. Expect one result note, about 30
disposable probe lines and zero tracked product or test changes.

## 6 December 2026 cold download result

The three public `main` images downloaded in 18.344 seconds on the Lenovo M710q (Core i7-7700T,
NVMe disk, Debian 13) over the test box's home network. The sequential `docker pull` commands ran
against a separate Docker daemon and container runtime with an empty image store.

| Image | Manifest digest |
| --- | --- |
| `waitron` | `sha256:50f528678b1091dd905116d0e857162df4d983eabc9e510ebbf0429a386fb649` |
| `waitron-print-agent` | `sha256:24a8ec201f803642ad93e77da0d63cce8a1df064198718a7ac37ae9008f5c132` |
| `waitron-tunnel` | `sha256:1f59b84647e0909b8bd4c8ed04f7bccc5671541e342f135701f315cb1312bf92` |

For the default 03:00–05:00 window in `Europe/Madrid`, a 03:00 start leaves about 89 minutes
and 42 seconds after this download to finish the trial by 04:30. The checked upgrade and Restore
still need timing before you can judge the whole window. The box's disk already held an installed
stack and shared test resources. The reset clears the installed stack's named volumes, so the two
checked installs need separate test storage. After removing the temporary download store, the
original app container was still healthy, its setup status returned HTTP 200, and the upgrade timer
was inactive. [Reset implementation](../../../deploy/waitron.sh#L1483-L1507)

## 7 December 2026 checked upgrade and Restore result

Both paths fit the default 03:00–05:00 `Europe/Madrid` window in the projection below. The watcher
cleared the use of the M710q's own NVMe disk and test network on 6 December at 17:57 and 18:11 CET.
The box held a synthetic preproduction Prepare venue. Its two seeded copies used 13.46 MB and
13.41 MB of state, each with a fiscal cash sale and an open order with one line. The automatic
upgrade timer stayed off during the rehearsal.

The installed `/opt/waitron-host/waitron.sh install <commit>` upgraded
[A](https://github.com/clintongormley/waitron/commit/490f6335edf7f1812e2e9eedb76fe17584a64315)
to [B](https://github.com/clintongormley/waitron/commit/7ac2d7d8c0d09efc7d4c4487eb91020daf27a475).
The commits differ only in two guide headings, so this run used matching migrations. The retained
command loaded B's driver, passed the online trial and readiness, made a €1.00 VeriFactu sale on
the disposable copy, and exited 0 with B healthy on its first start. The live venue still held
one fiscal record after the copy sale. The full command took 128.61 seconds to reach healthy B.
BuildKit logged 41.7 seconds to load B's git source and recorded 51.72 seconds across the three
image builds. The stopped interval from the app stopping to the readiness container being
created was 1.39 seconds.

After resetting and reseeding A, the second trial passed. The probe held port 443 after the
stopped copy began. The readiness container exited 1 while the probe held the port, and the
installer exited 1 with `awaiting-choice` and `copied=true`. The stopped interval to readiness
container creation was 1.67 seconds. The driver released the port and started Restore 0.40 seconds
after the installer exited. Restore reached healthy A on its first start in 7.36 seconds.

| Step from the 03:00 timer tick       | Measured intervals used                                        | Projected local time | Margin          |
| ------------------------------------ | -------------------------------------------------------------- | -------------------- | --------------- |
| Preparation through the 04:30 cutoff | 18.344 s download + 2.268 s online capture and trial           | 03:00:21             | 1 h 29 min 39 s |
| Healthy B by 05:00                   | Preparation + 18.035 s after the trial                         | 03:00:39             | 1 h 59 min 21 s |
| Healthy A by 05:00                   | Preparation + 3.007 s to the held result + 7.365 s for Restore | 03:00:31             | 1 h 59 min 29 s |

The projection uses the online capture container's creation and the installer's trial-passed message,
followed by the time to the relevant exit or verified health. The table leaves operator wait as a
separate interval. The local git fetch and builds belong to the manual source install, and the
download time comes from the three public `main` images measured on 6 December. The first two signed
numbered releases still need their own rehearsal with actual offers, verification and migrations.
[Timer](../../../deploy/box/waitron-upgrade.timer) · [Offered install](../../../scripts/box/upgrades/cli.mjs#L304)

The first baseline build stopped before the reset because Docker's configured `docker0` bridge was
missing. A disposable container reproduced the error. Recreating the bridge from Docker's saved
configuration fixed that command without restarting Docker. After the rehearsal, the original
build returned to preproduction setup with HTTP 200, the app and print agent were healthy, the
timer was inactive and the installed command showed no pending upgrade. The other lane's container
IDs, volume names and image tags matched their values before the run.
