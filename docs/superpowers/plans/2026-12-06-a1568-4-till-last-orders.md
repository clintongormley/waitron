# A1568-4 · The till's last orders

[Design, sections 2–6](../specs/2026-11-24-last-orders-per-station-design.md), approved by the owner on
24 November ("y", recorded in the design). Approved pictures (never committed):
`docs/handoffs/2026-11-24-last-orders-mockups/shots/` in the main checkout — `headings`, `t1502`,
`before-after`, `search2`, `window2` and `dropdown` are the till's; the queue's corrections stand: the
filter is an icon, the closed box says just "Lunch", and search tiles show no "Kitchen closed" words.
The dropdown is drawn today as A1624's box and panel
([design](../specs/2026-11-27-till-menu-period-dropdown-design.md)); the ended menus join its list.
Lane C, queued by the watcher 2026-11-24 15:08, unblocked 2026-12-06 00:15.

Facts below cite `main` at `83f1d96f94`, from reading the code. A fresh-context read of this plan
(2026-12-06) checked its citations and found D2's routing fault, the At-the-end gap, the unsent first
order and the device clock; those are folded in below.

## What is there and what is missing

- The server applies the rule: `lastOrderDishes` (`packages/venue-service/src/last-orders.ts:26`)
  answers "stopped or not, and which station" for one moment. It returns no stop time. Once the
  moment is at or past a run's end it reads "the running period's routing" as `null`
  (`last-orders.ts:80-81`), which the routing reader answers with the period running when the reader
  was made (`routing-store.ts:945-963`), not at the moment asked. "At the end" settings are not
  stored (`menu-timetable.ts:487`), so with every station At the end `lastOrders` is undefined
  (`:315`), `lastOrderDishes` returns at once when no run has an offset (`last-orders.ts:42-47`), and
  the server falls back to the old rule (an ended menu is late), which knows no station.
- "Ordered during" is stored in `bill_ordered_periods` (`packages/db/src/schema/orders.ts:225`),
  keyed by the run's occurrence key (`floor-layout-due.ts:36`). Nothing reads it yet.
- The till receives no stop times, no stations and no ordered-during fact. The offers read
  (`operations.ts:911`) and `GET /api/menu-state` (`operations.ts:1116`) are per zone. The `menu_period.ended` refusal
  names periods, not stations or times (`venue-service/src/errors.ts:82`), and the till's agreement
  is menu-wide (`lateSend.menuIds`, `apps/server/src/late-send.ts:28`).
- The till has no faded tile, no clock, no countdown heading; an open table whose period ends shows
  "Last orders have ended" (`till-menu-offers.ts:344-353`, `till-table-order-screen.ts:3814`); the
  box lists orderable menus only (`menu-switcher.ts:234`); search covers orderable menus only
  (`menu-browser.ts:748`).
- File caps (`scripts/product-file-size-limits.json`, 1,000 lines by default):
  `till-table-order-screen.ts` is at 6485 of 6527 lines, `till-app.ts` at 16554 of 16577 and
  `widgets/basket.ts` at 1248 of 1250; `working-order-pricing.ts` (969), `till-counter-screen.ts`
  (924), `till-menu-offers.ts` (908) and `menu-browser.ts` (906) are near the default. New code goes
  in new files; these files gain only the wiring, and `basket.ts` gains no lines at all (the row
  warning's wording comes from the shared helper it already calls).
- `wt-icon` has no clock (`packages/ui/src/components/wt-icon.ts`); PR 1 adds `clock`.

## Decisions (the builder's, per the design's "Left to the builder")

- **D1. The server works out each dish's stop time; the till keeps the clock.** A new read gives,
  for one zone and optionally one bill, every dish on the menus the table may order from, with the
  instant it stops (`stopsAt`, at the latest the business day's end) and the station it then asks.
  The till draws the clocks, fading and heading from its own clock against those instants, so
  nothing is polled per minute. It re-reads on opening a table or Counter order, when the existing
  poll reports a service or setup change (`menuServiceChanged`, `setupRevision`, and the
  `lastOrdersRevision` it gained in review, which moves when today's periods or their last orders
  change, and, while today has any, when the Routes, the category tree, or the stations' names,
  whether they are active or the default, and today's closures change; a
  product moved to another category reaches the till at its next other read), and after an
  add or send (the table may now count as ordering during the period).
- **D2. Stop times come from the server's own rule, not a copy of it.** A helper beside
  `lastOrderDishes` evaluates it at each candidate minute (every started run's end, and its end plus
  each offset, ascending) and takes the first at which a dish is stopped. As built after review
  (2026-12-06): every run's start, end and end plus each offset, because a later period starting or
  ending changes the answer too, and none past the business day's end, where every last order stops;
  so a dish the next period sells stops when that period does. Two changes make the rule
  answer for the minute it is given: (a) at or past a run's end it names the period running at that
  minute from `runs` (or `{ otherTimeIn }` when none), never `null`, so the answer does not depend on
  when the routing reader was made — test first, read at 14:30, evaluated at 15:00: the dessert goes
  to Bar and is on sale, where today's code gives Kitchen and stopped; (b) a run with no offsets is
  treated as every station At the end (the early return at `last-orders.ts:42-47` tests the run's
  end too). The read builds the `LastOrderService` even when no period has an offset, so a venue that
  sets nothing gets the clocks in the period's last ten minutes (design, "What it sees that it does
  not see today"). PR 2 makes the server's own late checks use the station rule in that case too, so
  the window can name a station (the old period-only fallback goes); the added routing reads happen
  only once a run has ended or reached a cutoff, as today's skip intends.
- **D3. Ordered during** = any bill of the party family (`partyFamily`) holds the run's occurrence
  key, among the runs of the zone's own department today, or any of the family's unsent New-order
  lines was added during the run (`order-drafts.ts:71`, `added_at`): a first order typed at 14:58
  and not yet sent at 15:00 counts (design §3). A Counter bill counts by itself.
- **D1a. The box's clock.** The read returns the box's current time; the till counts from the
  difference to its own clock, so a tablet whose clock is off does not fade dishes early or late.
  As built after review (2026-12-06): it counts on from the box's time by the tablet's steady clock
  (`performance.now()`), so correcting the tablet's clock moves nothing, and reads again at the
  next poll once the two clocks disagree by over a minute.
- **D4. The refusal names stations.** `menu_period.ended` gains `stations: {stationId | null, name,
  stoppedAt, menuItemIds}[]`; the agreement gains `stationIds`, and the server accepts it only when it
  covers each late dish's asking station as well as its menu. No preparation never asks.
- **D5. Where the words sit.** The status line ("Kitchen last orders in 10 min", "Kitchen closed",
  "Lunch ended") is one line under the menu box, search and filter row, with the clock icon, on every
  width (the phone frame of `headings` puts it on a line of its own). The pictures' centred header
  predates A1624's box; the owner's picture check settles it.
- **D6. Spanish** avoids gender agreement with venue-chosen station names: "{station}: últimos
  pedidos en {n} min", "{station}: no admite pedidos", "{station} dejó de admitir pedidos a las
  {time}", "Consulta con {station} antes de enviar:", "Enviar el resto", "{station} acepta — enviar
  todo". Listed for the owner's picture check.
- **D7. The old "Last orders have ended" words are reworded** (design §4): `menu.last_orders_ended`
  becomes "Nothing can be ordered now" / "Ahora no se puede pedir nada"; `basket.blocked.period_ended`
  becomes "No longer on sale" / "Ya no está a la venta"; the till's `menu_period.last_orders` text
  becomes "The station that makes this dish has stopped taking orders." / "La estación que prepara
  este plato ya no admite pedidos." No sentence says what to do next (lane-rules item 4).

## PR 1 · Clocks, fading and the heading

Usable when landed: before and after a station stops, the waiter sees which dishes stop, when, and
which have stopped, on the table and Counter menus.

1. **Server.** In `packages/venue-service/src/last-orders.ts` add `dishStopTimes` (D2), exported,
   with cases in `last-orders.test.ts` for the design's worked table (Kitchen −15, Bar +60, Desserts
   to Kitchen in Lunch and Bar at any other time): a main stops 14:45 and asks Kitchen; a dessert
   stops 16:00 and asks Bar; a toast the next period sells stops only when that period ends; a stand-in uses its own
   offset or zero; No preparation stops with its own offset. In `apps/server` add
   `GET /api/last-orders?zoneId=&billId=` (the D2 changes (a) and (b) to `lastOrderDishes` come first,
   with their tests; the server's existing late-send and pricing tests must stay green; till auth as
   `menu-state`, beside it in
   `till-menu-routes.ts`, logic in a new file): the zone's department service, routing read once
   for the whole list, menus of the running run always, menus of an ended run only when D3 holds.
   Answer `{ stations: {id, name}[], menus: {menuId, periodName, ended: boolean, until: string |
   null}[], dishes: {menuId, menuItemId, stopsAt: string | null, stationId: string | null,
   noPreparation: boolean}[], now: string }`, times as instants. `until` is the latest `stopsAt` among an ended menu's dishes. The type goes in
   `packages/shared` beside `MenuState`. Route tests: a bill that ordered during Lunch gets Lunch's
   menus at 15:20 and a new bill does not; a joined party counts if either did; a party whose only
   Lunch dish is unsent but added at 14:58 counts; with every station At the end a main stops at
   15:00; the read made at 14:30 gives the dessert 16:00 at Bar; a closed zone and an unreadable
   clock answer no dishes (the design's "not applied").
2. **Till state.** A new `apps/till/src/state/last-orders.ts` holds the read per open order and
   answers, for a dish and a moment: `normal`, `clock` (within ten minutes of `stopsAt`),
   `stopped`. A dish that another station takes over or the next period sells has no `stopsAt`
   before its real stop, so no clock (the server's answer already says so). One minute timer
   (the shared `TickingClock`, `packages/ui/src/ticking-clock.ts`, per
   `docs/developers/shared-pieces.md:125`) re-renders while any
   dish on the shown menu is within ten minutes of stopping or a heading is showing. As built after
   review (2026-12-06): no minute timer; one timer for the next moment any dish's mark or countdown
   changes, which tells the order (its rows are marked again) and redraws the menu.
3. **Tiles.** `dishTile` (`apps/till/src/widgets/menu-tiles.ts:33`) takes a last-orders state:
   the clock in the tile's top corner for `clock` and `stopped`, and `stopped` faded (text and
   price muted, border kept, not the sunken sold-out look) and still tappable. Styles in
   `packages/ui/src/menu-tile-styles.ts` with token painting tests in both themes. A section tile
   (`menuSectionTile`) has the clock when every dish under it has one. Add `clock` to `wt-icon`.
4. **Heading.** A new `apps/till/src/widgets/last-orders-line.ts` draws the line (D5): every
   station with a stopped dish on the shown menu ("Kitchen and Grill closed"), then the soonest
   station within ten minutes ("· Bar last orders in 8 min"), stations stopping at the same minute
   named together; No preparation never named. Wired in `menu-browser.ts` and both order screens.
5. **Adding a stopped dish** adds it with the warning row a dish whose period ended has today
   (`draft-row.ts:77`, `basket.ts:641`), worded "{station} closed"; `endedPeriodOf`
   (`apps/till/src/state/late-send.ts:19`) reads the new state, keeping the old period wording only
   for a dish with no last-orders answer. The long-press product window says "{station} closed".
   A stopped No preparation dish gets no warning and asks nothing: the server sends it unasked.
6. Guides: `apps/server/src/guide/{en,es}/table-service.md` `#till-menu` gets the clock, the fading
   and the line, two sentences each.

Tests: `last-orders.test.ts` (venue-service) and the route test first, then till browser tests for
the state (14:34 normal, 14:35 clock, 14:45 stopped; the dessert with no clock), the tile, the line
(one station, two closed, closed plus counting down, phone width), and a table-screen test that a
stopped main can be tapped and lands in the New order with "Kitchen closed". Estimate 550–700
product and 350–450 test lines (the fresh read's estimate, with D2's changes and D3's unsent lines).

## PR 2 · Sending a stopped dish

Usable when landed: the send window names the station and its time, and "Send the rest" sends the
others.

1. **Server.** `lateDishesQuestion` (`working-order-late-send.ts:45`) adds D4's `stations`, from the
   decisions it already holds (`working-order-pricing.ts:515-532`, and the stored-dish path in
   `working-order-late-send.ts:179-208`). The late checks use the station rule when every station is
   At the end too (D2), so a station is always named. `lateSend`
   (`apps/server/src/late-send.ts:28`) accepts `stationIds`; `coversLateDishes`
   (`working-order-late-send.ts:38`) requires each late dish's station when present. A No
   preparation dish is not asked about (`working-order-pricing.ts:521-522` already marks it without
   asking; a test pins it). The dashboard label
   `dashboard/strings.ts:622` (and Spanish `:1752`) becomes "Manager's PIN to send after last
   orders". The ticket and station-screen marks become "After last orders — agreed" and, unasked,
   "After last orders" (`apps/server/src/i18n/kitchen-late-send.ts`, five languages;
   `station.after_period` and `station.after_period_unasked` in the till's strings).
2. **Till window** (`apps/till/src/widgets/late-send-dialog.ts`): heading "{station} closed at
   {time}", then "Check with {station} before sending:" and the dishes; several stations each get
   their own heading and list, and the agree button reads "Stations agreed — send all". Buttons:
   Cancel; Remove it (Remove them for several); Send the rest; "{station} agreed — send all".
   Stacked on a phone (`window2`). The other purposes keep their words ("Don't add them", "Don't send
   them", "agreed — save"). The till's own early question (`showMarkedLateSend`) groups by station
   from PR 1's state.
3. **Send the rest** is offered only for sending a table's New order that also holds a dish that
   does not ask: it sends the other lines through the existing line-subset submission
   (`#submitDraft`, `apps/till/src/screens/table-draft-send.ts`, around 480–530, which already sends
   chosen line ids) and leaves the late ones in the New order.
4. **Rewording** D7's three strings and the till's `menu_period.ended` text ("A dish's period has
   ended.", `apps/till/src/i18n/codes.ts:177`, becomes "A dish's station has stopped taking orders."),
   English and Spanish. "Check with {station} before sending:" is the approved picture's wording;
   it is listed for the owner's picture check against lane-rules item 4.
5. Guides: `kitchen-service.md` "A dish sent after its period ended" (`#after-period`, en
   `:354-391`, es `:391-430`) becomes "after last orders", with the window's choices and the new mark.

Tests: server first (`working-order.late-send.test.ts`: the refusal's stations at 14:50 for a main
and at 16:30 for flan asking Bar; an agreement naming only Bar refused for a Kitchen dish), then
`late-send-dialog.test.ts` and `.a11y`, and `till-app-late-send.test.ts` for Send the rest leaving
the main in the New order. Estimate 250–350 product and 200–300 test lines.

## PR 3 · After the period ends

Usable when landed: a table that ordered during Lunch keeps ordering desserts at 15:20, even with no
running period, and an open table's menu stays put.

0. **How ended menus are offered.** Where the table's and Counter's menus are loaded
   (`till-menu-offers.ts`, logic in a new file), an ended menu the read returns with `until` ahead is
   offered as orderable with its dish list filtered to the dishes still on sale to this table, so the
   existing `orderable` checks (`till-table-order-screen.ts:1250, 2317-2342, 3811`,
   `till-counter-screen.ts:260-277`, `till-menu-offers.ts:183, 191, 579`, `menu-browser.ts:329, 748`)
   need no edits.
1. **The box.** `menu-switcher.ts` lists, after the running period's menus, each ended menu the read
   (PR 1) returns with `until` still ahead: "Lunch, until 16:00"; the closed box says the menu's name
   only. With no running period these are the only rows. Their dishes are those still on sale to the
   table, in their usual sections, empty sections hidden. A table that did not order during the
   period sees the running period's menus alone.
2. **No running period.** `#gridBody` (`till-table-order-screen.ts:3809`) and the Counter's
   `#menu()` (`till-counter-screen.ts:263`) draw the browser when the read gives an ended menu, in
   place of today's "Nothing can be ordered now" line (logic in a new file; the screen gains the
   call only).
3. **Search** (`menu-browser.ts:745`) adds, for each ended period the table ordered during, a
   heading with the period's name and its stopped dishes, faded with the clock, no words, same long
   press; tapping adds (`search2`, right-hand tile for an on-sale one).
4. **The held menu.** Replace the busy-only keep in `till-menu-offers.ts:344-353`: when the period
   ends while a table is open, its layout stays and the line says "Lunch ended"; marks follow the
   clock; nothing in the New order is dropped. The new menus show when the table is next opened or
   picked in the box. A table that did not order during the period with an empty New order, and an
   empty Counter order, follow the new menus at once; a Counter order with lines keeps its menu until
   it is cleared or the next sale starts.
5. **The period form's note** (backlog A1568: "Ship the form's note … alongside the till's
   ended-menu restriction"): "After {period} ends, its dishes stay on sale only for tables that
   ordered during {period}", English and Spanish, in the Last orders section
   (`packages/venue-service/src/dashboard/strings.ts:928`).
6. Guides: `table-service.md` (en/es) `#phone-order` box paragraph ("A menu whose period is not on is
   not listed" now has the ended-menu exception), and the opening-hours guide's Last orders section.

Tests: the box with an ended menu, its `until`, no running period; search's period heading; the held
menu at 15:00 with a draft line and the switch for an empty non-qualifying table; a table-screen test
at 15:20 ordering flan from Lunch with Afternoon running. Estimate 300–450 product and 250–350 test
lines.

## Every PR

- Light path otherwise, but the server half touches the sale path's late checks: one Claude run-it
  review and the Codex run-it seat, per finish-branch. `Sale-path read changed:` line in PR 1 and 2.
- Run the changed test files, `scripts/product-file-size.test.ts`, `scripts/english-only.test.ts`,
  `scripts/errors-reachable.test.ts` (PR 2) and the box-word guards for any till string touched.
- Pictures at 390 and 1280 wide, light and dark, English and Spanish, beside the approved frames,
  with the `a1624-2-shots-harness` approach (a special day painted through the dashboard API).
  Lane P reads them, then the owner's OK, before landing.
- Update the A1568 backlog entry each time; PR 3 deletes it, leaving the demo (piece 5) as its own
  short entry.
