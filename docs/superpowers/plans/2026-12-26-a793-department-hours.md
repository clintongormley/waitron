# A793 · Part 3 · Count tip hours by department

## Reuse search

Searched for `shiftFor`, `listShiftsForPerson`, `readTipMinutes`, `resolveDepartmentsDays`, `workerDay` and `managerDay` at #7377 (`3d43ba6865`).

- Share `shiftFor` from `apps/till/src/screens/till-clock-in-screen.ts` through a browser-safe workforce export. Extend `packages/workforce/src/schedule-reads.ts` to return the published shift’s department or prep station through to `MyShift` in `attendance-api.ts`.
- Extend workforce’s `hours-reads.ts` and `projection.ts`. Reuse `tipChoiceOn`, `businessDayAt` and `packages/venue-service/src/day-resolver.ts` for dated lists, trading days and opening hours. Keep `packages/reporting/src/tip-shares.ts` for dividing the money.
- Extend `packages/workforce/src/hours-ui/attendance-correction-dialog.ts` and `attendance-response-commands.ts` for both till and Dashboard. Keep department changes outside the working-time record.
- Searched the baseline SQL for opening, day and report tables. `packages/db/drizzle/0000_baseline.sql:3186` holds season and special-day rules. Workforce’s `attendance_days` holds day boundaries and `staffing_days` refers to seasons and special dates (workforce baseline lines 39 and 368). None of these holds resolved opening ranges for a past trading day. Extend `closeOfDayJob` before the email setting check (`apps/server/src/close-of-day.ts:675`).

## Current design

Lane P’s `~/waitron-campaign-p/designs/a793/round-2/{design,builder-notes}.md` §§2–5, owner 26 December 2026, 13:42, “yes build it” and “While it's open”. Frames `clock-rota`, `clock-ask`, `you`, `you-change`, `hours-own`, `hours`, `hours-change`. These replace round 1 and October’s proposal. This replaces PR 3 in [the original plan](2026-12-26-a793-tip-shares.md). The watcher cleared 3a and 3b on 26 December at 19:57 with the storage change below, superseding builder notes lines 20 and 25. Start 3a once #7377 lands.

## Pieces used

- `packages/ui/src/components/wt-*.ts` — `choice-tile` rows, `menu-row`, `full-screen-panel`, `top-bar`, `foot-button-bar`, `dialog`, `combobox` with multiple selection, `input`, `button` and `form-actions` with its refusal line.
- Share one workforce `hours-ui/department-choice.ts` across Clock in, You and Fix my hours. Keep the existing Hours fields, `apps/dashboard/src/widgets/tip-shares.ts` table and shared `date-time.ts` and `duration-format.ts` formats. Follow [DESIGN.md](../../../DESIGN.md).

## PR 3a · Clocking and counting

Lane P passed the till pictures at 297310eb05 on 26 December. The following review fixes cover counting, saved facts, the personal export and test checks. They leave the till screens unchanged.

**Staff can choose where they work and report exporters can check counted hours in Sales.**

- All three Clock in buttons use the same choice. Take the current published shift or the next on this venue trading day (`businessDayAt` on both sides). Prep means every list. With no assigned area or an unreadable rota, one list needs no question, several need one department, Both or All. Remember the last valid answer. Initially require a choice. One-department venues see nothing new.
- In You, including kitchen devices and breaks, a change counts from that minute until another change or another published shift starts. Staying late keeps the department.
- At clock-in save the published assignments for that trading day, including later shift starts, in the same workforce rows as explicit choices. Record who chose for whom and when. A corrected start carries the first assignment with it. For older shifts use the rota, then dated lists. Leave unassigned hours available for backdated membership.
- At day close save the resolved opening ranges once per department and trading day, even with daily email off. Preserve the difference between unset hours and a closed day. A repeat close leaves the first values intact. Until close, or when the row is missing, use the current timetable.
- Compute minutes on request from assignments, corrected times and those opening ranges. Neither clock-out path stores minutes. If this exceeds the saved-minutes approach in size, stop and show the watcher both estimates.
- For the owner’s 12-hour cook, count **4 hours in the deli and 12 in the restaurant**. Intersect simultaneous work with each department’s opening ranges, including special days. Gaps and closed days count zero, even under Equal. Unset hours or a single assignment count every worked minute. Use distinct `openingHours.departmentId` values to distinguish unset hours from a closed day.
- Project worked intervals, cutting out unpaid breaks. Apply Hours’ existing paid allowance to breaks in time order, in the department at break start. Use venue time (`serviceMomentAt`) over clock changes. Keep the clock-in trading day across midnight.
- Keep #7377’s venue clock-in requirement, listed recipients and Own rules. Only `readTipMinutes` decides how unfinished shifts count. The owner’s 21:38 decision below supersedes the earlier proposal to count unfinished shifts. Feed the same minutes to Sales, refunds and personal export. Use that read for the accountant’s sheet too.

**Update, 26 December 2026, 21:38 and 21:46.** The owner chose completed trading days only. As in #7377, omit unfinished shifts. Count a return once its own trading day ends, using the original split. The watcher revised the earlier 850-line allowance at 23:25 to 960 product and 1,000 test lines for 3a, excluding generated files.

**Focused tests first.** `till-clock-in-screen.test.ts`, `till-app.attendance.test.ts` and `till-clock-api.test.ts` cover all entrances and changes. `hours-reads.test.ts` and `automatic-entries.test.ts` check the limits above, clock changes, corrected starts, later rota edits and both clock-out paths. `close-of-day-job.test.ts` checks email off and a second close after timetable edits. Check corrected hours against the original ranges and the missing-row fallback. Test that Continue anyway leaves closures intact and hours outside service still count as work. `tip-shares.test.ts` and `dashboard-sales-screen.test.ts` check §3’s €84, including Lucía’s 8 h/€24 and 4 h/€6.

<details><summary>Files and size</summary>

```text
Land-check:
product: 550-960
tests: 600-1000
files:
- docs/superpowers/plans/2026-12-26-a793-department-hours.md
- docs/superpowers/plans/2026-12-26-a793-tip-shares.md
- packages/workforce/src/hours-ui/department-choice*
- packages/workforce/package.json
- packages/workforce/src/*
- packages/workforce/src/schema/*
- packages/workforce/drizzle/*
- packages/workforce/drizzle/meta/*
- scripts/migration-baseline-epoch.json
- scripts/transferred-fields.ts
- apps/server/src/close-of-day.ts
- apps/server/src/close-of-day-job.test.ts
- apps/server/src/till-clock*
- apps/server/src/till-api.profile-*
- apps/server/src/tip-*
- apps/server/src/personal-data-*
- apps/server/src/backup-verification-target.test.ts
- apps/server/src/guide/*/staff.md
- apps/server/src/guide/*/sales.md
- apps/till/src/api/*
- apps/till/src/state/clock*
- apps/till/src/screens/till-*
- apps/till/src/widgets/till-shell-menus*
- apps/till/src/till-app*
- apps/till/src/i18n/*
- apps/dashboard/src/screens/dashboard-sales-screen*.test.ts
```
</details>

## PR 3b · Corrections

**Watcher decision, 27 December 2026 at 00:58.** Keep the worker’s department choice when a manager adjusts the times. Use the same editor for added and requested shifts. Check splits against proposed times. If the worker refuses, count only the hours inside the accepted shift. Offer the departments for the shift’s trading day. Keep the existing storage.

**Staff can supply a forgotten shift’s department, and managers can correct a whole shift or split it without changing clocked times.**

- In Fix my hours, require an initially blank choice for a forgotten shift with several lists and no rota assignment. Carry the answer alongside the request and show it in Hours approval. A manager-added shift starts with the rota assignment, otherwise every applicable list.
- With `workforce.correct`, allow several departments and any number of changes, strictly ordered inside the shift. Department alone means Save, no Why or worker agreement. Save departments immediately alongside ordinary time corrections, retaining the existing approval rules for times.
- Save only the changed assignments for department edits. Fresh reports and downloads reflect the new split. Written daily totals and sent files stay unchanged (A2458). PR 4’s guide should explain when to download again. No change to hashes, day approvals, month closing, payroll or fiscal records.

**Focused tests first.** `attendance-correction-dialog.test.ts` covers both editors and invalid changes. `attendance-response-commands.test.ts`, `management-attendance-api.test.ts` and `till-attendance-api.test.ts` check permissions, approval and unchanged time entries. `hours-reads.test.ts` and `tip-shares.test.ts` check fresh shares after corrections and Sofía’s late €2.

<details><summary>Files and size</summary>

```text
Land-check:
product: 450-950
tests: 500-900
files:
- packages/workforce/src/*
- packages/workforce/src/hours-ui/*
- apps/server/src/attendance-request*
- apps/server/src/hours-request*
- apps/server/src/management-attendance-api*
- apps/server/src/till-attendance-api*
- apps/server/src/tip-shares.test.ts
- apps/server/src/guide/*/staff.md
- apps/till/src/api/attendance-api*
- apps/till/src/screens/till-own-time*
- apps/till/src/screens/till-hours-approval-screen*
- apps/till/src/widgets/attendance-correction-dialog*
- apps/dashboard/src/api/*attendance*
- apps/dashboard/src/state/manager-day-editor*
- apps/dashboard/src/widgets/my-hours-panel*
- apps/dashboard/src/screens/attendance-corrections-screen*
- docs/backlog.md
- docs/backlog/payments.md
```
</details>

After both branch reviews, the watcher cleared up to 960 product and 1,000 test lines for 3a on 26 December at 23:25. Both saved facts stay in 3a, along with the departments in the personal export and the fallback for missing days. On 27 December at 00:58 the watcher cleared 950 product and 900 test lines for 3b. Count generated files separately. Rebuild workforce’s starting migration last in 3a and obtain the watcher’s reset turn. Update guides in five languages, cut anything outside the drawings or review findings before each final read, and obtain lane P’s picture pass before requesting landing.
