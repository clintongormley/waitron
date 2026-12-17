# Extras and Options become two pages, and their editors get clearer

Status: approved by the owner on 2026-11-28, from the rough versions below. Backlog entry A1649.

## 1. Why

An Impeccable critique of the dashboard's Modifiers screen on 2026-11-28 scored it 22 out of 40
(`.impeccable/critique/2026-11-28T15-49-43Z__apps-dashboard-src-screens-modifiers-screen-ts.md` in
the main checkout, not committed). Two reviewers ran the screen on the demo venue in a headless
browser and measured it. What they found:

- **Nothing says when to use Extras and when to use Options**, and help mode shows no bubble on
  the screen. An options list can never carry a price (`packages/db/src/schema/menu/options.ts`,
  the `optionLists` comment), so "oat milk +€0.40" has to be an extras list, which the screen never
  says.
- **A price copied from the product and a typed price look almost alike**: the copied one is the
  muted placeholder, the typed one ordinary text, same size, same field.
- **On a phone the extras table is 708px wide in a 356px area**, so Price is reached only by
  scrolling the table sideways, and the whole editor scrolls sideways by 12px.
- **Delete uses its own `wt-modal`** (`apps/dashboard/src/screens/modifiers-screen.ts`, the delete
  modal in `render`), not `wt-delete-dialog` as the design system requires ("A confirmed Delete
  asks with `wt-delete-dialog`", `docs/developers/design-system.md`). For a list nothing uses, it
  is a full-height blank window with a heading and a red Delete, and nothing says it cannot be
  undone.
- **Each option needs its own window**, whose "Save" only changes the list's draft.
- **The shared table's sort headings are 15px tall** (`button.sort` in
  `packages/ui/src/components/wt-data-table.ts`), against the 44px minimum.

## 2. Decisions (owner, 2026-11-28)

1. **Keep the two kinds of list.** An option is a free note on the dish; an extra is a product with
   its own line on the bill, its price, its VAT and its own route to a prep station. The owner
   rejected merging them ("a mess of options and switches"), and rejected a quick three-field
   product made from the extras editor (a product needs its customer-facing name, whether it is
   sold alone, and more).
2. **Two pages, not two tabs.** The sidebar's "Modifiers" entry becomes two entries under
   Products and menus: **Extras** and then **Options**, at `/extras` and `/options`. `/modifiers`
   goes; Waitron is not live, so no old address keeps working.
3. **The word "Modifiers" goes from everything people see** (section 4).
4. **All five critique issues are in scope**, prices and phone first.

## 3. How each part looks and behaves

The rough versions were built on branch `feat-modifiers-critique-look` (one commit, untested, not
for merging) and photographed. The approved pictures are in
`~/waitron-campaign-shared/mockups/2026-11-28-extras-options/`:

- `modifiers-look-page-extras-desktop.png`, `modifiers-look-page-options-desktop.png`,
  `modifiers-look-page-options-phone.png`: the two pages. 12 December 2026: a phone no longer
  scrolls the columns sideways as the last picture shows; each list is one
  [phone row](../plans/2026-12-12-n-a1920-menus-and-extras-phone.md).
- `modifiers-look-price-desktop.png`, `modifiers-look-price-phone.png`: typed against copied
  prices, and the phone cards.
- `modifiers-look-options-desktop.png`, `modifiers-look-options-phone.png`: adding options by
  typing.
- `modifiers-extras-milk-filled.png`, `modifiers-delete-unused.png`,
  `modifiers-phone-extras-price-scrolled.png`: the critique's "before" pictures.

### 3.1 The two pages

Each page is laid out like the Units page: the `h1` (**Extras** / **Options**) at the start of a
row, with the page's Add button (**Add extras list** / **Add options list**, the existing primary
button) at the row's end; under it one paragraph in `--wt-color-text-muted`, no wider than
`--wt-form-max-width`; then the existing list table, unchanged. No tabs.

The paragraphs, each ending in a link (primary-text colour, underlined) to the other page:

| Page | English | Spanish |
| --- | --- | --- |
| Extras | Products a customer can add to a dish, such as a side of chips or an extra shot. Each one goes on the bill as its own line, with its own price and VAT. For a free choice, such as how a steak is cooked, use [Options]. | Productos que el cliente puede añadir a un plato, como una ración de patatas o una carga extra de café. Cada uno va en la cuenta como una línea propia, con su precio y su IVA. Para una elección sin coste, como el punto de la carne, usa [Opciones]. |
| Options | A choice the customer makes about a dish, such as how a steak is cooked or which milk. It goes to the kitchen with the dish and adds nothing to the bill. To charge for a choice, use [Extras]. | Una elección que el cliente hace sobre un plato, como el punto de la carne o qué leche quiere. Va a cocina con el plato y no añade nada a la cuenta. Para cobrar por una elección, usa [Extras]. |

The English was checked against the code on 2026-11-28: options carry no price; an extra pick is
its own order line under the dish (`parentLineId`, `extraListId` in
`packages/db/src/schema/orders.ts`); kitchen tickets read the chosen options
(`apps/server/src/kitchen-ticket-items.ts`). The Spanish is a first draft for the owner to check in
the PR.

Each heading carries a `wt-help-tooltip` with `mode="help-mode"` that links to the guide's section
on the two kinds. The empty state of each table keeps its own "No … lists yet." line and Add
button.

Each page appears on its own in the dashboard's page search (today both are views of Modifiers in
`apps/dashboard/src/nav-destinations.ts`).

### 3.2 Typed and copied prices in an extras list

A price typed into the list sets `overriding` on its `wt-price-input`: the amount drawn bold, with
a `--wt-field-line-width-active` bar of `--wt-color-primary` down the field's start edge, exactly as
the menu's Structure tab marks a price set there (`menu-structure-price-cell.ts`). A price left
empty keeps today's look: the product's price as the muted placeholder, no bar. Nothing else about
the price changes.

### 3.3 The extras list on a phone

Below the form's existing `@container (max-width: 30rem)` width, each extra is a card, not a table
row. Card heights measured 128px (against about 260px for a one-setting-per-row card).

- **Line 1:** the drag handle, the product name (bold), then at the trailing end **Preselected**
  as its label text followed by the switch, then the bin button.
- **Line 2:** **Maximum quantity** with its stepper; **Portion** with its field, only when the
  product asks for a portion (a product sold whole shows no Portion, because its price's unit
  already says "each"); and **Price per portion** with the price field, always in the last column.
  Each label sits small (`--wt-font-size-sm`, muted) above its control.
- **Prices line up down the list:** the price field has a fixed width
  (`--wt-price-field-width` + `--wt-space-6`, measured 132px), its amount part
  `3 × --wt-space-6`, so the box starts and ends at the same place on every card whatever its unit
  ("ea", "srv"). Measured: every price box at 241–373px on a 390px screen; no sideways scroll in
  the editor (0px, against 12px before).
- The column headings are not shown on the cards; each control's label replaces them. Each card
  ends with a 1px `--wt-color-border` line.

The rough version did this with CSS alone, putting each cell's name in a `data-label` attribute
and drawing it with `::before`. The build chooses how; a screen reader must still hear each
control's name once.

### 3.4 Adding options

> 18 Dec 2026 · [9 Dec §4](2026-12-09-phone-order-screen-quieter-design.md) supersedes the
> automatic default below. A new list starts without a selection.

Under the options table sits a **New option** field (a `wt-input` with the hint "Type a name and
press Enter", as wide as the Name field above it) and an **Add** button (secondary, quiet until
something is typed). Enter or Add puts the option at the end of the list, empties the field and
leaves focus in it for the next one. The first available option still becomes the default, as
today. The option's own window still opens from the row (the name, or **Edit** in its ⋮ menu) for
customer-facing names, the prep-station name and Available; its confirm button reads **Done**, not
"Save", because nothing is saved until the list's own **Save**.

Each option row is one keyboard stop, not two with the same name (today the row and its name
button both take focus as "Edit option: Rare").

### 3.5 Deleting a list

Delete asks through `wt-delete-dialog`, with the irreversible sentence it always shows, and the
products that lose the list as today. While the list is Active, the dialog also offers switching
it off, which the guide already recommends ("To stop a list being asked without deleting it, turn
its **Active** switch off", `apps/server/src/guide/en/modifiers.md`). Use the optional second
button that lane D's A1647 adds to `wt-delete-dialog` (**Disable**, per "Switching off versus
deleting"), or a guidance line if that button is not there. The **Used by** window is sized to its
content, not full height, and its button reads **Edit list**, since it edits the list, not the
product shown.

### 3.6 The shared table's sort headings

A sortable heading's button in `wt-data-table` is at least `--wt-tap-min` tall (it measured 15px),
on every screen. A1647 already fixes the same table's search placeholder colour; this work does not
repeat it.

### 3.7 Small fixes

- **Maximum choices:** when empty it reads **No limit**, not "None". Minimum keeps "None".
- **The bottom message:** when the only problem is the list as a whole ("Add or enable an option,
  or disable this list."), that message is the one shown, not "Correct the highlighted fields".

## 4. "Modifiers" leaves the visible text

| Where | Now | English | Spanish |
| --- | --- | --- | --- |
| Sidebar, page titles, loading and error lines | Modifiers | Extras / Options, per page | Extras / Opciones |
| Product editor's group (one combined, ordered list of both kinds) | Modifiers | Extras and options | Extras y opciones |
| Its button | Choose modifiers | Choose extras or options | Elegir extras u opciones |
| Product list filter | Has modifiers / No modifiers | Has extras or options / No extras or options | Con extras u opciones / Sin extras ni opciones |
| Menu preview's change note | changed in Modifiers | changed in Extras, or changed in Options, by which list changed (if the code cannot tell, "changed in Extras or Options") | cambio en Extras / cambio en Opciones |
| The menu permission's help (`permission.menu.manage.help`) | Edit products, menus, modifiers and product images. Publish menus. | Edit products, menus, extras, options and product images. Publish menus. | the Spanish twin, same change |
| Till basket line button | Modifiers | Choices | Personalizar, pending the owner's confirmation |
| Guides (EN and ES): the extras-and-options page, products, content and images | "Modifiers", "two tabs" | name the two pages; no tabs | same |

Code names (`modifiers` keys, `product_modifiers`, file names) stay; only words people see change.
Grep the developer docs (`docs/developers/modifiers.md`, `design-system.md`) for prose describing
the Modifiers screen or its tabs and update it in the same change.

Remove from the backlog the entry "Modifiers' Spanish 'Opciones' tab is cut at a 310 px screen on
CI's Linux fonts" and its bundle line ("Bundle: Tabs selected visible"): the tabs are gone.

## 5. Not in this work

- **A "New product…" route from the extras editor** that opens the product editor and adds the new
  product to the list. Raised, not decided. **2026-12-01, owner:** build it; queued with the watcher.
- **A confirmation after saving a list.** The dashboard has no shared pattern for one; that is a
  dashboard-wide decision. **2026-12-01, owner:** none; saves stay quiet across the dashboard.
- **The unit abbreviations ("ea", "srv") and the "(es)/(en)" name labels** come from Units and the
  shared language fields, not this screen.
