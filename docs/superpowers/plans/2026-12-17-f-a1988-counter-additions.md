# A1988-2 PR 5 · Leave a sent Counter order and send the additions later

## Reuse search

Searched `apps/{till,server}/src` at `e5ea687fcb` with `rg` for `sendCounterRound|hasCounterAdditions|applyLineEdits|unsentDishLines|assertBillHasNoUnsent` and `basketBack|payUnavailable|counterFloorRow`.

- Extend rounds, which currently reject stored IDs. Replacing the whole basket risks removing sent dishes. Table drafts require an open party (order-drafts.ts:428). A sent Counter order has none.
- Keep `order-state-counts.ts` and `state/counter-ready.ts`. Unsent dishes already rule out Ready.

## Current design

- [PR 5](2026-12-13-f-a1988-2-counter-order.md) · [A1988 §4.2](../specs/2026-12-09-counter-on-the-new-order-column-design.md#42-the-footer) c1, c2, c3/5, c6/11 and [A1984 §2](../specs/2026-12-09-phone-order-screen-quieter-design.md) b1/2, b6/13, dated 9 Dec 2026 in [Current drawings](../../../DESIGN.md#current-drawings).
- Keep the shared refusal above the buttons (A2037 t-r2 line), no Park or bottom bar (A2043), both 13 Dec. Leave paid orders, parked bills, ⋮ and Transfers alone.

- All zones uses 2026-12-16-order-first o1 frames 1 and 2, A2084 §§3–4, decided 16 Dec.

## Pieces used

File stems under `apps/till/src` (S = screens, W = widgets) or `apps/server/src` (box) end in `.ts`.

- Keep S/order-column, W/order-menu-browser, W/draft-row, W/draft-dish-sheet and W/counter-basket-rows for the heading, menu and dishes.
- Use W/order-foot via W/tender-pay, W/refusal-box, state/new-order-count and W/counter-floor-row’s money and time formats. Use the table’s `refusals.sayUnsent` from S/till-table-order-pay-summary for grey Pay.

## Two PRs · 2h55 each at most · about 410 product and 330 test lines

On a Counter paid afterwards (`ticket_then_pay`), staff can leave additions on the same unpaid order without telling the kitchen until they press **Send**.

### 5a · Box · two Claude reviews, owner lands after green CI

1. In box till-working-order-routes and working-order-counter extend `POST /api/working-orders/:id/rounds` with `saveOnly`. Include it in retry matching. Keep eligibility and revision checks. Use parked-save checks for late dishes and closed kitchens on leave. Inside `withSentOrderOpen` reuse working-order-held-write’s matching only against this order’s `unsentDishLines`. Reject duplicate, foreign or sent IDs. Save the complete unsent selection in `working_order_lines` via `applyLineEdits` with `newWork: "none"`. Empty save removes the last addition. On Send recheck availability and late dishes, then `fireLines` once for saved and fresh together. Advance the revision on edits or Send. Both return the order to `placed`. After Send or final removal, call `issueIfFullyPaid` and answer `settled` if it issues a receipt (watcher, 17 Dec 14:32). Check discount replacement, unpaid Send and retry in `bill-discounts-api.test.ts`.
2. In box bill-unsent keep the draft check in `assertBillHasNoUnsent`. Share its yes/no check with bill-payment-settlement and reopened-bill-settle where they read drafts, preserving money already moved. Include `sentUnpaidCounterOrder` with `unsentDishLines`. Keep the refusal in `assertBillHasNoUnsent`. Check before Pay for items opens the sent order (pay-for-items).
   Keep Close without paying and Move to table as they are. Check what happens to saved dishes in both.

**Clock amendment, 17 Dec 22:46.** The owner asked for the shared time rules at 22:44.
The watcher cleared keeping the kitchen send while the clock holds. Roll back only issuance on
`clock.unconfirmed`. Wake the existing payment pass on confirmation. At startup and on later passes,
retry placed Counter bills with received payments and no invoice through `issueHeldBill`.
Check one kitchen ticket, one payment and one invoice across the retries in `bill-unsent.test.ts`.

### 5b · Till · lane F lands after lane P reviews the pictures

Extend api/orders-api with saveOnly. Include every remaining addition on Save and Send. Keep the shared unsent refusal for Pay later in the ⋮ work (§4.4).
3. In till-tab-switch, till-navigation and S/till-counter-placement handle ⌂ and browser Back from `/collect/:id` after child windows close. Save changes once before leaving, refresh Waiting on success and retain edits on refusal. Save final removals before Pay.
4. In state/counter-round select fresh dishes and saved rows with no send stamp or kitchen ticket. Share that selection across routing, Send, counting and payment checks in till-app, S/counter-order-check, S/till-counter-screen and W/basket. Keep sent and unread rows locked. Reuse state/counter-portion-rows for allergy and portion IDs. Keep capped files flat.
5. W/counter-waiting and S/floor-overview (All zones) pass `counts.unsent` to W/counter-floor-row for **not sent** in Preparing. W/tender-pay sets `payUnavailable` beside **Send n**. Menu stays phone-only.
   **Design rule change:** In Preparing, put lower-case “not sent” after “not paid” before the time or late label. Use i18n/strings and the row’s existing whole-label wrap, shortening dishes first.

## Focused tests · run each red then green

- Box `till-api.counter-round.test.ts` — “Save leaves tickets unchanged and refuses stale or sent lines”, “Retry sends saved and mixed rounds once”. `bill-unsent.test.ts` — “Additions block payment until sent or removed”, with a payable held table course as control. Check a fully covered bill waits to issue. In `pay-for-items.sent`, `close-without-paying-counter` and `till-api.move-bill` (.test.ts), check refusal before splitting, closing with additions and moving them to a table respectively. Test the shared check once and give each caller a case only for a distinct outcome.
- `till-app-counter-owed.test.ts` — “House and Back retain additions from Preparing and Ready”, including refusal, Not sent, reopen and no Park. `till-app-counter-payment-window.test.ts` — “Grey Pay explains why without taking payment”, then Send restores Pay.

Update the backlog in both PRs. In 5b update box `guide/{en,es}/table-service.md` and `docs/{backlog,backlog/till,developers/shared-pieces,developers/design-system}.md`. Check English and Spanish at 390 and 1024 px in both themes for lane P and the owner.

**5b amendment, watcher 17 Dec 15:41.** Show the returned invoice on the existing result screen for delivery. When saved additions exist, send explicit `saveOnly: false` on Send and refuse an omitted flag in the box route. In `till-api.counter-round.test.ts` check that an older till sending only fresh dishes without the flag leaves saved rows intact. Check the result screen after settlement in the till payment window tests.
