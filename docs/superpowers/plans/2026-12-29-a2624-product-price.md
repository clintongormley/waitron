# A2624 · Show unpublished menu changes on Products

## Reuse search

Lane D’s A2618 walk recorded €2.60 after Save in Products and €2.50 on the till until
Publish. [The menu spec §11.1](../specs/2026-09-20-menus-categories-and-home-layouts-design.md#111-a-published-menu-snapshot-plus-live-availability) puts prices in the published edition. A menu can also change for reasons unrelated to price.

Searching `apps/dashboard/src` for `listMenus`, `getMenuStatuses` and `menuReviewPath`
found both live reads and the Preview link. Follow [Menus](../../../apps/dashboard/src/screens/menus-screen.ts)
in `products-screen.ts`. Use `DashboardQueries` to watch both reads. Take each active
menu’s `id` and `name` from `listMenus()`, skip `kind === "set_menu"` and keep only
`statuses?.[menu.id]?.state === "changed"` from [getMenuStatuses()](../../../apps/dashboard/src/api/menu-api.ts).

## Current design

Keep the [Products List, Tree and phone rows](../../../DESIGN.md#current-drawings)
(`products-mock-b2-list.png`, `products-mock-b2-tree.png` and the right half of
`products-today-vs-rows.png`). The owner approved [List and Tree](../specs/2026-11-24-products-list-redesign-design.md#2-the-row-the-same-in-both-views) on 24 Nov and the phone rows on 7 Dec 2026. The watcher cleared the strip alone on 30 Dec at 00:33.
**Lane P draws it and shows the owner before the build.**

## Pieces used

Put one amber [`wt-banner`](../../../DESIGN.md#page-banner-and-notices) with
`tone="warning"` above `dashboard-product-browser` in both views. Translate the
sentences in all five staff languages and Basque. Use `action-label` and `action-href` for one link.

- “Carta has changes that are not on the till yet.” **Review and publish**
  (`menus.review_publish`) opens Carta’s Preview via [menuReviewPath(menu.id)](../../../apps/dashboard/src/screens/configuration-export.ts).
- “Carta and Lunch have changes that are not on the till yet.” Join all changed names
  with `Intl.ListFormat(currentLocale())`. **Menus** (`nav.menus`) opens `/menus`.
- Keep Products usable while either read loads or fails. Hide the strip when no menu qualifies.

Leave prices in the rows and editor unchanged. Skip per-dish comparisons, Preview reads
from Products and all server work.

## Focused tests

In `products-screen.test.ts`, run these cases before and after adding the strip.

- **Save and publish** — change Carta from `current` to `changed` after Save. Check the
  sentence and `/menus/menu/carta/view/preview`. Returning to `current` clears the strip.
- **Several menus** — check one strip, both names and `/menus` in List and Tree.
  Exclude inactive menus, set menus and menus with state `unpublished`.
- **Status unavailable** — Products stays usable without the strip when the read fails.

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
- docs/superpowers/plans/2026-12-29-a2624-product-price.md
```
