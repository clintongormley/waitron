# A2059 · Paid Counter bills · PR B · feat/d-a2059-paid-counter

## Reuse search

- Compared the [15 Dec plan](https://github.com/clintongormley/waitron/blob/9a5f13e00c/docs/superpowers/plans/2026-12-15-f-a2059-counter-table.md) with main `7995a99dc8`. Searched apps and packages for `acceptDepartmentTransfer`, `deliveryTableId|delivery_table_id` and `floor.key_unsent_detail`. Extend #6199’s Accept and allergy preview. Leave unpaid and part-paid moves, the corrected Key and old deliveries alone.
- Share `move-paid-bill.ts`’s `kitchenFoodToCome` (includes extras and subtracts cancellations). Keep `working-order-counter-total.ts` for the price after refunds. Check the balance separately.

## PLAN FOR APPROVAL: A2059 · PR B

**Lane L — does moving a fully paid bill to a table change any receipt, record, day total or free-item report?**

Reprints read the saved label and header (`receipt-order.ts:62–63`, `sale-letterhead.ts:83`). Daily totals use the sale’s department (`packages/reporting/src/cash-up.ts:28`, `closed-bills.ts:16`). **Free items could switch department and estimated cost** (`free-items.ts:220–305`). For paid transfers, use the sale’s department for whole-bill reductions and only as a fallback for individual dishes. Await L’s review and watcher clearance. Stop if a receipt or filing changes. If nothing filed changes, the move is non-fiscal.

### Current design

- [Owner, 15 Dec 11:04](../../backlog/till.md#a-counter-order-sent-to-a-table-becomes-that-tables-bill) — “Transfers; table optional”. [Current drawings](../../../DESIGN.md#current-drawings) approved in December 2026. Counter `c1`, A1988 §§3, 4.2 (9 Dec), handheld §9.8 picker (1 Dec), allergy window steps 1–4 (14 Dec). Only deferred orders expand in `widgets/counter-waiting.ts:138–155`.
- Order `b1/b2/b6`, A1984 §§2–3, 10 (9 Dec). A2379 frames 1 and 5 (24 Dec) already show Table 7 paid with food outstanding. Lane P needs no new drawing. Tables §9 uses `f1/f3/f4` (10 Dec) and A1974 `a1/a2` (9–12 Dec).

### Pieces used

- `screens/counter-paid-order.ts` adds **Transfers** immediately after **Kitchen note** in ⋮. Reuse `order-bill-sheet.ts`’s `billActionRow`, `counter-bill-actions.ts`’s words and `state/department-transfer-monitor.ts`’s pending check. Give `till-department-transfer-flow.ts` the displayed paid order’s ID and name, independent of the basket.
- Keep `widgets/department-transfers.ts`’s dialog, pickers, Save and refusal line, `widgets/party-allergy-dialog.ts`, `screens/floor-job-list.ts` and `screens/till-table-order-screen.ts`’s paid bill and Serve controls.

### Build and focused checks

Run each Vitest file alone, failing first, then passing.

1. **Paid orders.** In `department-transfer-api.ts` and `department-transfers.ts` check request, detail, allergy preview and Accept. Require food still to serve, no party or handover and zero owed after refunds (`closed-bill-money.ts`). Assume deferred and scheduled online orders stay separate. Keep permissions, zone, revision and payment checks. Use `working-order-edit-state.ts`’s `refuseRefundInProgress` for direct and card-tender refunds. Test stale requests in `department-transfers.test.ts`. In `working-order-counter.ts` withdraw on handover and refuse handover after seating. Race both ways in `counter-handover.test.ts`.
2. **Accept once in one transaction.** Move service to the receiving department and zone. Without a table, keep Counter pickup (`watch-zones.ts`). With a table, reuse `move-bill.ts`’s seating, notes, editor checks and kitchen move slips. Open a party or add a separate numbered bill. Move allergy guests and clear the Counter answer with the party change (`party-allergy.ts`, `bill-identities.ts`). Limit `core.sql`’s exception for zone, department and service mode to accepted transfers. Keep paid revision, dining, prices and settlement fixed. Rebuild the core baseline and flag the venue reset. Check allowed and refused writes in `orders.transition.test.ts`.
3. **Results.** In `department-transfer-api.test.ts` cover free, seated, zone-only, rollback, one refunded dish with another ready, and none left. Compare payments, refunds, reprint, filed rows and daily totals before and after. Compare both free-item cases across different margins in `free-items.test.ts`. In `till-app-boot-and-counter.test.ts` check the right order leaves Counter, one Tables job, Paid with zero due in Bills, then Serve and Finish.

Update all five guides and delete both backlog entries. Full review wave. Include `Design rule change:` for the menu row. Lane P checks 390 and 1024 px in both themes before D files the watcher’s landing request.

<details><summary>Land-check · estimated additions</summary>

Land-check:
product: 170-320
tests: 230-420
files:
- packages/module/src/module.ts
- packages/venue-service/src/department-transfers*.ts
- packages/venue-service/src/party-allergy.ts
- packages/venue-service/src/bill-identities.ts
- packages/db/triggers/core.sql
- packages/db/drizzle/*
- packages/db/src/schema/orders.ts
- packages/db/src/schema/orders.transition.test.ts
- scripts/migration-baseline-epoch.json
- apps/server/src/department-transfer-api*.ts
- apps/server/src/move-bill.ts
- apps/server/src/move-paid-bill.ts
- apps/server/src/working-order-counter.ts
- apps/server/src/counter-handover.test.ts
- apps/server/src/free-items*.ts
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
