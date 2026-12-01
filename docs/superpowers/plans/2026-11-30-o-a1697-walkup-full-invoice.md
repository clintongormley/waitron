# A1697: a walk-up Counter sale with a full invoice is refused by the box (lane O)

**For the reviewer:** check the finding against the probe run named under "How I checked"; that
the change never offers a full invoice the box refuses by the owner's A555; that a walk-up over
the simplified-invoice limit can still be sold; and that nothing here changes a record, the chain
or the series.

Lines are `main` at `16ccc89100`.

## What staff see today, and the finding

The queue entry's premise mostly does not hold. On an ordinary walk-up (anything above €0.00) the
Counter never sends a full invoice inside the payment. The panel under the basket shows **Pay**,
not Cash and Card: the Counter passes `paymentWindow` as true while the order is unsent
(`till-counter-screen.ts:474`), so the panel draws Pay whenever the total is above zero
(`tender-pay.ts:1113-1135`). **Pay** first saves the basket, then saves the Full invoice choice,
then opens the Pay screen (`#onCounterBillPay`, `till-app.ts:21684`, `:21713`, `:21747`). That is A555's
shape. The Pay screen's payment carries no invoice (`#sendWholePayment`, `till-app.ts:8671-8692`;
read, not run).

The test the watcher cited (`invoice-choice-requests.test.ts:342`, "is passed with a walk-up
sale") fires the payment event straight from the Counter screen. A real tap never takes that route
at €30, so the test pins a request no till sends.

Two real gaps remain. Both are reachable, and both are rare:

1. **A basket that comes to €0.00** (only free items). Pay is not drawn at zero, so the panel shows
   Cash, Card and **Full invoice** (probe). Full invoice followed by Cash sends the choice inside
   the payment, and the box refuses it (`bill-payments.ts:379`, `till-sale.ts:178-186`). A555 also
   refuses a full invoice on any zero-total Counter bill however it was saved (`bill-payments.ts:387`,
   `deferred-close.ts:157`, `docs/backlog/fiscal.md` "A555"). The refusal is already worded for
   this case: "An order with nothing to pay cannot have one" (`i18n/codes.ts:392-395`). The till
   still offers the button, though.
2. **A first item that is over the limit on its own** (the limit is €3,000 in Spain,
   `fiscal-verifactu/src/backend.ts:86`). The till refuses the add and leaves the basket empty
   (`state/working-order.ts:321-345`), saying "Choose Full invoice, or remove items"
   (`i18n/strings.ts:2296-2297`). But Full invoice is greyed out while the basket is empty
   (`tender-pay.ts:1061`, `:1166`), so staff cannot sell that item. I believe this predates this
   item: `git blame` dates the button's disabled rule to #1256 (6 October). Fixed here as a loose
   end. Once the basket holds an item, the
   over-limit path works: refused add, Full invoice, add again, Pay saves the basket and the
   choice (probe).

Is this the normal way staff sell? Yes. The Counter screen's basket is a walk-up until it is held
or sent, and the panel is always drawn under it (`till-counter-screen.ts:471`).

## How I checked

A throwaway browser test in `apps/till`, run with
`pnpm exec vitest run src/zz-a1697-probe.test.ts --reporter=default` (6 passed) and then deleted.
Its source and log are in `~/waitron-campaign-o/receipts/a1697-plan/`.

- **€30 walk-up**, both service modes: the panel shows Pay and Full invoice, with no Cash or Card.
  Full invoice, then Pay: the basket is saved once, the F1 choice is saved, the Pay screen opens,
  and no payment has been sent. If the premise were true, this would print Cash as drawn and a
  payment carrying F1.
- **€0.00 walk-up**: the panel shows Cash, Card and Full invoice. Full invoice, then Cash: the
  payment carries `"F1"`, and no choice is saved first.
- **Over the limit (€30 against €20)**: the add is refused with `overLimit`, the basket stays
  empty, and Full invoice is disabled. A real click (`userEvent.click`) does not open the form.
  The control is one €10 line, where a real click does open it. One caveat: the probe's remaining
  over-limit steps opened the form with a scripted click that ignores the greyed-out state. So
  they show what happens once gap 2 is fixed, not what a person can do today.

## Options

- **(a) Save the basket and the choice first on the inline path, then pay.** Pay already does this
  above €0.00. At €0.00 the box refuses a full invoice however it was saved (A555), so this cannot
  deliver.
- **(b) Have Full invoice open the Pay screen.** This is already what happens above €0.00. At zero
  the same refusal applies, and the panel offers no Pay at zero (`tender-pay.ts:1116`).
- **(c) Recommended: offer Full invoice only where the box will issue it.** The panel stops
  drawing **Full invoice** when the basket has items and comes to €0.00. That includes the
  set-menu case, which shows Pay at zero (`tender-pay.ts:1116`). Full invoice stays enabled on an
  empty basket, greyed out only while busy, so the over-limit message can be acted on. One corner
  is left: staff choose a full invoice and then reduce the basket to €0.00. The box's refusal
  already explains that, and it is not worth more code.
- **(d) Word the refusal only.** It is already worded. This option keeps offering a button that
  always fails.

**Over the limit, under (c):** a basket that crosses the limit offers Full invoice, which is
enabled once the basket holds an item. A first item over the limit can now be chosen too. A basket
already over the limit when Pay is tapped opens the recipient form first, as today
(`till-app.ts:21697`, pinned by `till-app-counter-payment-window.test.ts:173`). Every walk-up over
the limit can be sold.

## The change (one PR)

1. `apps/till/src/widgets/tender-pay.ts`, `#renderInvoiceButton`: draw nothing when the basket has
   items and its total is not above zero. The button is disabled only while `busy`, not while the
   basket is empty. About 5 lines.
2. Tests first, watched failing:
   - `widgets/tender-pay.test.ts`:
     - New: no Full invoice on a basket of €0.00 items.
     - Changed: `:446`, the set-menu case at €0.00, which today asserts Full invoice enabled, now
       asserts it absent.
     - Changed: `:431`, "disables the language button with Full invoice while the basket is empty".
       The language button stays disabled. Full invoice becomes enabled.
   - `invoice-choice-requests.test.ts:342`: rewritten to tap the real Pay button. It asserts the
     basket save, then `setOrderInvoiceChoice` with F1, and no `recordSale`. That file's own header
     says a changed expectation there goes to the owner to land.
   - `till-app-counter-payment-window.test.ts`, new: a first item over the limit is refused; Full
     invoice is enabled on the empty basket; choose it, add the item, tap Pay; the basket and the
     F1 choice are saved.
3. No new product text, in English or Spanish: the existing over-limit message and refusal stay.
   No guide change. (Correction, 2026-12-01: this step first said no guide sentence describes the
   Counter's Full invoice. Two do: `apps/server/src/guide/en/table-service.md:221` and
   `apps/server/src/guide/es/table-service.md:216`, "At the counter, choose Full invoice, or Full
   invoice instead on Pay". Both still read true after this change, which stops offering it on a
   bill that comes to €0.00 and pays such a basket with a receipt when one was chosen earlier. Both
   are cases the code handles by itself, so they are left as they are.) No
   server change. The owner's rule stays.

## Size, fiscal, and who lands it

About 10 lines of product code and about 80 lines of tests, in one PR. It changes only which
Counter button is offered. The record, the chain, the series and the server are untouched, so the
golden hash tests (`fiscal-verifactu/src/*.huella.test.ts`) and `inmutabilidad.test.ts` are not
touched. **The owner lands it**: it changes when staff may choose a full invoice, and it rewrites
an expectation in `invoice-choice-requests.test.ts`.

## Questions

None for the owner. For the watcher: the queue text's premise was wrong for ordinary sales. This
plan narrows the item to the two rare gaps above. If the owner would rather leave the €0.00
button in place, drop step 1's first half and keep the over-limit fix.

## As built (2026-12-01)

Gap 1 is as planned, in the commit "Stop offering the Counter's Full invoice on a basket that comes
to nothing", with one part taken back: that commit also stopped greying out Full invoice on an
empty basket. Since #4800 an empty Counter basket draws no Full invoice button at all, so that part
reached no real till; the commit "Keep Full invoice greyed out on an empty Counter basket, as on
main" puts the rule and its `tender-pay.test.ts` case back as main has them.

Gap 2 is not on this branch. A Full invoice button on the over-limit refusal was built here, then
taken off by the commit "Take the over-limit first item off this branch (A1697); it moves to
A1716" (watcher, 2026-12-01 00:26), so `apps/till/src/state/working-order.ts` is back under its
size cap. It lands separately as A1716.

Two loose ends found in review are fixed here:

- **Pay's Full invoice instead at €0.00.** The Pay screen still offered it on a Counter bill that
  comes to €0.00 (a set menu at €0.00, for example). It now leaves it out once the bill's balance
  reads €0.00 (`state/pay-invoice-choice.ts`), from the bill's balance rather than the basket's own
  sum, because a set menu's price is not in the basket's lines. Commit "Pay offers no Full invoice
  instead on a Counter bill that comes to nothing".
- **A full invoice chosen, then the basket taken down to €0.00.** Cash or the card reader still
  sent the full invoice and the box refused it, with no button left to take the choice back. Now a
  choice held only on the till is dropped, and one already saved to the box (Pay saves it before
  opening; staff can go back and remove items) is first changed back to a receipt on the box, then
  the payment follows as an ordinary receipt. Commit "A Counter basket that comes to nothing pays
  with a receipt, even after Full invoice was chosen". Pinned by four cases in
  `invoice-choice-requests.test.ts`.

Found in the second finish-branch review (2026-12-01) and fixed here:

- **A priced set menu keeps Full invoice.** The panel judges €0.00 by the bill's total, which the
  Counter screen passes as `billTotal` with set-menu prices included, not by the basket's own lines.
  A €14.00 set menu whose dishes add nothing keeps Full invoice; a €0.00 one does not. Pinned in
  `till-counter-screen.set-menus.test.ts`. So option (c)'s "That includes the set-menu case" and
  step 2's set-menu line hold only for a set menu priced at €0.00.
- **Pay keeps a saved full invoice at €0.00.** Only **Full invoice instead** is left out; a full
  invoice the bill already holds keeps its line with Change and **Receipt instead**.
- **A sent order keeps its saved full invoice.** The switch to a receipt happens only when Cash or
  Card send the basket with the payment, and never when a sent order is collected.
- **A lost answer to the switch pays nothing.** The till reads the order to learn whether the switch
  landed, keeps the basket's unsaved edits unless another device changed the order, and a later tap
  pays.

Corrections to the text above: the box refuses a full invoice on a payment that carries the basket,
whatever its total, but a Counter bill closed at €0.00 without its basket issues a saved F1, so
"A555 also refuses a full invoice on any zero-total Counter bill however it was saved" (gap 1),
option (a)'s "however it was saved" and option (b)'s "the same refusal applies" are too broad
(recorded for the owner in `docs/backlog/fiscal.md`, A231). The branch adds about 90 lines of product
code and about 470 lines of tests, not 10 and 80. The over-limit sale, the "For the reviewer" check
that it can be sold and the "Questions" line about keeping its fix all move with A1716. A €0.00
set menu still cannot be paid through Pay, as on main; recorded in `docs/backlog/till.md`.
