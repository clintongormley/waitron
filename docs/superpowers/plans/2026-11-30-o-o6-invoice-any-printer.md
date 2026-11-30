# O6: the full invoice on any printer the device's profile lists, by name (lane O, TILL-REDESIGN-PAY-2)

What staff get once both PRs land: on the full invoice's screen, **Printer** lists every printer
this device's profile lists for invoices, by name, under two headings, "A4 printers" then "Receipt
printers". The device's own invoice printer is at the top and already chosen, with a second line
"This phone's invoice printer" ("This till's…" on a till); with none, the device's own receipt
printer is chosen. The device's own receipt printer is always in the list, so an invoice can always
go on receipt paper, as today. Closed, the field reads "Office (A4)" or "Terrace (receipt)"
("Barra (ticket)" in Spanish). The choice is for that bill only. The invoice, its number and what is
filed do not change; only where the paper comes out can.

Two PRs:
- **(a) A4 printers by name, and the shared list.** Every listed A4 printer can be chosen; the
  receipt heading holds one row, this device's own receipt printer, by name.
- **(b) Receipt printers chosen by name.** The other listed receipt printers join the list; the
  bill keeps the one chosen; the original invoice prints there, or, if it has gone, on the paying
  device's own receipt printer, and the screen after payment says where it went.

Sources: the owner's request of 30 November, 09:45 ("We should show all of the invoice capable
printers available on the profile"), the mock-ups `~/waitron-campaign-o/receipts/o6-mockup/`
(`README.md`, `1-phone-all-printers-light.png`, `2-phone-receipt-only-light.png`,
`3-till-1024-light.png`), the owner's "Matches" at 10:15 and the watcher's instruction to split it
in two (lane O `questions.md:544`); spec §7.4 and §7.7; frame `q` 4 (`html/q-light.html`, a closed
"Printer · Office (A4)", the open list not drawn); the order plan's O6 row and point 3; the fresh
read `~/waitron-campaign-o/receipts/o6-plan-read.md`, whose findings stay applied. Lines are `main`
at `dec2bb5ced`, read, not run, unless a run is named. The three runs named below were made in this
worktree, whose code is `76be3cd494`; every file they exercise is unchanged between the two
(`git diff --stat 76be3cd494 dec2bb5ced -- <each cited server and till file>`: no output for them).

## Should this exist?

1. **The need**, in the owner's words: "show all of the invoice capable printers available on the
   profile", and spec §7.4: "Print has one dropdown listing every printer — A4 printers and receipt
   printers alike". He approved the drawn list at 10:15. Simplest alternative: change nothing, since
   ☰ Equipment moves the device's invoice printer and the screen then offers it
   (`invoice-details-screen.ts:113-115`); that is two trips, and every later invoice moves too. O6
   pays off where one profile lists two or more invoice printers; with one, staff see only the
   printer's name and heading in place of "Receipt printer". The owner asked for it and lands both.
2. **True size**, estimated from the sites traced below, not measured: (a) about 14 product and doc
   files, 175 product lines, 22 test files and 330 test lines, of which about 50 are a one-line
   change to 15 till test files' options (`rg -l emailNeedsReceiptContact apps/till/src -g
   '*.test.ts'`: 15 files, 49 places); (b) about 16 product and doc files, 190 product lines, 9 test
   files and 380 test lines. No generated files, no migration in either.
3. **Who approved it**: the owner, 2026-11-30 10:15, "Matches", recorded in lane O `questions.md:544`
   under "WATCHER 2026-11-30 10:15 — O6", which also holds the watcher's instruction to revise this
   plan into these two PRs and send it for clearance; the spec's Status line (spec lines 3-12); the
   watcher's clearance of the order plan (order plan line 17). This revision is not yet cleared.

## The code as it stands

- **What the server accepts.** `checkedInvoiceChoiceDelivery` (`apps/server/src/invoice-choice-delivery.ts:26-65`)
  takes receipt paper and stores it as `{ medium: "receipt" }` whatever else was sent (`:40`), email
  (`:52-64`), or A4 only on the staging device's own invoice printer (`:43-48`, from
  `resolveInvoicePrinter`, `receipt-print.ts:173-183`); otherwise `invoice_delivery.printer_invalid`.
  Its one caller is `setOrderInvoiceChoice` (`working-order-invoice.ts:176-183`), behind
  `PUT /api/working-orders/:id/invoice-choice` (`till-working-order-routes.ts:300-349`), which a
  table and a saved Counter order both use (`till-app.ts:9654-9668`, `:20896`). **Run**:
  `pnpm exec vitest run src/invoice-choice-delivery.test.ts` in `apps/server`, 9 passed, among them
  the refusals of an unknown printer, a receipt invoice printer and no invoice printer (`:228-237`).
- **What the till is offered.** `GET /api/invoice-delivery-options` answers at most the device's own
  A4 invoice printer (`till-working-order-routes.ts:373-387`; type
  `apps/till/src/api/invoice-delivery-api.ts:42-51`). Its only reader is the screen
  (`invoice-details-screen.ts:114`; `rg invoicePrinter apps/till/src -g '!*.test.ts'`). **Run:**
  `pnpm exec vitest run src/bill-payments-api.test.ts -t "invoice printer"`, 11 passed, among them
  that an A4 the profile does not list is never offered and that a receipt invoice printer is not
  offered (`bill-payments-api.test.ts:2349-2399`). The screen makes one "{printer} (A4)" row
  (`invoice-details-screen.ts:150-156`); the field block adds a fixed "Receipt printer" row
  (`invoice-details-fields.ts:291-298`) and draws the list in a `wt-combobox` without
  `preserve-order` (`:704-712`), so the dropdown sorts rows by name within each heading
  (`packages/ui/src/components/wt-combobox.ts:493-511`). The dropdown already draws headings
  (`group`, `:25-26`), muted second lines (`description`, `:38-40`) and different closed text
  (`valueLabel`, `:45-47`). The block's option type takes only value and label (`invoice-details-fields.ts:52`).
- **The profile's list.** `readOfferedPrinters(tx, device, "invoice")` (`document-printer-offers.ts:204-241`)
  gives the active printers the device's profile lists for invoices, both kinds, sorted by name. Its
  only product users are corrective invoices (`corrective-delivery.ts:185-197`, `:293`). With no
  device it gives every active printer (`:201-203`), so a check built on it must keep refusing A4
  without a device (`invoice-choice-delivery.ts:45-47`). A device origin carries no profile id
  (`packages/shared/src/origin.ts:37`); `offeredInvoicePrinter` reads it (`corrective-delivery.ts:186-189`).
  A device's own invoice printer is its choice, else its profile's default (`receipt-print.ts:168-183`;
  `packages/layouts/src/device-equipment.ts:246-256`, which does not check the profile still lists
  it), so the new list adds it if the profile's list lacks it, and nothing accepted today is refused.
- **Receipt paper names no printer.** It prints on the receipt printer of the device that prints it:
  Print the bill's (`meal-end.ts:117`, `:168`), the device that asks after payment
  (`POST /api/sales/:id/receipt`, `till-sale-receipt-routes.ts:340-360` → `till-sale.ts:348-349`),
  or the device a sale is owed on, ten minutes later (`owed-receipts.ts:303-305` →
  `till-sale.ts:310-313`). Pay's line names the paying device's own receipt printer for it
  (`state/pay-invoice-choice.ts:40-41`).
- **Printing a corrective on a chosen receipt printer exists.** `sendFiledCorrective` checks the
  printer and calls `enqueueOriginalReceipt` with `receiptPrinterLookup`, a lookup answering the
  chosen printer for the receipt role (`corrective-delivery.ts:476-483`, `:529-573`), and marks the
  delivery row `printerChosen` (`:571`; column `packages/db/src/schema/invoice-deliveries.ts:64-68`),
  which later status reads use (`invoice-delivery-status.ts:381-404`).
- **Where the stored choice is read** (`rg 'invoiceDelivery|medium === "receipt"' apps packages`,
  product files): staged by `working-order-invoice.ts:176-188`; mapped for the till by
  `billInvoiceDelivery` (`parties.ts:62-72`), used by `parties.ts:663-665`,
  `working-order-held-read.ts:545-547` and `deferred-close.ts:503`; normalised by
  `deferred-close.ts:441-448`; parsed from the till's held copy by `deferred-close-api.ts:70-90`,
  which refuses any field it does not name (`:73-76`); reserved at issuing, skipping receipt paper,
  by `invoice-choice-delivery.ts:68-98`; read by Print the bill (`meal-end.ts:206-234`); copied whole
  by `merge-invoice.ts:183-203`; in the till, `api/invoice-delivery-api.ts:53-56`,
  `state/bill-state.ts:65-66`, `state/held-invoice.ts:32`, `state/deferred-close.ts:141`,
  `till-app.ts:6542`, `state/pay-invoice-choice.ts:32-42` and the screen
  (`invoice-details-screen.ts:121-192`). The column is JSON text (`packages/db/src/schema/orders.ts:49-52`,
  `:108`; `0000_baseline.sql:217`); its shape is a TypeScript type only (`columns.ts:46`); no CHECK
  reads it, and the triggers only compare it whole (`packages/db/triggers/core.sql:851` and eight
  more, `new.invoice_delivery IS old.invoice_delivery`). `working_orders` is not in the
  configuration export (`rg working_orders packages/db/src/configuration-transfer.ts
  packages/venue-service/src/configuration-transfer.ts`: none).
- **Nothing fiscal reads the printer.** A staged A4 is reserved at issuing as an optional document,
  after the record (`invoice-choice-delivery.ts:68-98`, `invoice-delivery.ts:79-93`); receipt paper
  is laid out for its printer's roll (`receipt-print.ts:291-323`). **Run:** `git grep -n -i -E
  "invoiceDelivery|invoice_delivery|pagePrinterId|printerId|printer_id|printJobs|print_jobs|printers\b"
  dec2bb5ced -- packages/fiscal packages/fiscal-verifactu packages/core/src ':!*.test.ts'`: no
  lines; the same pattern finds 13 lines in `invoice-choice-delivery.ts` (the control). A wider
  `git grep -i printer` over those packages and `packages/fiscal-none` finds only the custodian's
  "use a local printer" sheet wording and "fingerprint" (`fiscal-verifactu/src/custodian/strings.ts:16`,
  `setup/strings.ts:50`, `:105`).
- **A chosen A4 printer that goes away.** Switched off, or deleted (`deletePagePrinter`,
  `page-printers.ts:184-196`, clears device and profile references but not a staged bill): a
  payment still issues and records the A4 original failed (`invoice-delivery.ts:79-93`); **Print the
  bill refuses** with `meal_end.delivery_unavailable` and issues nothing (`meal-end.ts:183-203`;
  **run:** `pnpm exec vitest run src/meal-end.test.ts -t "switched off since"`, 1 passed). Taken off
  the list before the save: `printer_invalid` under Printer, and the till reads the list again
  (`till-app.ts:20937-20946`). Both PRs keep this.
- **The screen after payment** (`till-ticket-view.ts`, shown as the till's `ticket` view,
  `till-app.ts:24089`) says the original is waiting, printing or printed (`:873`), never on which
  printer: `OriginalReceiptPrint` carries no printer (`receipt-print.ts:556-565`, `:576-609`).

## PR (a): A4 printers by name, and the shared list

**What it does with receipt printers.** The receipt heading holds one row: this device's own
receipt printer, by name, second line "This phone's receipt printer", saved as today's
`{ medium: "receipt" }`. With no receipt printer switched on for the device, the row reads
"Receipt printer" as today. Other receipt printers on the profile's list are not shown, and neither
is a receipt printer a manager made the device's invoice printer when it is not also its receipt
printer; the screen then starts on the device's own receipt printer, as today.

**Why that cut is honest and leaves `main` working.** Every row prints where it says. An A4 row is
stored with its printer's id and reserved there at issuing (`invoice-choice-delivery.ts:87-96`). The
receipt row names the device the screen is on, and paper goes to the receipt printer of the device
that prints it, exactly as today; when another device pays, Pay's line there already names that
device's printer before payment (`state/pay-invoice-choice.ts:40-41`). No row offers a printer
paper cannot reach. Nothing stored changes shape.

**Server.**
- `document-printer-offers.ts`: `readInvoicePrinterChoices(tx, origin)` beside
  `readOfferedPrinters`, built on it and on the profile-id read `offeredInvoicePrinter` already does
  (shared, not copied). It answers, by name, the listed active A4 printers, the device's own invoice
  printer if active and A4 and not already listed, and the device's own receipt printer if active,
  each `{ id, name, kind, own: "invoice" | "receipt" | null }` ("invoice" where one printer is
  both). No device: an empty list.
- `checkedInvoiceChoiceDelivery` takes that list in place of the one printer and accepts A4 on any
  A4 in it; `working-order-invoice.ts:181-182` passes it.
- The options read answers `printers` (that list) in place of `invoicePrinter`.

**Till.**
- `invoice-delivery-api.ts`: `printers` replaces `invoicePrinter`.
- `invoice-details-screen.ts` builds the whole list: under "A4 printers", the own invoice printer
  first with its second line, then the others in the server's name order; under "Receipt
  printers", the own receipt printer row. Each row's closed text is "{name} (A4)" or
  "{name} (receipt)". It starts on the own invoice printer when it is A4, else on the receipt row.
  A saved A4 still listed reopens on it; one this device is not offered (taken off the list, or
  staged on a device with another profile) opens on the starting choice, so saving moves it, as
  today. It gains a `handheld` property for the phone/till words, passed from `till-app.ts`
  through `renderInvoiceDetails` (`screens/invoice-details-view.ts:36-42`).
- `invoice-details-fields.ts`: the option type takes `group`, `description` and `valueLabel`; the
  fixed receipt row moves to the screen; the Printer dropdown gets `preserve-order`. Every opener
  (the bill's menu and button, Pay's link, the saved Counter order) reads the same options, so
  nothing else changes.

**Tests, written first.** Each names what fails on `main` today.
- `bill-payments.test.ts`, end to end: stage "Back office" from a device whose invoice printer is
  "Office", pay: the A4 job and the delivery row are on Back office. Fails on `main`: the PUT answers
  `invoice_delivery.printer_invalid` (`invoice-choice-delivery.ts:46-48`).
- `invoice-choice-delivery.test.ts`: the three refusals at `:228-237` kept, re-expressed over a list
  (an id naming no printer, a receipt printer's id, an empty list), plus A4 on the second listed A4.
  The signature changes, so this file is red on `main` only by compilation; the case above is the
  behavioural red.
- Options read (`bill-payments-api.test.ts:2349-2399` rewritten over `printers`, assertions kept):
  two listed A4s by name; unlisted and switched-off ones left out; the own invoice printer marked;
  the own receipt printer present and marked although the invoice list lacks it; a receipt invoice
  printer that is not the own receipt printer left out. Fails on `main`: no `printers`.
- `meal-end.test.ts`: a staged, listed, non-default A4 switched off refuses Print the bill and
  issues nothing. Not red on `main` (it cannot be staged there); the fresh read asked for it.
- `invoice-details-screen.test.ts`: headings, order and second lines with names whose alphabetical
  order differs from the wanted one (own "Office", other "Annex"), so a dropdown left sorting fails;
  the closed text "Office (A4)" and "Terrace (receipt)"; "This till's…" on a till; choosing Annex
  sends `{ medium: "a4", pagePrinterId: <Annex> }`; the start with and without an A4 invoice
  printer, and "Receipt printer" with no receipt printer; a saved listed A4 reopens on it;
  `printer_invalid` shows the new words under Printer. Fails on `main`: one "(A4)" row and "Receipt
  printer", no headings. `invoice-details-fields.test.ts` cases that read the block's own receipt
  row pass it in instead, assertions kept. `invoice-choice-requests.test.ts` gains the Annex body.
- The 15 till test files' options: `printers` in place of `invoicePrinter`.

**Words, guides and design system.**
- New in `apps/till/src/i18n/strings.ts`, English then Spanish: "A4 printers" / "Impresoras A4";
  "Receipt printers" / "Impresoras de tickets"; "This phone's invoice printer" / "La impresora de
  facturas de este móvil"; "This till's invoice printer" / "La impresora de facturas de esta caja";
  "This phone's receipt printer" / "La impresora de tickets de este móvil"; "This till's receipt
  printer" / "La impresora de tickets de esta caja"; "{printer} (receipt)" / "{printer} (ticket)".
  "móvil" and "caja" follow the till's existing Spanish (`strings.ts` "first_read.phone_wifi",
  "first_read.till_network").
- Changed `invoice.delivery_printer_changed` (`strings.ts:832-833`, `:3686-3687`, "no longer the
  invoice printer"): "This device can no longer print invoices on that printer. Choose another, then
  Use full invoice again." / "Este dispositivo ya no puede imprimir facturas en esa impresora. Elige
  otra y pulsa de nuevo Usar factura completa."
- Guides `apps/server/src/guide/en/table-service.md:203-206` and `es/table-service.md:197-201`:
  Printer lists your device's invoice printers by name and starts on your invoice printer, else your
  receipt printer. No sentence on printers that go away: the screen says so itself (CLAUDE.md §3, a
  guide sentence must change what staff do).
- `docs/developers/design-system.md:953-960`: one sentence on the Printer list's headings, order,
  second lines and closed text, and that it keeps its order (`preserve-order`).

**Pictures**, never committed: the open list at 390 × 844, light and dark, beside the mock-up's 1
and 2 and frame `q` 4; Spanish; the till at 1024 × 768 beside the mock-up's 3. Difference to list:
the receipt heading holds only the device's own printer until (b).

**Size, estimated:** about 175 product and doc lines (server about 55 in 5 files, till about 100 in
6, docs about 20 in 3) and 330 test lines in 22 files, 50 of them the fixture line. About 3½ hours:
one PR, at the edge of the lane's three.

## PR (b): receipt printers chosen by name

**Stored choice.** `StagedInvoiceDelivery`'s receipt variant gains an optional `printerId`
(`orders.ts:50`), and `BillInvoiceDelivery` with it (`parties.ts:64`). Absent means what it means
today: the receipt printer of the device that prints. **This is not a schema change:** the column
stays JSON text with no CHECK or trigger reading inside it (see above), so no starting migration is
rebuilt and no venue is reset.

**Server.**
- `checkedInvoiceChoiceDelivery` accepts `{ medium: "receipt", printerId }` when that id is a
  receipt printer in the staging device's `readInvoicePrinterChoices`, now holding every listed
  receipt printer; it stores the device's own receipt printer as `{ medium: "receipt" }`, with no
  id, so the stored meaning stays single; anything else is `printer_invalid`. No device: a receipt
  choice with an id is refused.
- `deferred-close-api.ts:73-76` accepts `printerId` (a UUID); `deferred-close.ts:444` keeps it, in
  lower case; `billInvoiceDelivery` maps it explicitly.
- `receipt-print.ts`: `receiptPrinterLookup` moves here from `corrective-delivery.ts:476-483` and is
  shared. A new `stagedReceiptPrinters(tx, cfg, workingOrderId, base)` answers the bill's chosen
  receipt printer for the receipt role when it is active, not deleted and in the printing device's
  `readInvoicePrinterChoices`, marked `printerChosen`; otherwise `base`, the device's own, unmarked.
  It replaces the device lookup at `till-sale.ts:310-313` (the owed print, on the sale's device),
  `till-sale.ts:348-349` (the print after payment) and `meal-end.ts:117` (Print the bill, its
  no-printer check at `:120` and its print at `:168`). Corrective invoices keep their own path,
  through the shared lookup.
- `readOriginalReceiptPrints` (`receipt-print.ts:576-609`) adds the job's printer name and, when the
  bill named a receipt printer the job did not go to, that printer's name (joined through the sale's
  working order; once the bill has a sale the choice is refused as `invoice.choice_locked`,
  `working-order-invoice.ts:112-121`, and a settled bill's columns are held by its trigger,
  `orders.ts:60-62`, read, not run). Print the bill's
  answer (`meal-end.ts:173`) carries the same pair.

**Till.**
- `invoice-delivery-api.ts`: the receipt choice and the original's print status gain those fields.
- `invoice-details-screen.ts`: under "Receipt printers", the own invoice printer first when it is a
  receipt printer (second line "This phone's invoice printer"), then the own receipt printer, then
  the others by name; choosing one sends its id, the own receipt printer none. A saved receipt
  printer still listed reopens on it; one not listed opens on the starting choice.
- `state/pay-invoice-choice.ts:32-42`: Pay's line names the chosen receipt printer, or the paying
  device's own when this device is not offered it, since that is where it will print.
- `till-ticket-view.ts`, under the original's status (`:873`): "Sent to Bar." when the bill named
  Bar, or "Bar was not available, so the invoice went to Terrace." The bill's Print the bill answer
  (`till-app.ts:20186-20193`) shows the second sentence the same way.

**Tests, written first.**
- `invoice-choice-delivery.test.ts`: a listed receipt printer is stored with its id; the own
  receipt printer without one; an unlisted receipt printer and an A4's id as receipt are refused.
  Fails on `main`: the id is dropped (`invoice-choice-delivery.ts:40`).
- `bill-payments.test.ts`, end to end: a phone whose own receipt printer is Terrace stages Bar and
  pays: the original's job is on Bar and its delivery row is marked chosen. Fails on `main`: the job
  is on Terrace (`till-sale.ts:348-349`). Then, for Bar switched off, deleted, and taken off the
  profile's list (three rows of one case): the job is on Terrace, unmarked, and the status read
  names Terrace and Bar. Fails on `main`: no printer names in the status.
- `owed-receipts.test.ts`: an owed original of a bill staged on Bar prints on Bar. Fails on `main`:
  on the sale's device's printer.
- `meal-end.test.ts`: Print the bill with Bar staged prints on Bar; with Bar switched off, on the
  pressing device's printer, and the answer names both. Fails on `main`: printed on the device's own.
- `deferred-close-api.test.ts`: a held receipt choice with a printer id is accepted and matches the
  staged one. Fails on `main`: `delivery.printerId` refused (`deferred-close-api.ts:74`).
- `invoice-details-screen.test.ts`: the full receipt heading in the approved order, a receipt
  invoice printer heading it, the bodies sent, reopening on a saved receipt printer. Fails on
  `main`: no such rows. `pay-invoice-choice.test.ts`: Pay names Bar. Fails on `main`: names the
  device's own (`:40-41`). `till-ticket-view.test.ts`: the two sentences. Fails on `main`: neither
  exists. One till-app case for Print the bill's sentence.

**Words and guides.** "Sent to {printer}." / "Enviada a {printer}."; "{chosen} was not available,
so the invoice went to {printer}." / "{chosen} no estaba disponible, así que la factura se envió a
{printer}." Guides en and es: the same paragraph as (a) now says receipt printers are listed by
name too. Pictures: the full list on a phone and a till, light and dark, Spanish; the screen after
payment with each sentence.

**Size, estimated:** about 190 product and doc lines (server about 110 in 9 files, till about 70 in
5, guides about 10 in 2) and 380 test lines in 9 files. About 4½ hours, clearly over the lane's
three. **Proposed cut:**
- **(b1) server**, about 2½ hours, 110 product and 200 test lines: the stored id, the check, the
  printing and fallback, the status read and Print the bill's answer naming where it went, and the
  deferred-close parse. On its own it leaves `main` working and honest: the till never sends an id
  yet, so every stored choice and every print is as after (a).
- **(b2) till**, about 2 hours, 80 product and 180 test lines: the rows, the bodies, Pay's line, the
  two sentences, guides and pictures.

## Who lands them

The owner, for every PR (order plan, point 3: invoice printing PRs in O6 are owner-landed), though
none is fiscal. Each PR: full review with two Codex run-it reviews (the till-to-server request and
answer shapes change); lane P's "ready for the owner"; the owner's visual OK for (a) and (b2).

## Decisions this plan makes

- Which printers: those the device's profile lists for invoices, plus the device's own invoice and
  receipt printers (the owner's 10:15 approval; CLAUDE.md §3, a device's profile must allow what it
  does).
- The device's own receipt printer is saved as today's receipt paper, meaning the receipt printer of
  whichever device prints, not by its id (question 3).
- "Taken off the profile's list" is judged against the printing device's profile (question 4).

## Questions

1. **Printing again later on another printer.** After the sale, the till offers only its own
   invoice printer (`till-sale-receipt-routes.ts:192-199`, `transaction-receipt-api.ts:336-339`) and
   takes the first printer offered (`screens/ticket-delivery.ts:81-83`), so an invoice sent to Back
   office or Bar can be printed again there only by retrying a failed original. Recommendation: not
   in O6; R3's Print again sheet (order plan R3, spec §7.12 item 1) widens that read to the same
   list.
2. **O5c after O6.** Recommendation: the Pay sheet's Invoice printer row lists the same printers in
   the same order (its choices come from the same profile list, `device-equipment.ts:291-301`) and
   keeps the two requests the O5 plan set; after (a) a failed second request leaves the bill on a
   printer the server still accepts.
3. **For the watcher: the device's own receipt printer, by id or not.** Staged on a phone whose
   receipt printer is Terrace and paid on the counter till: saved without an id (recommended), it
   prints at the till's own printer, as today, and Pay there names it before payment; saved by id,
   it prints at Terrace if the till's profile lists Terrace, else at the till's. Relay to the owner
   only if this reads as changing what he approved.
4. **For the watcher: whose profile list decides "gone".** Recommended: the printing device's, so a
   bill staged on a waiter's phone and paid at a till with another profile prints where that till
   may print, and the screen after payment says so.
5. **For the watcher, perhaps the owner: Print the bill with a chosen receipt printer gone.**
   Recommended: print on the pressing device's receipt printer and say so on the bill, as the owner
   chose for payment ("the guest is waiting at the table, so paper should come out somewhere").
   The alternative is to refuse, as Print the bill does for a gone A4.
6. **Cut (b) into (b1) and (b2)?** Recommended: yes, as above.

## Where the code and the spec disagree

- §7.4's "defaulting to the office printer" assumes one; O6 starts on the device's own invoice
  printer, as the owner approved at 10:15.
- §7.4's "every printer" becomes every printer the device's profile lists for invoices, plus its
  own invoice and receipt printers, as approved.
- The walk-up Counter sale's full invoice, which the box refuses, is its own queued item, A1697
  (lane O `queue.md:51`), not part of O6.
