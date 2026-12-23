# A2315 · A coffee before opening

## Reuse search

- Searched `packages/venue-service/src` for `readDayPlan`, `keepOpen`, `staffMenuIds`. Calendar’s dated exceptions (`day-resolver.ts:92,214`) also feed guests and collection (`menu-timetable.ts:266–285,404`). Keep them untouched. `keepOpen` describes a service (`:234–258`).
- Reuse `zonePeriodMembership` and `listZoneOffers` unchanged for assignments across periods (`operations.ts:856–942`). Product `staff_only` excludes guests but supplies no menu. An ended menu can already remain available until last orders (`ended-menus.ts:38–41`).
- [A1626](2026-11-27-a1626-closed-zone-confirmation.md) records the owner’s 27 Nov decision to keep hours in Calendar. Its question applies to zones. Reuse its wording. Resolve the service through Calendar (compare `resolveNextDepartmentMenu`, menu-timetable.ts:412–459, which looks forward only). **Open now** would reverse that decision.

## Current design

- `DESIGN.md` · Menus list `menus-list-tabs-desktop`, *The Menus page* (24 Nov), dropdown v2 §4 (27 Nov), order `b1` 1–3, `b6` 13 §§1, 10 and Counter `c2` §4 (9 Dec), Home `o3` 9 §5.2 (16 Dec).
- A2302 `proposal-3.png` supersedes earlier notices (owner “yes build it”, 23 Dec 11:56, lane D `questions.md:491–492`, #6957). **A2315 awaits owner choice** on lane D’s local `receipts/a2315/comparison-4.png`. No code yet.

## One coffee · recommend one order

**Take this one order.** Any waiter who can take orders here taps **Continue anyway**. Offer the next service’s published menus at 08:40, the last at 23:10, and the most recent service’s on a day off (watcher 16:57). Apply its main prices. Keep the picker closed status, other tills, guest and online hours unchanged. The exception ends with this order. The extra tap exposes food too. As for Drinks, keep out-of-service routing and late approval. If chosen, plan this path before building.

| Open now | Staff menu |
|---|---|
| **Dining room: closed, opens at 09:00.** A waiter taps **Open now**. Today’s next service starts on every Dining room till with its published menus, prices and usual finish. | **Menus → Drinks → ⋮ → Always available to staff**. A waiter taps **Menu → Drinks → Coffee** at the published Drinks price. The picker still shows **Now · Closed**. |
| At 23:10 after closing, **Reopen until 23:40** restores the last service for up to 30 minutes, ending by business day end. On a day off there’s no service to start. Show **Dining room: closed.** | Works before, between and after services and on days off. During service keep the usual default. You must set it up first and staff get the whole menu wherever assigned. |
| Anyone allowed to take orders there can open or undo it. Limit the dated exception to staff reads. Service routing could send tickets to Kitchen before cooks arrive. | **Manage menus** can turn it off for new items. Include all-day holiday closures. With #6967, coffee costs 2,00 € from either menu during Breakfast. Drinks sets 1,50 € only when the main menu lacks coffee or no service runs. Existing bills stand. |

## Pieces used

- `menus-screen.ts` · `packages/ui/src/components/wt-{data-table,row-actions,menu-row,switch}.ts`, menu-size switch as in till `table-party-actions.ts:123`, `packages/ui/src/list-refusal-actions.ts`.
- Till `widgets/service-period.ts` keeps A2302’s `empty-read-message.ts`, `wt-button.ts` and venue time. Reuse `menu-switcher.ts`, `state/menu-period.ts` and `menu-browser.ts`.

## Conditional build · only if the owner chooses the staff menu, after #6967 lands

Run each suite failing then passing with `pnpm exec vitest run <file> --maxWorkers=2` in its package.

- [ ] **Toggle Drinks** (`menus-screen.test.ts`, `menu-api.test.ts`). Extend `updateMenuDetails` PATCH under `menu.manage`. One immediate full-menu flag, default off. Rebuild core and run `.claude/rules/data.md:362–369` checks.
- [ ] **Sell coffee while closed** (`till-api.service-periods.test.ts`). In `resolveDepartmentService` add flagged department menus to staff `orderableMenuIds` only. Keep publication, waiter, device, zone and stock checks. Check offers, refresh and sale agree on 2,00 € from both menus during Breakfast, 1,50 € while closed or absent from Breakfast (`working-order-pricing.ts:432–573,771`). Leave `open` unchanged, guest preview unchanged and guest and online orders closed (`customer-menu-public.test.ts`, `guest-order.test.ts`, `collection-order.test.ts`).
- [ ] **Guest isolation**. Exclude collection. Keep Calendar as the sole source of hours. Refuse Drinks items while closed and during Breakfast when Drinks isn’t the customer menu (`guest-order.ts:91–133`). A flagged menu stays selectable past its period, without the ended label.
- [ ] **Bar takes coffee** (`till-api.last-orders.test.ts`). Before opening there’s no late question. Use **Any other time** and normal replacements or default, which may be Kitchen. Stations have no separate hours. Keep manual closures and test a stopped dish after service still asks if the station agrees or requires a manager’s PIN (`routing.ts:195–233`, `last-orders.ts:82–159`).
- [ ] **Refresh both tills** (`till-app-menu-timetable.test.ts`). Let `menusOffered` and the picker show eligible menus while closed. Preserve held menus and A2302 otherwise. Translate the Dashboard switch and guides in all staff languages. Reuse till words. Check table and Counter in both themes at 390 and 1280 px including Galician. Lane P checks pictures before landing request.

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
