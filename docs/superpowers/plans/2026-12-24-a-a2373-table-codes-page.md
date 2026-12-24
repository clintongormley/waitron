# A2373: the Dashboard's Table QR codes page

Design: [Table QR codes](../specs/2026-12-24-a2373-table-codes-design.md), "The pull requests it would take", item 2.
**The owner approved the drawings** on 24 December 2026, 16:11: "Yes, one choice for all (Recommended)". The watcher, the same minute: "build it once lane P's three polish points are in. Page stays hidden until guests can order." They are in (a52981ecca).
"Main" is `2f020d2fc7`. "K59" is lane K's `feat/k-a2359-table-payment` at `acb3193119`, and "K60" its `feat/k-a2360-table-approval` at `aaeb57c337`. Both exist only on this Mac. **Everything about code below is read, unless it says "run".** No product code or test was run. **Words:** a "zone" is a room; "the box" is the Waitron machine.

## 1. Can it be built now?
**Yes, the first half. It needs nothing from another lane, and it lands hidden.** The second half waits for lane K.

| | First pull request, now | Second pull request, waits |
| --- | --- | --- |
| What it has | The page, a zone's window with **Off** and **Once a waiter seats them**, printing, replacing, "To print the codes", the row on Ways to order. K's old window is deleted | **On their own**, the device that accepts orders, and the **In every zone** card (phone payment and the two limits) |
| Waits for | Nothing | K59 and K60 on main, and A2376 (lane K) |

**This is the smallest useful piece.** It does everything the old window did, so that window can go. Anything smaller leaves two screens for one job, or a page nobody can reach.
**Not in either:** a zone paid before the order is sent (A2375, lane I). Until then its row says **Paid before sending**, and its window has one sentence and **Change how Terrace is paid**, as design item 3 says. The drawings `needs-pay-zone` and `missing-zone`, and "Terrace will stop taking orders", come with A2375.
**Opening it to restaurants** is a later change (8b, with the guides). It also needs A2376 to end old phones' visits, and K's alert and guest pages.

## 2. What exists today
| The page needs | Main | Lane K's branches | Nowhere |
| --- | --- | --- | --- |
| Zones and their choice; saving Off and Once a waiter seats them | `GET`, `PUT /management-api/venue-service/table-ordering`. The save refuses any key but `mode` | The same, plus the device | |
| Saving On their own | The database allows it; the save refuses it | Refused too | A2376 |
| Device per zone | No | K60: `deviceId`, and `devices` as `{ id, name }` | The profile's name, which the drawings show |
| The two limits | No | K60: `GET`, `PUT /management-api/table-codes/approval`. The design says this is still needed; K has since built it | |
| Phone payment; is SumUp or email missing | No | K59: `GET`, `PUT /management-api/table-codes/payment` | |
| Codes of a zone; replacing all | `POST /management-api/zones/:id/table-codes`, `POST /management-api/table-codes/replace` | K59 adds `phonePayment` to the reply | Ending old visits: A2376 |
| Why there is no online address | Partly: `GET /management-api/cloud/customer-menu`, which the online menu page uses | No | See below |
| A zone's department, table count and floor plan | `GET /management-api/venue-service/floor-plan-sets` | | |
| Today's hours | `GET /management-api/venue-service/opening-hours/month` | | |

**The address read has two gaps.** It needs `menu.manage`, not `venue.configure`; a Manager has both, a custom role may not. And on a live box it answers `unavailable` both when the box never joined Cloud and when remote access is off (`cloud-client.ts:747`). So the first pull request says **Connect to Cloud** only when the answer is `disconnected`, and otherwise **Cloud services**. Both open the same page. A2376 closes the gaps.
**K's window** (`table-codes-dialog.ts`, `table-codes-replace.ts`) is on main since #6977. It is hidden only because nothing opens it.
**Ways to order is hidden too.** `available: false` in `packages/venue-service/src/dashboard/collection.ts` keeps it out of the sidebar and out of direct links.

## 3. How the page stays hidden
A new `tableCodes` entry beside `collection` in what venue-service gives the Dashboard, with **its own `available: false`**. Collection may open first, and must not open this page with it. Ways to order shows if either is available, with only the rows that are. While `tableCodes` is off, `/ways-to-order/way/tables` never shows the page. Tests switch it on, as Collection's do. It needs `venue.configure`: a supervisor, who may only look, sees Collection alone.

## 4. Reuse search
Searched main with `git grep` in `apps`, `packages`, `scripts`, `docs` for `table-codes|table_codes|tableCodes|table-ordering`, `ways-to-order`, `CollectionProvider`, `CustomerMenuCloudStatus`, `DialogEntryHistory`, `signInInPlace`, `/floor-plan/`, `alternativeDivider`, `tableCount`, `closedAllDay|zoneOwnHours`, `irreversible`, and read each find.

| Found | Use |
| --- | --- |
| `CollectionProvider`, `collection.ts`: how venue-service hands data to a Dashboard page | The same shape for `TableCodesProvider` |
| `ways-to-order.ts`, `ways-to-order-dialog.ts` | The list gets a second kind of row; the zone's window follows the dialog's saving, leaving and refusals |
| `settingsCard`, `parentLink`, `titleRowStyles`, `dashboard-status-dot` (`apps/dashboard/src/widgets/`) | As they are. They live in the app, so the page does too |
| `DialogEntryHistory` (Units uses it) | A window with its own address, so Back closes it |
| `draftScopeFor`, `saveActionState`, `FormFeedback` | Unsaved changes, a grey Save, field errors |
| `tableLabels`, `printEquipmentLabel` | Kept; the first takes several zones at once |
| `zoneOwnHours`, `joinPlacedRanges`, `formatTimeRange` | Today's hours, less a zone's closures |
| `layoutPath` (`floor-plans-screen.ts`), the zone address in `departments-list.ts` | Links to a zone's floor plan and settings; share the second instead of copying it |
| `signInInPlace` | When the person may not open Cloud, card providers or Email |
| `cloud.connect`, `nav.cloud`, `collection.active`, `action.*`, `printers.venue_stale`, `printers.delete_irreversible` | Words as they are |

**Current design:** the A2373 design and its drawings in `~/waitron-campaign/receipts/a2373/draw/`, approved 24 December 2026, 16:11; the printed label, `s1` 1, 22 December. Set aside: `d2`.
**Pieces used:** `wt-data-table` with its phone row and column chooser, `rowLinkColumn`, `wt-dialog`, `wt-modal`, `wt-form-actions`, `wt-segmented-control`, `wt-combobox`, `togglePill` (pale `derived` look), `wt-button`, `FirstListRead`, `emptyReadMessage`; in the second, `wt-switch`, `wt-number-stepper`, `wt-price-input`. **New shared pieces:** none.

## 5. What the page assumes from lane K (second pull request)
1. `GET …/table-ordering`: each zone has `mode`, `deviceId` (or null) and `devices: { id, name, profile }[]`. **`profile`, the device profile's name, is missing from K60. Please add it.**
2. `PUT …/table-ordering/:zoneId`: `{ mode, deviceId? }`, answers 204. No `deviceId` keeps the saved one, null means Any till, and an unsuitable one is refused with `management.request_invalid`, field `deviceId`. K60 does this. A2376 lets `mode` be `on_their_own`.
3. `GET`, `PUT …/table-codes/approval`: `{ dishes, cents, revision }`. K60 does this.
4. `GET`, `PUT …/table-codes/payment`: `{ phonePayment, revision, card, email }`, refusing `payment.not_offered`. K59 does this. A2376 adds `address`: `ready`, `disconnected` or `not_ready`, true on a live box and readable with `venue.configure`.
5. The codes reply says `phonePayment` (K59).

A stale `revision` is refused with `settings.out_of_date`, as in Collection.
**Lane K should drop K59's changes to the six files under `packages/venue-service/src/dashboard/`.** The first pull request deletes two of them, and the second takes K's `table_codes.payment` and `table_codes.order_pay` words. K59's box and guest parts stay.

## 6. The words
Kept from K's window: the title, "Guests can order", Off, "Print codes…", "The public address is not ready.", "Order from your phone" and the refusal in the zone settings. Its other `table_codes.*` words go. Catalan and Galician are mine and need checking; Valencian differs only where shown.

**First pull request**

| English | Spanish | Catalan (Valencian) | Galician |
| --- | --- | --- | --- |
| Zone / Orders from phones | Zona / Pedidos desde el móvil | Zona / Comandes des del mòbil | Zona / Pedidos desde o móbil |
| Once a waiter seats them | Cuando los siente un camarero | Quan els assegui un cambrer (assega) | Cando os sente un camareiro |
| On (phone row) / Needs Cloud / No tables | Sí / Falta Cloud / Sin mesas | Sí / Falta Cloud / Sense taules | Si / Falta Cloud / Sen mesas |
| Paid before sending | Se cobra antes de enviar | Es cobra abans d’enviar | Cóbrase antes de enviar |
| Codes on these tables only open the menu. | Los códigos de estas mesas solo abren la carta. | Els codis d’aquestes taules només obren la carta. (d’estes, obrin) | Os códigos destas mesas só abren a carta. |
| {zone} is paid before the order is sent. | En {zone} se cobra antes de enviar el pedido. | A {zone} es cobra abans d’enviar la comanda. | En {zone} cóbrase antes de enviar o pedido. |
| Change how {zone} is paid | Cambiar cómo se cobra en {zone} | Canvia com es cobra a {zone} | Cambia como se cobra en {zone} |
| To print the codes | Para imprimir los códigos | Per imprimir els codis (Per a) | Para imprimir os códigos |
| Print codes | Imprimir códigos | Imprimeix els codis (Imprimix) | Imprime os códigos |
| All zones / Tables / All | Todas las zonas / Mesas / Todas | Totes les zones / Taules / Totes | Todas as zonas / Mesas / Todas |
| Print {count} codes / Print 1 code | Imprimir {count} códigos / Imprimir 1 código | Imprimeix {count} codis / Imprimeix 1 codi (Imprimix) | Imprime {count} códigos / Imprime 1 código |
| Replace all codes… (button without "…") | Sustituir todos los códigos… | Substitueix tots els codis… (Substituïx) | Substitúe todos os códigos… |
| Replace all codes? | ¿Sustituir todos los códigos? | Vols substituir tots els codis? | Substituír todos os códigos? |
| Every code already printed will stop working. | Todos los códigos ya impresos dejarán de funcionar. | Tots els codis ja impresos deixaran de funcionar. | Todos os códigos xa impresos deixarán de funcionar. |
| The table’s menu | La carta de la mesa | La carta de la taula | A carta da mesa |
| Opening hours / At the end | Horario de apertura / Al final | Horari d’obertura / Al final | Horario de apertura / Ao final |
| Table QR codes could not be loaded. (new, not in the design) | No se han podido cargar los códigos QR de las mesas. | No s’han pogut carregar els codis QR de les taules. | Non se puideron cargar os códigos QR das mesas. |

**Second pull request**

| English | Spanish | Catalan (Valencian) | Galician |
| --- | --- | --- | --- |
| On their own / Orders to accept | Por su cuenta / Pedidos por aceptar | Pel seu compte / Comandes per acceptar | Pola súa conta / Pedidos por aceptar |
| First orders are accepted on | Los primeros pedidos se aceptan en | Les primeres comandes s’accepten a | Os primeiros pedidos acéptanse en |
| Very large orders are accepted on | Los pedidos muy grandes se aceptan en | Les comandes molt grans s’accepten a | Os pedidos moi grandes acéptanse en |
| Any till, alert after 90 seconds | Cualquier caja, aviso a los 90 s | Qualsevol caixa, avís als 90 s | Calquera punto de venda, aviso aos 90 s |
| Choose where orders are accepted. (new, not in the design) | Elige dónde se aceptan los pedidos. | Tria on s’accepten les comandes. | Escolle onde se aceptan os pedidos. |
| In every zone | En todas las zonas | A totes les zones | En todas as zonas |
| To let guests pay from their phones | Para que los clientes paguen desde el móvil | Perquè els clients paguin des del mòbil (paguen) | Para que os clientes paguen desde o móbil |
| Connect SumUp / Set up email | Conectar SumUp / Configurar el correo | Connecta SumUp / Configura el correu | Conecta SumUp / Configura o correo |
| If a table passes either limit in 10 minutes, a waiter accepts the order first | Si una mesa supera uno de estos límites en 10 minutos, un camarero acepta antes el pedido | Si una taula supera un d’aquests límits en 10 minuts, un cambrer accepta abans la comanda (d’estos) | Se unha mesa supera un destes límites en 10 minutos, un camareiro acepta antes o pedido |
| Dishes and drinks / Amount | Platos y bebidas / Importe | Plats i begudes / Import | Pratos e bebidas / Importe |
| Codes already printed say “Order and pay from your phone”. | Los códigos ya impresos dicen «Pide y paga desde tu móvil». | Els codis ja impresos diuen «Demana i paga des del mòbil». | Os códigos xa impresos din «Pide e paga desde o móbil». |

The Galician Any till is the longest and may be cut off in the closed field at 390: look at it.

## 7. Tasks: first pull request
Command: `pnpm --filter <package> exec vitest run <file> --maxWorkers=2 --reporter=default`, one at a time. See each test fail as described, then write the code. No server file changes.

**Task 1. The data (`@waitron/venue-service`, `@waitron/dashboard-kit`).** `TableCodesProvider` in `contract.ts`: watch, save a zone, read codes for some zones, print chosen tables, replace. Built in a new `src/dashboard/table-codes.ts` from main's four reads in section 2, with the names of the tables it follows in `live-queries.ts`. If the address read fails or is refused, the address is "unknown": the page works and offers printing, and the codes reply says whether there is an address.
- `table-codes.test.ts`: "joins each zone with its tables, department and today's hours" and "prints two zones as one sheet, in number order" fail with "is not a function". "Still lists the zones when the address may not be read" fails with the refusal.

**Task 2. The page and its address (`@waitron/dashboard`).** New `screens/table-codes-page.ts`; `zone` added to the Ways to order address in `navigation.ts`; the shell opens the page. `dashboard-app.ts` has 3,982 of its 4,000 lines: put `collection` and `tableCodes` in one field, and never raise the cap.
- `dashboard-app.search-modules.test.ts`: "keeps table codes out of navigation and direct links before they open", also with Collection open. It passes at first, so turn the switch on by hand once and see it fail. "Opens the page from its address with edit rights only" fails: no such element.
- `table-codes-page.test.ts`: Off, On, Paid before sending, No tables (links to its floor plan) and Needs Cloud with the choice in small grey; Print codes… and Replace all codes… only as the design's table says; loading, Try again, and no zones at all (button **Departments and zones**).

**Task 3. A zone's window.** New `screens/table-codes-zone-dialog.ts`, address `/ways-to-order/way/tables/zone/<id>`.
- `table-codes-page.test.ts`: saving sends one `{ "mode": "once_seated" }` for that zone only; Save is grey until something changes; a refusal is red above the buttons with the choice kept; Back closes it; the keyboard returns to the row. A zone paid first shows one sentence, Back, and a teal button to its settings, and saves nothing. Each fails: no window.
- `table-codes-page.unsaved.test.ts`: Escape asks, Keep keeps the choice, Cancel saves nothing.

**Task 4. Printing.** New `screens/table-codes-print-dialog.ts`. It opens on the zone saved last in this visit, otherwise All zones, and offers only zones that are on. It stays open after printing, as K's window did.
- `table-codes-print-dialog.test.ts`: All zones asks once per zone that is on, and never for one that is off; one table alone gives "Print 1 code"; letting go of the last returns to All; no address shows the existing red sentence. Each fails: no window.

**Task 5. Replacing, and deleting K's window.** New `screens/table-codes-replace-dialog.ts`. After replacing, the Print window opens on All zones. Delete `table-codes-dialog.ts`, `table-codes-replace.ts` and their words.
- `table-codes-replace-dialog.test.ts`: Cancel sends nothing; the red button sends once; a failure stays open with a red line. The first run fails: no window.

**Task 6. The row on Ways to order.** `ways-to-order.ts` draws plain rows, so it holds both kinds. The table codes row: the zones that are on; "The table's menu"; today's hours, or "Opening hours" if the zones differ; "At the end"; and On, Off or Needs Cloud with the hollow dot.
- `ways-to-order.test.ts`: both rows, in the drawing's order; only one when only one is available; one failed read leaves the other row. Fails: one row.

**Task 7. Words and pictures.** New `i18n/strings/table-codes.ts` and `table-codes-gl.ts`; `table-codes-page.a11y.test.ts` for every state in both themes; pictures at 390 and 1280 beside the drawings.
Root guards: `staff-catalogues`, `english-only`, `product-file-size`, `live-subscriptions`, `shared-ui-users`, `shared-refusal-lines` and `no-hardcoded-chrome-views`, all in `scripts/`. Then `/finish-branch`, and lane P.

## 8. Old tests, and where each behaviour is checked now
| Old test | What it protected | Now |
| --- | --- | --- |
| `table-codes-dialog.unsaved.test.ts`, first | Escape asks; Save grey until a change; the keyboard goes back. Prints the chosen zone; busy while it does; "address is not ready" | Task 3. Task 4 |
| | "No tables in this area" after pressing Print | The row says No tables, and printing never offers the zone (tasks 2 and 4) |
| | After one of two saves fails, only the other is sent again | Gone: a window saves one zone. It returns in task 9 for the card |
| | A Print button on a zone that is off; two sentences | Dropped: the owner's complaint, and the design |
| same file, second; `table-codes-replace.test.ts`, both | Loading, Try again, empty list. Stop sends nothing; one send; a failure stays open | Task 2. Task 5 |
| `table-codes.test.ts`, all three | Requests, links, label language, number order | Kept. An empty sheet now gives no labels, not a sentence |
| `ways-to-order.test.ts`, "keeps the last row under a failed refresh…" | The row stays | Kept, but it reads the table's data: check the row's text instead |

`management-api.floor-plan-sets.test.ts`, `zone-edit-dialog-policy.test.ts` and the zone save's route tests are not touched.

## 9. Tasks: second pull request
It starts only when section 5 is on main. Read those routes again first.
**Task 8. Device and On their own.** The field starts on the device the other zones use, if they all use one and it is offered here; otherwise on the only device there is; otherwise empty and required. Off keeps the saved device by not sending it. The box cannot tell "never chosen" from "Any till" in a zone that is off, so that zone starts by the same rule.
- Zone window tests: each starting choice, `null` for Any till, the empty field's error, and a deleted device shown as Any till. Each fails: no field.

**Task 9. In every zone.** One Save, two routes. Send only what changed; if the second fails, keep it and send only that again. Someone else's change: read again, keep this person's edits, and show the existing "These settings changed elsewhere." Turning phone payment off shows the sentence about printed codes. With SumUp or email missing, their buttons replace the switch.
- `table-codes-page.test.ts`: each of these; €400.00 becomes 40000 cents; 0 and 1.5 dishes are refused. Each fails: no card. The unsaved test gains the card.

**Task 10. The label's line and the address.** "Order and pay from your phone" follows the codes reply, never an unsaved switch. The address comes from the payment read. `table-codes.test.ts` fails with the old line.

## 10. For the pull request texts
- **`DESIGN.md` is lane P's.** Copy the lines under "Design rule changes lane P asks for" into the second pull request, as corrected in `receipts/a2373/impeccable-drawing-2.md`: the page stays hidden, and Pay before sending is still refused. The first copies only the Ways to order line, and says that the **Table QR codes** entry still describes the deleted window.
- **No guide change:** nobody can see the page. **`docs/backlog.md`:** a docs-only commit after landing, because several lanes edit that entry.

## 11. What is not proven
- Run: only `git grep`, line counts, and trial merges of K59 and K60 with main. Both conflict, so K's final code may differ from section 5.
- Sizes are estimates: nothing was prototyped.
- The live-box address answer is read from `cloud-client.ts` and its test, not tried.
- "Today" on the list shows a zone's opening hours, not whether its menu is published.
- **The table count comes from the zone's floor plan, not from what is printed.** A zone with only tables added for today says No tables. A table new on the plan is counted at once, but is printed only after the floor resets: `management-api.floor-plan-sets.test.ts` shows it missing from the codes until then. The design says it is printed before. The Print window lists what the box sends, so it is never wrong.
- No real paper was printed.

## 12. Size
First: about 1,000 lines added, some 170 of them words, and about 400 removed. Second: about 380 added. The light review path fits both: no server, database, permission, sale or fiscal file changes.

### Land-check for the first page

Land-check:
product: 750-1150
tests: 600-1000
files:
- apps/dashboard/src/dashboard-app.ts
- apps/dashboard/src/dashboard-app.search-modules.test.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/table-codes*.ts
- apps/dashboard/src/navigation*.ts
- apps/dashboard/src/screens/table-codes-*
- apps/dashboard/src/screens/ways-to-order*.ts
- docs/superpowers/*
- packages/dashboard-kit/src/*
- packages/venue-service/src/dashboard/client.ts
- packages/venue-service/src/dashboard/departments-list.ts
- packages/venue-service/src/dashboard/index*.ts
- packages/venue-service/src/dashboard/live-queries*.ts
- packages/venue-service/src/dashboard/strings.ts
- packages/venue-service/src/dashboard/table-codes*.ts

### Land-check for the device and the card

Land-check:
product: 280-500
tests: 300-550
files:
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/table-codes*.ts
- apps/dashboard/src/screens/table-codes-*
- docs/superpowers/*
- packages/dashboard-kit/src/contract.ts
- packages/venue-service/src/dashboard/client.ts
- packages/venue-service/src/dashboard/live-queries*.ts
- packages/venue-service/src/dashboard/strings.ts
- packages/venue-service/src/dashboard/table-codes*.ts

## 13. For the watcher
1. **Two pull requests instead of one?** Recommended: yes. The first waits for nobody.
2. **Will you tell lane K** to add `profile` to each device, to leave the Dashboard files out of K59, and that A2376's address reason has only two gaps to close (section 2)?
3. **Lane P reads the first page without its card and device field.** Recommended: one read of what is there, and a second when the page is whole.
4. **Two sentences are not in the approved design** (marked in section 6). Lane P may reword them.

The landing gate lands both, after lane P passes them. No file matches `fiscal-paths.txt`.
