# A1844 · Open a product editor over Menu Structure from a link

In **Menus → Structure**, open **Edit product** or the photo in either tab. Both show the same
menu with the product editor open. The photo takes you straight to the image control. Back closes
the editor and keeps staged Structure work. [Design §§1–4](../specs/2026-12-04-items-open-as-links-design.md) · [Rollout](2026-12-04-d-a1844-dashboard-item-links.md)

- [ ] Start with failing Chromium checks. In `widgets/menu-structure-table.test.ts`, check the
  two destinations and a plain click with slight mouse movement. Keep the included-menu row’s
  Edit action and the existing photo eligibility. In `dashboard-app.unsaved-changes.test.ts`,
  enter a copied address directly, hold the Structure read, then check the opened product and
  image field. From an in-place click, assert one push. Stage a Structure change; Back from an
  untouched editor closes it without a question. Back from an edited product asks about that
  editor; Keep leaves it open and Discard closes it while the Structure change survives. Check
  that a missing product and a denied address clear the editor word and show the Structure list.
  In `screens/menus-screen.product-editor.unsaved.test.ts`, keep the save and focus assertions and
  cover closing a direct entry in place. Wait for the accepted address and the dialog’s close.
- [ ] Add `/edit-product/<product-id>` and `/edit-product-photo/<product-id>` under the Menus
  Structure address in `navigation.ts`. Extend `screens/menu-section-address.ts` and its
  `DialogEntryHistory` entries for open, close, clear, rewrite and leave scope. Keep menu, section
  and price filter; strip editor words outside Structure. If several editor words arrive at once,
  keep the first in the existing key order, followed by product and photo. Use
  `dashboard-product-editor` as the product draft scope, including its registered child forms.
  Use the existing `dashboard-app.ts` routing and scope callback.
- [ ] Wire `screens/menus-screen.ts` and `widgets/menu-structure-product-editor.ts` into that
  address flow. Restore after menu structure, library products, settings and languages are ready;
  use the existing permission gate before any editor read. Resolve a copied address to the first
  eligible occurrence of the product in Structure, including included rows for Edit. Photo needs
  an owned row. For a plain click, keep the clicked row path for focus. Reuse the current dialog
  generation check so a reply after Back cannot reopen the editor. Keep an open draft through a
  live refresh. Reuse the product editor’s `fromAddress` handling for deleted or refused reads
  and show the existing localized product or permission message in Structure. Clear a product
  word when its target is absent or forbidden; a temporary editor read failure uses the existing
  error surface and lets the link be clicked again. Close the address on Save or Cancel.
- [ ] Have `widgets/menu-structure-table.ts` use the Menus address for each eligible Edit link
  and photo. Reuse `structureEditLink` and add a destination override to `widgets/product-media.ts`.
  Disable native link drag on the changed links and preserve the browser menu, new-tab clicks and
  row controls. Keep the Products destinations for callers without a Structure address. Leave
  editors inside the product editor, other Dashboard tables and invoice links in the rollout.
- [ ] Run the changed Dashboard suites, Structure accessibility, file-size, guide and Lane H gates.
  Keep `menus-screen.ts` within 3,500 lines and `menu-structure-table.ts` within 1,750. Put address
  work in the existing address and editor helpers; extract the product link rendering if needed.
  On Lane H’s demo, open Edit and the photo in a second tab and try Back in the first. Inspect
  phone and desktop in English and Spanish, light and dark. Update the EN/ES Products guides,
  the existing design-system paragraph and A1844’s backlog entry.

Estimate 160–240 production lines and 120–190 test lines changed, plus guides and backlog.
