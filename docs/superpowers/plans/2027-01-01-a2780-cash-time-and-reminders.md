# A2780 · Cash in or out and drawer close reminders

## Reuse search

- `rg -n 'recordCashEntry|refuseUntilRecordable|latestReminderAt|lte\(' apps/server/src/{drawer-api,drawer-close-reminders}.ts` found the float’s time check, a cash entry without it and a reminder that includes entries exactly at its deadline.
- `rg -l 'saveDrawerEntry|/api/drawer/entries|readDrawerCloseReminders|drawerCloseAlertSource' apps` traced the till’s Cash in or out form to the drawer route and the reminder to `alert-sources.ts` and `bill-refunds.card.test.ts`.
- `rg -n 'clock stop|fiscal clock|grace hour|one hour|unfinished' apps/server/src/{drawer-close-*,waiter-float-api}.test.ts` found the clock controls, two old timing cases and the unfinished count.
- `rg -n 'drawer-cash-entry|drawer-close-reminders' apps/server/src/guide/*/{table-service,sales}.md` found both sections in all five languages. Cash instructions omit the wait. Sales says to check after hours.

## Current design

Lane F watcher, questions.md, 1 January 2027 at 19:21, “A2780 parts 5 and 7 are yours”.

[Parts 5 and 7 only](../specs/2027-01-01-a2780-simpler-drawer-and-floats-design.md). Keep frame cd 1 (27 November 2026) for [Cash in or out](../../design/till-staff.md) and [Dashboard Alerts](../../design/dashboard-devices.md) unchanged. No new UI, permissions, counting rules, float changes, printing changes or database changes.

## Pieces used

Keep the till’s `amountEntry`, `codeMessage` and `formMessage`, and the Dashboard’s `dashboard-alert-row` with its Sales or Devices link. Run `apps/server/src/guide-content.test.ts` with each pull request. Sizes below estimate lines added.

## PR 1 · Wait for confirmed time (§5)

1. In `drawer-close-api.test.ts` add “cash in and out wait for confirmed time”. Send each through `gateSeatOnStartClock` as in `waiter-float-api.test.ts`. Expect 409 `clock.unconfirmed` and no entry, opening record or drawer job. Watch both fail with 200.
2. In `drawer-api.ts` use the float pattern. Rename the cash entry callback from `open` to `prepare`. In `recordCashEntry` await it only for a new ID before `appendDrawerEntry`. It calls `deps.backend.refuseUntilRecordable(tx, deps.clock.now())` before queuing the opening in the same transaction. Leave `onDrawer` alone.
3. Rerun the suite. Both cases must pass. Confirm time, save once, then mark time unconfirmed again. A retry must return the saved result without duplicating any row. Changed details still give `submission.id_reused`. Keep “allows a manually counted close during a clock stop”. Link the wait to `box-status.md#clock-waiting` in each guide. Rerun `report-api.deferred-close.test.ts`.
4. Report differences from the findings in the PR and record the merge commit in lane F’s progress.log for the logic map.

```text
Land-check:
product: 3-20
tests: 20-60
files:
- docs/superpowers/plans/2027-01-01-a2780-cash-time-and-reminders.md
- apps/server/src/drawer-api.ts
- apps/server/src/drawer-close-api.test.ts
- apps/server/src/guide/en/table-service.md
- apps/server/src/guide/es/table-service.md
- apps/server/src/guide/ca/table-service.md
- apps/server/src/guide/ca-ES-valencia/table-service.md
- apps/server/src/guide/gl/table-service.md
```

## PR 2 · Remind staff when the business day ends (§7)

1. In `drawer-close-alert.test.ts` replace the two grace-hour cases with “opening hours cannot advance or delay the reminder”. With Friday cash and closing at 01:30 or 05:30, expect silence 1 ms before Saturday’s 06:00 Madrid boundary and one warning at 06:00. Add “cash at 06:00 belongs to the new day”. With no hours and only that entry, expect the first warning on Sunday at 06:00. Watch both tests fail. After the fix retain one overnight hours case and the exact boundary case alongside existing daily checks.
2. In `drawer-close-reminders.ts` replace `latestReminderAt`, its hours lookup and grace hour with `businessDayBoundaryAt(clock, businessDayAt(clock, now))` from `@waitron/shared`. Use that instant for `since`. Include only entries strictly before it and after the last Finish by sequence. Keep unfinished counts eligible even without a cash movement.
3. Rerun both tests and the full alert file to see them pass. Keep one key per drawer per day, the first outstanding day’s Sales link and clearing on Finish. Keep checks for unassigned drawers, offsetting cash movements, cards alone and deleted drawers. Rerun the mixed kept tip case in `bill-refunds.card.test.ts`. Replace “after hours” with business day end in each Sales guide.
4. Report differences from the findings in the PR and record the merge commit in lane F’s progress.log for the logic map.

```text
Land-check:
product: 3-12
tests: 12-45
files:
- apps/server/src/drawer-close-reminders.ts
- apps/server/src/drawer-close-alert.test.ts
- apps/server/src/guide/en/sales.md
- apps/server/src/guide/es/sales.md
- apps/server/src/guide/ca/sales.md
- apps/server/src/guide/ca-ES-valencia/sales.md
- apps/server/src/guide/gl/sales.md
```
