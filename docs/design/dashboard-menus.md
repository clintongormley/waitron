# Dashboard: menus, departments and floor plans

Menus, products, units, departments, periods, table QR codes, floor plans, the calendar and bookings.

The rules for every screen are in [DESIGN.md](../../DESIGN.md), and so is what `mockups/`, `till/` and
`shots/` stand for (its "Current drawings"). A Pattern named here without a file is in this file or
there; the list at the top of its Patterns says which file holds which. Who decided each point:
[design-decisions.md](../developers/design-decisions.md#dashboard).

## Current drawings

- **Menus and Set menus lists:** `shots/menus-list-tabs-desktop.png`, each tab read as its own page.
  Spec: `2026-11-24-menus-list-tabs-design.md`. Approved 24 Nov. Set aside:
  `menus-list-tabs-phone.png`; on a phone, "Dashboard lists on a phone" ([dashboard.md](dashboard.md)) and #5870's pictures
  apply (12 Dec). A menu that one zone uses names the period and the zone, "Lunch (Terrace)"
  (lane P's read, not an owner decision; A1523).
- **Menu editor:** `shots/menu-editor-mock-6.png`, `-7.png`, `-9.png`. Spec:
  `2026-11-24-menu-editor-redesign-design.md`. Approved 24 Nov.
- **Raise all prices (menu editor):** A1523 drawings v4, `action`, `raise`, `percent`, `filled`,
  `rounded` and `preview`. Approved 23 Dec 2026, "Yes, build it (Recommended)", with "Yes, amount or
  percentage (Recommended)" for this window. A menu that includes another has "Raise all prices…" in
  its own ⋮, after the Add rows. A compact window shows the menu's name, muted, under the title, then
  Amount or Percentage and one Increase field. Apply raises each dish or size price on this menu
  once, rounded to the cent, and leaves alone a price that would not change. Raised prices are drawn
  as the menu's own, bold with "usually {price}". The page's Undo bar ("4 prices raised") takes the
  whole raise back until the next edit or Save. The included menu, set menus and paid extras keep
  their prices; the window does not say so. A wrong increase shows its reason under the field once
  the person leaves it; a refusal by Apply is on the red line, and names the dish when a dish is the
  cause. In Preview, an added dish shows its price after its link, with the source menu beneath. The
  error's and the refusal's words, leaving unchanged prices alone, the arrow and the "…" are not
  owner decisions (#6982).
- **Customer menu tab (sharing, style, photos):** `mockups/2026-11-28-customer-menu-sharing/`
  `sharing-*`; style and print `shots/guest-menu-mock-19.png`, `-20.png`. Spec:
  `2026-11-24-customer-menu-design.md`. Approved 24 Nov; sharing 28 Nov.
- **Products list:** `shots/products-mock-b2-list.png`, `-b2-tree.png`, `-b2-add.png`. Spec:
  `2026-11-24-products-list-redesign-design.md`. Approved 24 Nov. The strip above it: `~/waitron-campaign-p/designs/a2624/pictures/`, `01` to `04b`, with the owner's later words (Page banner and notices). Approved 30 Dec 2026.
  A product, variant or option that is switched off says **Sold out** («Agotado»), the till's word, in its tag, in the counts and in **Mark sold out**; **Mark available** and the **Available** column and filter keep their names. Unavailable stays for device profiles and card readers. Not an owner decision: the watcher, 27 Dec 2026 09:55 (A2504, #7500).
- **Extras and Options:** `mockups/2026-11-28-extras-options/modifiers-look-*`. Spec:
  `2026-11-28-extras-and-options-pages.md` §3. Approved 28 Nov. Set aside:
  `modifiers-look-page-options-phone.png`; on a phone, "Dashboard lists on a phone" ([dashboard.md](dashboard.md)) and #5859's
  pictures apply.
  In an extras list, Portion shows its unit inside the field, `200 g`, and the price beside it,
  which is for that portion, shows none: `€4.20`. A product sold by the each has no portion to type
  and keeps its short name beside the price, `€0.50 ea`. This replaces §3.3's units beside the price
  for a product with a portion (as built: owner, 25 Dec 2026 09:44, #7169).
  On a phone, a product with no unit shows its price alone, `€0.50`; the wide table still says Each
  («Sin unidad»). (The watcher, 30 Dec 2026 14:19, A2661, #7924; not an owner decision.)
- **Image library:** `mockups/2026-11-28-image-library/` `f1`–`f11`. Spec:
  `2026-11-28-image-library-design.md`. Approved 28 Nov.
- **Units:** `mockups/2026-11-28-units-screen/` `units-list`, `units-list-menu`, `units-edit`,
  `units-del-refused`, `units-del-ready`, `units-products`. Spec: `2026-11-28-units-screen-design.md`.
  Approved 28 Nov.
  Waitron's own units (gram, kilogram, litre, milligram, millilitre) carry the grey Built in badge:
  beside the name in the wide table (`listNameWithBadge`), and first on the line under the name on a
  phone. They cannot be edited, deleted or translated: the row opens **Products sold in Kilogram**
  and ends in ›. Their Decimal places cell is empty, a phone row leaves that part out, and the
  column's filter ignores them. Once the list has loaded and holds no units of the venue's own, the
  Filters button is not shown and Search stays (the watcher, 24 Dec 2026 16:01, not an owner
  decision). A venue's own unit opens Edit unit and keeps its ⋮. For every unit, the products window
  says only how many there are, "15 products" or "1 product"; with none, the list says "No products
  are sold in this unit." This replaces `units-list` for those five rows, and the sentence under the
  title in `units-products`. Drawings `units` and `units-phone`, approved by the owner, 24 Dec 2026
  13:57: "this is good" (desk `done/20261224-1351-a-a2364-units-page.md`).
- **Departments:** `mockups/2026-12-27-department-page/` `pictures-round-7`. Approved 27 Dec 2026
  ("yes, proceed"). It replaces all of `mockups/2026-11-29-departments-and-zones/`. There is no zone
  window and no page of periods or floor plans for the whole venue: a zone is changed on its
  department's tabs, and its old address opens the department's Details (lane E's choice, not an
  owner decision; #7680).
- **A department's Table service and Counter service tabs:** `mockups/2026-12-27-department-page/`
  `pictures-round-7`, 04 and 07. Approved 27 Dec 2026 ("yes, proceed"). They replace
  `mockups/2026-11-30-service-tab-joined-buttons/` option B. Orders are for («Los pedidos son»)
  shows wherever takeaway VAT applies, because it also decides how an order without a table sells:
  on Counter service, or, in a department with no Counter zone, on Details under Add zone, where it
  is called "Orders without a table are for" («Los pedidos sin mesa son»), since an order at a table
  is always eat-in. Starts as («Empieza como») stands only on Counter service, needs Chosen on the
  till, and sets only how Counter orders start. Both follow the choice on screen before Save, and a
  zone's own setting for how orders start wins over the department's. (The watcher, 28 Dec 2026
  02:33, 03:08 and 17:25; the place and the name without a counter: lane P; not owner decisions;
  #7603, #7664.)
- **A department's Online table orders tab:** `mockups/2026-12-27-department-page/` `pictures-round-7`, 05 and 06. Approved 27 Dec 2026 ("yes, proceed"). It replaces the "In every zone" card and the zone's window on Table QR codes. From the top: the switches "Guests can order from their phones" and "Guests can pay from their phones"; **Print codes…** and **Replace codes…**; "Orders a waiter must accept", with **First order** or **Every order**; "And any order that takes a table over either limit in 10 minutes" over **Dishes and drinks** and **Amount**, both required; and "Orders are accepted on", which takes one or more tills, or **Any till**. While SumUp or email is missing, "To let guests pay from their phones" and the missing buttons stand in the second switch's place. The line about choosing a short web address stands above the two code buttons, under the conditions given in "Table QR codes".
  **By zone** ends the tab, as on Counter service: each folded table zone says "Same as the department" or names what differs. Open, it offers Inherit beside each choice, and its own tills. An inherited till list names only the department's tills that serve that zone, or Any till when none does. The two limits belong to the department alone. They show, and are checked, while the department or any zone uses First order, with the same sentence. Choosing Any till clears the named tills.
  A zone paid before sending can take phone orders only while its guests can pay from their phones. When the department turns phone orders on, a zone that cannot is left off, and its section says, before and after Save, "Terrace is paid before the order is sent. Guests cannot pay from their phones." A choice that conflicts with a zone is refused under the control that was changed, in ordinary secondary text, never red, and the control is not marked as wrong; a screen reader still hears the reason (owner, 29 Dec 2026, 14:49, "shouldn't be red - it's not an error"). A real mistake, such as an empty limit, stays red: "Terrace takes orders from phones and is paid before sending." When that control is a zone's, its section opens. When several zones conflict, the first is named.
  Everything is saved with the page. The tab shows only when the department has a saved table zone, and stays hidden until guests can order. (The short words "Any till", the limits staying while a zone uses First order, the inherited tills, and the refusal beside the choice that caused it: the watcher, 29 Dec 2026 00:01. The reason in a zone's section and the place of the web-address line: lane P's read. No frame for these, except "Any till"; not owner decisions.)
- **A department's Online collection tab:** `mockups/2026-12-27-department-page/` `pictures-round-7`, 02, 02-two and 18. Approved 27 Dec 2026 ("yes, proceed"). It replaces Collection's settings under Ways to order, and stands after Counter service in a department with a saved counter. From the top: the switch "Customers can order online for collection"; Orders go to, a list with two or more counters and plain text with one; Preparation time and Times every side by side, with Most orders at each time below; one grey line, "Paid when ordering. Today: Lunch 13:00–16:00, Dinner 20:00–23:30, as set on the Calendar.", naming the periods and leaving out the hours when the counter is closed, or "No times today, as set on the Calendar.", or, until collection is saved as on with that counter, "Collection times on the Calendar."; then Link and QR code, with Customer menu's address, link, Copy link, Download and Print, and no Embed code. The line and the link show only while the switch is on. Times every offers 5, 10, 15, 20, 30, 45 and 60 minutes, starts at 15, and adds a saved value that is not in the list. Two departments cannot have the same address, and a department that is switched off keeps its own. Save stays on the tab, because the link appears after it; Cancel leaves the department without asking, as on the other tabs, unless an opened period has unsaved changes, and Cancel on another tab asks first when this one has unsaved changes. Turning collection off asks first, with Cancel and Turn off, when a saved link could be in use; changing the address asks as on Customer menu. The tab is hidden until guests can order, and until then the address may be empty and has no star. (The list of minutes and the empty address: the watcher, 28 Dec 2026 23:21 and 22:20; what Save and Cancel do, and the buttons of the question: lane P's reads; not owner decisions; #7726.)
- **A department's receipt printer:** as built (#6954),
  `~/waitron-campaign-n/receipts/a2011-ui/pr5/built/`. "Receipt printer" («Impresora de tickets») is
  the first field on a department's Receipts tab. With none of its own, it shows the venue's receipt
  printer as an inherited value, "↳ Bar" with its paper, and "switched off" when it is, or "↳ None"
  when the venue has none. The list starts with "↳ Inherit: Bar", then every switched-on receipt
  printer by name; a saved or picked one since switched off stays, marked "switched off". There is no
  "No printer" choice. Under the field: "For bills closed unpaid at day end or on a device with no
  printer." («Para cuentas cerradas sin cobrar al final del día o en un dispositivo sin impresora.»).
  A save refused because the printer was switched off meanwhile keeps the choice and puts "This
  printer is switched off." in red between the field and that line. Inheriting the venue's printer:
  owner, 22 Dec 2026, "a per department main printer which inherits from the venue main printer". The
  built field and the Printers page: owner, 23 Dec 2026 11:34, "Land it when green (Recommended)".
  The line under the field: the watcher, 23 Dec 2026 06:05, not an owner decision. Set aside, in
  `~/waitron-campaign-l/receipts/a2011/drawings/`: `d3-*-none-*`, `d3-*-open-*` and the longer line
  under the field in every `d3` picture.
- **Courses page:** `mockups/2026-11-28-courses-fire-hold/` `list`, `open`, `phone`. Spec:
  `2026-11-28-a1650-table-warnings-design.md` §4–5. Approved 28 Nov. A department's Tables tab is now
  Table service, round 7 picture 04, and its first heading is "Inactivity alerts".
- **Prep stations and Routes:** `mockups/2026-11-29-prep-stations/` `f1`–`f10` (`f3`, `f4`
  redrawn). Spec: `2026-11-29-prep-stations-design.md` §3. Approved 29 Nov. Set aside: the "Done on the screen" setting
  (removed 11 Dec, `2026-12-11-a2008-kitchen-boards-design.md` §1 answer 12).
- **Floor plans:** `mockups/2026-11-29-floor-plans/` `f1`–`f6`. Spec:
  `2026-11-29-floor-plans-design.md` §3. Approved 29 Nov (desk
  `approvals/a1670-floor-plans-owner-words.md`, which leaves one narrowed rule unconfirmed). The
  tables list's Made of column names a joined table's parts by their saved names in number order
  ("Bar 2, Bar 10"). After Save, the editor shows its booking warnings as one amber box under its
  title, one line per booking with a warning icon, worded as in the Seat window («La reserva de
  «Garcia» empieza en Table 12 a las 21:30.»); a joined table is named by its own saved name. The
  editor draws the box itself until a shared warning strip exists (the watcher, 20 Dec 2026 01:39;
  A2109, #6486; not an owner decision). The editor stays open after Save. The button beside Save
  says **Close** while nothing is unsaved and **Cancel** once something is (the watcher, 27 Dec 2026
  13:55; A2527, #7533; not an owner decision).
  The list is a department's tab: `mockups/2026-12-27-department-page/pictures-round-7` `10`,
  approved 27 Dec 2026. The editor and the windows stay as here.
  In the editor's list of tables, a filled teal square is a table on the plan, a filled grey one is
  part of a joined table on the plan, and an outlined one is spare. Under the outlined square, in
  the same button, stands **Place** («Colocar»), small, teal and underlined. Pressing it puts the
  table on the plan and selects it, and the word goes (A2662, #7921; lane P, 30 Dec 2026; not an
  owner decision).
- **Calendar:** `mockups/2026-11-29-calendar-colour/` `q1b`, `q2`, `q3`, `q4`, `q4b`, `s2`, `s3`,
  `s4`, `h1`, `d1`, `m1`. Spec: `2026-11-29-calendar-redesign-design.md` §3. Approved 29 Nov. Its Year/Month/Week switch and painter rows take
  one-of-each round 10. Approved 30 Dec 2026 ("lgtm"), built in part: the next entry, which wins
  over these pictures wherever both draw the same thing.
- **Calendar on a phone, its hours editors, and its Help words (A2671):** `mockups/2026-12-30-calendar-phone/pictures/`, with `design.md` in the folder above them, which also describes the states with no picture. The editor of a season's hours: `01`–`07`, `09` and `10`; Staffing: `08`, `08b`, `12b`; a special day: `11`–`12d`; Month and Week: `13`–`15`; the wide editors: `17`, `18` and `20`; Help: `16`, `19`; Spanish and dark: `90`–`96`. Approved 30 Dec 2026 ("lgtm"). Under 720 px wide or 480 px high an editor shows one day at a time: a strip of seven days, then that day's hours as rows, each opening a window. A special day's strip shows its dates, and a single date has no strip. Hours it takes from the season are grey after a small ↳ on a phone, and faded with the same ↳ on a wide screen. Its ⋮ has "Follow the season", in place of Clear in Opening hours and beside it in Staffing, and "Copy to…" only with more than one date. The day letters are the shared narrow weekday, as in the Calendar's Year («L M X J V S D»; Catalan "dl. dt. dc."). Under 480 px high the strip's columns are 24 px tall and its boxes 44 px. Add hours opens on the chosen period's hours from another weekday, or, when there are none or the day already has them, on the next free quarter hour after the day's hours. Add closed hours opens on the last open hour of the zone's last period, or, for a zone closed all through service, on the department's last open hour. A zone's closure outside its department's hours has its own striped row on a day the department opens. The wide grid stays, and there a block opens the same window in place of the "Change to" menu; its top and bottom handles never cover its hours. On a Staffing block shorter than four hours the handles are thin lines in the colour of the block's text, and its words do not move. No editor has instruction sentences or a "Shaded: …" line at any width; how it works is in Help. "Close the whole venue" stands above the department: on a phone as one tick for the chosen date, on a wide screen as a row with one tick per date. Under 720 px wide or 480 px high, a special day's Cancel, Delete special day and Save stay on one row at the bottom, each 44 px tall with 8 px at its sides: 8 px after Cancel, at least 12 px before Save, and Save at the right edge. Where Delete special day does not fit on one line, its label takes two lines, broken between words, and the button stays 44 px tall. Year and Month open at the top of the page at every width, and only Today scrolls. Under 720 px wide, Month and Week show the seasons on one row that slides sideways: today's season first, then the later ones, then the earlier ones, and Add season last. The row runs to both edges of the screen and fades at a side with more. The word "Seasons" is read out but not drawn, and with Help on its "?" is the first thing in the row. A long season name wraps inside its button. Sliding the row never changes the date. Year keeps its seasons on as many lines as they need, with "Seasons" drawn. In Month and Week the key stands below the days; from 720 px it stands above them. In the wide Week, a block without room for both shows the period's name and leaves out its times. In `20` the ⋮ is drawn too near the date: it stays at the column's right edge. In Staffing, a phone's rows give the role, its count and its times ("Kitchen × 2"), and roles needed at the same time stand side by side in the strip. Under the day's name stand its open times ("Open 09:00–00:00") or, for a prep station, "Orders 12:00–23:00"; a day without them says "Closed". A day with no blocks says "No staffing", and a date that follows a season day with none says "Follows the season". A block that crosses the start of the business day has its day and its row outlined in red, and the editor opens on that day. The area list shows its label, "Department or prep station". The same field comes first in the Add and Change windows at every width. In Change it lists the block's own area and the others where its role can work; saving another choice moves the block there, and the editor then shows that area. Add lists every area and clears a role that cannot work in the one chosen. Add staffing opens on the day's first period, or on the first quarter hour of a day with none; in the wide grid, pressing an empty hour opens it on the quarter hour pressed. Changing one block of a date that follows the season gives the whole date its own staffing. On a phone held sideways, How many, From and To share one line.
- **Table types (A1013 stage 1):** `mockups/2026-12-29-online-booking/pictures/` `07-table-types-*`,
  `08-table-type-*`, `09-floor-plan-*` and `09-add-tables-1280`, with `91-es-table-type-*` and
  `94-dark-table-type-*`. Approved 30 Dec 2026 ("The rest is approved. Build the plan and queue with the watcher"). Spec for this entry
  and the next two: `2026-12-29-online-booking-design.md`. In the floor plan
  editor, Type stands where the pictures of "Floor plans" above show Seats, both in the panel of one
  table and in Add tables, where every table added together gets the same type. A joined table has no
  type and keeps Seats. The closed field shows only the type's name. The open list shows each type's
  seats in grey under its name, the same line as in Made of (the watcher, 30 Dec 2026 02:57; not an
  owner decision), and ends with "Add table type…", which opens the type's window over the editor and
  chooses the type once it is saved. An empty Type turns red without a sentence, as every required
  field does. The line under the editor's title reads "Tables are shared by every set. Adding,
  editing or deleting one here does it in every set." The grey line under Moveable in picture 09 is
  not built (A2630). Deleting a type that tables use
  says only "10 tables use 'Table for 4'.", with Close (the watcher, 30 Dec 2026 01:43; not an owner
  decision). States with no picture, for all three entries: "States that are not drawn" in
  `design.md` beside the folder, except "Needs a type" and "Choose a department", which are not built,
  because no old data is converted (the spec's note, 30 Dec 2026).
- **Bookings (not built, A1013):** `mockups/2026-12-29-online-booking/pictures/` `10-diary-*` (by sitting),
  `17-diary-any-time-*` (by period), `11-diary-tables-1280` (Tables, wide screens only),
  `12-edit-booking-*`, `13-table-taken-*`, `14-decline-*`, `15-pause-*`, `16-paused-*`, with
  `92-es-diary-*`, `93-dark-diary-tables-1280` and `95-dark-diary-*`. Approved 30 Dec 2026 ("The rest is approved. Build the plan and queue with the watcher").
  Stage 1 has no requests, no ⋮ beside the title, no Booked by and no guest's email, language or
  allergies; stage 2 adds them. The windows for a booking's money keep their own entry, "No-show,
  Cancel, Refund… and Record a payment" ([dashboard-money.md](dashboard-money.md)). `00-today-*` shows the page as it was, for comparison.
- **Online booking settings (not built, A1013 stage 2):** `mockups/2026-12-29-online-booking/pictures/`
  `01-settings-*`, `01-settings-season-*`, `02-settings-open-*`, `02-dates-daily-1280` and
  `02-dates-weekly-1280` (the department's Online booking tab); `03-profile-quiet-*`,
  `04-profile-busy-*` and `04-profile-sizes-*` (a profile); `05-paint-hours-*` (painting booking
  hours); `06-calendar-*` (Online booking under the Calendar's Show); with the Spanish `90-*` and
  `91-es-paint-hours-*`, `91-es-profile-*`, and the dark `94-dark-paint-hours-*`. Approved 30 Dec 2026 ("The rest is approved. Build the plan and queue with the watcher").
  Once built, the painter's switch has three choices, Opening hours, Staffing and Online booking; the
  rest of the two Calendar entries above stays, and "Calendar on a phone" replaces the grey
  sentences, the "Shaded: …" line and the phone layout of `05-paint-hours-*`, `91-es-paint-hours-*`
  and `94-dark-paint-hours-*`. Set aside: `first-round/`, which the owner did not approve.
- **Seasons:** `mockups/2026-11-29-seasons-periods/` `b1`, `b2`, `b3`. Spec:
  `2026-11-29-seasons-and-periods-design.md`. Approved 29 Nov.
- **Periods list:** `mockups/2026-12-01-periods-headings-now/desktop-2130.png`, `desktop-1430`;
  on a phone `~/waitron-campaign-d/receipts/a1920/periods-phone/after-r2/en-light-390.png`; delete
  windows `mockups/2026-11-29-seasons-periods/` `p3`, `p4`, `p5`. Spec:
  `2026-12-01-periods-headings-and-now.md`. Approved 1 Dec; the phone's "Now" at the row's end, 11
  Dec (List rows). Set aside: `p1` for the headings; `phone-390-2130` for where "Now" sits.
  Set aside for the page around it and its department headings by
  `mockups/2026-12-27-department-page/pictures-round-7` `08`, approved 27 Dec 2026. The delete
  windows stay.
- **Period editor:** `mockups/2026-11-30-period-editor/e-*`. Spec:
  `2026-11-30-a1712-period-editor-cards.md`. Approved 30 Nov. Where it stands on the page: `mockups/2026-12-27-department-page/pictures-round-7` `09`, approved 27 Dec 2026. When the menu chosen in Customer menu
  or Online collection menu has never been on sale, an amber strip under that field says so: "[menu] is not on
  sale until 1 Jun 2027 12:00. Until then nothing can be ordered from this menu." («[menu] no estará
  a la venta hasta el 1 jun 2027 12:00. Hasta entonces no se podrá pedir nada de esta carta.»), or,
  with no date, "[menu] is not published. Nothing can be ordered from this menu until it is."
  («[menu] está sin publicar. No se podrá pedir nada de esta carta hasta que se publique.»). The date
  and time never break across lines, and Save still works (the watcher, 27 Dec 2026 15:34 and 15:52,
  A2535, #7540; not an owner decision).
- **Menu by zone (Period editor):** A1523 drawings v4, `period`, `zones`. Approved by the owner, 23
  Dec 2026 12:10, "Yes, build it (Recommended)". In the Menus card, below Staff-only menus, the bold
  heading "Menu by zone" («Carta por zona») is followed by one dropdown for each zone of the
  department, tables and counters alike, by name. A zone with no menu
  of its own shows the customer menu as an inherited value, "↳ Lunch menu", and "↳ Inherit: Lunch
  menu" is first in its list. The customer menu and the staff-only menus are not offered again below
  it, and a zone's menu is not offered under Staff-only menus. A department with no zones has no
  heading. Later rules win over the pictures: there is no grey sentence under Staff-only menus, and
  Save is grey until something changes. Deleting a menu says "{zone} will use the main menu for
  {department} · {period}."; deleting a zone says "Removes the zone's menu choice for {periods}."
  (No frame for either window, or for the menus left out of the lists; not owner decisions.)
- **Table QR codes:** a page, not a window:
  `~/waitron-campaign/receipts/a2373/draw/`, approved by the owner, 24 Dec 2026 16:11: "Yes, one
  choice for all (Recommended)"; the pictures' On their own and Once a waiter seats them are both
  replaced by **On**; Replace codes, `en-light-390-replace`, `en-light-1280-replace` and
  `es-light-390-replace` in `~/waitron-campaign-p/designs/a2373/`, which replace the two `replace`
  pictures of 24 Dec (owner, 26 Dec 2026 11:12, "Yes, choose the tables (Recommended)"); the printed
  label, `mockups/2026-12-22-online-ordering/` `s1` 1. Spec:
  `2026-12-24-a2373-table-codes-design.md`, which replaces `d2`. The owner turned the window down on
  24 Dec 2026: "there is no way to turn it on. and why does it have a print codes button if it is
  off?" The settings for phone orders and payment are on a department's Online table orders tab (its own entry above); this page has no card for every zone and no window for a zone. The page lists the zones under "Orders from
  phones", with no column chooser. Once a zone is on, a third column, **Orders to accept**, names
  the device or "Any till, alert after 90 seconds", with "—" for a zone that is not on. A phone row
  ends in On, Off or what is missing, and the grey line of a zone that is on, also while it needs
  Cloud, says "First orders: Counter till" (owner, 26 Dec 2026 11:18). The wide table's column keeps
  **Orders to accept**.
  A zone that cannot be on yet says why, with the hollow dot: "Needs Cloud", "Needs phone
  payment" or "No tables". On a phone, a long status wraps at the right of the row, so the zone's
  name keeps its words whole. A zone paid before sending needs phone payment. Without it, its codes only open the menu and its row says "Needs phone payment". While the payment settings are not known, the row shows "—" (lane P's read, not an owner decision). With no zones, the
  list says "No zones yet." above **Departments** (no frame; lane P's read, not an owner decision).
  **Print codes…** is the page's teal button once a zone is on, and prints only zones that are on.
  While the restaurant can still choose its web address in Waitron Cloud, "You can choose a short web
  address before you print." («Puedes elegir una dirección web corta antes de imprimir.») and the
  link **Choose it in Waitron Cloud** («Elegirla en Waitron Cloud»), which opens a new tab and ends
  in the shared new-tab icon, stand under the page heading, in ordinary ink, while **Print codes…**
  shows and the box has Waitron Cloud's yes. They go once the box hears that an address is chosen,
  normally within two minutes, also while that address is still being set up. The same line and link stand on a department's Online table orders tab, above **Print codes…**; there, if the link had the keyboard's focus when it goes, the "Orders a waiter must accept" heading takes it. They never show for a
  demo, with an own domain in use, or after Waitron switched a chosen address off. If the address
  cannot be read they are hidden and **Print codes…** stays. If the link had the keyboard's focus
  when it goes, the page heading takes it. (`~/waitron-campaign-p/designs/d800-reminder/`; owner,
  28 Dec 2026 02:26, "Yes, one line (Recommended)", and 10:22, "Yes, as drawn (Recommended)". The
  two minutes, the failed read and the focus: lane J's, accepted in lane P's read, not owner
  decisions.)
  With no online address, "To let guests order" (owner, 26 Dec 2026 11:18) and
  **Connect to Cloud**, or **Cloud services** once connected, stand in its place from the first
  visit, and **Replace codes…** is not offered. **Replace codes…** opens a window like Print's, with
  **Zone** and then **Tables**, both with the red star, which the drawings lack. It lists All zones
  and every zone on the page, also those that are off. Nothing is chosen beforehand, except the zone
  when there is only one, and letting go of the last table leaves none chosen. The button is a grey
  **Replace codes** until there is something to replace; this is an exception to Required. It is
  then red and counts: "Replace 1 code", "Replace 12 codes". Once a zone with tables, or All zones,
  is chosen, the window says "The printed codes for these tables will stop working.", then "This
  can't be undone." in bold. After a refusal or a sign-in the choices stay, less any table that no
  longer exists, and nothing is replaced until the button is pressed again. Print then opens on the
  same choice; All zones prints only the zones that are on, and Print does not open for a zone that
  is off. (No frame for the empty window, All zones, the refusal or the sign-in; lane A's, accepted
  in lane P's read, not owner decisions.) After something has printed, the Print window's way out
  says **Close** instead of Cancel. When the venue has a receipt printer, the window's button is
  **Print 12 codes ▾** and opens a list: every receipt printer that is switched on, kitchen ones
  included, each with its paper in muted text ("Bar 80 mm"), a line, then **A4 sheet…**. Office
  printers are not listed. With no receipt printer, the button prints the A4 sheet at once. After a
  receipt printer is chosen, "12 codes queued for printing." stands under the tables until the zone
  or the tables change or another print starts. If the printers cannot be read, the failed-load
  panel says "The printers could not be loaded." and **A4 sheet…** can still be chosen. A refused
  print is the red line above the buttons; without the right to print, the button is a plain **Sign
  in for this action**, with no list (`~/waitron-campaign-p/designs/a2452/`; owner, 26 Dec 2026
  13:44, "yes build it"; A2452, #7372). An A4 sheet prints the tables on the floor or linked to a
  plan, never deleted ones, two labels to a row in number order with 4 mm of space inside each
  label's edge. A thin grey line just inside each edge shows where to cut, and labels in a row are
  equally tall (`labels-cut` in `~/waitron-campaign-p/designs/a2373/`, which draws the line outside
  the edge). (Close, A4 and the line: lane P's design pass, passed on by the watcher, 25 Dec 2026
  23:22; the line inside the edge and the equal heights: lane A, lane P's read; not owner
  decisions.) Each has the venue's name, the code, the table's name at twice the venue name's size,
  and always "Order from your phone", never anything about paying (owner, 26 Dec 2026 11:18, "Yes,
  Order from your phone (Recommended)"). That line is in the restaurant's main menu language, never
  the language of whoever prints (the watcher, 23 Dec 2026 11:17; not an owner decision), and in
  English where Waitron has no words in that language, as on the guest's menu. Printing again gives
  the same codes. On a receipt printer the labels come out one after another in table order, cut
  after each (owner, 26 Dec 2026 11:12, "if it's a receipt printer, then we should print one after
  the other."). Each has the restaurant's name, the code, the table and "Order from your phone",
  centred. Capitals are 18 dots tall in the name and the last line, 35 in a table's name, and 71
  where the table is a whole number without a leading zero; "01" prints at the size of a name. Long
  lines break between words. A character Noto Sans Bold lacks prints as a receipt prints it, "?" at
  worst. The code is 39.4 mm wide on 80 mm paper and 33.8 mm on 58 mm paper at 203 dpi, and 38.1 mm
  at 180 dpi, always in whole dots, with four white squares around it. Pay before sending can be
  turned on in a zone taking phone orders only while guests can pay from their phones; otherwise it is refused under that switch, in the same ordinary text, never red: "Guests can order from their phones in this zone." (owner, 29 Dec 2026, 14:49; the watcher took it for this sentence too) Switching
  a zone to counter service sets its ordering to Off (the watcher, 23 Dec 2026 17:09; not an owner
  decision). The page stays hidden until guests can order (the watcher, 23 Dec 2026 10:13, of the
  window it replaces; not an owner decision). (The label built in #6977; the page's first part in
  #7114; the device and the cutting lines in #7295; Off and On in #7529; choosing the tables to replace, and the two headings, in #7331; phone payment for zones
  paid before sending in #7635; the line about the web address in #7697.)
- **Ways to order:** the list and Collection's window are gone; each department's Online collection
  and Online table orders tabs replace them (A2523, #7726, #7729), and with them
  `mockups/2026-12-22-online-ordering/` `b6` (top half) and `d1`. The period editor's Online
  collection menu stays hidden until guests can order (the watcher, 23 Dec 2026 08:58; not an owner
  decision). It then shows only in departments that take collection orders
  (owner, 27 Dec 2026: "If it's turned off there, we should disable that"; A2522, #7521).
- **Cancellations and discounts:** `mockups/2026-11-29-cancellations-and-comps/` `c1`–`c6`. Spec:
  `2026-11-29-cancellations-and-discounts-design.md` §3. Approved 29 Nov. Set aside: the approval
  choice's round buttons in `c4` and `c5` (Patterns, "Choosing one").
