# A1844 · Open a menu’s own section editor from a link

In **Menus → Structure**, open **Edit** or the section’s swatch in the current tab or a new
one. A copied address opens the same section form over Structure. Back closes the form.
The section row still expands and collapses its contents, and its grip still reorders it.
[Owner’s design](../specs/2026-12-04-items-open-as-links-design.md) · [Rollout](2026-12-04-d-a1844-dashboard-item-links.md)

Claude reviewed the plan. The Lane H watcher cleared it at 02:13 on 7 December.
Keep the file caps, put section address handling in its own file, and share the link markup
with the existing product Edit. The dashboard test covers the section form’s leave question
and the Structure draft. The shared history component’s tests cover its history rules.

- [ ] Start with failing Chromium checks. In `apps/dashboard/src/widgets/menu-structure-table.test.ts`,
  cover the Edit and swatch links, their exact `href`, a slight-movement click, busy state, and the
  original toggle and grip. In `apps/dashboard/src/screens/menus-screen.test.ts`, cover a saved
  nested section opened by address after Structure loads, including after a move. Cover Cancel
  from a copied address, a missing or included section, draft-only editing, and a menu or tab change.
  In `apps/dashboard/src/dashboard-app.unsaved-changes.test.ts`, keep a staged Structure change
  through opening Edit and Back with Keep or Discard. Check that Cancel and Save return to
  Structure with the staged change.
- [ ] In `apps/dashboard/src/navigation.ts` and `apps/dashboard/src/screens/menus-screen.ts`, add
  `edit-section` to the Structure address, e.g. `/menus/menu/menu-lunch/view/structure/edit-section/s-drinks`.
  Use the encoded section ID and resolve it with `ownedSections` and current details after the
  draft tree loads. The same address follows the section after a move. Keep the selected `section`,
  clashes filter and existing focus return for the clicked row. Preserve the editor field in
  `#rewriteStructureAddress`. Clear it in `#open`, `#backToList`, `#checkAddress` corrections away
  from Structure, the tab and review switches, and the Set menus transition. A successful read
  with no owned section clears the editor field and shows one localized notice from
  `apps/dashboard/src/i18n/strings.ts`. The existing Retry handles failed reads.
- [ ] In `apps/dashboard/src/widgets/menu-structure-table.ts`, make the Edit and swatch controls
  anchors with `draggable="false"`. Use `aria-disabled` and prevent activation while busy. Keep
  the existing event for plain clicks via `leftToBrowser` and retarget button-only test selectors.
  Use the saved baseline in `apps/dashboard/src/widgets/menu-structure-draft.ts`
  so a section you just added still edits by button until it is saved.
- [ ] Use `DialogEntryHistory(this.#url, "edit-section")` to push and close the form’s entry.
  Preserve the form’s existing Cancel, Save and focus handling. Add `navigationScopes(destination)`
  on Menus and call it in the Menus branch of `apps/dashboard/src/dashboard-app.ts`, following
  `venue-departments-shell.ts`. Only a change to the editor field on the same Structure address
  limits the leave question to the form. The existing guard handles other destinations.
- [ ] Run the changed suites and the Structure table accessibility suite. In Chromium, try opening
  the Edit link in a new tab and closing it there, and take 390 px and 1440 px pictures in English
  and Spanish across light and dark. Update the design system, A1844’s backlog line, and both
  `apps/server/src/guide/{en,es}/products.md` guides. Run the guide and Lane H checks, then finish the branch.

Estimate 200–270 changed product lines and 180–260 test lines, plus the guide and backlog edits.
Product editors and the form for an included menu placement have their own later cuts.
