# A2674 Dashboard phone audit

## Reuse search

I checked `apps/dashboard/src/core-screens.ts`, searched `dashboard-app.ts` for
`contributedScreens` and checked `dashboardPath` in `navigation.ts`. Use the core and
module pages, profile, links and editor addresses. Open Add, Edit and ⋮ to find nested
windows without addresses. Check DESIGN.md for each apparent fault. A drawer or sideways
scroll alone is fine. Check that ⋮ stays visible and you can still reach every action.

## Which jobs can you finish by touch?

- [ ] Start `wa-wt demo waitron-check-h-a2674-dashboard-phone` in this isolated checkout.
  Use Spanish as the demo owner. Record revision and counts by page. Choose busy periods,
  add disposable bookings, purchases, printers, devices and long names where sparse.
  No real sends, charges or changes to a shared venue. Never pass an empty list.
- [ ] Start with Orders, Bookings, Products, Menus, Floor plan, Purchases and Printers.
  Leave box administration last. Include Calendar outside its editors, My hours and My schedule.
  Skip the eight pages in the 30 December critique (Staff, Staff roles, Access roles, Rota,
  Time corrections, Hours approval, Approvals and Planned and actual).
- [ ] Open every page and saving window at 360 × 844 and 390 × 844 in headless Playwright
  Chromium with mobile and touch enabled. At 360 do each main job once. Repeat at 390
  on failure or a different layout. Tap visible coordinates, swipe and drag by touch,
  type after tapping. No automatic scrolling, forced actions, fill or scripted clicks.
  Recheck text windows at reduced height as a keyboard approximation. State the simulation limits.
- [ ] On reports change the period or filter and check the result. Add, change, save or delete
  demo records as appropriate. Reopen to check persistence or confirm absence.
  Stop within three hours. Run `wa-wt down waitron-check-h-a2674-dashboard-phone` for this stack.
  Keep scratch work in its own `mktemp -d` folder and delete only that folder.
- [ ] Give the watcher one table in `~/waitron-campaign-h/receipts/a2674/results.md`.
  Group by Cannot be done, Can be done with trouble, Fine. Give page, width, blocked tap
  or necessary detour and one linked local picture per finding. Fine means the job succeeded
  without trouble and both widths were checked. Give names only. Directly below, list all
  untried jobs and reasons, including zone repair if unavailable. No fixes or drawings.

Only this plan goes in git. No product or test changes.

Land-check:
product: 0-0
tests: 0-0
files:
- docs/superpowers/plans/2026-12-30-a2674-dashboard-phone.md
