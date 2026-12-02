# Till Browser Back: table, bill and menu (A1766 slice 1)

**Goal.** Open a table and its bill from its address. On a phone, Back from New order returns to
Order. Back from the table returns to the screen that opened it. Follow the [owner's design](../specs/2026-12-01-till-browser-back-design.md).
Pay, Split and the receipt come in slice 2. Dialogs and full-screen overlays come in slice 3.

**Baseline.** In Chromium, opening table `t7` on the phone renders New order for bill `wo-7` at
`/pos/tabs/order`, with one push. The same probe before #4913 ended at `/till/tabs/order`.
Neither run reproduced the phone's exact bare path. Build on `/pos/`, now on main.

1. **Move the existing address handling first.** Extract `#writeUrl`, `#onHistory`, `#setActiveTab`,
   `#restoreDestination`, `#pushDrill` and `#popDrill` into `apps/till/src/till-navigation.ts`.
   Have `till-app.ts` supply the existing screen checks, state setters, loads and draft handling.
   Keep `UrlStateController`, `NavigationGuard` and `navigation.ts`'s `tillPath`. Run the existing
   tab, Floor, destination and draft refusal cases before and after the move. Keep both capped
   files within their caps.
2. **Name and reopen the same bill.** Add table and bill fields to `tillPath` for
   `/pos/tabs/order/table/<table-id>/bill/<working-order-id>`. Write once after a successful open
   on every POS presentation. Keep the rendered bill and address together when staff switch bills.
   After sign-in or accepted Back/Forward, reuse the existing floor/read and table-open paths.
   Before reading the named bill, confirm the live table is in scope and that its party's bills
   read includes that bill in an open or placed state. Do not seat a table from a link. Use the
   existing session/visit checks through the load. If the link cannot be opened, replace it with
   the permitted Floor, or the device's home if Floor is unavailable. The same path applies when
   the bill ceases to be valid before Forward reaches it.
3. **Make the controls follow Back.** In `screens/till-table-order-screen.ts`, expose the two
   existing narrow views to the app and make the Menu and Order buttons request a guarded route
   change. The phone's New order adds `/view/menu`. Keep the initial view choice and focus behavior.
   On a phone that opens directly on New order, put Order just behind it so Back goes there first.
   Resize, refresh and passive changes add no view step. Use `NavigationGuard.position` to tell
   which entries the current page added. An app Back through one of those entries traverses history.
   An app Back from an initial link replaces the entry with the parent. Browser traversal restores
   the accepted route and does not push. Confirm Keep editing leaves both address and screen in
   place. Preserve Floor saves and the destination permission checks.

**Tests.** In `till-app-open-table.test.ts`, run the new cases red first. Cover one address per
successful wide table open, an exact bill restored after sign-in and on Forward (use two bills and
choose the second), and an invalid or out-of-scope link replaced without opening or seating.
Drive the phone's real view buttons and Back/Forward through Order and New order. Test in-app
Back both with an entry behind it and from a direct link. In `till-app.test.ts`, keep the existing
Keep editing check and update only the assertions this slice changes. Spy on history writes.
Run both changed files and record the phone-width trip from Floor through the two views for the owner.

**Docs and size.** Update `docs/developers/design-system.md` for the navigation that ships, and
`apps/server/src/guide/{en,es}/table-service.md` at `#service-steps`. Update the remaining A1766
work in `docs/backlog.md` when the slice ships. Expect 130–170 moved product lines, 150–240 added
product lines beyond the move, and 130–200 added test lines. Run focused browser checks and the
normal push checks. One Claude run-it review for the slice, as the queue directs.
