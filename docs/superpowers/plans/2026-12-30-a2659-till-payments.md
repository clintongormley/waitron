# A2659 · Show every payment on the final Paid screen

## Reuse search

- `rg 'offeredWays|find\(usable\)|refundDestinations' apps/till/src apps/server/src/give-back-read.ts` explains A2650’s `method.png`. The box offers Cash first, even against a card. `widgets/give-back-draft.ts` filters offers and `give-back-dialog.ts:309–321` selects the first usable one. **Deliberate.** [Refunds](../../../DESIGN.md#current-drawings) lines 4037–41 and 4139–46 record the owner’s 22–23 December decisions and 26 December pictures. Leave Refund alone per lane F’s `questions.md`, watcher 30 December 12:22 CET, and revised `queue.md` A2659.
- `rg 'showPaidTicket|settlementForPaidBill|closedBillHistory|paymentHistory' apps/till/src` explains `paid.png`. `state/bill-payment-results.ts:666–672` passes the whole balance. `state/paid-settlement.ts:71–85` keeps just the last payment for the heading and “Paid by” in `widgets/settlement-document-dialog.ts:660–749`. Reuse Find a bill’s read-only rows directly. Its `closedBillHistory` fetches the balance again and Pay’s list adds actions.

## Current design

- [Paid](../../../DESIGN.md#current-drawings) lines 3464–73, #5508 and `2026-12-08-paid-foot` C, approved 8 December, supersede the slip in November’s k 4. Keep [till redesign §§7.11 and 14.5](../specs/2026-11-26-till-handheld-redesign-design.md) and the between-guest screen otherwise. Use [A bill’s payments](../../../DESIGN.md#a-bills-payments-till), A2257 `returned-*` and `kept-*`, approved 22 December 2026.
- Design rule change: After a split, Paid shows the bill’s paid total and one row per payment. These replace the last payment’s sentence and method, reader name and tip summary. Ask the watcher to take this change to the owner with lane P’s pictures before landing.

## Pieces used

- Under `apps/till/src/widgets/`, keep `paid-screen.ts`’s panel, top bar, tick, amount and foot, the settlement dialog’s receipt and `pay-equipment.ts` slip. Use `bill-payments-list.ts`’s `paymentHistory(balance, balance.timeZone)` with inherited `bill-pay-dialog-styles.ts` styles. `packages/ui/src/bill-money/{balance,history}.ts` supply `paidOnBill` and `wt-menu-row` with shared `money-format.ts` and `date-time.ts`.

## One PR · Tests first

- [ ] In `till-app-handheld-pay-document-choice.test.ts`, extend “the third share’s answer” and “a final cash share” using `threeShares`. Assert €120 and three separate €40 rows in order, including two cards then Cash with €10 change. Keep receipt assertions. Run `pnpm --filter @waitron/till exec vitest run --maxWorkers=2 till-app-handheld-pay-document-choice.test.ts`. Expect €40 and missing rows.
- [ ] Give the shares distinct times out of order. First prove the same failure on the €80.52 Counter bill (€60.52 last) and cash followed by a counted card once confirmed. Use the Counter and reader suites below. Check printed table and Find paths through `whole-bill-pay.ts` and `found-bill-pay.ts` for a final split before editing. Bring any missing server data back to the watcher.
- [ ] Pass the matching balance on `PaidPayment` through `settlementForPaidBill` and Counter’s `#showResult` (client.ts:569,711). Pass the fresh balance at bill-payment-results.ts:233 for a late card. Prefer the live `earlierCards.balance` after confirmation. With two or more received payments on final Paid, show formatted `paidOnBill` and group the history in one inset `section.payments` for sideways phones. Extract `paid-facts.ts` to keep the dialog under its cap. Preserve change, slip, next bill, single payments, separate receipts and unanswered cards. No server, filing or payment changes.
- [ ] Run each changed suite, plus `till-app-settlement-documents.test.ts`, one at a time. Include sideways phone pictures.
- [ ] Rerun both cases and `settlement-document-dialog.test.ts` to green. Update “Continue with the next guest” in all five `table-service.md` guides. Repeat the split from `~/waitron-campaign-f/receipts/a2650/walk.md` in headless Chromium. Check €12.98 above Cash €6.49 and Card €6.49, receipt and slip reachable. Lane P reads phone and wide, light and dark, including Galician, before push. Include `Design rule change:` in the PR and file the landing request with P’s pass. The watcher lands it.

Land-check:
product: 45-95
tests: 35-85
files:
- apps/till/src/state/bill-payment-results.ts
- apps/till/src/screens/till-counter-tender.ts
- apps/till/src/till-app-counter-owed.test.ts
- apps/till/src/till-app-bill-reader.test.ts
- apps/till/src/state/paid-payment.ts
- apps/till/src/state/paid-settlement.ts
- apps/till/src/widgets/paid-facts.ts
- apps/till/src/widgets/settlement-document-dialog.ts
- apps/till/src/till-app-handheld-pay-document-choice.test.ts
- apps/server/src/guide/*/table-service.md
- docs/superpowers/plans/2026-12-30-a2659-till-payments.md
