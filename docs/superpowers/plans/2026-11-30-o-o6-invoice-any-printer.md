# O6: the full invoice on any of the device's A4 printers (lane O, TILL-REDESIGN-PAY-2)

What staff get once it lands: on the full invoice's screen, **Printer** lists every A4 printer this
device's profile offers for invoices, office printers first ("Office (A4)", "Back office (A4)"),
then "Receipt printer" as today. It starts where it starts today: on the device's own A4 invoice
printer when it has one, otherwise on receipt paper. A waiter can send one customer's invoice to the
back office without changing where the device prints every later invoice. The invoice, its number
and what is filed stay as they are; only the A4 printer it goes to can differ. Whether receipt
printers are listed by name too is the owner's question (question 1).

Sources: spec §7.4 ("Print has one dropdown listing every printer — A4 printers and receipt printers
alike — defaulting to the office printer"; the owner, 2026-11-26: "perhaps it is printed vs email,
with a dropdown for the printers"), §7.3, §7.11, §7.12 item 1, §12, §13, §14.5; frame `q` 4
(`html/q-light.html`, `q-dark.html`: a closed "Printer · Office (A4)", the open list not drawn);
`r` 3 for O5c; the order plan's O6 row and point 3; lane O `questions.md:246` (O5c after O6, landed
by the owner); the fresh read `~/waitron-campaign-o/receipts/o6-plan-read.md`, whose findings I
checked against the code before using. Lines are `main` at `76be3cd494`, read, not run, unless a run
is named.

## Should this exist?

1. **The need**, in the owner's words above: one Printer list on the invoice screen. After O6, staff
   can choose any A4 printer their profile offers, per bill. **Still unavailable:** a receipt printer
   chosen by name (question 1), and printing the invoice again later on a printer other than the
   device's own invoice printer (question 2). Simplest alternative: change nothing, since ☰ Equipment
   moves the device's invoice printer and the screen then offers it (`invoice-details-screen.ts:113-115`);
   that is two trips and moves every later invoice too. O6 pays off only where one profile lists two
   or more A4 printers; with one, nothing staff see changes. That trade is the owner's, who lands it.
2. **True size**, estimated: about 12 product and doc files and 20 test files, about 120 product
   lines and 350 test lines, of which about 50 are the same one-field addition to 15 till test files'
   options (`rg -l emailNeedsReceiptContact apps/till/src -g '*.test.ts'`: 15 files, 49 places). No
   generated files, no stored shape, no migration. About four to five hours: one PR, at the edge.
3. **Who approved it**: the spec's Status line (spec lines 3-12); the watcher's clearance of the
   order plan (order plan line 17). This plan is not yet cleared. The owner lands the PR.

## The code as it stands

- **What the server accepts.** `checkedInvoiceChoiceDelivery` (`apps/server/src/invoice-choice-delivery.ts:26-65`)
  takes receipt paper (`:40`), email (`:52-64`), or A4 only on the staging device's own invoice
  printer (`:43-48`, from `resolveInvoicePrinter`, `receipt-print.ts:173-183`); otherwise
  `invoice_delivery.printer_invalid`. Its one caller is `setOrderInvoiceChoice`
  (`working-order-invoice.ts:176-183`), behind `PUT /api/working-orders/:id/invoice-choice`
  (`till-working-order-routes.ts:300-345`), which a table and a saved Counter order both use
  (`till-app.ts:9643-9657`). **Run** in `apps/server`: `pnpm exec vitest run src/invoice-choice-delivery.test.ts`,
  9 passed, among them the refusals of another printer and of a receipt invoice printer (`:227-237`).
- **What the till is offered.** `GET /api/invoice-delivery-options` answers at most the device's own
  A4 invoice printer (`till-working-order-routes.ts:373-386`; type `apps/till/src/api/invoice-delivery-api.ts:42-51`).
  **Run:** `pnpm exec vitest run src/bill-payments-api.test.ts -t "invoice printer"`, 11 passed,
  among them that an A4 the profile does not list is never offered (`bill-payments-api.test.ts:2349-2360`).
  The screen makes it one "{printer} (A4)" choice (`invoice-details-screen.ts:150-156`); the field
  block adds a fixed "Receipt printer" and any saved choice it cannot confirm
  (`invoice-details-fields.ts:291-298`), and already takes several printers (`:52`, `:183`).
- **The list O6 reuses.** `readOfferedPrinters(tx, device, "invoice")` (`document-printer-offers.ts:204-241`)
  gives the active printers the device's profile lists for invoices, both kinds, by name. Its only
  product users are corrective invoices (`corrective-delivery.ts:185-197`, `:293`); `readDocumentOffers`,
  its other caller, has none outside tests (`rg readDocumentOffers apps packages`). With no device it
  offers every active printer (`:201-203`), so the check must keep refusing A4 without a device
  (`invoice-choice-delivery.ts:45-47`). A device origin carries no profile id
  (`packages/shared/src/origin.ts:37-39`); `offeredInvoicePrinter` already reads it (`corrective-delivery.ts:186-189`).
  Printer kinds are `receipt` and `a4` (`packages/db/src/schema/printers.ts:28`); a kitchen printer
  is a receipt printer, on this list only if a manager put it there.
- **Receipt paper names no printer.** It prints on the receipt printer of the device that prints it:
  Print the bill's (`meal-end.ts:117`), the device that prints after payment (`till-sale.ts:347-348`),
  or the device a sale is owed on (`owed-receipts.ts:303-305`). So it keeps today's label
  "Receipt printer": a name staged on one device could be wrong when another device pays.
- **Nothing fiscal reads the printer.** A staged A4 is reserved at issuing (`invoice-choice-delivery.ts:68-98`,
  `invoice-delivery.ts:81-93`, which checks only that it is an A4 printer) and laid out as a page
  (`invoice-pdf.ts:14`); receipt paper is laid out for that printer's roll width
  (`receipt-print.ts:291-323`). A search of `packages/fiscal`, `packages/fiscal-verifactu` and
  `packages/core/src` for `invoiceDelivery`, `pagePrinterId`, `invoice_deliveries` and `printJobs`
  finds nothing (run).
- **A chosen A4 printer that goes away.** Switched off, or deleted (`deletePagePrinter` switches it
  off and clears device and profile references but not a staged bill, `page-printers.ts:184-196`):
  a payment still issues and records the A4 original failed (`invoice-delivery.ts:79-93`); **Print
  the bill refuses** with `meal_end.delivery_unavailable` and issues nothing (`meal-end.ts:183-203`;
  **run:** `pnpm exec vitest run src/meal-end.test.ts -t "switched off since"`, 1 passed). Afterwards
  the till can retry a failed A4 original on its own printer while that printer is on
  (`invoice-delivery-status.ts:499-510`), else print on the device's own invoice printer
  (`till-sale-receipt-routes.ts:192-199`). Taken off the list before the save: `printer_invalid`
  under Printer, and the list is read again (`till-app.ts:20925-20933`).

## The PR

**Server.** Move `offeredInvoicePrinter`'s read beside `readOfferedPrinters` as one function giving a
device's offered invoice printers; corrective invoices use it unchanged. `checkedInvoiceChoiceDelivery`
takes that list instead of the one invoice printer and accepts A4 on any active A4 in it.
The options read keeps `invoicePrinter` (the starting point, unchanged in meaning) and adds
`invoicePrinters`: the list's A4 printers by name.

**Till.** `invoice-details-screen.ts` lists each of `invoicePrinters` as "{printer} (A4)" and sends
`{ medium: "a4", pagePrinterId }` for the one chosen; the block's fixed "Receipt printer" stays, so
the block does not change. A saved A4 still offered reopens on it; one this device is not offered,
because it was taken off the list or the bill was staged on a device with another profile, opens on
this device's starting point, so saving there moves it (Pay's line then reads "Printed on A4",
`state/pay-invoice-choice.ts:38-39`). Every opener (the bill's menu and button, Pay's link, the
Counter) reads the same options, so the table, the Counter and the wide till need nothing of their own.

## Tests, written first

- `invoice-choice-delivery.test.ts`: stages A4 on a second listed A4 (fails on `main`); still refuses
  an id naming no printer, a receipt printer's id, an unlisted A4, a switched-off listed one, and A4
  with no device.
- Options read: two listed A4s by name, an unlisted and a switched-off one left out,
  `invoicePrinter` unchanged.
- End to end (`bill-payments.test.ts`): stage "Back office" from a device whose invoice printer is
  "Office", pay: the A4 job's printer and the delivery row's printer are Back office. `meal-end.test.ts`:
  the same staged printer switched off refuses Print the bill and records nothing.
- Till: `invoice-details-screen.test.ts` for the order, the start, the second A4's body, reopening
  as above, and `printer_invalid` in the new words; `invoice-choice-requests.test.ts` gains that
  literal body and edits none.

## Words, guides and design-system

- Changed `invoice.delivery_printer_changed` (`strings.ts:831-832`, `:3661-3662`, "no longer the
  invoice printer"): "This device can no longer print invoices on that printer. Choose another, then
  Use full invoice again." / "Este dispositivo ya no puede imprimir facturas en esa impresora. Elige
  otra y pulsa de nuevo Usar factura completa."
- Guide `apps/server/src/guide/en/table-service.md:197-200` and `es/table-service.md:190-194`:
  Printer lists your device's A4 printers, then Receipt printer, and starts as before.
- `design-system.md:952-959`: one clause on the list's order.

**Pictures**, never committed: the open list at 390 × 844, light and dark, beside `q` 4; Spanish; the
till at 1280 × 800. Difference listed: the open list is not drawn.

## Who lands it

The owner (order plan, point 3). Full review with two Codex run-it reviews; lane P's "ready for the
owner"; the owner's visual OK.

## Questions

1. **For the OWNER, through the watcher: are receipt printers listed by name?** §7.4 says "A4
   printers and receipt printers alike"; O6 as written narrows that. **A** (this plan): A4 printers
   by name, then "Receipt printer", meaning whichever device prints it. A receipt printer a manager
   made the device's invoice printer (the case at `bill-payments-api.test.ts:2371-2399`) is not
   listed, the screen starts on receipt paper as today, and corrective invoices on the same device
   offer more (`corrective-delivery.ts:208-233`). **B**: also every receipt printer on the list,
   kept with the bill as receipt paper plus a printer id. The printing exists: corrective invoices
   print on a chosen receipt printer through a substitute lookup (`corrective-delivery.ts:476-483`,
   `:530-572`), and an original could be sent there in one place, `enqueueOriginalReceipt`, which
   takes a lookup already (`receipt-print.ts:737-785`). The stored choice's readers would change
   (`parties.ts:62-71`, `deferred-close.ts:442-447`, `deferred-close-api.ts:72-81`,
   `state/pay-invoice-choice.ts:32-42`), and the screen after payment would name that printer.
   Estimated about three hours more, from these sites, not measured. Recommendation: build A as O6;
   B as O6b if the owner wants the spec's words in full.
2. **Printing again on another A4 after the sale.** The till offers only its own invoice printer
   (`till-sale-receipt-routes.ts:192-199`, `transaction-receipt-api.ts:336-339`) and takes the first
   printer offered (`screens/ticket-delivery.ts:81-83`), so an invoice sent to Back office can be
   printed again there only by retrying a failed original. Recommendation: not in O6; R3's Print
   again sheet (order plan R3, spec §7.12 item 1) widens that read to the same list.
3. **Which A4 printers.** Recommendation: those the device's profile lists for invoices, not every
   active A4 at the venue: a device's profile must allow what it does (CLAUDE.md §3), and corrective
   invoices already offer this list.
4. **O5c after O6.** Recommendation: the sheet's Invoice printer row lists the same A4s in the same
   order (its choices come from the same profile list, `device-equipment.ts:291-301`) and keeps the
   two requests the O5 plan set; after O6 a failed second request leaves the bill on a printer the
   server still accepts.

## Where the code and the spec disagree

- §7.4 lists receipt printers "alike"; O6 does not name them (question 1).
- §7.4's "the office printer" assumes one; O6 starts on the device's own A4 invoice printer.
- **Found, not fixed in O6, for the watcher:** the till offers a full invoice on a walk-up Counter
  sale and sends it inside the payment (`till-app.ts:6637-6653`, pinned by
  `invoice-choice-requests.test.ts:342-374`), and the server refuses any full invoice there with
  `sale.full_invoice_unavailable` (`bill-payments.ts:379`, `till-sale.ts:178-186`), as the owner
  decided in A555 (`docs/backlog/fiscal.md:1265-1276`: full invoices "saved before Pay"). The fresh
  read ran it: F1 answered 409 with no print job, F2 answered 200 with one. The fix is the till's
  (save the choice before paying, or not offer it), never the server's.
