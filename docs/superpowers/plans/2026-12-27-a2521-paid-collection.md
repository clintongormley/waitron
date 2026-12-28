# A2521 · Change a paid collection order before preparation

## Reuse search

- Traced [checkout](2026-12-24-g-a2280-checkout.md), `rememberPaidCollection` and `GuestBasket.view`. **Order again** needs an empty basket, uses the last order and skips sold-out dishes. Extend `restoreBasket`. For older orders and email links, recover choices before `collection-view.ts` groups stored lines. Share `guest-table.ts`’s option and extra mapping.
- Extend `cancelGuestCollection`. Reuse the refund, emailed correction and fresh checkout. No bill reopening, schema change or new filing logic.

## Current design

- Owner, 27 Dec 2026 12:17, “we need a way to edit the order too, before prep starts”. At 21:36, “One Change order button (Recommended)” (`desk/done/a2521-change-a-paid-order.md`).
- `~/waitron-campaign-p/designs/a2521-button/` frames 1–14 (owner, 28 Dec 00:36) replace A2520 round 2 frames 8–10. Keep [§5](../specs/2026-12-22-online-ordering-design.md#5-collection), c1/c2 (22 Dec) and A2510’s rows (27 Dec, `DESIGN.md:4916–5002`).

## Pieces used

- Extract `main.ts`’s Cancel question into `collection-received.ts`. Reuse `wt-foot-button-bar`, `wt-button` with pencil and spinner, `formMessage`, Call and `formatMoney`. Apply Lane P’s `guest-menu.ts` wording, including both Spanish fixes.
- Keep `customer-menu-place.ts`’s picker and `formatClockTime`, `guest-basket.ts`’s editors, contact fields and Pay, and `collection-navigation.ts`’s numbered links.

## One PR after A2402 PR 1, #7475 and #7570

1. Show **Change order** above **Cancel order** only while cancellable and open, never for Now. Confirm the remaining refund. In the `/_order/api/cancel` transaction recheck `guestCancellationCandidate`’s amount and cutoff plus live `readCollectionTimes` for Change only. Closure or pause leaves Cancel. Refund unavailable leaves the attempted action and Call. Both keep the order paid.
2. Save the Change request per order. On timeout show the retry message and replay the same key, intent and submission ID through `runServiceCommand`, even after reload. Merge only its confirmed result, once. Keep the numbered link through any later refusal until the guest sees repayment.
3. Add dishes to the existing basket. Combine matching counts within limits, keeping weights and sets separate. Open **Your order** with the phone’s saved name and email and the original time, unreserved. Show “Nothing is ordered until you pay.” once. Recheck stock, prices and full or past times. Take full payment independently of the refund.

Test first in `collection-view`, `customer-menu-public` and `customer-menu-app`, including one refund and one merge after replay. Estimate includes moving controls out of near-limit files. Request watcher landing after Lane P passes.

```text
Land-check:
product: 350-550
tests: 300-500
files:
- apps/server/src/collection-*.ts
- apps/server/src/customer-menu-public*.ts
- apps/server/src/guest-table.ts
- apps/customer-menu/src/collection-*.ts
- apps/customer-menu/src/customer-menu-*.ts
- apps/customer-menu/src/guest-basket*.ts
- apps/customer-menu/src/main.ts
- packages/shared/src/i18n/guest-menu*.ts
- apps/server/src/guide/*/table-service.md
- docs/superpowers/plans/2026-12-27-a2521-paid-collection.md
```
