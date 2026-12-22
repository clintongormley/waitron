# Modules, data and code health — detail

The open entries are listed in [the backlog](../backlog.md), under "Modules, data and code health". This file holds
their full text.

## A1799. One of each, round 2: loading, couldn't load, nothing here

Owner, 2026-12-02. Grey shapes while loading on every app (the till's first read, timer and notice), a pale red notice box
with Try again for a failed load, a grey sentence centred in the list's frame for nothing here.
Move the remaining Dashboard read errors to the shared panel. The Menus status reset has a
local style allowance in `scripts/shared-refusal-lines.test.ts` (`menu-list-layout.ts`).
The invoice list’s More action uses a plain alert without an allowance. A missing order keeps its own message.
Shared tables and the Menus and Set menus lists show the loading shapes. Servers and the alerts
popup offer Try again after a failed list read.
Catalogue editors and previews use shared first-read shapes. Products, Units, Extras and Options
put the only Add action for an empty list in its heading. Shared loading shapes also appear in
the shell, Modules, Cloud services, Backups, Box status, upgrade settings, Diagnostics, Devices
and equipment profile selection. Printers keeps its single Add printer in the heading.
Sales and its drawer close history, card-reader discovery, other card machines, Purchases,
My Schedule, Hours and My hours use the shared first-read shapes. Sales, Overview and Hours
show the shared sentence for confirmed empty reports. Staff keeps the only Add action in its heading.
Bookings retries only failed reads. Departments and zones offers one retry for failed live and post-save reads.
Prep stations uses the shared loading shapes and keeps tabs available after a failed refresh.
Venue settings, department receipt settings, Appearance, Departments and zones, the
special-day painter and Bookings use the shared loading shapes. Bookings shows the shared empty
sentence after the selected day has loaded. Rota and Hours approvals use the shared loading shapes. The Rota without active areas,
Hours approvals and filing case history use the shared empty sentence. The catalogue's Courses, Modifiers' Used by, Units,
Copy dishes, Add products, Translations, menu preview, Online settings and Move folder windows use
the shared shapes, sentence and panel. So do the windows that print or reprint a receipt or
invoice, the SumUp comparison, Check card payments, Approvals, Planned vs actual, Email and
Periods. An open period includes Last orders in its page retry. Calendar and its day window
use the shared shapes and panel. Calendar, its day window and Periods keep keyboard focus after a retry.
Alerts retries both failed lists together. Sales gives the report, category sales, printers
and drawer close history one retry when they lose the connection together.
Cancellations and discounts uses the shared shapes and empty sentence. One retry covers the reasons
and the bill’s discount limit without replacing an unsaved limit.
Adjustment report keeps the list and Show more during a failed refresh. One retry covers both reads.
Staffing month and Staff roles use the shared panel. In an open role, Try again repeats the failed
reads for the list, people and places together and keeps your edits.
Rota uses one retry for the week and labour warnings, inside Publish when open. Open slots,
staff role holders and labour warnings use the shared empty sentence.
Fiscal filing and the AEAT certificate use the shared shapes and retry panel.
Orders retries failed page and staff reads together. An open order shares the outage retry.
Convert the remaining first reads and empty lists by area.
Card readers, the Business tab, the Venue tab, Translations, the Menus editor, Box status, the Backups page, Devices, Printers, Handover intervals, Check card payments, Approvals, Email and the till's Department transfers each use one retry for reads
that lose the box connection together. Check card payments includes the open SumUp comparison. Shared delete previews, My hours and its day, and Till
Clock in, Kitchen startup, device zones, the cash-float read and Department transfers use the same panel. So do the
menu preview, the set menu editor, the list of menus to copy dishes from, Access roles, the
Floor plan editor and Box status. So do the setting lookup window, Diagnostics' log, Cloud
services' status, and the Backups page's status, backup location settings, recovery pack and What
the box recorded window; their empty lists use the shared sentence. The Devices list and its
pairing window's numbers, the Device profiles list and editor, and Handover intervals with its returned
invoices and copied bills use the same panel; a device profile's printer list uses the shared
loading shapes and empty sentence. The print job preview and the Demo printer use the panel, shapes
and empty sentence; the window of numbers when adding a print agent uses the panel and shapes; the
printer window and the list of print agents asking to pair use the shapes and empty sentence. The
Printers page's lists, its windows and its A4 test page's progress use the panel.
Account settings uses the shared panel for profile and Google settings failures.
Sign-in keeps its own Read again.
After a successful **Try again**, the shared panel moves keyboard focus to the same panel's Try
again drawn again, or else the window's heading, the till's top bar title or the screen's heading,
wherever Try again's handler returns the read, as the menu preview's and Menus' publish-status
table's do; the own Retry read buttons of the attendance questions, the Hours view, the day window,
the approval queue and the correction window do the same, and Kitchen startup's moves focus to the
kitchen board's heading. On a wide till, a Try again on the menu read while a table opens still
drops focus to the page: the order screen replaces the loading screen whose top bar the panel would
focus.
Till Floor, Close drawer and Floor plans use the shared states. The shared table, till Basket,
Counter and menu search use the common empty state. The alerts bell, Device home search, held
orders and their Move to table picker, station queues and the station chooser, table and bill
targets, spare and taken-off tables, readers, portions and joining also use that sentence.
Pass keeps its own empty line after its out-of-date notice. The empty line has no live status role.
[spec](../superpowers/specs/2026-12-02-one-of-each-ui-design.md#round-2--loading-couldnt-load-nothing-here-a1799),
[plan](../superpowers/plans/2026-12-02-a1799-load-empty-error.md).

## Remaining table restrictions after the grants-record audit

Each unresolved table has its own entry in [the backlog](../backlog.md). The
[2026-10-19 audit](../developers/grants-retirement-audit.md) accounts for every restricted name
before the record was removed. Decide retention and the permitted mutations per table before
adding enforcement. These entries do not authorise fiscal or working-time chain changes.

The write-path detector still reads only builder calls whose receiver looks like a database
handle. A differently named handle can escape it; expanding that detector needs both a real-write
control and the ordinary `Set.delete` control. The allowance list remains JSON, with the reasons
beside its reader in `scripts/write-path-tables.test.ts`.

## Unselected fiscal modules' append-only tables are neither re-protected nor checked

**Left open by A483: unselected provision-only fiscal modules.** Boot repairs missing triggers,
refuses changed definitions and watches existing tables declared append-only by toggleable modules,
and the declared payment guards, even while Off. The selected migration sets still supply the rest
of the protected list. No absent
optional table is created by that repair.

A box moved from fiscal-verifactu to fiscal-none still does not re-protect or watch the unselected
fiscal set's retained tables (`verifactu_records` and other declarations).
That fiscal protection decision remains outside A646's optional-module repair.

## A913's fix items: general code English only

**2026-11-15, A1308 vb6:** the retired venue fixture field is removed. The historical
operation-description references below no longer describe that venue field; recording helpers
now pass their original description explicitly, and department receipts store theirs in
`departments.operation_description`. Remaining language cleanup is tracked by the root
English-only guard and its debt list.

**Audit done 2026-10-20 on main `a3be14ba4`: [english-only-audit.md](english-only-audit.md).** The
owner answered points 2–8 on 2026-10-20 (the campaign's questions file has the words): 2, 4, 7 and 8
as recommended; 3, 5 and 6 in the owner's own words, recorded in
[conventions-data.md](../developers/conventions-data.md#general-code-is-english-only). Point 1
was A918; its decision is under "Decisions and deliberate limits" below. The items
below carry them out, one pull request each unless an item says otherwise. File and line references
are the audit's, taken on `a3be14ba4`; re-find them on current `main`. Every item follows the rule
for its own diff (grep it for non-English text before pushing — the guard does not read a file
listed in `scripts/english-only-still-to-clean.ts` line by line).

- **Regional demo screen qualification.** Inspect the seeded till, kitchen and dashboard in
  English/Spanish, both themes and phone/desktop widths when the development stack can start.
  The regional cuts' local launches refused at Mailpit's absent Docker socket; their native setup
  component views and database/media checks do not qualify those live screens.
- **A976 — remaining test-venue defaults.** Menu-period rule samples use English names.
  Rename the shared bill venue’s table prefix with the order list, orders API and deferred close
  assertions that read it. The bill venue's customer names, venue "Sala", devices "Barra" and "Terraza" and
  the fiscal fixture’s "Local principal" remain. Change the party venue’s beer selector with the
  till profile actions suite and the order venue’s sale name with the transaction receipt suite.
  The shared bill and order venues use Anna, Administrator and Sophia for staff samples.
  The shared party venue uses Administrator, including station authorizer readbacks.
  Local receipt-language, receipt-guests, till-receipt, promotion-endpoint and till-reroute
  fixtures use English staff display names.
  The till-sale suite uses English venue, staff, product, extra, option and unit samples; it keeps
  its Veri*Factu table and column names, its es-ES locale, its street address and the Spanish names
  two of its units are given under `es`.
  The nine local party suites use English table, party, course and printer samples; shared
  party-venue defaults, dish selectors and till-API samples remain.
  The filing order-portion suite still has Spanish dish samples. Shared helpers' dish names and selectors
  remain, including those read by the working-order and receipt-print suites.
  Native allergy, kitchen-note and bill-identity suites use English sample location names.
  The bill, party and clock fixtures
  listed in the [historical audit](english-only-audit.md#test-support-files-outside-testts)
  still need English defaults, as do the adjustment venue's legal name and department operation description.
  Native provisioning and floor-plan-set route suites use English venue, operation and menu
  samples; their Spanish locale and starter-content checks remain.
  The adjustment venue (`apps/server/src/testing/adjustment-venue.ts`) now gives English
  customer-facing and kitchen names to its dishes and wine-glass variant, and English category,
  printer, device, location and administrator names. Its legal name and operation description
  remain; it keeps its street address, its es-ES locale, its reasons' Spanish translations, setup's default station
  "Cocina" and the Spanish ticket and receipt words its es-ES venue prints. Some of its suites
  keep their own Spanish samples, among them the apply suite's "Barra" counter zones
  and the receipt and portions suites' customer
  "Cliente SL".
  The kitchen-ticket renderer suite (`apps/server/src/kitchen-ticket.test.ts`) uses English
  station, table, dish, note and place names; it keeps the Spanish ticket words its es-ES cases
  print, the accented samples its wrapping and character checks read ("Jalapeños
  en vinagre con eneldo" and "Café"), and one French sample,
  "Cornichons".
  The kitchen-print suites give English station, printer, course, dish, extra, note and table names
  to what they create. `kitchen-print.test.ts` keeps the piece-unit and Spanish alphabetical-order
  cases, the Spanish party venue's default "Cocina" station and its party-name tickets. The kitchen-print
  concurrency suite (`kitchen-print.concurrency.test.ts`) creates an English location, menu,
  station, printer and product but keeps its es-ES locale and the operation description "Venta en
  establecimiento", and the shared-printers suite (`kitchen-print.shared-printers.test.ts`) creates
  only English names. The print-problems suite (`apps/server/src/print-problems.test.ts`)
  gives English location, menu, category, station, printer and table names to what it creates,
  and names its kitchen station itself instead of taking the shared seed's default "Cocina"; it
  keeps its es-ES locale and the operation description "Restaurante". The print API suite
  (`apps/server/src/print-api.test.ts`) gives English location, printer, print-agent, table and
  handheld-device names to what it creates, and names a registered printer apart from the name a
  box reports for the same device; it keeps its es-ES locale, the operation description "Venta en
  establecimiento", the "Café 12,50 €" line its preview case reads back and its Spanish date
  check. The kitchen suite (`apps/server/src/kitchen.test.ts`) gives English location, station and
  course names to what it creates; it keeps its es-ES locale, the operation description "Venta en
  establecimiento" and its Spanish alphabetical-order case. The fiscal sale-path
  suite's venue keeps "Sala principal", "Administradora", "Delicatessen", "Comida", "Bebidas" and
  "Venta en establecimiento".
  The print-alert suite (`apps/server/src/alert-sources.test.ts`) gives English print-agent,
  station and printer names to what it creates, and the order-places suite
  (`apps/server/src/order-places.test.ts`) English table and group names; the alert suite keeps
  its es-ES locale and the printer name "Epson", and the order-places suite keeps the Spanish names
  its shared party venue (`apps/server/src/testing/party-venue.ts`) creates.
  The service-period suite (`apps/server/src/till-api.service-periods.test.ts`) gives English
  names to what it creates and names no menu after a period. It keeps the Spanish names its
  shared signed-in till (`apps/server/src/testing/signed-in-till.ts`) creates and the Spanish
  ticket words that till's es-ES venue prints.
  The tables suite (`apps/server/src/tables.test.ts`) gives English location, zone, menu,
  category, product and station names to what it creates, naming its kitchen station itself
  instead of taking the shared seed's default "Cocina"; it keeps its es-ES locale and the
  operation description "Venta en establecimiento". The receipt-lines suite
  (`apps/server/src/receipt-lines.test.ts`) uses English dish, extra, unit and option samples; it
  keeps its `es-ES` language keys, its "kg" unit and the Spanish names its two-language
  variant-name case joins. On 2026-11-24 the suite moved to
  `packages/orders-sales/src/receipt-lines.test.ts`.
  The receipt-preview suite (`apps/server/src/receipt-preview-api.test.ts`) gives English device
  and receipt-printer names to what it creates, in the same name order its tie-break cases read;
  it keeps the Spanish header and footer text it saves under the `es-ES` key, the Galician and
  Spanish receipt labels it checks, and what its shared venue
  (`apps/server/src/testing/venue-fixtures.ts`) creates: Spanish names, among them "Sala
  principal", "Administradora", "Bebidas", "Café", "Agua" and "Venta en establecimiento", the
  street address "Calle Mayor 1" and the legal name "Deli Test SL". The station-printers suite
  (`apps/server/src/station-printers.test.ts`) gives English location and station names to what it
  creates; it keeps its es-ES locale and the operation description "Venta en establecimiento".
  The management API suites (`apps/server/src/management-api.test.ts` and its
  accounts-and-receipt-config, passkey, canvas-retirement, device-profiles, floor-plan-sets,
  membership and status siblings) give English location, administrator, staff, zone, station,
  course and menu names to what they create; they keep their es-ES locale, the operation
  description "Venta en establecimiento", the legal name "Deli Test SL" (the membership suite's is
  "Membership Endpoint SL"), the street address "Calle Mayor 1", the city and province "Madrid",
  and the Spanish receipt subtitles and footers the account suite saves under its `es-ES` and
  `ca-ES` keys. The chain-height suite (`apps/server/src/chain-height.test.ts`), whose venue setup
  copies the status suite's apart from its tax number, uses the same English location and
  administrator names and keeps the same es-ES locale, operation description, legal name, street
  address, city and province. The
  department-receipt-mount, kitchen-delete and service-delete management API suites keep only the
  Spanish names their shared venue (`apps/server/src/testing/venue-fixtures.ts`) or party venue
  (`apps/server/src/testing/party-venue.ts`) creates.
  The card-reader, device and course delete suites (`apps/server/src/card-reader-delete.db.test.ts`,
  `device-delete.db.test.ts`, `course-delete.test.ts` and `kitchen.remove-course.test.ts`) and the
  kitchen-delete integration suite (`kitchen-delete.integration.test.ts`) give English reader,
  profile, device, location, course, table and order names to what they create, and the
  delete-impact naming suite (`delete-impact.test.ts`) uses English labels for its sample targets;
  the card-reader suite keeps its es-ES locale and the operation description "Venta", and
  the course and kitchen-delete suites
  only the Spanish names their shared party venue creates.
  The error, alert, clearing, configuration-import and print-agent suites
  (`apps/server/src/errors.test.ts`, `apps/server/src/alerts-api.test.ts`,
  `apps/server/src/leave-for-clearing.test.ts`, `apps/server/src/configuration-import.test.ts` and
  `apps/server/src/print-agent-e2e.test.ts`) give English names to what they create. The alert,
  configuration-import and print-agent suites keep their es-ES locales; the alert and print-agent
  suites keep the operation description "Venta en establecimiento", the configuration-import
  suite its legal name, Madrid street addresses and the drink
  "Mojito", the errors suite its guest surname "Soler", and the clearing suite the Spanish names its
  shared party venue (`apps/server/src/testing/party-venue.ts`) creates.
  The device-api suite (`apps/server/src/device-api.test.ts`) gives English names to what it
  creates; two of its comments still name the shared helper's default station "Cocina" and one its
  products (café, agua), names no check in it reads. The station-alert and party suites still
  hold other Spanish samples, among them "Mesa 7" and "Terraza" in the party suites. The
  configuration-transfer suite (`apps/server/src/configuration-transfer.test.ts`) gives English
  names to what it creates; it still reads the default kitchen station setup names "Cocina" for a
  Spanish venue (`packages/provisioning/src/starter-content.ts`), and keeps its accented product key, official holiday
  names and "Fiesta" (also an English word). The device-api pass suite
  (`apps/server/src/device-api.pass.test.ts`) and the device, join-request,
  join-api, join-api database and device-session suites keep only the Spanish names the shared
  test helpers create, and the device and device-session suites' operation description "Venta en
  establecimiento". Screen tests take translated expectations from
  their strings file.
  Keep accent tests, including combobox searches, AEAT names and official text. Media's main
  library suite takes its Spanish Save label, card actions, usage labels, preview, default-language
  marker and form message from
  the menu; its direct error-wording
  and browser language-name checks remain. Keep deliberate Spanish/French metadata, the filename
  suite's accent-sensitive sample and the framing suite's deliberate multilingual metadata.
  The combobox accessibility suite's sample wording is English; its themes, keyboard,
  selection, disabled contrast and accessibility checks remain.
  The bookings dashboard's form, day-list, client, validation, draft and accessibility suites
  use English sample names; form and picker labels read the menu. Keep printing’s accented
  glyph cases and preserve text lengths when translating its remaining samples.
  Bookings’ native booking, route, clock, floor, table-removal and schema suites use English
  sample location, operation, contact and note text. Venue-service period-deletion and zone-closure
  suites use English venue, station, zone, menu, period and special-day samples, keeping
  locale keys, dates and behavior checks. Season and day-resolver suites use English venue,
  zone and custom-season samples, keeping staff-language cases, dates and clock settings.
  The native special-day save/delete suite uses English venue, operation, zone and custom-day
  samples, keeping official holiday names, dates, locale settings and behavior checks.
  Opening-hours route samples use English venue, station, zone, menu, period and custom-date
  names, keeping locale settings, dates, permissions and refusal checks.
  Period-deletion HTTP route samples use English location, operation, station, menu and special-day
  names, keeping dates, locale keys, permission refusals and replacement checks.
  The native opening-hours calendar suite uses English venue, operation, menu, department and
  custom-day samples; official holiday names, staff-language season checks, geography, dates
  and calendar behavior checks stay.
  Special-day HTTP route samples use English venue, operation, zone and custom-day names;
  dates, permissions, refusal details, saved paint and name ordering stay.
  Remaining helper and screen fixtures stay
  with this item. Menu import-validation samples use English menu, dessert and drink names;
  accented-name collision and multilingual unit examples remain. Continue package by package
  from `scripts/english-only-still-to-clean.ts`. UI switch behavior and accessibility
  suites use English sample labels and descriptions. Disclosure accessibility samples use English
  headings, summaries and body text; deliberate EN/ES summary examples remain. Printing layout
  and printer samples use English; layout samples keep their character counts and word boundaries.
  Database kitchen-course, station and station-printer suites use English sample names.
  Floor-plan, menu-membership and ticket-item samples use English names and notes.
  Layouts' receipt, address and operation-description samples use English.
  Database zone and party-label suites use English sample zone, group and guest names.
  UI-core input and textarea samples use English label and note text; phone-label checks
  retain their 120-character inputs and existing bounds.
  UI floor-model, table-token and floor-map suites use English sample zone and party names.
  UI-core field-label and input accessibility samples use English price and contact text.
  UI combobox and row-menu suites use English sample staff names; deliberate bilingual
  trigger labels and accented-search examples remain.
  Venue-service API-client zone samples use English names; request bodies and refusal checks remain.
  Routing-grid equal-name and ordinary hierarchy samples use English labels; explicit accent,
  natural-order and search fixtures and the Spanish locale check remain.
  Menu-period rule samples use English names; whitespace trimming, invalid-name refusals,
  weekday validation and overnight ranges retain their checks.
  The kitchen-notice suite uses English station samples; its statement-count checks remain.
  Native allergy, kitchen-note and bill-identity suites use English sample location names;
  their allergy assignments, note revisions and bill-number checks remain.
  Menu stored-name-key samples use English dish and template names; accented folding,
  variant renaming, batch boundaries and clash checks stay.
  Menu pricing samples use English dish and modifier text; pricing checks retain
  their existing amounts, quantities, dates and language keys.
  The menu-removal and availability suites use English dish samples; removal,
  sibling-price, archived-product and availability checks remain.
  Dashboard hardware save-state, equipment-label and page-printer panel suites use English
  sample names; IDs, permissions, saved choices and save-state checks stay in place.
  Dashboard overview behavior and accessibility suites use English dish and variant samples;
  currency, ordering, overflow and deliberate EN/ES checks stay in place.
  The server's split-extras test venue and its suites use English customer, kitchen and location
  names; staff names, language keys and the venue's locale stay, and its operation description
  remains.
  The server's zone-offer suite gives English location, menu, category, product, station and
  extras-list names to what it creates; its es-ES locale, its extras list's language key and
  the default kitchen station the shared seed helper names "Cocina" stay.
  The server's device, device-session, join, station-alert, party and configuration-transfer
  suites no longer use "Pase" or "Pantalla" in sample names.
  The device, join-request, join-api, join-api database and device-session suites
  give English names to what they create; the names the shared test helpers create and the
  operation description stay Spanish.
  Named-day occurrence samples use English custom-day names; repetition, closure, public-holiday
  tone and area-selection checks stay.
  Holiday-route custom fair samples use English names; official holiday names, geography,
  permissions, sources and dates stay.
  Native season route and season week suites use English venue, operation, zone and custom-season
  samples; Spanish starter-season names, locale keys, clock revisions and refusal checks stay.
  Native kitchen-notice samples use English menu, dish, table, note and removed-extra text;
  unit translations, unit identities, quantities and all six day-boundary readings stay.
  The menu API suite (`apps/server/src/menu-api.test.ts`) gives English menu, category,
  product, variant, kitchen, options-list, label and extras-list names to what it creates.
  It keeps its multibyte customer-name limit case and its language keys. The full-manifest suite
  (`apps/server/src/menu-api.full-manifest.test.ts`) gives its location, administrator,
  category, product and section English names, and keeps its `es-ES` locale, its Spanish street
  address and the operation description "Venta en establecimiento". The setup API suite
  (`apps/server/src/setup-api.test.ts`) uses English location, administrator, product,
  series-code, zone and department samples, and keeps its `es-ES` locale, its Spanish addresses,
  and the operation description "Venta en establecimiento" its operation-description case reads from the fiscal package.
  Other helpers and screen fixtures remain.
  Keep existing behavioral assertions. Low priority.
- **Cloud cost-test fixture wording.** The separate Cloud repository's
  `scripts/cloud-cost/fixtures/remote-browser-backend.mjs` and `remote-waitron-backend.mjs` still
  carry Spanish operation and street examples. Translate those samples in a Cloud change; the
  Waitron fixture's wording change does not update those files.

## Go-live day steps

On go-live day, make these changes together (owner, 2026-10-21 about 15:35–15:40):

1. Replace `CLAUDE.md` §3's **No backwards-compatibility or data-migration code until Waitron
   is in production** rule with the live-data policy: each release that changes stored data
   ships a migration that rewrites the live venue's rows. Never reset a production box or
   edit a shipped migration. Code reads the new form only. Read both forms only while
   something outside the box, such as Cloud or a till page that has not reloaded, still
   holds the old form; remove that support in a later release. You may still reset test boxes.
2. After A979's [operator-procedure inventory](../operations/planning-procedure-audit.md),
   sweep again for procedures added since its pin and retain them in permanent docs or user
   guides. Then delete `docs/superpowers/` and `docs/handoffs/`, and gitignore both directories.
   Check permanent docs for links to the deleted files and keep any instructions still needed.
3. Rewrite the **Pre-release** line under _Evidence on Hand_ in `PRODUCT.md`.

Keep the current `CLAUDE.md` rule and ignore settings until go-live day. Finished specs and plans are deleted as they stop being needed (owner, 2026-11-01).
The separate [A760 procedure](../operations/a760-migration-squash.md) retains its own freeze,
reset and operator gates; this entry does not start that job.

## Loose ends left by A483 (#1544)

OPEN.

- [Unselected fiscal modules' append-only protection](#unselected-fiscal-modules-append-only-tables-are-neither-re-protected-nor-checked).
- **Putting back a changed append-only trigger is a hand-typed command.** Retry cannot clear
  `append_only.triggers_changed` for a changed trigger; the installer runs the `node -e` drop in
  `deploy/README.md` (_When the page names `append_only.triggers_changed`_) and then presses
  Retry. **Next action:** decide whether Waitron ships that as an operator command.
- **The append-only check does not read `PRAGMA recursive_triggers`.** With the pragma off,
  `INSERT OR REPLACE` rewrites an append-only row without touching a trigger (measured,
  `docs/developers/conventions-data.md`); `apps/server/src/append-only-watch.ts` reads only the
  triggers' stored text. Whether anything on a running server can turn the pragma off is
  unmeasured.

## A974 review assertion gaps

Qualify the no-sale assertions in `split-table.fiscal.test.ts`, in "the new bill holds no sale".
The 6 November naming review's attempts to issue every split bill, including a route-scoped
fully-paid bypass, left this case passing with no sale or record on the new bill. Those probes
did not reach a wrong-sale outcome, so they establish neither a product defect nor whether the existing no-sale assertions can catch one. Find a
control that creates an unwanted sale or record on the new bill and reaches those assertions,
while retaining the dish-name, sale-count, record-count and open-status checks.

## A976. Finish the server's English test-venue defaults.

**2026-11-15, A1308 vb6:** the [fixture-field update above](#a913s-fix-items-general-code-english-only)
also qualifies the historical operation-description references in this section.

- **A976. Finish the server's English test-venue defaults.**
  When you translate `addressLine1` in `apps/server/src/testing/venue-fixtures.ts`, update the matching
  negative address check in `apps/server/src/receipt-preview-drafts.test.ts` in the same change.
  The issue-rate, line-transfer and move/merge filing suites use Administrator for their staff sample; their location and dish samples remain.
  Local invoice-correction and fiscal-sale route staff samples use Martha, Administrator, Cashier and Supervisor.
  Local workforce-export staff use Martha Canary, Colleague Green, Anna Admin and Lewis Manager;
  the adjustment-approval and box-email incident samples use Paul and Anna.
  Local session-person and recovery-page route fixtures use Anna for their staff display sample.
  The invoice-PDF download suite uses Martha for its manager sample and audit readback.
  The recovery-pack status suite uses Martha Green for its staff sample and name readback.
  The single- and multi-bill editor suites use Anna and Lewis as local staff samples.
  The `floor-today-*` route suites use Anna as their staff sample.
  Local course-retention, status, kitchen-note, allergy, today-join, course and party route fixtures use Anna for staff.
  The provision, setup-api.throwaway, break-glass-command and
  backup-api.settings-evidence suites use Administrator for their local administrator display-name samples.
  The setup-api and setup-api.throwaway suites use Anna Mary and Smith Green for their administrator real-name samples.
  The backup-api.route and mirror-bundle-api suites use English staff display-name samples.
  The unpaid-departure suite uses Sophia for its local supervisor sample.
  The device-equipment and device-levers suites use English staff display-name samples.
  Local floor-signal, pairing and till clock-state staff samples use Lucy, Anna and Lewis.
  The attendance-discovery, attendance-obligations, boot.mirror, boot.clock-watch and standalone tab-person suites use Anna and Martha for their main staff sample.
  Local till table, zone-layout, zone-required, split-bill, floor-catch-up and today-names suites use Anna for their staff-role person.
  The device-join suite uses Server and Manager for its local staff-role display samples.
  The main till API and profile-zone suites use Anna, Martha and Beatrice where present; local
  delivery, published-menu sale and unroutable-dish staff samples use Cashier.
  Local box-host, box-health, disk-stop and clock set/confirm route fixtures use Martha, Anna
  and Simon for their manager, administrator and supervisor samples; the clock suites' administrators remain Mario and Berta.
  Local alert, box-host call, attendance-fact, bill-editor transition, deferred-close and orders
  route fixtures use English staff display-name samples.
  Local portion-sale projection, station-queue and station-move staff samples use Anna and Lewis.
  Local adjustment-report staff use Lucy, Paul and Rose; `till-session.person` and box-alert-email samples use Anna.
  The own personal-data download (`personal-data-export-api.own`) and box-health samples use Martha and Rose; stream-route and cross-person profile administrators use Administrator.
  Local personal-data export, staff-export and working-time record suites use Martha Lewis; the staff-export suite's administrator sample uses Anna Admin.
  The adjustment-download worked example uses Martha Lewis, Lewis Green, Paul Gray and Anna Smith;
  local reprint and restore-archive staff samples use Anna.
  The shared clock venue uses Anna for its staff sample and matching attendance, approver and profile-export checks.
  The shared signed-in-till venue uses Anna and Administrator for its staff display samples.
  The shared adjustment venue uses Anna and Martha for its staff and manager samples.
  Local `issuance-pass.test.ts`, `till-sale-tender-block.test.ts`, `sale-till-source.receipt.test.ts`,
  `served.test.ts`, `report-api.categories-reconcile.test.ts` and `demo-seed.db.test.ts` use English staff display names.
  The recovery-page personal-data suite uses Martha Lewis and George Hill as staff samples. Its Spanish venue legal-name, location and table-name samples remain.
  The shared boot provision-body and stream-pause fixtures use Administrator for their staff display sample.
  The menu include-folder, menu-patch and menu-schedule route suites use English staff display names.
  Account-invitation and box-alert-email duty staff samples use Anna; so do the two-role invitation
  and personal-data README literal-replacement examples.
  Local former-number station and today-name counter-group samples use English.
  The floor name comparison cases keep accented names. The Ana party name remains.
  Other local and shared staff-name samples still need triage; preserve deliberate name and locale cases.
  Logger personal-name samples use English names, except the deliberate accented `Àngel` cases
  and short-email `ana@bo.es` sample;
  made-here and till-table supervisor display samples use English names.
  Location and dish samples remain in the served-at-fiscal-hash and split-bill fiscal suites.
  Remaining local venue seeds, including email and sale suites, should use `Main room`, as
  `setupVenue` does.
  Current-order, order-group, order-draft, served, certificate, backup-settings and backup-room
  fixture names use `Main room`; recovery-pack cover names stay unchanged.
  The local published-menu, menu-patch, current-order, integrated-sale, delivery,
  pay-and-dispatch and stuck-payment fixtures use Administrator; their location and category
  samples use Main room and Drinks where present.
  Other display samples in those files remain.
  The shared `setupVenue` uses Administrator, Drinks, Coffee and Water.
  BillVenue still needs English names for Tarta and for the customer and kitchen names of
  Steak, Red wine bottle, House salad, Croquettes and Octopus. Its other Spanish venue labels
  still need triage.
  PartyVenue uses Red wine bottle and Water as
  staff keys, retaining customer Rioja crianza / Agua mineral, kitchen TINTO / AGUA and the
  independent recorded Vino.
  The main till API and table-route fixtures use Daily menu and Drinks for menu/category labels;
  their Spanish product samples (Agua mineral in both, Cerveza in the till API) remain.
  Local draft, party-seating, zone-refusal, tab, split-bill and move/merge fixtures use Daily menu
  for menus and Drinks or Dishes for renamed categories; the tab suite's category stays ES drinks.
  Other display samples in those files remain.
  The published-menu sale fixture uses Dishes for its staff category and Desserts/House desserts
  for its staff section; its Spanish customer section name and product/modifier text stay.
  The till API modifier fixture uses Cheese, Preparation, Cold and Hot for distinct staff
  names; the till-sale size option uses Size and Large. Their customer and kitchen wording stays.
  Local party-suite table, party,
  course and printer samples use English. Shared dish samples remain in their helpers and
  consumers, including `party-bill-actions.test.ts`, `party-move-bill.test.ts`,
  `party-arriving-dishes.test.ts` and `receipt-guests.test.ts`. Spanish display samples remain in
  `order-portions.filing.test.ts`,
  `till-api.move-bill.test.ts`, `till-api.groups.test.ts` and `till-api.fiscal-sale-paths.test.ts`;
  other shared-helper samples and their consumers' dish selectors also remain. Keep those selectors
  with their fixture text. Triage menu, seasonal venue and zone, printer, counter, station,
  kitchen-ticket grouping, payment and queue widget, variant media, and device and printer deletion
  samples, plus the beer and cake names in `bill-editing.table-actions.test.ts`. Keep the accented search cases.
  Triage private record bindings and projections in the recipient builder, boot and restart reset tests. Triage
  `receipt-document.test.ts` fixture descriptions and test titles while preserving
  Spanish receipt output and deliberate locale checks. Fiscal-sale descriptions also retain
  Spanish words. Bookings’ native suites use English
  sample location, operation, contact and note text. Native provisioning and floor-plan-set route
  suites use English venue, operation and menu samples; their Spanish locale and starter-content
  checks remain. UI switch behavior and accessibility suites
  use English sample labels and descriptions. Disclosure accessibility samples use English headings,
  summaries and body text; deliberate EN/ES summary examples remain. Printing layout and printer
  samples use English, with the layout samples retaining their character counts and word boundaries.
  Database kitchen-course, station and station-printer suites use English sample names.
  Floor-plan, menu-membership and ticket-item samples use English names and notes.
  Layouts' receipt, address and operation-description samples use English.
  Database zone and party-label suites use English sample zone, group and guest names.
  UI-core input and textarea samples use English label and note text; phone-label checks
  retain their 120-character inputs and existing bounds.
  UI floor-model, table-token and floor-map suites use English sample zone and party names.
  UI-core field-label and input accessibility samples use English price and contact text.
  UI combobox and row-menu suites use English sample staff names; deliberate bilingual
  trigger labels and accented-search examples remain.
  Venue-service API-client zone samples use English names; request bodies and refusal checks remain.
  Routing-grid equal-name and ordinary hierarchy samples use English labels; explicit accent,
  natural-order and search fixtures and the Spanish locale check remain.
  Menu-period rule samples use English names; whitespace trimming, invalid-name refusals,
  weekday validation and overnight ranges retain their checks.
  The kitchen-notice suite uses English station samples; its statement-count checks remain.
  Native allergy, kitchen-note and bill-identity suites use English sample location names;
  their allergy assignments, note revisions and bill-number checks remain.
  Menu stored-name-key samples use English dish and template names; accented folding,
  variant renaming, batch boundaries and clash checks stay.
  Menu pricing samples use English dish and modifier text; pricing checks retain
  their existing amounts, quantities, dates and language keys.
  The menu-removal and availability suites use English dish samples; removal,
  sibling-price, archived-product and availability checks remain.
  Dashboard hardware save-state, equipment-label and page-printer panel suites use English
  sample names; IDs, permissions, saved choices and save-state checks stay in place.
  Dashboard overview behavior and accessibility suites use English dish and variant samples;
  currency, ordering, overflow and deliberate EN/ES checks stay in place.
  Menu import-validation samples use English menu, dessert and drink names;
  accented-name collision and multilingual unit examples remain.
  The server's split-extras test venue and its suites use English customer, kitchen and location
  names; staff names, language keys and the venue's locale stay, and its operation description
  remains.
  The server's zone-offer suite gives English location, menu, category, product, station and
  extras-list names to what it creates; its es-ES locale, its extras list's language key and
  the default kitchen station the shared seed helper names "Cocina" stay.
  The kitchen-print suites give English station, printer, course, dish, extra, note and table names
  to what they create. `kitchen-print.test.ts` keeps the piece-unit and Spanish alphabetical-order
  cases, the Spanish party venue's default "Cocina" station and its party-name tickets. The kitchen-print
  concurrency suite (`kitchen-print.concurrency.test.ts`) creates an English location, menu,
  station, printer and product but keeps its es-ES locale and the operation description "Venta en
  establecimiento", and the shared-printers suite (`kitchen-print.shared-printers.test.ts`) creates
  only English names. The print-problems suite (`apps/server/src/print-problems.test.ts`)
  gives English location, menu, category, station, printer and table names to what it creates,
  and names its kitchen station itself instead of taking the shared seed's default "Cocina"; it
  keeps its es-ES locale and the operation description "Restaurante". The print API suite
  (`apps/server/src/print-api.test.ts`) gives English location, printer, print-agent, table and
  handheld-device names to what it creates, and names a registered printer apart from the name a
  box reports for the same device; it keeps its es-ES locale, the operation description "Venta en
  establecimiento", the "Café 12,50 €" line its preview case reads back and its Spanish date
  check. The kitchen suite (`apps/server/src/kitchen.test.ts`) gives English location, station and
  course names to what it creates; it keeps its es-ES locale, the operation description "Venta en
  establecimiento" and its Spanish alphabetical-order case. The fiscal sale-path
  suite's venue keeps "Sala principal", "Administradora", "Delicatessen", "Comida", "Bebidas" and
  "Venta en establecimiento".
  The print-alert suite (`apps/server/src/alert-sources.test.ts`) gives English print-agent,
  station and printer names to what it creates, and the order-places suite
  (`apps/server/src/order-places.test.ts`) English table and group names; the alert suite keeps
  its es-ES locale and the printer name "Epson", and the order-places suite keeps the Spanish names
  its shared party venue (`apps/server/src/testing/party-venue.ts`) creates.
  The service-period suite (`apps/server/src/till-api.service-periods.test.ts`) gives English
  names to what it creates and names no menu after a period. It keeps the Spanish names its
  shared signed-in till (`apps/server/src/testing/signed-in-till.ts`) creates and the Spanish
  ticket words that till's es-ES venue prints.
  The tables suite (`apps/server/src/tables.test.ts`) gives English location, zone, menu,
  category, product and station names to what it creates, naming its kitchen station itself
  instead of taking the shared seed's default "Cocina"; it keeps its es-ES locale and the
  operation description "Venta en establecimiento". The receipt-lines suite
  (`apps/server/src/receipt-lines.test.ts`) uses English dish, extra, unit and option samples; it
  keeps its `es-ES` language keys, its "kg" unit and the Spanish names its two-language
  variant-name case joins. On 2026-11-24 the suite moved to
  `packages/orders-sales/src/receipt-lines.test.ts`.
  The receipt-preview suite (`apps/server/src/receipt-preview-api.test.ts`) gives English device
  and receipt-printer names to what it creates, in the same name order its tie-break cases read;
  it keeps the Spanish header and footer text it saves under the `es-ES` key, the Galician and
  Spanish receipt labels it checks, and what its shared venue
  (`apps/server/src/testing/venue-fixtures.ts`) creates: Spanish names, among them "Sala
  principal", "Administradora", "Bebidas", "Café", "Agua" and "Venta en establecimiento", the
  street address "Calle Mayor 1" and the legal name "Deli Test SL". The station-printers suite
  (`apps/server/src/station-printers.test.ts`) gives English location and station names to what it
  creates; it keeps its es-ES locale and the operation description "Venta en establecimiento".
  The management API suites (`apps/server/src/management-api.test.ts` and its
  accounts-and-receipt-config, passkey, canvas-retirement, device-profiles, floor-plan-sets,
  membership and status siblings) give English location, administrator, staff, zone, station,
  course and menu names to what they create; they keep their es-ES locale, the operation
  description "Venta en establecimiento", the legal name "Deli Test SL" (the membership suite's is
  "Membership Endpoint SL"), the street address "Calle Mayor 1", the city and province "Madrid",
  and the Spanish receipt subtitles and footers the account suite saves under its `es-ES` and
  `ca-ES` keys. The chain-height suite (`apps/server/src/chain-height.test.ts`), whose venue setup
  copies the status suite's apart from its tax number, uses the same English location and
  administrator names and keeps the same es-ES locale, operation description, legal name, street
  address, city and province. The
  department-receipt-mount, kitchen-delete and service-delete management API suites keep only the
  Spanish names their shared venue (`apps/server/src/testing/venue-fixtures.ts`) or party venue
  (`apps/server/src/testing/party-venue.ts`) creates.
  The card-reader, device and course delete suites (`apps/server/src/card-reader-delete.db.test.ts`,
  `device-delete.db.test.ts`, `course-delete.test.ts` and `kitchen.remove-course.test.ts`) and the
  kitchen-delete integration suite (`kitchen-delete.integration.test.ts`) give English reader,
  profile, device, location, course, table and order names to what they create, and the
  delete-impact naming suite (`delete-impact.test.ts`) uses English labels for its sample targets;
  the card-reader suite keeps its es-ES locale and the operation description "Venta", and
  the course and kitchen-delete suites
  only the Spanish names their shared party venue creates.
  The error, alert, clearing, configuration-import and print-agent suites
  (`apps/server/src/errors.test.ts`, `apps/server/src/alerts-api.test.ts`,
  `apps/server/src/leave-for-clearing.test.ts`, `apps/server/src/configuration-import.test.ts` and
  `apps/server/src/print-agent-e2e.test.ts`) give English names to what they create. The alert,
  configuration-import and print-agent suites keep their es-ES locales; the alert and print-agent
  suites keep the operation description "Venta en establecimiento", the configuration-import
  suite its legal name, Madrid street addresses and the drink
  "Mojito", the errors suite its guest surname "Soler", and the clearing suite the Spanish names its
  shared party venue (`apps/server/src/testing/party-venue.ts`) creates.
  The server's adjustment venue gives English customer-facing and kitchen dish names and English
  category, printer, device, location and administrator names; its locale, street address,
  reasons' Spanish translations and setup's default station "Cocina" stay, and its legal name
  and operation description remain.
  The server's kitchen-ticket renderer suite uses English station, table, dish, note and place
  names; it keeps the Spanish ticket words its es-ES cases print, its accented wrapping and
  character samples and one French sample.
  The server's station-alert and party suites still hold Spanish sample names. The
  configuration-transfer suite gives English names to what it creates; it still reads setup's
  Spanish default station "Cocina", and keeps its accented product key, official
  holiday names and "Fiesta". The device,
  device-api, device-api pass, join-request, join-api, join-api database and
  device-session suites give English names to what they create; the names the shared test helpers
  create stay Spanish, as does the device and device-session suites' operation description.
  Venue-service period-deletion and zone-closure suites use English venue, station,
  zone, menu, period and special-day samples; locale keys, dates and behavior checks stay.
  Season and day-resolver suites use English venue, zone and custom-season samples;
  their deliberate staff-language cases, dates and clock settings stay.
  The native special-day save/delete suite uses English venue, operation, zone and custom-day
  samples; official holiday names, dates, locale settings and behavior checks stay.
  Opening-hours route samples use English venue, station, zone, menu, period and custom-date
  names; locale settings, dates, permissions and refusal checks stay.
  Period-deletion HTTP route samples use English location, operation, station, menu and special-day
  names; dates, locale keys, permission refusals and replacement checks stay.
  The native opening-hours calendar suite uses English venue, operation, menu, department and
  custom-day samples; official holiday names, staff-language season checks, geography, dates
  and calendar behavior checks stay.
  Special-day HTTP route samples use English venue, operation, zone and custom-day names;
  dates, permissions, refusal details, saved paint and name ordering stay.
  Named-day occurrence samples use English custom-day names; repetition, closure, public-holiday
  tone and area-selection checks stay.
  Holiday-route custom fair samples use English names; official holiday names, geography,
  permissions, sources and dates stay.
  Native season route and season week suites use English venue, operation, zone and custom-season
  samples; Spanish starter-season names, locale keys, clock revisions and refusal checks stay.
  Native kitchen-notice samples use English menu, dish, table, note and removed-extra text;
  unit translations, unit identities, quantities and all six day-boundary readings stay.
  The menu API suite (`apps/server/src/menu-api.test.ts`) gives English menu, category,
  product, variant, kitchen, options-list, label and extras-list names to what it creates.
  It keeps its multibyte customer-name limit case and its language keys. The full-manifest suite
  (`apps/server/src/menu-api.full-manifest.test.ts`) gives its location, administrator,
  category, product and section English names, and keeps its `es-ES` locale, its Spanish street
  address and the operation description "Venta en establecimiento". The setup API suite
  (`apps/server/src/setup-api.test.ts`) uses English location, administrator, product,
  series-code, zone and department samples, and keeps its `es-ES` locale, its Spanish addresses,
  and the operation description "Venta en establecimiento" its operation-description case reads from the fiscal package.
  Group-route suites use English names for their own courses.
  The printer-test-page suite uses English printer and trading names; it keeps the QR caption
  «QR tributario:», the sample invoice number «MUESTRA/1», the Spanish receipt's practice mark
  «DOCUMENTO DE PRUEBA», its no-invoice notice «Este documento no es una factura» as the 58mm
  roll wraps it, its sample issuer «Waitron - Recibo de muestra» and its change label «Cambio»,
  and the sample dishes of the Spanish, Catalan, Galician and Basque receipts.
  Payment-slip table labels and print-preview plain samples use English; translated receipt
  wording and accented-character samples remain.
  Native server floor-annotation and kitchen/floor read-model suites use English location,
  operation, station, table and contact samples; their Spanish locale keys remain.
  Server attendance, bill, floor, order, party, report and time zone tests keep the translated
  output, accented inputs, shared table labels and module names listed in `KEEPS_NON_ENGLISH`.
  The category sales page test uses English category samples and keeps its Spanish output checks
  and printer character sample.
  The separate `report-api.categories-reconcile.test.ts` still has Spanish sample names.
  The card refund tests use English notes, current orders uses English dish and staff samples,
  and fiscal readiness uses English sample rejection messages. The counter handover tests use
  English zone names and still reference the shared `Tarta` dish.
  The server alert, device, kitchen, station and till suites A2188 took off
  `scripts/english-only-still-to-clean.ts` use English table, dish, device and customer samples.
  They keep Veri*Factu names, fiscal error codes, the fake AEAT's Spanish refusal text, the
  kitchen ticket's and printed invoice's Spanish wording, accented sort, wrap and character-table
  samples, unit names given per language, workforce-es's `convenioConfig` table, es-ES locales,
  Spanish street addresses, the seeded default station "Cocina" and the Spanish names their shared
  venues create.
  A2220 checks individual server tests for Find a Bill, first fiscal document download,
  first fiscal hour, certificate diagnosis, fiscal readiness, filing, full comp, invoices, issuance,
  list unit price and live conflict recovery. The [counted exceptions](../../packages/db/src/english-only-server-fm-keeps.ts) and
  [shared fiscal exceptions](../../packages/db/src/english-only-server-am-keeps.ts)
  keep fiscal fields, translated output, accent searches and byte-length inputs.
  A2202 moves some of the server tests for node entry, order portions, bill moves, provisioning, the till API, working orders, invoice delivery, receipts and recovery to
  individual checks. The [server exceptions](../../packages/db/src/english-only-server-nz-keeps.ts)
  name the translated text, accented inputs and module fields they keep.
  The Madrid seed baseline, payment, device, split and refund tests also have individual checks.
  Other helpers and screen expectations remain.
  In the dashboard tests, keep translated screen wording, native language names, accent
  checks, accented receipt text and fiscal wire names in `KEEPS_NON_ENGLISH`. Keep the
  multibyte input used to test the widget translation size limit there too.
  For media, shared, staffing, UI and UI core, keep the language and accent cases listed in
  `KEEPS_NON_ENGLISH`. The combobox keeps accented search and Spanish sorting samples.
  Change the loose sale name in `order-venue.ts` with its transaction receipt assertion. Change
  the beer name in `party-venue.ts` with the tests that look them up by name.
  Keep the language, search and multibyte cases in `KEEPS_NON_ENGLISH`, including Spanish
  screen wording and invoice samples used by the server’s paper and email checks. Preserve
  accented glyphs and column widths when changing receipt samples.
  Change Tarta and Vino in `apps/till/test/bill-pay-app.ts` and Vino in
  `apps/till/test/party-app-fixture.ts` together with the tests that check those names,
  including `till-app-pay-for-items.test.ts` and `till-app-parties.test.ts`.
  In the till, keep the translated refusals, badges and button labels listed in
  `KEEPS_NON_ENGLISH`. The till tests A2193, A2193-2 and A2212 took off the list use English
  samples and keep the till's own translated wording, the shared allergen catalogue's Spanish
  name, language names, official province and town names, accented names for the
  accent-insensitive search cases, and accented customer details the invoice save must keep.
  Review the till files still on the list.
  In setup, keep translated labels, local street prefixes and province names in the tests.
  Review the remaining setup tests separately from the two initial setup translation files.
  In provisioning, review the CLI and venue application tests with their shared samples.
  Continue package by package from `scripts/english-only-still-to-clean.ts`. Low priority.
  [Detail](architecture.md#a913s-fix-items-general-code-english-only)
  BillVenue's receipt printer, card readers and cash till use English display names.
  Local device-equipment and office-printer route fixtures use English printer and reader names;
  their shared BillVenue device names and venue/operation samples remain.
  Venue-service's test files are off the list: ordinary samples are English, fixed Spanish screen
  labels are read from its strings table, and the files that still need non-English text are held
  at their counts in `KEEPS_NON_ENGLISH`, each with its reason; staffing is next.

The detail also lists private staff, dish and record names still to check. The shared party venue uses Administrator for its staff display sample and station authorizer readbacks. The shared bill and order venues use Anna, Administrator and Sophia for staff samples. Local receipt-language, receipt-guests, till-receipt, promotion-endpoint and till-reroute fixtures use English staff display names. Remaining local venue seeds, including email and the other sale suites, should use `Main room`, as `setupVenue` does. The till-sale suite uses English venue, staff, product, extra, option and unit samples; its Veri*Factu names, es-ES locale, street address and two units' Spanish names remain. Current-order, order-group, order-draft, served, certificate, backup-settings and backup-room fixture names use `Main room`. Local published-menu, menu-patch, current-order, integrated-sale, delivery, pay-and-dispatch and stuck-payment fixtures use Administrator, Main room and Drinks where present. PartyVenue uses Red wine bottle and Water as staff keys, with customer Rioja crianza / Agua mineral and kitchen TINTO / AGUA unchanged. Shared dish samples remain in their helpers and consumers, including party bill-action, bill-move, arriving-dish and receipt-guest suites. Till-API bill-move/groups/fiscal-sale and order-portion filing suites still use Spanish display samples; fiscal-sale test descriptions, other shared-helper names and their consumers' dish selectors and screen expectations remain. Triage receipt-document fixture text there while preserving Spanish receipt output and locale checks.

## A1308. Rationalise the tables, background jobs, environment variables and files

The 25 November table audit found 174 tables. The schema had 144 of the 145 names in the
[design](../superpowers/specs/2026-11-02-rationalisation/README.md#4-the-one-picture), 24 later feature
tables and six kept by recorded decisions. A1325 retired `daily_closes` when Sales began reading
the day figures from recorded transactions. No removal was missed. `convenio_config` stays until
[A586](workforce.md#a586-each-persons-contract-terms). [A1325 PR](https://github.com/clintongormley/waitron/pull/4026)

- Run A1306 in a window when the lanes are paused. [History rewrite](ci.md#a1306-rewrite-git-history-to-drop-the-development-artifacts)
- Before go-live, connect a till to a physical box and cut power to the box. Record whether the till
  reports the box down within 35 seconds and starts its fallback reads. The earlier test froze the
  server process and left the socket silent.
  [Till connection plan, Task 4](https://github.com/clintongormley/waitron/blob/0a049fa0ff84a09bb0eb863af66338c63ebeb087/docs/superpowers/plans/2026-11-08-a1308-jr13-till-connection.md#task-4-measure-14-first-half--a-box-that-goes-silent)
- Measure the staff data download's first write-lock turn on a physical box and with cold
  storage.
  [Replay setup and targets](../superpowers/plans/2026-11-30-a1698-year-query-plans.md)
- Bench runs on Amazon (testing guide, "When the bench runs"). 4 December 2026, commit
  `b29e14dc704ffec4db7e23591784cb74dcbdd6c6`, `--days 2 --bills-per-day 30 --seed 1 --measures 2`:
  the starting result for those settings, all 13 cases `same`; on the test box in
  `/home/clinton/bench-results/20261204T193406-b29e14dc70-2d`.


## Decisions and deliberate limits

### Comment pruning

Keep comments for invariants or reasons the code cannot show. Prune on touch and sweep one package
per pull request (owner decision, 2026-09-23). Follow `CLAUDE.md` §1 for the sweep check. In fiscal
packages, run the golden huella and `inmutabilidad` suites unedited.

### Command answers stay available for till retries

Keep every saved `service_commands` answer because a manual till retry can reuse the same id
without an expiry. Reopen retention if measured disk use or query cost justifies it. Watcher decision,
25 November 2026 at 21:54.

### Bundle: Small checks and indexes that are cheap only inside A1308's fresh tables

The watcher dropped the `print_jobs.payload` column move on 25 November 2026. The old year-size
measurement predates the one-week payload sweep. Measure again if the current printer-down read
slows with many unresolved jobs. [Payload sweep](https://github.com/clintongormley/waitron/pull/3222)

**English names in general fiscal tests (2026-11-24, A974).** The A1308 fi1 rename map (#4087) keeps
this wording about private test names, including `registros` and `envios`, when its document check
reads this file. Private bindings and aliases use English. Keep schema and wire names as declared.

**Adjustment splits stay on the adjustment record (A1308 pa5).** A partial pizza comp with a free
extra split off a row without creating a matching `adjustment_lines` row. Receipts still need that
split. A whole comp records the price reduction for each extra it makes cheaper. A free extra
has no reduction, so a whole comp has no adjustment line for it. Configuration exports carry
adjustment reasons only, so configuration import never remaps these row IDs.

**Orders history keeps its own tables for good (owner, 2026-11-19).** Receipt-copy requests and invoice PDF downloads stay in their own append-only history tables, with their protections and the dashboard's live subscriptions, rather than moving into the activity log: "On 19 November the owner chose to keep Orders history for good."

- **Department receipt rasters stay cached** (watcher, 2026-11-15 16:45). On the designated test box, converting one wordmark inside a synthetic write transaction added 15.913 ms warm for decode/dither and 114.681 ms including rendition. The removal follow-up is retired..

**Venue identity (owner, 2026-11-02).** Cloud assigns its venue id; a box not connected to Cloud backs up where its owner chooses. A1308 slice 5 completes the removal of the old location object. Cloud, not the box, makes the id because one Cloud account can hold several venues and "a box-made id cannot be guaranteed unique"; inside the box the venue has no id, like the taxpayer row. A box with no Cloud id that pairs becomes a new Cloud venue; it is not attached to an existing one, and carrying a venue on means restoring its data, which carries the id (lane B's default, 2026-11-04, built as written).

**No locations (owner, 2026-11-01).** One venue per box; nothing new is built on a per-location idea: "Remove the location concept from the codebase entirely" and "Give this high priority so we don't build anything more on this concept."

<a id="a646--a-modules-page-where-the-administrator-switches-optional-modules-on-and-sets-them-up"></a>

**A646 — a Modules page where the administrator switches optional modules on and sets them up.**

Owner design decision, 2026-10-17 00:05 (Lane F archive/questions-to-2026-10-23.md:1169):
optional modules and card providers share the Modules page. Workforce and staffing stay mandatory
under A1002; Spanish workforce rules, Payments and Bookings use saved choices and a separate restart.
Watcher clearance, Lane D questions.md, 2026-11-14 14:22/14:40: Payments Off requires every provider
Off; installed optional sets keep migrating while Off, absent disabled sets stay absent, and earlier-payment
recovery continues. Unselected fiscal protection remains [open](#unselected-fiscal-modules-append-only-tables-are-neither-re-protected-nor-checked).
The owner withdrew Google sign-in from A646 on 2026-11-11; it is A1507 in [later.md](later.md#a1507-google-sign-in-built-in-through-one-waitron-owned-google-setup).
An export with an optional module Off loads on a new box with that module On and empty (owner, 2026-11-06 23:03, A1384).
See the [design](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/specs/2026-10-16-a646-modules-page-design.md) and [remaining-switches plan](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-14-a646-remaining-module-switches.md).


**A malformed path id keeps the status it answers today (A394 question 7, the watcher's decision of 2026-11-20 22:35 on the owner's delegation of 14:31; kept by the watcher 2026-11-24, not asked).**
An address whose id is not even well formed answers 400 `shared.invalid_id` on most routes; the A394
audit (read, not run) found the resource's not-found 404 on management-api and orders-api and 409 on
three till routes. The rule's 404 is not applied to it. The watcher's reason: such an id comes only
from a hand-typed address, never from the screens, and the change would have touched 179 calls to
the id check in 23 files (`git grep` on main, 2026-11-20), about 30 of them screening body or query
ids that must stay 400. A394-22, which would have made it 404 everywhere, is dropped.

**Three till refusals keep their statuses (A394-9, owner 2026-11-10: "Leave them, write it down (Rec.)").**
On the till, `service_zone.not_found`, `table.not_found`/`table.inactive` and `reader.not_found`
answer as they did before A394, a deliberate exception to the one-status-rule in
[conventions-data.md](../developers/conventions-data.md): each is raised in more than one of the
rule's situations (the address names it, the form names it, or a stored row does), so following
the rule would need a new refusal for each situation; no screen reads the number, and every screen
acts on the refusal's name. The trace is in the A394 plan, under A394-9.
Question 14 of the A394 plan, which recommended 409 for the till's no-reader case, yields to this
decision (watcher, 2026-11-20 18:11).

**No runtime planner statistics (A1469, watcher, 2026-11-10).** A box does not gather SQLite's
planner statistics (`ANALYZE` or `PRAGMA optimize`). On the bench's year of trading (days
361–362, with the `order_groups(number_party_id)` index), a whole day took 0.35 s a bill with no
statistics, 1.63 s with them, and 0.48 s with them plus three partial indexes; even then the filing pass's two reads of
waiting records still took 29 s each. Instead of statistics, a read that picks a worse index
without them names its index with `indexed by`: the two reads of `payments` by working order
(A1469), and the four filed-record reads of A1471 (#2711). Commands and result files: #2704 (with
and without statistics) and the A1469 payments PR (the partial indexes). Those figures were taken on
the bench server. On 10 November 2026 it and the box image's base, `node:26-slim` (a floating tag),
both ran Node v26.13.0 with SQLite 3.54.0 built without `ENABLE_STAT4`, so `ANALYZE` gathers only
`sqlite_stat1` there and the figures compare like with like (the command is in
[testing-guide.md](../developers/testing-guide.md#the-bench), under "Which Node and SQLite made a
result"). On a build with STAT4 (Homebrew's Node on macOS), the watcher's scratch test that day,
not kept, read a synthetic 360,000-row order-lines table by
`order_id = ? or parent_line_id in (select id … where order_id = ?)`: with no statistics it used
both indexes, and with `sqlite_stat1`, alone or with `sqlite_stat4`, it read the whole table.
Neither the reads named above nor a read filtering on a fixed value was tested.

With all three fixes (the `order_groups` index, the payments reads and A1471's filed-record reads),
days 361–365 of the year were traded again on 10 November 2026 with no statistics (A1474), at a
scratch commit: the bench's commit `8456ac2059` with #2715's and #2711's read changes applied and
the index created on the year copy by hand, since main's schema no longer opens that year. The empty venue's five days ran at the same scratch
commit; the before column is the run of that morning at `8456ac2059`. Median of the five days'
medians, in ms:

| Request                                   | Empty venue | Year, before the fixes | Year, with them |
| ----------------------------------------- | ----------: | ---------------------: | --------------: |
| `POST /api/pay`                           |        15.8 |                  157.8 |            16.2 |
| `POST /api/working-orders/:id/payments`   |        16.9 |                   78.6 |            17.2 |
| `POST /api/working-orders/:id/collect`    |        13.5 |                   74.0 |            13.8 |
| `PUT /api/parties/:id/allergy`            |         4.5 |                   60.5 |             4.2 |
| `POST /api/parties/:id/drafts/:id/submit` |        19.5 |                   49.8 |            19.3 |
| `POST /api/parties/:id/groups/:id/fire`   |        10.0 |                   39.8 |             9.9 |

All six are back to empty-venue speed. A day took 0.188 s a bill empty, 0.489 before the fixes and
0.249 with them; 0.024 of that is the bench's own end-of-day copy of the database, which a venue
does not make. Of the remaining 0.037 s a bill, half is in requests, mostly the print agent's job
claim (0.9 to 1.6 ms, 1.9 s a day) and the kitchen's ticket advance (1.1 s a day, in its slower
calls, not its median), and half is outside the timed requests; neither was traced to a statement.
Commands and per-day figures: the A1474 PR (#2729).

- **Official holiday names and English display names (A971, owner 2026-10-23).** Keep the published official name as the annual-rule key; choose the display name by the screen language. The country calendar supplies English names for holidays and area choices. A stored name absent from the supplied English-name inventory stays as recorded. This changes no stored holiday rule or database schema.

**A972 regional demos (owner, 2026-10-27).** Each regional demo extends Casa Delgado
with one menu section, a regional wine and its own staff. Build Catalonia first,
shared with the Balearic Islands, then Valencia, then Galicia. Give each region a
restaurant name; update an untouched default when the postcode or province changes
and preserve a name someone has typed. **A1458, owner 2026-11-08:** staff and kitchen
names now follow the seed's English/Spanish language, keeping regional translation data and
customer maps. A1458's later setup slices add the explicit working-language choice; until then
the existing resolver supplies it. This replaces A972's demo-only regional-name override;
the A918 starter-content policy below stays separate. The
[design update](https://github.com/clintongormley/waitron/blob/cb1aeeb7b2/docs/superpowers/specs/2026-10-27-a972-demo-data-per-country-and-region-design.md)
records the four answers. Spain owns its demo records and pictures behind secondary
exports; ordinary browser entries stay separate. Madrid keeps its frozen database
comparison. Catalonia and the Balearic Islands share Can Delgado; Valencia uses
Casa Delgado de l'Horta and Galicia uses A Casa Delgado. No further country demos
are included in these five cuts. The [implementation plan](https://github.com/clintongormley/waitron/blob/cb1aeeb7b2/docs/superpowers/plans/2026-10-27-a972-demo-country-region.md)
records the delivered scope; live seeded-screen qualification remains separate.

**A963 recipient addresses (owner, 2026-10-20; extended 2026-10-28).**
The recipient may live in any country; Spain's pack owns Spain's address-completeness rule. The separate country code
selects the country name in the receipt language for thermal receipts, A4 invoices and the till
ticket; order details use the screen language. Recorded address text is rendered unchanged,
followed by the country line, without recognising or rewriting older address spellings.
The owner's 2026-10-28 identifier ruling requires one accepted identifier: a Spanish NIF, or a
document with its actual type and issuing country. Postal country never selects the identity.
Only a Spanish NIF is normalized and checked against Spain's rules; foreign document values
retain their spelling within the filing schema's limits. The owner authorized extending the
recipient builder; the completed invoice PR remains the owner's to land.
[Original implementation plan](https://github.com/clintongormley/waitron/blob/cb1aeeb7b2/docs/superpowers/plans/2026-10-27-a963-invoice-address-country.md) and
[foreign-recipient rework](https://github.com/clintongormley/waitron/blob/cb1aeeb7b2/docs/superpowers/plans/2026-10-28-a963-foreign-recipient-rework.md).

**A918 starter content in the venue's languages (owner, 2026-10-19, 2026-10-20 and 2026-10-27).**
The owner: "These default starter names in the general module should be in English only, and
should be translated into Spanish and catalán etc when the box is set up only" (2026-10-19); "each
module ships a translation file of its starter names (beside its screen translations), and setup
writes every language the venue uses from it; the English-only check is taught to allow those
files …" (2026-10-20); and, relayed on 2026-10-27, that rows holding one name "are written at
setup in the venue's staff language, the same for everyone; existing venues keep their rows".
So each package that writes starter words keeps them in its `src/starter-content.ts`, keyed by the
English; a field holding a name per language gets English plus the venue's starting content
languages the file carries; a field holding one name gets the staff language. A unit's staff name
shows only in the unit editor, the translation gap report and where a unit's name is blank; the
units list and product screens show each person's own language. The rule's home is
[conventions-data.md](../developers/conventions-data.md#general-code-is-english-only); the
reasoning is in [2026-10-27-a918-starter-content-translations.md](https://github.com/clintongormley/waitron/blob/cb1aeeb7b2/docs/superpowers/plans/2026-10-27-a918-starter-content-translations.md).

**A646 module controls and Google access (owner, 2026-10-17).** The revised design is agreed:
Enabled-default menu, Add a module selects Disabled, row-menu Configure/Disable, a Configure
modal, red in-row reasons and settings saves separate from Enable/Disable. Disabling Google
protects every active administrator: the applying administrator gives fresh non-Google proof;
every other active administrator needs supported recorded password/passkey enrollment. Planning is authorised by the watcher's 2026-11-01 note; build waits for A739 and starts with retained disabled-module protection.

2026-11-11 scope update: the [current A646 entry](#a646--a-modules-page-where-the-administrator-switches-optional-modules-on-and-sets-them-up) supersedes these Google and build-order parts.

**Practice-sales operation descriptions (owner, 2026-10-23).** Under the owner's approval,
the demo-test provisioner's practice-sales golden now uses the English operation description
(`apps/server/scripts/demo-seed/testing/provision-venue.ts`).

**Operator procedures survive the go-live planning cleanup (owner, 2026-10-21).**
Keep operating steps in permanent docs, outside `docs/superpowers/` and `docs/handoffs/`.
The [procedure directory](../operations/operator-procedures.md) and its
[22 October source audit](../operations/planning-procedure-audit.md) retain current workflows
and A760’s approved, still-gated one-time procedure. Recheck newly added procedures before
the go-live deletion; future design commands are not current operating instructions.

**What slice 1 left (#490 and the preparation tasks):**

- **Declined, with reasons:** writing `moneyNum` in `packages/workforce-es/src/convenio.ts` as
  `cents / 100` — it would put a second copy of the money scale outside `packages/shared/src/cents.ts`
  and the files `packages/shared/src/conventions.test.ts` checks (P5, #531); and one constant for the
  `10000` literals — four sit in check constraints, where only `sql.raw(String(n))` renders the
  number, and a constant that works only through `sql.raw` is a trap for the next tidy-up (P6,
  #529).

### Three shapes the read connection does not cover

**Three shapes the read connection does not cover — OPEN (stated 2026-09-23, task N3, PR #493).** A
transaction opened by RUNNING `begin` as an ordinary statement is not one the store is told about —
Drizzle's own migrator opens one that way — so a read concurrent with it still lands on the writer.
A write issued from outside a running body while one is open is re-run on the writer, where it joins
that transaction if it is still open and commits or rolls back with it, which is what one connection
did; in the moment after the queue's `commit` and before the body has ended, none is open and the
write commits by itself. Nothing refuses it. And `readOnly: true` refuses a write to the database
FILE, not every write: measured 2026-09-23 on Node v26.7.0, `create temp table` SUCCEEDS on such a
connection, so a temporary table written from outside a running body would land on the reader and
stay there — and the same holds for an `ATTACH` of a file that exists (one of a missing file is
refused, errcode 14 — measured by #568) and for any connection-scoped pragma, because all three
change a CONNECTION rather than the file, so nothing refuses them and nothing routes them back. A
temporary table and an `ATTACH` have no site in this tree (searched 2026-09-23). The two
connection-scoped pragmas that run on a request path, both `pragma defer_foreign_keys = on`, are
each issued INSIDE a running transaction body, which is exactly where the routing sends a statement
to the writer: `importConfigurationTables` (`packages/provisioning/src/configuration-transfer.ts`)
runs in the provisioning transaction, and `queueAccountRecovery` (`packages/identity/src/account-action.ts`)
runs in the password-reset route's `withTransaction` body (`apps/server/src/management-account-routes.ts`).
**Next action:** none needed while that holds; a temporary table, an attachment or a connection
pragma issued from OUTSIDE a running body has to be put on the writer deliberately, and a guard for
that does not exist. Also left by #493's review: the case pinning the adapter half of the window fix
lives in `packages/store/src/index.test.ts`, not beside the file it reverts
(`packages/store/src/node-sqlite-adapter.ts`).

- **One rule for the old table permission questions (owner, 2026-11-06).** The A805 audit left one "decide this table's restriction" question per table. For non-tax tables, no new database refusal is added unless someone shows how a wrong delete or update could really happen. That closed the questions for: `bookings`, `card_readers`, `menus`, `change_log`, `convenio_config`, `departments`, `devices`, `employments`, `floor_zones`, `incidents`, `join_requests`, `kitchen_stations`, `management_sessions`, `menu_items`, `node_membership`, `persons`, `print_agents`, `print_jobs`, `printers`, `products`, `scheduled_runs`, `sessions`, `ticket_items`. The tax and card tables' refusals go into A1308.

## Cloud's shared UI release still needs dependency updates and portal qualification

**Cloud's shared UI release still needs dependency updates and portal qualification.**
Waitron's [release workflow](../../.github/workflows/publish-ui.yml) checks and publishes
the private package on main pushes changing `packages/ui-core`. Its
[first publication](https://github.com/clintongormley/waitron/actions/runs/42376444927)
released `@waitron-io/ui-core@0.2.1` from `47dda656b641794051c64d3752937ea7f2929f51`.
The downloaded registry tarball records that source commit and carries both licence files;
package metadata still reports private visibility and the Cloud repository association. The
[release guide](../developers/shared-ui-preparation.md) explains local inspection.
Cloud's D579 owns dependency updates, the seven-day lag check and portal/image
qualification under the [approved simple release plan](https://github.com/waitron-io/waitron-cloud/blob/main/docs/superpowers/plans/2026-11-06-simple-private-ui-release.md).

## Guard asynchronous work sharing one transaction

**Guard asynchronous work sharing one transaction.** Await helpers in turn; the adapter warns
that overlapping asynchronous nested transactions can release savepoints out of order
(`packages/store/src/node-sqlite-adapter.ts`). The enforcement gap remains open.
A per-connection runtime guard with async-context and open-parent tracking was tried on
`fix/f-async-tx-guard` (`9c934f305c`), then parked by the watcher, 2026-11-17 00:14; it is not shipped.
Run-it probes found a late child restoring a finished ancestor and refusing later writes
(`~/waitron-campaign-f/receipts/async-tx-guard-20261116/run-it-b.md`); after that correction,
catching the sibling refusal could still commit a child's late write outside the transaction,
and legitimate callbacks were wrongly refused (`settlement-a.md`, `settlement-b.md` in that folder).
The simpler proposed next step is a source-reading test flagging `Promise.all` over a
`Transaction` inside `withTransaction` bodies — weaker than its name: source matching would not
prove that aliases or indirect helper calls are sequential. Do not build it yet (watcher).
See `docs/developers/conventions-data.md`, "Multi-table writes share ONE transaction".
