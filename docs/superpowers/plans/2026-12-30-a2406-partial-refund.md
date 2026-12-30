# A2406 · Refund only the overpayment

## Reuse search

- `tender-refund-balance.ts` already leaves €20 on the card. `give-back-read.ts:490–492` drops the €5 still owed. Retain it from `closedMoneyCountedOnce` and separate payout from correction in `give-back-plan.ts:511–538`.
- `git show 917c0686f2` — lane L’s `found-refunds.usual-way.test.ts:105–159` expects Reopen to file a €26.70 discount without paying again. Both routes use `recordCorrection`, but Refund rejects zero and bases filing on payouts (`invoice-corrections.ts:684–693`). **Await lane L’s reply on filing differences and where to share the rule before building.**

**Current design** — [Refunds](../../../DESIGN.md#current-drawings), [§4, frame 4-refund](../specs/2026-12-08-one-refund-window-design.md#4-how-it-looks), both approved 8 December 2026.

**Pieces used** — `give-back-dialog.ts` window and reload, `give-back-form.ts` choices, `bill-money/way-lines.ts` amounts, `give-back-result.ts` refusals and buttons.

## Watcher · lane E questions.md, 30 December, 08:02

1. **Rule first (120–175 product, 175–240 test lines).** On main use one calculation with lane L. For Dishes and Goodwill on any card, cash or Counter, correct up to the remaining receipt value. Pay only the excess after the change, capped at the request and available money. €25 paid, €5 returned, €5 plate off means −€5 filed and delivered once with no payout. A second €5 plate pays €5. Test €7 off (€2 back), €20 already returned, replay and recovery.
   - Track the amount already covered separately from new money in correction legs, filing and the recovery sweep. Bound it by the outstanding balance and remaining correction while open, use the filed total afterwards. File directly at zero. Retain correction or deposit refund rights. No drawer for zero. Keep failed attempts discardable.
   - Proposed zero button, title and heading are “Correct receipt”, “Receipt corrected”, “Nothing was refunded”. For €2 paid on €7 off use “Refund €2.00”, “Refunded”, “€2.00 refunded to the card”. Check preview and result in Chromium. A fully returned payment has no row. Ask before extending to that case.
2. **Before first send (60–85 product, 90–125 test lines).** One provider check outside the write lock. Keep IDs and times. Ignore only this pending attempt when checking for new events. If new, fail it as unsent then store the return once in the same transaction. Discard its unused correction. First part reloads with `give_back.changed`, later parts keep progress. Preserve cancelled order and remaining amount, existing failure for bills and tips, guest cancellation status. No answer stops only the card refund.
   - FakeSumUp first. Reverse “sends when the provider answers with %s” for “part of the payment returned” and “the payment returned without its tip” (`tender-refunds.test.ts:1007–1025`, watcher 08:02). Expect one check, zero sends. Keep ordinary, full, mismatch and cancellation controls. Use optional event time for existing doubles.
3. **Late list (0 product, 35–55 test lines).** In Lane E’s `receipts/a2406/daily.log` both €5 returns went through and the daily check skipped the pending one. After explicit confirmation and recovery the next check used the saved answer. Check one send and correction, €15 paid, €5 due and one alert. Document the saved-answer time limit in the backlog.

Watcher clearance needed on size and scope. Lane L reviews, P checks the words and the owner lands.

Land-check:
product: 180-260
tests: 300-420
files:
- packages/payments/src/provider.ts
- packages/payments-sumup/src/provider*.ts
- apps/server/src/found-refunds*.ts
- apps/server/src/give-back*.ts
- apps/server/src/invoice-correction*.ts
- apps/server/src/tender-refund-sends.ts
- apps/server/src/tender-refunds.test.ts
- apps/server/src/payment-check-duties.test.ts
- apps/server/src/collection-view.test.ts
- apps/server/src/bill-refunds.card.test.ts
- apps/server/src/guide/*/table-service.md
- apps/till/src/i18n/strings*.ts
- apps/till/src/i18n/strings/*.ts
- apps/till/src/api/give-back-types.ts
- apps/till/src/state/give-back.ts
- apps/till/src/widgets/give-back*.ts
- docs/superpowers/plans/2026-12-30-a2406-partial-refund.md
- docs/backlog.md
- docs/backlog/replication-cloud.md

## 30 December 2026 review fixes

Lane E questions.md, watcher at 10:09 and 10:43, allows 350 product and 530 test lines
for the rule. Compare the amount SumUp already returned with the preview before paying.
Two windows showing nothing to pay must never send €5 on the second press. Check card
and cash, a repeated press and a fresh correction. Reuse the Refund window and its ending
for lane P’s zero payout, partial and split wording. Cover ordinary cash extras, lost cash
replies, staff cancellation and interrupted filing after a tip. Lane L settles the deposit
rule. Keep the provider decision, other card lookup, late list and automatic filing as agreed.

Lane E questions.md, watcher at 11:21 on 30 December, clears lane L’s deposit rule.
A provider return on an applied advance allows the exact credit to zero. Check both
receipts and VAT. Include filed corrections that paid nothing in the window’s list
so a second press sees the first correction even when both previews show €0 to send.
The same limits apply to these changes in core and server.

On 30 December at 11:45 and 11:50 the watcher allowed 350 product and 570 test
lines for the rule, including the test helper. Count a reversed deposit when working
out how much of a provider return a correction used. Limit the preview to the
remaining lines when the booking payment prevents reversing deposits. Show the
provider return on the split ending and distinguish a correction without a payout
from another refund when the window changes. Lane P checks the split ending.
Lane L checks the difference for money and filing.
