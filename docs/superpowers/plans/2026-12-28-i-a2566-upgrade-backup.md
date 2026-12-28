# A2566 · Keep the last sale off the box before an upgrade

## Reuse search

Source read at `2391a152b1`, no rehearsal yet. Searched box scripts, server, stream and plans for `copyStoppedTree`, `assertUpgradeQuiet`, `stopFor`, `checkShutdownUpload`, `runForShutdown`, `publishCapture` and `upgrade.waiting`.

- Keep [A950’s rollback](2026-12-27-a-a950-go-back.md), stopped copy and ordinary shutdown. Extend the checks around the stop (`host.mjs:220–243,478`). Skip Go live’s `stopFor` because a full upload would close tills. Use A1418’s live position check while trading.
- Reuse the ordinary manual run in `backup-supervisor.ts` and Cloud delivery in `cloud-archive-target.ts`. The shutdown rehearsal excludes Cloud. Keep `backup.destination_failed` (alert-sources.ts:330). It reports destination errors but cannot explain an upgrade timeout.
- **Current design** stays as built for terminal and Box status (no drawing, DESIGN.md:6002–6006, 7 December 2026). Alerts follow List rows (1571–1572, 13 and 27 December).
- **Pieces used** are `widgets/alert-row.ts`, `screens/box-status-rows.ts`, `i18n/alert-messages.ts` and typed confirmation in `deploy/waitron.sh:1493`. Send words to P first, including alerts and guides in five languages. Invoice or chain changes go to the owner.

## Recommendations for the watcher

1. **Failure.** At night stay on the old version, warn managers immediately and retry next night. By hand explain the risk and ask before stopping. Default to Stop after 60 seconds or without a terminal.
2. **No remote backup enabled.** Proceed with the local copy. Unreadable settings or an unsupported server mean failure.
3. **Time.** Allow 20 minutes while open. At night reserve 30 minutes in both the venue window and 60-minute service budget. H measured 829 seconds before transfer for five years. Slow links could miss every night.
4. **Repeated failures.** The owner chose “Wait for a manager” (watcher, 28 December 2026 at 13:09). Keep retrying each allowed night. Never skip a failed backup check because of the number of failures. A person at the box can still confirm a manual upgrade. PR 3 will let a manager agree on Box status to proceed on the next allowed night.
5. **Recovery.** Try the previous release for the pre-upgrade file or unchanged live copy. A newer schema can prevent this once the new server moves the pointer (`supervisor.ts:516–558`, `restore-stream.ts:583`, `restore.ts:600–623`). Restore has no new choice of an earlier generation. A fixed release may be needed.

## PR 1 · Upgrade by hand

- [ ] Check the release and refuse paired boxes before backup. Check space for the stopped copy before and after the backup. If the second check refuses, the finished backup stays in place and the old version keeps serving.
- [ ] Ask the running server through a container-local socket via Docker exec. Bound both ends. Count sales, cancellations and any Veri*Factu records together before the request, just before stopping and under the stopped lock before installation. If the total changed, ask for consent while still open or reopen the old version after stopping. Skip comparisons with typed consent or no remote backup. Skip backup and confirmation during setup without a venue. If the venue’s server is already stopped, ask for typed consent immediately (watcher 12:08, lane P 12:14). A missing database with a saved box ID still fails the check. Report cancellation and cause in waitron.sh without announcing readiness.
- [ ] Confirm the live upload position. Retry short checks until the deadline when live is the only route. Otherwise wait for earlier work and start an ordinary manual backup. Require a successful S3 or Cloud upload from this run. No download or restore rehearsal.
- [ ] Fail then pass `host.test.mjs` (late sale, cancellation, filing repair, setup, missing venue database, refusal, consent), `backup-supervisor.test.ts` (mixed destinations, busy run) and `upgrade-backup.e2e.test.ts` (missing versus broken settings, catch-up, failed upload). Check cancellation in `scripts/waitron-sh.test.mjs`. Run existing `cloud-archive-target.test.ts`.

Land-check:
product: 200-350
tests: 240-430
files:
- scripts/box/upgrades/host*.mjs
- scripts/box/upgrades/transaction*.mjs
- scripts/box/upgrades/cli*.mjs
- apps/server/src/upgrade-backup*.ts
- apps/server/src/boot.ts
- apps/server/src/stream-host*.ts
- apps/server/src/backup-supervisor*.ts
- docs/backlog.md
- deploy/waitron.sh
- scripts/waitron-sh.test.mjs
- docs/superpowers/plans/2026-12-28-i-a2566-upgrade-backup.md
- deploy/README.md
- docs/operations/release.md

## PR 2 · Upgrade overnight

- [ ] Ship both changes before the first release. Recheck quiet and time before backup and stop. Keep the stopped check, extending its lookback to backup start. Treat intervening trade as busy.
- [ ] On backup failure return 75 and save the reason and failure time in `recordWaiting`. Skip later ticks in that venue window, including across midnight. Show the manager bell warning until success, withdrawal, confirmation of a fresh backup or a known replacement reason (automatic installation off, insufficient space or failed trial). Keep it on a busy night without a backup check. Keep the 14-day rule for other reasons.
- [ ] Watcher, 28 December at 12:59. Reuse the Box status upgrade row and alert sentence for an open warning before the first finished upgrade. Leave the row out when neither exists. Ask lane P about the label and look first. Check at 390 and 1280 pixels. Test the warning alone and count unrelated alerts separately.
- [ ] Fail then pass `cli.test.mjs` (cutoff, offline, next night), `box-host-client.test.ts`, `upgrade-alert.test.ts` and `alerts.test.ts` (translated warning). Check both themes and phone width with P.
- [ ] **One-off disk-loss rehearsal** (watcher, 28 December 2026 at 12:47). Run the PR 2 offered upgrade scripts with the PR 1 server image pinned by digest for trading and recovery. Use local storage only. For each of the live copy and scheduled S3, hold uploads, sell at 23:58 and release uploads at 03:00. Discard the test disk at candidate installation. Restore with the master key on an empty box. The sale must appear once for the full amount and be missing in the same run with the new check removed.
- [ ] Keep an upload waiting through the deadline. Check that the old version still takes sales, no installation starts and the bell shows the warning. Record both commits, image digest, timings, sale IDs and totals in the pull request. Only the CLI and host tests repeat the upgrade checks.

Land-check:
product: 100-220
tests: 180-380
files:
- scripts/box/upgrades/cli*.mjs
- scripts/box/upgrades/host*.mjs
- apps/server/src/box-host-client*.ts
- apps/server/src/upgrade-alert*.ts
- apps/server/src/errors.ts
- apps/dashboard/src/i18n/alert*.ts
- apps/dashboard/src/screens/box-status-rows*.ts
- apps/server/src/guide/*/box-status.md
- deploy/README.md
- docs/operations/release.md
- docs/backlog.md
