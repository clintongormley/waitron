# A2313 · Refunds and corrections from the dashboard

Owner, 23 December 2026: "i don't like the fact that we have to go to the till in order to make adjustments. the dashboard should be able to do this as well." The person who sees the figures is often in the office with no till. The owner answered the four questions on 23 December (below). The redrawn pictures go to lane P; the owner has approved the overpaid list (01 to 01e), so PR 1d can be built in its turn. The rest can start. Lane I is building PR 1a; nothing else is built yet.

Order of work: 1a (lane I), then lane O: 1b, 2, 1c, 1d, 3, 4, 5, 6. PR 1c resets test venues, so ask the watcher for its place in the order before starting it (watcher, 18:42). Lane L reads 5 and 6, which file invoices, before the owner lands them.

## Reuse search

`rg 'keepOverpaidAsTip|refundPayment|giveBack|recordReissue|authorizeManager|signInInPlace|storedDeviceOrigin'` and `rg 'paymentHistory|refundChoices|wayLines|dishLines|deliveryChoice'` over `apps` and `packages`, at `b531ea0f17`.

- **Used as they are:** the bill's window (`order-detail-dialog.ts`, titled "View details"), `deliveryChoice` (Print | Email and its printer list; PR 3 adds its heading), `wt-invoice-recipient-fields`, `authorizeManager`, `readVenuePrinters`.
- **Extended:** the box's `refundPayment`, `keepOverpaidAsTip`, `giveBack`, full invoice and customer change. Each accepts only a till session today. Today's code sets this, and we have not checked the law.
- **Followed:** a booking's Refund… (`booking-payment-actions.ts`, `booking-advance-outcome.ts`), which signs in in place, files a corrected receipt from the dashboard, and prints or emails it.
- **For the drawer and the list,** searched with `git grep` at origin/main `114e13db8a`; line numbers in PR 1c and PR 1d are from there. Used: the audited refund opening (`enqueueRefundDrawer`, `receipt-print.ts:954-995`), a remembered choice on this computer (`document-printer-preference.ts`, used by Orders' Print window), the till's "Drawer didn’t open", and the shared table's own Filters with a starting choice (`initial`, as Users does, `staff-list.ts:142`).
- **Not used:** the till's window shells, keypad, PIN approval and resume across tills (`give-back-dialog.ts`, `give-back-under-way.ts`). They belong to a shared till.

## Current design

[DESIGN.md](../../../DESIGN.md) at `b531ea0f17`: Find a bill, Refunds, Overpaid bills on Sales & takings, A booking's payments (Dashboard), Button row, and no small grey explaining sentences. Specs: [one refund window](../specs/2026-12-08-one-refund-window-design.md) and [overpaid bills](../specs/2026-12-02-overpaid-bills-simpler-design.md). Refund window frames: `~/waitron-campaign-h/receipts/a2256/revision-2/` (owner, 22 December). View details has no Current drawings entry. New drawings: `~/waitron-campaign-o/receipts/a2313/`, listed in its `README.md`.

## Pieces used

`wt-dialog`, `wt-choice-tile`, `wt-price-input`, `wt-combobox`, `wt-menu-row`, `wt-dish-pick-row`, `wt-stepper`, `wt-switch`, `wt-form-actions`, `wt-data-table`, `wt-banner`, `deliveryChoice` and `wt-invoice-recipient-fields`, all in `packages/ui`.

**Moved to `packages/ui/src/bill-money/`, so both apps draw from one copy.** Each piece moves in the first PR that needs it.

- PR 1a: the closed bill's totals (`billPayBalance`), its payment rows (`paymentHistory` without its till buttons) and the Cash/Card choices (`wayLines`). The rest of `bill-payments-list.ts` stays: it uses the till's API, Pay window and equipment.
- PR 1b: the separate terminal's step (`terminalStep`, `give-back-steps.ts:213`) and the refund amount field (the field half of `amountEntry`, `till-amount-entry.ts:370`). The till keeps `amountEntry`, which adds its keypad to the shared field, so the screens that call it do not change.
- PR 3: the amount sums (`give-back-draft.ts`). PR 4: the dish rows (`dishLines`).

Their words go in `packages/ui/src/i18n/bill-money-strings.ts` in English, Spanish, Catalan, Valencian and Galician. (`read-state-strings.ts` is not the pattern: it has Basque and no Valencian.) `packages/ui` has a mutation floor of 90, so moved code brings its tests.

## What changes on screen

- **Sales & takings (01 to 01e).** Each overpaid bill is a link. It opens the bill over this page, with its own address, so closing it returns here with the same dates. The table moves under the warning and gains a Status filter: Not settled, Kept as tip and All (PR 1d).
- **The bill, "View details" (02, 03c, 03f, 03g, 03m, 03n, 03o, 04a).**
  - New: a small line under the title with the table, the bill and when it opened; and one width, 576 px, so the window stops changing with its longest line.
  - Totals and payments come first, with Refund €5.00 and Keep €5.00 as tip under them, as on the till. A kept tip has Refund €5.00 there. An ordinary bill has Refund…, with Make it a full invoice beside its receipt, or Change customer beside its invoice.
  - While a card refund waits, both buttons go, the payment reads "Waiting for the card provider", and Check again is the main button at the right of the foot, beside Print…
- **Refund an overpaid bill (03a, 03b, 03d, 03e, 03h to 03j).** It opens on Cash, as on the till, with "Cash from" directly under it. 480 px wide, as a booking's Refund… (`booking-payment-actions.ts:256`). The till's window without the keypad. "From the drawer" and "Through the card reader" go, because neither is true in the office. "On the separate card terminal" stays under a card keyed there.
- **Refund an ordinary bill (04b to 04e).** The till's steps, titles and fields without the keypad and the grey lines under Dishes and An amount. "For an unserved dish, use Cancel on the order when available." goes too: there is no order here to cancel on. "Refund up to €38.00." stays.

## The owner's four answers

23 December 2026. The questions and pictures: `~/waitron-campaign-shared/desk/done/20261223-18*-o-a2313-*.md`. The watcher's shape for each: `~/waitron-campaign-o/questions.md`, 18:20 to 18:27.

1. **Cash (18:20).** "We have to open the drawer, so we should provide a list of drawers (defaulting to the last used) and open that drawer for them." Asked whether the list also ends with Not from a drawer: "Yes, with "Not from a drawer" (Recommended)". Built in PR 1c.
2. **What is chosen as the window opens (18:22).** "B. Cash". The same as on the till, with the last used drawer (03a). Built in PR 1c, when Cash is first offered.
3. **The overpaid table (18:26).** "Overpaid bills leave the report if we click kept as tip? What if the waiter clicked kept as tip on the handheld? Then, offered two lists: Single list but with ability to change the filter". Built in PR 1d.
4. **Full invoice and Change customer (18:27).** "Yes, after the refunds (Recommended)". Built in PRs 5 and 6, as drawn in 04a and 06.

Booking refunds will open a drawer the same way, as a separate small change after this item (the watcher, 18:20).

The watcher settled four more at 18:42: Not settled bills are always listed, under All too, and only Kept as tip follows the page's dates; the page always opens on Not settled; refunds need the till's rights; and the dashboard has no button to open the drawer again.

## Decisions

- **Which cards are offered.** The box decides (`bill-balance.ts:208-222`). If one payment can cover the extra, only it is offered beside Cash (03j-two-cards). If none can, each is offered up to its share, and "€2.00 left to refund." shows above the buttons (03j-two-cards-split). A test on the box gave both: overpaid €5.00 on cards of €9.00 and €6.00 offered one card; overpaid €9.00 on cards of €8.00, €6.00 and €5.00 offered two, up to €8.00 and €1.00.
- **Card.** No reader is needed. SumUp and Stripe refund by payment number (`sendRefund` in both providers: read, not run). A card keyed on a separate terminal keeps the till's next step (`give-back-steps.ts:213-273`): refund it there, turn on "I have refunded €5.00 on the separate card terminal", then Record the refund.
- **Somebody settled it first (03h).** The window keeps only a title without an amount ("Refund a payment", the till's), the red line and Close (DESIGN.md:2591-2593). The bill behind and the page are read again.
- **Who closed the table.** Leave the day close and the name in View details unchanged. Track the attribution separately in the backlog (watcher, 23 December at 23:00).
- **Reopened bills.** The overpaid list includes a bill reopened and not closed again (`overpaid-bills.ts:10-27`). Settling one can file a correction that prints on a till's printer, so the box refuses it. No screen was found that leaves a bill like this: a search of the till and the dashboard found no call to the box's reopen route, the till's Reopen bill makes a new bill instead (`split-after-print.ts:488`), and Finish table reopens and closes in one transaction (`finish-party-service.ts:271-288`). So the screen has no state or sentence of its own for it; the box's refusal and its test stay (watcher, 2026-12-23 17:50).
- **Who may see the bill.** Every new route first makes the Orders page's check (`visibleOrderPerson`: `report.view`, or a bill on the person's own list) and otherwise answers `working_order.not_found`, whatever other permission the person holds.
- **Permission.** Every refund needs what it needs at the till (`refundNeedsOf`, `refund-permission.ts:25-30, 71-80`; read, not run). `payment.take` is enough for a refund through the card provider to the same card, and for a cash payment refunded in cash the same day with no tip in it. A separate terminal, a card payment refunded in cash, a cash payment from an earlier day, or cash with a tip in it needs `sale.refund`. Opening the drawer needs nothing more, as at the till, where `cash.drawer` is only for the Open drawer button. Check card payments keeps its own `sale.refund`. A refund that corrects a receipt also needs `sale.rectify`, as does Change customer. Keep as tip needs `payment.take`. A full invoice needs no more than seeing the bill. No PIN.
- **Signing in in place (03l).** Without the permission the button stays. Pressing it opens the sign-in and carries the bill, the choices, the drawer and the request's id across (`signInInPlace` with a hand-over, `takeHandOver` after), then sends once. Today the window says the action will not run by itself, and what Stop does (`dashboard-app.ts:2088-2089`). For bill adjustments only, show "Signing in changes the dashboard account." Keep the Bookings sign-in unchanged.
- **Staff attendance.** An office refund does not count: the dashboard passes no attendance recorder.
- **Paper.** Refunding overpaid money on a settled bill issues no receipt. Dishes, An amount, a full invoice and a new customer do, so each asks Print or Email, starting on the venue's own printer. In Refund method the bar has the heading "Corrected receipt". Whoever may make the correction may email its paper. Emailing any other document from Orders still needs `report.export`. If neither works, the refund still goes through and the bill shows the receipt as not delivered, as bookings do.
- **Still on the till.** Reopen bill, because it puts an open bill back on a table for staff to finish and nobody is there to finish it from the office. And finishing a refund left half done, so the five alerts that send staff to Find a bill for one, or for a held A4 correction, keep their words (`alert-messages.ts:1135, 1142, 1506, 1517, 1528`).
- **One database change, in PR 1c.** `drawer_opens` refuses a refund's opening with no till behind it. I ran its `drawer_opens_target_ck` rule from main's starting migration in SQLite: a till's bill refund and receipt refund were accepted, and both dashboard ones failed "CHECK constraint failed: drawer_opens_target_ck". With the PR 1c rule, all four were accepted and a cash sale with no till was still refused. The set's starting migration is rebuilt (`migration-baseline rebuild --set core`), so an installation made before it is reset, as before go-live. The refund and the drawer's count need no change: the plan's first review ran a refund with a named drawer and no till, and the database accepted it. `parties.closed_by` may already be empty (`parties.ts:35`). PR 1a changes no behaviour. Every other PR touches refunds or invoices, so the owner lands it.

## PR 1a · Move the shared pieces

**Built by lane I** (watcher, 18:47). If this list of pieces changes, tell lane I in its `questions.md`.

- [ ] Move the pieces above with their tests and words. The till looks and behaves as before, and its own tests pass unchanged. Update `shared-pieces.md` and `design-system.md`.

Land-check:
product: 450-700
tests: 300-500
files:
- apps/till/src/i18n/strings.ts
- apps/till/src/screens/bill-money-notice.ts
- apps/till/src/screens/find-tip-sheet.ts
- apps/till/src/screens/item-cancellation.ts
- apps/till/src/screens/till-bill-refund.ts
- apps/till/src/screens/till-find-bill-screen.ts
- apps/till/src/state/bill-payment.ts
- apps/till/src/state/bill-state.ts
- apps/till/src/widgets/bill-pay-dialog-styles.ts
- apps/till/src/widgets/bill-payments-list.ts
- apps/till/src/widgets/bill-refund-dialog.ts
- apps/till/src/widgets/bill-total-pair.ts
- apps/till/src/widgets/give-back-dialog.ts
- apps/till/src/widgets/give-back-form.ts
- apps/till/src/widgets/give-back-lines.ts
- apps/till/src/widgets/give-back-result.ts
- apps/till/src/widgets/give-back-steps.ts
- apps/till/src/widgets/give-back-under-way.ts
- apps/till/src/widgets/refund-payout.ts
- apps/till/src/widgets/settlement-document-dialog.ts
- docs/developers/design-system.md
- docs/developers/shared-pieces.md
- docs/superpowers/plans/2026-12-23-o-a2313-dashboard-corrections.md
- packages/ui/mutation-costs.json
- packages/ui/src/bill-money/*
- packages/ui/src/i18n/bill-money-strings*.ts
- packages/ui/src/index.ts

## PR 1b server · Settle an overpaid bill

The watcher cleared this split on 23 December at 23:00. The box accepts Keep as tip and card refunds on settled bills. Staff still use the till until the screen lands.

Before building, bring in PR 1a and current main. Check the refund paths against #6918.
The watcher confirmed the till's refund rights on 23 December at 19:06
(`~/waitron-campaign-o/questions.md`). The owner's 19:15 answer covers PR 1d only.

- Extract `visibleOrderPerson` from `mountOrdersApi` for both route files. Keep the
  visibility check on each request, including Check again. Retry a lost answer with
  the same submission id. For a provider check from a newly opened bill, reuse
  the existing resolver after checking the bill and refund together and checking
  permissions. The manager route in `payments-refunds-routes.ts:204` takes a refund
  id and checks for a stuck refund. It has no bill parameter.
- Keep issuing on the till path. For a dashboard refund of settled excess, skip
  issuing both immediately and on recovery. Test that confirmation records the
  refund once without creating another receipt. Keep the reopened-bill refusal.
- [ ] **Who is acting.** New `acting-person.ts`: a till session or a dashboard login, with one check that they are still signed in and one for a permission. `refundPayment` and `keepOverpaidAsTip` take it and accept the dashboard as origin. Till behaviour and its tests stay unchanged.
- [ ] **Card confirmation.** Skip the issuing steps in `tender-refund-sends.ts` for settled excess refunded from the dashboard. Keep the payment row checks. Use `readSaleOrigin` for the stored refund behind a conflict alert in `request-config.ts`. Test immediate confirmation, restart before the answer, a repeated press, Check with provider and the conflict alert.
- [ ] **Routes** in a new `order-money-api.ts` (`bill-payments-api.ts` is at 987 lines): read the bill's money, refund, check a waiting refund, keep as tip. Give each overpaid row its bill's id. SumUp can accept a refund without naming it, and it then waits, so Check again is part of this PR.
- [ ] **Safety gates**, with one refusal test each: a stopped, restricted or mirror box (`requireEconomicWrite`), an unconfirmed clock for Keep (`refuseUntilRecordable`) and for a refund (`refuseUntilRefundable`).
- [ ] Test bill visibility, missing rights, reopened bills, cash refusal, two cards covering the excess together or separately, and concurrent settlement from the till and dashboard. Check that only one succeeds and office actions create no attendance entry.

Land-check:
product: 360-520
tests: 520-720
files:
- apps/server/src/acting-person*.ts
- apps/server/src/bill-overpaid*.ts
- apps/server/src/bill-payment-settlement.ts
- apps/server/src/bill-refunds*.ts
- apps/server/src/boot.ts
- apps/server/src/errors.ts
- apps/server/src/order-money-api*.ts
- apps/server/src/orders-api*.ts
- apps/server/src/overpaid-bills.ts
- apps/server/src/report-api.overpaid.test.ts
- apps/server/src/report-api.ts
- apps/server/src/request-config*.ts
- apps/server/src/tender-refund-completion.ts
- apps/server/src/tender-refund-reservation*.ts
- apps/server/src/tender-refund-sends*.ts
- apps/server/src/tender-refunds*.ts
- apps/server/src/trading-context*.ts
- docs/backlog.md
- docs/superpowers/plans/2026-12-23-o-a2313-dashboard-corrections.md

## PR 1b screen · Keep as tip and card refunds

On 24 December at 01:18 the watcher cleared marking dashboard refunds in the balance. Check again asks the box to resolve only those refunds. For a till refund it refreshes the bill.

Settled bills only. Only cards are offered until PR 1c, so a single card is plain text, not a choice, and with two the first listed is chosen, as on the till when Cash is not offered (`give-back-dialog.ts:309-320`). Until PR 1c a bill paid only in cash shows Keep as tip alone (03n), and the warning keeps "Settle them in Find a bill or receipt on a till".

- Share the offer mapping from `give-back-lines.ts` (`refundChoices`,
  `refundMethodName`, `refundMaximum`) with the dashboard alongside `wayLines`.
  Leave the till's method descriptions on the till. Give staged choices and
  terminal confirmation a `draftScopeFor` scope and test leaving with unsaved changes.
- [ ] **Shared pieces.** Move the separate terminal's step and the amount field. The till's own tests pass unchanged.
- [ ] **Words.** The dashboard has no text for `bill.overpaid_changed`, `bill.not_overpaid`, `bill.refund_exceeds_payment`, `bill.refund_unsupported` or `tender.refund_in_progress`. Use the till's.
- [ ] Test signing in for missing rights, changed amounts with only Close left, both card combinations, an unconfirmed separate terminal and a lost response.
- [ ] Screens 02, 03b, 03c, 03f, 03h to 03j, 03l and 03n, without Cash. 03g comes without its Refund button, which is PR 2. The sales screen is at 964 lines, so the links and the window go in `overpaid-bills.ts`. The table stays in its place until PR 1d. Guides in every guide language.
- [ ] `Design rule change:` (places are in DESIGN.md at `9db77ec32e`, here and in the later PRs)
  - A new pattern between lines 1786 and 1788, "### A closed bill's money (Dashboard)": "View details is 576 px wide, with the table, the bill and when it opened under its title. It starts with the bill's totals and payments, drawn as on the till. An overpaid bill has Refund €5.00 and Keep €5.00 as tip, two outlined buttons, each the window's width. While a card refund waits, both go and Check again is the main button at the right of the foot."
  - Line 1363: after "under a closed receipt" add "and in the Dashboard's View details", with the pieces' new path.
  - After line 2900 add "A closed bill (View details, Refund)" with drawings 02 and 03. Record approval only once the owner gives it.
  - Line 2751: after "the same on a day and on a range." add "Each bill is a link that opens it over the page."

On 24 December at 02:05 the watcher cleared up to 1,110 product and 900 test additions for the review fixes, including a browser check that sign-in carries the refund without a discard prompt. The dashboard reads the bill name and number with the balance for drawings 02 and 03b.

On 24 December at 02:55 the watcher cleared up to 1,300 product and 1,100 test additions for the eleven findings from Lane P.

Land-check:
product: 420-1300
tests: 400-1100
files:
- apps/dashboard/src/api/client-routes.test.ts
- apps/dashboard/src/api/live-queries.ts
- apps/dashboard/src/api/orders-api.ts
- apps/dashboard/src/api/reporting-api.ts
- apps/dashboard/src/dashboard-app.test.ts
- apps/dashboard/src/dashboard-app.permission-continuation.test.ts
- apps/dashboard/src/dashboard-app.ts
- apps/dashboard/src/i18n/codes.test.ts
- apps/dashboard/src/i18n/codes.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/orders-gl.ts
- apps/dashboard/src/i18n/strings/orders.ts
- apps/dashboard/src/i18n/strings/sales-gl.ts
- apps/dashboard/src/i18n/strings/sales.ts
- apps/dashboard/src/navigation.test.ts
- apps/dashboard/src/navigation.ts
- apps/dashboard/src/permission-continuation*.ts
- apps/dashboard/src/screens/dashboard-sales-screen*.ts
- apps/dashboard/src/screens/orders-screen*.ts
- apps/dashboard/src/widgets/order-detail-dialog*.ts
- apps/dashboard/src/widgets/order-money*.ts
- apps/dashboard/src/widgets/overpaid-bills*.ts
- apps/server/src/order-money-api.ts
- apps/server/src/bill-balance.ts
- apps/server/src/bill-refunds.card.test.ts
- apps/server/src/guide/*/sales.md
- apps/server/src/guide/*/table-service.md
- apps/till/src/i18n/codes.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/corrections*.ts
- apps/till/src/i18n/strings/find-bill*.ts
- apps/till/src/screens/find-tip-sheet.ts
- apps/till/src/state/bill-payment.ts
- apps/till/src/widgets/bill-refund-dialog.ts
- apps/till/src/widgets/give-back-dialog.ts
- apps/till/src/widgets/give-back-lines.ts
- apps/till/src/widgets/give-back-steps.ts
- apps/till/src/widgets/give-back-styles.ts
- apps/till/src/widgets/give-back-under-way.ts
- apps/till/src/widgets/till-amount-entry.ts
- docs/backlog/payments.md
- docs/developers/design-system.md
- docs/developers/shared-pieces.md
- docs/superpowers/plans/2026-12-23-o-a2313-dashboard-corrections.md
- packages/ui/mutation-costs.json
- packages/ui/src/bill-money/*
- packages/ui/src/i18n/bill-money-strings*.ts
- packages/ui/src/index.ts

## PR 2 · Undo a kept tip

Straight after PR 1b, so a mistaken Keep as tip can be undone in the same place.

- [ ] Under a kept tip, Refund €5.00 in the place of the two buttons (03g), through the same window. Until PR 1c, only where a card can take it back. For report viewers, each row in Check card payments links to its bill when Orders lists it. Empty ended bills keep plain references (watcher, 24 December 10:54). `Design rule change:` in "A closed bill's money (Dashboard)", "A kept tip has Refund €5.00."; and the links.

The watcher accepted 338 test lines on 24 December at 11:03 for the review fixes and hidden bills. The held-payment case and distinct permission case names bring the total to 346.

Land-check:
product: 195-209
tests: 338-346
files:
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- apps/dashboard/src/dashboard-app.module-screens.test.ts
- apps/dashboard/src/api/live-queries.ts
- apps/server/src/orders-list.ts
- apps/server/src/payments-abandoned-refunds-routes.ts
- apps/server/src/tender-refund-sends.ts
- apps/dashboard/src/dashboard-app.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/orders-gl.ts
- apps/dashboard/src/i18n/strings/orders.ts
- apps/dashboard/src/api/client-routes.test.ts
- apps/dashboard/src/api/tender-refund-types.ts
- apps/dashboard/src/screens/payment-held-outcome.unsaved.test.ts
- apps/server/src/bill-refunds.ts
- apps/server/src/bill-refunds.card.test.ts
- apps/server/src/payments-api.held.test.ts
- apps/server/src/payments-held-routes.ts
- apps/server/src/tender-refund-management.test.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/find-bill.ts
- apps/till/src/i18n/strings/find-bill-gl.ts
- packages/ui/src/i18n/bill-money-strings.ts
- docs/superpowers/plans/2026-12-23-o-a2313-dashboard-corrections.md
- apps/dashboard/src/api/orders-api.ts
- apps/dashboard/src/api/payments-api.ts
- apps/dashboard/src/screens/payments-screen*.ts
- apps/dashboard/src/widgets/order-detail-dialog*.ts
- apps/dashboard/src/widgets/order-money*.ts
- apps/server/src/guide/*/sales.md
- apps/server/src/guide/*/table-service.md
- apps/server/src/order-money-api*.ts
- apps/server/src/payments-api.test.ts
- apps/server/src/payments-refunds-routes.ts
- docs/backlog/payments.md
- packages/ui/src/bill-money/*

## PR 1c · Cash and the drawer

Comes after PR 2, but ask the watcher for its place in the order first: it rebuilds the starting migration, so every test venue is reset. If it passes 900 product lines, the box's half goes first as its own PR.

**What the till does today (read, not run).** A cash refund writes the drawer's entry, one `drawer_opens` row and one separate `drawer` job in the refund's own transaction (`tender-refund-completion.ts:60-74`, `receipt-print.ts:954-995`), so the drawer opens only once the refund is recorded. It opens once: the opening happens only while the refund's `drawer_opened_at` is empty (`:970-984`), and the same request again returns the first refund and opens nothing (`bill-refunds.ts:351-371`). `enqueueRefundDrawer` ignores a request that does not come from a till (`:963`). Two existing tests hold this: "queues a refund's audited kick once even across simultaneous transactions" and "does not open for a job origin" (`tender-refund-drawer.test.ts:334, 345`).

- [ ] **The list.** Not from a drawer comes last. Before it, by name, each drawer a till uses: `assignedDrawers` (`drawer-close-reminders.ts:56`, exported), kept to printers that are not deleted and have a drawer. A drawer that no till uses is left out, because no till can close its count. A drawer is named as on the till, "Bar drawer" (`drawer_entry.printer`, `apps/till/src/i18n/strings.ts:2424`). A printer that is switched off stays in the list: its drawer still holds cash, and the till records cash there too (`receipt-print.ts:132-137`).
- [ ] **The last used drawer.** Add the drawer to `document-printer-preference.ts`, which already keeps Orders' last printer in this browser. It is kept once the refund is recorded. Not from a drawer is not a drawer, so choosing it leaves the last drawer remembered.
  - None used on this computer yet, or the remembered one is no longer in the list: none is chosen, even when the venue has one drawer. Nothing is said about it.
  - Refund with none chosen sends nothing and puts "Choose where the cash comes from." in red under Cash from (new words). The cursor moves into the field, and Refund greys until one is chosen (DESIGN.md:498-500; 03d).
  - The drawer goes from the list while the window is open: the box refuses with `drawer.assignment_changed` before recording anything. The field empties, the list is read again, and "That drawer is unavailable." shows under it (new words, after "That printer is unavailable.", DESIGN.md:1775).
- [ ] **The box.** A dashboard refund in cash carries a printer id or "none". A `PrinterLookup` that answers with the named drawer goes through `completeRefundReservation`, so the count's entry and the opening run the till's own code, with the refund's empty device matched as empty. "None" writes no entry, no `drawer_opens` row and no job. The rule on `drawer_opens` lets `bill_refund` and `tender_refund` have no device when they name a printer. `assertTakesCash` and `open-cash-drawer` belong to a device's profile, and the dashboard is not a device; the list keeps only drawers of tills whose profile may open them.
- [ ] **One press across payments** (watcher, 24 December 03:51, lane F questions.md). The box refunds each payment's share in one transaction and queues one drawer opening for a named drawer. If any share is refused, nothing is given back. Repeating the request returns one answer for the whole amount. The till stays as it is.
- [ ] **Opened once.** The drawer goes into the repeat check: both `refundFingerprint` (`bill-refunds.ts:132`) and `refundPrint` (`tender-refund-reservation.ts:143`), which is the one a settled bill uses. Only a dashboard request adds it, so a till's stays the same.
  - The window keeps one request id until it has an answer, and Refund is off while it waits. With no answer, "The box did not answer." shows and Check again replaces the choices (DESIGN.md:2593-2594), sending the same request with the same drawer.
  - Tests: two presses at once, a lost answer then Check again, a restart between them, the same id with another drawer or with none (`submission.id_reused`), and two computers at once (one refund, one opening, and the other sees "What this bill was paid over its total has changed."). Each counts one `drawer_opens` row and one `drawer` job.
  - The job is never sent again by hand: `canResendPrintJob` allows only documents (`outbox.ts:144-157`), and no button to open the drawer again is added (watcher, 18:42).
- [ ] **The drawer did not open (03o).** The refund stands and the count still expects less. The refund's row on the bill says "Drawer didn’t open", the till's words, in the place and colour of "Waiting for the card provider".
  - The drawer job takes the refund's own id (`enqueuePrintJob` accepts one, `outbox.ts:24`), so the bill can read what became of it. `print_jobs.tender_refund_id` is not used: `tender-refund-receipt.ts:41` would take the drawer job for a printed refund slip.
  - It shows when the job failed, whether it was refused, could not be sent or ran out of time, and when the job has waited 30 seconds with nobody taking it. The box ends a waiting job only when a print agent next asks for work (`runtime.ts:88-123`), so with no agent at all the bill's read applies the 30 seconds itself. A job that old is ended before it can be handed out, so the drawer cannot open later.
  - For a printer that is switched off, the job is queued with `whileSwitchedOff` and ends the same way.
  - If the print agent took the job and never reported, the drawer may have opened, so the bill says nothing, as on the till (`box-staff-notices.ts:350`). Printers keeps its own sentence for it.
  - The bill already follows `print_jobs` (`live-queries.ts`, `getOrder`); its 5 second re-read (`order-detail-dialog.ts:111, 314`) also runs while an opening is waiting.
  - Tests: each of these states, a switched-off printer, no print agent, and a drawer that opened (nothing shown).
- [ ] **What starts chosen.** Cash, for every kind of payment, then the till's rule after part is refunded (DESIGN.md:2644-2645). Test a bill paid by card, in cash, by two cards, by cash and card, and on a separate terminal.
- [ ] **The drawer on the bill (03m).** "Refunded in cash" names its drawer on the line above the date. The box already stores it with the refund (`tender-refund-completion.ts:112-121`); the dashboard's read adds the name. The till's row does not change.
- [ ] **A waiter's float.** Its count expects all the cash the waiter took and never subtracts a refund (`packages/db/src/waiter-floats.ts`). A named drawer pays the refund, carries the entry and opens, and the float's count is unchanged. Not from a drawer is refused, as the box does today for a till with no drawer (`waiter_float.refund_at_till`). Its dashboard words: "This refund was not made: cash taken into a waiter’s float can only be refunded from a drawer." Test both.
- [ ] **The day and the count**, one test each. The refund counts on the day it is made, not the meal's. During a count, the till's Finish is refused with `drawer.close_changed`. After a count, it belongs to the next one: expected cash can go below zero, and a "needs closing" reminder can appear. Tender by device gains a Dashboard row, which can be negative.
- [ ] The warning and the alert in the bell lose "Settle them in Find a bill or receipt on a till". Screens 03a, 03b, 03d, 03e, 03l, 03m, 03o. A kept tip on a bill paid in cash gains its Refund button. Guides, with the drawer in `printers.md`. `conventions-ui.md`, "A device opens the drawer…" and "Which drawer opens, and who may open it": add this second path with no device, beside the dashboard's Test open drawer.
- [ ] `Design rule change:`
  - In "A closed bill's money (Dashboard)": "Cash is first and already chosen, as on the till. Cash from is directly under it: each drawer a till uses, then Not from a drawer. The drawer last used on this computer starts chosen; with none, nothing is, and Refund then puts 'Choose where the cash comes from.' in red under it. Refund opens the chosen drawer once the refund is recorded. A cash refund's row names its drawer above the time, with 'Drawer didn’t open' above that when it did not."
  - Line 2748: remove ", the last sentence in bold, naming "Find a bill or receipt"".
  - Line 2620, "first and already chosen", stays as it is: it is now true on the dashboard too.

Land-check:
product: 450-700
tests: 650-950
files:
- apps/server/src/alert-sources.test.ts
- apps/server/src/overpaid-bill-alert.ts
- apps/server/src/tender-refund-types.ts
- scripts/migration-baseline-epoch.json
- docs/superpowers/plans/2026-12-23-o-a2313-dashboard-corrections.md
- apps/dashboard/src/api/live-queries*.ts
- apps/dashboard/src/api/orders-api.ts
- apps/dashboard/src/document-printer-preference*.ts
- apps/dashboard/src/i18n/alert-messages.ts
- apps/dashboard/src/i18n/alerts.ts
- apps/dashboard/src/i18n/alerts.test.ts
- apps/dashboard/src/i18n/codes.ts
- apps/dashboard/src/i18n/codes.test.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/alerts.ts
- apps/dashboard/src/i18n/strings/alerts-gl.ts
- apps/dashboard/src/i18n/strings/orders.ts
- apps/dashboard/src/i18n/strings/orders-gl.ts
- apps/dashboard/src/screens/dashboard-sales-screen*.ts
- apps/dashboard/src/widgets/order-detail-dialog*.ts
- apps/dashboard/src/widgets/order-money*.ts
- apps/dashboard/src/widgets/overpaid-bills*.ts
- apps/server/src/bill-refunds*.ts
- apps/server/src/drawer-close-reminders.ts
- apps/server/src/drawer-close-report.test.ts
- apps/server/src/errors.ts
- apps/server/src/guide/*/printers.md
- apps/server/src/guide/*/sales.md
- apps/server/src/guide/*/table-service.md
- apps/server/src/order-money-api*.ts
- apps/server/src/receipt-print*.ts
- apps/server/src/report-api.tender-refunds.test.ts
- apps/server/src/tender-refund-completion.ts
- apps/server/src/tender-refund-drawer.test.ts
- apps/server/src/tender-refund-reservation*.ts
- docs/backlog/payments.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- docs/developers/conventions-ui.md
- packages/db/drizzle/*
- packages/db/src/schema/bill-payments.test.ts
- packages/db/src/schema/drawer-opens*.ts
- packages/printing/src/index.ts
- packages/printing/src/runtime.ts
- packages/ui/src/bill-money/*
- packages/ui/src/i18n/bill-money-strings*.ts

## PR 1d · One overpaid list with a filter

The owner approved the list on 23 December 2026 at 19:15, "Yes, build it (Recommended)", as drawn in 01, 01b, 01c and 01e, with 01d's shared empty sentence. It needs PR 1b's links and PR 2's refund of a kept tip.

24 December, watcher 05:14, Lane P read 1. Use the shared link colour and underline the bill name. Keep the last list and its dates while the report loads or fails. On a phone, narrower padding alone still split the dates, so let the total label use the empty columns before the amount. Check Tender, VAT, Categories and Adjustments too.

- [ ] **The place.** The table, headed "Overpaid", moves to directly under the warning, above the dates. It uses the shared table's own Filters button, with one filter, Status, and a Status column.
- [ ] **The three choices.**
  - **Not settled**, as it opens: every bill still waiting, whatever dates are chosen.
  - **Kept as tip · 22 – 23 Dec 2026**: the bills of the page's dates whose extra was kept, on a handheld, a till or the dashboard. Status reads "Kept as tip by Marta", the till's words (`find_page.kept_by`), and the amount is what is still kept, €0.00 once it has all gone back, as in Find a bill. When one day is chosen, the choice reads "Kept as tip · 23 Dec 2026".
  - **All**: every bill still waiting, whatever dates are chosen, and the kept ones of the page's dates. So the warning's count and the list always agree. The day is the meal's business day, as today.
- [ ] **The total.** Not settled and Kept as tip each have one Total. All has two rows, "Not settled" and "Kept as tip · 22 – 23 Dec 2026", which says what the dates apply to, and never a sum of both.
- [ ] **Nothing to show.** "Nothing matches your search or filters.", the shared table's own sentence, when the chosen filter has none (01d). The whole table is left out, as today, when no bill is waiting and none was kept in the page's dates.
- [ ] **The box.** `overpaidReport` returns every waiting bill, whatever the dates, and the kept ones of the dates, from the same rows as Find a bill (`keptTipRelation`, `find-bill-transactions.ts:113`, and `keptTipShares`). Each row says which it is, with the bill's id and who kept it. A bill with money kept and more still waiting has a row for each. The page already reads again when `bill_kept_tips` changes (`live-queries.ts:34, 228`), so a Keep on a handheld shows by itself.
- [ ] **It always opens on Not settled.** The table keeps its `viewKey` (`waitron.sales.overpaid`), which also remembers the person's columns, but forgets the filter: each time the page opens or reloads, call the table's own `resetColumnView("status", "day")` once it has drawn, as Products does for its category (`product-list.ts:1584-1587`). While the page stays open, a new date or a bill opened and closed keeps the chosen filter. Clear all, or the tag's ✕, shows All. Starting on Not settled needs its own test, because the shared table remembers a choice for the browser tab by default.
- [ ] **Tests:** kept on a till and on the dashboard, a kept tip partly and wholly refunded, a waiting bill outside the dates listed under Not settled and All and not under Kept as tip, a kept one outside them listed under neither Kept as tip nor All, the page reopened in the same tab and reloaded after another filter was chosen (Not settled again, the columns kept), the filter kept after a date change and after a bill is closed, the total of each filter, the choice's date when one day is chosen, a bill that has both, nothing waiting but one kept, and nothing at all.
- [ ] `Design rule change:`
  - **Lines 2750 to 2751, before:** "The Overpaid table lists only bills opened on the chosen days, and is the same on a day and on a range."
  - **After:** "The Overpaid table sits directly under the warning, above the date chip, and is the same on a day and on a range. Its Status filter starts on Not settled each time the page opens; only the column choices are remembered. Not settled lists every unsettled bill whatever dates are chosen. Kept as tip lists the bills of the chosen dates whose extra was kept, with who kept it, and names the dates: "Kept as tip · 22 – 23 Dec 2026". All lists both, with a total for each, never added together, and its Kept as tip total names the dates. (One list with a filter: owner, 23 Dec 2026 18:26, "Single list but with ability to change the filter". The place, the dates and the separate totals: the watcher, 18:26. Unsettled bills always listed, and always starting on Not settled: the watcher, 18:42. Not owner decisions.)"
  - **Then add:** "With none under the chosen filter it says 'Nothing matches your search or filters.' (The list as drawn: owner, 23 Dec 2026 19:15, "Yes, build it (Recommended)".)"
  - **Line 2752, before:** "and is left out when there are none". **After:** "and is left out when none is waiting and none was kept on the chosen dates".
  - **Lines 2753 to 2754, before:** "Day can be hidden, Bill and Overpaid always show". **After:** "Day and Status can be hidden, Bill and Overpaid always show".

Land-check:
product: 180-320
tests: 280-450
files:
- packages/ui/src/components/wt-data-table-report.ts
- packages/ui/src/components/wt-data-table.head-and-cells.test.ts
- docs/developers/design-system.md
- docs/developers/shared-pieces.md
- apps/dashboard/src/widgets/order-money.test.ts
- docs/superpowers/plans/2026-12-23-o-a2313-dashboard-corrections.md
- apps/dashboard/src/api/reporting-api.ts
- apps/dashboard/src/api/live-queries.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/sales-gl.ts
- apps/dashboard/src/i18n/strings/sales.ts
- apps/dashboard/src/screens/dashboard-sales-screen*.ts
- apps/dashboard/src/widgets/overpaid-bills*.ts
- apps/server/src/find-bill-transactions.ts
- apps/server/src/guide/*/sales.md
- apps/server/src/overpaid-bills*.ts
- apps/server/src/report-api.overpaid.test.ts
- apps/server/src/report-api.ts
- docs/backlog/payments.md

## PR 3 · Refund an amount, with its corrected receipt

Reuse search on 24 December. Traced `giveBack`, `fileCorrectionIn`, `storedDeviceOrigin` and `correctiveDelivery` with `rg` in apps/server/src at `3cb9ab5150`, on PR 1c. Drawings 04a, 04e and 04d. The watcher's fiscal reader checks the plan and the build. The owner lands it.

- [ ] **One way to file.** Add the dashboard read, preview and write beside `order-money-api.ts` (227 lines). On each request check `visibleOrderPerson` and `requireSettledBill`. Take the bill’s sale as in `orders-detail.ts:219`, resolve `correctionSaleOf` and check `visibleOrderPerson` for every bill in `resolveTransactionScope` before showing or refunding a joint receipt. Refuse missing or mismatched scope and hidden bills as missing. Reuse `readGiveBack`, `planGiveBack` and `giveBack` for `goodwill` only. Return the till’s translated adjustment reasons and note requirements with the read. Keep dishes for PR 4 and finishing an unfinished correction on the till.
- [ ] **Who may refund.** Carry `ActingConfig` and the signed-in person through the existing checks, including each card part after a wait. Keep `rightsFor`, the refund permission and `sale.rectify` for a correction. Follow `bill-refunds.ts:343–374`. Extend `requireDashboardPermission` to cover `sale.rectify`, record the person as authorizer and use `managementSessionId` for `recordCorrection`. Only the till actor has PIN attempts and override. Keep the trading and clock checks, with no till PIN, invented device or attendance entry.
- [ ] **Keep the till’s filing unchanged.** Extract `finishGiveBack` for the reader, filing and outcome after the transaction (`give-back-api.ts:169–185`). Keep PIN checks in the till route. Hold filing inside the transaction and release in finally. Pass null for the waiting device from Dashboard and use the stored origin for recovery. Cash files in the transaction through `giveCorrectionCash`. A separate terminal records the money before filing. A connected card uses `giveBackOnReader` and the existing recovery pass. All use `fileCorrectionIn` → `filePartialCorrective` → `recordCorrection`, including the existing advance credits. Widen server config types through opening, crediting advances, cash and filing. Read the stored dashboard origin in `invoice-correction-alerts.ts:167` and `tender-refund-sends.ts:329`. Keep the settled excess exception and the reopened bill’s own closing rules. `alertOrigin` already reads either origin.
- [ ] **Cash and paper.** Pass PR 1c’s drawer through every cash part and its repeat check, with one audited opening for the whole press. Pending watcher decision on 04d, ask for delivery only when the preview includes a correction. Extend `give-back-plan.ts:633–636`, which accepts a choice only for a full invoice on a device. Start with `readVenuePrinters`, offer the appropriate printers or an email address, and save the choice in `invoiceCorrections.delivery`. For Dashboard only, honour it in `deliverPartialCorrective`, including a typed address instead of the history lookup in `emailCorrectiveReceipt`. Test restart and unchanged till delivery. If neither way works, record the document as undelivered and show it on the bill. Emailing this correction needs no `report.export`. Other Orders email permissions stay unchanged.
- [ ] **The window.** Keep `order-detail-dialog.ts` (962 lines) small with a separate `order-money-refund.ts`. Move the amount limit and offered ways from `give-back-draft.ts` (238 lines) into `packages/ui/src/bill-money/`. Reuse `amountField`, `wayLines`, `terminalStep`, PR 1c’s Cash from and the in-place sign-in. Give `deliveryChoice` an optional visible heading. Preserve the preview’s parts, choices and four submission ids through sign-in and an unanswered request. Show `give_back.changed` in all five languages. Update the guides.
- [ ] **Tests first.** New `order-money-api.give-back.test.ts` covers a shared receipt with one hidden bill and one with both visible, rights, changed preview, replay with another drawer or delivery, split cash opening once, cash filing refusal rolling everything back, and a terminal filing refusal retaining the refund. Run unchanged `packages/fiscal-verifactu/src/{write-path.e2e,inmutabilidad}.test.ts` and `packages/db/src/immutability.test.ts`. Test provider refusal on a reopened advance, conflict, restart and one filing and delivery in `invoice-correction-alerts.test.ts` and `tender-refund-sends.test.ts`. Cover a full invoice, receipt without an address, unavailable printer and supervisor email in `corrective-delivery-choice.test.ts`. Run the till’s `give-back-api`, `give-back-advances-filing` and `give-back-full-invoice` suites unchanged. Add `order-money-refund.test.ts` and `.unsaved.test.ts` for the two steps, limits, sign-in, retry and delivery failure. Check both themes and phone width.
- [ ] `Design rule change:` In “A closed bill’s money (Dashboard)”, “Refund… opens An amount. Why comes before the amount and ‘Refund up to €38.00.’ Refund method shows ‘Refund · €10.00’ under its title, Cash first, Cash from beneath it, and Print or Email under Corrected receipt. There is no keypad.”

**Size.** Estimate 400–550 product lines on the box and 450–650 on screen. The estimate crosses the original 900-line split. Send the box first, then the window. The box lets a Dashboard client refund by amount through the API. The window may refine the API in 3b. Keep `invoice-corrections.ts` (997 lines) and `give-back-dialog.ts` (997) within their limits by extracting helpers. No migration or change to core filing.

### PR 3a · Box

Land-check:
product: 400-550
tests: 550-800
files:
- apps/server/src/acting-person.ts
- apps/server/src/request-config.ts
- apps/server/src/trading-context.ts
- apps/server/src/refund-permission.ts
- apps/server/src/receipt-print.ts
- apps/server/src/venue-print.ts
- apps/server/src/adjustments-api.ts
- apps/server/src/correction-payments.ts
- apps/server/src/corrective-delivery*.ts
- apps/server/src/give-back*.ts
- apps/server/src/invoice-correction*.ts
- apps/server/src/order-money-api*.ts
- apps/server/src/orders-detail.ts
- apps/server/src/partial-corrective.ts
- apps/server/src/tender-refund-reservation*.ts
- apps/server/src/tender-refund-sends*.ts
- docs/superpowers/plans/2026-12-23-o-a2313-dashboard-corrections.md

### PR 3b · Window

Land-check:
product: 450-650
tests: 450-700
files:
- apps/dashboard/src/api/orders-api.ts
- apps/dashboard/src/i18n/codes*.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/orders*.ts
- apps/dashboard/src/widgets/order-detail-dialog*.ts
- apps/dashboard/src/widgets/order-money*.ts
- apps/server/src/guide/*/sales.md
- apps/server/src/guide/*/table-service.md
- apps/till/src/api/give-back-types.ts
- apps/till/src/widgets/give-back-draft.ts
- apps/till/src/widgets/give-back-dialog.ts
- apps/till/src/widgets/give-back-form.ts
- apps/till/src/widgets/give-back-steps.ts
- docs/backlog/payments.md
- docs/developers/design-system.md
- docs/developers/shared-pieces.md
- packages/ui/mutation-costs.json
- packages/ui/src/bill-money/*
- packages/ui/src/components/wt-delivery-choice*.ts
- packages/ui/src/i18n/bill-money-strings*.ts
- packages/ui/src/index.ts

## PR 4 · Refund dishes

- [ ] Add the first step, What is the refund for? (04b), and Dishes (04c): Which dishes? marked required, the portions stepper, Why, and the amount, filled in and changeable, so part of a dish's price can go back (`give-back-form.ts:130-195`). The box's rules for dishes do not change. `Design rule change:` Dishes in the same sentence.

Land-check:
product: 300-500
tests: 300-500
files:
- apps/dashboard/src/api/orders-api.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/orders.ts
- apps/dashboard/src/i18n/strings/orders-gl.ts
- apps/dashboard/src/widgets/order-money*.ts
- apps/server/src/guide/*/sales.md
- apps/server/src/guide/*/table-service.md
- apps/server/src/order-money-api*.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/widgets/give-back-form.ts
- apps/till/src/widgets/give-back-lines.ts
- apps/till/src/widgets/give-back-steps.ts
- docs/backlog/payments.md
- docs/developers/shared-pieces.md
- packages/ui/src/bill-money/*
- packages/ui/src/i18n/bill-money-strings*.ts

## PR 5 · Make it a full invoice

Fiscal: lane L reads it and the owner lands it.

- [ ] Split the work out of `full-invoice-reissue-api.ts` so both routes call it, the new one in `order-invoice-api.ts`. Window 06, starting on the venue's Receipt printer.
- [ ] **Two papers go out: the full invoice and the corrected receipt.** On a receipt printer both print there; by email both go to the same address (`full-invoice-reissue-api.ts`, `deliver`). On an office (A4) printer they cannot both go: the corrected receipt names no customer, and the box prints such a document only on a receipt printer (`invoice-delivery.ts:68-69`). So with an office printer chosen the window says "The corrected receipt prints on Bar receipts." (06b, bookings' words), and office printers are offered only when the venue has a Receipt printer. Test each way.
- [ ] `Design rule change:` in "A closed bill's money (Dashboard)", "Make it a full invoice is beside the receipt it replaces." and "With an office printer chosen, one line says where the corrected receipt prints, so it is not left there." The mistake the grey line prevents is leaving the corrected receipt on the other printer.

Land-check:
product: 300-500
tests: 350-550
files:
- apps/dashboard/src/api/orders-api.ts
- apps/dashboard/src/i18n/codes.ts
- apps/dashboard/src/i18n/codes.test.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/orders.ts
- apps/dashboard/src/i18n/strings/orders-gl.ts
- apps/dashboard/src/widgets/order-detail-dialog*.ts
- apps/dashboard/src/widgets/order-invoice*.ts
- apps/server/src/boot.ts
- apps/server/src/full-invoice-reissue*.ts
- apps/server/src/guide/*/invoices.md
- apps/server/src/guide/*/table-service.md
- apps/server/src/order-invoice-api*.ts
- apps/server/src/receipt-print*.ts
- apps/server/src/reissue-credit-delivery*.ts
- docs/backlog/payments.md

## PR 6 · Change customer

Fiscal: lane L reads it and the owner lands it.

- [ ] The same window with the invoice's customer filled in. `customer-change.ts` takes the acting person. The button reads Issue updated invoice or Issue new invoice, as on the till. `Design rule change:` in the same place, "Change customer is beside the invoice."

Land-check:
product: 250-400
tests: 300-450
files:
- apps/dashboard/src/api/orders-api.ts
- apps/dashboard/src/i18n/codes.ts
- apps/dashboard/src/i18n/codes.test.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/orders.ts
- apps/dashboard/src/i18n/strings/orders-gl.ts
- apps/dashboard/src/widgets/order-detail-dialog*.ts
- apps/dashboard/src/widgets/order-invoice*.ts
- apps/server/src/customer-change*.ts
- apps/server/src/customer-reissue.ts
- apps/server/src/guide/*/invoices.md
- apps/server/src/guide/*/table-service.md
- apps/server/src/order-invoice-api*.ts
- docs/backlog/payments.md
