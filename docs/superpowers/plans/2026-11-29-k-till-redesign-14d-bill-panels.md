# 14d · Bill action panels

From the bill’s ⋮, Full invoice, Name, Comp and unpaid departure open with Back, filling a phone
and covering the order column on a wide till. Print stays one tap. A panel opens if the bill still has unserved dishes.
The watcher assigned this work on 29 November at 01:17. Claude reviews the plan before the watcher clears the build.
[Approved design §§6, 7.4, 7.10–7.11, 8, 12 and 14](../specs/2026-11-26-till-handheld-redesign-design.md) ·
[Pass 1, row D](2026-11-26-till-handheld-redesign-pass-1.md) · [14c](2026-11-28-till-redesign-14c-bill-panels.md).

**Layout.** Measure the approved HTML: i 3’s iconless 52 px rows, h 3’s 56 px header and
52 px foot, q 4’s 12 px gutters and 10 px gaps, and m/s’s wide order placement. Follow §14.1
where the drawings differ. Use tokens and the live column edge. In `apps/till/src/`, follow
`screens/table-action-panel.ts` and `#placeOrderPanels` in `screens/till-table-order-screen.ts`.
Use the shared dialog, panel, top and foot bars. PR 1 adds an unset-by-default inset property to
`packages/ui/src/components/wt-dialog.ts` and checks live property and legacy CSS in
`wt-dialog.test.ts`. Move Finish table, party allergy, guests and party name onto that property
and run their widget tests. PR 2 reuses it from main. Extend `till-app.ts`’s `order-pane-resized` handling
for departure, table invoice and whole-bill Comp. Route invoice and Comp menu entries through
`#fromMenu` and its leave check. Back uses tracked `requestClose("navigation")`. After close,
focus ⋮ or the still-visible Full invoice button from the payment area.

## Three independently usable PRs · about three hours each

Start each slice with a failing browser assertion. Verify why it fails, make it pass and run
the named files with `pnpm --filter @waitron/till exec vitest run`. Widget paths below start
in `apps/till/src/widgets/`.

1. **Name and unpaid departure** (~200 code / 155 test lines). Use `data-order-panel` for
   `bill-name-dialog.ts` and the app-root inset for `unpaid-departure-dialog.ts`. Keep both writes and departure’s approval and issuance. Extend `screens/till-table-order-screen.action-panel-layout.test.ts` for Name and
   `till-app-parties.test.ts` for departure: phone fill, wide inset across resize, visible Back,
   and the existing bill and approval request. Keep the draft checks in `screens/bill-name.unsaved.test.ts`
   and `unpaid-departure-dialog.unsaved.test.ts`.
2. **Full invoice and whole-bill Comp** (~210 code / 160 test lines). Put the current
   `invoice-recipient-dialog.ts` and its save and refusal handling in a panel for the two table
   entries. O17 supplies the shared form later. In `till-app.ts`’s `#renderAdjusting`, pass
   panel mode and inset into `adjustment-dialog.ts` for table `discount` with no line id. Keep
   row and counter paths. #4623 (`bf1bdc219c`) exposes row Comp and guards its existing
   `#compMenu` with the bill revision. It overlaps the order screen. Whoever lands second rebases.
   `till-app-bill-payments.test.ts` checks both invoice entries, bounds and saved choice.
   `till-app-adjustments.test.ts` checks the whole-bill panel and the row target. Run both widget
   unsaved suites. Keep preview, approval, focus and issuance.
   **29 November, 10:39.** The owner chose “Land #4648; K drops its copy (Recommended)”.
   The watcher relayed the decision in Lane K's questions.md. Use the shared Full invoice
   screen already wired to the bill menu in #4648. Keep the reviewed whole-bill Comp panel.
   The existing invoice screen suite verifies the menu entry and placement.
3. **Print** (~130 code / 140 test lines). The watcher decided on 29 November at 01:44
   that Print stays one tap and only the unserved-dishes choice opens with Back. Claude
   recommended one panel after either Print button. The watcher cleared it at 03:49.
   Finish table's unpaid notice stays inline. Follow i 3 for the menu and h 3 for the panel.
   In `screens/till-table-order-screen.ts`, replace the inline unserved list and its scroll-to
   with `screens/table-bill-print-panel.ts`, using the shared dialog, top bar, scrolling body,
   foot bar and live order inset. The existing Print answer owns the panel. Back, Escape and a backdrop tap
   run the same close handler. In `till-app.ts`, decline only if the bill and press in the close
   event still match the answer on screen. Keep any unresolved-print warning inline.
   The panel goes when the answer expires, its last dish is served, or a reply replaces it.
   Return focus to the opener that still exists, or ⋮. Pass an existing Mark served refusal
   into the open panel in both app layouts, following the payment dialog’s `#saidInDialog`.
   Capture Undo on a 390 × 844 phone after Mark served leaves dishes in the list.
   Keep the warned revision, request, replay and issuing sequence.
   `till-app-meal-end.test.ts` checks one-tap success, both entries, Back, Escape and backdrop,
   uncertainty, a Mark served refusal, and a reply arriving after a table reopen.
   Keep the dish and action assertions in `screens/till-table-order-screen.parties.test.ts`.
   Check phone fill and wide inset. Run `screens/till-table-order-screen.table-menu.test.ts`
   for the direct row.

**Scope and release.** Keep routes, filing, reprints, counter invoice and Pay layout.
Update the EN/ES table-service guides and run `guide-content` and `guide-links`. Narrow A1290
in `docs/backlog.md` and `docs/backlog/till.md` as slices land. Close it in the last PR.
Compare with i 3 for menu entry, h 3 for panel layout, q 4 for invoice and m/s for wide
placement at 390 × 844, 820 × 1180 and 1180 × 820 in EN/ES and both themes. Lane P reads
the captures before the watcher shows the owner. Land with recorded owner visual approval
and green current-head CI. Keep captures outside Git.
