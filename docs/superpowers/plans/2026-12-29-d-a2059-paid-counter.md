# A2059 · Paid Counter bills · PR B · feat/d-a2059-paid-counter

## Reuse search

- Compared the [15 Dec plan](https://github.com/clintongormley/waitron/blob/9a5f13e00c/docs/superpowers/plans/2026-12-15-f-a2059-counter-table.md) with main `7995a99dc8`. Searched apps and packages for `acceptDepartmentTransfer`, `deliveryTableId|delivery_table_id` and `floor.key_unsent_detail`. Extend #6199’s Accept and allergy preview. Leave unpaid and part-paid moves, the corrected Key and old deliveries alone.
- Share `move-paid-bill.ts`’s `kitchenFoodToCome` (includes extras and subtracts cancellations). Keep `working-order-counter-total.ts` for the price after refunds. Check the balance separately.

## PLAN FOR APPROVAL: A2059 · PR B

**Lane L — does moving a fully paid bill to a table change any receipt, record, day total or free-item report?**

Keep the paid bill’s original zone, department and service mode as in `table-actions.ts:627–637` and `move-bill.ts:828`. Changing department would risk moving whole-bill reductions and dishes without an offer department to a different margin (`free-items.ts:265–269`). Leave reports, receipts, filings, triggers and the database layout alone. Await L and watcher clearance. Stop if a receipt or filing changes.

### Current design

- [Owner, 15 Dec 11:04](https://github.com/clintongormley/waitron/blob/49647d49214a4dbc77314d6d20f6c054a46c0140/docs/backlog/till.md#a-counter-order-sent-to-a-table-becomes-that-tables-bill) — “Transfers; table optional”. [Current drawings](../../../DESIGN.md#current-drawings) approved in December 2026. Counter `c1`, A1988 §§3, 4.2 (9 Dec), handheld §9.8 picker (1 Dec), allergy window steps 1–4 (14 Dec). Only deferred orders expand in `widgets/counter-waiting.ts:138–155`.
- Order `b1/b2/b6`, A1984 §§2–3, 10 (9 Dec). A2379 frames 1 and 5 (24 Dec) already show Table 7 paid with food outstanding. Lane P needs no new drawing. Tables §9 uses `f1/f3/f4` (10 Dec) and A1974 `a1/a2` (9–12 Dec).

### Pieces used

- `screens/counter-paid-order.ts` adds **Transfers** immediately after **Kitchen note** in ⋮. Reuse `order-bill-sheet.ts`’s `billActionRow`, `counter-bill-actions.ts`’s words and `state/department-transfer-monitor.ts`’s pending check. Give `till-department-transfer-flow.ts` the displayed paid order’s ID and name, independent of the basket.
- Keep `widgets/department-transfers.ts`’s dialog, pickers, Save and refusal line, `widgets/party-allergy-dialog.ts`, `screens/floor-job-list.ts` and `screens/till-table-order-screen.ts`’s paid bill and Serve controls.

### Build and focused checks

Run each Vitest file alone, failing first, then passing.

1. **Paid orders.** Extend `department-transfer-api.ts` and `department-transfers.ts`. Check request, detail, allergy preview and Accept. Recheck at Accept even with the same revision. Require a settled Counter order, no party or handover, food still due from a station, zero owed after refunds (`closed-bill-money.ts`) and no pending payment or refund (`refuseRefundInProgress`). Exclude deferred bills, scheduled collections and orders with only non-kitchen items left, on screen and server. Test those exclusions, a refunded dish with another ready and the last dish served before Accept. Withdraw on handover and refuse handover after seating (`working-order-counter.ts`, `counter-handover.test.ts`).
2. **Accept in one transaction.** Reuse `move-bill.ts`’s seating, notes, editor checks and kitchen move slips for this transfer only. Open a party or add a separate numbered bill. Move allergy guests and clear the Counter answer with the party change (`party-allergy.ts`, `bill-identities.ts`). Keep revision, dining, prices and settlement fixed. Refresh the sender on a new paid acceptance even when its recorded department stays the same.
3. **Without a table.** Reuse the latest accepted destination for a paid order’s pickup and onward transfer checks, including sender ownership (`department-transfers.ts`, `watch-zones.ts`). Prefer the selected counter, otherwise the receiving department’s first counter. Propose refusing a tableless Accept if it has no counter, keeping the request open. Ask the watcher first. Test in `watch-zones.test.ts` and `department-transfers.test.ts`. Keep party placement first. Allow the receiving profile to read these paid dishes by current pickup or party zone in `till-order-line-routes.ts`. Keep payment permissions unchanged.
4. **Results.** In `department-transfer-api.test.ts` cover free, seated, pickup, onward transfer, rollback and a receiving till limited to its zone versus an unrelated till. Compare payments, refunds, reprint, filed rows, day totals and free items across different margins. In `till-app-boot-and-counter.test.ts` open the paid menu, transfer the displayed order, verify it leaves Counter for one Tables job, shows Paid with zero due, then Serve and Finish.

Update all five guides and delete both backlog entries. Full review wave. Include `Design rule change:` for the menu row. Lane P checks English and Spanish at 390 and 1024 px in both themes before D files the watcher’s landing request.

**29 Dec, 08:42.** The watcher cleared scrolling the existing action row into view on a table refusal and checking in the till that the buttons leave the explanation visible.

<details><summary>Land-check · estimated additions</summary>

Land-check:
product: 150-360
tests: 250-750
files:
- packages/module/src/module.ts
- packages/venue-service/src/department-transfers*.ts
- packages/venue-service/src/party-allergy.ts
- packages/venue-service/src/bill-identities.ts
- apps/server/src/watch-zones*.ts
- apps/server/src/till-order-line-routes.ts
- apps/server/src/zone-access.ts
- apps/server/src/department-transfer-api*.ts
- apps/server/src/move-bill.ts
- apps/server/src/move-paid-bill.ts
- apps/server/src/working-order-counter.ts
- apps/server/src/counter-handover.test.ts
- apps/till/src/api/department-transfers-api.ts
- apps/till/src/api/orders-api.ts
- apps/till/src/till-screen-bodies.ts
- apps/till/src/till-app.ts
- apps/till/src/screens/till-counter-screen.ts
- apps/till/src/screens/counter-paid-order.ts
- apps/till/src/screens/till-department-transfer-flow.ts
- apps/till/src/till-app-boot-and-counter.test.ts
- apps/server/src/guide/*/table-service.md
- docs/backlog.md
- docs/backlog/till.md
- docs/superpowers/plans/2026-12-29-d-a2059-paid-counter.md

</details>
