# Table QR codes: the Dashboard screen (A2373)

Status: design for lane P, then the owner. Nothing is built. It replaces drawing d2 of the
[online ordering design](2026-12-22-online-ordering-design.md) and lane K's window in A2359.
Drawings: `~/waitron-campaign/receipts/a2373/draw/`, named `<language>-<theme>-<width>-<state>.png`.

"K59" below is lane K's A2359 branch at `acb3193119`, and "K60" its A2360 branch at `9e6b4c18ad`. Every
statement about code comes from **reading** it. The drawings are the only thing that was **run**.

## What the owner asked

- 24 Dec, 13:55, on K's window: "the terrace has table qr codes turned off, but there is no way to turn it on. and why does it have a print codes button if it is off? send this design to impeccable, it is not well thought out"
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

Pieces: `wt-data-table` with its phone rows, `dashboard-status-dot`, `parentLink`, `settingsCard`, `wt-switch`, `wt-number-stepper`, `wt-price-input`, `wt-segmented-control`, `wt-combobox`, `togglePill`, `wt-dialog`, `wt-form-actions`, and the **Equal answers** window. No new piece is needed.

## The jobs, and what the person presses

| Job | Presses |
| --- | --- |
| Let guests at some tables order | The zone's row, **On their own** or **Once seated**, Save |
| Say whether a waiter must seat them first | The same choice: **Once seated** |
| Choose the device that gets orders to accept | The zone's row, **Orders to accept go to**, Save |
| Stop phone orders in a zone | The zone's row, **Off**, Save |
| Let guests pay by phone | **Guests can pay from their phones**, Save |
| Change the limit for very large orders | **Dishes** or **Amount**, Save |
| Print a zone's codes, or one lost code | **Print codes…**, the zone, All or the table, **Print 12 codes** |
| Stop codes being misused | **Replace all codes…**, **Replace all codes**, then print |

## Where it lives, and why

A page of its own: **Online ordering › Ways to order › Table QR codes**. It cannot be a window like Collection's, because it holds a list of zones, settings for all zones, and two actions on paper. K's window crowded them together, and each needed another window on top. The page's address is `/ways-to-order/way/tables`, and a zone's window has its own, so Back works. The Dashboard says "Zone" for a room, so this page does too.

The page has three parts, in this order: the zones, **In every zone** (what is the same everywhere), and the paper (**Print codes…** beside the title, **Replace all codes…** at the foot). Phones and wide screens have the same parts and the same presses.

## Each state

| State (drawing) | What is shown | What can be pressed |
| --- | --- | --- |
| The list (`ways`) | Table QR codes above Collection, with zones, menu, hours, when it is paid, On or Off | Either row |
| Nothing on yet (`first`) | Only the zones. No printing, no replacing, no other settings | A zone |
| Everything on (`on`) | Each zone's choice and device; the card; both paper buttons | Everything |
| One zone off (`zone-off`) | That row says Off and names no device | Its row. Printing does not offer it |
| Turning a zone off (`turn-off`) | "Codes on these tables only open the menu.", whenever Off is chosen | Save, Cancel |
| Choosing a device (`device`, `zone-window`) | **Any till**, with "Alert after 90 seconds" under it in the list, then the devices that take orders in this zone, each with its profile's name. It starts on the device another zone uses, otherwise on Any till | One of them |
| Zone paid before sending, phone payment off (`needs-pay-zone`) | The row says **Needs phone payment**. Its window says why | **Turn on phone payment in every zone**, **Change how Terrace is paid**, Back |
| SumUp or email missing (`missing`, `missing-zone`) | The buttons stand where the switch would be, and in that zone's window | **Connect SumUp**, **Set up email**; only what is missing |
| Turning phone payment off (`pay-off`) | What the printed codes say, and which zones will stop taking orders | **Save and print codes…**, Save |
| No online address (`no-cloud`) | The button stands where Print codes… would be | **Connect to Cloud**; **Cloud services** if connected but not ready |
| Printing (`print`) | A zone that is on, or All zones, and its tables | All, or single tables; the button counts the codes |
| Replacing (`replace`) | What stops working, and that it cannot be undone | **Replace all codes**, Cancel |
| Chosen device deleted (`device-gone`) | The row says **Any till**, the same as when nobody chose one. No warning, because nothing is broken | The row, to choose another |

Not drawn:
- No zone has tables: the empty list has one button, **Departments and zones**. One zone has none: its row says **No tables** and opens its floor plan.
- After **Turn on phone payment in every zone**, the zone's ordinary window opens in place of the question.

**Print codes… appears exactly when** at least one zone is on and the restaurant has an online address. It opens on the zone changed last in this visit, otherwise on All zones. All zones shows no table buttons.

## What each setting means for a guest who scans

| Setting | The guest |
| --- | --- |
| Off | Reads the menu. Cannot order (K59 `guest-table.ts:85`) |
| On their own | Chooses and sends. If no waiter has seated the table, the first order waits for a waiter to accept it |
| Once seated | Reads the menu until a waiter seats the table, then sends directly |
| Above either limit in ten minutes | The order waits for a waiter, in every zone. Exactly at the limit goes through (K60 `table-approval-settings.ts`) |
| Pay from phones on | Can pay, ask for the bill or call the waiter |
| Pay from phones off | Can ask for the bill or call the waiter |
| Zone paid before sending | Orders, waits for acceptance if needed, pays, and then the kitchen gets it (A2375, lane I) |

## Paper already on the tables

- **A zone goes off:** its codes keep working and open the menu only. Turned on again, the same paper takes orders again.
- **Phone payment changes:** the codes still work, but the line under them is wrong ("Order and pay from your phone" or "Order from your phone"). The page says so when turning it off and offers the reprint. Turning it on also offers **Save and print codes…**, without a sentence, since the old paper promises too little, not too much.
- **Printing again** gives the same code for the same table (K59 `guest-visit.ts:40`), so reprinting one lost code leaves the others alone.
- **Replace all codes** ends every printed code in every zone, including zones that are off. The Print window then opens on All zones.
- A phone that scanned **before** a replacement keeps its pass for up to 12 hours: the pass does not record which set of codes it came from (K59 `guest-visit.ts:140–155`). Lane K should end those visits too, or misuse goes on for the rest of the day.
- K59 also prints tables planned for the next floor reset. Whether their codes work before the reset was not checked.

## What the box must store

| Setting | Lane K has | Still needed |
| --- | --- | --- |
| Ordering per zone | `floor_zones.table_ordering` (off, once_seated, on_their_own); `GET` and `PUT /management-api/venue-service/table-ordering` | `PUT` accepts only off and once_seated (`operations-table-ordering.ts:8`). Accept on_their_own, and zones paid before sending once that flow exists |
| Phone payment | One setting for the restaurant; `GET` and `PUT /management-api/table-codes/payment` with a revision (K59 `management-floor-routes.ts:184`) | The reason there is no online address, in the same `GET`, so the page can draw before anything is printed |
| The two limits | `table_approval`: 40 dishes, €400.00 (K60) | `GET` and `PUT /management-api/table-codes/approval` with a revision |
| Device per zone | `floor_zones.order_device_id`, empty or a device, emptied when that device is deleted (K60 `device-delete.ts`) | Reading and saving it; see below |
| Printing and replacing | `POST /management-api/zones/:id/table-codes`, `POST /management-api/table-codes/replace` | Nothing. The page picks tables from the reply, and asks once per zone for All zones |

**One device per zone, or none.** `GET …/table-ordering` returns `deviceId` with each zone, plus the devices that may be chosen: enrolled, allowed to take orders, and serving that zone. `PUT …/table-ordering/:zoneId` takes `{ mode, deviceId }` and saves both together. An empty `deviceId` is accepted in every mode and is what the page calls Any till. A device outside the list is refused. Off keeps the saved device for next time. Each till learns which zones it answers for from the read it already uses for waiting orders, `GET /api/tables/guest-orders`.

- **Any till:** nothing beeps at first. Each till that serves the zone shows "Order waiting" on the table's row at once, with **Review**. After 90 seconds the alert bar, beep and buzz reach every open till serving the zone (K60's §6 and plan; the till part is not built). That is why the choice carries "Alert after 90 seconds" and is not called "Every till".
- **A chosen device** gets the bar, beep and buzz at once, even on its PIN screen. If it is off, asleep or busy, the same 90 seconds apply. The page does not show whether it is awake: that changes by the minute and belongs to Devices.
- **Device deleted, no longer taking orders, or no longer serving the zone:** the zone goes back to Any till. Ordering stays on.
- **Phone payment lost** (SumUp disconnected): a zone paid before sending keeps its choice, opens the menu only, and its row says **Needs phone payment**.

## Words

| English | Spanish |
| --- | --- |
| Table QR codes | Códigos QR de las mesas |
| Guests can order from their phones | Los clientes pueden pedir desde el móvil |
| Guests can order: Off / On their own / Once seated | Los clientes pueden pedir: No / Por su cuenta / Una vez sentados |
| Orders to accept / Orders to accept go to | Pedidos por aceptar / Los pedidos por aceptar van a |
| Any till: Alert after 90 seconds | Cualquier caja: Aviso a los 90 segundos |
| Needs phone payment / No tables | Falta el pago desde el móvil / Sin mesas |
| Codes on these tables only open the menu. | Los códigos de estas mesas solo abren la carta. |
| In every zone: Guests can pay from their phones / To let guests pay from their phones | En todas las zonas: Los clientes pueden pagar desde el móvil / Para que los clientes paguen desde el móvil |
| Connect SumUp / Set up email / Connect to Cloud | Conectar SumUp / Configurar el correo / Conectar con Cloud |
| A waiter accepts more than this in 10 minutes: Dishes / Amount | Un camarero acepta más de esto en 10 minutos: Platos / Importe |
| Terrace is paid before the order is sent. Guests cannot pay from their phones. | En Terraza se cobra antes de enviar el pedido. Los clientes no pueden pagar desde el móvil. |
| Turn on phone payment in every zone / Change how Terrace is paid | Activar pago móvil en todas las zonas / Cambiar cómo se cobra en Terraza |
| Codes already printed say “Order and pay from your phone”. Terrace will stop taking orders from phones. | Los códigos ya impresos dicen «Pide y paga desde tu móvil». Terraza dejará de recibir pedidos desde el móvil. |
| Print codes… / Save and print codes… / Print 12 codes | Imprimir códigos… / Guardar e imprimir códigos… / Imprimir 12 códigos |
| Replace all codes… / Replace all codes? Every code already printed will stop working. This can't be undone. | Sustituir todos los códigos… / ¿Sustituir todos los códigos? Todos los códigos ya impresos dejarán de funcionar. Esta acción no se puede deshacer. |

## Alternatives set aside

- **Keep one window and repair it.** Printing and replacing would still open windows over a window.
- **A print button on every row, or printing for zones that are off.** The paper would promise ordering that does not work, as Terrace's did.
- **An on/off switch on each row.** There are three choices, not two.
- **Phone payment per zone.** More to set and to print differently; the owner described one choice.
- **One device for the whole restaurant.** Lane K's approved plan has one per room, and a terrace may be served from its own till.

## What is out

The guest's pages, the alert bar and the waiter's order window (A2360), Collection, delivery, replacing a single table's code, and printing from a till.

## The pull requests it would take

1. **Box** (lane K): reading and saving the device per zone, limits routes, On their own, the address reason.
2. **Dashboard page:** the page, zone window, printing and replacing, in five languages. Deletes `table-codes-dialog.ts`. Corrects `DESIGN.md` and §6.
3. **Zones paid before sending** (A2375, lane I). The drawings show the page once it works. Until then such a zone's row says **Paid before sending** («Se cobra antes de enviar») and its window offers only **Change how Terrace is paid**.
4. **Opening it to restaurants**, with the staff guides: the last step already planned for table ordering (8b).

## Questions for the owner

1. **Should Table QR codes be a page instead of a window?** Recommended: yes. It has room for the zones, the shared settings and the printing without a window over a window.
2. **Should codes be printed only for zones that are on?** Recommended: yes. The paper says "Order from your phone", which is untrue while a zone is off.
3. **Should phone payment stay one choice for the whole restaurant?** Recommended: yes. The catch: turning it off also stops phone orders on a terrace that is paid before sending, and the page says so first.
