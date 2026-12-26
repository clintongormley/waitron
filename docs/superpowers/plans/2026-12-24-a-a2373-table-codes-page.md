# A2373: the Dashboard's Table QR codes page

Design: [Table QR codes](../specs/2026-12-24-a2373-table-codes-design.md), "The pull requests it would take", item 2.
**The owner approved the drawings** on 24 December 2026, 16:11: "Yes, one choice for all (Recommended)". The watcher, the same minute: "build it once lane P's three polish points are in. Page stays hidden until guests can order." They are in (a52981ecca).
"Main" is `d3e71ceb27`. "K59" is A2359's branch `feat/k-a2359-table-payment` at `acb3193119`, and "K60" is A2360's, `feat/k-a2360-table-approval`, at `aaeb57c337`. Both exist only on this Mac. "The old window" is `table-codes-dialog.ts` with `table-codes-replace.ts`. **Everything about code below is read, unless it says "run".** No product code or test was run. **Words:** a "zone" is a room; "the box" is the Waitron machine.

## 1. Can it be built now?
**Yes, the first half. It needs nothing from another lane, and it lands hidden.** The second half waits for A2359, A2360 and A2376.

| | First pull request, now | Second pull request, waits |
| --- | --- | --- |
| What it has | The page, a zone's window with **Off** and **Once a waiter seats them**, printing, replacing, "To print the codes", the row on Ways to order. The old window is deleted | **On their own**, the device that accepts orders, and the **In every zone** card (phone payment and the two limits) |
| Waits for | Nothing | A2359, A2360 and A2376 on main |

**This is the smallest useful piece.** It does everything the old window did, so that window can go. Anything smaller leaves two screens for one job, or a page nobody can reach.
**Not in either:** a zone paid before the order is sent (A2375, lane I). Until then its row says **Paid before sending**, and its window has one sentence and **Change how Terrace is paid**, as design item 3 says. The drawings `needs-pay-zone` and `missing-zone`, and "Terrace will stop taking orders", come with A2375.
**Opening it to restaurants** is a later change (8b, with the guides). It also needs A2376 to end old phones' visits, and the alert and guest pages of A2359 and A2360.

**26 December, 06:05, watcher.** Before 8b enables phone ordering, land the separate A2360 change that tells the phone which bill received its accepted order. Only the phone holding that order’s key gets the bill identifier in the status reply.

## 2. What exists today
| The page needs | Main | K59 and K60 | Nowhere |
| --- | --- | --- | --- |
| Zones and their choice; saving Off and Once a waiter seats them | `GET`, `PUT /management-api/venue-service/table-ordering`. The save refuses any key but `mode` | The same, plus the device | |
| Saving On their own | The database allows it; the save refuses it | Refused too | A2376 |
| Device per zone | No | K60: `deviceId`, and `devices` as `{ id, name }` | The profile's name, which the drawings show |
| The two limits | No | K60: `GET`, `PUT /management-api/table-codes/approval`. The design says this is still needed; it has since been built | |
| Phone payment; is SumUp or email missing | No | K59: `GET`, `PUT /management-api/table-codes/payment` | |
| Codes of a zone; replacing all | `POST /management-api/zones/:id/table-codes`, `POST /management-api/table-codes/replace` | K59 adds `phonePayment` to the reply | Ending old visits: A2376 |
| Why there is no online address | Partly: `GET /management-api/cloud/customer-menu`, which the online menu page uses | No | See below |
| A zone's department, table count and floor plan | `GET /management-api/venue-service/floor-plan-sets` | | |
| Today's hours | `GET /management-api/venue-service/opening-hours/month` | | |

**The address read has two gaps.** It needs `menu.manage`, not `venue.configure`; a Manager has both, a custom role may not. And on a live box it answers `unavailable` both when the box never joined Cloud and when remote access is off (`cloud-client.ts:747`). So the first pull request says **Connect to Cloud** only when the answer is `disconnected`, and otherwise **Cloud services**. Both open the same page. A2376 closes the gaps.
**The old window** is on main since #6977. It is hidden only because nothing opens it, so deleting it first takes nothing from anybody.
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
| `tableLabels`, `printTableCodes`, `printEquipmentLabel` | Kept; the second takes several zones at once |
| `panelReadFailure` (Units uses it) | One panel for two reads on Ways to order |
| `zoneOwnHours`, `joinPlacedRanges`, `formatTimeRange` | Today's hours, less a zone's closures |
| `layoutPath` (`floor-plans-screen.ts:81`), the zone address in `departments-list.ts:49` | Links to a zone's floor plan and settings. Both move to one small file, and the first is told where Back goes: today it always goes to Floor plans |
| `signInInPlace`, with the choice carried across as `booking-payment-actions.ts` does | When the person may not open Cloud, card providers or Email, or loses the right to save while the page is open |
| `cloud.connect`, `nav.cloud`, `collection.active`, `action.*`, `printers.venue_stale`, `printers.delete_irreversible` | Words as they are |

**Current design:** the A2373 design and its drawings in `~/waitron-campaign/receipts/a2373/draw/`, approved 24 December 2026, 16:11; the printed label, `s1` 1, 22 December. Set aside: `d2`.
**Pieces used:** `wt-data-table` with its phone row and no column choice (the approved drawings show none), `rowLinkColumn`, `wt-dialog`, `wt-modal`, `wt-form-actions`, `wt-segmented-control`, `wt-combobox`, `togglePill` (pale `derived` look), `wt-button`, `FirstListRead`, `emptyReadMessage`; in the second, `wt-switch`, `wt-number-stepper`, `wt-price-input`. **New shared pieces:** none.

## 5. What the page assumes from A2359, A2360 and A2376 (second pull request)
1. `GET …/table-ordering`: each zone has `mode`, `deviceId` (or null) and `devices: { id, name, profile }[]`. **`profile`, the device profile's name, is missing from K60. Please add it.**
2. `PUT …/table-ordering/:zoneId`: `{ mode, deviceId? }`, answers 204. No `deviceId` keeps the saved one, null means Any till, and an unsuitable one is refused with `management.request_invalid`, field `deviceId`. K60 does this. A2376 lets `mode` be `on_their_own`.
3. `GET`, `PUT …/table-codes/approval`: `{ dishes, cents, revision }`. K60 does this.
4. `GET`, `PUT …/table-codes/payment`: `{ phonePayment, revision, card, email }`, refusing `payment.not_offered`. K59 does this. A2376 adds `address`: `ready`, `disconnected` or `not_ready`, true on a live box and readable with `venue.configure`.
5. The codes reply says `phonePayment` (K59).

A stale `revision` is refused with `settings.out_of_date`, as in Collection.
**A2359 should drop its changes to the six files under `packages/venue-service/src/dashboard/`.** The first pull request deletes two of them. The second takes two of K59's phrases: `table_codes.payment` goes to the Dashboard's word file, because the page draws it, and `table_codes.order_pay` to venue-service, because the label does. K59's box and guest parts stay.

## 6. The words
**Where they live:** the page is in the Dashboard app, so the words it draws are too, in `table-codes.ts` and `table-codes-gl.ts` under `apps/dashboard/src/i18n/strings/`. Five of the old window's phrases move there: the title, "Guests can order", Off, "Print codes…" and "The public address is not ready." Only two stay in venue-service: "Order from your phone", for the label, and the refusal in the zone settings. The old window's other phrases go. No key may be in both places, because at sign-in venue-service's words replace the Dashboard's.
Catalan and Galician are mine and need checking; Valencian differs only where shown.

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
Command: `pnpm --filter <package> exec vitest run <file> --maxWorkers=2 --reporter=default`, one at a time. See each test fail, then write the code. A test in a new file first fails because the file it loads does not exist, which proves nothing: add the empty element or function, then see each test fail on its own check. No server file changes.

**Task 1. Clear the ground (`@waitron/venue-service`, and the Dashboard's word files).** Delete the old window, its tests and its unused words, and move the kept words (section 6). Move the two links of section 4 to a new `zone-paths.ts`; `floor-plans-screen.ts` has 998 of its 1,000 lines, so nothing may be added there. `printTableCodes` takes several zones, each with all its tables or some named ones, and answers `printed`, `no_address` or `no_tables` instead of a sentence. It asks the box for every zone first, and prints only when all have answered with an address and there is at least one label.
- `zone-paths.test.ts`: "a floor plan link goes back to the page that opened it".
- `table-codes.test.ts`: "prints two zones as one sheet, in number order"; "prints nothing when the second of two zones fails"; "prints nothing when one zone has no address"; "never calls the printer with no labels". "Prints the selected area's current codes each time" stays.

**Task 2. The data (`@waitron/venue-service`, `@waitron/dashboard-kit`).** `TableCodesProvider` in `contract.ts`: watch, save a zone, read codes for some zones, print, replace. Built in a new `src/dashboard/table-codes.ts` from main's four reads in section 2, with the names of the tables it follows in `live-queries.ts`. Each zone carries its two links; the floor plan link uses the department's default floor plan set. `contract.ts` declares the address as `ready`, `disconnected`, `not_ready` or `unknown`, because venue-service cannot import the Dashboard's own type. If the address read fails or is refused, it is `unknown`: the page works and offers printing, and the codes reply says whether there is an address.
- New `table-codes-provider.test.ts`: "joins each zone with its tables, department, today's hours and default floor plan"; "still lists the zones when the address may not be read".

**Task 3. The page's address and the switch (`@waitron/dashboard`).** `zone` added to the Ways to order address in `navigation.ts`; the shell opens a new `screens/table-codes-page.ts`, so far only a title and the link above it, and hands it the sign-in. The link above the title and **Ways to order** in the sidebar clear both `way` and `zone`; today the sidebar would keep `way` and leave the person on this page. `dashboard-app.ts` has 3,982 of its 4,000 lines: put `collection` and `tableCodes` in one field, and never raise the cap.
- `dashboard-app.search-modules.test.ts`: "keeps table codes out of navigation and direct links before they open", also with Collection open. It passes at first, so turn the switch on by hand once and see it fail. "Opens the page from its address with edit rights only." "Leaves neither the page nor the zone in the address", by the link above the title and by the sidebar, from `/ways-to-order/way/tables/zone/<id>` while the zones are still loading, so before a window covers both.

**Task 4. The page.** The zones, the buttons, and the page's words. The zones table has no column choice, so it joins the exceptions in `scripts/dashboard-table-customisation.test.ts` as "nothing to offer". **No tables** replaces only Off. A zone that is on keeps its choice and its own window even with no planned tables, because tables added just for today have working codes. This is narrower than the design's text, which sends every zone without tables to its floor plan. An address naming a deleted zone shows the page, without the zone in the address.
- `table-codes-page.test.ts`: Off, On, Paid before sending, No tables (links to its floor plan, and Back returns here), On with no planned tables (opens its window), and Needs Cloud with the choice in small grey; Print codes… and Replace all codes… only as the design's table says; loading, Try again, and no zones at all ("No zones yet." above the button **Departments and zones**); a deleted zone's address; no key shared with venue-service's words.

**Task 5. A zone's window.** New `screens/table-codes-zone-dialog.ts`, address `/ways-to-order/way/tables/zone/<id>`. Closing it clears `zone` only, so the person stays on the page. "Codes on these tables only open the menu." shows whenever Off is chosen, also in a zone that is already off.
- `table-codes-page.test.ts`: saving sends one `{ "mode": "once_seated" }` for that zone only; Save is grey until something changes; a refusal is red above the buttons with the choice kept; Back closes it; the keyboard returns to the row. The sentence about codes shows for Off, chosen now or before, and goes with Once a waiter seats them. A zone paid first shows one sentence, Back, and a teal button to its settings, and saves nothing. "Keeps the choice and offers the sign-in when the right to save is lost": the box answers 403, the red line shows with **Sign in for this action**, and after the sign-in the window is there with the choice still unsaved. The sign-in window for `venue.configure` says only "Signing in changes the dashboard account."; Delete a menu can ask for the same right and gets the same sentence.
- `table-codes-page.unsaved.test.ts`: Escape and the browser's Back both ask; Keep keeps the choice and the address; Cancel saves nothing.

**Task 6. Printing.** New `screens/table-codes-print-dialog.ts`. It opens on the zone saved last in this visit if that zone is still on, otherwise All zones, or the zone itself when only one is on, and offers only zones that are on. It reads the codes when it opens, to list and count the tables: grey shapes stand where one zone's tables will be, All zones shows only the shared slow notice after 5 seconds, and a failed read shows Try again. **Pressing Print asks the box again for every chosen zone**, because the codes may have been replaced on another screen. If any answer fails or has no address, nothing prints, and the red line shows with the choices kept. With nothing to print, it says **No tables** and the button is grey, without a number. A named table that is gone is left out, and the list is brought up to date. It stays open after printing, as the old window did.
- `table-codes-print-dialog.test.ts`: All zones asks once per zone that is on, and never for one that is off; a zone just turned Off opens on All zones; one table alone gives "Print 1 code"; letting go of the last returns to All; no address shows the existing red sentence; no tables gives a grey button; a failed first read. When printing answers that nothing was printed, the red line shows and the choices are kept (that nothing prints is task 1's test). "Prints the new codes when they change between opening and printing."

**Task 7. Replacing.** New `screens/table-codes-replace-dialog.ts`. After replacing, the Print window opens on All zones, or on the only zone that is on.
- `table-codes-replace-dialog.test.ts`: Cancel sends nothing; the red button sends once; a failure stays open with a red line.

**Task 8. The row on Ways to order.** `ways-to-order.ts` draws plain rows, so it holds both kinds. The table codes row: the zones that are on; "The table's menu"; today's hours, or "Opening hours" if the zones differ; "At the end"; and On, Off or Needs Cloud with the hollow dot. Two reads feed the list, which keeps its grey shapes until both have answered or failed. When one fails, the other's row stays usable and one panel under the heading names what failed, as on Units; when everything shown has failed, the panel is the table's own, as today. It says "Can't reach the box." if either read could not reach it. Try again repeats every failed read.
- `ways-to-order.test.ts`: both rows, in the drawing's order; only one when only one is available. "Keeps the row that loaded and names the read that failed", each way round. "Shows one panel when both fail, and Try again repeats both."

**Task 9. Words and pictures.** Check the five languages; `table-codes-page.a11y.test.ts` for every state in both themes; pictures at 390 and 1280 beside the drawings.
Root guards: `staff-catalogues`, `english-only`, `product-file-size`, `live-subscriptions`, `shared-ui-users`, `shared-refusal-lines`, `dashboard-table-customisation` and `no-hardcoded-chrome-views`, all in `scripts/`. Then `/finish-branch`, and lane P.

## 8. Old tests, and where each behaviour is checked now
| Old test | What it protected | Now |
| --- | --- | --- |
| `table-codes-dialog.unsaved.test.ts`, first | Escape asks; Save grey until a change; the keyboard goes back. Prints the chosen zone; busy while it does; "address is not ready" | Task 5. Task 6 |
| | "No tables in this area" after pressing Print | The row says No tables if the zone is off; the Print window says it if the zone is on, with a grey button (tasks 4 and 6) |
| | After one of two saves fails, only the other is sent again | Gone: a window saves one zone. It returns in task 11 for the card |
| | A Print button on a zone that is off; two sentences | Dropped: the owner's complaint, and the design |
| same file, second; `table-codes-replace.test.ts`, both | Loading, Try again, empty list. Stop sends nothing; one send; a failure stays open | Task 4. Task 7 |
| `table-codes.test.ts`, first two | Requests, links, label language, number order | Kept |
| same file, third | Printing asks for the codes each time; an empty sheet does not print | Kept, but the answer is `no_tables`, not a sentence (task 1). Task 6 checks both again in the window |
| `ways-to-order.test.ts`, "keeps the last row under a failed refresh…" | The row stays | Kept, but it reads the table's data: check the row's text instead |

`management-api.floor-plan-sets.test.ts`, `zone-edit-dialog-policy.test.ts` and the zone save's route tests are not touched.

## 9. Tasks: second pull request

**26 December, A2376:** Check that a saved `on_their_own` zone shows **On their own** in the row and selects it in the window. The hidden first part shows **Once a waiter seats them** in the row and selects neither option.

It starts only when section 5 is on main. Read those routes again first.
**Task 10. Device and On their own.** The field starts on the device the other zones use, if they all use one and it is offered here; otherwise on the only device there is; otherwise empty and required. Off keeps the saved device by not sending it. The box cannot tell "never chosen" from "Any till" in a zone that is off, so that zone starts by the same rule.
- Zone window tests: each starting choice, `null` for Any till, the empty field's error, and a deleted device shown as Any till. Each fails: no field.

**Task 11. In every zone.** One Save, two routes. Send only what changed; if the second fails, keep it and send only that again. Someone else's change: read again, keep this person's edits, and show the existing "These settings changed elsewhere." Turning phone payment off shows the sentence about printed codes. With SumUp or email missing, their buttons replace the switch.
- `table-codes-page.test.ts`: each of these; €400.00 becomes 40000 cents; 0 and 1.5 dishes are refused. Each fails: no card. The unsaved test gains the card.

**Task 12. The label's line and the address.** "Order and pay from your phone" follows the codes reply, never an unsaved switch. The address comes from the payment read. `table-codes.test.ts` fails with the old line.

## 10. For the pull request texts
- **`DESIGN.md` is lane P's.** Copy the lines under "Design rule changes lane P asks for" in the design into the second pull request. The first copies only the Ways to order line, and says that the **Table QR codes** entry still describes the deleted window.
- **No guide change:** nobody can see the page. **`docs/backlog.md`:** a docs-only commit after landing, because several lanes edit that entry.

## 11. What is not proven
- Run: `git grep` and line counts, and trial merges of K59 and K60 with an earlier main. Both conflict, so their final code may differ from section 5. The plan's reader also ran three things: an empty sheet through today's printing code (a blank page prints), clearing only `way` (the zone stays in the address), and the Dashboard's `t` on an old window's word (it does not type-check).
- Sizes are estimates: nothing was prototyped.
- The live-box address answer is read from `cloud-client.ts` and its test, not tried.
- "Today" on the list shows a zone's opening hours, not whether its menu is published.
- **The table count comes from the zone's floor plan, not from what is printed.** A zone that is off, with only tables added for today, says No tables. A table new on the plan is counted at once, but is printed only after the floor resets (`management-api.floor-plan-sets.test.ts`); the design says it is printed before. The exception is a zone's first floor plan, which is put on the floor as it is saved (`floor-plan.ts`, `firstSaveReset`). The Print window lists what the box sends, not this count.
- That the choice survives the sign-in is read from `booking-payment-actions.ts`, not tried on this page.
- No real paper was printed.

## 12. Size
First: about 1,050 lines added, some 170 of them words, and about 400 removed. Second: about 380 added. The light review path fits both: no server, database, permission, sale or fiscal file changes.

### Land-check for the first page

Land-check:
product: 800-1200
tests: 700-1150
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
- scripts/dashboard-table-customisation.test.ts
- packages/venue-service/src/dashboard/client.ts
- packages/venue-service/src/dashboard/departments-list.ts
- packages/venue-service/src/dashboard/floor-plans-screen.ts
- packages/venue-service/src/dashboard/index*.ts
- packages/venue-service/src/dashboard/live-queries*.ts
- packages/venue-service/src/dashboard/strings.ts
- packages/venue-service/src/dashboard/table-codes*.ts
- packages/venue-service/src/dashboard/zone-paths*.ts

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

## 13. Decided, and for lane P
**The watcher, 24 December, 16:40:** two pull requests, yes. Lane P reads the first page without its card and device field, and the whole page after the second. Lane K is told what section 5 needs; if its items move to a Claude lane, whoever finishes A2359, A2360 and A2376 needs it.

**For lane P:**
- Two sentences are not in the approved design (marked in section 6). Reword them if you like.
- On Ways to order, Spanish «Activada» stands beside «Códigos QR de las mesas», as in the approved drawing. Should it agree («Activados»)? The word is shared with Collection («Recogida»).
- A zone that is on but has no planned tables keeps its window (task 4).

**Cleared by the watcher, 24 December, 17:11,** with three edits, which are in.

The landing gate lands both, after lane P passes them. No file matches `fiscal-paths.txt`.
