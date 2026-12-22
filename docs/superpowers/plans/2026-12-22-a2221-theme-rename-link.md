# A2221 · Rename a theme opens as a link

Part of [A1844](../specs/2026-12-04-items-open-as-links-design.md) (owner, 4 December 2026, "i agree"). In Appearance → **Themes**, **Rename…** in a theme's ⋮ menu is a button with no address (`themes-card.ts:276`). When this lands, Ctrl-, Cmd- or middle-click opens Appearance in a new tab with that theme's name window over the page. A plain click does what it does today. My hours is a separate pull request.

## Reuse search

- `rg "ItemAddress"`: Rename on Menus (`menus-screen.ts:1160`) and Floor plans (`floor-plans-screen.ts:362`) already use it, at `/menus/rename/<id>` and `/floor-plans/rename/<id>`. Used as it is, at `/appearance/rename/<id>`.
- `rg "itemEditLink"`: Edit, one line above Rename, uses it. Used as it is, with `icon: "menu-rename"`. The ⋮ menu already opens a focused link with Space (`wt-row-actions.ts:794`).
- `rg "childNavigationScopes"`: Set menus and others use it so that opening or closing a window asks only about that window's own unsaved work (`child-editor-address.ts`). Used as it is.
- `rg "link_unavailable|link_refused" apps/dashboard/src`: the theme link's red box and both sentences exist in five languages (`appearance-screen.ts:166-173`). Used as they are, in a row of their own. No new words.
- Not used: the `edit/rename` pair in #6802 (`/…/style/<id>/edit/rename`). There Rename is a step inside the style window. Here it opens straight from a theme's row.

## Current design

Appearance `f1`–`f10`, [spec](../specs/2026-11-29-appearance-design.md), approved 29 November 2026 (DESIGN.md, Current drawings). Only the red box moves (below). In a trial build the link had the same text colour, size, height and icon position as **Make a copy…** beside it.

## Pieces used

`packages/ui/src/item-edit-link.ts`, `packages/ui/src/item-address.ts`, `child-editor-address.ts`, `dashboard-theme-name-dialog`, and `ListRefusalActions` with `wt-banner` (already on the page).

## How it behaves

The author and then a fresh reviewer each tried this design in a throwaway copy with the whole Dashboard running. Each line below was seen there, except the one about Forward, which describes the fix for a fault the reviewer saw.

- **Open.** A click adds one step to Back. If the theme editor is open, its address stays: `/appearance/theme/<id>/rename/<id>`.
- **Back, the window's own Back button, and Save** all close the window and return to the address before it. Focus returns to ⋮. Forward opens it again with the saved name. In a new tab, closing the window shows the Appearance page.
- **A refusal** keeps the window, the typed name and the address, as today.
- **A half-typed name.** Back asks. Keep keeps the name and address. Discard closes the window.
- **Unsaved work in the Look card.** Opening, closing or saving Rename asks nothing about it and keeps it. With step 3's branch in `dashboard-app.ts` taken out, the address never changed to Rename's.
- **Back while a save is being sent** does nothing, as on Menus and Floor plans. A saved name then closes the window; a refusal keeps it, and Back asks again. Without this, a reviewer pressed Back, chose **Discard changes**, and the discarded name was saved.
- **Forward to a rename address while another theme window or the logo's image library is open** drops the address and leaves that window alone, as Floor plans does (`floor-plans-screen.ts:380`).
- **A theme that has gone, or a person who may not edit**, gets the existing red box and the address returns to Appearance. The box sits in the page's flow between the page's heading and the Look card and moves what follows down, so it covers no control; before, it covered most of the Look card's **Edit** button. The Edit link's box moves with it. It goes with ✕, opening a theme's ⋮ menu, **Rename…**, **Add theme**, or opening the Look card's editor. ✕ puts focus on the page's heading. An address naming a missing theme and a rename keeps the red box while the name window opens.
- **Focus.** The name window opens with the caret at the end of the name, from a click and from an address.
- **A session that ends during a save** goes to the sign-in address at once.

## Steps

Write each test, see it fail for the stated reason, then change the code. Paths are under `apps/dashboard/src`.

1. **The link.** `screens/themes-card.actions.test.ts`: "Rename links to its own address; Ctrl-click leaves it to the browser; a plain click opens it" (fails: no anchor). Two tests there treat Rename as a button and change with it: "each kind of row offers its own items" and "the row menus are usable again after a refused request". Replace `#item(row, "rename", …)` with `itemEditLink`. Pass the ⋮ button as the opener, as now.
2. **The address.** `navigation.test.ts`: a row for `/appearance/theme/a/rename/b` (fails: `rename` is not read). Add the key `"theme-rename": "rename"`, named so because Menus already owns the key `rename`. `screens/appearance-screen.test.ts`:
   - "a fresh rename address opens the name window, and closing it leaves the Appearance page" (fails: nothing opens).
   - "a click adds one step, Back closes the window and returns focus to ⋮, and Forward opens it again" (fails: the address does not change).
   - "saving returns to the list once and does not open the window again" (same reason). Check that the window's `show` is not called after the save: a reopened window closes again, so its final state proves nothing.
   - A rename row in the existing "returns an unavailable theme link to the list" cases, for a gone theme and for no edit rights (fails: no red box).
   - "a live list refresh keeps the typed name", with the window opened from its address (fails: nothing opens).
   - "taking the page away leaves the rename address" (fails: there is no such address). Open the window with a click and remove only the page; with the whole Dashboard removed, or a fresh address, the test passes without the protection.
   - "Forward to a rename leaves an open copy window alone and drops the address" (fails: the address stays).

   The card tells the page when the window opens and closes, through one event. `ThemeNameRequest` gains an optional `closed` callback, called from the dialog's single `#close`. The page keeps the last rename address it acted on, as it does for `#linkedTheme`, and ignores a close once it is off the page.
3. **Unsaved work.** `dashboard-app.unsaved-changes.test.ts`, with the real leave question:
   - "Rename over an unsaved theme asks nothing and keeps the theme's changes" (fails first because the address does not change; after step 2 alone, because the leave check holds the change of address).
   - "Back with a half-typed theme name asks about the name only; Keep keeps it, Discard closes it".

   - "blocks Back while a theme name is being saved", once saved and once refused, modelled on "blocks Back while saving a floor plan set name" (fails: Back asks the question).

   Add `blocksNavigation(): true | undefined` to the page, a `saving` getter on the name window and one line in `#screenWrite` (`dashboard-app.ts:2845`), which chains with `??`, so the page returns `undefined` and never `false`. Add `navigationScopes` to the Appearance page through `childNavigationScopes`, and one branch for it in `dashboard-app.ts:2878-2891`. The name window registers its draft under itself (`id: this`) and gains an `open` getter, so the question can name it.
4. **Documents.** The guide's "either link in a new tab" covers the row and **Edit** only. Add one sentence to the Rename line in each `apps/server/src/guide/*/appearance.md`, then run `pnpm exec vitest run src/guide-content.test.ts` from `apps/server`:
   - en: Ctrl-click **Rename** (Cmd-click on a Mac) to edit the name in a new tab.
   - es: Para editar el nombre en otra pestaña, haz Ctrl-clic en esta opción (Cmd-clic en Mac).
   - ca: Per editar el nom en una pestanya nova, fes clic a **Canvia el nom…** amb Ctrl premut (Cmd al Mac).
   - ca-ES-valencia: Per a editar el nom en una pestanya nova, fes Ctrl-clic en **Canvia el nom…** (Cmd-clic en un Mac).
   - gl: Para editar o nome noutra lapela, mantén premida a tecla Ctrl (Cmd nun Mac) e fai clic nesta opción.

   Delete **Themes** → **Rename** from A1844 in `docs/backlog/dashboard.md` and "saved theme names" from `docs/backlog.md`. Keep My hours.

Then run the `appearance-screen`, `themes-card`, `look-card`, `theme-name-dialog`, `navigation` and `dashboard-app.unsaved-changes` suites, `scripts/product-file-size.test.ts` from the root, and typecheck `apps/dashboard`. No file nears its limit: `dashboard-app.ts` is at 3,898 of 4,000 lines, and the others are under 500 of 1,000.

#6802 (customer styles) landed first, and this branch was rebased onto it. It also let `childNavigationScopes` take several address words; one word works as before.

Lane P reads one before-and-after pair of the open ⋮ menu (1280 and 390 px, light and dark) and the window over a fresh address, before the landing request.

Description line:

- `Design rule change: in Appearance's Themes list, Rename… in a theme's ⋮ menu is a link with the same look. A new tab shows Appearance with that theme's name window open. A theme that has gone, or a person who may not edit it, gets the red box the theme's Edit link already uses. That box now sits in the page's flow under the page's heading and moves the Look card down, instead of floating over the Look card's Edit, so it covers no control. ✕ puts focus on the page's heading. The name window opens with the caret in the name field.`

## Land-check

The trial builds added 93 and 97 lines of product code. #6770 added 52 product and 241 test lines, and #6782 added 277 and 466.

Land-check:
product: 75-150
tests: 170-340
files:
- apps/dashboard/src/navigation.ts
- apps/dashboard/src/navigation.test.ts
- apps/dashboard/src/dashboard-app.ts
- apps/dashboard/src/dashboard-app.unsaved-changes.test.ts
- apps/dashboard/src/screens/appearance-screen.ts
- apps/dashboard/src/screens/appearance-screen.test.ts
- apps/dashboard/src/screens/themes-card.ts
- apps/dashboard/src/screens/themes-card*.test.ts
- apps/dashboard/src/widgets/theme-name-dialog.ts
- apps/dashboard/src/widgets/theme-name-dialog*.test.ts
- apps/server/src/guide/*/appearance.md
- docs/backlog.md
- docs/backlog/dashboard.md
- docs/superpowers/plans/2026-12-22-a2221-theme-rename-link.md
