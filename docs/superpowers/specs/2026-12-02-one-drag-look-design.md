# One look for every drag — design

Status: decided with the owner on 2026-12-02. Every decision here is the owner's unless it is marked
"builder's call".

## Why

The owner, after the till's new-dish drag landed (till redesign 9c-1b, #4820): "it seems that with
the new drag we have in order screens, that we've got two different drag styles in the site. we
should use the same style throughout".

There were seven. Pictures of the first four, taken mid-drag on a demo stack on 2026-12-02, are in
`~/waitron-campaign-shared/mockups/2026-12-02-one-drag-look/` (`today-*.png`). The last three were read
from the code only.

| Where                                                                                                                     | Code                                                                                    | Today                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Till, new dishes (`today-till.png`)                                                                                       | `apps/till/src/screens/draft-drag.ts`, `draft-lift.ts`                                  | A tilted copy of the row follows the finger; its old place is a dashed empty box; the course it would join lights up. The look the owner approved (frame `af` 2).             |
| Dashboard trees: a menu's Structure, Products' Tree view (`today-tree.png`)                                               | `apps/dashboard/src/widgets/tree-drag.ts`                                               | A small label (thumbnail or folder icon, and the name) follows the pointer; the row fades; solid blue lines mark a row to drop into; a dashed line marks a drop between rows. |
| Dashboard lists: Courses, extras, options, variants, a product's lists, the print menu editor, reasons (`today-list.png`) | `ReorderController`, `packages/ui/src/reorder-table.ts`                                 | The row itself moves with the pointer, pale blue with a shadow; the others slide aside and leave a blank gap.                                                                 |
| Device home page shortcut tiles (`today-tiles.png`)                                                                       | `apps/dashboard/src/widgets/device-home-preview.ts`                                     | The tile fades; a blue bar on a neighbour's side marks where it will land; nothing follows the pointer and nothing moves until release.                                       |
| Departments and zones                                                                                                     | `packages/venue-service/src/dashboard/departments-zones-drag.ts`, `departments-list.ts` | A full copy of the zone's row follows the pointer, pale blue with a shadow, no outline or tilt; the row fades; a solid blue line marks where it will land.                    |
| Any table's column chooser: reordering the columns                                                                        | `packages/ui/src/components/wt-data-table.ts` (`.column-choice[data-dragging]`)         | As the dashboard lists: the row itself moves, pale blue with a shadow; the others slide aside.                                                                                |
| Till, sent dishes: reordering fire groups by holding a heading                                                            | `apps/till/src/widgets/sent-orders.ts`, `sent-orders-styles.ts`                         | The whole group gets the focus ring; nothing follows the finger; nothing shows where it will land.                                                                            |

Out of scope: dragging tables on the floor plan (placing on a map, with its own ghost and drag
line), and dragging a photo inside its crop frame.

## The one look

Every drag that moves an item within a list, a tree or a tile grid shows three things, taken from the
till's new-dish drag:

1. **The copy.** A copy of the item follows the pointer. It has the item's own fill
   (`--wt-color-surface` for a row; a shortcut tile keeps its colour), a
   `--wt-field-line-width-active` solid `--wt-color-primary` outline, `--wt-radius-md` corners,
   `--wt-shadow-2`, and is turned `-1.5deg`, exactly as the till's lifted row. It is hidden from
   assistive technology, takes no focus, and lets hit-testing pass through it.
2. **The empty box.** A `--wt-field-line-width-active` dashed `--wt-color-border` box with
   `--wt-radius-md` corners and nothing inside it, as the till's slot
   (`apps/till/src/widgets/draft-row.ts`, `[data-draft-dragging]`). Where it stands differs by kind,
   below.
3. **The target.** A place the item can be dropped INTO lights up `--wt-color-surface-lifted` with
   a `--wt-field-line-width-active` dashed `--wt-color-primary` outline, inset by `--wt-space-1`, as
   `wt-course-heading[dropping]` does. A drop BETWEEN two items is a dashed `--wt-color-primary`
   line, as the trees' drop gap draws it today.

What does not change: how far the pointer moves before a drag starts, holding to drag on touch,
Escape cancelling, the keyboard moves, scrolling near the edges, the held cursor, and what each drop
does.

## How it looks, kind by kind

### Till, new dishes

Unchanged, with one fix: the copy is the width of the list and is centred across the finger, so a
row taken by its grip at the left edge and moved sideways hangs off the left of the screen (seen on
2026-12-02). Keep the copy inside the list's left and right edges; it still follows the finger up and
down and hangs below it.

### Dashboard trees, and Departments and zones (`approved-tree-up.png`, `approved-tree-down.png`)

- **The copy** holds only the start of the row: the grip, the expand arrow, the picture or folder
  icon, the name and its muted count ("4 products"). It ends a short way after the text: never the
  price, a switch, a dropdown or the row menu. Its left edge stays level with the row's start, so it
  follows the pointer up and down only. Its top edge hangs below the pointer (the mock-up used
  24 px; builder's call to name the token), so the drop line above the pointer stays readable.
- **The empty box** stands in the dragged row's own place, the row's contents hidden, replacing
  today's faded row.
- **The target:** a row to drop into gets the target look above, replacing today's solid inset
  lines and the start-edge ring. A drop between rows keeps today's dashed line and the space it
  opens. Departments and zones' solid rounded drop line becomes that same dashed line.
- The small floating label (`dragGhost`, `.drag-ghost`) goes, and so does Departments and zones'
  pale-blue full-width copy (`zone-row-lift`).

### Dashboard lists, and every table's column chooser (`approved-list.png`)

- **The copy** is the same narrowed copy as the trees: the grip and the name only. It is centred on
  the pointer up and down, left edge level with the list: here the empty box itself shows where the
  row will land, so there is no drop line to keep clear.
- **The empty box** is the gap the other rows open as they slide aside, exactly where the row will
  land. The rows slide as today, over `--wt-duration-move`, at once under reduced motion.
- The real row is no longer drawn moving with the pointer, and today's pale-blue lifted row
  (`tr[data-dragging]`, and the column chooser's `.column-choice[data-dragging]`) goes.

### Shortcut tiles (`approved-tiles-copy.png`)

- **The copy** is the whole tile at its own size and colour, centred on the pointer across and
  hanging just below it.
- **The empty box** is a dashed empty tile where the tile will land. While dragging, the other tiles
  shuffle along to open it, as list rows slide (over `--wt-duration-move`, at once under reduced
  motion); today they do not move until release. The mock-up picture shows the copy and a dashed
  tile in the old place with today's bar still drawn: the bar is not part of the approved look.
- The blue bar (`.shortcut[data-drop]`) goes.

### Till, sent dishes (no picture)

- **The copy** is the fire group's heading only, hanging below the finger as the new-dish copy does,
  kept inside the list's edges.
- **The empty box** is the group's own heading, drawn as the dashed empty box. The group's sent
  dishes stay visible.
- **The target** is a dashed `--wt-color-primary` line between two groups where it will land.
- Today's focus ring on the whole group goes.

## Building it (builder's call, within the above)

- One shared piece in `@waitron/ui` draws the copy and holds the copy's and the empty box's styles,
  and every drag above uses it, the till's `DraftLift` included, so the look lives in one place.
- `docs/developers/design-system.md`'s paragraph on the dragged row ("The dragged row follows the
  pointer, held inside its list, … Each row it passes slides out of its way") describes
  `ReorderController` today and is rewritten for the copy, the empty box and the target, naming
  every kind. `DESIGN.md`'s Motion line ("a dragged row slides to its new place in 150ms") is
  checked against what lands.
- Tests that pin the old look change with it, the behaviour they assert kept: `tree-drag.test.ts`,
  `menu-structure-table.test.ts`, `product-list.test.ts`, `reorder-table.test.ts`,
  `variant-table.test.ts`, `product-editor.test.ts`, `device-home-preview.test.ts`,
  `departments-zones-drag.test.ts`, `sent-orders.reorder.test.ts`,
  `wt-data-table.column-arrangement.test.ts`, `wt-data-table.test.ts`, `wt-data-table.a11y.test.ts` and the till's draft-drag tests
  (a starting list from a text search for the old marks, not a complete one).
- Each pull request shows each screen it changes mid-drag, light and dark, at phone width where the
  screen is used on a phone, beside its approved picture.
