# A950-LATER unsigned spare-box rehearsal

Measure whether a checked commit upgrade and recovery fit the overnight window on the M710q
spare (`192.168.10.135`). Lane F `questions.md`, WATCHER 6 December 09:09, relays the owner's
“Unsigned test now (Recommended)”. Run after watcher clearance.

**Before you run.** Book the box and confirm hands-on console access. Disconnect the venue's
normal disk and boot dedicated test storage with the box recipe. Use a standalone **Prepare** venue with synthetic
data. Confirm its saved environment is `preproduction` and the lab can reach public build and
time services with venue routes and credentials absent. Check that `waitron-upgrade.timer` is
off before and after each attempt. Use the unedited retained installer with public build sources.
[Checked installs](../../../deploy/README.md#checked-manual-upgrades) ·
[Commit refs](../../../deploy/README.md#trying-a-branch-before-it-merges)

**Baseline and recovery.** Use the same two refs. [1 December rehearsal](2026-12-01-a950-branch-prerelease-rehearsal.md#1-december-2026-two-commit-rehearsal)

```sh
sudo bash /opt/waitron-host/waitron.sh install 490f6335edf7f1812e2e9eedb76fe17584a64315
sudo bash /opt/waitron-host/waitron.sh install 7ac2d7d8c0d09efc7d4c4487eb91020daf27a475
sudo bash /opt/waitron-host/waitron.sh status
sudo bash /opt/waitron-host/waitron.sh restore
```

Run the first install for A. Before trying B, seed a VeriFactu sale and an open order with a line.
Capture HTTPS `/health`, the build and image IDs, Compose and read-only fingerprints of the sale,
fiscal and order rows. Start the first B attempt cold, with no prebuilt B candidate, and record
any cache inherited from A. Adapt the bench's copy probe to the installed command on the test disk.
Give the blocker a preset expiry and bind HTTPS port 443 at the stopped copy, before readiness.
Require exit 1, the bind refusal and `status` showing `awaiting-choice` with `copied=true`. Release the blocker
before Restore. Require A healthy on its first start with matching Compose, image IDs and rows.
[Row checks and blocker](../../../bench/box-installer/README.md#check-a-manual-upgrade-and-interrupted-recovery)

**Successful retry.** Run the B install unblocked with the cache left by the first attempt.
Require exit 0, passed online trial and readiness, and a €1.00 VeriFactu cash sale on the disposable
copy. Require healthy B, matching live row fingerprints and the guide headings “Make screen
text bigger” and “Agranda el texto de la pantalla”. [Acceptance checks](2026-12-01-a950-branch-prerelease-rehearsal.md#1-december-2026-two-commit-rehearsal)

**Timing and pass rule.** Before running, read the saved hours in Box status and record the venue
time zone. Use 03:00–05:00 when settings are absent. Cleared or unreadable hours give no window
verdict. Timestamp installer output, Docker events and read-only upgrade marker observations.
Time candidate download and build, the online trial, the stopped copy through `copied=true`, and
the final checks through healthy reopen. Also record Restore time and the operator's wait. Use
combined intervals or upper bounds where the logs lack a boundary. Compare the cold attempt
through healthy A and the cold preparation plus the retry's stopped phase through healthy B with
the window starting at opening. Pass if both behavior checks and both timing comparisons pass.
Report each margin or overrun and the time left at the end of preparation alongside the offered
install's 30-minute start allowance.
[Saved window](../../../deploy/README.md#recover-the-overnight-upgrade-settings) ·
[Offered install](../../../deploy/README.md#rehearsing-an-offered-install)

Keep one run note and the raw logs outside Git with hardware, disk, fixture size, cache state,
timings, exit codes, health and row evidence. Stop the rehearsal box and disconnect its test disk.
Expect about 30 lines of disposable probes and zero tracked product or test changes. Signed pulls
and release-to-release qualification wait for the first two real releases. Offers, scheduling and
automatic rollback remain open.
