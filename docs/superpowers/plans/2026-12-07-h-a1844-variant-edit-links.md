# A1844 · Open a saved variant’s Edit form from a link

From the product editor in **Products** or **Menus → Structure**, open a saved variant’s row
or **Edit** in another tab. The same product editor opens with the small variant form on top.
A plain click edits the variant in place and Back closes the form. Saving the form stages changes
in the product until you save the product. [Owner’s design §§1–5](../specs/2026-12-04-items-open-as-links-design.md)

- [ ] Start with failing Chromium checks. In `widgets/variant-table.test.ts`, check both link
  destinations, native modified and middle clicks, a click after slight movement, the draft-only
  button and `via` for row and menu. Keep the existing grip, Available and focus checks. In
  `screens/products-screen.test.ts`, check copied entry, one push, Back and Forward, and clearing
  both words when the parent closes. In `screens/menus-screen.product-editor.unsaved.test.ts`,
  check direct entry through the Structure rewrite and clearing only a missing child. In
  `dashboard-app.unsaved-changes.test.ts`, opening and Forward work with a dirty parent.
  Back from the dirty child asks about that form alone. Keep leaves it open and Discard closes
  it while retaining staged product and Structure changes. Explicit Cancel discards only the variant
  draft without a question, as #2690 requires.
- [ ] Register `/edit-variant/<variant-id>` under both parent addresses in `navigation.ts`.
  Resolve the stable ID against that product’s saved, active variants after its authorized read.
  Keep category, menu, section, filter and the parent’s image field. The `screens/product-variant-address.ts`
  helper uses `DialogEntryHistory` for child links, pushes and closure. Handle the child before the
  same-parent early returns in `screens/products-screen.ts` and
  `widgets/menu-structure-product-editor.ts`. `products-editor-history.ts` clears the child in its
  parent push, replacement and close. In `menu-section-address.ts`, carry the child in `structurePath`
  and `fields`, put it in `clearEditors` outside `editorKeys`, and clear it with the parent.
  A missing parent keeps the existing refusal. An orphan or missing child clears only its own word.
- [ ] For child-only movement, `MenuStructureAddress.scopes()` and `ProductsScreen.navigationScopes()`
  return the open `dashboard-variant-form`, or an empty list when opening it. Keep the existing scopes
  for parent changes. Ask the current screen in `dashboard-app.ts`’s existing scope choice. If the
  formatted change exceeds its three spare lines, move the screen lookup into the new address file.
  `menus-screen.ts` already delegates to both controllers. Pass child state through
  `widgets/product-editor-dialog.ts` to `widgets/product-editor.ts`. Reuse `openVariant`, focus return
  and `variant-form.ts`. Clear the address in place for copied Cancel or Save, or go Back for a step
  opened here. Save commits the child scope before closing. A missing child leaves one notice in the
  product editor near Variants, from `editor.variant_unavailable` in both halves of `i18n/strings.ts`.
- [ ] Use `rowActivate` and `structureEditLink` in `widgets/variant-table.ts`. Turn native link drag
  off on both anchors and keep the grip and phone link menu. Keep a busy anchor in place with
  `aria-disabled` and prevent click and middle-click. Give `rowActivate` the same optional disabled
  state in `packages/ui/src/row-activate.ts`; test it once in `row-activate.test.ts`. Keep buttons for
  Add and draft-only rows. The separate **Open** action and Extras and options stay queued.
- [ ] Run the changed suites, `variant-table.a11y.test.ts`, the variant focus matrix, file-size, guide
  and Lane H checks. Try a new tab and Back on the demo. Capture English and Spanish, light and
  dark, on phone and desktop. Update the Products guides, design-system paragraph and A1844 backlog.

Estimate 190–275 production lines and 160–240 test lines changed, plus guides and backlog.
