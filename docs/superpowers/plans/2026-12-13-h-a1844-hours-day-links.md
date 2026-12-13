# A1844 · Open a worker’s day in another tab from Hours

## Reuse search

- `rg -n 'openDayHref|#restoreDay|hours-day|navigationScopes|ListRefusalActions' apps/dashboard/src packages/{adjustments,workforce}/src/dashboard`
  found the To approve picker link and floating refusal, Hours’ day read, and the Adjustments
  contribution’s navigation callback. Reuse those patterns. The Hours picker already accepts
  `openDayHref`. Use `UrlStateController` for the inline detail’s one history step per open.
  `DialogEntryHistory` tracks which steps a window’s Close button should unwind. The inline detail
  has no Close button, so there is no history ownership to track in Hours.

## Result and design

Choose a worker and date on **Hours**, or use that day’s button in the worked-hours list. Both
links open the existing inline day detail on Hours in a new tab. A plain click or Enter opens it
in place. Back returns to the previous day or list. See the [4 December owner decisions D1 and
D2.1 to D2.4](../specs/2026-12-04-items-open-as-links-design.md). Correction-request Details and
Edit links remain separate work. Details still opens the selected request with its action buttons.

**Current design.** Use Hours as drawn on main under the [7 December undrawn-screen rule](../../../DESIGN.md#screens-with-no-approved-drawing).
The approved 2 December **My hours** frame serves the worker’s page. Keep Hours’ layout and text.
On a fresh saved-link visit, scroll to the existing day heading when the read arrives.

**Pieces used.** `manager-day-editor.ts` supplies the worker and date fields and Open day button.
`hours-record.ts` keeps the day cards, date and duration wording and `wt-button`. Keep Hours’
`periodStepper`, inline detail and retry panel. Use `ListRefusalActions` for a floating saved-link
refusal below Hours, with the localized date and worker refusals already used on To approve.

## Build and verify

1. Start red. `apps/dashboard/src/widgets/hours-record.test.ts` checks the date link, native modified
   click and one plain `hours-day` event. `apps/dashboard/src/dashboard-app.attendance.test.ts`
   checks the two entry points, one history step each, Back during a held read, historical saved
   entry, invalid worker/date, a retained month-close draft and Back from Edit with a draft.
   In `apps/dashboard/src/screens/attendance-corrections-screen.hours.test.ts`, cover retry and
   restart at the saved address, period changes clearing the link, and Details staying open
   after clearing it. Keep a selected but unopened date closed on Refresh. Keep the existing
   assertions that a save waits for the refreshed day.
2. Add `/hours/person/:personId/day/:date` in `apps/dashboard/src/navigation.ts`. Pass both controls
   the same encoded address from `apps/dashboard/src/screens/attendance-corrections-screen.ts`.
   In `apps/dashboard/src/widgets/hours-record.ts`, use `wt-button` with `leftToBrowser` and
   `data-own-click`. The accepted address drives the existing day read. On start or restart, seed
   the initial period from a valid addressed date, start Hours and lookups together, and open the
   day only after its worker is confirmed. An in-place open retains the shown period. Keep the
   day actually opened as the refresh target, including an unlinked Details open. Reopening the
   same address rereads its day. Back to the plain list closes the linked day and keeps the picker
   choice. Period or picker changes, Details and a lost worker release the old read and clear the
   address through the guard’s `rewrite`. Forget the linked day before `rewrite` notifies the
   screen, so the callback leaves the new Details read alone. If `rewrite` reports busy, leave
   the active navigation alone and recheck the stale address on the next accepted navigation.
3. Follow To approve’s separate day `QueryController` so clearing its error leaves other reads’
   errors intact. Keep the separate day read in the editor’s wait after a save. Clear a bad saved
   address on invalid date, missing worker or a definitive day refusal (`attendance.invalid` or
   `authorization.not_permitted`). Keep a
   temporary failure on the same address for Retry. Dismiss old refusals on opening or changing
   the choice. Through `packages/workforce/src/dashboard/index.ts`, reuse the contributed
   `navigationScopes` callback for Hours day-address changes. Preserve a month-close draft in
   place. Protect an Edit draft when leaving its day and an export draft when changing its worker.
   Accepted Back to the list closes Edit and the day. Any running command keeps receipt recovery.
4. Rerun the named files, `attendance-corrections-screen.test.ts`, the Hours accessibility and
   unsaved suites and Lane H’s unchanged gates.
   Open a saved day in a second Chromium tab and check the first tab retains its place. Keep Lane
   P pictures outside Git, in English and Spanish at 390 and 1440 px in both themes. Update
   `docs/backlog.md`, the shared pieces and design system entries, and both staff guides.
   Expect 115 to 180 added product lines and 125 to 190 added test lines, plus documentation.

The watcher cleared this plan on 13 December 2026 at 16:49 after Claude's plan review and re-read.
Share the saved-address validation and final refusal choice with To approve beside
`manager-day-editor.ts`. Check those rules there, and keep one saved-link refusal in the
Dashboard app test. Use one test body for the two Hours entry points. Register
`navigationScopes` on the Hours contribution, as the Adjustments contribution does.
