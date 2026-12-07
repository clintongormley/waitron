# A1844 · Open a saved variant’s Edit form from a link

From the product editor in **Products** or **Menus → Structure**, open a saved variant’s row
or **Edit** in another tab. The same product editor opens with the small variant form on top.
A plain click edits the variant in place and Back closes the form. Saving the form still stages
its changes in the product. [Owner’s design §§1–5](../specs/2026-12-04-items-open-as-links-design.md)

- [ ] Start with failing Chromium checks. In `widgets/variant-table.test.ts`, check the row and
  menu have the expected address, native modified and middle clicks, a plain click after a small
  pointer move, and a draft-only row’s button. Keep the existing drag grip and Available checks.
  In `widgets/product-editor.variant-focus.test.ts`, keep scroll and focus checks after Cancel
  and Save. In `screens/products-screen.test.ts` and
  `screens/menus-screen.product-editor.unsaved.test.ts`, check copied addresses over their own
  screens, one history push, Back and Forward, and a missing variant over a valid parent. In
  `dashboard-app.unsaved-changes.test.ts`, Back asks about a dirty variant form only. Keep leaves
  it open and Discard closes it while retaining staged product and Structure changes.
- [ ] Register `/edit-variant/<variant-id>` beneath each existing product address in
  `navigation.ts`. Keep category, menu, section, filter and parent field. A variant ID comes from
  the loaded parent’s saved variants and stays valid across row reorders. A missing or archived
  variant clears the child word in place and shows a localized notice in the product editor.
  A missing or refused parent follows the existing screen path and clears both words. Addresses
  with no parent clear the child word. Use the already-authorized parent read and no variant read.
- [ ] Share the child link, write and close in `screens/product-variant-address.ts` using
  `DialogEntryHistory`. Wire `screens/products-editor-history.ts`, `screens/products-screen.ts`,
  `screens/menu-section-address.ts` and `widgets/menu-structure-product-editor.ts` so a child-only
  change updates the live editor without reopening the parent or losing its draft. Use the normal
  writers when the parent changes. The address drives opening after the parent read. Cancel and
  Save leave the child step through Back if owned, or clear it in place if copied. Close after
  committing the existing form scope on Save. Narrow child-only navigation to the small form with
  `dashboard-app.ts` and the existing Menus scope hook. Parent changes keep their existing scope.
- [ ] Pass the child address through `widgets/product-editor-dialog.ts` into `widgets/product-editor.ts`.
  Reuse `openVariant`, `returnVariantFocus` and `variant-form.ts`. Reuse `rowActivate` and a row-menu
  anchor for shared destinations in `widgets/variant-table.ts`. The reorder grip still drags.
  Add and rows without a saved address keep buttons. The separate **Open** action (full variant
  editor), Extras and options stay in the rollout. Keep busy rows disabled.
- [ ] Run those focused suites, `variant-table.a11y.test.ts`, file-size, guide and Lane H checks.
  Open a new tab and try Back in the demo. Capture English and Spanish, light and dark, on phone
  and desktop. Update the Products guides, design-system paragraph and A1844 backlog. Keep
  `dashboard-app.ts`, `menus-screen.ts` and `product-editor.ts` within their file caps.

Estimate 160–240 production lines and 140–210 test lines changed, plus guides and backlog.
