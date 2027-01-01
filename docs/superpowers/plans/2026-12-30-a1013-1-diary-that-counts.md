# A1013 stage 1 · The booking diary can count

> **For agentic workers:** build one pull request at a time, test first, with superpowers:subagent-driven-development. Steps use `- [ ]`. Stage 2 is [its own plan](2026-12-30-a1013-2-guest-page.md).

**Goal:** staff's booking diary knows how long each booking lasts and which tables it holds, and Waitron finds the tables, pushing Moveable tables together for a big party.

**How:** a department gets table types, and a table takes its seats from its type. A function without a database works out the best arrangement of the room. The server reads the room for it, and the bookings module saves the answer. The Dashboard's diary, the floor map and seating then use every table a booking holds.

**Spec:** [Online table booking](../specs/2026-12-29-online-booking-design.md), approved by the owner on 30 December 2026: "The rest is approved. Build the plan and queue with the watcher". Read "The rules" and "Stage 1" with every pull request here. The spec wins where the two differ, except on old data (see Global constraints).

## Reuse search

Run on `main` at `9c2cb3a3d9`: `rg -n "bookingTableOffLayout|zoneLayoutsOn|layoutTables|withTableIds|bookingsOnTables|reservedTime|wakeOn|tableId" apps/server/src packages/{bookings,module,venue-service,db}/src`, and the folder listings of `packages/bookings/src/dashboard`, `apps/dashboard/src/screens/floor-plan-*` and `packages/venue-service/src/dashboard/floor-plan-*`.

| Found | Here |
| --- | --- |
| `zoneLayoutsOn` (`floor-layout-due.ts`), `layoutTables` (`floor-plan.ts`), `placeOf` (`floor-booking-warnings.ts`), read together in `booking-floor-layout.ts` | Used as they are by the room reader. They already answer which plan is due at a time |
| `localTimeOccurrences`, `resolveDepartmentDays`, `resolveZoneClosedDays` (`@waitron/venue-service`), `businessDayAt` (`@waitron/shared`) | Used for instants, closures, periods and the business day |
| Seating with `withTableIds` (`till-table-routes.ts`, the `joinTables` and `joinMergeMembers` loop) | Moved into one function, called by the till and by Dashboard seating |
| `JobDefinition.wakeOn` (`job-runner.ts`), `collection-release-job.ts` as the model | Used: the room is put in order after other people's work commits |
| `bookingsOnDay`, `BOOKINGS_FLOOR_ANNOTATIONS`, `BOOKINGS_TABLE_REMOVAL` | Extended from one table to several |
| `floor-plan-set-dialog.ts`, `floor-plan-set-delete-dialog.ts` | The model for the type's dialog and its Delete… |
| `wt-row-actions`, `wt-data-table`, `wt-banner`, `wt-switch`, `wt-form-actions`, `wt-number-input` | Used as they are |
| `bestFit` or any other search over arrangements | None exists. The arranger is new |

Not used: `collection-times.ts` counts orders for each time and knows no tables.

## Current design

Pictures in `~/waitron-campaign-shared/mockups/2026-12-29-online-booking/pictures/`, approved 30 December 2026. They replace today's look of the Bookings page (00) and of Seats in the floor plan editor.

| Pull request | Pictures |
| --- | --- |
| 2 · Types on the Floor plans tab | 07-table-types, 08-table-type, 94-dark-table-type, 91-es-table-type |
| 3 · Type in the editor | 09-floor-plan, 09-add-tables |
| 8 · The booking's window | 12-edit-booking, 13-table-taken |
| 9 · The list | 17-diary-any-time, 10-diary (without the requests, the ⋮ beside the title and Booked by), 92, 95 |
| 10 · By table | 11-diary-tables, 93-dark-diary-tables |

`design.md` beside them lists the states that are not drawn. **Pieces used** and new pieces are named in each pull request.

## Global constraints

- `98/98/98/95` coverage and a mutation floor of 90 where it applies. Product files stay under 1,000 lines or their cap. `opening-hours-screen`, `department-settings`, `floor-plan-editor`, `floor-plans-screen`, `dashboard-app`, `till-app` and `booking-payment-dialog` are nearly full: new code goes in new files.
- Fiscal records, invoices and booking payments are not touched. `booking_advances` keeps its shape.
- Every read and write of a booking by its id checks the booking's department against what the person or device may use.
- Staff strings in en, es, ca, ca-ES-valencia, gl and eu. Guides in en, es, ca, ca-ES-valencia and gl. Zone is the staff word, area the guest's.
- A refusal says what failed and never what to do next.
- Visible pull requests go to lane P in a local commit before the first push, with fresh pictures at 390 and 1280, both themes, beside the approved ones. Each names its `Design rule change:` lines. Lane P alone edits `DESIGN.md`.
- A schema change rebuilds that set's one starting migration (`pnpm --filter @waitron/server migration-baseline rebuild --set core` or `--set bookings`), and the pull request's first line says the venue must be reset.
- **No old data is converted.** `CLAUDE.md` section 3 forbids it before go-live. So the spec's "At the upgrade" and "Bookings that already exist" are not built, nor their "Needs a type" and "Choose a department" lines: every new table that is not a joined one must have a type, and every booking a department.
- Tests of a room's arithmetic live with the arranger, of layouts and closures with the room reader, of saving with the bookings module. A screen's test checks what the screen shows and sends.

## Order, and what waits for whom

31 December 2026, watcher at 06:15 and 06:25 — Land 5a on main first, without lane J’s pending booking payments. Lane J then takes 5a into its branch.

| | Pull request | Needs | Product | Tests |
| --- | --- | --- | ---: | ---: |
| 1 | Table types, stored and served | – | 330–600 | 350–700 |
| 2 | Table types on the Floor plans tab | 1 | 740–820 | 330–520 |
| 3 | Type in the floor plan editor | 1, 2 | 150–320 | 200–390 |
| 4 | The arranger | – | 320–480 | 500–800 |
| 5a | A booking has a department, a business day and an end | lanes I and J, below | 280–430 | 300–480 |
| 5b | A booking can hold several tables | 5a | 300–480 | 260–450 |
| 6a | Reading the room | 1, 4, 5a | 230–360 | 300–480 |
| 6b | Waitron chooses the tables | 5b, 6a, 11 | 280–430 | 380–580 |
| 7 | The room stays in order; walk-ins | 6b | 260–420 | 400–620 |
| 8 | The booking's window | 6b | 330–500 | 340–540 |
| 9 | The list | 5b, 6a | 330–500 | 330–520 |
| 10 | By table | 6a, 9 | 380–560 | 300–480 |
| 11 | Seat every table, show every table | 5b | 260–420 | 380–600 |

1 and 4 can start at once, side by side. **5a starts only when A2591 I1 and I2 (lane I) and A2178 (lane J) are on `main`:** they rewrite the same functions in `bookings.ts`, `floor.ts`, `payments-seat.ts` and `booking-seats.ts`, and decide which party a booking's payment belongs to. Never edit their branches. 6a can run beside 5b. After both, 9 and 11 can run side by side.

**6b lands after 11.** 6b is where a booking first gets a second table, and only 11 can seat it at both.

Three files are nearly full: `till-table-routes.ts` (952 of 1,000 lines), `parties.ts` (985) and `customer-menu-public.ts` (999). New code goes beside them. A migration rebuild also changes `scripts/migration-baseline-epoch.json`.

## Names used across the pull requests

```ts
// packages/shared/src/table-type.ts
export interface TableFigures { seats: number; lostPerSide: number }
/** The most guests n tables of these figures seat in a line; [] is 0, one table its seats. */
export function lineSeats(tables: readonly TableFigures[]): number;

// packages/bookings/src/arrange/arrange-room.ts, no imports from the database
export interface RoomTable extends TableFigures {
  id: string; zoneId: string; moveable: boolean; order: number;
  /** Tables standing side by side with it on this plan, by the direction of the line. */
  beside: { across: readonly string[]; down: readonly string[] };
}
/** Tables joined in the plan or by staff today: one table with its own seats. */
export interface RoomUnit { tableIds: readonly string[]; zoneId: string; seats: number; order: number }
export interface RoomLayout { tables: readonly RoomTable[]; units: readonly RoomUnit[] }
export interface RoomBooking {
  id: string; party: number; from: number; until: number;
  layout: string;                          // key into layouts
  zoneIds: readonly string[] | null;       // null: every zone of the layout
  held: readonly string[];                 // [] when it has no table
  mayMove: boolean;
}
export interface RoomQuestion {
  layouts: ReadonlyMap<string, RoomLayout>;
  bookings: readonly RoomBooking[];
  busy: readonly { tableIds: readonly string[]; from: number; until: number }[];
  /** The booking being made or changed; null puts the room in order. */
  wanted: string | null;
  steps: number;
}
export interface RoomAnswer {
  /** Only bookings whose tables change. */
  changes: ReadonlyMap<string, readonly string[]>;
  /** False when `wanted` got no table. */
  found: boolean;
  /** False when the steps ran out before every arrangement was seen. */
  complete: boolean;
}
export function arrangeRoom(question: RoomQuestion): RoomAnswer;

// packages/module/src/booking-room.ts, bound by boot into CoreServices.bookingRoom
export interface BookingRoom {
  /** Null when the local time does not exist that night. The first of two when it comes twice. */
  arrival(tx: Transaction, at: { date: string; time: string }): Promise<{ instant: Date; businessDay: string } | null>;
  /** The department's zones that `read` leaves out at `at` because they are closed then. */
  closedZones(tx: Transaction, ask: { departmentId: string; at: Date }): Promise<readonly { id: string; name: string }[]>;
  read(tx: Transaction, ask: { departmentId: string; now: Date; arrivals: ReadonlyMap<string, Date> }): Promise<{
    layoutOf: ReadonlyMap<string, string>;
    layouts: ReadonlyMap<string, RoomLayoutRead>;   // the same shape as RoomLayout
    /** Parties at tables, with the booking they came from. */
    inUse: readonly { tableIds: readonly string[]; since: Date; bookingId: string | null }[];
  }>;
  /** The rows and groups the diary draws for one business day. */
  day(tx: Transaction, ask: { departmentId: string; businessDay: string }): Promise<{
    periods: readonly { name: string; startsAt: Date; endsAt: Date }[];
    zones: readonly { id: string; name: string; tables: readonly { ids: readonly string[]; name: string; seats: number | null }[] }[];
  }>;
}
```

`RoomTable.id` is the working table's id (`dining_tables.id`).

## Review focus

Conditions the spec implies that are easy to miss. Each has its test in the pull request named.

1. **A table added to a coming plan.** A reset gives every table of the zone a working record, but one added since the last reset has none, so it could not be booked until the next. PR 6a makes the record when the plan is saved.
2. **Two plans in one booking's stay.** A long lunch on the lunch plan holds Table 5; the dinner plan joins Tables 5 and 6. The joined table is not free until lunch leaves. PR 4, by comparing real tables, never the joined name.
3. **The room changes for a coming day.** The terrace closes next Saturday, or Table 5 leaves that plan. Saturday's bookings move at once, not when somebody next saves one. PR 7.
4. **A payment that empties a table must not wait for the arranging.** PR 7.
5. **A manager wants to delete a table.** Waitron's own choice of a table must not lock it for weeks. PR 6b.

---

## 1 · Table types, stored and served

**Files.** New `packages/shared/src/table-type.ts`, `packages/db/src/schema/table-types.ts`, `apps/server/src/table-types.ts`, `apps/server/src/table-type-routes.ts`. Changed: `packages/db/src/schema/floor-plans.ts` (`typeId`), core's schema index, `packages/db/src/classification.ts` (`state`, and its change source), `packages/db/src/configuration-transfer.ts`, `apps/server/src/floor-plan.ts` (`masterColumns`, `checkSave`, `changedShared`), `management-floor-routes.ts`, where a department is created and where the starter restaurant is made, `apps/server/scripts/demo-seed/seed-floor.ts`.

**Stored.** `table_types`: `id`, `departmentId`, `name` (unique in the department, not blank), `seats` 1–999, `lostPerSide` 0–99. `floor_plan_tables.type_id` is nullable, for a joined table only. `floor_plan_tables.seats` stays: a typed table's seats are written from its type at every save of either, so today's readers of seats do not change. A joined table keeps its own.

**Served.** With the permission the floor plan routes already require:

- `GET /management-api/departments/:id/table-types` → `{ id, name, seats, lostPerSide, tables: number }[]`, by seats, then name
- `POST` to the same path, `PATCH /management-api/table-types/:id`, both `{ name, seats, lostPerSide }`
- `DELETE /management-api/table-types/:id`
- refusals `table_type.not_found`, `table_type.name_taken`, `table_type.invalid {field}`, `table_type.in_use {tables, name}`
- the layout save accepts `typeId` beside `seats`. PR 3 makes it required and drops `seats` for a table that is not joined.

- [ ] `table-type.test.ts`, "two tables for 4 seat 6 and three seat 8"; "a table for 2 with nothing lost beside a table for 4 seats 5"; "a table never seats fewer than none" (seats 1, lost 2: `lineSeats` of three is 0 or more); "the ends are the tables that would lose most by standing in the middle" (figures 4/2, 4/0, 4/0 seat 10, not 8; 1/3, 4/2, 4/2 seat 4, not 2).
- [ ] `table-types.test.ts`: a new department has Table for 2 (0 lost), Table for 4 (1) and Table for 6 (1). Changing a type's seats changes `seats` of its ten tables in every plan and raises each plan's revision once. Changing it moves no booking. Delete of a type in use answers `table_type.in_use` with the count. A type of another department is refused on a table.
- [ ] Today's rows: changing a type while the plan is in use reaches the live tables the way a changed `seats` does today (find that path from `changedShared`, and use it).
- [ ] Export and import carry the types and each table's type. Extend the round-trip test in `configuration-transfer.test.ts`.
- [ ] Rebuild the core migration. Run `scripts/{classification-complete,schema-constraints,append-only-triggers,starting-migrations,english-only}.test.ts` and `packages/composition/src/composition.test.ts`.

```
Land-check:
product: 330-600
tests: 350-700
files:
- docs/superpowers/plans/2026-12-30-a1013-1-diary-that-counts.md
- packages/provisioning/src/configuration-transfer*
- packages/provisioning/test/configuration-bundle.ts
- packages/venue-service/src/index.ts
- packages/venue-service/src/move-table-types.ts
- packages/venue-service/src/service-delete.ts
- scripts/transferred-fields.ts
- scripts/personal-log-params.test.ts
- scripts/schema-constraints.test.ts
- apps/server/scripts/demo-seed/seed.madrid-baseline.test.ts
- apps/server/scripts/demo-seed/testing/madrid-semantics.ts
- apps/server/src/cloud-remote-management.ts
- apps/server/src/configuration-import.test.ts
- apps/server/src/configuration-transfer.test.ts
- apps/server/src/first-setup-command-start-again.test.ts
- apps/server/src/service-delete.integration.test.ts
- apps/server/src/testing/clear-provision-fixture.ts
- packages/shared/src/table-type*
- packages/shared/src/index.ts
- packages/db/src/schema/table-types*
- packages/db/src/schema/floor-plans*
- packages/db/src/schema/index.ts
- packages/db/src/index.ts
- packages/db/src/classification*
- packages/db/src/configuration-transfer*
- packages/db/drizzle/*
- packages/venue-service/src/provisioning*
- packages/venue-service/src/starter-content*
- packages/venue-service/src/operations*
- packages/venue-service/src/configuration-transfer*
- scripts/migration-baseline-epoch.json
- apps/server/src/errors.ts
- apps/dashboard/src/i18n/codes*
- apps/server/src/table-type*
- apps/server/src/floor-plan*
- apps/server/src/management-floor-routes*
- apps/server/src/management-api*
- apps/server/scripts/demo-seed/seed-floor*
- docs/backlog*
```

## 2 · Table types on the Floor plans tab

Pictures 07, 08. **Files.** New in `packages/venue-service/src/dashboard/`: `table-types-section.ts` (`<wt-table-types-section>`, placed under the plans by `floor-plans-screen.ts`, which has room for the tag and little more), `table-type-dialog.ts`, `table-type-delete-dialog.ts`, `joined-tables-picture.ts`. Changed: the package's Dashboard client, strings and live queries.

**Pieces used.** `wt-data-table` rows with `wt-row-actions`, as the plans above it; the dialog and footer of `floor-plan-set-dialog.ts`; `wt-number-input`. **New piece:** `joined-tables-picture.ts`, two and three tables in a line with their chairs and the totals. Nothing draws chairs from figures today.

- [ ] At both widths the list shows seats under each type’s name, how many tables use it on the right, and "Add table type" below. Edit shows seats lost (picture 07, watcher 30 December 02:09).
- [ ] The dialog's two sentences come from `lineSeats`: for 4 and 1, "2 joined seat 6, 3 joined seat 8". They follow the boxes while typing. The picture says the same to a screen reader.
- [ ] A new type's Seats lost starts at 0 for 1 or 2 seats and at 1 from 3, and stops following Seats once changed by hand.
- [ ] Delete… of a type in use says "10 tables use 'Table for 4'." with only Close. It uses the saved type name.
- [ ] A person without the floor plan permission sees the list read-only. Unsaved changes ask before leaving, as the plan dialog does.
- [ ] Guide: `table-service.md` gains "Table types" with a shared `{#id}`.

`Design rule change:` a section under a tab's main list; the picture of joined tables.

```
Land-check:
product: 740-820
tests: 330-520
files:
- apps/dashboard/src/navigation.ts
- packages/venue-service/package.json
- packages/venue-service/src/dashboard/venue-departments-shell*
- packages/venue-service/src/dashboard/department-viewer.ts
- docs/developers/design-system.md
- docs/backlog.md
- docs/superpowers/plans/2026-12-30-a1013-1-diary-that-counts.md
- packages/venue-service/src/dashboard/table-type*
- packages/venue-service/src/dashboard/joined-tables-picture*
- packages/venue-service/src/dashboard/floor-plans-screen*
- packages/venue-service/src/dashboard/client*
- packages/venue-service/src/dashboard/strings*
- packages/venue-service/src/dashboard/live-queries*
- apps/server/src/guide/*/table-service.md
- docs/developers/shared-pieces.md
```

## 3 · Type in the floor plan editor

Pictures 09. **Files.** `apps/dashboard/src/screens/floor-plan-{draft,table-panel,add-tables,add-joined-table,editor}.ts` and their tests, a new `floor-plan-type-field.ts` for the list with "Add table type…", strings, and the server's save.

- [ ] A table's panel shows Type where Seats stood. A joined table still shows Seats. The Type list shows seats as in Made of. It ends with "Add table type…", which opens PR 2's dialog and selects the new type.
- [ ] Add tables asks for a type. Ten tables added at once carry one `typeId`.
- [ ] Keep the Moveable switch. Its explanation comes with 6b (watcher, 30 December 2026, 02:57).
- [ ] `DraftTable.seats` becomes `typeId` (`sameTable`, `saveFromDraft`, `checkDraft`, undo). Saving without a type on a table that is not joined is refused beside the field: `floor_plan.table_type_required`.
- [ ] A type deleted by somebody else while the editor is open: the save answers `table_type.not_found`, the draft stays.
- [ ] Guide sentence in `table-service.md`.

```
Land-check:
product: 150-320
tests: 200-390
files:
- apps/dashboard/src/testing/floor-plan-pairs.ts
- apps/server/src/boot.test.ts
- apps/server/src/management-api*.test.ts
- docs/superpowers/plans/2026-12-30-a1013-1-diary-that-counts.md
- apps/dashboard/src/screens/floor-plan-*
- apps/dashboard/src/i18n/*
- apps/dashboard/src/api/*
- apps/server/src/errors.ts
- apps/server/src/management-api-errors*
- apps/server/src/floor-plan*
- apps/server/src/management-floor-routes*
- apps/server/src/guide/*/table-service.md
```

## 4 · The arranger

**Files.** New folder `packages/bookings/src/arrange/`: `arrange-room.ts`, `join-tables.ts` (the joins a party can use), `room-clash.ts` (which bookings overlap), each with its test, and `arrange-room.oracle.test.ts`.

**What it decides.** Times are milliseconds, and two stays overlap when each begins before the other ends. A place is one table, one unit, or a join. A join is two or more tables of one zone, all Moveable but at most one, that together seat the party with `lineSeats`; a join with a table to spare is never tried. Two places clash when they share a **real table** and their stays overlap.

The cost of an arrangement is added over all bookings and compared in this order: tables held (a unit counts as one), tables carried, seats left empty, bookings whose tables change, plan order. Carried is the join's size less its longest run already side by side, and that run must include the table that is not Moveable when there is one.

**How it searches.** These choices are fixed here so that the answer never depends on the machine's speed:

1. A booking's present tables are one of its places, also when they no longer fit it because a type changed. For `wanted` they count only if they seat the party. Tables gone from that day's plan never count, nor, when Waitron chose them, tables in a zone closed at the arrival.
2. Joins are made one at a time, best first. A combination costs no step when the best tables still to come cannot bring enough seats (changed 2026-12-31). Every other combination looked at is a step, also one that seats too few or has a table to spare. `steps` covers the whole question, so it limits rule 5 as well. A zone whose Moveable tables together cannot seat the party makes none.
3. Bookings that may not move, that have no table, or whose tables clash with another booking's keep what they hold. A clash or a missing table never makes the answer `found: false` for another booking.
4. Bookings that may move and whose tables are in use by another party (`busy`) are placed again first, earliest arrival first. If nothing is free they stay, and the clash is shown.
5. Give `wanted` the best place that is free now. That is the first answer.
6. Then search for a better one, or for a first one when nothing was free. Take the bookings that may move and are linked to `wanted` by overlaps, largest party first, then earliest arrival, and try places best first, dropping a branch that already costs as much as the best answer. Stop at `steps`.
7. A booking that had a table always has one in the answer. Otherwise the arrangement is not an answer.
8. With `wanted` null: after 4, give tables to bookings that have none, earliest arrival first, also to those that may not move. Then improve the rest, one group of overlapping bookings at a time.

> 31 December 2026 (A2720): the job of part 7 repeats a department's day in further short transactions until it has tried every booking without a table.

- [ ] `join-tables.test.ts`: three free tables for 4 take 8 and not 9; with one not Moveable still 8; with two, 6 and not 7; a table for 2 beside one for 4 takes 5; tables of two zones never join; a side-by-side pair comes before a pair that must be carried; a unit is never part of a join.
- [ ] `arrange-room.test.ts`, one case for each line of "Stage 1 is done when" that is about arranging, with the spec's numbers: 5 on the table for 8 move for a party of 8; they stay when `mayMove` is false and the answer is `found: false`; a party of 12 without a table does not stop a party of 2; a couple at a table for 2 is not moved for another couple; the couple on the table for 8 goes to the freed table for 2.
- [ ] "a joined table is taken while one of its tables is in use" with two layouts in one evening.
- [ ] "a stay that ends when the next begins does not clash".
- [ ] "the table that frees goes to the booking without one, not to a better arrangement of the others".
- [ ] "the same question gets the same answer whatever order its bookings are listed in".
- [ ] `arrange-room.oracle.test.ts`: 300 small rooms from a fixed seed (up to 6 tables, 5 bookings, one unit, both kinds of table). A plain search in the test tries every arrangement of the bookings linked to `wanted`, under rules 1 to 7. These rooms have no `busy` party, because rule 4 places those bookings one by one and does not seek the best. The arranger must report `complete` and the same cost for each. Prove the test can fail by swapping two of the costs once, and say so in the pull request.
- [ ] "a walk-in at a held table moves the booking", and "with no other place it stays and clashes".
- [ ] "a booking keeps its table when its type loses seats, until somebody changes its time or party", and "a party raised from 4 to 6 does not keep a table for 4".
- [ ] "stops at its steps and keeps the first answer": 60 tables, 150 bookings, `steps: 1`. The same with a party of 20 and of 999 (the most staff may enter, `guest-count.ts`), where every possible join would run to hundreds of millions.

```
Land-check:
product: 320-480
tests: 500-800
files:
- packages/bookings/src/arrange/*
- packages/bookings/package.json
```

## 5a · A booking has a department, a business day and an end

**Stored.** `bookings` gains `department_id` (not null), `business_day`, `arrives_at` and `until_at` (not null). `booking_date` and `booking_time` stay, as the guest's own date and clock time. `BookingRoom.arrival` arrives in new `apps/server/src/booking-room.ts`.

- [ ] 00:15 on Sunday belongs to Saturday when the day starts at 05:00. On the spring night 02:30 is refused `booking.invalid {field: "bookingTime"}`. On the autumn night the first 02:30 is stored. `until_at` is 120 minutes after `arrives_at` on both nights. The constant is `USUAL_STAY_MINUTES` in `packages/bookings/src/stay.ts`.
- [ ] The day's list reads by `business_day`, in order of `arrives_at`. The floor map keeps a 23:50 booking after midnight, and drops it when its business day ends.
- [ ] The department: the one given; otherwise the chosen table's; otherwise the only one with tables; the venue's default department when none has tables. With several and none given, `booking.department_required`. **The Department field joins the window here**, shown only when more than one department has tables, so that such a venue can go on booking.
- [ ] By-id checks. The Dashboard: every booking route refuses a booking of a department the person may not manage. The till: a booking outside the device's zones, or of another department when it has no table, is `booking.not_found`. Test each route of `packages/bookings/src/routes.ts` and `till-booking-api.ts`. If the Dashboard has no permission by department today, say so in the pull request and check that the booking's department is one of the venue's, and that a table given is that department's.
- [ ] Deleting a department's last zone keeps past bookings readable.

```
Land-check:
product: 280-430
tests: 300-480
files:
- packages/bookings/src/*
- packages/bookings/drizzle/*
- packages/module/src/booking-*
- packages/module/src/module.ts
- packages/module/src/index.ts
- packages/module/src/testing/*
- scripts/migration-baseline-epoch.json
- apps/server/src/booking-*
- apps/server/src/till-booking-api*
- apps/server/src/errors.ts
- apps/server/src/boot.ts
- apps/server/src/testing/*
- apps/server/scripts/demo-seed/*
- apps/dashboard/src/i18n/codes*
- apps/till/src/i18n/*
```

## 5b · A booking can hold several tables

31 December 2026, review against 5a at `1f4eb71db6`. Product +224/−116 lines, tests +825/−617 and test helpers +34/−34. The 859 test and helper additions include the Madrid demo fixture, within the 870 the watcher cleared at 07:48. The tests now create and check table assignments separately. They cover changes to the day start with bookings switched off and booking notifications for open bills and deletion dialogs. Generated files add 126 lines and remove 21.

The watcher cleared the day-start save at 06:51 and the index on status, booking date and time at 07:08 on 31 December. The save updates upcoming bookings in the same transaction, including when Bookings is switched off. The changes outside the original file list include server startup and venue settings, the Dashboard and till subscriptions, the venue service client, the transfer inventory and the developer note on table removal.

31 December 2026, watcher 06:25 — Keep upcoming bookings visible when the venue changes its day start. In the 5a route check, moving 05:00 to 03:00 returned 200 and the floor stopped showing a 04:00 booking.


A change of storage that staff do not see. Afterwards each booking still holds one table or none.

**Stored.** `bookings` loses `table_id` and `table_label` and gains `chosen_by` (`waitron` or `person`; here always `person`) and `wanted_zone_id` (nullable). New `booking_tables`: `id`, `booking_id` (cascade), `table_id` (nullable, `dining_tables`), `table_label` (the name to show once the table is gone), `position`; unique on `(booking_id, table_id)`. Classification `state`. Its change source is type `bookings`, related to `dining_tables`.

**Contracts.** In `packages/module/src/`: `CustomerBooking`, `WaitingBookingPayment` and the bookings in `floor-annotations.ts` and `table-removal.ts` carry `tables: { id: string | null; name: string }[]` in place of `tableId` and `tableName`. `bookingsOnTables` still gives one row for each table asked about.

**Readers to move**, all of them, found with `rg -n "bookings\.tableId|tableLabel|booking\.tableId|\.tableName"`: server `till-booking-api.ts`, `floor-booking-move-api.ts`, `till-table-routes.ts`, `floor-booking-warnings.ts`, `guest-table.ts`, `guest-visit.ts`, `customer-menu-public-view.ts`, `find-bill-upcoming.ts`, `find-bill-types.ts`, `customer-find-api*.ts`, `customer-copy.ts`, `order-guest.ts`, `orders-detail.ts`, `booking-advance.ts`, `booking-advance-waiting.ts`; till `found-booking-dialog.ts`, `find-bill-row.ts`; `packages/dashboard-kit/src/contract.ts`; Dashboard `booking-form.ts`, `booking-facts.ts`, `bookings-screen.ts`, `customer-bookings-view.ts`; the package's own `personal-data.ts`, `search-source.ts`, `backup-verification.ts`. Several names are joined with commas by one helper, `bookingTableNames`, in `packages/shared/src`.

- [ ] Each reader's present test passes with one table, and one new case in `bookings.test.ts` lists a booking with two tables as "Table 5, Table 6".
- [ ] A removed table keeps its name in the row.
- [ ] The payment lanes' tests pass unchanged, except for the shape of `tables`.

```
Land-check:
product: 300-480
tests: 260-450
files:
- packages/bookings/src/*
- packages/bookings/drizzle/*
- packages/module/src/booking-*
- packages/module/src/floor-annotations*
- packages/module/src/table-removal*
- packages/module/src/index.ts
- packages/module/src/testing/*
- packages/dashboard-kit/src/contract*
- packages/shared/src/booking-table-names*
- packages/shared/src/index.ts
- scripts/migration-baseline-epoch.json
- apps/server/src/booking-*
- apps/server/src/till-booking-api*
- apps/server/src/till-table-routes*
- apps/server/src/floor-booking-*
- apps/server/src/floor-delete*
- apps/server/src/guest-table*
- apps/server/src/guest-visit*
- apps/server/src/customer-*
- apps/server/src/find-bill-*
- apps/server/src/order-guest*
- apps/server/src/orders-detail*
- apps/server/src/testing/*
- apps/server/scripts/demo-seed/*
- apps/till/src/widgets/found-booking-dialog*
- apps/till/src/screens/find-bill-row*
- apps/till/src/api/*
- apps/dashboard/src/api/*
- apps/dashboard/src/testing/*
- apps/dashboard/src/screens/orders-*
```

## 6a · Reading the room

**Files.** `apps/server/src/booking-room.ts` (`read`, `day`), new `booking-room-beside.ts`, `floor-plan.ts` (`writeSave`).

**The room at a time.** For a coming day, the layout due at the arrival, from `zoneLayoutsOn`. For the current business day while the due layout is the one laid out, the live tables: `takenOff` out, `mergeId` groups as units. A zone closed at the arrival has no tables. A closed department keeps its tables here, because staff may book then, as today; stage 2 closes it to guests. `beside` is worked out from placements: edges at most one grid step apart, with at least half the shorter side in common, the same rotation.

**Tables in use.** A party from a booking holds its tables until `until_at`, another party for `USUAL_STAY_MINUTES` from sitting down. Once that has passed, until 30 minutes from `now`.

- [ ] `booking-room.test.ts`: the terrace closed in winter, a different plan on the day, tables joined in the plan, joined and taken away on the till today, each clock-change night, and a closed special day, where the tables are still there for staff.
- [ ] A table added to a coming plan and saved gets its working record then, off the floor and never for a joined table, and `resetZone` on the plan's first day keeps the same id. If another table of the venue already has that name or short name, it waits for the reset as today, and is not offered.
- [ ] `day` gives the periods and the rows of picture 11, with a joined table as one row.

```
Land-check:
product: 230-360
tests: 300-480
files:
- packages/module/src/booking-room*
- packages/module/src/module.ts
- packages/module/src/index.ts
- packages/module/src/testing/*
- apps/server/src/booking-room*
- apps/server/src/booking-floor-layout*
- apps/server/src/floor-plan*
- apps/server/src/floor-today-store*
- apps/server/src/boot.ts
```

## 6b · Waitron chooses the tables

- [ ] When automatic joining works, show the matching line under Moveable in the floor plan editor and give the switch the same spoken description. Omit it on joined tables. See picture 09 and the watcher’s decision on 30 December 2026 at 02:57.

| Language | On | Off |
| --- | --- | --- |
| en | For a bigger booking, Waitron can join this table to others in this zone. | This table stays where it is. For a bigger booking, Waitron can join moveable tables to it. |
| es | Para una reserva más grande, Waitron puede juntar esta mesa con otras de la zona. | Esta mesa se queda en su sitio. Para una reserva más grande, Waitron puede juntar mesas movibles con ella. |
| ca | Per a una reserva més gran, Waitron pot ajuntar aquesta taula amb altres de la zona. | Aquesta taula es queda al seu lloc. Per a una reserva més gran, Waitron hi pot ajuntar taules mòbils. |
| ca-ES-valencia | Per a una reserva més gran, Waitron pot ajuntar esta taula amb altres de la zona. | Esta taula es queda al seu lloc. Per a una reserva més gran, Waitron hi pot ajuntar taules mòbils. |
| gl | Para unha reserva máis grande, Waitron pode xuntar esta mesa con outras da zona. | Esta mesa queda no seu sitio. Para unha reserva máis grande, Waitron pode xuntar mesas móbiles con ela. |
| eu | Erreserba handiago baterako, Waitronek mahai hau eremu bereko beste batzuekin elkartu dezake. | Mahai hau bere lekuan geratzen da. Erreserba handiago baterako, Waitronek mahai mugikorrak elkartu diezazkioke. |

**Files.** New `packages/bookings/src/settle-room.ts`; `bookings.ts`, `routes.ts`, `table-removal.ts`; `till-booking-api.ts`.

```ts
// settle-room.ts. Reads the business day's booked and seated bookings, asks arrangeRoom, writes booking_tables.
export async function settleRoom(tx: Transaction, room: BookingRoom, ask: {
  departmentId: string; businessDay: string; now: Date; wanted?: string; steps: number;
}): Promise<{ found: boolean; moved: readonly string[] }>;
```

**Which bookings may move.** `chosen_by` is `waitron`, `status` is `booked` (from stage 2 `requested` too), and `arrives_at` is at least 2 hours after `now`. Zones: `wanted_zone_id` when set, otherwise every zone of the department.

**Writes.** `POST` and `PATCH /management-api/bookings` take `until` (`HH:MM`, or absent for the usual stay) and `tables: string[] | null`, where null lets Waitron choose, with optional `zoneId`. *31 December 2026:* `until: null` gives the usual end again (stage 2, part 12). `until` at or before the time means the next day. A field left out is untouched. Today's window and the till still send one `tableId` until PR 8: null is "Waitron chooses", another table than the booking's first is a person's choice, and **the same table is no choice at all**, so correcting a phone number neither fixes a booking to its table nor cuts two tables to one.

**When.** Create, and a change of date, time, party, tables, zone or until, call `settleRoom` in their own transaction, for the old day too when the date changed. Cancel and No-show, on the Dashboard and the till, call it in **a second transaction after their own**, because their own may file an invoice (`creditBookingAdvances`); if the second fails, the cancellation stands. **Complete and seating do not call it.** They can run inside a payment (`completeAfterUse`), and only concern today: the job of PR 7 puts the room in order just after.

**Deleting tables.** `refuse` and `deleteRefusals` in `table-removal.ts` refuse only for a coming booking whose table a person chose, or whose guests are seated. For the others `release` leaves the booking without a table and arranges nothing, because a floor reset also removes tables, inside whatever request came first that day. The job of PR 7 finds them another; until PR 7 lands the diary says "No table" and the next save of that day places them. Land 7 straight after 6b. **Switching off or deleting a department is refused while it has a coming booking, whoever chose the table:** today only its tables' refusals stop that.

**Steps.** `SAVE_STEPS`, one constant. Measure on the restaurant's box (the bench machine, not a Mac) with 60 tables and 150 bookings, and set it so that the slowest save holds the write lock under 100 ms. Write the figure and the command in the pull request. If no useful number of steps fits, stop and tell the watcher.

- [ ] `settle-room.test.ts`, on a real database: each sentence of "Which tables a booking gets" and "When the room is already wrong"; a booking 1 h 59 away stays, 2 h 00 away moves; a booking whose table a person chose gets no other table while that one exists, and gets one from Waitron once it is taken away.
- [ ] Two creates at once for the last table: one has it, the other has none. Neither fails.
- [ ] Changing only the phone of a booking on two tables arranges nothing, keeps both, and leaves `chosen_by` as it was. Test it from the Dashboard's route and the till's.
- [ ] A payment that completes a booking never calls `settleRoom`.
- [ ] Cancelling a booking for Saturday gives its table to Saturday's booking without one. If arranging fails, the booking is still cancelled.
- [ ] Deleting a table with only Waitron's bookings works, and they show No table. With one a person chose, today's refusal stands. A department with a coming booking of either kind cannot be deleted.

```
Land-check:
product: 280-430
tests: 380-580
files:
- apps/dashboard/src/screens/floor-plan-table-panel*
- apps/dashboard/src/i18n/*
- packages/bookings/src/*
- packages/module/src/booking-*
- packages/module/src/table-removal*
- packages/venue-service/src/service-delete*
- packages/module/src/testing/*
- apps/server/src/booking-*
- apps/server/src/till-booking-api*
- apps/server/src/floor-plan*
- apps/server/src/floor-delete*
- apps/server/src/boot.ts
- apps/server/src/testing/*
- apps/server/scripts/bench/*
```

## 7 · The room stays in order, and walk-ins

**Files.** New `apps/server/src/booking-room-job.ts` (`booking.room` in `job-catalogue.ts`, stops at a stepdown), and the shared `seatBookingWindow` in `packages/venue-service/src/floor-layout-due.ts`.

The job wakes on the change types `bookings`, `dining_tables`, `dining_tables.today` (a table taken away or joined on the till), `parties`, `party_tables`, `floor_zones`, `floor_plans`, `floor_plan_tables` and `table_types` (`packages/db/src/classification.ts`), and `seasons`, `special_days`, `special_day_dates` and `opening_hours` (`packages/venue-service/src/classification.ts`). Check that each is announced, and that zone closures travel with one of them. It waits half a second for more and calls `settleRoom`, one transaction for each department and day: the current business day always, and **every coming day that has bookings after a change to plans, tables, types or closures**. It also looks every 5 minutes, for stays that have passed their end. **No sale or payment waits for it.**

- [ ] A party leaves: the unplaced booking has the table after one pass of the job. The payment's own transaction does no arranging.
- [ ] Table 5 leaves Saturday's plan, and the terrace closes on Saturday: Saturday's bookings have other tables after one pass, or say No table. Two hundred coming days take turns with other writes, one short transaction each.
- [ ] Keep the Seat window’s existing warnings and include bookings due in the next two hours, even outside service hours. Show each booking once, on its arrival card or in a strip. Join and orders from Menu use the same read. Seat takes the walk-in without another question or moving the booking (watcher, 31 December 2026, 05:44 and 06:01).
- [ ] A deleted table's bookings, left without one by PR 6b, have another after one pass.
- [ ] At 13:00, a booking in another service at 14:30 warns. One at 15:00 does not. Bookings more than 30 minutes late stay out. *31 December 2026:* they stay in until their stay ends (stage 2, part 12).
- [ ] A pass that moves nobody writes nothing, so the job does not wake itself again.
- [ ] A box that has handed over, or a mirror, arranges nothing. A failed pass is logged and tried again.

```
Land-check:
product: 260-420
tests: 400-620
files:
- apps/server/src/booking-room-job*
- packages/venue-service/src/floor-layout-due*
- packages/venue-service/src/starter-hours.test.ts
- apps/server/src/job-catalogue*
- apps/server/src/errors.ts
- apps/server/src/till-api-errors*
- apps/server/src/till-table-routes*
- apps/server/src/boot.ts
- packages/bookings/src/settle-room*
- packages/bookings/src/floor*
- packages/module/src/floor-annotations*
- apps/till/src/widgets/seat-*
- apps/till/src/state/table-refusals*
- apps/till/src/till-app*
- apps/till/src/api/*
- apps/till/src/i18n/*
- apps/dashboard/src/i18n/codes*
- apps/server/src/guide/*/table-service.md
```

## 8 · The booking's window

Pictures 12, 13. **Files.** `packages/bookings/src/dashboard/booking-form.ts`, new `booking-tables-field.ts` and `booking-room-notice.ts`, `client.ts`, `strings.ts`; server route `POST /management-api/bookings/preview`.

The preview reads and arranges as `settleRoom` does, in a read transaction, and writes nothing. It answers `{ tables: {id, name}[], until, lostUntil, evening, past, closedTables: string[], problem: null | { kind: "taken"; tableName; from; until: string | null; guestName: string | null; free: {id, name}[] } | { kind: "none"; party; time; zones: string[] | null }, alsoBooked }`. The window asks for it when the date, time, party, until, department or tables change, and when somebody else changes the day. Saving always saves. If the room changed in between, the row says "No table" or "Table 4 is booked twice" at once, in amber.

**Pieces used.** The form's `wt-form-actions`, `wt-banner` in amber, and the shared list with several choices. Search `packages/ui-core/src/components` for it first; the list offers "Waitron chooses", one line for each zone, then the tables with their seats. A zone closed at the booking's time and its tables are left out, except what is already chosen and the zone the booking was saved with.

- [ ] Until follows the time until somebody changes it, and is sent only then.
- [ ] "Waitron chooses: Table 5, Table 6" once chosen. Pressing those tables keeps them (`chosen_by` person). "Waitron chooses" gives them back.
- [ ] Taken: the amber box reads as picture 13, "Table 4 is booked 20:30–22:30" with the name, and offers a free table when there is one. Save reads **Save anyway**. Both rows then say "Table 4 is booked twice".
- [ ] None: "No table is free for 6 at 20:30." without a button. Save works. Where the painted hours leave out a zone with tables, it names the zones Waitron looked in: "No table is free in Dining and Terrace for 6 at 20:30."
- [ ] "Also booked: …" stays when a person chose the table, for its other bookings of the day that are Booked or Seated, and from stage 2 Requested.
- [ ] A booking whose table staff chose, but which holds none now, says "No table", or "Waitron chooses: 12" when saving would give it table 12. Leaving it so sends neither tables nor zone.
- [ ] Where saving gives none of the tables staff chose but others, because their zone has closed since, the list says "Waitron chooses: 12", without "Also booked".
- [ ] A table deleted from the floor plan is offered only for the last evening it can be booked for, also after midnight, unless it is the booking's own or already chosen. The till offers it by the same rule.
- [ ] An end somebody set stays when the date, time or party changes. When the party would arrive at it or later, the booking gets its usual length, and the window and the till say "Waitron will choose the end time (was 23:30)." The booking stores whether a person set its end, so an end staff sent stays also when it equals the usual length, and one Waitron chose moves with the booking (the watcher, 31 December 2026, 16:17; [stage 2, 1a](2026-12-30-a1013-2-guest-page.md)). On the night the clocks go forward, a date-only move can lose an end that does not exist that night. The window says so; the till does not.
- [ ] A table staff choose in a zone closed at that time is refused under Table: "Terrace is closed at that time."
- [ ] One line under Date and Time: "Night of Wed 30 Dec", or "This time has passed." On the till "This time has passed." shows alone, without the line about the end.
- [ ] Changing the department clears the tables.
- [ ] Five people can be put at a table for 4 by choosing it, with no warning (A429).
- [ ] The preview for a time that does not exist marks the time field.

One pull request with two commits, the box's preview and then the window. The watcher cleared its size on 31 December 2026, last at 14:02: up to 1,450 product and 2,150 test lines. At 17:51 the watcher accepted it at 1,524 product and 2,407 test lines. Joined with #8106, #8082, #8118, #8126 and #8102 after that, it adds about 1,710 product, 2,750 test and 80 guide lines, about 130 of the product lines moved from `bookings.ts`.

```
Land-check:
product: 1000-1750
tests: 1200-2750
files:
- packages/bookings/src/dashboard/*
- packages/bookings/src/booking-preview*
- packages/bookings/src/booking-department*
- packages/bookings/src/booking-rows*
- packages/bookings/src/bookings*
- packages/bookings/src/routes*
- packages/bookings/src/settle-room*
- packages/bookings/src/errors*
- packages/module/src/booking-*
- packages/module/src/testing/*
- apps/server/src/booking-*
- apps/server/src/tables*
- apps/server/src/till-booking-api*
- apps/server/src/till-api-errors*
- apps/server/src/cloud-remote*
- apps/server/src/guide/*/table-service.md
- apps/dashboard/src/dashboard-app*
- apps/till/src/i18n/*
- apps/till/src/widgets/found-booking-dialog*
- apps/till/src/api/find-bill-types.ts
- apps/till/test/find-bill-fixtures.ts
- apps/server/src/floor-today-seat-api*
- packages/shared/src/booking-end*
- packages/shared/src/index.ts
- docs/developers/design-system.md
- docs/developers/shared-pieces.md
- docs/backlog/till.md
- docs/superpowers/plans/2026-12-30-a1013-1-diary-that-counts.md
- packages/bookings/src/booking-list.ts
- packages/bookings/src/customer-bookings.ts
- packages/bookings/src/customer-bookings.test.ts
- packages/bookings/src/index.ts
```

## 9 · The list

Pictures 17, 10. **Files.** New `packages/bookings/src/dashboard/booking-day-groups.ts` and `booking-row.ts`; `bookings-screen.ts`, `booking-actions.ts`. The day's reply gains the periods of `BookingRoom.day`.

- [ ] Groups by period with "8 bookings, 41 guests". Only cancelled bookings are left out of both counts: picture 10 counts a no-show. A booking outside every period, and every booking on a closed day, is under "Other times", last. A department's name leads the group when several departments have bookings.
- [ ] Each row: name, guests, tables, status. "No table" and "Table 4 is booked twice" in amber where the tables stand.
- [ ] Wide: Seat, or Complete once seated, is the row's only button, and Seat only on the booking's own business day. The rest is in ⋮ in this order: Record a payment…, No-show, Edit…, Cancel booking, then a payment's Refund… and Email…. On a phone Seat is first in ⋮.
- [ ] Every action that exists today is still reachable. List them from `booking-actions.ts` before starting, and check them off in the pull request.
- [ ] An arrival after midnight shows its real date beside its time.
- [ ] A venue without any tables does not say "No table".

```
Land-check:
product: 330-500
tests: 330-520
files:
- packages/bookings/src/dashboard/*
- packages/bookings/src/bookings*
- packages/bookings/src/routes*
- apps/server/src/booking-room*
- apps/server/src/guide/*/table-service.md
```

## 10 · By table

Watcher, 31 December 2026, 06:08 — Completed, no-show and cancelled bookings appear only in the list.

Picture 11. Wide screens only. **Files.** New `booking-timeline.ts` (`<wt-booking-timeline>`) and `timeline-layout.ts`, a function that turns bookings and tables into blocks; `bookings-screen.ts` for List and Tables, `bookings-address.ts` for keeping the choice in the address.

**New piece:** the timeline. `week` and rota grids draw days or people, with drag and paint, and no row of tables. Take their time axis if it can be imported.

- [ ] `timeline-layout.test.ts`: joined tables next to each other give one block across the rows; not next to each other, one block each with the same name; two bookings at one table give two lanes and a taller row; a stay that crosses the edge of the period is cut there.
- [ ] Opens on the period that is running, otherwise the next one, otherwise the last. The choice shows only periods with hours that day.
- [ ] Rows come from `BookingRoom.day`: the plan due, zone by zone, with a unit as one row. "No table" is an amber row above the first zone, only while a booking has none.
- [ ] Pressing a block opens the list's ⋮ menu at the block. Blocks can be reached and opened by keyboard, and read out as name, guests, tables, times and status.
- [ ] Below the wide breakpoint the choice is not shown and the list is.

`Design rule change:` the timeline.

```
Land-check:
product: 380-560
tests: 300-480
files:
- packages/bookings/src/dashboard/*
- packages/bookings/src/bookings*
- packages/bookings/src/routes*
- packages/module/src/booking-room*
- apps/server/src/booking-room*
- docs/developers/shared-pieces.md
- apps/server/src/guide/*/table-service.md
```

## 11 · Seat every table, show every table

**Files.** New `apps/server/src/seat-tables.ts`, holding the loop now inside `POST /api/tables/:id/seat`; `parties.ts`'s binding of `CoreServices.seatTable`, which takes `tableIds: readonly string[]`; `packages/bookings/src/{bookings,floor}.ts`; `till-table-routes.ts`; the till's readers of `nextReservation` only where they assume one table.

- [ ] Seat from the Dashboard and from the till puts the party on every table of the booking: one party, one bill, the first table first. If any of them is occupied, nothing changes and the refusal names that table.
- [ ] Seating from the till at **any** table of the booking offers it. Seating the party elsewhere frees the booking's tables. Today's route refuses `withTableIds` together with a `bookingId`; that refusal goes.
- [ ] The payment that belongs to the booking follows A2591's rules unchanged: run its suites.
- [ ] The floor map and the list beside it show "Reserved 20:30" on every table held. Moving a booking on the map moves all its tables' booking to the new table, as today for one, and counts as a person's choice.
- [ ] Undoing or finishing a joined party behaves as one joined on the till.

```
Land-check:
product: 260-420
tests: 380-600
files:
- apps/server/src/seat-tables*
- apps/server/src/parties*
- apps/server/src/till-table-routes*
- apps/server/src/floor-booking-move-api*
- apps/server/src/working-order-table-state*
- apps/server/src/booking-seat*
- apps/server/src/floor-today-seat-api*
- apps/server/src/boot.ts
- packages/module/src/module.ts
- packages/module/src/floor-annotations*
- packages/module/src/testing/*
- packages/bookings/src/bookings*
- packages/bookings/src/floor*
- packages/bookings/src/routes*
- packages/bookings/src/testing/*
- apps/till/src/state/floor-*
- apps/till/src/screens/floor-*
- apps/till/src/widgets/seat-*
- apps/till/src/api/*
```

## The finish line

In the demo venue, with Casa Delgado's 15 tables: every line of the spec's "Stage 1 is done when" is walked through on the Dashboard and the till by a person or a browser run, with pictures 11 and 17 beside the result. Then stage 2 starts.

## Left out

Conversion of old bookings and tables (above). Everything in the spec's "What was left out". Bookings on the till beyond what exists today: the till's Bookings screen is in stage 2.

## 5b and 11 together · Store and seat a booking across its tables

On 31 December 2026 at 09:02 the watcher asked Lane K to put the two reviewed
parts in one pull request. The venue needs a reset. The checks and design decisions
in sections 5b and 11 still apply. The combined change adds 536 product lines,
1,351 test lines and 50 lines of test support. The baseline and its inventory
add 126 generated lines. Lane P passed part 11 at `5bbb1e471b`. At 08:29 the
watcher asked for the three follow-ups without another read. They name an
off-plan table, keep the words of a name together and warn about later guests
on tables joined to a booked table.

```
Land-check:
product: 500-550
tests: 1300-1450
files:
- apps/dashboard/src/api/live-queries.test.ts
- apps/dashboard/src/api/live-queries.ts
- apps/dashboard/src/dashboard-app.test.ts
- apps/dashboard/src/dashboard-app.unsaved-changes.test.ts
- apps/dashboard/src/testing/find-customer-fixture.ts
- apps/server/scripts/demo-seed/seed.madrid-baseline.test.ts
- apps/server/src/backup-verification-target.test.ts
- apps/server/src/booking-advance-take-off.test.ts
- apps/server/src/booking-advance-waiting.test.ts
- apps/server/src/booking-advance-waiting.ts
- apps/server/src/boot.clock-wiring.test.ts
- apps/server/src/boot.table-removal.test.ts
- apps/server/src/boot.test.ts
- apps/server/src/boot.ts
- apps/server/src/business-day-history.test.ts
- apps/server/src/business-day-start.ts
- apps/server/src/close-of-day.test.ts
- apps/server/src/configuration-transfer.test.ts
- apps/server/src/customer-copy-api.test.ts
- apps/server/src/customer-copy.ts
- apps/server/src/customer-find-api.test.ts
- apps/server/src/customer-search-sources.ts
- apps/server/src/find-bill-bookings.test.ts
- packages/module/src/search-source.ts
- packages/bookings/src/search-source.ts
- packages/bookings/src/search-source.test.ts
- apps/server/src/customer-search-visits.test.ts
- apps/server/src/find-bill-types.ts
- apps/server/src/find-bill-upcoming.ts
- apps/server/src/find-bill-word-search.test.ts
- apps/server/src/floor-annotations.test.ts
- apps/server/src/floor-booking-move-api.ts
- apps/server/src/floor-delete.bookings.test.ts
- apps/server/src/floor-delete.test.ts
- apps/server/src/floor-today-api.test.ts
- apps/server/src/floor-today-seat-api.test.ts
- apps/server/src/guest-send.test.ts
- apps/server/src/guest-split.test.ts
- apps/server/src/guest-table.test.ts
- apps/server/src/live-resources.ts
- apps/server/src/management-api.floor-plan-sets.test.ts
- apps/server/src/management-api.service-delete.test.ts
- apps/server/src/parties.ts
- apps/server/src/seat-tables.ts
- apps/server/src/service-delete.integration.test.ts
- apps/server/src/set-menu-cancel-run.test.ts
- apps/server/src/table-removal.test.ts
- apps/server/src/testing/booked-party.ts
- apps/server/src/testing/daily-bill.ts
- apps/server/src/till-api.profile-zones.test.ts
- apps/server/src/till-booking-api.test.ts
- apps/server/src/till-booking-api.ts
- apps/server/src/till-table-routes.ts
- apps/server/src/venue-details.test.ts
- apps/server/src/venue-settings-api.ts
- apps/till/src/api/find-bill-types.ts
- apps/till/src/api/floor-api.ts
- apps/till/src/api/live-connection.test.ts
- apps/till/src/api/live-connection.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/floor-eu.ts
- apps/till/src/i18n/strings/floor.ts
- apps/till/src/screens/find-bill-row.ts
- apps/till/src/screens/floor-seating.ts
- apps/till/src/screens/till-find-bill-screen.test.ts
- apps/till/src/screens/till-floor-screen.refresh.test.ts
- apps/till/src/state/floor-today.ts
- apps/till/src/state/refusal-errors.ts
- apps/till/src/state/till-table-opening.ts
- apps/till/src/till-app-floor-job-list.test.ts
- apps/till/src/till-app-parties.test.ts
- apps/till/src/widgets/counter-error-message.ts
- apps/till/src/widgets/floor-move-booking.ts
- apps/till/src/widgets/found-booking-dialog.test.ts
- apps/till/src/widgets/found-booking-dialog.ts
- apps/till/src/widgets/seat-dialog.test.ts
- apps/till/src/widgets/seat-dialog.ts
- apps/till/test/find-bill-fixtures.ts
- docs/developers/conventions-data.md
- docs/superpowers/plans/2026-12-30-a1013-1-diary-that-counts.md
- packages/bookings/drizzle/0000_baseline.sql
- packages/bookings/drizzle/meta/0000_snapshot.json
- packages/bookings/drizzle/meta/_journal.json
- packages/bookings/src/backup-verification.test.ts
- packages/bookings/src/bookings.test.ts
- packages/bookings/src/bookings.ts
- packages/bookings/src/classification.test.ts
- packages/bookings/src/classification.ts
- packages/bookings/src/customer-bookings.test.ts
- packages/bookings/src/customer-bookings.ts
- packages/bookings/src/dashboard/booking-actions.test.ts
- packages/bookings/src/dashboard/booking-actions.ts
- packages/bookings/src/dashboard/booking-facts.ts
- packages/bookings/src/dashboard/booking-form.a11y.test.ts
- packages/bookings/src/dashboard/booking-form.save-state.test.ts
- packages/bookings/src/dashboard/booking-form.test.ts
- packages/bookings/src/dashboard/booking-form.ts
- packages/bookings/src/dashboard/booking-form.unsaved.test.ts
- packages/bookings/src/dashboard/booking-payment-actions.a11y.test.ts
- packages/bookings/src/dashboard/booking-payment-actions.refund.test.ts
- packages/bookings/src/dashboard/booking-payment-actions.test.ts
- packages/bookings/src/dashboard/booking-payment-dialog.a11y.test.ts
- packages/bookings/src/dashboard/booking-payment-dialog.delivery.test.ts
- packages/bookings/src/dashboard/booking-payment-dialog.test.ts
- packages/bookings/src/dashboard/booking-payment-dialog.unsaved.test.ts
- packages/bookings/src/dashboard/bookings-screen.a11y.test.ts
- packages/bookings/src/dashboard/bookings-screen.focus.test.ts
- packages/bookings/src/dashboard/bookings-screen.payments.test.ts
- packages/bookings/src/dashboard/bookings-screen.test.ts
- packages/bookings/src/dashboard/bookings-screen.ts
- packages/bookings/src/dashboard/client.test.ts
- packages/bookings/src/dashboard/customer-bookings-view.test.ts
- packages/bookings/src/dashboard/strings.ts
- packages/bookings/src/floor.test.ts
- packages/bookings/src/floor.ts
- packages/bookings/src/index.ts
- packages/bookings/src/migrations.test.ts
- packages/bookings/src/payments-seat.test.ts
- packages/bookings/src/payments-seat.ts
- packages/bookings/src/personal-data.coverage.test.ts
- packages/bookings/src/routes.test.ts
- packages/bookings/src/routes.ts
- packages/bookings/src/schema/bookings.test.ts
- packages/bookings/src/schema/bookings.ts
- packages/bookings/src/table-removal.test.ts
- packages/bookings/src/table-removal.ts
- packages/bookings/src/testing/booking-slot.ts
- packages/bookings/src/testing/customer-bookings.ts
- packages/bookings/src/testing/fake-core.ts
- packages/dashboard-kit/src/contract.ts
- packages/module/src/booking-seats.ts
- packages/module/src/floor-annotations.ts
- packages/module/src/module.ts
- packages/shared/src/booking-table-names.test.ts
- packages/shared/src/booking-table-names.ts
- packages/shared/src/index.ts
- packages/ui/src/i18n/seating-strings.ts
- packages/venue-service/src/dashboard/client.test.ts
- packages/venue-service/src/dashboard/live-queries.test.ts
- packages/venue-service/src/dashboard/live-queries.ts
- scripts/migration-baseline-epoch.json
- scripts/schema-constraints.test.ts
- scripts/transferred-fields.ts
```

## 6a, 6b and 7 together · The room, table choices and walk-ins

On 31 December 2026 the watcher combined these three parts at 10:24.
The checks in all three still apply. The watcher’s 08:13 decision covers
both ways of saving tables for one booking. All its tables must be in the
same zone. Lane P read the table editor and deletion messages at `55538ef658`
and the walk-in warnings at `a99b95a0be`.

The ranges below add their estimates
and the 10:10 allowance for the booking walk (180 product and 260 test lines).

On 31 December the watcher clarified the walk at 11:07 and 11:13 in Lane K.
When staff change an arrival, Waitron can place that automatic booking again
even inside two hours. Keep the other near arrivals and staff choices fixed.
A seated booking follows its bill through table moves and splits. At Counter
it stays with the party that still holds the table. Finish, Pay and finish
and Leave unpaid complete the booking when they close the party, unless
a payment is still waiting. Then release the tables but keep the booking
Seated so Pay still lists the payment (watcher, 11:26 on 31 December).

> 31 December 2026 (A2720): a seated booking stays with the first party its bill was with that still holds a table, also when **Move this bill** takes the bill to another table. It is completed as soon as that party's own table finishes, also when the bill is still open at another table (watcher, 13:55), unless a booking payment is still waiting: then it goes on to the next party its bill was with that holds a table.

Check that
automatic bookings can move off a removed table and staff choices survive.
The till distinguishes a saved group from each individual table, including
the first one. Only an explicit single choice replaces the group with that
table. When a new arrival resets a different end, show the old time before
saving (watcher, 10:47). The notice after rearrangement belongs to A2716
(watcher, 10:45).

```
Land-check:
product: 770-1390
tests: 1080-1940
files:
- apps/dashboard/src/i18n/codes.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/floor-plan-editor-eu.ts
- apps/dashboard/src/i18n/strings/floor-plan-editor-gl.ts
- apps/dashboard/src/i18n/strings/floor-plan-editor.ts
- apps/dashboard/src/screens/floor-plan-table-panel.test.ts
- apps/dashboard/src/screens/floor-plan-table-panel.ts
- apps/server/src/booking-floor-layout.ts
- apps/server/src/booking-room-beside.ts
- apps/server/src/booking-room-job.ts
- apps/server/src/booking-room.test.ts
- apps/server/src/booking-room.ts
- apps/server/src/boot.ts
- apps/server/src/deferred-close.test.ts
- apps/server/src/find-bill-deferred-close.test.ts
- apps/server/src/floor-delete.bookings.test.ts
- apps/server/src/floor-delete.test.ts
- apps/server/src/floor-delete.ts
- apps/server/src/floor-plan.test.ts
- apps/server/src/floor-plan.ts
- apps/server/src/floor-today-seat-api.test.ts
- apps/server/src/floor-today-split-group.ts
- apps/server/src/guide/ca-ES-valencia/table-service.md
- apps/server/src/guide/ca/table-service.md
- apps/server/src/guide/en/table-service.md
- apps/server/src/guide/es/table-service.md
- apps/server/src/guide/gl/table-service.md
- apps/server/src/job-catalogue.test.ts
- apps/server/src/job-catalogue.ts
- apps/server/src/management-api.floor-plan-sets.test.ts
- apps/server/src/management-api.service-delete.test.ts
- apps/server/src/move-bill.ts
- apps/server/src/move-paid-bill.test.ts
- apps/server/src/parties.ts
- apps/server/src/party-bookings.ts
- apps/server/src/party-close.ts
- apps/server/src/service-delete.integration.test.ts
- apps/server/src/table-actions.ts
- apps/server/src/table-removal.test.ts
- apps/server/src/table-removal.ts
- apps/server/src/testing/booked-party.ts
- apps/server/src/till-booking-api.test.ts
- apps/server/src/till-booking-api.ts
- apps/server/src/till-table-routes.ts
- apps/till/src/api/find-bill-api.ts
- apps/till/src/api/find-bill-types.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/find-bill-gl.ts
- apps/till/src/i18n/strings/find-bill.ts
- apps/till/src/i18n/strings/settlement-eu.ts
- apps/till/src/widgets/found-booking-dialog.test.ts
- apps/till/src/widgets/found-booking-dialog.ts
- apps/till/test/find-bill-fixtures.ts
- docs/superpowers/plans/2026-12-30-a1013-1-diary-that-counts.md
- docs/superpowers/plans/2026-12-30-a1013-2-guest-page.md
- docs/superpowers/specs/2026-12-29-online-booking-design.md
- packages/bookings/src/arrange/arrange-room.test.ts
- packages/bookings/src/arrange/arrange-room.ts
- packages/bookings/src/booking-rows.ts
- packages/bookings/src/bookings.test.ts
- packages/bookings/src/bookings.ts
- packages/bookings/src/errors.ts
- packages/bookings/src/floor.ts
- packages/bookings/src/index.ts
- packages/bookings/src/routes.test.ts
- packages/bookings/src/routes.ts
- packages/bookings/src/settle-room.test.ts
- packages/bookings/src/settle-room.ts
- packages/bookings/src/table-removal.test.ts
- packages/bookings/src/table-removal.ts
- packages/bookings/src/testing/fake-core.ts
- packages/media/src/module.test.ts
- packages/media/src/presentation-routes.test.ts
- packages/media/src/routes-authorization.test.ts
- packages/media/src/routes-edit.test.ts
- packages/media/src/routes.test.ts
- packages/module/src/booking-room.ts
- packages/module/src/booking-seats.ts
- packages/module/src/floor-annotations.ts
- packages/module/src/index.ts
- packages/module/src/module.ts
- packages/module/src/table-removal.ts
- packages/module/src/testing/booking-room.ts
- packages/shared/src/delete-impact.ts
- packages/ui-core/src/delete-impact.ts
- packages/venue-service/src/dashboard/department-dialogs.ts
- packages/venue-service/src/dashboard/service-delete-copy.test.ts
- packages/venue-service/src/dashboard/service-delete-copy.ts
- packages/venue-service/src/dashboard/strings.ts
- packages/venue-service/src/errors.ts
- packages/venue-service/src/floor-layout-due.db.test.ts
- packages/venue-service/src/floor-layout-due.ts
- packages/venue-service/src/index.ts
- packages/venue-service/src/routes.test.ts
- packages/venue-service/src/routes.ts
- packages/venue-service/src/service-delete.ts
- packages/venue-service/src/starter-hours.test.ts
```
