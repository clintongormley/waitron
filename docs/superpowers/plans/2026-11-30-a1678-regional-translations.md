# A1678 · Edit regional translations

On 29 Nov at 21:34, after seeing **Edit all** on English (United Kingdom) in frame 6 and hearing
that regional versions could not be edited, the owner said “land this and queue a task to add
support for regional versions” (Lane K `questions.md` and queue A1678). Build after A1654 slice 3
lands. Use its final kinds and owning-module adapters.
[Design §§4.4, 4.5 and 4.7](../specs/2026-11-28-languages-and-translations-design.md#44-products-and-menus--translations-frames-6-9) ·
[A1654 plan](2026-11-28-k-a1654-languages-and-translations.md)

1. **Read and save the full tag.** Add `readTranslationEditorSettings` in
   `content-translation-targets.ts` for `listTranslationItems`, `resolveTranslationCells`,
   `saveContentTranslations` and `listContentSuggestions`. Keep `readTranslationSettings` for
   base-only jobs and readers. Validate full canonical tags in `content-translation-cells.ts`,
   `content-translation-pages.ts` and `content-translation-baseline.ts` for columns, cells, edits
   and `config.languages`. Keep the base-code check for main, required and Missing in languages.
   Store and clear `en-GB` in the existing name or unit abbreviation map, as the product editor
   already does for names. A kind whose writer stores only base languages, such as images, has
   read-only regional cells. Refuse their saves before calling the writer. Reuse the batch,
   stale checks, `menu.manage` and save-origin check. In `content-translations-api.test.ts`, start
   red on a regional product page read, then check save, retry and clear preserve sibling keys.
   Check that a disabled or noncanonical tag is refused and that a regional image save leaves the
   English name intact. Keep the existing permission assertions.
   [Saved settings](../../../packages/menu/src/content-languages.ts#L166) ·
   [Product storage example](../../../apps/dashboard/src/widgets/product-editor.test.ts#L7254) ·
   [Image storage limit](../../../packages/media/src/images.ts#L133)

2. **Open the existing editor.** In `content-languages-screen.ts`, keep “Blank names use English”
   and open **All names** for the exact tag with **Edit all**. Keep paging, drafts and the design’s
   main-language reference column. In `content-translations-window.ts`, the UK field stays empty
   when inherited and its hint names English first and the main language second if they differ.
   In `content-translations-dialog.ts` keep a regional single-language view on **All names** and
   preserve its column when returning from **Show every language**. Missing in and Missing in any
   language still filter base languages in the full grid. Start red on the missing action in
   `content-languages-screen.test.ts`. In `content-translations-window.test.ts` and
   `content-translations-dialog.window.test.ts`, check the empty UK field and its hint, and that
   the UK column returns after showing every language. Use a Catalan-main fixture. Update both
   `content-and-images.md` guides and state which names support regional wording.

3. **Keep counting and Translate all on base languages.** In `content-suggestion-store.ts`, use
   editor settings for suggestion review so its cell tokens match the editor’s. Keep regional tags
   out of Cloud jobs and the language limit. Reuse the base-only gap query and existing folder
   discovery, which requires a local override. Run `content-translation-gaps.test.ts` and check
   the payload with an enabled regional tag in `content-suggestion-collect.job.test.ts`. In
   `content-suggestion-store.list.test.ts`, check a pending base suggestion still matches its
   editor cell. Reuse customer fallback in order of full tag, base and venue main. Saving updates
   working menus, with the usual separate publish step for diners. Scope excludes language
   settings, schema, Cloud, published editions, receipts, kitchens and individual editors.
   [Gap query](../../../packages/menu/src/content-translation-candidates.ts#L66) ·
   [Cloud job](../../../packages/menu/src/content-suggestion-collect.ts#L357) ·
   [Customer fallback](../../../packages/shared/src/menu-document/customer-menu-presentation.ts#L18)

Estimate 150–230 product lines and 140–210 test lines, plus guides. Run changed behavior red then
green. After watcher clearance and slice 3, show the built page beside frame 6 and the editor’s UK
column and hint in desktop and 390 px light and dark captures. Lane P reviews them, then the owner
decides whether the built screens can land.
