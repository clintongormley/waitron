# A1844 · Open placed set menus from their Structure rows

In **Menus → Structure**, use any free part of a placed set menu’s row to open its editor in the
same tab or a new one. The copied address opens the existing editor under **Set menus**. Back
returns to the original Structure view after a same-tab click. This is the remaining existing-address
case in the [rollout](2026-12-04-d-a1844-dashboard-item-links.md) for a set menu placed in a full menu.
See the [owner’s recorded design](../specs/2026-12-04-items-open-as-links-design.md) §§2, 4 and 6.

- [ ] In `apps/dashboard/src/widgets/menu-structure-table.test.ts`, extend the existing Price-cell
      case to check that the row carries `/set-menus/menu/daily` in one named link and that a
      short mouse movement between press and release opens it once. In
      `apps/dashboard/src/screens/menus-screen.set-menu.test.ts`, use the row link in the existing
      placement case, check one history write, and check Back restores Structure. Keep the
      direct-address, unavailable-item, Select, Move and Remove cases. Run the new link
      assertions first and see them fail because the row activator is a button.
- [ ] In `apps/dashboard/src/widgets/menu-structure-table.ts`, give the clickable set-menu rows
      `rowHref` via `setMenuAddress`. Draw the name as text and let `rowClick` send the existing
      `wt-set-menu-open`, which already writes through the navigation guard. Outside the grip,
      the row link has native link drag off, per the watcher’s 5 December 01:12 note. Leave
      phone link holds available. In Select mode the row continues to display its checkbox
      without an open action. The grip and row-menu commands keep their own targets.
- [ ] Run both changed suites and `apps/dashboard/src/widgets/menu-structure-table.a11y.test.ts`.
      In Chromium, open a linked row with Enter, Ctrl/Cmd-click, middle-click and the context
      menu. Check the target editor, the original tab and the reorder grip. Capture 390 and
      1440 px in English and Spanish in both themes. Update `docs/developers/design-system.md`,
      `docs/backlog.md` and `apps/server/src/guide/{en,es}/products.md`. Run the guide guards
      and the Lane H checks before `finish-branch`.

About 15–35 production lines and 35–65 test lines, plus the plan and guide updates. Product
and section editors in Structure stay for a later address slice. Other tables and invoice links
stay in the rollout queue. This slice uses the existing Set menus address and editor throughout.
