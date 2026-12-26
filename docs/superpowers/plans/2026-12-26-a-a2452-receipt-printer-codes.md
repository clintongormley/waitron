# A2452: print table QR codes on a receipt printer, one after the other

**As built, 26 December 2026, where it differs:** each text on a label is one picture, however many lines it wraps to. Every letter Noto Sans Bold has prints as written, and the others print as a receipt prints them (`?` at worst). Stacked accents get extra rows. The printer menu, not only its look, is shared with the QR label window (`printer-menu.ts`), which now shows each printer's paper too. The watcher raised the size to 460 product and 580 test lines.

26 December 2026. Read at `7994933e23`, on top of A2373's 2c (section 15 of its plan), which gives the window table ids and must land first. **Ran** = I ran it in a scratch folder, now deleted. The rest is read only.
Owner, 11:12: "if it's a receipt printer, then we should print one after the other." 11:18: the label always says "Order from your phone".
**When it lands:** nothing yet, because the page is hidden (`available: false`). Once it opens: choose tables in Print codes, press the button, pick **Bar**, and one label per table comes out of that printer, cut apart. A venue with no receipt printer sees no change.
## Reuse search
Searched `apps`, `packages`, `scripts` and `docs` for `equipment_label`, `print_jobs`, `enqueuePrintJob`, `qrRaster`, `chooseQrDots`, `feedAndCut`, `printerDetail`, `reprintDocument`, `jsqr`, `/printers`.

| Found | Use |
| --- | --- |
| **QR label** for a printer or card reader: Dashboard button with a menu of printers, then a job (`equipment-qr-label.ts:259`, `print-printers-routes.ts:322`, `equipment-label.ts`) | Same flow and words: the menu, the "queued" line. Its drawing code is shared |
| Receipt QR sizing: `chooseQrDots`, `withQuietZone`, `qrRaster`; `qrModules` (level M) | As they are |
| The print queue: `enqueuePrintJob` (`outbox.ts:17`) | As it is. Kind `equipment_label`, already called "QR label" in the queue, so no migration |
| A list of printers for people who may not manage printers (`report-api.ts:653`, `orders-api.ts:241`) | Same pattern, for this page's permission |
| `tableCodes`, `tableMenu` and the sheet route (`management-floor-routes.ts:190, 284`) | Extended |
| **Smooth letters (owner, 13:44):** the A4 invoice for office printers draws Noto Sans Bold outlines and has sharp turn them into dots (`invoice-font.ts`, `invoice-raster.ts`); `wrapInvoiceText` and `invoiceTextWidth` (`invoice-page.ts`) measure and break lines in that font | Font, measuring and breaking imported as they are. The outline loop sits inside `renderInvoiceRaster`, a file on the fiscal list, so it is not moved out; the label draws its line in about six lines of its own |
| `ditherToRaster` (logos) | Not used: it scatters dots along a letter's edge. A letter's dot prints when it is more than half ink |
| `bitmap` (`escpos.ts`) | As it is, for each line's picture |
| `printEquipmentLabel` (A4, in the browser) | Unchanged: it cannot reach a receipt printer |

**Current design:** the A2373 window and 2c's drawings, approved 24 and 26 December. The printer menu and the paper label: `~/waitron-campaign-p/designs/a2452/`, approved by the owner 26 December 13:44 ("yes build it, but smooth out the font, it looks quite pixelated"). **Pieces used:** `wt-row-actions` with a labelled trigger, `wt-button`, `wt-form-actions`, `FirstListRead`, `dashboardReadNotice`, `signInInPlace`. **New shared pieces:** the menu button's look, moved, not new.
## Decisions
1. **Which printers.** Every active printer of the receipt kind (`isReceiptPrinter`, `printers.ts:115`), kitchen ones included. Not deleted, switched-off or office (A4) ones.
2. **Permission:** `venue.configure`, as for the whole page. The usual printer list needs `hardware.manage`, so the page gets its own short list (id, name, paper width), drawn with `printerDetail`.
3. **One job per label,** all queued in one transaction, sorted by table name across the chosen zones, as on the A4 sheet. One big job would be worse: 60 labels are about 1.6 MB, a Bluetooth send is killed after 45 s (`rfcomm.ts:80`), a job is handed out again after 60 s (`runtime.ts:20`), and each retry would start again at the first label. With one agent the labels come out in that order, also after a retry; a label given up after five tries is missing and the rest carry on. Where two agents reach the same network printer, neighbouring labels can swap; each label names its table.
**Labels let everything else go first.** An agent takes one job at a time for all its printers, so today 40 labels would hold up the kitchen's tickets too. In `claimPrintJobs`, jobs of kind `equipment_label` are handed out after all others, and a label waiting to be retried holds back only other labels. This also applies to the QR labels of printers and card readers.
**The printer alert** counts a waiting label after 10 minutes instead of 2, because a long run that is printing normally would otherwise raise it. A label given up still raises it at once.
4. **The box makes the labels.** The window sends the printer and the table ids. A table that is gone is `table.not_found` and nothing is queued. No online address: the window's existing sentence, and nothing queued.
5. **Cutting:** the same feed and full cut as receipts. Waitron does not record whether a printer has a cutter. Without one, the labels should come out as a strip with about 2 cm blank between them, to tear. **No drawer command** is ever sent, and tests check it.
6. **Printing twice.** The button is locked while sending. Pressing again afterwards prints a second, identical set, as for equipment labels. **Printer offline:** The jobs wait and retry like any other. Labels stuck on one printer cannot be moved to another, as with QR labels: print them again on the other. The stuck ones still come out when their printer returns.
7. **Codes replaced meanwhile.** A label still waiting, or printed again from the queue, carries the old code, like paper printed before the change. The replace window already says "The printed codes for these tables will stop working." Nothing is deleted from the queue.
8. **A box with a spare:** print jobs and tables, with their codes, are copied to it, and it receives the key to their secret when it joins (`classification.ts:155, 198, 296`), and Cloud names the address after the venue, not the box, so waiting labels stay correct. One being sent at the switch may print twice.
9. **Words on the paper:** the restaurant's main menu language, English if Waitron lacks it, as on A4. They move to the box (`apps/server/src/i18n/`), which gives them to the A4 sheet too, so there is one copy.
## Size of the code
The real address is `https://v-<venue id>.es.waitron.io/_order/t/<43 characters>`: **113 characters, 45 squares** across, error correction M, as on receipts (by the QR standard, about 15% may be damaged).

| Paper | Dots per square | Code | With its white border | Label length, about |
| --- | --- | --- | --- | --- |
| 58 or 80 mm, 180 dpi | 6 | 38.1 mm | 44.9 mm | 83 mm |
| 58 mm, 203 dpi | 6 | 33.8 mm | 39.8 mm | 74 mm |
| 80 mm, 203 dpi | 7 | 39.4 mm | 46.4 mm | 80 mm |

**Ran:** I drew a label at all four settings, took the code back out of the printer bytes, then blurred, greyed, added noise and turned it, and read it with `jsQR`, the reader the till's scanner uses. All four read down to 160 pixels wide, turned 0, 6 and 23 degrees. At 130 pixels they read at 0 and 6 but not 23. Sixty labels took 0.2 s to make.
## The tasks
**Task 0. The queue.** `runtime.ts`: `order` starts with `j.printout_kind is 'equipment_label'`, and the "earlier job waiting for its retry" check gains `and (w.printout_kind is not 'equipment_label' or j.printout_kind is 'equipment_label')`. `print-job-trouble.ts`: `printJobInTrouble` uses 10 minutes for `equipment_label`.
- `runtime.test.ts`: "hands out a kitchen ticket and a receipt queued during a run of labels before the next label, and keeps the labels in order" (fails: they come last); "a label waiting for its retry does not hold back a receipt" (fails: nothing is handed out).
- `print-job-trouble.test.ts`: "a label waiting three minutes is not trouble, one waiting eleven is, and one given up is at once" (fails: three minutes is trouble).
**Task 1. The label.** New file `apps/server/src/table-label.ts` (a Land-check file), since this drawing is async and `equipment-label.ts` is not: `drawTableLabels(printer, { heading, note, tables: { label, url }[] }): Promise<Uint8Array[]>`. The QR lines it shares with `formatEquipmentLabel` move into one exported function there. `i18n/table-label.ts` holds the words.
- **Letters:** each line is one picture as wide as the printer's line, drawn from Noto Sans Bold's outlines at the printer's own dots, never enlarged, and centred by its measured width. Capital height in dots, as lane P's drawing measures: 18 for the restaurant's name and the words, 71 for a whole number without a leading zero, 35 for any other table name. Text goes through `prepareText` first, then `wrapInvoiceText` at `safeWidthDots`, with `"bold"` given to it and to `invoiceTextWidth` (both default to regular). **Ran:** Noto Sans Bold has all 339 characters `prepareText` can leave; its capitals are 0.714 of its size; the lines come out 18, 35 and 71 dots tall and up to 24% wider than the drawing's ("Mesa da fiestra grande" breaks after "Mesa da" on 58 mm; lane P is told); six lines took 12 to 57 ms.
- **Places** as drawn. Line heights, not the font's own: 30 dots with the letters standing on row 24 (name, words), 60 with row 48 (table name), 73 with row 72 (whole number). In order: 16 blank dots, name, code with its white border, table, 24 dots, words, 8 dots, feed and cut. The blank rows are part of the pictures. The code is still `qrRaster`: whole dots, no smoothing.
- **Outside any transaction**, as for a logo (`receipt-logo.ts`): sharp works on its own thread, and drawing must not hold the write lock. The name and the words are drawn once for a whole run. Sharp is loaded with `await import("sharp")`, as `invoice-raster.ts` does.
- The queue's preview shows these lines as pictures, not as text.
- `table-label.test.ts`: "prints the name, the code, the table and the words at every paper setting" (reads the 113-character address back with `jsQR`, checks the order of the pictures, that no ink passes the safe width, each capital height on flat-topped text (`HELENA`, table 14), that `previewPrintJob` reads no text back from the lines (the printer's own letters it does read), the cut and no drawer command); "breaks a long table name between words"; "a table called 01 prints as 01" (its ink is as wide as "01"); "every character a printer can print is in the font". Fail: no such file.
**Task 2. The box.** `GET /management-api/table-codes/printers`, and `POST /management-api/table-codes/print` with `{ printerId, tables }`. It reads the printer, the tables and the codes in one transaction, draws the labels after it, then queues them all in a second one, where `enqueuePrintJob` checks the printer again; a code replaced in between is decision 7. The sheet route and the new one share one function that lists tables, and the sheet returns the words. A missing table or printer answers 400: a `runBodyIds("table.not_found", "printer.not_found")` boundary in `management-api-errors.ts`, beside 2c's `runBodyTables`. Not a list, an empty one, an item that is not text, or a table named twice is `management.request_invalid`, field `tables`.
- `management-api.floor-plan-sets.test.ts`: "queues one label per table, in the order asked, and no drawer job"; "queues nothing for an unknown table, a switched-off or office printer, or no address"; "lists active receipt printers to a venue manager without printer rights, and refuses staff" (a custom role holding only `venue.configure`). Fail: 404.
**Task 3. The window.** `contract.ts`, `client.ts`, `table-codes.ts`, `table-codes-print.ts`, `table-codes-paper-dialog.ts`, words in five languages. The last row is **A4 sheet…**. If the printers cannot be read, it still works. When a print is refused for a missing right, the button is a plain **Sign in for this action** with no menu. Move the look of the menu button out of `equipment-qr-label.ts` into `apps/dashboard/src/widgets/menu-button-styles.ts`, used by both windows, and list it in `docs/developers/shared-pieces.md`. Words and rules: lane P's `~/waitron-campaign-p/designs/a2452/builder-notes.md`.
- `table-codes-print-dialog.test.ts`: "offers each receipt printer and the A4 sheet"; "sends the shown tables, sorted by name across zones, to the printer picked and says how many are queued"; "sends once when pressed twice"; "keeps the choices after a refusal"; "still prints the A4 sheet when the printers cannot be read". Fail: no menu. "Prints straight away with no receipt printer" passes today and must keep passing.
- `table-codes.test.ts`: the A4 words now come from the box. Then pictures, both themes, and lane P.
Nothing adds a table, setting or migration, or touches a file on the fiscal list. It gets the full review: it queues work by ids from a request and changes the print queue.
## Lane P
Drawn: `~/waitron-campaign-p/designs/a2452/builder-notes.md`. Approved 13:44; lane P checks the printed bytes beside the drawing.
## Not proven
- Nothing was printed on paper or read with a real phone. The length assumes the usual line spacing. How a printer without a cutter treats the cut command is not known.
- How long a run takes. A ticket or receipt waits for at most the label being printed.
**Questions only the owner can answer:** none.
## Land-check for printing codes on receipt printers
Land-check:
product: 350-460
tests: 430-580
files:
- apps/dashboard/src/dashboard-app.search-modules.test.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/table-codes*.ts
- apps/dashboard/src/screens/ways-to-order.test.ts
- apps/dashboard/src/widgets/count-text.ts
- apps/dashboard/src/widgets/equipment-qr-label*
- apps/dashboard/src/widgets/printer-menu.ts
- apps/dashboard/src/screens/table-codes-*
- apps/server/src/equipment-label*.ts
- apps/server/src/table-label*.ts
- .claude/rules/hardware.md
- apps/server/src/management-api-errors.ts
- apps/server/src/print-job-trouble*.ts
- docs/developers/shared-pieces.md
- packages/printing/src/runtime*.ts
- apps/server/src/i18n/table-label*.ts
- apps/server/src/management-*floor-*.ts
- docs/superpowers/*
- docs/backlog/payments.md
- docs/developers/conventions-ui.md
- deploy/third-party/README.md
- deploy/third-party/noto-sans/README.md
- apps/server/src/print-job-preview.ts
- apps/server/src/testing/decode-ticket.ts
- packages/dashboard-kit/src/contract.ts
- packages/venue-service/src/dashboard/client.ts
- packages/venue-service/src/dashboard/strings.ts
- packages/venue-service/src/dashboard/table-codes*.ts
