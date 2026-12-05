# Lane H O11 · Pay for one dish with options

“A dish with options can be paid for one at a time like any other.” [O11 and who lands what](2026-11-26-o-till-payment-after-pay.md#the-prs-in-order) · [Design §7.9](../specs/2026-11-26-till-handheld-redesign-design.md#79-pass-3-the-ways-to-pay). O10a, O10c and the Counter rounds are on main (#4986, #5090, #5224).

In Table and eligible Counter Pay, show the recorded choices under each dish in Items, Review and the remaining dishes on Paid. Staff can tell two burgers apart, pick one portion from a matching row, and see what was left after the payment. Use the existing Cash, card and Paid flows. O16 owns the guest tip screen.

### Use the portions the box already stores

`order-group-submission.ts` and `working-order-open.ts` use `expandPortionRows` to store each new eligible dish and its extras as one portion per row. In the Till, `tabLinePortionKey` already compares saved options and extras. The Items stepper picks the actual IDs. In `apps/till/src/state/bill-payment.ts`, add the saved staff options and extras to `payLines` using the existing labels from `widgets/option-snapshot.ts` and the saved extra names. Pass them to the shared `wt-dish-pick-row` from `widgets/items-pay.ts` and `widgets/items-paid.ts` as its description. Keep the existing totals, grouping key, selection requests, weighed items and receipt paths. The old one-row-for-several-portions fixture belongs to the existing server split tests. If a normal current sale produces such an optioned row and fails the one-portion check, bring that case to the watcher before extending the change.

### Check the sale

- [ ] In `apps/till/src/till-app-pay-for-items.test.ts`, start with three separate Medium burgers with Cheese (€39.00) and one Well done with Cheese (€13.00). The missing choice text must fail first. Then step down to 1 of 3, check €13.00 on Review, and assert that preview and cash payment send just that portion’s line ID. Paid shows the two remaining Medium burgers and the Well done burger, with €39.00 left. Extend the existing sent-Counter case in `till-app-counter-payment-window.test.ts` to check the choices on the remainder.
- [ ] In `apps/server/src/pay-for-items.test.ts`, use the real Table send path to seed optioned portions. Verify the €13.00 preview and cash sale, the paid ticket’s one Medium burger with its Cheese, and €39.00 left with no new receipt on the original. This also runs on the base to show what the box already supports.
- [ ] Run those focused files and the lane’s unchanged fiscal and published-menu checks. Compare HTML frame `bb` 1 and follow through 2–3 at 390 px and till width, in EN and ES, light and dark. Update the EN and ES `table-service.md` guides, the payment section of `design-system.md`, and the two backlog references. Estimated product +30/−5 lines, tests +90/−0.

Claude reviews this plan before watcher clearance. At finish, two Claude run-it reviews and Lane P’s picture review come before the owner sees the pictures. The owner lands the product change under the O11 receipt rule.
