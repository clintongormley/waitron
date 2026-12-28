# A2566 · Keep the last sale off the box before an upgrade

## Reuse search

Source read at `2391a152b1`, no rehearsal yet. Searched box scripts, server, stream and plans for `copyStoppedTree`, `assertUpgradeQuiet`, `stopFor`, `checkShutdownUpload`, `runForShutdown`, `publishCapture` and `upgrade.waiting`.

- Keep [A950’s rollback](2026-12-27-a-a950-go-back.md), stopped copy and ordinary shutdown. Extend the checks around the stop (`host.mjs:220–243,478`). Skip Go live’s `stopFor` because a full upload would close tills. Use A1418’s live position check while trading.
- Extend scheduled delivery. `backup-supervisor.ts:417–459` excludes Cloud and `backup-sweep.ts:492–500` returns before Cloud delivery on the checked path. Reuse `cloud-archive-target.ts:330–357` unchanged, [H’s files](2026-12-26-a2330-backup-growth.md) and [K’s restore checks](2026-12-27-k-a1159-restore-space.md). Check O’s safe copy before building. A2555 commits `5dbde84446` to `8e6272caae` concern failed starts.
- **Current design** stays as built for terminal and Box status (no drawing, DESIGN.md:6002–6006, 7 December 2026). Alerts follow List rows (1571–1572, 13 and 27 December).
- **Pieces used** are `widgets/alert-row.ts`, `screens/box-status-rows.ts`, `i18n/alert-messages.ts` and typed confirmation in `deploy/waitron.sh:1493`. Send words to P first, including alerts and guides in five languages. Invoice or chain changes go to the owner.

## Recommendations for the watcher

1. **Failure.** At night stay on the old version, warn managers immediately and retry next night. By hand explain the risk and ask before stopping. Default to Stop after 60 seconds or without a terminal.
2. **No remote backup enabled.** Proceed with the local copy. Unreadable settings or an unsupported server mean failure.
3. **Time.** Allow 20 minutes while open. At night reserve 30 minutes in both the venue window and 60-minute service budget. H measured 829 seconds before transfer for five years. Slow links could miss every night.
4. **Safety fix.** Allow typed consent for this attempt immediately. Recommend manager consent from Dashboard after two missed nights if the console is inaccessible. Ask the owner before adding that choice or any automatic exception.
5. **Recovery.** Tell managers to install the previous release for the pre-upgrade file or unchanged live copy. A newer schema can prevent this once the new server moves the pointer (`supervisor.ts:516–558`, `restore-stream.ts:583`, `restore.ts:600–623`). Recommend keeping the pre-upgrade generation selectable. Ask the owner before expanding restore. Never discard newer sales.

## PR 1 · Upgrade by hand

- [ ] Before the first stop, ask the running server through a container-local socket via Docker exec. Bound both ends. Count append-only sales before the request and again under the stopped lock before installation (`venue-db.test.ts:335–340`). A change, even with an earlier sale date, reopens the old version and requires a fresh attempt. Leave recovery and ordinary stops alone.
- [ ] Confirm the signed recovery pointer and matching live upload position. Retry short checks until the deadline if live is the only route. This checks upload, not opening. Otherwise fall back to a fresh scheduled run after earlier work drains. Require one remote S3 readback with `rehearseShutdownBackup` or publication of this Cloud capture. Reject failed verification and stale or local-only success. Count pending only with [file download](../../operations/backup-verifier-release.md#switch-waitron-cloud-to-the-new-checker) available for restore to an empty box.
- [ ] Fail then pass `host.test.mjs` (late sale, refusal, consent), `backup-supervisor.test.ts` (mixed destinations, busy run) and `upgrade-backup.e2e.test.ts` (missing versus broken settings, catch-up, stale Cloud upload). Run existing `cloud-archive-target.test.ts`.

Land-check:
product: 260-410
tests: 320-530
files:
- scripts/box/upgrades/host*.mjs
- scripts/box/upgrades/transaction*.mjs
- scripts/box/upgrades/cli*.mjs
- apps/server/src/upgrade-backup*.ts
- apps/server/src/boot.ts
- apps/server/src/stream-host*.ts
- apps/server/src/backup-supervisor*.ts
- apps/server/src/backup-sweep*.ts
- deploy/README.md
- docs/operations/release.md

## PR 2 · Upgrade overnight

- [ ] Release server support before enforcing offers. A box that missed it defers and warns until upgraded by hand. Recheck quiet and time before backup and stop. Keep the stopped check, extending its lookback to backup start. Treat intervening trade as busy.
- [ ] On backup failure return 75 and save the reason and failure time in `recordWaiting`. Skip later ticks in that venue window, including across midnight. Show the manager bell warning until success or withdrawal. Keep the 14-day rule for other reasons.
- [ ] Fail then pass `cli.test.mjs` (cutoff, offline, next night, missed release), `box-host-client.test.ts`, `upgrade-alert.test.ts` and `alerts.test.ts` (translated warning). Check both themes and phone width with P.
- [ ] **Disk-loss proof.** Run both modes in `bench/box-installer/upgrade.mjs` with the PR 1 server image pinned by digest as the installed and recovery build. For live, S3 and Cloud, hold uploads, sell at 23:58 and show the older copy lacks the sale. Release at 03:00. At candidate installation discard the test disk. Restore on an empty box with the master key. Record elapsed time, release, sale ID and total appearing once.

Land-check:
product: 120-210
tests: 230-390
files:
- scripts/box/upgrades/cli*.mjs
- scripts/box/upgrades/host*.mjs
- apps/server/src/box-host-client*.ts
- apps/server/src/upgrade-alert*.ts
- apps/server/src/errors.ts
- bench/box-installer/upgrade.mjs
- apps/dashboard/src/i18n/alert*.ts
- apps/server/src/guide/*/box-status.md
- deploy/README.md
- docs/operations/release.md
