# A950 Step 7 · Overnight activation

A standalone box installs its signed offer while the venue is quiet and shows the result in Box
status. Reuse the supervised offered install and its automatic rollback. The owner cleared the
parent plan on 9 November at 22:04. The 6 December 09:09 relay in Lane F `questions.md` puts the
signed rehearsal on the first two real releases. The M710q unsigned run projected that both paths
fit 03:00–05:00 from cold public-image pulls, a checked commit install and manual Restore.
[Parent plan](2026-11-09-a950-shorter-upgrades.md) ·
[Physical result](2026-12-06-f-a950-unsigned-spare-rehearsal.md#7-december-2026-checked-upgrade-and-restore-result)

**Measure before activation.** Use the first signed release as a reporting-capable baseline and
publish the second as an offer only the isolated spare can take. On that box, temporarily point the
existing timer service at `install-offered-upgrade`. Time the actual tick, signed lookups and cold
digest pulls, online trial and recheck, and healthy reopening after success and after an induced
stopped readiness failure. Require automatic rollback and the existing status and email on the
reopened baseline. Record the releases, data size, clock and observed cutoff. Before activation,
record the applicable capacity, low-space and Linux power-cut results required by the parent plan.
[Publishing](../../operations/release.md#offer-a-release-to-a-group) ·
[Recovery rehearsal](../../../bench/box-installer/README.md#check-a-manual-upgrade-and-interrupted-recovery)

**Set the window from those runs.** Compare the existing 60-minute minimum with the wait to the
first half-hour tick, including timer delay, plus a measured preparation budget and enough time
for the slower of healthy upgrade or healthy rollback. Keep the existing 30-minute post-trial
reserve unless the evidence calls for more. Check the available time at admission and after the
trial. Keep saved hours and skip installation if a particular window is too short. The current
90-second service limit is for checking offers. Before changing it, name the bounded operations,
measure the remaining waits and use the Linux run to prove that a service interruption after a
stopped copy reaches recovery. Leave activation dormant if any of these checks fails.
[Current window](../../../scripts/box/upgrades/cli.mjs#L257) ·
[Current service](../../../deploy/box/waitron-upgrade.service)

**Switch the existing timer after qualification.** In `deploy/box/waitron-upgrade.service` and
`deploy/waitron.sh`, schedule the offered install for eligible ticks and retain the current offer
check when installation is paused or hours are cleared. Keep saved settings and signed offer
history. Propose switching manually enabled check-only timers at the same release as default
activation on newly built and upgraded managed boxes. Keep the reporting baseline requirement at
runtime because driver refresh can replace the unit before a candidate succeeds. Wire recipe
enablement in `deploy/box/build.sh`. Use the existing host lock and standalone and quiet checks.
[Driver refresh](../../../deploy/waitron.sh#L1197)

**Proof and size.** In `scripts/waitron-sh.test.mjs` and `scripts/box/upgrades/cli.test.mjs`, first
prove failures for the relevant timer wiring and the measured window boundaries in
`scripts/box/upgrades/cli.mjs`. Keep checks for pause, clear, slow trial and a previously enabled
timer. The signed spare run owns real dispatch and recovery. Update `deploy/README.md` and the
A950 backlog entry. Estimate 100–180 product lines and 160–260 test lines. Use the existing
settings, status and fiscal paths. Paired boxes remain out of scope.
