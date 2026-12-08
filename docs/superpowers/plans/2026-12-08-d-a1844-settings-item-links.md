# A1844-D links for Modules, Appearance and Translations

Open a provider’s settings, a saved theme or a language’s translations from its row. Staff can
copy the address or open it in a second tab. A plain click opens the existing editor in place.
Back closes it, and Forward opens it again. [Owner’s 4 December decisions, §§1–2 and 4–6](../specs/2026-12-04-items-open-as-links-design.md)

## Current design

- Modules uses the list and Configure dialog on main at `9391b5fbc6`, under the owner’s 7 December
  rule for undrawn screens. A1844 §4 governs its links.
- Appearance uses `2026-11-29-appearance/f1`–`f10` and Appearance spec §4f, approved 29 November,
  with Round 9’s colour fields approved 2 December. Apply A1844 to the existing inline Look card.
  It scrolls into view as it does from the Themes card today.
- Translations uses `2026-11-28-languages-split/6`, `7` and `9` and its spec §§4.4–4.5, approved
  28 November. The row opens All names. The missing-count affordance still opens Missing names.

## Pieces used

- Lists, row links, search and table states use `packages/ui/src/components/wt-data-table.ts` and
  `packages/ui/src/row-activate.ts`. Configure and Edit menu links use `item-edit-link.ts` inside
  `wt-row-actions`. The missing-count link uses `packages/ui-core/src/components/wt-button.ts` with
  its existing styling. Render Edit all as visible, non-interactive text with the current link
  colour and underline. The shared stretched row link covers the text, supplies the accessible
  name and receives the focus ring. `rowHref` and `rowActivate` have no visible label slot, so use
  the screen’s existing text styling and the shared colour token for that span.
- Keep `modules-screen.ts`’s `wt-select`, `wt-dialog` and provider form. Keep `themes-card.ts`,
  `look-card.ts` and their existing name dialog, fields and `wt-form-actions`. Keep the
  `content-translations-dialog.ts` editor and its existing selects, inputs and Save row. Use
  the dashboard catalogue and shared `wt-notice` for an item address that cannot open.

## Build and verification

1. Follow Users (#5554, `047b5c3c29`) for list lookup and guarded close, Units (#5515, `89ef3c8c02`)
   for multiple entry modes, reasons (#5532, `b8b899dca8`) for Edit links and Staff roles (#5542,
   `2f58eea349`) for a pending Back that already owns the move. Use `dashboardPath`,
   `encodePathSegment` and `DialogEntryHistory`. A close goes Back for an owned entry and clears item
   words in place for a copied entry. Use existing list read errors and Retry for failed reads. A
   conclusive missing or refused item clears its words and shows one localized notice on the list.
2. In `modules-screen.ts`, add `/modules/provider/<id>` alongside existing filters. Resolve
   configure-capable providers from the unfiltered `menu`. Copied links include the filters. An
   ordinary click also keeps the tab’s `returnTo`. After a successful save from Card readers,
   settle the move back to the Modules list, strip its return marker, then go to Payments. Use
   `observeNavigation` if waiting for a browser Back. Keep other provider and module actions.
3. In `appearance-screen.ts`, `themes-card.ts` and `look-card.ts`, give saved-theme rows and menu
   Edit `/appearance/theme/<id>`. A switch opens and records the accepted theme after one existing
   leave decision. Use the `look-editing` close event and let a pending Back own its move. The
   built-in theme, Look card’s own Edit and Add theme keep their existing local actions. Keep the
   other theme menu actions.
4. In `content-languages-screen.ts`, use `/translations/language/<code>` for All names and register
   `language` before `view` so `/translations/language/<code>/view/missing` opens Missing names.
   Resolve enabled languages from the existing configuration. The address records the opening
   mode. The dialog’s Show filter, Show every language and suggestion/fix reviews keep their local
   behavior. `rg -n 'drag|pointerdown|touchstart|hold'` on the three list sources found no drag or
   hold handlers. Keep native link drag and the link menu on all three lists.
5. Before product code, add failing cases in `modules-screen.test.ts`, `appearance-screen.test.ts`
   and `content-languages-screen.test.ts` for each exact row address, direct entry and close to the
   list. Check a disabled provider, an unavailable item, and both translation modes with one
   tab stop for All names. In `dashboard-app.module-screens.test.ts`, assert the copied link omits
   the return marker and Back after saving from Card readers opens the bare Modules list. In
   `dashboard-app.unsaved-changes.test.ts`, check Back and Forward and a declined theme switch.
   Run the affected draft and accessibility suites.
6. Update the EN/ES Modules, Appearance and content-and-images guides and the A1844 backlog entry.
   Check English and Spanish at 1440 and 390 px in light and dark. Exercise native new-tab gestures
   and Copy link. Keep screenshots in Lane D receipts and link them in the PR. Expect 300–425
   production lines and 240–350 test lines. Run one Claude run-it review and the normal CI gates.
