# A2523 · One page per department

## Reuse search

- **Current design** · `~/waitron-campaign-shared/mockups/2026-12-27-department-page/` — `design.md` points 1–20, `rules-check.md`, `pictures-round-7` 01–19. Owner, 27 Dec 2026 21:29 and 21:31 including both lists and Add placement. Supersedes earlier rounds, DESIGN.md 4347–52, venue-wide phone choices and the 22 Dec ordering spec line 464.
- **Pieces used** · Checked DESIGN.md Formats/Patterns and `shared-pieces.md`. Reuse Dashboard’s `widgets/parent-link.ts`, shared `date-time.ts` clock, UI’s `form-feedback.ts`, `draftScopeFor` and `components/wt-*.ts` tabs, data table/phone rows, actions, disclosures, switches, segmented controls, inputs, notices, toast, modal and buttons. Extend `wt-combobox.ts:647` for inherited multiple choices.
- Searched `department-settings.ts`, `zone-edit-dialog.ts`, `effectiveOrderStart`, `/_order/collect` and `readCollectionSettings`. Extend existing editors, dining, pause and payment flows below. Keep both online tabs, links, search and period choices hidden via `table-codes.ts` and `collection.ts` until guests can order.

Each PR builds and names design proposals, lists removals and includes `Design rule change:`. Ask P for undrawn states including interim screens (DESIGN-A2523-REST). Update five staff languages and guides. See new checks fail then pass (`pnpm exec vitest run --maxWorkers=2` plus named files). Before readiness get P’s side-by-side pass against round 7 at 390/1280, both themes, longest labels first. **Starting database rebuilds in 2a and 3 (count generated lines separately and in totals)** — `pnpm --filter @waitron/server migration-baseline rebuild --set core`, five checks in `.claude/rules/data.md:396–403`, configuration round trip.

## Slice 1 · Departments and tabs before #7529

- [ ] Apply “The sidebar” in `dashboard-app.ts`, `navigation.ts` and venue-service’s `dashboard/index.ts`. Keep Online ordering and Ways to order hidden until their editors move in 3 and 5. Offer each tab per department in search. Carry department in Calendar, cross-links, returns and codes. Ask P for unscoped links. Link `departments-list.ts` to `venue-departments-shell.ts` with parent link and scrolling tabs. Name, Zones alphabetically and Now replace zone rows, drag, Move and service/payment columns. Keep create/delete, named setup notes and Add to a department. Refresh “Lunch until 16:00” from `menu-timetable.ts` running `keepOpen.endsAt`, otherwise Closed now, blank without clock.
- [ ] **Details** gets both names, margin, invoice description (receipt save), last-orders PIN and zone actions. Until slice 2 keep **Service** (How orders start, dining, Starts as, payment, numbered ticket), **zone editor** (name, service, payment/ticket overrides, Pay before sending) and **Tables** (No order yet, Quiet table, Needs clearing). **Receipts** keeps printer, trading name/address switches, logo, phone, email, subtitle, footer and previews. **Transfers** keeps destinations and receiving profile.
- [ ] Scope `periods-list.ts`, `period-dialog.ts` and `floor-plans-screen.ts` by department. Keep menus, overrides, last orders, sets and full-screen editor. Add period/set beside each sentence. Check `navigation`, `menu-timetable` (special day), `venue-departments-shell.unsaved` and `periods-list.editing` for direct links, drafts across tabs, separate period Save, discard prompts and read-only list and Periods/Floor plans. Use opening-hours for `venue.view`, including Now. Test full settings still require `venue.configure` in routes.

<details><summary>Added lines · 850-1550 product, 550-1100 tests</summary>

Land-check:
product: 850-1550
tests: 550-1100
files:
- apps/dashboard/src/*
- packages/venue-service/src/dashboard/*
- packages/venue-service/src/menu-timetable*
- packages/dashboard-kit/src/*
- packages/venue-service/src/routes*
- packages/ui/src/*parent-link*
- apps/server/src/guide/*
- docs/superpowers/plans/2026-12-27-d-a2523-department-page.md

</details>

## Slice 2a · Zone service after A2517 #7529

**PR first line — New table orders in Take-away departments now charge eat-in VAT. Core database rebuild required.** Lane L reads first. **Owner lands.**

- [ ] Require Table or Counter in the existing zone window (`floor-zones.ts`). Drop department `order_start` (`venue-service/service.ts`) and saved order. Update seeds, imports and all readers including till tabs and fallback defaults. Sort by name on open/save. Warn before conversion or deletion stops collection.
- [ ] Check `operations`, `routes`, `configuration-transfer`, `till-app-dining` and `order-dining.{start,switch,filing}`. Enforce eat-in for new table orders in `dining.ts`, remove table switching, compare distinct VAT rates against counter. Preserve recorded sales. Whole transferred takeaway bills stay takeaway (`move-bill.dining`, `docs/backlog/till.md:1623–24`). Mixed line moves and merges retain `order.dining_differs`.

<details><summary>Added lines · 550-1100 product, 450-900 tests</summary>

Land-check:
product: 550-1100
tests: 450-900
files:
- packages/venue-service/src/*
- packages/db/src/testing/seed*
- packages/country/src/demo.ts
- packages/country-es/src/demo/floor.ts
- packages/db/src/configuration-transfer*
- packages/db/src/schema/*
- packages/db/drizzle/*
- packages/module/src/module.ts
- packages/ui/src/floor*
- packages/shared/src/*
- apps/server/src/*
- apps/server/scripts/*
- packages/dashboard-kit/src/contract.ts
- apps/till/src/*
- apps/dashboard/src/*
- scripts/migration-baseline-epoch.json
- scripts/transferred-fields*
- scripts/schema-constraints.test.ts
- docs/developers/*

</details>

## Slice 2b · Zone rows and service tabs

- [ ] Replace the window with Details rows. In `routes.ts` save department and zones together or roll back. Test venue-wide duplicates and Counter with tables mark the row and tab. Blank rows get Remove and Undo (rules-check § Deleting a zone, line 106). Confirm impacts before immediate deletion, preserving blockers and drafts.
- [ ] Check in `venue-departments-shell` that saved zones determine tabs after Save. No supports switches. Tables bring Floor plans and Table service (Inactivity alerts, Needs clearing, per-zone Pay before sending). Counter service gets Orders are for (Eat-in/Take-away/Ask with Starts as), payment and ticket. By zone summarises and overrides the latter two for multiple counters. Clear lone overrides. Retarget zone links/search.

<details><summary>Added lines · 650-1200 product, 400-850 tests</summary>

Land-check:
product: 650-1200
tests: 400-850
files:
- packages/venue-service/src/*
- packages/dashboard-kit/src/*
- apps/dashboard/src/*
- apps/server/src/guide/*
- docs/developers/*

</details>

## Slice 3 · Online table orders

- [ ] Move `table-codes-*` after Table service, tested behind its switch until guests can order. Keep print/replace and Cloud, SumUp and email checks. Set ordering, phone payment, First/Every and eligible tills per department with By zone overrides. Any till and named tills clear each other. Department enable leaves phone orders off in Pay before sending zones. Reject explicit conflicts both ways, mark tabs and open faulty sections. Counter conversion disables ordering.
- [ ] Update `operations-table-ordering.ts`, zone/department schema, device deletion, go-live transfer and both component guides. Check `table-codes-page`, `wt-combobox`, `guest-send`, `guest-payment` and till alerts for inheritance, routing and isolated payments. First waits at unseated tables or above either department ten-minute limit (quantity, amount). Preserve #7529’s paid-table case. Every always waits and hides limits.

<details><summary>Added lines · 900-1800 product, 600-1300 tests</summary>

Land-check:
product: 900-1800
tests: 600-1300
files:
- packages/venue-service/src/*
- packages/db/src/schema/*
- packages/db/src/configuration-transfer*
- packages/db/src/classification*
- packages/db/src/go-live-transfer*
- packages/db/drizzle/*
- packages/dashboard-kit/src/contract.ts
- packages/ui/src/components/wt-combobox*
- packages/payments/src/settings*
- packages/composition/src/modules.ts
- packages/shared/src/*
- apps/dashboard/src/*
- apps/server/src/*
- apps/till/src/*
- apps/customer-menu/src/*
- scripts/migration-baseline-epoch.json
- scripts/transferred-fields*
- scripts/schema-constraints.test.ts
- docs/developers/*
- docs/superpowers/specs/*-a2373-table-codes-design.md

</details>

## Slice 4 · Menus and front page

**4–5 likely go to G. Deploy Cloud D801 and J’s D802 before 4, then the box** (watcher 27 Dec 22:21). On GET or HEAD at `/` or a language root (200, 302 or 404, omit on 429 or 503), the box sends `X-Waitron-Collection: 1` if enabled with a valid counter in any department, including while paused or closed, or `X-Waitron-Collection: 0` once none do. Cloud uses that answer instead of the redirect to `/_order/collect` and keeps the existing collection contact separate from table contacts. Test a table visit then an outage after both lists load. Call still uses the collection number. After a fresh off answer it disappears.

- [ ] Share paths across `customer-menu-public.ts`, `main.ts`, `customer-menu-link.ts` and `menu-online-save.ts` including QR, embed and dishes. J’s `receipts/d801/address-words.md` gives English menu/order, Spanish and Galician carta/pedir, Catalan and Valencian carta/demanar. Printed links omit language. Keep aliases redirecting to `readContentLanguages` default words (fallback English). Language prefixes use their words or the default’s. Retire bare menu names.
- [ ] In `customer-menu-public` and `customer-menu-app` separately test `/carta/en` (menu en), `/en` (English front) and `/en/menu/comida/dish/<id>`. With collection, `/` shows both lists (collection alone without menus), linking to existing ordering until 5. Otherwise keep menu-only behaviour. `/carta` lists menus or opens one. Only read-only menus allow embedding.

<details><summary>Added lines · 450-950 product, 350-800 tests</summary>

Land-check:
product: 450-950
tests: 350-800
files:
- apps/server/src/customer-menu*
- apps/server/src/cloud-customer-menu*
- apps/customer-menu/src/*
- apps/dashboard/src/*menu*
- apps/dashboard/src/i18n/*
- packages/shared/src/*
- apps/server/src/guide/*
- docs/developers/cloud-connection.md

</details>

## Slice 5 · Online collection

- [ ] Retire Ways to order, its route and `cloud-remote.ts` entry. After Counter service reuse `ways-to-order*.ts` for switch, preparation, interval, capacity and today’s times. Orders go to one local counter (text if sole). While enabled reuse Customer menu address, QR, copy/download/print, reachability and live-change confirmation without Embed. Suggest allowed name characters or blank. Reject duplicate department words inline. Show Online collection menu / No online collection in this period only where enabled. Update Menus too.
- [ ] Key `collection-settings.ts` settings and separate pauses by department. Clear missing references on import. Carry department ID through timetable, capacity, live reads, basket, contact, time, check/send, retry, payment return and pending/last orders. `/pedir` lists ready/open times or opens one. `/pedir/deli` and `/ca-valencia/demanar/deli` open Deli. Name the selection when several.
- [ ] In `collection-times`, `till-api.collection`, `collection-send` and `customer-menu-app` pause/fill Deli while Restaurant sells. Reject mixed baskets. Enable when guests can order. Verify two payments, correct returns, existing order links after disable and J’s offline checks.

<details><summary>Added lines · 1250-2450 product, 950-1900 tests</summary>

Land-check:
product: 1250-2450
tests: 950-1900
files:
- packages/venue-service/src/*
- packages/dashboard-kit/src/contract.ts
- packages/composition/src/modules.ts
- packages/shared/src/*
- apps/dashboard/src/*
- apps/server/src/*
- apps/customer-menu/src/*
- apps/till/src/*
- docs/developers/*
- docs/superpowers/specs/2026-12-22-online-ordering-design.md

</details>
