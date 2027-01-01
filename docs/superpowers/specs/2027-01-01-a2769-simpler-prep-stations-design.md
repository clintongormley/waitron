# A2769: simpler prep stations, and the kitchen, hours and printing code around them

2027-01-01. The owner reviewed prep stations on the logic map the same day and answered every suggestion there
(the page's `marks`). Five readers then covered all of `packages/venue-service/src` except its Dashboard screens,
and the kitchen, station and print files in `apps/server/src`, at 789f40b1af.

## What the owner decided

| Question | Answer |
| --- | --- |
| Delete the question about dishes with nowhere to go | Do it |
| Delete the rules for switched-off stations | Do it |
| List only the dishes that move, without extras or periods | Do it |
| Save a route straight away, without the window that asks | Do it |
| Say less when deleting a station or a department | Leave it |
| How should the two lists of what would move be the same? | **Use one list for both** |
| Check every field, from one list | Do it |
| Print one extra slip when a table is split off | Do it |
| Move a zone to another department | No, delete it |
| Allow hours that fall in the skipped hour in spring | Do it |
| Keep the start of day when moving a venue | Do it |
| Two small ones (past calendar days; late Bluetooth answers) | Do it |

The owner also marked these steps to simplify: a new station as the default, the late minutes, the second save of a new
station, printers saved one at a time and the separate station check for periods. The watcher clarified on 1 January 2027
that the menu check in section 4 stays for new or changed choices.

**Checks on requests stay** (owner, the same day): see section 6 of the
[A2763 design](2027-01-01-a2763-menu-code-tidy-up-design.md). Nothing here removes the only check on a request.

**Not answered: "Why do we need to check printer auth here?"** The two permissions can be held separately in a role a
venue makes, so the check stays unless the owner says otherwise.

## Where the findings are

`~/workspace/.waitron-dev/claude/logic-map/simplify/stations/` on the owner's Mac: `routing.json`, `calendar.json`,
`setup.json`, `kitchen.json`, `printing.json`. Below, `routing[3]` is the entry at index 3, counting from 0. Each has its
files, lines, known differences and risks, as of 789f40b1af.

They were compared by reading, not by running, except where this says so. The builder opens every copy and its callers
again, and drops a finding that turns out to differ, saying so in the pull request.

## Rules for every pull request

- Small, and each stands on its own. Every numbered part below is at least one.
- Existing assertions stay, except those for behaviour the owner chose to remove. A merge that needs a flag for each caller
  is not worth it.
- A fault gets a failing test first. If that test passes, there is no fault and nothing to fix.
- A change to a read on the sale path says so in a line starting `Sale-path read changed:`.
- No table, column or stored value changes here. What needs one is under Not included.
- **A screen that changes reuses the piece that exists**, and the pull request shows pictures in both themes, wide and at
  phone width. The owner sees parts 3 and 7 before they land.
- Say the product lines before and after.

## 1. Delete the question about dishes with nowhere to go

`routing[0]`, `routing[2]`, `printing[14]`. Before sending, charging or moving an order the till asks the box whether any dish has no
station, and has three windows for choosing one. Venue setup makes an active default station. Staff cannot close or delete the default.
A hand-edited import can leave the venue without one. Send then refuses dishes with no station.
Make default restores the fallback.

Run on 2027-01-01 (`probe-nowhere-to-go.test.ts` in the folder above; copy it into `apps/server/src`): 1,500 random station and route
changes and 21,000 dish checks never left a dish without a station. Taking the default away by hand
failed six of seven dishes at once.

- Delete the draft and order questions, `findDeadEnds`, the three till windows, the automatic check, the stored-order check and
  their words. Remove the stored dish's Make at request with its last caller. Rename what is left of the sale question for what it still answers.
- **Keep one refusal when a dish is sent**, if it ever has no station, naming the dishes in order.
  Keep reporting missed menu dishes after payment, including paid collections. Keep the existing refusal
  for a handwritten line with no chosen or default station, including which dishes it names.
- Keep choosing a station by hand for a custom item, and everything Last orders uses.
- Delete the star on the Products page for a category with no station, and the routing read it needs.

### Part 1d. Saved table drafts and sale preview

**Reuse search.** Searching for `askDraftDeadEnds`, `routingRevision` and `station.no_default`
found one automatic question, a revision also used by the set-menu preview, and a refusal that
names the dishes. Keep the revision and use the refusal on Send, including after allergy confirmation.

**Current design.** Keep the Order screen in [Till Order](../../design/till-order.md),
b1 frames 1–3 and b6 frames 13–14, approved 9 December. Section 1 removes the station question.

**Pieces used.** Keep the rows in `till-table-order-draft-panel.ts`, submission in
`table-draft-send.ts` and the named refusal in `refusal-errors.ts`. Check that the old address
answers 404 for a saved dish, a save asks no question and a refused Send keeps the draft.
Searching for `askSaleDeadEnds` and `/api/dead-ends/sale` found the counter and sent dish
edit callers, and the list of requests allowed when the disk is full. Rename the request
to `/api/sale-preview` and the till method to `previewSale`. Keep the request checks,
Last orders, preparation, allergy and numbered collection answers.
For a refused change to a sent dish, keep the Order screen's existing refusal in
`table-sent-line-change.ts`. Check that it appears without a sale preview or a second write.
Keep the dish details that `lateExtrasDish` uses for Last orders.

For Counter, keep [the 9 December design](../../design/till-counter.md) c1–c6 and the
Pay and Send controls in o5. Reuse `counter-order-check.ts` and `till-counter-placement.ts`.
Check that a refused save keeps the basket, an inactive station clears stale menu choices
and preparation still triggers the allergy question. Keep manual station selection and its
closed label. With part 1c on main, remove the unused question, its words and `findDeadEnds`.

Land-check:
product: 85-130
tests: 350-530
files:
- docs/backlog/till.md
- docs/developers/conventions-data.md
- apps/server/src/custom-item-edits.test.ts
- apps/server/src/dead-ends*.ts
- apps/till/src/screens/counter-order-check.ts
- apps/till/src/screens/till-counter-*.ts
- apps/till/src/widgets/dead-ends-*.ts
- packages/db/src/english-only-till-widgets-keeps.ts
- scripts/english-only.test.ts
- apps/server/src/till-menu-routes.ts
- apps/server/src/course-retention.test.ts
- apps/server/src/till-api*.ts
- apps/server/src/till-draft-routes.ts
- apps/till/src/api/client.test.ts
- apps/till/src/api/drafts-api.ts
- apps/till/src/screens/table-allergy.ts
- apps/till/src/screens/table-draft-send.ts
- apps/till/src/screens/table-order-screen-styles.ts
- apps/till/src/screens/till-table-order-*.ts
- apps/till/src/screens/table-sent-line-change.ts
- apps/till/src/screens/station-choices.ts
- apps/till/src/state/till-app-types.ts
- apps/till/src/widgets/edit-dead-ends-dialog.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/order*.ts
- apps/till/src/state/counter-round*.ts
- apps/till/src/widgets/test-helpers.ts
- apps/till/src/till-app.test.ts
- apps/till/src/state/draft-sync.ts
- apps/till/src/till-app.ts
- apps/till/src/till-app-*.test.ts
- docs/superpowers/specs/2027-01-01-a2769-simpler-prep-stations-design.md

### Part 1a. One refusal at Send

Reuse the missing-default refusal and its staff dish names. Keep the existing payment and collection alerts.
Remove duplicate checks on the active stations returned by `stationStates` (printing[14]).
Expect about 10 product and 15 test lines added. Check a mixed round, closed stations, paid orders and collections.

Land-check:
product: 1-20
tests: 5-30
files:
- apps/server/src/working-order-kitchen-fire.ts
- apps/server/src/errors.ts
- apps/server/src/station-move.ts
- apps/server/src/pass-board.ts
- apps/server/src/dead-ends.ts
- apps/server/src/working-order-open.test.ts
- apps/server/src/working-order-kitchen-fire.test.ts
- apps/server/src/working-order.late-send.test.ts
- apps/server/src/split-off-extras.send.test.ts
- apps/server/src/till-api.drafts.test.ts
- apps/server/src/till-api.unroutable-dish.test.ts
- docs/superpowers/specs/2027-01-01-a2769-simpler-prep-stations-design.md

### Part 1c. Paying and moving stored orders

**Reuse search.** Searching apps and packages for `askStoredDeadEnds`, `askOrderDeadEnds`
and `setMakeAt` found one question shared by payment preview and moves both ways
between a table and the counter. Go straight to the existing price and move requests.
Keep the bill checks, the allergy question and the closed-zone confirmation.
A station refusal ends the move. The draft and sale questions are separate work.

**Current design and pieces used.** Section 1 removes the stored question. Keep the existing
payment and move screens and their controls. No new screen or wording.

Check that both retired addresses answer 404 on a parked order, that a refused move
stops after one attempt and that a basket reload during the price check prevents Charge.
The watcher cleared retiring the two requests' own test cases on 1 January at 15:24.

Land-check:
product: 30-65
tests: 45-95
files:
- docs/developers/conventions-data.md
- apps/server/src/dead-ends.ts
- apps/server/src/attendance-line-service.test.ts
- apps/server/src/bill-editing.order-writers.test.ts
- apps/server/src/custom-item-edits.test.ts
- apps/server/src/move-bill.ts
- apps/server/src/move-would-send.ts
- apps/server/src/online-payment.test.ts
- apps/server/src/till-api*.ts
- apps/server/src/till-device-proof.test.ts
- apps/server/src/till-draft-routes.ts
- apps/server/src/till-order-line-routes.ts
- apps/server/src/working-order-context.ts
- apps/till/src/api/client*.test.ts
- apps/till/src/api/drafts-api.ts
- apps/till/src/api/orders-api.ts
- apps/till/src/screens/held-order-move.ts
- apps/till/src/screens/station-choices.ts
- apps/till/src/screens/table-bill-actions*.ts
- apps/till/src/state/bill-payment-checks.ts
- apps/till/src/state/stored-dead-ends.ts
- apps/till/src/state/till-app-types.ts
- apps/till/src/state/till-table-*.ts
- apps/till/src/till-app-*.test.ts
- apps/till/src/till-app.ts
- docs/superpowers/specs/2027-01-01-a2769-simpler-prep-stations-design.md

## 2. One rule for a closed station

`routing[1]`, `routing[3]`, `routing[9]`, `routing[10]`, `printing[9]`, `calendar[3]`. If a station is closed today or has been deleted, its dishes
go to the station it was sent to, or to the default. Delete the steps, reasons and "no replacement" results nothing can reach, and
the Dashboard's words for them. Ask which stations are open without loading every route and category.

### Part 2a. Read stations and close or reopen one

Share the timetable for routing and last orders at the same time. Reopen by clearing the closure.
Drop the duplicate byHand field and return just the destination for an extra.

Land-check:
product: 180-200
tests: 330-350
files:
- apps/server/src/*.test.ts
- apps/server/src/device-station-reads.ts
- apps/server/src/kitchen.ts
- apps/server/src/station-today-api.ts
- apps/server/src/working-order-late-send.ts
- apps/till/src/*.test.ts
- apps/till/src/api/*.test.ts
- apps/till/src/api/kitchen-api.ts
- apps/till/src/screens/*.test.ts
- apps/till/src/screens/till-station-board.ts
- apps/till/src/state/*.test.ts
- apps/till/src/widgets/*.test.ts
- docs/developers/conventions-data.md
- docs/superpowers/specs/2027-01-01-a2769-simpler-prep-stations-design.md
- packages/module/src/module.ts
- packages/venue-service/src/*.test.ts
- packages/venue-service/src/routing-store.ts
- packages/venue-service/src/routing-types.ts
- packages/venue-service/src/routing.ts
- packages/venue-service/src/station-times.ts
- packages/venue-service/test/retired-station-hours.test-d.ts

### Part 2b. Routing and screen results

Follow the daily destination without recording steps. Keep one availability flag per station in the queue.
Remove the disabled route warnings and the promise that the till will ask.
Keep only the unavailable notice for a deleted station on the till. In the three routing alerts,
describe a missing default or a closed station (watcher, 1 January at 19:21).
After part 1d lands, remove the switched-off default checks in the till menu route and their tests
(watcher, 1 January at 18:32). Allow up to ten added product lines and ten test lines for that edit.

Land-check:
product: 110-140
tests: 165-190
files:
- apps/dashboard/src/api/devices-api.ts
- apps/dashboard/src/i18n/alert-messages.ts
- apps/dashboard/src/i18n/alerts.test.ts
- apps/dashboard/src/screens/*.test.ts
- apps/dashboard/src/testing/device-settings-fixture.ts
- apps/dashboard/src/widgets/*.test.ts
- apps/server/src/*.test.ts
- apps/server/src/device-kitchen-screen.ts
- apps/server/src/device-station-reads.ts
- apps/server/src/till-menu-routes.ts
- apps/till/src/api/*.test.ts
- apps/till/src/api/kitchen-api.ts
- apps/till/src/screens/*.test.ts
- apps/till/src/screens/till-station-board.ts
- apps/till/src/screens/till-station-screen.ts
- apps/till/src/state/*.test.ts
- apps/till/src/state/station-screen-settings.ts
- apps/till/src/widgets/station-tabs.ts
- apps/till/src/widgets/station-today.ts
- apps/till/src/widgets/station-today.test.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/kitchen.ts
- packages/module/src/module.ts
- packages/venue-service/src/*.test.ts
- packages/venue-service/src/dashboard/*.test.ts
- packages/venue-service/src/dashboard/prep-stations-screen.ts
- packages/venue-service/src/dashboard/routing-cell-editor.ts
- packages/venue-service/src/dashboard/routing-grid.ts
- packages/venue-service/src/dashboard/routing-preview.ts
- packages/venue-service/src/dashboard/station-delete-copy.ts
- packages/venue-service/src/dashboard/strings.ts
- packages/venue-service/src/kitchen-screens.ts
- packages/venue-service/src/routing-store.ts
- packages/venue-service/src/routing-types.ts
- packages/venue-service/src/routing.ts
- packages/venue-service/src/station-delete-routing.ts

## 3. One list of what would move

`routing[6]`, `printing[8]`.

- **The list:** the dishes that would go to another station at the usual times, grouped by where they come from and go to, with the
  table of every dish that opens. No extras beside each dish, no periods, no reason. An extra is listed when its own route changes.
- **It shows in two places:** moving products to another category, as today, and deleting a station, in place of the sentences
  from `station-delete-routing.ts`, which goes.
- **Changing a route saves at once**, for a category, All categories and the default station, as a single product's route does
  today. Delete the Review route change window on Routes, its request and its checks. A refused save keeps the editor open with its
  message, as today.
- Everything that stops a deletion, and the rest of what the delete window says, stays.

This replaces the 1 October and 29 November decisions that a routing change asks first, and frame 9 of the
[prep stations design](2026-11-29-prep-stations-design.md).

## 4. Saving a station and a route

`kitchen[16]`, `printing[1]`, `printing[2]`, `printing[10]`, `printing[16]`, `routing[11]`, `setup[8]`.

- One list of the station form's fields and what each may be, read by one shared reader. Every check stays, once, where the
  request arrives. Use the readers in `@waitron/server-kit` and `menu-request-fields.ts` before writing another.
- A new station is saved whole, in one step. Its printers are saved as one list.
- Adding a station can no longer make it the default. Routes does that.
- One check that a station is still there, for a route and for its period choices.
- **Keep the refusal for new or changed choices** (watcher, 1 January 2027). If the period's menu sells nothing in
  the row, refuse a new or changed choice but allow a saved choice to stay unchanged.
  The owner marked this refusal for simplification and was told on 1 January at 15:16 that it stays for new or changed choices only.
- Delete the three station and printer requests, and the second set of station calls, that nothing uses.

## 5. Kitchen tickets and the pass

**Fault first: MOVED slips list food already served** (`kitchen[0]`). Seat a table, send soup and steak, mark the soup served, then move the
party. The slip should list only the steak.

**Then one extra slip when a table is split off a group.** Use the rule every other table action has, and delete `readNamesOnPaper`,
`readTablesHeldOverTime` and `enqueueMovedSlipsForNamesGone`. The kitchen sometimes gets a slip it could have done without, and never
misses one.

**Fault: a counter order put back on HOLD at the pass misses its note-change slip** (`kitchen[4]`, first step only: one shared condition for "the
kitchen has paper for this dish").

Then `kitchen[1]`, `[2]`, `[5]`, `[7]` to `[15]`, `[17]`, `[18]`, `routing[4]`, `[5]`, `[12]`. Start with `kitchen[1]` and `routing[5]`: they are on the
sending path.

## 6. Opening hours and timetables

- **Fault: a period's Last orders list can leave out a station** after the venue changes its start of day (`calendar[0]`,
  `last-order-routing.ts:149`). It uses the first start the venue ever had.
- Delete the check that refuses special-day hours in the hour the clocks skip in spring. The time moves to the moment of the change, as
  weekly hours do. Test a special day on that night, ending at 02:30, from saving to the till.
- Delete the redrawing of past calendar days for a venue that once changed its start of day.
- Importing a venue and going live keep the start of day they were given. The form shows it and says it can be changed afterwards in
  the settings. Delete `import-hours.ts` and what only it needs. **The form changes, so it needs a picture the owner approves.** The
  go-live files count as fiscal for the landing gate.
- Then `calendar[1]` to `[9]` and `[14]` to `[19]`, `setup[0]`, `setup[1]`. Start with `calendar[1]`, `[4]` and `setup[1]`: they run on every menu check.

## 7. Zones and departments, after the bookings branches land

Several unmerged bookings branches change `operations.ts`, `routes.ts` and `service-delete.ts`, so this part waits for them.

- Delete moving a zone to another department: its half of the window, its request, `moveTableTypes`, `moveZoneBookings` and the two
  readiness codes nothing can reach. Seeds set the department directly.
- Then `setup[2]`, `[4]`, `[5]`, `[7]`, `[9]` to `[12]`, `[14]` to `[18]`, `routing[7]`, `routing[8]`, `routing[13]`. Search the Waitron Cloud repository before deleting the requests in
  `setup[2]`.
- **Fault: a department's delete message lists Table 10 before Table 2** (`setup[7]`).

## 8. Printing

- **Fault: the Demo printer comes back to deleted stations at every start** (`printing[11]`).
- **Fault: deleting a station or a department empties staff roles without saying so** (`printing[12]`). Name the roles in the delete window, with
  the others it already lists.
- Delete what remembers late answers from Bluetooth printers after giving up on them.
- Then `printing[0]`, `[3]` to `[7]`, `[15]`, `[18]`. In `printing[0]` keep the refusal of `active`.

## Not included

- Anything that changes a table or a stored value: the second step of `kitchen[4]`, and taking the labels out of the stored allergy record
  in `kitchen[6]`. The duplicate table of names in `kitchen[6]` can go if the record stays as it is.
- The import checks the database also makes (`setup[13]`): they are checks on what comes in.
- Cloud-polled printers (`printing[17]`): planned in `docs/backlog/printers.md`.
- Re-checking a special day's other hours when "repeats every year" changes (`calendar[13]`): not put to the owner.
- A shorter message when deleting a department (`setup[6]`): the owner said to leave it.

## Order

1, 2 and 3 in that order, since each removes code the next would touch. 4 after 3. 5, 6 and 8 can go at the same time as those, in other
lanes. 7 waits for bookings.

## When each part lands

Put its merged commit in the watcher's done note. The logic map counts code as simplified from those commits.

### Part 1b. Products and the Move preview

**Reuse search.** Searching for `getFolderRouting` and `folderMadeAt` in the Dashboard found
both the category warning and a refresh of the Move preview. Keep the existing preview request.
Refresh it when the destination, products or categories change. For a route change alone,
cancel and reopen Move (watcher, Lane G, 1 January 15:11).

**Current design.** Keep the Products tree in DESIGN.md, List rows (#6505, December 2026).
Remove the routing star and its read as specified in §1. The notice goes because that read goes.
**Pieces used.** Keep the category counts in `product-list.ts` and the existing Move window
in `product-browser.ts`. Check that a category refresh keeps Move disabled until its preview returns.

The plain routing response goes with its last caller (watcher, Lane G, 1 January 15:02).
The Routes grid keeps the full period list. Lane P reviewed the rows at 96b6298b7b.
The dated A655 correction in menu.md addresses its required fix. The watcher confirmed
at 15:11 that no second picture read is needed for these fixes.

Land-check:
product: 15-35
tests: 45-100
files:
- apps/dashboard/src/api/catalog-api.ts
- apps/dashboard/src/api/client.test.ts
- apps/dashboard/src/api/live-queries*.ts
- apps/dashboard/src/dashboard-app*.test.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/products*.ts
- apps/dashboard/src/screens/products-screen*.ts
- apps/dashboard/src/screens/*-owners.unsaved.test.ts
- apps/dashboard/src/widgets/folder-made-at*.ts
- apps/dashboard/src/widgets/product-browser*.ts
- apps/dashboard/src/widgets/product-editor.unsaved.test.ts
- apps/dashboard/src/widgets/product-list*.ts
- apps/dashboard/test-durations.json
- scripts/dashboard-client-split.json
- apps/server/scripts/a1308/time-today-wake.ts
- apps/server/src/guide/*/products.md
- docs/backlog/menu.md
- docs/developers/product-categories.md
- docs/superpowers/specs/2027-01-01-a2769-simpler-prep-stations-design.md
- packages/db/src/english-only-dashboard-widgets-keeps.ts
- scripts/live-today-wake.test.ts
- packages/venue-service/src/routes.ts
- packages/venue-service/src/routes.test.ts
- packages/venue-service/src/routing-store.ts
- packages/venue-service/src/routing-store.test.ts
