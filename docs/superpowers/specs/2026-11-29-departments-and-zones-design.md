# Departments and zones: notes under the row they concern, no empty indent, and zones reordered by dragging

Status: approved by the owner on 2026-11-29, from the mock-up described in §3. Backlog entry A1667.

## 1. Why

The owner saw a setup note drawn badly on the box: on the Departments and zones page, "Mostrador
needs an active, published menu." sat squeezed in a narrow column to the right of the department
name "El Santet", and the name itself started well in from the column's edge. An Impeccable
critique of the page followed the same day and scored it 21 out of 40
(`.impeccable/critique/2026-11-29T12-07-50Z__service-src-dashboard-departments-list-ts-719ea475.md`
in the main checkout, not committed). Its two reviewers worked from the source and the owner's
screenshot only: the Chrome extension was not connected, so nobody drove the live page, and the
automated checker found nothing because it reads template text, not the drawn shadow DOM.

What was found, each checked in the source:

- **Notes beside the name.** The shared table draws a tree row's name cell as one horizontal line:
  `.tree-cell` is `display: inline-flex; align-items: baseline`
  (`packages/ui/src/components/wt-data-table.ts`, the `.tree-cell` rule). Departments and zones
  puts its notes, as `<div part="setup-issue">`, inside that cell straight after the name link
  (`packages/venue-service/src/dashboard/departments-list.ts`, the `name` column's `cell`), so
  each note becomes another item on the line.
- **An empty gap before every name.** With `rowCollapsible` answering false, no row counts as a
  branch, so every row draws `<span class="tree-spacer">`, a tap target wide. Three screens do
  this: Departments and zones (`departments-list.ts`), Periods (`periods-list.ts`) and Floor
  plans (`floor-plans-screen.ts`). Floor plans alone hides the gap with its own styles
  (`--tree-arrow-width: 0px` and `::part(tree-cell) { padding-inline-start: 0 }`).
- **Menu notes on the wrong row, with no way to fix them.** `zone.menu_unpublished` and
  `zone.menu_empty` are about a zone, but are drawn on its department's row, and they carry no
  link. The empty-menu sentence is stitched from fragments and names the zone twice
  ("Mostrador: Carta has no products for Mostrador."). The periods note and the default prep
  station note already link to their fix.
- **Headings that do not name their values.** "How orders start" and "When counter service is used"
  ("Cómo empiezan los pedidos", "Cuando se usa el servicio en mostrador"). A blank zone cell means
  "uses the department's setting", which the person has to remember.
- **The drag handle only changes a zone's department.** Its accessible name is "{zone}: Move to
  department", and a drop saves only `{ departmentId }` through
  `PUT /management-api/venue-service/zones/:zoneId`, whose body accepts nothing else
  (`onlyKeys(body, ["departmentId"])` in `packages/venue-service/src/routes.ts`). The owner meant
  the handle mainly for reordering.
- Smaller points: the "Deleted" note in `#setup` can never show, because inactive departments are
  filtered out before the rows are built; the string `venue.readiness` ("Ready for service") is used
  by nothing; the shared-date note says to change one of two special days but links to neither;
  `venue.no_enabled_department` has no full stop; "+" is typed into the Add department label.

## 2. Decisions (owner, 2026-11-29)

1. **The look in the mock-up is right** ("looks good"), as described in §3.
2. **The handle reorders zones.** "the drag is more for reordering than changing departments."
3. **Dragging a zone past the end of its department moves it into the next department** ("yes").
4. **Changing department also has a menu route:** the zone's row menu gains "Move to department…".
5. **A zone cell that uses its department's setting shows a muted dash** (the mock-up's choice,
   which the owner approved; the alternative, the inherited value in grey, was not taken).
6. **On a phone the table keeps all its columns and scrolls sideways**, as the shared table does
   today. The mock-up hid the payment column at phone width; that is not built, because hiding a
   column would be a new behaviour for the shared table.
   **Replaced on 2026-12-12:** a phone shows one row per department and zone, with its settings
   under the name. See the
   [phone rows plan](../plans/2026-12-12-n-a1920-departments-and-zones-phone.md).

## 3. The approved look

The mock-up is an HTML drawing on the real tokens, kept outside the repository as the convention
requires: `~/waitron-campaign-shared/mockups/2026-11-29-departments-and-zones/`, holding the page
(`index.html`) and its pictures at 1280 pixels wide in both themes and at 390 in light. Its phone
picture hides the payment column, which decision 6 overrules.

- **Names start at the column's edge.** A department's name has nothing before it. A zone's row
  starts one indent step in, then its drag handle (the six-dot grip, muted), then its name.
- **Department rows read as headings for their zones:** the name in bold, the row on the
  `--wt-color-bg` band, as Floor plans' department rows already are.
- **A note sits under the name it concerns, inside the same cell.** Each note is one line of
  `--wt-font-size-md` text in `--wt-color-text`, led by a small filled dot in `--wt-color-warning`,
  then a sentence, then a link in `--wt-color-primary-text` that goes to the fix. Long notes wrap
  under their own text, not under the dot.
- **Headings:** "Name", "Service", "Counter payment" (Spanish: "Nombre", "Servicio", "Pago en
  mostrador"). The Counter payment heading carries the table's heading help (`column.help`, which
  is drawn in help mode): "A dash means the zone uses its department's setting." / "Un guion indica
  que la zona usa el ajuste de su departamento."
- **A zone cell that uses its department's setting shows "—" in `--wt-color-text-muted`.** A cell
  that does not apply (the payment cell of a department with table service and no counter zone)
  stays empty, as today.
- **The row menu:** a department keeps Edit, Add zone and Delete…; a zone has Edit, Move to
  department… and Delete….
- **While a zone is dragged** its row lifts (`--wt-color-surface-lifted` with the table's drag
  shadow) and a `--wt-color-primary` line marks where it will land.
- **The Add department button** draws the add icon the other list pages use instead of a typed "+".

## 4. What changes

### 4a. The shared table: a tree that never collapses draws no gap

When a row is not a branch only because `rowCollapsible` answers false for every row, the name cell
draws no `.tree-spacer`. Rows nested under another row keep their indent step (`--tree-depth`).
Floor plans then drops its own `--tree-arrow-width` and `tree-cell` padding overrides. All three
screens named in §1 are looked at afterwards, at desktop and phone width, in both themes. A table
whose rows can collapse is unchanged.

### 4b. The name cell stacks its notes

The name cell's content (grip, name link, notes) goes inside one wrapper laid out as in §3: the grip
beside a column holding the name and, under it, each note. Whether the fix lives in the table (the
tree cell no longer forcing one line) or in the screen's own wrapper is the plan's call, but a
note must never again sit beside a name in any tree screen.

### 4c. Each note on its own row, as a whole sentence with a link

Notes become whole translated sentences with placeholders (`format`, as `venue.readiness.date_shared`
already is), never a name glued to a fragment:

| Note | Row | Sentence | Link | Goes to |
| --- | --- | --- | --- | --- |
| `department.no_periods` | department | No opening periods yet. / Todavía no hay periodos de apertura. | Set up periods / Configura los periodos | the periods page, as today |
| `department.operation_description_required` | department | unchanged: the note is itself the button that opens the field | | |
| `zone.menu_unpublished` | zone | No published menu yet. / Todavía no hay una carta publicada. | Publish a menu / Publica una carta | `/menus` |
| `zone.menu_empty` | zone | {menu} has no products yet. / {menu} todavía no tiene productos. | Add products / Añade productos | `/menus/menu/{menuId}/view/structure` |

A zone with several published empty menus shows one note per menu. The page-wide notes above the
table (default prep station missing, no department, shared special day) stay above it; the
shared-day note gains a link to each of its two special days in Opening hours
(`specialDayPainterPath` in `opening-hours-paths.ts`).

### 4d. Headings and dashes

As §3. The two heading strings change in English and Spanish; the `venue.order_start` and
`venue.counter_paid_when` keys may be renamed to match.

### 4e. The handle reorders; dragging past a department's end changes department

- **The order saved is the zones' stored `display_order`** (`floor_zones.display_order`). The page
  already lists zones in that order (`operations.ts`, `.orderBy(floorZones.displayOrder, …)`), and
  so does the till's zone list (`apps/server/src/till-table-routes.ts`, through `listZones`, which
  orders by `displayOrder`), as do routing, kitchen screens and Floor plans. Reordering here
  therefore changes the order everywhere zones are listed; that is intended.
- **Pointer:** dragging a zone's handle shows the drop line between zones. Dropping within its
  department reorders it; dropping past its department's last zone, or anywhere among another
  department's zones, moves it into that department at that place. The menus and products trees'
  drag (`apps/dashboard/src/widgets/tree-drag.ts`, with its before/after gaps) is the pattern to
  follow; it lives in `apps/dashboard`, which this package cannot import, so the plan either moves
  the shared part into a package or extends `departments-zones-drag.ts`.
- **Keyboard:** the handle's accessible name is "Reorder: {zone}" / "Cambiar orden: {zone}".
  Space picks the zone up, the Up and Down arrows move it one place (moving past the first or last
  zone of a department moves it into the neighbouring department), Enter drops, Escape puts it
  back. After each step a polite live region reads "{zone} is now {index} of {total} in
  {department}." / "{zone} está ahora en la posición {index} de {total} en {department}." Focus
  stays on the moved zone's handle.
- **Saving:** one request carries the moved zone's department and the new order, and the server
  writes `department_id` and `display_order` in one `withTransaction`. A department change keeps
  every check today's `PUT …/zones/:zoneId` makes, and refuses with the same codes (the counter-zone
  refusal and `zone.profile_in_use`), shown as today. A failed save puts the rows back where they
  were.
- **"Move to department…"** in a zone's row menu opens a small dialog listing the other active
  departments; choosing one moves the zone to the end of that department through the same request.
  A refusal is shown in the dialog, per the Forms contract.
- **The guide:** one sentence in English and Spanish where the table-service guide talks about
  making zones in Departments and zones: drag a zone to change the order zones appear in on the
  till. Write it after checking that order on a till, not from this spec.

### 4f. Small fixes

Delete the "Deleted" branch of `#setup` and its string if nothing else uses it; delete
`venue.readiness` if it is still unused; add the full stop to `venue.no_enabled_department` (both
languages); and delete `prep.reorder_station` and `prep.station_reordered` if nothing but their
format test still reads them.

## 5. Not changing

- Which notes exist and when the server raises them (`operations.ts`).
- The owner's 2026-11-14 decision that a zone's own setting always shows, even when it equals its
  department's.
- The order of departments.

## 6. How to build it

Two slices for lane D:

1. **Layout and wording:** §4a, §4b, §4c, §4d, §4f. Tests: a name cell with two notes draws them
   under the name (measured boxes, not markup); a never-collapsing tree draws no spacer; each note
   on its row with its link; the dash only where a zone uses its department's setting. Look at
   Departments and zones, Periods and Floor plans in both themes at 1440 and 390 pixels wide, and
   post the screenshots in the PR.
2. **Reordering:** §4e. Tests: the route writes order and department in one transaction and refuses
   as the current route does; pointer and keyboard reorder within and across departments; the
   live region's sentence; Escape restores; a failed save restores.
