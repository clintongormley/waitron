# A2624 · Show unpublished menu changes on Products

## Reuse search

Lane D’s A2618 walk recorded €2.60 after Save in Products and €2.50 on the till until
Publish. [The menu spec §11.1](../specs/2026-09-20-menus-categories-and-home-layouts-design.md#111-a-published-menu-snapshot-plus-live-availability) puts prices in the published edition. A menu can also change for reasons unrelated to price.

Searching `apps/dashboard/src/screens` for `listMenus`, `getMenuStatuses` and `menuReviewPath` found both live reads and the Preview link.
In `products-screen.ts`, use `DashboardQueries` as [Menus](../../../apps/dashboard/src/screens/menus-screen.ts) does to watch
`listMenus()` and [getMenuStatuses()](../../../apps/dashboard/src/api/menu-api.ts). Count only active menus with
`statuses?.[menu.id]?.state === "changed"`. Skip `kind === "set_menu"`.

## Current design

Keep the [Products List, Tree and phone rows](../../../DESIGN.md#current-drawings)
(`products-mock-b2-list.png`, `products-mock-b2-tree.png` and the right half of
`products-today-vs-rows.png`). The owner approved [List and Tree](../specs/2026-11-24-products-list-redesign-design.md#2-the-row-the-same-in-both-views) on 24 Nov and the phone rows on 7 Dec 2026.
The watcher cleared the strip alone on 30 Dec at 00:33. The watcher relayed the owner’s wording on 30 Dec at 10:32
in Lane D’s questions.md. See `design.md` and `builder-notes.md` in `~/waitron-campaign-p/designs/a2624/`.

## Pieces used

Put one amber [`wt-banner`](../../../DESIGN.md#page-banner-and-notices) (`tone="warning"`) under the title in List and Tree.
Use `action-label`, `action-href` and `action-variant="secondary"` for an outlined button.
Only **Add product** stays filled. Translate all three sentences into the five staff languages and Basque.

- **One** — “Carta has changes that have not yet been published.” **Review and publish**
  (`menus.review_publish`) opens Carta’s Preview via [menuReviewPath(menu.id)](../../../apps/dashboard/src/screens/configuration-export.ts).
- **Two** — “Carta and Lunch have changes that have not yet been published.”
  Join the names with `conjunctionList(names)` from `i18n/list.ts`.
- **Three or more** — “3 menus have changes that have not yet been published.”
  Give the count without names.

For two or more, **Go to Menus** (`goToLabel("menus")`) opens `/menus`.
Hide the strip if no menu qualifies or either read is loading or fails. Keep Products usable.
Leave rows, prices and the editor alone. Skip per-dish comparisons, Preview reads and server changes.

## Focused tests

Run `products-screen.test.ts` before and after the change. Check one strip with an outlined button in List and Tree.

- **Save and publish** — switch Carta from `current` to `changed` after Save. Check the sentence,
  **Review and publish** and `/menus/menu/carta/view/preview`. Returning to `current` clears the strip.
- **Two menus** — check the sentence names both and **Go to Menus** links to `/menus`.
- **Exactly three** — check the full “3 menus” sentence, no names and the same **Go to Menus** link.
- **No strip** — exclude inactive menus, set menus and menus with state `unpublished`.
  Check that Products still works while either read loads or fails.

`pnpm --filter @waitron/dashboard exec vitest run src/screens/products-screen.test.ts --maxWorkers=2`

```text
Land-check:
product: 40-90
tests: 50-110
files:
- apps/dashboard/src/screens/products-screen.ts
- apps/dashboard/src/screens/products-screen.test.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/products*.ts
- apps/server/src/guide/*/products.md
- docs/superpowers/plans/2026-12-29-a2624-product-price.md
```
