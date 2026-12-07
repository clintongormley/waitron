# A1844 · Open an included-menu placement editor from a link

In **Menus → Structure**, use a saved included menu’s **Edit…** link in the current tab or a new
one. The address opens the placement form over the containing menu. Back closes the form and
keeps the Structure draft. **Open [menu name]** still leads to the source menu’s own Structure.
[Owner’s design](../specs/2026-12-04-items-open-as-links-design.md) · [Rollout](2026-12-04-d-a1844-dashboard-item-links.md)

- [ ] Start with failing Chromium checks. In `widgets/menu-structure-table.test.ts`, check Edit’s
  address, a plain click with slight pointer movement, and the separate source link and row toggle.
  In `screens/menus-screen.test.ts`, use two placements of the same source, and open the nested one
  by its copied address after Structure arrives. Check the right placement values, Cancel in that
  tab, and an unavailable placement with a notice. A newly added placement gets an Edit button
  until Structure is saved. In `dashboard-app.unsaved-changes.test.ts`, stage a Structure change,
  edit the placement, and verify that Back asks about the form. Keep it open once, then discard the
  form and keep the staged Structure change. Use the existing placement Save case for staging.
- [ ] Add `/edit-placement/<member-id>` to the Menus address in `navigation.ts`. Use the placement’s
  saved member ID, so two placements of one source have different links and a saved move can keep
  the address. In `widgets/menu-structure-draft.ts`, find the placement in the saved baseline and
  locate its current parent and node through the owned lists. Skip the contents of included menus.
  The editor uses the current parent list ID with `editFolder` when staging a change.
- [ ] Extend `screens/menu-section-address.ts` to handle the two Structure editors with
  `DialogEntryHistory`. Preserve the selected section and price filter when opening or rewriting
  the address. Write one editor at a time and clear both on leaving Structure. In
  `screens/menus-screen.ts`, restore the placement after a successful Structure read and close it
  on Back, Cancel and Save. On a missing placement, clear the editor word in place and use the
  existing notice slot with `menus.include_unavailable` in English, Spanish, Catalan and Valencian.
  Narrow the leave question only for an editor-only change to the same Structure view, using the
  existing placement form’s draft scope. Use the existing Structure Retry for a failed read.
- [ ] Reuse `structureEditLink` from `widgets/menu-structure-edit-link.ts` for the placement’s Edit
  link in `widgets/menu-structure-table.ts`, with native link drag off and the row’s grip still
  available. Share the Edit action’s link-or-button markup with owned sections to keep the table
  under its 1,750-line cap. Keep the screen’s additions within its 3,500-line cap by keeping the
  address and placement lookup outside the screen. The placement swatch is display-only, and the
  product editor links are in a later cut.
- [ ] Run the changed Dashboard suites, Structure accessibility, catalogue, size, guide and Lane H
  gates. On Lane H’s own demo, open a placement by middle-click in a new tab and try Back after an
  in-place open. Inspect phone and desktop in English and Spanish, light and dark. Update the
  dashboard design system, the EN/ES Products guides and the A1844 backlog entry before finishing.

Estimate 160–230 product lines and 140–210 test lines changed, plus guides and backlog.
