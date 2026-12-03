# A1799 · Loading, failed reads and empty lists

The [Round 2 design](../specs/2026-12-02-one-of-each-ui-design.md#round-2--loading-couldnt-load-nothing-here-a1799)
records the owner's decisions under “Where the owner's answers are recorded” on main at
`63f8900df4`. In session `waitron-95` the owner chose “A: grey shapes (Recommended)”,
“A: notice box (Recommended)” and “A: centred (Recommended)”. The watcher clears the build plan.

First, the till names the read that failed when the box replies with an error. Then the till's
Floor and the dashboard's Floor plans share the three states from `@waitron/ui`. Use the design's
tokens and roles. Keep headings and available controls. Show static `wt-placeholder` shapes at
300 ms and the lifted waiting status at 5 s. A failure shows at once with **Try again** inside
the pale red box and outside the announced message. Centre muted empty text in the existing frame.

| PR, about 3 hours each | Product / test lines, added + removed (est.) | Screens and focused checks |
| --- | ---: | --- |
| 0. Till wording | 65 / 75 | In `apps/till/src/till-app-floor-empty.test.ts`, inject a 500 into the real `TillApi.getTablesState`. Watch the phone case fail on the WiFi words. Compare a rejected fetch and retry with returned tables. Use `api/client.ts`'s HTTP status and `isNetworkFailure` in the Floor catch in `till-app.ts` and the corresponding `till-drawer-close.ts` catch. The drawer test preserves permission refusals. |
| 1. Shared pieces, Till Floor, drawer close and Floor plans | 350 / 260 | Move the 300 ms and 5 s timer from `state/first-read.ts` into UI. Keep the 15 s recovery offer as a till-only option. Start and stop from the existing read state, with cancellation and late replies pinned by `first-read.test.ts` and the Floor suite. Share the notice paint from `widgets/first-read-notice.ts`, taking translated copy and the caller's retry. Keep the till's own shapes. Reuse Floor plans' persistent `wt-notice` and read callbacks. Extract the empty text from `wt-data-table-message.ts` and keep its frame and slots in the table. Check token paint, axe in both themes and Floor plans' retained data and independent action error. Update Loading placeholders in the design system. |
| 2. Shared table adoption | 150 / 120 | Point `wt-data-table`'s existing loading state at the shared timer and shapes. Add a read-specific error and retry path with Servers as its first caller. Keep the validation and action error path. `wt-data-table.server-paging.test.ts` pins retained controls and retry. Capture the affected callers of the shared table states. |
| 3. Till service and kitchen | 310 / 160 | Basket, Counter, menu search, Order, Pass, stations and `floor-zone-menu`. Check the three named empties. Include read retries in bill search, split rows, finish table, Give back and the reason pickers. |
| 4. Till sign-in and staff | 200 / 110 | Sign-in, device zones, Hours, attendance and schedule. Preserve pending-read retry in `till-app-open-table.test.ts` and schedule retry in `till-schedule-screen.test.ts`. |
| 5. Dashboard catalogue | 280 / 150 | Menus, products, modifiers, set menus, Units, previews, menu patches, extra list and translation editor. Fold in the paint from `products-list-load-feedback.ts`. `products-screen.test.ts` checks retry and `units-screen.test.ts` checks one Add. |
| 6. Dashboard shell, box and equipment | 310 / 150 | Shell language load and setting lookup, Modules, backup, diagnostics, devices, printers and servers. Check the newer snapshot in `devices-screen.test.ts`. |
| 7. Dashboard trading and people | 250 / 130 | Sales, orders, payments, purchases, alerts, staff and schedules, including card-provider panels. `orders-screen.test.ts` preserves field refusals. |
| 8. Venue settings and service | 300 / 155 | Venue details, languages, defaults, department receipts, privacy, zone repair, appearance, email, Venue Service and Bookings. In `venue-operations-loader.test.ts`, the heading survives failure and retry. |
| 9. Other modules | 250 / 140 | Media, Adjustments, Staffing, Workforce and VeriFactu. Check read recovery in their affected suites, including `image-library.test.ts` and `adjustment-report-screen.test.ts`. |
| 10. Setup and customer menu | 120 / 75 | Check the status read in `handover-screen.test.ts` and empty search in `customer-menu-page.test.ts`. Finish the sweep and remove A1799 from the backlog. |

In PR 1, use the per-file count pattern in `scripts/native-form-fields.test.ts` for the
read-error/retry guard. Inventory existing copies in app and module views and translations,
including table bindings. Prove a new handwritten read error and retry fails and a shared
notice and action retry pass. Shrink the list as area PRs adopt the pieces. Survey the till's
remaining Try now and retry sites by their handler. Retry of a write, such as saving a ticket
printer, stays with the action. Keep A1795's catalogue and other guards, A1798 and migrations out.

Keep existing read paths, passive refreshes, newer snapshots and separate action errors. Start each
change with a focused failing test and rerun it after the fix. Update affected English and Spanish
guides. Show each changed screen beside option A in light and dark at phone and wide widths for
Lane P and the owner. Keep the captures out of git.
