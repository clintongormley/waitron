# Move Table Order’s pane and bottom-bar layout

Lane F · SPLIT-TILL-APP-REST · PR 53

Till maintainers can find the phone-to-wide pane transitions and the bottom bar’s drawing and
measurement outside `till-table-order-screen.ts`. This continues the [24 November small-files
request](../../backlog/till.md#small-files-in-the-till-after-the-device-screens-redesign-split-till-app-rest-lane-f).
The move keeps the selected bill, order, browser history and payment and sending actions in place.

- **Current drawings.** DESIGN.md’s Order screen entry names `b1` frames 1–3, `b3` frames 11–12,
  `b5` and wide `b6` frame 13, approved 9 December, with the quieter order screen spec §1, §2,
  §5, §7 and §10. Use `till/af` 2–3 and `bi` for selection and dragging as that entry directs.
- **Pieces used.** `till-table-order-menu-pane.ts` keeps drawing the menu. `table-view-scroll.ts`
  keeps the scroll calculations. `table-order-layout.ts` keeps the stylesheet and
  `table-action-panel-placement.ts` keeps placing the panels. The existing `tableOrderFoot` and
  `paidTableFoot` in `table-order-foot-options.ts`, `TableOrderPaySummary` and `TableOrderDraftDishes`
  still draw the same controls, balances, selection and Undo. Keep the same host, slots and events.

- [ ] **Panes.** Move the narrow Menu/Order transitions, the initial pane choice and the
  restore-on-narrow state into `table-order-panes.ts`. Let `TableOrderPanes` read and write `wide`
  and the Lit `view` through the screen and one typed options object. Keep `historyPane` and
  `showHistoryPane` as screen delegates. Keep the media controller in its current registration
  order. Forward the resize callback at the same point after drawing. Preserve the cancelable
  `table-pane` request, its read-only notification, the menu scroll position and the distinction
  between a bill picked on Order and a bill opened elsewhere. Keep the order-switch sequence in
  `willUpdate`, including the existing calls that cancel an opening and close the action windows.
- [ ] **Bottom bar.** Move `#orderDock`, `#foot`, the ResizeObserver, the immediate and pre-reveal
  measurements, and the post-resize row reveal into `table-order-dock.ts`. Pass the current pay and
  draft helpers and typed options for the screen’s selection, drag and settled-bill actions. Keep
  the order of the draft and sent-row reveals, writes to the same parent and the zero-height event
  to the former parent on disconnect. Keep the `updated` and connect/disconnect ordering. Reuse
  `dockSize` from `table-order-footer-size.ts` and the existing bottom-bar template pieces.
- [ ] **Proof.** Run the Table Order `view-switch`, `menu-sheet`, `order-foot`, `set-menus` and
  `sent-open-reveal` test files plus `till-app-order-dock-messages.test.ts` before and after. In a
  disposable checkout, drop Order restoration when narrowing and expect the `view-switch` case
  “shows browsing's place in the menu side by side when it widens on Order, and goes back to Order when it narrows again” to fail. Omit the post-resize sent-row reveal
  and expect “a sent row opened upright is brought back above the bar” to fail. Revert each break
  and run the original checks. Run Till typecheck and `scripts/product-file-size.test.ts`.
- [ ] **Sign-in test repair.** Per the watcher’s 12 December 12:29 note, update the second sign-in
  in `till-app-person-refusal.test.ts` to wait for the lock screen to leave before choosing the
  locale. Reuse its current readiness signals and preserve the request-header checks. Reproduce
  the missing locale PUT with the offers response held, then rerun the file with the readiness
  wait. Remove the incident row in `docs/backlog/ci.md`, and the room-picker row once #5866 lands.
- [ ] **Size and finish.** The two moves cover roughly 255 existing lines. Allow about 345 added
  and 270 removed product lines, with a net screen drop of about 195. This pairs the related layout
  moves. The remaining rendering and bill actions have their own distinct boundaries and checks.
  Estimate two added test lines, zero removed, and no new test support. Reduce the screen’s 2,321
  cap by the actual net drop and update both backlog summaries. Keep one commit per move and use
  one Claude run-it whole-branch review. Product sign-in, charging, sending and CSS stay as they are.
