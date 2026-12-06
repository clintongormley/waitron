# A1844 · Open placed set menus from their Structure rows

In **Menus → Structure**, use any free part of a placed set menu’s row to open its editor in the
same tab or a new one. The copied address opens the existing editor under **Set menus**. Back
returns to the original Structure view. See the [rollout](2026-12-04-d-a1844-dashboard-item-links.md)
and the [owner’s recorded design](../specs/2026-12-04-items-open-as-links-design.md) §§2, 4 and 6.

- [ ] In `apps/dashboard/src/widgets/menu-structure-table.test.ts`, extend the Price-cell case.
      Check one focusable link to `/set-menus/menu/daily`, no separate name stop, and one open
      event after a short mouse move between press and release. Keep the grip and actions stops.
      In `apps/dashboard/src/screens/menus-screen.set-menu.test.ts`, exercise the named row
      link in the placement case. Assert one history write and that Back restores the open
      section for a nested placement. Check that the navigation guard can keep a dirty draft
      on Structure. Retarget the Remove case to assert the placement row is gone. Keep direct
      entry, unavailable addresses, Select and Move. Run the new link assertions first and
      see them fail because the row activator is a button.
- [ ] In `apps/dashboard/src/widgets/menu-structure-table.ts`, use `rowHref` and `setMenuAddress`.
      Draw the name with `#nameSpan(row)` and reuse `wt-set-menu-open`, which writes through
      the navigation guard. Turn off native link drag on the anchor, per the watcher’s
      5 December 01:12 note. Keep the separate reorder grip, phone link holds, row commands,
      the Select checkbox and no open action in Select. Delete the old `set-menu-link` part
      style and its dead name selector in `apps/dashboard/src/widgets/tree-drag.ts`.
- [ ] Run both changed suites and `apps/dashboard/src/widgets/menu-structure-table.a11y.test.ts`.
      The widget test checks the set-menu row’s tab stops. The accessibility suite checks the
      surrounding tree. In Chromium, use Enter, Ctrl/Cmd-click, middle-click and the context
      menu. Check the target editor, the original tab and the reorder grip. Capture 390 px in
      light and 1440 px in dark, both in English and Spanish. Update `docs/developers/design-system.md`,
      `docs/backlog.md` (including Lane H) and `apps/server/src/guide/{en,es}/products.md`.
      Run the guide guards and the Lane H checks before `finish-branch`.

About 20 production lines and 50–85 test lines, plus the plan and guide updates. Product
and section editors opened inside Structure stay for a later address slice. Other tables and
invoice links stay in the rollout queue. This slice uses the existing Set menus address and editor.
