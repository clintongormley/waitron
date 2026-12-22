# A2023 · Confirm a card payment in Find a bill

## Reuse search

- Traced `orManagerFinalises` from [#5670](2026-12-08-a1945-collection-window-reader.md) through Pay and compared [A2092’s choices](../specs/2026-12-16-a2092-card-no-answer.md) with Dashboard confirmation in `payments-resolution-routes.ts:405–600`. Reuse confirmation for restored cards. Leave partial refunds and different amounts outside this step.
- A2023 covers only a restored bill with a pending card payment and no provider row. In **Find a bill**, the manager opens the step from that card and chooses **Received** or **Not charged** before **Paid on the old box** (`bill-payments-loop.ts:72–91`, `widgets/copied-bill-dialog.ts`). Follow [A2092 slice 3b](2026-12-16-a2092-card-no-answer.md) for timing. A counted card remains pending. No bill payment means no decision.
- A2023 adds no manager link to the approved A2093 frames 10–14 and 20–23. While SumUp is still attempting the charge, keep both manager answers blocked (`payments-resolution-routes.ts:569`) and show only A2093’s choices until the evidence changes.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) · Till §§7.7–7.13 ba–be (26 Nov), A1945 Task 0 P0–P2/C3–C4 (9 Dec), approval c5 (11–12 Dec), PIN rules (13 Dec).
- The owner answered “Yes, build it (Recommended)” on 17 Dec at 09:39 (`desk/done/20261216-1838-p-a2093-reader-gives-up.md`). **Count as paid** issues and prints the receipt immediately. A later **Not charged** leaves that receipt in place and puts the shortfall back on the bill.
- The watcher cleared this plan with corrections on 17 Dec at 10:27. Build only after A2092 slice 3b lands and the owner approves the A2023 drawings through P and the desk. **Owner lands.**

## Pieces used

- App paths start in `src/`. Till `widgets/{find-bill-dialog,bill-payments-list,approval-step,supervisor-override-dialog}.ts`. Use a `wt-button` link action within the till. Reuse `wt-step-sheet`, `wt-combobox`, `wt-input`, `wt-form-actions` from `packages/ui/src/components/` and `formatMoney` from `packages/shared/src/money-format.ts`. Follow dashboard `screens/payments-screen.ts:1762–1853` for outcome and required note. Each app keeps its translations and PIN controls.

- 17 Dec drawing review. Put the small outlined **Record confirmed outcome** button and the **Restored bill** line in `widgets/bill-payments-list.ts` itself. Keep **Pay** available while the card has no answer and the bill still has a balance.
- On **Paid**, use the part-paid screen’s sizing for **Back** so the Spanish label fits at 390 px.

## One pull request · 3 hours · about 480 product lines and 450 test lines

**21 December forecast, 16:27.** Allow 70 product lines for lookup and original delivery,
140 for shared confirmation and the handheld route, 210 for till controls and delivery,
and 60 for translations and guides. Tests include 117 lines for lookup and delivery,
2 for support, about 150 for server checks and 180 for the till.

**Watcher decisions, 21 December, Lane I questions, 15:48–16:15.** These supersede the original
counted-card case. Exclude bills with an emergency-switch fingerprint on read
and write. Test that a counted card with a provider record stays protected (frame 06).
Keep Pay live (frame 01) and test both refusals, while the card is unresolved and
while the old-box question is unanswered.

For frame 05, show “printed” only after confirmed printing. If the original till lacks
a printer, offer Print and Email on the confirming handheld for the undelivered
original without changing the issuing device. Test both advance and final receipts.
Use the existing bill routes for the final receipt. Only on **Received**, in the
confirmation transaction, call `recordRestoredAdvance` for the eligible card.
For an advance with no delivery, use `recordUnsentInvoiceDelivery` with a distinct
internal request key. Require that key and an outstanding original before allowing
`enqueueOriginalReceipt` or `requestEmailDelivery` through the existing device and
zone checks. Test an ordinary advance restored later and an already queued original.
Keep ordinary reprints and email rules unchanged. Lane L reviews delivery. The owner lands.

1. **Build the restored-bill step first.** Start with failing tests in `till-app-{find-bill-pay,handheld-pay}.test.ts` and `find-bill-bills.test.ts`. Keep eligible bills reachable in `find-bill-bills.ts`. Open the selected card through `screens/{found-bill-opening,till-find-bill-screen}.ts`. Use `overrideToCheck(…, checkedAnyway = true)` (`pin-check-ahead.ts:55`) to ask even a signed-in manager for their PIN. Add no new PIN check. Check Cancel, two cards, no reader, another device and balance refresh.
2. Share Dashboard confirmation (`payments-resolution-routes.ts:552–599`) with a route beside `bill-payments-api.ts`. Reuse the `payments-api.ts` ownership check. Recheck authority, ownership, clock and state at write. Test shared refusals once in `payments-api.stuck.test.ts`. Connect till `api/payments-api.ts` to the new route. In `bill-payments.card.test.ts` test only what the till route adds — `payment.take`, device and zone access, exact bill and card, and the `hardware.manage` PIN (`approver-pin.ts`, `authorizeByPin`). Rerun profile and zone guards.
3. **Fiscal effect.** Use 3b’s `completeBillPayment` and `failBillPayment` with the manager and required note. **Received** can issue an advance or final invoice. Draw and test print or email for any new document (`screens/ticket-delivery.ts` and its test). Check the balance in Find a bill after **Not charged**. Update `guide/{en,es}/table-service.md` and `docs/backlog.md`.

**21 December, 18:06.** The watcher cleared up to 620 product lines and 500 test
lines including support for the Paid screen and delivery of both originals.
The confirming handheld reads the marked advance by sale id and the final receipt by bill id.

**21 December, 18:43.** The watcher cleared the review fixes. Include seated bills
with eligible cards in the unpaid list. Keep the existing staff picker. Show the
latest refusal, keep only PIN failures on the PIN step, refresh after a lost reply
and acknowledge Received even when there is no receipt to deliver.

**21 December, 18:56.** The watcher limited the extra seated listings to operators
and tills that can confirm. If the reply is lost and the bill is gone, open its
filed ticket without asserting a card outcome. Acknowledge a confirmed payment
even if the closed bill has no new invoice.

**21 December, 19:26.** The watcher allowed up to 790 product lines and 700 test lines for Lane P’s fixes.
**19:45.** The watcher left the two-receipt case in the [restore bundle](../../backlog/box.md). When one confirmation issues both receipts, the handheld shows the advance and Dashboard lists the undelivered final receipt.

Land-check:
product: 400-790
tests: 350-700
files:
- apps/server/src/bill-payments*.ts
- apps/server/src/payments*.ts
- apps/server/src/find-bill-bills*.ts
- apps/server/src/find-bill-api.ts
- apps/server/src/boot.ts
- apps/server/src/till-api-deps.ts
- apps/server/src/till-api.profile-*.test.ts
- apps/server/src/invoice-delivery-status.ts
- apps/server/src/receipt-undelivered.ts
- apps/server/src/transaction-receipt-api.ts
- apps/server/src/testing/bill-venue.ts
- apps/server/src/guide/*/table-service.md
- apps/till/src/api/*payments*.ts
- apps/till/src/api/client*.ts
- apps/till/src/api/find-bill*.ts
- apps/till/src/i18n/strings*.ts
- apps/till/src/i18n/strings/*.ts
- apps/till/src/widgets/bill-payments-list.ts
- apps/till/src/widgets/find-bill-dialog.ts
- apps/till/src/widgets/paid-screen.ts
- apps/till/src/widgets/settlement-document-dialog.ts
- apps/till/src/state/found-bill-pay.ts
- apps/till/src/screens/till-document-delivery.ts
- apps/till/src/screens/*bill*.ts
- apps/till/src/screens/ticket-delivery*.ts
- apps/till/src/till-app-find-bill-pay*.test.ts
- apps/till/src/till-app-handheld-pay*.test.ts
- docs/backlog.md
- docs/superpowers/plans/2026-12-17-i-a2023-handheld-outcome.md
