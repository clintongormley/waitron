# A950 Step 7 · Signed overnight rehearsal

> **2026-12-27:** The installed service now runs `install-offered-upgrade` itself, with a 60-minute
> limit, and the USB recipe and a checked upgrade switch the timer on. The temporary drop-in below is no longer needed, and
> an attempt that is cut off recovers by itself. See the
> [nightly install plan](2026-12-27-a-a950-nightly-install.md).

Measure whether a standalone box can install a signed offer and, if its checks fail, reopen the
old release before the overnight window ends. Use the first two real releases as directed in the
6 December 09:09 Lane F owner relay. The M710q result projects that both unsigned paths fit
03:00–05:00 from cold public-image pulls, a checked commit install and manual Restore.
[Parent plan](2026-11-09-a950-shorter-upgrades.md) ·
[Unsigned result](2026-12-06-f-a950-unsigned-spare-rehearsal.md#7-december-2026-checked-upgrade-and-restore-result)

**Set up the spare.** Use an isolated standalone preproduction box with synthetic data, an
operator console and a local test inbox. Verify the first release can show offered upgrades and
rollbacks in Box status. Take a baseline with a fiscal sale, closed orders and ten minutes of
quiet. Publish the second stable release to this box alone through the existing signed offer
workflow. Record the releases, image digests, state size, saved hours and venue time zone. Leave
the published offer paused for other boxes.
[Publishing](../../operations/release.md#offer-a-release-to-a-group)

**Time the installed path.** On the spare only, add a temporary systemd drop-in that selects
`install-offered-upgrade` and lifts the check-only service's 90-second limit for the measured run.
Reuse the real timer and its window condition. Record the scheduled tick, actual start, offer and
release verification, cold digest pulls, online capture and trial, final recheck, and healthy
reopening. Reset the isolated baseline and repeat with the existing port blocker to force a
stopped readiness refusal. Let the installer finish its recovery. Record when Box status shows
**Last offered upgrade** and when the test inbox gets the `upgrade.rolled_back` email.
[Timer and service](../../../deploy/box/waitron-upgrade.service) ·
[Offered install](../../../deploy/README.md#rehearsing-an-offered-install) ·
[Port blocker](../../../bench/box-installer/README.md#check-a-manual-upgrade-and-interrupted-recovery)

**Pass rule.** The signed trial and final recheck finish by 04:30 for the default 03:00–05:00
window. Both runs reach verified health before 05:00, with the expected release, result and original
live fiscal record count. The rollback is automatic and provides the status and email above.
Otherwise record the failing stage. Use these timings, including the delay to the first half-hour
tick, to assess the existing 60-minute minimum and 30-minute post-trial reserve. Record the actual
margins and data size tested. Remove the drop-in, restore the spare's prior timer state and pause
the test offer. Keep the timings and outcome in this file and raw logs outside Git.
[Current cutoff](../../../scripts/box/upgrades/cli.mjs#L257)

The rehearsal changes zero tracked product or test lines. Use its result and the parent plan's
capacity and interruption evidence to plan activation separately. Settle what happens to timers
already enabled for checks and how the running box recovers from an interrupted automatic attempt
before changing the installed service.
