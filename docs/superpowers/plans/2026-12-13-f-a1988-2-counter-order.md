# A1988-2 · Use the table order column at the Counter

## Reuse search

Ran `rg` in apps, packages and docs for `order-column`, `counter-ticket`, `parkForPayment`, `sendCounterRound`, `unsentDishLines`, `deferredOffered`, `receipt.language` `formMessage`, `held.label_prompt` and `held.move_to_table`. Reuse the two held-order keys for naming and moving an order. The table assembles its column inside its screen. Extract it once. Keep Counter pricing, the combined check (#5909), Paid printer feedback and A2029 Back. Replace the separate basket layout. Allergy storage and joined printing stay with A1988-1.

## Current design

- [A1988 §4](../specs/2026-12-09-counter-on-the-new-order-column-design.md#4-the-order-screen-on-a-counter) c2, c3/5, c6/11 and [A1984 §§1–5,7,10–11](../specs/2026-12-09-phone-order-screen-quieter-design.md) b1, b2/4, b4/7–9, b6/13–14, approved 9 Dec. Use 10 Dec sheet frost and [current drawings](../../../DESIGN.md#current-drawings).
- [A2037](../specs/2026-12-13-a2037-one-look-per-error-design.md) t-r2 line, approved 13 Dec, supersedes the 10 Dec queue note. Share the table's `RefusalFoot` (widgets/refusal-box). A2037 part 1 owns the change from floating box to red line above buttons on both screens. Lists keep the box.

## Pieces used

- File stems below are in apps/till/src (S = screens, W = widgets) or apps/server/src (box). Reuse S/order-column-styles, table-action-panel-placement, table-menu-sheet, till-table-order-draft-panel and draft-drag. Keep W/order-menu-browser, draft-row, order-foot, order-number, state/new-order-count, shared money-format, S/counter-order-check and W/paid-screen.
- Use packages/ui/src/components/wt-{top-bar,foot-button-bar,row-actions,step-sheet,form-actions}. Reuse i18n/strings keys `action.hold`, `held.discard`, `unsaved.discard`, `table.discount_bill`, `kitchen_note.menu_title`, `waiting.hand_over`, `floor.job_not_sent` and `invoice.full`.

## Pull requests · hours to open, estimated product/test lines added

1. **Share the column and bill sheet** (2h30, 320/30). Move top, scroll area, dock, foot and sheet placement from S/till-table-order-screen to S/order-column, and menu presentation from S/table-bill-controls to S/order-bill-sheet. Keep table behaviour and appearance. Run till-table-order-screen.{order-foot,drafting,table-menu}.test.ts and compare pictures.
2. **Mount the column** (2h45, 280/230). S/counter-order-column mounts S/order-column and supplies only the Counter title, footer and ⋮ menu for S/till-counter-screen. It adds no layout or styles. Replace W/basket counter-ticket mode and basket-styles selectors (about 60 lines removed). Keep today's footer and receipt choice until their moves. S/till-counter-screen.{layout.test,test}.ts checks ⌂ named for the counter, New order then number with only the name shortened, no old bars or chip, 20 dishes, drag, single selection, tap-to-sheet and one shared refusal. Menu left and bottom bar on wide tills only.
3. **Park and leave** (2h45, 240/200). W/tender-pay delegates to W/counter-order-foot. Full Park before Pay amount or Send count, Menu first on phones. Check wide height and ordinary amounts. _(Owner, 20 December 2026, #6562. Amounts on Pay and Refund keep the ordinary button size. On tables and at the Counter, Still to pay and Overpaid use 22 px for both label and amount. Total and Paid stay at 14 px.)_ S/till-counter-placement parks without prompting. Through till-tab-switch and till-leave, ⌂ and Back leave empty baskets directly. New or changed unpaid, unsent baskets use S/counter-leave-sheet (wt-step-sheet) with “Leave this order?”, count, amount, not paid, Park, Discard and Keep ordering. Discard changes restores a park. Other dialogs stay unchanged. till-app-{floor-counter-back,counter-pay-window-back}.test.ts checks these and Pay Back retaining number and answers. Reuse heldOrdersOutsideBasket in state/counter-zone-summaries. Check saved orders return under Parked after lock, sign-out or lost device.
4. **Paid first** (2h40, 200/165). W/counter-waiting replaces the paid preview with S/counter-paid-order using the column read-only. Only Full invoice and Kitchen note where allowed, Handed over only when ready via state/counter-{ready,hand-over}. Extend box till-working-order-routes and working-order-held-read for uncollected paid Counter orders. till-app-counter-payment-window.test.ts checks Preparing, Ready and a fresh sale for extras. Box till-api.counter-round.test.ts checks zone and paid-round refusals.
5. **Paid afterwards** (2h55, 330/260). Extend state/counter-round, S/till-counter-placement, api/orders-api and box till-working-order-routes and working-order-counter. On leave, reuse revision-checked applyLineEdits to keep additions in working_order_lines without sending. Send retained and fresh dishes once. Use unsentDishLines for placed, pay-after Counter orders inside assertBillHasNoUnsent in box bill-unsent alongside the draft check. Test this once in bill-unsent tests for all callers. Box till-api.counter-round.test.ts checks stale saves, no kitchen work, held table courses unaffected and Send replay. till-app-counter-owed.test.ts checks reopening, W/counter-floor-row’s Not sent and W/counter-order-foot’s Pay disabled beside Send, no Park.
6. **Bill actions** (2h50, 260/220). Replace W/bill-note-menu's Counter layout with S/order-bill-sheet via S/counter-bill-actions. Title and amount, Full invoice, Name this order, Kitchen note, Discount the bill, Move to a table, Defer payment (keep deferred_close.title pending A1972 wording), red Discard last. Reuse W/bill-name-dialog, order-kitchen-note, held-orders and S/till-deferred-close. Remove row menus and Pay's duplicate offer. S/till-counter-screen.menu.test.ts and till-app-deferred-close.test.ts check order, permissions, Cancel and finding deferred bills.
7. **Pay and sheets** (2h15, 160/130). Move S/till-receipt-language into new W/pay-receipt-language for W/bill-pay-dialog and W/tender-pay to use without raising either cap. Place W/tender-pay-weighed-dish and custom-item-dialog inside the column. till-app-pay-receipt-language, W/tender-pay-weighed-dish and till-app-counter-custom-item tests check output, placement and Back.
8. **Close without paying** (1h45, 110/105). Only after A1986 1c, reuse its close flow in S/counter-bill-actions for eligible sent orders. S/till-counter-screen.menu and till-app-counter-adjustments tests check eligibility, Cancel and the box-selected outcome.

Keep till-app.ts flat or smaller and all caps. Test changes red then green with `pnpm --filter @waitron/till exec vitest run <files>` (box uses @waitron/server). Two Claude run-it reads for PRs 4–5. Update shared-pieces and design-system in docs/developers, box guide/{en,es}/table-service.md and both backlog entries as affected. Before landing look changes, send Lane P English and Spanish pictures at 390 and 1024 px in both themes including undrawn Pay and sheets, then get owner clearance.

## 2026-12-13 amendment · A2043 Counter order screen

### Reuse search

Searched with `rg` for `orderColumn|counterBack|counterFooter`, `basketBack|counter-pane|beforeunload`,
`park-order|parkForPayment|held.label_prompt|held.move_to_table` and `addMerging|mergeUnitDishes`.
Base `1ee01bd4dd` includes #5953's shared column and bill sheet.

- `W/basket.ts:604` still draws the word Back. `S/till-counter-screen.ts:840` adds the Counter and zone
  line, and `W/till-shell.ts:483` draws the bar by tab. Reuse the shared column and `data-counter-floor`.
- Back from a populated basket goes through `till-tab-switch.ts:145` to the discard prompt in
  `till-app.ts:12884`. The guard indexes the initial entry in place (`packages/ui/src/navigation-guard.ts:72`).
  Reuse Counter pane history and `S/till-counter-placement.ts`'s save. `W/tender-pay-hold.ts` calls
  that same park flow with an optional label. `parkForPayment` saves the collection answer for Pay.
- Fresh plain dishes already merge (`S/till-counter-screen.test.ts:935`). `W/menu-browser.ts:425`
  skips stored lines, including a reopened parked dish. Extend eligibility and reuse the table's
  `addMerging` and `packages/shared/src/draft-merge.ts`.

### Current design

- A1988 §3–4 `c1`, `c2`, `c3` frame 5 and `c6` frame 11, and A1984 §1, §4 and §10 `b1`, `b4`
  frames 7–9 and `b6` frames 13–14, approved 9 Dec. A2037's order refusal `t-r2` was approved 13 Dec
  and belongs to lane B's part 1. The owner's A2043 decisions on 13 Dec replace Park, the leave
  sheet, the wide order bottom bar and parked names. [Current drawings](../../../DESIGN.md#current-drawings)
  · [A2043](../../backlog/till.md#a2043-the-counter-and-the-zones-on-a-phone)

### Pieces used

- Heading and number use `S/order-column.ts` (`wt-top-bar`) and `W/order-number.ts`. Menu and dishes
  use `W/order-menu-browser.ts` and `W/draft-row.ts`. The foot uses `W/order-foot.ts`
  (`wt-foot-button-bar`) and `W/refusal-box.ts` with the existing money and quantity formats.
- Bill actions use `S/order-bill-sheet.ts` and `W/bill-name-dialog.ts`. The list uses
  `W/floor-bar.ts`, `W/till-shell-menus.ts` and `W/counter-floor-row.ts`.

### Revised cuts · estimated product/test lines added or changed

**One line per dish** (1h45, 70/100) comes before PR 2. In `W/order-menu-browser.ts` and
`W/menu-browser.ts`, extend matching to saved, editable unsent rows. Use the existing portion save
in `state/counter-portion-rows.ts`. Keep sent and unread rows out of matching. Use the table's
distinctions for variants, options, extras, notes, measured dishes, set menus and split rows.
Check fresh and reopened baskets, different answers and sent lines in `S/till-counter-screen.test.ts`.
Check a repeat tap after backing out of Pay in `till-app-counter-pay-window-back.test.ts`.

2. **Mount the column** (2h45, 230/180). `S/counter-order-column.ts` only mounts
   `S/order-column` and supplies title, footer and ⋮. In `S/till-counter-screen.ts` and `W/till-shell.ts`,
   show the counter-named house and New order or number on one line. Remove the Counter and zone
   subtitle. Keep the wide menu on the left.
   Put the zone name and ☰ on the list only. On a wide till the house also reaches sign-in, lock and the logo on that list.
   `S/till-counter-screen.layout.test.ts` and `till-app-counter-back-link.test.ts` cover the
   heading and bar at 390 and 1024 px.
   The watcher split PR 2 on 14 December at 01:25. Mount the shared column directly in the
   Counter screen. Use the shared refusal above the controls. Keep the existing dish and dining
   actions. Offer Transfers in ⋮ for an eligible bill only and leave incoming transfers on the list
   (owner, 14 December 00:53, “Transfer in the order's ⋮ (Recommended)”).
2b. **Dish controls** (3h, about 230 product and 210 test lines). Before automatic parking,
   remove the service and printer lines, dining control and empty basket message under §4.1.
   Keep the dining question in the combined check. Reuse the table's draft panel, drag grips,
   single selection and dish sheet in the Counter screen and basket. Check a grip drag, a tap
   opening the sheet and one selected dish in `S/till-counter-screen.test.ts`. Preserve the dining
   switch and locked-order cases in `till-app-dining.test.ts` through the combined check.
3. **Park on leaving** (2h55, 230/230). Route the house and Back from the order to one leave action in
   `till-tab-switch.ts`, `till-navigation.ts` and `S/till-counter-placement.ts`, wired in `till-app.ts`.
   Seed a same-document list entry for a first-page order before editing. Back closes Pay or a
   child window first. Empty goes straight to the same list. Unpaid and unsent saves once before
   leaving, with the basket intact on refusal. Drop the leave sheet and the `W/tender-pay.ts` Park
   button with its `W/tender-pay-hold.ts` name window. Leave saves pass through
   the existing collection answer in `store.label` on create, update and replay. Omitting it clears
   the answer (`working-order-held-write.ts:242`). Keep Pay and Send's collection check and its save.
   Hide the name on parked rows in `state/counter-zone-summaries.ts` and `W/held-orders.ts`.
   Keep part-paid bills listed and on their existing payment path. PR 5 handles additions to sent orders.
   Skip the leave and naming questions. Keep required rate, late-send, approval, changed-dish and
   invoice checks and menu refresh in the existing save flow. Cancellation or refusal stays on the
   order. Other exits keep their existing discard prompt.
   `till-app-floor-counter-back.test.ts` and `till-app-counter-pay-window-back.test.ts` cover house,
   real browser Back from a first-page order, empty leave, refused save and Pay Back then house
   and reopen with the collection answer intact. Assert one save and no kitchen or tender request.
   Check unnamed parked rows and part-paid visibility in `S/till-counter-floor.test.ts`.
   Keep `till-app.ts` flat or smaller.
6. **Bill actions** (2h50, 240/210). Keep Discard last in `S/counter-bill-actions.ts`'s shared bill sheet.
   Show **Name this order** only on an unsent order with a collection name from Pay or Send.
   Reuse `W/bill-name-dialog.ts` and the existing save to correct a typo. The check skips a
   nonblank name (`state/counter-round.ts:188`). Leave the box unchanged.
   Reuse `held.move_to_table`. In `S/till-counter-screen.menu.test.ts` check correction, the absent
   row on unnamed and sent orders, and Discard.
   `till-app-deferred-close.test.ts` still covers Defer payment.

PR 5 keeps its refusal inside `assertBillHasNoUnsent`. PR 7 keeps `W/pay-receipt-language.ts`.
Update both table-service guides, `shared-pieces.md` and `design-system.md` with the affected cuts.
The PRs' `Design rule change:` lines record that wide Counter orders lose the bar while wide table
orders keep it, and leaving a reopened park saves edits without offering Discard changes.

Design rule change: In PR 3 remove the full-size Park button before Pay or Send from the Counter
footer in DESIGN.md. The house and Back park an unpaid, unsent basket automatically.

## PR 7 · Sent Counter orders and parked amounts · 20 December 2026

The watcher combined steps 7 and 8 at 20:53 in Lane F. Keep the existing receipt choice,
Custom item and weighing controls. Use the shared amount keypad on parked orders opened
in Pay and the existing Close without paying screen for sent orders.

Land-check:
product: 120-210
tests: 90-200
files:
- apps/server/src/guide/ca/table-service.md
- apps/server/src/guide/ca-ES-valencia/table-service.md
- apps/server/src/guide/en/table-service.md
- apps/server/src/guide/es/table-service.md
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/corrections-gl.ts
- apps/till/src/i18n/strings/corrections.ts
- apps/till/src/screens/close-without-paying.ts
- apps/till/src/screens/counter-bill-actions.ts
- apps/till/src/screens/found-bill-opening.ts
- apps/till/src/screens/till-counter-screen.ts
- apps/till/src/state/table-pay-quote.ts
- apps/till/src/till-app-counter-payment-window.test.ts
- apps/till/src/till-app-handheld-pay.test.ts
- apps/till/src/till-app.ts
- apps/till/src/till-pay-views.ts
- apps/till/src/till-screen-bodies.ts
- apps/till/src/widgets/basket.ts
- apps/till/src/widgets/bill-pay-dialog.ts
- apps/till/src/widgets/bill-pay-entry.ts
- apps/till/src/widgets/bill-pay-form.ts
- docs/backlog.md
- docs/backlog/till.md
- docs/superpowers/plans/2026-12-13-f-a1988-2-counter-order.md
