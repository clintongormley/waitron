# A2735 · Remove twelve unused menu requests

> 2027-01-01 (A2776). The November split maps and mover are retired. To replay a split, use the map and mover from the commit that added that map. Find it with `git log -1 --diff-filter=A -- scripts/<map>-split.json`.

## Reuse search

Searches on A2734 (#8141) at `cdc4ae1ab9`

```
rg -l 'sections/|section-members/|saveMenuStructure|menu-sections-routes' apps packages scripts docs
rg -lw 'placeSetMenu|createSectionIn|updateSection|deleteSections?|setIncludeFolder|listSectionMembers|addSectionMember|moveSectionMember(sInto)?|removeSectionMembers|listMembers|moveMembersInto|moveMember|replaceMember|addSectionProducts|removeSectionMember' apps packages scripts
```

No screen caller surfaced for the twelve. Keep both live calls under `/management-api/sections/:id/members` —
`POST /products` for Add to menus (`products-screen.ts:669`) and `DELETE /:memberId` for set-menu dishes
(`set-menu-dishes.ts:304`). Leave the historical split instructions in `scripts/*-split.json` alone.
Reuse A2734's `PUT /management-api/menus/:id/structure` and the retired-price 404 cases in `menu-api.test.ts`.

## Goal and order

Remove exactly the [twelve requests in the spec](../specs/2026-12-31-a2734-simpler-menu-save-design.md#a2735-delete-the-menu-requests-no-screen-uses)
in one PR. Build on #8141 now, rebase onto main once it lands, then request landing. No screen, fiscal or migration changes.

- [ ] Before each deletion, repeat both searches. List commands and findings per method and address in the PR. The watcher found no Cloud callers at `1b9a7e776` (lane G questions, 31 December 20:30).
- [ ] Before dropping any old test, prove each rule Save retains in `menu-structure-save.test.ts` or `menu-api.structure-save.test.ts`. Extend “refuses %s at the submitted row” for duplicate includes and set menus alongside dishes, loops and invalid names, colours and photos. Check codes, row paths, permissions and rollback. Preserve order, IDs, prices and folder settings across moves, missing Home shortcuts, updates to including menus, folder inheritance versus clearing, draft translations and published photos. Keep `menu-api.full-manifest.test.ts` checking categories and kitchen routing.
- [ ] Move ordinary menu setup to Save. Model `menu-structure-fixture.ts` on `menu-home-fixture.ts`. Read with `readMenuStructure` and `menuPrices`, edit only owned rows, then call `saveMenuStructure` with explicit dish and variant prices. For list reads use the members from `readSection`. Keep other editors' translation checks and dashboard assertions that edits wait for Save.
- [ ] Keep set menus out of that helper (`operations.ts:777` refuses them). In `set-menu-document.test.ts` use `renumber` on reordered members to preserve supplements and the preview assertion. In `set-menus.dishes.test.ts` retire only the move and replace writes from the timestamp case. Keep the stamp check after each remaining write, including remove and add.
- [ ] In `menu-api.test.ts` require plain `404 Not Found` for all twelve signed-in requests and `false` from `outsideManagement`. Watch both checks fail while the routes exist. Keep both live routes allowed remotely and test permissions, add counts, set-menu lines and removal locally.
- [ ] Remove the twelve handlers, unused locale argument, body readers, `memberRef`, `numberField`, client methods including `placeSetMenu`, remote entries and two diagnostic paths. Rerun the route tests and `client-routes.test.ts`.
- [ ] Delete the spec's eight menu functions, `writableMember`, `moveMemberTo`, replacement-only checks and unused exports. Keep `createSectionIn`, `readSection`, `addMember`, `addProducts`, `removeMember` and `removeMembers` for demo data, products and menu deletion. Update the route table and surrounding instructions. Remove A2735 and the “After A2735” note from the backlog.
- [ ] With the last callers gone, remove the previous-name merge in `checkedOverrides`. Keep `sectionPatchValues` merging stored names for `updateMenuDetails`. Remove the position argument from `createSectionIn`, `addMember` and `insertMember`, their insertion branch, `requirePosition` and `requireIndex`. Remove the unused demo language argument from `createSectionIn`, add lemonade before Beer in `menus-fixture.ts` and use Save for remaining order-dependent setup. Rerun affected tests and typecheck the callers.
- [ ] Rerun the Save pair, all changed suites below, `cloud-remote.test.ts` and `instrument-fetch.test.ts` one package at a time with `pnpm --filter @waitron/<package> exec vitest run <files> --maxWorkers=2`. Check test counts and failures. One Claude read before requesting landing.

Estimated lines added / removed — product 5–35 / 520–680, tests 400–800 / 1,900–2,800, test support 90–150 / 1–5. Documentation is separate.

```
Land-check:
product: 5-35
tests: 490-950
files:
- apps/dashboard/src/api/menu-api.ts
- apps/dashboard/src/api/client-routes.test.ts
- apps/dashboard/src/screens/menus-screen*.test.ts
- apps/server/src/menu-api.ts
- apps/server/scripts/demo-seed/seed-menus.ts
- apps/server/src/menu-request-fields.ts
- apps/server/src/menu-sections-routes.ts
- apps/server/src/cloud-remote-management.ts
- apps/server/src/menu-api*.test.ts
- apps/server/src/custom-item-hidden-routes.test.ts
- apps/server/src/configuration-transfer.test.ts
- apps/server/src/content-translations-api.test.ts
- apps/server/src/declaration-correction.test.ts
- apps/server/src/party-allergy.test.ts
- apps/server/src/set-menu-stranded-dish.test.ts
- apps/server/src/till-api*.test.ts
- apps/server/src/till-sale.test.ts
- apps/server/src/working-order.test.ts
- packages/diagnostics/src/path-patterns.ts
- packages/diagnostics/src/instrument-fetch.test.ts
- packages/menu/src/index.ts
- packages/menu/src/sections.ts
- packages/menu/src/section-members.ts
- packages/menu/src/include-folder.ts
- packages/menu/test/menu-structure-fixture.ts
- packages/menu/test/menus-fixture.ts
- packages/menu/src/sections*.test.ts
- packages/menu/src/include-folder.db.test.ts
- packages/menu/src/menu-*.test.ts
- packages/menu/src/set-menu*.test.ts
- packages/menu/src/content-*.test.ts
- packages/menu/src/optional-editor-maps.test.ts
- packages/menu/src/delete.db.test.ts
- packages/media/src/image*.test.ts
- packages/venue-service/src/set-menu-copies.test.ts
- docs/developers/product-categories.md
- docs/backlog.md
- docs/superpowers/plans/2026-12-31-a2735-menu-requests.md
```
