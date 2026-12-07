# A1844 · Link Open to the full variant editor

From the product editor in **Products** or **Menus → Structure**, use a browser new-tab gesture
or Copy link on a saved variant’s **Open** action. It opens the full variant editor over the
same list or saved menu. A plain click still opens it in place and follows the screen’s existing
editor history. The row and **Edit** still open the small form. [Owner’s design §§1–5](../specs/2026-12-04-items-open-as-links-design.md)

- [ ] Start with failing Chromium checks. In `widgets/variant-table.test.ts`, check that enabled
  Open has the supplied address and icon, leaves modified and middle clicks to the browser, and
  emits `wt-open` once for a plain click after slight pointer movement. Check the existing dirty
  and busy cases with an address supplied. A held Open offers no browser destination. Keep the
  checks for the reorder grip and the draft-only variant, which has no Open action.
- [ ] In `screens/products-screen.test.ts`, exercise the Open link from a category through the
  existing same-tab, Back and Forward case and assert its destination matches the address the
  editor writes. Use the existing copied variant address test for direct entry. In
  `screens/menus-screen.product-editor.unsaved.test.ts`, extend the existing Open-from-photo and
  Back case to check the Structure address, and mount at that address for direct entry. Check that
  a product staged on a menu for the first time offers the Products editor address, as its
  Structure Edit link already does. Existing missing-item and permission paths serve these links.
- [ ] In `widgets/variant-table.ts`, reuse the anchor helper in `widgets/menu-structure-edit-link.ts`
  with the existing Open icon and label. Set `draggable="false"` so slight movement still clicks.
  Keep the existing disabled action while the product is dirty or busy, and the button where the
  host supplies no address. Keep the `wt-open` event and its checks in `widgets/product-editor.ts`.
- [ ] Pass an Open-address callback through `widgets/product-editor-dialog.ts` and
  `widgets/product-editor.ts`. `screens/products-screen.ts` uses `productAddress` and the current
  category. `widgets/menu-structure-product-editor.ts` uses `MenuStructureAddress.href("edit-product", id)`
  when the parent is present in saved Structure, and `productAddress` for a staged-only parent.
  Supply the same `savedProductIds` lookup the Structure table uses from `screens/menus-screen.ts`
  (one line, two spare under its cap). The hosts keep their existing load and history code. No new
  address words or shared UI changes. Extra and option editors stay in their own cut.
- [ ] Run the changed Chromium suites, the variant table accessibility and product save-state
  suites, the guide and file-size checks, and Lane H’s queue gates. On Lane H’s demo, open a real
  new tab from each host and check same-tab Open and Back. Look in English and Spanish, light and
  dark, on phone and desktop. Update the Products guides and the A1844 backlog line.

Expect 25–45 production lines and 45–80 test lines changed, plus guides and backlog.
