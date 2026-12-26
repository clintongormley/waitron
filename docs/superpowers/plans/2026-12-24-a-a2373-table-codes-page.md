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

**The address read has two gaps.** It needs `menu.manage`, not `venue.configure`; a Manager has both, a custom role may not. And on a live box it answers `unavailable` both when the box never joined Cloud and when remote access is off (`cloud-client.ts:747`). So the first pull request says **Connect to Cloud** only when the answer is `disconnected`, and otherwise **Cloud services**. Both open the same page. A2376 closes the gaps. **Closed, 26 December:** main has read `GET /management-api/table-codes/address` since #7252, with `venue.configure` alone.
**The old window** is on main since #6977. It is hidden only because nothing opens it, so deleting it first takes nothing from anybody.
**Ways to order is hidden too.** `available: false` in `packages/venue-service/src/dashboard/collection.ts` keeps it out of the sidebar and out of direct links.

## 3. How the page stays hidden
A new `tableCodes` entry beside `collection` in what venue-service gives the Dashboard, with **its own `available: false`**. Collection may open first, and must not open this page with it. Ways to order shows if either is available, with only the rows that are. While `tableCodes` is off, `/ways-to-order/way/tables` never shows the page. Tests switch it on, as Collection's do. It needs `venue.configure`: a supervisor, who may only look, sees Collection alone.
**Before phone ordering is opened to anyone (the watcher, 26 December, 06:11),** lane K's small change must also land, in which the accepted order tells the guest's own phone which bill is theirs. Do not turn `available` on without it.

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
**Pieces used:** `wt-data-table` with its phone row and no column choice (the approved drawings show none), `rowLinkColumn`, `wt-dialog`, `wt-modal`, `wt-form-actions`, `wt-segmented-control`, `wt-combobox`, `togglePill` (pale `derived` look), `wt-button`, `FirstListRead`, `emptyReadMessage`; in the second, `wt-switch`, `wt-number-stepper`, `priceField`. **New shared pieces:** none.

## 5. What the page assumes from A2359, A2360 and A2376 (second pull request)
1. `GET …/table-ordering`: each zone has `mode`, `deviceId` (or null) and `devices: { id, name, profile }[]`. `profile` is the device profile's name. Main does this.
2. `PUT …/table-ordering/:zoneId`: `{ mode, deviceId? }`, answers 204. No `deviceId` keeps the saved one, null means Any till, and an unsuitable one is refused with `management.request_invalid`, field `deviceId`. Main does this. A2376 lets `mode` be `on_their_own`.
3. `GET`, `PUT …/table-codes/approval`: `{ dishes, cents, revision }`. Main does this.
4. `GET`, `PUT …/table-codes/payment`: `{ phonePayment, revision, card, email }`, refusing `payment.not_offered`. Main does this. Whether there is an online address has its own read (section 2), not this one.
5. The codes reply says `phonePayment`. Main does this. _26 December 2026: gone since pull request 2c (section 15)._

A stale `revision` is refused with `settings.out_of_date`, as in Collection.
**A2359 should drop its changes to the six files under `packages/venue-service/src/dashboard/`.** The first pull request deletes two of them. 2b adds two phrases K59 had there: `table_codes.phone_payment` in the Dashboard's word file, because the page draws it, and `table_codes.order_pay` in venue-service, because the label does.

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

_26 December 2026: "To print the codes" is now "To let guests order" (Para que los clientes puedan pedir; Perquè els clients puguin demanar, Valencian puguen; Para que os clientes poidan pedir). Section 15 replaces the three Replace rows._

**Second pull request**

| English | Spanish | Catalan (Valencian) | Galician |
| --- | --- | --- | --- |
| On their own / Orders to accept | Por su cuenta / Pedidos por aceptar | Pel seu compte / Comandes per acceptar | Pola súa conta / Pedidos por aceptar |
| First orders are accepted on | Los primeros pedidos se aceptan en | Les primeres comandes s’accepten a | Os primeiros pedidos acéptanse en |
| Very large orders are accepted on | Los pedidos muy grandes se aceptan en | Les comandes molt grans s’accepten a | Os pedidos moi grandes acéptanse en |
| Any till, alert after 90 seconds | Cualquier caja, aviso a los 90 s | Qualsevol caixa, avís als 90 s | Calquera TPV, aviso aos 90 s |
| Choose where orders are accepted. (new, not in the design) | Elige dónde se aceptan los pedidos. | Tria on s’accepten les comandes. | Escolle onde se aceptan os pedidos. |
| In every zone | En todas las zonas | A totes les zones | En todas as zonas |
| Guests can pay from their phones | Los clientes pueden pagar desde el móvil | Els clients poden pagar des del mòbil | Os clientes poden pagar desde o móbil |
| To let guests pay from their phones | Para que los clientes paguen desde el móvil | Perquè els clients paguin des del mòbil (paguen) | Para que os clientes paguen desde o móbil |
| Set up email | Configurar el correo | Configura el correu | Configura o correo |
| If a table passes either limit in 10 minutes, a waiter accepts the order first | Si una mesa supera uno de estos límites en 10 minutos, un camarero acepta antes el pedido | Si una taula supera un d’aquests límits en 10 minuts, un cambrer accepta abans la comanda (d’estos) | Se unha mesa supera un destes límites en 10 minutos, un camareiro acepta antes o pedido |
| Dishes and drinks / Amount | Platos y bebidas / Importe | Plats i begudes / Import | Pratos e bebidas / Importe |
| Enter an amount above 0 with up to two decimals. (new, not in the design) | Introduce un importe mayor que 0 con un máximo de dos decimales. | Escriu un import superior a 0 amb un màxim de dos decimals. | Escribe un importe maior ca 0 cun máximo de dous decimais. |
| Phone payment is unavailable. (in `codes.ts`; the switch's words, not the guest page's) | El pago desde el móvil no está disponible. | El pagament des del mòbil no està disponible. | O pagamento desde o móbil non está dispoñible. |
| These settings could not be loaded. (the card, new, not in the design) | No se ha podido cargar esta configuración. | No s’han pogut carregar aquests paràmetres. (estos) | Non se puido cargar esta configuración. |
| Order and pay from your phone (the label, in venue-service's `strings.ts`; task 12) | Pide y paga desde tu móvil | Demana i paga des del mòbil | Pide e paga desde o móbil |
| Codes already printed say “Order and pay from your phone”. (task 12) | Los códigos ya impresos dicen «Pide y paga desde tu móvil». | Els codis ja impresos diuen «Demana i paga des del mòbil». | Os códigos xa impresos din «Pide e paga desde o móbil». |

The first five rows are built (2a). **In every zone** and all below it are 2b's.

The Galician Any till was cut short in the closed field at 390, so it says «punto», not «punto de venda».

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

_26 December 2026: replaced by section 15; the window is now `table-codes-paper-dialog.ts`._

**Task 8. The row on Ways to order.** `ways-to-order.ts` draws plain rows, so it holds both kinds. The table codes row: the zones that are on; "The table's menu"; today's hours, or "Opening hours" if the zones differ; "At the end"; and On, Off or Needs Cloud with the hollow dot. Two reads feed the list, which keeps its grey shapes until both have answered or failed. When one fails, the other's row stays usable and one panel under the heading names what failed, as on Units; when everything shown has failed, the panel is the table's own, as today. It says "Can't reach the box." if either read could not reach it. Try again repeats every failed read.
- `ways-to-order.test.ts`: both rows, in the drawing's order; only one when only one is available. "Keeps the row that loaded and names the read that failed", each way round. "Shows one panel when both fail, and Try again repeats both."

**Task 9. Words and pictures.** Check the five languages; `table-codes-page.a11y.test.ts` for every state in both themes; pictures at 390 and 1280 beside the drawings.
Root guards: `staff-catalogues`, `english-only`, `product-file-size`, `live-subscriptions`, `shared-ui-users`, `shared-refusal-lines`, `dashboard-table-customisation` and `no-hardcoded-chrome-views`, all in `scripts/`. Then `/finish-branch`, and lane P.

## 8. Old tests, and where each behaviour is checked now
| Old test | What it protected | Now |
| --- | --- | --- |
| `table-codes-dialog.unsaved.test.ts`, first | Escape asks; Save grey until a change; the keyboard goes back. Prints the chosen zone; busy while it does; "address is not ready" | Task 5. Task 6 |
| | "No tables in this area" after pressing Print | The row says No tables if the zone is off; the Print window says it if the zone is on, with a grey button (tasks 4 and 6) |
| | After one of two saves fails, only the other is sent again | Gone: a window saves one zone. It returns in task 15b for the card (2b) |
| | A Print button on a zone that is off; two sentences | Dropped: the owner's complaint, and the design |
| same file, second; `table-codes-replace.test.ts`, both | Loading, Try again, empty list. Stop sends nothing; one send; a failure stays open | Task 4. Task 7 |
| `table-codes.test.ts`, first two | Requests, links, label language, number order | Kept |
| same file, third | Printing asks for the codes each time; an empty sheet does not print | Kept, but the answer is `no_tables`, not a sentence (task 1). Task 6 checks both again in the window |
| `ways-to-order.test.ts`, "keeps the last row under a failed refresh…" | The row stays | Kept, but it reads the table's data: check the row's text instead |

`management-api.floor-plan-sets.test.ts`, `zone-edit-dialog-policy.test.ts` and the zone save's route tests are not touched.

## 9. Tasks: second pull request

**26 December: the second pull request is now two. Section 14 is the plan for 2a.** This section is now the plan for 2b.

### Pull request 2b: the "In every zone" card and the label
It starts when 2a (#7295) is on main, and is written against it. The two routes below are on main (#7255, `b7f22ad2e2`). The page stays hidden. Until 2b lands, the box applies its own start values, 40 dishes and €400. **Code facts are read, not run.**

**What the box gives** (`apps/server/src/management-floor-routes.ts`; both need `venue.configure`):

| | `/management-api/table-codes/approval` (208-237) | `/management-api/table-codes/payment` (239-282) |
| --- | --- | --- |
| `GET` | `{ dishes, cents, revision }` | `{ phonePayment, card, email, revision }`. `phonePayment` is the saved choice, even while `card` or `email` is false |
| `PUT` takes | The same three. Both limits whole and at least 1 | `{ phonePayment, revision }` |
| `PUT` answers | The new values and revision | All four again |
| Refuses | 409 `settings.out_of_date`; `management.request_invalid`, field `dishes`, `cents` or `revision` | 409 `settings.out_of_date`; 409 `payment.not_offered` when turning on without SumUp or email. Turning off is never refused for that |

- **The payment revision covers all payment settings.** Saving tips, or switching a card provider on or off, changes it too, so a clash there is not rare.
- **`card` is false for three reasons:** SumUp is not connected, SumUp is switched off, or the Payments module is off (`sumUpConnectedIn` in `outside-card.ts`).
- **Live names:** `settings.table_approval`, `settings.payments` and `settings.modules`. Nothing announces that SumUp was connected or that email was set up. The page sees those when it is opened, and once a minute while it stays open.
- The codes reply carries `phonePayment`, true only when it is saved on and both SumUp and email are there. With no online address the reply has no such field. _26 December 2026: gone since pull request 2c (section 15)._

**Reuse search:** `git grep` in `apps`, `packages` and `scripts` for `settingsCard(`, `connectProviderButton`, `CARD_PROVIDERS_PATH`, `"/email"`, `takeHandOver`, `amountField(`, `priceField(`, `wholeWithin(`, `payments.sumup.connect_heading`, `typedMoney`, `settings.out_of_date`, `payment.not_offered`.

| Found | Use |
| --- | --- |
| `settingsCard` with its own Save (`venue-payments-panel.ts`: reading 103-168, Save 307-321) | Yes: the frame, the first read, Try again, and a newer value shown only while nothing is unsaved |
| `ways-to-order-dialog.ts`, `#invalid` and `#submit` | Yes: the number field, errors beside fields, and somebody else saving first. Not its own whole-number check: `wholeWithin` does that |
| `#openCloud` (`table-codes-page.ts:195-206`): sign in if needed, then open the page | Yes: given a path and the rights it needs, it serves Cloud, SumUp and Email |
| The zone window's choice carried through a sign-in (`table-codes-zone-dialog.ts`, `#takeCarried`, `#signIn`) | Yes, the same way |
| `CARD_PROVIDERS_PATH` (`modules-screen.ts:53`) and `/email` | Yes, as the two places the buttons lead |
| `typedMoney` (`packages/ui/src/bill-money/amount-field.ts`), `stringToCents`, `centsToDecimal` (`packages/shared/src/cents.ts`) | Yes. `typedMoney` accepts 0, so refuse it here |
| `connectProviderButton` (`card-provider-needed.ts`) | No: it says "Connect a card provider" and comes back to **Card readers** |
| `priceField` and `wholeWithin` (`apps/dashboard/src/widgets/form-fields.ts:138, 32`) | Yes: the Amount field, and the whole-number check for Dishes with `Number.MAX_SAFE_INTEGER` as its maximum |
| `payments.sumup.connect_heading` | Yes, for **Connect SumUp**, read as the page reads venue-service's words (`venueWord`). No new key |
| `amountField` (same file as `typedMoney`) | No: it is for payment entry and sets the amount at the right |

**Current design:** `on`, `missing`, `pay-off`, `no-cloud` and `first`, at 390 and 1280. **Pieces used:** `wt-switch`, `wt-number-stepper`, `priceField`, `wt-button`, `wt-form-actions`, `FirstListRead`, `dashboardReadNotice`, `PanelRetry`, `FormFeedback`, `draftScopeFor`, `saveActionState`. **New shared pieces:** none.
**Words as they are:** `backup.retention_invalid` for Dishes, `printers.venue_stale`, `action.save`, `action.decrease`, `action.increase`, `permission_sign_in.heading`, `payments.sumup.connect_heading`. The new ones are in section 6.

#### How the card behaves
1. **When it shows.** Between the zones and **Replace all codes…**, whenever a zone is on, also without Cloud. Both halves are read together, apart from the zones, so Ways to order never asks for them. A card whose read fails shows "These settings could not be loaded." and **Try again** in it, and the zones still work. When the box cannot be reached, by the zones, the card or both, the page shows one panel and its Try again repeats every failed read: in the table when the zones failed, otherwise under the page heading. What was typed in the card stays. If the last zone goes off elsewhere, the card stays while it holds unsaved changes.
2. **SumUp or email missing.** "To let guests pay from their phones" and the missing buttons, plain rather than teal, stand where the switch would be. **Connect SumUp** opens the list of card providers, where SumUp can be connected or switched on; **Set up email** opens **Email**. The browser's Back returns here.
3. **Without the right to open those pages,** the button first offers the same sign-in as **Connect to Cloud**: `hardware.manage` for SumUp, `person.manage` and then `system.manage` for Email, asking only for what is missing. Stopping it leaves the person on this page.
4. **On is saved, then SumUp or email goes.** The box keeps On. The buttons take the switch's place, and when both are back the switch shows On again. While the switch is away, Save covers the two limits only. `card` and `email` always follow the newest read, also while something is unsaved. Only the switch and the two limits wait. An answer with an older revision than the half already shown is ignored.
5. **The fields.** Dishes: a whole number of at least 1 (`wholeWithin`). Amount (`priceField`): above 0, up to two decimals. Each error is beside its field. `400` and `400.00` are the same amount, so Save stays grey. The two fields sit side by side at every width, 26rem at most for the pair: `calc(var(--wt-modal-compact-width) - 2 * var(--wt-space-4))`, because a style here may not say `rem`.
6. **One Save, two places.** Send only what changed: the limits first, then phone payment. Stop at the first refusal. A half that was saved is no longer unsaved, so the next Save sends only the other.
7. **Somebody else saved first, in either half.** Read both again, keep what this person changed, let the rest take the new values, and show "These settings changed elsewhere." above Save. Save can then be pressed again. There is no separate behaviour for one half.
8. **`payment.not_offered`.** Read again, so the missing button takes the switch's place, and show "Phone payment is unavailable." above Save. The change to the switch is dropped, so nothing is left unsaved: by point 6 the limits were saved first.
9. **The right to save is lost.** The red line and **Sign in for this action**, as in the zone's window. What the person changed is carried across, and taken back once the card has read its settings, or at once if the page was not redrawn. Nothing saves by itself.
10. **Leaving, or opening a zone, with unsaved changes** asks the usual question, because the shell asks for the whole screen. **Print codes…** prints what is saved.

#### Tasks
Commands and test-first rules as in section 7. One after another: each builds on the one before. `table-codes-limits-card.ts` is the only new product file.

**Task 11. The data (`dashboard-kit`, `venue-service`).** In `contract.ts`, `TableCodesProvider` gains `watchSettings(publish)`, `readSettings()`, `saveLimits({ dishes, cents, revision })` and `savePayment({ phonePayment, revision })`. The first two give `{ limits, payment }`; each save answers its own half. Fill them in `client.ts` and `dashboard/table-codes.ts`; both `GET`s are passive, like the address read. In `live-queries.ts`, a new `table-codes-settings` follows the three live names above. After a save, `watches.reread` with that document's name.
- `table-codes-provider.test.ts`: "reads both settings together, and reports a failed read"; "saves each half with its own revision". `live-queries.test.ts`: "refreshes the card when a limit, a payment setting or a module changes". All fail: no such call or query.
- The sample providers gain the four calls; without them the type check fails: `table-codes-page.test-helpers.ts:44`, `table-codes-page.test.ts:78` and `ways-to-order.test.ts:246`.

**Task 15a. The card with the two limits.** New `screens/table-codes-limits-card.ts`, drawn by `table-codes-page.ts`: points 1, 5 and 10, and 7 for the limits. Its words.
- New `table-codes-limits-card.test.ts`. Add the empty element first, so that each test fails on its own check: "saves €400.50 as 40050 cents with the revision, and a second Save sends the new one; Save stays grey for 400 instead of 400.00"; "refuses 0 and 1.5 dishes and an amount of 0 beside their fields, and sends nothing"; "keeps my change and shows the other new value when someone else saved first"; "takes a newer value when nothing is unsaved"; "shows Try again when it cannot be read".
- `table-codes-page.test.ts`: "shows the card only when a zone is on, also without Cloud". Fails: no card.
- `table-codes-page.unsaved.test.ts`: "asks before opening a zone while the limits are unsaved". Fails: the zone opens at once. Its sample provider gains `watchSettings`, and its zone starts on for this case.
- `dashboard-app.search-modules.test.ts`, `withZonesOn` (1323): it must now answer the two new reads, because its zones are on and so the card appears.

**Task 15b. Phone payment.** Points 2, 3, 4, 6 and 8. `#openCloud` takes a path and the rights it needs, and the page hands it to the card. `payment.not_offered` goes in `i18n/codes.ts`, in the switch's words, so not the guest page's (`packages/shared/src/i18n/guest-menu.ts:50`); today it would show only the general failure.
- `table-codes-limits-card.test.ts`: "offers only what is missing in the switch's place, and shows On again when it is back"; "sends only the half that changed, and after a refusal only the half that is left"; "puts the missing button in the switch's place when the box refuses, with the limits saved and Save grey". All fail: no switch.
- `table-codes-page.test.ts`: the existing "Connect to Cloud %s" cases (324-341) gain **Connect SumUp** and **Set up email**, each with its right and its page. Fail: no such button. The Cloud cases stay as they are.

**Task 15c. Sign-in, words and pictures.** Point 9. Check the five languages.
- `table-codes-limits-card.test.ts`: "keeps my changes through a sign-in, redrawn or not, and saves nothing by itself", with `lostRight` from the page's helper. Fails: no sign-in is offered.
- `dashboard-app.search-modules.test.ts`, in the real shell: "returns to the card with its changes after signing in". Fails: the saved values show. The case above uses a stand-in for the shell.
- `table-codes-page.a11y.test.ts`, both themes: the card, both buttons, both field errors, a refused save, a failed read.
- Pictures at 390 and 1280 beside the drawings, with Galician at 390, where the two field names are most likely to wrap.
- Root guards, all in `scripts/`: `staff-catalogues`, `english-only`, `product-file-size`, `live-subscriptions`, `live-today-wake`, `shared-ui-users`, `shared-refusal-lines`, `dashboard-form-refusal-wording`, `read-error-retry`, `read-state-pieces`, `native-form-fields`, `no-hardcoded-chrome-views`, `style-token-names`, `dashboard-table-customisation`. None should need a new exception.
- Correct the status line of the A2373 design and line 4 of the online ordering design. For the pull request text: `Design rule change:` the **Table QR codes** entry no longer says that the card is not built.

**Task 12. The label's line. Last, and in its own commit.** The owner has been asked whether the label should always say "Order from your phone", and has not answered. **A yes removes this commit and nothing else.** So everything that depends on the longer line is here:

_26 December 2026: taken out. The owner answered at 11:18, "Yes, Order from your phone (Recommended)": the label always says that and never mentions paying._

- `TableCodeSheet` in `client.ts` gains `phonePayment`, and `tableLabels` (`table-codes-print.ts:10`) uses the new `table_codes.order_pay` in `strings.ts` when it is true. It follows the codes reply, never the switch.
- Under the switch, while Off is chosen but not saved: "Codes already printed say “Order and pay from your phone”."
- `table-codes.test.ts`: "says Order and pay only when guests can pay from their phones". Fails: the short line. Its two typed samples (45 and 97) gain `phonePayment: false`, for the type check; their checks stay.
- `table-codes-limits-card.test.ts`: "says what printed codes promise while turning phone payment off". Fails: no such sentence. One more picture, beside `pay-off`.
- Line 264 of the online ordering design and the label's part of the status line change in this commit.

"Terrace will stop taking orders from phones." in that drawing is A2375's, not built here.

#### Known, and left as it is
- If somebody else turns the last zone off, the card stays while it holds unsaved changes. If saving them then needs a sign-in, the page is drawn again without the card. The changes come back if a zone is turned on again before the person leaves the page; otherwise they are lost. The card also goes, with the keyboard's place, as soon as what is typed equals the saved values.
- Signing in for **Set up email** as somebody who lacks a right asks again for the next one, then opens their first page. **Connect to Cloud** also opens the first page for somebody without its right.
- `hardware.manage` lets a person connect SumUp, but switching a provider back on needs `payments.providers.manage`. Without it the list shows no switch, as it does today.
- With the Payments module off, that list shows neither the module nor a switch for SumUp until the person picks **All categories**. Left as it is.
- A switched-off Payments module does not stop the live read: `boot.payments-off-alerts.test.ts:191` opens the live feed for `settings.modules` and `settings.payments` with Payments off.
- **Basque is not needed yet:** `staff-catalogues` on main has no Basque topic for these words, and venue-service has no Basque words. If one arrives before 2b lands, add them, marked for a speaker to check.
- **No guide names this page,** so no guide or guide test changes.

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
First: about 1,050 lines added, some 170 of them words, and about 400 removed. Second: about 380 added (26 December: now 2a, section 14, and 2b, planned as about 430, some 60 of them words, with about 420 of tests; the Land-check below was not raised to match what was built). The light review path fits both: no server, database, permission, sale or fiscal file changes.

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

Now 2b only: the card, with phone payment and the two limits, and the label's line. Without task 12, about 30 lines fewer of product and of tests. Section 14 has the block for 2a.

Land-check:
product: 600-700
tests: 550-650
files:
- apps/dashboard/src/dashboard-app.search-modules.test.ts
- apps/dashboard/src/i18n/codes.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/table-codes*.ts
- apps/dashboard/src/screens/table-codes-*
- apps/dashboard/src/screens/ways-to-order*.test.ts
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

## 14. Pull request 2a

Written 26 December 2026 against main at `d42780f764`. The watcher approved 2a as its own pull request the same day, 06:11; a fresh reader read this section and all its changes are in. **Code facts are read unless marked "run".** No product code was written.

### What a restaurant can do when it lands
Nothing yet: the page stays hidden (section 3, with its two conditions: `available: false`, and lane K's change first). Once it opens, a restaurant can also:
- let guests in a zone order **On their own**, without a waiter seating them;
- choose, for each zone, the till where first orders and very large orders wait to be accepted;
- print codes with lines to cut along, on A4.

The two limits cannot be changed yet: the box applies 40 dishes and €400.

**In 2b (section 9):** the **In every zone** card, with phone payment and the two limits, and "Order and pay from your phone" on the label.
**Waiting for the owner, not planned here:** design-pass points 4, 5, 8 and 9. **Orders to accept**, **To print the codes** and the label's line stay as approved, each as one phrase, so an answer changes only words. Points 1 and 2 are lane K's (A2417). _26 December 2026: the owner answered at 11:12 and 11:18; see section 15._

### What was found
| In the ask | On main |
| --- | --- |
| Save On their own | The box already accepts it (`operations-table-ordering.ts:58-87`). Missing in the Dashboard: the type (`contract.ts:229`), the choice (`table-codes-zone-dialog.ts:169-172`), and the row, which always writes "Once a waiter seats them" (`table-codes-page.ts:188, 224, 241`) |
| Devices for a zone | `GET …/table-ordering` gives `devices: { id, name }[]` and `deviceId` or null (`operations-table-ordering.ts:39-56`). They are active tills and handhelds that take orders and serve the zone. **No profile name.** The query already joins the profile, so it is about four lines |
| Save a device | `PUT …/table-ordering/:zoneId` takes `{ mode, deviceId? }`, answers 204. Left out keeps the saved one; null is Any till; an unsuitable one is `management.request_invalid`, field `deviceId`. A saved device that no longer suits reads as null |
| No online address for someone who may not edit menus | **Already fixed by #7252** (`dashboard/table-codes.ts:38-50`; route test `management-api.floor-plan-sets.test.ts:375`). Nothing to build |
| Print and Replace vanish after signing in | True. The shell redraws the page for the new account (`dashboard-app.ts:2172`), and what was open is kept only on the page (`table-codes-page.ts:150-157`). Print also reads its codes only once, when it appears (`table-codes-print-dialog.ts:69-73`) |
| Back to the zone's window after changing how it is paid | Not there: the zone editor always ends on Departments and zones (`venue-departments-shell.ts:536-549`) |
| The cutting line, as lane P drew it | Run, see task 18: drawn outside the edge, it leaves a stray line at the foot of a page |

**Files near their limit:** `dashboard-app.ts` 3,833 of 4,000 and `floor-plans-screen.ts` 995 of 1,000. Neither changes.

### Reuse search
`git grep` in `apps`, `packages`, `scripts` for `TableOrderingMode`, `table-ordering`, `takeHandOver`, `printEquipmentLabel`, `zonePath(`, `[?&]back=|closeLinkedPainter`, reading each find.

| Found | Use |
| --- | --- |
| The zone window's choice carried through a sign-in (`table-codes-zone-dialog.ts:18-24, 85-89, 121-127`) | Yes, the same way for Print and Replace |
| `closeLinkedPainter` (`opening-hours-paths.ts:86-102`): goes back to the page named in `?back=`, same site only | Yes, as it is, for a zone editor opened by a link |
| The floor plan editor's own way back (`apps/dashboard/src/screens/floor-plan-editor.ts:239, 733`) | No: it belongs to that editor |
| `phoneRowJoined`, `phoneRowLabelled` | Yes, for the grey line on a phone |
| `action.close` | Yes, as it is |

**Current design:** the A2373 design and its drawings in `~/waitron-campaign/receipts/a2373/draw/`, approved by the owner 24 December 2026, 16:11: `1280-on`, `390-on`, `1280-zone-window`, `390-zone-seated`, `390-device`, `1280-no-cloud`, `1280-zone-off`, `390-print`, `1280-replace`. The cutting line: lane P's `labels-cut.png`; points 3, 6, 7 and 10 passed to lane A by the watcher, 25 December, 23:22. Set aside: the card in those drawings, which is 2b.
**Pieces used:** `wt-combobox`, `wt-segmented-control`, `wt-data-table`, `wt-button`, `FormFeedback`, `saveActionState`, `draftScopeFor`. **New shared pieces:** none.

### Words
From section 6's second table: On their own / Orders to accept; First orders…; Very large orders…; Any till…; Choose where orders are accepted. The rest of that table is 2b's. Nothing else is new. They go in the Dashboard's `table-codes.ts` and `table-codes-gl.ts`.

### Tasks
Commands and test-first rules as in section 7. A new test must fail on its own check, not on a missing file. There is no task 15 here: it moved to 2b.

| Step | Tasks | Why |
| --- | --- | --- |
| 1 | 13 and 18, at the same time | No file in common |
| 2 | 14a, then 14b, then 16, one after another | All three change the page and its test |
| Beside step 2 | 17, any time after 13 | It shares two files with 13, none with 14a, 14b or 16 |
| 3 | 19 | Needs everything |

Tasks built at the same time each need their own worktree.

**Task 13. The data.** Add `profile` (the device profile's name) to each device in `orderTills` and `tableOrderingAreas`. In `contract.ts`: `on_their_own`; `devices` and `deviceId` on a zone; and `save(zoneId, mode, deviceId?)`. Fill them in `client.ts` and `dashboard/table-codes.ts`. In `live-queries.ts`, "table-codes" also follows `devices`, `device_profiles` and `device_approved_profiles`.
Files: `operations-table-ordering.ts`, `contract.ts`, and `client.ts`, `table-codes.ts`, `live-queries.ts` in `packages/venue-service/src/dashboard/`; the sample zones in the tests listed below.
- `routes.test.ts`, table ordering: "names each device's profile". Fails: no `profile`.
- `table-codes-provider.test.ts`: "gives each zone its devices and the one chosen"; "sends the device only when one is given, and null for Any till". Fail: the fields do not exist.

**Task 14a. The row and the three choices.** The row shows the zone's own choice. **Orders to accept** is a third column, there only when some zone is on: the device, Any till, or "—" for a zone that is off. On a phone it joins the grey line, as `390-on` shows. The window offers Off, On their own, Once a waiter seats them, in that order.
Files: `table-codes-page.ts`, `table-codes-zone-dialog.ts`, the two word files.
- `table-codes-page.test.ts`: "shows On their own in the row and selects it in the window" (fails: writes Once a waiter seats them); "names where orders are accepted, and only when a zone is on" (fails: no column).

**Task 14b. The device.** Either of the last two choices shows a required list of devices, each with its profile's name under it, and Any till last. Its label is **First orders are accepted on** for On their own, **Very large orders are accepted on** for Once a waiter seats them.
Where the list starts:
1. **A zone already on, with its saved choice selected:** what is saved; null is Any till. **With the other choice selected:** the saved device if there is one. With Any till saved, Once a waiter seats them keeps Any till, and On their own follows rule 2 and is otherwise empty. Going back to the saved choice brings back what was saved, so Save is grey again, unless the person has picked a device.
2. **A zone being turned on:** its kept device; otherwise the device used by all the other zones that are on, if offered here; otherwise the only device offered here.
3. **Still nothing:** Any till for Once a waiter seats them, if no other zone that is on has a device. Otherwise empty.

**On their own never starts on Any till unless that is what the zone has saved with it.** A device the person has picked stays when the choice changes. Off hides the list and sends no device. Empty on Save: "Choose where orders are accepted." beside the list; the same when the box refuses `deviceId`, with the pick cleared. The choice carried through a sign-in now includes the device.
Files: the same as 14a.
- `table-codes-page.test.ts`: "starts on…", one case for each start above; "changing a zone on Any till to On their own asks for a device"; "going back to the saved choice makes Save grey"; "asks for a device before saving On their own"; "saves null for Any till"; "saves Off without a device"; "marks the list when the box refuses the device"; "keeps the device through a sign-in". All fail: no list. "Going back…" can pass without one, so check in it that the saved device is shown.

**Task 16. Print and Replace.** Before the sign-in, hand over the zone and tables picked (`table-codes.print`), or that Replace was open (`table-codes.replace`); the redrawn page takes them and opens the same window. **The page takes them only once its zones have loaded:** opened earlier, Print asks for no zones, says **No tables** and stays so (run by the reader). Print is given the tables before its first read. If the sign-in did not redraw the page, the open window takes them back itself, as the zone's window does (`table-codes-zone-dialog.ts:126`), so that they are not left for a later redraw. Nothing prints and nothing is replaced until the person presses again. Set `this.zoneGone = false` in `#openPrint` and `#openReplace`. After something has printed, the way out says **Close** until the window is shut; before that, **Cancel**.
Files: `table-codes-page.ts`, `table-codes-print-dialog.ts`, `table-codes-replace-dialog.ts`.
- `table-codes-print-dialog.test.ts`: "keeps the zone and tables when the sign-in redraws the page"; "keeps them when the page is not redrawn, and leaves nothing for later"; "says Close once something has printed" (fails: Cancel). `table-codes-replace-dialog.test.ts`: "opens again after the sign-in and replaces nothing by itself". The page helper needs a sign-in that redraws the page, as `saveRight(replaced)` does in `table-codes-page.test.ts`, and **must send the zones late**: `openPaper` sends them at once and would hide the fault above.
- `table-codes-page.test.ts`: "forgets the deleted zone when Print or Replace opens".
- `dashboard-app.search-modules.test.ts`, in the real shell: "returns to Print with its tables after signing in". Fails: no window. The others use a stand-in for the shell.

**Task 17. Back to the zone's window.** `zonePath` takes an optional `back`; this page passes `/ways-to-order/way/tables/zone/<id>`. In `venue-departments-shell.ts`, `#closeEditor` calls `closeLinkedPainter` after Save or Cancel when the address names a way back **and `#history.owns(this.departmentId)` is false**. When the editor ends on the list instead, as when the zone was deleted meanwhile, take `back` out of the address. Otherwise it stays there, and the next editor opened from the list goes back one step instead of two and does not close (run by the reader). The guard against closing twice (`#closeTraversal`) covers only an editor opened from the list today; make it cover this way too, or a second close goes back two pages. Links without `back` end where they do today.
Files: `zone-paths.ts`, `table-codes.ts`, `venue-departments-shell.ts`.
- `table-codes-provider.test.ts`: "the zone's settings link names the way back" (`zone-paths.ts` has no test file of its own). `venue-departments-shell.test.ts`: "Save returns to the page that opened the zone", "Cancel returns too", "closing twice goes back once", "after the linked zone is deleted, another editor closes to the list", "a link with no way back still ends on Departments and zones". The last passes today and must keep passing.

**Task 18. The printed sheet.** In `packages/ui/src/print-label.ts`, **only when it is given a list of labels**: A4 paper; two equal columns in a grid, so labels in a row are equally tall; and a thin line just inside each label's edge, coloured from `--wt-color-field-line`. The print window knows only the values copied into it (`print-label.ts:44-55`), and without this one no line is drawn (run by the reader): copy it from `WAITRON_DEFAULTS.light`, so it is the same whatever theme the person uses.
**Equipment labels do not change.** Only `table-codes-print.ts:43` passes a list. Equipment, menu, switch and box labels (`equipment-qr-label.ts:96`, `menu-online-save.ts:799`, `switch-label.ts:90`, `box-label.ts:91`) pass one label, which takes the other branch. The test checks that branch, and one equipment label is printed to PDF before and after and compared by eye.
**Run, in headless Chromium with the landed styles, eight labels:**
- without a page rule, Letter paper stayed Letter; with it, the sheet was A4;
- the line drawn outside the edge, as in lane P's drawing, left a stray line at the foot of page 1. Drawn inside, it did not;
- in today's layout a long table name made its label taller than its neighbour, so the cutting lines did not meet. In the grid they did. That sheet also put six labels on page 1, where today's layout put four.

Styles tried: `@page{size:A4}body{display:grid;grid-template-columns:48% 48%;justify-content:center}section{width:auto;outline:1px solid …;outline-offset:-1px}`.
Files: `print-label.ts`; its paragraph in `docs/developers/design-system.md`.
- `print-label.test.ts`: "draws a cutting line round each label of an A4 sheet", which reads the drawn line's style, not the style text; "leaves a single label without a line or a paper size". The second passes at first: apply the sheet's styles to every label by hand once, and see it fail.

**Task 19. Words and pictures.** Check the five languages. `table-codes-page.a11y.test.ts` gains the device list and its error, in both themes. Pictures at 390 and 1280 beside the drawings; look at the Galician Any till at 390. Root guards: section 7's list, with `live-today-wake`, `native-form-fields` and `style-token-names`. Then `/finish-branch`, and lane P.

### Tests that change
- `table-codes-page.test.ts`: the choices offered, the phone line, and the saved call, which gains the device. `table-codes-page.test-helpers.ts`: zones gain `devices` and `deviceId`.
- `table-codes-print-dialog.test.ts`, "prints every zone…": ends with Close.
- `table-codes-provider.test.ts`: the three `settingsHref` checks gain the way back (task 17), and the sample zones their devices.
- `dashboard-app.search-modules.test.ts`, "opens table codes from its row…": its sample zone gains the new fields. `routes.test.ts`, "keeps an optional order till…": each device gains its profile's name.
- `table-codes-print-dialog.test.ts` and `table-codes-replace-dialog.test.ts`, "offers the sign-in…": they now also check that nothing is left for a later redraw. Print's opens on Bar with table 2 picked.

### Changed by the review
- **The device list and somebody else's change.** While the window is open, a till saved elsewhere wins when the person changes the choice without having picked a device. The zone's saved choice is the one it had when the window opened. After a sign-in, a device the person had not picked is worked out again.
- **Print never widens what was picked.** When every picked table is gone, nothing is chosen. When the picked zone goes off, the list of zones is empty and Print codes is grey. After a sign-in, Print does not open again if its zone is off, or if no zone is on.
- **Tests that proved the same thing were merged**, so some names in the tasks above are gone: 987 added lines became 905, with the tests for the two points above.
- **Known and left as it is:** after a reload, going back from the zone's settings puts the zone's window in place of the editor, and one more Back shows that window again. The shared `closeLinkedPainter` does the same for the rota and opening hours.

### What is not proven
- No real paper was printed, and only Chromium was tried. Safari and Firefox may ignore the A4 rule.
- A sheet with one label puts it at the top left, with a complete line round it (run by the reader). Fine to cut.
- In a new tab there is no page to go back to, so task 17 opens the zone's window in place of the editor (run by the reader on a trial version, with Save, Cancel and Escape).
- Why today's layout put only four labels on that page was not looked into; it may be the long name.

### For the pull request text and lane P
- `Design rule change:` lines for `DESIGN.md`'s **Table QR codes** entry (3907-3942): it says On their own, the device and the card are not built. After 2a only the card is not.
- For lane P: where the device list starts (task 14b); the line drawn inside the edge and the equal heights.
- Starting on Any till, and the cutting line, came from the watcher and lane P. Do not call them the owner's decisions.

### Size
342 added product lines and 905 of tests, against an estimate of 290 and 330. The watcher allowed up to 1,000 lines of tests once the review found no more to merge (26 December, 07:42).
Light review path: one read-only field is added on the server; no database, permission, sale or fiscal file changes, and nothing matches `fiscal-paths.txt`.

### Land-check for the device and the printed sheet

Land-check:
product: 300-400
tests: 850-1000
files:
- apps/dashboard/src/dashboard-app.search-modules.test.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/table-codes*.ts
- apps/dashboard/src/screens/table-codes-*
- docs/developers/design-system.md
- docs/developers/shared-pieces.md
- docs/superpowers/*
- packages/dashboard-kit/src/contract.ts
- packages/ui/src/print-label*.ts
- packages/venue-service/src/operations-table-ordering.ts
- packages/venue-service/src/routes.test.ts
- packages/venue-service/src/dashboard/client.ts
- packages/venue-service/src/dashboard/live-queries*.ts
- packages/venue-service/src/dashboard/table-codes*.ts
- packages/venue-service/src/dashboard/venue-departments-shell*.ts
- packages/venue-service/src/dashboard/zone-paths*.ts

## 15. Pull request 2c: replace the codes of chosen tables

Written 26 December 2026 on top of 2b (#7307); it lands after it. Its first commit changes two wordings by the same owner's answers (11:18): "To let guests order", and "First orders" or "Very large orders" on a phone's row. **Code facts are read, not run.** Line numbers are at that commit.
Owner, 26 December 2026, 11:12: "Yes, choose the tables (Recommended)", to "May a restaurant replace the code of one table, instead of all of them at once?" The watcher: "Replace codes asks for the zone and the tables, All included, as drawn."

**What a restaurant can do when it lands.** Nothing yet: the page stays hidden (section 3). Once it opens: when somebody shares a photo of table 12's code, choose table 12, press **Replace 1 code**, and print one label. The other tables keep their paper, and their guests keep ordering. A whole zone, or every zone, is still possible.

### Reuse search
`grep` in `apps/*/src`, `packages/*/src`, `scripts` and `docs` for `replaceTableCodes`, `table-codes/replace`, `tableCodes(`, `order_code_generation`, `guestTableOrders`, `.pending`, `togglePill(`, `CARRIED_`, `table.not_found`, `Replace all codes`.

| Found | Use |
| --- | --- |
| Zone, tables, first read, count, refusal and sign-in in `table-codes-print-dialog.ts` | Yes: the same window serves both uses. It already tells "All" (`picked` is undefined) from "nothing picked" (`picked` is empty) |
| `table-codes-replace-dialog.ts` | Deleted. Its two sentences and red button move; the rest repeats the Print window |
| `tableCodes` (`guest-visit.ts:44`), and a code number for each table (`dining_tables.order_code_generation`) | Extended. An old visit already ends by its own scanned table's number (`resolveVisit`, `:180-182`), so visits need no new code |
| "That table no longer exists" (`table.not_found`), `printers.delete_irreversible`, `table_codes.zone`, `table_codes.all`, `table_codes.no_tables`, `table_codes.no_address`, `device_profiles.all_zones`, `floor_plan_editor.tables` | Yes, as they are |
| `releaseTableOrders` (`guest-approval.ts:41`) | No: it goes by the table the order waits at, and also reopens a declined table |

**Current design:** `en-light-390-replace`, `en-light-1280-replace` and `es-light-390-replace` in `~/waitron-campaign-p/designs/a2373/`, approved by the answer above. Set aside: `390-replace` and `1280-replace` in the 24 December drawings.
**Pieces used:** `wt-dialog`, `wt-combobox`, `togglePill`, `wt-form-actions`, `wt-button`, `FirstListRead`, `dashboardReadNotice`, `signInInPlace`. **New shared pieces:** none.

### Decisions
1. **What the box takes.** `POST /management-api/table-codes/replace` with `{ tables: [<id>, …] }`. **"All" is never sent:** the window sends the tables it showed, so the number on the button is what is replaced. Not a list, an empty list, or something in it that is not text: 400 `management.request_invalid`, field `tables`. An id the box does not have: 400 `table.not_found`, because only the body names it (the owner's status rule, `conventions-data.md`). The route runs in `runFloorPlanSave`, renamed `runBodyTables` because two routes now use it. A removed table the box still keeps is replaced like any other. It is one transaction, so a refusal replaces nothing. The codes reply gains each table's `id`.
2. **Which waiting orders end.** Those whose **phone scanned** a chosen table: `pending.visit.tableId`, not the row's `table_id`. The row holds the table the party sits at when the order is sent, which differs after guests move. Going by the row would end a good order at the new table, and leave one waiting that is refused when staff accept it.
3. **Joined tables.** Each has its own paper. Replacing table 2 of 1 + 2 ends phones that scanned 2; phones that scanned 1 carry on. To end both, choose both. As today, a phone with a dish on an open bill can still see and pay it.
4. **One window, two uses**, not a shared chooser in two windows. The zone, the picks, the read, the refusal and the sign-in all affect each other, so a separate chooser would have to pass each of them back and forth. The window gets `use: "print" | "replace"`, and is renamed `table-codes-paper-dialog` because it no longer only prints. The page draws a new one for each use (`keyed`), so Print never inherits Replace's choices.
5. **Nothing is chosen for the person.** Replace opens with the zone empty and **Replace codes** grey. With one zone in the list, it opens on that zone with no table picked. The drawing shows the state after choosing. It does not open on the first zone, or on the zone saved last: that would be a guess before something that cannot be undone. Letting go of the last table leaves none picked. Changing the zone clears the tables. Print starts as before; it too now remembers picked tables by id, so a pick follows its table if the name moves while the window is open. In Replace, **Zone** and **Tables** carry the red star (lane P, 26 December 2026; the owner's rule for required fields).
6. **Zones listed:** All zones, then every zone on the page, also those that are off or paid before sending. A zone without tables says **No tables**, with the button grey. **"All zones" now means every table the window lists.** Today it also covers tables already taken off the floor and the plan, and tables in zones that are not on this page, such as counter service. Their codes only open the menu. A zone that returns to table service is on the page again, with its old codes, and can be replaced then.
7. **No online address:** the button is not offered, as today. When the page does not know, the window says "The public address is not ready." and stays grey, as Print does. Today Replace would go ahead; the approved design says no replacing when nothing can be printed.
8. **The two sentences** show as soon as the chosen zone, or All zones, has tables. If they came with the first pick, the window would grow and the tables would move under the finger.
9. **Then Print** opens on the same zone and tables. All zones gives All zones, which prints those that are on, or the only zone that is on. **For a zone that is off, Print does not open:** it cannot print that zone, and offering other zones' unchanged codes would mislead. This is the rule `#reopen` already has for Print after a sign-in; use the same check for both.
10. **Refusals.** The choices stay under the red line, and nothing is replaced until the person presses again. After `table.not_found` the window reads the tables again: the missing one goes, the other picks stay, and so does the red line. A zone deleted meanwhile leaves the zone empty and the button grey, as Print does today. **All** stays All: it then counts the tables as they are now, and replaces them only when pressed again. A sign-in carries the use, the zone and the tables under one key, `table-codes.paper`, in place of today's two. After a sign-in, Replace opens again when its zone is still on the page, on or off, or when it was on All zones; if the zone is gone, no window opens. In Replace, a zone that is not listed never becomes All zones: the zone is left empty and the button grey.

### Words
They replace rows 91 to 93 of section 6. The Catalan and Galician are mine and need checking.

| Key in `table_codes.` | English | Spanish | Catalan (Valencian) | Galician |
| --- | --- | --- | --- | --- |
| `replace` | Replace codes… | Sustituir códigos… | Substitueix els codis… (Substituïx) | Substitúe os códigos… |
| `replace_title`, also the grey button | Replace codes | Sustituir códigos | Substitueix els codis (Substituïx) | Substitúe os códigos |
| `replace_body` | The printed codes for these tables will stop working. | Los códigos impresos de estas mesas dejarán de funcionar. | Els codis impresos d’aquestes taules deixaran de funcionar. (d’estes) | Os códigos impresos destas mesas deixarán de funcionar. |
| `replace_count_one` (new) | Replace 1 code | Sustituir 1 código | Substitueix 1 codi (Substituïx) | Substitúe 1 código |
| `replace_count` (new) | Replace {count} codes | Sustituir {count} códigos | Substitueix {count} codis (Substituïx) | Substitúe {count} códigos |
| `first_orders` (new) | First orders | Primeros pedidos | Primeres comandes | Primeiros pedidos |
| `large_orders` (new) | Very large orders | Pedidos muy grandes | Comandes molt grans | Pedidos moi grandes |

`replace_confirm` is deleted in every language. Basque is not needed: `staff-catalogues.test.ts` has no Basque topic for these words.

### Tasks
One after another. Commands and test-first rules as in section 7.

**Task 20. The box.** `tableCodes(tx, ring, replace)` takes `false` or a `ReadonlySet` of table ids, so the many calls with `false` stay as they are. The route checks the list inside `withVenueAuth`, and throws `table.not_found` for an id missing from the codes returned, which undoes the transaction. Files: `guest-visit.ts`, `management-floor-routes.ts`, `management-api-errors.ts`. The codes reply also loses `phonePayment`: the label always says "Order from your phone" (owner, 26 December 2026, 11:18), so nothing reads it. Its checks in `management-api.floor-plan-sets.test.ts:578, 580, 587` go with it. `customer-menu-public.test.ts` still proves that phone payment is offered only when saved on with email ready, and `guest-payment.test.ts` that it is refused when saved on without SumUp.
- `guest-send.test.ts`, new: "ends only the waiting orders of phones that scanned a replaced table". The guests order at one table and move; the same phone sends an order that has to wait. Replacing the new table's code leaves it waiting; replacing the scanned table's ends it. Fails today: the first replacement ends it.
- `guest-visit.test.ts:55` and `management-api.floor-plan-sets.test.ts:398`, changed as below. Both fail today: the tables not chosen get new codes.

**Task 21. The window, the page and the words.** `readCodes` gives `{ id, label }` for each table, and `replace(tableIds)` replaces `replace()`. The window remembers picked tables by id, never by name: after a refusal another table may have taken the name. Its `closed` event says what was replaced. Files: `contract.ts`; `client.ts`, `table-codes.ts` in `packages/venue-service/src/dashboard/`; `table-codes-paper-dialog.ts` (use `git mv`), `table-codes-page.ts`; the word files. Delete `table-codes-replace-dialog.ts`.
- `table-codes-replace-dialog.test.ts`, which keeps its name and tests that use of the window:
  - "opens with no zone and no table chosen, and on the only zone when there is one" (fails: Replace is red at once);
  - "letting go of the last table leaves none picked" (fails: no tables);
  - "replaces what was chosen, then Print opens on it": some tables; all of a zone; All zones, which includes the zone that is off; and that zone alone, where Print stays shut (fails: `replace` gets no tables);
  - "names a table that is gone and keeps the other picks" (fails: no picks);
  - "after a sign-in, comes back on a zone that is off with its tables, and opens nothing when the zone was deleted" (fails: today's hand-over carries no zone).
- Both uses share one tag, so every test that says Print opened, or did not, checks the window's heading ("Print codes" or "Replace codes"), not only that a window is there.
- `table-codes-provider.test.ts`: the replace and `readCodes` cases, changed as below.

**Task 22. Pictures and documents.** Pictures beside the drawings at 390 and 1280, in English and Spanish, and Galician at 390: nothing chosen, one table picked, All zones, a refusal. Guards in `scripts/`: `staff-catalogues`, `english-only`, `product-file-size`, `shared-ui-users`, `shared-refusal-lines`, `dashboard-form-refusal-wording`, `read-error-retry`, `read-state-pieces`, `native-form-fields`, `style-token-names`; and in `apps/dashboard/src/i18n/`, `codes.test.ts`. Whole files for the server: `guest-visit`, `guest-send`, `guest-dish`, `guest-payment-items`, `management-api.floor-plan-sets`. Type check `server`, `dashboard`, `dashboard-kit` and `venue-service`. Then `/finish-branch` and lane P.
**Lines to correct:** the A2373 design, lines 57, 67, 85, 115, 127 and 159; 171 no longer lists "replacing a single table's code" as out; a dated pointer to this section beside 192. In the 22 December online ordering design, line 170 ("Make new codes… replaces").

### Tests that change
The owner's answer is the reason for every row: codes are now replaced by table.

| Where | Before | After |
| --- | --- | --- |
| `guest-visit.test.ts:26-27` | The helper passes a yes or no | It passes `false` or the chosen tables |
| `guest-visit.test.ts:55` | One call replaces every table; every old link is refused | Replace one: its old link is refused and its new one opens, and the other table's code is the same and opens. Then replace both: every old link is refused |
| `guest-visit.test.ts:91`; `guest-send.test.ts:249, 316, 2009`; `guest-payment-items.test.ts:143`; `guest-dish.test.ts:121` | Call with `true` | Name the scanned table only. Every check stays, so they now prove that one table is enough |
| `management-api.floor-plan-sets.test.ts:398` (442, 461-468, 495) | No body; six different codes afterwards; rows of name and code | First, staff are still refused; a missing, empty or malformed list, and a list with one unknown id, are refused and every code is unchanged; replacing one table changes only its code. Then naming all three gives new codes for all. Rows gain `id` |
| `table-codes.test.ts:27, 34`; `table-codes-provider.test.ts:249, 261` (`venue-service`) | Replace sends no body; names only | It sends exactly the ids; `readCodes` gives ids and names. Typed samples gain an `id` different from the name |
| `table-codes-replace-dialog.test.ts:20-94` | Four cases on "Replace all codes?" | The same four, after choosing tables: Cancel sends nothing; two presses send once; a failure keeps the window **and the choices**; a sign-in replaces nothing by itself **and keeps the choices** |
| `table-codes-print-dialog.test.ts:40, 117, 124, 174, 246, 317` | The old tag and key; names only | The new tag and key; ids beside names. No check on Print's behaviour changes |
| `table-codes-page.test-helpers.ts:82`; `table-codes-page.test.ts:250, 251, 430`; `table-codes-page.a11y.test.ts:23, 24, 59, 185-191` | Names only; "Replace all codes…" | Ids such as `bar-2`; "Replace codes…"; the window is checked with nothing chosen, with a table picked and when refused |
| `dashboard-app.search-modules.test.ts:1479-1494, 1513, 1588-1609` | Counts replacements; Print opens on 5 codes | Records the ids sent. The "returns to Print" test above 1588 finds the window by its new tag and heading. After the sign-in the zone and table are still chosen and nothing was sent; pressing sends that one id, and Print opens on that table |

### What is not proven
- Nothing was run or prototyped. Decision 2 is read from `resolveVisit`, `currentTable` and `placeTableOrder`; task 20's first test is what proves it.
- For lane P, and not the owner's decisions: the empty zone at the start (5); the sentences showing before a table is picked (8); and that nothing reminds the person, when a zone is turned on again, that its codes were replaced while it was off (9).

### For the pull request text
- `Design rule change:` **Table QR codes:** "Replace all codes…" becomes **Replace codes…**. Its window asks for the zone, then **All** or some tables, both with the red star, with nothing chosen at first except the only zone, and a grey **Replace codes**. It lists every zone, also those that are off. The red button counts ("Replace 1 code"), under "The printed codes for these tables will stop working." and "This can't be undone." in bold. Print then opens on the same tables, unless their zone is off. Letting go of the last table returns to All in Print, and leaves none in Replace. (Choosing the tables: owner, 26 Dec 2026 11:12, "Yes, choose the tables (Recommended)".)
- **Review:** task 20 ends guests' orders by ids taken from a request, and `contract.ts` is shared by two packages, so this takes the full review, not the light one. No table, migration, permission, sale or fiscal file changes, and nothing matches `fiscal-paths.txt`.

### Land-check for replacing chosen tables

Land-check:
product: 150-260
tests: 190-460
files:
- apps/dashboard/src/dashboard-app.search-modules.test.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/table-codes*.ts
- apps/dashboard/src/screens/table-codes-*
- apps/dashboard/src/widgets/count-text.ts
- apps/server/src/guest-*.test.ts
- apps/server/src/guest-visit.ts
- apps/server/src/testing/full-practice.ts
- apps/server/src/management-api-errors.ts
- apps/server/src/management-api.floor-plan-sets.test.ts
- apps/server/src/management-floor-routes.ts
- docs/superpowers/*
- packages/dashboard-kit/src/contract.ts
- packages/venue-service/src/dashboard/client.ts
- packages/venue-service/src/dashboard/table-codes*.ts
