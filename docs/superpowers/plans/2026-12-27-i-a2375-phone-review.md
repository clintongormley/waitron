# A2375 · The guest’s phone while staff review again

## Reuse search

On #7577 (`6625bb3d4d`), `payGuestOrder` saves the revision. The phone ignores renewed waiting (`main.ts:882`). Allergy withdrawals look like ordinary ones (`guest-send.ts:655,845`).

## Current design

[DESIGN.md](../../../DESIGN.md#current-drawings) 5066–5103, 5183–5209. Owner approvals in December 2026 include [Online ordering §6](../specs/2026-12-22-online-ordering-design.md#6-table-codes) and s1 2–4, s6 1–2 (22nd), sending (24th), **Change order** (25th) and A2375 `4-waiting`, `5-accepted` without a deadline (26th). The watcher settled both changes below on 27 Dec (lane I’s `questions.md`, 21:14 and 21:27).

## Pieces used

Keep the rows and `formatMoney` in `customer-menu-place.ts`, the announcement and `wt-button` actions in `main.ts`, and `guest-table-party.ts`’s `wt-step-sheet` with Remove and Call waiter.

## Smallest change

- [ ] In `visitOrder`, return remaining dish keys, prices and total to the ordering phone on both **waiting** and **pay**. Pair revised dishes with saved prices, one per set (`guest-order.ts:295–300`). In `guest-table-send.ts`, match keys to guest rows. Save the revision and announce waiting. Close any unsubmitted payment form (`table-checkout.ts`). Keep Change order. Restore Pay at the new total only after acceptance. Ignore late replies.
- [ ] Give a newly matching allergy its own withdrawal reason. Keep dishes and answers through reload. Reuse `customer-menu-live.ts`’s menu refresh and `TableParty.restore`. After checking again, automatically open **Contains a selected allergen** for matching dishes only. Wait for the guest’s choice.

## Failing tests and checks

Extend `guest-send.test.ts` for sold-out steak (€8 left) and milk versus eggs. In `customer-menu-app.test.ts` use `payFirstBasket` to catch stale acceptance, dishes and Pay across reload and acceptance between polls. Check milk opens the sheet unaided, both dishes remain and nothing sends. Ordinary withdrawal shows “Order not sent.” alone. Watch each failure first, then rerun separately with `--maxWorkers=2`. Lane P checks both themes at 390 px.

Rooms stay closed. Leave till permissions and payment rules alone. A rename alone skips review. Update the shared backlog separately after landing.

```
Land-check:
product: 80-160
tests: 100-220
files:
- apps/server/src/guest-send.ts
- apps/server/src/guest-send.test.ts
- apps/customer-menu/src/guest-table-send.ts
- apps/customer-menu/src/main.ts
- apps/customer-menu/src/customer-menu-live.ts
- apps/customer-menu/src/customer-menu-refusal.ts
- apps/customer-menu/src/customer-menu-app.test.ts
- docs/superpowers/plans/2026-12-27-i-a2375-phone-review.md
```
