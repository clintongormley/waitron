# A2566 · Keep the last sale off the box before an upgrade

## Reuse search

Source read at `2391a152b1`, no runs. Searched box scripts, server, stream and plans for `copyStoppedTree`, `stopFor`, `checkShutdownUpload`, `runForShutdown`, `publishCapture` and `upgrade.waiting`.

- Keep [A950’s rollback](2026-12-27-a-a950-go-back.md) and local copy (`transaction.mjs:251–267`). Try A1418’s live check **after sales stop, before the server exits**. Litestream compares positions (`litestream-process.ts:125–160`), saving a full upload when level.
- Extend scheduled delivery. `backup-supervisor.ts:417–459` excludes Cloud and `backup-sweep.ts:492–500` returns before Cloud delivery on the checked path. Reuse [H’s file transfers](2026-12-26-a2330-backup-growth.md) and [K’s restore checks](2026-12-27-k-a1159-restore-space.md). Check for O’s safe copy before building. A2555 commits `5dbde84446` to `8e6272caae` cover failed starts.

- **Current design** stays as built for the terminal and Box status (no drawing, DESIGN.md:6002–6006, 7 December 2026). Alerts follow List rows (1571–1572, 13 and 27 December).
- **Pieces used** are `widgets/alert-row.ts`, `screens/box-status-rows.ts`, `i18n/alert-messages.ts` and the typed confirmation pattern in `deploy/waitron.sh:1493`. All words to P first, including alerts and guides in five languages. Invoice or chain changes go to the owner.

## PR 1 · Upgrade by hand

- [ ] Only for the initial stop, `host.mjs` writes a one-use request inside the running container with attempt ID and expiry. Consume it before `run-server.ts` announces shutdown (`boot.ts:3206` schedules stream closure). Allow 20 minutes plus normal close time on both sides. Use Go live’s `shutdown.stopFor` to bar sales through exit and finish requests, jobs and refunds. Preserve restart marking. Match the attempt’s result alongside fresh `server.shutdown_complete`.
- [ ] Inside `stopFor`, read saved settings once writes finish. With no remote backup enabled, proceed with the local copy. Unreadable settings fail. Try `checkDirectShutdownUpload` and confirm the signed recovery pointer names that copy. Otherwise wait out earlier runs and force a fresh scheduled backup if configured. Require one S3 readback (`rehearseShutdownBackup`) or matching Cloud publication. Reject failed verification, earlier uploads and local-only success. Pending allows [file download](../../operations/backup-verifier-release.md#switch-waitron-cloud-to-the-new-checker) only.
- [ ] If unconfirmed (including older or stopped servers), name the failure and risk. Ask whether to proceed. Stop by default, after 60 seconds or without a terminal. Reopen the old version on refusal. Allow typed consent once, including immediately for safety fixes. Keep every other check.
- [ ] Fail then pass `run-server.test.ts` (ordinary deadline), `host.test.mjs` (stale reply, refusal, consent), `backup-supervisor.test.ts` (mixed destinations, busy run), `cloud-archive-target.test.ts` (previous publication alone fails) and `upgrade-backup.e2e.test.ts` (no destination, broken settings, sale finishing during drain).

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
- apps/server/src/node-entry*.ts
- apps/server/src/run-server*.ts
- apps/server/src/backup-supervisor*.ts
- apps/server/src/backup-sweep*.ts
- apps/server/src/cloud-archive-target*.ts
- deploy/README.md

## PR 2 · Upgrade overnight

- [ ] Ship server support before offers. Reuse PR 1 with **20 minutes maximum**, reserving 30 minutes in both the venue window and 60-minute service budget (`cli.mjs:346–362`, `waitron-upgrade.service`). Defer before stopping if none remains. H reports 829 seconds before transfer for five years. Slow links may exceed the cap.
- [ ] On backup failure or timeout reopen the old version, return 75 and save `backup` with this failure’s time in `recordWaiting`. Check before overwriting on later half-hour ticks. Retry next night even for windows spanning midnight. Warn managers in the bell from first failure until success or withdrawal. Keep the 14-day wait for other reasons.
- [ ] Fail then pass `cli.test.mjs` (offline, refusal and timeout leave the candidate uninstalled and eligible tomorrow), `box-host-client.test.ts`, `upgrade-alert.test.ts` and `alerts.test.ts` (reason through to translated warning). Check both themes and phone width with P.
- [ ] **Disk-loss proof** in `upgrade-backup.e2e.test.ts`, reusing the upload hold from `direct-bucket-shutdown.e2e.test.ts`. For live, S3 and Cloud, sell at 23:58. Show the old copy lacks that sale. Release uploads during the 03:00 check. At installation discard the test disk. Restore on an empty box with the **previous release** and master key. Record elapsed time, release, sale ID and total appearing once. For a live copy already migrated, use a compatible fixed release (`restore.ts:600–623`).

Land-check:
product: 120-210
tests: 230-390
files:
- scripts/box/upgrades/cli*.mjs
- scripts/box/upgrades/host*.mjs
- apps/server/src/box-host-client*.ts
- apps/server/src/upgrade-alert*.ts
- apps/server/src/errors.ts
- apps/server/src/upgrade-backup*.ts
- apps/dashboard/src/i18n/alert*.ts
- apps/server/src/guide/*/box-status.md
- deploy/README.md
