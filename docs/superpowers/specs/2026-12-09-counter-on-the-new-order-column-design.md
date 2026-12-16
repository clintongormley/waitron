# The Counter on the new order column (A1988)

Status: approved by the owner, 9 December 2026 (the six drawing boards and the decisions below; the
owner's "go" after the last round of changes). Written for the builders (whichever lanes the watcher
picks) and for the plan reader.

Drawings (never committed): `~/waitron-campaign-shared/mockups/2026-12-09-counter/`. `counter.html` is
the page; `c1.png` to `c6.png` are its six boards in the light theme, `c1-dark.png` to `c6-dark.png` the
same in the dark theme. `render.mjs` retakes them (run it from a package that has Playwright, e.g.
`cd apps/dashboard && node ~/waitron-campaign-shared/mockups/2026-12-09-counter/render.mjs`). The boards
reuse the A1984 drawing kit (`~/waitron-campaign-shared/mockups/2026-12-09-order-screen-quieter/`), so
the two sets match piece for piece.

The critique behind it: `apps/till/.impeccable/critique/2026-12-09T18-14-53Z__src-screens-till-counter-screen-ts.md`
in the main checkout (not tracked by git), 22/40, run on main at 120c3a77e2.

## 0. Where this came from

The owner tried the Counter on a till on 9 December and found it was still the old design. The
critique confirmed it: the Counter's order column is a separate, older build (its own top bar, ⋮, footer,
inline row editing and centred pop-ups: `apps/till/src/widgets/basket.ts`'s counter-ticket mode,
`bill-note-menu.ts`, the Counter footer in `tender-pay.ts`). The A1984 spec had promised in one line
(§10) that "The Counter uses the same column", but drew nothing that only a Counter has. This spec draws
those parts.

The owner's words, in order (verbatim):

> I've just tried using the counter screens and it looks like has a lot of the cruft from the old
> design. it needs to be update completely to match the handheld design.

On pictures of the Counter as built, the things the owner did not like: "receipt printer status
unknown"; "1 paella para dos was paid as no 42" (that wording was already removed on main on 5
December, #5224); "Counter - barra de abajo"; "Open until 20:00".

On the floor and the Counter at till width:

> the floor plan chooser is not well integrated with the counter
> - the dropdown shows seating areas and counters mixed together, without distinguishing one from the other
> - the All Zones page doesn't show the counters
> - You can't scroll the floor plans to reach the All Zones page
> - when you drag a floor plan to scroll to the next one, you release the drag and the new plan just appears, it doesn't continue the animation
> - the counters show alerts from table areas
> - the alert in the dropdown is very long - we should just signal the colour of the alert
> - i'm unsure whether to have the zone selector and full menu on the bottom of the counter screen (we don't have it on the handheld, just on the table screens). maybe there is enough space on the till? or it could be on the counter screen instead
> - btw the kitchen pass display has the <Counter stuff in the top right which is leftover and doesn't work

The faults among those (the pass's leftover Counter bar, the Counter's column running past the screen's
edge, the swipe that snaps, All zones out of the swipe loop, a counter showing table areas' alerts, the
long alert in the zone list) went to the watcher at 19:4x as faults and additions to A1974; §7 records
the design side of the zone list and All zones.

The session's answers, in order:

- Arrival: a list first, like the floor (the owner chose option "A" over "the menu open on arrival").
- Park: "it is quite common for people to need to switch between orders, so i think we need to be able
  to park an order".
- Naming: "I think this is like allergies - we need to ask once, whether it be before parking or before
  sending or paying".
- Pay at collection: "but on pay at collection, you'd want to pay and hand it over in one."
- Switching orders: "i think i prefer using the list page to retrieve other orders. the drop down will
  be crowded"; "i'm ok with no name at park, but parked orders should be listed separately on the list
  page. i'd even be ok with having the dropdown be for parked orders only."
- How a customer is reached: "depends whether we print tickets or not. if we don't then we need a name,
  and it needs to be part of the flow so that the user doesn't have to find it in a menu"; "also, with
  pay first, we'd just give the ticket with a number on it, so we'd combine the two." Asked whether
  that means the number on the receipt itself: "yes".
- All zones: for "seeing everything at once".
- The build: split, option "1" (§2).
- On the boards: "and what if they order 20 items?"; "it's missing the verifactu qr code"; "what about
  when you pay afterwards? we need a send button which also prints a slip or asks for a name";
  "Preparing": "ok"; three columns at till width: "good"; "Kitchen note": "ok"; "Comp the bill": "we
  don't use that elsewhere. we need the same discount terminology we use in table orders"; "Leave this
  order?": "ok"; All zones in the swipe and arrow loop: "yes"; "the verifactu qr has to be at the top,
  but i think it can go under the order number (we can treat it as two joined tickets)"; then "go".
- After a fresh reader's check, four answers (owner: "1a 2a 3a 4a"): the one check appears only when
  the order sends something to a preparation station (§5); the Counter asks about allergies, stored
  for the order (§5); nothing is added to an order already paid on a paid-first counter (§4.2); and a
  ready order not yet paid offers only Pay (§3, §6).

On 15 December 2026 the owner replaced answer 1a for dining with "Always ask before Pay"
(Lane F, watcher relay at 11:00). See §5.

## 1. Two kinds of counter

Everything below depends on the counter's **paid when** setting (`departments.paid_when`, zone
override `floor_zones.paid_when`; till `OrderFlow`, `apps/till/src/api/orders-api.ts:222`):

- **Paid first** (`prepay`, dashboard "Paid before preparation"): Pay sends the order. Every demo
  counter is this kind.
- **Paid afterwards** (`ticket_then_pay`, "Paid at collection"): Send sends the order; it is paid when
  it is collected.

And on its **numbered ticket** setting (`collectionNumber`, dashboard "Print a numbered collection
ticket"): with it on, the customer is called by number; with it off, by name (§5). It is off unless a
venue turns it on (`packages/db/src/schema/venue-service/service.ts:42`), and no demo counter turns it
on, so by default a counter asks for names.

## 2. How it is built: in two parts

The owner chose to split the build (option 1):

- **Start now**, independent of A1984: the Counter's list (§3), the one check (§5) as far as it can
  be built on today's sheets, with the Counter's allergy storage (a migration: full review), pay-and-hand-over in one (§6), the zone
  list and All zones (§7), the joined receipt (§8), and each counter showing only its own alerts.
- **After A1984's shared column exists**: the Counter's order screen (§4) is that column, mounted on
  the Counter, with the Counter's own footer and ⋮ rows. Nothing of today's Counter order column is
  restyled in the meantime: A1984 §10 forbids building the column twice ("Build each piece once,
  shared by both widths").

## 3. The Counter opens on its list

Board 1. The list is the counter's own floor, at every width.

- **Three sections, in this order:** **Ready to hand over**, **Preparing**, **Parked**. A heading is the
  section's name and its count ("PREPARING 2").
  - At till width they are **three columns side by side**; a column with nothing in it keeps its
    heading and stays empty (builder's call how quiet; no "nothing here" sentence).
  - On a phone they **stack**, and a section with nothing in it is not shown.
- **Ready to hand over:** orders the kitchen has finished. Each row's one button:
  - **Handed over** when the order is paid (every paid-first order);
  - **Pay €x** when the order is not yet paid: paying it also marks it handed over (§6). There is no
    Handed over on an unpaid order any more (owner, answer 4a); a customer who leaves without paying is
    A1972's Pay later in the order's ⋮, which records it and moves it to Find a bill.
- **Preparing:** orders sent to the kitchen and not ready. No button; a tap opens the order. An unpaid
  order says "not paid" in its row.
- **Orders that arrive another way** take the section their state gives them: a table bill moved to
  the counter (sent, not paid) is in Preparing or Ready with "not paid"; an order whose payment was
  left for later (A1972) and not yet handed over is in Ready with Handed over. Orders handed over and
  left to pay later are in Find a bill, not on the list. (Builder's check: today's
  `apps/till/src/state/counter-ready.ts:8-17` counts an order as ready only when it is paid, and the
  zone list's "ready" count uses it; both now count unpaid ready orders too.)
- **Parked:** orders parked before they were paid or sent (§4.3), listed separately from the rest.
  A tap opens the order.
- **A row:** first line the order's number and its name if it has one ("No. 42 · Lucía"); second line,
  muted, its dishes ("2 Beer, Bravas") then the minutes since it was sent or became ready ("· 2 min");
  the amount at the right unless the row has a button. A big order shows as many dishes as fit, cut
  with "…"; the minutes and the amount always show (board 1, No. 45). Parked rows have no minutes.
- **No ⋮ on a row.** Move to a table and Discard move into the order's own ⋮ (§4.4).
- **New order** is the main (teal) button at the foot: full width on a phone, at the right on a till
  (where Pay sits on the order screen).
- **Gone from the list:** the "New order" button in the middle, "No open orders", "OPEN ORDERS · n", the
  state words ("Paid, not handed over" and the rest: the sections say it), the row ⋮ and its pop-up.
- **The bottom bar stays on the list at every width** (zone chooser, name, help, ≡), because this is
  the counter's floor.
- **Alerts:** the counter's list shows only this counter's own alerts, never a seating area's or
  another counter's (DESIGN.md's floor jobs rule: one zone chosen, that zone's jobs only). The line of
  other zones' jobs above the bottom bar does not show on a counter. A counter's own alert is a job
  about one of its orders (an order in Preparing running late or forgotten); it shows on that order's
  row, as A1984 puts lateness on what it is about ("Late 12 min" in bold amber, "Forgotten 23 min"
  in bold red, A1974), and as the counter's dot in the zone list and on its All zones card. Being ready
  is not an alert.
- **Not drawn, unchanged in behaviour:** incoming transfers from another department (today above the
  open orders); they keep their place above the sections, in the list's row style.

## 4. The order screen on a Counter

Boards 2, 3 and 6. The order column is A1984's, piece for piece: the one-line top (A1984 §1), the new
order with its drag grips (§2, §7), a tap on a dish opens its sheet (§4), the one check (§5), the
sheets opening inside the column at till width (§10). On a till the menu stays on the left. Only what
follows is the Counter's own.

### 4.1 The top line

- ⌂ at the left goes back to the counter's list (§4.3 says what it asks first). Its accessible name is
  the counter's name.
- **Title:** "New order" until the order has a number; then the number, and its name after it if it has
  one ("No. 43", "No. 43 · Lucía"). A long name is cut with "…" and the number never is (A1944,
  #5655). No arrow: orders are switched from the list (owner, above).
- ⋮ at the right (§4.4).
- **Only the table's “New order” heading above the unsent dishes.** It follows any sent dishes
  and disappears when there are no new dishes (c2 frame 3 and c6 frame 11, watcher 15 Dec 13:19).
  A later round keeps its “Not sent” heading. Gone: "‹ Counter", "Counter · Downstairs bar", "Open · until
  20:00" (`apps/till/src/widgets/service-period.ts`), the receipt printer line, the "Take away" chip
  (`widgets/dining-choice.ts`), "Basket is empty".
  - A closed counter or a closed kitchen is said where it stops the person: the menu's "Nothing can be
    ordered now" and the one check's "Kitchen closed" (A1984 §5).
  - A receipt that cannot print is said on the Paid screen, as it already is (DESIGN.md, Paid).
  - Eat here or take away is asked in the one check (§5), not shown as a chip.

### 4.2 The footer

| Counter | Order not yet paid or sent | Till | Phone |
|---|---|---|---|
| Paid first | new order | Park \| Pay €x | Menu \| Park \| Pay €x |
| Paid afterwards | new order | Park \| Send n | Menu \| Park \| Send n |

- Park is a full footer button, never today's 44-pixel one beside Pay.
- An order already sent and opened again from Preparing or Ready has no Park (leaving it keeps it
  where it is).
  - **Paid first:** a paid order takes no new dishes (owner, answer 3a): more for the same customer
    is a new order, with its own payment, receipt and number. Opened from the list, its dishes are
    read-only; the footer is Handed over when it is ready and empty otherwise; its ⋮ keeps Full invoice
    and Kitchen note only. Today's added rounds on a paid-first counter go.
  - **Paid afterwards:** dishes can be added. The footer follows A1984 §2: Pay; Send n when new dishes
    have been added; Pay greyed while dishes are unsent. Leaving with unsent dishes keeps them on the
    order, not sent, as on a table, and its row says "not sent".
- **The bottom bar on the order screen:** at till width it stays, as on the table's order screen
  (A1984 §11); on a phone it is not on the order screen, as on the handheld table screen.

### 4.3 Park and leaving an order

- **Park** parks the order at once, asks nothing, and goes back to the list, where the order is under
  Parked. No name is asked (owner: "i'm ok with no name at park").
- **⌂ with an order not yet paid or sent** opens a sheet in the column: **"Leave this order?"**, under it
  the dishes and amount ("3 dishes · €28.10, not paid"), then **Park** (main), **Discard** (red),
  and **Keep ordering** (a link). It replaces today's "Discard unsaved changes?". ⌂ on an order with
  nothing in it goes straight back. On a parked order that was opened and changed, the sheet's red
  button is **Discard changes** and keeps the parked order as it was; discarding the whole order is ⋮'s
  Discard.
- **Opening Pay and backing out never parks an order.** Today Pay saves first and a backed-out order
  shows in the list as "parked" with Discount buttons under its rows (critique F15). After this change
  a backed-out order stays open on this screen, with the check's answers kept, and is listed under
  Parked only once it is parked. An order saved and then left without Park or Discard (the till locks,
  the person signs out, the device is lost) shows under Parked, so no order is ever lost.
- **The number:** the title changes from "New order" to the order's number when the box gives it
  one, which is when the order is first saved (Park, Pay or Send). The one check does not name a
  number beforehand.

### 4.4 ⋮ on a Counter order

Board 3 frame 5: the same sheet as the table's bill menu (A1984 §3: icons, side margins equal to the
rows', no divider under the last row, nothing in the header the rows say).

- Header: the order's title and amount ("No. 43 · €26.60").
- Rows: **Full invoice** (when full invoices apply, as today), **Name this order** (adds or corrects
  the name; the one check asks it, this fixes a typo or names an order on a counter with numbered
  tickets), **Kitchen note**, **Discount the bill**, **Move to a table**, then **Discard** in red,
  last.
- **The words are the table's.** "Discount the bill" on the bill, "Discount" on a dish in its sheet
  (`table.discount_bill`, `comp.title`), never "Comp" (owner: "we need the same discount terminology
  we use in table orders"). A1984 §3.1 said "Comp the bill"; this change corrects it there.
- **Pay later** (A1972, on main since PR A, 1e3472743d, as "Defer payment") moves into this sheet,
  under the word A1972 settles. A1961's Close the bill joins it when it lands (the owner: "there
  should be no distinction between a counter and a table bill").
- Gone: "Note for the kitchen" (now "Kitchen note"), the uppercase "BILL" header, the drop-down card at
  till width, the Discount buttons under the rows.

### 4.5 Other pieces on the order screen

- "Receipt: Catalan" (`receipt_language.button`) is not a bar over the order any more: the receipt
  language is chosen in the pay screen, with its other receipt choices (where exactly: lane P against
  the pay screen's current drawing).
- The weighing keypad and the custom item open as sheets in the column with the house margins
  (critique F12, F13); not drawn.
- Selection follows A1980: one dish selected at a time.

## 5. The one check, at Pay or at Send

Board 3 frames 6 and 7, board 6 frames 12 and 13. A Counter's order leaves the person at **Pay** on a
paid-first counter and at **Send** on a paid-afterwards counter. Use one sheet for all the questions that apply.
The owner chose "Always ask before Pay" on 15 December 2026. Where the till can choose,
ask **Eat here or take away?** even for a drink poured on the spot. If the customer pays
afterwards, ask once at Send, which locks the choice, and skip the question at Pay
(Lane F watcher clearance, 15 December at 12:35). A counter set to one way skips that
question. An order with nothing to prepare needs no collection name or allergy check.
If nothing applies, go straight to payment or send the order.

1. **Name for collection**, a text field, only on a counter **without numbered tickets**. It is
   required (owner: "if we don't then we need a name, and it needs to be part of the flow"). The name
   is then the order's name: it shows in the title and the list. An order that already has a name
   (from an earlier send) is not asked again.
2. **Eat here or take away?**, two full-width answers, only where the counter's dining setting lets the
   till choose (`dining: till_choice`). It starts on the counter's default (`diningStartsAs`).
3. **Allergies?**, None or Add allergies, as A1984 §5 (owner, answer 2a). **This is new on the
   Counter:** today it asks nothing, and allergies are stored against a table's party
   (`packages/db/src/schema/venue-service/party-allergy.ts:13`, `party_id` required), which a Counter
   order does not have. The Counter's answer is stored for the order, reaches the kitchen ticket and
   the station screens as a table's does, and Add allergies is the table's own flow. How it is stored
   (a party for each Counter order, or allergies on the order) is the plan's choice; it is a
   migration, so it goes through the full review.
4. **Kitchen closed**, naming the dishes once, with Remove these n and Send anyway, as A1984 §5.

Then the main button, **Pay €x** or **Send n**, and Cancel. On a counter **with numbered tickets** the
Send sheet says "A number slip prints for the customer."; the number is given when the order is sent
and is the order's title from then on. On a paid-first counter, Pay €x in the sheet then opens the pay
screen as today.

With numbered tickets on an eat-in counter, the check is frame 7: the allergy question alone. A new
venue's counter (no numbered tickets) asks the name too, frame 6; the demo's Deli counter is takeaway
only, so it never asks eat here or take away.

## 6. Paying and handing over in one

A ready order not yet paid (on a paid-afterwards counter, or a table bill moved to a counter) shows
**Pay €x** in the Ready section. Paying
it through to Paid also marks it handed over (today `markCollected`,
`apps/till/src/state/counter-hand-over.ts`): it leaves the list. A payment that does not complete leaves
it in Ready.

A customer who wants to pay before the order is ready: tap the order in Preparing and Pay.

## 7. Counters in the zone list and on All zones

Board 4.

- **The zone list** (`apps/till/src/widgets/floor-bar.ts`, the "Zones" sheet):
  - "All zones" first, as today.
  - Then the seating areas under a small group label **Seating**, and the counters under **Counters**.
    The labels show only when the device has both kinds. The data already tells them apart
    (`apps/till/src/state/device-zones.ts`, `floorZoneIds` and `counterZoneIds`).
  - A seating area's alert is **only its colour**: a dot at the right of the row, in the colour of its
    most urgent alert. Today's long red text ("Chase the Downstairs bar prep 3 h 29 min ago") goes;
    the jobs list says what it is.
  - A counter row says only how many orders are ready, muted ("2 ready").
  - Kitchen screens and "Choose zones for this device" stay as today.
- **All zones** shows everything at once (owner), so **every counter the device can use gets a card**,
  after the room maps, busy or quiet:
  - The counter's name with ›, and its alert's dot if it has one.
  - Three lines: Ready n (with the ready orders' numbers and names under it), Preparing n, Parked n.
    A zero is muted.
  - A tap on the card opens that counter's list.
- **The swipe and arrow loop** (A1977) starts at **All zones**, then the rooms in order, and wraps.
  Counters are not in the loop (they have no map); they are reached from the zone list or their card. (13 December 2026, owner, A2043: counters join the loop after the seating areas; `docs/superpowers/plans/2026-12-14-a2043-2-counter-loop.md`.)

## 8. The number and the receipt: two joined tickets

Board 5.

- On a **paid-first counter with numbered tickets**, the customer gets one piece of paper: **the
  number slip, a partial cut, then the receipt**. The receipt is unchanged and starts, as every receipt
  does, with its Veri\*Factu QR ("QR tributario:", the QR, "VERI\*FACTU"; owner: "the verifactu qr has
  to be at the top, but i think it can go under the order number (we can treat it as two joined
  tickets)"). The two stay separate documents (`apps/server/src/receipt-print.ts`: "A collection number
  is a separate document, never a fiscal receipt").
- **Joined printing (15 December 2026).** The watcher set a 60-second wait for the original
  receipt request. When it arrives within that time for the same receipt printer, send both
  documents as **one job** so another till’s ticket cannot come out between them. Full invoices
  stay separate.
  - The owner chose “Partial cut on every printer (Recommended)” on 15 December. Send the
    partial-cut command between the tickets on every receipt printer. If the printer ignores
    it, leave the tickets joined. Do not add a printer setting, model list or fallback cut.
  - **the number always prints**: if the receipt goes to an office (A4) printer, or no paper receipt
    is asked for, the slip prints alone on the receipt printer as today.
- **The slip prints alone** where there is no paper receipt to join it to:
  - at **Send** on a paid-afterwards counter with numbered tickets (as today, when the order is
    placed); its receipt prints later, at payment, on its own;
  - when the receipt is **emailed** instead of printed.
- **16 December 2026.** The owner found the printed number too small. Keep the small caption and
  [enlarge the digits](../plans/2026-12-15-f-a1988-joined-receipt.md#number-size-on-16-december). This supersedes the size below.
- The number slip's words and size are today's (`apps/server/src/order-number-slip.ts`, "Pedido" in
  Spanish).

## 9. The words

English as drawn: "Ready to hand over", "Preparing", "Parked", "New order", "not paid", "Handed over",
"Pay €x", "Leave this order?", "Park", "Discard", "Keep ordering", "Name for collection", "Eat here or
take away?", "Eat here", "Take away", "Allergies?", "None", "Add allergies", "Number {n} prints for the
customer.", "Full invoice", "Kitchen note", "Discount the bill", "Move to a table", "Seating",
"Counters", "{n} ready". Spanish, Catalan and the other languages follow in the translation files as
usual.

## 10. What this changes elsewhere

- **A1984:** §3.1's "Comp the bill" becomes "Discount the bill" (this change). §10's "The Counter uses
  the same column" now points here.
- **A1944 (#5655, landed):** kept: the title "No. 43 · Lucía" and no red part-paid bar.
- **A1961 Close the bill, A1972 Pay later:** their Counter entries go in this ⋮ (§4.4); Pay later is
  already on main and moves there.
- **Removed behaviour:** a paid-first order no longer takes added rounds (§4.2), and an unpaid order
  is no longer handed over without Pay or Pay later (§3).
- **A1974 (alerts):** a counter shows its own alerts only; the zone list shows an alert as a dot (§3,
  §7). Both went to A1974 on 9 December.
- **A1975 (calmer phone screens):** its open frosted-sheet choice applies to these sheets too.
- **A1980:** one selection at a time applies on the Counter.
- **DESIGN.md:** lane P replaces the Counter's current drawings with these boards and records the rules
  above (one check at Pay or Send, joined tickets, the zone list's groups and dots).

## 11. Not drawn

- The dark-theme boards are rendered but not separately reviewed by the owner.
- The pay screen's receipt-language choice (§4.5), the weighing keypad and custom item sheets (§4.5),
  incoming transfers on the list (§3), and the Ready row's look while a payment is in progress.
- The kitchen pass's own screen, beyond removing the Counter's leftover top bar (sent as a fault).
