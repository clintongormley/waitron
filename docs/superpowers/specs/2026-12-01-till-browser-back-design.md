# Till: browser Back follows the till's screens — design

Status: decided with the owner on 2026-12-01. Every decision here is the owner's unless it is marked
"builder's call". It replaces the till half of the address rules in
[design-system.md](../../developers/design-system.md) ("Only meaningful navigation pushes history.
Payment steps, modifier dialogs and draft edits do not …"); the build rewrites that paragraph.

## Why

The owner, on a phone: "clicking eg from order to pay doesn't update the URL so it breaks the back
button/swipe - review all of these interactions and update the url where appropriate". Then: "also
for dialogs which you close with cancel or escape (or also back) the cancel or escape should remove
the page history for that dialog".

What the till does today (read from the code on 2026-12-01, not run):

- Only the top tabs (`#setActiveTab`), the floor's room tabs (`till-floor-screen.ts`), the six
  destinations (`#pushDrill`: Schedule, Stations, Pass, Hours, Hours approval, Find bill) and the
  chosen station write the address, through `UrlStateController` (`packages/ui/src/url-state.ts`)
  and `apps/till/src/navigation.ts`.
- Nothing inside a table writes it: Order, New order and the menu, Pay, Split, the receipt and every
  sheet. A back swipe from Pay leaves the table.
- On a till, opening a table writes nothing (`table-order` is not a destination).
- The app's own Back buttons push a new entry instead of going back (`#popDrill`, and
  `#returnToFloor` through `#onTabSelect`), so after one the browser's Back reopens the page just
  left and history keeps growing.
- The address never names the table, so Forward to an order entry shows whichever table is still
  held, and a reload on `/tabs/order` deliberately falls back to the home tab (`till-app.ts`, the
  comment beginning "Nothing in the address says which table was open").
- `#writeUrl` does not wait for the "Keep editing / Discard" answer, so after Keep the screen has
  changed and the address has not.
- The owner's screenshot showed a bare `/till/tabs` on a table's New order screen. No code path read
  explains it; the build reproduces it before fixing it.

## Decisions

1. **Opening a table adds a history step whose address names the table and its bill**, on phones,
   tablets and tills. The path shape is the builder's call within `tillPath` (for example
   `/till/tabs/order/table/<table-id>/bill/<bill-id>`). Back returns to the screen the table was
   opened from.
2. **A reload or a link to a table's address reopens that table and bill** once sign-in and device
   checks pass and the floor has been read (the resume after sign-in already reopens a table from
   its table and party ids). If the table no longer has that bill open, or the person may not open
   it, the till lands on the floor and replaces the entry.
3. **On a phone, Order and New order (the menu) are separate steps.** Back from the menu returns to
   Order. Moving between them by the foot buttons adds a step; the builder decides whether the
   choice lives in the address or a history-state marker.
4. **Pay is a step**, at a table and at the Counter (the Counter's collect-payment stage). Back from
   Pay does what Pay's own Back does, including the "Keep editing / Discard" question when an amount
   has been typed.
5. **Split, inside Pay, is a step.** Back leaves Split before it leaves Pay.
6. **After payment the receipt replaces Pay's entry**, so Back never reopens a paid bill's Pay. Done
   then returns home by replacing the entry, as today (`till-app-handheld-pay.test.ts`, "Done adds
   no history", stays).
7. **Every dialog and full-screen page is a step, and Back closes the one on top** (owner: "ok" to
   "every dialog, small ones included, gets a history step"). That covers full-screen pages (the
   invoice recipient screen, the allergy screen, Move allergy, Move to station, clock-in and
   attendance questions, the profile page, Equipment, the Counter's menu, custom item and floor
   basket) and small dialogs (dish details and choosing extras, pickers, confirm questions such as
   "Discard changes?").
   (11 December 2026, A1984: built for every window over a table's order, one history step each, on
   the owner's answer of 10 December; windows on the floor, the Counter and inside Pay have no step
   yet, `docs/backlog/till.md`.)
   (12 December 2026, A2014: windows on the floor and the Counter now take a step each too; windows
   inside Pay and the Counter's own payment, windows inside a destination such as Find a bill or Hours,
   the Counter's phone menu and the floor basket still have none, `docs/backlog/till.md`.)
   (12 December 2026, A2014: windows over Pay take a step too; the Counter's own payment, windows
   inside a destination, the Counter's phone menu and the floor basket still have none,
   `docs/backlog/till.md`.)
   (12 December 2026, A2014: windows of the Counter's own payment, and any window open while an order
   is collected there, take a step too; the Counter's paid pane, the delivery screen over a table's
   paid receipt, windows inside a destination, the Counter's phone menu and the floor basket still
   have none, `docs/backlog/till.md`.)
   (13 December 2026, A2029, first part: windows inside destinations and the paid receipt reopened
   from Find a bill now take steps.)
   (13 December 2026, [A2029, second part](../plans/2026-12-13-f-a2029-till-back.md),
   the report over Counter Paid, receipt delivery, the phone Menu and the floor basket each take a step.)
8. **Closing a dialog by any route removes its step**: Cancel, Escape, Back, and finishing it (Save,
   Done, a choice that closes it). Closing never leaves a step behind for Back to land on. A dialog
   that opens another dialog adds its own step on top, and closing the inner one returns to the
   outer one.
9. **A dialog's step does not survive a reload**: after a reload the till shows the screen beneath it
   and replaces the entry (builder's call; the dashboard's Products editor does the same with a direct
   link). Whether a dialog's step changes the visible path is the builder's call; full-screen pages
   with an address of their own are easier to test.
10. **The app's own Back, Close and Floor buttons go back through history** over a step the till
    added in this session, so the browser's Back and the app's Back always agree. Over a step the till
    did not add (after a reload or a link), they replace the entry instead.
    (9 December 2026, owner, A1977: a bill's **Tables** always lands on the tables; from a screen
    with its own step, such as Find a bill, it replaces the bill's entry instead of going back to
    that screen.)
11. **Forward or Back to a step that is no longer valid** (the table's bill was paid or moved, the
    dialog's subject is gone, a destination is no longer allowed) lands on the nearest valid screen
    and replaces the entry. Forward never reopens Pay for a paid bill.
12. **Back over a step with unsaved changes asks the existing "Keep editing / Discard" question**;
    on Keep, the screen and the address both stay where they were.
13. **What does not add a step:** editing a draft (quantities, notes, ticking dishes) and the lock
    screen. Signing out replaces the entry, as today.

## How the build is checked

- Tests observe history with spies on `history.pushState` and `replaceState`, never `history.length`
  (CLAUDE.md §4), and drive real Back and Forward in browser tests.
- Tests that pin the old rule are rewritten to this spec and the commit names it, among them
  `till-app.test.ts`'s "keeps the last menu through payment … without adding history" and the
  open-table cases in `till-app-open-table.test.ts`.
- A run on a real phone (or Chromium at phone width) shows: floor → table → menu → Order → Pay →
  Split, then Back five times returning step by step to the floor; and a dialog opened and closed by
  Cancel, by Escape and by Back, each leaving the history as it was before it opened.

The dashboard's Products editor already does the same for its editor
([plan](../plans/2026-11-26-products-browser-back.md)): position checks against the navigation
guard, and a history-state marker where no guard exists. If the dialog step lives in a shared
primitive, only the till switches it on in this item; the dashboard's dialogs are not in scope.

## Size

Large. Builder's call how to slice it; one natural order is (a) the table address, Order and menu,
and the app's Back buttons, (b) Pay, Split and the receipt, (c) dialogs and full-screen pages.
