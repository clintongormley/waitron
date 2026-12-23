# A2294 · Finish table prices missing dishes as it would before payment

## Reuse search

Searching server, till, shared and docs for `refundHandoff`, `cancelRefundShare` and `regroupBills`
found A2293’s receipt shares. Keep them for ordinary bills. They miss menu price changes.
Reuse the discounted preview in `adjustments-apply.ts` (`working-order-removal.ts` and
`stored-order-lines.ts`). `unserved-dishes-off.ts` removes every unserved dish and omits discounts.

As requested at 06:01, I checked
`git show feat/one-refund-2b-pay-items:apps/server/src/split-after-print-discounts.ts`.
Build on Lane L’s #6647 for `holdReceiptDiscountsAgain`, which restores list prices and
reapplies discounts in order. This checkout (`d7dce82075`) exports only `giveDiscountsAgain` there.

## Smallest outcome

The owner chose “Same as before paying (Recommended)” on 23 December 2026 at 11:36
(`desk/done/20261223-0122-h-a2294-set-menu-dish.md`). Soup and Hake cost €14 together,
Water €2. Without Hake the bill is €8. Show and give back €8. **Still charge** leaves €16.
Leave individual refunds, payment rules and A2295’s added dishes alone. No interim restriction.

**Current design** · `DESIGN.md:2035–2078` · c7, c7b, c11 and
[One refund window](../specs/2026-12-08-one-refund-window-design.md) O17, §3 row 6b,
approved 8 December 2026. Keep the one-sheet layout from #6856 and one press to correct each
affected bill and open Refund.

**Pieces used** · `apps/till/src/widgets/finish-table-dialog.ts` keeps the sheet, cards and footer
from `packages/ui/src/components/` (`wt-step-sheet.ts`, `wt-choice-tile.ts`, `wt-foot-button-bar.ts`).
Keep `cancel-sheet.ts` for signed amounts, `packages/shared/src/money-format.ts` for totals,
`reason-steps.ts`, `approval-step.ts` and `recovery-refusal.ts` for reasons, approval and errors.

## Work and checks

1. **Real routes.** First reproduce the failures with `dailyBill` and `specTillApp` in
   `finish-party-discounts.test.ts`. Compare removal before payment, preview, receipt correction
   and refund balance. Expect Hake €8. On the €21 bill expect Soup €0, Sirloin €13, both €19,
   all three €21. With 10% off the menu or 7% off the bill, Sirloin gives €11.10 or €11.53
   and Soup alone €0 without error. Check both discounts together and that preview saves nothing.
2. **Box.** Flag menu dishes in Finish’s unserved list. Check sign-in, zone, revisions and
   unserved quantities on a Finish price request. Reopen each affected bill and restore discounts
   once, as on confirmation. In bill order, show each removal’s saving after earlier choices.
   Undo unselected trials so kept dishes stay charged. Return paid less remaining per bill.
   Roll back the preview with `undone-write.ts` before issuing anything. Keep Finish’s permissions
   and undo the whole confirmation if any overpayment differs from the amount shown.
3. **Till.** Ask on opening and after each choice. In `finish-table-dialog.test.ts` check a €0
   dish stays selectable and new prices update cards, button and approval without clearing answers.
   In `till-app-parties-closing.test.ts` check late replies are ignored, confirmation waits for
   current prices and **Still charge** opens no refund. Keep free-item links, prior refunds and
   payment limits. Explain combined prices in all five guides. Show Lane P both themes on phone and till.

One PR for the owner to land. Estimated additions are 340 product and 250 test lines.

Land-check:
product: 240-440
tests: 170-330
files:
- docs/superpowers/plans/2026-12-23-a2294-finish-menu-pricing.md
- apps/server/src/bill-reopen.ts
- apps/server/src/finish-party-input.ts
- apps/server/src/finish-party-pricing.ts
- apps/server/src/finish-party-service.ts
- apps/server/src/till-table-routes.ts
- apps/server/src/finish-party-discounts.test.ts
- apps/till/src/api/finish-table-types.ts
- apps/till/src/api/floor-api.ts
- apps/till/src/screens/finish-table.ts
- apps/till/src/screens/finish-table-pricing.ts
- apps/till/src/state/bill-windows.ts
- apps/till/src/widgets/finish-table-dialog.ts
- apps/till/src/widgets/finish-table-dialog.test.ts
- apps/till/src/till-app-parties-closing.test.ts
- apps/server/src/guide/en/table-service.md
- apps/server/src/guide/es/table-service.md
- apps/server/src/guide/ca/table-service.md
- apps/server/src/guide/ca-ES-valencia/table-service.md
- apps/server/src/guide/gl/table-service.md
