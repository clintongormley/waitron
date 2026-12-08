# A1844 · Restore browser link drag on dashboard rows

Staff can drag the main row link from Device profiles, Devices, Extras, Options, Orders, Card
readers, Printers, Units and Periods to another browser tab. In Units this also applies to the
Products list and the Edit and Products menu links. An ordinary click opens the item in place.
Moving far enough for the browser to start a drag will leave the list open.

## Current design and shared pieces

- **Current design** · The [A1844 links spec](../specs/2026-12-04-items-open-as-links-design.md) §§2, 6 (owner, 4 Dec) governs the gesture. Use the existing layouts in DESIGN.md: Devices `d1`, `m7` and A1851 Q9, Device profiles `list` and A1849 §4, Card readers `r1`–`r7`, `r9`–`r14` and A1854 Q5 (4 Dec). Use Printers `p1` and its spec’s printer list (1 Dec, columns confirmed 5 Dec), Extras and Options `modifiers-look-*` and §3, and Units `units-list`, `units-list-menu`, `units-products` and §§4.1, 4.4 (28 Nov). Use Periods `desktop-2130`, `desktop-1430`, `phone-390-2130` and the Periods headings spec §1 (1 Dec), superseding `p1` for the headings. The 7 Dec phone rows decision governs lists as they adopt it. Orders uses the current screen under DESIGN.md’s undrawn-screens rule (7 Dec). Follow DESIGN.md’s list-row pattern and formats.
- **Pieces used** · Keep `wt-data-table` (`packages/ui/src/components/wt-data-table.ts`) for rows, columns, search, filters, empty and failed-read states. Its `rowHref` uses `rowActivate` and `pinnedRowLink` (`packages/ui/src/row-activate.ts`). The sticky space keeps its existing click and link menu. Keep `wt-row-actions` and `itemEditLink` (`packages/ui/src/item-edit-link.ts`) for the action menu, and Dashboard’s `phoneRow` (`apps/dashboard/src/widgets/phone-row.ts`) where already used.

**8 Dec 2026, #5528:** [The shared table’s `phoneRow` callback](../../developers/shared-pieces.md#layout-and-navigation) draws phone rows.

## Build and verification

- [ ] Start with the existing row-link cases in `apps/dashboard/src/screens/` in `device-profiles-screen.test.ts`, `devices-screen.test.ts`, `modifiers-screen.test.ts`, `orders-screen.test.ts`, `payments-screen.search.test.ts`, `printers-screen.test.ts` and `units-screen.test.ts`, plus `packages/venue-service/src/dashboard/periods-list.test.ts`. Assert `anchor.draggable` for the main links and the two unit menu links. Replace each 12-pixel moved click on these links with an ordinary click, rename the case and keep its destination, focus and history assertions. In Orders, first use a real Chromium drag. Check `text/uri-list` during `dragstart` for the absolute row URL and check that the address stays on the list and the editor stays closed. Observe failures before changing product code.
- [ ] Remove `rowLinkDraggable` overrides in `apps/dashboard/src/screens/` in `device-profiles-list.ts`, `devices-screen.ts`, `modifiers-screen.ts`, `orders-screen.ts`, `payments-screen.ts`, `printers-screen.ts` and both tables in `units-screen.ts`. Remove both `draggable: false` options in `units-address.ts`. Remove the override in `packages/venue-service/src/dashboard/periods-list.ts`. Use the default native anchors. Courses has its own reorder handles in `widgets/course-list.ts`, so keep its existing flags and moved-click test. Menus and Set menus also keep their reorder behaviour. The change needs no new shared code, copy or layout.
- [ ] Run the changed test files, the Courses moved-click test and the shared flat and tree moved-click tests in `wt-data-table.head-and-cells.test.ts`. Run the queue’s unchanged Server Review Focus 1 and 2, Till menu refresh and fiscal write-path and `inmutabilidad` tests. Inspect representative desktop and phone lists in both themes and languages and try a real drag on a demo row. Keep screenshots outside the repository. Use the ordinary push hook and current-head CI before landing.
- [ ] Correct the instructions for `pinnedRowLink` and `rowLinkDraggable` in `docs/developers/design-system.md` to follow §6. Record the restored gesture under A1844 in `docs/backlog.md`. Later address slices, including the invoice question, keep their own work.

Estimate product +0/−11 lines, tests +25–45/−25–45 lines, plus the plan and up to 10 changed lines of guidance and backlog.
