# A1844 Orders row links

Open an order beside a filtered Orders list, copy its address, or open it in place and use Back to
close it. This batch covers Orders, including its print and email windows. It uses the existing
detail route and read permissions. The other tables and invoice links follow the rollout plan.
[Owner’s words](../specs/2026-12-04-items-open-as-links-design.md) ·
[Decision on #5094](https://github.com/clintongormley/waitron/pull/5094#issuecomment-7407542884) ·
[Rollout plan](2026-12-04-d-a1844-dashboard-item-links.md)

Orders ships on its own because it already has a detail address and needs its own filter and
printing checks. Card readers, Devices, Device profiles and Printers follow in later batches.

The watcher cleared this plan on 5 December at 07:47. The shared helper checks refused or redirected
writes, a reset history session and the history-state fallback. Orders keeps the screen-level
Back and Forward check.

## Build and test

- [ ] Start with failing Chromium checks in `orders-screen.test.ts`. Check one named link to
      `/orders/order/<id>/status/paid/q/gin%20`. Copy the slight-pointer-movement case from
      `modifiers-screen.test.ts`. It must open the detail and push once. Check Back, Forward and
      Escape for a row entry, and Escape removing only `order` for direct entry. Assert focus returns
      to the row after a row entry and to the Orders heading after a direct entry.
- [ ] In `apps/dashboard/src/screens/orders-screen.ts`, supply `rowHref` with the encoded order ID
      and the accepted address’s filter pairs in `dashboardPath` order. Give it a name using
      `orders.view` and the invoice, order number or bill label and time. Set `rowLinkDraggable=false`
      per the watcher’s 5 December 01:12 note. View details uses the same open action. Print / Reprint
      keeps its own action. Flush a pending Table filter before pushing the order address. Leave
      incomplete dates in the fields when only `order` changes. Test both while opening and closing.
- [ ] Extract the pushed-entry bookkeeping in `modifiers-editor-history.ts` into a Dashboard
      `dialog-entry-history.ts` helper keyed by address word. Share the existing accepted push and
      ownership checks between Orders and Extras/Options. Keep each screen’s address correction in
      that screen and leave Products’ history as it is. Orders reads its open ID from
      `UrlStateController`. Escape goes Back for a page-owned entry and replaces the order pair for
      direct or alert entry. Pass the row opener or Orders heading through `order-detail-dialog.ts`
      to `wt-dialog`. Confirm the existing Extras and Options guarded Back, Cancel and Forward cases.
- [ ] Handle a close only from the detail window itself while the address still names its order.
      Keep email dismiss on address change. Also dismiss a printer picker opened by the detail
      when its address changes. Test Cancel in email, Close in the picker and Back with it open.
      Back closes both windows and gives focus to the row link.
      Keep the existing row-menu printing and the detail that can print after its row leaves the list.
- [ ] Forward a current `working_order.not_found` from the detail read to Orders. Clear just
      `order` and show a persistent `wt-notice` above the list, with bilingual
      `orders.detail_unavailable` in `apps/dashboard/src/i18n/strings.ts`. Clear that notice on the
      next detail open. Keep transient errors in the detail. Test the list notice with filters and
      the existing scoped server case.
      [Scoped read](../../../apps/server/src/orders-api.ts#L265) ·
      [Server case](../../../apps/server/src/orders-api.test.ts#L84)

## Checks and guides

Run the changed Dashboard suites and the existing Orders accessibility, detail, printing and
Extras/Options cases. Compare 390 and 1280 px in English and Spanish, light and dark. Try Cmd/Ctrl
and middle-click, Copy link, and Back with the printer picker open.

Update the bilingual `apps/server/src/guide/{en,es}/table-service.md` Orders section, the design
system’s row-link section and A1844 in `docs/backlog.md`. Expect 120–180 production lines,
130–200 test lines and up to 30 documentation lines.
