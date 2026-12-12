# A1920 cut 8 · Menus, Set menus, Extras and Options on a phone

**Outcome:** on a phone, a manager reads each menu, set menu, extras list and options list as one row in the same look as Users and Printers. Extras and Options stop scrolling sideways. Where the table is wider than 48 rem (768 px) nothing changes.

**Two pull requests, because together they are 4 to 5 hours:**
- **8a, about 3 hours:** Extras and Options, which scroll sideways today, plus the small things the watcher added on 12 Dec (last section).
- **8b, about 3 hours:** Menus and Set menus, which already stack on a phone and only change look. It replaces the stacked design the owner approved on 24 Nov, so its before and after pictures go to the owner, naming that, before it lands.

| Size in lines, from the trial | Product | Tests |
| --- | --- | --- |
| 8a (built: about +180/−100 and +455/−65) | about +90/−60, words included | about +90/−40 |
| 8b | about +165/−220, plus about 150 moved to a new file | about +110/−90 |

A fresh reader built a trial of this page on 12 Dec; its findings are included. Trial pictures: `receipts/a1920/cut8-trial/corrected-*` beside `before-*`; code: `cut8-trial.diff`.

Part of "5 onward" in `docs/superpowers/plans/2026-12-07-d-a1920-phone-list-rows.md` (main). Orders, Invoices and Fiscal filing still wait for #5791. This page goes into the PR as `docs/superpowers/plans/2026-12-12-n-a1920-menus-and-extras-phone.md`.

## Current design
- DESIGN.md, **List rows**, and the right halves of the pictures in `mockups/2026-12-07-phone-rows/`: bold name, status or price at the end, muted details under it, ⋮ kept. Owner, 7 Dec 13:54: "Yes, every list (Recommended)".
- The wide tables keep their approved drawings: `.impeccable/shots/menus-list-tabs-desktop.png` (24 Nov) and `mockups/2026-11-28-extras-options/modifiers-look-page-*-desktop.png` (28 Nov).
- **Set aside, as the 7 Dec answer is newer:** `menus-list-tabs-phone.png` and "On a phone" in `2026-11-24-menus-list-tabs-design.md` (state, price and links stacked under the name), and `modifiers-look-page-options-phone.png` (columns scrolling sideways).

## What each row shows
| List | Name line | End of the name line | Details, one grey line joined by ` · ` | On a line below, if there are any |
| --- | --- | --- | --- | --- |
| Menus | name | `Published`, `Unpublished`, `Checking…` or `Could not be checked` | `53 minutes ago` · `Main menu: Dinner, Lunch` · `Staff menus: Lunch` · `Online: /casa-delgado` | amber dot `Unpublished changes`, red dot `1 price clash`, both still links, side by side |
| Set menus | name | price | `Offered on: Lunch menus, Christmas`, or `Not on any menu` | |
| Extras | name | `Active` or `Disabled` | the products offered, `Chips, Salad` · `Used by: 3 products`, or `Not used` | |
| Options | name | `Active` or `Disabled` | the options, `Rare, Medium, Well done` · `Used by: 1 product`, or `Not used` | |

- Words before a colon are today's column headings and values are today's cells, so there are no new strings. A value that explains itself has no label ("Not used by any period", "Not on any menu", the products and options themselves).
- Period, menu and online names stay links; the product count still opens its Used by window. Links are separated by commas.
- An extras list with no products starts at its count. An unpublished menu with no period or online information has no details line.
- **What a phone loses:** sorting by tapping a heading, on all four lists (the headings appear only for a keyboard), and Customise columns on Extras and Options. Every other phone list is the same. A sort chosen on the wide table stays in force.
- The wide tables have no dot on Published, Active or Disabled, so neither do the rows.

## Pieces used
- The row: `wt-data-table`'s `phoneRow` and `phoneRowLabelled` (`packages/ui/src/components/wt-data-table-phone-row.ts`; the second comes with #5819, so this branch starts from that one and lands after it).
- Today's `statusWords`, `#changesLink`, `#clashesLink`, `customerMenuLink`, `#price`, period and holder links, `#usageCell`, `wt-row-actions`, row links, search, Filters, refusals.
- One new helper beside `phoneRowLabelled`: `phoneRowJoined(items, separator)`, which puts the commas or dots between links and keeps each on the line of the item before it. Build step 1 lists the screens moved onto it. `design-system.md` and `shared-pieces.md` gain a line.
- No new option, format or string. Search run: `rg "phoneRow|MenuListLayout|menuListStyles" apps packages`.

## Build
**8a**
1. The shared helper, with Prep stations, Printers, Devices, Products, Card readers, Users, Staff roles, Periods and Device profiles moved onto it.
2. `modifiers-screen.ts`: add `phoneRow`; drop the two 30 rem rules for the product count. On a phone the count becomes small teal underlined text on the same line as "Used by:", through the button's existing `--wt-action-*` settings. It can be pressed from `--wt-space-1` above its words to twice that below them (about 27 px), and the focus outline stays close round the words: at the 44 px this plan first asked for, it covered the list name above it, so tapping the name opened the Used by window.
3. Guide: `modifiers.md`, English and Spanish, says "the Used by column" and "the Status column"; say what the list shows instead, true at both widths.
4. A dated pointer in the 28 Nov spec's picture list.

**8b**
1. The Menus row goes in a new file, because `menus-screen.ts` is 2 lines under its size cap: the state word, its time, the two problem links, the period links and the row. Both widths draw the same pieces.
2. `set-menus-screen.ts`: add `phoneRow`; split the holder links out of `#offeredOn`.
3. On a phone these links flow as text, so a long name wraps in place instead of starting a new line.
4. Remove `MenuListLayout` with its probe, the `narrow` columns, `NARROW_LIST_COLUMNS`, the stacked styles, and the rule that turns a status sort into a name sort. Keep the wide table's width limit for long names. The old 52 rem switch needs no replacement: nothing overflowed at nine widths from 769 to 833 px in either language.
5. `docs/backlog/menu.md`: delete "Menu sorting on phones". A dated pointer at "On a phone" in the 24 Nov spec. Guide: `products.md` says "the Online column", English and Spanish.

## Tests (each starts red)
In the trial 64 of 1,073 cases failed, because the test browser is 414 px wide or the case sets a width under 768 px:
- 36 need only a wider page (1280 px, or 769 to 800 px for the cases that use 600 or 700 px). Checks unchanged.
- 4 read the old layout's marker. The two "right layout on the first draw" cases and "keeps the focus when the list narrows" stay, reading the new marker.
- 24 check the old phone layout and are rewritten to the new row, at least as strict. "Keeps the dot and the time on the state's line" becomes: each dot stays with its link.
- New at 390 px: one case per list for its own content, and each link and the Used by button does its own action without opening the row.
- "Tab order" in `modifiers-screen.test.ts` (line 2810 on main) keeps its check, at 1280 px.
- A11y: the phone row and the wide table, both themes. Every changed width or check is listed in the PR under "Changed test checks".

## Pictures, rules written first
Before and after at 390 and 1440 px, English and Spanish, light and dark, one menu open per page at 390, plus Menus at 800 px:
- P1 nothing scrolls sideways at 390. P2 name and details start 29 px from the left, as on Users. P3 ⋮ in view on every row.
- P4 links may wrap but are never cut off, and no line starts with a comma or a dot. P5 1440 px pictures identical to main. P6 Menus at 800 px does not cover or cut a column.

They go to lane P; 8b's also go to the owner.

`Design rule change:` the List rows line naming the lists that use phone rows gains Menus, Set menus, Extras and Options; Current drawings → Menus and Set menus lists drops `-phone.png`, and Extras and Options drops `modifiers-look-page-options-phone.png`. No rule changes.

Each pull request carries the part of these lines that is its own.

## Also in 8a, from the watcher's notes of 12 Dec (06:21 and 06:37)
- The keyboard outline of the ⋮ button was cut off at the card's right edge on every phone list. The shared table now draws it inside the button.
- "Job roles" / "Puestos" becomes "Staff roles" / "Roles de personal" in Users and Device profiles, including the warning `person.job_roles_changed` and the Catalan values where these keys have them, with the guide's two section headings, its two "visible job" sentences and Staff roles' Spanish introduction.
- Dragging a zone towards the next department opens a gap that pushes that department away. No small fix was found, so this part leaves the drag as it was.
- The link on Access roles, two permission explanations and the guide's paragraphs about access roles say "Staff roles" too, in #5837's words except two: the guide's "devices that take that role" and the Spanish "ningún otro rol de personal visible", where #5837 keeps the old word.
- The rota's "puestos" means shifts, so it stays.
