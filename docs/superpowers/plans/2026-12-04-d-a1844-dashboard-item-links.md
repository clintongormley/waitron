# A1844 dashboard item links

Start with Menus and Set menus. Staff can open an item in place, open it in a new tab or copy its
address from the browser’s link menu. Keep the existing editor addresses and split the rest into
pull requests of about 1,000 changed lines or fewer. [Owner’s design and answers](../specs/2026-12-04-items-open-as-links-design.md)

## First pull request · Shared row links and two adopters (§4.1)

- In `packages/ui/src/components/wt-data-table.ts`, add optional `rowHref(row): string | null`
  to the existing `rowClick` path for flat and tree rows. Extend `packages/ui/src/row-activate.ts`
  with optional `href`. Draw one named anchor per linked row and pass that element to the existing
  opener callback for focus return. Keep buttons for unset, null and disabled cases and preserve
  tree toggles. Reuse `data-own-click` and `leftToBrowser` to run the existing guarded handler
  once for plain click or Enter and leave modified clicks, middle-click and the link menu native.
- Make eligible pinned and sticky blank surfaces pass pointer hits to the same row anchor while
  their controls keep their own hit targets and sticky paint. Keep button rows’ current forwarding
  and Products’ Available opt-out. Reuse the existing drag or hold signal to suppress native link
  dragging and touch callout only on rows whose own drag or hold needs it.
- In `apps/dashboard/src/screens/menus-screen.ts` and `set-menus-screen.ts`, use
  `tabAddress(id, "structure")` and `setMenuAddress(id)` respectively. Make each repeated name
  control plain text with its current wrapping. Keep links to Preview, price clashes, periods,
  public menus and offering menus, plus row menu commands. [Menus entry case](../../../apps/dashboard/src/screens/menus-screen.test.ts#L1074)
  · [Set menus entry case](../../../apps/dashboard/src/screens/menus-screen.set-menu.test.ts#L252)
- Start with failing Chromium checks in UI’s `wt-data-table.test.ts` and `row-activate.test.ts`.
  Pin one named link and tab stop, a real hit on its pinned or sticky blank area, one plain
  activation with the link as opener, and native modified and middle-click defaults. Keep the
  button, child-control, tree and drag assertions. Run `wt-data-table.a11y.test.ts`,
  `row-activate.a11y.test.ts`, `app-links.test.ts` and `scripts/row-opt-out.test.ts`.
- In Dashboard’s `menus-screen.test.ts` and `set-menus-screen.test.ts`, first expose the missing
  row link. Keep the one-history-write and sibling-control checks. Confirm the editor opens at
  the link’s address using the fresh-mount cases above. Run `set-menus-screen.a11y.test.ts` and
  `set-menus-screen.unsaved.test.ts`. Rerun affected files with package-filtered `pnpm exec vitest run`.
- Update `docs/developers/design-system.md` and the relevant English and Spanish `guide/*/products.md`
  sections. Capture both lists in light and dark at phone and desktop widths in both languages.
  Try Copy link, Ctrl/Cmd-click and middle-click on row text and pinned blank space. Confirm the
  item opens and the original list stays put. Expect 120–200 production, 130–220 test and up to 30
  documentation lines. Keep shared markup in `row-activate.ts` to fit the table’s 3,500-line cap.
  Run `finish-branch` and land after the normal reviews and current-head checks.

## Later pull requests · Window addresses, remaining callers and item mentions (§§4.2–5)

- Batch windows from §5 by screen. Follow `dashboardPath` and `products-editor-history.ts` for
  direct entry, Back, close and guarded changes. For a gone or forbidden item, clear the item words
  and show the list with one localized line saying why. Give Invoices its own slice so the existing
  authorised PDF action and download fallback carry through as the number becomes plain text.
- Verify each existing direct address before adopting links. The activation searches add the
  product editor’s attached Extras and options rows to the address work. Printer status already
  has [an entry case](../../../apps/dashboard/src/screens/printers-screen.test.ts#L4779). Menu
  structure’s Set menu rows and Units’ in-use rows reuse their target editor addresses. Include
  period rows and exercise drag and hold in the adopting screens.
- Link item mentions such as invoice numbers inside orders. Keep Add and calendar day controls,
  including Ctrl/Cmd multi-day selection. Update the design system as each named caller changes.
