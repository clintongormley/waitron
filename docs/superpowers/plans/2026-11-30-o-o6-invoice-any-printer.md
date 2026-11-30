# O6: the full invoice on any of the device's printers (lane O, TILL-REDESIGN-PAY-2)

What staff get once it lands: on the full invoice's screen, **Printer** lists every A4 printer this
device may print invoices on, office printers first ("Office (A4)", "Back office (A4)"), then the
receipt printer this device prints on now ("Bar (receipt)"). It starts where it starts today: on
the device's own A4 invoice printer when it has one, otherwise on receipt paper. A waiter can send
one customer's invoice to the back office without changing where the device prints every later
invoice. The invoice, its number and what is filed with the tax agency stay exactly as they are; only
the paper it is printed on can be a different printer.

Sources: spec §7.4 ("Print has one dropdown listing every printer — A4 printers and receipt printers
alike — defaulting to the office printer"; the owner's words, 2026-11-26: "perhaps it is printed vs
email, with a dropdown for the printers"), §7.3, §7.11 (`q` 4's look), §12, §13, §14.5; frame `q` 4
(`html/q-light.html`, `q-dark.html`: a closed "Printer · Office (A4)" dropdown, the open list not
drawn; caption "every printer, A4 and receipt printers alike"); `r` 3 for O5c; the order plan's O6
row and its point 3; the O5 plan's question 3, cleared by the watcher on 28 November at 04:17
(lane O `questions.md`: "O5c its own PR after O4c and O6, landed by the owner"). Lines are `main` at
`76be3cd494`, read, not run, unless a run is named.

## Should this exist?

1. **The need**, in the owner's words above: one Printer list on the invoice screen. What staff can
   use after O6: any A4 printer their device's profile offers for invoices, chosen per bill, plus
   their own receipt printer by name. **Still unavailable:** a receipt printer other than the one the
   device prints on now (question 1). The simplest alternative is to change nothing: a waiter can
   already change the device's invoice printer under ☰ Equipment, and the screen then offers it
   (`invoice-details-screen.ts:113-115`). That takes two trips and moves every later invoice from
   that device too. O6 is the smallest change that gives one choice per bill. It adds nothing staff
   would not see.
2. **True size**, estimated: about 9 files, about 150 product lines and 300 test lines changed, no
   generated files, no stored shape changed, no migration. Later work touches no more files because
   of it; O5c gets a list it would otherwise build itself.
3. **Who approved it**: the spec's Status line (pass 1 approved by the owner on 2026-11-26, spec
   lines 3-4); the watcher's clearance of the order plan (26 November 21:47, order plan line 17).
   This plan is not yet cleared. The owner lands the PR (order plan, point 3).

## The code as it stands

- **What the server accepts.** `checkedInvoiceChoiceDelivery` (`apps/server/src/invoice-choice-delivery.ts:26-65`)
  takes receipt paper (`:40`), email (`:52-64`), or A4 only when the A4 printer named is the staging
  device's own invoice printer (`:43-48`), which `resolveInvoicePrinter` resolves from the device's
  choice or its profile's default (`receipt-print.ts:173-183`); anything else is
  `invoice_delivery.printer_invalid`. Its only caller is `setOrderInvoiceChoice`
  (`working-order-invoice.ts:176-183`), reached by `PUT /api/working-orders/:id/invoice-choice`
  (`till-working-order-routes.ts:300-345`), which the table and the Counter both use
  (`till-app.ts:9643-9657`). **Run:** `pnpm exec vitest run src/invoice-choice-delivery.test.ts` in
  `apps/server`: 9 passed, among them "refuses A4 staged on another printer" and "on a receipt
  invoice printer" (`invoice-choice-delivery.test.ts:227-237`).
- **What the till is offered.** `GET /api/invoice-delivery-options` answers one A4 printer at most,
  the device's own, and null when that printer is a receipt printer
  (`till-working-order-routes.ts:373-386`; type `apps/till/src/api/invoice-delivery-api.ts:42-51`).
  **Run:** `pnpm exec vitest run src/bill-payments-api.test.ts -t "invoice printer"`: 11 passed,
  among them that an active A4 the profile does not list is not offered (`bill-payments-api.test.ts:2349-2353`).
  The screen turns that into one "{printer} (A4)" choice (`invoice-details-screen.ts:150-156`), and
  the field block adds "Receipt printer" and any saved choice it cannot confirm
  (`invoice-details-fields.ts:291-298`). The block already takes several printers
  (`invoice-details-fields.ts:52`, `:183`), so O6 changes the screen, not the block.
- **The list O6 reuses already exists.** `readOfferedPrinters(tx, device, "invoice")`
  (`document-printer-offers.ts:204-241`) gives the active printers the device's profile lists for
  invoices, both kinds, by name. The sale's later **Print** uses it (`:133-139`), and so do
  corrective invoices (`corrective-delivery.ts:185-197`). A profile's invoice list is the only one
  that may hold an A4 printer (`packages/layouts/src/device-printers.ts:107-109`, `:179-195`).
  Called with no device it offers every active printer (`document-printer-offers.ts:201-203`), so
  the check must keep refusing A4 when no device stages the choice, as today
  (`invoice-choice-delivery.ts:45-47`).
- **Printer kinds.** There are two, `receipt` and `a4` (`packages/db/src/schema/printers.ts:28`). A
  kitchen printer is a receipt printer a kitchen station names; it reaches this list only if a
  manager puts it on the profile's invoice list. So "every printer" needs no kitchen rule: the
  profile decides (CLAUDE.md §3, a device's profile must allow what the device does).
- **How it prints, and what it never touches.** At payment a staged A4 is reserved on the printer it
  names (`reserveStagedInvoiceDelivery`, `invoice-choice-delivery.ts:68-98`; `reserveInvoiceDelivery`,
  `invoice-delivery.ts:81-93`, which checks only that it is an A4 printer) and laid out as a page
  (`renderInvoicePdf`, `invoice-pdf.ts:14`; claimed by `invoice-page-print.ts:47`). Receipt paper is
  laid out for that printer's own roll width (`formatReceipt` with the printer's settings,
  `receipt-print.ts:291-323`) and goes to the device's receipt printer at that moment
  (`enqueueOriginalReceipt`, `:737-785`, through `printers("receipt")`, `:336`). Neither path writes
  the fiscal record, the chain or the series: a search of `packages/fiscal`, `packages/fiscal-verifactu`
  and `packages/core/src` for `invoiceDelivery`, `pagePrinterId`, `invoice_deliveries` and
  `printJobs` finds nothing (run).
- **A printer that goes away after it was chosen.** Switched off or deleted (deleting switches it
  off, `printer-delete.ts:220`): the payment still issues the invoice and records its A4 original as
  failed (`invoice-delivery.ts:79-93`, `allowInactivePagePrinter`, `invoice-choice-delivery.ts:95`),
  and the sale's Print then offers the device's other printers. Taken off the profile's list between
  opening the screen and pressing Use full invoice: `printer_invalid`, shown under Printer with the
  list read again (`screens/invoice-details-view.ts:67-68`). O6 keeps all three.
- **What a saved choice stores.** A4 keeps the printer's id (`packages/db/src/schema/orders.ts:49-52`);
  receipt paper keeps no id and means "this device's receipt printer when the invoice prints", which
  Pay's line already names live (`state/pay-invoice-choice.ts:40-41`). O6 changes neither shape.

## The PR (one, about three hours)

**Server.**
- `checkedInvoiceChoiceDelivery` takes the staging device's offered invoice printers instead of its
  one invoice printer, and accepts A4 on any active A4 among them. `setOrderInvoiceChoice` passes
  `readOfferedPrinters(tx, { deviceId, profileId }, "invoice")` for a device origin and nothing
  otherwise. The read already names why it takes both kinds (`document-printer-offers.ts:212`); the
  check keeps `kind === "a4"`.
- The options read answers `invoicePrinters` (the A4s of that same list, by name),
  `invoicePrinterId` (the device's own A4 invoice printer when it is on the list, else null: today's
  starting point), and `receiptPrinter` (`{ id, name }` of the printer `resolveReceiptPrinter` gives,
  `receipt-print.ts:139-144`, its name read by id, since `DevicePrinter` carries none, `:57-62`;
  null with none). `invoicePrinter` goes; the till is its only reader (`invoice-details-screen.ts:114`)
  and nothing is live (CLAUDE.md §3, no backwards-compatibility code before production).

**Till.** `invoice-details-screen.ts` builds the list: each A4 as "{printer} (A4)" (`strings.ts:820`),
then this device's receipt printer as "{printer} (receipt)", or today's "Receipt printer" when it has
none. A4 sends `{ medium: "a4", pagePrinterId }` for the one chosen; the receipt printer sends
`{ medium: "receipt" }`. A saved A4 still on the list reopens on it; one no longer listed opens on
the starting point, as a withdrawn printer does today (`:138-143`). The block is unchanged.

**Counter and wide till:** nothing of their own. Every opener (the bill's menu and button, Pay's
link, the Counter) reads the same options and the table and Counter save through the same PUT. One
thing to establish first: a walk-up Counter sale sends its choice inside the payment's basket
(`invoice-choice-requests.test.ts:342-374`), and the payment route's basket reads only `invoiceType`
and `recipient` (`bill-payments-api.ts:457-466`). Read, not run: if the server drops that delivery,
the walk-up's A4 goes through the sale's later Print instead, and O6 makes that path take the
printer chosen, in this PR.

## Tests, written first

- **Server, `invoice-choice-delivery.test.ts`:** stages A4 on a second A4 printer the profile lists
  (fails on `main`); still refuses an id naming no printer, a receipt printer's id, an A4 the profile
  does not list, a switched-off listed one, and any A4 with no device. Today's three refusals keep
  their meaning.
- **Server, options read (`bill-payments-api.test.ts:2349-2399`):** two listed A4s by name, an
  unlisted and a switched-off one left out; `invoicePrinterId` null while the device's invoice
  printer is a receipt printer; `receiptPrinter` named, and null with none.
- **Server, end to end:** stage "Back office" from a device whose own invoice printer is "Office",
  pay: the A4 is queued on Back office, and the sale's type, series and customer match staging on
  Office. The walk-up Counter sale with A4 chosen: the delivery is queued on the chosen printer.
- **Till, `invoice-details-screen.test.ts`:** the list's order and labels; the starting choice; the
  second A4 and the receipt printer each send their body; the generic "Receipt printer" with no
  device receipt printer; a saved A4 reopening on itself, and a delisted one on the start;
  `printer_invalid` under Printer in the new words. **`invoice-choice-requests.test.ts`** gains the
  second A4's literal body; it edits no existing body.

## Words, guides and design-system

- New `invoice.printer_receipt`: "{printer} (receipt)" / "{printer} (ticket)" (Spanish follows
  "Impresora de tickets", `strings.ts:3652`).
- Changed `invoice.delivery_printer_changed` (`strings.ts:831-832`, `:3661-3662`), which says
  "no longer the invoice printer": "This device can no longer print invoices on that printer. Choose
  another, then Use full invoice again." / "Este dispositivo ya no puede imprimir facturas en esa
  impresora. Elige otra y pulsa de nuevo Usar factura completa."
- Guide, `apps/server/src/guide/en/table-service.md:197-204` ("starts on your A4 invoice printer if
  your till has one; choose Receipt printer…") and its Spanish twin (`es/table-service.md:190-197`):
  the list holds your device's A4 printers, then its receipt printer, and starts as before.
- `design-system.md:952-959`: one clause on the Printer list's order.

**Pictures**, never committed: the open Printer list at 390 × 844, light and dark, beside `q` 4;
Spanish; the till at 1280 × 800. Differences listed: the open list (not drawn) and "(receipt)".

## Who lands it

The owner (order plan, point 3): it changes where an invoice is printed. Full review with two Codex
run-it reviews, lane P's "ready for the owner", then the owner's visual OK.

## Questions for the watcher

1. **Which receipt printers.** Recommended: only this device's own, by name. Listing the profile's
   other receipt printers needs a printer id kept with receipt paper, honoured by every place that
   queues a sale's original receipt (`meal-end.ts:168`, `till-sale.ts:310`, `:349`,
   `owed-receipts.ts:325`, `bill-advances.ts:215`): its own PR of about five hours. The device sheet
   (O4) already moves the device's receipt printer, which is where a receipt-paper invoice prints.
   Recorded as a difference from §7.4.
2. **Which A4 printers.** Recommended: those the device's profile lists for invoices, as the sale's
   later Print offers, not every active A4 at the venue.
3. **O5c after O6.** Recommended: the sheet's Invoice printer row lists the same A4s in the same
   order, from one till helper; it keeps the two requests the O5 plan set (the device's invoice
   printer, then the bill's choice). After O6 a failed second request leaves the bill on a printer
   the server still accepts. The sheet's choices for the invoice role come from the same profile
   list (`device-equipment.ts:291-301`).

## Where the code and the spec disagree

- §7.4 lists receipt printers "alike"; O6 lists only the device's own (question 1).
- §7.4's "the office printer" assumes one; O6 starts on the device's own A4 invoice printer, and on
  receipt paper when the manager made a receipt printer the device's invoice printer (the case at
  `bill-payments-api.test.ts:2371-2399`).
