# A2221 part 2 · Live menu changes and customer styles open as links

Ctrl-, Cmd- or middle-click opens each item in a new tab, already open. A plain click does what it does today, and the browser's Back button closes the window. Rules: [links spec](../specs/2026-12-04-items-open-as-links-design.md) D2.1 (Back closes), D2.4 (one line when the item has gone), D2.6 (links outside tables).

| Place | Plain click today | Address to add |
| --- | --- | --- |
| **Patch live menu…** in a menu's ⋮ on the Menus list | Opens the live menu window | `/menus/patch/<menu>` |
| An item in that window's tree, or a variant under its product | Shows the item's form | `/menus/patch/<menu>/item/<item key>` |
| **Change…** on a menu's Customer menu tab | Opens the Customer menu style window | `/menus/menu/<menu>/view/customer-menu/style/<style>` |
| **Rename…** in that window | Shows the name field | the same with the style's own id, then `/edit/rename` |

- Set menus draws the same style window (`set-menus-screen.ts:517`), so **Change…** and **Rename…** get the same words after `/set-menus/menu/<menu>/view/customer`. Otherwise one button would be a link on one page only.
- The venue default is not a saved style, so its address word is `venue-default`. **Rename…** names the style itself, never `venue-default`, so its link still renames that style after another becomes the default.
- Unsaved work stays in the original tab. The new tab reads what is saved.
- Both windows need `menu.manage`, as their pages do (`dashboard-app.ts:338,343`; `menu-api.ts:99,117`; `menu-customer-style-routes.ts:32`). Someone without it gets their first permitted page, as with every Menus address. Nothing to add.

A fresh reviewer prototyped the first pull request, and tested the second one's address logic with a real `NavigationGuard`, on 22 December 2026.

## Reuse search

- `rg "ItemAddress|ChildEditorAddress|childNavigationScopes|DialogEntryHistory|ListRefusalActions|leftToBrowser|pressLinkOnSpace" apps/dashboard/src packages/*/src`:
  - **Used:** `DialogEntryHistory`, `ListRefusalActions`, `leftToBrowser`, `data-own-click`.
  - **Extended:** `childNavigationScopes`, to take several address words; `pressLinkOnSpace`, which tests `event.target` and so does nothing on a `wt-button`, whose anchor is inside its shadow root.
  - **Not used:** `ItemAddress`, which holds one word and cannot also clear the item or rename word.
- `rg "itemEditLink"`: **not used** for Patch. Inside `wt-menu-row` only a `wt-button` is supported (`design-system.md:2200-2207`). The model is `account-menu.ts:105-166`: `wt-button` with `href` and `data-own-click`.
- `rg "clearStructureAddress"`: **extended** with the new words, which clears them at its existing sites in `menus-screen.ts`.
- `rg "guard.rewrite"`: `MenuStructureAddress.rewrite` and `clearMissing` (`menu-section-address.ts`) are **the model** for changing an address in place. `leaveFramingAddress` does the same (#6770).
- `rg "renderCustomerOnlineEditor"`: finds the second page that draws the style window.
- `rg "menuClashesAddress|setMenuVariantsPath"`: **the model** for the path functions in `navigation.ts`.

## Current design

From [DESIGN.md, Current drawings](../../../DESIGN.md#current-drawings):

- Menus and Set menus lists: `menus-list-tabs-desktop.png`, [spec](../specs/2026-11-24-menus-list-tabs-design.md), approved 24 November 2026; phones, 12 December 2026.
- Menu editor: `menu-editor-mock-6`, `-7`, `-9`, [spec](../specs/2026-11-24-menu-editor-redesign-design.md), approved 24 November 2026. Line 68 puts Patch in the row's ⋮.
- Customer menu tab and style: `guest-menu-mock-19`, `-20`, [spec](../specs/2026-11-24-customer-menu-design.md), approved 24 November 2026.
- Live menu window: no drawing. The window as built on main at `cbc5eb7f26` is the design; the owner said it "is an emergency tool and stays plain" (`docs/backlog/menu.md:238`, 27 October 2026).

No look changes. Each link keeps its button's look.

## Pieces used

- `packages/ui/src/`: `dialog-entry-history.ts`, `list-refusal-actions.ts`, `app-links.ts`; `wt-button`, `wt-menu-row`.
- `apps/dashboard/src/`: `screens/menu-section-address.ts`, `screens/child-editor-address.ts`, `navigation.ts`, `widgets/menu-patch-tree.ts`, `widgets/menu-patch-draft.ts`.
- New: `apps/dashboard/src/screens/menu-window-address.ts`, made in PR 1 and extended in PR 2.

## Split

Two pull requests, in this order. A2230's three parts, each one place, landed at 168/401, 126/391 and 227/480 added product and test lines, so two places would pass 700. Together they share `menu-window-address.ts` and the documents.

No size limit is raised. `menu-patch-dialog.ts` is at 1,250 of 1,250 lines, `menus-screen.ts` at 3,486 of 3,500 and `dashboard-app.ts` at 3,894 of 4,000. `menu-customer-style-dialog.ts` is at 949 of 1,000.

In every step, write the named test, see it fail for the stated reason, then change the code. Run commands from `apps/dashboard` unless a step says otherwise.

## PR 1 (Task A): Patch live menu

1. **Make room.** No behaviour change, so no new test.
   - From `menus-screen.ts`, move the body of `#renderPatchAction` (about 17 lines) to `widgets/menu-patch-tree.ts`.
   - From `menu-patch-dialog.ts`, move the variants list in `#renderForm` (about 22 lines) to `widgets/menu-patch-tree.ts`. (`refusedLanguage` already moved to `widgets/menu-patch-refusals.ts` in #6764.)
   - Run `pnpm exec vitest run src/widgets/menu-patch`, then `pnpm exec vitest run scripts/product-file-size.test.ts` from the root.
2. **Address.** `navigation.test.ts`: "a live menu address survives a round trip, with and without an item". Fails because `patch` is not a Menus word.
   - Add `patch` and `patch-item` (written `item`) to the Menus words, and `menuPatchPath(menuId, itemKey?)`. The item key is `targetKey` (`menu-patch-draft.ts:123`).
   - Add both words to `clearStructureAddress`, and spread that constant in the `menus` case of `dashboard-app.ts:2707`.
   - Run `pnpm exec vitest run src/navigation.test.ts`.
3. **Space key.** `packages/ui/src/app-links.test.ts`: "Space presses a link drawn by a `wt-button`". Fails because `event.target` is the host element. Read `event.composedPath()[0]` instead, and correct the sentences in `design-system.md:475-490` and `shared-pieces.md:281`, which says a `wt-button` link belongs outside a row menu. From `packages/ui`, run `pnpm exec vitest run src/app-links.test.ts`.
4. **Links.** `menu-patch-dialog.test.ts`: "each tree item and variant links to its own address; Ctrl-click leaves it to the browser; a plain click shows its form". `menus-screen.test.ts`: the same for Patch in the ⋮. Both fail because these are buttons with no `href`.
   - One helper in `menu-patch-tree.ts` draws tree items and variants as `<a data-own-click>`, keeping `aria-current`. Patch is a `wt-button` with `href` and `data-own-click`. Tree items and variants pass `pressLinkOnSpace` to `keydown`, because each is a button today; Patch leaves Space to its ⋮ menu, which handles it since #6784. Test Space as well as Enter.
   - Add `text-decoration: none` to `.node` in `menu-patch-dialog-styles.ts`. `.link` is already underlined.
   - Change these from button to link, as strict as now: `menu-patch-dialog.test.ts` (the `nodes` helper at 194; 731, 735), `menu-patch-dialog.a11y.test.ts` (63, 104, 151, 203, 265, 314), `menu-patch-dialog.unsaved.test.ts` (78, 86, 189). Check the ⋮ label list at `menus-screen.test.ts:3249`.
   - Run `pnpm exec vitest run src/widgets/menu-patch src/screens/menus-screen.test.ts`.
5. **Open, close and Back.** `menus-screen.test.ts`, modelled on the Rename address suite (11812-11960). All fail because opening the window leaves the address alone.
   - Tests: "Patch adds one history entry, and × and Back each close the window"; "a fresh address opens the window over the list"; "a missing menu shows one line and clears the address"; "a list refresh between Close and the address changing does not reopen the window"; "opening Patch clears an earlier red box"; "opening a menu, going back to the list, changing tab and pressing Menus each clear the words".
   - `MenuPatchAddress`, in the new file, owns a `DialogEntryHistory` on `patch`. A click writes the address; `#checkAddress` then sets `patching`.
   - Check that the menu exists only as its address opens, with Rename's readiness conditions. Remember the opened menu until the address drops it.
   - Without a navigation guard, `pushState` fires no event, so the click calls `#checkAddress` itself. Closing also clears `patch-item`.
   - A missing menu uses `menus.link_unavailable`, a set menu `menus.unavailable`. An unpublished menu keeps the window's present sentence.
6. **The item in the address.** `menu-patch-dialog.test.ts`: "an item address shows that item's form when the live menu loads"; "picking another item changes the address, adds no history entry and asks nothing"; "an item that has gone shows one line and clears its word". Fail because the window reads no address.
   - Read the item once, at the first live version of an opening. After that, only while the window is open, `updated()` moves the address whenever `picked` changes, which also covers the picks made by Review and by a refusal.
   - Change it with the navigation guard's `rewrite`, or `history.replaceState` where there is no guard. An ordinary write would ask about the staged changes. `patch` itself stays the same, so the window still owns its history entry.
   - If a later refresh removes the picked item, the window behaves as it does today.
   - The line sits in the window's existing bottom message and goes at the next pick. New string `menu_patch.item_unavailable`, in every language table and `t.test.ts`:
     - en: This item is no longer in the live menu.
     - es: Este elemento ya no está en la carta publicada.
     - ca: Aquest element ja no és a la carta publicada.
     - ca-ES-valencia: Este element ja no està en la carta publicada.
     - gl: Este elemento xa non está na carta publicada.
   - Run `pnpm exec vitest run src/widgets/menu-patch src/i18n/t.test.ts`.
7. **Unsaved work.** `dashboard-app.unsaved-changes.test.ts`, modelled on `mountMenuList` (2740-2830): "Back with a staged change asks once, and Stay keeps the window, its item and the change"; "Back while Put live is sending leaves the window open and asks nothing". The second fails because `blocksNavigation` (`menus-screen.ts:1426`) covers only the menu form.
   - Give the dialog a public getter for its sending state and include it there. Back is refused, not queued; the person presses it again.
   - No `navigationScopes` are needed: on the list, this window's changes are the only unsaved work.
   - Run `pnpm exec vitest run src/dashboard-app.unsaved-changes.test.ts`.
8. **Documents.** Add one sentence under `{#patch-live-menu}` in each `products.md`, then trim "live menu changes" from both backlog files. From `apps/server`, run `pnpm exec vitest run src/guide-content.test.ts`.
   - en: Ctrl-click **Patch live menu…** or an item in the window (Cmd-click on a Mac) to open it in a new tab.
   - es: Para abrir la corrección o uno de sus elementos en una pestaña nueva, mantén pulsada la tecla Ctrl (Cmd en Mac) y haz clic en **Corregir la carta publicada…** o en el elemento.
   - ca: Fes Ctrl+clic a **Corregeix la carta publicada…** o a un element de la finestra (Ordre+clic en un Mac) per obrir-lo en una pestanya nova.
   - ca-ES-valencia: Fes Ctrl+clic en **Corregix la carta publicada…** o en un element de la finestra (Ordre+clic en un Mac) per obrir-lo en una pestanya nova.
   - gl: Preme con Ctrl (Comando nun Mac) en **Corrixe a carta publicada…** ou nun elemento da xanela para abrilo noutra lapela.

Description line:

- `Design rule change: on the Menus list, Patch live menu… in a menu's ⋮ is a link with the same look, and so is each item and variant in its window. A new tab shows the list with that window open at that item. If the menu has gone, the list's red box says so. If the item has gone, the window says "This item is no longer in the live menu."`

### PR 1 Land-check

Land-check:
product: 120-200
tests: 250-420
files:
- packages/ui/src/app-links.ts
- packages/ui/src/app-links.test.ts
- apps/dashboard/src/navigation.ts
- apps/dashboard/src/navigation.test.ts
- apps/dashboard/src/dashboard-app.ts
- apps/dashboard/src/dashboard-app.unsaved-changes.test.ts
- apps/dashboard/src/screens/menu-window-address.ts
- apps/dashboard/src/screens/menu-section-address.ts
- apps/dashboard/src/screens/menus-screen.ts
- apps/dashboard/src/screens/menus-screen.test.ts
- apps/dashboard/src/widgets/menu-patch-dialog.ts
- apps/dashboard/src/widgets/menu-patch-dialog-styles.ts
- apps/dashboard/src/widgets/menu-patch-tree.ts
- apps/dashboard/src/widgets/menu-patch-dialog*.test.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/menu-publishing.ts
- apps/dashboard/src/i18n/strings/menu-publishing-gl.ts
- apps/dashboard/src/i18n/t.test.ts
- apps/server/src/guide/*/products.md
- docs/developers/design-system.md
- docs/developers/shared-pieces.md
- docs/backlog.md
- docs/backlog/dashboard.md
- docs/superpowers/plans/2026-12-22-a2221-live-menu-links.md

## PR 2 (Task B): Customer menu style

1. **Address.** `navigation.test.ts`: "a customer style address survives a round trip on %s, with and without Rename". Fails because neither page has the words.
   - First check the room left in `menus-screen.ts` (limit 3,500). Put new logic in `menu-window-address.ts`. If it is still short, move another render function out.
   - Add `style` and `style-edit` (written `edit`) to both pages' words, with one path function.
   - Clear them through `clearStructureAddress`, in the `set-menus` case of `dashboard-app.ts:2720`, and in Set menus' `#open`, `#checkAddress` and tab change. The normalising write in `menus-screen.ts:1313-1328` does not use that constant, so clear them there too when the tab is not Customer menu. Set menus' `#checkAddress` also clears them in place whenever its Customer menu tab is not the open one.
   - Run `pnpm exec vitest run src/navigation.test.ts`.
2. **Links.** `menu-customer-style-dialog.test.ts`: "Change… and Rename… link to their addresses; Ctrl-click leaves them to the browser; a plain click opens them here". Fail because both are buttons with no `href`.
   - Both become `wt-button` with `href`, `data-own-click` and `pressLinkOnSpace`. While disabled, a `wt-button` link has no `href`, so it cannot be opened in a new tab either.
   - Change these from button to link: `menu-customer-style-dialog.test.ts` (`changeButton` at 92; 171, 196, 212, 238, 259, 280, 304, 779), `menu-customer-style-dialog.manage.test.ts` (82, 117, 139, 154), `menus-screen.customer-online.unsaved.test.ts` (`styleButton` at 215). Where a test checks "enabled", check for an `href`.
   - Run `pnpm exec vitest run src/widgets/menu-customer-style-dialog src/screens/menus-screen.customer-online.unsaved.test.ts`.
3. **Open, close and Back.** `menu-customer-style-dialog.test.ts`: "Change… adds one history entry, and %s closes the window"; "a fresh address opens that style once the tab's settings and the styles load"; "a failed read keeps the address, and Try again opens it"; "a style that has gone shows one line and clears the address". `.manage.test.ts`: "Rename…, its Cancel and its Save, and choosing another style, change the address, add no entry and keep the choice"; "fresh Rename keeps its own style"; "asks before deleting another style, then deletes it and returns to this menu's style and its address". Fail because the window keeps its state to itself.
   - The dialog owns a `CustomerStyleAddress`, in `menu-window-address.ts`, so `renderCustomerOnlineEditor` and both pages pass nothing new. When the page's address is not this menu's, a plain click opens the window locally.
   - Changes inside the window use `DialogEntryHistory.writeStep` with `replace: true`, after `leave.request(…)` has returned `proceeded` and never inside its `proceed`: with unsaved tab settings a write there is refused as busy and the address stays behind. A plain address change would lose track of which history entry the window owns, because the style is part of the address.
   - With **Use venue default** chosen, Rename…'s link and address name the default style by its id. In the original tab the choice stays **Use venue default** while renaming, after Cancel and after Save, and after Back and Forward.
   - The dialog shows the line in the page's flow under its card (`renderCustomerStyleGone`), so it works on both pages, moves what follows down and covers no control. On a phone, Print's Preview hides the card but not the window or the line. Opening the window clears it, and so does switching Online/Print or Settings/Preview, or choosing a preview language. ✕ puts focus on Change…, or on the page's heading where the card is hidden. New string `customer_menu.style.unavailable`, in every language table and `t.test.ts`:
     - en: This style is no longer available.
     - es: Este estilo ya no está disponible.
     - ca: Aquest estil ja no està disponible.
     - ca-ES-valencia: Este estil ja no està disponible.
     - gl: Este estilo xa non está dispoñible.
     _22 December 2026, later: it floats instead (owner, "Always float"); see the note under Description line._
   - If the file nears 1,000 lines, move `#card` to a render function in a new `widgets/menu-customer-style-card.ts`, and add that file to the Land-check.
   - Run `pnpm exec vitest run src/widgets/menu-customer-style-dialog src/i18n/t.test.ts`.
4. **Unsaved work.** `dashboard-app.unsaved-changes.test.ts`, for Menus and for Set menus: "with unsaved Customer menu settings, opening the style window, choosing another style, Rename…, its Cancel, and closing ask nothing and keep the settings"; "Back with a changed style asks only about the style"; "Back while a style is saving leaves the window open and asks nothing". The two screens' own `.unsaved` files cannot show this: one has no navigation guard and the other always asks about everything. Fail because neither page knows the style window's scope or its saving state.
   - Let `childNavigationScopes` take several words. Both pages' `navigationScopes` try `style` and `style-edit` first, then what they do today. Make the dialog's `open` readable.
   - Both pages' `blocksNavigation` include the dialog while it saves, renames, deletes or sets the default.
   - Run `pnpm exec vitest run src/dashboard-app.unsaved-changes.test.ts src/screens/menus-screen.customer-online.unsaved.test.ts src/screens/set-menus-screen`.
5. **Documents.** Add one sentence after the Rename… paragraph under `{#customer-menu}` in each `products.md`, then trim "customer styles" from both backlog files. Run the guide check as in PR 1.
   - en: Ctrl-click **Change…** or **Rename…** (Cmd-click on a Mac) to open the style in a new tab.
   - es: Para abrir el estilo en una pestaña nueva, mantén pulsada la tecla Ctrl (Cmd en Mac) y haz clic en **Cambiar…** o **Cambiar nombre…**.
   - ca: Fes Ctrl+clic a **Canvia…** o **Canvia el nom…** (Ordre+clic en un Mac) per obrir l’estil en una pestanya nova.
   - ca-ES-valencia: Fes Ctrl+clic en **Canvia…** o **Canvia el nom…** (Ordre+clic en un Mac) per obrir l’estil en una pestanya nova.
   - gl: Preme con Ctrl (Comando nun Mac) en **Cambia…** ou **Cambia o nome…** para abrir o estilo noutra lapela.

Description line:

- `Design rule change: on the Customer menu tab of a menu or a set menu, Change… is a link with the same look, and so is Rename… in the style window. A new tab shows that tab with the style open. If the style has gone, a red box in the page's flow under the Style line says "This style is no longer available." and moves what follows down, so it covers no control. It goes with ✕, opening the style window, leaving the tab, switching Online/Print or Settings/Preview, or choosing a preview language. ✕ puts focus on Change…, or on the page's heading where the Style line is hidden. On a phone, a set menu's Preview and a menu's Print Preview hide the Style line, and the window and the box still show; a menu's Online Preview keeps the Style line.`
- _22 December 2026, later: the owner decided "Always float", so the red box now floats at that place, moves nothing and may cover the controls below._

### PR 2 Land-check

Land-check:
product: 130-220
tests: 270-450
files:
- apps/dashboard/src/navigation.ts
- apps/dashboard/src/navigation.test.ts
- apps/dashboard/src/dashboard-app.ts
- apps/dashboard/src/dashboard-app.unsaved-changes.test.ts
- apps/dashboard/src/screens/menu-window-address.ts
- apps/dashboard/src/screens/menu-section-address.ts
- apps/dashboard/src/screens/child-editor-address.ts
- apps/dashboard/src/screens/menus-screen.ts
- apps/dashboard/src/screens/menus-screen.test.ts
- apps/dashboard/src/screens/menus-screen.customer-online.unsaved.test.ts
- apps/dashboard/src/screens/set-menus-screen.ts
- apps/dashboard/src/screens/set-menus-screen.test.ts
- apps/dashboard/src/widgets/menu-customer-style-card.ts
- apps/dashboard/src/widgets/menu-customer-style-dialog.ts
- apps/dashboard/src/widgets/menu-customer-style-dialog*.test.ts
- apps/dashboard/src/widgets/menu-online-save.ts
- apps/dashboard/src/widgets/menu-patch-tree.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/menu-editor.ts
- apps/dashboard/src/i18n/strings/menu-editor-gl.ts
- apps/dashboard/src/i18n/t.test.ts
- apps/server/src/guide/*/products.md
- docs/developers/design-system.md
- docs/developers/shared-pieces.md
- docs/backlog.md
- docs/backlog/dashboard.md
- docs/superpowers/plans/2026-12-22-a2221-live-menu-links.md

## Backlog and overlap

Each pull request trims its own words from `docs/backlog.md:782` and `docs/backlog/dashboard.md:25`. The photo framing branch edits the words beside them, and #6625 (the Vitest 5 upgrade) touches some of these files. Whichever lands second rebases.

Known and left alone: a save that finishes within milliseconds of Back goes back two steps (`dialog-entry-history.ts`, noted in #6742).
