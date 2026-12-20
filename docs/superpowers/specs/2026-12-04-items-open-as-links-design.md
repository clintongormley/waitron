# A1844: every item the dashboard opens is a real link

Status: approved by the owner, 4 December 2026 ("i agree", to the proposal in section 2). Build: lane D.

## 1. What the owner asked for, and why

On 4 December 2026, answering a review question on PR #5094 (whole dashboard rows open on a click),
the owner widened the question about a duplicate keyboard stop into a general rule:

- The question, as the owner saw it: "**Two keyboard stops on the same invoice:** I'd drop the extra
  stop, as a small follow-up covering Invoices, Menus and Set menus together rather than in this PR.
  It means fewer Tab presses per row, and screen readers stop announcing the same thing twice. One
  thing I haven't checked: if the invoice number is a real link, it may let you open the invoice in a
  new tab, and dropping it would lose that."
- The owner's answer: "this is an interesting one. in general i want to be able to ctrl click on
  things to open them in a new tab, so all edit-items should be actual links"

**The why:** the owner wants to open several items side by side, or open one without losing their
place in a list, using the browser's own new-tab gestures.

**Success:** on the dashboard, anything you can open to look at or edit can be Ctrl-clicked
(Cmd-clicked on a Mac), middle-clicked, or right-clicked → "Open in new tab" / "Copy link", and the
new tab shows that item open. A plain click behaves exactly as it does today.

**Anti-goals:** a plain click that reloads the page; a new tab that shows something other than the
item; a row that announces itself twice to a keyboard or screen-reader user; losing PR #5094's
"click anywhere on the row" behaviour.

## 2. What the owner decided

Each is quoted as asked and as answered, in this session on 4 December 2026.

**D1. What a new tab shows for an item that opens in a window.** Asked: "the new tab opens the same
screen with that item's window already open on top, just as if you had clicked it there. Closing the
window leaves you on the list. For example, an address ending `/staff/person/42` opens Staff with that
person's Edit window showing. … Is the window-opens-on-top behaviour what you'd expect in the new tab?"
Answer: "yes and yes" (the second "yes" approved landing #5094 first, done the same day). The
rejected alternative, a full page per item, was named in the same message as "a much bigger
redesign".

**D2. The six-point proposal.** Asked, verbatim:

> 1. **Every item that opens a window gets an address.** Opening the item normally adds a step to the
>    browser's history, so Back closes the window. The product editor already works this way.
> 2. **New tabs:** opening that address in a new tab shows the list with the window already open.
>    Closing the window leaves you on the list.
> 3. **Right-click on a row** shows the browser's own link menu: "Open in new tab", "Copy link".
> 4. **Item gone or not allowed:** if the address names something since deleted, or something you're
>    not allowed to open, the tab shows the list with a one-line note saying why, rather than an error
>    page.
> 5. **One keyboard stop per row:** where a row also has a link to the same item (the invoice number
>    on Invoices, the names on Menus and Set menus), that inner link becomes plain text and the row
>    link carries it. This answers your earlier question about the extra stop.
> 6. **Beyond tables:** other places that name an item get the same treatment, such as an invoice
>    number shown inside an order. "Add" buttons stay buttons, and so do calendar days, where
>    Ctrl-click already means "pick several days".
>
> Does that match what you want?

Answer: "i agree".

The approach (a real `<a href>` per row, rather than a button that calls `window.open` on a modifier
click) was presented in that message with its reason: a button cannot offer the browser's right-click
link menu, middle-click or "Copy link", and screen readers would still announce a button.

On 7 December 2026 the watcher cleared use of the Extras or Options editor when you open an
attached list in a new tab. List edits save directly to the shared list. A plain click still opens
the form over the product with the existing Back behaviour. The same choice covers a saved option opened from that form: its link opens the saved option
over its list in Options. An ordinary click edits it over the product’s list. The watcher
cleared this at 12:01 on 7 December 2026.

On 18 December 2026 the watcher cleared the same choice for saved courses in **Edit courses…**. A plain click renames in place. A new tab opens **Courses** ready to rename the course and leaves the unsaved product in the original tab.

On 20 December 2026 the watcher cleared a third exception for Calendar’s period pencils.
Click to edit over the week or special day, keeping Calendar’s check for unsaved changes on Back.
A copied link or new tab opens the saved period over its own list on **Periods**.
The unsaved hours belong to the original Calendar tab and cannot travel with the link.

## 3. How it works today

- **The shared table.** `wt-data-table` (`packages/ui/src/components/wt-data-table.ts`) takes
  `rowClick(row, opener)` and `rowClickLabel(row)`. Since #5094 every clickable row is covered by one
  transparent `<button class="row-activate">` (`packages/ui/src/row-activate.ts`); a click on any cell
  not opted out with `activatesRow: false` reaches it. Tables not built on `wt-data-table`
  (`reorder-table` users: Courses, adjustment reason tables, the product editor's variant and option
  tables) use the same `rowActivate` helper.
- **Real links already exist.** `captureAppLinks` and `leftToBrowser` (`packages/ui/src/app-links.ts`)
  turn a plain left click on a same-origin `<a href>` into an in-app move through the navigation
  guard, and leave Ctrl, Cmd, Shift, Alt and middle clicks to the browser. The dashboard installs
  `captureAppLinks` once, in `dashboard-app.ts`; Menus, Set menus, the menu structure table and other
  screens call `leftToBrowser` in their own link handlers.
- **Addresses.** `dashboardPath` (`apps/dashboard/src/navigation.ts`) lists each screen's address
  words. Several items already have one: a product (`product`, `editor`), a menu and a set menu
  (`menu`), an order (`order`), a printer (`printer`), a device (`device`), a card reader (`reader`),
  a device profile (`profile`), an Extras or Options list (`list`), a department or zone
  (`department`, `zone`). The product editor's history (`products-editor-history.ts`) pushes a
  history entry on open and goes back on close: the model for D2.1.

## 4. The design

### 4.1 The shared table gives each row a link

- `wt-data-table` gains an optional `rowHref(row): string | null`. When it returns an address, the
  row's activator is an `<a href>` instead of a `<button>`, with the same label, position, focus
  return and "click anywhere on the row" reach as today. When it returns `null` (or `rowHref` is
  unset) the activator stays a button, as today.
- A plain click on the row link opens the item in place exactly as now: through `captureAppLinks`, or
  the table's own handler, without a page load. A click with a modifier key, a middle click, or the
  browser's link menu is left to the browser.
- `rowActivate` (the helper for tables outside `wt-data-table`) gains the same option.
- A row with a link has one keyboard stop: the row link. Any inner link to the same item becomes
  plain text (D2.5): the invoice number on Invoices, the names on Menus and Set menus.
- Links and controls inside a row that do something different keep their own action, as #5094 left
  them.

### 4.2 Every item window gets an address

For each table in section 5 whose item opens in a window without an address, add address words to
`dashboardPath` and make the screen:

- open the window when the address names an item, including on first load in a new tab (D1);
- push a history entry when the window opens from a click, and go back (or clear the words, when the
  entry was not its own) when it closes, so Back closes the window (D2.1), following
  `products-editor-history.ts`;
- keep unsaved-changes protection: closing through Back, or following a row link while a window has
  unsaved changes, goes through the existing navigation guard.

### 4.3 An address that cannot open

When an address names an item that no longer exists, or that the person may not open, the screen
shows its list and a one-line note saying which and why, in the screen's usual notice style, and
clears the item words from the address (D2.4). Its wording follows the house refusal rule: say what
happened; no error page. Each note's wording goes in the dashboard strings in English and Spanish.

### 4.4 Beyond tables

Every other place that names one item and opens it (an invoice number inside an order's details, a
product named in the Units "in use" list, and the like) becomes a real link to that item's address
(D2.6). "Add" buttons stay buttons. Calendar days keep Ctrl-click and Cmd-click for picking several
days (`day-picking.ts`).

## 5. The tables

Found on 4 December 2026 by searching `.rowClick=` and `rowActivate(` outside tests; the plan
re-runs both searches and adds anything new. "Has an address" means the screen's file already writes
the item's address words; the plan confirms each one opens the same window from the address alone.

**Has an address (needs the row link only):** Products list (`product-list.ts`), Menus, Set menus,
the menu structure table, Orders, Card readers (`payments-screen.ts`), Devices, Printers (the
printer editor), Device profiles, Extras and Options (`modifiers-screen.ts`), departments and zones
(`departments-list.ts`), opening-hours periods (`periods-list.ts`), the Units "in use" list (opens a
product).

**Needs an address:** Staff (`staff-list.ts`), Access roles, Staff roles (`staff-roles-screen.ts`),
Units, Courses (`course-list.ts`), cancel and discount reasons (`reason-tables.ts`), the adjustment
report's people (`adjustment-report-screen.ts`), Invoices (`tax-office-screen.ts`), Filing cases
(`fiscal-filing-screen.ts`), Print agents and the printer status window (`printers-screen.ts`),
Modules (each module's settings panel), Appearance themes (`themes-card.ts`), Translations
(`content-languages-screen.ts`), prep stations (`station-table.ts`), and the product editor's
variant and option tables (`variant-table.ts`, `option-list-form.ts`), whose windows open inside the
product editor and so need words under the product's address.

## 6. Constraints

- **Rows that drag.** Some tables reorder by dragging a row or holding it on a touch screen. A link
  is draggable by the browser and a held link shows the phone's link menu; neither may replace the
  table's own drag or hold. Turn off the browser's link drag and long-press menu (for example
  `draggable="false"` and `-webkit-touch-callout: none`) only on rows that drag or hold.
- **Text selection stays as it is.** The owner decided on 4 December 2026 that a drag across a
  clickable row need not select text ("ok it", to leaving it unchanged).
- **The Products Available column** keeps its `activatesRow: false` opt-out from #5094, and
  `scripts/row-opt-out.test.ts` keeps failing on any other.
- **English-only code;** new strings go through the dashboard's string tables in both languages.
- **Design system.** Update `docs/developers/design-system.md` where it describes `wt-data-table`'s
  row activation, Menus' "Unpublished changes" link and the Invoices number link.

## 7. Left to the builder

- The exact address words for each new window, following `dashboardPath`'s existing style.
- How to slice the work. A sensible order: the shared table and `rowActivate` first, with the tables
  that already have addresses; then the windows that need addresses, a few screens per slice.
- Whether a guard can check that every `rowClick` table also has a `rowHref` (with a named,
  commented exception list), in the style of `scripts/row-opt-out.test.ts`.
- Adding a line to `.claude/rules/ui.md` so future screens follow the rule: an item a person opens
  is a real link to an address that opens it.
