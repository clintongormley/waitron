# A1844 · Open product rows as links

Open a product or variant from its Products row in place or in a new tab. Do the same for a
product in Units’ Products window. A copied address opens the existing editor over Products.
This covers two lists in §5 of the [design and recorded owner answers](../specs/2026-12-04-items-open-as-links-design.md).
Menu structure and the Units editor have their own slices.

- [ ] Start with Dashboard Chromium. In `widgets/product-list.test.ts`, check the product and
      variant links name their own IDs, click and Enter each open once, and the folder button and
      Available opt-out retain their actions. A pointer move started on either the named link or
      the pinned blank space must still move the row without opening it. In
      `screens/units-screen.test.ts`, check one named link and no duplicate Edit stop. Keep the
      selection and phone-width hit tests. Run the new link assertions before implementation.
- [ ] Add `productAddress(productId, categoryId?)` in `navigation.ts` using `encodePathSegment`.
      Pass the current address category through `widgets/product-browser.ts` to `widgets/product-list.ts`.
      Use `rowHref` for products and variants. Set `rowLinkDraggable` to false here and in Units,
      following the watcher’s 5 December 01:12 note. Keep the plain-click event, row-menu actions
      and tree toggles. Both row anchors must allow the existing mouse move gesture. Nested photo
      and other links keep their own actions. Touch moves still start on the grip. Keep the callout
      on the row for the browser’s link menu. Keep editor history in `ProductsEditorHistory` and
      use the address helper for its saved-product path.
- [ ] In `screens/units-screen.ts`, use `rowHref` without category and keep `wt-edit-product` for
      a plain click. Draw Edit as regular text in the same pinned cell. The shared pinned link
      takes the pointer click there. Keep the separate selection control. Change the 390 px test
      to hit the link at the Edit text. In `dashboard-app.test.ts`, click the named row link and
      check Back still reopens the original Units window. A modified click leaves that window open.
- [ ] In `screens/products-screen.test.ts`, assert a copied address for an unknown product clears
      its product segment after the list succeeds and gives the list’s existing `product.not_found`
      notice. In `products-screen.ts`, keep the address while the first read is pending or failed.
      A confirmed missing product clears in place. If the editor read returns an inactive product
      after a successful list read, show `product.deleted`. If that read refuses a missing or
      inaccessible product, show the refusal. Both clear the address. Keep transient read handling
      and use the generation check in `widgets/product-editor-dialog.ts` so a late answer cannot
      clear a newer address. Clear the notice on the next edit. Test the inactive read result.
- [ ] Run the changed tests, both list accessibility files, `dashboard-app.unsaved-changes.test.ts`
      and `scripts/row-opt-out.test.ts`. Check a real mouse move from the Products link for text
      selection and preserve the current behavior. Check a short press-move-release still opens a
      Products and a Units link. Restore native drag in a `mktemp -d` checkout to make the Products
      case fail. Check Back and Cancel from a category-qualified row and open its copied address.
      Try new-tab gestures and the browser link menu. Show English and Spanish at 1440 and 390 in
      both themes. Update the design system, backlog and the English and Spanish Products guides.

Estimate 70–110 production lines and 85–125 test lines, plus the plan and documentation.
The existing reads and write rights serve both entry points.
