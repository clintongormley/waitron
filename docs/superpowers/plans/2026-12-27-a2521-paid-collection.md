# A2521 · Change a paid collection order before preparation

## Reuse search

- Traced `placeCollectionOrder` in `collection-send.ts`. Save the submitted dishes, choices, extras, sets, weights, time and menu without name or email in one per-order `service_commands` row, following `made-here.ts:236–243`. No schema change. Every emailed link can then recover the basket. `rememberPaidCollection` keeps only the last order on one phone.
- Extend `cancelGuestCollection` for the refund and emailed correction. Reuse checkout for a new order. No bill reopening or new filing logic. Extend `restoreBasket` because **Order again** needs an empty basket and skips sold-out dishes.

## Current design

- Owner, 27 Dec 2026 12:17, “we need a way to edit the order too, before prep starts”. At 21:36, “One Change order button (Recommended)” (`desk/done/a2521-change-a-paid-order.md`).
- `~/waitron-campaign-p/designs/a2521-button/` frames 1–14 (owner, 28 Dec 00:36) replace A2520 round 2 frames 8–10. Keep [§5](../specs/2026-12-22-online-ordering-design.md#5-collection), c1/c2 (22 Dec) and A2510’s rows (27 Dec, `DESIGN.md:4916–5002`). The watcher’s 01:23 refund rule below supersedes the earlier-refund note in `builder-notes.md`.

## Pieces used

- Extract `main.ts`’s Cancel question into `collection-received.ts`. Reuse `wt-foot-button-bar`, `wt-button` with pencil and spinner, `formMessage`, Call and `formatMoney`. Apply lane P’s `guest-menu.ts` wording, in all four guest languages, including the changeOrder and timeFull corrections.
- Keep `customer-menu-place.ts`’s picker and `formatClockTime`, `guest-basket.ts`’s editors, contact fields and Pay, and `collection-navigation.ts`’s numbered links.

## One PR

**28 December, after review.** Check for closure before cancelling. The check includes full times, so it need not wait for a place to be freed. When matching portions exceed the limit, keep as many as fit and show the maximum (watcher, 04:09).

**28 December, 03:29.** The watcher replaced step 2 and its retry test below. Include the saved dishes on the eligible order page. Before asking the box to cancel, save them in the tab with the Change request ID and amount paid. The cancellation returns the order alone. Retry with the same ID after a lost reply. Keep the dishes through a busy answer or closure. Check one refund, the warning when prices change, missing choices, the notice across menus and clearing the whole unchanged basket after payment even with a sold-out dish. The revised estimates below exclude moved lines.

1. Offer Change only for a saved basket while cancellation is allowed, ordering is open, the full payment is refundable and staff have cancelled no dish. Exclude Now. Show the amount paid and read the terms aloud with the question via `aria-describedby`. Recheck eligibility in the cancel transaction, rolling back if ordering is closed or paused after freeing the place. Leave Cancel unchanged, including for orders placed before baskets were saved.
2. Give Change its own request ID. Return the saved basket on success and on a retry with that ID. Replay a pending Change after timeout or reload before showing a cancelled page. Merge once, even after a lost reply.
3. In `customer-menu-basket.ts` split set picks by course count. Use `savedPicks` and `restoreBasket` to add to the original time’s menu draft. Combine matching counts within limits, keep sets and weights separate, flag omissions and preserve other drafts. Open **Your order** with remembered contact and the unreserved time. Recheck stock, prices and time, show sold-out rows grey and ask again if full or past. Charge in full.

Test first in `collection-send` (saved picks without name or email), `collection-view` (retry returns the same basket with one refund, pause or cutoff cancels nothing, eligibility) and `customer-menu-app` (empty phone storage, emailed link, choices, set, weighed dish, dinner during lunch, lost reply merges once). Keep Cancel’s refund tests. Add a dated note to §5. Lane P checks the screens before owner landing.

## PR description

Design rule change: Put outlined **Change order** with a pencil above **Cancel order**. Hide both during either question. An earlier refund or staff cancellation removes Change only. If eligibility ends, close the question and show the refusal above the remaining buttons.

Design rule change: Explain the full refund and new payment before confirmation. On card refusal keep Call and the attempted action. On pause keep Cancel without Call. After Change show the old numbered link immediately and “Nothing is ordered until you pay.” under the place card until payment.

Design rule change: Use «Cambiar pedido» on the waiting table order too.

```text
Land-check:
product: 240-510
tests: 220-460
files:
- apps/server/src/collection-*.ts
- apps/server/src/customer-menu-public*.ts
- apps/customer-menu/src/collection-*.ts
- apps/customer-menu/src/customer-menu-*.ts
- apps/customer-menu/src/guest-basket*.ts
- apps/customer-menu/src/main.ts
- apps/customer-menu/src/main.css
- packages/shared/src/i18n/guest-menu*.ts
- docs/superpowers/specs/2026-12-22-online-ordering-design.md
- docs/superpowers/plans/2026-12-27-a2521-paid-collection.md
```
