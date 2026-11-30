# Counter order ticket and handheld entry (A1709, 9b)

On a till, phone or tablet, choose an allowed Counter zone, open **New order** or resume an open
order, and use the same dish rows and order foot as at a table. **Back to Counter** returns to that
zone and offers to keep or discard an unfinished order. The owner approved the design’s first two
passes on 26 November. The watcher assigned 9b to Lane H on 30 November at 18:55.
[Design §§3–4, 8 and 9.8](../specs/2026-11-26-till-handheld-redesign-design.md) ·
[9b and its prerequisites](2026-11-26-till-handheld-redesign-pass-1.md#pass-2-split--plan-for-approval).

- [ ] **Share the order view.** Start with failing browser cases in `till-counter-screen.test.ts`
  and `till-counter-screen.layout.test.ts`. A new dish has the table ticket’s compact row and opens
  quantity, Options and Note on tap. A reopened sent dish stays separate from new rows. At phone
  width, **Menu** opens the browsing sheet and **Order** returns with the same basket. The foot
  shows the payable amount and counts only dishes Send will send. Prepay has Pay and sends through
  the existing payment flow. An unpaid sent order keeps its outstanding amount and payment path.
- [ ] In `screens/till-counter-screen.ts` and `screens/till-table-order-screen.ts`, extract the
  ticket rendering they share into `screens/order-ticket.ts`. Reuse `till-basket` compact rows,
  the table’s opened-row controls and sent-row presentation, `tableMenuSheet`, and `renderOrderFoot`.
  Keep Counter’s existing store and use its saved line status for sent rows. Extract the Counter
  and table mount bindings from `till-app.ts` into `screens/order-mount.ts` with typed inputs from
  each caller. Keep Counter’s selected zone, totals, dining choice and existing Hold, receipt,
  handover and recovery paths. Connect the foot to the existing guarded Pay and Send entry points
  in `widgets/tender-pay.ts` and `till-app.ts`, using `newOrderItems` for the count. Preserve the
  existing wide till’s menu access. Use A1707’s bar if it is on main when building, preserving one
  Counter title with the zone name. Wide columns belong to 12c, selection and drag to 9c/9d, and
  Pay panel changes to 15b. This slice uses the existing server routes and payment rules.
- [ ] **Open Counter on permitted handhelds.** First fail tests in `state/device-zones.test.ts`
  for selected table and Counter zones and in `till-app-device-zones.test.ts` for phone and tablet.
  Pick an allowed counter from the real chooser, open its queue and New order, and return to that
  queue. Check a saved Counter start and a denied restored Counter route with no allowed zone.
  Update `state/device-zones.ts`, `built-in-screens.ts`, `widgets/till-shell.ts` and `till-app.ts`.
  Use the same selected profile-zone list to offer and resolve Counter, recheck after the offer
  read, and reuse the Counter floor’s zone-scoped offers and queue reads. A table start still opens
  Floor. Keep current table navigation and device and staff permissions, including after a profile
  switch. In `till-app-boot-and-counter.test.ts`, exercise reopening a parked order, the existing
  Back confirmation and the real Send/Pay handlers through the foot in their respective modes.
- [ ] **Verify.** Run the named files and `till-table-order-screen.open-row.test.ts`,
  `till-app-counter-payment-window.test.ts`, product-size and guide guards, and Lane H’s unchanged
  fiscal and published-menu checks. Update the EN/ES `table-service.md` guides, the design system’s
  fixed screens and the redesign backlog. Capture 390×844, 844×390 and till width in English and
  Spanish, in light and dark, beside the approved order and Counter frames. Obtain Lane P’s read
  and the owner’s picture approval before landing the one PR.

Estimate 350–550 added product lines (including moves), 170–260 added test lines. Move touched code
out of capped files. Report additions and deletions separately. Build after Claude’s review and
watcher clearance.
