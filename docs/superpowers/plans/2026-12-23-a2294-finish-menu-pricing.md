# A2294 · Finish table prices missing dishes as it would before payment

## Reuse search

Searching server, till, shared and docs for `refundHandoff`, `cancelRefundShare` and `regroupBills`
found A2293’s receipt shares. Keep them for ordinary bills. They miss menu price changes.
Reuse the discounted preview in `adjustments-apply.ts` (`working-order-removal.ts` and
`stored-order-lines.ts`). `unserved-dishes-off.ts` removes every unserved dish and omits discounts.

At the watcher’s request on 23 December at 06:01, I checked
`git show feat/one-refund-2b-pay-items:apps/server/src/split-after-print-discounts.ts`.
Wait for Lane L’s #6647 on main for `holdReceiptDiscountsAgain`, called directly inside the transaction.
Recheck its contract when it lands. This checkout (`d7dce82075`) exports only `giveDiscountsAgain` there.

## Smallest outcome

The owner chose “Same as before paying (Recommended)” on 23 December 2026 at 11:36
(`desk/done/20261223-0122-h-a2294-set-menu-dish.md`). Soup and Hake cost €14 together,
Water €2. Without Hake the bill is €8. Show €8 and open Refund for €8. **Still charge** leaves €16.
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
   all three €21. The original route probes on 9f226d013e already returned €8, €13 and €21
   when requested. Preserve those confirmations. With 7% off, €19.53 less €7.44 is €12.09
   for Sirloin, not the €11.53 returned (Lane H, a2294/discount.log). With 10% off the menu
   the difference is €11.10. Soup alone saves €0 with either discount. Test both together.
2. **Box.** Only for bills with menu dishes, price the selected removals in bill order using
   the same removal steps as Finish. Check session, profile, zone, revisions and quantities.
   In bill-reopen.ts confine provisional reopening to an always rolled-back preview
   (withWriteUndone), without approval attempts, kitchen output, filing or payment. Restore
   discounts once per bill. Try each unanswered or kept dish then undo that trial. Prove
   preview saves nothing and works before manager approval. Keep all real approval and clock
   checks. Include quoted amounts per bill in the saved Finish command. Reject changed amounts
   on replay and roll back a confirmation if the resulting balance differs from the quote.
3. **Till.** Price those bills at opening and on changed removals. In finish-table-dialog.test.ts
   check a selectable €0 Soup, Sirloin changing from €13 to €19 after Soup, the total and approval.
   In till-app-parties-closing.test.ts check old replies are ignored, prices hidden and confirmation
   disabled while waiting, retry keeps answers, and Still charge opens no refund. Use the existing
   refusal and retry controls. Keep free dishes and prior refunds distinct. Put new logic in
   finish-table-pricing.ts (finish-table.ts has 989 lines). Tell staff to check the final total
   in each guide. Show Lane P and the owner phone and till pictures in both themes.

**Design rule change:** Each card shows what taking that dish off saves after earlier selections.
**For clearance before building:** When the menu disappears, offer the existing explicit discount
removal choice before confirming (bill-discounts-give.set-menu-breakup.test.ts:137–186).
Do not silently remove it. Confirm this choice and the changing amounts with the watcher.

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
- apps/server/src/till-api.profile-actions.test.ts
- apps/server/src/till-api.profile-zones.test.ts
- apps/server/src/till-api.session-person.test.ts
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
