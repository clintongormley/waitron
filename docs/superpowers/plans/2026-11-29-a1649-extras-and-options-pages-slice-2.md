# A1649 slice 2. Extras and Options pages

The owner said “go” to the design and queue on 2026-11-28 in `waitron-34`. The watcher set this
slice’s scope at 04:47 and cleared the plan at 05:25 on 2026-11-29. Build on the head of slice 1
(#4649) so the pictures include its phone cards. Rebase onto main after slice 1 lands.
[Design](../specs/2026-11-28-extras-and-options-pages.md).

Managers open **Extras** and **Options** under Products and menus. Each page explains when to use
it and links to the other. The tabs and `/modifiers` go. The product editor says **Extras and
options** and the English till says **Choices**. Slice 1 supplies the phone cards, marked prices,
inline Add, **Done**, the single edit stop per row, **No limit**, the list-level message and the
sort controls. Delete, Disable and the compact **Used by** window with **Edit list** follow
separately. Leave A1649 open in `docs/backlog.md` for that work and remove the Spanish tab issue and
its **Tabs selected visible** bundle from `docs/backlog.md` and `docs/backlog/menu.md`.

1. **Pages and navigation.** In `apps/dashboard/src/`, update `dashboard-app.ts`,
   `navigation.ts` and `nav-destinations.ts`. Mount independent instances of
   `screens/modifiers-screen.ts` at `/extras` and `/options` with `menu.manage` and ordinary page
   search. Reuse the Units header and the exact bilingual §3.1 paragraphs. Follow
   `screens/floor-plan-editor.ts` for real links with guarded ordinary clicks. Use `help-guide.ts`
   to link the help-mode tooltip to `modifiers#kinds`. Keep view keys and loading, empty and retry
   states. Read each page’s own lists and content languages, plus products for Extras. Use
   `encodePathSegment` for the new `/{extras,options}/list/<id>` addresses and the list and option-label
   links in `widgets/content-translations-window.ts`.

2. **Route and page checks.** Write each new assertion first and see it fail before the fix.
   In `dashboard-app.test.ts`, check sidebar and search destinations, direct-route permission and
   links. Update the existing history and editor assertions in `screens/modifiers-screen.test.ts`
   and mount each page in `screens/modifiers-screen.a11y.test.ts`. Check that Options skips Extras
   and products, and replace the old tab-width matrix with a 310 px Spanish Options header check.
   Reuse `navigation.test.ts`, `screens/modifier-owners.unsaved.test.ts` and both
   `widgets/content-translations-dialog{,.fixes}.test.ts` files for path, draft and owner links.
   Update the matching entries in `scripts/dashboard-table-customisation.test.ts` if the table
   markup they pin moves.

3. **Wording and guides.** Apply §4 in dashboard `i18n/strings.ts`. Use `widgets/product-editor.test.ts`
   for the editor and `widgets/product-list.test.ts` for the labels shared with the Menus Structure
   filter. Change both extras source labels in `widgets/menu-preview-changes.ts` to **changed in
   Extras** / **cambio en Extras** and update `widgets/menu-preview.test.ts`. Change `modifier.edit`
   in till `i18n/strings.ts` and check `widgets/basket.test.ts`. Use **Personalizar** in the Spanish
   candidate for the pictures. Apply the owner’s choice, recorded by the watcher in Lane D’s
   `questions.md`, before landing. In setup `i18n/strings/restore.ts` and
   `configuration-preview-screen.test.ts`, use **Sections, extras, options and units** /
   **Secciones, extras, opciones y unidades**. Update `apps/server/src/i18n/guide-pages.ts`, the EN
   and ES guides `modifiers`, `products` and `content-and-images`,
   `docs/developers/{modifiers,products,design-system}.md` and current wording in
   `docs/backlog/till.md`. Keep guide anchors and run `apps/server/src/i18n/guide-pages.test.ts`,
   `apps/server/src/guide-content.test.ts` and `scripts/guide-links.test.ts`.

Estimate 200 added product lines and 225 added test lines, excluding guides and docs, across about
35 files altogether. Allow up to three hours to the PR, including focused checks and finish-branch
review. Capture both pages, the reused phone cards and the till basket button in EN and ES, light
and dark, at phone and desktop widths. Keep pictures outside Git. Send the till pictures and
proposed Spanish wording through the watcher with Lane P’s comparison. Land after the current-head
checks pass and the owner gives the screenshot OK.
