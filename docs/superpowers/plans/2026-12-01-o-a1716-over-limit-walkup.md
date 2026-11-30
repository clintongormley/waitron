# A1716: an over-limit walk-up can be sold at the Counter (lane O)

**For the reviewer:** check the two probes under "How I know"; that the park takes the customer
in the same transaction that opens the order, so a refused choice writes nothing; and that nothing
here changes a record, the chain or the series. Lines are `main` at `af00fb9efe`.

## Should this exist, and the simplest version

Yes, and it is wider than the queue says. Today a Counter sale over the simplified-invoice limit
(the box's `simplifiedInvoiceLimit`, €3,000 in Spain) cannot be paid, sent or held at all:

1. **Empty basket, first item over the limit:** refused, and since #4800 there is no Full invoice
   button to tap (A1697's finding).
2. **Basket already holding items:** staff choose **Full invoice**, the basket then accepts items
   past the limit, but **Pay** is refused by the box with "…Choose Full invoice, or remove items",
   though Full invoice is already chosen. Measured, see probe 2.

Both have one cause: every Counter park (`parkOrder` in `till-app.ts:7785`, `:8825`, `:21640`)
sends the basket without the customer and saves the customer afterwards (`#saveInvoiceChoice`,
`:9471`), and the box refuses to open an over-limit order with no customer
(`working-order-open.ts:317`). So the core fix is the park carrying the customer. That alone
fixes case 2.

**Simplest version (recommended, question 1):** for case 1, the refusal carries a **Full invoice**
button; it opens the customer form; after **Use full invoice** staff tap the item again, which the
basket now accepts. The till remembers nothing about the refused item, so the three wrong-item
cases the reviewers found cannot happen. The watcher's version adds the item by itself; its extra
cost is under "If the item is added by itself".

A correction to the brief: the order-opening code (`createOpenOrder`, `working-order-open.ts:112`)
does accept a customer (`:137-163`, `:317-319`), but no product code passes one today; only tests
do (`invoice-recipient-flow.e2e.test.ts:121`). Bill moves use a different `invoiceChoice`
(`merge-invoice.ts`). It also does not save how the invoice is sent (print or email), which
`setOrderInvoiceChoice` does (`working-order-invoice.ts:176-199`). So the park has to save that too.

## What staff see

- **Empty basket, first item over the limit:** the existing message (EN "This would take the
  order over €3,000.00, the limit for a simplified invoice. Choose Full invoice, or remove
  items."; ES `strings.ts:5259`) gains a **Full invoice** button, reusing the `invoice.full` text,
  so there are no new words. Tap it: the customer form opens. **Use full invoice**: back on the
  Counter, message gone; tap the item, it goes in; **Pay** opens the Pay screen; paying in full
  issues the full invoice. **Back** on the form changes nothing.
- **Phone:** the item is tapped in the open menu, which covers the message. That refusal closes
  the menu (`#showMenu(false)`, `till-counter-screen.ts:669`) and scrolls the message into view.
- **Basket already holding items:** the same screens as today. Pay, Send and Hold now work.
- **A till with full invoices off:** no button. The box always sends `fullInvoices: true`
  (`till-setup.ts:154`, since #2122), so this happens only before the till's start read
  arrives (`till-app.ts:2738`, `:10505`). Question 3.

## Server change

- `POST /api/working-orders` (`till-working-order-routes.ts:67`) takes an optional
  `invoiceChoice: { invoiceType, recipient, delivery? }`, shaped like the invoice-choice route's
  body (`:306-319`). It works out whether email is available as that route does (`:320-327`):
  move those lines into a small helper both routes call.
- `parkOrder` (`working-order-open.ts:323`) hands the choice to `createOpenOrder` inside its
  existing `withTransaction` (`:334`), with `recipientNameMaxLength` from `deps.backend`. Then,
  in the same transaction, it checks the delivery with `checkedInvoiceChoiceDelivery`
  (`invoice-choice-delivery.ts:26`, source `{ kind: "order" }`) and saves `invoiceDelivery`. Put
  that step in a new `apps/server/src/park-invoice-choice.ts`.
- No new error codes. It reuses `management.request_invalid` (field `invoiceChoice`/`recipient`),
  `invoice.recipient_invalid`, `invoice_delivery.printer_invalid`,
  `invoice_delivery.email_unavailable`, and `sale.total_exceeds_simplified_limit` for a choice
  without a customer. A park without a choice behaves exactly as today. A re-sent park still
  replays the saved order (`:349` onwards).

## Till change

- `TillApi.parkOrder` (`api/client.ts:432`) gains `invoiceChoice?`. A new
  `apps/till/src/state/park-invoice-choice.ts` answers `{ invoiceChoice }` only when this till
  holds a Full invoice choice for the basket and the basket's total is over the limit, and the
  three park calls spread it in. Below the limit every park is unchanged (question 2). After a
  park that carried it, the choice is marked saved and `#saveInvoiceChoice` sends nothing for a
  saved choice. Trace its four callers (`:7803`, `:8840`, `:11231`, `:21676`) first.
- The refusal handler (`till-app.ts:1847-1860`) gives `{ overLimit, fullInvoice: true }` when the
  basket is empty and full invoices are on. `counter-error-message.ts:124` draws the button. The
  button opens `#askInvoiceRecipientForOrder` (`:6191`). There is no change to `working-order.ts`.
- `till-app.ts` has 95 lines left under its cap of 25,250 (it has 25,155). Keep its additions
  under about 25 and put the rest in the new file.

## If the item is added by itself (the watcher's version)

The basket's refusal event carries a way to add that item again. `working-order.ts` has 12 lines
left under its cap of 1,250 (it has 1,238), so the limit check moves to a new
`state/basket-limit.ts` if it does not fit. A new `state/over-limit-add.ts` holds the item for the
basket's id and load count (`loadGeneration`). Any change to the basket, a reload, another
refusal, a change of signed-in person, or **Back** on the form drops it. **Use full invoice** adds
it once, only while the basket is still that empty basket. The three wrong-item probes become
tests: they must add nothing. About +50 product and +120 test lines more.

## Tests first, each at the layer that owns it

- **Server** (`simplified-limit.test.ts`, beside `:745`, which stays): an over-limit park with
  an F1 customer opens the order with that customer and delivery. With a simplified invoice
  choice, no customer, a bad customer or a bad printer, the park is refused with its code and
  writes no order. A re-sent park replays.
- **End to end:** I found no test that drives the till against a real box. The closest is
  `invoice-recipient-flow.e2e.test.ts`. Add one case there: park over the limit with the customer
  over HTTP, pay in cash, then check one F1 sale and one record for that customer
  (`issued()`, `state()`).
- **Till**, in a new `till-app-over-limit-walkup.test.ts`, with real taps (`userEvent.click`):
  the empty-basket path through to the Pay screen (one park carrying the choice, no separate
  choice save); **Back** adds nothing; at a 390 px width, the point at the button's centre is the
  button; full invoices off draws no button; case 2 through Pay, Send and Hold; below the limit,
  the park carries no choice and the separate save still runs.

**Size:** about +40 product and +120 test lines on the server; about +45 product and +220 test
lines in the till. **Fiscal:** no change to records, the chain, the series, the golden huella or
inmutabilidad. Issuing still goes through the existing payment path. The change does decide which
orders can become full invoices, so it gets the full finish-branch wave with two Codex reviews,
and the owner lands it. **Pictures:** phone (390) and till (1024), light and dark, English and
Spanish: the message with its button, the form, and the basket after the item goes in. No frame
shows this message, so ask lane P for a look. **Guide:** no change; staff find the button by
trying.

## How I know (ran, then deleted)

1. Server, in a throwaway copy of `simplified-limit.test.ts`: `pnpm exec vitest run
   src/a1716-probe.test.ts --reporter=default -t PROBE` gave 3 passed. A park over the limit
   that sends an `invoiceChoice` today gets 409 `sale.total_exceeds_simplified_limit`
   (3000.01 over 3000.00), and no order is written. `createOpenOrder` with an F1 customer opens
   the same basket (`open`, `F1`, tax id saved). Without the customer, the same call is refused.
2. Till, a throwaway browser test: a €5 item, the basket's **Full invoice** chosen, then a €30
   item over a €20 limit. The basket accepted it (total 35.00). **Pay** sent a park holding only
   `id, lines, label, dining`, with no choice save. Given the box's refusal from probe 1, the Pay
   screen did not open, and the message asked for Full invoice again. 1 passed. If the till sent
   the customer, the park would have held it.

Read, not run: everything else cited above.

## Questions for the watcher

1. Should the refusal's button only choose Full invoice, with staff tapping the item again
   (recommended: about 50 fewer product lines, no remembered item, and none of the three
   wrong-item cases), or add the item by itself, as decided at 23:51?
2. Should the park carry the customer only when the basket is over the limit (recommended: every
   flow that works today stays the same), or on every Full invoice park? Then a refused delivery
   would stop the whole park, where today the basket is saved first and Hold even goes through
   with a note (`till-app.ts:8838-8846`).
3. On a till with full invoices off, drop the button only, with no new wording (recommended:
   the box never sends that state)?
