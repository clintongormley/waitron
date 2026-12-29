# A2523 · One page per department

## Reuse search

- **Current design** · `~/waitron-campaign-shared/mockups/2026-12-27-department-page/` — `design.md` points 1–20, `rules-check.md`, `pictures-round-7` 01–19. Owner, 27 Dec 2026 21:29 and 21:31 including both lists and Add placement. Supersedes earlier rounds, DESIGN.md 4347–52, venue-wide phone choices and the 22 Dec ordering spec line 464.
- **Pieces used** · Checked DESIGN.md Formats/Patterns and `shared-pieces.md`. Reuse Dashboard’s `widgets/parent-link.ts`, shared `date-time.ts` clock, UI’s `form-feedback.ts`, `draftScopeFor` and `components/wt-*.ts` tabs, data table/phone rows, actions, disclosures, switches, segmented controls, inputs, notices, toast, modal and buttons. Extend `wt-combobox.ts:647` for inherited multiple choices.
- Searched `department-settings.ts`, `zone-edit-dialog.ts`, `effectiveOrderStart`, `/_order/collect` and `readCollectionSettings`. Extend existing editors, dining, pause and payment flows below. Keep both online tabs, links, search and period choices hidden via `table-codes.ts` and `collection.ts` until guests can order.

Each PR builds and names design proposals, lists removals and includes `Design rule change:`. Ask P for undrawn states including interim screens (DESIGN-A2523-REST). Update five staff languages and guides. See new checks fail then pass (`pnpm exec vitest run --maxWorkers=2` plus named files). Before readiness get P’s side-by-side pass against round 7 at 390/1280, both themes, longest labels first.

Claude reviewed the draft. The watcher cleared this split on 27 December at 22:33 and added the phone rule at 22:38. Each range below counts additions. Budget zero moved product lines per PR except 1a and 1b (up to 100 each within their ranges). Report new, moved and generated lines separately and in total. Keep both online editors in Dashboard via `dashboard-app.ts`’s `renderPanel`, like Receipts. Lower shrinking file caps. Never raise one.

## Slice 1a · Department list and settings

- [ ] Apply “The sidebar” in `dashboard-app.ts`, `navigation.ts` and venue-service’s `dashboard/index.ts`. Keep Online ordering and Ways to order hidden until their editors move in 3b and 5b. Keep Periods and Floor plans in the sidebar through 1a. Put page navigation and search in new `department-page.ts`. Ask P for unscoped links. Link `departments-list.ts` to `venue-departments-shell.ts` with parent link and scrolling tabs. Name, Zones alphabetically and Now replace zone rows, drag, Move and service/payment columns. Keep create/delete, named setup notes and Add to a department. Refresh “Lunch until 16:00” from `menu-timetable.ts` running `keepOpen.endsAt`, otherwise Closed now, blank without clock.
- [ ] **Details** gets both names, margin, invoice description (receipt save), last-orders PIN and zone actions. Until slice 2 keep **Service** (How orders start, dining, Starts as, payment, numbered ticket), **zone editor** (name, service, payment/ticket overrides, Pay before sending) and **Tables** (No order yet, Quiet table, Needs clearing). **Receipts** keeps printer, trading name/address switches, logo, phone, email, subtitle, footer and previews. **Transfers** keeps destinations and receiving profile.
- [ ] Check navigation, Now across special days and unsaved edits in `venue-departments-shell.unsaved`. Start after A2540 PR 1.

<details><summary>Added lines · 450-850 product, 300-600 tests</summary>

Land-check:
product: 450-850
tests: 300-600
files:
- apps/dashboard/src/dashboard-app*
- apps/dashboard/src/navigation*
- apps/dashboard/src/widgets/parent-link*
- packages/venue-service/src/dashboard/*department*
- packages/venue-service/src/dashboard/index*
- packages/venue-service/src/dashboard/strings*
- packages/venue-service/src/dashboard/zone*
- packages/venue-service/src/menu-timetable*
- packages/dashboard-kit/src/contract*
- packages/ui/src/*parent-link*
- apps/server/src/guide/*
- docs/backlog.md
- docs/developers/*.md
- docs/superpowers/plans/2026-12-27-d-a2523-department-page.md
- scripts/product-file-size-limits.json

</details>

## Slice 1b · Periods, floor plans and supervisors

- [ ] Scope `periods-list.ts`, `period-dialog.ts` and `floor-plans-screen.ts` by department. Keep menus, overrides, last orders, sets and full-screen editor. Add period/set beside each sentence. Check `navigation`, `menu-timetable` (special day), `venue-departments-shell.unsaved` and `periods-list.editing` for direct links, drafts across tabs, separate period Save, discard prompts and read-only list and Periods/Floor plans. Use opening-hours for `venue.view`, including Now. Test full settings still require `venue.configure` in routes. Remove both sidebar entries. Keep search, Calendar, returns and direct links scoped to the department. Put period navigation in new `department-periods.ts`.

<details><summary>Added lines · 400-700 product, 250-500 tests</summary>

Land-check:
product: 400-700
tests: 250-500
files:
- apps/dashboard/src/navigation*
- apps/dashboard/src/dashboard-app*
- apps/dashboard/src/*calendar*
- packages/venue-service/src/dashboard/*department*
- packages/venue-service/src/dashboard/*period*
- packages/venue-service/src/dashboard/floor-plan*
- packages/venue-service/src/dashboard/index*
- packages/venue-service/src/dashboard/strings*
- packages/venue-service/src/routes*
- packages/dashboard-kit/src/contract*
- apps/server/src/guide/*
- docs/developers/*.md
- scripts/product-file-size-limits.json

</details>

## Slice VAT · Table sales

27 December, 23:37 · After Lane L’s read, the watcher cleared new table orders.

28 December, 00:43 · The watcher relayed the owner’s decision, “Always eat-in”.
Lane L reads this fiscal extension before work. Owner lands. Independent of #7529. No database rebuild.

28 December, 01:44 · The watcher cleared first placement from Menu. Use the destination
zone for a new bill and the target bill’s rate for an addition. Check the filed rates.
A bill moved to the Counter without a zone can keep its table service mode, so use
the table party to decide whether it can switch. Allow 80 more product and 150 more test lines.

28 December, 01:58 · The watcher cleared removing the unused dining event listener
and using the Counter’s Pay and Send question in tests, allowing 80 more test lines.

28 December, 02:17 · The watcher cleared keeping the rate on a part-paid basket
when first placed on its own and hiding the choice on an unplaced room basket.
Allow about 10 more product and 25 more test lines.

28 December, 03:08 · The watcher replaced the 23:10 Dashboard decision. Show **How it sells**
wherever takeaway VAT applies. Only **Starts as** needs a Counter. A basket paid without a
table follows the department, even in a dining room. Hide **Eat here** on tables and extend
the **Take away** strip across the wide order column. Allow 40 more product and 60 more test lines.

**PR first line — New table orders now charge eat-in VAT even in Take-away departments. Tables lose the Take away switch.**

- [ ] **Reuse** the effective zone service in `dining.ts` to start every fresh table bill eat-in, including a second bill. Whole transfers retain the stored choice (`docs/backlog/till.md:1623–24`). Splits copy the source choice (`working-order-open.ts:185–198,232–235`) so splitting a bill does not reprice its dishes. Bills already open as takeaway stay takeaway through later rounds and payment. Never change issued receipts. Keep `order.dining_differs` for moves of dishes and merges between eat-in and takeaway bills.
- [ ] **Remove the table switch.** Exclude bills attached to a table party in `findOrdersWithDiningChoice`. In `order-dining.ts`, `readOrderDinings` then returns `diningChoice: "none"` and `switchOrderDining` refuses changes with `order.dining_fixed`. Reuse `diningShown` for the read-only **Take away** label. Even an unsent takeaway bill cannot switch back at a table. Keep Counter and collection behaviour. No new UI.
- [ ] **Till.** Remove the table change handler in `till-dining-switch.ts`, the choice before seating in `till-app.ts`, its replay in `till-table-opening.ts` and the table-only `tableRateQuestion`. Keep the saved label and Counter controls. Replace switch scenarios with checks for the missing control and retain the mixed-bill refusal.
- [ ] **Dashboard.** As requested by the watcher on 27 December at 23:10, limit **How it sells** and **Starts as** in `department-settings.ts` and `department-setting-search.ts` to departments with an effective Counter zone where takeaway VAT applies. Omit hidden fields on save. A tables-only venue can already **Add zone**, then edit the empty zone and choose **How orders start → Counter service** (`packages/venue-service/src/dashboard/department-dialogs.ts:378–383`, `zone-edit-dialog.ts:367–375`, `service-settings-fields.ts:146–149`).
- [ ] **Guide.** In all five `guide/*/table-service.md` translations under `{#eat-here-or-take-away}`, limit the choice to Counter orders. Keep the whole-bill transfer rule. Replace the table switch and separate-bill advice with “If a guest at a table wants something to take away, sell it at the **Counter**.”
- [ ] **Tests.** Keep all service and dining combinations in `dining.test.ts` and include a table in `findOrdersWithDiningChoice`. Test the sent and paid locks with Counter orders, keeping the payment and filing checks. In `order-dining.start`, `.read` and `.switch`, check first, second and split bills, no choice before or after sending, a refused change (409, unchanged revision) and a successful Counter switch. Check no switch before seating or on saved bills in `till-app-dining`, plus table-only and mixed departments in `department-settings` and `department-setting-search`.
- [ ] Keep `order-dining.filing`’s 10%/10% for a new table bill and 21%/4% for an open takeaway bill with a later round. Seed stored takeaway bills with `testing/takeaway-menu.ts`’s `setDining`. Retain `move-bill.dining`, split invoice, payment and kitchen slip assertions.

<details><summary>Added lines · 60-340 product, 100-605 tests</summary>

Land-check:
product: 60-340
tests: 100-605
files:
- packages/venue-service/src/dining*
- packages/venue-service/src/dashboard/department*
- apps/server/src/order-dining*
- apps/server/src/split-bill.fiscal.test.ts
- apps/server/src/pay-for-items.converted.test.ts
- apps/server/src/move-bill.dining.test.ts
- apps/server/src/move-bill.ts
- apps/server/src/placement-lines.ts
- apps/server/src/till-api.allergy-move.test.ts
- apps/server/src/till-api.counter-round.test.ts
- apps/server/src/errors.ts
- apps/server/src/working-order-open.ts
- apps/till/src/i18n/*
- packages/module/src/module.ts
- apps/server/src/custom-item-dining.test.ts
- apps/server/src/set-menu-dining-switch.test.ts
- apps/server/src/attendance-order-command-routes.test.ts
- apps/server/src/testing/added-dish.ts
- apps/server/src/testing/takeaway-menu.ts
- apps/server/src/guide/*/table-service.md
- apps/till/src/screens/till-dining-switch.ts
- apps/till/src/till-app.ts
- apps/till/src/state/till-table-opening.ts
- apps/till/src/state/custom-item-rates*
- docs/backlog/till.md
- docs/superpowers/plans/2026-12-27-d-a2523-department-page.md
- docs/backlog.md
- apps/till/test/bill-pay-app.ts
- apps/till/src/till-app-close-counter-bill.test.ts
- apps/till/src/till-app-counter-adjustments.test.ts
- apps/till/src/till-app-counter-custom-item*.test.ts
- apps/till/src/till-app-pay-for-items.test.ts
- apps/till/src/*dining*
- apps/till/src/*order*
- docs/developers/*.md
- scripts/product-file-size-limits.json

</details>

## Slice 2a · Explicit zone service after #7529

- [ ] Require Table or Counter on every zone write, including Add zone in `department-dialogs.ts`, `routes.ts` and first setup in `provisioning.ts`. Use existing storage. Remove department choice and manual ordering from the editors. Sort by name. Update seeds, imports, till tabs and defaults. Check `operations`, `routes` and `configuration-transfer` for explicit service, round trips and missing choices. Stop reading both department service and saved zone order in 2a. Drop the two unused columns in 3a (watcher 22:45).

<details><summary>Added lines · 350-850 product, 250-600 tests</summary>

Land-check:
product: 350-850
tests: 250-600
files:
- packages/venue-service/src/dashboard/*department*
- packages/venue-service/src/dashboard/zone*
- packages/venue-service/src/dashboard/strings*
- packages/venue-service/src/operations*
- packages/venue-service/src/routes*
- packages/venue-service/src/provisioning*
- packages/venue-service/src/*zone*
- packages/db/src/testing/seed*
- packages/db/src/configuration-transfer*
- packages/country/src/demo.ts
- packages/country-es/src/demo/floor.ts
- packages/module/src/module.ts
- packages/ui/src/floor*
- packages/shared/src/*zone*
- apps/server/src/*zone*
- apps/till/src/*zone*
- packages/dashboard-kit/src/contract*
- docs/developers/*.md
- scripts/product-file-size-limits.json

</details>

## Slice 2b · Zone rows and service tabs

- [ ] When Service and Tables retire, remove the unused whole-venue layouts in `periods-list.ts` and `floor-plans-screen.ts`. Move the checks for behaviour staff still use onto the department tabs (watcher, 28 December 03:53).
- [ ] Replace the window with Details rows. In `routes.ts` save department and zones together or roll back. Test venue-wide duplicates and Counter with tables mark the row and tab. Blank rows get Remove and Undo (rules-check § Deleting a zone, line 106). Confirm impacts before immediate deletion, preserving blockers and drafts.
- [ ] Check in `venue-departments-shell` that saved zones determine tabs after Save. No supports switches. Tables bring Floor plans and Table service (Inactivity alerts, Needs clearing, per-zone Pay before sending). Counter service gets Orders are for (Eat-in/Take-away/Ask with Starts as), payment and ticket. By zone summarises and overrides the latter two for multiple counters. Clear lone overrides. Retarget zone links/search. Put the rows in new `department-zones.ts` and joint save in `department-routes.ts`. In picture 04 rename Warnings on the floor plan to Inactivity alerts, drop “A table is flagged only when nothing has happened.” and shorten Pay before sending to “Dishes go to the kitchen once the bill is paid.”

**28 December, watcher at 17:25 and 17:46, Lane P at 17:37.** Where takeaway VAT applies and there is no counter, keep **Orders without a table are for** on Details under Add zone. Search opens Details there. Only Counter service shows **Starts as**. Carry this through 2c and 3a.

<details><summary>Added lines · 650-1040 product, 400-1160 tests, 2 test support</summary>

Land-check:
product: 650-1040
tests: 400-1160
files:
- packages/venue-service/src/dashboard/periods-list*
- packages/venue-service/src/dashboard/floor-plans-screen*
- packages/venue-service/src/dashboard/*department*
- packages/venue-service/src/dashboard/zone*
- packages/venue-service/src/dashboard/strings*
- packages/venue-service/src/department*
- packages/venue-service/src/routes*
- packages/venue-service/src/operations*
- packages/dashboard-kit/src/contract*
- apps/dashboard/src/*department*
- apps/server/src/guide/*
- docs/developers/*.md
- scripts/product-file-size-limits.json

</details>

## Slice 2c · Retire the separate zone window and venue-wide layouts

The watcher split this work from 2b on 28 December at 13:23 and confirmed
the limits at 15:28. Old zone links open the department’s Details. Keep
the checks for editing, navigation and focus on the department tabs.
The watcher included the unused Add zone dialog and repeated table
headings at 16:12.

Land-check:
product: 0-200
tests: 0-700
files:
- packages/db/src/english-only.ts
- packages/venue-service/src/dashboard/*department*
- packages/venue-service/src/dashboard/client*
- packages/venue-service/src/dashboard/floor-plans-screen*
- packages/venue-service/src/dashboard/periods-list*
- packages/venue-service/src/dashboard/service-*
- packages/venue-service/src/dashboard/strings.ts
- packages/venue-service/src/dashboard/table-codes*
- packages/venue-service/src/dashboard/zone*
- packages/venue-service/src/testing/service-settings-fixture.ts
- packages/venue-service/src/testing/zone-edit-fixture.ts
- packages/ui/src/components/wt-data-table*
- docs/developers/*.md
- docs/backlog.md
- docs/superpowers/plans/2026-12-27-d-a2523-department-page.md

## Department links and required fields

The watcher separated these fixes from 3a on 28 December at 18:24.
From Table QR codes, open Table service in the selected department.
The watcher clarified at 19:34 that Departments opens the list, while Save
and Cancel return to the QR zone. Check both destinations in the shell.
If there is no plan, open that department’s Floor plans tab. Link existing plans
to their editor. Table QR codes stays hidden. #7671 already marked empty
required fields in red (DESIGN.md, Required). Lane P passed the Details
pictures at c07961c85a. Its two cleanup requests remove the unused
invoice prompt and use the same empty field marker for zone rows.

Land-check:
product: 5-10
tests: 8-28
files:
- packages/dashboard-kit/src/contract.ts
- packages/venue-service/src/dashboard/department-page.ts
- packages/venue-service/src/dashboard/venue-departments-shell*.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/venue-settings*.ts
- apps/dashboard/src/screens/department-receipt-editor*
- packages/venue-service/src/dashboard/department-settings.ts
- packages/venue-service/src/dashboard/table-codes*
- packages/venue-service/src/testing/department-edit-fixture.ts
- docs/superpowers/plans/2026-12-27-d-a2523-department-page.md

## Slice 3a · Stored phone rules and box enforcement

**PR first line — Rebuild the core starting database.** This is the only rebuild. Go-live transfer requires watcher review as fiscal work. Remove department `order_start` and obsolete zone ordering, require zone service in `floor-zones.ts`. Run `pnpm --filter @waitron/server migration-baseline rebuild --set core` and the five checks in `.claude/rules/data.md:396–403`. Count generated files separately.

**28 December 2026.** [#7635](https://github.com/clintongormley/waitron/pull/7635) replaces the blanket exclusion below for slices 3a and 3b. Reuse its phone payment check. When you enable phone orders for a department, leave a Pay before sending zone off if guests cannot pay by phone. Show why on its row. Refuse an explicit conflict. Neither enabling the department again nor restoring phone payment turns that zone on automatically (watcher, Lane E, 15:32).

- [ ] Store ordering, phone payment, approval and eligible tills by department with zone overrides. Keep Pay before sending zones off on department enable. Reject explicit conflicts both ways. Counter conversion disables ordering. Test inheritance, device deletion and imports in `operations-table-ordering` and transfer tests. In `guest-send` check First waits at unseated tables or above either department ten-minute limit (quantity, amount), #7529’s paid-table case and Every always waiting. Check payment isolation in `guest-payment` and routing in till alerts.

<details><summary>Added lines · 500-950 product, 350-750 tests</summary>

Land-check:
product: 500-950
tests: 350-750
files:
- packages/venue-service/src/*table-order*
- packages/venue-service/src/operations*
- packages/venue-service/src/*zone*
- packages/venue-service/src/routes*
- packages/db/src/schema/floor-zones*
- packages/db/src/schema/venue-service/service*
- packages/db/src/configuration-transfer*
- packages/db/src/classification*
- packages/db/src/go-live-transfer*
- packages/db/src/drizzle/*
- packages/dashboard-kit/src/contract*
- packages/payments/src/settings*
- packages/composition/src/modules.ts
- packages/shared/src/*table*
- apps/server/src/guest-*
- apps/server/src/*table-order*
- apps/till/src/*alert*
- scripts/migration-baseline-epoch.json
- scripts/transferred-fields*
- scripts/schema-constraints.test.ts
- docs/developers/*.md
- scripts/product-file-size-limits.json

</details>

## Slice 3b · Online table orders tab

**28 December 2026, watcher at 21:27.** Before you show the controls, retire the venue-wide approval and phone payment settings and their routes. Show the Every order reason on the till and update all five guides. Keep Any till when a zone loses its last named till.

- [ ] Show `table-codes-page` after Table service. Keep print/replace and Cloud, SumUp and email checks. Test hidden access, department defaults, By zone overrides, errors opening the right tab and section, and Every hiding limits. In `wt-combobox` test Any till and named tills clearing each other. Update both shared component guides.

**28 December 2026, watcher at 23:15.** Count test helpers within the 820 added test lines. Cover both switches with First and Every, orders below and above the limit, and adjacent zones with inherited and overridden choices.

**29 December 2026, watcher at 00:01 and 00:06.** Keep limits visible and checked when a table zone uses First even if the department uses Every. Show only inherited tills that serve the zone. Name the affected zone beside a refused phone choice. Retire the single-zone write. The picture corrections allow 145 additional product lines. The route checks moved from the old write add 36 lines and remove 32, so 32 may count above 820.

<details><summary>Added lines · 400-995 product, 250-852 tests</summary>

Land-check:
product: 400-995
tests: 250-852
files:
- apps/dashboard/src/screens/table-codes*
- apps/dashboard/src/dashboard-app*
- apps/dashboard/src/navigation*
- apps/dashboard/src/i18n/*
- packages/venue-service/src/dashboard/*department*
- packages/venue-service/src/dashboard/strings*
- packages/dashboard-kit/src/contract*
- packages/ui/src/components/wt-combobox*
- apps/server/src/guide/*
- docs/developers/*.md
- docs/superpowers/specs/*-a2373-table-codes-design.md
- scripts/product-file-size-limits.json

</details>

## Slice 4 · Menus and front page

**4–5 likely go to G. D801 and J’s D802 must be on Cloud main before 4 lands and deployed before any connected box gets 4** (watcher 27 Dec 22:21). On GET or HEAD at `/`, a language root or an ordering page (200, 302 or 404, omit on 429 or 503), the box sends `X-Waitron-Collection: 1` if enabled with a valid counter in any department, including while paused or closed, or `X-Waitron-Collection: 0` once none do. With `1` also send `X-Waitron-Collection-Phone` using the first collection department in list order with a public number. Test skipping departments without a number and clearing a stale number. Cloud uses that answer instead of the redirect to `/_order/collect` and keeps the existing collection contact separate from table contacts. Test a table visit then an outage after both lists load. Call still uses the collection number. After a fresh off answer it disappears.

- [ ] Put address parsing in new shared `customer-menu-paths.ts` and front-page rendering in `customer-menu-front.ts` outside `main.ts`. Share paths across `customer-menu-public.ts`, `main.ts`, `customer-menu-link.ts` and `menu-online-save.ts` including QR, embed and dishes. J’s `receipts/d801/address-words.md` gives English menu/order, Spanish and Galician carta/pedir, Catalan and Valencian carta/demanar. Printed links omit language. Keep aliases redirecting to `readContentLanguages` default words (fallback English). Language prefixes use their words or the default’s. Retire bare menu names.
- [ ] In `customer-menu-public` and `customer-menu-app` separately test `/carta/en` (menu en), `/en` (English front) and `/en/menu/comida/dish/<id>`. With collection, `/` shows both lists (collection alone without menus), linking to existing ordering until 5. Otherwise keep menu-only behaviour. `/carta` lists menus or opens one. Only read-only menus allow embedding.

<details><summary>Added lines · 450-950 product, 350-800 tests</summary>

Land-check:
product: 450-950
tests: 350-800
files:
- apps/server/src/customer-menu*
- apps/server/src/cloud-customer-menu*
- apps/customer-menu/src/customer-menu*
- apps/customer-menu/src/main*
- apps/customer-menu/src/*i18n*
- apps/dashboard/src/*menu*
- apps/dashboard/src/i18n/*
- packages/shared/src/customer-menu*
- apps/server/src/guide/*
- docs/developers/*.md
- scripts/product-file-size-limits.json

</details>

## Slice 5a · Collection by department on box and till

- [ ] Key `collection-settings.ts` settings and pauses by department. Clear missing references on import. Scope timetable, capacity, live reads, check/send and retries to one local counter. Check `collection-times` and `till-api.collection` by pausing or filling Deli while Restaurant sells. Reject mixed baskets. Keep the existing guest entry working.

<details><summary>Added lines · 450-900 product, 350-700 tests</summary>

Land-check:
product: 450-900
tests: 350-700
files:
- packages/venue-service/src/*collection*
- packages/venue-service/src/menu-timetable*
- packages/venue-service/src/routes*
- packages/dashboard-kit/src/contract*
- packages/composition/src/modules.ts
- packages/shared/src/*collection*
- apps/server/src/*collection*
- apps/server/src/guest-*
- apps/till/src/*collection*
- docs/developers/*.md
- scripts/product-file-size-limits.json

</details>

## Slice 5b · Collection tab and period menus

- [ ] Retire Ways to order, its route and `cloud-remote.ts` entry. After Counter service reuse `ways-to-order*.ts` for switch, preparation, interval, capacity and today’s times. Orders go to one local counter (text if sole). While enabled reuse Customer menu address, QR, copy/download/print, reachability and live-change confirmation without Embed. Suggest allowed name characters or blank. Reject duplicate department words inline. Show Online collection menu / No online collection in this period only where enabled. Update Menus too. Warn before deleting or converting the collection counter. In `ways-to-order` check enable, duplicate names and warnings. Test period choices in new `period-collection.ts` through `periods-list.editing`.

<details><summary>Added lines · 400-800 product, 300-600 tests</summary>

Land-check:
product: 400-800
tests: 300-600
files:
- apps/dashboard/src/screens/ways-to-order*
- apps/dashboard/src/dashboard-app*
- apps/dashboard/src/navigation*
- apps/dashboard/src/*menu*
- apps/dashboard/src/i18n/*
- packages/venue-service/src/dashboard/*department*
- packages/venue-service/src/dashboard/*period*
- packages/venue-service/src/dashboard/strings*
- apps/server/src/cloud-remote*
- apps/server/src/guide/*
- docs/developers/*.md
- scripts/product-file-size-limits.json

</details>

## Slice 5c · Guest collection pages

- [ ] In new `collection-page.ts` carry the department through basket, contact, time, payment return and pending/last orders. `/pedir` lists ready/open times or opens one. `/pedir/deli` and `/ca-valencia/demanar/deli` open Deli. Name the selection when several. In `collection-send` and `customer-menu-app` verify two payments and returns, links after disable and J’s offline cases.

<details><summary>Added lines · 400-750 product, 300-600 tests</summary>

Land-check:
product: 400-750
tests: 300-600
files:
- apps/customer-menu/src/collection*
- apps/customer-menu/src/customer-menu*
- apps/customer-menu/src/guest-basket*
- apps/customer-menu/src/main*
- apps/customer-menu/src/i18n/*
- apps/server/src/*collection*
- apps/server/src/customer-menu*
- packages/shared/src/*collection*
- apps/server/src/guide/*
- docs/developers/*.md
- docs/superpowers/specs/2026-12-22-online-ordering-design.md
- scripts/product-file-size-limits.json

</details>
