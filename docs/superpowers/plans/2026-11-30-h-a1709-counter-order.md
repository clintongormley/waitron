# Counter order ticket and foot (A1709, 9b.1) · PLAN FOR APPROVAL

On a till, open **New order** or return to an order from Counter. Its rows, Menu sheet and foot
use the table order's presentation. **Back to Counter** returns to that zone through the existing
Keep or Discard prompt. The owner approved both passes of the design on 26 November, as recorded
in its Status. The watcher assigned 9b at 18:55 on 30 November and split it into two PRs at 19:03.
[Design §§3–4 and 8](../specs/2026-11-26-till-handheld-redesign-design.md) ·
[Pass 2, 9b](2026-11-26-till-handheld-redesign-pass-1.md#pass-2-split--plan-for-approval).

- [ ] **Draw the ticket.** In `screens/till-counter-screen.test.ts`, add a dish and tap its compact
  row. Check the existing quantity, Options and Note controls. Render a saved Counter order in
  the collect stage. Its rows appear as sent and read-only, with no Send. Confirm both cases fail
  before changing the screen. Keep the existing app test that opens an unpaid sent order from Waiting.
  In `screens/till-counter-screen.ts`, reuse `till-basket` compact rows and extract the common
  opened-row presentation from `screens/till-table-order-screen.ts` where needed. Draw sent rows
  from the saved status in `counterLines`, passed today as `nutritionLines`. Keep its separate
  editing listing and the Counter store. Keep paid waiting orders' preview, Hand over, kitchen
  note and Move to station in their queue. Use `tableMenuSheet` on narrow screens and preserve
  menu state when returning to the ticket. Extract only the Counter mount from `till-app.ts` if
  needed for its 25,250-line cap. Carry A1707's bar into Counter if it lands first.
- [ ] **Wire the foot.** In `till-app-boot-and-counter.test.ts`, click Send on a `ticket_then_pay`
  order with two unsent dishes and check **Send 2** calls the existing place flow. From a
  prepay order, click Pay and check the current guarded Pay flow opens without a separate Send.
  Keep Pay before Send where Counter already permits it. In `widgets/order-foot.ts` and
  `widgets/tender-pay.ts`, share the Pay action with its existing `check-before-tender` guard and
  use the current `place-order` action for Send. Count the dishes it sends with `newOrderItems`.
  Show Pay once, teal when it is the main action, using the existing amount and busy/held states.
  Retain the existing direct tender controls for cases that don't open the payment window,
  including zero total and an already invoiced unpaid order. Keep Hold, receipt, balance and
  recovery controls reachable. Preserve existing Back, parked retrieval and set-menu assertions.
- [ ] **Verify.** In `screens/till-counter-screen.layout.test.ts`, open Menu and return with the
  same basket at phone width. Run the changed cases, `till-counter-screen.a11y.test.ts`,
  `till-table-order-screen.open-row.test.ts`, `till-app-counter-payment-window.test.ts`, size and
  guide guards, and the lane's unchanged fiscal and published-menu checks. Update EN/ES
  `table-service.md` and the redesign backlog. Capture 390×844, 844×390, and upright and wide till
  views in both languages and themes beside `af` (order), `d` 2 (menu), `g` 3 (open row), `m` and
  `s` (till). Lane P reads them before the owner decides on landing.

Estimate 260–420 added product lines including moves and 130–205 added test lines. Report adds and
deletes and take growth beyond 1.5 times the estimate to the watcher. The side-by-side refit is 12c.
Handheld entry follows in [9b.2](2026-11-30-h-a1709-handheld-counter.md). Build after clearance.
