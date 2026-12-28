# A2588 · Refund the full price after Reopen bill

## Reuse search

`rg` for `billPayments`, `tenders`, `readRefundableTenders` and `rowsAddedBy` in the server, core and database, plus the 8 December refund plan.

- **Payments** · On main `b11acbe607` the driver paid €34.65 cash, removed the 10% discount and took €3.85 cash or by simulated reader (lane K, `receipts/a2588/{cash,methods}.log`). Both appear in `bill_payments` as received with zero held. Only the first has a receipt payment row (`tenders`). `keptCentsSql` counts both. `correction-payments.ts:164–175` reads receipt and advance rows alone. Both runs offered only €34.65 cash for dishes and goodwill. The cash-only bill's €38.50 preview failed with HTTP 400 on amount.
- **Dishes** · `correctionTargetLines` shows €18, €13.50 and €3.15. Reuse `readCorrectableLines`, which includes increases. Keep core's allocation, VAT limits and check against the original plus prior corrections (`record-correction.ts:370–382`).

**Current design** · [Refunds](../../../DESIGN.md#current-drawings), `4-refund` and [§4](../specs/2026-12-08-one-refund-window-design.md#4-how-it-looks), approved 8 Dec 2026, with Refund method of 26–27 Dec.

**Pieces used** · Keep `apps/till/src/widgets/give-back-form.ts` (panel, methods, amounts and buttons), `give-back-lines.ts` (dish choices and `formatMoney`) and `give-back-under-way.ts` (finish a split refund). No new controls or wording.

## One PR after lane F's A2421 PR 2 lands on main

Lane L reads plan and change. The watcher clears the build. The owner lands it. Run each named test red, then green.

- [ ] **Only this bill's payment can join its correction** (database). A settled receipt rejects new tenders (`core.sql:92`). Keep the refund on `bill_payment_id`. At `core.sql:663` allow linking it only while pending, without tip, to an open staff correction of the same settled, reclosed bill. Require received cash or card with no tender, hold or advance. Retain the unrelated-bill refusal. Run `pnpm --filter @waitron/server migration-baseline rebuild --set core`. Lead the PR with the venue reset.
- [ ] **Cash returns €38.50** and **Reader returns €3.85** (server, each for dishes and goodwill). Reuse `reopenedWithTenOff`, `giveBackBody` and the simulator. Count eligible meal money before advances in `readCorrectionPayments` and `paymentMoneyLeft` using `readPaymentsAndRefunds`, `netOfRefunds` and `billCardRefundRemaining`. For corrections only, resolve the later payment's ID within the receipt wherever `tenderId` selects a payment, including permission checks, reservation, status and retry.
- [ ] **Lemonade alone returns €3.50** (server). Match increases by `dishLinesOfRows`, `productKey` and VAT rate. Show €20, €15 and €3.50 once each. Use `shareByMenuPrice` to split selected portions across filed rows within their balances. Preserve those IDs through preview, write and replay. Goodwill uses all remaining rows.
- [ ] **Retry finishes once** (server). Include bill refunds in `refundIdsOn`. In `readCorrectionLegsOf` keep links without tenders and return the correction's sale and payment ID. Skip linked refunds in `keptCentsSql`'s direct subtraction. Check GET, preview and submission. Assert one cash payout across two payments or €3.85 sent to the original card reference then resume for €34.65 cash. Pending blocks reuse, decline releases it, replay pays once. Reject €38.51.

For both full refunds require €38.50 returned, −€38.50 in refund corrections and zero kept or owed. Check base and tax net to zero at each rate (€35 at 10%, €3.50 at 21%) with `filedInvoiceOf`. Run schema guards and unchanged fiscal write-path and immutability tests. No settlement, fiscal writer or chain changes.

Land-check:
product: 280-490
tests: 140-240
files:
- docs/superpowers/plans/2026-12-28-a2588-reopened-refund.md
- apps/server/src/reopened-discount-item-card.test.ts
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
