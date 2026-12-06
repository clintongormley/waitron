# A950-LATER unsigned spare-box rehearsal

Time a checked commit upgrade on the M710q spare (`192.168.10.135`). The owner selected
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

**Measure a fresh candidate.** On the test disk only, boot the box recipe, then run the retained
installer with `--reset install 490f6335edf7f1812e2e9eedb76fe17584a64315` before setting up Prepare.
Seed a synthetic fiscal sale and open order with a line, or reuse an existing synthetic fixture
with those rows near the venue's state size. Record state size and read-only row fingerprints.
Run the retained `/opt/waitron-host/waitron.sh install 7ac2d7d8c0d09efc7d4c4487eb91020daf27a475`
as root with no B image and A's cache in place. Record which retained installer ran. Require
exit 0, a passed online trial, readiness, the disposable copy sale, healthy B and matching live rows.
[Commit builds](../../../deploy/README.md#trying-a-branch-before-it-merges) ·
[1 December checks](2026-12-01-a950-branch-prerelease-rehearsal.md#1-december-2026-two-commit-rehearsal)

**Time recovery.** Reset the test disk to A with the same command, reseed and capture this run's A
baseline. Repeat B with the cache left in place. Give the bench's port blocker a deadline and use
it at the stopped copy step. Require exit 1 for readiness, with `awaiting-choice` and `copied=true`
in the installed command's `status`.
Release the blocker and run `restore`. Require healthy A at the first start with its original
Compose, image IDs and row fingerprints. If the blocker misses, record the missed check.
[Existing copy probe](../../../bench/box-installer/README.md#check-a-manual-upgrade-and-interrupted-recovery)

**Judge the window.** Timestamp the logs, Docker events and read-only upgrade markers. Record
source download and build, online trial, stopped copy, final checks and Restore. Combine intervals
when a boundary is hidden. Project from the first half-hour timer tick within the intended window.
Preparation from invocation to trial completion must finish by 30 minutes before closing. Healthy B
and projected healthy A must fit before closing. For A, combine fresh preparation, the failed run's
stopped time and manual Restore time. Record operator wait separately. Report the margins or the
failed check. This fixture uses matching migrations and measures local builds and manual recovery.
Signed image pulls, real migration differences and automated offers and rollback need later evidence.
[Timer](../../../deploy/box/waitron-upgrade.timer) · [Offered install](../../../scripts/box/upgrades/cli.mjs#L304)

Keep raw logs outside Git and add the measured result here. Hand the spare back with its normal
storage and network restored by the operator. Expect one result note, about 30 disposable probe
lines and zero tracked product or test changes.
