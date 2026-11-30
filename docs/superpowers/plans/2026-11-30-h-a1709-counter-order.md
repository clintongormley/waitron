# Counter order ticket and foot (A1709, 9b.1)

On a till, start or resume a Counter order with the table order's dish rows, Menu sheet and foot.
**Back to Counter** returns to that zone through the existing Keep or Discard prompt. The owner
approved the two design passes on 26 November, as recorded in its Status. The watcher assigned
9b at 18:55 on 30 November and split it into two PRs at 19:03. Claude reviewed this plan and the
watcher cleared it at 19:17.
[Design §§3–4 and 8](../specs/2026-11-26-till-handheld-redesign-design.md) ·
[Pass 2, 9b](2026-11-26-till-handheld-redesign-pass-1.md#pass-2-split--plan-for-approval).

- [ ] **Draw the ticket.** In `screens/till-counter-screen.test.ts`, tap a plain dish twice and
  check one compact row at quantity two. Tap the row for quantity, Options and Note. In collect,
  a saved sent dish appears read-only and has no Send. Observe those failures first. Reuse
  `OpenDraftRow` and `draftSlotStyles` in `screens/till-counter-screen.ts` and use the Counter's
  existing remove action for the bin at one. Share compact rows through `widgets/basket.ts`.
  Use `nutritionLines` for sent status and keep `storedLines` as the list used to edit. Share the
  muted sent-row presentation with the table ticket. Serve and Fire stay at tables. The watcher's
  20:39 reply keeps a working chevron for editable portions, preserving each saved portion's id. Reuse
  `addMerging` for Counter's new matching unit dishes, with saved sent rows, weighed dishes and
  set-menu items kept separate. Keep the existing app case that opens the sent unpaid ticket
  through Waiting. Paid orders keep their preview, Hand over, kitchen note and Move to station.
- [ ] **Wire the foot.** In `till-app-boot-and-counter.test.ts`, click **Send 2** on two unsent
  `ticket_then_pay` dishes and observe the existing place request. Prepay opens the guarded Pay
  panel without Send. In `widgets/order-foot.ts` and `widgets/tender-pay.ts`, share one rule for
  whether Pay opens that panel and draw it once. Reuse `check-before-tender`, `place-order`,
  `newOrderItems` and the amount, busy and held states. Pay is teal when it is the main action.
  Keep existing Pay-before-Send where allowed. An empty order shows only the foot for actions.
  A nonempty zero-total order or an already invoiced unpaid order keeps direct tender controls.
  Set-menu orders use the shared Pay panel in both cases, as required by #4275.
  Hold, Full invoice, receipt language, balance and recovery remain available where offered today.
- [ ] **Place and verify.** Keep the menu beside the ticket on a wide till. The watcher's 20:31
  picture review moves the top bar and zone title into this slice, keeps Last added in the phone
  Menu sheet only, and joins the ticket to the foot with Park beside the main actions. Keep dining
  choice above the rows. Keep the separate total
  where Pay can't show it. At phone width reuse `tableMenuSheet` and show that returning to Order
  keeps its basket in `till-counter-screen.layout.test.ts`. Run changed cases, the Counter axe
  suite, `till-table-order-screen.open-row.test.ts`, `till-app-counter-payment-window.test.ts`,
  size and guide guards and Lane H's existing fiscal and menu checks. Update EN/ES table-service
  guides and backlog. Capture 390×844, 844×390, and upright and wide till views in both languages
  and themes against `af`, `d` 2, `g` 3, `m` and `s`. Lane P reads them before the owner decides.

Estimate 275–425 added product lines and 135–205 test lines. Report adds and deletes and take
1.5 times either estimate to the watcher. Keep the app, basket and tender within their current
caps. Extract the Counter mount from `till-app.ts` if that cap requires it. The current Counter Pay
panel landed in #4516. [12c's shared columns](2026-11-30-till-redesign-order-12-wide-order.md)
and 9c/9d's drag and selection have their own scope. Carry over the bar from A1707 if it lands first.
[Handheld entry follows](2026-11-30-h-a1709-handheld-counter.md). Build after watcher clearance.
