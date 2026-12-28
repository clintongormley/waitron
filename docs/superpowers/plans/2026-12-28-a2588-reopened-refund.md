# A2588 · Refund the full price after Reopen bill

## Reuse search

`rg` for `billPayments`, `tenders`, `readRefundableTenders` and `rowsAddedBy` in the server, core and database, plus the 8 December refund plan.

- **Payments** · On main `b11acbe607` the driver paid €34.65 cash, removed the 10% discount and took €3.85 cash or by simulated reader (lane K, `receipts/a2588/{cash,methods}.log`). Both appear in `bill_payments` as received with zero held. Only the first has a receipt payment row (`tenders`). `keptCentsSql` counts both. `correction-payments.ts:164–175` reads receipt and advance rows alone. Both runs offered only €34.65 cash for dishes and goodwill. The cash-only bill's €38.50 preview failed with HTTP 400 on amount.
- **Dishes** · `correctionTargetLines` shows €18, €13.50 and €3.15. Reuse `readCorrectableLines`, which includes increases. Keep core's allocation, VAT limits and check against the original plus prior corrections (`record-correction.ts:370–382`).

**Current design** · [Refunds](../../../DESIGN.md#current-drawings), `4-refund` and [§4](../specs/2026-12-08-one-refund-window-design.md#4-how-it-looks), approved 8 Dec 2026, with Refund method of 26–27 Dec.

**Pieces used** · Keep `apps/till/src/widgets/give-back-form.ts` (panel, methods, amounts and buttons), `give-back-lines.ts` (dish choices and `formatMoney`) and `give-back-under-way.ts` (finish a split refund). No new controls or wording.

## One PR after lane F's A2421 PR 2 lands on main

Lane L reads plan and change. The watcher clears the build. The owner lands it. Run each named test red, then green.

- [ ] **Same bill only** (database). Keep settled tenders closed. At `core.sql:663` admit only a pending, tip-free refund on a received cash/card bill payment without tender, hold or advance, for that reclosed bill's open staff correction. At :604 allow its completed refund against the same bill's cancellation through that filed correction (`invoice-corrections.ts:735`). Test unrelated bills still fail and a cancelled dish on a full invoice files. Rebuild with `pnpm --filter @waitron/server migration-baseline rebuild --set core`. Lead with the venue reset.
- [ ] **Cash €38.50 or original reader €3.85 then cash €34.65** (server, dishes and goodwill). Reuse `reopenedWithTenOff`, `giveBackBody` and simulator. Count eligible meal payments before advances in `readCorrectionPayments` and `paymentMoneyLeft` via `netOfRefunds` and `billCardRefundRemaining`. Limit these choices to corrections in read, preview and write. Exclude extras, plain refunds and cancellation-only payouts. Block direct bill refunds during correction.
- [ ] **Lemonade alone €3.50 and added dessert alone**. Extend `familyOf`/`namedFor` and `allocatePicked`. Match increases by source dish (`dishLinesOfRows`), product and VAT. Show €20, €15 and €3.50 once each and unmatched additions separately. Map allocated rows to selected dishes on replay too.
- [ ] **Retry pays once**. Resolve bill payment ID within receipt for permission, reservation, status and retry. Replay by payment and submission. Keep links without tenders in `readCorrectionLegsOf` and `refundIdsOn`. Match capture by provider and reference. Check `paymentReturned` before cash substitution and block emergency returns by payment ID. Test pending, decline, duplicate submission and split resume.
- [ ] **Reprint still shows €38.50 paid**. Exclude correction refunds from direct deductions in `readReceivedPayments` and `keptCentsSql`. Reject €38.51. Require €38.50 returned, −€38.50 in refund corrections, zero kept and owed. Sum original, reopening and refund with `filedInvoiceOf` for zero base and tax per rate (€35 at 10%, €3.50 at 21%). Run schema guards and unchanged fiscal write-path and immutability tests. No fiscal writer or chain changes.

Land-check:
product: 280-490
tests: 140-240
files:
- docs/superpowers/plans/2026-12-28-a2588-reopened-refund.md
- apps/server/src/reopened-discount-item-card.test.ts
- apps/server/src/bill-refunds.ts
- apps/server/src/receipt-payments.ts
- apps/server/src/correction-payments.ts
- apps/server/src/closed-bill-money.ts
- apps/server/src/give-back-read.ts
- apps/server/src/give-back-plan.ts
- apps/server/src/give-back-press.ts
- apps/server/src/give-back.ts
- apps/server/src/invoice-correction-cash.ts
- apps/server/src/invoice-correction-legs.ts
- apps/server/src/tender-refund-api.ts
- apps/server/src/tender-refund-authorization.ts
- apps/server/src/tender-refund-reservation.ts
- apps/server/src/tender-refund-sends.ts
- apps/server/src/tender-refunds.ts
- apps/server/src/trading-day.ts
- packages/db/src/schema/invoice-corrections.test.ts
- packages/db/triggers/core.sql
- packages/db/drizzle/0000_baseline.sql
- packages/db/drizzle/meta/0000_snapshot.json
- packages/db/drizzle/meta/_journal.json
- scripts/migration-baseline-epoch.json
