# A1621-F — Pay for items' preview runs the real move and undoes it: plan

Status: cleared by the watcher, 2026-11-29 12:41 (lane B questions.md, "A1621-F plan: CLEARED"): whole rollback, no savepoint; the payment's errcode-14 fix stays in this PR, only through `fullDiskFailure` (Task 5). Fiscal-adjacent
(it decides the figure charged before an invoice; on a printed bill it runs the credit note's code
in a change that is always undone): **the owner lands it.** One pull request,
`feat/service-a1621f-preview-savepoint`.

_2026-11-29, after review: both payment previews (Pay for items and the whole bill) also run the
payment's issuance checks in the payment's order: the time check, the full-disk stop, the invoice
choice and the department's operation description (`checkIssuable`, `bill-payments.ts`, a fourth
shared step that now holds `assertRecordableAt`), so "Payment only" below no longer lists the
full-disk stop or `selectOrderInvoice`. `itemsOnFullDisk` tests errcode 14 with `fullDiskShaped`,
the part of `fullDiskFailure` that applies only under 16 MiB, and reads free space only when it
matches._

## What staff get

The figure Pay for items shows before staff take cash or charge a card is the one the payment
charges, because both come from the same code. Today the preview works the move out a second way
(#4636), and four review rounds found five cases where the two disagreed. Staff charging a card on a
separate machine act on that figure before Waitron records anything. Also new: the preview refuses,
as the payment does, while trading is stopped (time not confirmed, or a handover), on a printed bill
it gives the reopen's own refusals, and on a full disk a printed bill's preview says the disk is
full instead of showing a figure the payment cannot take.

## The two paths today

**Preview** (`bill-payments-api.ts:458` → `previewPayForItems`, `pay-for-items.ts:629`) runs in
`withTransaction` (`:638`), the write lock: one writer at a time, opened with `begin immediate`
(`packages/store/src/write-queue.ts:62`). **So it already waits behind a sale, though it writes
nothing.** It prices the picks with `priceItemPicks` (`:234`) and `owedAfterPayingFor`
(`pay-for-items-discounts.ts`). **Payment** (`:469` → `payForItems`, `pay-for-items.ts:469`), in one
transaction: reopens a printed bill (`reopenIfPrinted`, `:420`, filing a credit note), moves the picks
to a new bill (`moveItemsToNewBill`, `:268`), issues the source or, for a reader card, holds its
invoice (`:319`), then pays and issues the new bill (`beginBillPayment`, `bill-payments.ts:434`). A
reader card is charged after commit. Every write is a row in that transaction, so a rollback undoes
it: bills, lines, discounts, activity entries, sales, Veri*Factu (tax-record) rows, print jobs and the
rows that tell screens and background jobs something changed (handed out only after a commit,
`packages/db/src/tenancy.ts:35-40`; the backup stream's wake-up likewise, `write-queue.ts:99`).
Invoice numbers (`packages/db/src/allocate-number.ts:13`) and the chain head
(`packages/fiscal-verifactu/src/chain.ts:91`) are read from the database, not kept in memory. Outside
the transaction, and run only by the payment: the reader's "card at a reader" mark
(`bill-reader-payment.ts:228`), the card charge, and the incident recorded after a refused issuance
(`packages/core/src/incidents.ts:40`).

## Measurement

Scratch Vitest files on the set-menu test venue (`useVenueDb`), `pnpm exec vitest run <file>
--reporter=default`, deleted after. Bill: 3 Daily and 1 Special plus a-la-carte dishes (36 lines, or
314 for "large"), 10% off a Tarta and a Daily, 10.00 off the bill; picks a Tarta, a Flan and one of
two beers. "Savepoint" (a mark inside a transaction that can be undone back to, the rest then
committed) and "rolled back" (the whole transaction undone) both run the real move; each gave
today's figure and left the bill unchanged (asserted).

| ms, median / worst | today | savepoint | rolled back | Pay for items payment |
| --- | --- | --- | --- | --- |
| realistic (40 runs; 12 payments) | 6.4 / 12.7 | 32.4 / 63.6 | 20.0 / 31.4 | 60.2 / 78.8 |
| large (20 runs; 6 payments) | 12.9 / 20.9 | 61.9 / 91.9 | 32.0 / 72.8 | 97.6 / 103.9 |
| printed, realistic (30 runs) | 5.7 / 8.8 | not run | 53.9 / 88.0 | not run |

With the lock held 300 ms, today's preview took 306.5 ms and a plain read 6.5 ms. On a full disk
(48 MiB `hdiutil` image, 0 bytes free, SQLite's temporary files on it, as on a one-disk box):
today's preview answered every bill; the rolled-back preview answered the realistic and large bills
but was **refused on the printed bill with errcode 14** ("unable to open database file"); the
payment was refused `storage.disk_full` on unprinted bills and **errcode 14 on the printed one**. A
listener on the store's disk-full notice heard nothing from either errcode-14 refusal (it heard the
payment's `storage.disk_full`), because only errcode 13 is mapped (`packages/store/src/disk-full.ts:8`):
so the refusal does not stop the box's other writes, and the server does not call it a full disk.
With SQLite's temporary files on another disk the printed preview answered. The savepoint was refused
on a full disk in every case, and 20 savepoint previews added 2,719,232 bytes to the database's
change file, which the backup stream ships; 20 rolled-back previews added none. **A failure would
have looked like** a refusal, a growing change file, or a wake-up heard. **Limits:** Homebrew Node
26.13.1 with SQLite 3.54.1 on a Mac faster than a box, not `node:26-slim`; one figure varied about
70% between runs. Reader and hand-keyed previews were not timed.

## Decision and why

**Run the real move, read the figure, undo the whole transaction; no savepoint** (slower, refused on
every full disk, and a write the backup stream ships). The cost is the lock: a sale arriving waits
out one preview, about 20 ms instead of 6 on a realistic bill (worst 31) and 54 on a printed one
(worst 88, longer than an ordinary payment's 60 ms median). One Pay press can ask up to three
previews: the quote asks for a reader card and then cash when the reader's would be refused
(`apps/till/src/state/table-pay-quote.ts:108-127`), and Pay asks again (`till-app.ts:22255`). That is
about 60 ms of lock time per press on a realistic bill and 160 ms on a printed one (three medians,
summed, not measured together). Acceptable against four rounds of drift, more expected (the A1621
plan's 7a reopens a placed order around this move, lines 1323-1329; 7b changes how set menus group,
1446-1450; 8 changes the reopen's copies, 1545-1556), and a wrong figure acted on before Waitron
records anything.

## What changes

- **Shared checks.** From `beginBillPayment` (`bill-payments.ts:434-560`) one function both call
  takes: `requirePayableBill`, `requireReadyForPayment` (other dining, bill editor, unsent dishes,
  refund in progress), `refuseUntilRecordable`, `refuseNewIssuance` and `assertRecordableAt` (on the
  preview's own clock reading), `readBillFigures` with `fundsOf`, and, when the payment covers the bill,
  `refuseWhileAdvanceCorrectionOpen` and `refuseDiscountsNotHolding`. Payment only: `assertStillSignedIn`
  and the repeated-request lookup (they need a request id), the full-disk stop
  (`refusals.diskFull` → `refuseForDiskStop`), the counter basket and `storeSentReceiptLanguage`
  writes, `selectOrderInvoice`, `confirmAllocation` and the insert. `previewAllocation` stays the
  preview's second path to the split of applied, tip and change.
- **The preview** runs `withTransaction` (no incident recorded) and: reads the bill's current version
  numbers, so a bill changed since the till read it stays the payment's to refuse; reopens a printed
  bill (`reopenIfPrinted`, the session's person and session); runs `moveItemsToNewBill`
  (`holdSourceInvoice` true for a reader card); runs the shared checks on the new bill; takes its
  figure from `readBillFigures(...).meal`; then throws a private error only it catches, so the whole
  change is undone. An errcode-14 refusal with under 16 MiB free (`fullDiskFailure`,
  `boot-failure.ts:60`) answers `storage.disk_full` without noting the disk full. The route has no
  `payment.take` check or `assertRequestDevice`: harmless, as nothing survives, the figure is what it
  shows today, and the payment checks both. `till-api.profile-actions.test.ts:733`'s "non-writing
  previews" becomes "previews whose writes are always undone".
- **Refusal names.** A discount that no longer holds is still named as the source bill's row, so the
  till can offer its removal: the move hands back which source row each new discount row stands for.
- **Deleted:** `pay-for-items-discounts.ts`; `priceItemPicks` and all of `readPicks` but the pick
  checks and `bill.all_items_chosen`; in `set-menu-regroup.ts` `TakenRows`, `MovedBill`,
  `AdjustedLine`, `numberParts`, `rowsOnOwnBill`, `rowsLeftBehind`, `movedBill`, `linesOnOwnBill`,
  `linesLeftBehind`, `chargedOnOwnBill`, `chargedLeftBehind`; `refuseIssuingAsIf`; `movedFrom`/`heldAs`
  (`bill-discounts-read.ts:31`, `bill-discounts-crystallise.ts:94`); each confirmed unused with `rg`.
  **Kept:** `readBillForMove` and `chargedAfter` (`totalAfterAdjusting`), and the helpers the move calls.
- **Callers.** `previewPayForItems` gains the operator and session ids and the full sale dependencies;
  assertions do not change. Direct: `pay-for-items.test.ts`, `.move`, `.sent`, `.set-menus`,
  `.preview-discounts`, `set-menu-discount-moves.test.ts`, `set-menu-discount-supplement-only.test.ts`.
  Through the route: `pay-for-items.card.test.ts`, `.printed`, `give-back.test.ts`,
  `bill-payments-api.test.ts`, `till-api.disk-full-gate.test.ts`, `till-api.profile-actions.test.ts`,
  `till-api.profile-zones.test.ts`.

## Risks and what is NOT done

If the private error were caught by mistake, the move would commit: a test counts bills, lines,
sales, Veri*Factu rows, print jobs and activity entries before and after. Nothing times out a turn
of the lock. Not done: reader and hand-keyed timings, timings on a box, a printed bill's payment
timing, and the adjustment preview's own working-out (`totalAfterAdjusting`).

## Tasks (one implementer each, test first)

1. **The move names each discount's source row**, beside `movedFrom`/`heldAs` until Task 4; tested in
   `pay-for-items.move.test.ts` on a split part, a re-homed share and a copied percentage.
2. **Pull out the shared checks**, no change in behaviour (as built: three functions, `checkTradingFor`, `checkBillPayable` and `checkCoveringPayment`, because the payment's own steps sit between them; `assertRecordableAt` stays a separate call between the second and third); checked by the payment suites only
   (`bill-payments*.test.ts`, `pay-for-items*.test.ts`), unedited.
3. **Rewrite the preview** as above; `priceItemPicks` stays until Task 4. Failing tests first: nothing
   left behind (cash, reader, printed); the refusal names the source's rows; refused while trading
   is stopped; a printed bill holding a discount and a set menu, previewed then paid at that figure;
   a reader card previewed then paid at that figure. Callers change signature as listed.
4. **Delete the working-out**; move `priceItemPicks`' tests (`set-menu-dish-adjustments.test.ts`,
   `pay-for-items.move.test.ts`, `set-menu-regroup-moves.test.ts`) to `previewPayForItems`, same
   figures and codes; run `scripts/product-file-size.test.ts`, `scripts/write-path-tables.test.ts`,
   `scripts/sent-order-open.test.ts`; dated notes in the A1621 plan's 4b and `docs/backlog/menu.md`.
5. **Full disk**, in `payment-slip-full-disk.e2e.test.ts` (its own small filesystem in CI, its
   temporary files on it): at 0 bytes free, the large and printed bills' previews answer their
   figure or `storage.disk_full` and note nothing; the payment refuses `storage.disk_full`, the
   printed one included (its errcode 14 classified as in the preview, and noted as errcode 13 is).
   Failing tests first, for both the preview and the payment (watcher, 12:41): errcode 14 with under
   16 MiB free answers `storage.disk_full`; errcode 14 with room (a missing folder) does not.
   The PR carries a `Sale-path read changed:` line.
