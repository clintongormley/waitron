# A1945: Find a bill's collection window pays through Pay (one Pay button)

**Re-planned 8 Dec 2026, late evening, for the owner's two answers.** 21:12: "open pay's screen,
the back label can just be "Back"". 21:14: "don't we just have a single Pay button which links to
the standard pay window with the three choices? so we don't have all the choices on the find a bill
screen" (lane L `questions.md`, "WATCHER 2026-12-08 21:12" and "21:14"). The window loses its Cash
/ Card on the terminal row and its terminal fields, and gets one button that opens Pay. This
replaces the version cleared at 18:19 (changes 1–4) and capped at 19:02 (about 350 test lines):
its box test and client change stay, the window's own reader is dropped, and the reader send is
reshaped (see "Dropped from the earlier plan").

Watcher cleared 22:47 with changes (a)–(f), folded here (lane L `questions.md`, "WATCHER 2026-12-08
22:47").

**11 Dec 2026, for the owner's answers of 10 Dec** (lane L `archive/questions-to-2026-12-10.md`,
"OWNER ANSWER — #5670"): where this plan says Pay "offers only Charge" after an unanswered card,
Pay now shows Cash and Other card machine greyed (a tap sends nothing and says the payment could
not be confirmed), labels the reader button **Check again** (`bill_pay.recheck`), and shows **Check card payments /
sign in** at once. The Counter's card outcome gains one new string, `card.payment_unconfirmed`, for
a box's `pending` answer. Later on 11 Dec the owner had **Check card payments / sign in** removed
wherever **Check again** shows ("the button below says \"check again\". that means we can delete the
link"); a device whose profile takes no card on a reader, so Pay shows no **Check again**, keeps it.
The watcher extended that the same night to the payment confirmation the Counter and the part-payment
window show (12 Dec 00:45).

**12 Dec 2026, for the owner's answer of 11:58** ("don't link to the dashboard. either add "or ask a
manager to finalise the payment in the dashboard." or add the ability to do so to the handheld in
find a bill, and link to that"): the till no longer draws **Check card payments / sign in** anywhere.
Once the box answers **Check again** without settling the payment, Pay, Find a bill's Pay and that
confirmation add "Check again, or ask a manager to finalise the payment in the dashboard."; Pay on a
device that cannot press **Check again** adds "Ask a manager to finalise the payment in the
dashboard." A2023 builds the till's own step.
Opening Pay on such a bill also asks the box whether the payment has ended, and
brings Pay to what the bill owes now before every way to pay comes back.
When that, or a declined card or an unreachable card network on Pay, brings another amount, Pay's red
line also says "The bill changed while you were paying."; when opening Find a bill's Pay finds another
amount, Pay closes and the bill's window says it instead. When the bill read again is back at its table,
the part payment that opens in place of Pay and the window says it, after the reader's own line when
the reader answered the card, unless that part payment already shows a refusal.

Status: plan, cleared by the watcher on 8 Dec 22:47. PR 1 (Task 3 with Task 2's machine-id field)
is built on `feat/a1945-1-other-card-machine`. Tasks 1 and 4a and the rest of Task 2 may be built
now; Tasks 4b and 5 wait for the owner's answer on the drawings (§1). Lane L. Owner's "yes" to the
feature, 8 Dec 11:43 (`~/waitron-campaign-shared/desk/done/20261208-1112-l-collection-window-reader.md`).

**Outcome:** a guest comes back to pay the €52.00 a Left-unpaid bill still owes. Staff open it in
Find a bill and press **Pay €52.00**. The till's usual Pay screen opens for that bill, with its
usual three ways to pay: the connected reader (Charge), Cash and Other card machine. Pay's own Paid
and declined screens follow.

Every `file:line` below was read on main `32e487f641`. "Read" means the code was read, not run;
nothing was run but searches.

## 1. Current design

| Screen | Frames | Approved | Set aside |
| --- | --- | --- | --- |
| The window, paying the bill | `~/waitron-campaign-shared/mockups/2026-12-08-collection-reader/proposed/` `P0-window`, `P0-counter` | **Not yet approved by the owner**: drawn to the owner's 21:12 and 21:14 answers (desk `done/20261208-2108-b-a1957-1-reader-where.md`, `…-2-three-buttons.md`) and named in DESIGN.md's Current drawings by `32e487f641` (#5635, 8 Dec 22:16); the pictures themselves wait at desk `open/20261208-2210-b-a1957-one-pay-look.md` | The window's Cash / Card on the terminal row and its terminal fields in A1914's R1, R1-es and R6 |
| Pay opened from the window; no reader ready; declined; Cash; Other card machine | the same folder: `P1-pay`, `P2-no-reader`, `P5-declined`, `P6-pay-cash`, `P7-pay-other-card` (P7 drawn to the Payment entry's `till/bd`) | as above: not yet approved | — |
| At the reader; Paid | the same folder: `C3-at-reader`, `C4-paid` | as above: not yet approved (the entry names them) | — |
| The rest of the window (three tiles, Back to results) | A1914's R1, R1-es, R6 (`mockups/2026-12-07-a1914-reopen-left-unpaid/`) | 7 Dec 19:15 and 21:48; tile words 21:47 (DESIGN.md Current drawings, #5621, `e6ca241e7a`) | R1's tile hints |
| Pay's screens in general | DESIGN.md "Payment": `till/` `q` 1, `r`, `k` 2–4, `bd` | 26 Nov | `k` 1 |

**What waits for the owner (watcher, 22:47, change a).** Tasks 1, 2, 3 and 4a are built now:
they draw nothing that the #5635 pictures decide, beyond Pay's shared Other card machine screen,
which the redesign spec already set (D2). Tasks 4b (the window's one button) and 5 (guide, backlog,
pictures as built) wait for the owner's answer at desk `b-a1957-one-pay-look`.

Also set aside: every option A frame (`A1`–`A6`), option C's `C0`, `C1`, `C2`, `C5`, `C6` (back
label "Find a bill", `wrapBack`), and the earlier plan's Task 0 (three states of a reader inside
the window). Each picture is in English and Spanish, light and dark, at 390 px; side by side in
`compare/09`–`12`. Each P frame's component and props are in that folder's `README-shots.md`
(rows `P0-window` to `P7-pay-other-card`, lines 97–103).

## 2. Pieces used

| On screen | Shared piece (file) |
| --- | --- |
| The window | `till-find-bill-dialog` on `wt-dialog` (`apps/till/src/widgets/find-bill-dialog.ts:411-428`) |
| Bill number, table, "€52.00 owed" | the window's summary (`find-bill-dialog.ts:478-482`); money by `formatMoney` (`:406`), DESIGN.md Formats → Money; "S/101" as the box sends it, Formats → Invoice and document numbers |
| Full invoice instead, Defer payment, Reopen bill | `wt-choice-tile size="row"` (`find-bill-dialog.ts:486-527`), unchanged (10 Dec, review fix: Defer payment and Reopen bill are greyed while Pay offers only Charge on the bill) |
| Back to results, **Pay €52.00**, the red line | `wt-form-actions` with `error` and `stacked` (`find-bill-dialog.ts:530-561`), DESIGN.md Patterns → Button row and Refusal line; words `find_bill.back` and `bill_pay.amount_pay`, "Pay {amount}" / "Cobrar {amount}" (`apps/till/src/i18n/strings.ts:2466`, `:5538`), an existing string |
| Pay's screen: Back, "Pay", "S/101", To pay €52.00, the device button | `till-presented-pay-dialog` → `quietPay` (`presented-pay-dialog.ts:475-566`; `quiet-pay.ts:191`); back is `action.back` when no table name is given (`presented-pay-dialog.ts:483`); device button and sheet `payDeviceSheet` (`:486`; `pay-device-sheet.ts:37`), DESIGN.md Patterns → Top bar |
| Charge, Cash, Other card machine | `quietTenderActions` (`presented-pay-dialog.ts:541-563`; `quiet-pay.ts:277`) |
| No reader ready (P2) | `heldForEquipment`, `payNeedsReader`, the sheet opening by itself (`presented-pay-dialog.ts:305-308`, `:323-325`; `state/pay-equipment.ts`) |
| Cash (P6) | Pay's `CashPayHost` cash screen (`presented-pay-dialog.ts:450-473`; `cash-pay.ts`) |
| Other card machine (P7) | `otherCardPay` (`widgets/other-card-pay.ts:79`), the screen Table and Counter Pay already open (`bill-pay-dialog.ts:2322-2368`); the venue's machines and the last one this phone used (`bill-pay-dialog.ts:1628-1631`; `state/local-storage.ts:11`) |
| At the reader, Cancel payment (C3) | `cardWaitingView` and `readerStopControl` (`presented-pay-dialog.ts:431-439`; `card-waiting.ts:50`, `:161`) |
| Declined (P5) | Pay's red line through `refusalText` (`pay-refusal.ts:54`) and Try again (`presented-pay-dialog.ts:544`) |
| A payment sent with no answer | Pay's locked view with Confirm payment (`presented-pay-dialog.ts:587-638`) |
| Paid (C4) | the Paid screen the window's Cash ends on today: `#showTicket(…, settlementForTicket("counter", …))` (`till-app.ts:6103`; `state/paid-settlement.ts:13-25`), with the reader's name as Pay passes it (`till-app.ts:11714-11717`) |

No new shared piece, string or format. (Watcher, 10 Dec 03:57: one new string,
`find_bill.reader_unanswered`.) One shared piece gains a user: `otherCardPay` moves into
`till-presented-pay-dialog` (Task 3); its entry in `docs/developers/shared-pieces.md` and
`design-system.md` gets the new user in the same PR.

## 3. Decisions this plan makes

- **D1. "Pay" is `till-presented-pay-dialog`.** Every P frame was taken from it (`README-shots.md:99-103`).
  Find a bill already opens the other Pay, `till-bill-pay-dialog`, for a part-paid printed table
  bill (`till-app.ts:5481-5495`). That Pay draws more than P1 does: way choices, a tip line and the
  earlier payments (`bill-pay-dialog.ts:1319-1390`). And opened as Find a bill opens it, it is not
  the full-screen view (`quietPayOf`, `state/table-pay-quote.ts:56-58`).
- **D2. Pay's Other card machine becomes the shared screen for every user of this Pay.** P7 is
  drawn to `bd` (P7 itself is not yet approved, §1); `bd`, approved 26 Nov, shows the venue's
  machines. Today this Pay draws the older
  typed-name form (`presented-pay-dialog.ts:488-506`), and so does the order screen's Pay for an
  unprinted presented bill (`screens/till-table-order-screen.ts:3600`). Changing it only when Pay
  opens from Find a bill would draw one screen two ways, which lane rule 5 forbids. This finishes
  two of the three places named on the last line of the backlog's TILL-REDESIGN-1 entry
  (`docs/backlog.md:480-481`). That line then keeps only "ordinary Counter payments".
  The owner already decided this: the redesign spec, approved 26 Nov,
  `docs/superpowers/specs/2026-11-26-till-handheld-redesign-design.md` §7.9 (line 415), says "The
  list replaces today's typed machine name and the "Card taken on" question a venue with SumUp
  sees."
- **D3. Pay opens over the window on the window's own browser step**, as the window's Cash
  screen does today (it opens in place, `find-bill-dialog.ts:337-345`, with no navigation call).
  Pay's Back closes Pay and shows the window again.
  (13 Dec 2026, A1945 on A2029's window steps: Pay now takes a window step of its own above the window's entry, as decision 7
  of `docs/superpowers/specs/2026-12-01-till-browser-back-design.md` gives every dialog; the browser's
  Back closes Pay first and keeps the window; from Cash, Other card machine or the demo reader it
  first returns to Pay's choices, as Escape does.)
- **D4. A reader payment with no answer is handled as Pay handles it, not as the window's
  payments are.** Pay marks the bill (`#unknownCardOutcome`, `till-app.ts:11685`, `:11690`), and
  the client keeps the submission so the next Charge resends it (`client.ts:609-619`, `:684-685`).
  It does not go into `#unansweredWholePayments`. Two reasons. Pay's locked view can show only cash
  or an Other card machine payment (`presented-pay-dialog.ts:597`). And `#onFindBillPay` resends
  the stored payment whichever button is pressed (`till-app.ts:6045`), so pressing Cash would
  resend the card. This changes the watcher's 18:19 change 2; see §9, point 1.

## 4. What is there today (read)

- **The window** (`find-bill-dialog.ts`) offers cash and a hand-keyed card (`#methods()`,
  `:239-245`, from `takesCash` and `takesManualCard`, `:135-136`). Cash opens Pay's cash screen
  inside the window (`:337-345`, `:382-401`). Card shows "Terminal operation number (optional)"
  (`:602-616`) and the card machine fields (`:617-625`, `outside-card.ts:28-67`). The window keeps
  a draft of these (`:61-65`, `:214-228`). Collect sends `find-bill-pay` with a `Tender`
  (`#collect()`, `:354-380`).
- **The app** catches it at `till-app.ts:14687` and handles it in `#onFindBillPay`
  (`:6019-6126`): the hold check (`:6022-6026`), the edit and invoice details (`:6058-6094`), the
  record of payments sent with no answer (`:6095-6098`), the send through `#sendWholePayment` →
  `collectOrder` (`:5990-6017`; `client.ts:529-541`), then Paid (`:6100-6104`) and the list
  refresh (`:6125`).
- **Pay for a presented bill** is opened only from the order screen's Pay, for a placed bill with
  no invoice number (`till-table-order-screen.ts:3600-3601` → `#onPayPresented`,
  `till-app.ts:11557-11566`). Its state, `presentedPaying`, is valid only while that bill is the
  open tab (`#presentedNow`, `:11544-11553`). It is drawn from `partyBills` (`#renderPresentedPaying`,
  `:7725-7777`). Cash and Other card machine go through `PresentedTender`
  (`state/presented-tender.ts:44-52`) → `#payWholeTab` → the same `#sendWholePayment` →
  `collectOrder` (`till-app.ts:11455`, `:11486-11499`). The reader goes through
  `#payPresentedOnReader` (`:11635-11753`) → `#withReaderPayment` (`:1222-1237`) →
  `#payDirectReader` (`:2793-2840`) → `api.pay({ lines: [] })` (`client.ts:366-461`).
- **The box route**, `POST /api/working-orders/:id/payments` (`apps/server/src/bill-payments-api.ts:449-590`),
  takes all three. It checks the device's right to that kind of payment (`:460-467`). Cash and
  hand-keyed card go to `takeBillPayment` (`:560-575`); the reader goes to `takeReaderBillPayment`
  (`:576-588`).
- **Drawer:** a hand-keyed card queues a `card_slip` drawer job and cash a `bill_payment` one
  (`bill-payments.ts:854`, `:856`). A reader card queues none: on capture it writes only the
  drawer's record of the payment (`bill-payment-settlement.ts:688`).
- **Fiscal:** leaving unpaid already filed the invoice (`unpaid-departure.ts:95`, `:123`). A
  payment that covers the bill settles that sale (`settleIssuedOrder`,
  `bill-payment-settlement.ts:366-373`) and queues its receipt (`:375`). I read no record being
  filed on this path. The reader path always runs `issueAdvanceIfOwed`
  (`bill-payment-settlement.ts:691`). The cash and hand-keyed path runs it only when no invoice
  came back (`bill-payments.ts:869`).
- **`till-app.ts` size:** 15,334 lines of its 15,363 cap (`scripts/product-file-size-limits.json:34`),
  so 29 lines are left.

## 5. What is lost: the window's card fields compared with Pay's Other card machine

Traced both ways, by reading.

- **The window:** the fields (`find-bill-dialog.ts:602-625`) → the tender (`:369-377`, via
  `outsideCardValues`, `outside-card.ts:14-26`) → `collectOrder` → `#collectWholeBill`, which copies
  the fields into the request (`client.ts:550-554`) → `#payWholeBill` (`:572-716`) → the route reads
  them (`bill-payments-api.ts:198-220`; server `outside-card.ts:12-33`) → `takeBillPayment` stores
  them with `recordManualCardPayment` (`bill-payments.ts:838-853`; `packages/payments/src/manual.ts:46-66`)
  and prints the operation number and machine on the slip (`bill-payments.ts:882-883`).
- **Pay's Other card machine after Task 3** (the shared screen) builds `externalRef` plus either
  `otherCardMachineId` or, when the venue lists no machines, only where the money went
  (`bill-pay-dialog.ts:2310-2320`). It reaches the same route; the route accepts the machine id only
  for a hand-keyed card, never alongside a typed machine (`bill-payments-api.ts:205-216`). The box
  turns the id into the machine's saved name and destination (server `outside-card.ts:52-67`;
  `bill-payments.ts:838-841`) and stores them in the same columns.
- **Pay's Other card machine today** (the older typed form, `presented-pay-dialog.ts:386-401`,
  `:488-506`) sends exactly the window's three fields (`presented-tender.ts:44-52`). Without Task 3,
  nothing at all would be lost. Both changes below come from the shared screen, the choice A1861
  already made for Table and Counter Pay (frame `bd`). Both were decided by the owner in the
  redesign spec, `docs/superpowers/specs/2026-11-26-till-handheld-redesign-design.md` §7.9
  (line 415): "The list replaces today's typed machine name and the "Card taken on" question a
  venue with SumUp sees."

| What is recorded | The window today | Pay's Other card machine (shared screen) | Same or lost |
| --- | --- | --- | --- |
| Operation number | typed (`find-bill-dialog.ts:602-616`), sent as `externalRef` (`:372`), stored (`bill-payments.ts:849`) and on the slip (`:882`) | typed (`bill-pay-dialog.ts:2314-2317`), the same field | Same |
| Which machine | any name, typed (`outside-card.ts:56-65`), stored as typed (`bill-payments.ts:840`, `:850`) | picked from the venue's machines; the box stores that machine's saved name (server `outside-card.ts:58`, `:64`) | Same place it is stored, but **a name that is not on the venue's list can no longer be recorded**, and **with no machines listed, no machine name is recorded** (`bill-pay-dialog.ts:2318`) |
| Which account received it (SumUp or another bank) | with SumUp connected, staff choose "Card taken on" (`outside-card.ts:36-53`; SumUp unless changed, `:18-21`); otherwise "other" | taken from the machine's saved "pays into", and SumUp only while SumUp is connected (server `outside-card.ts:60-65`); with no machines listed, SumUp if connected, else other (`bill-pay-dialog.ts:2318` → `outside-card.ts:18-21`) | Same place it is stored, but **staff no longer choose it payment by payment**: with SumUp connected and no machines listed, a payment taken on another bank's machine is recorded as SumUp |
| Amount | what the bill still owes (`find-bill-dialog.ts:371`), sent as `applied` (`client.ts:559`, `:664`) | the amount Pay was given, which is the same still-owed figure (Task 4a) | Same |
| Drawer job | `card_slip` (`bill-payments.ts:854`) | the same route | Same |
| Tip | none | none (this Pay asks for no tip) | Same |

## 6. Does Pay take a Left-unpaid bill's remaining amount?

- **Opening Pay for such a bill does not work today.** Pay's state is valid only for the order
  screen's open tab (`till-app.ts:11544-11553`, `:11571-11574`). It reads the bill from
  `partyBills` (`:7726-7729`), but a bill found in Find a bill is held in `collectionBill`
  (`:5470`). And Pay is offered only for a bill with no invoice number
  (`till-table-order-screen.ts:3600`), while a Left-unpaid bill has one. Task 4a adds the wiring.
- **The amount.** The Pay widget shows and works with the `amount` it is given
  (`presented-pay-dialog.ts:150`). Task 4a gives it the window's still-owed figure (the bill's
  total less what was paid, `apps/server/src/find-bill-types.ts:43-45`). What is charged:
  - **Reader:** the request carries no amount; the client reads the box's balance and sends
    `applied: balance.outstanding` (`client.ts:634-667`).
  - **Cash:** sends what was handed over; `applied` is again the box's outstanding, and the client
    refuses an amount short of it (`client.ts:654-659`).
  - **Hand-keyed card:** sends the amount Pay was given as `applied` (`client.ts:559`, `:664`).

  All three are sent as one share of one (`kind: "share"`, `shareOf: 1`) on a placed bill
  (`client.ts:640-646`, `:661-667`). That is the request the window's Collect makes today for cash
  and a hand-keyed card (`client.ts:529-541`). So for cash and Other card machine, the box sees
  nothing new.
- **The reader on this kind of bill is new for the box.** Capture runs `issueAdvanceIfOwed` and
  then `issueWhenFullyPaid` (`bill-payment-settlement.ts:691-699`), which settles the issued sale
  (`:366-373`). Reading says it settles the bill without filing a new record, including when the
  bill was part paid before Left unpaid. Only running it settles that: **Task 1**, written first.
  I expect it to pass on main. If a case fails, the fix is on the box, and this plan's size and
  review grow.
- **`pay` requires `dining`** (`client.ts:372`), and a found bill has no table on screen. Task 2
  makes it optional. The box accepts it missing (`bill-payments-api.ts:128`).

## 7. Tasks (failing test first in each; watch it fail; then the code)

Two PRs (watcher, 22:47, change e): **PR 1** is Task 3 with Task 2's machine-id field, so the order
screen's Pay gets the venue's machine list; **PR 2** is Tasks 1, 4a, 4b and 5, with the rest of
Task 2 (`dining` optional). §10 gives the order and sizes.

1. **Box test, reader payment on a Left-unpaid bill** (kept from the cleared plan):
   `apps/server/src/find-bill-reader-collect.test.ts`, through the route, using the simulator's
   outcome (parsed at `bill-payments-api.ts:221-227`, simulator only, `:469-475`). Bill left unpaid
   owing €52.00:
   - `captured` → bill `settled`; one `bill_payments` row, `card`, `received`, applied 5200;
     `verifactu_records` count unchanged; **no `drawer_opens` row and no print job of kind
     `drawer`** for that payment.
   - `declined` → row `failed`; Find a bill still reads `stillOwed` "52.00" and
     `left_without_paying`.
   - Control: a hand-keyed card on a copy of that bill → one `drawer_opens` row, `card_slip`. This
     shows the drawer check can see a job.
   - Part paid: €20.00 cash taken before Left unpaid, the remaining €32.00 by reader, `captured` →
     bill `settled`, `verifactu_records` count unchanged since before the reader payment.
2. **Client.** In PR 2: `pay`'s `dining` becomes optional (`client.ts:372`); a found bill sends
   none, as `collectOrder` sends none. In PR 1, with Task 3: `CardTender` gains
   `otherCardMachineId?` (`api/payments-api.ts:129-135`), and `#payWholeBill`'s retry key gains it
   (`client.ts:592-608`), as it already holds every other tender field. Typecheck is the check here; Tasks 3 and 4a test the
   request body.
3. **Pay's Other card machine is the shared screen** (`presented-pay-dialog.ts`). The manual form
   (`:488-506`) and its button (`:530-540`) are replaced by `otherCardPay`, built as
   `bill-pay-dialog.ts:2310-2368` builds it.
   - New properties `otherCardMachines` and `otherCardMachineVenue`. The machine is preselected as
     `bill-pay-dialog.ts:1628-1631` does it.
   - `PresentedPayDetail`'s manual case (`:66-72`) carries `otherCardMachineId` or the no-list
     destination; `PresentedTender` passes it on (`presented-tender.ts:44-52`).
   - A refusal naming `otherCardMachineId` clears the choice and marks the picker, as
     `bill-pay-dialog.ts:579` and `:2326` do. The app rereads the till's setup, as
     `till-app.ts:13108-13109` does.
   - The machine is remembered after a recorded payment, as `till-app.ts:12840` does.
   - The app passes the list into both renders of this Pay.

   Tests in `widgets/presented-pay-dialog.test.ts`:
   - With BBVA and Sabadell listed and BBVA remembered, Other card machine opens the shared screen
     with BBVA chosen. "It went through" sends one `presented-pay` with `method: "manual"`,
     `otherCardMachineId`, the trimmed `externalRef`, and no `externalMachine`.
   - "It was declined" returns to Pay and sends nothing.
   - The removed-machine refusal clears the choice.

   The screen itself is already tested with Table Pay (`bill-pay-dialog.test.ts`); it is not tested
   again here.
4. **The window's Pay button and the app's Pay for a found bill.** Split in two so that each step
   ends green.
   - **4a, the app.** New `apps/till/src/state/found-bill-pay.ts` holds three things: the found
     bill's view of Pay (amount = `stillOwed`; table name "" so Back reads "Back" / "Atrás"; bill
     name as the window's cash screen names it, `find-bill-dialog.ts:388`; no Pay in parts; no
     Defer payment, which the window keeps as a tile), the mapping from Pay's event to a
     `FindBillPayDetail`, and the reader outcome mapping. Changes in `till-app.ts`, about 25 lines
     at most:
     - `presentedPaying` gains `found`. `#presentedNow` accepts a found open while
       `findingBill && collectionBill?.workingOrderId === open.billId`.
     - `#renderPresentedPaying` takes its amount and names from `found-bill-pay.ts` when found,
       and on Pay's close event only closes Pay.
     - A new window event `find-bill-open-pay` opens it, checking `#paymentsPaused()` and reading
       the equipment as `#openPresented` does (`:11570`, `:11584-11588`).
     - `#onFindBillPay` takes a detail rather than an event. Cash and Other card machine go
       through it unchanged.
     - A reader detail branches after the payment details are worked out (`:6058-6094`). It does
       not record the payment in `#unansweredWholePayments` (D4); it runs
       `#withReaderPayment(true, () => #payDirectReader({ expectedEdit, id, lines: [], shownInvoice, readerId }, here, open.id))`.
     - Outcomes as Pay's (`:11685-11726`): captured → Pay closes, the window closes, Paid as
       `settlementForTicket("counter", ticket, { name, printsSlip })`; declined or no network →
       Pay's red line; timeout → `#unknownCardOutcome` and Pay's timeout words; after Cancel
       payment → "No payment was taken."; `reader.not_held` → `#onReaderNotHeld("till-presented-pay-dialog", …)`.
     - Refusals from cash and Other card machine show on Pay as `#counterRefusal` words
       (`:11602-11616`), not in the window.
     - Reopening a bill with an unanswered reader payment shows the window's "sale.unconfirmed"
       line (`:5458-5475` also reads `#unknownCardOutcome`). (Watcher, 10 Dec 03:57: where the box
       says it was the card reader that did not answer, the line says the reader did not answer
       instead, "find_bill.reader_unanswered".) (11 Dec, after the Codex review: where the box
       answers only that the card is still `pending`, Pay shows no timeout words and both Pay and
       the window say "deferred_close.payment_unconfirmed"; Pay still offers only Charge and
       resends the same submission.)
     - If this does not fit the 29 lines left, move more of `#onFindBillPay` into the new file;
       do not raise the cap without the watcher.

     Tests in `apps/till/src/till-app-find-bill-pay.test.ts`, with fetch stubbed as in
     `till-app-find-bill-deferred.test.ts`; each case's open step emits `find-bill-open-pay` from
     the window:
     - Pay opens for S/101: back "Back", title "Pay", €52.00, Charge, Cash, Other card machine.
       Back returns to the window and sends nothing.
     - **Cash** → one `POST /api/working-orders/<id>/payments` with `method: "cash"`, `tendered`,
       `kind: "share"`, `shareOf: 1` → Paid; the window has closed.
     - **Other card machine** → the POST has `entry: "manual"`, `otherCardMachineId`,
       `externalRef`, and no `externalMachine` or `externalProvider`.
     - **Reader captured** → the POST has `entry: "reader"`, `readerId: "r-1"`,
       `applied: "52.00"`, and no `tendered` or `dining` → Paid reads "Card · Reader 2".
     - **Declined** (the one refusal checked here) → Pay stays open with "The card was declined."
       and Try again; there is no second POST.
     - **Cancel payment** posts `/payments/<submissionId>/cancel`; a declined answer then shows
       "No payment was taken."
     - **Timeout** → close Pay, reopen the bill from Find a bill → "find_bill.reader_unanswered"
       (watcher, 10 Dec 03:57; "sale.unconfirmed" when the box itself did not answer); the next
       Charge resends the same `submissionId`.
     - **An answer after Pay closed** opens no Paid screen and shows nothing.
     - **An unanswered cash payment** (watcher, 22:47, change d): a found bill whose cash payment
       got no answer opens Pay in its locked view, headed "Confirm payment", with no Charge. Pay
       draws that view from `.confirmation` (`presented-pay-dialog.ts:181`, `:587-638`), which the
       app fills from `#unansweredWholePayments` by bill id (`till-app.ts:7759`), the same key
       `#onFindBillPay` stores the window's payment under (`till-app.ts:6031-6032`).
   - **4b, the window.** `find-bill-dialog.ts` loses the method row, the cash screen, the card
     fields and their draft: `:61-65`, `:153-155`, `:159-163`, `:205-229`, `:239-263`,
     `:337-401`, `:565-637`, and the `sumUpConnected` / `confirmationTender` properties. Its main
     button becomes `data-pay`, "Pay {amount}" (`bill_pay.amount_pay`), and sends
     `find-bill-open-pay` with the bill's id. The button shows when the device takes any of Pay's
     three: cash, a hand-keyed card or, new here, a reader card (`integrated-card-payment`, which
     Pay checks at `presented-pay-dialog.ts:158-160`). A reader-only device is refused in the
     window today (`#methods()`, `:239-245`). With none of the three and nothing to defer, it shows
     today's refusal and no button (`:535-536`). The app's `find-bill-pay` listener (`:14687`) and
     the window's dropped properties (`:14986`, `:14988`) go. The strings `find_bill.cash`, `.card`,
     `.card_reference` and `.confirm` (`strings.ts:892-895`, `:3977-3980`) go too; their only user
     is this window.

     Tests:
     - In `widgets/find-bill-dialog.test.ts`: the button reads "Pay €52.00" / "Cobrar 52,00 €" and
       sends `find-bill-open-pay` with the bill's id. A reader-only device gets the button. A
       device that takes none of the three gets the refusal and no button (the existing case at
       `:597-615` is adapted).
     - The window's cash and draft tests are deleted with the code: `find-bill-dialog.cash.test.ts`
       and the collection cases in `find-bill-dialog.unsaved.test.ts` and
       `find-bill-dialog.test.ts`. Pay's own suites already test that behaviour
       (`presented-pay-dialog.test.ts`, `.unsaved.test.ts`).
     - The app tests that send `find-bill-pay` are **not** moved onto Pay as a whole (watcher,
       22:47, change c). Kept: only the cases for `#onFindBillPay`'s own work (`till-app.ts:6019-6126`),
       now driven through one shared helper (open the window's Pay, then send Pay's event for that
       payment); what they assert about the request, a resend and the outcome stays the same:
       - hold check: `till-app-bill-payments.test.ts` "A773 an unknown partial payment blocks a
         second whole payment through %s", "a whole payment through %s is refused while a part
         payment is out" and "a whole payment through %s, refused for a part payment that got no
         answer after its dialog closed, says to reopen that payment" (their `find-bill-pay` rows);
         `till-app-handheld-pay.test.ts` "a whole payment from find-bill refused for a share that
         got no answer names the handheld's Pay, which reopens the share on Check again";
       - edit and invoice details: `till-app.test.ts` "A773 Find a bill refuses missing table edit
         metadata before collection", "A773 Find a bill shows %s and permits a fresh collection
         after a confirmed refusal", "A773 Find a bill does not collect a different bill through an
         old confirmation", "A773 Find a bill never replays an unanswered payment through a
         different selected bill"; `till-app-drafts.test.ts` "flushes local dishes before Find a
         bill collects, without sending them"; `till-app-pay-invoice.test.ts` "Find bill says so,
         reads the bill again, and then pays a receipt";
       - resending an unanswered payment: `till-app.test.ts` "Find a bill still reopens a
         collection sent with no answer while payments wait for the time", "A773 Find a bill
         retains the original collection tender and edit after a lost answer", "Find a bill resends
         the same collection after no answer", "A773 Find a bill ignores a collection answer from a
         replaced API", "A773 Find a bill keeps the original request through a retry authentication
         refusal", "A773 reopening a collection keeps its original amount and tender after a fresh
         changed read", "A773 Find a bill retries its original unanswered request through a
         replacement API", "Pay on a waiting order whose collection from Find a bill got no answer
         still loads it while payments wait for the time"; `till-app-bill-payments.test.ts` "A773
         reopens the original %s whole payment in Find a bill after a settled=%s read" and "A773
         table Pay replays Find collection after partial=%s refresh";
       - Paid screen: `till-app.test.ts` "Find a bill collects an existing debt and offers a
         duplicate receipt" and "a Find a bill payment shows its ticket and the next sale can be
         paid"; `till-app-handheld-pay.test.ts` "collecting a bill through Find a bill on a
         handheld opens the document choice";
       - list refresh: `till-app-boot-and-counter.test.ts` "does not reload the waiting list for a
         found bill payment answered after sign-out".
     - Deleted: the cases for typing a payment into the window, each with the Pay test that covers
       it (Pay's refusals come from `#counterRefusal`, `till-app.ts:11602-11616`):
       - `till-app.test.ts` "keeps Find a bill open with a refusal when collection fails"
         (`fiscal.foreign_recipient_unsupported`) → `till-app-handheld-pay.test.ts` "a cash send
         refused as %o says %s, as the pay card does", which covers other codes; no Pay test found
         for this code.
       - `till-app.test.ts` "keeps Find a bill open saying a card payment is in progress when
         refused order.payment_in_flight" → the same `till-app-handheld-pay.test.ts` case, its
         `order.payment_in_flight` row.
       - `till-app.test.ts` "tells the operator when Find a bill collection is refused for payment
         permission" → the same case, its `authorization.not_permitted` row.
       - `till-app.test.ts` "Find a bill names a box handing over on a hand-keyed card collection
         only when no earlier send went unanswered" → no Pay test found for a first hand-keyed
         send; `till-app-handheld-pay.test.ts` "a card on the reader refused by a box handing over
         names the handover only when no earlier tap went unanswered" (reader) and "a hand-keyed
         card resend refused by a box handing over stays locked as unconfirmed without reporting a
         terminal charge" (resend) cover its neighbours.
       - `till-app.test.ts` "Find a bill says no box is taking sales on a $method collection the
         till refuses itself, only when no earlier send went unanswered" →
         `till-app-handheld-pay.test.ts` "a sheet send of $method the till refuses itself while no
         box answers says no box is taking sales" and "a %s resend the till refuses itself while no
         box answers stays locked as unconfirmed, and goes out with the same id once one answers".
       - `till-app.test.ts` "Find a bill sends no guests, so the server keeps its own" → no Pay
         test found.
       - `till-app.test.ts` "a selected invoice's double Pay starts only one collection" →
         `widgets/presented-pay-dialog.test.ts` "while busy, Take payment is loading and nothing
         more is asked".
       - `till-app.test.ts` "A773 Find a bill retains the debt and approved refusal when unsent
         dishes block collection" → no Pay test found (`till-app-bill-payments.test.ts` "keeps the
         shown bill and approved simple refusal after %s refuses" covers Table Pay, not this Pay).
       - `till-app-copied-bill.test.ts` "asks when Find bill's Pay is refused for an unanswered
         copied bill, reading the bill first" → `till-app-copied-bill.test.ts` "asks when the
         placed bill's %s payment is refused for an unanswered copied bill, and closes its
         payment".
       - `till-app-boot-and-counter.test.ts` "does not show a found-bill refusal to the next
         operator" → no Pay test found.
       - `widgets/payment-leading-zeros.test.ts` "sends %s as canonical cash when collecting a
         found bill" → no Pay test found (`widgets/cash-pay.test.ts` "checks %j handed over against
         %j due" accepts "05,50" but does not check what is sent).
5. **Guide, backlog, pictures.**
   - English guide `apps/server/src/guide/en/table-service.md:142-144`: "For a presented order
     without a receipt, an ordinary Counter payment or Find a bill, enter the machine name by
     hand…" becomes "For an ordinary Counter payment, …". Lines `:1609-1611` ("In Find a bill, Cash
     or Collect…") say that **Pay** opens Pay for what the bill still owes and that **Back**
     returns to the bill.
   - The Spanish twins: `es/table-service.md:152-154` and `:1713-1715`.
   - `docs/backlog.md:480-481` keeps only "ordinary Counter payments".
   - Pictures of P0, P1, P2, P5, P6, P7, C3 and C4 as built, at 390 px, en and es, light and dark,
     plus Pay over the window at 1280 px (the window's cash screen docks today,
     `find-bill-dialog.ts:415`), for lane P's finish read.
   - The PR's `Design rule change:` line: none; it builds DESIGN.md's entry from #5635.
     (Watcher, 9 Dec 20:28: the PR carries such lines, for the "only Charge" Pay and the 1280 px
     placement.)

## 8. Dropped from the earlier plan

- **Task 0 (the drawing)** is drawn: A1957, to the owner's 21:12 and 21:14 answers on where the
  Pay button goes and what it opens, named by #5635. The pictures' look is not yet approved (desk
  `open/20261208-2210-b-a1957-one-pay-look.md`, §1).
- **Task 3 (a Card reader button in the window, its held state and device sheet, the window going
  full screen at the reader)** is dropped. The window has no way-to-pay row now; all of that is
  Pay's own.
- **Task 4's reader send** survives in a new shape (4a). It still goes through `#onFindBillPay`
  (18:19 change 1), but its outcomes follow Pay's, not `#unansweredWholePayments` (D4).
  `found-bill-reader.ts` becomes `found-bill-pay.ts`.
- **Kept:** Task 1 (the box test, with the part-paid bill) and Task 2 (`dining` optional), now
  with the machine id.
- **New:** Pay's shared Other card machine screen (Task 3), the window's one button (4b), and the
  guide and backlog changes.

## 9. Settled by the watcher (22:47)

1. **No reload block after a reader timeout: accepted as recommended** (change f). Reopening the
   bill shows the payment pending and the next Charge resends the same submission (both tested in
   4a). A reload is not blocked, as on Pay's table path: `#busyForReload` (`till-app.ts:783-795`)
   reads `#unansweredWholePayments`, not `#unknownCardOutcome`. After a reload the box still holds
   the pending payment, and the client refuses a new one (`client.ts:647-648`).
2. **A collection bill that owes €0.00: accepted as recommended** (change f). The window's Pay
   sends what Collect sends today, at once, without opening Pay (today: `find-bill-dialog.ts:351`,
   `:358`; tested at `find-bill-dialog.cash.test.ts:225`). So the window keeps `takesCash` and
   `takesManualCard`, and the €0.00 test moves into `find-bill-dialog.test.ts`.
3. **Where Pay sits over the window on a wide till: accepted as recommended** (change f). The
   1280 px picture in Task 5 settles whether Pay uses the window's docking into the order column
   (`find-bill-dialog.ts:76-79`, `:415`) or the `panelInset` Pay takes from
   `#payOrderPanePlacement` (`till-app.ts:7736`). (Watcher, 9 Dec 20:28: Pay sits in the right-hand
   panel; built with `panelInset`.)
4. **Pay's Other card machine everywhere, not Find a bill only: dropped as a question** (change b).
   The redesign spec §7.9 already decides it (D2).

Rule 4: no new refusal sentence (superseded by the watcher, 10 Dec 03:57:
`find_bill.reader_unanswered`). Pay's reader timeout words end with a next-step sentence
(`strings.ts:1147`). That sentence is left for A1958, as the watcher ruled at 18:19.

## 10. Tests, size, risk, landing

Sizes are estimates from the file list, not measured.

- **PR 1, `feat/a1945-1-other-card-machine`: Task 3 and Task 2's machine-id field.** Built now.
  - Tests: about 50 new lines (Task 3).
  - Production: about 50 added (`presented-pay-dialog.ts` about 45, `CardTender` and the retry key
    about 2, and the few `till-app.ts` lines Task 3 lists: the machine list into both renders, the
    reread after a removed-machine refusal, the remembered machine) and about 20 removed (Pay's
    typed-name form). The `till-app.ts` lines come out of the same 29 left under its cap (§4), so
    PR 2 has fewer.
  - Docs: the `otherCardPay` entries in `docs/developers/shared-pieces.md` and `design-system.md`.
    PR 1 also updates the guide sentence (`table-service.md:142-144`, English and Spanish) and the
    backlog line (`docs/backlog.md:480-481`) that name "a presented order without a receipt",
    because PR 1 changes Pay for exactly that order; Task 5 keeps only Find a bill's lines.
- **PR 2, `feat/a1945-2-find-bill-pay`: Tasks 1, 4a, 4b and 5, and Task 2's `dining`.** Tasks 1, 2
  and 4a are built now; 4b and 5 wait for the owner's answer on the drawings (§1), and the PR opens
  after them.
  - Tests: about 320 new lines (Task 1 about 120, Task 4a about 145 with change d's case, Task 4b
    about 30 plus a helper of about 25). The kept app cases in Task 4b change their open step to the
    helper, with roughly the same number of lines. Deleted: the 11 app cases Task 4b lists, about
    315 lines of `find-bill-dialog.cash.test.ts`, and the collection cases in the window's other
    suites.
  - Production: about 110 added (`found-bill-pay.ts` about 60, `till-app.ts` at most 25 less what
    PR 1 used, the window about 15, `dining` about 1, guide about 8) and about 210 removed (the
    window about 200, its strings 8).
- **Both:** about 370 new test lines, about 20 over the 19:02 cap of about 350, from change d's case.
  Production about 160 added and 230 removed, about 70 fewer overall.
- **Order:** PR 1 (Task 3 with the machine-id field). PR 2: Tasks 1 and 2's `dining`
  (independent), then 4a, then 4b, then 5. Each task is one implementer's dispatch.
- **Risk triggers:** payments (a card is charged) and fiscal (it settles an issued invoice). Full
  review path, with two Codex run-it seats.
- **Migration:** none. **Box code:** none expected (Task 1 tests existing code).
- **Lands:** the owner, both PRs (lane L, payments).
- **Overlap:** the one refund window plan moves only where Reopen bill sends a bill ("It is not
  A1914's Find a bill screen", `docs/superpowers/plans/2026-12-08-one-refund-window.md:1287`). This
  plan's PR 2 and that plan's PR both edit `find-bill-dialog.ts`; the second to land rebases.
