# Find a customer: their orders, bookings and invoices (A2374)

Status: **approved by the owner, 24 December 2026, 17:37**, the Dashboard page as drawn ("Yes, build it (Recommended)", with the weekday rule and the menu beside the title) and the bookings on the till ("Yes, everybody (Recommended)"). The [build plan](../plans/2026-12-24-a-a2374-find-a-customer.md) was cleared by the watcher on 24 December 2026, 18:58. It replaces lane F's window of the same
name (A2287, drawing 7). Drawings: `~/waitron-campaign/receipts/a2374/draw/`, named
`<app>-<language>-<theme>-<width>-<state>.png`.

Every statement about code comes from **reading** main at `9a2f5f046d` to `d3e71ceb27`, or lane F's branch
`feat/f-a2287-booking-search` where it says so. The drawings and the search trial under "What the box must hold" are the only things that were **run**.

## What the owner asked

- 24 Dec, 14:03: "i think we're building this with the wrong emphasis. we will almost never have customers ask us for their data. so downloading their data is of the least importance. instead, we may want to search for their orders or bookings or other stuff like that."
- 24 Dec, 13:22: "bo li and li bo should both be searchable"; "it should be a single table with search results, and you can click each row to see the details"
- 23 Dec, 15:32: "all of these fields should be searchable from a single text box, using full text search. that means these values should be copied to a full text field, rather than searching each field separately."

## The jobs

| Somebody says | Where staff are | They type | They see | They press |
| --- | --- | --- | --- | --- |
| "I booked for Friday, can we be six?" | Dashboard, or the till by the phone | bo li | Bo Li, 612 345 678, Booking · 4 guests, Fri 8 Jan 21:00 | the row, + twice, **Save** |
| "We can't come on Friday" | the same | the same | the same row | ⋮, **Cancel booking**; on the till the row, **Cancel booking** |
| "I collected an order yesterday and a dish was missing" | the till | marta, or 1187 | Online · No. 1187, Marta Ruiz, yesterday, €38.50 | the row, **Refund**, Dishes. On the Dashboard too, once A2313 has built it _(2027-01-01: dropped, see Not in this)_ |
| "I need my invoice again" | either | the company, its tax number or the invoice number | Talleres Vega SL, Terrace 3, 12 Dec, €84.00 | the row, **Send a copy by email** (**Send by email** if it was never sent or printed) or **Print…** |
| "What did we have last time?" | the till | their name or phone | their visits, latest first | the row: the dishes are listed |

What goes wrong today:

- **Bookings cannot be searched at all.** The screen shows one day, so staff must already know the day.
- **An online order cannot be found by the guest's name or email,** on the till or on the Dashboard. The till finds it only by its number, amount or card digits.
- **Find a bill starts on Today,** so yesterday's order is not there until somebody changes the date.
- **An invoice is found** by name, tax number or number on Invoices, but only between the dates chosen there, this month at first.
- **Orders ignores an invoice's customer, tax number, email and phone,** and also starts on today.
- **"Find an invoice customer"** on Orders needs the kind of document and the whole number, and its main result is a file.

## Reuse search

Searched `apps/dashboard/src`, `apps/till/src`, `packages/bookings/src`, `packages/ui/src` and `apps/server/src` for
`type="search"`, `waitron_search_rank`, `findInvoiceCustomers`, `contact_name`, `collection_schedule`,
`order-detail-dialog`, `booking-form`, `wt-selecting-header` and `phoneRow`; read `docs/developers/shared-pieces.md` and lane F's branch.

| Found | Used here |
| --- | --- |
| Lane F's full-text index, `customer-search-index.ts` on its branch: copies of the names, tax numbers, emails and phones on full invoices, emailed receipts, online orders and bookings, kept current by the database itself | The idea, for the new page and the till's Find a bill, with party names, bill names and table names added. The build plan writes it another way, so that it can never refuse a sale |
| `waitron_search_rank`, the matcher behind Orders, Invoices and Find a bill | Kept on Orders and Invoices. On the till, used until the index is ready after a start, so search never disappears |
| Order details, `order-detail-dialog.ts` | As it is, plus who the guest is. An invoice sent again uses its own Print…, email and Download PDF buttons |
| The booking window, `booking-form.ts` | As it is |
| The booking ⋮ menu and its Seat, Cancel and payment windows, inside `bookings-screen.ts` and only on a phone | Moved to a file both pages use, at every width here. The menu's last line reads **Cancel booking** («Cancelar reserva») on both pages. The button in Bookings' wide row keeps **Cancel** («Cancelar»), so the menu line needs a text of its own |
| A booking's payment line, `booking-payment-row.ts`: "Deposit: Receipt S/4 · €40.00 · 7 Dec 2026", with "Refunded in cash · 19 Nov 2026" or "Kept by the restaurant" under it once settled | As it is: under a booking's row here, in the past booking's window and in the till's booking window. It moves to where the till can use it |
| `wt-data-table`, `phoneRowJoined`, `rowLinkColumn`, the outlined search field, `tableNoMatches` | As they are |
| `wt-selecting-header` and lane F's ZIP | As they are, moved into ⋮ |
| The till's Find a bill screen, its row, and the inert field on All zones that opens it | Extended; the inert field is repeated on Bookings |
| The till's approver step for a booking move, `floor-move-booking.ts`: the box refuses without `booking.manage`, and only then the PIN window opens | The whole step, for changing and for cancelling a booking |
| The till's fact list, the outlined red button of "Cancel 3" (`order-foot.ts`), the Unavailable button (`wt-button unavailable`) and the red line in a window's foot | As they are, in the till's booking window |
| The Dashboard's `search` icon | Beside Find a customer in the sidebar |

Nothing new is drawn as a shared piece.

## Current design

- **Dashboard:** no approved drawing of a customer search. Lane F's drawing 7 is set aside by the owner's words of 14:03. DESIGN.md: List rows (7 Dec), row links (4 Dec), Tables and their filters (2 and 7 Dec), Selection bar (2 Dec), Search and pick (2 Dec).
- **Till:** Find a bill as in `mockups/2026-12-09-calmer-phone-till/` `f2` (10 Dec), and its row on main.

## One page on the Dashboard

**Find a customer** («Buscar un cliente») is a page of its own, third in the sidebar after Overview and Bookings, at `/find`, with the `search` icon.

- **One field,** already focused: "Name, phone, email, order or invoice" («Nombre, tel., correo, pedido o factura», as the full word does not fit a phone). A tax or document number works too. Nobody says which kind they are typing.
- **Results as they type,** in one table. Before anything is typed, only the field.
- **One order is one row,** whatever invoices, refunds or part payments it has. Two bills at one table are two rows, as each has its own total.
- **A seated booking joins its order.** It is a booking until the guests sit down; from then on the order shows who booked. If the bill was merged into another, the row is the bill that lives on. If nobody linked the two (staff opened the table without using the booking), they are two rows, and both are true.
- **The order of the rows:** an order or invoice number typed in full comes first. Then **Coming up**: bookings from today on that are still Booked, and online orders not yet due, the soonest first. Then **Past**, the latest first, an open or unpaid order among them with its status. The headings («Próximas», «Anteriores») show only when both parts have rows.
- **Fifty rows, then Show more.** A phone number or a second name is the quickest way through many Garcías.

| Customer | Visit | Date | Status | Total |
| --- | --- | --- | --- | --- |
| **Bo Li**, 612 345 678 | Booking · 4 guests | Fri 8 Jan 21:00 | Booked | — |
| **Bo Li**, X1234567L | Terrace 3 | 13 Dec 15:10 | Paid | €84.00 |
| **Bo Li**, bo.li@terrace.example.com | Online order 1042 | 2 Dec 20:15 | Paid | €25.00 |

- Under the name stands **the detail that tells two people apart**: what was typed if it matched a phone, an email or a number, otherwise the phone, the email or the tax number, in that order.
- On a phone: the name with the amount at the end, then that detail, then "Booking · 4 guests · Fri 8 Jan 21:00". The status shows only when it is not the usual one: Paid, or Booked for a booking to come. A booking of last week still marked Booked says so. › and ⋮ stand on the name's line.
- **Money paid on a booking shows under it,** in the shipped payment line: in the Visit column on a wide screen, as the last line on a phone. The document's number is a link for a person who may open Invoices.
- **Which rows have ⋮:** a booking still Booked, a guest still seated, and any booking with a payment, a cancelled one too. Its ⋮ then has Email Receipt S/2…, and Refund €40.00 deposit… while the payment waits, as on Bookings. Every other row has ›.
- **The row opens the real thing, over the results.** Close comes back to the same results.
  - A booking still to come opens Bookings' own window, where guests, time and table are changed. ⋮ has the same choices as on Bookings, with **Cancel booking** for its last one. With a payment waiting it asks Keep or Cash refund first, as Bookings does today.
  - An order opens Order details, which gains the guest: **Booking** or **Collection**, with name, phone or email, and time. Today it shows neither for an online order. The guest comes first. The line under the title says when the bill opened, "Online order 1042 · 2 Dec 19:32", with Online order in place of Counter; the collection, 2 Dec 20:15, stands only under **Collection**, as **Time**. A guest still seated keeps **Complete** in ⋮. **Refund…** arrives with A2313.
  - A booking that was cancelled or never came opens the same facts to read, with its payments and what became of them, in a window as wide as Order details (576 px). Today it opens nothing: "This booking can no longer be edited."
- **A row is a real link** to the order's or the booking's own address, so a new tab opens that and not an empty search.

| | Sees orders | Sees bookings, with name and phone | Changes or cancels a booking |
| --- | --- | --- | --- |
| Dashboard, manager | all | yes | yes |
| Dashboard, without reports | today's and unfinished ones, as on Orders | only with the bookings permission | the same |
| Till, anybody signed in | the device's zones, as in Find a bill | yes, those to come, with the note | with a manager's PIN |

- **Nobody found:** "Nothing matches your search or filters." loses its last words here, as there are no filters: "Nothing matches your search." («Nada coincide con tu búsqueda.»)

### States with no drawing of their own

- **Searching:** the shared loading piece, and the last results stay until the new ones come.
- **The search failed:** the shared "Couldn't load" piece in the table's place, with its Try again.
- **More than fifty rows:** Show more under the last one adds the next fifty. When only that fails, the shared "Couldn't load" piece stands beside the button, as on Invoices: "More results could not be loaded."
- **One result:** one row like any other, with no heading; it does not open by itself.
- **An exact number:** its row comes first, above both headings and with none of its own.
- **An open order:** in Past, with its status as Orders says it and the total so far.
- **An online order not yet due:** in Coming up, with the time it is collected.
- **No permission for bookings:** no booking rows, and an order names its guest only by the invoice or the online order. A booking's phone finds nothing, its order included. (Changed 25 December 2026, cleared by the watcher: once the guests have sat down, the booking's name finds their order, because it is the party's name on Orders already.)
- **Bookings switched off:** no booking rows and no word about bookings, on either app.
- **The ZIP being made:** Download ZIP spins and the ticks stay.
- **The ZIP refused:** the red line under the dark bar, with the ticks kept.

### The copy of a person's data

For administrators only, ⋮ beside the title holds one line: **Copy a customer's data…** ⋮ is not there for anybody else. On a wide screen it stands straight above the rows' ⋮.

> _27 December 2026 (D780):_ the dark bar in this spec is now one pale line in the colour of a ticked
> row, with Cancel at the left (owner, 26 December 2026, 23:02).

- **A press opens the dark bar at once,** also before anybody has searched: "0 selected", **Download ZIP** greyed, and the cursor in the field. Results then come with ticks.
- **Ticks survive a new search,** because one person may be there under a phone number and under a company's name. The bar counts them all, also those not on screen. Cancel clears them and closes the bar.
- **Download ZIP** makes the file lane F drew, with the emailed receipts as PDFs (owner, 14:03: "yes, with receipts"). (Changed 25 December 2026, cleared by the watcher: the copy holds only what belongs to the person each ticked row shows, and a line under the bar names what was left out.)

## Dates

- **A booking to come names its weekday,** because a caller says "Friday": "Fri 8 Jan 21:00" («vie 8 ene 21:00»). The weekday takes the year's place; the year returns only when the booking is a year or more away: "Fri 14 Jan 2028 21:00". A booking for today reads "Today 21:00".
- **The till's date column** reads "Sat 9 Jan", and its booking window "Sat 9 Jan 2027".
- **Everything else** follows DESIGN.md's Day and time: "2 Dec 20:15", "Yesterday".
- **The till's date column is 48 px, as now, while the list holds only today.** It grows to about 88 px when the list holds another day, so that "Yesterday" and a date with its year fit. In Catalan and Valencian the year goes on a second line.

## What is taken away, and what stays

- **Goes, once the new copy of a person's data exists (pull request 5):** the button Find an invoice customer on Orders, its window, the kind-of-document list and the whole-number rule. Removed earlier, an administrator could give nobody their data.
- **Bookings gets a way in:** the same field in its toolbar, drawn like the one on the till's All zones. A press opens Find a customer, ready to type. Bookings gets no second search of its own.
- **Orders and Invoices keep their search box.** There it narrows a list that is already filtered by day, status or VAT rate, which is another job. **They keep today's search, too:** a booking's or an online guest's name, phone or email is found on Find a customer and on the till, not there. None of the jobs above needs it, and no drawing shows it. The approved text said that both would use the new index, so the owner has to be told.
- **Considered and not chosen:** no new page, only a better box on Orders and one on Bookings. It covers the jobs one by one. But staff must decide first whether a caller means a booking or an order, and the copy of a person's data still needs one list of everything.
- **Considered and not chosen:** a search in the top bar on every page. The sidebar already has "Search pages", and a second magnifier beside it would make people guess.

## The till: Find a bill finds people too

- **The same index and the same words.** The field reads "Name, phone, number, table or amount" («Nombre, tel., número, mesa o importe», as the full word is 14 px too wide for a phone). A card is found by all four of its last digits, though the hint no longer has room to say so.
- **Its rows stay what they are:** receipts, corrections and refunds, each with its number. Only the finding changes.
- **Lane O's A2362 stops at listing a day.** Any date with words belongs to this design (the watcher, 24 Dec 2026 16:20).
- **Typing looks at every date.** Without text the screen shows Today, as now. With text and no date chosen, the date chip reads Any date, and the latest come first; an order or invoice number typed in full comes before them all. A date that somebody chose stays. In the first seconds after a start, or if the index has failed, typing stays on Today, and the chip says so.
- **A very common word,** such as Terrace: the newest 1,000 rows, and the count reads "1,000+". A date, a kind or a member of staff lists them all.
- **An exact number comes first.** 1187 finds order 1187 and invoice S/1187. A whole number of two digits or more also finds the order and invoice numbers that start with it, so 118 finds 1187 too, after any order or invoice 118.
- **The line above the rows** reads "Newest first", with words typed too, while the rows are in that order. When a number typed puts an older sale above a newer one, it reads "Best match first". It gives way to **Coming up** and **Past** only when both have rows. "Matching the amount" stays as it is.
- **A row found by its guest names the guest,** in the grey line before the way of paying (on a full invoice, before its customer, and only when that name does not hold the guest's). The bold line keeps its shape: "Online · No. 1187", then "Marta Ruiz · Card ··0091". A table opened from a booking does the same: "Terrace 3", then "Marta Ruiz · Card ··0091"; otherwise nobody could see why it was found.
- **Bookings still to come are in the results,** at the top: the day, the name, "Booking · 21:00 · 4 guests" and the table. They leave when somebody chooses a kind, a member of staff or a past date. A booking without a table shows on every till. The phone number is not in the row, only in the window.
- **A booking opens a window** with name, phone, date, time, guests, table and notes, and any payment line. The payment line has no link here.
  - The buttons, wide: **Back to results** and **Cancel booking**, outlined in red, at the left; **Change booking** alone at the right. On a phone they stand in that order, each the full width.
  - **Change booking** has guests (1 to 999, as many as the box takes), date, time and table, with Back and Save.
  - **Without the booking permission,** Save and Cancel booking open the approver's PIN window once the box has refused, the same one as when a booking is moved. A wrong PIN is said there; Cancel returns with the changes kept.
  - **With a payment waiting, Cancel booking stays, greyed.** A press puts "This booking has a €40.00 deposit." on the red line, and nothing else. The money is dealt with on the Dashboard. A payment already used, kept or refunded does not grey it.

### What the screen is called

- **With Bookings on,** the title, the line in More and the field on All zones all read **Find a bill or booking** («Buscar cuenta o reserva»). On All zones that field reads "Find a bill" today, and nobody would expect a booking there.
- **With Bookings off,** they stay as they are: "Find a bill or receipt" for the title and the line in More, "Find a bill" for the field.
- **Every sentence that names the screen says "Find a bill"** («Buscar cuenta»), whichever name is on it. Both names start with those words, and the till's Back labels already use them. The old name stands in the Dashboard's alerts, the till's messages and help, the filing page and the staff guide, in every language.

### On the receipt

**Refund, email, print and full invoice** are where they are today. "A dish was missing" is the shipped receipt: Refund, then Dishes.

## What the box must hold

One list of searchable words for the new page and the till, in the box's memory only. It holds copies, and it is built again at each start. **It never takes part in a sale:** its words are written after the booking or sale is saved, and before the next search answers, so a new booking is found at once. If the list is not ready or has failed, sales go on, the till searches Today as it does now, and the new page says that it is loading or could not load.

- **Matching:** every word must be found, in any order, accents and capitals ignored. Three letters or more match anywhere in a word; one or two match the start of a word, so that Li Bo and table 3 are found.
- **Phones:** spaces, dots and dashes do not matter, also while typing. +34 612345678 and 612345678 find each other, whichever is typed and whichever is saved. Each is saved as given. Only the comparison drops a prefix, and only the venue country's own, which the Spanish country pack supplies. Nothing is guessed for another country (the watcher, 24 Dec 2026 16:20).
- **Tried** by the fresh reader on `node:26-slim` with SQLite 3.54.1 and invented names, at 40,000 and 200,000 rows: lane F's index finds "Bo Li" but not "Li Bo"; a second index of whole words finds it in 1 to 4 ms; "García", latest fifty, took 3 and 17 ms.
- **Measured for the plan** on the box image, with a scratch version and an invented year of trade: a name, phone or number answered in 10 to 117 ms, the commonest table word in up to 225 ms, and a sale's middle time changed by less than 0.05 ms. The search never holds the box's one place for writing. The product's own code is still to be measured.
- When erasing a person's details is built (A1405), their words leave this list in the same step.
- On the new page, what people type never appears in an address, a log or an error. Orders and the till put it in the address of their request today, and keep doing so; the box's log hides it.

## Pull requests

1. **The search itself.** Nobody sees it alone, so the plan builds it together with 2.
2. **The till's Find a bill:** names, every date, faster. Three of the five jobs happen at the till.
3. **Find a customer** on the Dashboard, the way in from Bookings, and the guest in Order details. Find an invoice customer stays on Orders.
4. **Bookings on the till:** find, change, cancel, and the screen's new name with every sentence that names it.
5. **The copy of a person's data,** in ⋮. Find an invoice customer goes in the same change.

None of them changes an invoice, the chain or filing.

**The build plan cuts these differently** (24 December 2026): 1 and 2 are one pull request, and 3 is two, with the guest in Order details first. The numbers under "Design rule change" are the ones above.

## Not in this

- **Refunding a dish from the Dashboard.** It is lane F's A2313 (owner, 23 Dec 11:42: "the dashboard should be able to do this as well"). Its button lands in the same Order details window. _2027-01-01: dropped with A2313's PR 4; see its plan._
- **Emailing a simplified receipt from the Dashboard.** The Dashboard emails full invoices only; the till emails both.
- **A customer record,** with notes, birthdays or how often they came. There is none, and this design does not make one: results are the visits themselves.

## New words

| English | Spanish | Catalan | Valencian | Galician |
| --- | --- | --- | --- | --- |
| Find a customer | Buscar un cliente | Cerca un client | Busca un client | Busca un cliente |
| Name, phone, email, order or invoice | Nombre, tel., correo, pedido o factura | Nom, tel., correu, comanda o factura | Nom, tel., correu, comanda o factura | Nome, tel., correo, pedido ou factura |
| Customer | Cliente | Client | Client | Cliente |
| Visit | Visita | Visita | Visita | Visita |
| Booking | Reserva | Reserva | Reserva | Reserva |
| Online order 1042 | Pedido en línea 1042 | Comanda en línia 1042 | Comanda en línia 1042 | Pedido en liña 1042 |
| Coming up | Próximas | Properes | Pròximes | Próximas |
| Past | Anteriores | Anteriors | Anteriors | Anteriores |
| Nothing matches your search. | Nada coincide con tu búsqueda. | Res no coincideix amb la teva cerca. | Res no coincidix amb la teua busca. | Nada coincide coa túa busca. |
| Collection | Recogida | Recollida | Recollida | Recollida |
| Cancel booking | Cancelar reserva | Cancel·la la reserva | Cancel·la la reserva | Cancela a reserva |
| Copy a customer's data… | Copiar los datos de un cliente… | Copia les dades d'un client… | Copia les dades d'un client… | Copia os datos dun cliente… |
| Download ZIP | Descargar ZIP | Descarrega el ZIP | Descarrega el ZIP | Descarga o ZIP |
| Find a bill or booking | Buscar cuenta o reserva | Cerca un compte o una reserva | Busca un compte o una reserva | Busca unha conta ou reserva |
| Name, phone, number, table or amount | Nombre, tel., número, mesa o importe | Nom, tel., número, taula o import | Nom, tel., número, taula o import | Nome, tel., número, mesa ou importe |
| Change booking | Cambiar reserva | Canvia la reserva | Canvia la reserva | Cambia a reserva |
| This booking has a €40.00 deposit. | Esta reserva tiene una señal de 40,00 €. | Aquesta reserva té un senyal de 40,00 €. | Esta reserva té un senyal de 40,00 €. | Esta reserva ten un sinal de 40,00 €. |
| This booking has a €40.00 advance payment. | Esta reserva tiene un pago a cuenta de 40,00 €. | Aquesta reserva té un pagament a compte de 40,00 €. | Esta reserva té un pagament a compte de 40,00 €. | Esta reserva ten un pagamento a conta de 40,00 €. |
| This booking has €60.00 paid. (a deposit and an advance payment together) | Esta reserva tiene 60,00 € pagados. | Aquesta reserva té 60,00 € pagats. | Esta reserva té 60,00 € pagats. | Esta reserva ten 60,00 € pagados. |

The other words on these screens exist already. The till's menu is in Basque too, where a missing word falls back to English, so the screen's new name also needs «Bilatu kontu edo erreserba bat». The longest hint was measured against the 297 px the field has on a 390 px phone: 283 px.

## Design rule change

Lane P's texts, one set for each pull request. These are true only once each part is built with the changes above. Places are at `d3e71ceb27`. "[PR]", "[pictures]" and "[answer]" are to be filled in.

**Pull request 1 (the search itself).** No look changes, so no text.

**Pull request 2 (the till's Find a bill).** Lane P's texts are in the pull request's description; they replace the one that stood here.

**Pull request 3 (the Dashboard page).**

- **Line 702**, after "Produced by `formatRecentMinute` in `packages/shared/src/date-time.ts`.", add:
  > "A booking or online order to come has its short weekday in place of the year, because callers name the day: `Fri 8 Jan 21:00` / `vie 8 ene 21:00`, with the year only when it is a year or more away. Today's reads `Today 21:00`. Produced by `formatUpcomingMinute` in the same file ([answer], [PR])."

- **Line 1264.** Keep the old sentence about Find an invoice customer. Directly after its "not an owner decision).", add:
  > "Find a customer uses the shared phone row too: the name in bold with the total at the end; the phone, email, tax number or typed number under it; then the visit and its date, joined by " · ", with the status only when it is not Paid, or Booked for a booking to come; then any payment line of a booking ([PR])."

- **Line 1264.** Old text: "under a line, Cancel booking (a cross in a circle) are in ⋮." New text:
  > "under a line, Cancel booking (a cross in a circle) are in ⋮, the same menu as on Find a customer."

- **Line 1264.** Old text: "A tap on a Booked booking opens Edit…; a booking in any other state does not open." New text:
  > "A tap on a Booked booking opens Edit…; on Bookings a booking in any other state does not open, and on Find a customer one that was cancelled or never came opens its facts to read."

- **Lines 1273–1274.** Old text: "Find an invoice customer (for a person with access to Invoices)," New text:
  > "Find an invoice customer (for a person with access to Invoices), Find a customer (on a row with no ⋮ menu),"

- **Line 1301.** Keep the old sentence. Directly after "so its number stays plain text.", add:
  > "In Find a customer the whole row is the link to the booking or order. An ordinary press opens it over the results, and Close returns to the same results. Only a booking's payment line has a link of its own there: its document's number, for a person who may open Invoices."

- **Line 1817.** On this page Refund sits in ⋮ on a wide screen too. Old text: "On a phone it is "Refund €40.00 deposit…"". New text:
  > "On a phone, and on Find a customer at every width, it is "Refund €40.00 deposit…""

- **Order details' guest**, after "or **Collection** («Recogida»: name, email and time).", add:
  > "When two booked tables were joined, each booking has its own **Booking** heading."

- **The sidebar.** Old text: "a search box, then Overview and Bookings, a thin line, and the sections. Section names, Overview and Bookings are bold (600)". New text:
  > "a search box, then Overview, Bookings and Find a customer, a thin line, and the sections. Section names, Overview, Bookings and Find a customer are bold (600)"

- **A failed Show more.** Old text: "On Invoices and the Adjustment report, when only Show more fails,". New text:
  > "On Invoices, the Adjustment report and Find a customer, when only Show more fails,"

  Old text: "or "More invoices could not be loaded." / "More adjustments could not be loaded."" New text:
  > "or "More invoices could not be loaded." / "More adjustments could not be loaded." / "More results could not be loaded.""

- **New entry before line 3441**, "### Guest, box and form pages":
  > "- **Find a customer:** [pictures]. Third in the sidebar, with the `search` icon. One field, then one table: Customer, Visit, Date, Status, Total. Coming up is soonest first and Past latest first; the two headings show only when both have rows. Fifty rows, then Show more. A row opens Edit booking, View details or a past booking's facts (576 px wide) over the results. Money paid on a booking shows under it, as on Bookings. A booking still Booked or Seated, or with any payment, has the ⋮ of Bookings at every width; every other row has ›. Bookings has a field that opens this page. Owner, 23 Dec 2026 15:32: "all of these fields should be searchable from a single text box, using full text search"; 24 Dec 2026 13:22: "bo li and li bo should both be searchable" and "it should be a single table with search results, and you can click each row to see the details"; 14:03: "we may want to search for their orders or bookings or other stuff like that". The look: [answer]. Built in [PR]."

**Pull request 4 (bookings on the till).**

- **Line 1542.** Old text: "Find a bill or receipt; Cash, where the device can open a drawer". New text:
  > "Find a bill or booking (Find a bill or receipt while Bookings is switched off; a sentence that names the screen says Find a bill); Cash, where the device can open a drawer"
- **Line 1621.** Old text: "the title line, Find a bill in the shared outlined search field, then each room". New text:
  > "the title line, Find a bill or booking (Find a bill while Bookings is switched off) in the shared outlined search field, then each room"
- **Line 2762, same entry, add:**
  > "Bookings still to come are listed first, under Coming up: the day, the name, "Booking · 21:00 · 4 guests" and the table. Coming up and Past take the place of "Newest first" only when both have rows. A booking opens a window with its facts and payments, its date with weekday and year ("Sat 9 Jan 2027"): Back to results and an outlined red Cancel booking at the left, Change booking at the right. With a payment waiting, Cancel booking is Unavailable, and a tap says "This booking has a €40.00 deposit." on the red line. Without the permission, Change and Cancel ask for an approver's PIN ([pictures]; [answer], [PR])."
- **Line 2986.** Old text: "Items is not available from Find a bill or receipt." («Artículos» no está disponible en «Buscar cuenta o ticket».) New text:
  > "Items is not available from Find a bill." («Artículos» no está disponible en «Buscar cuenta».)
- **Line 3031.** Old text: naming "Find a bill or receipt". New text:
  > naming "Find a bill".
- **Lines 3164–3165.** Old text: "from its row in Find a bill or receipt, in the same sheet." New text:
  > "from its row in Find a bill, in the same sheet."

**Pull request 5 (the copy of a person's data).**

- **Line 1085.** Old text:
  > "In Find an invoice customer, a Download refused because this account is no longer an administrator is the red line 16px under Download their data, which keeps its place under the results, ending "Signing in as an administrator signs you out here first.", with Sign in as an administrator 12px under it."

  New text:
  > "In Find a customer, a refused Download ZIP is the red line directly under the selection bar, with the ticks kept. When this account is no longer an administrator it ends "Signing in as an administrator signs you out here first.", with Sign in as an administrator 12px under it."
- **Line 1699.** Old text: "opens the actions of one item, once per row or card." New text:
  > "opens the actions of one item, once per row or card. Beside a Dashboard page's title it may hold the page's rare actions, never its main one (Find a customer, [answer])."
- **Line 1684.** Old text: "the page's h1 at the left, its main action at the right." New text: "the page's h1 at the left, its main action, or a ⋮ with its rare ones, at the right."
- **The new Find a customer entry, add:**
  > "For administrators, ⋮ beside the title holds Copy a customer's data…, which shows the ticks and the selection bar with Download ZIP. Emailed receipts go in as PDFs: owner, 24 Dec 2026 14:03, "yes, with receipts"."
- **Delete these, as Find an invoice customer goes:**
  - Line 1264: "Find an invoice customer uses the shared phone row too: the invoice number in bold with the total at the end, and the date and the name on the invoice under it in small grey text (A1912 plan, cleared by the watcher 16 Dec 2026; phone layouts, the watcher, 20 Dec 2026 00:39; built in #6484; not an owner decision)."
  - Lines 1273–1274: "Find an invoice customer (for a person with access to Invoices),"
  - Line 1301: "In customer search each invoice's whole row is the link, for a person with access to Invoices, so its number stays plain text."

## The owner's answer about the till

Asked: "May everybody at the till see the bookings to come, with name, phone and note, and change or cancel one with a manager's PIN?" **Answered 24 December 2026, 17:37: "Yes, everybody (Recommended)".** Everybody sees them, with name, phone and note. Changing or cancelling one asks for a manager's PIN. One with money paid is cancelled on the Dashboard.
