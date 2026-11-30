# O6: the full invoice on any printer the device's profile lists, by name (lane O, TILL-REDESIGN-PAY-2)

What staff get once every part lands: on the full invoice's screen, **Printer** lists every printer
this device's profile lists for invoices, by name, under two headings, "A4 printers" then "Receipt
printers". The device's own invoice printer is at the top, with a second line "This phone's invoice
printer" ("This till's…" on a till); the device's own receipt printer is always in the list, so an
invoice can always go on receipt paper, as today. Closed, the field reads "Office (A4)" or
"Terrace (receipt)" ("Barra (ticket)" in Spanish). The choice is for that bill only, and it is used
when the device it was chosen on takes the payment; when another till or phone takes it, the invoice
prints on that device's own invoice printer, which its Pay screen names and lets staff change (the
owner, 13:25; see "The owner's answer to question 1"). The invoice, its number and what is filed do
not change; only where the paper comes out can.

Two pieces of work, each cut in two so that every PR is near the lane's three hours (question 6),
plus one PR the owner's answer to question 1 added:
- **(a) A4 printers by name, and the shared list.** (a1) server, (a2) till.
- **(b0) The full invoice follows the paying device** (server and two small till reads).
- **(b) Receipt printers chosen by name.** (b1) server, (b2) till.

Question 1 was answered by the owner at 13:25. The parts once marked **[Q1]** are rewritten in "The
owner's answer to question 1, and what changes", and in (b1) and (b2) below.

Sources: the owner's request of 30 November, 09:45 ("We should show all of the invoice capable
printers available on the profile"; lane O `questions.md:535`), the mock-ups
`~/waitron-campaign-o/receipts/o6-mockup/` (`README.md`, `1-phone-all-printers-light.png`,
`2-phone-receipt-only-light.png`, `3-till-1024-light.png`), the owner's "Matches" at 10:15 and the
watcher's instruction to split the plan (`questions.md:544`); spec §7.4 and §7.7; frame `q` 4
(`html/q-light.html`, a closed "Printer · Office (A4)", the open list not drawn); the order plan's
O6 row and point 3; the fresh reads `~/waitron-campaign-o/receipts/o6-plan-read.md` and
`o6-plan-read-2.md`, whose findings are applied here.

Lines are `main` at `8a2624bb2a`, read, not run, unless a run is named. Between `dec2bb5ced`, where
the second read checked them, and `70a314da3c`, no cited code file changed (`git diff --stat
dec2bb5ced 70a314da3c -- apps/server/src apps/till/src packages/ui/src/components/wt-combobox.ts
packages/db packages/layouts/src`: none of them listed); the two cited files that did change,
`design-system.md` and `0000_baseline.sql`, still hold the cited text at the cited lines. Between
`70a314da3c` and `8a2624bb2a` (`git diff --stat` over the same paths plus `docs/developers`), the
cited files that changed are `orders.ts` (the column moved from `:108` to `:109`, cited below as
`:109`), `core.sql` (now eight comparisons from `:852`, cited below), and the English and Spanish
`table-service.md` guides, `design-system.md` and `0000_baseline.sql`, whose cited lines are
unchanged (compared line by line with `diff`). `apps/till` did not change. The three runs named
below were made in this worktree (code `76be3cd494`, the files they exercise unchanged since) and
reproduced by the second read on `dec2bb5ced`.

## Should this exist?

1. **The need**, in the owner's words: "show all of the invoice capable printers available on the
   profile", and spec §7.4: "Print has one dropdown listing every printer — A4 printers and receipt
   printers alike". He approved the drawn list at 10:15. Simplest alternative: change nothing, since
   ☰ Equipment moves the device's invoice printer and the screen then offers it
   (`invoice-details-screen.ts:113-115`); that is two trips, and every later invoice moves too. (a)
   pays off where a profile lists two or more A4 printers; (b) where it lists two or more receipt
   printers. (b) is the larger part, and the part to keep tight. The owner asked for both and lands
   them.
2. **True size**, estimated from the sites traced below, not measured: about 350 product and doc
   lines in 34 file changes (some files change in more than one PR), and about 750 test lines, of
   which about 80 are a one-line fixture change in 18 till test files, across four PRs (sizes per
   PR below). No
   generated files, no migration.
3. **Who approved it**: the owner, 2026-11-30 10:15, "Matches", recorded by the watcher in lane O
   `questions.md:544` under "WATCHER 2026-11-30 10:15 — O6", which also holds the instruction to
   revise this plan into two PRs and send it for clearance. What he saw: the three light pictures
   and the proposal at `questions.md:537-542`, also in the mock-up `README.md`. Also the spec's
   Status line (spec lines 3-12) and the watcher's clearance of the order plan (order plan line 17).
   This plan: cleared by the watcher on 2026-11-30 at 11:03 (lane O `questions.md:578`) for (a1),
   (a2) and every part of (b1) and (b2) not marked **[Q1]**; question 1 went to the owner (answered
   13:25, below). This
   revision makes the two changes that clearance asked for (the line budget in "Files near their
   size limit" and the test lists).

## The code as it stands

- **What the server accepts.** `checkedInvoiceChoiceDelivery` (`apps/server/src/invoice-choice-delivery.ts:26-65`)
  takes receipt paper and stores it as `{ medium: "receipt" }` whatever else was sent (`:40`), email
  (`:52-64`), or A4 only on the staging device's own invoice printer (`:43-48`, from
  `resolveInvoicePrinter`, `receipt-print.ts:173-183`); otherwise `invoice_delivery.printer_invalid`.
  Its one caller is `setOrderInvoiceChoice` (`working-order-invoice.ts:176-183`), behind
  `PUT /api/working-orders/:id/invoice-choice` (`till-working-order-routes.ts:300-349`), which a
  table and a saved Counter order both use (`till-app.ts:9654-9668`, `:20896`). Once the bill has a
  sale the choice is refused (`working-order-invoice.ts:112-121`). **Run**:
  `pnpm exec vitest run src/invoice-choice-delivery.test.ts` in `apps/server`, 9 passed, among them
  the refusals of an unknown printer, a receipt invoice printer and no invoice printer (`:228-237`).
- **What the till is offered.** `GET /api/invoice-delivery-options` answers at most the device's own
  A4 invoice printer (`till-working-order-routes.ts:373-387`; type
  `apps/till/src/api/invoice-delivery-api.ts:42-51`). Its only product reader is the screen
  (`invoice-details-screen.ts:76`, `:114`). **Run:**
  `pnpm exec vitest run src/bill-payments-api.test.ts -t "invoice printer"`, 11 passed, among them
  that an A4 the profile does not list is never offered and that a receipt invoice printer is not
  offered (`bill-payments-api.test.ts:2349-2399`). The screen makes one "{printer} (A4)" row
  (`invoice-details-screen.ts:150-156`); the field block adds a fixed "Receipt printer" row
  (`invoice-details-fields.ts:291-298`) and draws the list in a `wt-combobox` without
  `preserve-order` (`:704-712`), so the dropdown sorts rows by name within each heading
  (`packages/ui/src/components/wt-combobox.ts:493-511`). The dropdown already draws headings
  (`group`, `:25-26`), muted second lines (`description`, `:38-40`) and a different closed text
  (`valueLabel`, `:45-47`); the second read ran a browser probe with this plan's rows, with and
  without `preserve-order`, and saw both orders. The block's option type takes only value and label
  (`invoice-details-fields.ts:52`). The whole "Send the invoice" block shows only when there is an A4
  invoice printer, email, a saved choice other than receipt paper, or it was shown before
  (`#sendOffered`, `invoice-details-screen.ts:145-148`). A saved A4 the screen cannot confirm,
  because the options read failed, gets a "Saved choice: A4" row and is sent back unchanged
  (`#savedUnoffered`, `:121-128`); any saved receipt choice counts as plain receipt paper (`:132`).
- **The profile's list.** `readOfferedPrinters(tx, device, "invoice")` (`document-printer-offers.ts:204-241`)
  gives the active printers the device's profile lists for invoices, both kinds, sorted by name. It
  keeps a belt printer whoever holds it (`:234`), because the invoice role does not follow holding;
  only the receipt and payment-slip roles do (`packages/layouts/src/device-equipment.ts:34-39`). Its
  only product users are corrective invoices (`corrective-delivery.ts:185-197`, `:293`), which offer
  no printers at all to a device whose profile may not print receipts (`readCorrectivePrinters`,
  `:286-298`; `deviceMayPrintReceipts`, `receipt-print.ts:93-103`). With no device it gives every
  active printer (`document-printer-offers.ts:201-203`), so a check built on it must keep refusing
  without a device (`invoice-choice-delivery.ts:45-47`). A device origin carries no profile id
  (`packages/shared/src/origin.ts:37`); `offeredInvoicePrinter` reads it (`corrective-delivery.ts:186-189`).
  A device's own invoice printer is its choice, else its profile's default, whichever kind
  (`receipt-print.ts:168-183`; `device-equipment.ts:246-256`, which does not check the profile still
  lists it), so the new list adds it when the profile's list lacks it, and nothing accepted today
  is refused.
- **Receipt paper names no printer.** It prints on the receipt printer of the device that prints
  it, through that device's receipt role only (`resolvePrinterAndReceipt`, `receipt-print.ts:336`):
  Print the bill's (`meal-end.ts:117`, `:120`, `:168`), the device that asks after payment
  (`POST /api/sales/:id/receipt`, `till-sale-receipt-routes.ts:340-360` → `till-sale.ts:348-349`),
  or the device a sale is owed on, ten minutes later, queued even on a switched-off printer
  (`owed-receipts.ts:303-305` → `till-sale.ts:310-313`, `whileSwitchedOff: true`). These three are
  the only places a staged bill's original prints (`git grep enqueueOriginalReceipt`: 10 callers;
  the others are advances, Receipt instead, a correction's replacement and corrective invoices).
  Pay's line names the paying device's own receipt printer for receipt paper
  (`state/pay-invoice-choice.ts:40-41`). So today a device whose invoice printer is a receipt
  printer other than its receipt printer prints a full invoice chosen on receipt paper on its
  receipt printer; its invoice printer is used by the later Print (`till-sale-receipt-routes.ts:192-199`).
- **Printing a corrective on a chosen receipt printer exists.** `sendFiledCorrective` checks the
  printer and calls `enqueueOriginalReceipt` with `receiptPrinterLookup`, a lookup answering the
  chosen printer for the receipt role and the device's own for every other (`corrective-delivery.ts:476-483`,
  fixed to `whileSwitchedOff: false` at `:481`; called at `:529-573`), and passes `printerChosen`
  separately (`:571`; option `receipt-print.ts:748`).
- **What `printerChosen` does to a retry.** A failed receipt original whose delivery row is marked
  `printerChosen` counts as "withdrawn" on a device not offered its printer
  (`invoice-delivery-status.ts:381-404`). For the till, "offered" means only the device's own
  invoice printer (`till-sale-receipt-routes.ts:158-175`, `:192-199`). A withdrawn original's retry
  is refused (`:146`) and the till hides Retry and says "Printing failed on a printer this device
  does not print invoices on." (`till-ticket-view.ts:785-805`, `:873`; `till-app.ts:10037-10043`;
  `strings.ts:710-711`). An unmarked original is retried through its existing job, on the same
  printer (`till-sale-receipt-routes.ts:127-156`), unless that printer was deleted
  (`receipt-print.ts:628-633`).
- **Where the stored choice is read** (`git grep` for `invoiceDelivery|StagedInvoiceDelivery|BillInvoiceDelivery`
  and `medium === "receipt"` in product files): staged by `working-order-invoice.ts:176-188`;
  mapped for the till by `billInvoiceDelivery` (`parties.ts:62-72`), used by `parties.ts:663-665`,
  `working-order-held-read.ts:545-547` and `deferred-close.ts:503`; normalised by
  `deferred-close.ts:441-448`; parsed from the till's held copy by `deferred-close-api.ts:70-90`,
  which refuses any field it does not name (`:73-76`); reserved at issuing, skipping receipt paper,
  by `invoice-choice-delivery.ts:68-98`; read by Print the bill (`meal-end.ts:206-234`); copied whole
  by `merge-invoice.ts:183-203`; in the till, `api/invoice-delivery-api.ts:53-56`,
  `state/bill-state.ts:65-66`, `state/held-invoice.ts:30-32`, `state/deferred-close.ts:141`,
  `till-app.ts:6542`, `:20869`, `state/pay-invoice-choice.ts:32-42` and the screen
  (`invoice-details-screen.ts:121-192`). The column is JSON text (`packages/db/src/schema/orders.ts:49-52`,
  `:109`; `0000_baseline.sql:217`); its shape is a TypeScript type only (`columns.ts:46`); no CHECK
  reads it, and the triggers only compare it whole (`packages/db/triggers/core.sql:852` and seven
  more, `new.invoice_delivery IS old.invoice_delivery`). The second read stored a receipt choice
  with a printer id and ran the ten server files that stage, pay, merge, move, close and print:
  7 exact-value failures, no database error. `working_orders` is not in the configuration export
  (`git grep working_orders` over both `configuration-transfer.ts` files: none).
- **Nothing fiscal reads the printer.** A staged A4 is reserved at issuing as an optional document,
  after the record (`invoice-choice-delivery.ts:68-98`, `invoice-delivery.ts:79-93`); receipt paper
  is laid out for its printer's roll (`receipt-print.ts:291-323`). **Run:** `git grep -n -i -E
  "invoiceDelivery|invoice_delivery|pagePrinterId|printerId|printer_id|printJobs|print_jobs|printers\b"
  dec2bb5ced -- packages/fiscal packages/fiscal-verifactu packages/core/src ':!*.test.ts'`: no
  lines; the same pattern finds 13 lines in `invoice-choice-delivery.ts` (the control). A wider
  `git grep -i printer` over those packages and `packages/fiscal-none` finds only unrelated sheet
  wording and "fingerprint".
- **A chosen A4 printer that goes away.** Switched off, or deleted (`deletePagePrinter`,
  `page-printers.ts:184-196`, clears device and profile references but not a staged bill): a
  payment still issues and records the A4 original failed (`invoice-delivery.ts:79-93`); **Print the
  bill refuses** with `meal_end.delivery_unavailable` and issues nothing (`meal-end.ts:183-203`;
  **run:** `pnpm exec vitest run src/meal-end.test.ts -t "switched off since"`, 1 passed). A staged
  A4 is never checked again against the paying device's profile: issuing reserves it on the stored
  id (`invoice-choice-delivery.ts:87-96`). Taken off the list before the save: `printer_invalid`
  under Printer, and the till reads the list again (`till-app.ts:20937-20946`). All of this stays.
- **The screen after payment** (`till-ticket-view.ts`, shown as the till's `ticket` view,
  `till-app.ts:24089`) says the original is waiting, printing or printed (`:873`), never on which
  printer: `OriginalReceiptPrint` carries no printer (`receipt-print.ts:556-565`, `:576-609`).

## Which device's profile is checked

- **When staff save the choice:** both kinds are checked against the device saving it, the only
  device known then.
- **When the original prints:** a staged A4 is not checked again, as today, which the owner kept
  ("today's behaviour"). A staged receipt printer is checked against the device that prints it,
  because the owner's rule names "taken off the profile's list", and the printing device is the only
  one whose profile the box has at that moment. The two kinds therefore differ after staging
  (question 4). Once (b0) is in, a saved printer is used only when the device that saved it prints
  the invoice, so the printing device checked is the device that saved it.

## Files near their size limit

Limits are in `scripts/product-file-size-limits.json`, read by `scripts/product-file-size.test.ts:5`;
a file not listed may have 1,000 lines (`:10`). Counts are `wc -l` at `8a2624bb2a`. A limit is
never raised for O6: what does not fit goes in a new file.

- **`apps/till/src/till-app.ts`: 25,206 lines, limit 25,250** (`product-file-size-limits.json:38`),
  so 44 lines of room. **Superseded 2026-11-30 afternoon:** `main` at `79c418ce52` holds 25,248
  (`wc -l`), 2 lines of room, and (a2) adds 1 (`git diff --numstat e578c57ff9 b10955fc36`), so (b0)
  and (b2) add none; see "Size limits, again" under the owner's answer. The budget as first written:
  - **(a2), at most 1:** `handheld: this.handheldMode,` in what `#renderInvoiceDetails` passes to
    `renderInvoiceDetails` (`till-app.ts:20948-20954`; `handheldMode` is `:2260`). The list, its
    order, headings and words go in `widgets/invoice-details-screen.ts` (381 lines) and
    `widgets/invoice-details-fields.ts` (837), the options type in `api/invoice-delivery-api.ts`
    (286). `till-app.ts` never reads `invoicePrinter` (`git grep -n "invoicePrinter\b"` over
    `apps/till/src` product files: only `invoice-details-screen.ts:76`, `:114` and
    `invoice-delivery-api.ts:44`), so the rename costs it nothing.
  - **(b2), at most 6:** Print the bill's answer handed on with its fallback pair: the call at
    `:20120`, `#onMealEnded` at `:20124`, its `shown` object at `:20127`, and one name added to the
    import at `:194`. Reading the pair out of the answer goes beside `confirmsTicket` in
    `state/meal-end-refusals.ts` (79 lines). The fallback sentence after payment needs no line here:
    the status object is passed to the ticket view whole (`till-app.ts:24102`;
    `till-ticket-view.ts:182`). Pay's line needs none either: `payInvoiceChoiceFor` already gets the
    device's equipment (`till-app.ts:11312`).
  - **Together:** 25,206 + 1 + 6 = 25,213, 37 under the limit. Other lanes add to this file too, so
    each till PR checks `wc -l` again on its rebased head.
- **`apps/till/src/screens/till-table-order-screen.ts`: 7,470 lines, limit 7,500** (`:34`). Print
  the bill's answer is drawn here (`MealEndShown`, `:535-537`; `#mealEndOutcome`, `:5449-5455`), not
  in `till-app.ts`. (b2) adds at most 3 lines (a field on `MealEndShown`, an import, a call in
  `#mealEndOutcome`): 7,473. The sentence itself goes in a new
  `apps/till/src/widgets/invoice-fallback-note.ts`, shared with the ticket view.
- **`apps/till/src/screens/till-ticket-view.ts`: 1,065 lines, limit 1,250** (`:35`). (b2) adds the
  call to the shared sentence, a few lines.
- **`apps/server/src/receipt-print.ts`: 878 lines at `79c418ce52`, no listed limit, so 1,000.**
  `receiptPrinterLookup` and the staged printer's lookup now go in (b0)'s new
  `apps/server/src/staged-invoice-printer.ts`, not here; (b1) adds only the two names in
  `readOriginalReceiptPrints`, about 20 lines, to about 900.
- **`apps/server/src/parties.ts`: 917 lines, no listed limit.** (b1) adds one mapped field, about 2
  lines.
- Every other product file the plan changes, besides `invoice-details-fields.ts` (837, named
  above), is under 800 lines (`wc -l`); the largest is
  `apps/till/src/api/floor-api.ts` (786), which gains the optional pair on `EndedMeal` (`:58`).
  `strings.ts` is outside the check (`product-file-size.test.ts:60`).

## PR (a1): the server offers and accepts every listed A4 printer

_As built (2026-11-30): `readInvoicePrinterChoices` reads the device's printer equipment once and
takes the profile id from it, instead of calling `readOfferedPrinters` and the profile-id read named
below; it shares `offeredOn` with `readOfferedPrinters`, and `ownInvoicePrinter` with
`resolveInvoicePrinter`._

- `document-printer-offers.ts`: `readInvoicePrinterChoices(tx, origin)` beside
  `readOfferedPrinters`, built on it and on the profile-id read `offeredInvoicePrinter` already does
  (shared, not copied). In (a1) it answers, by name: the listed active A4 printers, and the device's
  own invoice printer when it is an active A4 and not already listed. Each is
  `{ id, name, kind, own: "invoice" | "receipt" | null }`. No device: an empty list.
- `checkedInvoiceChoiceDelivery` takes that list in place of the one printer and accepts A4 on any
  A4 in it; `working-order-invoice.ts:181-182` passes it.
- The options read adds `printers` (that list) beside `invoicePrinter`, so the till is untouched and
  `main` keeps working.

**Tests, written first.** Each names what fails on `main` today.
- `bill-payments.test.ts`, end to end: stage "Back office" from a device whose invoice printer is
  "Office", pay: the A4 job and the delivery row are on Back office. Fails on `main`: the PUT answers
  `invoice_delivery.printer_invalid` (`invoice-choice-delivery.ts:46-48`).
- The same file: a device whose own A4 invoice printer is not on its profile's list (the test writes
  the device's choice and the profile's list directly) stages A4 on it and is accepted. Passes on
  `main` (today's one-printer check); it pins "nothing accepted today is refused".
- `invoice-choice-delivery.test.ts`: the three refusals at `:228-237` kept, re-expressed over a list
  (an id naming no printer, a receipt printer's id, an empty list), plus A4 on the second listed A4.
  Its signature changes, so this file's red on `main` is compilation; the first case above is the
  behavioural red.
- Options read (`bill-payments-api.test.ts:2349-2399`, plus the answer bodies in
  `till-api.profile-zones.test.ts:1881`, `:1904`): two listed A4s by name; unlisted and switched-off
  ones left out (assertion kept); the own invoice printer marked, including when the profile's list
  lacks it. Fails on `main`: no `printers`.
- No case for a chosen A4 that goes away after staging. Issuing reserves the stored id whichever A4
  it names (`invoice-choice-delivery.ts:87-96`), so that is today's path for the device's own A4,
  and the "disabled-a4" row at `bill-payments.test.ts:2746` already pins it (the delivery is
  recorded `failed`, `printer_disabled`, `:2823-2825`). (a1) does not change it.

**Size, estimated:** about 55 product lines in 5 files, 150 test lines in 4 files. About 1½ hours.

## PR (a2): the till's grouped list

_As built (2026-11-30): a choice taken away from a new invoice falls back to the starting choice
(the own A4 invoice printer, else receipt paper), not to receipt paper as before; Print it after
Email it takes the starting choice when no earlier printer is still offered. One assertion in
`invoice-details-fields.saving.test.ts` changed for this._

- `invoice-delivery-api.ts`: `printers` replaces `invoicePrinter`; the server stops sending
  `invoicePrinter` (`till-working-order-routes.ts:384`) and its server test bodies follow.
- `invoice-details-screen.ts` builds the whole list: under "A4 printers", the own invoice printer
  first with its second line, then the others in the server's name order, each closed as
  "{name} (A4)"; under "Receipt printers", **today's single "Receipt printer" row, unchanged in
  words and meaning** (the receipt printer of the device that prints). It starts on the own A4
  invoice printer, else on that row, as today. A saved A4 still listed reopens on it; one this
  device is not offered opens on the starting choice, so saving moves it, as today. It gains a
  `handheld` property for the phone and till words, passed from `till-app.ts` through
  `renderInvoiceDetails` (`screens/invoice-details-view.ts:36-42`): one line in `till-app.ts`, the
  whole of (a2)'s change there (see "Files near their size limit").
- `invoice-details-fields.ts`: the option type takes `group`, `description` and `valueLabel`; the
  fixed receipt row moves to the screen; the Printer dropdown gets `preserve-order`.
- Every opener (the bill's menu and button, Pay's link, the saved Counter order) reads the same
  options, so nothing else changes.

**Why (a2) is honest on its own:** every A4 row prints on the printer it names, and the receipt row
keeps today's words, so no row names a printer the paper might not reach. Picture 1's named
receipt rows wait for (b2), whatever question 1's answer.

**Tests, written first.**
- `invoice-details-screen.test.ts`: headings, order and second line with names whose alphabetical
  order differs from the wanted one (own "Office", other "Annex"), so a dropdown left sorting fails;
  the closed text "Office (A4)"; "This till's invoice printer" on a till; choosing Annex sends
  `{ medium: "a4", pagePrinterId: <Annex> }`; the start with and without an A4 invoice printer; a
  saved listed A4 reopens on it; `printer_invalid` shows the new words under Printer. Fails on
  `main`: one "(A4)" row, no headings.
- `invoice-details-fields.test.ts` cases that read the block's own receipt row pass it in instead,
  assertions kept. `invoice-choice-requests.test.ts` gains the Annex body.
- The options fixtures: 78 places in 18 till test files use `invoicePrinter` (`git grep -c
  "invoicePrinter\b"` over `apps/till/src` test files at `70a314da3c`); each becomes `printers`.
  There is no shared test support for these fixtures to change once instead: each file stubs
  `getInvoiceDeliveryOptions` itself (`git grep invoiceDeliveryOptions apps/till/src`, product
  files: none but the client; `widgets/test-helpers.ts` holds none).

**Words, guides and design system.**
- New in `apps/till/src/i18n/strings.ts`, English then Spanish: "A4 printers" / "Impresoras A4";
  "Receipt printers" / "Impresoras de tickets"; "This phone's invoice printer" / "La impresora de
  facturas de este móvil"; "This till's invoice printer" / "La impresora de facturas de esta caja".
  "móvil" and "caja" follow the till's existing Spanish ("first_read.phone_wifi",
  "first_read.till_network").
- Changed `invoice.delivery_printer_changed` (`strings.ts:832-833`, `:3686-3687`, "no longer the
  invoice printer"): "This device can no longer print invoices on that printer. Choose another, then
  Use full invoice again." / "Este dispositivo ya no puede imprimir facturas en esa impresora. Elige
  otra y pulsa de nuevo Usar factura completa."
- Guides `apps/server/src/guide/en/table-service.md:203-206` and `es/table-service.md:197-201`:
  Printer lists your device's A4 printers by name and starts on your A4 invoice printer. No sentence
  on printers that go away: the screen says so itself (CLAUDE.md §3, a guide sentence must change
  what staff do).
- `docs/developers/design-system.md:953-960`: one sentence on the Printer list's headings, order,
  second lines and closed text, and that it keeps its order (`preserve-order`).

**Pictures**, never committed: the open list at 390 × 844, light and dark, beside the mock-up's 1
and frame `q` 4; Spanish; the till at 1024 × 768 beside the mock-up's 3. Difference to list: the
receipt heading holds today's "Receipt printer" until (b2).

**Size, estimated:** about 95 product and doc lines in 9 files (till about 75 in 6, docs about 20
in 3); about 230 test lines, of which about 80 are the fixture line, in 21 test files plus the
server's options test bodies. About 3 hours.

## The owner's answer to question 1 (2026-11-30 13:25), and what changes

**His words**, relayed by the watcher (lane O `questions.md:601`), after he saw picture 1 and the
question as A "Terrace means Terrace", B "the receipt printer where it is paid", C "an unnamed
Receipt printer row": "it should follow where it is paid (ie the default invoice printer for the
device on which it is paid), but allow the user to choose another printer, just like you can do
with receipts today". The watcher: neither A nor C; rework the [Q1] parts, check whether (a2)'s list
still makes sense, and send the revised parts for clearance before building them. The same words
answer the question's second half: a device whose invoice printer is a receipt printer starts on
it, because it is that device's default invoice printer.

### 1. How the person paying chooses another receipt printer today

There is no receipt printer per bill today. Receipt paper prints on the receipt printer of the
device that takes the payment or presses Print the bill (`printerLookup(tx, cfg.origin)`,
`till-sale.ts:348`; the owed print `:312`; `meal-end.ts:117`). The person paying changes it in two
places, and **both change that device's receipt printer from then on, not the bill's**:

- **Pay's device button** (spec §7.3). Its sheet has a Receipt printer dropdown
  (`widgets/device-sheet.ts:45-49`); a pick leaves the sheet as `pay-equipment-pick`
  (`widgets/pay-device-sheet.ts:66`), and the app saves it as the device's equipment
  (`#onPayEquipmentPick`, `till-app.ts:12016-12027`, ending in `setDeviceEquipment`, `:10831`,
  `PUT /api/device/equipment`). **Run:** in `apps/till`,
  `pnpm exec vitest run src/till-app-handheld-pay.test.ts -t "printer pick|earlier pick's refusal is not shown"`:
  4 passed. Two picks of Receipt printer on Pay's sheet make two `setDeviceEquipment` calls
  (`till-app-handheld-pay.test.ts:2455-2477`; a pick that did not go through the device's equipment
  would make none, and the count would fail), and a refused pick is shown under that field
  (`:2371-2384`).
- **After payment**, Print → Receipt opens a printer dropdown (`screens/till-ticket-view.ts:456-540`)
  whose change goes the same way (`till-app.ts:9778-9812`). The same dropdown changes the device's
  invoice printer when an invoice is printed again (role `invoice`, `till-ticket-view.ts:509`).

The invoice's twin of the first is already planned: spec §7.3's sheet lists "receipt printer, or the
invoice printer when a full invoice is printed". That is the O5 plan's O5c
(`2026-11-28-o-o5-invoice-details.md:170-176`), queued after O6, landed by the owner, and using O6's
list and order (question 3).

### 2. A printer chosen on one device when another device pays

**Today the bill's printer wins, whoever pays.** Issuing reserves the A4 original on the printer
saved with the bill and never looks at the paying device (`reserveStagedInvoiceDelivery`,
`invoice-choice-delivery.ts:68-98`). **Run:** a throwaway case in `apps/server/src/bill-payments.test.ts`
(not committed; the file was restored with `git checkout`), on `main` at `79c418ce52`, which holds
(a1): the test's till saved Back office, then a second device whose own invoice printer is Office
recorded and completed the payment. The sale's device was the second device, and the one A4 job
went to **Back office**; under the owner's rule it would have gone to Office. Receipt paper already
follows the payer, but through its receipt printer, not its invoice printer
(`resolvePrinterAndReceipt`, `receipt-print.ts:344`).

**The design: a printer chosen on the full invoice screen is used when the device it was chosen on
takes the payment.** The box records, with the choice, which device saved it. When a device issues
the invoice (takes the payment, presses Print the bill, or prints the owed original ten minutes
later; in each case the sale's device, `sales.device_id`, `packages/db/src/schema/sales.ts:79`;
shown for a payment by the run above, read, not run, for the other two):

- **the device that saved the choice:** the saved printer, exactly as built and as planned (a
  saved A4 is not checked again; receipt paper on its receipt printer, by name after (b1));
- **any other device: its own invoice printer** (its own choice, else its profile's default, A4 or
  receipt, `resolveInvoicePrinter`, `receipt-print.ts:173-183`, which answers only a switched-on
  printer). An A4 one gets the A4 original, as a saved A4 does; a receipt one gets receipt paper. With
  none switched on, receipt paper on its receipt printer, as today;
- **email** names no printer and does not change.

**How the person paying chooses another printer** ("allow the user to choose another printer"):
Pay's line already names the printer before any money is taken ("Full invoice · Garcia Lopez SL ·
Printed on Office", spec §7.2), and its Change opens the full invoice screen
(`widgets/pay-invoice-line.ts:107-110`, `pay-choose-invoice`, built in O5b). A printer chosen there
is saved under the paying device, so it is used. O5c then adds the device button's Invoice printer
dropdown, the exact twin of receipts: it changes the device's invoice printer from then on and, as
the O5 plan already says, the bill's choice too. Neither is new work invented here: Change exists,
O5c is queued.

**What the full invoice screen's Printer field means afterwards:** where the invoice prints **when
this device takes the payment**. On a phone that is the usual case: the waiter fills in the invoice
and charges the card on the same phone. When the guest pays elsewhere, that device's Pay line names
its own printer. The screen keeps the approved list, order and words, and gains no sentence. Opened
on a device that did not save the choice, it starts on that device's starting choice rather than
on the other device's printer, so it shows what will happen.

**A consequence to state, not a question:** a printer the waiter chose on the phone is not used
when the counter takes the payment; the counter's Pay line names the counter's printer, and the
counter can change it. That is the owner's rule as he worded it. A second one, which the watcher
told the owner (2026-11-30 14:31): a "receipt paper" choice saved on the phone becomes an A4 invoice
when a device whose default invoice printer is A4 takes the payment, for the same reason.

**A choice with no device recorded** gets no rule of its own (watcher, 2026-11-30 14:31): (b0)
writes the saving device on every new choice, and bills saved before it, all pre-go-live, may be
reset.

**(a1)** landed (#4759, `79c418ce52`) and does not change: it accepts any A4 printer the saving
device's profile lists, which is still right for the device that saves.

**(a2)** (#4770, `b10955fc36`) lands as built: its rows, words and starting choice stay true. Until
(b0) lands, a printer saved on a phone still prints there whoever pays, which is what `main` did
before O6 for the phone's own A4 printer, and the paying device's Pay line names that printer
(`state/pay-invoice-choice.ts:38-39`; "Printed on A4" when that device's equipment read does not
list it, as today), so nothing on screen is false in between.

### PR (b0): the full invoice follows the paying device

Its own PR, after (a2) and before (b1): (b1) is about 2¼ hours on its own, and this changes where
invoices print for every venue with more than one device, so it gets its own review.

**What staff can do once it lands:** a full invoice paid at the counter prints on the counter's
invoice printer, whatever the phone that filled it in had chosen, and the counter's Pay line says
so before taking the money; Change there lets the counter choose another. Paid on the phone that
filled it in, it prints where the phone chose.

**Server.**
- `StagedInvoiceDelivery` (`packages/db/src/schema/orders.ts:49-52`): the `a4` and `receipt`
  variants gain an optional `deviceId`. Not a schema change, for the reason (b1) gives (JSON text, no
  CHECK or trigger reading inside it).
- `checkedInvoiceChoiceDelivery` stamps the saving device's id from the request's origin, which
  `setOrderInvoiceChoice` passes (`working-order-invoice.ts:176-183`); the till never sends it.
- New `apps/server/src/staged-invoice-printer.ts`: one function that turns the saved choice and the
  issuing device into the choice used (the rules above), and the receipt-role lookup built on it.
  `receiptPrinterLookup` moves here from `corrective-delivery.ts:472` and is shared.
- Issuing reads the sale's device and uses that function: `reserveStagedInvoiceDelivery`
  (`invoice-choice-delivery.ts:68-98`, which today skips any receipt choice at `:83`, so a choice
  saved elsewhere as receipt paper, paid on a device whose invoice printer is A4, now gets the A4
  original); Print the bill's paper-or-not decision and its check that the A4 original was queued
  (`meal-end.ts:183-203`, `:229-234`); and the receipt lookups at `till-sale.ts:312`, `:348` and
  `meal-end.ts:117`.
- `billInvoiceDelivery` (`parties.ts:62-72`) passes `deviceId` to the till. The held copy's parser
  (`deferred-close-api.ts:70-90`) accepts it, and the comparison leaves it out on both sides (the
  held copy through `normalisedDelivery`, `deferred-close.ts:442-448`; the stored one where it is
  mapped, `:503`), as `personId` is never compared, so a held copy made on a till before its save is
  not refused for lacking it.
- The device's equipment read (`GET /api/device/equipment`, `device-api.ts:364`) and the options
  read (`till-working-order-routes.ts:386`) each add the asking device's own `deviceId`, so the till
  can tell "saved here" from "saved elsewhere" without `till-app.ts` passing anything.

**Till.**
- `state/bill-state.ts:64-67`: the till's copy of the receipt-paper rule (`needsReceiptPaper`)
  matches the server's `needsPaper` once the paying device decides, with one test (watcher,
  2026-11-30 14:31). If the call needs a change in `till-app.ts` and there is no room, it goes in a
  helper file.
- `state/pay-invoice-choice.ts:32-42`: a choice saved on another device is named by the paying
  device's invoice printer (or, with none, its receipt printer); a choice saved here, or not yet
  saved, as today. Its facts already carry the equipment (`till-app.ts:11279`), so no line there.
- `widgets/invoice-details-screen.ts`: a choice saved on another device opens on this device's
  starting choice, and is not offered as "Saved choice: A4" when the options read fails.
- Types: `api/invoice-delivery-api.ts` (the choice's and the options' `deviceId`),
  `api/device-session-api.ts:222-228` (`DeviceEquipment.deviceId`).
- Guides `apps/server/src/guide/en/table-service.md` and `es/table-service.md`, beside (a2)'s
  Printer paragraph, one sentence each: when another till or phone takes the payment, the invoice
  prints on that device's invoice printer, which its Pay screen names and Change can alter. It
  changes what staff do (CLAUDE.md §3): whoever takes the payment checks Pay's line.

**Tests, written first.**
- `bill-payments.test.ts`, one case, four rows, a bill saved on the test's till and paid on a second
  device: saved Back office, payer's invoice printer Office (A4) → the A4 original on Office (fails on
  `main`: on Back office, the run above); the payer's invoice printer a receipt printer, Bar → receipt
  paper on Bar and no A4 delivery (fails: Back office); the payer has no invoice printer → receipt
  paper on its receipt printer (fails: Back office); saved as receipt paper, payer's invoice printer
  Office → the A4 original on Office (fails: receipt paper, `invoice-choice-delivery.ts:83`). The
  saving device paying is (a1)'s existing case, kept.
- `meal-end.test.ts`: Print the bill pressed on the second device, the bill saved on a Back office
  since switched off → prints on the second device's Office. Kept because its answer differs: today
  it refuses `meal_end.delivery_unavailable` (`meal-end.ts:183-203`).
- `owed-receipts.test.ts`, one row: the payer's invoice printer is Bar (receipt) → the owed original
  is queued on Bar. The only check on the owed print's own call site (`till-sale.ts:312`). Fails on
  `main`: on the payer's receipt printer.
- `invoice-choice-delivery.test.ts`: the saving device's id is stored; with no device, none.
  `deferred-close-api.test.ts`: a held copy carrying `deviceId` is accepted and matches. The two
  reads answer the asking device's id (`bill-payments-api.test.ts` and the equipment read's suite).
- Till: `pay-invoice-choice.test.ts`, saved elsewhere names this device's printer, all three kinds;
  `invoice-details-screen.test.ts`, saved elsewhere opens on the starting choice, and is not kept as
  "Saved choice: A4" when the read fails. Both fail on `main`: they name and open on the saved printer.

**Size, estimated:** about 90 server product lines in 12 files (about 45 in the new file, 8 of them
moved), about 20 till product lines in 4 files, 4 guide lines in 2; about 190 server test lines in 7
files and 50 till test lines in 2. About 3 hours. Files near a limit: none grows past one;
`till-app.ts` gains no line, `parties.ts` goes from 917 to about 920, `device-api.ts` from 934 to
about 936, `receipt-print.ts` is untouched.

### 3. (b1) and (b2), rewritten

The parts once marked [Q1] are rewritten in place in (b1) and (b2) below:
- **(b1)** stores the device's own receipt printer by its id like any other, since a saved printer
  is now used only on the device that saved it, where its own receipt printer is where the paper
  comes out. The lookup's move and its three call sites are (b0)'s, so (b1) is about 95 product lines
  in 9 files and 200 test lines in 6 files, about 2¼ hours. The "taken off the list" check at
  printing is against the device that saved it, as it is the one printing.
- **(b2)** sends the own receipt printer's id and keeps the drawn words "This phone's receipt
  printer", now true. It starts on the own invoice printer of either kind, else the own receipt
  printer, as the owner said. A saved receipt printer reopens on itself only when this device saved
  it. Size unchanged: about 85 product and doc lines in 11 files, 170 test lines in 4 files, about 2
  hours.

**Size limits, again** (`wc -l` on `main` at `79c418ce52`):
- `apps/till/src/till-app.ts`: 25,248 of 25,250. (a2) adds 1 (25,249). (b0) adds none. (b2) adds
  none: the three lines that hand Print the bill's answer on (`:20160`, `:20164`, `:20167`) change
  in place, and `till-app.ts:200`'s named import from `state/meal-end-refusals.ts` (86 characters)
  becomes a namespace import, as `payInvoice.` already is (`:11274`), so the new helper costs no
  line. The 6 lines first budgeted for (b2) no longer fit. Each till PR checks `wc -l` again on its
  rebased head; if another lane has taken the last line, the PR moves code out of `till-app.ts` into
  a new file before adding anything, and never raises the limit.
- `apps/till/src/screens/till-table-order-screen.ts`: 7,465 of 7,500; (b2) adds at most 3.

### 4. Questions left

- **For the owner: none.** His answer settles both halves of question 1.
- **For the watcher:** clear (b0), and the rewritten parts of (b1) and (b2), before they are built.
  (a2) needs nothing further from this answer.

## PR (b1): the server keeps, prints on and falls back from a chosen receipt printer

**Stored choice.** `StagedInvoiceDelivery`'s receipt variant gains an optional `printerId`
(`orders.ts:50`), and `BillInvoiceDelivery` with it (`parties.ts:64`). Absent means what it means
today: the receipt printer of the device that prints. **This is not a schema change:** the column
stays JSON text with no CHECK or trigger reading inside it, so no starting migration is rebuilt and
no venue is reset.

- `readInvoicePrinterChoices` now also answers every listed active receipt printer, the device's
  own invoice printer of either kind when active and not listed, and the device's own receipt
  printer when active. A device whose profile may not print receipts is answered no receipt
  printers, as corrective invoices do (`corrective-delivery.ts:286-298`); A4 printers stay offered
  to it, as today, so nothing accepted today is refused. A belt printer another device holds stays
  offered, as for corrective invoices and the device's own invoice-printer choice, because the
  invoice role does not follow holding (`device-equipment.ts:34-39`, `document-printer-offers.ts:234`).
- `checkedInvoiceChoiceDelivery` accepts `{ medium: "receipt", printerId }` when that id is a
  receipt printer in the staging device's list; anything else is `printer_invalid`; with no device,
  a receipt choice with an id is refused. The device's own receipt printer is stored by its id like
  any other (question 1, answered: the saved printer is used only on the device that saved it, so
  its own receipt printer is where the paper comes out); (b0) already records that device with it.
- `deferred-close-api.ts:73-76` accepts `printerId` (a UUID); `deferred-close.ts:444` keeps it, in
  lower case; `billInvoiceDelivery` maps it explicitly.
- `staged-invoice-printer.ts` (new in (b0), which already moved `receiptPrinterLookup` there and put
  its lookup at the three call sites): when the device that saved the choice prints it, its receipt
  role now answers the bill's chosen receipt printer when it is active, not deleted and in that
  device's list; otherwise the device's own receipt lookup, with its own `whileSwitchedOff`, as
  (b0) left it. The three call sites are `till-sale.ts:312` (the owed print), `till-sale.ts:348`
  (the print after payment) and `meal-end.ts:117` (Print the bill, its no-printer check at `:120`
  and its print at `:168`). Corrective invoices keep their own path, through the shared lookup.
- **The owed print and a switched-off chosen printer:** it falls back to the sale's device's own
  receipt printer, queued even if that one is switched off, as today's owed print is, so the invoice
  prints there when it is back. A switched-off chosen printer counts as gone, as the owner's rule
  says; the fallback keeps today's owed behaviour because the fallback is today's path.
- **Not marked `printerChosen`.** The mark would make a failed original on Bar count as withdrawn
  on every device whose own invoice printer is not Bar, the staging device included, hiding Retry
  (see "What `printerChosen` does to a retry"). Unmarked, a failed original on Bar is retried on
  Bar through its existing job, from any device that may print receipts
  (`till-sale-receipt-routes.ts:127-156`, which asks `print-receipt` at `:130`); a deleted Bar
  shows today's "printer deleted" message and no Retry (`till-ticket-view.ts:873`,
  `receipt-print.ts:628-633`), as a deleted own printer does today.
- `readOriginalReceiptPrints` (`receipt-print.ts:576-609`) adds, when the bill named a receipt
  printer the original's job did not go to, both printers' names (joined through the sale's working
  order; the choice is locked once the bill has a sale, `working-order-invoice.ts:112-121`, and a
  settled bill's columns are held by its trigger, `orders.ts:60-62`, read, not run). Print the
  bill's answer (`meal-end.ts:173`) carries the same pair when it fell back (question 5).

On its own (b1) leaves `main` working and unchanged for staff: the till never sends an id yet, so
the receipt role answers what (b0) left it. The till's API readers do not
refuse unknown answer fields (the second read: `git grep "onlyFields|z.object|strict()" --
apps/till/src/api`, nothing).

**Tests, written first.**
- `invoice-choice-delivery.test.ts`: a listed receipt printer is stored with its id; an unlisted
  one and an A4's id sent as receipt are refused; the own receipt printer is stored with its id.
  Fails on `main`: the id is dropped (`invoice-choice-delivery.ts:40`).
- Options read (`bill-payments-api.test.ts`): listed receipt printers by name; none to a device
  whose profile may not print receipts, its A4s still there; a belt printer another device holds
  still offered; a receipt invoice printer the profile does not list still offered and marked.
  Fails on `main`: no receipt printers in the answer.
- `bill-payments.test.ts`, end to end: a phone whose own receipt printer is Terrace stages Bar and
  pays: the original's job is on Bar. Fails on `main`: on Terrace (`till-sale.ts:348-349`).
- **The three ways a chosen printer goes, tested here and only here:** the same file, one case with
  three rows, Bar switched off, Bar deleted, and Bar taken off the phone's profile list (the phone saved it and pays)
  (question 4): the job is on Terrace and the status read names Terrace and Bar. Fails on `main`:
  no names in the status.
- The same file: the original on Bar fails, and a retry from the staging phone resends it on Bar.
  Not red on `main` (Bar cannot be staged there); it pins the decision not to mark `printerChosen`.
- `owed-receipts.test.ts`, one case, two rows, each kept for a stated reason:
  - Bar switched on: the owed original prints on Bar. Kept because it is the only check on the owed
    print's own call site (`till-sale.ts:310-313`): without it, leaving that site unchanged passes
    every other test. Fails on `main`: on Terrace.
  - Bar switched off, and Terrace switched off too: the owed original is queued on Terrace. Kept
    because its answer differs from `bill-payments.test.ts`: the owed print queues on a switched-off
    fallback (`whileSwitchedOff: true`, `till-sale.ts:312`), where the print after payment finds no
    printer and refuses with `receipt.no_printer` (`till-sale.ts:350-352`). Not red on `main`
    (today's owed print always queues there); it pins that the fallback keeps today's owed
    behaviour.
  - Not repeated here: Bar deleted and Bar taken off the list. They reach the same fallback through
    the same staged-printer check as the `bill-payments.test.ts` rows.
- `meal-end.test.ts`, one case: Bar switched off, Print the bill prints on the pressing device's
  printer, and its answer names Bar and Terrace. Kept because its answer differs: the names come
  back in Print the bill's own answer (`meal-end.ts:173`), not in the status read the
  `bill-payments.test.ts` rows check. Fails on `main`: no names in the answer; it fails the same way
  if Print the bill's call site is left unchanged, since only the new lookup reports a fallback.
  Not repeated here: "prints on Bar" (the same answer as the first `bill-payments.test.ts` case),
  Bar deleted and Bar taken off the list.
- `deferred-close-api.test.ts`: a held receipt choice with a printer id is accepted and matches the
  staged one. Fails on `main`: `delivery.printerId` refused (`deferred-close-api.ts:74`).

**Size, estimated:** about 95 product lines in 9 files (the lookup's move and its three call sites
went to (b0)), 200 test lines in 6 files. About 2¼ hours.

## PR (b2): the till lists receipt printers by name

- `invoice-delivery-api.ts`: the receipt choice and the original's print status gain the new
  fields.
- `invoice-details-screen.ts`: under "Receipt printers", the device's own invoice printer first
  when it is a receipt printer (second line "This phone's invoice printer"), then the device's own
  receipt printer ("This phone's receipt printer"), then the others by name, each closed as
  "{name} (receipt)"; choosing one sends its id, the own receipt printer's row included, and keeps
  the drawn words, which are now true: the printer applies when this device takes the payment
  (question 1, answered). The starting choice: the own invoice printer, of either kind, else the
  own receipt printer (the owner's "the default invoice printer for the device", 13:25). With no own
  receipt printer in the answer (none switched on, or a profile that may not print receipts), the
  heading holds today's "Receipt printer" row.
- **The send block shows whenever there is a choice:** besides today's conditions, when the list
  holds more than one printer row, so a receipt-only profile without email shows picture 2's list.
  With only the device's own receipt printer and no email it stays hidden, as today.
- **A saved receipt printer the screen cannot confirm**, because the options read failed, gets a
  "Saved choice: receipt printer" row and is sent back unchanged, as a saved A4 is (`#savedUnoffered`,
  `invoice-details-screen.ts:121-128`), when this device saved it. A saved receipt printer this
  device is not offered, read successfully, or one another device saved ((b0)'s rule), opens on the
  starting choice, as an A4 does.
- `state/pay-invoice-choice.ts:32-42`: Pay's line names the chosen receipt printer when this device
  saved it, or the paying device's own receipt printer when this device is not offered it, since
  that is where it will print; a choice another device saved is named by (b0)'s rule.
- `till-ticket-view.ts`, under the original's status (`:873`), only when it fell back: "Bar was not
  available, so the invoice went to Terrace." Nothing is added when it printed where chosen. Print
  the bill's answer on the bill (`#mealEndOutcome`, `till-table-order-screen.ts:5449-5455`, handed
  on by `till-app.ts:20124-20127`) shows the same sentence when it fell back. Both take it from the
  new `widgets/invoice-fallback-note.ts`. `till-app.ts` gains no line: the three lines that hand
  the answer on change in place, and the import of `state/meal-end-refusals.ts` (`till-app.ts:200`)
  becomes one namespace import, as `payInvoice.` is used (`:11274`) — see "Size limits, again".

**Tests, written first.**
- `invoice-details-screen.test.ts`: the full receipt heading in the approved order; a receipt
  invoice printer heading it; the bodies sent; reopening on a saved receipt printer; the send block
  on a receipt-only profile without email (fails on `main`: hidden, `:145-148`); a saved receipt
  printer kept and sent back unchanged when the options read fails (fails on `main`: sent as plain
  receipt paper, `:132`). Fails on `main`: no such rows.
- `pay-invoice-choice.test.ts`: Pay names Bar. Fails on `main`: names the device's own (`:40-41`).
- `till-ticket-view.test.ts`: the fallback sentence, and nothing added when the original went where
  chosen. Fails on `main`: no such sentence. One till-app case for Print the bill's sentence.

**Words, guides, pictures.** "Saved choice: receipt printer" / "Opción guardada: impresora de
tickets"; "{chosen} was not available, so the invoice went to {printer}." / "{chosen} no estaba
disponible, así que la factura se envió a {printer}."; and "This phone's receipt printer" /
"La impresora de tickets de este móvil" ("This till's…" / "…de esta caja").
Guides en and es: the (a2) paragraph now says receipt printers are listed by name too. Pictures:
the full list on a phone and a till, light and dark, Spanish, beside the mock-up's 1, 2 and 3; the
screen after payment with the fallback sentence.

**Size, estimated:** about 85 product and doc lines in 11 files (four more than before the size
check: the new `invoice-fallback-note.ts`, `till-table-order-screen.ts`, `meal-end-refusals.ts` and
`floor-api.ts`), 170 test lines in 4 files. About 2 hours.

## Who lands them

The owner, for every PR (order plan, point 3: invoice printing PRs in O6 are owner-landed), though
none is fiscal; the watcher confirmed this at 11:03 (the item's money rule, since these change
where an invoice is issued). Each PR: full review with two Codex run-it reviews (the till-to-server
request and answer shapes change); lane P's "ready for the owner"; the owner's visual OK for (a2) and (b2).
(b0) takes the same: it changes where an invoice prints when another device pays, and its one
visible change, Pay's line naming the paying device's printer, gets a picture for the owner's OK.

## Questions

1. **For the OWNER: what the phone's own receipt printer means when another device takes the
   payment, and where a device whose invoice printer is a receipt printer starts.** Asked at 11:03
   (lane O `questions.md:578`) as A "Terrace means Terrace", B "the receipt printer where it is
   paid", C "keep an unnamed Receipt printer row", with A recommended. **Answered by the owner,
   13:25: neither A nor C; the invoice follows the device that takes the payment, which may choose
   another printer.** See "The owner's answer to question 1 (2026-11-30 13:25), and what changes".
2. **Printing again later on another printer.** After the sale, the till offers only its own
   invoice printer (`till-sale-receipt-routes.ts:192-199`, `transaction-receipt-api.ts:336-339`) and
   takes the first printer offered (`screens/ticket-delivery.ts:81-83`), so an invoice sent to Back
   office or Bar can be printed again there only by retrying a failed original. Recommendation: not
   in O6; R3's Print again sheet (order plan R3, spec §7.12 item 1) widens that read to the same
   list. **Watcher, 11:03: not in O6, agreed.**
3. **O5c after O6.** Recommendation: the Pay sheet's Invoice printer row lists the same printers in
   the same order (its choices come from the same profile list, `device-equipment.ts:291-301`) and
   keeps the two requests the O5 plan set; after (a1) a failed second request leaves the bill on a
   printer the server still accepts. **Watcher, 11:03: O5c uses the same list and order.**
4. **For the watcher: whose profile list decides that a chosen receipt printer has gone.**
   Recommended: the printing device's, the only one the box knows at that moment, so a bill staged
   on a waiter's phone and paid at a till with another profile prints where that till may print, and
   the screen after payment says so. This differs from A4, which, as today and as the owner kept, is
   never checked again after staging; making A4 follow the same rule would change today's A4
   behaviour, which the owner chose to keep. **Watcher, 11:03: as proposed.**
   After (b0), a saved printer is used only by the device that saved it, so the printing device
   and the saving device are the same.
5. **For the watcher, perhaps the owner: Print the bill with a chosen receipt printer gone.**
   Recommended: print on the pressing device's receipt printer and say so on the bill, as the owner
   chose for payment ("the guest is waiting at the table, so paper should come out somewhere").
   The alternative is to refuse, as Print the bill does for a gone A4. **Watcher, 11:03: print on
   the pressing device's own receipt printer and say so; it extends the owner's fallback rule.**
6. **Four PRs instead of two?** (a) is about 4½ hours and (b) about 4½ in one piece. Recommended:
   cut each into its server and till halves, as above; each half leaves `main` working, and the
   server halves change nothing staff see. **Watcher, 11:03: four PRs.**

## Where the code and the spec disagree

- §7.4's "defaulting to the office printer" assumes one; O6 starts on the device's own invoice
  printer, as the owner approved at 10:15.
- §7.4's "every printer" becomes every printer the device's profile lists for invoices, plus its
  own invoice and receipt printers, as approved; no receipt printers on a device that may not print
  receipts.
- The walk-up Counter sale's full invoice, which the box refuses, is its own queued item, A1697
  (lane O `queue.md:51`), not part of O6.
