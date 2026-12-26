# A2359 · Let each restaurant choose how guests pay at the table

## Reuse search

- `git grep -w tablePay feat/i-a2277-amount-tip-print` (PR 2, `fd70f04cf8`). Keep host support (`customer-menu-public.ts:597`, `main.ts:212`) for recovery. Extend the live table reply for the restaurant’s choice.
- Build also on `feat/k-a2276-self-seat` (`2df32c0588`). `git show` of `apps/server/src/guest-send.ts:89,324` shows the pay-first refusal and shared `tableSummary`. Keep both and PR 2’s waiter and bill calls.
- Searched `tablePayFirst|table_codes.order|sumUpConnectedIn`. Use the existing SumUp check and invoice email check together. Keep the pay-first refusal in guest-send.ts.

## Handoff on 26 December

The watcher narrowed this PR to the box and guest changes (Lane J questions, 02:48).
[A2373](../specs/2026-12-24-a2373-table-codes-design.md) supersedes the dialog and label
work from the original plan. The planned label follows the saved choice and current availability. A zone that needs payment before sending shows
**Needs phone payment** when the restaurant turns it off. A2376 owns the address route.
The live guest read now lives in customer-menu-live.ts. Test chosen dishes with phone
payment enabled as well. The watcher confirmed at 03:11 on 26 December that the choice starts Off and every new payment needs working email, even a part payment without a receipt.
_26 December 2026: the label always says "Order from your phone", and the table code reply no longer carries `phonePayment` ([A2373 plan, section 15](2026-12-24-a-a2373-table-codes-page.md#15-pull-request-2c-replace-the-codes-of-chosen-tables))._

## Current design

- [Online ordering §§6 and 9](../specs/2026-12-22-online-ordering-design.md) records “all good”, 22 Dec 2026. `DESIGN.md:3150,3173,3220` lists d2, s1 label, b6 top, d1 and phone ordering. Use s1’s last phone and PR 2’s email version of s3. K queue A2359, 24 Dec, adds “Ask for the bill” when Off.

## Pieces used

- `apps/customer-menu/src/guest-table.ts` keeps the table card, tabs and dishes. Reuse `packages/ui/src/bill-money/balance.ts`, `packages/ui/src/components/wt-{foot-button-bar,button}.ts` and `packages/ui-core/src/components/wt-form-actions.ts`.

## One PR · Proposed layout and checks

- [ ] **Our order.** Keep **Call waiter** below the table card. Reuse lane I’s Pay button with the amount on the right (70f331b8c3). Show dishes and total in both modes. Below a payable balance show one large button, **Pay €12.80** when On (s1, formatting `bill.owed` with the existing `money` formatter) or **Ask for the bill** when Off. Asking sets **Bill requested** on the till. Preserve printed, pending and paid states. Never substitute Ask while Pay loads. On switch-off or a stale Pay refusal, return unsent forms including tips to the bill with “Phone payment is unavailable.” Preserve submitted attempts through reload.
- [ ] Ask lane B to confirm Cloud forwards `TableView.phonePayment` separately from `payFirst` and passes through `409 payment.not_offered`. Update sections 6 and 9 of the design.
- [ ] **Box.** In `management-floor-routes.ts` use `withVenueAuth` for GET/PUT `/management-api/table-codes/payment`. Add optional `phonePayment` to `PAYMENTS_SETTINGS`, preserving other fields and checking the revision. In `table-payment.ts` share one check for saved On and `sumUpConnectedIn`. Also require `invoiceEmailAvailable` to offer payment in the management, table code and guest replies. Pass availability through `boot.ts` and `management-api-deps.ts`. Return the same choice through `tableSummary` on first load (`customer-menu-public-view.ts`), after sending (`guest-send.ts`) and after a dish change (`guest-dish.ts`).
- [ ] **Run each check failing then passing.** In `guest-payment.test.ts` switch Off before and after reserving Everything and Another amount. For table bills only, run the shared check inside the transaction in `reserveOnlinePayment` after matching retries and validating the visit. If Off wins or SumUp has disconnected, refuse before reserving money or calling SumUp. If already reserved, allow identical retry, status, Stop and completion once. PR 2 offers only these two kinds (table-checkout.ts:37). Later dish and split payments must check before moving dishes. Keep changed retries refused, collection and staff payments unchanged.
- [ ] `customer-menu-public.test.ts` checks live changes, the flag after sending and editing, direct refusal and the saved request. `customer-menu-app.test.ts` checks both modes, the remaining amount on Pay after part payment, totals, calls, stale Pay and return. Floor routes cover permission, initial Off, prerequisites for enabling, stale saves and Off surviving reconnection. With card payments ready but email unavailable, check the table and code replies both say payment is unavailable. Keep the existing email refusal at reservation and its coverage in `online-payment.test.ts:734,2068` (6f984b6d15). Check the saved choice survives a settings transfer. Show lane P both phone states in English, Spanish and Galician at 390 and 1024 in both themes.

The extra tests cover email failure during checkout, payment for chosen dishes, and a guest
who keeps a bill after the room stops taking phone orders. The test range includes the
18 lines that set up the restaurant choice and a test card account. Lane P passed the
guest screens at 9718947a30. The later email refresh and rebase keep the same words and layout.

Land-check:
product: 135-160
tests: 270-300
files:
- docs/superpowers/plans/2026-12-24-k-a2359-table-payment.md
- docs/superpowers/specs/2026-12-22-online-ordering-design.md
- packages/payments/src/settings.ts
- packages/payments/src/settings.test.ts
- packages/provisioning/src/settings-transfer.test.ts
- apps/server/src/boot.ts
- apps/server/src/boot.staff-name-switch.test.ts
- apps/server/src/management-api-deps.ts
- apps/server/src/guest-dish.test.ts
- apps/server/src/guest-send.test.ts
- apps/server/src/management-api-errors.ts
- apps/server/src/customer-menu-public-view.ts
- apps/server/src/guest-send.ts
- apps/server/src/guest-dish.ts
- apps/server/src/management-floor-routes.ts
- apps/server/src/management-api.floor-plan-sets.test.ts
- apps/server/src/table-payment.ts
- apps/server/src/guest-visit.ts
- apps/server/src/online-payment.ts
- apps/server/src/online-payment.test.ts
- apps/server/src/guest-payment.test.ts
- apps/server/src/guest-payment-edits.test.ts
- apps/server/src/bill-payment-customer.test.ts
- apps/server/src/set-menu-regroup-moves.test.ts
- apps/server/src/testing/payment-settings.ts
- apps/server/src/customer-menu-public.test.ts
- apps/customer-menu/src/guest-table.ts
- apps/customer-menu/src/table-checkout.ts
- apps/customer-menu/src/customer-menu-app.test.ts
- packages/shared/src/i18n/guest-menu.ts
- apps/customer-menu/src/customer-menu-live.ts
- apps/server/src/guest-payment-items.test.ts
- apps/server/src/finish-party-advances.test.ts
