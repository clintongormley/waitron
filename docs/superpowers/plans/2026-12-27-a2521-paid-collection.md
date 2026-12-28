# A2521 · Change a paid collection order before preparation

## Reuse search

- Traced [checkout](2026-12-24-g-a2280-checkout.md), `rememberPaidCollection` and `GuestBasket.view`. **Order again** needs an empty basket, uses the last order and skips sold-out dishes. Extend `restoreBasket`. For older orders and email links, recover choices before `collection-view.ts` groups stored lines. Use the online menu for options and extras, grouping sets by course. The zone lookup in `guest-table.ts` can miss online-only dishes.
- Extend `cancelGuestCollection`. Reuse the refund, emailed correction and fresh checkout. No bill reopening, schema change or new filing logic.

## Current design

- Owner, 27 Dec 2026 12:17, “we need a way to edit the order too, before prep starts”. At 21:36, “One Change order button (Recommended)” (`desk/done/a2521-change-a-paid-order.md`).
- `~/waitron-campaign-p/designs/a2521-button/` frames 1–14 (owner, 28 Dec 00:36) replace A2520 round 2 frames 8–10. Keep [§5](../specs/2026-12-22-online-ordering-design.md#5-collection), c1/c2 (22 Dec) and A2510’s rows (27 Dec, `DESIGN.md:4916–5002`).

## Pieces used

- Extract `main.ts`’s Cancel question into `collection-received.ts`. Reuse `wt-foot-button-bar`, `wt-button` with pencil and spinner, `formMessage`, Call and `formatMoney`. Apply Lane P’s `guest-menu.ts` wording, including both Spanish fixes.
- Keep `customer-menu-place.ts`’s picker and `formatClockTime`, `guest-basket.ts`’s editors, contact fields and Pay, and `collection-navigation.ts`’s numbered links.

## One PR after A2402 PR 1, #7475 and #7570

**Watcher decision pending.** The original estimate was 80–150 product and 120–200 test lines. Saving each paid basket on the phone instead would leave only Cancel on another device. The estimate below covers email links everywhere.

1. Refresh live availability with the paid page. Show Change above Cancel while open and cancellable, never for Now. Quote the remaining card refund from the order view, omitting the refund sentence at zero. In the cancel transaction check preparation, refund what remains and roll back Change if live ordering is closed or paused after freeing the place. Keep Cancel available. Card refusal leaves the attempted action and Call.
2. Keep Cancel’s request unchanged. Replay a pending Change with its own ID and intent before showing a cancelled page after timeout or reload. Restore once only on that request’s success. Keep the numbered link until repayment is seen.
3. In customer-menu-basket.ts merge into the original time’s live menu draft. Preserve other menus’ drafts. Combine matching counts within limits, keep weights and sets separate and flag omissions with the existing missing-dishes message. Show sold-out rows grey. Open Your order with remembered contact and unreserved time, asking again if full or past. Show “Nothing is ordered until you pay.” once. Recheck prices and stock and charge in full.

Test first in collection-view (pause, cutoff, card refusal, staff cancelled first), customer-menu-public (distinct retry, one refund) and customer-menu-app (dinner during lunch, required choices, sets, weights, unavailable dishes, changed total, lost reply then one merge). Add a dated note to §5. Lane P checks the screens before owner landing.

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
- docs/superpowers/specs/2026-12-22-online-ordering-design.md
- docs/superpowers/plans/2026-12-27-a2521-paid-collection.md
```
