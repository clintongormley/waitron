# A2315 · A coffee before opening

## Reuse search

- Searched `packages/venue-service/src` for `readDayPlan`, `keepOpen`, `staffMenuIds`. Calendar’s dated exceptions (`day-resolver.ts:92,214`) also feed guests and collection (`menu-timetable.ts:266–285,404`). Keep them untouched. `keepOpen` describes a service (`:234–258`).
- Extend `zonePeriodMembership` and `listZoneOffers` (`operations.ts:856–942`) for menus already assigned across periods. Product `staff_only` excludes guests (`guest-order.ts:133`) but supplies no menu.

## Current design

- `DESIGN.md` · Menus list `menus-list-tabs-desktop`, *The Menus page* (24 Nov), dropdown v2 §4 (27 Nov), order `b1` 1–3, `b6` 13 §§1, 10 and Counter `c2` §4 (9 Dec), Home `o3` 9 §5.2 (16 Dec).
- A2302 `proposal-3.png` supersedes earlier notices (owner, 23 Dec 11:56, lane D `questions.md:491`, #6957). **No code before the owner approves A2315’s drawing.**

## One coffee · recommend Drinks

| Open now | Staff menu |
|---|---|
| **Dining room: closed, opens at 09:00.** A waiter taps **Open now**. Today’s next service starts on every Dining room till with its published menus, prices and usual finish. | **Menus → Drinks → ⋮ → Staff can always order from this menu**. A waiter taps **Menu → Drinks → Coffee** at the published Drinks price. The picker still shows **Now · Closed**. |
| At 23:00 after closing, **Reopen until 23:30** restores the last service for up to 30 minutes, ending by business day end. On a day off there’s no service to start. Show **Dining room: closed.** | Works before, between and after services and on days off. During service keep the usual default. You must set it up first and staff get the whole menu wherever assigned. |
| Any waiter there can **Undo opening** until normal hours resume. Too broad for one drink. Calendar would need a staff-only exception to keep guests closed. | Anyone with **Manage menus** can switch it off for new items. Existing bills stand. No change to hours or other menus. |

## Pieces used

- `menus-screen.ts` · `packages/ui/src/components/wt-{data-table,row-actions,menu-row,switch}.ts`, switch pattern `table-party-actions.ts:123`, `packages/ui/src/list-refusal-actions.ts`.
- Till `widgets/service-period.ts` keeps A2302’s `empty-read-message.ts`, `wt-button.ts` and venue time. Reuse `menu-switcher.ts`, `state/menu-period.ts` and `menu-browser.ts`.

## One PR · staff menu only

Run each suite failing then passing with `pnpm exec vitest run <file> --maxWorkers=2` in its package.

- [ ] **Toggle Drinks** (`menus-screen.test.ts`, `menu-api.test.ts`). Extend `updateMenuDetails` PATCH under `menu.manage`. One immediate full-menu flag, default off. Rebuild core and run `.claude/rules/data.md:362–369` checks.
- [ ] **Sell coffee while closed** (`till-api.service-periods.test.ts`). In `resolveDepartmentService` add flagged department menus to staff `orderableMenuIds` only. Keep publication, waiter, device, zone and stock checks. Match offers and polling to the sale at a price different from Breakfast (`working-order-pricing.ts:432–573,771`). Keep `open` false, guest preview unchanged and guest and online orders closed (`customer-menu-public.test.ts`, `guest-order.test.ts`, `collection-order.test.ts`).
- [ ] **Bar takes coffee** (`till-api.last-orders.test.ts` and sale above). Outside service use **Any other time, and after last orders**. Keep station closures, replacements and late-send confirmation or PIN (`routing.ts:195–233`, `last-orders.ts:82–159`). Never reopen Kitchen.
- [ ] **Refresh both tills** (`till-app-menu-timetable.test.ts`). Let `menusOffered` and the picker show eligible menus while closed. Preserve held menus and A2302 otherwise. Update all staff languages and guides. Check table and Counter in both themes at 390 and 1280 px including Galician. Lane P checks pictures before landing request.

```
Land-check:
product: 180-290
tests: 230-380
files:
- packages/db/src/schema/menus.ts
- packages/db/drizzle/0000_baseline.sql
- packages/db/drizzle/meta/*.json
- packages/menu/src/operations.ts
- packages/menu/src/configuration-transfer.ts
- packages/venue-service/src/menu-timetable*.ts
- packages/venue-service/src/operations.ts
- apps/dashboard/src/api/menu-api.ts
- apps/dashboard/src/screens/menus-screen*.ts
- apps/dashboard/src/i18n/strings*.ts
- apps/dashboard/src/i18n/strings/menu-structure*.ts
- apps/server/src/menu-collection-routes.ts
- apps/server/src/menu-api.test.ts
- apps/server/src/till-api.*.test.ts
- apps/server/src/working-order-pricing.ts
- apps/server/src/customer-menu-public.test.ts
- apps/server/src/guest-order.test.ts
- apps/server/src/collection-order.test.ts
- apps/server/src/guide/*/products.md
- apps/server/src/guide/*/table-service.md
- apps/till/src/state/ended-menus.ts
- apps/till/src/widgets/menu-switcher.ts
- apps/till/src/till-app-menu-timetable.test.ts
- docs/superpowers/plans/2026-12-23-d-a2315-closed-orders.md
```
