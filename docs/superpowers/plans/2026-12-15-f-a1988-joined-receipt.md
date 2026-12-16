# A1988-1 · Joined collection slip and receipt

## Reuse search

- `rg -n 'enqueueCollectionTicket|enqueueSaleReceipt|owesOriginal|printOwedReceipt' apps` found both slip paths and the existing original-receipt recovery. Extend the payment hook. Reuse Send and `apps/server/src/owed-receipts.ts` as they are.
- `rg -n 'enqueueOriginalReceipt|enqueueInvoiceReceipt|reserveStagedInvoiceDelivery|resendInvoicePrintJob' apps/server/src` found the original, routing and retry paths. Extend ordinary receipt printing only. Reuse the saved delivery choice and the current original/copy checks.
- `rg -ni 'partial.?cut|cutter|feedAndCut|make:|model:' packages/{printing,db,print-agent}/src apps/{print-agent,server}/src` found the full-cut builder and agent reports with optional make and model. The printer record has no cutter field. Extend the builder. Visible reports omit network printers, so leave them alone. See [printer schema](../../../packages/db/src/schema/printers.ts#L35) and [agent reports](../../../apps/server/src/print-agent-reports.ts#L45).

## Current design and pieces used

- **Current design.** Use c5 frames 9–10 and [A1988 §8](../specs/2026-12-09-counter-on-the-new-order-column-design.md#8-the-number-and-the-receipt-two-joined-tickets), approved 9 December 2026 in [Current drawings](../../../DESIGN.md#current-drawings). Set aside the older `ad` Counter drawings. Scope is [item 6](2026-12-09-f-a1988-1-counter-list.md#following-prs--each-about-three-hours). The owner said, “the verifactu qr has to be at the top, but i think it can go under the order number (we can treat it as two joined tickets)” ([§0](../specs/2026-12-09-counter-on-the-new-order-column-design.md#0-where-this-came-from)).
- **Pieces used.** `apps/server/src/order-number-slip.ts` supplies the number, words and size. `apps/server/src/receipt-ticket.ts` supplies the entire receipt, with its QR at the top. Keep the printer's roll settings and both document languages. Paid keeps its existing print, email, status and refusal controls in `apps/till/src/widgets/settlement-document-dialog.ts`.

## Build decisions on 15 December

One PR, about 350 production and 330 test lines within three hours. A customer paying first at a numbered Counter gets one print job when the original receipt is requested on the same printer within 60 seconds. The watcher cleared this wait (the existing `PRINT_RETRY_MAX_WAIT_MS`), separate full invoices and steps 1–3 plus the partial cut at 00:49. At 10:58 the owner chose “Partial cut on every printer (Recommended)”. No changes to fiscal data, payment amounts, screens, printer discovery or schema.

1. In `apps/server/src/bill-payment-settlement.ts` and `receipt-print.ts`, keep the existing eligibility checks. Queue the slip immediately at Send, for saved email or A4, full invoices, already issued originals and known unattended settlements. For eligible payments save the printable slip in the same transaction, with no sale link. Use the existing job ID option with the sale ID for lookup. On replay leave an existing job alone. When the till cannot request a receipt, it says so in the payment request, including the last part payment. Print the number immediately then. If the till disappears, release the number at the deadline. The ten-minute owed receipt process stays separate.
2. In `packages/printing/src/{outbox,runtime}.ts` and `apps/server/src/print-api.ts`, delay only queued collection slips with a future next attempt, including the long poll wake-up. Keep the clock rollback escape. A queued slip is outside the failed-job barrier (`runtime.ts:158–165`). This keeps the original printer, language and number across restart. A separate timer would need to recover those choices and distinguish missing slips from slips already printed.
3. In a server `joined-receipt.ts` helper called by `enqueueOriginalReceipt`, update that row in place under the original's transaction only while queued, untried, before release and on the same printer. Keep its ID, clear the delay and collection kind, apply the normal original links and keep the existing `collection_ticket` recipe alongside the sale link. If the update misses, use ordinary receipt printing. Release the slip alone on a different printer choice or email (`invoice-delivery.ts`). If the receipt request fails, the saved slip still has its deadline. In `refreshWaitingOriginals`, keep the prefix or release the slip alone if the receipt becomes unusable. Preserve both on moves and retries in `print-job-reprint.ts` and `invoice-print.ts`. A retry after partial output can repeat the number. Copies contain only the receipt.
4. In `packages/printing/src/escpos.ts` and `order-number-slip.ts`, choose the separator at layout for every transport. Append the original receipt bytes unchanged. Request a partial cut on every printer. If the printer ignores it, leave the tickets joined. The watcher at 11:25 on 15 December requested one labelled NETUM print for the owner to check against c5. Lane P reviews screen changes only.

| Source | Evidence | Limit |
| --- | --- | --- |
| [Epson GS V, function A](https://download4.epson.biz/sec_pubs/pos/reference_en/escpos/gs_cv.html) | “1, 49” “Partial cut” | Request `GS V 1` between tickets. Keep the existing final cut. Verify the physical result separately. |

## Tests first

In printing, `runtime.test.ts` checks the drawer and another document pass a held slip and the slip releases on time. `escpos.test.ts` checks both commands. In the server, `counter-bill-payments.test.ts` covers the last part payment, the receipt flag and recovered card replay. `receipt-print.test.ts` checks Send, cash, one Print/Done original with the exact receipt suffix and late or different-printer delivery. `payment-slip-print.test.ts` checks that failed refresh preserves the number. `print-job-reprint.test.ts` checks moves, retry and copies. `print-api.test.ts` checks wake-up after a lost request. Run existing `owed-receipts.test.ts` for later recovery. Update A1988 in `docs/backlog/till.md` and its index in `docs/backlog.md` with the build.

## Number size on 16 December

The owner reported “the cut worked” and “it printed, but not very big” (watcher, 10:52).
Keep the caption small. Use the existing raster font for bold digits at up to eight times normal size,
reducing the scale to fit the roll. Check the image heights in the outgoing bytes and the number
in the print preview. The owner checks one new labelled NETUM sample against c5 frame 9.

| Source | Evidence | Limit |
| --- | --- | --- |
| [Epson character size](https://download4.epson.biz/sec_pubs/pos/reference_en/escpos/gs_exclamation.html) | “Enlargement in horizontal direction: 1–8” | Use this range as a reference for the drawn digits. The printer receives an image. |
