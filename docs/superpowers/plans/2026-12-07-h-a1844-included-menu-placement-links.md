# A1844 · Open an included-menu placement editor from a link

In **Menus → Structure**, use a saved included menu’s **Edit…** link in the current tab or a new
one. The address opens the placement form over the containing menu. Back closes the form and
keeps the Structure draft. **Open [menu name]** still leads to the source menu’s own Structure.
[Owner’s design](../specs/2026-12-04-items-open-as-links-design.md) · [Rollout](2026-12-04-d-a1844-dashboard-item-links.md)

- [ ] Start with failing Chromium checks. In `widgets/menu-structure-table.test.ts`, check Edit’s
  address, a plain click with slight pointer movement, and the separate source link and row toggle.
  In `screens/menus-screen.test.ts`, use two placements of the same source, and open the nested one
  by its copied address after Structure arrives. Check the placement values and focus after Cancel.
  Check a missing address and a live removal with and without a staged Structure draft. A newly
  added placement gets a button until Structure is saved. In `dashboard-app.unsaved-changes.test.ts`,
  stage a Structure change. Back closes an untouched form without a question and asks about an
  edited form. Keep it once, then Discard closes it and keeps the Structure change.
- [ ] Add `/edit-placement/<member-id>` to the Menus address in `navigation.ts`. Use the placement’s
  saved member ID, so two placements of one source have different links and a saved move can keep
  the address. In `widgets/menu-structure-draft.ts`, find the placement in the saved baseline and
  locate its current parent and node through the owned lists. Skip the contents of included menus.
  The editor uses the current parent list ID with `editFolder` when staging a change.
- [ ] Extend `screens/menu-section-address.ts` to handle the two Structure editors with
  `DialogEntryHistory`. Update `clearStructureAddress`, `withoutEditor`, `rewrite`, `scopes` and the
  screen’s `#checkAddress`. Preserve the section and filter on open, and the editor on a Structure
  rewrite. Keep `edit-section` if both editor words are present. Clear both on leaving Structure.
  For an open form, keep its input while the editable draft still holds the placement. If the
  placement disappears from the draft, clear its address in place and show `menus.include_unavailable`
  in the existing notice slot. Translate it in `i18n/strings.ts` and `i18n/strings/menu-structure.ts`
  for English, Spanish, Catalan and Valencian. Use Structure Retry for a failed read. Narrow an
  editor-only leave question to the active form (`include-folder-form` or `section-form`). Close on
  Back, Cancel and Save. Use the existing row-menu focus return for clicks and copied addresses,
  which already falls back to the nearest visible ancestor or the root.
- [ ] Reuse `structureEditLink` from `widgets/menu-structure-edit-link.ts` for the placement’s Edit
  link in `widgets/menu-structure-table.ts`, with native link drag off and the row’s grip still
  available. Keep the browser’s link menu on touch. Share Edit’s link-or-button markup with owned
  sections. Move the placement’s source-link markup to the same helper if needed for the 1,750-line
  table cap. Keep address logic outside `screens/menus-screen.ts`. Move `#renderIncludeEdit` into
  `widgets/include-folder-form.ts` if needed for the 3,500-line screen cap. The placement swatch is
  display-only. Product editor links are in a later cut.
- [ ] Run the changed Dashboard suites, Structure accessibility, catalogue, size, guide and Lane H
  gates. On Lane H’s own demo, open a placement by middle-click in a new tab and try Back after an
  in-place open. Inspect phone and desktop in English and Spanish, light and dark. Update the
  dashboard design system, the EN/ES Products guides and the A1844 backlog entry. In the guides,
  explain that the editor stages the change for Structure’s Save in that tab.

Estimate 160–230 product lines and 140–210 test lines changed, plus guides and backlog.
