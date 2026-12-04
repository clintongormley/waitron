# A1844 dashboard item links

Start with Menus and Set menus. Staff can open an item in place, open it in a new tab or copy its
address from the browser’s link menu. Keep the existing editor addresses.
[Owner’s design and answers](../specs/2026-12-04-items-open-as-links-design.md)

## First pull request · Shared row links, Menus and Set menus (§4.1)

- Add optional `rowHref(row): string | null` to flat and tree rows in
  `packages/ui/src/components/wt-data-table.ts`. Reuse `packages/ui/src/row-activate.ts` for linked
  markup, with the named link as the opener for focus return. Keep button fallback and tree
  toggles. Use `data-own-click` and `leftToBrowser` to run the existing guarded handler once on
  plain click or Enter and leave modified clicks, middle-click and the link menu to the browser.
- Keep pinned cells above controls scrolled underneath them. Their eligible blank space uses a
  same-address pointer link behind the cell’s controls, with `tabindex="-1"` and `aria-hidden="true"`.
  Give plain clicks the named link as focus target and opener. Keep one item tab stop,
  button forwarding and Products’ Available opt-out. Reuse this approach in plain tables when a
  caller adopts links. Handle native link drag and touch callout with the first affected drag rows.
- In `apps/dashboard/src/screens/menus-screen.ts` and `set-menus-screen.ts`, use
  `tabAddress(id, "structure")` and `setMenuAddress(id)` and make the names plain text. Keep the
  other links and commands. At the existing address correction, show a localized one-line notice
  when an item cannot open. Use the actual refusal when known and the existing permission checks.
  [Menus entry case](../../../apps/dashboard/src/screens/menus-screen.test.ts#L1074) ·
  [Set menus entry case](../../../apps/dashboard/src/screens/menus-screen.set-menu.test.ts#L253)
- Start with failing Chromium checks in UI’s `wt-data-table.test.ts`,
  `wt-data-table.head-and-cells.test.ts` and `row-activate.test.ts`. Assert one named link and tab
  stop, one plain activation with that opener, and native modified and middle-click defaults.
  Scroll a separate control under the pinned cell and check a pointer on the blank space hits the
  row’s destination. Keep the fallback button, child-control, tree and opt-out checks. Run the
  existing table and activator accessibility suites, `wt-data-table.forced-colors.test.ts`,
  `wt-modal.test.ts`, `app-links.test.ts` and `scripts/row-opt-out.test.ts`.
- In Dashboard’s `menus-screen.test.ts`, `set-menus-screen.test.ts` and `menus-screen.set-menu.test.ts`,
  check the row link’s exact destination, one history write, direct entry and the corrected list's
  notice. Keep the sibling-action assertions. Update affected selectors in both screen accessibility
  suites and `dashboard-app.search-modules.test.ts`. Run `set-menus-screen.unsaved.test.ts`.
- Update `docs/developers/design-system.md` (including Enter, pinned cells and Menus),
  `docs/developers/shared-pieces.md` and `apps/server/src/guide/{en,es}/products.md`. Capture both
  lists in English and Spanish, light and dark, phone and desktop. Try Copy link, Ctrl/Cmd-click,
  middle-click and a phone hold. Confirm the item opens and the original list stays put. Expect
  140–230 production, 160–250 test and up to 35 documentation lines. Keep shared markup outside
  the table’s 3,500-line cap. Run `finish-branch` and land after reviews and current-head checks.

## Later pull requests · Addresses, table adoption and item mentions (§§4.2–5)

- **Addresses.** Use batches of roughly 450–850 changed lines each. Group Staff with Access and
  Staff roles. Group Units with Courses and cancel and discount reasons. Group adjustment people
  with Filing cases, Print agents and prep stations. Group Modules with Appearance and Translations.
  Group product editor variants, options and attached Extras and options. Follow `dashboardPath` and `products-editor-history.ts` for direct
  entry, Back, close and guarded changes. Clear invalid item words and show a localized list notice.
- **Tables.** Convert rows with confirmed addresses in batches of about 400–800 lines. Group
  Products, menu structure, Units in-use, Extras/Options, departments/zones and periods. Group
  Orders, Card readers, Devices, Device profiles and Printers. Apply the same refusal and history rules.
  Printer status already has [an entry case](../../../apps/dashboard/src/screens/printers-screen.test.ts#L4779).
  Remove duplicate menu-structure, department/zone and printer-name controls. Test native link
  dragging and touch callout where a row has its own drag or hold.
- **Invoices and other links.** Reserve a separate invoice slice of at most 1,000 lines after the
  watcher settles what the new tab displays for the PDF action. Check the existing authorized PDF
  path and keep plain-click behavior. Link item mentions, including order invoice numbers, in
  batches of 200–500 lines. Keep Add and calendar day controls. Document the convention in the
  design system and keep the current dashboard guards and UI rules.
