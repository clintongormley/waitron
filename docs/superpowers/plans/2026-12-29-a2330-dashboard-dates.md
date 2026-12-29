# A2330 · Lane H part 5 · When is each backup due? · PLAN FOR APPROVAL

## Reuse search

- `git show 41d904ffd4` · Keep the existing run (`dueAt`) and deadline (`weeklyDueAt`). Skip the business-day preview, which repeats the ordinary date for Cloud (`boot.ts:2922–2923`).
- `cloud-installation.ts`, `backup-sweep.ts`, `backup-stopped-email.ts` · Share `weeklyUploadDue`’s nightly decision with status. Keep the existing watch and refresh.
- `find-customer-screen.ts`, `backup-copy-rows.ts` · Use `packages/shared/src/date-time.ts` unchanged with `currentLocale()`. Last backups use `formatRecentMinute`, next ones `formatUpcomingMinute`. No hand-built dates.
- The front link takes text (wt-menu-row.ts:140,193–202). Use shared formatElapsedAgo there (DESIGN.md:919), subject to watcher clearance. On the plain detail row use widgets/relative-time.ts for wt-relative-time in the default slot. No dayOnly. Leave file dates alone.

## Current design

- Owner’s yes, 29 Dec 2026 (Lane H `questions.md:881–886`, 06:41) · `~/waitron-campaign-p/designs/a2330-weekly/` frames 01–09. The watcher specified `builder-notes.md` rules 1–7. Discard round 1 and mock API.
- Keep `DESIGN.md:867–880,6094–6123,6128–6150` elsewhere. December owner decisions cover recent dates (2nd), upcoming dates (24th), Scheduled backup A2372 round 3 (25th), Backups A2450 round 2 (26th) and Cloud A2330 frames 1–8 (27th).

## Pieces used

- Extend `backup-copy-rows.ts` names, times, faults and `copyRowStyles`. Keep `packages/ui/src/components/{wt-menu-row,wt-lozenge,wt-switch,wt-button}.ts`, first lines, buttons and “On this box” including USB.
- Record the owner’s 29 Dec 2026 elapsed-time decision (questions.md:888–889) in DESIGN.md with the weekly rules. No Box status or Overview screen changes. A2596 stays separate.

## Tests first · one Waitron PR

Run singly with `pnpm --filter @waitron/<app> exec vitest run --maxWorkers=2 src/<file>`. See each new case fail as expected, implement, rerun to pass.

- [ ] `backup-api.route.test.ts` “weekly before selection”, `backup-sweep.test.ts` “waits for the live copy”, `backup-supervisor.test.ts` “reports the weekly deadline”. After 17 Nov noon UTC, check Cloud alone and mixed, due 23 Nov 23:00, then 17 Nov 23:00 during fallback, then weekly again. Retain outage, disconnection and lost-file checks.
- [ ] Pass `installation.weekly` from `statusBody` to `BackupSupervisor.status`. Mirror optional `cloudWeekly` in `BackupStatusView`. Omit for daily service. Test weekly `now` in the disabled and empty early return before selection. Test unknown liveCopy during startup without switching to nightly. Preserve startup waiting and the first unhealthy hour. When enabled Cloud lacks a continuous copy or the watch records stream/spare failure, return `paused` with ordinary `dueAt` (07). Keep unknown dates absent and `cloudTiming()` for Overdue and mail.
- [ ] `backup-faults.test.ts` “split by saved schedule”. Share one rule in `scheduledRow` and `placeRows`. Enabled Cloud in either weekly mode always lists each place, even alone or on matching Mondays. Preserve daily and box-only layouts. Show only future next times for places without badges. Hide all during manual or scheduled `activeRun`. First save runs immediately. Interrupted first upload shows “Not yet” without a next time.
- [ ] `backup-front.test.ts` “last and next by place” and `backup-screen.archive-destination.test.ts` “weekly switch and rows”. Only `now` says “Waitron Cloud · weekly”, even overdue or unchecked. Show last time, badge and reason (one Overdue even on failure), “Next backup” left and time right, then deletion trouble. Normal weight, `--wt-color-text-muted`, 4 px above, 12 px before the next place. Translate both keys per notes.
- [ ] **Last confirmed copy** · Subject to watcher clearance, test both pages in backup-front and stream-settings-panel tests, including their accessibility tests. Keep the link tappable and the detail time inspectable. Check 30 seconds (“0 min ago” unless Lane P specifies otherwise), two minutes, across midnight, over a day and missing values.
- [ ] **Guides** · In en, es, ca, ca-ES-valencia and gl condition the weekly explanation on seeing “weekly”. Explain both dates, Every day for the box and Waitron’s weekly choice. Losing both boxes risks a week’s sales or more after missed uploads. Update the recovery wording about the confirmed copy’s age. All five Box status guides already link here. Omit internal timers and mail unless readers can act on them (watcher 05:38). Run `guide-content.test.ts`.
- [ ] **Pictures** · Capture 01–09 at 390/1280 px in both themes including Galician. Use 24 Dec 2026 before 02:50 to show “Yesterday 02:52”, “20 Dec 02:52” and “Sun 27 Dec 02:50”. Include the notes’ `Design rule change:` in the PR. Get Lane P’s pass before requesting landing.

## Before either switch

Weekly and monthly stay off. No Cloud edits, live calls, deployment or spending here. Keep Lane H `receipts/a2330/switch-on.md` checks (PRs 11–12, lost replies, #7768 after #7752, deploy #1854 before recovery server and portal #1857, approval with only unchecked months during an outage, listing in Spain). Outside this PR the watcher kept replacements missing until upload (05:32). Cloud #1858 handles age warnings. Lane H owes a separate owner mail fix and local proof (06:10). Short starts can miss fallback and mail (weekly-box plan line 18, watcher 28 Dec 21:15). Part 6 stays in the live-cloud plan. After activation part 08 corrects the backlog to warn owners before 512 MiB compressed.

Revised totals include 28 product and 65 test lines already built plus fallback, switch and per-place cases beyond the 01:20 estimate. Exclude guides and plan.

```text
Land-check:
product: 100-150
tests: 150-220
files:
- DESIGN.md
- apps/server/src/backup-api.route.test.ts
- apps/server/src/backup-supervisor.test.ts
- apps/server/src/backup-sweep.test.ts
- apps/server/src/backup-api.ts
- apps/server/src/backup-status.ts
- apps/server/src/backup-supervisor.ts
- apps/server/src/backup-sweep.ts
- apps/dashboard/src/api/backup-api.ts
- apps/dashboard/src/screens/backup-faults.test.ts
- apps/dashboard/src/screens/backup-front.test.ts
- apps/dashboard/src/screens/backup-front.a11y.test.ts
- apps/dashboard/src/screens/stream-settings-panel.ts
- apps/dashboard/src/screens/stream-settings-panel.test.ts
- apps/dashboard/src/screens/stream-settings-panel.a11y.test.ts
- apps/dashboard/src/screens/backup-screen.archive-destination.test.ts
- apps/dashboard/src/screens/backup-faults.ts
- apps/dashboard/src/screens/backup-copy-rows.ts
- apps/dashboard/src/screens/backup-front.ts
- apps/dashboard/src/screens/backup-screen.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/backups.ts
- apps/dashboard/src/i18n/strings/backups-gl.ts
- apps/dashboard/src/i18n/strings/backups-eu.ts
- apps/server/src/guide/*/backups.md
- docs/superpowers/plans/2026-12-29-a2330-dashboard-dates.md
```
