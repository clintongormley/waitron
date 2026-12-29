# A2330 · Lane H part 5 · When is each backup due?

## Reuse search

Waitron `1c3deb76fc` · Lane H `questions.md:633–640`, watcher 29 Dec 01:20.

- `rg -n 'backupDeadlines|readBackupDeadlines' apps/{dashboard,server}/src` traced `boot.ts:2923` (`d04d00a57c:3170`) to the business-day preview. Leave it alone. Its Cloud date repeats the ordinary run.
- `rg -n 'weeklyCloudDueMs|cloudTiming|onScheduled' apps/server/src/{backup-supervisor,backup-sweep,boot}.ts` found both dates. Extend status only. Keep scheduling and mail unchanged.
- `rg -n 'scheduledRow|placeRows|copyValue' apps/dashboard/src/screens/backup-*.ts` found both pages. Extend the shared rows that combine healthy places (`backup-faults.ts:409–413`).

## Current design

Owner approvals in `DESIGN.md:6094–6123,6128–6150` cover Scheduled backup A2372 round 3 `scheduled-page-*` (25 Dec 2026), Backups A2450 round 2 `dash-*` (26 Dec, supersedes earlier names) and Cloud A2330 frames 1–8 (27 Dec). **Weekly and mixed dates await drawings and approval** (`questions.md:835–837`). No visual build until the owner approves Lane P’s drawings.

## Pieces used

Reuse `packages/ui/src/components/wt-menu-row.ts` for links, `wt-lozenge.ts` for badges and `backup-copy-rows.ts` for names, reasons and both dates via `packages/shared/src/date-time.ts`’s `formatRecentMinute` (`DESIGN.md:867–872`). Translate beside `backup.front.last_backup`.

## Tests first · one Waitron pull request

Run each file alone with `pnpm --filter @waitron/<app> exec vitest run --maxWorkers=2 src/<file>`. See each new case fail before building, then rerun to pass.

- [ ] **Server** · In `backup-supervisor.test.ts` use the 17 Nov 2026 noon UTC fixture. Expect the folder due at 23:00 and Cloud’s 16 Nov file due again 23 Nov at 23:00, also with Cloud alone. A lost file keeps 17 Nov 12:00 through retries. Return optional ISO dates per destination in `GET /api/backup/status`. Use the scheduled run for ordinary `dueAt` and `cloudTiming().due` for `weeklyDueAt` even during nightly fallback. Mirror in `api/backup-api.ts`.
- [ ] **Dashboard** · In `screens/backup-front.test.ts` and `screens/backup-screen.archive-destination.test.ts` check those last and due dates by place. Keep one daily summary, split healthy mixed schedules, retain one Overdue badge with its failure reason and omit unknown dates. Match approved frames. Lane P checks both themes at 390 and 1280 px including Galician.
- [ ] **Guides** · Update `backups.md` and `box-status.md` in en, es, ca, ca-ES-valencia and gl. Explain where to check both dates and why Every day can still mean weekly Cloud uploads. Losing both boxes can cost a week’s sales or more after missed uploads. Count 24 hours for Overdue and 48 for possible email from the weekly due time. A box on for under an hour at a time can miss both nightly fallback and stopped-copy mail. Weekly uploads remain due. Run server `guide-content.test.ts` and compare each guide with the screens.

## Before either switch

Both schedules stay off. No Cloud edits, live calls, deployment or spending. The watcher separately decides on test-only proof of owner mail, counting replacements as missing until first upload and the 48-hour warning for a six-day weekly file after lapse or during replacement without configured service.

Keep Lane H’s `receipts/a2330/switch-on.md` checks, including PRs 11–12, lost-reply cleanup and guide #7768 after #7752. Worker #1854 must be deployed before the recovery server and portal #1857. Confirm approval with only unchecked months during an outage and that the deployed server can list files in Spain. Part 6 stays in the live-cloud plan. Part 08 follows activation. Cloud must warn the owner plainly before backups reach today’s 512 MiB compressed limit (`docs/backlog/data-protection.md:53`).

```text
Land-check:
product: 40-90
tests: 60-120
files:
- apps/server/src/backup-sweep.ts
- apps/server/src/backup-supervisor.ts
- apps/server/src/backup-status.ts
- apps/server/src/backup-supervisor.test.ts
- apps/dashboard/src/api/backup-api.ts
- apps/dashboard/src/screens/backup-faults.ts
- apps/dashboard/src/screens/backup-copy-rows.ts
- apps/dashboard/src/screens/backup-front.ts
- apps/dashboard/src/screens/backup-front.test.ts
- apps/dashboard/src/screens/backup-screen.ts
- apps/dashboard/src/screens/backup-screen.archive-destination.test.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/backups.ts
- apps/dashboard/src/i18n/strings/backups-gl.ts
- apps/dashboard/src/i18n/strings/backups-eu.ts
- apps/server/src/guide/*/backups.md
- apps/server/src/guide/*/box-status.md
- docs/superpowers/plans/2026-12-29-a2330-dashboard-dates.md
```
