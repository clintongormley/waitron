# A2221 · Adjust framing opens as a link

Part of [A1844](../specs/2026-12-04-items-open-as-links-design.md) (owner, 4 December 2026, "i agree"). The [A2221 inventory](2026-12-21-a2221-links.md) names two places in Image library that open **Adjust framing** by a click handler with no address: the photo's ⋮ menu (`image-library.ts:1451`) and the upload warning for a very wide or tall photo (`image-upload-results.ts:84`). When this lands, Ctrl-, Cmd- or middle-click on either opens the photo's Adjust framing window in a new tab. A plain click does what it does today: Edit photo opens with Adjust framing over it.

**Adjust framing** inside Edit photo stays a button. It changes the mode of an open draft and opens no item.

## Reuse search

- `rg "framing|photoHref|followPhoto|DialogEntryHistory" packages/media/src/dashboard`: Edit photo already has an address, `/images/photo/<photo>/view/edit`, opened, closed and refused by `#restorePhoto`, `#openPhoto` and `DialogEntryHistory`. Used and extended with one more view word, `framing`. No new address key and no change in `apps/dashboard`: the `view` word is already read by `imagePath`.
- `rg "itemEditLink"`: the ⋮ menu's Edit uses it one line above. Used as it is, with its `icon` option.
- `rg "rewrite\("`: `NavigationGuard.rewrite` changes the address without the leave question, as `saveListView` does. Used for the step from Adjust framing back to Edit photo.
- Not used: `ItemAddress` and `ChildEditorAddress`, because the photo's own address already carries the window.

## Current design

Image library `f1`–`f11`, [spec](../specs/2026-11-28-image-library-design.md), approved 28 November 2026. Two words change colour. Edit in a photo's ⋮ menu was teal, because the page's link colour overrode the menu's, and is now the menu's normal text colour, as Adjust framing stays. Rename in a floor plan set's ⋮ menu had the same defect and gets the same fix (found in review).

## Pieces used

`packages/ui/src/item-edit-link.ts`, `packages/ui/src/dialog-entry-history.ts`, `packages/ui/src/navigation-guard.ts`, `wt-button` with `href` and `data-own-click`, `ListRefusalActions` (already on the page), and `photoHref` and `followPhoto` in `image-address.ts`.

## Steps

Write each named test in `packages/media/src/dashboard`, see it fail for the stated reason, then change the code. `image-library.ts` is at 1,498 of 1,500 lines. Formatted, the ⋮ link is two lines longer than the button it replaces, so `#frameImage` goes and `#edit` takes an argument that opens the framing window. Raise nothing.

1. **Links.** `image-library.test.ts`: "Adjust framing in the photo's menu links to its own address; Ctrl-click leaves it to the browser; a plain click opens it" (no anchor today). `image-library.batch.test.ts`: the Adjust framing row of "opens the right photo from the upload result's $action action" gains the `href` and Ctrl-click checks its two sibling rows have. Add `framingHref` beside `photoHref`, whose callers (one is in `apps/dashboard`) stay as they are.
2. **Open from the address.** `image-library.framing.test.ts`: "a fresh framing address opens Edit photo with Adjust framing over it". `#restorePhoto` treats `framing` as `edit`, then opens the framing window. Add a framing row to the existing test for a photo that has gone (`image-library.test.ts:2640`). It passes today and is a regression check.
3. **Close and Back.** `image-library.framing.test.ts`: "a click adds one history step at the framing address, and Back closes both windows"; "Cancel and Done move the address to Edit photo, and closing Edit photo returns to the list". Both assert the framing address first. `#openPhoto` writes the view it opens. `#closeFraming` moves a framing address to `edit` in place, without a history step, through a small function in `image-address.ts`: `NavigationGuard.rewrite`, or `history.replaceState` keeping the state where there is no guard. It acts only outside the picker and only on this photo's framing address, with a framing row in the picker test at `image-library.test.ts:2686`. Framing opened inside Edit photo leaves the address alone.
4. **Unsaved work.** With a real `NavigationGuard`, as `image-library.test.ts:1899` sets one up: "Done with a changed framing, opened from its address, asks nothing and keeps the change". It must fail if step 3 uses `UrlStateController.write`, which asks.
5. **Documents.** Add **Adjust framing** to the existing sentence about opening a photo in a new tab in each language's Content and images guide. Delete Adjust framing from A1844 in both backlog files. Run `pnpm exec vitest run src/guide-content.test.ts` from `apps/server`.

Then run every `image-library*` and `photo-framing*` suite in `packages/media`, `scripts/product-file-size.test.ts` from the root, and typecheck `packages/media`.

Description line:

- `Design rule change: in Image library, Adjust framing in a photo's ⋮ menu and in an upload warning is a link with the same look. A new tab shows Edit photo with Adjust framing open over it.`

## Land-check

Land-check:
product: 15-45
tests: 50-150
files:
- packages/media/src/dashboard/image-address.ts
- packages/media/src/dashboard/image-library-styles.ts
- packages/media/src/dashboard/image-library.ts
- packages/media/src/dashboard/image-upload-results.ts
- packages/media/src/dashboard/image-library*.test.ts
- apps/server/src/guide/*/content-and-images.md
- apps/server/src/guide/gl/kitchen-service.md
- packages/venue-service/src/dashboard/floor-plans-screen.ts
- packages/venue-service/src/dashboard/floor-plans-screen.test.ts
- docs/backlog.md
- docs/backlog/dashboard.md
- docs/superpowers/plans/2026-12-22-a2221-framing-links.md
