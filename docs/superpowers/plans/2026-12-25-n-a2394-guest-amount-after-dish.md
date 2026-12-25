# The amount after the dish on the guest's phone (A2394)

## The owner's words

25 December 2026, 09:43, about the bill the till turns to the guest: "Looks good. But on Aquí tiene
su cuenta, i see the quantities are before the dish, unlike everywhere else". The till's guest bill
was changed in #7161. The guest's own phone still puts the amount first.

## Reuse search

Searches run in `apps/customer-menu/src`, `packages/shared/src`, `apps/till/src/widgets` and
`apps/server/src`: `×`, `quantity`, `formatNameWithQuantity`, `formatQuantityName`,
`dishQuantityText`, `readableQuantity`, `courseLabel`, `.count`, `rowAmount`.

| Found | Use |
| --- | --- |
| `formatNameWithQuantity` (`packages/shared/src/quantity.ts`): the shared rule. The name alone for one, else `Paella × 2` or `Jamón 200 g`, held together with no-break spaces | Used as is. The guest page already depends on `@waitron/shared`, so nothing moves |
| `readableQuantity` (`packages/shared/src/readable-quantity.ts`): grams below a kilogram | Used as is, for **Our order** |
| `formatDecimalInput` (`packages/ui-core`): the language's decimal mark | Used as is; the page already calls it |
| `dishQuantityText`, `rowAmount` (`apps/till/src/widgets`) | Not used. They live in the till app and read its language. **Our order** makes the same two shared calls |
| `staffDishUnit` (`apps/server/src/staff-unit-names.ts`), already behind `readBillLines` | Used as is. It leaves counted dishes without a unit; the guest's table view passes on its `hardwareUnit` |
| `choiceText` (`apps/server/src/collection-view.ts`) | Already puts the amount after. No change |

## What changes

| Place | Before | After |
| --- | --- | --- |
| Our order, a counted dish | `2` in a column, `Water` | `Water × 2` |
| Our order, one dish | `1`, `Soup` | `Soup` |
| Our order, a weighed dish | `0,35 kg`, `Jamón` | `Jamón 350 g`; `Lubina 1,25 kg` |
| Our order, a venue's own unit | `2 bot`, `Vino` | `Vino 2 bot` |
| Our order, part of a weighed dish cancelled | `0.1 kg cancelled, charged` | `100 g cancelled, charged` |
| Our order, two of an extra on each dish | `Bread` | `Bread × 2` |
| Table order being sent | `2` in a circle, `Soup` | `Soup × 2` |
| Your order, a dish's own count | the round count before the name; `− n +` in its place, pushing the name along | the round count between the name and the price, in the main colour; `− n +` on a line below, name and price staying put |
| Basket, while Pay is sending | `2`, `Soup` | `Soup × 2`, the name staying where it was |
| Basket, extras under a dish | `2 × Bread` | `Bread × 2` |
| Basket, a set menu's dishes and their extras | `2 × Soup`, `Salad (2 × Nuts)` | `Soup × 2`, `Salad (Nuts × 2)` |
| Order again | `2 × Roast pepper` | `Roast pepper × 2` |
| Collection payment | `1 × Roast pepper` | `Roast pepper` |
| Set menu, a course that takes several: heading, card, spoken name, button, printed menu | `2 × Starter` | `Starter × 2` |
| The same, when the course takes either of two | `2 × Dessert or Coffee` | `(Dessert or Coffee) × 2` |

The server sends the code of Waitron's own unit with each dish in **Our order**, so the phone can say
grams. Its spoken names are built from the same text, so they change with it.

## What stays

- A row whose amount is a control keeps it: the round count and `− n +`. On the menu they stay where
  they are.
- Kitchen screens and every paper except the printed menu.
- `DESIGN.md`: the design reader edits it after the landing.
- "2 cancelled, charged", "Cancel 2 dishes", "3 dishes": sentences, not an amount beside a dish.
- An extra's portion on the menu, `Dressing · 1 kg`: already after the name. Grams there need the
  menu to carry the unit's code, which is A2356.

## Tests

Changed first and seen to fail: the page test for **Our order** (one, several, grams, kilograms, a
venue's own unit, in English, Spanish, Catalan and Galician); the basket, set-menu, order-again and
collection-payment tests; the course heading in English and Galician. New: the printed menu says
`Starters × 2`; brackets in the four languages; where the count and `− n +` sit in **Your order**, at
370 and 320 px; the server sends the unit's code.

## Land check

Land-check:
product: 50-110
tests: 200-320
files:
- apps/customer-menu/src/*
- apps/server/src/guest-table.ts
- apps/server/src/guest-table-bill.test.ts
- apps/server/src/guest-table-choices.test.ts
- apps/dashboard/src/screens/menus-screen.customer-preview.test.ts
- docs/backlog.md
- scripts/shared-quantity-names.test.ts
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- docs/superpowers/specs/2026-12-24-a2364-units-that-belong-design.md
- docs/superpowers/plans/2026-12-25-n-a2394-guest-amount-after-dish.md
