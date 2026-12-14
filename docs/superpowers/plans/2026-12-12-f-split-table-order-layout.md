# Move Table Order’s pane and bottom-bar layout

Lane F · SPLIT-TILL-APP-REST · PR 53

Till maintainers can find the phone-to-wide pane transitions and the bottom bar’s drawing and
measurement outside `till-table-order-screen.ts`, a cut toward the [24 November small-files
request](../../backlog/till.md#small-files-in-the-till-after-the-device-screens-redesign-split-till-app-rest-lane-f).
Keep the rendered screen, bill selection, history, payment and sending behaviour. The Table Order
screen, Till app and Bill Pay dialog still need further cuts to reach 1,000 lines.

- **Current drawings.** DESIGN.md’s Order screen entry names `b1` frames 1–3, `b3` frames 11–12,
  `b5` and wide `b6` frame 13, approved 9 December, with the quieter order screen spec §1, §2,
  §5, §7 and §10. Use `till/af` 2–3 and `bi` for selection and dragging as that entry directs.
- **Pieces used.** `till-table-order-menu-pane.ts` draws the menu, `table-order-layout.ts` styles it,
  and `table-action-panel-placement.ts` places the panels. Keep `tableOrderFoot` and `paidTableFoot`
  in `table-order-foot-options.ts`, `renderOrderFoot` in `widgets/order-foot.ts`, and the existing
  pay summary, draft dishes, slots and events for the balance, buttons, selection and Undo.

- [ ] **Panes.** Extend the screen’s existing `TableViewScroll` in `table-view-scroll.ts` with the
  pane transitions, initial choice and restore-on-narrow state. Read and set Lit `view` through
  callbacks. Keep the screen’s public `historyPane`, `showHistoryPane` and `keepOrderForBill` and
  the media controller’s registration order. Preserve the cancelable `table-pane` request,
  scroll, focus, action window cancellation order, and selection of a bill while on Order. Keep
  both menu-action writes to the return-to-Order state (`#fromMenu`, `openFloorPartyAction`) and
  the open kitchen-note check. Report the opening Menu before placing panels in `updated` and
  clear the Order top after measuring the bottom bar. Keep private reads live through getters.
- [ ] **Bottom bar.** Move `#orderDock`, `#foot`, measurements and the post-resize row reveal to
  `table-order-dock.ts` and fold in the single caller’s `dockSize` from `table-order-footer-size.ts`.
  Pass live pay and draft helpers by getters so the stable pre-reveal callback exists before
  `#draftDishes` captures it. Keep explicit connect and disconnect calls in their original places,
  including the zero-height event to the former parent. Preserve the order of the draft and sent
  row reveals and the immediate, observed and pre-reveal measurements.
- [ ] **Proof.** Run the Table Order `view-switch`, `menu-sheet`, `order-foot`, `set-menus`,
  `sent-open-reveal`, `open-row` and `kitchen-note` test files plus `till-app-order-dock-messages`
  and `till-app-order-back`. Run the A1981 cases in `till-app-open-table.test.ts` for page addresses.
  Add one `view-switch` case opening a bill or table menu action while wide, then narrowing to
  Order. In a disposable checkout omit that action’s return-to-Order write and expect that case
  to show Menu. Omit the post-resize sent-row reveal and expect “a sent row opened upright is
  brought back above the bar when the handheld turns sideways” to fail. Restore both and rerun.
  Run Till typecheck and `scripts/product-file-size.test.ts`.
- [ ] **Sign-in test repair.** Use the existing `signIn` helper for Luis’s second sign-in in
  `till-app-person-refusal.test.ts`, starting it before answering the held sign-in as at lines
  502–506. It waits through the offers read for the equipment request. Keep every header check.
  Reproduce the missing locale PUT with the offers response held, then rerun the file with the
  readiness wait. Remove the incident in `docs/backlog/ci.md`. Remove the room-picker and wide
  Floor Back incident once #5793 and #5866 are both on main and the fixes cover both waits.
- [ ] **Size and finish.** Estimated lines: screen 2,308 → 2,138, scroll file 152 → 252, dock
  0 → 159, old footer-size file 11 → 0. About 325 added and 247 removed product lines, net +78
  against a limit of 85 (half the screen’s loss). Simplify the wiring if the measured total
  exceeds the limit, then take the smallest cut back to the watcher if it still does. Estimate
  26 test lines added and three removed, with zero test support. Reduce the 2,321 cap by the
  actual screen loss, report every touched file’s before/after size and update both backlog
  summaries. Keep one commit per move and use one Claude run-it whole-branch review.
