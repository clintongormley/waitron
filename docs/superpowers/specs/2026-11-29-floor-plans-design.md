# Floor plans: zones against sets, periods that link, and a Make default that asks first

Status: approved by the owner on 2026-11-29, from the mock-ups described in §3. Item A1670.

## 1. Why

An Impeccable critique of the dashboard's Floor plans page on 2026-11-29 scored it 22 out of 40
(`.impeccable/critique/2026-11-29T14-41-39Z__rvice-src-dashboard-floor-plans-screen-ts-572be9c4.md`
in the main checkout, not committed). One reviewer drove the live demo venue in both themes at 1440
and 390 pixels; the other ran the automated checker, which found nothing because it cannot see inside
the page's components (a planted fault was caught outside the screen and missed inside it). Each
point below was checked in the source:

- **Nothing says what a set is.** The page has no lead line and no help bubble, and the user guide
  mentions the page once ("Draw the seats in **Floor plans**", `apps/server/src/guide/en/table-service.md`).
- **Make default moves periods without warning.** A period with no set of its own is listed as used
  by the default set (`usedBy` in `readFloorPlanSetsModel`, `packages/venue-service/src/floor-plan-set-store.ts`:
  `p.setId === set.setId || (set.isDefault && p.setId === null)`), and `makeDefault` in
  `floor-plans-screen.ts` saves on one click. In the demo, making another set the default would move
  Bar, Dinner and Lunch at their next service, and the page never says so.
- **Period chips are not links** (`usedByCell`, `floor-plans-screen.ts`), so changing which set a
  period uses means knowing it is done in Periods → edit.
- **Floor plans and Periods disagree about the Deli.** This page lists every active department
  (`readFloorPlanSetsModel`), so the Deli, which has no table-service zone, shows a default set "used
  by Open" with no zones under it. Periods offers a floor plan only to departments whose table zones
  hold tables (`readPeriodFloorPlans`), so it shows "—" for Open. Add set still offers the Deli.
- **The tree hides the comparison.** Every zone is repeated under every set (`rows()`), so comparing
  two sets means reading two blocks of rows. The zone link is the row's only target and measures 17
  pixels tall; at 390 pixels the Tables column is cut off ("8 on t") behind the pinned menu column.
- **Smaller points:** the solid teal "Default" badge is the loudest thing on the page in dark mode;
  the page is blank while it loads; a failed read is plain text; "+" is typed into "+ Add set";
  "Customise columns" sits alone on its own row; the Add set dialog asks for a department the page
  already shows.

## 2. Decisions (owner, 2026-11-29)

1. **Rework the layout now**, rather than waiting for the owner's redesign of the table screens.
   That hold still covers the layout editor, seating and joining; this page is not part of it.
2. **All five critique issues are in scope**, the layout rework included.
3. **A department with nothing to lay out follows Periods' rule:** it shows as one muted box and is
   left out of Add set (owner's choice "Periods' rule" — see §4d for the exact rule).
4. **The periods row lists every period on the set, all as the same kind of chip, under the label
   "Periods".** The first mock-up added a muted "By default: Bar" line for periods that only follow
   the default; the owner could not tell what it meant ("What is 'Bar' in this case?"), so it was
   dropped. The difference between a chosen set and a followed default is explained only where it
   matters, in the Make default confirmation. The owner, on the redrawn frames: "much better".

## 3. The approved look

The mock-ups are an HTML drawing on the real token values, kept outside the repository as the
convention requires: `~/waitron-campaign-shared/mockups/2026-11-29-floor-plans/` (`index.html`,
`base.css`, and one PNG per frame, f1–f6). The demo venue has one set per department; the frames
add a second, "Summer terrace", to show the comparison. Table counts and the second set are
illustrative. The yellow notes on f1 are annotations, not part of the page.

**Page heading (f1, f2, f3).** `h1` "Floor plans", followed on the same line by a
`wt-help-tooltip mode="help-mode"` (the round "?" shown only while help is on). No button beside the
heading: Add set moves to each department. Under it, one muted paragraph
(`--wt-color-text-muted`, body size, at most about 72 characters a line), with "Periods" as a link to
the Periods page.

**One section per department (f1, f2).** In the venue's department order. A section heading row:
the department name as an `h2` at `--wt-font-size-lg`, bold, at the start; at the end, a secondary
`wt-button` with the `menu-add` icon (as Departments and zones' Add department) before the words "Add set" (no typed "+"), small size. 8 pixels
below it, the department's grid; 24 pixels between sections.

**The grid (f1).** A bordered surface box (`--wt-color-surface`, 1px `--wt-color-border`,
`--wt-radius-lg`), one column for zone names (about 200 pixels) then one equal column per set, in the
store's order (the default first, then by name). Every cell has a 1px border between it and its
neighbours. When the sets do not fit the page width, the box scrolls sideways inside itself; the page
never does. A set column is at least about 220 pixels wide.

- **Header row.** The first cell reads "Zone" in muted small bold text, sitting on the cell's bottom
  edge. Each set's header cell holds, in one line, the set name (bold, body size), then for the
  default set a "Default" label, then at the far end a 44×44 `wt-row-actions` button (the vertical
  three dots). The "Default" label is outlined and neutral: 1px `--wt-color-field-line` border, 4px
  radius, `--wt-color-text-muted` text at `--wt-font-size-sm`, semibold, 6px side padding. Never a
  teal fill.
- **Periods row.** First cell: "Periods", muted small bold. Each set's cell: one chip per period that
  uses the set (§4b), wrapping, 4 pixels apart. A chip is a link to that period's page: at least 28
  pixels tall, 1px `--wt-color-border`, `--wt-radius-md`, `--wt-font-size-sm` text in `--wt-color-text`,
  with the period's colour as a solid 12-pixel square (3px radius) before the name. A set no period
  uses shows muted "Not used".
- **Zone rows.** First cell: the zone name, medium weight, not a link. Each set's cell is one link
  filling the whole cell, at least 52 pixels tall: the count text at the start, a right-pointing
  chevron (the `chevron-right` icon, 16 pixels, `--wt-color-text-muted`) at the end. Count text in
  `--wt-color-text`; "· {m} spare" after it in `--wt-color-text-muted`; a cell with no tables on the
  plan, or a zone with no tables at all, shows its whole text muted. On hover the cell fills with
  `--wt-color-surface-lifted-subtle` and the chevron turns `--wt-color-primary-text` (f1, Dining room
  under Summer terrace). Keyboard focus draws the focus ring inside the cell's edge.

**Set menu (f2).** Opened from the header's three dots, in this order, with today's icons:
"Rename…" (`menu-rename`), "Copy…" (`menu-copy`), "Make default…" (`menu-default`; not on the default
set), then the divider and "Delete…" (`menu-delete`, danger) from `rowActionTail` (not on the default
set). There is no "Edit layouts…" item: an early draft had one, but the layout editor
has no zone switcher (it reads one zone from its address, `floor-plan-editor.ts`) and every cell
already opens its layout in one click.

**A department with nothing to lay out (f1, f2: Deli).** The `h2` with no Add set button, then one box
with a 1px dashed `--wt-color-field-line` border, `--wt-radius-lg`, 14×16 padding, muted text:
"Deli has no table-service zones, so there is nothing to lay out." followed by a link in
`--wt-color-primary-text`, "Change how its orders start", to the Departments and zones page for managers.
Viewers see the sentence alone. The approved frame runs the link into the sentence.
The dashboard places the link after the sentence.

**Phone, below about 600 pixels (f3).** The grid becomes one card per set, each a surface box with a
1px border and `--wt-radius-lg`, 12 pixels apart:

- Line 1: set name (bold) and the "Default" label, with the 44×44 three dots at the end.
- Then "Periods" (muted small bold) above the chips, 16 pixels in.
- Then one full-width row per zone, at least 52 pixels tall, with a 1px top border: the zone name
  (medium weight) at the start, the count at the end (same colours as the desktop cell), then the
  chevron. The whole row is the link.
- The lead line stays; the department heading and Add set keep one line. The page never scrolls
  sideways.

**Make default confirmation (f4).** A compact `wt-modal`, heading "Make Summer terrace the default?".
First paragraph names the periods that follow the default today, in bold, and what happens: "**Bar**
follows the default, so from its next service the till puts free tables where Summer terrace has
them." (plural: "**Bar** and **Lunch** follow the default, so from their next service…"). A second,
muted paragraph names the other periods of the department, if any: "Dinner and Lunch keep the sets
chosen for them." Buttons: secondary "Cancel", primary "Make Summer terrace the default".

**Add set (f5).** A `wt-modal` titled "Add a set to Restaurant and bar". Fields: Name (required,
placeholder "For example, Summer terrace") and "Start as a copy of" (required, a select of the
department's sets, the default chosen). Under the second field, as its hint: "Every set shares the
same tables. You move them around in the new set afterwards." Save ("Add set") stays quiet and
disabled until the name is filled, as the Forms contract says. A department's first set, which the
server creates empty, shows only Name.

**Loading (f6, left).** Under the lead line, `wt-placeholder` shapes standing in for one department:
a heading bar and a grid of three zone rows by two set columns, in the grid's own box.

**Read failure (f6, right).** A persistent `wt-notice` with `role="alert"`, in a red box with a
warning icon under the lead line. It says "Floor plans could not be loaded." and has a small
secondary "Try now" button that rereads at once.

## 4. What changes

### 4a. The page is a grid per department, not a `wt-data-table` tree

`floor-plans-screen.ts` stops using `wt-data-table` (and with it the tree parent rules, the
`hide-tree-spacer` and `--tree-arrow-width` overrides, `viewKey` and "Customise columns"). Each
department section is the page's own table markup, with a proper `<table>` (column headers `th scope="col"`,
zone names `th scope="row"`) so a screen reader hears "Dining room, Summer terrace, 6 on the plan, 2
spare". Each manager's cell link names department, zone and set ("Restaurant and bar,
Dining room, Summer terrace: 6 on the plan, 2 spare"), and each set's menu is labelled
"{set}, {department}: Actions", so two "Standard" sets are told apart. Below the phone width the same
data renders as the cards in §3; one render, chosen by a container query on the page, not two
copies kept in step by hand. Viewers see plain counts and period chips. The lead’s Periods link
opens the list for both viewers and managers.

The departments-and-zones spec (`2026-11-29-departments-and-zones-design.md` §4a) has Floor plans drop
its `--tree-arrow-width` and `tree-cell` overrides. Whichever lands second takes care of that: if
this lands first, the shared-table change has nothing left to remove here.

### 4b. The periods row

The chips list every period of the department that uses the set, as today's `usedBy` does: those whose
own set is this one, and, for the default set, those with none of their own. For managers, every chip links to
the period's page (the same address a Periods row opens). All chips use the same styling (§2.4).

### 4c. Make default asks first

"Make default" becomes "Make default…". It opens the §3 confirmation when at least one period of the
department has no set of its own; those are the periods that will move. When none has, it saves at
once, as today, because nothing on the floor changes. The confirmation's lists come from the same
read the page already holds (`usedBy` and each period's own set), so it needs no new request; the
model gains, per period, whether its set is its own or followed (`followsDefault: boolean`) so the
dialog can split the two lists. A refusal (`floor_plan_set.not_found` or any other) shows inside the
dialog, which stays open; today's page-level `actionError` for it goes.

### 4d. Departments with nothing to lay out

A department with **no active table-service zone** (`departmentZones` returns none for it) is shown as
the dashed box in §3 and is left out of Add set. Its sets, if any, are not shown and not deleted. A
department that has table-service zones but no tables yet still gets its grid: the layout editor is
where its first tables are added, so it must stay reachable, and its cells read "No tables yet".

This is the owner's "Periods' rule" in the case the critique raised (the Deli). Periods additionally
hides a department whose table zones hold no tables at all; there is no floor plan to choose until
tables exist, so the two pages differ only in that state, on purpose.

### 4e. Add set opens from its department

Each department's Add set opens the dialog for that department: the Department field goes, the
heading names it, and "Start from" becomes "Start as a copy of" with the hint in §3. The rest of the
dialog (Rename, Copy) is unchanged, apart from Rename's heading naming the department ("Rename
Standard in Restaurant and bar").

### 4f. Delete dialog wording

"Used by {periods}." reads oddly when a set and a period share a name (A859). It becomes "Periods
that use it: {periods}." / "Periodos que lo usan: {periods}.". Nothing else in the dialog changes;
the "Replace with" list keeps the shared inherited-value form ("Inherit: Standard" with its arrow),
which every inherited choice in the dashboard uses (`2026-11-24-inherited-values-design.md`).

### 4g. Strings

English, then Spanish. Existing keys are reworded in place; new ones are added beside them.

| Where | English | Spanish |
| --- | --- | --- |
| Lead line | A floor plan set is one way of arranging a department's tables, such as a summer layout with the terrace open. Each period uses its department's default set unless you choose another for it on Periods. | Un conjunto de planos es una forma de colocar las mesas de un departamento, como una distribución de verano con la terraza abierta. Cada periodo usa el conjunto predeterminado de su departamento, salvo que elijas otro para él en Periodos. |
| Help bubble | Each cell is one zone in one set: open it to place that zone's tables. Every set shares the same tables; a table a set does not place is spare. | Cada celda es una zona en un conjunto: ábrela para colocar las mesas de esa zona. Todos los conjuntos comparten las mismas mesas; una mesa que un conjunto no coloca queda de reserva. |
| Help button label | About floor plan sets | Sobre los conjuntos de planos de sala |
| Add set | Add set | Añadir conjunto |
| Zone header | Zone | Zona |
| Zone with tables, none placed | None on the plan | Ninguna en el plano |
| Periods row | Periods | Periodos |
| Nothing to lay out | {department} has no table-service zones, so there is nothing to lay out. | {department} no tiene zonas con servicio en mesa, así que no hay nada que colocar. |
| Its link | Change how its orders start | Cambiar cómo empiezan sus pedidos |
| Menu | Make default… | Hacer predeterminado… |
| Confirm heading | Make {set} the default? | ¿Hacer {set} el predeterminado? |
| Confirm, one follower | The period {periods} follows the default, so from its next service the till puts free tables where {set} has them. | El periodo {periods} sigue el predeterminado, así que desde su próximo servicio la caja coloca las mesas libres donde las tiene {set}. |
| Confirm, several followers | The periods {periods} follow the default, so from their next service the till puts free tables where {set} has them. | Los periodos {periods} siguen el predeterminado, así que desde su próximo servicio la caja coloca las mesas libres donde las tiene {set}. |
| Confirm, one assigned | The period {periods} keeps the set chosen for it. | El periodo {periods} mantiene el conjunto elegido para él. |
| Confirm, several assigned | The periods {periods} keep the sets chosen for them. | Los periodos {periods} mantienen los conjuntos elegidos para ellos. |
| Confirm button | Make {set} the default | Hacer {set} el predeterminado |
| Add heading | Add a set to {department} | Añadir un conjunto a {department} |
| Start from | Start as a copy of | Empezar como copia de |
| Its hint | Every set shares the same tables. You move them around in the new set afterwards. | Todos los conjuntos comparten las mismas mesas. Después las mueves en el conjunto nuevo. |
| Name placeholder | For example, Summer terrace | Por ejemplo, Terraza de verano |
| Rename heading | Rename {set} in {department} | Renombrar {set} en {department} |
| Read failure | Floor plans could not be loaded. | No se pudieron cargar los planos de sala. |
| Try now | Try now | Reintentar ahora |

`floor_plans.column.set_zone`, `floor_plans.column.used_by`, `floor_plans.column.tables` and
`floor_plans.add_heading` go once nothing reads them. A department with table-service zones and no set yet
shows a muted box in place of the grid. Managers see "No sets yet. Add one to place this
department's tables." / "Todavía no hay conjuntos. Añade uno para colocar las mesas de este departamento."

Lists of periods use the dashboard's existing list joiner ("Bar and Lunch", "Bar y Lunch").

**Owner wording decision, 2026-11-30 at 09:13.** In the shipped confirmation, each sentence
identifies its names as periods. The singular starts "The period \"Bar\"" / "El periodo «Bar»".
The plural starts "The periods \"Dinner\" and \"Lunch\"" / "Los periodos «Dinner» y «Lunch»".
This applies to periods that follow the default and periods that keep their chosen sets.

### 4h. Guide

`apps/server/src/guide/en/table-service.md` and its Spanish twin gain a short section
**Floor plan sets** `{#floor-plan-sets}` near "Reset a zone to today's plan": what a set is, that
every period uses the default unless you choose another on Periods, that every set shares the
tables, how to add one (Add set on the department, then move the tables), and that Make default asks
before moving periods that follow the default. The page's help bubble links to it. Check
`apps/server/src/guide-content.test.ts` and `scripts/guide-links.test.ts` pass.

## 5. Not changing

- What a set stores, how a period chooses one, which set the till uses at a service start, and the
  layout editor.
- The server's rule that a department's later sets start as a copy.
- The delete dialog, apart from §4f.
- Periods' own Floor plan column (its muted "uses the department's plan" form is in the
  seasons-and-periods spec).

## 6. How to build it

Two slices for lane D, each with screenshots in its PR beside the matching frame, in both themes at
1440 and 390 pixels, and an `impeccable:impeccable-finish-reviewer` pass against the frames before
landing.

1. **The grid, the phone cards, the departments rule and the states (§4a, §4b, §4d, the loading and
   read-failure parts of §3, their strings and §4h).** Tests: each set is a column and each zone a
   row, with the counts and the spare text; a cell link goes to `layoutPath(set, zone)` with its
   `back`; the chips link to their periods; a department with no table-service zone shows the box and
   is not offered by Add set, while one with zones but no tables keeps its grid; placeholders while
   loading; the notice stays during Try now, which rereads, and recovery clears just the read error; the
   watch tests retry after a failed read while connected; viewers see plain values and have the link
   to the Periods list; the phone cards at 390 with no sideways scroll (measured
   `scrollWidth`). Axe tests in both themes for loaded, loading, failed and nothing-to-lay-out.
2. **Make default, Add set and the menus (§4c, §4e, §4f, their strings).** Tests: Make default with
   followers opens the dialog naming them and the others, and saves only on confirm; with none it saves
   at once; a refusal stays in the dialog; Add set from a department sends that department and
   offers its sets; the first set shows only Name; the menus' and
   cells' accessible names carry the department; the `*.unsaved.test.ts` for Add set still passes; a
   server test for `followsDefault` in `readFloorPlanSetsModel`.

Backlog: this settles three of A859's five looks (the solid Default badge, the Add set dialog's
missing explanation, and "Used by Dinner."). A859 keeps the till's banner and the floor menu's
heading.
