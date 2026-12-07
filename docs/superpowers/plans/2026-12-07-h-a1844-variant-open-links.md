# A1844 · Link Open to the full variant editor

From the product editor in **Products** or **Menus → Structure**, use a browser new-tab gesture
or Copy link on a saved variant’s **Open** action. It opens the full variant editor over the
same list or saved menu. A plain click still opens it in place and follows the screen’s existing
editor history. The row and **Edit** still open the small form. [Owner’s design §§1–5](../specs/2026-12-04-items-open-as-links-design.md)

- [ ] Start with failing Chromium checks. In `widgets/variant-table.test.ts`, check that enabled
  Open has the supplied address, its Open icon and native drag off. Check that the browser gets
  modified and middle clicks, and a plain click emits `wt-open` once. Supply an address in the
  existing dirty and busy cases and check that Open has no browser destination. Keep the
  existing grip and draft-only variant checks.
- [ ] In `screens/products-screen.test.ts`, exercise the Open link from a category through the
  row menu in the existing “opens a variant’s page … and saves to the variant” case. Match its
  destination to the editor address and check Back returns to the product. The copied variant
  address case already covers direct entry. In `screens/menus-screen.product-editor.unsaved.test.ts`,
  extend the existing Open-from-photo and Back case to check the Structure address, and mount at
  that address for direct entry. A product staged on a menu for the first time offers the Products
  editor address, like its Structure Edit link. Existing missing-item and permission paths serve
  these links.
- [ ] In `widgets/variant-table.ts`, reuse the anchor helper in `widgets/menu-structure-edit-link.ts`.
  Give it an optional icon so Open keeps `menu-open`. Only a saved, active row with an address
  and an available Open action gets a link. Set `draggable="false"`. Keep the existing button when
  Open is held or no address is supplied. Keep `wt-open` and its checks in `widgets/product-editor.ts`.
- [ ] Pass an Open-address callback through `widgets/product-editor-dialog.ts` and
  `widgets/product-editor.ts`. `screens/products-screen.ts` uses `productAddress` and the current
  category. `widgets/menu-structure-product-editor.ts` uses `MenuStructureAddress.href("edit-product", id)`
  for a saved placement and `productAddress` for a staged-only parent under Structure. A host
  without `MenuStructureAddress` keeps its button. `screens/menus-screen.ts` supplies the existing
  `savedProductIds()` lookup, which includes products from included menus (one line, two spare).
  Keep each screen’s history, including Structure replacing a copied parent’s entry and Products
  adding a step. Extras and options stay queued.
- [ ] Run the changed Chromium suites, the variant table accessibility and product save-state
  suites, the guide and file-size checks, and Lane H’s queue gates. On Lane H’s demo, open a real
  new tab from each host and check same-tab Open and Back. Look in English and Spanish, light and
  dark, on phone and desktop. Update the Products guides and the A1844 backlog line.

Expect 25–45 production lines and 45–80 test lines changed, plus guides and backlog.
