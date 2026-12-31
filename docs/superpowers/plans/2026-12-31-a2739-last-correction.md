# A2739 part 2 · Correct what is live now

## Reuse search

`rg -l 'patchLiveMenu|patchFieldValue|fixedLanguages|baseVersionId|dropNotice' apps packages docs/developers` found `menu-publication.ts`’s live read, publish and reschedule steps to keep. Extend `menu-patch.ts`’s search for every copy. Reuse `validateOptionalTranslations` from `optional-translations.ts`. The existing merge replaces all enabled languages, so Patch will replace only the languages sent. Reuse `menu-patch-review.ts`’s `itemNames` and `menu-structure-save.ts`’s notice for items left out.

- **Current design** — [§§2–4](../specs/2026-12-31-a2739-simpler-live-menu-design.md#2-the-last-correction-wins), approved 31 Dec 2026. [Menus list and editor](../../design/dashboard-menus.md#current-drawings), `shots/menus-list-tabs-desktop.png` and `menu-editor-mock-{6,7,9}.png`, approved 24 Nov 2026. No separate Patch drawing listed. Keep the plain window (A1151, 27 Oct 2026).
- **Pieces used** — `packages/ui-core/src/components/wt-{modal,input,button,form-actions}.ts` for the window, search, buttons and errors. Dashboard `widgets/menu-patch-tree.ts`, `form-fields.ts`, `image-upload.ts`, `dashboard-read-notice.ts` and `menu-patch-review.ts` for rows, fields, photos, retry and review.

## One pull request

**A2735** — `git diff 3455b52771 1f3682d322` shows separate production calls but replaces `setIncludeFolder` in our tests. No production dependency. When A2735 lands, recheck our tests using `saveFolder` from `packages/menu/test/menu-structure-fixture.ts`. Keep part 1’s product question and kitchen updates.

Watch each named test fail, then pass, one suite at a time (`--maxWorkers=2`).

- [ ] **“Every copy takes the name and photo”** in `packages/menu/src/menu-patch.test.ts`. Remove `takesChange`, `fixedLanguages` and per-language copy selection. Preserve untouched translations on each copy and clear only explicitly emptied translations. Leave folder settings intact. **“Preview distinguishes a correction from a folder edit”** in `menu-document.test.ts` checks both directions and the next publish restoring folder settings.
- [ ] **“The last correction wins on the version now due”** in `menu-patch.live.test.ts`. In `menu-publication.ts` apply changes after `settleDue`. Return skipped change indexes, including a dish price that now needs variants. Publish the rest. All skipped or already live succeeds without a new version or rescheduling. Keep scheduled dates and content.
- [ ] **“Patch takes changes alone and reports omissions”** in server `menu-api.menu-patch.test.ts` and dashboard `client-routes.test.ts`. Remove `baseVersionId` from Patch. Trace `menu-patch-dialog.ts` and `menu-patch-draft.ts` before dropping list, kind, field, ID, value-type, set-menu and unpublished checks and their tests. Trace the product question too before removing its missing-product refusal from `declaration-correction.ts`. Keep permission, deleted-menu, blank-name, price, text, missing-photo and inherited-key checks. Report any reachable exception.
- [ ] **“Keep the opening version and send only edited languages”** in `menu-patch-dialog.test.ts`. Keep Try again and save text even if its language was switched off. Remove Reload, newer reads, `rebase`, `follow`, `settled`, folder locks and their messages. **“Name skipped items after closing”** in `menus-screen.test.ts` covers partial and total omissions. Pass names through `menu-patch-tree.ts` and keep the notice outside the window.
- [ ] Update all staff languages, guides, route documentation and A1151. Remove A2739 from the backlog. Report before/after decision counts for box and window. Full review and Lane P pictures before push.

Estimate **150–300 product lines and 220–430 test lines added**, with more removed. No migration, reset or fiscal change.

```
Land-check:
product: 150-300
tests: 220-430
files:
- packages/menu/src/menu-patch*.ts
- packages/menu/src/menu-publication.ts
- packages/menu/src/menu-document*.ts
- packages/menu/src/menu-navigation*.ts
- packages/menu/src/declaration-correction*.ts
- packages/menu/src/errors.ts
- packages/menu/src/index.ts
- packages/menu/src/delete.db.test.ts
- packages/menu/src/personal-data.test.ts
- packages/menu/src/published-declarations.test.ts
- packages/menu/src/set-menu-document.test.ts
- packages/venue-service/src/zone-offers.set-menus.test.ts
- apps/server/src/menu-publishing-routes.ts
- apps/server/src/menu-api-errors.ts
- apps/server/src/menu-api.menu-patch.test.ts
- apps/server/src/menu-patch-open-lines.test.ts
- apps/server/src/declaration-correction.test.ts
- apps/dashboard/src/api/menu-api.ts
- apps/dashboard/src/api/client-routes.test.ts
- apps/dashboard/src/api/live-queries*.ts
- apps/dashboard/src/widgets/menu-patch*.ts
- apps/dashboard/src/widgets/menu-structure-save.ts
- apps/dashboard/src/widgets/form-fields.ts
- apps/dashboard/src/screens/menus-screen*.ts
- apps/dashboard/src/dashboard-app.unsaved-changes.test.ts
- apps/dashboard/src/i18n/codes*.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/menu-publishing*.ts
- packages/db/src/english-only-dashboard-widgets-keeps.ts
- scripts/product-file-size-limits.json
- apps/server/src/guide/*/products.md
- docs/developers/product-categories.md
- docs/backlog.md
- docs/backlog/menu.md
- docs/superpowers/plans/2026-12-31-a2739-last-correction.md
```