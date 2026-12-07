# A1844 · Open a product editor over Menu Structure from a link

In **Menus → Structure**, open **Edit product** or the photo in either tab. Both show the same
menu with the product editor open. The photo takes you to the image control. Back closes the
editor and keeps staged Structure work. [Design §§1–4](../specs/2026-12-04-items-open-as-links-design.md) · [Rollout](2026-12-04-d-a1844-dashboard-item-links.md)

- [ ] Start with failing Chromium checks. In `widgets/menu-structure-table.test.ts`, check both
  destinations, a slight-movement click, and busy middle-click on the photo. Keep included-row Edit
  and the existing photo eligibility. In `dashboard-app.unsaved-changes.test.ts`, hold the library
  read after Structure arrives, then open a copied photo address. Assert one push from ordinary
  Edit, no push from a failed read, and success on retry. With a staged Structure change, Back
  closes an untouched editor. An edit prompts for that form alone; Keep retains the input, and
  Discard closes it while keeping Structure. Missing or inactive products and denied addresses
  clear the editor word and show the localized reason. Close a valid copied entry in place. In
  `screens/menus-screen.product-editor.unsaved.test.ts`, extend the save and live-declarations
  cases to check address closure, refresh and focus. After
  opening a variant in the editor, check its copied address, Back to the parent, and Cancel or Save
  to Structure. Wait for the accepted address and the dialog’s close.
- [ ] Add `/edit-product/<product-id>` and the optional `/product-field/image` under the Menus
  Structure address in `navigation.ts`. Extend `screens/menu-section-address.ts` and
  `DialogEntryHistory` for push, close, clear, rewrite and leave scope. Keep menu, section and price
  filter, clear orphaned field words, and prefer section, placement, then product if several editors
  are named. Scope editor-only navigation to the open form and its registered children. Use the
  existing `dashboard-app.ts` routing and scope callback.
- [ ] Put product restore and readiness in `widgets/menu-structure-product-editor.ts` with a call
  from `screens/menus-screen.ts`. Re-run when Structure, library, permission, `loading` or
  `loadError` changes. Wait for the draft, settled successful reads, settings and languages; keep the address
  during a failed initial read for Retry. Use the existing permission gate before the editor read.
  Resolve direct entry to the first eligible Structure occurrence with `knowsEditorProduct`;
  resolve a variant via its parent’s active variants. Edit can use included rows and the photo needs
  an owned row. For plain clicks retain the clicked path for focus.
- [ ] Push when the dialog’s `opened` callback confirms a successful read, as Products does. Mark
  that editor as already restored before writing its word. Use `fromAddress` on direct entry so
  restore adds no history. Clear a failed direct editor address in place with the existing localized
  error. A variant switch uses the same product key and `writeStep` so Back returns to the parent
  and Save or Cancel closes the chain; replace a copied entry on a switch. On accepted Back close
  only an open or reading editor, preserving any pending post-save declarations and refresh. Reuse
  the dialog’s generation check. Keep an open draft through a live refresh. If a forced close
  cancels the editor while still in Structure, clear its word and linked state.
- [ ] Move Structure product Edit and photo link rendering to `widgets/menu-structure-edit-link.ts`.
  Reuse `structureEditLink` and add a `widgets/product-media.ts` destination override for Structure.
  Disable native link drag there, keeping the browser menu, new-tab clicks and row controls. Preserve
  the Products URLs for other callers. Variant and option editor links and other tables stay queued.
- [ ] Run changed Dashboard suites, Structure accessibility, file-size, guide and Lane H checks.
  Keep `menus-screen.ts` within 3,500 lines and `menu-structure-table.ts` within 1,750. On Lane H’s
  demo, open both links in new tabs and try Back. Inspect English and Spanish, light and dark, on
  phone and desktop. Update the EN/ES Products guides, design-system paragraph and A1844 backlog.

Estimate 190–270 production lines and 150–220 test lines changed, plus guides and backlog.
