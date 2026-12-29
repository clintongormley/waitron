# Table QR codes: the Dashboard screen (A2373)

**29 December 2026 · [A2523, slice 3b](../plans/2026-12-27-d-a2523-department-page.md).**
On **Online table orders** and **Table service**, show a phone ordering restriction
in secondary text under the affected switch or choice. Keep the reason available
to screen readers. Reserve red for mistakes such as an empty limit.
The owner wrote “the "patio takes orders
from phones" shouldn't be red - it's not an error” (29 December 2026, 14:49,
relayed in Lane E’s questions for #7729).

The department form saves phone ordering for each zone. The separate table ordering
write route described below has retired.

**27 December 2026 · [A2517](../plans/2026-12-27-a2517-table-orders.md).** Choose **Off** or **On**.
With **On**, choose where to accept orders. The first order at a free table waits for staff.
So does an order from a new phone when the party has paid but is still waiting for food.

**26 December 2026, A2376.** See `operations-table-ordering.ts` for saving **On their own**
and `guest-visit.ts` for access after replacement. The page reads address readiness from
`GET /management-api/table-codes/address` separately from payment settings.

**26 December 2026, pull request 2a.** A zone being turned on for Once a waiter seats them,
with no device of its own, now starts on **Any till** when no other zone that is on has a device and
there is not just one device to offer (lane P's point 6, passed on by the watcher, 25 December,
23:22; not an owner decision). This replaces "Any till is
never chosen for the person" under "Each state" and "never the starting choice" in the `DESIGN.md`
text below. On their own still asks. A sheet of codes is A4, with a thin line inside each label's
edge to cut along.

**26 December 2026, A2452.** Print codes also offers the venue's receipt printers, which print one
label per table: `GET /management-api/table-codes/printers` and
`POST /management-api/table-codes/print`.

Status: the owner approved the drawings on 24 December 2026, 16:11. The page is built and hidden; the plan lists what waits. The label always says "Order from your phone" and never mentions paying (owner, 26 Dec 2026 11:18). It replaces drawing d2 of the
[online ordering design](2026-12-22-online-ordering-design.md) and lane K's window in A2359.
Drawings: `~/waitron-campaign/receipts/a2373/draw/`, named `<language>-<theme>-<width>-<state>.png`.
For `replace`, use `~/waitron-campaign-p/designs/a2373/` instead: a restaurant chooses the tables whose codes it replaces (owner, 26 Dec 2026 11:12). [Section 15 of the plan](../plans/2026-12-24-a-a2373-table-codes-page.md#15-pull-request-2c-replace-the-codes-of-chosen-tables) has the details.

"K59" below is lane K's A2359 branch at `acb3193119`, and "K60" its A2360 branch at `9e6b4c18ad`. Every
statement about code comes from **reading** it. The drawings are the only thing that was **run**.

## What the owner asked

- 24 Dec, 13:52, on K's window: "the terrace has table qr codes turned off, but there is no way to turn it on. and why does it have a print codes button if it is off? send this design to impeccable, it is not well thought out"
- 24 Dec, 13:48: "It shouldn't open a modal over what a waiter is doing. instead it should add an alert bar to the top … we should have an assigned device for it to go to, eg a counter"
- 24 Dec, about 10:00: "it should be configurable whether we allow users to pay from the table, pay online themselves, or whether they should call the waiter."
- 24 Dec, about 10:01: "I think the waiter should accept the first order, and I think we should have a limit so that if suddenly a huge number of things are ordered, or a quantity of money is ordered, then the waiter should approve first."
- 22 Dec: "The seating without a waiter should be configurable"
- 24 Dec, 14:29, on the alert bar: "Yes, with the 90 seconds (Recommended)". An order nobody answers for 90 seconds also alerts every open till of the room.

## Reuse search

Searched `apps/dashboard/src`, `packages/ui/src` and `packages/venue-service/src` for `printEquipmentLabel`, `settingsCard`, `parentLink`, `togglePill`, `connectProviderButton`, `table-codes`, `releaseDevice` and `take-orders`, and read `docs/developers/shared-pieces.md`.

- The list page `screens/ways-to-order.ts` and its Collection window `ways-to-order-dialog.ts`. The new page is a second row there.
- `packages/ui/src/print-label.ts` prints a whole sheet of codes through one print window. K59's `table-codes-print.ts` already uses it.
- `widgets/settings-card.ts`: a card with its own Save. `screens/card-provider-needed.ts`: the button that goes to connect SumUp and comes back.
- `widgets/menu-online-save.ts:692`: the link to Cloud services. `permission-continuation.ts`: the in-place sign-in when a page needs more rights.

## Current design and Pieces used

Current design: online ordering §6 and drawings b6 (the list), d1 (Collection) and d2 (22 Dec); `DESIGN.md` "Table QR codes" and "Ways to order"; the alert bar approved on 24 Dec. Only d2 is replaced.

Pieces: `wt-data-table` with its phone rows, `dashboard-status-dot`, `parentLink`, `settingsCard`, `wt-switch`, `wt-number-stepper`, `wt-price-input`, `wt-segmented-control`, `wt-combobox`, `togglePill`, `wt-dialog`, `wt-form-actions`, the **Equal answers** window, `titleRowStyles`, the pale `derived` look of `togglePill`, and the "or" line (`alternativeDividerStyles`). No new piece is needed.

## The jobs, and what the person presses

| Job | Presses |
| --- | --- |
| Let guests at some tables order | The zone's row, **On their own** or **Once a waiter seats them**, the device, Save |
| Say whether a waiter must seat them first | The same choice: **Once a waiter seats them** |
| Choose the device that gets orders to accept | The zone's row, **First orders are accepted on** or **Very large orders are accepted on**, Save |
| Stop phone orders in a zone | The zone's row, **Off**, Save |
| Let guests pay by phone | **Guests can pay from their phones**, Save |
| Change the limit for very large orders | **Dishes and drinks** or **Amount**, Save |
| Print a zone's codes, or one lost code | **Print codes…**, the zone, All or the table, **Print 12 codes** |
| Stop codes being misused | **Replace codes…**, choose the zone and the tables, **Replace 1 code**, then print |

## Where it lives, and why

**Decided, so the owner sees these in the drawings and is not asked:**
- Table QR codes is a page, not a window.
- Codes are printed only for zones that are on. The owner's own complaint settles it: "why does it have a print codes button if it is off?"

The page is **Online ordering › Ways to order › Table QR codes**. It cannot be a window like Collection's, because it holds a list of zones, settings for all zones, and two actions on paper. K's window crowded them together, and each needed another window on top. The page's address is `/ways-to-order/way/tables`, and a zone's window has its own, so Back works. The Dashboard says "Zone" for a room, so this page does too.

The page has three parts, in this order: the zones, **In every zone** (what is the same everywhere), and the paper (**Print codes…** beside the title, in teal, because without paper nothing works; **Replace codes…** at the foot). Phones and wide screens have the same parts and the same presses. A phone's row ends in On, Off or what is missing, and its grey line gives the choice and the device; a wide table has a column for each. In the card, the two limit fields sit side by side and stay narrow on a wide screen (26rem for the pair), so − and + stay close to the number.

## Each state

| State (drawing) | What is shown | What can be pressed |
| --- | --- | --- |
| The list (`ways`) | Table QR codes above Collection, with zones, "The table's menu", today's hours, when it is paid, On or Off. If the zones' hours differ, "Opening hours" | Either row |
| Nothing on yet (`first`) | Only the zones, under "Orders from phones". No printing, no replacing, no other settings | A zone |
| Just after the first zone is saved (`first-saved`) | That zone is On. **Print codes…** and the rest of the page appear; the keyboard is back on the zone's row | Everything |
| Everything on (`on`) | Each zone's choice and device; the card; both paper buttons | Everything |
| One zone off (`zone-off`) | That row says Off and names no device | Its row. Printing does not offer it |
| Turning a zone off (`turn-off`) | "Codes on these tables only open the menu.", whenever Off is chosen, also in a zone already off | Save, Cancel |
| Choosing a device (`device`, `zone-window`, `zone-seated`) | The devices that take orders in this zone, each with its profile's name, then **Any till, alert after 90 seconds**. It starts on the device another zone uses, or on the only device there is. Otherwise it is empty and required: Any till is never chosen for the person | One of them |
| Zone paid before sending, phone payment off (`needs-pay-zone`) | The row says **Needs phone payment**. Its window says why | **Turn on phone payment in every zone**, **Change how Terrace is paid**, Back |
| SumUp or email missing (`missing`, `missing-zone`) | "To let guests pay from their phones" above the buttons, where the switch would be, and in that zone's window | **Connect SumUp**, **Set up email**, only what is missing; in the window, "or", then **Change how Terrace is paid** |
| Turning phone payment off (`pay-off`) | Close under the switch: which zones will stop taking orders | Save |
| No online address (`first-no-cloud`, `no-cloud`) | From the first visit, "To let guests order" where Print codes… would be (owner, 26 Dec 2026 11:18). A zone that is set up says **Needs Cloud**, not On, and a wide table keeps its choice in small grey underneath. No replacing, since no new codes could be printed | **Connect to Cloud**; **Cloud services** if connected but not ready |
| Printing (`print`) | A zone that is on, or All zones, and its tables. While All is on, every table is pale with a tick | A table prints that one alone, more can be added, and letting go of the last returns to All. The button counts the codes |
| Replacing (`replace`) | The zone and its tables. No table is chosen for the person, and no zone unless there is only one. Once a zone with tables is chosen: what stops working, and that it cannot be undone | **Replace 1 code** (grey **Replace codes** until a table is chosen), Cancel |
| Chosen device deleted (`device-gone`) | The row says **Any till, alert after 90 seconds**. No warning, because nothing is broken | The row, to choose another |

Not drawn:
- No zones: the list says "No zones yet." above one button, **Departments and zones**. A zone with no tables: its row says **No tables** and opens its floor plan.
- Every zone off: the row on Ways to order says Off and names no zones.
- No zone can take orders for lack of an online address: the row on Ways to order says **Needs Cloud** with the hollow dot, not On.
- A refused save: the reason in red above the window's buttons, with every choice kept.
- After **Turn on phone payment in every zone**, the zone's ordinary window opens in place of the question.

**Print codes… appears exactly when** at least one zone is on and the restaurant has an online address. It opens on the zone changed last in this visit, otherwise on All zones; with only one zone on, it opens on that zone. All zones shows no table buttons, and no grey shapes while the codes load.

## What each setting means for a guest who scans

| Setting | The guest |
| --- | --- |
| Off | Reads the menu. Cannot order (K59 `guest-table.ts:85`) |
| On their own | Chooses and sends. If no waiter has seated the table, the first order waits for a waiter to accept it |
| Once a waiter seats them | Reads the menu until a waiter seats the table, then sends directly |
| Above either limit in ten minutes | The order waits for a waiter, in every zone. Exactly at the limit goes through (K60 `table-approval-settings.ts`) |
| Pay from phones on | Can pay, ask for the bill or call the waiter |
| Pay from phones off | Can ask for the bill or call the waiter |
| Zone paid before sending | Orders, waits for acceptance if needed, pays, and then the kitchen gets it (A2375, lane I) |

## Paper already on the tables

- **A zone goes off:** its codes keep working and open the menu only. Turned on again, the same paper takes orders again.
  - **Watcher clarification, 26 Dec 01:52 and 02:48, [A2417](../plans/2026-12-26-a2417-room-off.md)**. A phone with a selected bill keeps the usual bill list, Pay where available and Call waiter during service. A bill moved alone stays on its own.
- **Phone payment changes:** the codes still work, and the line under them stays right. It always says "Order from your phone" and never mentions paying (owner, 26 Dec 2026 11:18), so nothing needs reprinting.
- **Printing again** gives the same code for the same table (K59 `guest-visit.ts:40`), so reprinting one lost code leaves the others alone.
- **Replace codes** ends the printed codes of the chosen tables only: some tables, a whole zone, or All zones. Zones that are off are listed and included. The Print window then opens on the same choice. After All zones it opens on the only zone that is on, if there is just one. After a zone that is off it does not open, because that zone cannot be printed.
- A phone that scanned **before** a replacement keeps ordering for up to 12 hours today (K59 `guest-visit.ts:140–155`), so replacing would not stop misuse. Lane K's **A2376** ends those visits at once, except that a guest with an open bill can still see and pay it. The page does not open to restaurants before that.
- "Table changes appear after the floor resets." is dropped: the Print window shows the table names it will print. K59 also prints tables planned for the next reset; whether their codes work before it was not checked.

## What the box must store

| Setting | Lane K has | Still needed |
| --- | --- | --- |
| Ordering per zone | `floor_zones.table_ordering` (off, once_seated, on_their_own); `GET` and `PUT /management-api/venue-service/table-ordering` | `PUT` accepts only off and once_seated (`operations-table-ordering.ts:8`). Accepting on_their_own is A2376; zones paid before sending are A2375 |
| Phone payment | One setting for the restaurant; `GET` and `PUT /management-api/table-codes/payment` with a revision (K59 `management-floor-routes.ts:184`) | The reason there is no online address, in the same `GET`, so the page can draw before anything is printed: A2376 |
| The two limits | `table_approval`: 40 dishes, €400.00 (K60) | `GET` and `PUT /management-api/table-codes/approval` with a revision |
| Device per zone | `floor_zones.order_device_id`, empty or a device, emptied when that device is deleted (K60 `device-delete.ts`) | Reading and saving it; see below |
| Printing and replacing | `POST /management-api/zones/:id/table-codes`, `POST /management-api/table-codes/replace` | Ending old visits: A2376. The page picks tables from the reply, and asks once per zone for All zones. Replacing sends the ids of the chosen tables; the box refuses the whole request if it does not have one of them |

**One device per zone, or none.** `GET …/table-ordering` returns `deviceId` with each zone, plus the devices that may be chosen: enrolled, allowed to take orders, and serving that zone. `PUT …/table-ordering/:zoneId` takes `{ mode, deviceId }` and saves both together. An empty `deviceId` is accepted in every mode (the watcher, 24 Dec) and is what the page calls Any till. A device outside the list is refused. Off keeps the saved device for next time. Each till learns which zones it answers for from the read it already uses for waiting orders, `GET /api/tables/guest-orders`.

- **Any till:** nothing beeps at first. Each till that serves the zone shows "Order waiting" on the table's row at once, with **Review**. After 90 seconds the alert bar, beep and buzz reach every open till serving the zone (K60's §6 and plan; the till part is not built). That is why the wait is part of its name wherever it shows, and it is not called "Every till".
- **A chosen device** gets the bar, beep and buzz at once, even on its PIN screen. If it is off, asleep or busy, the same 90 seconds apply. The page does not show whether it is awake: that changes by the minute and belongs to Devices.
- **Device deleted, no longer taking orders, or no longer serving the zone:** the zone goes back to Any till. Ordering stays on.
- **Pay before sending turned on in a zone already taking phone orders:** refused today. After A2375 it is allowed while guests can pay from their phones, and still refused when they cannot, in red under that switch: "Guests can order from their phones in this zone."
- **Phone payment lost** (SumUp disconnected): a zone paid before sending keeps its choice, opens the menu only, and its row says **Needs phone payment**.

## Words

| English | Spanish |
| --- | --- |
| Table QR codes | Códigos QR de las mesas |
| Orders from phones | Pedidos desde el móvil |
| Guests can order: Off / On their own / Once a waiter seats them | Los clientes pueden pedir: No / Por su cuenta / Cuando los siente un camarero |
| On, at the end of a phone's row | Sí |
| Orders to accept, the wide table's column | Pedidos por aceptar |
| First orders / Very large orders, on a phone's row, for On their own / Once a waiter seats them (owner, 26 Dec 2026 11:18) | Primeros pedidos / Pedidos muy grandes |
| First orders are accepted on / Very large orders are accepted on | Los primeros pedidos se aceptan en / Los pedidos muy grandes se aceptan en |
| Any till, alert after 90 seconds | Cualquier caja, aviso a los 90 s |
| Needs phone payment / Needs Cloud / No tables | Falta el pago desde el móvil / Falta Cloud / Sin mesas |
| Codes on these tables only open the menu. | Los códigos de estas mesas solo abren la carta. |
| In every zone: Guests can pay from their phones / To let guests pay from their phones | En todas las zonas: Los clientes pueden pagar desde el móvil / Para que los clientes paguen desde el móvil |
| Connect SumUp / Set up email / or | Conectar SumUp / Configurar el correo / o |
| To let guests order: Connect to Cloud / Cloud services (owner, 26 Dec 2026 11:18) | Para que los clientes puedan pedir: Conectar con Cloud / Servicios Cloud |
| If a table passes either limit in 10 minutes, a waiter accepts the order first: Dishes and drinks / Amount | Si una mesa supera uno de estos límites en 10 minutos, un camarero acepta antes el pedido: Platos y bebidas / Importe |
| Terrace is paid before the order is sent. Guests cannot pay from their phones. | En Terraza se cobra antes de enviar el pedido. Los clientes no pueden pagar desde el móvil. |
| Turn on phone payment in every zone / Change how Terrace is paid | Activar el pago desde el móvil en todas las zonas / Cambiar cómo se cobra en Terraza |
| Terrace will stop taking orders from phones. | Terraza dejará de recibir pedidos desde el móvil. |
| Print codes… / Print 12 codes | Imprimir códigos… / Imprimir 12 códigos |
| The table's menu / Opening hours | La carta de la mesa / Horario de apertura |
| Replace codes… / Replace 1 code / Replace 12 codes / The printed codes for these tables will stop working. This can't be undone. | Sustituir códigos… / Sustituir 1 código / Sustituir 12 códigos / Los códigos impresos de estas mesas dejarán de funcionar. Esta acción no se puede deshacer. |

## Alternatives set aside

- **Keep one window and repair it.** Printing and replacing would still open windows over a window.
- **A print button on every row, or printing for zones that are off.** The paper would promise ordering that does not work, as Terrace's did.
- **An on/off switch on each row.** There are three choices, not two.
- **Phone payment per zone.** More to set and to print differently; the owner described one choice.
- **One device for the whole restaurant.** Lane K's approved plan has one per room, and a terrace may be served from its own till.

## What is out

The guest's pages, the alert bar and the waiter's order window (A2360), Collection, delivery, and printing from a till.

## The pull requests it would take

1. **Box** (lane K): reading and saving the device per zone and the limits. **A2376** (lane K): saving On their own, the reason for a missing online address, and ending old phones' visits when codes are replaced.
2. **Dashboard page:** the page, zone window, printing and replacing, in five languages. Deletes `table-codes-dialog.ts`. Corrects `DESIGN.md` and §6.
3. **Zones paid before sending** (A2375, lane I). The drawings show the page once it works. Until then such a zone's row says **Paid before sending** («Se cobra antes de enviar»), and its window says only "Terrace is paid before the order is sent." with Back at the left and a teal **Change how Terrace is paid** at the right.
4. **Opening it to restaurants**, with the staff guides: the last step already planned for table ordering (8b). It waits for A2376.

## Question for the owner

**Is paying by phone one choice for the whole restaurant? If you turn it off, a terrace that is paid before the order is sent also stops taking phone orders, and the page says so first.** Recommended: yes.

When showing `zone-window`, say that "Once seated", which the owner approved in d2, became "Once a waiter seats them": a guest who scans is already sitting down, so the old words read as their opposite.

## Design rule changes lane P asks for

These go into `DESIGN.md` with the page's own pull request, once built and approved, not before.

Design rule change: "Current drawings", the whole **Table QR codes** entry, replaced by:

**26 December 2026:** the text below still says **Replace all codes…**. It is now **Replace codes…**, for chosen tables: see [section 15 of the plan](../plans/2026-12-24-a-a2373-table-codes-page.md#15-pull-request-2c-replace-the-codes-of-chosen-tables).

> - **Table QR codes:** a page under Ways to order, not a window: `~/waitron-campaign/receipts/a2373/draw/`, approved by the owner, 24 Dec 2026 16:11: "Yes, one choice for all (Recommended)"; the printed label, `mockups/2026-12-22-online-ordering/` `s1` 1. Spec: `2026-12-24-a2373-table-codes-design.md`, which replaces `d2`. The owner turned the window down on 24 Dec 2026: "there is no way to turn it on. and why does it have a print codes button if it is off?" The page lists the zones under "Orders from phones". A phone row ends in On, Off or what is missing; its grey line gives the choice and where orders are accepted: "First orders" for a zone On their own, "Very large orders" for one Once a waiter seats them (owner, 26 Dec 2026 11:18). A zone's window offers **Off**, **On their own** and **Once a waiter seats them**, then the device that accepts orders. "Any till, alert after 90 seconds" can be chosen but is never the starting choice (90 seconds: owner, 24 Dec 2026 14:29, "Yes, with the 90 seconds (Recommended)"; the starting choice, lane P's read, not an owner decision). A zone that cannot be on yet says what it needs, and its window offers the ways to get it. "In every zone" holds phone payment and the two limits, with its own Save. **Print codes…** is the page's teal button once a zone is on, and prints only zones that are on. With no online address, "To let guests order" and **Connect to Cloud** stand in its place from the first visit, and **Replace all codes…** is not offered. **Replace all codes…** asks first, with Cancel and a red button: "Every code already printed will stop working.", then "This can't be undone." in bold. A sheet prints the tables on the floor or linked to a plan, never deleted ones, two labels to a row in number order with 4 mm of space inside each label's edge. Each has the venue's name, the code, the table's name at twice the venue name's size, and always "Order from your phone", never anything about paying (owner, 26 Dec 2026 11:18). That line is in the restaurant's main menu language, never the language of whoever prints (the watcher, 23 Dec 2026 11:17; not an owner decision), and in English where Waitron has no words in that language, as on the guest's menu. Printing again gives the same codes. While guests can order in a zone, turning on Pay before sending in the zone's window is refused in red under that switch: "Guests can order from their phones in this zone." Switching a zone to counter service sets its ordering to Off (the watcher, 23 Dec 2026 17:09; not an owner decision). The page stays hidden until guests can order (the watcher, 23 Dec 2026 10:13, of the window it replaces; not an owner decision). (Built in [the pull request].)

Two later changes to that entry:
- When A2375 lands, its pull request replaces the sentence "While guests can order in a zone, …" with: "Pay before sending can be turned on in a zone taking phone orders only while guests can pay from their phones; otherwise it is refused in red under that switch: "Guests can order from their phones in this zone.""
- When the page opens to restaurants, the sentence "The page stays hidden until guests can order …" goes.

Design rule change: **Ways to order**, "Only built ways are listed; today that is Collection." becomes "Only built ways are listed; today those are Table QR codes and Collection."
