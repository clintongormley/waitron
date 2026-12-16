# The till, devices and table service — detail

The open entries are listed in [the backlog](../backlog.md), under "The till, devices and table service". This file holds
their full text.

## Later: optional seat/guest item assignment (owner, 2026-09-20)

Include shared items when this
is designed. For now, orders remain at table/tab level and staff select items manually when
splitting bills; seat assignment is not a prerequisite for the service workflow.
Looked at again 2026-12-16 from Square, which lets a dish be the table's or Guest 1, 2… only in
the dish's own sheet. The owner wants it for delivering to the right person, allergies by guest
number with an optional name ("holding "comensal 2" opens it and allows you to edit the name and
allergies"), and paying by guest; a strip of guests on the order screen was drawn
(`~/waitron-campaign-shared/mockups/2026-12-16-guests/`) and set aside as "too invasive": it
competes with the bill selector, and the menu cannot know the guests before the order has a place.
Square's way, in the dish's sheet only, is the starting point. Owner: "i wonder if we shouldn't get
the rest right before we embark on this change", so it waits for A2084 and the table-screen work.

## Overpaid open bills (OVERPAID-BILLS, lane F)

A cash refund of a card payment needs Give cash refunds. The till asks a
holder's PIN only when the person lacks it. The till offers the cash choice for a card in both
refund windows, including an open correction.
Owner, 2 December 2026: rebuild the rest on the simpler design. A bill or Counter order may be
overpaid. Ask Refund or Keep as tip when cancelling, at Handed over, or the next day from Find a
bill after the day close closes the bill. Finish still needs automatic corrections for payments
with their own receipts. Find a bill
keeps one results list with an Overpaid filter (owner, 7 December 2026).
Remove the last-dish and below-advance refusals. PR 4c
(#4998) is set aside. The party bills read measures a bill's `overpaid` against its total, even
on a printed bill a correction has changed since: the till's bill heading and switcher then show
the wrong "Overpaid" figure, and the cancel prompt's "paid €X" (`paidOn`) leaves the overpayment
out (A1938 review). The party's total on the floor (table card, table menu, the "bills changed"
notice) adds up each bill's `outstanding`, which a correction does not change, so a printed bill
credited after printing counts at its old amount there
(`apps/server/src/working-order-table-state.ts`, and the till's own sum in `state/till-table-reads.ts`).
It also leaves out what a refund left owing on a settled or reopened bill, which the party bills
read does count.
[Design](../superpowers/specs/2026-12-02-overpaid-bills-simpler-design.md);
[earlier design](../superpowers/specs/2026-11-24-overpaid-open-bills-design.md).

## A2037. One look for each kind of error (owner, 2026-12-13)

Where there is a row of buttons
(every form, window, sheet, sign-in step, box page and the till's order screen), a refusal is the
red line above the buttons, restyled bold with the warning sign. The floating red box is only for places
with no buttons (lists, an item gone, the floor map, the boards). Replaces A1976's box on the order
screen and in windows. Parts 1 (the shared red line: forms, the till's windows, the table's and the
Counter's order screens and the box pages' forms) and 2 (a wrong PIN) of the spec's suggested parts are done; parts 3 to 5
remain. Spec and full inventory:
`docs/superpowers/specs/2026-12-13-a2037-one-look-per-error-design.md`.

## A2086. A dish's amount after its name, and who sent it (owner, 2026-12-16)

From Square's
bill, which reads "VICHY CATALAN × 2". (1) Every till screen writes a dish's amount after its name
on the same line: `Croqueta × 2`, `Pulpo 0,5 kg`, a single counted dish by its name alone as today.
A long name wraps and the amount stays after its last word, never on a line of its own (owner: "on
the same line as the dish, not on the next line"); the reason is that "quantities like "0.355 kg"
can cause a wide left column otherwise". Receipts and the printed bill do the same ("on receipts we
keep the quantity inline after the name"); invoices keep their quantity column ("for invoices we
can keep the quantity column"), A4 pages and the full invoice's table on paper and on screen; the
kitchen cards keep the amount first in its own column ("yes": cooks read the count first). Kitchen
paper keeps the amount first like the kitchen cards, and Dashboard screens follow the till (owner,
asked afterwards: "y and y"). Today's rule is DESIGN.md "Quantities and weights" (`formatQuantityName`, `quantityLead`);
lane P rewrites it from the PR's `Design rule change:` line. (2) A sent dish's sheet names who sent
it in its grey line, "€19.50 · Sent 21:16 · David" (owner: "would also be useful"; the order list
stays as it is: "agreed"). The words exist: `sentByText` in `apps/till/src/widgets/sent-dish-sheet.ts`
writes "Sent {time} by {name}" in the older sent-dish sheets' caption. Drawn as frame 5 of
`~/waitron-campaign-shared/mockups/2026-12-16-guests/` (only that line; the guest chips there are
not part of this).

## A1569. Dish information and sold-out wording on the till

On hold until the device screens are reviewed (owner, 2026-11-24). The owner had seen the dish
information window in a picture and could not find it on the till. Holding an available dish's
tile opens its information. The tile has no visible cue for that gesture.

On the till, a sold-out tile and a blocked basket line both say **Sold out**. The dashboard's
product row says **Unavailable**.

## The table screen's redundant exit configuration was not audited

- Found by #616 (`apps/till/src/widgets`). Read, not run: the table screen still needs its
  redundant exit configuration audited.

## Cash handed back for a voided cash sale is recorded nowhere

A void writes no payment or refund row, so if staff give a customer cash back, the void's day shows
a drawer shortfall at cash-up. The till's **Close without paying** voids only a receipt that never held
a payment, so nothing can do this today. **Owner decision 2026-09-25:** keep it here and decide it when the till's void
screen is designed.

## The till's top bar is one row at every width (A395, #1435): left open

- **Open, decided as built:** a change in the pending-transfer count alone never brings items
  back onto the bar, so when the count shrinks or goes away, items can stay in More although they
  would now fit, until the next resize or other change refits the bar.
- The header implementation and suites now live in `widgets/till-shell.ts` and
  `widgets/till-shell.test.ts`. The measurements and deletion controls below refer to their
  earlier source; re-run each control against the extracted shell before relying on it.
- **Open: the timing-variation header tests spend most of their time waiting for frames.** The "fits as a fresh bar does when
  …" cases in `apps/till/src/widgets/tab-shell.test.ts` (added by #1435) took 7.9–15.7 s on the
  owner's Mac on 2026-10-10 while other lanes ran, and the "name grows, then the transfer count
  changes" case timed out at 15.4 s both before and after A425's order change. Find what makes
  them slow rather than raising the limit. A737 Part 1 (2026-10-16) measured reset/final waits
  of 70–267 ms in a local probe and splits the same 0–40 microtask cuts into smaller cases,
  retaining the 15 s limit and every layout assertion. The frame-wait cost remains to investigate.
- **Open:** three lines in `apps/till/src/widgets/tab-shell.ts` are pinned by no test (deleting
  any one leaves every test passing): the phone-width early return in `#release`, the return
  after re-adding a step in `#fit`, and the unobserve of a replaced language chooser.

## A470 — the till's floor map follow-ups

Left open by A429 slice 3.

- `wt-floor-map` acts on a `click` only when its `detail` is 0 (the keyboard's), leaving a
  pointer's click to the gestures, so a screen reader whose activation sends a `click` with
  `detail` 1 or more and no pointer events would open nothing. Unmeasured; needs a manual
  VoiceOver and TalkBack check.

## A474 — today's floor changes on the till: follow-ups

Left open by A429 slice 4
(#1526).

- Back to saved place reports `table.not_on_today_plan` when a table still has today's row but
  the last reset's copy removes it. The real `floor-today-changes.test.ts` case "refuses a
  table whose master table was deleted, and one never on a plan" checks both the existing row and that refusal (A476
  run-it review). Decide whether this needs its own saved-place code and wording; the owner's
  A476 rename is retained for both paths.
- The new floor test files repeat their setup; shared helpers were left out to avoid churn.

## A turned floor plan table narrower than its unturned box stops short of the plan's left or top edge

**Left open by A672 (2026-10-16).** A table's saved x and y are its corner before it is turned, and
neither goes below 0 (`stepInside`, `packages/ui/src/floor-plan-geometry.ts`; `checkPlacement`,
`apps/server/src/floor-plan.ts`). So a table that is narrower turned than unturned, such as an 8 × 4
turned 90°, stops with a gap at the plan's left or top edge (2 squares for that table). At that edge
a growth of several squares can end differently from the same growth a square at a time, and a
growth then the same shrink need not put the table back
(`packages/ui/src/floor-plan-geometry.test.ts`, "is not reversible square for square at the edge").
A672 keeps it so; letting a saved position go below 0 so the turned outline can touch the edge would
be a separate job in which the database and the server accept a wider range. Part of the owner's
redesign of the table screens.

## A508. A table's QR code: order, call a waiter, ask for the bill or pay

**A508 (owner, 2026-10-11) — backlog only.** When guests sit down and a tab is opened for them, a
QR code is printed for the table. Scanning it opens a page on the guest's own phone where they can:

- read the menu and order from it;
- call a waiter to the table;
- say they want the bill, or pay it online.

This grows the parked [A guest paying from their own phone](payments.md#a-guest-paying-from-their-own-phone),
which holds two owner decisions taken on 2026-09-18 while pricing the payment part: the phone
reaches us over the public internet through the venue's cloud instance, not the restaurant's wifi;
and Waitron runs several payment providers at once.

**It needs the internet (owner, 2026-10-11).** The guest's phone is on mobile data, so the page is
served through the venue's cloud instance, and nothing serves it yet: public hosting and ingress
are open deployment work under _Replication, failover and the cloud_, and Waitron Cloud, which would
host the instance, has not been started. While the venue's internet is down the QR page does not
work; the till and the waiters carry on, because nothing external may block a sale (CLAUDE.md §5).

To decide before building:

- **What the code stands for.** It has to open this tab and no other and stop working when the tab
  closes, so it cannot be the table's number. A code that lets its holder order on a tab works as a
  live login, so CLAUDE.md §3's rule applies: the box stores it only as a hash.
- Whether an order from the phone goes straight to the kitchen or waits for a waiter to accept it.
- How a call or a bill request reaches staff: on the till, on the handhelds, or both.
- Which printer prints the code, and whether it prints when the tab opens or on request.
- What the page shows when the cloud instance is up but the box cannot be reached.

## A509. Online ordering for collection at the counter

**A509 (owner, 2026-10-11) — backlog only.** A customer orders from the venue's online menu and
collects the order at the counter. This was _online ordering (SP15)_ in _Later and parked_; it
shares A508's customer-facing menu, and its online payment is the same provider question as
[A guest paying from their own phone](payments.md#a-guest-paying-from-their-own-phone).

**It needs the internet (owner, 2026-10-11)**, for the same reason as A508: the customer is not in
the venue, so the page is served through the venue's cloud instance, which does not exist yet.
While the box cannot be reached no online order can be taken; sales on the till carry on.

To decide before building:

- Paying when ordering or at collection. The split of an order's service mode
  ([service-periods.md](service-periods.md#split-an-orders-recorded-service-mode-into-two-facts))
  already names "at collection" as one of the times payment can fall due.
- Choosing a collection time, and whether the venue can pause online orders when it is busy.
- How the customer learns the order is ready, and how the counter finds it when they arrive.
- When the fiscal record is made: when the customer pays online, or when the order is handed over.

**Allergens on the online menu (owner, 2026-10-14).** Each dish shows its allergen icons after its
name, with a key on the page naming every icon; the customer can hide dishes containing chosen
allergens, or show only dishes matching a chosen diet. Icons and words as in
[A668](../superpowers/specs/2026-10-14-a668-allergen-info-editor-and-till-design.md).

## A1012. Delivery for online orders

**A1012 (owner, 2026-10-22) — backlog only.** A509's online order, taken to the customer's address
instead of collected. It shares A509's online menu, payment question and need for remote access
(A951), and comes after A509. It is not the till's delivery table (a counter order carried to a
table) nor invoice delivery, which already use the word.

To decide before building:

- Who delivers: the venue's own staff, a delivery company, or both.
- The area served, any delivery charge, and the smallest order taken.
- How the address is taken and checked (Waitron Cloud plans a free address-lookup service).
- Paying when ordering or on delivery, and when the fiscal record is made.
- How staff see an order go out and come back, and how the customer is told it is on its way.

## Task 11 (#916, cancellations, comps and discounts; B11a–B11g)

Left open:

- **Refunds follow-up. A waiting dish on a paid bill moved to the counter cannot be
  cancelled.** The counter command refuses it with `working_order.not_open`
  (`apps/server/src/line-cancel-context.ts:72`), after the move detaches the bill in
  `apps/server/src/move-bill.ts:342`. On an open bill, remove-charge works for an unstarted
  dish. Keep-charge refuses it with
  `management.request_invalid` (`apps/server/src/line-cancel.ts:226`). The 18 November
  Lane H reproductions on `16a6986d4b` are in `receipts/counter-waiting-dish-paper/red.log`
  and `red-expanded.log`. Route the paid case through the unified refunds work.
- **The adjustment history records who approved, but not whether the bill's comp limit or the refund rule,
  rather than the reason, is why.** Recording it would need a column. **Next action:** decide
  whether to record it.
- **A placed pay-later counter order (a `ticket_then_pay` zone's, sent to the kitchen before
  it is paid) cannot be adjusted:** the placed-order trigger freezes its prices. B16 lets such
  an order be handed over before it is paid but did not decide this. **Next action:** decide
  whether a placed order can be adjusted before it is collected.
- For an extra of a held dish whose HOLD ticket was queued, cancelling it tells the kitchen
  (B11g) but the till's cancel dialog still says only that it comes off the bill, because the
  till cannot see whether the HOLD ticket was queued. **Next action:** decide whether the till
  should be told that.
- An extra counts its dish's percentage under a reason's per-line cap, and a dish the largest
  of its extras', which errs toward refusing. **Next action:** none unless staff find it gets
  in the way.
- **Only give-aways and discounts split part of a dish with its extras.** Moving part of a dish to
  another group still refuses a partial move of a line with extras (`tab.transfer_modifier_line`):
  part of a weighed dish.
  **Next action:** decide whether that partial move should split extras too.

## Task 16 (#981, counter handover; with B25, B26, B29, B30)

Open:

- A till profile saved before C130, and one newly created on the Device profiles
  screen, has the three switches off until a manager turns them on; a till with no device reads
  no capabilities, so it shows none of the three buttons.

## Task 17 (#991, a bill left unpaid)

Asesor Q28 was decided by the owner
without the asesor (2026-10-01): the full simplified invoice is issued when a bill is left unpaid.
(2026-12-10, A1986: the box can now leave the unserved dishes off the invoice, or take them off one
already issued; see the note of that date in [fiscal.md](fiscal.md).)
Open:

- **The table screen still reads a credited presented bill at its full amount.** Its per-bill
  "to pay" line (`apps/till/src/screens/till-table-order-screen.ts`, `bill.outstanding`) and
  the party's total (`apps/till/src/state/till-table-reads.ts`, summing each bill's `outstanding`) read no
  credit note either, so a presented bill whose invoice a credit note has reduced, in part or
  to nothing, without the bill being cancelled, still shows its full total there (read, not
  run). The partly paid bill's "to pay" line and its pay-the-rest button
  (`apps/till/src/screens/till-table-order-screen.ts`, `partlyPaid.outstanding`) read
  `outstanding` too, but that section is drawn only for an open bill holding a payment
  (`paidInPart`, `apps/till/src/state/bill-state.ts`), and an open bill has no invoice, so no
  credit note reaches it today (read, not run). **Next action:** decide whether those read
  `amountDue` too, which W26 (#1136) left out because other screens and the floor read
  `outstanding`.
- **A bill presented without an invoice keeps the label it was placed with when the departure
  or Print the bill invoices it.** Every other path that invoices such a bill saves the receipt label in the
  update that settles it; the departure leaves the bill placed, and the placed-to-placed clause
  of `working_orders_enforce_transition` (now in `packages/db/drizzle/0000_baseline.sql`) requires
  the label to stay as it is
  (measured 2026-10-01: saving it made the departure answer 500). Not measured: what its
  invoice's reprint and the debt list then show. Fixing it needs that trigger to allow the
  label to change. A bill the departure settles because it owes nothing goes through
  `settleIssuedOwingNothing` (`apps/server/src/till-sale.ts`), which sets no label, although
  the trigger allows one there.

## Tables, parties and bills — the till's table actions

[plan](https://github.com/clintongormley/waitron/blob/f2e5e9fb5976f4c5f63cf1143b9befa22fe2cd12/docs/superpowers/plans/2026-09-28-table-actions.md). What stays open:

- **Task 6 (#818) and C50 (#847): the ticket of a bill collected after a correction still shows
  the original invoice total.** `collectOrder` queues no receipt on this path; the ticket it
  returns, the original receipt the till offers, and any reprint are all built by
  `readSettledTicket` (`apps/server/src/till-sale.ts`) and show the invoice's original total, and
  since C67 the card-reader payment of a bill that owes nothing returns the same. The printed
  receipt and the screen both give the cash line as total plus change
  (`apps/server/src/receipt-document.ts`), so it
  overstates what was handed over. **PARKED (owner, 2026-09-29)** until the product can issue a
  corrective invoice; the owner's points for that design are on the corrective-invoice entry (R5,
  above). Also from C67's review (a probe, not a committed test): for a bill corrected to exactly
  zero, a captured card payment with no sale still takes the recovery branch first, settling at
  the captured amount with all of it recorded as tip; the below-zero case with a capture was not
  run.
- **Task 4 (#832, every paper names all of a party's tables).** Not yet looked at on the pass
  card (`apps/till/src/widgets/pass-board.ts`): whether a wrapping label wraps its "2 min" too. **DECIDED (owner, 2026-09-29): leave it** — after payment, the station queue
  card, later kitchen notices and the till's list of a party's bills keep showing the frozen
  receipt label with the party's name ("Ana · Mesa 4, 5"). Not yet checked: the payment API's
  `/management-api/payments/bill-payments` and
  `/management-api/payments/bill-refunds` queries (`apps/server/src/payments-resolution-routes.ts`
  and `apps/server/src/payments-refunds-routes.ts`), which read the same column.
- **Task 7 (#864, move a whole bill).** The move moves the bill's revision on, open or
  presented, without `bumpRevision`'s refusal of money in flight (plan P19): a decision, recorded
  under Decisions and deliberate limits.
- **Task 8 (#869, move guests, join and split tables) and C77/C86.** Open: a party with no table
  whose chain of merges never ends (an unknown id, or two parties recorded as merged into each
  other, which the database accepts) is named by the bill's own label; whether any till action
  can make such a loop was not checked. Left by #906's review: no case pins what a correction slip prints for a counter order delivered
  to a table.
- **Task 9 (#874, dishes arriving in a party get a kitchen group).** P16 is kept (owner,
  2026-10-17; recorded in kitchen.md's Decisions).
  The owner's replacement for C80's earlier course-placement rule is retained under
  [Decisions and deliberate limits](kitchen.md#a-switched-off-course-uses-fire-now-owner-2026-10-17-c80).
- **Open, from C84's review (#913):** when a void or line change gets no answer,
  `rereadAmounts()` can put on screen what the party still owes, taken from its bills after its
  own floor read failed, while the revision on screen stays where it was. A later floor read that
  also fails keeps a floor listing the same party at that EQUAL revision, which
  `retakePartyFromFloor()` takes in `apps/till/src/state/till-table-reads.ts`. After a send with no answer,
  `#followDraft()` in `apps/till/src/screens/table-draft-send.ts` also takes that revision through
  the reader's `rememberOrderParty()`, putting the floor's older amount back. Traced in the code,
  not reproduced.

## Printer identity at enrolment

Printer identity remains sub-project C of the
[device enrolment design](../superpowers/specs/2026-08-30-device-auth-enrolment-fail-closed-design.md).

## Screen faults seen during menus Task 9's look on 2026-09-27

At 390 px wide, tables overlapped on the till's floor map in the dev stack. Recheck it during the
owner's floor-map redesign.

## Build good screens for each kind of device, and retire canvases (A182, owner 2026-10-01)

What remains of A182 part 1 is the payment window,
[A739](#a739-paying-hold--pay-and-one-payment-window); the screen designer was retired in
[#1800](https://github.com/clintongormley/waitron/pull/1800) without redesigning them. A737 Part 2
adds the separate durable post-invoice payment-refund path.

## Other till surfaces have not been checked against the forms rule

Left open by C47 (#838/#839/#840/#841). The till's other surfaces have not been checked against
the rule, and whether a number pad or a choice picker counts as a form under it is open: the payment and weighing steps
(`apps/till/src/widgets/tender-pay.ts`) keep Confirm payment disabled while the cash entered is
below what is still owed and Add disabled while the weight is invalid, before any press, with no message;
the dish options picker (`apps/till/src/widgets/modifier-picker.ts`) keeps Add or Save disabled
until its required choices are made, and shows changed or unavailable choices as `role="alert"`
paragraphs rather than beside a field. Adding a dish and opening an unsent row draw the full-screen
options panel (`apps/till/src/widgets/dish-options-panel.ts`), and a sent dish's change window the
same groups: none draws a line under an unmet group, Add or Change dish stays greyed until every group's
rule is met, Save stays disabled until then but is drawn `primary` once something has changed, and each group's rule (“Choose one”, “Choose at least 2”) is in its heading and in its
accessible name. The supervisor override dialog
(`apps/till/src/widgets/supervisor-override-dialog.ts`) keeps Authorise disabled while the PIN is
empty, before any press. In every form, **Who approves** is marked as required.

## The profile editor reads people and the venue's departments and zones

Left open by W97 (#1311), found in its review and not fixed on the branch:

- The profile editor also reads people, so it needs `person.manage` beside
  `venue.configure`; no role holds only the latter today. Edit and Duplicate fail with a read error when the departments and zones read
  fails, and its lists do not update while the editor is open.

## Reads that need one consistent view wait in the write queue (Task 7, #719; A1950)

Two till reads take several queries that must agree, so each waits its turn in the write queue:
there is no read-only transaction (`packages/db/src/tenancy.ts`; `packages/store/src/connections.ts`
sends a statement to the read connection only while another write is open, one statement at a
time).

- Every `/api/menu-state` poll: the route and `requireSession` (`apps/server/src/till-session.ts`)
  read inside `withTransaction`; outside one, `menuState`'s queries have no single consistent view.
- `GET /api/parties/:id/bills` (`apps/server/src/till-table-routes.ts`, inside `withWriteLock`):
  the bills, the booking-payment lookup and `withUnsentAmounts`' pricing of unsent dishes are
  separate statements. Taken off the lock (A1950 side branch, not landed), two review runs got
  answers that never existed together: a discount committed mid-read gave a €20.00 bill with
  €7.00 unsent (the real pairs were 20/10 and 18/9), and a €3.00 beer sent from another till
  mid-read made "Still to pay" €20.00 instead of €23.00 until the next refresh. The watcher kept
  the lock (2026-12-14): a briefly wrong "Still to pay" is worse than the wait.

Both come off the queue together once the store offers a consistent read (its own read-only
connection, `BEGIN`, the queries, `COMMIT`).

## The till's home page (Task 9, #729)

Every `/api/menu-state` read from an enrolled device reads the device, once
per zone it polls (the counter's, and the open table's while its order shows), and each read also
reads the till's setup (`readTillSetup`, `apps/server/src/till-setup.ts`) to name `setupRevision`; the token check is one SHA-256 of the token on every read, with nothing
remembered between reads.

## A893. Owner review of every table state and its look, after A757 lands

**A893 (owner, 2026-10-18).** A757 is built (2026-10-22; it was to wait for the whole of A757:
owner, relayed by the watcher, 2026-10-18); Waiter called (design §4 row 5) cannot be shown until
A508. Show the owner, on the running till:

- every row of [A757 §4](../superpowers/specs/2026-10-17-a757-table-states-design.md#4-one-order-of-precedence),
  Forgotten through Free, on the floor map and in the floor list, in light and dark, at 390 and
  1280 px;
- the two pulse speeds (fast for Forgotten, slow for Late and Time to fire) and what each looks
  like with reduced motion;
- the zone tabs carrying a hidden zone's most urgent state, and the toolbar edge's "›" for a tab
  scrolled out of sight (A757 §7);
- Nothing needed's calm look (A757 §9).
- the choices slice 4 made where the pictures are silent (its plan's Open points 4, 8 and 11,
  `docs/superpowers/plans/2026-10-20-a757-4-precedence-pulses.md`; Open point 4's ring no longer
  dims "to 30%" — since A757 slice 4b it dims to a colour, `--wt-color-danger-pulse-dim` or
  `--wt-color-warning-pulse-dim`);
- the Open points of slice 4's follow-up, the owner's look changes
  (`docs/superpowers/plans/2026-10-20-a757-4b-owner-look-changes.md`).
- the choices slice 6 made where the pictures are silent: its plan's Owner points
  (`docs/superpowers/plans/2026-10-21-a757-6-item-counts-by-state.md`), each built with the default
  named there. Point 15 now has a dated note about the rule saved on each order line.
- the choices slice 8 made where the pictures are silent: its plan's Owner points
  (`docs/superpowers/plans/2026-10-22-a757-8-service-steps-floor.md`), each built with the default
  named there.
- the choices slice 5 made where the pictures are silent: its plan's Owner points
  (`docs/superpowers/plans/2026-10-20-a757-5-map-zone-tabs.md`), each built with the default named
  here, plus two found while building it (the last two):
  - **The small-table check was measured on an invented floor.** On Santet's tables, which the
    import script places on a made-up grid (`local/square/import.mjs`), a 390 px map draws Front Bar
    and Saloon's tables at 43.3 px, Main Bar's at 65 px and Terrace's at 32.5 px (41.5, 62.3 and
    31.2 px inside the till page's 8 px margin); a 360 px map draws them at 40, 60 and 30 px (38.2,
    57.3 and 28.7 px). No table is under 28 px, so every name shows, but Terrace's tables are under
    the 36 px a cue needs, so there a table's state is its colour, its outline and its spoken words.
    Default: as built; measuring the owner's real floor once it is drawn is A937.
  - **The cue for food on its way.** Review “Food on its way” and the elapsed minutes on the running floor.
  - **An outline on a filled table has a thin line of the background colour inside it**, which the
    pictures do not draw: without it a Late outline on a Bill requested table is all but
    invisible in light (1.01:1). Default: the line.
  - **Two tables §4 has no row for:** a counter delivery waiting at a table no party holds is solid
    seated blue with the service-step icon and "2 to deliver"; a table that needs moving is dashed
    like Needs clearing and says "Move". Both also colour a hidden zone's tab, which §7 limits to
    §4's rows 1–11. Default: as built.
  - **The cue shows only on a table at least 36 px across**, above the 28 px at which the name
    shows. Default: 36 px.
  - **Both ends of the zone strip get an edge mark** for a tab scrolled out of sight; picture 08
    draws only the right one. The mark pulses like the tab it stands for. Default: both ends.
  - **The order screen's status pin no longer says "N to serve"**; it says the table's most urgent
    state, so a seated table with dishes in the kitchen and nothing late reads "Nothing needed".
    Default: as built. On 1 December, [floor plan decision 11](../superpowers/specs/2026-12-01-till-floor-plan-fit-swipe-design.md#11-the-order-screen-says-what-the-table-needs-owner)
    replaced the pin with a band for tables that need attention.
  - **New short words on the map:** "Out" («Agotado»), "Fire" («Marchar»), "Bill" («Cuenta»),
    "Clear" («Recoger») and "Move" («Mover»); Not sent reuses the unplaced token's "Unsent" («Sin
    enviar») where the picture says "Not sent". Default: these words.
  - **The pulse ring reaches 6 px out, after a 2 px gap**, where the design says 7 px and picture 09
    draws a halo with no gap; a table listed later on the map covers a neighbour's ring. Default: as
    built.
  - **Icons now show on the chips wherever the till lists a table's signals** — the
    unplaced token, the details sheet, held orders and the order screen — not only on the floor.
    Default: everywhere.
  - **The till bar's Waiting tab keeps «En espera»**: the owner's answer on #1920 named the floor's
    Waiting chip (now «Platos en camino», A1974), and the tab counts counter orders, not dishes.
    Default: «En espera».
  - **Needs clearing's dashes, and its zone tab's bar, are the darker warning amber**, not the
    clearing amber the pictures draw, which in light reads 2.03:1 on the map and 1.55:1 on the tab,
    under the 3:1 a mark needs. Default: the warning amber.
  - **On the map, Time to fire over food on its way draws no Food on its way outline**, though
    on the map Time to fire is a fill and an outside ring, not an outline, so the owner's "beneath a
    higher state that draws none" could be read the other way. Default: as built.
  - **A zone tab's Ready words use the largest count at one table, while its delivery words add up
    the zone**: two Terrace tables with 2 and 3 dishes ready read "Terrace, 3 ready". Adding the
    ready counts up would count a merged party twice, since each of its tables carries the party's
    whole count; the plan decides neither way. Default: as built.
  - **When two hidden tabs beyond the same end of the zone strip are equally urgent, the one
    earlier in the tab order gives the edge mark its icon and is scrolled to**: beyond the right
    end, that is the one nearest the strip; beyond the left end, the one farthest from it. The
    alternative is the one nearest the strip at both ends. Default: as built.
- a spacing point from A757 slice 2's look (2026-10-20): in the table drawer, "Still to pay at this
  table" sits right against the "Mark bill requested" button.

One owner suggestion is open; settle it here:

- "Dashes should maybe be used for any table which is unoccupied" (owner, 2026-10-18, Q42 notes) —
  Free, Reserved and Needs clearing all dashed, told apart by colour and cue. Weighed in A797's
  revision (2026-10-21, pictures `08-unoccupied-dashes`), asked as Q51 (e); a small slice in
  A757's area if approved.

## A937. Measure the owner's real floor plan once it is drawn

**A937 (left open by A757 slice 5).** The floor map hides a table's cue under 36 px (`CUE_MIN_PX`)
and its name under 28 px (`NAME_MIN_PX`, both in `packages/ui/src/floor-plan-geometry.ts`). Slice 5
measured Santet's plan, whose positions are an invented grid (`local/square/import.mjs`), not the
owner's floor: its Terrace zone, eight tables in one row, draws them at 28.7–32.5 px on a phone, so
they show names but no cue. Once the owner's real floor is drawn, measure each zone's tables at 390
and 360 px in the till page and bring any zone under either limit back to the owner.

## A859. Floor plans and the till's layout banner: looks left to the owner

**A859 (2026-10-18).** The till's banner is a plain line where the mock-up draws a tinted box
(`wt-banner` would be close). The 390 px floor menu's heading still uses sentence case. Left open
by A504.

## A1033. A full invoice's later copies change their guests line when a bill moves to the counter (left open by A758-7).

A full invoice reads its guests from the bill's party each time
it prints, and only while the party's family holds exactly one bill (`readReceiptGuests`,
`apps/server/src/receipt-guests.ts`): the moved bill's copies lose the line, and when one of two
paid bills moves, the copies of the bill left behind gain one. A simplified receipt keeps the
count stored at payment.


## An element inside a shadow root attached after a drag starts keeps its own cursor rule during that drag

— left open by A642. The drag's override sheet is added to the document and to every
open shadow root present when the drag starts; in a shadow root attached mid-drag, an
element with a cursor rule of its own keeps it unless that rule reads `--reorder-drag-cursor`.
**Next action:** decide whether it matters; if so, have `holdPageCursor`
(`packages/ui/src/reorder-table.ts`) also reach shadow roots attached while it holds.
[Decision](till.md#decisions-and-deliberate-limits)


## Uploaded font files for themes (owner, 2026-10-20, A841 Q7 B) — after A841.

A theme's Typeface may also be a font file the venue uploads, so every screen draws the bar's own
typeface. The owner asked for it "designed and built after this as their own item". Reuse the
[customer menu font storage, WOFF2 limits and licence wording](../superpowers/plans/2026-11-30-h-customer-menu-fonts.md).
The menu module owns the saved files today. Design how themes share that storage and how a till
caches a font for a restart without the box. Register fonts for the whole page so the theme preview
can draw them. A841 records the Chromium check of a font registered in a shadow stylesheet.
Use `font-display: swap` so the till can draw text while its font loads, and rerun A841's 130% layout
cases and hyphenation check with the uploaded font. Use A841's typeface list (`TYPEFACES` in `packages/ui-core/src/theme/text.ts`),
`typefaceStack()`, the dashboard's English and Spanish `appearance.typeface.<value>` words, and
`@font-face` ahead of `/api/theme`'s blocks.
[A841 design, section 5a](https://github.com/clintongormley/waitron/blob/f8d93fd328/docs/superpowers/specs/2026-10-19-a841-theme-editor-design.md)


## A1013. Online booking for customers (owner, 2026-10-22).

A customer books a table from the
venue's public page. The bookings module serves staff today (A429); this adds the public side:
the times the venue can take, the customer's booking form, confirmation and reminders. Needs
remote access (A951). While the box cannot be reached no booking is taken: Waitron Cloud's D88
proposal keeps no booking queue of its own. Backlog only, not queued to a lane.

A booking larger than any one table joins several small tables (owner, 2026-11-11: "when we do
bookings, if somebody wants to book a table of 10 people then we need to join several small tables
for that purpose"). A joined table is an ordinary group of its tables (owner's answer to R1's
proposal 3, the same day), so a booking for 10 holds a group of tables, and the booking screens
show the group's name. A bar counter's one-person fixed seats are joined the same way.

A deposit for a booking is an advance with its own ticket (the adviser's answer 1.8), and when a
no-show's deposit is kept the venue issues a corrective removing its VAT, though it refunds
nothing ("yes we should issue the corrective", owner, 2026-11-18, question 6 of the
[19 November sheet](../compliance/2026-11-19-adviser-meeting.md); the adviser is still to confirm the details). Waitron issues that corrective by itself, at every venue, when a booking is marked as a no-show and its deposit kept (owner, 2026-11-18). The owner chose prepayment
refunded on arrival ([comparison](../superpowers/specs/2026-11-15-booking-fees-and-no-show-charges.md)).


## Bundle: Printer identity at enrolment

Printer identity is separate from the till route inventory.

- **Qualify printer identity at enrolment.** Complete the device enrolment design's printer track.
  [Detail](till.md#printer-identity-at-enrolment).

## Bundle: One measuring pass over the till at 390 and 1024

1 entry remains outside the order-and-extras pass; all floor-map and table-screen changes belong to
the owner's redesign.

- **Screen faults seen during menus Task 9's look on 2026-09-27.** Recheck the floor-map overlap.
  [Detail](till.md#screen-faults-seen-during-menus-task-9s-look-on-2026-09-27)

## Bundle: Guest-facing QR, online ordering, delivery, online booking

4 entries, size L. Their text is unchanged from the index they came from (backlog review, 2026-11-06).

- **A508. A table's QR code: order, call a waiter, ask for the bill or pay (owner, 2026-10-11).**
  When a tab is opened for seated guests, a QR code is printed for them; on their own phone it
  opens the menu to order from, a button to call a waiter, and one to ask for the bill or pay
  online. Backlog only, not queued to a lane.
  [Detail](till.md#a508-a-tables-qr-code-order-call-a-waiter-ask-for-the-bill-or-pay)
- **A509. Online ordering for collection at the counter (owner, 2026-10-11).** A customer orders
  from the venue's online menu and collects at the counter. Needs the internet, as A508 does.
  Backlog only, not queued to a lane.
  [Detail](till.md#a509-online-ordering-for-collection-at-the-counter)
- **A1012. Delivery for online orders (owner, 2026-10-22).** An A509 online order taken to the
  customer's address instead of collected. Needs the internet, as A509 does, and comes after it.
  Backlog only, not queued to a lane.
  [Detail](till.md#a1012-delivery-for-online-orders)
- **A1013. Online booking for customers (owner, 2026-10-22).** Needs remote access (A951). Backlog
  only, not queued to a lane.
  [Detail](till.md#a1013-online-booking-for-customers-owner-2026-10-22)

## A Counter order sent to a table becomes that table's bill

**Owner, 2026-12-10 15:57.** Choosing a table in a department transfer's destination table picker
attaches the bill to that table: a free table gets a new party, and a seated table's party gains the
bill. The bill keeps its payments; a paid bill shows as paid with food still to serve, its receipt
kept and nothing left to pay. These orders then follow the floor's ordinary kitchen states, and the
Key's "Or dishes to deliver" note on Not sent (`floor.key_unsent_detail`) goes in the same change.
Today accepting a transfer sets the bill's delivery table
(`packages/venue-service/src/department-transfers.ts`) and refuses a bill that already has a party
(`department_transfer.structure_unsupported`); deliveries feed the map's delivery state, the floor's
Move delivery, Find a bill and the handover return (`rg -n "deliveryTableId|delivery_table_id"`).
It changes how bills move, so it takes the full review. What happens to deliveries already open when
it ships is still to decide. Built after A1974 PR 3 (one row per table). Scope:
[the A1974 plan](../superpowers/plans/2026-12-11-a1974-one-alert-per-table.md#a-counter-order-sent-to-a-table-owner-10-dec-1557-if-it-comes-to-a1974).

The transfer’s destination table picker stays (owner, 2026-12-01; see Decisions and deliberate
limits).

## Bundle: For the owner's redesign of the table screens and review of the device screens

**Designed on 2026-11-26 in the till redesign's pass 2**: where each one went (answered
by the design, decided, wording fixed in the build, or out of scope) is in
[the spec's §9.12](../superpowers/specs/2026-11-26-till-handheld-redesign-design.md). The entries below
are built with TILL-REDESIGN-1 and deleted as each lands. They were separate entries, many of them questions, until
2026-11-24.

- **A Quantity box in the Change dish window (a started dish's ⋮ → Change… → The kitchen can change it)** (seen on phone screens, 2026-11-25).
- **A893. Review every table state and its look (owner, 2026-10-18)**, including the new job wording.
  [Detail](till.md#a893-owner-review-of-every-table-state-and-its-look-after-a757-lands)
- **A856. Moving and clearing share a dashed outline on the till map and a dashed edge in its list** (the
  list's: owner, 2026-12-16). Their words say which action to take.
  Settle the shared outline in the owner's look review.
- **A859. Till layout banner and floor menu.** Review the banner and the phone menu heading.
  [Detail](till.md#a859-floor-plans-and-the-tills-layout-banner-looks-left-to-the-owner)
- **axe-core's `label-content-name-mismatch` fails some floor map tables that draw a job** (A1991's
  review, 2026-12-10): a linked party's first table, whose party label is spoken between its name and
  the job, and a table drawing a full job with its time.
- **A550. Till booking warnings when changing the layout or seating guests.**
  [Detail](till.md#a550-till-booking-warnings-when-changing-the-layout-or-seating-guests)
- **A672. A turned floor plan table narrower than its unturned box stops short of the plan's left or
  top edge.** Kept as built.
  [Detail](till.md#a-turned-floor-plan-table-narrower-than-its-unturned-box-stops-short-of-the-plans-left-or-top-edge)
- **A470. Check screen-reader activation on the floor.**
  [Detail](till.md#a470--the-tills-floor-map-follow-ups)

## A1974. One alert per table, in its own zone, naming its bill

The owner, trying the till on an Android phone on 9 December 2026: "don't show multiple alerts for the
same table" and "less is more". The floor list now gives each table one row (a due booking on a busy table keeps its own), with its other jobs as
small grey icons; the Key names the Held and Not sent ones ([plan](../superpowers/plans/2026-12-11-a1974-one-alert-per-table.md),
PR 3). What is left:

- **A free table that needs moving is counted in "N tables free"**, though nobody can be seated at it
  until it is settled. **Leave it here** has to stay within reach once the count leaves it out.

## A1975. Calmer phone till screens

The owner, 9 December 2026, on an Android phone: "too much text, too many things going on. we need
to look for things that don't need to be there", "some of the fonts are too big, so it feels
crowded. more whitespace would make it feel calmer". A design critique at 390 px the same day scored
the order screen under an alert lowest. The owner approved the mock-ups on 10 December, "Build it as
drawn (Recommended)" (`~/waitron-campaign-shared/mockups/2026-12-09-calmer-phone-till/`); Pay, Cash
and Paid keep their approved layout. The [plan](../superpowers/plans/2026-12-12-a1975-calmer-phone-till.md)
cuts the work into pull requests. Every point below is the owner's unless marked as the critique's.

- **No table-shortcut band.** The "✎ 4" shortcut leaves Find a bill's bottom bar ("it doesn't really
  fit") and the floor. A table with any unsent order carries the unsent mark on the table
  itself, in its own zone, so the plan keeps its full height (owner chose this over a labelled band
  or no mark), except while somebody has that order open (owner, 9 December 21:50: "any unsent order,
  but not while somebody has that order open"). A forgotten table with unsent dishes shows both
  marks; today the red hides the pencil. The band also carries the way back to a bill left part-way through
  (`apps/till/src/state/bar-tables.ts`): keep that working.
- **Floor list:** drop the "JOBS" heading when nothing is above it
  (`apps/till/src/screens/floor-job-list.ts`). An age over an hour stays as it is, "21 h 7 min ago" (owner, 9 December
  21:50, "No, keep how long ago"); Late, Forgotten and Check the table say "21 h 7 min" (A1974).
- **Order screen:** Make "sends now ⇄" plain grey, drop "+ No course" and show "€14.30" in place of
  "+€14.30". Keep the drag grips (owner, 9 December, A1984 §7).
- **One bill: no bill box.** A table with one bill shows no "Bill 1 €35.80" box; its ⋮ sits beside
  the table name, as the approved drawing `till/g` has it (owner chose this, 9 December).
- **Type sizes (critique, measured).** Dish names, the bill box and the zone box render at 18 px;
  `till/g` draws about 15. Twelve text sizes are in use, against the few `DESIGN.md` names
  (13, 15, 17 and 26 px are off the scale; "Hello, Marta" is 26). Bring them back to the scale.
- **PIN screen (critique).** Report a problem, ⓘ, theme, language, "Not Marta Ruiz?" and "Choose
  another device" sit round the keypad. Drawn and approved: `p0`–`p3` of the mock-ups.
- **Device chooser (critique):** "Choose a device" and "Select a device" say the same thing, and five
  filled teal buttons break the one-teal rule.
- **Allergy question (critique):** two small answers and Cancel alone on a third row; make the two
  answers full width.
- **Edges (critique):** the forgotten band is inset 8 px against the bill's 16; prices stop about
  60 px short of the right edge; "Finish table" on the table-title sheet runs edge to edge.

## A1976. Refusals the person notices

**13 December 2026: A2037 changes where the box goes**
(`docs/superpowers/specs/2026-12-13-a2037-one-look-per-error-design.md`). Wherever there is a row of
buttons, the order screen and every window included, a refusal is the restyled red line above them;
the box stays only where there are none. What follows records A1976 as planned before that.

The owner, 9 December 2026: "that red box isn't very visible. i think we need a more prominent way of
showing errors, maybe a floating red box?". The owner approved the look the same day; the rules on what a
refusal says (`CLAUDE.md` §3) are unchanged. On a table's order, the refusals that were the red band at the
top, and Pay's unsent-dishes sentence, show in the floating red box just above its buttons; while the order
loads, or a dish is weighed in the phone's menu, they keep the band, and one raised while a window is open is
a band until the window closes. In a window with the shared buttons row, Pay and refunds included, they show in
the same box above those buttons; on the till's PIN keypads a wrong PIN or two different new PINs turn the dots red
(A2037), and any other refusal stays the red line above its buttons. Still to move, in this order
([plan](../superpowers/plans/2026-12-09-a1976-refusal-box.md#the-split)):

- **The sheets and the windows that still draw their own red line**, and the clocking-in screen outside the shell. **Show the list**
  goes from the scanned-sticker refusal, and the bill's name from the front of Pay's unsent-dishes refusal. A
  refusal raised while Pay fills a phone's screen is behind it until Pay closes. Finish table's "A bill for
  this table is still unpaid." is still a red-outlined box in the order, with its buttons and a hint.
- **The kitchen boards, the Counter's list and a receipt found again;** the Dashboard refusals still shown as a pop-up, then the pop-up's red
  stripe; and the new words for a missing permission, a wrong PIN and being logged out.

## A1984. A quieter order screen on the phone

The same design at every width: the tablet and till order column is the phone screen, piece for
piece (spec §10; owner: "it shouldn't be like using two different UIs").

The owner, 9 December 2026, on an Android phone, with an Impeccable critique at 390 px: "always
think: less is more". Approved drawings and every decision are in the spec
`docs/superpowers/specs/2026-12-09-phone-order-screen-quieter-design.md`; build from it.

- **Alerts:** lateness sits on its course heading in place of the Forgotten band.
- **Menu details:** match the Bill requested switch to b2 frame 5. Check the bill picker icon sizes
  against b2 frame 6. Use the same leading
  icon size for Full invoice on the Counter's bill menu.
- **Move unsent dishes to another table.** Connect the till picker to the draft split route for a new bill at another table. Cover retries, conflicts and the English and Spanish guides.
- **One check at Send** in place of two dialogs.
- **Floor unsent count:** count whole dishes by the product’s unit and a weighed dish once, using
  the existing Floor response. Keep its saved row count for other readers. Watcher, 11 Dec 19:47.
- **Faults:** counts and totals that disagree, and the other smaller faults in the spec, §8.3.
- **Alerts on the order screen (PR 5):** lateness on the course heading, another bill's line
  ("Forgotten · Bill 2", opening that bill) and Check the table's line with Snooze 5 min and Checked;
  it needs the box to send each course's lateness first, as its own fully reviewed PR (watcher,
  2026-12-11 19:12). The owner, 13 December 2026, on a phone at C3 · Bill 2 while Bill 1
  was the forgotten one: "I think we need to flag which Bill is forgotten, and allow switching to that
  bill by clicking the Forgotten banner". The same table also showed the old white "forgotten order"
  pop-up that fades after a few seconds, which the owner expected gone; PR 5 removes it if nothing
  earlier has.

## A1988. The Counter on the new order column

The owner, 9 December 2026, after using the Counter on a till: "it needs to be update completely to
match the handheld design". Six boards approved the same evening; every decision and the owner's words
are in `docs/superpowers/specs/2026-12-09-counter-on-the-new-order-column-design.md`. Build from it.

- Finish the [shared column](../superpowers/plans/2026-12-13-f-a1988-2-counter-order.md) on the Counter (§4) with its
  own footer and ⋮ rows (owner's choice, spec §2). Reuse the table's ordinary amount styling and
  check the Counter's existing wide footer height against DESIGN.md's order-footer rule.
- Remove added rounds on a paid-first Counter (spec §4.2, owner answer 3a).

## A2043. The Counter and the zones on a phone

The owner, 13 December 2026, 16:49–17:15, on an Android phone: a preproduction box's Counter
("Mostrador") and the demo venue. It changes A1988-2 PRs 2, 3 and 6
(`docs/superpowers/plans/2026-12-13-f-a1988-2-counter-order.md`) and 9 December decisions of the
A1988 spec. The owner's box may predate #5953 and other A1988 PRs, so check each fault on main first.

**The Counter's order screen**

- In A1988-2 PR 6, offer **Name this order** only to correct the collection name on an
  unsent order (watcher, 13 December 19:23).

- **The same screen as a handheld.** The house icon, no "Counter · Mostrador" under the number and no
  bottom bar; the bottom bar (counter name and ☰) only on the Counter's list. Owner: "you could show
  that bar on the counter home screen only, and leave the order the same as for handhelds. i don't
  think we need the counter name in the header as well"; and "yes" to both order screens using the
  house icon, which goes to that zone's home (the floor plan, or the counter's list). Keep the bar when the list cannot open, so staff can still reach the menu
  (watcher, 14 December at 00:17).

## Decisions and deliberate limits

- **Moving a served portion (watcher, 15 December 2026).** If you serve portions of a dish at
  different times on one line, moving one from the partly served line uses the latest serving
  time for both. Waitron does not keep a separate time for each portion.

- **All zones on a phone (A2043, owner, 2026-12-15): "Yes except sure the maps first instead of the
  list".** It opens on Map the first time, then on the device's last choice. A tap on a small map opens
  that area. An area whose smallest table would be drawn under 44 px is a block filled in its most
  urgent alert's colour. A small map is kept short enough for the page to show it under the first
  area's name, so more areas are blocks on a phone held sideways (design reviewer, 16 December, not an
  owner decision). Sideways, that name counts as one line (the build's choice), and blocks next to each other share a
  row, three at most (owner, 2026-12-16: "we can fit in 2-3 blocks in each row"), each at least 176 px
  wide (the build's figure, not the owner's).
  [Plan](../superpowers/plans/2026-12-15-a2043-3-all-zones-phone-map.md).

- **Leaving a Counter order (A2043, owner, 13 December 2026).** The house and Back
  park an unpaid, unsent basket without a prompt, even on the first page. Leave unchanged
  dishes as saved. Save edits to unsent bills with payments too, keeping the payments
  (watcher, 15 December 2026 at 15:35).
  The owner said “i think maybe we remove the Park button and make it something which happens automatically
  if you click Counter or the back button when the basket isn't empty” and “in fact let's remove names
  from Parked bills. Parking is temporary, when your basket isn't empty. it's not for things that have
  been sent to the kitchen or paid.” Keep the collection name from Pay or Send for handover.

- **Discard and Back together (watcher, 13 December 2026).** In Chromium, pressing Back in the same
  task that released Discard's history move left Order showing. We haven't tested that timing on a
  phone. The changed-note test waits for Discard to finish before checking Back to Menu.

- **Only PIN keys, Log in, Authorise and dishes buzz on the click (watcher, 2026-12-09; Log in and
  Authorise added by A1983, #5777).** They carry `data-buzz-on-click`; every other button, the amount
  and guest-count keypads included, buzzes as the finger lands. On those marked buttons a short press
  Chrome cancels as the start of a scroll still counts (`apps/till/src/cancelled-tap.ts`).
- **Pay under the Undo bar (watcher, 2026-12-01 10:21, inside the owner's 09:36 choice).** On a venue
  with set menus or bill discounts, a dish added less than 0.4 seconds before a removal has not been
  saved yet, so Pay shows no amount until that Undo bar closes. The box prices the order before it is
  saved only while an Undo bar is up, not after every edit.

- **A counter order still reaches a table through a department transfer whose receiving side picks
  the table (owner, 2026-12-01: "Keep it as it works").** The till redesign (§9.8) meant to retire
  that picker; it was kept on 2026-11-30 because Floor staff had no other way to see ready food for a
  bill with no table. The owner chose to keep it rather than build that cue.

- **A1650 1b (watcher, 2026-11-29).** A move between held groups shares the saved timing of an automatic Hold, so a later edit to the first order can move the dish to Fire now.
- **A1650 1b (watcher, 2026-11-29).** Groups proposed while the current-orders read was failing stay as shown after it recovers. The waiter can move a dish before sending.

- **Collecting a dish with a held extra (TILL-REDESIGN-1 5b.1b, owner, 2026-11-28).**
  “Leave it.” Staff collect the dish once its extra is ready too.

- **A1031 pickup counter (watcher, 2026-11-25, and owner, 2026-12-11 16:00).** A printed table bill
  whose dishes have been sent stays at the counter it was moved to for payment and hand-over. The
  owner agreed that "it stays at the counter it was moved to" (Lane F questions, 11 December).
  A printed pay-first table bill with dishes still to send keeps table service so payment sends
  them (watcher, 11 December 17:06). A table bill
  detached by finishing the table and still waiting for hand-over lists at the first active counter
  in the sale's department, or in its recorded zone if there is no active counter.

- **On the voids and comps report, choosing a reason narrows the list, not the totals below it (A958,
  left open by A758-3; kept by the watcher 2026-11-24, not asked).** With
  Staff meal chosen, By action, By stage and By reason still count every reason for the person (or
  everyone) shown.

- **Closing a drawer (A1325, owner, 2026-11-06).** Moved here from the deleted design. "a close is really
  just a withdrawal": count the cash, remove the extra, put it in the bank, and separate the tips if
  needed. Each drawer closes on its own, at any point in the day or week, and covers everything since
  that drawer's last close. A finished close is never changed. A close is expected daily, and a warning
  goes out if it does not happen; nothing more happens. The person types the count first, then sees the
  difference, and may recount once; both counts are saved for the manager. Closing needs `cash.drawer`,
  which all staff hold. A close is purely about cash; an email can carry a summary. The frozen copy of
  sales and VAT, and its tamper-evident chain, go.
- **Typing on the till (owner, 2026-11-21).** Moved here from the deleted design. Numbers stay on the till's own pad, which a
  physical keyboard also drives; text uses the device's keyboard; one layout fix for the whole till
  keeps the field in view. Drawing a full keyboard of our own, and using the device's keyboard for
  numbers, were rejected. No text field goes on a number-pad screen. The PIN pad has a Clear key.
- **A1325. Sales groups drawer closes by the current business-day rules** (watcher, 2026-11-22 05:35).
  A start change can move a finished close to the neighbouring date in Sales. It keeps its recorded time, count and withdrawal.

- **Keep part-quantity handling where it has a caller (A1197, watcher, 2026-11-22 03:30).**
  Counter order creation, table rounds and new whole dishes in a save give each ordinary dish its
  own row. A save can raise an existing unbound row in place, including from one whole dish to two.
  The counter test starts with a row inserted without expansion, so it establishes the raise and
  leaves the origin of such a row in current use unverified. Move dishes between bills moves
  whole rows. A held-group move within a bill can carve an unbound row out of a measured or
  already grouped row. That split and the one used for repricing feed the receipt and sale lines.
  [Order creation](../../apps/server/src/working-order-open.ts) and
  [held order edits](../../apps/server/src/working-order-held-write.ts),
  [table rounds](../../apps/server/src/order-group-submission.ts),
  [Move dishes](../../apps/server/src/bill-actions.ts),
  [raise tests](../../apps/server/src/order-portions.filing.test.ts).
  - For a row counted in whole portions, the till can serve or undo part of it when more than
    one portion is available. For a measured row, the till offers the whole available amount.
    The server accepts a quantity in the line's precision for serve and undo. Finish table
    passes the unserved amount to cancellation with the charge kept. For a line with decimal
    places the server requires the whole available amount.
    [Till serve](../../apps/till/src/widgets/sent-orders.ts),
    [Till undo served](../../apps/till/src/screens/till-table-order-service-dialogs.ts),
    [server serve and undo](../../apps/server/src/working-order-serving.ts),
    [zero-decimal measure test](../../packages/menu/src/units.operations.test.ts),
    [Finish table](../../apps/server/src/finish-party-service.ts),
    [service cancellation](../../apps/server/src/line-cancel.ts).
  - The box accepts an explicit partial cancellation that reduces the charge on a whole-number
    measure. A comp or discount refuses a partial quantity on any measured line. The box accepts a
    partial item payment where the extras split evenly and the parts cost what the row does, including
    on measured lines. In Cancel and Pay for items, the till offers a measured dish as one choice.
    Pay for items offers individual portions from counted rows without extras.
    [Price adjustments](../../apps/server/src/adjustments-apply.ts),
    [Pay for items](../../apps/server/src/pay-for-items.ts).
- **A table's seats are a guide, never a limit (owner, 2026-10-08, A429 decision 6).** The seat
  count is one number, used as a guide and for bookings; the till seats a larger party without a
  refusal.
- **The till's `TableState.today` stays nullable, wider than what the server sends (watcher,
  2026-11-18, lane A; kept by the watcher 2026-11-24, not asked).** `/api/tables/state` lists only
  on-floor tables in switched-on zones (`packages/db/src/table-in-service.ts`), and
  `readTodayTables` (`apps/server/src/working-order-table-state.ts`) reads a row for every one, so the server
  never sends a table without today's row. Making the till's type required would rewrite 69
  fixtures in 55 till test files, most of which would need a placed row rather than a plain swap,
  for no change a venue would see.

- **A sent dish keeps the options answer it was sent with on a whole-order save (owner, 2026-11-17,
  A1416: "Keep what was sent").** `updateHeldOrder` neither checks it against today's menu nor
  rewrites it while the save names no answer the dish does not already hold, so a rename after
  sending cannot block the order. A save naming a different answer is a change, as through Change
  dish (`updateOrderLine`): the kitchen gets a recall and a new ticket, or the save is refused once
  the dish is started or served, or when its station refuses changes after sending.

- **An extra already sent to a station stays kitchen work when the editing till makes that
  station’s work here (A692, watcher decision, 2026-11-26).** The watcher extended the owner's
  A1416 options decision to the work a station already received.

<a id="settled-small-small-answers-the-owner-gave-that-are-not-built-yet"></a>

- **The extras picker lists active variants (SETTLED-SMALL, watcher decision, 2026-11-26).** The
  watcher applied the [rule that a variant may be an extra](../developers/products.md#on-the-till)
  to the Dashboard form.

- **A parked dish not yet sent keeps a recorded options answer the menu no longer matches (lane B,
  2026-11-18; kept by the watcher 2026-11-24, not asked).** The till asks staff to choose for each new
  list that has no recorded answer of its own.
  [The rule](../developers/modifiers.md#ordering-and-stored-facts).

- **The server still works out each pass dish's age colour, which the till does not read (A773-2
  B4 plan, D68, 2026-11-02; kept by the watcher 2026-11-24, not asked).** "The server's `band` stays correct for any other
  reader and is not read by the till."

- **Saving a device on Devices (Edit or Pair) reads the device list twice while the live connection
  is up (watcher, 2026-11-17, lane B; kept by the watcher 2026-11-24, not asked).** "Follow
  docs/developers/dashboard-live-updates.md:123-128 — call this.api.liveData?.invalidate([{ type:
  "devices" }]) after the Edit save and the Pair accept, so a person always sees their own save
  through the screen's watch." After the write the screen marks the list out of date, so its own watch reads it again, and the
  server's change notice asks once more, so a person sees their own save even when the event stream
  has gone silent ([why](../developers/dashboard-live-updates.md)). Measured in a browser test with
  the notice stood in for after the screen's own read: one read from the save, a second from the
  notice ("… with no live notice, read once, and once more on the notice" in
  `apps/dashboard/src/screens/devices-screen.test.ts`).

- **Editing a device still has to send its name, its profile and, unless the profile is a kitchen
  display, its receipt and payment-slip printer choices (lane B, 2026-11-18; kept by the watcher 2026-11-24, not asked).** The edit request (`PATCH /management-api/devices/:id`) does not treat every
  field as optional, as #1235's review suggested: its one caller, the Devices screen's Edit
  (`updateDevice` in `apps/dashboard/src/api/devices-api.ts`), always sends them, so that would add a
  path nothing uses.

- **A returning device keeps its previous proof until its first verified status check or Pair
  (A1687, cleared by the watcher on 2026-11-30).** If the reply to a returning ask is lost, the
  browser can use its previous proof to ask again for the same device. The previous proof
  stays current if the ask is denied or lapses before either event. Only the new proof can
  check the status of the pending ask or authenticate after Pair. The box stores one current
  device proof. This supersedes the watcher's 2026-11-18 decision to rotate on every ask.
  A page's scripts cannot read the cookie (`httpOnly`, `setDeviceCookie` in
  `apps/server/src/device-session.ts`). It
  is marked `Secure` only when the box serves the tills over HTTPS (`secureCookies` in
  `apps/server/src/boot.ts`); on a box serving plain HTTP it crosses the venue's network
  unencrypted, where anyone reading that traffic could copy it and act as the device while it is
  enabled: that is the wider exposure, and a second lasting proof would not close it. One function
  decides HTTPS or plain HTTP for both the tills' listener and these cookies (`resolveTradingTls`,
  `apps/server/src/trading-tls.ts:10`, read at `apps/server/src/boot.ts:917` and `:2443`): the
  certificate and key named in `WAITRON_TLS_CERT_FILE` and `WAITRON_TLS_KEY_FILE`
  (`apps/server/src/config.ts:425`), else the box's own certificate in its state folder
  (`mintedBoxLeaf`, `apps/server/src/box-secrets.ts:70`); with neither, plain HTTP. Whether a
  set-up production box can start with neither was tried on 2026-11-18 (lane B). What was run: the
  built `node-entry.js`, the box image's entry (`deploy/Dockerfile:344`), stamped as a release and
  started as its own process on a Mac, not inside the image, on a venue marked production that
  test helpers seeded, not the setup pages. Its state folder held the `tls/` folder and
  `secrets.env` that a setup start writes (`ensureBoxSecrets`) and a `trading.env` naming the node
  and `WAITRON_ENV=production`. Each start was asked for `/health`, `/api/locales`, `/api/staff`
  and `/api/till` over HTTPS and over plain HTTP. Untouched, it answered all four over HTTPS and
  dropped plain HTTP. With `tls/server.pem` deleted, made unreadable or overwritten with other
  text, or with the whole `tls/` folder deleted, it answered all four with 404 over plain HTTP and
  served only the page titled "Waitron — Set up secure connection": the entry checks the
  certificate before it starts the server (`needsConnectionBootstrap`,
  `apps/server/src/node-entry.ts:447`). With `tls/` and `secrets.env` both deleted the start ended
  with `credentials.key_missing`, and with the state folder emptied it ended with
  `deployment.environment_mismatch`; neither listened on the port. One start did answer the four
  over plain HTTP: an emptied state folder, with the node's id, `WAITRON_ENV=production` and the
  box's key (`WAITRON_CREDENTIALS_KEY` and its version) handed to the process as environment
  variables. The box's own install hands the server none of those three (`deploy/compose.yml`,
  `deploy/Dockerfile` and `deploy/waitron.sh`, searched for the three names), so that start is a
  server somebody runs by hand, not an installed box. Not tried: a certificate that goes missing
  while the server is running, what a box serves after several failed starts in a row, and the
  image itself. The probe was a throwaway test file and is
  not in the tree. Outside development mode a copy can ask only while the venue's join window is open,
  "held open by the dashboard dialogs that are open" (`apps/server/src/pairing-mode.ts`); with it
  shut the ask is refused `device.pairing_closed` and replaces nothing ("with no Add a device dialog
  open, a disabled device's knock is refused and changes nothing" in
  `apps/server/src/join-e2e.test.ts`). An ask that is taken only waits: a route that requires the
  device refuses it (`requireDeviceProof`, through `readDeviceProof`, reads only `active` devices,
  `apps/server/src/device-session.ts:197`) until a manager with hardware administration checks the
  number on the device's screen and accepts
  (`POST /management-api/device-join-requests/:id/accept`, `apps/server/src/join-api.ts:334`).
  Pinned by "knocks as itself, is listed as returning, and Pair enables the same row with its
  settings" in `apps/server/src/join-e2e.test.ts`, for the device's own read
  (`GET /api/device/me`). In development mode (`devMode`) an ask is accepted at once (the `auto`
  branch of `POST /api/device/join` in `apps/server/src/device-api.ts`).

- **A sold-out extra stays on a reopened held order, flagged, and only a raise of its line is refused
  (owner, 2026-09-23, lane B Q1, option A: "keep sold-out lines in held work, flag them on the till,
  refuse only a quantity increase").** An extra whose list was deleted or no longer offers it is
  treated the same (lane A's choice, 2026-11-16; kept by the watcher 2026-11-24, not asked). An
  unsent line stored on a held order keeps its variant after that variant sells out (the watcher's
  choice, 2026-11-17; kept by the watcher 2026-11-24, not asked): the server keeps the line when only its note or answers
  change, or when a portion is dropped or an extra removed, and
  refuses a raise, an extra added or changed, or a switch to another sold-out variant with
  `product.variant_unavailable`, which the till words. The counter does not flag such a line.

- **A step done before a bill moves onto a seated table, or before two parties combine, is asked
  again at the receiving table (watcher, 2026-11-16, #3507; kept by the watcher 2026-11-24, not
  asked, until the owner's redesign of the table screens).** "Asking twice is a small annoyance; a missed step is a lost sale." A Done was copied
  only to the party a move to a free table or a split opened, and only when a dish came with it.
  _2026-11-29: [A1650 slice 3a](../superpowers/plans/2026-11-29-a1650-remove-service-steps.md) retires the Done action and its carry between parties._

- **A dragged table keeps its square when the map refits mid-drag (A766 decision 4, kept by the
  watcher 2026-11-16; kept by the watcher 2026-11-24, not asked).** After a refit the drawn table is no longer under the
  finger, and later moves do not close the gap. A766's first draft "kept the grabbed point under
  the finger; a model of it ran the table out to x 999 once the finger neared the edge".
  [Plan](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/plans/2026-10-17-a766-till-floor-grows-on-drag.md)

- **One person check for every till request that needs a signed-in person (owner, 2026-11-07,
  A1380).** "The till's API client adds the tab's person to every request in one place, and the box
  refuses, once, any session request whose named person is not the session's person. New routes are
  then covered with nothing to remember." Requests made before anyone signs in carry no person and
  are not refused for that. A session request naming nobody is refused too (lane C and the watcher,
  2026-11-08). Built by #2534: [One editor per bill](#one-editor-per-bill-owner-2026-10-17-a773).

- **An order with no service zone is warned about only once one of its dishes waits (A773-2 PR C,
  D101).** In a venue with zones, the Prep stations coverage warning checks each waiting station
  against each active zone; a dish on an order with no service zone needs a pass screen on every
  zone, and the warning names it only once such a dish is waiting at the pass. Reasoned, not
  measured ([plan](https://github.com/clintongormley/waitron/blob/9faf8661ebd08545d96518b1d7d09305dcdd654c/docs/superpowers/plans/2026-11-03-a773-2c-pass-coverage.md), D101).

- **Request-device proof on till writes (A941, A1393,
  device enrolment design).** Authenticate the enrolled device and match it to the PIN session. Keep management order reprints and invoice delivery
  available through their management session without a device cookie. Request-device proof is
  passive; session resolution owns whether the request records activity. The watcher approved
  extending proof to the fourteen session-only writes on 2026-11-07 at 06:11: receipt handover,
  table clearing, service-day choices, device preferences, box-clock confirmation, staff schedule
  writes, locale and simulator cancellation. Their selling-action exceptions remain; reads,
  public bootstrap and logout retain their existing admission.

- **Splitting sent dishes (owner, 2026-09-26).** A partial split gives the cut row its own
  ticket item and reduces the original ticket quantity by that part. A dish the kitchen has
  started may still be split. Moving sent work to another table is allowed and tells the kitchen.
  Since A1196 (2026-11-12) part of a dish is cut only inside its own bill, and only whole dishes
  move to another bill. Covered in `apps/server/src/line-service-split.test.ts` ("financial splits
  with charged service cancellations") and `apps/server/src/split-bill.test.ts` ("moving sent work
  to another table tells the kitchen").

- **No text-size warning in theme dialogs (A841, owner, 2026-10-25).** Switching or deleting a
  theme says nothing about the tills' text size.

- **A theme document missing an optional key reads it as empty (A841 slices 7, 10 and 11).** An
  optional key missing from a stored or copied theme document reads as its empty value (`logo`
  `null`, `textScale` 100 and `text` `{}`), with no configuration format change.

- **Bill line names in a language Chromium does not hyphenate break inside a long word with no
  hyphen (A841 slice 10b).** English is among those languages. The measurement is under "A
  name's language" in
  [conventions-ui.md](../developers/conventions-ui.md#what-an-open-till-keeps-current).

- **Reductions follow their dish; the price floor and the euro cap read the bill as it stands
  (owner, 2026-10-28; A803 slice 1, closes A910).** The owner's rules: "a dish is never charged
  below its floor … after EVERY reduction on it, whatever the reason, each counted once, and the
  floor follows the dish when it moves bill or course" (1); "a reason's euro-per-bill cap counts
  only what is still off the bill; a reduction on a dish later voided stops counting" (3); "a
  reduction stays with its dish and counts against the reason's euro cap on whichever bill the dish
  is on now; each bill's cap applies to that bill as it stands" (5). What a reason has off a bill
  is what its comps and discounts took off each line now on it, scaled by the line's quantity now
  against its quantity then (`standingOff`, `packages/adjustments/src/policy.ts`), so raising a
  line, in place or by copies that carry its original's rows, counts more than was taken off it
  then. A dish cancelled with its charge kept stays on the bill, so what was taken off it still
  counts (a reading, A803 slice 1; the bill's own comp limit reads every line of the bill too,
  `readRows` in `apps/server/src/adjustments-apply.ts`). Plan:
  [A803 slice 1](https://github.com/clintongormley/waitron/blob/cb1aeeb7b2/docs/superpowers/plans/2026-10-27-a803-1-portions.md), D36 and D37.

- **Every comp or discount line prints what that step took (owner, 2026-10-28; A803 slice 1,
  closes A911).** The owner's rule 4: "each receipt line prints the percentage that step actually
  took off the price before it: €12 burger, 50% then Free / 100% / €6 off → second line
  "Descuento 100% −6,00" in all three cases". Free, and an amount that leaves its item (or, on the
  whole bill, the bill) at zero, print as 100% (`isFullComp`,
  `packages/adjustments/src/full-comp.ts`), on the ticket, the till's ticket and the dashboard
  report alike. On the ticket and the till's ticket any other amount prints its share of the price
  before it, half up to a basis point and never as 0% or 100% (`readBillAdjustments`,
  `packages/adjustments/src/record.ts`); the report still shows such an amount in euros. On a full
  invoice, a row that joins steps, or whose reduction no single adjustment explains, prints
  «Descuento». For example, a bill discount and a comp can share a dish's row at each of two VAT
  rates. A free item can also take a share of the price paid (A445), and then a bill discount's row
  is plain too. Where a dish and its extras have several rates, a full adjustment prints 100% only
  on a rate that charges nothing. The per-dish fallback leaves off the percentage when the records
  no longer add up to the bill. The filed sale is unchanged. A reason without Free refuses 100% too
  (the rule's first half, `adjustment.free_not_allowed`). Plan:
  [A803 slice 1](https://github.com/clintongormley/waitron/blob/cb1aeeb7b2/docs/superpowers/plans/2026-10-27-a803-1-portions.md), Tasks 25a-7a and 25a-7b.

- **A bill keeps its number while it stays with its seated party (owner, 2026-10-19; A803 slice
  2).** Each new seating starts at Bill 1. A number is never given twice on one seated party, so a
  bill that merges away leaves a gap, and a bill that arrives from another table takes the party's
  next number. The next number comes from `parties.last_bill_number`
  (`packages/venue-service/src/bill-identities.ts`). Plan:
  [A803 slice 2](https://github.com/clintongormley/waitron/blob/9faf8661ebd08545d96518b1d7d09305dcdd654c/docs/superpowers/plans/2026-10-30-a803-2-named-bills.md).

- **A bill's name never prints on a kitchen ticket (owner, 2026-10-30; A803 slice 2, answer 1).**

- **Renaming a bill that holds someone else's unsent dishes needs a take-over first (owner,
  2026-10-30; A803 slice 2, answer 4)**, as editing those dishes would. The till's refusal offers
  the take-over in place.

- **A table bill stored with no number is shown unnumbered, not refused (owner, 2026-10-30; A803
  slice 2, answer 5).** It is a fault in Waitron: the floor and the bill list carry on, and the
  server logs `bill.number_missing` naming only the bill and its party.

### A paid bill leaves its party when a finished table's guests collect at the counter (A758-7)

Finish table clears the party and bill number on a paid bill waiting for handover. The paid-order
trigger allows party, number, name and editor changes while keeping the sale's recorded label and
zone. The departure and the refusal to stamp collection with a party change are checked in
`packages/db/src/schema/orders.transition.test.ts`.
[Finish table decisions](../superpowers/plans/2026-10-22-a758-7-collect-at-counter.md#owner-points-each-with-the-default-this-pr-builds).

### A841 slice 2's review points kept as built (lane A, 2026-10-21, before slice 3)

`custom_themes.in_use` stays a nullable number with a CHECK of 1 and a plain unique index
(now in `packages/db/drizzle/0000_baseline.sql`), the design's deliberate choice, where other
"at most one chosen row" columns are a not-null flag with a partial unique index. A malformed theme
id answers `theme.not_found` (404), not `shared.invalid_id`, so the permission check still runs
first. ui-core's token files stay shipped beside the server bundle rather than built into it. The
optional tidy-ups the same review listed were not recorded individually and are dropped.

### Table states are ones the code understands, switched per department (A757, owner 2026-10-16)

Venue settings' Tables tab is gone. An optional table state is one the code understands, knowing
when it can appear and what clears it, rather than a label a waiter puts on any table; the
statuses a venue made up (`table_service_statuses`) were retired by A757 slice 2 (2026-10-19).
Optional states are switched on or off per department, in the department dialog's Service tab;
Needs clearing is one (`departments.needs_clearing`, A757 slice 1). The lifecycle, the order of
precedence and each state's look are in
[A757's design](../superpowers/specs/2026-10-17-a757-table-states-design.md).

### `timingBand` counts only fired dishes (A757 Q17, owner 2026-10-17; built by A757 slice 3)

A held dish does not make a card, a map table or the order screen's pin Food on its way, Late or
Forgotten, however long it is held; sending or releasing it restarts its age.

### Counter cleanup choices (A738, owner amendments 2026-10-16 to 2026-10-19)

Park keeps the existing optional name and order number. A blank submission sends no label; it does
not mint a timestamp name. Park, Parked orders and Send are Counter display copy. Course/group
Held, Fire and the table's Send controls retain their own meanings.

Use the existing modifiers window for line details. (2026-11-29, TILL-REDESIGN-ORDER-MENU 11b: line details now open the full-screen dish options panel, redesign §4 and §14.4 “Options”.) Sent extras and notes remain read-only; moving
a sent unpaid Counter dish uses its separate current movement facts. A739 owns the payment-window
redesign. Sent-dish removal uses the Cancel sheet (2026-12-06, A1762 PRs 5b-1 at a table and 5b-2 at the Counter).
Every way to give a discount, on a table or the Counter (a dish's or set menu's Discount…, whose sheet also offers a dish's extras, Discount the bill, Give a different discount), uses the Discount sheet (2026-12-07, A1762 PR 6a-1; 2026-12-08, PRs 6a-2 and 6b-1). An extra's Cancel on the Counter opens a small Cancel sheet that asks why, and the adjustment window is gone (2026-12-09, A1762 PR 6b-2).
A manager's PIN for a cancel or a discount is asked inside the sheet (2026-12-11, A1762 PR 7).


### Installed modules release removed tables (A894, owner decision 2026-10-19)

Removing a table uses the table-removal contributions of modules whose schemas have been installed,
including a module switched off later. A module never installed contributes no table-removal step.
The boot cases in `apps/server/src/boot.table-removal.test.ts` cover enabled bookings, retained
cancelled bookings with bookings switched off, and a venue with no bookings table.
A future booking still keeps its table when bookings is switched off; the management deletion
preview names that booking as a refusal.

### One editor per bill (owner, 2026-10-17; A773)

Taking over Bill 1 transfers its saved New order in place. It does not combine it with your
Bill 2, even when the dishes match. This replaces Task 7's earlier takeover-and-merge ruling;
the [ownership design](../superpowers/specs/2026-10-17-a773-one-editor-design.md) gives the version,
local-candidate and refusal contracts. `order-drafts.db.test.ts` checks both bills' identities,
quantities and previous-editor metadata after takeover, plus the old editor's refused save.

Direct group submissions carry the observed bill editing state too. The till client's
`GroupSubmission` type requires `expectedEdit`; its compiler checks reject an omitted observation
and check its exact type. The existing client payload fixtures now include that field.
`bill-editing.group-submit.test.ts` checks the server's refusal for a missing observation and its
use of the observed bill when the redundant `billId` is omitted. The client type and server checks cover that interface.

Closing compares every bill's editing state, including bills retained by a merged party. A
colleague's outbox refuses `draft.taken_over`; stale editing state refuses `draft.out_of_date`;
the editor's remaining saved dishes refuse `bill.unsent_dishes` rather than being discarded.
`apps/server/src/bill-editing.finish.test.ts` checks these refusals and unchanged database rows
through direct Finish/close and authenticated Finish/unpaid-departure requests. It also checks
closing with current empty observations while another party keeps its outbox. The separate paid-food confirmation and cancellation checks are in
`apps/server/src/finish-party-service.test.ts`; the app cases are in
`apps/till/src/till-app-parties-closing.test.ts`.

The table's details sheet lists each nonempty bill/editor pair, and the accessible label of an
unplaced table's Unsent mark in the map's tray names them, as ownership design §6 allows; a List row
says only Not sent. `till-floor-screen.parties.test.ts` checks the list row's Not sent, the map tray's accessible
label and independent pair updates; `table-details-sheet.test.ts` checks the expanded list. These replace
Task 8's ownerless-floor follow-up, not its other draft or navigation findings.

Your unsent local edits stay separate from the saved order, kept for your person and bill.
`till-app-drafts-bills.test.ts` checks the app's idle sign-out callback, a `session.required` save refusal
followed by that callback, and a second edit while a save awaits its answer. You can review the
complete local copy after signing back in; another person cannot see it. A late save answer leaves
that copy intact, and returning starts no save or Send. These app cases use a controlled API,
not a real server's expiry clock. `state/draft-sync.test.ts` also checks that closing retains the
unsaved dish and starts no save. Recovery lasts only in the current app instance;
[ownership design section 5](../superpowers/specs/2026-10-17-a773-one-editor-design.md)
gives no guarantee across reload or close.

A failed recovery read keeps editing frozen, even if you discard the local copy. Discard restores
the last confirmed saved lines; it cannot make the discarded edits available to a later save.
A successful read restores editing authority, and applying a retained copy still needs your
explicit review. The sync suite checks both a draft refusal and a lost save answer, including a
bill with previously saved dishes. The app suite checks the native Discard action and recovery
on focus. This replaces Task 8's old refusal-and-repeat-send observation.

The takeover-helper cases in `state/draft-editing.test.ts` call `adoptLines`, `removeLines`
and `clear` while a controlled takeover request waits for its answer. None sends a save; the
answer restores the saved dishes and leaves your retained local copy separate and read-only.
After you explicitly discard that copy, a new edit saves with the new editor version. This
replaces Task 8's unrun observation about those internal store helpers; it does not add a blanket
lock to helpers also used to apply server answers.

While the table is visible, drafts refresh every 15 seconds and on window focus. The app's draft
suite checks the interval, an unchanged focus refresh preserving selection and its Move window,
and a failed periodic read preserving confirmed editing authority. This replaces the earlier
manual-next-read observation without adding server push. A failed recovery read and a failed
periodic read have different rules in ownership design section 5.

The bill-merge cases in `bill-editing.bill-moves.test.ts` check a save after its source draft
is combined into another draft, and after it moves intact to an empty destination. The original
request still names the old bill and refuses `management.request_invalid` on `billId`; changing
only the bill to the survivor refuses `draft.out_of_date`. Both the direct command and the
`PUT /api/parties/:id/drafts` route leave every database row unchanged. A new save using the
survivor's current edit state succeeds and retains the separately marked lines. These cases
replace Task 7's unrun consumed-draft observation; they do not establish the till's recovery UI.

Every request through the till's API client (`TillApi`, `apps/till/src/api/client.ts`), except
the sign-in itself (`POST /api/session`), names the person signed in on that tab in an
`x-waitron-person` header (`PERSON_HEADER`, `packages/shared/src/person-header.ts`). The server
probes in `apps/till/src/api/server-router.ts` and the `/api/theme` read (`apps/till/src/main.ts`)
bypass it and name nobody. A tab nobody has signed in on names nobody; after a sign-out a tab keeps naming its last person
until the next sign-in or a move to another server. The server checks the
header where it reads the device's sign-in: `requireSession` and `signedInPersonOn` in
`apps/server/src/till-session.ts`, and the sign-out. While a session is open, a request with no
header, an empty one, one that is not an id, or one naming anyone but that session's person is
refused `session.person_not_signed_in` (409) (owner, 2026-11-07, A1380; see Decisions), before
`requireSession` stamps, checks a permission or a profile action. A request whose cookie names no open session still gets
`session.required`. `GET /api/device/me` answers
such a request as if nobody were signed in, so a new tab beside a signed-in one still starts; a
kitchen display's kitchen-screen requests never read the session, and a kitchen-screen request
from any other device is refused.

When a request named a person and comes back with that refusal, whatever its status, the till locks
to the sign-in screen once and keeps that person's unsaved lines for their next sign-in, without
signing out the device's session, which belongs to someone else. The sign-in screen then says "You
have been logged out because somebody else has logged in on this device." (the owner's words,
2026-11-07). While the till is locked this way it shows no error from the refused sign-in's
requests. A refusal for a request sent under an earlier sign-in, the same person's included, or
through a client the till no longer holds, does not lock it: that request fails with its usual
error.

A sign-out (`DELETE /api/session`) is sent once the person's saves have finished, and names, in the
same header, the person signed in on that tab when the sign-out began. None is sent if a later
sign-in was answered meanwhile (`#onLogout`, `apps/till/src/till-app.ts`); the leaving person's
session then stays open on the server, since a sign-in ends no other session (`loginWithPin`,
`packages/identity/src/login.ts`, only adds one). With a session open, a
sign-out naming its person ends it; one naming nobody or anyone else is refused the same way and
ends nothing. A sign-out carrying the header never clears the cookie, because its answer can reach
the browser after the next person's sign-in. With no session open it answers `{ ok: true }`, and
clears the cookie only when it carries no person header.

When **Log out** signs you out of the till, the box also ends the Dashboard sign-in sent by
that browser, even if it belongs to someone else. The Dashboard tab returns to sign-in on
its next authenticated request. The activity log names the till operator as the person who
ended it. Other ways the till signs out, including **Clock out**, leave Dashboard signed in.
If the till locks from inactivity while asking about unsaved work after you choose
**Log out**, the idle sign-out takes over. Each other browser and box address keeps its own
sign-in. If the box never receives the request, the till still locks and Dashboard keeps
its own sign-out and timeout. Installed iPad: unverified.

The server cases are in `apps/server/src/till-session.person.test.ts`, the walk of every till,
device and schedule route in `till-api.session-person.test.ts`, `GET /api/device/me`'s in
`device-api.test.ts`, more sign-out cases in `till-api.sign-in.test.ts`, and the refusals of a save, a
take-over, a line split and a discard naming someone else in `till-api.drafts.test.ts`,
`till-api.groups.test.ts` and `draft-discard.test.ts`. The till's are in
`apps/till/src/api/client.test.ts` ("TillApi: the tab's person on every request") and
`apps/till/src/till-app-person-refusal.test.ts`, which drives the app through its real client. The
other server tests send the signed-in person's header through
`apps/server/src/testing/tab-person-setup.ts`, as a correct till does
([testing guide](../developers/testing-guide.md#server-tests-send-the-tills-person-header-through-one-setup-file)).

### Permanent group numbers (A773)

A group's display number is separate from its firing position. Reordering held groups keeps
their display numbers; removing or moving groups does not make their original numbers available
again. `apps/server/src/order-group-numbers.test.ts` checks these operations and both group reads.
`apps/till/src/widgets/sent-orders.test.ts` checks that a group at position 5 with display number 7
is named Group 7 in its Fire button's accessible name. This replaces Task 4's position-derived-number observation; gaps in the
visible numbers alone do not imply a numbering defect. The "· 1" and "· 2" that tell apart held
groups of the same courses (A1980) are not these numbers: they follow firing order.

### Replacement order controls (A773)

On a paid bill, the Cancel sheet can cancel only the unserved remainder after earlier cancellations.
Served food uses Refund a payment on the receipt, as
[A758 section 3.3](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/specs/2026-10-17-a758-adjustment-reasons-design.md#33-cancel-item-by-where-the-dish-is-picture-03)
specifies. (2026-11-23: on a receipt Correct invoice can correct, money for served food goes back
through Correct invoice;
[decision](fiscal.md#goodwill-money-back-goes-through-correct-invoice-owner-and-watcher-2026-11-23).
2026-11-25: the two buttons became one Give money back, PR 2 of [docs/superpowers/plans/2026-11-24-give-money-back.md](../superpowers/plans/2026-11-24-give-money-back.md).)
The paid-serving cases in `line-cancel.test.ts` and `line-cancel-api.test.ts` check
fully and partly served dishes, prior cancellations, unchanged rows after refusal and completed
replay after serving. The unpaid served-food case retains its separate cancellation behavior.

The "native Undo served" cases in `apps/till/src/till-app-parties.test.ts` open a sent dish's ⋮
sheet on a row of four with three served, choose Undo served, and take back two of the three. They
check that the how-many window's −, +, Back and confirm buttons are at least 44 px wide and high and
inside the screen, its accessibility, and the one request it sends. They cover English and Spanish,
both themes, at 390 and 1280 px. These app checks use a controlled API boundary; server persistence and the physical-till trial
remain separate. Serve 1 on the
opened sent row is checked by the "serving from the opened row" cases in the same file: two of three
served by pressing Serve 1 twice, one request a press, 44 px targets and Undo of the last press, in
English at one width and theme, plus one Spanish count check. The quantity buttons use the standard size; their previous small setting measured
32 px high in the earlier serving cases on 2026-10-19.

**2026-11-11:** [R3-owner](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-11-r3-owner-retire-recall.md)
retires the Recall paths in the following historical test receipt.

The [modifiers integration guide](../developers/modifiers.md#ordering-and-stored-facts) distinguishes
fresh table-draft selections, priced on submission, from recalled sources whose modifier changes
are saved to their existing bill rows. The 2026-10-19 documentation check ran the complete
`draft-recall.modifiers`, `draft-recall`, `till-api.drafts` and `order-drafts.db` server suites:
419 cases passed, including the €28.50-to-€32.50 added-extra example, invalid-choice refusals and
submission replay. This is a check of those paths, not completion of the whole-branch prose audit.

The native mixed-dish cases in `apps/till/src/till-app-drafts-bills.test.ts` open the table through the
floor's button, then switch to Menu and back to Order. They retain the four saved dish families,
their extras, recorded source details, placement and selection through a same-revision focus
refresh. The checks cover English and Spanish in both themes at 360 and 390 px and scan both views
for accessibility. Switching views sends no save, submission or takeover request. The API replies
and sign-in are controlled; these checks do not exercise server persistence or a physical till.

The last-added strip follows a saved line's id when that order is refreshed, including weighed
lines and lines kept separate. It clears when that id disappears or another order is loaded;
it does not substitute a similar dish. Without a saved id, the existing draft merge rule still
matches the last tap. `till-table-order-screen.last-added-refresh.test.ts` checks the strip after
replacing saved lines, the exact line changed by +1, and the first-read and other-order boundaries.
Its weighed-dish cases cover both languages at 390 px, and at 1280 px check that the table draws no
strip while the store still follows the saved line. They retain the stored quantity
`0.375` while showing `0,375` in Spanish. These are component
checks, not a server polling or physical-till trial.

New order's editable and read-only row labels and the basket's measured quantities use the
screen's decimal mark. `till-table-order-screen.new-order-quantities.test.ts` checks English and
Spanish rows at 390 and 1280 px, unit names containing punctuation, unnamed units and that
trailing zeros are dropped from the text but kept in the stored quantity. Its native Send these
checks still emit `0.375` when Spanish shows `0,375`; names and notes keep their punctuation. These
component checks do not exercise server persistence.

Choosing Keep in an unavailable dish's panel survives a refresh of that saved line in the
open screen. The warning stays and the dish still cannot be sent. A different draft, bill, store
or editor, a different warning, a removed line or a cleared warning ends that choice.
`apps/till/src/screens/till-table-order-screen.keep.test.ts` checks the saved-line refresh in both
languages at 390 and 1280 px, local-to-saved identity, and those boundaries. This is an in-memory
choice; it is not saved for another screen or session.

The sent rows, companions and extras use the screen's
decimal mark. Extras retain their stored decimal places. The fractional native-browser cases in
`apps/till/src/widgets/sent-orders.test.ts` cover both languages, leave punctuation in names alone
and check that serving still emits the exact dot-decimal quantity.

The group Fire confirmation formats quantities in the screen's language without rewriting dish
names. It uses active dish rows from every bill in the group, subtracting cancelled quantities.
If those rows are incomplete or disagree with the server's summary, it retains the full server
summary, including its decimal spelling. The native held-group and reminder tests in
`apps/till/src/screens/till-table-order-screen.sent.test.ts` cover both languages and the
confirmation's group id; separate cases cover incomplete and stale row reads.

New order keeps its dishes and disables Send, or the selection foot's Send these, Move and bin,
while submission waits for an answer. `apps/till/src/till-app-drafts-bills.test.ts`, "locked through native repeated presses",
checks native double clicks against a held reply: one submission, unchanged saved and local lines,
then the accepted result. After Send these, a press of Send can send the remaining dish. These
checks exercise the app with a controlled API reply, not the server's transaction or retry logic.

`apps/till/src/screens/till-table-order-screen.direct-send.a11y.test.ts` measures the native
Send button, and after a tick the selection foot's Send these, Move and bin, at 390 and 1280 px in both languages and themes: each is at least
44 px on each axis and stays within the viewport. The main screen suite's "tap target of 44 px"
case measures the replacement held-group controls, Fire confirmation and Move earlier/later.
Its twice-pressed Fire/Move cases use scripted clicks.

The native sent rows integration cases in `apps/till/src/till-app-parties.test.ts` double-click an
opened dish's Serve 1 and a group's Serve all, and press group Fire's confirmation then Fire again,
on till and phone while the API reply waits. They check one
request, disabled service controls and no premature display change, then the accepted snapshot.
A subsequent dish press or Undo uses the accepted party revision. These are application checks
with controlled API replies, not server transaction or physical-till tests.

A press on a busy or unreleased row must not freeze that display while it waits.
`apps/till/src/widgets/sent-orders.test.ts` checks both: the opened busy row's Serve is disabled
and an unreleased row offers none; then it checks updated ready-first ordering, the new quantity
and a permitted serve. Its existing enabled-row
case still checks that a real press holds the row's position until released. None of these
checks replaces the physical-till trial.

### Device equipment defaults (W100, #1332; owner kept every default, 2026-10-07)

From the [equipment plan](https://github.com/clintongormley/waitron/blob/f2e5e9fb5976f4c5f63cf1143b9befa22fe2cd12/docs/superpowers/plans/2026-10-04-device-equipment-and-independent-drawers.md).
The owner's answer, 2026-10-07 ~08:50 (lane C's questions file): "Ok", keep every default.

- **Staff cannot switch a device's printing off.** The till's "No printer" choice is gone and the
  dashboard's empty choice means Use default (Q1). A named portable default can be held by
  another device.
- Q1. A device cannot override its profile's default with "none".
- Q2. A card reader serves one device at a time. Saving a free default gives it to the active
  device that held the previous default, or to the only active device on Use default. If several
  devices follow the profile and none held the previous default, choose **Use default** on the
  device that will take the payments.
- Q3. A payment stuck "attempting" (started, outcome unknown) after a crash keeps its reader busy
  until the sweep or a manager resolves it.
- Q4. QR labels are decoded with the `jsqr` package, not the browser's own decoder.
- Q5. Card readers have no location, which does not matter while a venue has one location.
- Q6. "One payment in progress per reader" is not a database rule: the checks stop another device,
  not the holding device starting two payments at once.
- Q7. Disconnected equipment is not shown: the till says an item is switched off when a printer is
  disabled or a reader is disabled or unpaired; nothing stores whether a printer or reader is
  online.
- Also as built: a till's equipment list (`GET /api/device/equipment`) needs only a joined device,
  not a signed-in person, so a locked till can see who holds an item on another device (staff
  names are already public through `/api/staff`).

### Device zones and period menu memory (A740)

Owner, 2026-10-15 and 2026-10-16: a till shows the zones you select from its profile's permitted
zones, and opens a fresh order at its saved starting zone after sign-in. Counter becomes a list
with several counter zones. Floor shows only table zones, with List/Map and its zone menu on the
pills' row. Choose the subset under Settings → Zones on this device; there is no manual default-menu
setting.

Within a service-period occurrence, each device and zone remembers its last selected menu across
operators and restarts. Lunch → Drinks stays on Drinks until the next occurrence, including a
new day's Lunch with the same name. The department's timetable supplies the next default. An order
or payment in progress keeps its context, with the grid/default change deferred until safe.
The implementation choices and acceptance cases are in the
[A740 plan](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/plans/2026-10-16-a740-zones-on-device.md).

2026-10-24 (A797 slice 4): a handheld has the same choice, under ☰ → Zones on this device (in ☰'s
Settings group since slice 3). It narrows the handheld's Floor, which keeps every chosen zone,
counter zones included, and blocks work on a hidden zone's tables there as on a till. A handheld
opens on its "Opens first" zone only once a choice is saved (the zones read's `saved`); its
new-order start stays the profile's, from an unchanged `GET /api/default-service-zone/offers`. A
handheld whose zones read fails at sign-in holds no choice and allows every zone until a later read
applies one. A live narrowing held back by the open table's unsent dishes now says "Send or remove
this table's unsent dishes to hide its zone." on both device kinds: that table can still send or
remove them, but takes no new picks, and a table in a zone the device already hides does not hold
the narrowing back. Leaving the table alone does not let the narrowing apply, because leaving keeps
the table's New order on the device (found while building). When this device can no longer serve the
table's zone (the waiting choice's `zones` leave it out, for example because a manager took it off
the profile), the table cannot send or remove them either: the box refuses a party's draft writes
and sends in a zone outside the profile (`service_zone.not_allowed`; the draft route cases in
`apps/server/src/till-api.profile-zones.test.ts`). The line, and the zones dialog's refusal of a
save at that table, say "This device can no longer serve this table's zone. Leave the table to hide
it.", and leaving the table applies the narrowing (found by review). [Build
plan](https://github.com/clintongormley/waitron/blob/cb1aeeb7b2/docs/superpowers/plans/2026-10-24-a797-device-screens-build.md), slice 4.

On 14 December 2026 (A1879), the waiting line for unsent dishes says “This zone can't be hidden
while this table has unsent dishes.” If the profile has dropped the zone, the waiting line and the
zone settings refusal say “This device can no longer serve this table's zone.”
[Wording plan](../superpowers/plans/2026-12-14-d-a1879-till-refusal-copy.md).


- **Party allergy answers on a join (owner, 2026-10-16; A669).** Keep Allergies whenever either
  party has that answer. Otherwise an unanswered party leaves the combined party unanswered, so
  the next Send asks again; keep No allergies only when both parties answered No allergies.


### A669. An allergy at the table

Owner-approved [design](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/specs/2026-10-14-a669-allergy-at-the-table-design.md),
2026-10-15: allergy answers belong to a table's party, and a dish belongs to at most one guest.
The original design asked only at tables and stored no seat data (owner, 2026-10-14).
A1988 §5 adds the question at Counter Pay for orders that need preparation and have no answer.
**A2053.** Table Send, Change, table-name Allergies and Move use the wider sheet. Staff choose dishes
one guest at a time. Send and Move show a separate allergy alert. Edit shows each warning on the
assigned dish. The [approved Counter Pay sheet
and kitchen lists](../superpowers/specs/2026-12-14-allergy-window-design.md) remain open, along with
review of the Catalan, Valencian and Galician wording.
Since 13 December 2026, A1988 also stores an answer on a Counter order moved from a table.
The bill takes explicit None or the guests assigned to its dishes. An Allergies answer with
no guest assigned to that bill leaves the Counter order unanswered.
The [kitchen plan](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/plans/2026-10-20-a669-4-kitchen-allergy.md) records the storage
and presentation choices; the [kitchen guide](../../apps/server/src/guide/en/kitchen-service.md)
explains the operator behavior.

Cards and reprints retain the original sent instructions. Changed or removed instructions travel
as separate notices; acknowledging one does not replace the original card. Allergy notices stay
available until acknowledged, outside the ordinary day and fifty-notice limits. HOLD exposure is
station-specific: a queued paper job establishes the copy for that station. A new station receives
an outstanding current-versus-original correction even if the old station acknowledged its copy.
An extra added to or removed from sent work recalculates the current clash and sends a correction
when it changes. Preserve the original block and the already confirmed guest wording; preserving a
whole old current block would hide a newly introduced allergen. The added-extra capture cases
exercise both same-station and separately routed work, removal and unticked controls.

The release requires no outstanding pre-live kitchen work. The migrations retain predecessor rows
but do not invent historical originals; reset a development venue with outstanding work before
using this release. No real venue was reset during implementation.

**A773-2 integration:** preserve `ticket_items.allergy_frozen`, `allergy_original` and
`allergy_current` when rebuilding `ticket_items`.
Keep original/current blocks across ticket replacement and financial splits. Freeze at the first
kitchen exposure, including advance HOLD or future Requested visibility; a later pass release must
not recapture. Carry the original block through station/pass projections and include allergy
identity in paper grouping. Keep service-quantity and exact-station correction checks when replacing
Away/Done. The kitchen capture, lifecycle, reads and atomic suites give the integration controls.

### An order's number is never reset (owner, 2026-10-16)

Order numbers are one venue-wide sequence, starting at 1 and continuing above the highest bill in
this copy of the venue (`allocateOrderNumber`, `packages/db/src/allocate-order-number.ts`). The
unique index refuses a repeat while a bill holds that number. It does not restart each business
day: staff search for orders by number. A restore that loses the latest bills can give their
numbers out again (owner, 2026-11-09, A1308 approval page (recorded in 2337f7a193)).

### Fixed screens instead of a screen designer (A182)

Owner, 2026-09-20: ship screens written in code rather than a designer venues drag and resize
([service design §11](../superpowers/specs/2026-09-20-service-ordering-and-billing-design.md#11-screen-reuse-and-deferred-work)).
Owner, 2026-10-08: "delete the canvases functionality. we provide prebuilt screens with
configuration settings." Delete the designer before redesigning its default workflows. Menu
Device Home Page and its shared order, receipt configuration and the floor-plan editor
remain separate. Part 2 landed in [#1800](https://github.com/clintongormley/waitron/pull/1800) on 2026-10-16; part 1's redesign
remains open.
[Retirement design](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/specs/2026-10-16-a182-2-retire-canvases-design.md) and
[plan](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/plans/2026-10-16-a182-2-retire-canvases.md).

### Joined-table seat suggestions (owner, 2026-10-16; A747)

When you join tables, the Seats field starts with their total so you can accept it or change it.
The till uses today's seats and counts an existing group once, using its displayed total.
When a split leaves tables joined, the suggestion adds the remaining tables' individual seats,
as listed in the split window. The dashboard adds the selected tables' saved seats. Suggestions
stay within 1–999; if any contributing count is unknown, the field stays empty. Editing the
suggestion keeps your value when the table selection changes. Accepting a suggestion leaves no
unsaved draft.

A floor join where neither side is a fixed table asks for the seat count before it sends the join,
then sends it once; the server's refusals (table not free, already grouped, different area) show
only after you confirm the seats (owner, 2026-10-17; A666).

### Touch gestures in the floor plan editor (owner, 2026-10-14; A673)

On a touch screen, tap a table to select it before dragging it. A finger on an unselected table
moves the view, so you can pan a crowded plan without moving a table. Two fingers zoom the view.
A mouse can drag a table straight away. The implementation uses the same `Gestures` helper as
the till's floor map. The current contract is in
[design-system.md](../developers/design-system.md).

### A671. The floor plan editor's side panel: less text, nothing jumps

Owner decisions, 2026-10-14: Add tables and Add joined table sit above the form; the form keeps
its space empty while nothing is selected. Seats, one button showing and switching the current
Shape, and Moveable share one row of equal-height boxes. The subtitle, selection help sentence
and colour key go. The removed explanation of first-save and later-change timing belongs in help
mode (A582). Placement markers are squares: primary filled on the plan, outlined off it,
grey filled for a joined table's parts. Only the square changes placement; a placed table's name
selects it, and an unplaced name does nothing. A new joined table goes straight onto the plan.
Mockups: nothing selected and
a table selected. The latter's corner
handles belong to A672. (2026-10-16: A672 built those corner handles.) The current contract is in
[2026-11-29-departments-and-zones-design.md](../superpowers/specs/2026-11-29-departments-and-zones-design.md).


- **A guest count set in the Guests or Split a table window, or a party name typed in the Name
  window, replaces a count or name another till saved while the window was open, once this till
  has received that change: the last one saved wins, with no warning (A715, owner 2026-10-15;
  the Name window by the owner's answer, 2026-10-15).** Asked whether such a save should be
  refused so the waiter sees the other count first, the owner answered "(a) keep it — the last count
  saved wins", and gave the same answer, (a), for the Name window. The Name window's save sends the
  party revision this till holds (`onNameParty`, `apps/till/src/screens/table-bill-actions.ts`).
  2026-11-06, A803 4c:
  Split a table has no window of its own any more; both counts are set in its panel, beside the ticks.
- **Guests: the waiter changes the count at any time, joined tables add their counts, and only Split
  a table asks again (A713, owner 2026-10-15).** Owner's words: "add joined counts. the waiter should
  always be able to update the number of people sitting at a table. when they split, the waiter
  should update each table's seats as well", then, asked which split: "only splitting a table". So the
  order screen's Guests sets or clears a party's count (`PUT /api/parties/:id/guests`); when one
  party combines into another (Join, or Move guests onto a seated table) the survivor's count becomes
  the two added together, or none when either is unknown or the sum is over 999 (`combineParties`,
  `apps/server/src/table-actions.ts`); and Split a table opens a window asking each side's count
  before the split goes through. A bill split by item has no count of its own, so it prints no guests
  line. A bill moved to a free table still starts a party with no count; the waiter sets it with
  Guests. 2026-11-06, A803 4c: both counts are now set in Split a table's own panel, beside the
  ticks; there is no separate window.
- **An emptied name field says what it goes back to only as its placeholder (A665, owner
  2026-10-14: "leave it").** Owner 2026-10-14: the name windows show what an emptied field goes back
  to as the placeholder only; no hidden description for screen readers. The windows are the till's
  party Name window and the floor's Rename window (since A643, #1692, and A658, #1698); what a
  cleared field goes back to is the table list, or the group's normal name.
- **Back to saved place and a rename for today tell the kitchen only when an order lost a place
  (A606 and A650, owner 2026-10-14, overturning A581 part 2's default).** The owner ruled that a
  table sent back from a group a party sits at tells the kitchen (A606), and that a rename for
  today does too (A650 ruling 1). After finding a slip for Bar leaving a named group misleading,
  the owner ruled the same day on what counts (A650): a MOVED slip only when an order left one of
  its tables, a place name on its kitchen paper is no longer one of its places, or its dishes are
  on an order with another number (`kitchenToBeTold`, `apps/server/src/kitchen-ticket-moves.ts`). So
  Table 9 back to its saved place, ending the group of two named "García birthday", prints
  `From: García birthday` / `To: Counter 6, Table 9`; Bar back to its saved place inside a named
  group prints nothing, as the party keeps every table and the name; and an unnamed group of two
  ended the same way prints nothing
  ([plan](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/plans/2026-10-14-a650-moved-slips-design.md)). 2026-11-04, A803 4c: Split a
  table no longer tells bills that stay, by spec §3.7, except where a name on their paper has gone:
  a staying dish is told only when no name its paper printed is still one of its places (the owner's
  answer to the 4c plan's Question 3, choice B). A1771 PR 6 applies Back to every member of
  the current group. The examples above describe the earlier single-member Back. Returning Bar and
  Long table now restores the saved group name. The kitchen slip names both Long table and Bar
  when it previously knew the order as García birthday.
- **The table screen shows no "(was N)" (A650 question A, owner 2026-10-14: the default kept).** A
  party's bills stay named "Ana · Bill 1" with no order number; "(was 28)" shows where numbers
  already show, such as the Pass screen, because a waiter answering a kitchen call looks there
  ([plan](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/plans/2026-10-14-a650-moved-slips-design.md) §8).
- **The "needs clearing" window names the one table it clears (A581 part 3, coordinator decision,
  2026-10-14).** A table renamed for today reads "Window needs clearing"; a table in a group, named
  or not, keeps "Table Counter 4 needs clearing", never the group's name, because Mark cleared
  clears only that table (one `tableId`, one row on the server). Owner may overturn it.
- **A refusal not about the name stays in the Rename window (A638, owner 2026-10-14, overturning
  A581 part 4's decision to close the window).** "The tables have changed" or any other refusal shows
  at the window's foot and keeps what the waiter typed, so Save can be pressed again, as Split
  tables… does; a name in use or too long stays under the field. The window still
  closes when its table leaves the floor read, stops offering Rename or its group changes, and a
  refusal shown in it then moves to the floor (`renameShown` in
  `apps/till/src/screens/till-floor-table-dialogs.ts`, `rename` in
  `apps/till/src/screens/till-floor-layout-edits.ts`, and `willUpdate` in
  `apps/till/src/screens/till-floor-screen.ts`).
- **Saved joined tables use ordinary groups (owner Proposal 3, watcher 2026-11-11 17:12).**
  A saved big table starts as its real tables in one named group; Split tables and Join tables use
  the ordinary group paths. This supersedes A503's synthetic live parent and Reset table.
- **The floor plan editor's booked reason stays in the dashboard's own strings (owner,
  2026-10-10).** "Booked 12 Oct, 21:00" is worded in the dashboard's core strings, not the bookings
  module's, because the module code-message route takes no parameters.
- **A floor plan seat error keeps showing while the person types (owner, 2026-10-10).**
- **A taken-off table's place is kept only while the editor is open (A502, coordinator decision).** Pressed again, a
  table taken off the plan goes back to the same place for as long as the editor stays open on
  that zone; the place is not saved.
- **Shift+arrow keys resize the selected table on the editor's plan (A502, coordinator decision).** Only the
  selected table resizes, so only it carries the keys' description
  ([design-system.md](../developers/design-system.md)).
- **The floor plan editor's header runs Undo, Redo, Cancel, Save (A502, owner, 2026-10-11).**
  Cancel sits beside Save, after Undo and Redo, as the owner's mockup 1 puts it: an
  exception to Cancel on the left ([design-system.md](../developers/design-system.md)).
- **A turned table's size dots stay on its own sides (A548, owner, 2026-10-12).** At every angle the
  dots sit on the table's own sides, diagonal on a 30° table; only each dot's cursor follows the way
  it drags on screen.
- **A drag's cursor overrides the page's own cursor rules until release, short of the limits below
  (A642, owner 2026-10-14, overturning A580's limit that an element with a cursor rule of its own
  kept it).**
  A dragged size dot's arrow and row reordering's grabbing hand both go through one shared seam
  (`holdPageCursor` and `releasePageCursor`, `packages/ui/src/reorder-table.ts`). The first hold adds
  a style sheet that sets its cursor `!important` on every element to the document and to every
  open shadow root on the page at that moment; the last release takes it out of each again. A
  shadow root attached after the drag starts does not get the sheet: an element there with a cursor
  rule of its own keeps it unless that rule reads `--reorder-drag-cursor`. An element's own
  `!important` cursor rule can still win over the sheet.
- **Individual tables keep the later floor contract (A435 step 6, 2026-10-11).** Delete is a master
  draft edit with Undo until Save; today's release remains deferred. There is no table active flag
  or immediate table write route. Labels remain unique across the venue. Hierarchy Delete is
  separate and removes saved/today/reset state after refusing live work. Only terminal booking
  and delivery table pointers may release with copied labels; recorded fiscal, sale, receipt,
  order/line context and finished transfer facts stay. See the
  [reconciliation](https://github.com/clintongormley/waitron/blob/f2e5e9fb5976f4c5f63cf1143b9befa22fe2cd12/docs/superpowers/plans/2026-10-11-a435-6-tables-zones-departments-delete.md).

- **The old small floor-token work waited (owner, 2026-09-30, C82).** The owner said "wait on
  this" about its cramped labels, party names and chips. A429 slice 5 removes that map and its
  capacity-based sizing. On 2026-10-11 the surviving tray was looked at with `Terrace 123`,
  `The Fernández family`, six seats, twelve To serve and `1234.50`, in EN/ES, both themes,
  at 390 and 1280 px. Those captured tokens held their text and four-digit total; the two old
  layout entries are retired. Screenshots: `~/waitron-campaign/a429-5-shots/final-tray-crowded-*`.

- **Floor plans use two separate plans (A429, owner 2026-10-08).** The dashboard edits the master;
  the till works from today's copy. Service changes affect that copy. Table creation and renaming
  belong to the master editor; reserve tables supply today's spares. See
  [the design](https://github.com/clintongormley/waitron/blob/f2e5e9fb5976f4c5f63cf1143b9befa22fe2cd12/docs/superpowers/specs/2026-10-08-floor-plan-design.md) and
  [the plan](https://github.com/clintongormley/waitron/blob/f2e5e9fb5976f4c5f63cf1143b9befa22fe2cd12/docs/superpowers/plans/2026-10-08-floor-plan.md) for the approved decisions.

- **A presented bill moved to the counter keeps its recorded zone (A440, 2026-10-09, chosen in
  the branch's plan review, not an owner ruling).** A presented bill takes the new zone when it
  moves with its party, into another party or to a free table, but moving a bill to the counter
  re-zones only an open bill (`moveBill` in
  `apps/server/src/move-bill.ts`). A bill moved to the counter has no party, and with no delivery
  table the kitchen side (`orderWatchZones`, `apps/server/src/watch-zones.ts`) reads its recorded
  zone, as the till's zone limit does (`findOrderZones` via `apps/server/src/zone-access.ts`), so
  the two agree. Re-zoning a presented table bill into a counter zone whose orders are paid after
  sending (`ticket_then_pay`) would also let it be handed over before payment, as a counter order
  sent and unpaid is (`sentUnpaidCounterOrder`, `apps/server/src/working-order-counter.ts`).

- **Part of a weighed line stays refused (Task 11, owner 2026-09-30).** Part of a weighed line
  stays refused for a give-away or a discount (`adjustment.weighed_partial`); staff discount the
  whole line instead.
- **A measured line is one dish in Discount, Cancel and Pay for items (A1905, watcher,
  2026-12-07 23:01, Lane H's questions.md).** The till uses the way the dish was sold, including
  a whole-number measure such as ml. Cancel takes the entire remaining amount. The box applies
  the 30 September give-away and discount rule to whole-number measures too.

**What the till shows the NEXT operator when the previous one's request answers late; no
change (owner decision 2026-09-23; PR #536).** The ticket belongs to the TILL, not to the operator
who started it, so a late result shown on that device after a change of operator is right; the
payment belongs to the table, so no payment is lost.

- **Service, ordering and billing.**
  [Design](../superpowers/specs/2026-09-20-service-ordering-and-billing-design.md) (#693);
  [plan](https://github.com/clintongormley/waitron/blob/f2e5e9fb5976f4c5f63cf1143b9befa22fe2cd12/docs/superpowers/plans/2026-09-26-service-ordering-and-billing.md), eighteen tasks;
  Task 0's [bill payments design](../superpowers/specs/2026-09-26-bill-payments-design.md)
  (#698). Every task has landed: Task 1 #706, 2 #715, 3 #733, 4 #748, 5 #750, 6 #761, 7 #789,
  8 #806, 9 #814, 10 #908, 11 #916 (with lane B's B11a–B11g), 12 #923, 13 #903, 14 #721, 15 #956,
  16 #981, 17 #991. "Visit" is "party" everywhere since the table actions plan.

- **Task 10 (#908, the service dashboard's attention signals).** Defaults the branch chose (the
  long-wait, to-serve and bill-request choices were sent to the owner as an FYI, not overruled; kept by the watcher 2026-11-24, not asked again):
  - A bill request is cleared only when a PAYMENT leaves the party's family with nothing to pay;
    other ways of leaving nothing owed keep the request until staff press Cancel or Finish table
    closes the party. (2026-12-14: no longer only a payment; the callers of
    `clearBillRequestIfPaid` in `apps/server/src` list every way that clears it, among them an
    unpaid departure, a cancelled bill and, since A1950 PR 4a-i, paying or recording unpaid what a
    settled bill owes.)
  - Combining parties keeps the earlier pending bill request from either party and the receiving
    party's name, falling back to the absorbed party's name (owner decision, 2026-11-11 17:12).
  - The long-wait chip counts only dishes sent to the kitchen, not held ones.
  - The floor's to-serve, ready and long-wait figures include paid bills and the bills of
    parties merged in, so a venue that never records serving sees a paid table's dishes as
    waiting until Finish table.

- **Task 15 (#956, several payments on the till).** Open:
  - Giving money back after the invoice stays out of scope for `BillPaymentView` (bill payments
    design §6).

Owner decisions (2026-09-26), each in the spec where it applies:
- groups replace named courses, and who may release a held group stays a venue setting;
- a party record ties a party's orders and bills (joined tables and merged parties included) and
  keeps the table occupied until Finish table;
- a bill's invoice is issued when it is fully paid, several payments may come before it, and lines
  can still be split off after a contribution;
- discounts reduce the line, comps show at €0.00 with the original price, and weighed items take
  discounts to the nearest cent; _(2026-09-30, C90, #932: the receipt now prints the dish at its full
  price with the comp or discount on a line of its own beneath it.)_
- an item is credited to whoever owns the draft when it is submitted, and adjustment rates are
  measured against those credits.

Out of scope for this plan: guest access, inventory, seat and staff assignment, changing the floor
layout during service, screen plugins and Bizum.

- **Task 3 (#844, a table needs clearing, not its party). DECIDED (owner, 2026-09-29): keep the
  plan's P9** — a stale Mark cleared from a floor screen that had not refreshed is accepted, even
  when it frees a table a LATER party has left.

- **Two modifier-picker states, and how far each is actually out of reach** — a fact worth having
  before anyone writes a test claiming to cover them. An options label marked unavailable never
  reaches the picker at all: the served offer and the till's menu-state poll replace a default that
  is missing or names an unavailable label with the first available label in the published
  version's order, or with null (`effectiveDefaultLabelId`,
  `packages/menu/src/option-default.ts`; `withUnavailable`,
  `apps/till/src/state/menu-refresh.ts`), and the till filters unavailable labels out before the
  picker is given them (`sellableModifiers`, `apps/till/src/api/menu-api.ts`) — traced through the
  code, not run. An over-cap count is different: stepping cannot produce one, because `#step`
  clamps, but a REOPENED line is seeded straight from `initialSelections` with no clamp, so
  `#allSatisfied`'s `total <= entry.maxPicks` arm is reachable (run in the till's browser harness on
  2026-09-21: a picker seeded with 5 of one product on a list whose `maxPicks` is 2 renders a count
  of 5 and a disabled Add). The real-world shape is a parked line whose list had its cap reduced
  under it.

- **A profile switch or a zone move that commits while a till write is in flight does not stop
  that write** (found by the finish-branch run-it review, 2026-10-06; for the owner, not fixed
  on the branch). (i) A till write route checks the profile's action before its write
  transaction opens (most routes before reading the body, too), so the request writes under the old profile's
  actions: with a delayed request body, a switch to a profile without `take-orders` still
  saved the order, answered 200. Checking outside the write transaction predates W97 for the
  older checks: on `main`, `assertTakesCash` and `assertDeviceCapability` also run before the
  route's write transaction, and on `POST /api/pay` before the body read. (ii) The routes whose
  work runs in a helper that opens its own transaction call `gateZones`
  (`apps/server/src/zone-access.ts`) before that transaction — chosen in Task 4 to avoid a
  second turn in the write queue — so a zone moved to another department in between is still
  written: with a delayed order-update body, a zone moved to Deli still answered 200. **Owner
  decision (2026-10-06 ~23:50): accepted, not to be fixed** — a write already reaching the
  server when the switch or move commits is treated as having arrived first, so the checks stay
  outside the write transaction. A307 (#1319) checked what a zone move or profile switch decides from
  the state present when it commits. A zone move (`configureZone`,
  `packages/venue-service/src/operations.ts`) decides nothing from it. Ending the sessions a new
  profile does not admit, every one on a kitchen screen (A298), holds: the PIN sign-in re-checks
  the device and the person's admission inside its own transaction, and
  `apps/server/src/join-e2e.test.ts` pins a sign-in overtaken by a move and by the till's own
  switch. The refusal while a card payment is in progress did not hold: a payment could start
  after the switch committed. Now the provider's write of the `attempting` row refuses
  `device.profile_changed`, charging nothing, when the device is no longer on the profile the
  request was checked under (`insertAttempting`, `packages/payments/src/store.ts`; SumUp and
  Stripe terminal only). A bill reader payment refused this way is marked failed at once
  (`takeReaderBillPayment`, `apps/server/src/bill-reader-payment.ts`), so its amount is not held, and
  the till's next confirm sends a new request id, which the server checks under the device's
  new profile.

- **As built by W101 (departmental tab transfers, #1351):** Unsent counter edits and standalone
  table drafts are retained as read-only local copies for explicit review and dismissal, rather
  than silently lost or resubmitted. These copies remain in browser memory across sign-out;
  reloading the page loses them. Removing a sending direction prevents new requests and leaves
  existing pending intent actionable; it does not revoke requests already sent. Party-linked bills
  are refused before queuing, and again at acceptance, rather than moving shared table/group links.

**A section a diet filter empties keeps its place on the till (A297, #1317, owner 2026-10-06) — DONE.**
**Decided (owner, 2026-10-06):** such a section stays, faded and not openable, in the structure, as
a shortcut and inside an open section; if it is the section that is open, the till still says "Not
found" and shows home. A section left with nothing because every product in it was Inactive when
the menu was published or is published as not sold separately still leaves the structure, and a
shortcut to it draws an empty slot (`indexMenu`, `apps/till/src/widgets/menu-browser.ts`). A section
whose products are all sold out keeps its place, and its tile is not greyed; the products inside it
are.

### A737. Find a bill becomes a page listing finished sales

Owner decision, 2026-10-15: replace the one-box Find a bill dialog with a full page, opened from
☰, with Back to the counter (board 4). [Part 1 (#1778)](https://github.com/clintongormley/waitron/pull/1778) covers the page, lists and receipt printing; the
post-invoice Refund action belongs to Part 2. The approved page contract, with one list since
2026-11-27 (R2b-1 of the [Find a bill plan](../superpowers/plans/2026-11-27-o-r2-find-a-bill.md);
the [handheld design](../superpowers/specs/2026-11-26-till-handheld-redesign-design.md) §7.12:
finished sales only), is:

- **No tabs, and no list of every open order.** Above the sales, one strip counts the bills
  guests left without paying and the counter orders parked, presented, or paid and not handed over
  (since R2b-3); it opens a sheet listing them, and tapping one opens it where it can be paid or
  handed over. Refunds still under way sit in a strip of their own above it, whose sheet lists
  each with its reason. A seated table's bill is reached from its table.
- **The sales list** shows paid sales, full invoices and refunds, newest first, today by default.
  Each row shows the time, the table or name, how it was paid (card with its last four digits) and
  who took it, or a full invoice's customer, and the amount over the invoice number. Search reads
  invoice number, name, table and the card's last four digits. Tapping a row opens the receipt
  screen: the receipt under a top bar naming its number and the row's place, time and person, with
  Print again, Make it a full invoice and Refund. (2026-11-27, R2a of the
  [Find a bill plan](../superpowers/plans/2026-11-27-o-r2-find-a-bill.md): search also reads the
  order number and an amount, and `/api/transactions`'s `type` accepts `corrective`.)
- **One search box and a Days chip, not a table** (since R2b-2 of that plan; the handheld design
  §7.12 replaced the owner's earlier "same table as everywhere else"). The chip offers Today,
  Yesterday, This business day, Last 7 days, This month, From / To and Any date. Staff and Kind
  chips beside it (since R2b-3) pick one person's sales or one kind; there are no columns, sorting
  or Customise.
- **Paging** (owner: there could be thousands of rows, never all loaded into memory). The server
  does the search, filters and paging and answers one page (50 rows) plus the total count; **Show
  more** adds the next page, and coming back from a receipt reads the pages shown again.

**2026-10-16 — Part 2 extension.** Completed refund rows open a separate payment acknowledgment
with the original invoice reference, Reprint and access to the original invoice. Refund is offered
from the original invoice while supported money remains. The durable attempt and recovery contract
is in the [Part 2 plan](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/plans/2026-10-15-a737-post-invoice-refund.md).

### A pending card payment does not stop a bill moving (table actions plan P19)

A whole-bill move advances an open or presented bill's revision and carries its pending card
payment or refund (table actions plan P19, Task 7, #864). Since A1515-6, seating carries the
Counter order's saved set-menu prices, so the A1572 exception for seating no longer applies.
`apps/server/src/seat-paid-counter-order.test.ts` checks both a free table and an occupied table.

### Owner answers of 2026-10-17 (A774)

- **Where the till cannot know whether an area seats guests, the server's refusal is the backstop
  (owner, 2026-10-17; A691).** The floor offers every two-party join, though the server can refuse
  one whose party stands in an area whose service mode changed after it sat (`refuseUnseatable`,
  `apps/server/src/move-bill.ts`). While a counter-only till's first floor-area read waits or has
  failed, Move to table keeps free tables offered and leaves an unknown area to the server, as the
  order screen does.
- **A counter till is "Caja registradora" in Spanish, on the till and the dashboard alike (owner,
  2026-10-17).**
- **"Ready" and "Fired N min ago" on the table screen stay as built (owner, 2026-10-17).** They
  were the service plan's default (Task 5, #750).
- **A child extras row in the Tab drawer stays on its own indented, muted, smaller line (owner,
  2026-10-17)**, matching A738's approved order layout. (2026-11-01: the Tab drawer is gone since
  A803 slice 3; a child extras row is now drawn on its own muted, smaller line in `till-sent-orders`
  (`apps/till/src/widgets/sent-orders.ts`), and indented as well in the table screen's fallback list
  while `currentOrders` is null (`#sentFallback`, `apps/till/src/screens/till-table-order-screen.ts`).
  2026-11-28: till redesign PR 8a draws a sent dish's extras on the row's quiet second line, which
  the redesign spec gives a dish's options, [§4](../superpowers/specs/2026-11-26-till-handheld-redesign-design.md#4-the-order-screen).
  2026-12-12: the fallback list moved to `apps/till/src/screens/till-table-order-sent-view.ts`.)
- **Void works on every bill, split or not (owner, 2026-10-17, withdrawing the 2026-09-26 decision
  that a split check gets no Void).** It follows A758's cancel rules; the server already allows it.
- **A home-page shortcut whose target a newly read menu version lacks disappears with no notice
  (owner, 2026-10-17: accepted).** The till says "Not found" (menus spec §9) only when a newly read
  version drops the section it has open.
- **Design §1's "the migration deletes switched-off reasons" was not done (2026-10-20, A758-2)**,
  because no data-migration code is written before go-live (CLAUDE.md §3). A venue holding a
  switched-off reason gets it back as a reason; one whose switched-off reason shares a name with
  another reason fails that migration on the unique name index, and is reset.
- **The meal list places each step by its named start, with no dragging; a step not done five minutes after it is due gets an amber outline; colours are fixed by kind, with no colour choice per venue (owner, 2026-11-14 21:09, relayed by the watcher; A1526).** The design's words: "The three accepted choices are placement by named start without dragging, an amber outline five minutes after a step is due, and fixed colours by kind with no per-venue picker." _2026-11-28: superseded by A1650, which removes service steps and the meal list ([design](../superpowers/specs/2026-11-28-a1650-table-warnings-design.md))._
- **Dishes are not moved, and bills not merged, between an eaten-here order and a takeaway one (`order.dining_differs`): lines follow their order, so a move would quietly change a sent line's VAT rate. A whole bill may move, or be handed over, to another table, counter or department, and keeps its way, eaten here or taken away, even into a department set the other way; nothing asks for a takeaway rate on the move (owner, 2026-11-14, A1522: "Keep the refusal"; owner, 2026-11-24, A1564, relayed by the watcher).**
- **A takeaway order moved to a table stays takeaway, whatever the department (owner, 2026-11-14, A1522: "Stays Take away"; the offered alternative, becoming eaten here on arrival, was not taken).**
- **Seated tables, and the calm and tint table-state colours, keep the old blue rather than the new brand teal (owner, 2026-11-19, in conversation; the new brand, #3840).** The design's words: "The builder check measured the teal as almost as dark as the green of a "ready" table, close enough in hue that staff could confuse "seated" and "ready" at a glance."

### A436 — a kitchen display with someone signed in, logged out only after a long idle time

2026-12-04: the owner reversed this ("Remove cook sign-in", asked with the history above).
A1848 removed cook sign-in, the kitchen auto-logout and the cook's name on moved dishes; see the
[A1849 spec](../superpowers/specs/2026-12-04-a1849-device-profiles-redesign-design.md#a1848--kitchen-screens-nobody-signs-in).
The record below is what A436 decided.

- **Owner, 2026-10-08, answering decisions 4 and 5 of the
  [A366 slice 5 plan](https://github.com/clintongormley/waitron/blob/f2e5e9fb5976f4c5f63cf1143b9befa22fe2cd12/docs/superpowers/plans/2026-10-08-a366-slice-5-monitors.md):** "kitchen
  displays can have a login, but i would not expect them to log off automatically, or at least
  only after an extended logout time (eg 30 minutes)". With nobody signed in, the device is the one
  acting; with someone signed in, that person is recorded.

The station shows who moved a dish when a cook is signed in. The pass and the other kitchen
actions use their existing attribution. A kitchen profile starts with no automatic sign-out.
The manager can set an idle timeout on the profile.

## A737–A740: the counter till redesigned (owner, 2026-10-15)

2026-10-20: the Counter cleanup has a current [UI contract](../superpowers/specs/2026-11-26-till-handheld-redesign-design.md).
Custom items are built (A1564); A739 remains
separate. The dated source record below
describes the earlier starting point.

2026-10-17: A740 implements device zones and period-scoped menu memory. The remaining Counter
redesign is A738–A739. The dated design and campaign-order notes below retain their original scope.

2026-10-16: A182 part 2 replaces the authored screens described in this design's source snapshot
with [fixed device screens](../superpowers/specs/2026-12-01-a1761-pos-device-design.md). Start A738–A740
from those mounts; the earlier canvas paths below remain part of the original design record.

Owner, 2026-10-15, decided over screenshots of the Santet till and four rounds of mock-ups. The
boards were:
1 the counter screen, 2 the windows opened from the order, 3 paying, 4 Find a bill, 5 zones on a
device. Where a board and this text differ, this text wins. This is A182 part 1 for the counter
till (the handheld, kitchen screen and pass are not covered). **A182 part 2, retiring canvases,
runs first** (owner, 2026-10-08), and it was not in any lane's queue on 2026-10-15. A738 also
waits on A668's data shape (allergen icons, cereal and nut kinds, the product info window); A668's
spec was awaiting the owner's review on 2026-10-15.

2026-10-16: the revised campaign order puts the separate A737 Part 1 page
([#1778](https://github.com/clintongormley/waitron/pull/1778)) before canvas retirement.
A738–A740 still follow canvas retirement; A737 Part 2 keeps the post-invoice Refund work.

What the code does today, read on 2026-10-15 (read, not run), so the entries below can be checked
against it: the Counter/Floor header buttons are canvas tabs (`apps/till/src/widgets/tab-shell.ts`);
Kitchen, Pass and My schedule follow the profile's `show-station`, `show-expo` and `show-schedule`;
Find a bill, Allergens and Equipment always show. "Refresh menus" re-sends the zone choice
(`apps/till/src/screens/till-counter-screen.ts`), while `MenuStatePoll` already checks every 15 s
(`apps/till/src/state/menu-state-poll.ts`). A line's Note opens an inline field that closes only
when Note is pressed again (`apps/till/src/widgets/basket.ts`). "Make at…" picks the preparation
station and shows only with two or more stations. "Modifiers" under a line was the button that opened
the modifier picker (`apps/till/src/widgets/modifier-picker.ts`), not a heading (2026-11-29, TILL-REDESIGN-ORDER-MENU 11b: removed; a row's Options opens the full-screen panel). After every sale
the till shows the receipt on screen (`#showTicket`, `apps/till/src/till-app.ts`), which pushes New
order off a short screen.

2026-11-29, A1649. The information button beside a line opens its details. A screen reader calls
the button **Options** followed by the dish name (`apps/till/src/widgets/basket.ts`).

### A738. The counter screen: fewer distractions

2026-10-20: the executable cleanup is described in the current
[Counter contract](../superpowers/specs/2026-11-26-till-handheld-redesign-design.md) and
[implementation plan](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/plans/2026-10-19-a738-counter-cleanup.md). The original boards
and dated requirements below remain as a design record. Later owner amendments preserve the
optional name and order number on Park, replacing the generated timestamp name described below.
A739 remains open. (2026-11-30: the custom-item residual is built, A1564.)

Board 1 is the target; board 2 the windows.

- **Top bar:** Counter, Floor | Held, Waiting, Transfers, Pass | operator name, ☰. Held and
  Waiting become tabs with counts (today they are lists under the menu); Waiting flashes while it
  holds an order. Everything else moves into ☰ for good, not only when the bar runs out of room as
  A395 does today: Find a bill, My schedule, Profile (two or more profiles), Language, Settings
  (Equipment; Zones on this device, A740), Log out. Allergens is deleted (A668 already deletes the
  screen). **Kitchen never shows on a till** (owner: it belongs to the kitchen device), except under
  ☰ → Testing on Demo and Preparation installs, which the owner needs for now.
- **A status bar under the top bar:** the service period ("Open · until 02:00", tapping it opens
  today's keep-open window, replacing the "Keep Open open later" button), the zone, and the
  printer's state. **2026-10-24, A789 slice 2:** there is no period keep-open window any more; the
  service period is plain status text, and the zone's keep-open stays on its own button.
  **2026-11-28, A1626 PR 2:** the zone extension control is retired too.
- **Gone from the screen:** Refresh menus, the zone dropdown (A740), the Vegan/Vegetarian/No
  meat/No fish buttons, Make at…, the Modifiers and Note buttons on each line, "As served",
  "Allergens not fully reviewed" (A668 drops it), Approve/Decline (A739), Full invoice and
  "Receipt: <language>" (A739), and the on-screen receipt after a sale (A739).
- **Filter**, a button beside the search box like the dashboard tables' Filters, showing how many
  are on: "Only show dishes that are" (Vegan, Vegetarian, No meat, No fish: include) and "Hide
  dishes that contain" (the 14 allergens: exclude). Gluten and Nuts open a second step, All or the
  kinds A668 records (wheat, barley…; almonds, walnuts…), so a guest allergic only to walnuts still
  sees the almond dishes. A dish whose nuts are recorded without their kind counts as containing
  every kind.
- **The order:** each line one row (name, allergen icons after it, − n +, price, ⓘ, ×). Its extras
  and its note are their own indented lines under it, each with its quantity, price and ×, and
  every amount in the order lines up in one column (owner). Adding a product scrolls the order to
  it (nothing scrolls today). The order sits on white with a heavier divider so it reads apart from
  the menu. A dashed "+ Custom item" tile sits in the menu grid.
- **The line window** (board 2a) opens from ⓘ, a long press on the line, or a double click with a
  mouse. It is **today's modifiers window, reused** (owner; 2026-11-29, TILL-REDESIGN-ORDER-MENU 11b: replaced by the full-screen dish options panel, redesign §4 and §14.4), with the line's quantity, its extras
  lists (choose-one as radio buttons, choose-several with − n + per item inside the item's and the
  list's limits, as the picker does now), plus two sections added: the dish's allergens and diets,
  and its note or "+ Add a note". A sent line shows its extras and note read-only. Tapping a note
  line in the order opens the same window.
- **Product info** (board 2b) opens **only on a long press** of a product button (owner,
  2026-10-15; with a mouse, holding the button down): description, allergens and diets, Close and
  Add to order. A tap anywhere on the button adds the dish, and there is no double click on it.
  This is A668's till slice (its spec, _Owner answers on the till_). On 2026-11-24 the owner
  [removed the product button's nutrition mark](../superpowers/specs/2026-11-24-device-home-page-design.md#tiles-on-the-till-and-in-the-dashboard).
- **Hold** opens a small window asking for a name (optional; empty names the order "Held 14:32")
  instead of today's inline field.
- **Custom item** (board 2d): name, price, VAT rate (required, the invoice needs it) and where to
  send it (nowhere, or a station). Nothing like it exists today; the nearest is a weighed item. It
  likely needs its own permission, since a typed price is a way to under-charge. **Open:** whether
  it needs a product behind it for reports and the invoice line. _2026-11-30: built as A1564: the
  rate is asked only on a takeaway order, and a hidden product stands behind each line
  ([design](../superpowers/specs/2026-11-21-counter-custom-item-design.md))._

**Added 2026-10-16 (owner):**

- **The table-order screen gets the same clean-up**: no Vegan/Vegetarian/No meat/No fish buttons
  (the Filter replaces them), the status bar instead of "Keep Open open later", and no "Where the
  rules send it" dropdown on each line. **2026-10-24, A789 slice 2:** the period's "Keep open" is
  gone; the zone's "Keep {zone} open later" stays on its own button. **2026-11-28, A1626 PR 2:**
  Calendar is where you change hours for the day.
- **Held and Waiting: tapping an order shows its items** (name, quantity, extras, note), and
  tapping again closes it, so staff can check it before Retrieve. Its buttons act at once and do
  not open the row.
- **No empty "Modifiers" heading** on a line with no modifiers chosen (seen on Bravas de Casa).
- **How a later addition is grouped and sent moved to A773** (owner, 2026-10-16). That design
  replaces the later-addition choice and the first order's four buttons on the table-order screen.
  So A738's table-order clean-up leaves the draft bar to A773.
  [Spec](../superpowers/specs/2026-10-16-a773-courses-and-groups-design.md)

### A739. Paying: Hold · Pay, and one payment window

**2026-11-11 software completion:** the watcher closed the software item at 17:20
following Receipt Email (#2840, `e0fa9c300f7aa43178404461efd3d5e498328650`).
The remaining physical printer, reader and inbox checks are in the existing
[real-box session](printers.md#bundle-one-session-at-the-real-box-printers-paper-tax-qr-the-drawer),
with no new prerequisite for A840/A842/A848. The following records the decisions;
the [current payment-flow plan](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-10-a739-current-payment-flow.md)
remains a historical implementation reference.

_2026-11-29: A556 is deleted and Waitron issues no F3; a full invoice for a past receipt is [its plan](../superpowers/plans/2026-11-28-full-invoice-for-a-receipt.md)._

**2026-10-27 approved update (owner, about 02:01/02:05/02:12 CET).**
Read the [authoritative addendum](../superpowers/specs/2026-10-22-a739-owner-payment-and-receipt-flow.md).
Plan and build are approved; the driver executes inline after E/A948 #2122 lands, preserving F1
in every environment. (19 November 2026: None was removed by ADVISER-NO-NONE; closing the window now
prints the receipt unless an original was emailed or sent to an A4 printer.) Dismissed Receipt / Full invoice / None means None, without pending work,
recovery item, timer or zone fallback. Each reader's “Prints its own slip” setting
defaults false: true excludes Waitron slips; false offers Print card slip initially unticked.
No provider printing control or hardware qualification gate. Cash/manual card have no Waitron slip.
Keep Park · Pay, all four amount modes/journeys, next tender after each part, the settling edit's
own choice, separate Print/Email and table closure, A790/A796 equipment scope and A582 payment help.
Issued F1 delivery stays available; F2-to-F3 replacement stays with A556, with receipt/reprint
options retained. No protected fiscal/guard changes beyond the named 21 October slip-copy EXPECTED
addition. This publishes the plan and updated static boards; product/runtime acceptance remains.
**All earlier notes and body below remain verbatim history; conflicting open questions and
no-rebuild/native-control/pending-choice/F1-off proposals are superseded.**

**2026-11-19 pointer (the owner's answers of 19 November).** "Cash/manual card have no Waitron
slip" above and "No cash slips" below no longer hold: a payment slip, for any method, prints once,
only when the payer asks through **Print payment slip**, and is never reprinted from the till; a
lost one is reprinted from the dashboard's Print Queue. No slip shows a remaining balance.

**2026-10-27 precedence.** The [current amendment](../superpowers/specs/2026-10-22-a739-owner-payment-and-receipt-flow.md)
and eight four-case boards (removed from the repository on 2026-11-02) supersede conflicting history
below. The owner's 2026-10-26 ~07:00 YES requires an initially unticked native-reader checkbox;
ticking requests the reader's own slip. Effective native control needs proved adapter and hardware
behaviour. The SumUp/Stripe boundary probes did not forward print intent; physical paper is
unverified. The target checkbox stays disabled with an explanation. The new capability fallback
question recommends that boundary, no Waitron duplicate for own-paper/unknown readers, and an
initially off Waitron checkbox for known no-paper readers. The fallback and the cash slips
below are replaced by the owner's answers of 19 and 20 November: a payment slip prints only when asked
for, through **Print payment slip**. The pending document choice below is settled by the owner's words of
19 November: "the receipt/invoice is required, the payment slip is not".

No cash slips; all four journeys, amount modes, recovery and separate table closure stay. After a
part, show the remaining amount and next tender; after settlement/issuance or a settling edit,
show Receipt / Full invoice / None with separate Print and Email. The edit owns its new choice.
Durable Document choice pending, recoverable by authorized staff through even a closed bill/sale,
with no timer or zone delivery, is a separate unapproved proposal. Alternatives are an answer
required before leaving or a five-minute zone fallback; no option is approved. Money/issuance
recovery stays separate. Complete revision approval is another open question. Keep G5's eligible
card slips and manual-card exclusion, A790/A796 settings and separate A556/A948/Q17/Q5(d) fiscal
work; public F1/F3 stays gated. No rebuild before agreement; no new landing gate or build plan.
All earlier body bytes below remain historical.

2026-10-22 proposed revision, awaiting owner decision: timing A after settlement versus timing B
on Finish, with six-case static mockups.
The settling edit owns a new receipt decision; partial-slip choice needs an explicit replacement.
All implementation and acceptance work remains open. The historical design below is retained.

2026-10-20: the owner’s 2026-10-18 copy amendment replaces Hold with Park, so the target
bottom row is **Park · Pay**. The earlier board and wording below remain a dated design record.

Board 3 is the target. The order's bottom row becomes **Hold · Pay**.

- **Pay opens one window.** Its top row says how much: An amount | Split equally | Items | Whole
  bill, with Whole bill chosen and on the right (owner, earlier; the owner's last message listed it
  first, so confirm the order when building). Under it, "To pay now", then the devices line and the
  receipt, the same whichever way is chosen, then **Cash** and **Card**. Cash asks for the cash
  handed over with quick amounts and shows the change; Card waits on the reader. The cost, accepted:
  a quick cash sale is one tap longer.
- **Paying part of a counter order is new.** Today the counter takes one payment for everything
  still owed (`apps/till/src/widgets/tender-pay.ts`), and the bill payments design said partial payment
  at the counter was not asked for (`docs/superpowers/specs/2026-09-26-bill-payments-design.md` §9).
  Tables already have Items, An amount and Split equally (`apps/till/src/widgets/bill-pay-dialog.ts`);
  the counter takes the same path. What is printed follows that design: a payment that leaves
  something to pay prints nothing of Waitron's (the reader prints its slip) and the window says
  "Receipt: printed when the bill is fully paid"; the last payment issues one receipt for the whole
  bill. Separate receipts need the bill split into two bills first. Asesor Q27 is still open.
- **The receipt choices are on this window** (owner): Print, Email or None; the language (replaces
  the "Receipt: Catalan" button); the printer; and "Full invoice (customer's name and NIF)". They
  are chosen before paying because once paid the sale is filed as a simplified invoice: a full
  invoice afterwards is a replacement (F3), which nothing issues today and asesor Q5(d) has not
  answered. (2026-11-30: no F3; a full invoice afterwards is a credit and a full invoice, made with
  Find a bill's **Make it a full invoice**.) While full invoices are switched off (A741), the Full invoice box is not offered.
- **The reader and the printer:** one line, "💳 Bar reader · 🖨 Bar printer", with **Change**
  (the two dropdowns), **Scan** (the camera; one button for both, the QR sticker says what it is on)
  and **NFC** (with the Pay window open, tapping a device's tag switches to it without opening
  anything). With only one of each, the line just names them. The choice is remembered on the
  device. One printer takes both the receipt and Waitron's card slip (`payment_slip` role,
  `apps/server/src/payment-slip-print.ts`; printed for readers that print nothing), since both go
  to the same guest. **To check before building:** which browsers let a page read NFC; the
  belief, unchecked, is Chrome on Android only.
- **The simulator asks at Card:** on Demo and Preparation installs, Card opens "Test card payment:
  Declined / Approved"; today's Approve/Decline toggle on the screen goes.
- **A739a's outcome panel is separate from this payment-window redesign.** The owner reproduced
  a completed decline offering Keep waiting, which returned to a spinner with no request behind
  it (2026-10-16). The approved panel uses Retry and Cancel, explains a refusal or no answer,
  and shows recognised provider reasons in English and Spanish. The owner-defined lost, stolen
  and pickup cases show a staff-only keep-card instruction without Retry. The current simulator
  toggle stays until A739. [Provider evidence and reproduction](../research/2026-10-16-card-reader-failure-reasons.md).
- **Keep the card panel tied to its order.** A767 stores the outcome and Retry's reader and
  tip by order id. Moving the panel into the payment window must preserve that link:
  switching orders hides it, returning restores it, and a Retry control from the previous order
  cannot start a payment on the replacement. Browser cases: `till-app.test.ts`, “A767 card outcome”.
- **No receipt screen after paying** (owner). The counter goes straight to a new order; a strip
  "✓ Paid €30.00 · receipt printed · Reprint" stays until the next product goes in, with the change
  in large type after cash.
- **Parked, not part of this:** A742.

At a table, A803 slice 3 (#2360) left the wide screen's pay controls (Cash, Card, the pay ways,
the bill's Full invoice and receipt language) in the foot under the totals; this window puts them
behind one Pay button, as a handheld already has (its D16, Owner question 7).

### A740. Zones on a device

2026-11-12: fk1 folds zone policies into `floor_zones`; see the current [department and zone service settings](../developers/conventions-data.md#department-and-zone-service-settings) and [permanent hierarchy deletion](../developers/conventions-data.md#permanent-hierarchy-deletion).

2026-11-18: dv6 moves the profile's ordering department, starting zone and zone list onto
`device_profiles`. The two profile scope tables named in the October inventory below are retired.

Board 5. Read on 2026-10-15: a zone's menus, prices, trading name and default menu all come from
its **department** (`zonePeriodMembership`, `packages/venue-service/src/operations.ts`), so every
zone of a department shows the same menus at the same prices. What a zone sets itself: its sale
policy (pay first or after, collection numbers, receipt printing; `zone_sale_policies`), its
kitchen routing (`routing_cells` by zone), and the zone the order records. The device profile
already holds a zone list and a starting zone (`device_profile_service_access`,
`device_profile_zones`). Floor plans hold only table zones, which today's zone dropdown leaves out.

- **The zone dropdown on the counter screen goes.** Counter is a plain tab when the device keeps
  one counter zone, and a list ("Counter: Bar ▾") when it keeps several; switching is refused while
  the order has lines, as today.
- **Floor** shows only when the device keeps a table zone; its floor plans are a row of pills under
  the bar, none with one plan.
- **☰ → Settings → Zones on this device:** which of the zones the profile allows this device shows,
  and which it opens first. A manager who wants to look at the floor plans now and then turns one on
  here (owner: a till is set once and rarely changed).
- **Which menu shows first is not a setting** (owner, after a per-zone menu setting was drawn and
  dropped): at the start of each service period a zone opens on that period's menu, as the
  department's timetable decides today (`resolveDefaultMenu`,
  `packages/venue-service/src/menu-timetable.ts`); within the period the till remembers the last
  menu looked at in each zone on this device. Example: Lunch starts, the Bar counter shows the Lunch
  menu, the bartender switches to Drinks, it stays on Drinks until Afternoon starts at 16:00.
- **Added 2026-10-16 (owner):** Floor's pills today include the Counter zone, which has no floor
  plan (`buildZoneTabs` takes every zone, `till-floor-screen.ts`); only table zones belong there.
  List and the ⋮ menu sit on their own row above the pills; they move onto the pills' row.


## A773. Courses, groups and the pass

**A773-2**, firing and the pass: its [reviewed implementation plan](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/plans/2026-10-19-a773-2-firing-and-pass.md)
was cut into PR B (B1–B4 by a [slice plan](https://github.com/clintongormley/waitron/blob/9faf8661ebd08545d96518b1d7d09305dcdd654c/docs/superpowers/plans/2026-11-01-a773-2b-requested-release.md);
B4 into B4a and B4b by its task plan),
PR C ([task plan](https://github.com/clintongormley/waitron/blob/9faf8661ebd08545d96518b1d7d09305dcdd654c/docs/superpowers/plans/2026-11-03-a773-2c-pass-coverage.md)) and PR D
([task plan](https://github.com/clintongormley/waitron/blob/9faf8661ebd08545d96518b1d7d09305dcdd654c/docs/superpowers/plans/2026-11-04-a773-2d-tickets-and-retirement.md)). B3
([task plan](https://github.com/clintongormley/waitron/blob/9faf8661ebd08545d96518b1d7d09305dcdd654c/docs/superpowers/plans/2026-11-02-a773-2b3-pass-release.md)) built the pass's board
reads (`GET /api/device/pass-board`, `GET /api/device/pass-monitor-board`) and its Fire
(`POST /api/device/pass-screen/release`), which gives a card's waiting dishes to their stations
once, and the HOLD paper corrections for dishes waiting for the pass. B4a put the pass, the pass
monitor and the till's own Pass on that board (`apps/till/src/screens/till-pass-screen.ts`, the
till's every-station view on `GET /api/expo/board`) and retired the old pass reads. B4b put held
cards under a Held heading at the bottom of the station's Waiting and the pass's To fire by default,
made every kitchen column a choice in Columns, gave the waiter's table screen "at the pass", and
added a pass's choice to show or hide other stations' dishes (per profile and per device, migration
0073). Old nonempty stamps remain in regression fixtures, outside the till's
public contracts.

**The owner's answers (2026-11-02)** to the nine questions B3 asked (B3's plan, "Owner
questions"): the Spanish copy sheet is approved as written, and B4 may land once its words match
it. A dish the pass already released and a waiter then edits goes to its station at once. A dish
waiting for the pass counts towards the floor's "waiting long" mark, measured from when the waiter
asked for it against its station's limits (B3's D65). The adjustments report calls a cancelled
waiting dish "Unsent". A cook's "rest of the order" keeps "(on hold)" for another station's
waiting dish. A table's first food the pass is asked to cook is its «Nuevo pedido» / New order, so
an all-held first send does not use it up (B3's D57). The release ticket shows the allergy answer
as it was when the dish was asked for, followed by an ALLERGY CHANGED slip if the answer has
changed since. A side at a closed
station is still sent there by the pass's Fire, as a waiter's fire does. A dish that waits for
the pass and was served in full no longer blocks recording an unpaid departure (B2's D41: keep as
built); its refusal's words are on the copy sheet.

**An edit that adds an extra at a waiting station.** If the dish's own station fires at once
(Grill) while the extra's waits for the pass (Fryer), an edit adding onion rings to a burger
already sent prints no `+1 × RINGS` on Fryer's HOLD paper; the pass's release ticket lists
them when it fires. Today's code gives Fryer nothing on this path either. Adding it means a new
read after `fireLines` and reordering slips on a shared printer (B3's plan, "Review answers (H4)",
Minor 3, option (c)).

A773-1 ([plan](https://github.com/clintongormley/waitron/blob/eca67e9dcd4b89ccc3aecb0bdb946eda5f8a4aba/docs/superpowers/plans/2026-10-16-a773-1-unsent-list.md)) built the Sent/New order and, under
the [ownership design](../superpowers/specs/2026-10-17-a773-one-editor-design.md), per-bill
ownership; that design governs the landed ownership behavior. The physical dragging trial remains a
separate backlog entry; partial serving is now on the open sent row (Serve 1 / Serve {N}). A803 owns its pass/station presentation tail.

What A797 leaves for the pass (slices 9 and 9b): `apps/till/src/state/kitchen-columns.ts` is the
Columns store to reuse, and a key missing from a stored layout returns to its default place, not
the end (A797 plan, slice 9 D3 and D15). `apps/till/src/widgets/kitchen-columns-dialog.ts` is the
Columns window: it takes a layout and a map of column names and sends `column-move`,
`column-show` and `close`, so the pass can list its own columns in it, and a pass adds an Other stations' dishes section
(`otherStations`). Every column may be hidden and Columns stays in each
board's header row. A key added to `STATION_COLUMNS` must also be drawn and named by
`stationColumnNames`, or "the station registers only columns the board draws" in
`apps/till/src/widgets/station-queue.test.ts` fails.

What A797 leaves for the pass (slice 9c): Overview on the pass calls `overviewRows` from
`apps/till/src/state/kitchen-overview.ts` with its own `OverviewDish`es and builds no second
aggregator (A797 plan, slice 9c D1). Its `OverviewFact` needs `unitName` and `soldInEach`, or a
dish sold by weight counts by its weight rather than as one. Once station dishes carry a
requested phase, `overviewDishes` counts them as held. With Waiting and Held shown apart (five
columns) a kitchen board needs 1148 px at standard text (`columnsFit`), a kitchen display's viewport
about 1228 px; the default layout keeps held cards inside Waiting, so a 1024 px display keeps its
columns. The kitchen's tabs keep
the layout's order and hidden columns but not collapse, which the pass's narrow list keeps (slice 9c D9).


## A550. Till booking warnings when changing the layout or seating guests

Warn on the till before applying a layout or seating guests. Name the booking's assigned table and
start time so staff can separate a live join in time. The assigned tables stay in Bookings (owner,
29 November 2026). [Plan](../superpowers/plans/2026-11-29-till-floor-5h-booking-warnings.md).

## A803. Bills and tables: one portion per order line, one bill switcher, one picker

**A803. Bills and tables: one portion per order line, one bill switcher, one picker (owner,
2026-10-18).** Owner-approved design; A773-1 has landed. Slice 1, portions and current
ticket/receipt grouping, has landed. What it leaves open is A1195 and A1217 under
_Modules, data and code health_. Slice 2, named bills that keep their number at the table, has
landed. Slice 3, one bill switcher with + New bill, one ⋮ menu and no
main bill, has landed (#2360); it leaves open A1261. Slice
4a, one dish picker behind the ⋮'s **Move dishes…** in place of Split by item and Transfer items,
has landed (#2372); it leaves open A1292–A1294. Slice 4b, waiting dishes that leave with their own copy of the course, has landed (#2454). Slice 4c, Split a table through the same picker with any whole bills and single
dishes in one panel, has landed. Remaining: pre-bills through A446, not
scheduled for the foreseeable future (owner, 2026-11-17). One payment pays one bill. Station modes, pass naming and grouped cross-bill
firing no longer wait for A773-2; the seams a cross-bill ticket changes are in the A803 plan's
"A773-2 PR D handoff" paragraph. New Spanish wording requires approval
during implementation. Each new seating starts at Bill 1
(owner, 2026-10-19); bills staying at their table retain their numbers.
[Spec](../superpowers/specs/2026-10-18-a803-bills-and-tables-design.md);
[plan](../superpowers/plans/2026-10-19-a803-bills-and-tables.md).

## A1261. A full invoice for a bill already paid, from the table's ⋮

**A1261. A full invoice for a bill already paid, from the table's ⋮ (left open by A803 slice 3,
Owner question 2, #2360).** As built, the ⋮ offers Full invoice only for a bill still to pay and
not yet invoiced; for a paid bill it needs an invoice that replaces the paid ticket, which
Refund (A802) does not issue. Since TILL-REDESIGN-FISCAL PR 6 (2026-11-30), **Make it a full invoice** on a past receipt in Find a bill issues one (a credit for the receipt and a full invoice); offer the same flow from the ⋮ for a paid bill. If the owner instead picks "show it
quiet and explain on tap", that needs a new sentence in English and Spanish first.

## Till and handheld redesign, passes 1 and 2: the floor, the order, the menu and payment (TILL-REDESIGN-1)

**Till and handheld redesign, passes 1 and 2: the floor, the order, the menu and payment
(TILL-REDESIGN-1).** Design decided with the owner on 26 November 2026, one picture at a time; pass
1's write-up approved the same day and built by lanes F, D and I. Pass 2 (the evening of 26
November) designs the floor (no tabs: a bar at the bottom with a zone dropdown for table and counter
zones, the map showing each table's job, a list of jobs, seating with bookings, joining and moving
tables on the floor, ☰, the kitchen screens) and changes parts of pass 1 (§3, §4, §6, §7, §8 say
"(pass 2)"). Phone first, layout by screen width, one order screen
for counter and tables, full-screen panels instead of dialogs, a guest-facing bill with a tip
question. The bill picker shows the current bill’s position beside its amount and uses the
shared sheet on narrow screens. Tables has the zone chooser, Map/List and ☰ at the bottom at
every width. Counter has the same zone chooser and ☰ there.
The zone and More sheets dock against that bar on a phone. On a wider window they open as
panels by their buttons. Pending work appears in More. Your name opens You. This device opens its
settings, and Bills and cash opens a second layer when it holds several actions. The zone chooser opens today's layout
actions for the selected room.
When the box stops answering, Tables shows the last map or list and its read time. Table actions
and layout changes wait for a fresh answer.
While you're working, More shows when your shift started, with the clock actions below your name.
The table order has its own Tables button and shows the table name above the guests and party
name. The table name opens the shared action sheet with Finish table at the end.
The order shows the allergy warning only for recorded allergies. Select unsent dishes individually
or by course to remove them. Unfold a new dish to edit its portions individually. Fold it to move
the whole group. Identical portions regroup when you move them back into the same course.
Hold a table in Map or List and release to see its summary and jobs, open its order or seat a
party.
Choose a colour for deliveries on their way. A delivery-only table has no colour of its own: strong
blue on Map (“Order not sent”), the same blue on its row's edge in List.
The ⋮ beside the bill picker opens the current bill's actions. Merge bills and Move this bill
open with Back above the list of choices.
Table Pay uses the
[shared panels and payment controls](../developers/design-system.md#full-screen-panels-and-payment-controls).
Pay on a table's whole bill, printed or not, with nothing paid or held first shows the guest
their bill. When tips are on and the device takes card tips, the guest can leave a 5, 10
or 15% tip, or type the total they want to pay, the tip being what is above the bill, charged once
with the card; Pay's tip line offers Remove tip while a tip shows.
On Split equally, and on the dishes a guest pays for on Items, each guest is asked the same on their
own share, which opens with their part of any tip chosen on the whole bill.
After Charge, Table and Counter Pay and Pay for a presented bill show the sent amount, reader
and elapsed time. Use **Cancel payment** from that screen on SumUp and Stripe Terminal readers.
After a confirmed payment settles the bill, **Paid** shows that payment and the document’s
delivery. From there you can open delivery controls, pay the named next bill or return to the
table. After **An amount** on a table bill, **Paid** shows what was taken and the bill's remaining
balance. **Pay the rest** opens **Whole bill** for that bill.
Find a bill and the other signed-in Till drill screens use the same two-layer **More** as
Tables and Counter. On a handheld, the table shortcuts sit beside More in Find a bill.
The Tables zone chooser opens selected Counter zones on tills and handhelds, and opens the
device's kitchen boards. Counter shows the zone’s ready, sent and parked orders beside
**New order**. On a till that starts on Tables, **New sale** on Paid returns to that Counter's
overview. A handheld keeps the shared zone chooser on Counter.
Counter orders use the table ticket's dish rows and action bar. Their ⋮ offers **Full invoice**,
also available from **Pay**. Counter and wide Table orders show receipt-printer status when it is
unknown, unconfigured or unavailable.
Demo bar seats have their own table zone and the dashboard offers floor plans for table zones.
In a table zone set to pay first, **Pay and send** saves the round and sends it to the kitchen
when it is paid. **+ New bill** starts another round at the same seat.
On a narrow Tables screen, List groups the room's collection jobs by station, names dishes and offers
Collected for all fully ready dishes at the table, with Undo. In All zones, List brings those jobs
from the device’s table zones together.
A narrow till with Counter can open a queue from its ready count.
Receiving desks can open incoming transfers from Tables and the Counter queue. **More → Transfers**
handles sending, outgoing history and withdrawal. The transfer's table picker stays
([decision](#decisions-and-deliberate-limits), owner, 2026-12-01).
The table order marks dishes whose kitchen ticket has yet to print. When it has a time, the Fire
reminder sits above its held course.
New dishes on the table order sit under headings named after their course, each with a pill
saying whether Send sends it now or holds it. Courses set to Hold wait for earlier dishes to be
served in every round. Courses set to **Fire now, any time**, such as Drinks in the Spanish demo,
go straight to their station and do not delay held courses or their reminders. Tap a new course’s
pill to choose when it sends, or drag its heading to change the order for firing the held courses.
**Move** offers **+ New course**. A new dish is
dragged to another course by its grip, or onto the Remove area that replaces the foot while
dragging. The order scrolls near the visible edges, and **+ New course** appears at the end of
the list during the drag. The dragged dish stays inside the order list’s sides. A held sent group’s
title follows the drag and a dashed line shows where the group will land. Removing a new dish
offers Undo for 5 seconds. Holding a new dish
selects it: the header reads "N selected" with Cancel, and the foot offers Remove, Move and
Send these now.
The Tables map fills its space, fits the whole room, and pages between table zones with a swipe
or Left and Right. On a wide screen, All zones shows the room maps beside one list of
jobs from every room. On a narrow one it opens on the maps when any room has tables placed, and
**List** shows the jobs.
Counter To do, order, menu, table-move and bill action panels, and
Send and move allergy prompts remain.
Table and Counter Pay show the
checked amount and receipt questions, start the reader from **Charge**, record a separate-machine
payment from **Card** when that is the only card option, and open cash entry from **Cash**, which
is filled when cash is the only permitted tender.
Refund on a phone separates the details from the choice of payment. The result shows what went
back and returns to the receipt or Find a bill. Find a bill’s waiting strip still needs card
refunds that have no open correction (PAY-3).
The seating screen opens the order with its menu for a walk-in or a booking. **Jobs** offers
**Move the booking** when its table is still taken at the booking time. **Take off** offers the
same picker when a booking today keeps a table on the plan (§9.6).
[Spec](../superpowers/specs/2026-11-26-till-handheld-redesign-design.md)
· [Build plan](../superpowers/plans/2026-11-26-till-handheld-redesign-pass-1.md).
Pass 3's third part (27 November; §7.14): the working-time record stores daily approvals and
the Hours reads carry the status for each finished day. The till's **To approve** list shows both
versions of a disputed day. In the dashboard's **To approve** list,
managers can approve the displayed finished days together, edit a whole day for the worker to
review, and settle a dispute in favour of the worker's time or send another edit. On the till,
workers send their requests to managers. Managers can open **To approve** from **More** on
their own till to review requests and disputes, send a whole-day edit to the worker or approve
the displayed finished days. Staff can close the drawer in two steps and open the clock-out
confirmation from the saved close.

## Small files in the till, after the device screens redesign (SPLIT-TILL-APP-REST, lane F)

**Small files in the till, after the device screens redesign (SPLIT-TILL-APP-REST, lane F).** Owner, 24
November 2026: "i can wait until the review, but i don't want this task to be forgotten. after the
redesign we should reach a happy state with small files, so anything left that is big should be
refactored". The trial was #4261 (95 of `till-app.ts`'s about 26,000 lines in about 81 minutes).
On 2 December the watcher asked to move one whole screen flow at a time, keeping its data, actions
and display together and leaving space under the file-size caps. The Waiting list kitchen note
was the last timing trial. Size each subsequent move to open within three hours.
[Waiting list extraction plan](../superpowers/plans/2026-12-03-f-split-till-waiting-note.md),
[station choices extraction plan](../superpowers/plans/2026-12-03-f-split-till-station-choices.md),
[table allergy extraction plan](../superpowers/plans/2026-12-03-f-split-till-table-allergy.md),
[held-order move extraction plan](../superpowers/plans/2026-12-03-f-split-till-held-order-move.md),
[staff-time extraction plan](../superpowers/plans/2026-12-03-f-split-till-own-time.md),
[document delivery extraction plan](../superpowers/plans/2026-12-03-f-split-till-document-delivery.md),
[device dialogs, drawer opening and table note extraction plan](../superpowers/plans/2026-12-03-f-split-till-device-settings.md),
[Table Order styles extraction plan](../superpowers/plans/2026-12-04-f-split-till-table-order-styles.md),
[Counter kitchen-note extraction plan](../superpowers/plans/2026-12-04-f-split-till-counter-kitchen-note.md),
[Floor and Till shell styles extraction plan](../superpowers/plans/2026-12-04-f-split-till-floor-shell-styles.md),
[Kitchen Station board extraction plan](../superpowers/plans/2026-12-04-f-split-till-station-board.md),
[working-order extraction plan](../superpowers/plans/2026-12-04-f-split-till-working-order.md),
[draft-sync extraction plan](../superpowers/plans/2026-12-04-f-split-till-draft-sync.md),
[Counter list refresh extraction plan](../superpowers/plans/2026-12-04-f-split-till-counter-list-refresh.md),
[equipment and NFC extraction plan](../superpowers/plans/2026-12-04-f-split-till-device-equipment.md),
[Counter and Table menu refresh extraction plan](../superpowers/plans/2026-12-04-f-split-till-menu-offers.md),
[joined-table split extraction plan](../superpowers/plans/2026-12-04-f-split-till-table-split.md),
[table-opening extraction plan](../superpowers/plans/2026-12-04-f-split-till-table-opening.md),
[table-service and item cancellation extraction plan](../superpowers/plans/2026-12-05-f-split-till-table-service.md),
[table draft Send and sent-dish Change extraction plan](../superpowers/plans/2026-12-05-f-split-till-table-draft-send.md),
[Counter and Table adjustments extraction plan](../superpowers/plans/2026-12-05-f-split-till-adjustments.md),
[Finish table extraction plan](../superpowers/plans/2026-12-05-f-split-till-finish-table.md),
[Left unpaid, Cancel with credit and Print the bill extraction plan](../superpowers/plans/2026-12-05-f-split-till-unpaid-departure.md),
[Table and bill actions extraction plan](../superpowers/plans/2026-12-05-f-split-till-bill-movement.md),
[Counter tender stylesheet extraction plan](../superpowers/plans/2026-12-06-f-split-till-tender-styles.md),
[Counter basket adjustment controls extraction plan](../superpowers/plans/2026-12-06-f-split-till-basket-adjustments.md),
[Till component stylesheet extraction plan](../superpowers/plans/2026-12-06-f-split-till-modifier-picker-styles.md),
[Floor List cards and Till shell menus extraction plan](../superpowers/plans/2026-12-06-f-split-till-floor-list-shell-layout.md),
[dish row and editor template extraction plan](../superpowers/plans/2026-12-06-f-split-till-dish-editors.md),
[Floor map and Table Order panel extraction plan](../superpowers/plans/2026-12-06-f-split-till-floor-order-panels.md),
[Floor layout edits extraction plan](../superpowers/plans/2026-12-06-f-split-till-floor-layout-edits.md),
[Sent dish actions extraction plan](../superpowers/plans/2026-12-06-f-split-till-sent-dishes.md),
[dish options and extras calculations extraction plan](../superpowers/plans/2026-12-08-f-split-till-modifier-selections.md),
[Tender Pay weighing and dish options extraction plan](../superpowers/plans/2026-12-08-f-split-till-tender-views.md),
[Tender Pay card and Hold extraction plan](../superpowers/plans/2026-12-08-f-split-till-tender-card.md),
[Defer payment extraction plan](../superpowers/plans/2026-12-08-f-split-till-deferred-close.md),
[Counter Place and Hold extraction plan](../superpowers/plans/2026-12-08-f-split-till-counter-placement.md),
[invoice details and receipt-language extraction plan](../superpowers/plans/2026-12-10-f-split-till-document-choices.md),
[Tables reads and open draft extraction plan](../superpowers/plans/2026-12-10-f-split-till-floor-reads.md),
[Table Order picker extraction plan](../superpowers/plans/2026-12-10-f-split-till-order-pickers.md),
[Table Order confirmation and draft take-over extraction plan](../superpowers/plans/2026-12-11-f-split-till-service-dialogs.md),
[Table Order draft dishes extraction plan](../superpowers/plans/2026-12-11-f-split-till-draft-dishes.md),
[Table Order action window extraction plan](../superpowers/plans/2026-12-11-f-split-till-action-window.md),
[Floor table dialogs and refusal sentences extraction plan](../superpowers/plans/2026-12-12-f-split-floor-table-dialogs.md),
[Floor zone calculation extraction plan](../superpowers/plans/2026-12-12-f-split-floor-zones.md),
[Table Order payment amounts and naming windows extraction plan](../superpowers/plans/2026-12-12-f-split-table-order-pay-summary.md),
[Table Order Sent view and bill documents extraction plan](../superpowers/plans/2026-12-12-f-split-table-order-sent-print.md),
[Table Order bill menu, notices, set-menu display and first read extraction plan](../superpowers/plans/2026-12-12-f-split-table-order-bill-actions.md),
[Table Order Menu pane and draft panels extraction plan](../superpowers/plans/2026-12-12-f-split-table-order-menu.md),
[shared Counter and Table Order dish browser plan](../superpowers/plans/2026-12-12-f-split-shared-order-menu-binding.md),
[Table Order panes and bottom bar plan](../superpowers/plans/2026-12-12-f-split-table-order-layout.md),
[Table Order dish lookups and labels plan](../superpowers/plans/2026-12-14-f-split-table-order-lines.md),
[live device zones plan](../superpowers/plans/2026-12-14-f-split-till-device-zones.md),
[department transfers plan](../superpowers/plans/2026-12-14-f-split-till-department-transfers.md),
[Table Order top bar and bill navigation plan](../superpowers/plans/2026-12-15-f-split-table-order-top-bar.md),
[held Counter orders and dining switches plan](../superpowers/plans/2026-12-15-f-split-held-counter-orders.md),
[table order reads plan](../superpowers/plans/2026-12-15-f-split-table-reads.md),
[Table Order draft controls plan](../superpowers/plans/2026-12-15-f-split-table-draft-controls.md),
[Find a bill receipt and Give back plan](../superpowers/plans/2026-12-15-f-split-found-opening.md),
[bill payment results plan](../superpowers/plans/2026-12-15-f-split-till-62.md),
[bill refunds plan](../superpowers/plans/2026-12-16-f-split-till-63.md),
[whole table payments plan](../superpowers/plans/2026-12-16-f-split-till-64.md),
[box connection plan](../superpowers/plans/2026-12-16-f-split-till-65.md),
[Pay checks plan](../superpowers/plans/2026-12-16-f-split-till-66.md), and
[station choices and late orders plan](../superpowers/plans/2026-12-16-f-split-till-67.md).

The Floor map, today’s layout edits and the Table Order draft templates have their
own files. Split a table and Move dishes each keep their selection, live re-reads and
confirmation code beside their panel templates. The Sent dish actions and Change dish window share a file. The dish
options picker’s selection calculations and Tender Pay’s weighing, card and Hold flows have their
own files. Defer payment, Counter Place and Hold, invoice details and receipt language each have
their own file. Tables reads and the open table’s draft now have separate files. The Table Order’s
Not served and Fire confirmations share a file, and Take over draft has its own.
New order’s draft dishes, routing warnings, Send and Undo share a file. A separate file
handles draft changes, selection, dragging and Move to.
Table Order’s action window holds the draft and draws the table and bill action steps.
Table Order’s payment amounts and Pay entry share a file. Its naming and guest-count windows
have their own file. The Sent list has its own file. Bill documents include the bill menu
and Finish refusal. The top bar handles the table menu, bill switcher, selection count and
next round. Bill switching and handheld table shortcuts share a file.
The Reprint action sits with the kitchen notice. The set-menu display and first-read timer
have moved out of the screen.
The Menu pane has its own file. The kitchen note and round controls sit with the draft panels.
Counter and Table Order share the dish browser binding. Table Order keeps pane changes with
menu scrolling and measures the bottom bar in the file that draws it.
Table Order keeps dish lookups and labels together in one file.
The Floor now fits within 1,000 lines. Its table dialogs, refusal sentences and zone calculation
each have their own file.
Device Settings now handles live zone changes, zone choices waiting on an open order, and the zone Retry buttons.
Department transfers now keep the queue, local copies and list refreshes together.
Held and Waiting orders share one loader. Table and Counter dining changes share a separate file.
One reader refreshes the open table’s lines, groups and bills. Allergy refresh and draft Send
recovery still fetch groups and current orders directly. The app still chooses the bill to show.
Find a bill keeps receipt opening, Give back and the return to search together.
Bill payment results now have their own file. The app still reads the settled receipt and shows Paid.
Bill refund approval, retries and acknowledgment now sit beside the refund window.
Whole table payments and opening Pay from Find a bill share a file. The app still draws Pay.
The [box connection](../superpowers/plans/2026-12-16-f-split-till-65.md) handles live updates, switching boxes and Reload.
Pay’s amount checks, previews and refusals share a file. The app still sends and retries payments.

The Sent list and both dish pickers use the same Table Order line lookups.
The basket, Till shell, dish options picker, Tender Pay and Floor screen now fit within 1,000 lines.
The Till app, Table Order screen and Bill pay dialog still exceed 1,000 lines. The
[file-size limits](../../scripts/product-file-size-limits.json) list their caps.

## Check the till above a tablet's own keyboard again (left open by A1563, typing on the till with a keyboard, #3986)

**Check the till above a tablet's own keyboard again (left open by A1563, typing on the till
with a keyboard, #3986).** On 21 November the owner's Oppo phone passed, and so did the Pixel
tablet in portrait. In landscape the tablet kept the page full height under its keyboard, so a
window's buttons sat under it. Windows now fit in the part of the page left visible (#3986), and
on 22 November the tablet showed it for the station note and the table name. Find a bill's
search was left at or under the keyboard's edge; a field on a page now moves to the top of the
visible part, with room below the page to scroll into. That was checked only by setting the
keyboard's measurements by hand in a desktop browser, which draws no keyboard. The owner opens the
bill name window and Find a bill's search on the tablet in landscape, and a search on a table's
order or the Counter at till width (till redesign 12c holds the Counter as 12b holds a table's
order, and while less than 480 px shows and no staff notice is drawn above it, the Counter covers
the venue's logo, never the mode line above it), where the dish added shows
above Pay and Send (where too little room is left, a table's bill controls, or the Counter's
ticket bar and total, scroll up with the rows)
and the menu goes back when the keyboard closes, even if they scrolled it, unless another menu,
section or set menu is open by then (till redesign 12b holds the two columns to the part the
keyboard leaves). Safari is untested: there is
no Apple device. In the same landscape check, with no keyboard, the owner looks at whether the
Counter's order still shows only a sliver one line high, as on 21 November (A1565), and on a
till at 1024 × 768 with text at 130%. In headless Chromium with 12 dishes the Counter shows 7
whole rows at 1280 × 640 and 9 at 1024 × 768 with text at 130% since 12c, but showed 6 and 8
before it (2026-12-02, the 12c review's probe, on a till), so that fixture does not reproduce
what the owner saw.
