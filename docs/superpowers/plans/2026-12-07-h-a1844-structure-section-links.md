# A1844 · Open a menu’s own section editor from a link

In **Menus → Structure**, open **Edit** or the section’s swatch in the current tab or a new
one. A copied address opens the same section form over Structure. Back closes the form.
The section row still expands and collapses its contents, and its grip still reorders it.
[Owner’s design](../specs/2026-12-04-items-open-as-links-design.md) · [Rollout](2026-12-04-d-a1844-dashboard-item-links.md)

- [ ] Start with failing Chromium checks. In `apps/dashboard/src/widgets/menu-structure-table.test.ts`,
  cover the existing Edit and swatch actions on a nested owned section. Assert the exact `href`, a
  click with slight mouse movement, and the original expand and reorder controls. In
  `apps/dashboard/src/screens/menus-screen.test.ts`, use Lunch’s `m-fav/m-fav-drinks` to check direct
  entry after the Structure read, one history push from Edit, Back and Forward, and Cancel from a
  copied address. Check that a missing or included placement keeps Structure open with one notice.
  In `apps/dashboard/src/dashboard-app.unsaved-changes.test.ts`, hold a staged Structure change,
  open Edit, type in the form, and use Back. Keep editing and discard must both preserve the staged
  Structure change. Section Save stages its edit and also returns to Structure without a prompt.
- [ ] In `apps/dashboard/src/navigation.ts` and `apps/dashboard/src/screens/menus-screen.ts`, add
  `edit-section` to the Structure address, e.g. `/menus/menu/menu-lunch/view/structure/edit-section/m-fav%2Fm-fav-drinks`.
  Encode the placement path with `encodePathSegment` and keep the existing selected `section` and
  clashes filter. Resolve the whole placement after the draft tree loads using `trailOf` and the
  existing section details. Apply the current owned-section checks along the trail. Clear only the
  editor field and show a one-line English and Spanish refusal in `apps/dashboard/src/i18n/strings.ts`
  if a successful read finds no editable placement. Leave a failed read to the existing Retry.
- [ ] In `apps/dashboard/src/widgets/menu-structure-table.ts`, give the existing Edit and swatch
  anchors that address. Use their existing event for a plain in-app click via `leftToBrowser`, and
  disable browser link dragging on those anchors. The section toggle and grip retain their own actions.
  Use the existing `UrlStateController`, `NavigationGuard` and section form. Follow
  `products-editor-history.ts` for an entry this screen pushed versus a copied address. In
  `apps/dashboard/src/dashboard-app.ts`, follow `venue-departments-shell.ts`’s `navigationScopes`
  pattern for the same Structure address with only its section editor field changed. Ask about only
  the form’s draft on that transition. Leave other navigation on the existing guard. Keep the
  form’s save, cancel and focus return paths.
- [ ] Run the changed suites and the Structure table accessibility suite. In Chromium, try opening
  the Edit link in a new tab and closing it there, and take 390 px and 1440 px pictures in English
  and Spanish across light and dark. Update the design system, A1844’s backlog line, and both
  `apps/server/src/guide/{en,es}/products.md` guides. Run the guide and Lane H checks, then finish the branch.

Estimate 170–240 changed product lines and 160–230 test lines, plus the guide and backlog edits.
Product editors and the form for an included menu placement have their own later cuts.
