# A1844 · Open product rows as links

Open a product or variant from its Products row in place or in a new tab. Do the same for a
product in Units’ Products window. A copied address opens the existing editor over Products.
This covers two lists in §5 of the [owner’s design](../specs/2026-12-04-items-open-as-links-design.md).
Menu structure and the Units editor have their own slices.

- [ ] Start with the Dashboard Chromium tests. Extend `widgets/product-list.test.ts` to assert
      named links to the product and variant’s own IDs, one ordinary activation per click or Enter,
      the folder button, and the Available opt-out. Reuse its real product drag case and point the
      press at the row anchor so rejecting that anchor as a child control fails the case.
      In `screens/units-screen.test.ts`, check one named link and no duplicate Edit stop. Keep the
      selection and phone-width hit tests, checking the same link under the visible Edit label in
      the pinned cell. Run the new link assertions before implementation and record their failures.
- [ ] Add `productAddress(productId, categoryId?)` in `navigation.ts` using `encodePathSegment`.
      Feed the current address category through `widgets/product-browser.ts` to `widgets/product-list.ts`.
      Use `rowHref` for products and variants with `rowLinkDraggable` off, and keep the existing
      plain-click event, row-menu actions and tree toggles. Admit the row anchor to the existing
      product move gesture and leave nested photo and other independent links alone. Preserve the
      touch grip and suppress the link callout on the reorderable rows while moving; ordinary link
      rows retain the browser’s link menu. Let the existing `ProductsEditorHistory` own plain opens
      and closures and use the same address helper for its saved-product path.
- [ ] In `screens/units-screen.ts`, use the same `rowHref` without category and keep `wt-edit-product`
      on plain click. Render the pinned Edit label as cell text so the shared pinned row link takes
      its click. Keep the separate selection control. In `dashboard-app.test.ts`, click that row’s
      named link and keep the check that Back reopens the original Units window. Modified clicks
      follow the anchor and leave that window in place.
- [ ] In `screens/products-screen.test.ts`, assert a copied address for an unknown product clears
      its product segment after the list succeeds and gives the list’s existing `product.not_found`
      notice. In `products-screen.ts`, keep the address while the first read is pending or failed.
      On a confirmed missing product, clear it in place. If the editor read loses the product or is
      refused for access after a successful list read, use the actual refusal and the same clear.
      Keep transient reads, guards and the delayed-editor cancellation behavior. Use the existing
      list notice, cleared on the next edit, and reuse the dialog’s current-read check.
- [ ] Run the changed Dashboard suites, `widgets/product-list.a11y.test.ts`,
      `screens/units-screen.a11y.test.ts`, `dashboard-app.unsaved-changes.test.ts`, and the root
      `scripts/row-opt-out.test.ts`. From a Products row with a category in the address, verify Back,
      Cancel and copying the link all take the existing paths. In Chromium, press, move a few pixels
      and release on a product link and a Units link. Prove the main row case fails with native link
      drag restored in a disposable copy. Try the browser’s new-tab gestures and link menu. Compare
      English and Spanish in both themes at 1440 and 390. Show the pictures in the PR and update
      `docs/backlog.md` and the row link examples in `docs/developers/design-system.md`.

Estimate 55–90 production lines and 65–105 test lines plus the plan and backlog/design notes.
The screen’s existing product reads, write rights and editor stay in use.
