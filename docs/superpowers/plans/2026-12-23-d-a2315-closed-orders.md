# A2315 · Take one order while closed

## Reuse search

- Checked through main `114e13db8a` · searched `lastOrders`, `lateSend`, `closedZoneId`. `till-last-orders.ts:91–101` limits ended menus to prior orders. Include station stops for this order alone. Keep `lastOrderDishes → confirmLateDishes`. `late-send-prompts.ts` retries that send with agreed menus and stations. `withLateSendCheck` checks any required PIN. [Zone confirmation](2026-11-27-a1626-closed-zone-confirmation.md) stays separate.
- Reuse `listZoneOffers` across periods (`operations.ts:930–950`). Skip shared Calendar exceptions, **Open now** and staff settings. Other tills, guests and online orders stay closed.

## Current design

- [Drawings](../../../DESIGN.md#current-drawings) · dropdown v2 §4 (27 Nov), order `b1` 1–3, `b6` 13 §§1, 10 and Counter `c2` §4 (9 Dec), Home `o3` 9 §5.2 (16 Dec), A2302 `proposal-3.png` (23 Dec 2026, 11:56).
- **23 Dec 2026, 18:12** · Owner chose “1, this one order (Recommended)” (lane D `questions.md:547–548`, `desk/done/20261223-1722-d-a2315-order-while-closed.md`). Earlier comparison in this file at `014d8e3a9d` and `~/waitron-campaign-d/receipts/a2315/comparison-4.png`, column 1.

## Pieces used

- In `service-period.ts`’s `menuReason`, add a secondary `wt-button.ts` (variant="secondary") (`service.continue_anyway`, “Continuar de todos modos”) below `empty-read-message.ts`. Keep editor links. Reuse `table-menu-sheet.ts`, `menu-switcher.ts`, `menu-period.ts`, `menu-browser.ts` and `late-send-dialog.ts`.
- At 08:40 the waiter taps **Continue anyway → Breakfast → Coffee**. Keep **Now · Closed** and **Next · Breakfast 09:00–12:00**. At 23:10 use Dinner. On days off use the most recent service. Food is included. Stations have no separate hours. **Any other time** may route to Kitchen. Respect manual closures and replacements.

## One PR after plan review and watcher clearance

Watcher conditions (23 Dec, 18:32, 18:58, 23:00, 23:26 and 23:52) · Cap additions at 620 product lines and 770 test lines for the reviewed fixes and report the costliest path before exceeding it. Keep the day-off search result per department and business day across polls for up to one minute. Time menu-state before and after. Report any sale-path read change in the PR. Keep the choice inside the existing confirmation and leave pass-through files alone. No activity entry.

Run each case failing then passing, one file at a time in its package (`pnpm exec vitest run <file> --maxWorkers=2`). Keep the till selection and box validation in their respective `closed-order.ts` helpers so capped files only delegate. Build on #6967 for its existing main prices.

- [ ] **Next, last, day off** (`menu-timetable.test.ts`). Add `closedOrderMenus(tx, zoneId, at)` beside `resolveDepartmentService`. Reuse `service.lastOrders.runs` for today’s next service, otherwise today’s last. Without either, search `resolveDepartmentDays` backwards including special days, in batches up to `HOURS_RANGE_MAX_DAYS` (366). Stop at the first day with a service. Without a match omit the button. Both offers routes and menu-state add `service.closedOrder` with occurrence key, main ID and published main/staff IDs. Preserve open, default and orderable flags.
- [ ] **Only this order** (`till-app-menu-timetable.test.ts`). Require `take-orders` here, A2302’s department notice, open zone and eligible menus. Call `openOrderMenu` on phone Counter. Apply choices locally to `menusOffered`, picker, grid, search, set menus and `ZoneOfferIndex` checks. Preserve held menus and caches. Bind to session, zone and Counter basket or table visit/bill through seating, autosave, partial sends and retries. Recheck on poll. Clear when service opens, on leaving, after a successful Park, discard, reset, final Send/Pay or identity change.
- [ ] **Breakfast coffee costs 2,00 € from either menu** (`till-api.service-periods.test.ts`). This base prices the selected offer (`working-order-pricing.ts:759–772`). Reuse #6967’s `pricingMenuId`, `mainMenuOffers` and `basketPriceOffer` after it lands. Use Drinks’ 1,50 € only when the chosen main lacks that product or size. Compare tile, search, refresh, quote and stored total.
- [ ] **Early coffee reaches Bar once with Bar configured for Any other time** (`counter-bill-payments.test.ts`). Extend A1626’s `ClosedZoneConfirmation` and parser with an optional service choice (zone and occurrence key). Never set `closedZoneId` from it. Reuse that path for Park, placement, rounds and fresh payment baskets. Carry the choice on station previews too. Keep `lateSend` independent. Recheck destination prices. Check new lines only (basket via `createOpenOrder`, edits via `working-order-line-edit-plan.ts`, moved rounds via `priceTabRound`). Leave saved prices alone. Resolve once in `priceOrderLines` at box time for the actual zone. Relax only `menu_period.not_running` for matching offers. Keep permissions, stock, versions, saved prices and real stops. Before opening there is no station question for a service that has yet to start. For shared menus, use the confirmed round’s new dishes and keep the usual station question for ambiguous saved dishes. At Place exclude matching early/day-off lines from `judgeLateUnsent`’s fallback (`working-order-late-send.ts:330–341`).
- [ ] **Dinner still asks Kitchen** (`till-app-drafts-send.test.ts`, `till-api.service-periods.test.ts`). Pass the service choice through both draft previews and `submitDraft → placeGroups → priceTabRound`. Verify absent/stale choices grant nothing, refusal writes nothing and agreement or PIN followed by retry sends once. Check the next order and second till stay closed. Run `{customer-menu-public,guest-order,collection-order}.test.ts` for guest isolation.
- [ ] Update picker and `#till-menu` in all five guides. Check both screens and themes at 390/1280 px including Galician. Include `Design rule change:` in the PR. Get lane P’s pass before requesting landing.

<details>
<summary>Land-check · estimated additions and files</summary>

```text
Land-check:
product: 360-620
tests: 320-770
files:
- apps/server/src/closed-zone-refusal.ts
- apps/server/src/guide/ca-ES-valencia/going-live.md
- apps/server/src/guide/ca/going-live.md
- apps/server/src/guide/en/going-live.md
- apps/server/src/guide/es/going-live.md
- apps/server/src/guide/gl/going-live.md
- apps/till/src/api/client.bill-editing.test.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/order-eu.ts
- apps/till/src/i18n/strings/order-gl.ts
- apps/till/src/i18n/strings/order.ts
- apps/till/src/screens/counter-order-check.ts
- apps/till/src/state/ended-menus.test.ts
- apps/till/src/state/table-draft-preview.test.ts
- apps/till/src/widgets/menu-switcher.test.ts
- apps/till/src/widgets/service-period.test.ts
- packages/venue-service/src/service.ts
- docs/superpowers/plans/2026-12-23-d-a2315-closed-orders.md
- packages/module/src/module.ts
- packages/shared/src/menu-document/menu-document-types.ts
- packages/venue-service/src/closed-order-menus.ts
- packages/venue-service/src/menu-timetable.ts
- packages/venue-service/src/menu-timetable.test.ts
- packages/venue-service/src/index.ts
- apps/server/src/closed-order.ts
- apps/server/src/till-menu-routes.ts
- apps/server/src/till-last-orders.ts
- apps/server/src/till-request-fields.ts
- apps/server/src/till-working-order-routes.ts
- apps/server/src/working-order-open.ts
- apps/server/src/working-order-pricing.ts
- apps/server/src/working-order-counter.ts
- apps/server/src/working-order-held-write.ts
- apps/server/src/working-order-line-edit-plan.ts
- apps/server/src/working-order-line-edits.ts
- apps/server/src/working-order-edit-state.ts
- apps/server/src/working-order-late-send.ts
- apps/server/src/placement-lines.ts
- apps/server/src/move-bill.ts
- apps/server/src/bill-payment-types.ts
- apps/server/src/bill-payment-fingerprint.ts
- apps/server/src/bill-payments-api.ts
- apps/server/src/bill-payments.ts
- apps/server/src/till-draft-routes.ts
- apps/server/src/set-menu-draft-preview.ts
- apps/server/src/order-drafts.ts
- apps/server/src/order-group-submission.ts
- apps/server/src/till-api.service-periods.test.ts
- apps/server/src/till-api.last-orders.test.ts
- apps/server/src/counter-bill-payments.test.ts
- apps/server/src/guide/en/table-service.md
- apps/server/src/guide/es/table-service.md
- apps/server/src/guide/ca/table-service.md
- apps/server/src/guide/ca-ES-valencia/table-service.md
- apps/server/src/guide/gl/table-service.md
- apps/till/src/api/menu-api.ts
- apps/till/src/api/client.ts
- apps/till/src/api/client.test.ts
- apps/till/src/api/orders-api.ts
- apps/till/src/api/drafts-api.ts
- apps/till/src/api/floor-api.ts
- apps/till/src/till-screen-bodies.ts
- apps/till/src/till-app.ts
- apps/till/src/state/closed-order.ts
- apps/till/src/state/till-menu-offers.ts
- apps/till/src/state/menu-state-poll.ts
- apps/till/src/state/zone-offer-index.ts
- apps/till/src/state/ended-menus.ts
- apps/till/src/state/last-orders-read.ts
- apps/till/src/state/counter-round.ts
- apps/till/src/state/counter-round.test.ts
- apps/till/src/state/till-table-opening.ts
- apps/till/src/state/till-table-draft.ts
- apps/till/src/state/table-draft-preview.ts
- apps/till/src/screens/till-counter-screen.ts
- apps/till/src/screens/till-counter-placement.ts
- apps/till/src/screens/till-counter-tender.ts
- apps/till/src/screens/till-counter-bill-pay.ts
- apps/till/src/screens/park-counter-basket.ts
- apps/till/src/screens/order-destination.ts
- apps/till/src/screens/till-table-order-screen.ts
- apps/till/src/screens/till-table-order-menu-pane.ts
- apps/till/src/screens/till-table-order-set-menu-display.ts
- apps/till/src/screens/table-draft-send.ts
- apps/till/src/widgets/menu-switcher.ts
- apps/till/src/widgets/service-period.ts
- apps/till/src/till-app-menu-timetable.test.ts
- apps/till/src/till-app-drafts-send.test.ts
- apps/till/src/screens/service-periods.a11y.test.ts
```

</details>
