# A1988-2 PR 5 · Leave a sent Counter order and send the additions later

## Reuse search

Searched `apps/{till,server}/src` at `e5ea687fcb` with `rg` for `sendCounterRound|hasCounterAdditions|applyLineEdits|unsentDishLines|assertBillHasNoUnsent` and `basketBack|payUnavailable|counterFloorRow`.

- Extend rounds, which currently reject stored IDs. Replacing the whole basket risks removing sent dishes. Table drafts belong to individuals.
- Keep `order-state-counts.ts` and `state/counter-ready.ts`. Unsent dishes already rule out Ready.

## Current design

- [PR 5](2026-12-13-f-a1988-2-counter-order.md) · [A1988 §4.2](../specs/2026-12-09-counter-on-the-new-order-column-design.md#42-the-footer) c1, c2, c3/5, c6/11 and [A1984 §2](../specs/2026-12-09-phone-order-screen-quieter-design.md) b1/2, b6/13, approved 9 Dec 2026 per [Current drawings](../../../DESIGN.md#current-drawings).
- Keep the shared refusal above the buttons (A2037 t-r2 line), no Park or bottom bar (A2043), both 13 Dec. Leave paid orders, parked bills, ⋮ and Transfers alone.

## Pieces used

File stems under `apps/till/src` (S = screens, W = widgets) or `apps/server/src` (box) end in `.ts`.

- Keep S/order-column, W/order-menu-browser, W/draft-row, W/draft-dish-sheet and W/counter-basket-rows for the heading, menu and dishes.
- Use W/order-foot via W/tender-pay, W/refusal-box, state/new-order-count and W/counter-floor-row’s money and time formats. Reuse `floor.job_not_sent` from i18n/strings.

## One PR · 2h55 · about 370 product and 280 test lines

On a Counter paid afterwards (`ticket_then_pay`), staff can leave additions on the same unpaid order without telling the kitchen until they press **Send**.

1. In api/orders-api and box till-working-order-routes and working-order-counter extend `POST /api/working-orders/:id/rounds` with `saveOnly`. Include it in retry matching. Keep eligibility and revision checks. Inside `withSentOrderOpen` reuse working-order-held-write’s matching only against this order’s `unsentDishLines`. Reject duplicate, foreign or sent IDs. Save the complete unsent selection in `working_order_lines` via `applyLineEdits` with `newWork: "none"`. Empty save removes the last addition. On Send recheck availability and late dishes, then `fireLines` once for saved and fresh together. Advance the revision on edits or Send. Both leave the order `placed`.
2. In box bill-unsent keep the draft check in `assertBillHasNoUnsent`. Also raise `bill.unsent_dishes` when `sentUnpaidCounterOrder` and `unsentDishLines` identify pending additions.
3. In till-tab-switch, till-navigation and S/till-counter-placement handle ⌂ and browser Back from `/collect/:id` after child windows close. Save changes once before leaving, refresh Waiting on success and retain edits on refusal. Save final removals before Pay.
4. In state/counter-round select fresh dishes and saved rows with no send stamp or kitchen ticket. Share that selection across routing, Send, counting and payment checks in till-app, S/counter-order-check, S/till-counter-screen and W/basket. Keep sent and unread rows locked. Reuse state/counter-portion-rows for allergy and portion IDs. Keep capped files flat.
5. W/counter-waiting passes `counts.unsent` to W/counter-floor-row for **Not sent** in Preparing. W/tender-pay sets `payUnavailable` beside **Send n**. Menu stays phone-only.

## Focused tests · run each red then green

- Box `till-api.counter-round.test.ts` — “Save leaves tickets unchanged and refuses stale or sent lines”, “Retry sends saved and mixed rounds once”. `bill-unsent.test.ts` — “Additions block payment until sent or removed”, with a payable held table course as control.
- `till-app-counter-owed.test.ts` — “House and Back retain additions from Preparing and Ready”, including refusal, Not sent, reopen and no Park. `till-app-counter-payment-window.test.ts` — “Grey Pay explains why without taking payment”, then Send restores Pay.

Update box `guide/{en,es}/table-service.md` and `docs/{backlog,backlog/till,developers/shared-pieces,developers/design-system}.md`. Check English and Spanish at 390 and 1024 px in both themes for lane P and the owner.
