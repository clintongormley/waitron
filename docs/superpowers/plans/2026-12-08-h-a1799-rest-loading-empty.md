# Lane H · A1799 dashboard loading and empty lists

Dashboard managers see timed loading shapes and centred empty-list sentences. Ship PRs 5–9 in
order, each usable on its own. Use each row of the [original rollout table](2026-12-02-a1799-load-empty-error.md)
as the full screen list. Adopt only where a state still needs the shared treatment. Lane K’s A1915
owns failed-load notices, retry handlers and `scripts/read-error-retry.test.ts`. Preserve existing
read paths and action refusals. Use the existing layouts, shared pieces, APIs and data.

- **Current design.** Use each screen’s [Current drawings](../../../DESIGN.md#current-drawings)
  and preserve newer changes. For these states use the approved [Round 2 and its How it looks section](../specs/2026-12-02-one-of-each-ui-design.md#round-2--loading-couldnt-load-nothing-here-a1799)
  (2 Dec 2026), option A of `option-L.png` and `option-E.png` in
  `~/waitron-campaign-shared/mockups/2026-12-02-load-empty-error/`.
- **Shared pieces.** Bind `loading`, translated `loadingMessage` and `emptyMessage` in
  `packages/ui/src/components/wt-data-table.ts`, backed by `wt-data-table-message.ts` in the same
  folder. Elsewhere use `watchFirstRead` in `packages/ui/src/first-read.ts`, `listReadShapes` and
  `firstReadNotice` with its styles in `packages/ui/src/first-read-notice.ts`, and `readStateCopy` in
  `packages/ui/src/i18n/read-state-strings.ts`. Use `packages/ui/src/components/wt-placeholder.ts`
  for field shapes and `emptyReadMessage` with its styles in `packages/ui/src/empty-read-message.ts`.
  Show still grey shapes at 300 ms and the translated waiting notice at 5 s. Stop on settlement or
  departure. Centre one muted body-size sentence after a confirmed empty result. Keep the existing
  frames, headings and available actions, and keep rows visible through passive refresh.

| PR | Product / test lines, added + removed (original) | Adoption and focused checks |
| --- | ---: | --- |
| 5 · Dashboard catalogue | 210 / 120 (280 / 150) | Replace the pending line in [Products feedback](../../../apps/dashboard/src/screens/products-list-load-feedback.ts). In [Products](../../../apps/dashboard/src/screens/products-screen.test.ts), hold the read through 300 ms and 5 s, then answer empty and check that shapes clear and the zero count appears. Drop the duplicate Add in [Units](../../../apps/dashboard/src/screens/units-screen.ts) and check that the [heading action](../../../apps/dashboard/src/screens/units-screen.test.ts) opens the form and regains focus. Keep the Menus table and Set menus’ [existing loader](../../../apps/dashboard/src/screens/menu-list-layout.ts). |
| 6 · Dashboard shell, box and equipment | 225 / 110 (310 / 150) | Time the [shell’s language wait](../../../apps/dashboard/src/dashboard-app.ts). In its [test](../../../apps/dashboard/src/dashboard-app.test.ts) keep Logout visible and mount the editor only after the answer. In [Diagnostics](../../../apps/dashboard/src/screens/diagnostics-screen.test.ts) hold the log read and check that the centred empty log follows an empty reply. Preserve the [newer live device join](../../../apps/dashboard/src/screens/devices-screen.test.ts) when the reopening read finishes. Servers already uses the shared table states. |
| 7 · Dashboard trading and people | 170 / 95 (250 / 130) | Adopt the pending and empty pieces in [My Schedule](../../../apps/dashboard/src/screens/my-schedule-screen.ts). Its [suite](../../../apps/dashboard/src/screens/my-schedule-screen.test.ts) checks that shifts stay visible while swaps and absences wait, and each empty sentence follows its answer. Keep Orders’ shared table and its [Table-only field refusal](../../../apps/dashboard/src/screens/orders-screen.test.ts). |
| 8 · Venue settings and service | 225 / 115 (300 / 155) | Time the first read in [Venue operations](../../../packages/venue-service/src/dashboard/venue-operations-loader.ts). In its [suite](../../../packages/venue-service/src/dashboard/venue-operations-loader.test.ts) check the pending heading and that passive updates keep the loaded view and dirty draft. In [Bookings](../../../packages/bookings/src/dashboard/bookings-screen.test.ts) check that the centred sentence follows an empty reply and Add stays visible. Floor plans already uses the shared pieces. |
| 9 · Other modules | 185 / 105 (250 / 140) | In the [Image library](../../../packages/media/src/dashboard/image-library.ts), time the first read and centre the picker and filtered empties. In its [suite](../../../packages/media/src/dashboard/image-library.test.ts) check that pending gives way to a confirmed empty result, with Clear filters still available where applicable. Keep the upload actions and the [Adjustments entries table](../../../packages/adjustments/src/dashboard/adjustment-report-screen.ts) bindings. If touched, keep the [paged rows through refresh](../../../packages/adjustments/src/dashboard/adjustment-report-screen.test.ts). |

For each PR, run focused assertions red first, then green. Check existing failure and retry only
where a changed branch can affect them. Apply the queue’s unchanged fiscal and Task 7 gates and
Lane H’s `RUNNER.md` H2. Record each slice under A1799 in the [backlog](../../backlog.md), keeping
the till, setup and customer-menu follow-ups. Update English and Spanish guides only where visible
words change. Compare each changed screen’s pending and empty states with the approved drawings
at 1440 and 390 px, light and dark, English and Spanish. Keep captures outside git, show Lane P
first and the owner before landing, and include the required `Design rule change:` line.
