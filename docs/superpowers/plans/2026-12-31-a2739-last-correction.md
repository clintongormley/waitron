# A2739 part 2 · Correct what is live now

## Reuse search

`rg -l 'patchLiveMenu|patchFieldValue|fixedLanguages|baseVersionId|dropNotice|wt-notice' apps packages docs/developers`
found the live write and item labels below. Keep `optional-translations.ts` validation. Its merge replaces all enabled languages.
Menu Save’s “Saved … without” assumes a save. Use the list notice from `screens/find-customer-copy.ts` instead.

- **Current design** — [§§2–4](../specs/2026-12-31-a2739-simpler-live-menu-design.md#2-the-last-correction-wins). Owner agreed names, last write and fewer checks on 31 Dec 2026. Watcher 22:14 includes photos. The spec records no objection to named omissions. Keep A1151’s plain Patch window. [Menus list and editor](../../design/dashboard-menus.md#current-drawings), approved 24 Nov 2026, list no separate Patch frame.
- **Pieces used** — `packages/ui-core/src/components/wt-{modal,input,button,form-actions}.ts` for window, search, buttons and errors. Dashboard widgets `menu-patch-tree.ts`, `form-fields.ts`, `image-upload.ts`, `dashboard-read-notice.ts` and `menu-patch-review.ts` for rows, fields, photos, retry and review.

## One pull request

`git diff 3455b52771 1f3682d322` (A2735) changes test setup to `saveFolder`. No production dependency. Reconcile those calls on rebase.
Watch each case fail then pass, one suite at a time (`--maxWorkers=2`).

- [ ] **Every copy** in `menu-patch.test.ts`. In `menu-patch.ts` replace shown names and photos everywhere, preserving folder settings. Merge only edited keys per copy, clearing explicit blanks. In `menu-document.ts` and its test, Preview attributes changed folder-controlled displays to the containing menu once, shows nothing when settings catch up to identical displayed values and still shows real edits. Republish restores folder settings.
- [ ] **Last correction** in `menu-patch.live.test.ts`. After `settleDue` in `menu-publication.ts`, skip missing targets and newly variant-priced dishes’ ordinary prices before photo lookup. Return skipped indexes. Publish surviving changes with schedules intact. Identical or all skipped succeeds without creating a version.
- [ ] **Changes only** in `menu-api.menu-patch.test.ts` and `client-routes.test.ts`. Drop Patch’s version and obsolete refusals. Trace dialog and draft before deleting §3 checks and tests. Report reachable exceptions. Keep §3 value, permission, deleted-menu and own-key checks. Keep refusing old declarations even alongside prices (menu and route tests).
- [ ] **Product question** in `declaration-correction.test.ts`. Trace Save and Update now, retire only unreachable missing-product checks and cases. Keep real corrections and kitchen slips.
- [ ] **Opening snapshot** in `menu-patch-dialog.test.ts`. Read once with initial retry and unpublished message. Freeze opening languages through form, Review and send, even when disabled later. Remove Reload, follow, rebase and folder locks. State in guide and PR that the first copy supplies the value and leaving it unchanged does not align differing copies.
- [ ] **Omissions after close** in `menus-screen.test.ts`. Map indexes via `itemNames` before closing. Render `packages/ui/src/components/wt-notice.ts` from `menu-patch-tree.ts` on the list. “Corrections left out for {names}.” or “No corrections applied. We left out {names}.”
- [ ] Update five languages and guides, route docs, A1151 and backlog. Report box and window decision counts before and after. Full review and Lane P before push. No migration, reset or fiscal change. Estimated additions below.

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
