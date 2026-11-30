# A1678 · Edit regional translations

On 29 Nov at 21:34, after seeing **Edit all** on English (United Kingdom) in frame 6 and hearing
that regional versions could not be edited, the owner said “land this and queue a task to add
support for regional versions” (Lane K `questions.md` and queue A1678). Build after A1654 slice 3
lands. Use its final kinds and owning-module adapters.
[Design §§4.4, 4.5 and 4.7](../specs/2026-11-28-languages-and-translations-design.md#44-products-and-menus--translations-frames-6-9) ·
[A1654 plan](2026-11-28-k-a1654-languages-and-translations.md)

1. **Read and save the full tag.** Use the enabled tags already saved by `checkedContentLanguages`.
   In `content-translation-targets.ts`, keep `readTranslationSettings` base-only by default and
   request the full list for the editor’s page, retained cells and batch. In
   `content-translation-cells.ts` validate canonical `contentLanguageTag` values for those calls and
   `content-translation-baseline.ts`. Reuse the transaction, stale checks and owning writers. Store
   `en-GB` in the existing name map alongside `en` (also in the unit abbreviation map when editing
   that field). Clearing deletes that key. Retain `menu.manage` and the save-origin check. In
   `apps/server/src/content-translations-api.test.ts`, start with an enabled `en-GB` read, save and
   clear that fails on the initial page read. Check another regional tag and the base survive, an
   exact batch retry works, and disabled tags, noncanonical tags and callers without `menu.manage`
   are refused on save. Exercise a product and a kind supplied by slice 3.
   [Saved settings](../../../packages/menu/src/content-languages.ts#L166) ·
   [Settings filter](../../../packages/menu/src/content-translation-targets.ts#L104) ·
   [Map writes](../../../packages/menu/src/content-translations.ts#L143) ·
   [Permission](../../../apps/server/src/menu-api.ts#L113) ·
   [Save origin](../../../apps/server/src/content-translations-api.ts#L163)

2. **Open the existing editor.** In `content-languages-screen.ts`, keep “Blank names use English”
   and open **All names** for the exact tag with the existing **Edit all**. Reuse paging, drafts and
   the main reference column. In `content-translations-window.ts`, name the regional tag’s base in
   the blank hint. Keep inherited text out of the input value. Show every language can expose
   regional columns. In `content-translations-dialog.ts` and `content-translation-pages.ts`, keep
   Missing in and Missing in any language on base languages. Start red in
   `content-languages-screen.test.ts` on the absent link and in
   `content-translations-window.test.ts` on a blank UK field naming the venue’s main language
   instead of English. Use a Catalan-main fixture as in frame 6. Update the English and Spanish
   `content-and-images.md` guides.
   [Row action](../../../apps/dashboard/src/screens/content-languages-screen.ts#L373) ·
   [Grid input](../../../apps/dashboard/src/widgets/content-translations-window.ts#L375)

3. **Keep the existing counting, automation and publishing rules.** Keep `mainContentLanguages` in
   `content-translation-candidates.ts` and on the job side of `content-translation-targets.ts`. In
   `content-suggestion-store.ts`, return editor configuration and matching cell tokens for
   suggestion review while preserving base-language eligibility. Regional tags stay manual and out
   of Cloud targets, examples and the 20-language limit. Reports count base-language gaps. Folder
   discovery still requires a local override. A regional key can satisfy that rule, and the folder
   inherits its source menu’s wording for keys it omits. In `content-translation-gaps.test.ts` and
   `content-suggestion-collect.job.test.ts`, pin the base counts and job payload with a distinct
   regional value, including a folder with a base override. In `content-suggestion-store.list.test.ts`,
   assert that a pending base suggestion
   returns the same token as its editor cell when a regional version is enabled. Customer reads
   already choose full tag, then base, then venue main and any staff fallback. Extend
   `apps/server/src/customer-menu-public.test.ts` to check the UK wording appears only after
   publishing and clearing it takes effect only after republishing. Run the recorded-sale assertions
   in `till-api.receipt.test.ts`. Scope excludes language settings, schema, Cloud, receipt and
   kitchen changes, and individual editors.
   [Gap query](../../../packages/menu/src/content-translation-candidates.ts#L53) ·
   [Cloud job](../../../packages/menu/src/content-suggestion-collect.ts#L357) ·
   [Suggestion review](../../../apps/dashboard/src/widgets/content-translations-pages.ts#L345) ·
   [Public edition](../../../apps/server/src/customer-menu-public-view.ts#L60) ·
   [Fallback](../../../packages/shared/src/menu-document/customer-menu-presentation.ts#L18) ·
   [Receipt snapshots](../../../packages/shared/src/content-languages.ts#L239)

Estimate 150–230 product lines and 140–210 test lines, plus guides. Run each changed behavior red
then green. Lane K’s 30 Nov 02:58 direction calls for Claude’s plan read and watcher clearance
before building. Put the built page beside frame 6, with the editor open in separate captures. Show
desktop and 390 px in light and dark to Lane P, then get the owner’s built-screen OK before landing.
