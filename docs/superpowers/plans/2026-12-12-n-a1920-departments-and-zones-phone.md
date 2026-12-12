# A1920 cut 7 · Departments and zones on a phone

**Outcome:** on a phone, a manager reads each department and its zones as one row each, with no sideways scrolling, and still drags a zone by its handle or opens a row or its ⋮ menu. Where the table is wider than 48 rem (768 px) it does not change, apart from one setup note (below).

It also fixes two things on Access roles that the watcher added on 12 Dec 04:51: the large gaps around its heading, and its link saying "Job roles" where the page is called "Staff roles".

Part of "5 onward" in `docs/superpowers/plans/2026-12-07-d-a1920-phone-list-rows.md` (main). Taken now because Orders, Invoices and Fiscal filing wait for #5791. No open pull request touches these files (checked 12 Dec 2026).

## Current design
- DESIGN.md, **List rows**, and the right halves of the pictures in `mockups/2026-12-07-phone-rows/`: bold name, muted details under it, ⋮ kept. Owner, 7 Dec 13:54: "Yes, every list (Recommended)".
- The closest built sibling is **Periods** (#5769, #5778; owner, 11 Dec 17:40): a grey band per department with a slightly larger name, its items below with no extra indent. Same shape of list, so the same look.
- The wide table keeps `mockups/2026-11-29-departments-and-zones/` and its spec, `2026-11-29-departments-and-zones-design.md` §3. From it the phone row keeps the handle before a zone's name, and each setup note (amber dot, sentence, link) under the name it concerns.
- **Set aside:** that spec's decision 6, "On a phone the table keeps all its columns and scrolls sideways", and `390-light.png`. The 7 Dec answer is newer.

## What each row shows
| Row | Name line | Under the name, if there are any | Details, one grey line joined by ` · ` |
| --- | --- | --- | --- |
| Department (grey band) | name | its setup notes, as today | `Counter service · Paid before preparation`, or `Table service` |
| Zone | handle, name | its setup notes, as today | only what the zone sets for itself, for example `Counter service · Paid at collection` |

- The values are today's cell words, so this list needs no new strings. They explain themselves without their column headings, with one exception: a table-service department with a counter zone also has a counter payment. There the heading goes in front: `Table service · Counter payment: Paid before preparation`, through `phoneRowLabelled`.
- A zone that follows its department in everything has no details line. The wide table's dash, and the heading help that explains it, are not needed on a phone.
- Nothing sits at the end of the name line: neither setting is a status.
- The details and notes of a zone start under its name, not under its handle.
- **The tax-agency note** ("Set up the tax-agency description") is a button that sits off-centre beside its dot, on main too. It becomes a teal link-style button level with its dot, at both widths, as the 29 Nov spec §3 draws every other note. It still opens the same field.

## Pieces used
- The row: `wt-data-table`'s `phoneRow` (`packages/ui/src/components/wt-data-table-phone-row.ts`), for the layout, the 48 rem switch and the hidden headings.
- The department band: Periods' phone rule for it (`periods-list.styles.ts`, `[phone-rows]::part(department-cell)` and `::part(tree-cell)`), moved into one exported style both lists use, instead of a copy.
- Unchanged: the heading and Add department button, `wt-row-actions`, row links, how the drag handle works, the setup notes, the page-wide notes, the unassigned-zones line and refusals.
- `phoneRowLabelled` comes from cut 6 (#5819), so this branch starts from that one and lands after it.
- Access roles' heading: `titleRowStyles` (`apps/dashboard/src/widgets/title-row.ts`), as Devices, Card readers and Orders use.
- No new shared piece, option, format or string. Search run: `rg "phoneRow|department-cell|titleRowStyles" apps packages`.

## Build
1. `packages/venue-service/src/dashboard/departments-list.ts`: add `phoneRow`. Split the Name cell into the handle with name, and the notes, so both widths draw the same pieces. Split `#policy` so the cell and the details line share one answer for "does this apply, and is it the zone's own".
2. Same file, styles: the `[narrow]` rules (440 px and under) can no longer apply, because the phone row starts at 48 rem. Remove them with the `service-policy` part, and give the handle and ⋮ their phone positions: without that a zone's ⋮ sits 8 px above its name, and the handle pushes a one-line zone's details 7 px down.
3. `periods-list.styles.ts`: move the two phone rules for the department band into a small file of their own that both lists use, without Periods' swatch colours.
4. Guides: the staff guide's sentences beside Access roles say "staff roles", as the link now does. `table-service.md` needs no change: it says to click a row and drag a zone by its handle, true at both widths, and names no column.
5. A dated pointer at decision 6 of the 29 Nov spec.
6. `apps/dashboard/src/screens/access-roles-screen.ts`: use `titleRowStyles` for the list's heading, without the extra toolbar and title margins there (the role editor keeps its own); the link's words use the page's own name ("Staff roles", "Roles de personal"). Catalan stays as it is: that page has no Catalan name yet.
7. Prep stations' Add button is cut off at 320 px in Spanish (seen by lane P): let it fit.
8. `packages/staffing/src/dashboard/strings.ts`: a staff role nobody holds reads "Sin personas" in Spanish instead of "Nadie", which says too little without its label on a phone (the watcher, 12 Dec 05:36). It changes at every width.

How a drag works does not change. The copy that follows the pointer takes its weight from the row's name, so it stays bold on a phone.

## Tests (each starts red)
- The test browser is 414 px wide by default, so these suites turn into phone rows. These change for that reason:
  - Six read columns, dashes or the column order. They are set to 1280 px, checks unchanged.
  - Four drag cases need a table wider than its box. The two pointer cases run at 800 px with a forced wide table, checks unchanged. The two keyboard cases set their own 300 px width, so they get the same forced wide table.
  - The two "keeps every row's menu on screen" cases stay at 390 px and no longer expect the table to overflow.
  - The two "keeps stacked notes and Service visible" cases are the rewrite below.
- New in `departments-list.test.ts` at 390 px: the details of a counter department, of a table department with a counter zone, of a zone with its own settings and of a zone that follows its department (no line); each note with its link sits under its own row's name; a zone's details start at its name's left edge.
- `departments-zones-drag.test.ts` at 390 px: one pointer drag and one keyboard move write the same request as on the wide table.
- "keeps stacked notes and Service visible on a phone" checks the old Service column. It becomes the notes-under-the-name case above, with Service read in the details line.
- "aligns a zone's row controls with the name" also runs at 390 px; its 3 px limit catches the ⋮ being too high.
- `access-roles-screen.test.ts`: the link's words in English and Spanish.
- The a11y files cover the phone row and the wide table in both themes.
- Every case whose width or check changes is listed in the PR under "Changed test checks".

## Pictures, rules written first
Before and after at 390 and 1440 px, English and Spanish, light and dark, plus one zone menu open and one drag in progress at 390:
- P1 nothing scrolls sideways at 390.
- P2 a department's name starts at Periods' left edge, and a zone's details start under its name.
- P3 ⋮ in view on every row, and the handle clear of the card's edge.
- P4 a setup note reads as one sentence with its link, not cut off.
- P5 1440 px pictures identical to main, apart from the tax-agency note and Access roles' heading and link.
- P6 Access roles at 390 and 1440 px: the heading starts where Departments and zones and Prep stations start theirs, with 16 px under it. Units adds its own 16 px above its title, so it is not the pattern.

They go to lane P, then the owner.

`Design rule change:` the List rows line that names the lists using phone rows gains Departments and zones; Current drawings → Departments and zones drops its remark about decision 6. List rows also gains two entries: how this list looks on a phone, and its setup notes.
