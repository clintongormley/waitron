# A1844-D links for Modules, Appearance and Translations

Open a provider’s settings, a saved theme or a language’s translations from its row. Staff can
copy the address or open it in a second tab. A plain click opens the existing editor in place.
Back closes it, and Forward opens it again. [Owner’s 4 December decisions, §§1–2 and 4–6](../specs/2026-12-04-items-open-as-links-design.md)

## Current design

- Modules uses the list and Configure dialog on main at `9391b5fbc6`, under the owner’s 7 December
  rule for undrawn screens. A1844 §4 governs its links.
- Appearance uses `2026-11-29-appearance/f1`–`f10` and Appearance spec §4f, approved 29 November,
  with Round 9’s colour fields approved 2 December. A saved theme opens in the existing inline
  Look card and scrolls into view, as it does from the Themes card today.
- Translations uses `2026-11-28-languages-split/6`, `7` and `9` and its spec §§4.4–4.5, approved
  28 November. The row opens All names. The missing-count affordance still opens Missing names.

## Pieces used

- Lists, row links, search and table states use `packages/ui/src/components/wt-data-table.ts` and
  `packages/ui/src/row-activate.ts`. Configure and Edit menu links use `item-edit-link.ts` inside
  `wt-row-actions`. The missing-count link uses `packages/ui-core/src/components/wt-button.ts` with
  its existing styling. Keep Edit all visible as the row link’s label in that column and keep
  one tab stop for that destination, as A1844 §4.1 requires.
- Keep `modules-screen.ts`’s `wt-select`, `wt-dialog` and provider form. Keep `themes-card.ts`,
  `look-card.ts` and their existing name dialog, fields and `wt-form-actions`. Keep the
  `content-translations-dialog.ts` editor and its existing selects, inputs and Save row. Use
  the dashboard catalogue and shared `wt-notice` for an item address that cannot open.

## Build and verification

1. Follow saved Users ([#5554](https://github.com/clintongormley/waitron/pull/5554), `047b5c3c29`) for
   authorized list lookup, stable `DialogEntryHistory` and guarded close. Follow Units
   ([#5515](https://github.com/clintongormley/waitron/pull/5515), `89ef3c8c02`) for distinct editors and
   corrections to copied links. In `navigation.ts` and the existing screens, add item words for
   `/modules/provider/<id>` alongside filters, `/appearance/theme/<id>` and
   `/translations/language/<code>` with `/view/missing` for the missing-count link. Build links from
   the same URL state. Keep Modules filters in copied links and keep the Card readers return
   destination on the originating tab. Resolve against existing successful reads and permissions. Clear
   only the item words for an unavailable item and show a localized one-line reason. Read failures
   use existing retry controls. Keep the existing guarded writes and retire the item address when
   its editor closes or saves. A copied address clears in place. A pending browser Back owns its
   own traversal.
2. Wire `modules-screen.ts` to its provider settings, `appearance-screen.ts` to `themes-card.ts` and
   `look-card.ts`, and `content-languages-screen.ts` to the existing translation dialog. Preserve the
   Card readers return after a provider save, Add theme, switch, rename, copy, delete and suggestion
   review. Keep native drag and the link menu. `rg -n 'drag|pointerdown|touchstart|hold'` on the three
   list sources finds no row drag or hold handler. Use existing permissions, APIs and components.
3. Before editing product code, add failing cases in `modules-screen.test.ts`,
   `appearance-screen.test.ts` and `content-languages-screen.test.ts` for each exact row address,
   direct open and return to the list from a copied address. Assert Missing names and All names are
   distinct. In `dashboard-app.module-screens.test.ts` and `dashboard-app.unsaved-changes.test.ts`,
   extend the Card readers return case and exercise a guarded Back and Forward. Run the affected
   access, draft and accessibility cases. Check a restricted or stale item against an allowed one.
4. Update the EN/ES Modules, Appearance and content-and-images guides and the A1844 backlog entry.
   Check English and Spanish at 1440 and 390 px in light and dark. Exercise native new-tab gestures
   and Copy link. Keep screenshots in Lane D receipts and link them in the PR. Expect 350–500
   production lines and 240–350 test lines. Run one Claude run-it review and the normal CI gates.
