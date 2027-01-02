# Product names, variants and the product editor

A product is sold by three different audiences at once. The waiter hunting for it on a till button
wants the name the venue uses in the kitchen doorway. The diner reading the receipt wants it in their
own language. The cook reading the ticket wants whatever fits on 42 characters of thermal paper.
Those three are not the same string, and trying to serve all of them from one field is what this
model replaces.

So a product carries up to three names, and so does each of its variants.

Waitron also keeps hidden products behind custom items (`custom_item_key` set). A read that offers
every product to a person leaves them out (`notCustomItem`, `packages/menu/src/variant-fallback.ts`);
nothing checks that a new one does. Pricing, reporting and kitchen routing still find one by its id.
No list offers their ids unless one has been placed. The managers' routes that change, place or
delete a product answer a request naming one as they answer an id that names no product
(`manageableProduct`, `packages/menu/src/variant-fallback.ts`; the product editor's reads and save,
`packages/menu/src/product-editor.ts`, answer `product.not_found`).

You create a product independently of menus. `products` has no menu ownership; `menu_items` offers it on each menu, with that offer’s price.

## The three names

| Name | Stored as | Who reads it |
| --- | --- | --- |
| **Name** | `products.name` — plain text, `not null` | Staff. The dashboard, the till's product buttons and basket, a table tab's line list, the sales reports, the image library's "what uses this photo" list |
| **Customer-facing name** | `products.customer_name` — a language map (JSON), nullable | Diners. The printed receipt and invoice, and the published edition in Customer menu. The till's menu search also matches it, but shows the staff name |
| **Prep station name** | `products.kitchen_name` — plain text, nullable | Cooks. The station ticket and the prep station display |

A variant is itself a `products` row whose `parent_id` names its parent, so it carries the same
three in the same three columns.

Two rules govern how those six fields become one displayed string, and both of them live in
`packages/shared/src/menu-document/product-presentation.ts`. New option answers use the shared customer-text
resolver for their list and label separately; recorded answers use the snapshot readers described
under _What a sold line freezes_ below.

**Each name falls back on its own.** A blank customer-facing name falls back to Name; a blank prep station
name falls back to Name. For a newly selected product, `customerPresentationText` prepares its
default customer text or its staff name before pricing; a relative variant resolves from its own
fields. `defaultLanguageDescriptions` then repeats the prepared default wording under the receipt
keys. Stored snapshots use the readers described below. Customer and prep station names do not fall
back to each other: a product with a customer-facing name but no prep station name still prints its
staff Name to the station.

**Name a variant relative to its product.** Give Seagrams Gin and London Gin variants called
Single or Double. A standalone line shows `Seagrams Gin (Single)`: the product and variant's
staff names on the till and tab, customer names on the receipt, and prep station names on station
paper and screens. Each half falls back independently to its own staff name. A product without
a variant keeps its name. Where the product is already shown — a variant picker, editor table,
or nested top-sellers row — the variant's own relative name is enough.

**Active product names are unique among products; active variant names are unique within their
product.** You can give Seagrams Gin and London Gin a variant named Single, and you can also
have a product named Single. Two active products called Single, or two active Single variants
of one active product, are refused with `product.name_taken`, ignoring case and surrounding
spaces (`packages/menu/src/product-names.ts`). A save that preserves an existing clash
without creating another keeps the existing behavior.

You can name a product `Gin (Double)` even when `Gin` has a `Double` variant: the saved-name
checks permit both, and their displayed labels match. A held-group summary combines quantities
with matching display labels while retaining the individual line ids (`listOrderGroups`,
`apps/server/src/order-group-reads.ts`). Choose different saved names if you need distinct labels.

Product and single-variant saves scan the active names in the same parent scope and compare
`foldName` results. A whole-family save compares the submitted variant names with one another and with unlisted active variants.
Configuration imports compare names directly too, grouping products separately from each
product's variants (`validateMenuConfiguration`, `packages/menu/src/configuration-transfer.ts`).
An import requires text for each category and product name. If it supplies `active`, the value must
be 0 or 1. Any product, category, section or folder colour it supplies must be a palette name or
null. It refuses a variant that stores its own category or colour. The refusal is
`setup.request_invalid` with the field that failed.

You store one allergen declaration. Saving sorts cereal and nut kinds and removes repeats;
`null` means you have not reviewed it, while `{}` means you reviewed it and declared none.
The product’s diet labels come from `dietaryDeclarations`. Deleting products, menus and photos
writes no deletion entry in `activity_log`. The staff personal-data download and the old box’s data workbook
still include earlier activity while the box keeps it (`apps/server/src/personal-data-staff-actions.ts`
and `apps/server/src/old-box-data-since.ts`).

The three resolvers, one per audience:

- `staffPresentationName` — the product's staff name followed by its relative variant in parentheses. Takes only the two staff
  names, so a caller holding a row with nothing else on it does not have to invent four empty fields.
- `customerPresentationText` — applies the blank-falls-back-to-Name rule to the customer-facing
  maps, and hands back the product's map and the variant's map still separate.
- `kitchenPresentationName` — the product and relative variant's prep station names in the same format,
  each falling back to its own staff name. Like `staffPresentationName` it takes no
  locale: a prep station name carries no per-language text, so there is nothing to resolve against.

Turning the two frozen customer maps of a sold line into the one label a receipt prints is
`joinCustomerPresentationText`, which is separate because its callers are rendering something
already *sold* — see below.

## Filling missing customer names together

When several items lack the same language, open its missing count from Translations.
Missing in starts with that language. You enter customer-facing text without changing staff or prep station names. With English
as the main language, you can save Spanish “Limonada para clientes” and leave English blank. Each
missing language remains reported until you enter its own text; a fallback hint does not fill it.

A shared product, variant, option, extras list or unit changes wherever that definition is
used in the working menus. A folder included in a menu keeps its own name override; translating
that folder changes that inclusion. Check the menu preview and publish it separately to use
the new text on the till.

The `inline changes preserve publication and recorded names` cases in
`packages/menu/src/menu-publication.test.ts` and `apps/server/src/till-api.receipt.test.ts`
exercise this boundary. The menu case translates all nine kinds, reads both working menus,
checks the audience-specific name consumers and retains the published rows until explicit
publication. The server case files a sale, saves a customer name through the authenticated
translation route and reprints the recorded customer text. It compares the complete stored
sale, line, fiscal-record, invoice-series and publication rows before and after the save and
reprint. These checks cover those fixtures; they do not exercise an external filing service.

## Publishing and scheduling

You publish the working menu immediately or queue an edition for a later time. Each version's
frozen document stays in `menu_versions`; `created_at` and `created_by` record when and by whom it
was made; a requeued copy keeps its original creation time and person. One `menu_releases` row holds that version's current state: `queued`, `live`,
`superseded` or `cancelled`, and its activation time. Replacing a live version keeps its release as
`superseded`.

A due queued edition reads as live before the activation job settles it. The scheduled-editions
list still calls settled editions Activated; immediate publications stay out of that list.
Rescheduling records the old and new activation times and the acting person in
`activity_log`, under `menu_edition.rescheduled`.

## What a sold line freezes

A line freezes its names and its gross price when it is added, so editing a product does not
rewrite yesterday's receipt. A guest's phone looks product names up in the menu first
(`guestLineNames`, `apps/server/src/guest-line-names.ts`); the table below says when it shows the
frozen ones. A line eaten here files at the
dine-in rate in force on the day of the sale, below. A line taken away freezes no rate: it files
at its product's takeaway rate, read when the invoice is issued, and a takeaway set menu's price is
divided between its dishes (below). `working_order_lines` and `sale_lines` each carry:

- `name` — the product's staff name at add time; on a line sold as a variant, the PARENT's. On a
  line with no variant this is what the basket and a retrieved tab show after the product has been
  renamed or deleted; on a variant line they join it with `variant_name`.
- `descriptions` — the customer-facing text, resolved through `customerPresentationText`, then
  stored under exactly the venue's saved receipt languages (`settings.venue.invoiceLocales`), every
  key holding the venue's default content language's text, or that half's staff name where the
  default has none (`defaultLanguageDescriptions`, `packages/menu/src/default-language-text.ts`,
  called by `priceOrderLines`, `apps/server/src/working-order-pricing.ts`). A receipt prints the entry for
  the sale's names language (`namesLocale`, the first of `sales.invoice_locales`), else, through
  `resolveSnapshotText`, its bare language and then the non-blank entry whose language code sorts first
  (`receiptFacts` in `packages/orders-sales/src/receipt-facts.ts`, which gathers what the paper receipt, the
  till's receipt preview and the A4 invoice print), so it shows the same name
  whatever receipt language staff choose. An order placed before the venue's receipt languages
  change and collected after keeps the keys its lines were stored under (the case "accepts a change
  while an order is placed, and the order can still be collected" in
  `apps/server/src/venue-settings-api.orders-open.test.ts`), and prints through that fallback
  (the receipt test in `apps/server/src/receipt-document.test.ts` checks the sorted-first step and
  that a blank is skipped; the orders-open case checks what is filed, not a print).
- `variant_name`, `variant_descriptions`, `variant_kitchen_name`, `kitchen_name` — the chosen
  variant's own three names (`variant_name` and `variant_kitchen_name` as the variant row holds
  them, `variant_descriptions` resolved and stored like `descriptions` above), plus the product's
  (the parent's) prep station name. A variant with no customer text in any language resolves its own
  staff name, never the parent's (`customerPresentationText`,
  `packages/shared/src/menu-document/product-presentation.ts`). A staff name containing only spaces resolves
  to empty customer entries; the receipt still takes its separately frozen `variant_name`.
  Keeping both sets is what lets a report group variant lines under their parent.
  An extras item naming a variant resolves the published parent and variant independently in
  the current default language, then composes them (`offerModifiers`,
  `apps/server/src/working-order-pricing.ts`). Its child line carries that pair in its name fields,
  with no separate variant fields. The publication retains both original source maps, so a
  default-language change does not reuse wording composed under the previous default.
- `option_snapshots` — the diner's answers to the options lists this dish offered, each one frozen
  as the list's three names and the chosen label's three names. A working order line also stores
  the list's original id so a new list cannot claim an old answer
  (`OptionSnapshot`, `packages/shared/src/option-selection.ts`). An extras pick is
  not in here: it becomes its own priced child line, which carries the picked product's names in the
  columns above like any other line.

The open order's line names what it sells in `working_order_lines.product_id`: the chosen variant,
or the product itself when it has no Active variant. The filed `sale_lines` row keeps the frozen
names, and records the same product in its own `product_id` and a variant's parent in
`parent_product_id`, as plain values with no foreign key, so no menu edit reaches a filed
line. Neither table has a `variant_id` column.

**Eaten here, every line files at the dine-in rate in force on the day of the sale: the day the invoice is issued, or the earlier day the meal ended (`issueMoment`, below).
Taken away, a line files at its product's own
takeaway rate on that day, read when the line is rated.** `buildMenuDocument`
(`packages/menu/src/menu-document.ts`) writes no VAT rate into a menu version. A line added to a
held order or a tab stores its gross price, which is the same either way. The order's `working_orders.dining` picks
which a bill, payment or filing rates the line at; it is fixed once the kitchen has any of the
order, a payment has started or the order is no longer open (`working_orders_dining_fixed`); a
walk-up sale is priced at payment, from the version live then (`priceOrderLines`,
`apps/server/src/working-order-pricing.ts`), which leaves a line without rates, and is filed from the
lines it stored. Reading stored lines for a bill, payment or filing takes each line's rate list
from `readLineVatRates`
(`apps/server/src/line-vat-rates.ts`): eaten here, the venue area's dine-in list
(`readVenueVatRates`, `packages/menu/src/takeaway-vat-rates.ts`); taken
away, a product's line its product's rows in `product_takeaway_vat_rates`, or its parent's when a
variant has none (`readTakeawayVatSchedules`, `packages/menu/src/takeaway-vat-rates.ts`). No
publish is needed for a change, and patching a live menu (`patchLiveMenu`,
`packages/menu/src/menu-publication.ts`) cannot change it.

**An editor save that changes a product's takeaway rate writes it from the venue's calendar day of
the save, so a meal whose day is before that day keeps its rate** (plan
[2026-11-28-vat-rates-c.md](../superpowers/plans/2026-11-28-vat-rates-c.md), D1). The route works
the day out from the clock and zone issue reads (`takeawayVatDay`,
`apps/server/src/takeaway-vat-day.ts`) and `saveProductEditor` (`packages/menu/src/product-editor.ts`)
writes through `setTakeawayVatRateFromRows`, the step `setTakeawayVatRateFrom` runs after its own
reads (`packages/menu/src/takeaway-vat-rates.ts`): rows on other
days stay, and a rate equal to the one in force the day before removes that day's row instead of
writing one. A meal whose day is the save's day takes the new rate, open orders included. A
variant with no rows of its own first copies its product's rows that start before that day; going
back to its product's rate (`followParentTakeawayVatRateFromRows`, likewise) deletes its rows, and is refused
`product.takeaway_vat_history` when its own rate differed on an earlier day (`own_rate_before_today`) or
it has a row after that day (`scheduled_changes`). The save sends back the rate the editor read
(`takeawayVatRateWas`, read on updates only), which the editor's read works out from the same
clock and zone, answering while the time waits (`readProductEditor`'s `at`, handed in by
`apps/server/src/menu-products-routes.ts`): a field still at that rate, or at today's, writes
nothing; a change made when that rate is missing or no longer today's is refused
`product.takeaway_vat_changed`, carrying today's rate, so a stale draft cannot overwrite a rate
that moved. **While the start waits for its time, the save is refused `clock.unconfirmed` whenever
it needs the day**: when it would write a rate, and also when a product with a dated row is sent a
rate other than the one the editor read, even if that equals today's (an out-of-date draft); once
the time is confirmed that save goes through and writes no rate. A save that sends back the rate
it read, or leaves unchanged a product whose rows hold one rate or a variant with none, is not
refused. A new product's first rate is written with no start day, so creating a product is not
refused while the time waits.

**A product's takeaway rate on a later day is scheduled and removed through two routes of their
own, outside the editor's save** (plan
[2026-11-28-vat-rates-c.md](../superpowers/plans/2026-11-28-vat-rates-c.md), PR C2).
`PUT /management-api/products/takeaway-vat` takes `{ productIds, rate, from, seen? }` and puts
each product at `rate` from `from` (`scheduleTakeawayVatRates`,
`packages/menu/src/takeaway-vat-rates.ts`), all of them or none; a `from` before the venue's day,
a `from` on the venue's day in a request that names `seen`, or a variant with no rate of its own, is
refused `product.invalid`. Naming one product it answers 200 with that product's
`takeawayVatRate`, `takeawayVatRateWas` and `takeawayVatChanges` (`readTakeawayVatRatesOf`,
`packages/menu/src/product-editor.ts`); naming several it answers 204. `seen` is accepted only with
one product id (otherwise `management.request_invalid`): it is the rate the editor listed on
`from`, or null for none, and when the product's own row on that day holds anything else the write
is refused `product.takeaway_vat_change_gone` (`changed`).
With `correction: true` the same route records a wrong rate instead (`correctTakeawayVatRate`, same
file; plan [2026-12-01-wrong-vat-rate-report.md](../superpowers/plans/2026-12-01-wrong-vat-rate-report.md)):
`from` must be before the venue's day, the rate is written from the venue's day, and the answer
carries the recording's `recordingId`; `seen` is not compared. The same request sent again on the
same venue day answers the same `recordingId` and records nothing more.
`DELETE /management-api/products/:id/takeaway-vat-changes/:from?rate=` deletes the product's own
row on `from` at `rate` and answers the same three fields; it is refused
`product.takeaway_vat_change_gone` as `started` when `from` is not after the venue's day, and as
`changed` when the product holds no row of its own on that day at that rate. Both routes work the
day out through `takeawayVatDay`, so both are refused `clock.unconfirmed` while the start waits for
its time. The editor's read carries `takeawayVatChanges`: the product's own rows after the venue's
day, which the editor lists under the takeaway field.

**Taken away, a set menu's price is divided between its dishes when their rates differ** (owner,
2026-11-24; plan [2026-11-24-vat-rates-b.md](../superpowers/plans/2026-11-24-vat-rates-b.md)).
`issueMoment` (`apps/server/src/issue-moment.ts`) runs `shareSetMenus`
(`packages/menu/src/pricing.ts`) after a free item's share (`shareFreeItems`) and before
`rateLines`, so a set menu given a free item's share divides that share. Each covered dish weighs
by the à la carte price stored on its line when it was added
(`working_order_lines.a_la_carte_unit_price`); `shareByWeight` gives each dish its part, which
files at the dish's own takeaway rate, and the set menu's own row files 0.00. When the weighted
dishes share one rate that day, nothing is divided: the set menu's row files its whole price at that
rate, as eaten in. A set menu with no dish of any weight on the bill files whole at the highest
takeaway rate among the products its recorded copy can hold (`readLineVatRates`,
`apps/server/src/line-vat-rates.ts`, through `recordedProducts`, `apps/server/src/takeaway-set-menus.ts`). A supplement stays on its dish's row at the dish's rate,
a paid extra on its own row at its own rate, and neither is divided or weighed. Each filed row of a divided set menu stores its part in
`sale_lines.set_menu_part` (on the set menu's own row, minus what that row was charged after its
comps, discounts and any free item's share; null elsewhere), so a
row's sold amount is `line_gross − set_menu_part`. The ticket and its reprint (`soldGross`,
`packages/orders-sales/src/receipt-lines.ts`), a refund (`soldAmount`,
`apps/server/src/cancellation-refund-value.ts`) and the reports read that; a whole credit copies the
parts negated (`apps/server/src/cancel-credit.ts`); nothing divides again.

Each rate is a dated list, read for a date through `rateOn`
(`packages/shared/src/menu-document/vat-rates.ts`). Eaten here, the list is the area's
`dineInVatRates` in its country pack (Spain's in `packages/country-es/src/spain.ts`), and a legal
change ships as a new entry dated from the day it takes effect. Taken away, it is the product's rows
in `product_takeaway_vat_rates`, each starting on its `starts_on` day (null: from the beginning of
time). Issuing the invoice takes one clock reading, prices every line at the rate in
force on that reading's local calendar date, and dates the invoice with the same reading
(`issueMoment`, `apps/server/src/issue-moment.ts`). When the meal ended on an earlier calendar day
than that date (`issueOrderMoment`, `apps/server/src/sale-day.ts`), the lines take that day's rates
instead. An order invoiced after a change therefore pays the new rate if it closed on or after
the change's date, and publishing a menu early cannot bring a rate forward. Invoice-first issues at placing,
so it takes the placing day's rate, or, when the order is paid before it is placed, at payment,
taking that day's rate; an integrated card payment fixes its gross lines before the
reader and takes the rate when its record is issued after it (`finalizeCapture`,
`apps/server/src/till-sale.ts`). The
filed `sale_lines.vat_rate` is the percentage actually filed. A reprint or a replay rebuilds its
lines' gross amounts from the stored lines and takes its VAT breakdown from the filed record. The
line's reporting classification is recorded when the line is added, from the product's
classification then (`working_order_lines.classification`), and issuance copies it (menus spec
`2026-09-20-menus-categories-and-home-layouts-design.md` §11.4, its 2026-09-27 notes).

Because both customer maps (`descriptions` and `variant_descriptions`) had their fallback applied
*before* being frozen, neither falls back again at render time, except that
`joinCustomerPresentationText` and `savedNames` (`apps/server/src/collection-view.ts`) fall back to
the variant's frozen staff name for a variant map with no text at all. The prep station names are frozen raw and fall back when drawn, through
`kitchenPresentationName`.

**A new options answer resolves its list and label independently.** `buildLineExtras` and
`editLineOptions` (`apps/server/src/modifier-selection.ts`) prepare one customer-map entry under
the current default content language, using that language's text or that half's staff name.
They use `newCustomerText`, as does the till's `optionSnapshotOf`
(`apps/till/src/state/held-options.ts`). With English as the default and only French customer
text stored, a new answer freezes the staff wording. Its staff maps also keep one entry under
that default; prep station names stay raw.

An unchanged answer can retain a null customer map or a map under an earlier language. The
server's retained-answer comparison and the till's selection matching recognize these recorded
forms without rewriting them. A changed answer takes the new preparation path.

The recorded-answer reader, `customerOptionSnapshotLabels`
(`packages/menu/src/option-snapshot-labels.ts`), keeps its own fallback for those older
forms. It takes a nonblank customer map or otherwise the frozen staff map, then resolves the
requested locale, the default captured in the staff map's key, and finally another stored value.
It does not consult today's menu. `optionSnapshotLabels` uses the frozen prep station name or
the frozen staff name; `staffOptionSnapshotLabels` supplies staff wording. The till reaches
the kitchen and staff readers through `apps/till/src/widgets/option-snapshot.ts`.

None of these columns enters the fiscal hash, and none of them is sent to AEAT either. A filed
Veri\*Factu record has no line list at all — the goods reach it only as the sale's total, its VAT
breakdown, and one `DescripcionOperacion` string for the whole sale. Product issuance selects
that string from the department's `operation_description` column through
`apps/server/src/sale-operation-description.ts`, or, when the department has no usable
description, the installed fiscal module's default (`venueFields.defaults.operationDescription`,
Veri\*Factu's “Venta en establecimiento”); with neither, the sale is refused with
`department.operation_description_required`. A corrective for part of an invoice
(`filePartialCorrective`), a whole-bill credit (`creditWholeInvoice`), and the credit and full invoice
that make a receipt a full invoice, and the credit and new full invoice of a full invoice reissued
by Change customer (both `apps/server/src/customer-reissue.ts`), instead repeat
the description filed for the invoice they stand against: a receipt's full invoice once it has
one, and an invoice's replacement once it has one, as the fiscal module keeps it
(`filedOrCurrentOperationDescription`); the department is read only where the module keeps none.
Core passes a supplied
`operationDescription` to the fiscal backend as `descriptionOfOperation`. Sales, corrections
and replacements require that input; an explicit empty string stays empty. The
supplied cases are exercised by the core record suites;
`packages/fiscal-verifactu/src/backend.ts` files the selected string. These columns are
presentation columns, like `unit_name`.

Where each one surfaces:

| Surface | Reads | Code |
| --- | --- | --- |
| Receipt line — the goods identification, art. 7.1.e | the product and relative variant's frozen customer maps joined in parentheses | `packages/orders-sales/src/receipt-lines.ts` |
| Receipt — one `<list>: <label>` line under the dish | each frozen answer's customer maps, falling back to its staff maps | `customerOptionSnapshotLabels`, `packages/menu/src/option-snapshot-labels.ts` |
| Collection bag slip | Dishes, choices and extras use their saved customer-facing names in the first receipt language. Measured extras show the amount per dish. | `apps/server/src/collection-release.ts` |
| Station ticket | dishes, split-off extras and following extras read frozen prep station names, falling back to staff names; cross-references read prep station names; options answers read prep station names, falling back to staff names | `buildTicketItems`, `apps/server/src/kitchen-ticket-items.ts` |
| The rest of the order — "Also on this order" on a station's own ticket, on a ticket a printer shares between stations, and on the station screen's card — listing dishes at stations not on the ticket or card | the prep station names, through `kitchenPresentationName` | `readRestOfOrder`, `apps/server/src/rest-of-order.ts` |
| Prep station display and the expediter's pass | dishes, split-off extras and following extras read frozen prep station names, falling back to staff names; cross-references read prep station names | `readQueueSubItems` and `listStationQueue` in `apps/server/src/working-order-station-queue.ts` and `readPassRows` in `apps/server/src/working-order-pass.ts`; the pass reads `readPassRows` through `readScopedPassBoard`, `apps/server/src/pass-board.ts` |
| Make now, on the till that sent made-here items | the staff names through `staffPresentationName`, each option answer's staff wording, and each extra's frozen staff name. A repeated counted extra shows its count per dish first (`2 × Lime`). A measured extra starts with its amount per dish in the screen’s decimal mark and its unit in the screen language, in grams below one kilogram (`250 g Cheese`; see [Unit names on future orders](#unit-names-on-future-orders)) | `readMadeHereItems`, `apps/server/src/made-here.ts`, which sends each extra as data; written by `dishLine` and `extraLine`, `apps/till/src/widgets/dish-format.ts`; shown by `apps/till/src/widgets/make-now.ts` |
| Till buttons and basket | the staff names | `apps/till/src/widgets/product-name.ts` |
| A table tab's line list | the staff names, resolved server-side; each line also carries its customer-facing name (`customerName`), which this list does not show | `readTabLines`, `apps/server/src/stored-order-lines.ts` |
| The guest's bill on the till | customer-facing names, resolved server-side | `readTabLines`, `apps/server/src/stored-order-lines.ts`; shown by `apps/till/src/widgets/guest-bill.ts` |
| A guest's phone: the table bill and a collection order | customer-facing names in the phone's language where the venue offers it, else its default: the table bill from the area's current offers and its set menus' recorded copies, a collection order from the menu version it was placed on. Where those do not hold the product, the frozen names. Where they hold it with no text in either language, the table bill shows the menu's staff names and a collection order the frozen names, except that an extra sold as a variant shows the menu's staff names | `guestLineNames`, `apps/server/src/guest-line-names.ts` |
| A copied collection order's dishes in the till's Find a bill | the frozen staff names and each answer's staff wording, resolved server-side | `collectionPreview`, `apps/server/src/collection-view.ts`; shown by `apps/till/src/widgets/copied-bill-dialog.ts` |
| Sent on the till's table screen | the staff names, for each dish and each extra under it, resolved server-side | `readCurrentOrders`, `apps/server/src/order-group-reads.ts`, rendered by `apps/till/src/widgets/sent-orders.ts` |
| The floor's informational chip for a held dish that cannot be added anew ("Unavailable: Steak") | the staff names, resolved server-side | `readPartySignals`, `apps/server/src/table-signals.ts` |
| Till screens showing an options ANSWER | the reader each one names at the call site, kitchen or staff; the settled ticket instead shows the server's receipt preview | `optionAnswers`, `apps/till/src/widgets/option-snapshot.ts` |
| Top-sellers report | the product's frozen staff name, with each variant's own frozen staff name on a row nested under it | `packages/reporting/src/top-sellers.ts` |
| An adjustment record's `line_name` | the line's frozen staff names through `staffPresentationName`: the product and any relative variant joined in parentheses | `recordAdjustment`, `packages/adjustments/src/record.ts` |

Two of those rows are worth reading twice.

A cook sees the same dish name, options answers and extras whether the order arrives on paper or
on a screen: the ticket, the station queue and the pass resolve those through their station
wording. Each dish is
added from a zone's menu offer, which carries the product's and the variant's prep station names as the
menu's published version holds them (`priceOrderLines`, `apps/server/src/working-order-pricing.ts`), so a
short dish prep station name typed after publishing reaches all three surfaces on lines added once the
menu is published again. A blank prep station name shows the staff name, including the variant's staff
name on a variant line.

A venue with no service zone sells nothing. When the request supplies lines without a zone,
`POST /api/working-orders` and `POST /api/working-orders/:id/payments` with a
basket use the device profile's starting zone if the profile has a department. If that zone is
switched off or has left the department, they use the first usable zone in the profile's list
and refuse `device_profile.no_service_zone` if there is none. A profile with no department uses
the venue's counter-default zone and receives `service_zone.default_missing` when the venue has none
(`resolveHttpOrderZone`, `apps/server/src/till-order-zones.ts`; `resolveNewOrderZone` and
`readProfileZones`, `packages/venue-service/src/`). Public hierarchy Delete
refuses removal of the last usable profile zone and replaces a removed starting zone with a
permitted survivor. The fallback above still handles moved or invalid stored scope.

Every new order, including an empty bill, records its zone at creation. Direct server callers
use the same profile and counter defaults when they omit a zone. When order creation names a
delivery table, the order writer uses that table's zone.
Splits retain their source's recorded zone and payment flow. A missing source context refuses
the split; a removed order context refuses payment before filing. The creation and damaged-order
cases are in `apps/server/src/order-creation-zone.test.ts` and
`apps/server/src/till-api.unroutable-dish.test.ts`.

The top-sellers report groups lines under the parent's staff name, `sale_lines.name`, ranks those
products by quantity sold (name breaks a tie), and lists
under each one a row per `sale_lines.variant_name` sold with it — so "Wine by the glass" shows its
total with "175 ml" and "125 ml" beneath. The product's own row counts every line under its
name, including any sold as the product itself with no variant, and the report's row limit counts
products, not variants. It is a staff-facing report, so it shows the names staff use, not the
wording a diner reads on a receipt.

**Each surface shows ONE of a product's three names — staff, customer-facing or station — and a
fixture gives the three DIFFERENT text**, or the test passes whether the surface reads the right
name or the wrong one. Cost: a report reading the diner's wording, recorded above the fixtures in
`packages/reporting/src/top-sellers.test.ts`.

New option answers resolve an existing customer map before freezing it. If that map is absent,
the snapshot keeps it absent and stores the staff name separately; the customer reader uses
that frozen staff name. Neither path needs today's menu to read the answer later.

## Unit names on future orders

Give a unit you add its own staff name and abbreviation. Translated names and abbreviations can both
be empty. `unitPresentation` resolves each field from an exactly requested enabled regional
version, its main language, the default, then its staff value. The two fields resolve independently.

A newly priced line uses the published unit facts: its receipt map holds the default abbreviation
or staff abbreviation under the default key, while its line context holds the full unit name.
The server prepares these through `prepareUnitSnapshot` and `newCustomerText`; the till uses
the same preparation for previews. Changing a unit requires publication before new orders use
it. Retained lines and reprints keep their recorded maps. For a sent
dish, `readStaffUnitNames` (`apps/server/src/staff-unit-names.ts`) adds the unit's words in the menu's
other languages to what the box sends the table's and bill's rows, Counter previews, floor collection jobs, incoming transfers, the pass, the station queue and Make now,
while the unit's word in the recorded language is unchanged; nothing it adds is stored or printed. For one
of Waitron's own units the box also sends its code, `hardwareUnit`, and a staff screen writes an amount's `g`, `kg`,
`mg`, `ml` or `l` from that code. When you reopen a parked order, the till uses the saved code, or the saved
abbreviation for a venue's own unit, and whether the line was counted in portions. The parent, added-extra, retained-pick
cases in `apps/server/src/working-order.test.ts` and `working-order-held-write.test.ts`,
and the complete stored-row
comparison in `apps/server/src/till-api.receipt.test.ts`, exercise these boundaries.

## The translation gap report

When you leave a translation blank, it remains a gap even if a staff name makes the item
readable. The report checks every enabled main language, including the default. Regional versions have
no gaps: blank fields inherit their main language. A product with staff name “STAFF Product”
and no customer-facing text appears once under each enabled main language.
Null, empty, whitespace-only and disabled-language-only maps all leave those languages missing.
Changing the default remains independent of completeness.

The report covers products, variants, options lists, options labels, extras lists, menu and
set-menu roots, owned sections, included-menu folders, the units a venue adds and active courses. It leaves out
the built-in units, which nobody can translate: `namedRows` skips a unit with a code. In the
dashboard, course counts and edits require permission to configure the venue. A unit is missing a language when either its
name or its abbreviation is blank, and counts once when both are missing. Its row uses its
separate staff name. The staff pair never becomes translated text. Categories carry a plain
staff name and have no translated field to report.

An included-menu folder with no name override leaves the missing text on the included menu's
root row. With overrides, its own entries replace the root's entries in those languages, and
other languages still inherit their text. Clearing an override through the normal folder editor
removes that entry and reveals the root's text. The include remains eligible while it shows
sections directly, because it can show its folder again.

`content-translation-candidates.ts` shares the ownership and activity query across the full
report, count summary and translation target reads. Discovery excludes deleted products and
variants, variants under deleted products, disabled lists and their labels, and sections or
includes whose owners, roles or root identities do not match. Direct translation reads still
allow retained rows of deleted products and variants. The stored text's blank check uses JavaScript's trim
character set in SQL as well, so tabs and nonbreaking spaces remain missing text. Translate all
uses that same whitespace rule when collecting and storing name suggestions.

`listTranslationGapReport` returns the full per-language gap lists, with staff names and parent
identities. `listTranslationGapCounts` returns one `{language, count}` row per language, zero counts
included, in one database read. A row adds `outOfDate` when that language has items whose translation
is out of date. Both use the same gap query and count an item at most once per language.
`listContentTranslationGaps` retains its menu-specific identifiers and a variant's product id
for its internal callers, with the same discovery rules.

A translation is out of date when the main-language text it was made from has changed and it has
not. Its `TranslationCell` then carries that old text as `was`; the save's `expected` value never
includes it. An included-menu folder compares its own main text only, never the one it inherits.
Saving a translation through `saveContentTranslations`, the same text too, settles it, unless the
unchanged text carries a `suggestionId`, which only dismisses that suggestion. Accepting an offered
spelling correction of the main-language name there makes no translation out of date, and leaves one
that already was. Accepting a spelling correction on an out-of-date translation settles that
translation, because it saves a new text.
The old names come from [`translation_sources`](conventions-data.md#old-names-are-kept-by-triggers-not-by-the-forms).

Media and Adjustments contribute their name queries, writers, permissions and editor links through
`WaitronModule.contentTranslations`. The server supplies the active contributions when it assembles
the translation routes and worker. An image with no saved name uses its file name in the editor
and waits for manual entry. An image name save advances its image revision.

On Translations, the missing count opens Missing, the suggestion count opens To review,
the amber out-of-date count opens Out of date and the language row opens Everything.
Each starts with the selected language and shows the main language alongside it. Use Languages, Show, Kind and Search to change the list.
The last item in Everything has Save instead of Save and next.
The required-language warning counts every gap. Missing leaves out names with a waiting
suggestion. A unit still appears if its abbreviation is blank. The count response includes
`missing` when it differs from the full `count`.

The editor shows the old main-language name in amber under each out-of-date translation. When
nothing is typed, suggested or undone and a language shown is out of date, the button says Keep as
it is. It saves the same text again for the out-of-date fields shown, which settles them. It also
deletes any suggestion stored for those names. Languages not shown stay out of date.

Review opens one item at a time. Save and next submits only what was typed, suggested or undone in
the visible languages, dismissing suggestions you undid. Other out-of-date languages stay out of
date. Skip and the back arrow leave suggestions waiting.
Corrections to customer names appear alongside other suggestions. The item name links
to its editor. If a staff spelling note is all that remains, choose Everything
to see it. The note alone does not put the item in Review.

Accept all reads the offered names across suggestion pages. By default it fills blanks.
Separate switches include replacements and main-language corrections. Each checked save
keeps an item together. If a later save fails, earlier saves stand.

The Translations page reads count summaries through
`GET /management-api/content-translation-gaps`. The editor reads one item at a time through
`GET /management-api/content-translations` and uses `GET /management-api/content-translations/cells`
for additional fields. One `PUT /management-api/content-translations` submits the selected fields together, each
with its item, language, field and saved baseline. Clearing a saved value sends `text: null`;
the editor omits unchanged fields. The route also accepts a name with its unchanged value and
a `suggestionId` to dismiss that suggestion alongside other edits. A retry with that ID leaves
a replacement suggestion in the same language waiting.

For the full sequence of items, use `GET /management-api/content-translations/references`.
It returns the kind and ID of each permitted match in kind order, then by ID. Choose
`show=review` for items with an offered suggestion in a selected language, `show=outdated`
for items with an out-of-date translation in one, `show=missing` for gaps in those languages or `show=everything` for all matches. Repeat `language` for
each selected language. You can also narrow the list by `kind` and `search`.

You can save more than 100 fields together for one item. A save spanning several items
admits at most 100 fields. Both have a 262144-byte request limit.
The Save route bounds each raw non-null value at 4096 UTF-8 bytes before trimming; the editor
sends trimmed values. The ordinary map validator trims before applying its normalized-value
bound. A direct API caller must account for surrounding spaces in the raw Save limit.
An uncertain Save retains the exact batch for Retry these changes. Review these changes restores the
submitted fields for explicit per-field decisions before a different request can be prepared. An
uncertain Keep as it is retains nothing: the editor reads the item again and says the save could not
be confirmed.

Translate all at the head of the Translations page asks Waitron Cloud for every enabled main
language in which an item has no customer-facing text, the default language included. Its
results are suggestions: they fill empty fields as drafts and reach no diner until someone saves
them. Translate all asks again for missing names when you change a dish’s staff name
or a nonblank main name used for the suggestion. When you save the exact spelling correction
offered for that main name in Translations, you keep the other languages’ waiting suggestions,
including those for folders that inherit the name.
The next run compares their source with the corrected spelling.
If a translation based on the old spelling arrives after the correction, the next run asks for it again.
Changing the main language alone leaves the suggestions current. The comparison still uses
the original language. If its name was blank when sent, neither filling it nor later editing it
invalidates those suggestions.
Suggestions saved without a record of the staff name are requested again on the next run.
A venue's own units receive suggestions for their names; abbreviations remain manual. Use fix rechecks
the saved cell before staging a language-name correction; staff-name corrections link to the
ordinary editor. When the staff name no longer contains the reported typo outside the corrected spelling, the note disappears
and the next Translate all removes it from storage. All names makes corrections visible on otherwise complete rows. Before starting
a run, the box refuses more than 20 enabled main content languages. The page and editor
read suggestions through `GET /management-api/content-suggestions`. Opening the editor leaves
the notice in the bell. Changing a source name can make its suggestions stale and remove them from the count. After a run stops, the first suggestion
page and the ready notice count each item once across languages. This includes current spelling
corrections to entered customer names and suggestions from earlier runs. Staff notes and corrections
to inherited names do not count. The first page also reports counts by language. The raw run
reader counts stored text rows. Continuation pages omit the run
summary and the browser retains the first page's summary. A Discard waits up to 30 seconds before
showing a timeout and releasing Save and retry; that timeout does not confirm whether deletion
happened on the server.

## Content languages per region

Choose the main, offered and default receipt languages in **Venue settings → Languages**. The window previews
the effects on kitchen ticket wording, new receipt names and missing translations. Its one Save
uses `PUT /management-api/venue-languages` with the opening values of the fields you changed. The
card lists the receipt copies the till can offer.
If another session changed those choices, close and reopen the window to review the latest values.
Open Translations under Products and menus for counts, the editor and Translate all.

A canonical tag containing a variant, such as `sl-rozaj` or `ca-ES-valencia`, is an independent
main content language. You can enable it and choose it as the default without enabling its base.
Tags with only a region or script remain versions of their base language: `en-US` still needs `en`.
Alternate variant tags remain independent, so editing one leaves the others stored separately.
Country packs supply the picker’s tagged variants through `officialLocales`, and may supply short
names through `contentLanguageNames`. Staff screens pass this installed pack data to the shared
naming helpers; absent a pack name for the interface language, the runtime’s name is used.
The shared helpers contain no named-language exceptions. Spain supplies a short Valencian name
in English, Spanish, Catalan, Galician and Basque. The picker and saved lists use the pack’s
[Galician](../../deploy/third-party/unicode-cldr/README.md#galician-language-names) and
[Basque](../../deploy/third-party/unicode-cldr/README.md#basque-language-names) names for Spain’s
five receipt languages and other languages in those lists.
The pack also supplies “galego” and “euskara” in their own languages.

When you copy a Prepare configuration into a fresh Live venue, the imported content-language
setting must keep the languages required by the bundle's country and province enabled. You can
still choose another enabled main language as the default. The menu checks the saved setting
before staging replaces an earlier artifact. Before the import replaces database rows, it also
checks the destination venue's country and province, which may differ from the bundle's.
Malformed saved language lists and defaults are refused as `content.languages_invalid`;
a missing required language is `content.language_required`. The regional and retained-artifact cases run in
`packages/provisioning/src/configuration-transfer.content-languages.test.ts` (A989).

**2026-10-17, A682:** Spanish stays enabled throughout Spain, including the Basque Country,
Navarre and an unknown province. This is an enabled-language rule: you can save blank Spanish
customer text and it remains a gap. Other regional defaults, additional enabled languages,
notices and receipt choices keep their separate rules. This supersedes the Spanish exceptions
in the historical decisions below.

**2026-10-08, A419:** Valencian is a separate content language, `ca-ES-valencia`.
Spain offers it alongside Catalan. New venues in the Valencian Community start with Valencian
as the default, Spanish and English; Valencian and Spanish are required there. Existing Catalan
text remains under `ca`: it is neither moved nor used as an implicit Valencian translation.
Missing requested text still falls back to the venue's configured default. Receipt languages
and interface translations keep their own choices. This replaces the Valencian parts of the
2026-10-06 decisions below.

The owner's decisions (2026-10-06 ~17:23, W109; built in W109-6, #1320, and W109-4, #1322), for real
venues and the demo. As relayed in lane A's queue (`~/waitron-campaign/queue.md`, WATCHER
NOTE of 17:23 above W109-1) and `~/waitron-campaign/questions.md` ("2026-10-06 17:23 — OWNER
ANSWERS"):

- Required content languages, in Spain's pack, for real venues too: _"every area not named below:
  **Spanish** required"_ (_"service must be offered in Spanish even where the law does not require
  Spanish on printed menus"_); Catalonia Catalan and Spanish (unchanged); Valencian Community
  Catalan and Spanish (unchanged), _"'Valenciano' is Catalan (`ca`) for now"_, foreign-language
  notice kept;
  **Balearic Islands Spanish + Catalan**, _"Stricter than the law … the owner's choice"_ (the law
  asks for one official language, `docs/compliance/regional-language-rules.md`); Galicia Galician +
  Spanish (unchanged), two-foreign-languages notice kept; Basque Country and Navarre _"no change"_.
- _"English is switched on (not required) in every region. A NEW venue starts with its region's
  required languages plus English"_ — no more Catalan in Galicia or Madrid.
- _"The demo fills exactly those languages."_
- Default content language (owner "a"): the regional language wherever one is required (Catalan in
  Catalonia, the Valencian Community and the Balearic Islands; Galician in Galicia), Spanish
  elsewhere; the venue can still change it.

Historical implementation (W109-6), before A682: Spain's pack requires Spanish in every area it
does not otherwise name and Spanish + Catalan in the Balearic Islands, defaults to the regional
language in the Valencian Community, the Balearic Islands and Galicia, and a new venue starts with
`resolveInstalledStartingContentLanguages` (`packages/country-packs/src/registry.ts`): its default,
its area's required languages, then English. The dashboard's required-language messages now say
Waitron keeps the language enabled for the region, not that the region requires it. The new rules reach existing venues
at their next start; only their stored language list waits for a reset.

Historical demo implementation (W109-4): a demo keeps the languages setup gives
its area (except a pack with no data set of its own: English is its default, its languages are
English plus the area's required ones, and a required language the set has no text in is listed
as missing, W109-2), writes every customer-facing text in each of them
(menus' customer names included), and
saves its row through the required-language check; a Barcelona demo is Catalan (default), Spanish
and English with nothing listed as missing.

## Colour

A colour helps staff find a dish on a busy till, so a product has one colour, the same on every
menu and in every section that holds it.

That colour is worked out in order. It is the product's own colour (`products.color`) if it has
one. Otherwise it is its main category's colour, or, when that category has none, the colour of the
nearest category above it that does (`categories.color`). Otherwise it is the venue's
default colour (`settings.menu.defaultColor`, which the menu's setup step sets to the
pale blue `#abcced` when it creates the menu settings document, `MENU_PROVISIONING` in `packages/menu/src/provisioning.ts`); with no default it has none, and each
screen draws its usual neutral look. The rule lives in one place, `effectiveColor`, `categoryColor` and
`categoryColorSource` (which also says which category the colour came from) in
`packages/shared/src/menu-document/color-inheritance.ts`, which the server and the
dashboard both call. So colouring a category colours every product under it, at any depth, that
has no colour of its own and no coloured category nearer to it, and the default colours every
product with no colour of its own and no coloured category above it, a product in no category
included.

Open the pencil-marked thumbnail beside Name to choose a product's colour. **Inherit** shows the
colour it would take from its current category or the venue default. Choose a palette swatch to
give the product its own colour. A category's colour chooser also shows the inherited colour in
its **Inherit** choice.
A product, category or venue default stores a palette name or null. An invalid product colour
returns `product.invalid`. An invalid category or venue default returns `category.invalid`.
Both refusals set `field: "color"`. A configuration import refuses the bundle with
`setup.request_invalid` and names `products.color`, `categories.color` or
`settings.menu.defaultColor` as the field.

A category's colour is set from the colour
square before its name in the Products tree, or from the one in the box that names or renames it
([product-categories.md](product-categories.md)). The default is set from the square before
All products, the tree's first row, whose chooser is headed "Colour of All products"; at phone
width a category's square and All products' sit before the row's ⋮ menu.

**A colour reaches a till only when a menu is published.** Publishing records each offer's colour
in the menu's version, as it does the photo and description (`freezeOffer`,
`packages/menu/src/menu-document.ts`). Changing a category's colour, or moving an uncoloured
category under a coloured one, whether through `updateCategory` or the Products tree's Move
(`moveProductItems`), or changing the venue's default colour (`saveMenuDefaultColor`), makes a published menu read as changed when it holds a product whose worked-out
colour this changes (one with no colour of its own and no coloured category nearer to it), and the
menu's Preview tab names the change "colour" for that product. The version on sale keeps the old colour until you
publish (the "a category's colour" cases in `packages/menu/src/menu-publication.test.ts`). The
dashboard's Products tree, product editor and a menu's Structure tab draw the stored default, not
a published version's. A
product's own colour goes into the next version's offer in the same way
(`packages/menu/src/menu-document.test.ts`), though no test reads a menu's status after one. A live version in an
earlier document format is not sold from: [product-categories.md](product-categories.md).

Use the named palette for a menu, a section or the folder that represents an included menu.
Choose **No colour** for a plain swatch. On a folder, choose **Use included menu colour** to follow
the menu. An explicit choice stays set when the included menu changes. These colours paint the
swatches in Dashboard Structure and Preview. The till and Device Home Page preview draw section
tiles plain, and products keep their own colours. A new top-level section starts with the first
named colour unused by the menu's own top-level sections. A nested section starts with no colour
(`firstUnusedCalendarColour`, called from `apps/dashboard/src/screens/menus-screen.ts`).

The till and Dashboard Device Home Page preview use the theme's paired fill and text colours for
each palette name (`packages/ui/src/menu-tile-styles.ts`). The tile stays plain when a product has
no colour of its own or to inherit. The Products and Structure trees draw an empty swatch when
there is no colour to show.

A sold-out till tile, painted or not, is filled `--wt-color-surface-sunken` at full strength
instead of taking `wt-button`'s usual disabled fade — the light grey of `--wt-color-border` in the
light theme, and the page's own `--wt-color-bg` in the dark, a level below an available tile's
`--wt-color-surface` — its name, price and "Sold out" in `--wt-color-text`. A painted one keeps
its colour as a stripe along its left edge, `--wt-space-1` wide, with a one-pixel `--wt-color-text`
line on the tile's side of the stripe (W92a, A292). Both are inset shadows, which take no layout
width, so the labels stay centred; a shadow's offset is physical, so the stripe would stay on the
left in a right-to-left language, and the till has none (`menus`,
`apps/till/src/i18n/strings.ts`). The button opens information by tap or Enter. Add stays disabled
while the dish cannot be sold.

The tile colour cases in `apps/till/src/widgets/menu-browser.test.ts` check the theme's fill and
text pairing, and the sold-out stripe in both themes. They require a 3:1 contrast for each palette
colour against the sold-out fill, or a line with 3:1 contrast against both the fill and the stripe.

## Variants

A variant is a `products` row whose `parent_id` names its parent product — "125 ml" and
"175 ml" under "Wine by the glass". There is no separate variant table. A variant's parent is a
top-level product, is fixed when the variant is created, and a variant has no
variants of its own (the `products_variant_one_level_insert`, `products_variant_parent_fixed_update`
and `products_id_fixed_update` triggers in `packages/db/drizzle/0000_baseline.sql`). A product
may have any number of variants, one included.

### What a variant reads from its parent

**Every field a variant leaves blank reads its parent's, except its three names.** A variant
with no takeaway rate rows of its own takes its parent's (`readTakeawayVatSchedules`,
`packages/menu/src/takeaway-vat-rates.ts`). Among the others its course, description, image and allergen and dietary declarations
are its parent's while its own column is blank and its own once it sets them
(`effectiveProductColumns`, whose keys are `INHERITED_KEYS`,
`packages/menu/src/variant-fallback.ts`). Its main reporting category is always its parent's,
whatever its own `category_id` holds: `effectiveProductColumns.categoryId` reads the parent's for a
variant, `readProductEditor` returns `categoryId: null` for one, the editor save refuses a
variant body naming a category (`product.invalid`, field `categoryId`) and writes the
variant's column back to null, and deleting a category clears it from any variant still holding it
(`vacateCategories`, `packages/menu/src/categories.ts`). No migration clears the categories
variants held before this rule (A209), and the owner decided on 2026-10-03 that none will be
written: there is no data-migration code before go-live (CLAUDE.md §3) and the dev venue is reset
before then. So an older variant row may still store one until the next save of the variant's
own page or until that category is deleted.

Its unit is always its parent's too: `unitOwnerJoin` joins `units` through the parent's
`products.unit_id`, ignoring the variant's own column. Reads derive `pricingUnit` from that unit's
code: `kg`, `g` and `mg` mean `weight`, anything else means `each` (`pricingUnitOf`).
`readProductEditor` returns `unitId: null` for a variant and its parent's value in `inherited.unitId`.
The editor refuses a variant body naming a unit (`product.invalid`, field `unitId`) and otherwise
clears its stored unit. `assignProductUnit` answers a variant's id with `product.not_found`.
Unit management lists current top-level products. Deleted products keep the unit for saved draft
counts. `deleteUnit`, and an `updateUnit` that changes anything,
refuse a built-in unit with `unit.built_in`. Once no current
product uses one of the venue's own units, `deleteUnit` clears the remaining assignments and deletes
the unit (`packages/menu/src/units.ts`).

Its colour is always its parent's too (W92), whatever its own `color` column holds:
`effectiveProductColumns.color` reads the parent's for a variant, and `readProductEditor` returns
`color: null` for one. A variant's page shows no colour chooser; the editor save refuses a variant
body carrying a colour (`product.invalid`, field `color`) and writes the variant's column back to
null. `updateProduct` (`packages/menu/src/operations.ts`) given a colour answers a variant's
id with `product.not_found`. A published offer carries one colour, its product's; its variants carry none.

Its extras and options
lists are always its parent's. Its Name, customer-facing name and prep station name are never inherited: a blank customer or
prep station name falls back to the variant's own staff name (_The three names_, above).

A variant inherits allergens and diet labels separately. An empty allergen map (`{}`) means
you reviewed the variant and declared no allergens, so it inherits none. When you remove
its last diet label in the editor, the editor saves `null` and the variant uses its parent's labels again.
An empty list (`[]`) stored on the variant means it has no labels of its own and inherits none
(`effectiveProductColumns`, `packages/menu/src/variant-fallback.ts`).

### Price

A variant's own price may be blank. On a menu it is charged the first price that is set
(`combineOffer`, `packages/menu/src/menu-combine.ts`):

1. that menu's price for the variant (`menu_item_variant_overrides.price`);
2. else the variant's own price (`products.unit_price` on its row), where the menu places the
   product in its own sections, together with the variant price each included menu decides; when
   they disagree, the menu has a clash to settle;
3. else its parent's own price.

An ordinary menu never prices a product with an Active variant itself. Such a price is refused
with `menu_item.has_variants`. One already stored is cleared on every ordinary menu, deleted ones
included, when the product's variant list is saved with an Active variant, and on import; a
duplicated menu stores none; and the menu's offers read one still in the table as blank. A set
menu's price on such a dish is its supplement and stays.

In **Structure**, leave a price blank to use the usual price. The field's placeholder shows the
inherited amount or asks you to set a price when the sources clash. A product with active variants
shows their price or range. Expand it to edit the variants' prices. The
product-editor save accepts a blank variant price both in the parent's variants list and on the
variant's own page (`parseProductEditorInput`, `packages/menu/src/product-editor-input.ts`),
and `writeProductVariants` (`packages/menu/src/variants.ts`) stores it blank.

A variant follows its parent onto every menu the parent is on; it never gets a `menu_items` row of
its own (`addProductToMenu` refuses one with `menu_item.variant_not_allowed`, and a section refuses
one as a member with `menu_section.membership_invalid`). A menu stores something
for a variant only to override its price there: a `menu_item_variant_overrides` row, keyed by the
parent's menu row and the variant, holds that menu's price, and saving the price blank deletes the
row. Structure saves variant prices with the other changes in the draft. Deleting a variant
clears its price overrides across menus. The table's
`menu_item_variant_overrides_overrides_ck` refuses a row with no price.

### Active and Available

A variant has the same two states as a product (_One save, one transaction_ below).
Deleting a saved variant keeps its record. Remove on an unsaved variant drops it from the draft.
Deleting a product removes it from Products, its menu drafts and extras lists. It deletes the
product's variants and clears their menu prices. Deleting a variant removes it from the list under
its product, its extras lists and the menus' variant prices. A live or scheduled menu holding
the product or variant refuses deletion with `product.on_live_menu`.

Deleting a saved product or variant releases its photo. You can delete the photo or unit separately
once no current product uses it. Products archived before this change retain their photo links until
you reset that test venue.

Missing-translation discovery lists active products and variants. Explicit translation targets can
still amend retained customer names. A save opened before deletion fails its stored-state check.

The Structure editor reads `menuPrices` with the working structure. Its Available filter checks
the product or variant's own flag. `listMenuOffers` supplies offers for the proposed published
document. Both reads omit deleted products and variants (`packages/menu/src/operations.ts`).

The offers a till sells from are each menu's published version, which leaves out a product that was
already deleted when it was published (`listMenuOffers`, `packages/menu/src/operations.ts`). A product
that is Unavailable, or has been deleted since, is served in its place marked unavailable
(`applyLiveFields`, `packages/menu/src/menu-document.ts`). A change to a menu's structure
reaches the tills only when the menu is published again. Whether each product and variant is
Active and Available, including products picked as extras, is read from the current rows
(`applyLiveFields`).

### On the till

Each product placed in a menu's published structure gets a button in the till's menu browser
(`apps/till/src/widgets/menu-browser.ts`): where the structure places it, in the search results,
and wherever the menu's Device Home Page places it. Where the device's service zone serves more than one
menu, the search results also list each other served menu's matching products in a group of their
own, each at that menu's price. The exception is a product whose
standalone ordering the menu published as `not_sold_separately` (`LiveOffer.ordering`): it has no
button anywhere, and a section left with nothing else goes too (`indexMenu`), though a dish's
extras list still offers it. The till also gives Staff only dishes a button. The customer preview
lists dishes sold on their own to customers. A set menu's details also show dishes sold only as
part of the set, with the published course names, choices and supplements. A fresh line in a table
draft, or a counter basket line not yet saved, that holds a dish now sold only as an extra is
marked "Only sold as an extra" (`lineBlock`,
`apps/till/src/state/menu-refresh.ts`):
a draft leaves it out of what it sends and offers it for removal, and the counter holds Pay until it
is removed.

A line already stored on a held order or tab is not marked, and still sends and pays,
because it was already ordered. The server refuses a new standalone line for such a dish with
`product.not_sold_separately`, by the same published setting. The menu filter that staff turn on (a diet, or allergens to exclude)
hides the dishes it rejects. A section it leaves with nothing keeps its place, faded and not
openable, reading "Nothing matches the filter" (`unfilteredProducts`,
`apps/till/src/widgets/menu-browser.ts`) — in the full menu, as a shortcut and inside an open
section. If the filter empties the open section, the till returns home and says
"This menu section is no longer available."
Inside a set menu, a choice the filter rejects is greyed with the same notice rather than hidden;
one it allows that cannot be sold, counting only the variants the filter leaves, shows Sold out,
as its dish tile does. A set menu is faded and not openable when the filter leaves one of its courses with no dish or size
on sale that counts toward it, where one did without the filter (`setMenuAllowed`,
`apps/till/src/widgets/set-menu-filter.ts`). A dish appears in the set menu under the first course
it counts toward only.
A dish that cannot be sold now keeps its button, greyed, and a tap on it
does nothing (`hasSomethingToSell`, `apps/till/src/widgets/product-pick.ts`), so the buttons around
it do not move; the till's
menu-state poll greys and restores it without reloading the offers (`apps/till/src/till-app.ts`). A
variant never has a button: it is listed only nested under its parent's offer
(`LiveOffer.variants`). The till reads its offers from the zone
(`GET /api/default-service-zone/offers`, `GET /api/service-zones/:zoneId/offers`).

Under search, every device follows the menu's **Shown first** choice for the shortcuts and the
full menu. A divider identifies the second block when both have tiles. The grid chooses the
number of columns from the available width and preserves the order inside each block.
Each product tile uses its colour (_Colour_, above) or the plain fill; a section tile is always plain. A shortcut whose target the till
does not show keeps its place as an empty slot, so the shortcuts after it do not move. A
shortcut to a section the menu filter emptied shows that section's faded tile in the slot instead. The
display and the shortcuts come from the menu's published version, so a change reaches the till
only when the menu is published.

Tapping a parent sold as whole portions opens the picker at once
(`pickProduct`, `apps/till/src/widgets/product-pick.ts`). For a measure, a unit that accepts
decimals or a unit with a code such as `kg` or `ml`, enter the amount in the product's field, directly or
with the till keypad. The field's unit is fixed: `g` for a price per `kg`, `ml` for one per `l`, and
otherwise the product's own. The line saves the amount in the price's unit. To change an unsent line's amount, tap the amount at the
counter; at a table, open the line's row and choose **Options**.
**Add** opens the same picker
(`addWeight`, `apps/till/src/widgets/tender-pay-weighed-dish.ts`). The picker lists the variants in the one variant order,
`products.variant_order`, set by the product editor (`writeProductVariants` writes the order the
variants were sent in). The first available one is chosen to start with, except on a reopened line
not yet stored on an order, which starts on its own variant even when that is no longer available and
saves only once an available one is chosen; an unavailable one stays listed, drawn disabled; each
shows its name and full price only, the price with its own unit, `€48.00/kg`, or bare when sold as Each (`till-modifier-picker`, `apps/till/src/widgets/modifier-picker.ts`), on a tile
(`renderVariantChoices`, `apps/till/src/widgets/dish-choice-groups.ts`), whether the dish is being added or its row opened. A size sold in another unit than the dish the
picker opened with asks for its own amount: an empty field when it is typed, 1 when it is counted.
Two exceptions ask for nothing: between two units that are both counted the count stays, and a dish
added to a set menu is always one. The picker of a folded group of the same dish leaves out the
sizes that would ask, except the group's own (`amountCarriesOver`, `apps/till/src/state/typed-amount.ts`). When
a dish's sizes are sold in different units, its menu tile's price range names no unit
(`productTilePrice`, `apps/till/src/widgets/product-name.ts`), and the picker adding it shows the
chosen size's price (`addSheetPrice`, the same file). A line of a held order, read back from the server, carries no list of
variants, so its screen offers no variant choice and saves a note or answer change on its own
variant, even one sold out since ("reopens with no variant choice and saves a changed note, keeping
the variant" in `apps/till/src/till-app-find-bill.test.ts`). A product none of whose variants is
available on that menu keeps its button, greyed (`hasSomethingToSell`). An extras list does not offer a product
that has an Active variant (`readExtraProducts`, `packages/menu/src/offered-modifiers.ts`),
since the order path refuses one picked as an extra (below). The menu refuses both ways of
putting one there: an extras list naming such a product (`extras.product_has_variants`), and an
Active variant on a product an extras list offers (`product.offered_as_extra`, which names the
lists). A variant itself may be an extra.

### The sale line

**A product with an Active variant, Available or not, is never sold as itself** (#556): a
line that rings it up without naming a variant is refused `product.variant_required`, and so is an
extras pick of it. Every sale line names a zone's menu offer, and `selectMenuVariant`
(`packages/menu/src/variants.ts`) refuses a dish line that names no variant. An extras pick
cannot name a variant, so `priceOrderLines` (`apps/server/src/working-order-pricing.ts`) refuses a pick of
such a product; a pick of a variant itself sells. That refusal comes from one read for the whole
basket's picks (`parentsWithActiveVariants`, `packages/menu/src/variants.ts`). A product whose
variants are all deleted sells as itself.

On the server, an edit of a held order keeps each stored line it names, at its stored price —
including one whose product, or one of whose extras, has since gained an Active variant — and
prices only what the edit adds (menus plan D10; `updateHeldOrder`,
`apps/server/src/working-order-held-write.ts`). Lowering or keeping such a line's quantity is allowed; raising
it is refused `product.variant_required`, as a raise of a line whose product has been deleted or
Unavailable is refused. An unsent line the edit names with a different variant is not kept: it
becomes a new line, at that variant's price and name ("keeps a new variant sent for a saved,
unsent line" in `apps/server/src/working-order.test.ts`). One that names its own variant, now
Unavailable, keeps its line, id and price when only its note or answers change, or when a portion is
dropped or an extra removed; a raise of it, an extra added or changed on it, or a switch to another
Unavailable variant is refused `product.variant_unavailable` ("keeps a saved, unsent line on its
variant that has since become Unavailable" and "with two portions saved on a variant that has since
become Unavailable" there). The till sends such a raise to the server and shows the refusal in its
own words ("sends a raise to the server, and words the server's refusal" in
`apps/till/src/till-app-find-bill.test.ts`); the counter does not mark that line. A table round refused
`product.variant_unavailable` has its line marked from the offers read again ("says a sold-out
variant in its own words" in `apps/till/src/till-app-menu-refresh.test.ts`). Paying a held order bills its stored lines at their stored prices; eaten here, at the
dine-in rate, and taken away, at the product's takeaway rate, as _What a sold
line freezes_ says; a line not yet sent, dish
or extra, whose product or parent is now deleted is refused `product.unavailable`, while a
sold-out recorded line remains payable and a sent one is billed after deletion (`priceStoredOrderForIssuance`,
`apps/server/src/stored-order-lines.ts`). The box files a captured card payment as it stands. On the till, retrieving the order keeps
such an extra in the basket, marked "Not offered now" and counted in the total, as it keeps a
sold-out one, because the list the pick was taken from no longer offers it (`deriveExtraSelections`,
`apps/till/src/state/held-extras.ts`) and paying with no edit still bills it: an unedited retrieved
basket sends no update (`syncIfDirty`, `apps/till/src/screens/till-counter-placement.ts`).
An edit sends such a pick again under its stored list (`toWireModifiers`,
`apps/till/src/state/order-line.ts`), and the server keeps it as stored (`editLineExtras`,
`apps/server/src/modifier-selection.ts`), also when its list has since been deleted. The till refuses raising its line's count before sending anything,
with `extras.invalid`, worded by `held.extra_blocks_raise` (`setLineQuantity`,
`apps/till/src/state/working-order.ts`), and never adds a tap to that line; the server refuses a
raise that reaches it anyway with the same code, because it prices a raised line afresh. Editing
its own line through its row's dish options panel takes it off. On a dish taken off the menu, the edit that
answers a missing required choice keeps the extra. A pick whose stored line names no list or
product cannot be sent, so an edit takes that one off.

A line sold as a variant has the variant as its `product_id`. It is priced and taxed at the
variant's effective values above, and freezes the parent's names beside the variant's own
(_What a sold line freezes_, above), so reports can group it under its parent. The filed
`sale_lines` row names the variant and its parent only as plain values, never as keys. In the station, the variant is routed by its parent's
row in the routing grid: the parent's product cells first, then its effective category's cells and
each parent category's, or the No category cells when the parent has no category, then All
categories (`selectRoutingCell`). Its course and category
are its effective values (`effectiveProductColumns`; `packages/venue-service/src/routing.ts`;
`priceOrderLines` in `working-order-pricing.ts` and `fireLines` in `working-order-kitchen-fire.ts`
under `apps/server/src/`). Its allergens and dietary labels are the published menu's
(`readPublishedDeclarations`, under _Published declarations_). The
till splits a tab line by the unit precision the line
froze (`TabLine.unitPrecision`), since a variant is not one of the till's products.

### In the product editor

**Standalone ordering by**, in the Ordering group of the Details fold, offers three visible choices:
Anyone, Staff only and Nobody. Their wire values remain `public`, `staff_only` and
`not_sold_separately` (`products.ordering`). The chosen explanation appears below the choices. A variant's own page does not offer it, because the till and the
server read the dish's setting and a variant is only ever ordered under its dish. The products list
shows the same setting as a column headed Standalone, with a filter (`apps/dashboard/src/widgets/product-list.ts`).

The editor allows any number of variants, one included (`apps/dashboard/src/widgets/product-editor.ts`):

- **Add variant** opens the Add window for one variant, and saving that window adds one row.
  Cancelling it adds nothing. The window's heading names the product by its staff name as the form
  holds it, saved or not: "Add variant to: Coffee", or "Edit variant of: Coffee" for an existing
  variant (`editor.add_variant_to`, `editor.edit_variant_of`). While that name is blank it reads
  plain "Add variant" or "Edit variant". A variant's own page reads the parent's saved staff name
  in its editor response and heads "Edit variant of: Coffee"; reloading reads that name again.
- The price card holds the price field, then **Variants** and **Extras and options**, all always open; the one
  eat-in rate (`editor.dine_in_vat`) and, where the venue charges takeaway VAT, the takeaway VAT
  field are in Details' VAT group; on a saved product or a variant with a rate of its own, its
  scheduled changes are under that field ("21% from 1 Jan 2027"), each with **Remove**, and
  **Change from…**, which opens a window for a rate and a first day and saves it at once. While at least one variant is Active the price's label reads
  "Base price per" and the unit (`editor.base_price_unit`), or "Base price" alone
  (`editor.base_price`) for a product with no unit, and a variant with no price of its own shows the
  base price as its hint, in its window and in its table row. Without variants, Variants shows only
  Add variant.
- An active saved row's menu offers **Open**, **Edit** and **Delete**; an unsaved row uses
  **Remove**. **Open** goes to the
  variant's own page and is shown only for a saved variant; it is disabled, with a line saying to
  save first, while the product form has unsaved changes, because opening the page replaces the form.
  In Products and in a saved menu's Structure, closing a variant opened in the same tab returns
  to its product. A copied link to the variant opens it directly, without a parent editor.
- A click on a variant's row, or Enter on it, opens its edit window, as the menu's **Edit** does. The
  drag handle, the Available switch and the row menu keep their own clicks.
- **Delete** stages `active: false` on a saved variant. Its row stays visible with
  **Deleted when saved** and **Keep**, which cancels that change before Save. **Remove** drops a
  variant never saved from the draft. The parent editor receives only active variants from
  `readProductEditor` in `packages/menu/src/product-editor.ts`. After the last deletion is saved,
  only **Add variant** remains in the group. A deletion refused on Save keeps the draft open
  and names the live or scheduled menus holding the variant.

A variant also has its own product page: the product editor's routes read and save a variant's id.
The value it reads is the variant's own row, a field it leaves blank read blank, and its parent's
value for each of those fields in `inherited` — for allergens, the parent's current declaration
(the declaration staff set on it, sorted and de-duplicated, or no declaration at all
while the parent has not been reviewed), since
that is what a blank reads as, while the variant's own allergens field holds only what staff set on
the variant. Saving a blank keeps the field inheriting, and saving a value overrides it for that
variant alone. The main category, the unit and the colour are the exceptions: the read gives a
variant `categoryId: null`, `unitId: null` and `color: null`, and the save refuses a non-null
value of any of them with `product.invalid`. The variant always takes its parent's category and
unit, and the save stores no colour on it (`readProductEditor` and `saveProductEditor`, with the
refusals in `parseProductEditorInput`, `packages/menu/src/product-editor-input.ts`). The page
shows the parent's unit beside the price as fixed text, with no unit button or dropdown
(`renderPrice`, `apps/dashboard/src/widgets/product-editor.ts`). A variant's body may leave its
price, tax rate and dietary declarations blank, which
a product with no parent may not; it carries no variants and no extras or options lists of its own;
and its parent never changes, so a body naming a different `parentId` is refused
(`saveProductEditor`, `packages/menu/src/product-editor.ts`).

### Photos

A variant's own photo is `products.image` on its row. The image library lists it among a photo's
uses as a `variant` of its parent and refuses to delete a photo one still uses (`listImageUsages`
and `deleteImage` in `packages/media/src/images.ts`); a variant with no photo of its own shows its
parent's and holds no use of it.

`products.image` is protected by the database, variant rows included, but not by a real foreign
key: core's set (`packages/db/drizzle/0000_baseline.sql`) protects it with **four triggers** — one on
insert, one on an update of `image`, one on deleting the parent image, one on renaming it.
The header of the old migration that first made them, media's `0001_image_references.sql` (deleted
with the frozen history on 2026-11-07, A1422; read it with
`git show f519799de0:scripts/fixtures/a760-history/media/0001_image_references.sql`), states what a trigger is not, and two of its points matter to anyone reading
this page: `pragma foreign_key_list('products')` does not list the rule, so nothing that enumerates
keys from the engine sees it; and a write naming a missing filename is refused with errcode 1811
(`SQLITE_CONSTRAINT_TRIGGER`), where a declared key refuses it with 787
(`SQLITE_CONSTRAINT_FOREIGNKEY`), while a refused delete of an image in use is 1811 either way when
the key is `on delete restrict`. Guard:
`packages/media/src/image-references.test.ts`, whose cases use top-level products. For a variant
row, measured 2026-09-23 with a throwaway suite over the core, menu and media migration sets:
inserting a variant naming a photo that does not exist, and deleting with raw SQL a photo a variant
uses, were each refused with errcode 1811 by `products_media_image_fk`, while a variant naming a
photo that exists was accepted.

## The editor form

If someone deletes a photo or an attached list while you edit, the product editor shows the
problem beside the photo or on the affected row. The save returns `product.invalid` with
`reason` set to `image.not_found` or `list.not_found`. A duplicate list has no such reason.
The editor uses the submitted list’s kind and id to keep the message on the right row.
A deleted variant has its own message on the row named by `product.deleted`.
The variant’s **Open** action uses the same unsaved changes as **Save**.

`dashboard-product-editor` (`apps/dashboard/src/widgets/product-editor.ts`) is one form on a grey
dialog (`--wt-dialog-surface: var(--wt-color-bg)`) holding three raised cards, the pattern
[the design system](design-system.md) describes under "Lay out a long form in a dialog as cards".
Top to bottom:

1. A `wt-card raised`: the category path; Name, with the photo beside it as a small button that
   opens the image library (absent when the editor is given no `api`) and the colour chooser
   (absent on a variant's page); and Available.
2. Details, a `wt-disclosure card` and the only part that folds: open on a product never saved
   (the editor has no `value`), closed otherwise. Its groups are Prep station (prep station name
   and Course), On the menu (customer-facing names and descriptions), Allergens and diet, VAT
   (absent when the venue has neither the eat-in line nor takeaway VAT) and Ordering (absent on a
   variant's page).
3. A `wt-card raised`: the price, with no group label above it, then **Variants** and **Extras and options**, always
   open. A variant's page holds only the price here.

Cancel and Save follow.

Details' closed line shows only what is set: one row per group with something set, each cut after
two lines with a hanging indent, which can hide a later value in that row, so opening the section
is what shows every value. Allergens always has a row: its list, "None" once reviewed with none, or
"Not yet reviewed" in the warning colour. On a variant's page, inherited allergens, diet and takeaway VAT
stay visible in muted ink. Open Details to see the inherited course or description. Diet labels
implied by a chosen one follow the chosen labels.

In Allergens and diet you choose “Contains none of the 14” to record a reviewed empty allergen set.
A variant's **Inherit** choice keeps its allergens inherited and shows its parent's choices as
pale, ticked, read-only chips; an own set replaces them. Gluten and Nuts ask for their specific kinds.
Selecting a diet label starts the variant's own diet, replacing the inherited preview. Labels
implied by another own choice are shown as pale, read-only ticked chips without adding them to
your saved declarations. A label already stored explicitly stays there when you remove its
implying label.
Changing a diet label preserves the allergen review state, and changing allergens preserves the diet.

The form's **Extras and options** group is one ordered list mixing extras lists and options lists, reordered by
each row's handle — a pointer drag or the arrow keys (`reorder-table.ts`'s `handle`) — with each row
naming the list's plain STAFF name and which kind it is.

Open and closed state is not remembered. Details holding a validation error opens itself and cannot
be collapsed until the error is fixed — that is `wt-disclosure`'s `has-error`, described in [the design system](design-system.md).

The Category field comes between Name and Available. The `categoryPathField` template renders the
chosen path with its effective category colour, "No category" for none or "Unavailable selection"
when the list lacks the chosen id. Open the field for Add category, No category and the category
tree, with siblings in name order. Search shows full paths. The field keeps the name `primary`, so
a refused `category.not_found` on product Save lands under it. A variant shows the parent's path
as plain text and saves `categoryId: null`.

Use Add category to open the small form. The search supplies its name and the current Category
supplies its starting parent. The category saves independently, and the editor selects it in the
current product draft. See [Product categories](product-categories.md).

## One save, one transaction

Use `POST /management-api/products/editor` to create a product and
`PUT /management-api/products/:id/editor` to change it. Send the course in the same request as `courseId`.

**The course is saved with the product.** Leave out `courseId` to keep the current course or
send `null` to clear it. The server checks the field before saving. Inside the same transaction,
`saveProductEditor` calls the server’s course writer before reading back the saved product.
If the course does not exist, the whole save rolls back.

The editor checks field names on the product itself and on each row in `variants`. An unknown
name there returns `product.invalid` with the field path (for example, `variants.1.price`). Leave out
`inherited`, `takeawayVatChanges` and `declarationMenus` when you send an edit. Send
`takeawayVatRateWas` only on updates.

The product write body carries `name` (required, plain text), `customerName` (a language map or
`null`), `description`, `kitchenName`, `image`, `unitId`, `unitPrice`, `takeawayVatRate`,
`categoryId` (the main reporting category, always `null` on a variant), `color`, `modifiers`
(the ordered attachment list, each entry a `kind` of `extras` or `options` and a list id),
`allergens`, `dietaryDeclarations`, the required `active` flag, optional `available` (below),
the required `ordering` and `variants`. The editor also accepts `id`, `parentId`, `courseId`
and `reviewedNames`. Each variant carries `name`, `customerName`, `kitchenName`, `image`, `unitPrice`, optional `available` and
a required `active`, plus `id` when it already exists. Send `active: false` to delete an active variant. Active variants missing from the save keep their menu prices and follow the submitted variants in their previous order. Their names still count when checking for duplicates. A previously
deleted variant sent inactive or omitted keeps its row (`writeProductVariants`,
`packages/menu/src/variants.ts`). A customer-facing name whose every entry is blank parses to
`null`, so "I typed spaces" and "I left it empty" store identically.

Use `POST /management-api/folders/delete` for one row or a selection. The editor requires
`active: true` on the product itself, including on a variant’s own page. Delete sets
`active: false` in storage and keeps the row. Product management lists and configuration
exports leave those rows out. The product and variant writers refuse reactivation with
`product.deleted`. Translation fixes and internal category-key moves can still reach retained rows.

**Available / Sold out** is "sold out for now": a save sends `available` only when the editor's
Available switch changed. Omission preserves an existing row; a new row defaults to available. This
also applies to listed variants and a variant's own-page save. Complete reads and drafts retain booleans.
To change only availability, send one or more dish or variant IDs to
`PUT /management-api/products/availability`. Tills see the new flags on their next offers read
without republishing. Changing a dish's flag keeps its variants' own flags.
Unavailable products remain visible in the dashboard. The till sells a product, or offers it as an extra, only when
it is both (`applyLiveFields` in `packages/menu/src/menu-document.ts` marks it on each
served offer and extras item, and `priceOrderLines` in `apps/server/src/working-order-pricing.ts` refuses
what it marks) —
except that an edit of a held order may keep a line at or below its quantity although its dish or
an extra has since been deleted or become Unavailable (a raise is checked in `updateHeldOrder`, and a
change to the note, options or extras of a line the station already has is refused
`product.unavailable` too: `applyLineEdits` treats that change as new work).
Stored-order pricing ignores the sold-out flag for recorded lines. A stored line never sent whose
product or parent is deleted is refused `product.unavailable`
(`priceStoredOrderForIssuance`, `apps/server/src/stored-order-lines.ts`).

That stored-line check is separate from a table bill's **New order**. Before starting a new
payment, the payment paths check the bill's editor observation, then refuse `bill.unsent_dishes`
if its saved outbox holds fresh dishes (`assertBillHasNoUnsent`,
`apps/server/src/bill-unsent.ts`). Send or remove those dishes before paying. Another bill's outbox
does not block this bill. Completed payment replays and reconciliation of an already captured card
payment keep their existing result or reservation; they do not start another payment. Run the
refusal, other-bill and replay checks alongside the separate stored-pricing checks with:

```bash
pnpm --filter @waitron/server exec vitest run src/bill-unsent.test.ts \
  src/bill-editing.payments.test.ts src/bill-editing.whole-payments.test.ts \
  src/working-order.test.ts src/working-order-pricing.test.ts src/working-order-held-write.test.ts
```

`listMenuOffers` keeps an Unavailable product's offer, as it does an Available one. A variant is
listed only under its parent's offer, only while Active, and as available only while Available; a
menu cannot hide one (_Active and Available_, under _Variants_).


## Nutrition on the till

Product buttons open `till-product-info` on a held pointer press through the shared `Gestures`
recogniser. Their `allergies` mark appears for declared allergens or diet labels and is part of the
same button: clicking it selects the dish. The information window uses staff names, localized
allergen kinds and diet labels, and the existing product selection path for Add to order.
On a signed-in take-orders device, it also stops and restores dishes, sizes, published extras and
option choices. Extras appear when the dish or an available variant takes whole-portion extras.
Changes refresh the menu immediately; restoration stays manual.

`nutritionIcons` draws allergen and positive diet icons beside counter and table-order line names,
and, at the large size, a dish's and an extra's allergens on the station and pass cards.
A null allergen declaration draws no icons. Sent counter and table rows use `sentNutrition` from
`working_order_lines.sent_nutrition`, captured at the first `sent_at` from the published menu.
`readDisplayLineNutrition` reads unstamped rows from the published menu and
never substitutes its declarations for a missing sent snapshot. Each extra stays separate.
Orders history detail reads the same saved contexts, keeps each extra separate and folds portions
only with matching declaration values.
A missing capture stays distinct from an unreviewed or reviewed-empty allergen declaration.
This sent-order/history exception follows the owner's 11-November decision 6 in
[the A1517 proposal](../superpowers/specs/2026-11-11-a1517-allergen-proposal.md#owner-decisions-2026-11-11). The retired Allergens screen has no destination or print path.


### Published declarations

**Allergies and diets** reads the published declarations in the dashboard's Customer menu
preview and the standalone customer-menu app. Choose whole allergen
groups to exclude and one diet to match. A dish with variants needs a reviewed variant that passes
all exclusions. A dish is also hidden if its main declaration is unreviewed or an extra served by
default declares a selected allergen or lacks review. The diet filter uses the dish's own labels
with the same implications as the till. **Exclude allergens** handles declarations such as Fish.
Set menus remain visible when their names match the search. Their details mark choices with a
selected allergen or an unreviewed declaration.

Allergens and diet labels are frozen into a menu's version when it is published, a variant with
none of its own taking its parent's, and tills, kitchen screens, tickets and the allergy check read
them from there. A product edit reaches those menus when you publish or choose **Update now**
in Edit product. `GET /management-api/products/:id/editor` includes `declarationMenus` for the
product and its variants. A difference on a live menu shows a warning. **Update now** reads the
menus again before asking. A scheduled version starts ticked if each copy of the product and its variants matches its
live copies on that menu. After Save the comparison uses the product values before the save.

`POST /management-api/products/:id/live-declarations` applies the saved values to every differing
live menu and the scheduled versions named in `queued`. Only live corrections can trigger
kitchen correction slips (owner, 2026-11-24,
[section 8](../superpowers/specs/2026-11-24-customer-menu-design.md#8-allergens-and-diets-are-published);
before 2026-11-25 they read the live product). A till's offers carry the frozen values, so a
declaration edit no longer moves `liveFields`.

Station and pass screens, kitchen tickets, the allergy check, held dishes and the first-send capture
read an order line's values through `readPublishedDeclarations`
(`packages/menu/src/published-declarations.ts`). It looks for the line's exact dish, variant or
extra in the live version of the line's menu, whether or not that menu is sold now, so a correction
published after the dish was sent reaches the kitchen. Where the live version does not hold that
exact item, the newest earlier version that was once live and does hold it answers, going back no
further than the line's own version; a published correction therefore survives the dish leaving the
menu. A bill's recorded set-menu copies take their dishes' declarations through the same reader.
Station and pass screens subscribe to `menu_versions` and `menu_releases`, so a published correction
refreshes them (`KITCHEN_TYPES`, `apps/till/src/api/live-connection.ts`).

In an open till view, the existing menu-state poll reads the menu again when the published version
moves and refreshes declarations in open lines and choices, without editing saved orders or their
prices. Sent details continue to show first-send captures. An ordinary line follows its own menu
item and never another menu's offer of the same product; an extra follows its own list. A set-menu
line, or a set-menu dish whose choices are open, follows the copy its own menu version names, sold
now or recorded on its bill (which can record two versions of one set menu), else
the copy the live version of its own full menu holds (`ownSetMenuOffer`,
`apps/till/src/state/set-menus.ts`); it shows another full menu's declarations only once it takes
that menu's version, as a price refresh makes it. A table takes a bill's recorded copies from each
read of its bills, and the counter reads an open order's recorded copies again after it refreshes
its offers. If that read fails for any reason but the order being gone, each later poll asks for the
copies again; until one answers, their lines, saved ones included, keep the allergens the copies
last gave. A dish, variant or extra none of these holds keeps its last open-view declaration until
retrieval or reload. A line rebuilt from a saved draft is not reviewed where the menu no longer
holds its variant, or, for a set-menu dish whose version's copy is neither sold now nor recorded on
its bill, where the till cannot tell which full menu that version belongs to or that menu no longer
holds the dish.

### Regional practice names

A demo set up in Catalonia or the Balearic Islands uses the pack's
`casa-delgado-ca` data and Can Delgado as the default venue name. The taxpayer's stored country
and the venue's province select the data. The Valencian Community selects
`casa-delgado-valencia` and Casa Delgado de l'Horta; Galicia selects `casa-delgado-gl` and
A Casa Delgado.

The seed's English/Spanish language writes the single names you see for staff and station
products, menus, departments and stations. Regional wording remains in the data;
customer content keeps Catalan/Valencian/Galician, Spanish and English. Receipt language keeps
its separate choice. In setup, choose English or Spanish as the working language for these
names. A developer demo takes `WAITRON_SEED_LOCALE`. A country without its own demo keeps the
English fallback. Madrid retains its frozen database comparison.

Setup tracks whether the suggested name is automatic or has been edited.
An edit keeps the name through later region changes and Review/Back, including
an edit back to an earlier default. Discard restores that ownership with the
name. The server repeats automatic-name derivation from validated geography;
this temporary draft marker is never a venue-table field.
