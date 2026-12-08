# A1945: Find a bill's collection window offers the connected card reader

Status: plan, not built. Lane L. Owner's "yes", 8 Dec 2026 11:43
(`~/waitron-campaign-shared/desk/done/20261208-1112-l-collection-window-reader.md`). Cleared by the
watcher 2026-12-08 18:19 with changes 1–4 (reviewer's report:
`~/waitron-campaign-shared/codex-review/reports/plan-l-20261208-1815.md`), folded in below. Tasks
1–2 build now. Task 0's drawing is queued in lane B (the drawing lane) as A1957; Tasks 3–5 wait for
the owner's word on it.

**Outcome:** a guest who comes back to pay the €52.00 a bill marked Left unpaid still owes can tap a
card on the till's connected reader from Find a bill's collection window, through the same reader
step and box path Pay uses, with nothing new on the box.

Every `file:line` below was read at main `2da17702bf`, and the ones the 18:19 changes name were
read again at `96783a0552`, where `till-app.ts`, `client.ts`, `find-bill-dialog.ts` and `bill-payment-settlement.ts` are
unchanged since; nothing was run but searches and the one
`rg` named at the end. "Read" means the code was read, not exercised.

## What is there today (read)

- **The window:** `till-find-bill-dialog`, `apps/till/src/widgets/find-bill-dialog.ts`. It offers
  `cash` and hand-keyed `card` only (`#methods()`, `:239-245`, from `takesCash` and
  `takesManualCard`, `:134-136`); Collect emits `find-bill-pay` with a `Tender` (`#collect()`,
  `:354-380`). The app sends it through `#onFindBillPay` (`apps/till/src/till-app.ts:5993-6101`) →
  `collectOrder` (`apps/till/src/api/client.ts:531-543`) → `#payWholeBill(id, "placed", …)` →
  `POST /api/working-orders/:id/payments` (`client.ts:681-685`).
- **Pay's reader, for a placed bill's whole amount:** `till-presented-pay-dialog` offers the card
  when the profile has `integrated-card-payment` (`presented-pay-dialog.ts:158-160`); the reader
  is `readyPayReader` (`apps/till/src/state/pay-equipment.ts:150-158`); with none ready the card
  is held (`heldForEquipment`, `:174-184`) and the device sheet opens by itself
  (`presented-pay-dialog.ts:305-308`, `payDeviceSheet`, `pay-device-sheet.ts:37-85`). While the
  card is out the sheet shows `cardWaitingView` (`card-waiting.ts:161-189`) with Cancel payment
  (`readerStopControl`, `:50-72`). The app sends it with `#payDirectReader` inside
  `#withReaderPayment` (`till-app.ts:2763-2810`, `:1235-1250`, used at `:12138-12164`) →
  `api.pay({ lines: [] })` → the same `#payWholeBill(id, "placed", { entry: "reader" })`
  (`client.ts:366-463`). Outcomes: captured → ticket (`till-app.ts:12180-12191`); declined /
  network → Pay's words (`PRESENTED_CARD_REFUSALS`, `till-app-helpers.ts:45-49`; "No payment was
  taken." after a stop, `till-app.ts:12193-12198`); timeout → `#unknownCardOutcome`
  (`:12155`), the client keeps the submission (`client.ts:687-688`) and a second press resends it
  (`:613-626`); the box answers a resend with the payment's state (`bill-reader-payment.ts:198-225`)
  and its loop settles a payment nothing drives (`bill-payments-loop.ts:53`).
- **The box route:** `apps/server/src/bill-payments-api.ts:442-583`: `payment.take` (`:444`), zones
  (`:448`), the device's `integrated-card-payment` for a reader (`:452-459`;
  `device-session.ts:403`). Reader → `takeReaderBillPayment` (`:567-581`); cash or hand-keyed →
  `takeBillPayment` (`:553-566`).
- **Drawer:** hand-keyed card queues a `card_slip` drawer job and cash a `bill_payment` one
  (`bill-payments.ts:852`, `:854`; `receipt-print.ts:880-902`). A reader card queues none:
  `completeBillPayment` writes only the drawer ledger line (`bill-payment-settlement.ts:688`,
  `:577-596`).
- **Fiscal:** leaving unpaid already filed the invoice (`issueUnpaidInvoice`,
  `unpaid-departure.ts:123`; "An issued bill files nothing here", `:95`). The bill stays `placed`
  (`orders-list.ts:112`). A payment covering it settles that issued sale (`settleIssuedOrder`,
  `bill-payment-settlement.ts:366-373`; `till-sale.ts:556-578`) and links the card payment
  (`:373`); I read no record filed on this path.
- **Tips:** Pay's reader sends no tip (`till-app.ts:12141-12151`); a tip added on the reader is
  recorded as the captured amount above `applied` (`bill-payment-settlement.ts:652-677`).

## Current design

- **The collection window:** A1914's frames R1, R1-es and R6
  (`~/waitron-campaign-shared/mockups/2026-12-07-a1914-reopen-left-unpaid/`), owner "drawing ok",
  7 Dec 2026 19:15 (`desk/done/20261207-1850-l-a1914-reopen.md`); not yet in DESIGN.md's Current
  drawings, so lane P adds it. Find a bill's list behind it: `till/` `be`, approved 26 Nov.
- **At the reader and the device sheet:** DESIGN.md "Payment (… reader, Paid)": `till/k` 3 and
  `r` 1–3, till redesign §7.3, §7.6, §7.11, approved 26 Nov 2026.
- **A look change:** no approved frame draws a reader in this window. Task 0's drawing (A1957, lane
  B) goes to the owner before Tasks 3–5 are built.

## Pieces used

| On screen | Piece (file) |
| --- | --- |
| The window, full screen while the card is out | `till-find-bill-dialog` on `wt-dialog` (`find-bill-dialog.ts:403-428`) |
| Card reader beside Cash and Card on the terminal | `wt-button` in the window's `.methods` row (`find-bill-dialog.ts:565-598`); words `equipment.card_terminal`, "Card reader" / "Lector de tarjetas" (`strings.ts:1190`, `:4249`) |
| Collect €52.00, Back to results, the red line | `wt-button` in `wt-form-actions` with `error` and `stacked` (`find-bill-dialog.ts:530-561`) |
| Which reader; picking one | `readyPayReader`, `heldForEquipment`, `payNeedsReader` (`state/pay-equipment.ts:150-184`); device button and sheet `payDeviceSheet` (`pay-device-sheet.ts:37-96`); sticker line `payNotice` (`pay-equipment.ts:48-66`) |
| At the reader, Cancel payment | `cardWaitingView` with `till-card-waiting` and `readerStopControl` (`card-waiting.ts:50-72`, `:161-189`) |
| Refusal words | Pay's `refusalText` (`pay-refusal.ts:53`) |
| Money | `formatMoney` (`@waitron/shared`) |

No new shared piece, format or string. The drawing must place the device button: the window has no
top bar, where Pay puts it (`presented-pay-dialog.ts:486`).

## Shortest safe path

No box change and no migration: the route already takes a reader payment on a placed bill, and
`bill_payments` and the provider's `payments` rows already hold one. The till reuses Pay's reader
state and send; the window gains one method.

The reader payment goes through the window's existing handler, `#onFindBillPay`
(`till-app.ts:5993-6101`), so its hold check (`:5996-6000`), the edit and invoice details it works
out (`:6032-6068`, which `pay` requires, `client.ts:367-373`), its record of unanswered payments
(`#unansweredWholePayments`, set at `:6069`, read at `:805`, `:4689` and `:5432`) and the list refresh
(`:6100`) all still run. Only its last step, `#sendWholePayment` (`:5964-5991`), changes: a payment
carrying a reader is sent as `#withReaderPayment(true, () => #payDirectReader(…))` (`:1235-1250`,
`:2763-2810`), as Pay does at `:12138-12164`, with the payment's `expectedEdit` and
`shownInvoice`. `#payDirectReader` answers an outcome where `#sendWholePayment` returns a sale
result, so the branch maps it: captured → the ticket; declined or network → a refusal thrown into
the handler's catch; timeout → thrown so the record stays (today `:6071-6072` clears it after any
answer, and the catch at `:6082-6086` keeps it only for a network failure).

`till-app.ts` has 36 lines left under its cap (15,799 of 15,835,
`scripts/product-file-size-limits.json:34`). The plan stays under it by putting only that branch
and its outcome mapping in a new `apps/till/src/state/found-bill-reader.ts`; `till-app.ts` gains
about 12 lines (the call in `#sendWholePayment` and the host it passes). No separate sender is
written: one would skip the four steps above.

## Tasks (failing test first in each; watch it fail; then the code)

0. **Drawing (lane P), then the owner.** 390 px, light, English and Spanish: (a) the window with
   Card reader chosen and a ready reader; (b) at the reader, with Cancel payment; (c) the profile
   takes reader cards but no reader is ready: Card reader held, the device button and sheet.
1. **Box guard**: `apps/server/src/find-bill-reader-collect.test.ts`, on a bill left unpaid
   owing €52.00, through the route with the simulator (`simulationOutcome`, `:462-468`):
   - `captured` → bill `settled`; one `bill_payments` row, `card`, `received`, applied 5200;
     `verifactu_records` count equal to before the payment; **no `drawer_opens` row and no print
     job of kind `drawer`** for that payment.
   - `declined` → row `failed`; Find a bill still reads `stillOwed` "52.00" and
     `left_without_paying`.
   - Control: a hand-keyed card on a copy of that bill → one `drawer_opens` row, `card_slip`, so the
     drawer probe is shown to see a job.
   - **Part-paid:** a bill with €20.00 cash taken before Left unpaid, the remaining €32.00 by
     reader, `captured` → bill `settled`; `verifactu_records` count equal to before the reader
     payment. A1914 sends such bills here, and only the reader path runs `issueAdvanceIfOwed`
     (`bill-payment-settlement.ts:691`); reading says it stops on a bill already filed, and this case
     shows it.
   I expect these to pass on main (read, not run). If one fails, the fix is on the box, and this
   plan's size and review grow.
2. **Client**: `pay`'s `dining` becomes optional (`client.ts:372`), so a collection sends none, as
   `collectOrder` sends none; the box accepts it absent (`bill-payments-api.ts:126`,
   `order-dining.ts:37`). Typecheck is the check.
3. **Window**: `apps/till/src/widgets/find-bill-dialog.reader.test.ts`:
   - profile with `integrated-card-payment` and a ready reader `r-1` → `[data-reader]` drawn;
     choose it, press Collect → `find-bill-pay` detail equals
     `{ workingOrderId, tender: { method: "card", amount: "52.00" }, reader: { readerId: "r-1" }, invoiced }`
     (`FindBillPayDetail`, `find-bill-dialog.ts:54-58`, and `WholePayment`,
     `state/till-app-types.ts:191-202`, each gain an optional `reader`; `Tender` has no reader,
     `api/payments-api.ts:137`); no Cash screen opens.
   - **no `integrated-card-payment` → no `[data-reader]`**, as Pay draws no card
     (`presented-pay-dialog.ts:541-548`).
   - the capability but no ready reader → `[data-reader]` drawn, Collect disabled while it is chosen,
     the device sheet open, as Pay.
   - `busy` with the reader payment sent → full screen, `till-card-waiting` shows "€52.00" and the
     reader's name; the window refuses to close.
4. **App**: the send goes through `#onFindBillPay` and `#sendWholePayment` (see Shortest safe
   path). `apps/till/src/till-app-find-bill-reader.test.ts`, fetch stubbed as
   `till-app-find-bill-deferred.test.ts`:
   - **captured** → one `POST /api/working-orders/<id>/payments` whose body has `method: "card"`,
     `entry: "reader"`, `readerId: "r-1"`, `applied: "52.00"`, no `tendered`, no `dining`; the
     window closes and the receipt shows.
   - **declined** → window stays; red line "The card was declined."; the window's bill still
     `stillOwed` "52.00"; no second POST. This is the one refusal's words checked here: Pay's
     refusal words are tested with Pay (`refusalText`, `pay-refusal.ts:52`, has no test file of its
     own; the declined words in `widgets/presented-pay-dialog.test.ts:830-837`, the timeout in
     `till-app-handheld-pay.test.ts:2296-2310`).
   - **cancelled** → Cancel payment posts `/payments/<submissionId>/cancel`; the declined answer
     shows "No payment was taken."
   - **timeout** → the bill stays marked as having a payment out: a reload stays blocked
     (`#busyForReload`, `:797-810`), and reopening the bill from Find a bill shows it pending
     (`:5432`); the next Collect resends the same `submissionId`.
   - an answer after the window closed opens no receipt and shows nothing.
   `reader.not_held` reuses `#onReaderNotHeld` (`till-app.ts:13604-13627`), widened to the window.
5. **Guide and pictures.** `apps/server/src/guide/en/table-service.md`'s Find a bill sentence
   (`:1608-1610`) and its Spanish twin name the card reader. Pictures of Task 0's three states, as
   built, at 390 light en/es, for lane P's finish review; `Design rule change:` line in the PR.

## Size, risk, landing

- About 170 production lines (window ~110, `found-bill-reader.ts` ~40 for the reader branch and its
  outcome mapping, `till-app.ts` ~12 net, client and types ~3, guide ~6) and ~600 test lines;
  estimated from the file list, not measured.
- **Refusal words:** the timeout sentence Pay shows is left as it is in this PR. Pay, the counter
  card screen, `bill_pay.pending_where` and `bill_refund.pending` share it, so A1958 changes it in
  all of them at once, after A1950 lands.
- **Risk triggers:** payments (a card is charged) and fiscal invariants (it settles an issued
  invoice). Full review path; two Codex run-it seats.
- **Migration:** none.
- **Lands:** the owner (lane L, payments).
- **The one refund window plan** (`docs/superpowers/plans/2026-12-08-one-refund-window.md`) does
  not delete or redraw this window: Task 3.8a only moves where the Reopen bill tile sends the bill
  (`:1196-1205`; "It is not A1914's Find a bill screen", `:1175`), it keeps `till/be` (`:101`),
  and `rg -n 'find-bill-dialog' docs/superpowers/plans/2026-12-08-one-refund-window.md` finds
  nothing. Both PRs edit `find-bill-dialog.ts`; the second to land rebases.
