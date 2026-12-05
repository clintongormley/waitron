# Lane H O11 · Show dish options in Items

“A dish with options can be paid for one at a time like any other.” [O11 and who lands what](2026-11-26-o-till-payment-after-pay.md#the-prs-in-order) · [Design §7.9](../specs/2026-11-26-till-handheld-redesign-design.md#79-pass-3-the-ways-to-pay). O10a, O10c and the Counter rounds are on main (#4986, #5090, #5224).

Main’s Items picker already selects individual order lines for a group of matching portions. The rows leave out the choices, so two burgers with different options can both read “Burger”. Show the saved options and extras in Table and eligible Counter Items, Review, and the remaining dishes on Paid. Keep the existing payment and receipt routes.

### Use the portions the box already stores

`order-group-submission.ts` and `working-order-open.ts` use `expandPortionRows` to store each new eligible dish and its extras as one portion per row. The Till’s `tabLinePortionKey` compares saved options and extras. The Items stepper picks the actual IDs. In `apps/till/src/widgets/option-snapshot.ts`, reuse the sent set-menu bill’s combination of `optionNames` and saved extra names in a helper shared by `state/table-set-menu-bill.ts` and `state/bill-payment.ts`. Use the caller’s staff-name function for extras. Set `PayLine.description` only when there are choices, and pass it to the shared `wt-dish-pick-row` in `widgets/items-pay.ts` and `widgets/items-paid.ts`. Give the stepper the distinguishing words. Keep the row text to the options and extras shown in `bb` 1. Kitchen notes and kitchen progress stay outside this slice.

Keep weighed dishes and older aggregate rows with extras payable whole. If a normal current sale produces an optioned aggregate row and fails the one-portion check, bring that case to the watcher before extending the change.

### Check the sale

- [ ] In `apps/till/src/till-app-pay-for-items.test.ts`, show three Medium burgers with Cheese (€39.00) and one Well done with Cheese (€13.00). The missing choice text must fail first. Step to 1 of 3, check €13.00 on Review, and assert that preview and cash payment send just that portion’s line ID. Paid shows the remaining choices and €39.00 left. Extend the sent-Counter case in `till-app-counter-payment-window.test.ts` and the existing Cheese and Bread cases in `state/bill-payment.test.ts` and `state/bill-payment.set-menus.test.ts`. Keep their existing price and quantity assertions.
- [ ] In `apps/server/src/pay-for-items.test.ts`, seed an option list and an extra list. Seat the table and send via `testing/group-submit-fixture.ts`’s `placeGroups` to get actual portions. Verify the €13.00 preview and cash sale, the paid ticket’s one Medium burger with Cheese, and €39.00 left with no new receipt on the original. Run this same case on base and the candidate as evidence for unchanged receipt lines.
- [ ] Run those focused files, the existing set-menu bill checks and the lane’s unchanged fiscal and published-menu checks. Compare HTML frame `bb` 1 and follow through 2–3 at 390 px and till width, in EN and ES, light and dark. Update both `table-service.md` guides, the payment design-system section and both backlog references. Add a dated pointer to the spec’s two descriptions of the former whole-only behaviour. Estimate product +40/−5 lines, tests +135/−10.

Claude’s plan review goes to the watcher for build clearance and a landing decision under the O11 exception if the receipt comparison agrees. Keep the queue’s two Claude run-it reviews and Lane P’s picture review before the owner sees the pictures.
