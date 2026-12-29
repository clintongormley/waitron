# A2330 · Lane H part 5 · When is each backup due?

## Reuse search

Waitron `1c3deb76fc` · Lane H `questions.md:633–640`, watcher 29 Dec 01:20.

- `rg -n 'backupDeadlines|readBackupDeadlines' apps/{dashboard,server}/src` traced `boot.ts:2923` (`d04d00a57c:3170`) to the business-day preview. Leave it alone. Its Cloud date repeats the ordinary run.
- `rg -n 'weeklyCloudDueMs|cloudTiming|onScheduled' apps/server/src/{backup-supervisor,backup-sweep,boot}.ts` found both dates. Extend status only. Keep scheduling and mail unchanged.
- `rg -n 'scheduledRow|placeRows|copyValue' apps/dashboard/src/screens/backup-*.ts` found both pages. Extend the shared rows that combine healthy places (`backup-faults.ts:409–413`).

## Current design

Owner approvals in `DESIGN.md:6094–6123,6128–6150` cover Scheduled backup A2372 round 3 `scheduled-page-*` (25 Dec 2026), Backups A2450 round 2 `dash-*` (26 Dec, supersedes earlier names) and Cloud A2330 frames 1–8 (27 Dec). **Weekly and mixed dates await drawings and approval** (`questions.md:835–837`). No visual build until the owner approves Lane P’s drawings.

## Pieces used

Reuse `packages/ui/src/components/wt-menu-row.ts` for links, `wt-lozenge.ts` for badges and `backup-copy-rows.ts` for names, reasons and dates. Keep `packages/shared/src/date-time.ts`’s `formatRecentMinute` for Last backup. Lane P’s drawing must distinguish the next run from a weekly deadline that may be past. Use the approved shared format. Lane P owns any change to `DESIGN.md:867–878`. Translate beside `backup.front.last_backup`.

## Tests first · one Waitron pull request

Run each file alone with `pnpm --filter @waitron/<app> exec vitest run --maxWorkers=2 src/<file>`. See each new case fail before building, then rerun to pass.

- [ ] **Server** · In `backup-supervisor.test.ts` set `liveCopy: () => true`, reload and run the 17 Nov 2026 noon UTC pass before reading status. Expect the folder due at 23:00 and Cloud’s 16 Nov file due 23 Nov at 23:00, also with Cloud alone. Use fixed dates only for the schedule and Cloud. A lost file keeps 17 Nov 12:00 through retries.
- [ ] **Status** · In `backup-supervisor.ts` retain the ordinary time from `onScheduled`, clearing it on null and teardown. Keep within 1,000 lines. Return at most one ISO date per destination from `GET /api/backup/status`. Use `dueAt` for ordinary runs and `weeklyDueAt` from `cloudTiming().due` even during nightly fallback. Test unavailable Cloud with readable weekly state and disconnected Cloud without it. Keep a known weekly deadline during an outage. Omit unknown dates and never substitute tonight for missing Cloud state. Mirror in `api/backup-api.ts`.
- [ ] **Dashboard** · In `screens/backup-faults.test.ts` keep the daily summary and split weekly from daily even on Monday when both dates match. In `backup-front.test.ts` and `backup-screen.archive-destination.test.ts` check last and due times by place and one Overdue badge with its reason. Match the approved daily, mixed, overdue, lost, running and unknown states. Lane P checks both themes at 390 and 1280 px including Galician.
- [ ] **Guides** · In en, es, ca, ca-ES-valencia and gl, explain in `backups.md` where to see dates and what Every day means if Cloud shows a weekly deadline. Losing both boxes can cost a week’s sales or more after missed uploads. Leave the box running beyond an hour so it can attempt nightly fallback and stopped-copy mail. Link there from `box-status.md`, which explains Overdue after 24 hours and possible mail after 48 hours past the weekly deadline. Run server `guide-content.test.ts` and compare the guides with the screens.

## Before either switch

Both schedules stay off. No Cloud edits, live calls, deployment or spending. On 29 Dec at 05:32 the watcher requested Lane P’s drawings and settled three separate Cloud matters. Prove owner mail locally for a production-type venue, count replacements as missing until first upload and suppress age warnings without configured service in a separate Cloud PR.

Keep Lane H’s `receipts/a2330/switch-on.md` checks, including PRs 11–12, lost-reply cleanup and guide #7768 after #7752. Worker #1854 must be deployed before the recovery server and portal #1857. Confirm approval with only unchecked months during an outage and that the deployed server can list files in Spain. Part 6 stays in the live-cloud plan. Part 08 follows activation and updates the operator-only backlog wording to include the owner. Cloud must warn the owner plainly before backups reach today’s 512 MiB compressed limit (`docs/backlog/data-protection.md:53`).

Estimates exclude guides and the plan.

```text
Land-check:
product: 40-90
tests: 60-120
files:
- apps/dashboard/src/screens/backup-faults.test.ts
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
