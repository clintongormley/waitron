# Testing guide

## Use promise gates supported by the package's TypeScript libraries

Use a local `new Promise<void>` gate when the package's TypeScript libraries do not declare
`Promise.withResolvers`; a passing Node test does not check that declaration. Keep the package's
compiler target unchanged. The A1018 capture tests passed 71 cases on Node 26, but their pre-push
`pnpm --filter "...@waitron/server" typecheck` failed with TS2550 for `Promise.withResolvers`
on 14 November 2026. A fiscal-package test hit the same mismatch on 2 November. The capture
suite's `gate` helper uses the Promise constructor, as the sibling handover-gate suite does.

## Distinct UUIDs can produce the same box name

When a fixture needs distinct boxes, keep their derived hostnames distinct too. A fixture that
drives a real join with a randomly drawn box id takes that id through
`apps/server/src/testing/distinct-box-name.ts` (`drawDistinctBoxName`, `drawDistinctBoxNames`, or
`distinctBoxNodeId`, which `joiningBox`'s `unlikeNodeIds` uses), given the ids of the boxes the main box
already holds or lists, so its name differs from theirs. `adoptFrom`, `collectJoin` and `mainBoxJoinRoutes`'
`join` also throw on a `mirror.standby_name_taken` refusal of the Join or the approve, with a
message naming the boxes.
The mirror join checks the name from the first four UUID characters before the removed-id
refusal. A1521's collision case forces two draws to reuse names and checks the fixture's
resulting prefixes; the full-chart case "takes the new standby once an admin clears the removed
machine" still asserts `mirror.standby_removed`.
Run `pnpm --filter @waitron/server exec vitest run src/mirror-bundle-api.test.ts`.

## Read the returned box’s health through HTTPS

The box-installer rig reads the returned app’s `/health` through its existing HTTPS forward,
and keeps the serial response for diagnostics. Kernel audit output can appear inside a serial
JSON line. On 11 November 2026, `node bench/box-installer/run.mjs --case existing-stick` reached
its returned app but failed at the serial health parser: one audit record split a JSON property.
The captured line failed parsing; removing that record alone made the same response parse as
`ok:true`. That forensic control did not count as a passing rehearsal. Keep the full serial log,
and require a fresh whole-case pass after changing the reader.

## A counted copy request has not finished downloading

When you wait for a comparison after a copy request arrives, give that wait time for the
download and disk flush too. The request counter advances before either has finished.

## Count image requests as they are delivered

When a retry test counts resource requests, observe the resource entries as they arrive with a
scoped `PerformanceObserver`, then disconnect it and restore the list's size from `onTestFinished`
or `afterEach`, not only from `finally`: a timed-out test may still be awaiting an event when
Vitest ends it. The
retained timing list is a bounded observation, so it cannot establish that no new request happened once it is full.

On 4 November 2026, A1332 reproduced the till logo check's `expected 2, received 1` failure by
setting the resource-timing capacity to one. The observer recorded two requests and the shell
sent two image-error events, while `performance.getEntriesByName` retained only the first request.
Counting observer deliveries passed the original early-retry, repeated-request, hidden-logo and
no-wrap assertions with both 250 slots and one slot. The one-slot case also checks that the
retained list still contains only one request. Run
`pnpm --filter @waitron/till exec vitest run src/widgets/till-shell.venue-logo.test.ts`.
This reproduces a mechanism for the CI symptom; the failed CI runs did not retain their buffer
state, so that part of their diagnosis remains inferred.

The shared primitive's suite (`packages/ui/src/components/wt-venue-logo.retry.test.ts`) counts
the same way: with one timing slot the old list-reading count failed `expected 1 to be 2`, and
its 60-second retry case runs with 250 slots and with one. Run
`pnpm --filter @waitron/ui exec vitest run src/components/wt-venue-logo.retry.test.ts`.

## Bound a retry case's waits by a real timer

In a retry case that counts requests, end each wait for a request or an image-error event on a
timer taken from `window.setTimeout` before any case fakes it (`within` in
`packages/ui/test/venue-logo-fixture.ts`), not on a count of animation frames or a
`performance.now()` check made between frames: once frames stop, a loop paced by frames never
checks its deadline again. Keep the sum of the case's waits plus its own running time under the
case's time limit; where several waits must fit, give them one shared allowance so a slow first
load can use time the later waits did not need.

On 13 November 2026 the till's repeated-failure logo case was run with the frames its waits and
its `settle` helper ask for each delayed by 70 ms, the rate A1332's review measured. With a
request that never came, the old 300-frame waits ended in `Test timed out in 15000ms` with no
count reported. With the six waits sharing a 5-second allowance, the third request kept out of the count and `within`'s
frames stopped once the count reached two, the case failed with `expected 2 to be 3` in 7.5 to
8.1 seconds. With 70 ms frames and every wait taking its share of the allowance before
succeeding, it passed in 11.7 to 12.1 seconds.

## Retiring test cases also updates their fresh-process wrappers

Before you move or retire cases, search for their test file name, family key and expected child
case count. A wrapper can invoke the real file without naming any identifier inside it.

A1009's 4 November 2026 CI run `41892351289` failed two host-zone cases after the demo-only
checks were removed from `zone-script-callers.test.ts`: the child ran four cases while
`src/testing/zone-process-matrix.ts` still expected eleven. The local wrapper reproduced both
failures. The correction retains the live script cases and adds the replacement menu and
reporting suites to both fresh UTC and Madrid processes. Run
`pnpm --filter @waitron/server exec vitest run src/zone-process-matrix.whole-files.test.ts`
to exercise the child dispatch, exact counts, source names and original behavioral assertions.

## Keep original identities distinct after applying comparison mappings

When an upgrade comparator renames an original object, refuse two source tables
that name the same destination before building a map of rows. Validate exceptions
against the facts they protect: an operational rule cannot rewrite an issued
invoice, and an ordinary-labelled trigger or index cannot exempt its protected
target table.

A799 cut 2's Claude review on 23 October 2026 reproduced two original tables with
equal row keys collapsing into one expected destination. The comparison accepted
one actual row for both originals. Its other probes accepted aliased F1 recipient
fields, an operational rule changing an original recipient and a mapped trigger
body on a fiscal target. The cases in `scripts/a799/compare.test.mjs` and
`scripts/a799/schema.test.mjs` now refuse those inputs and retain accepting
ordinary-table controls. Run both files with root Vitest. No captured fiscal row
was changed for these synthetic probes.

This file holds the evidence behind waitron's testing rules — the mechanism, the measurement, and
the incident that paid for each one. The one-line rules themselves live in the repository root
`CLAUDE.md` or its `.claude/rules/` files, which point here. A few receipts that other sections of
`CLAUDE.md` point at, beside the stream tests, are here too. Read this before writing or debugging
a test, especially one that touches a venue database or runs in browser mode.

## Keep assertions outside callbacks that the code retries

If the code under test catches and retries a callback's errors, record the callback's result or
error and assert after the operation returns. An assertion thrown inside that callback can be
caught and retried too, hiding the failure you wanted to see.

A1024's first root CI run, `39874647629`, failed the partial-download case in
`scripts/generate-hour-release.test.mjs`. Its callback expected `ETIMEDOUT`, but the helper had
exited early. The generator caught that assertion and retried successfully; only the later
missing-lock assertion failed. Moving the same timeout assertion outside the callback exposed
Git's `early EOF` error. A 256 KB fixture reproduced that error on macOS and Linux. Keeping the
paused helper alive with a timer made both probes reach the timeout; removing fresh-repository
isolation then failed with `shallow.lock: File exists`. The helper's cleanup stops its recorded
processes.

## Measuring a box in Chromium tests

In the Chromium Vitest frame, `patches/@vitest__browser-playwright@5.1.2.patch` rounds each
`x`, `y`, `width` and `height` from `Element.getBoundingClientRect()` to the nearest 1/64 px
only when the difference is less than 1/4096 px. This includes reads by the app during a test.
A height of 43.99994 becomes 44. A height of 43.5 stays 43.5.

The same tolerance applies at every size. A genuine fraction inside that tolerance moves too.
Errors at or above the cutoff remain, even on a tall page. Rounding every value put the measured
centre of a zoomed refusal 0.0078125 px off its table’s centre in
`wt-floor-plan-canvas.view.test.ts`.

If you compare measurements, remember that the patch leaves `getClientRects()`, text ranges,
other frames and WebKit alone.

## Capture browser screenshots inside the package before moving them

For this workspace's Vitest browser tests, capture to a relative path under the package's
`__screenshots__/` first, then move only your captures into local receipts. Keep the temporary
browser probe and the images out of the commit.

On 4 November 2026, A971's temporary `a971.look.test.ts` called `page.screenshot` with an absolute
campaign-receipt path outside the worktree. Vite refused it with `Access denied` and its
`server.fs` documentation pointer. The same probe captured both language/theme/width sets after
changing only the path to `__screenshots__/a971/`. The same refusal had cost A1301 S16 and
W41s-10a time on 2 November. This is a receipt for the workspace's configured browser server,
not a claim that every Vite configuration refuses outside paths.

**Asking for a database**

## There is one database target, and a helper opens it.

A suite that needs a database calls `useVenueDb` (`@waitron/db/testing/venue-db.js`). It makes a
temporary directory, opens it with the product's own opener, applies in order the migration sets it
is handed, and installs the append-only triggers those sets declare. There is no other target to
choose.

Contention is a separate question and has its own section further down, "A contention test proves
the write queue serialises writers, not that a lock blocked".

## Give a fake fiscal service and its sample one controlled clock

When a readiness test checks acceptance or a forced refusal, set its issue clock, the fake
service's clock and the queue's wall clock explicitly. Keep timers running and restore the wall
clock after the case. A fixed issue time alone can leave a newly queued record later than the
injected drain time, so the test sends nothing.

A1270 reproduced the original `fiscal-readiness-runner.test.ts` case on 1 November 2026 with
only `Date` frozen at `2026-10-31T23:30:00Z`: under `TZ=Europe/Madrid`, the expected acceptance
received `1112`; at noon it passed. The same night-time case under `TZ=UTC` also passed.
The helper took the issue offset from the host, while `@waitron/verifactu` 0.2.1's fake converted
the invoice date to UTC midnight before comparing it with `serverNow`. This is a host-zone-dependent
fixture failure; it is not evidence that every CI host fails during that hour.

The case now fixes its wall and issue clocks at noon UTC and the fake's clock one minute later,
checks the transmitted invoice date and generation timestamp, and retains both original result
assertions. It runs with a Madrid host zone even on a UTC machine, so the wire assertions also
catch a return to the host-derived issue clock in CI. Run it with
`pnpm --filter @waitron/provisioning exec vitest run src/fiscal-readiness-runner.test.ts`.
This verifies the synthetic readiness path, not AEAT's acceptance at a Spanish midnight.

On 6 November, CI run `42311599907`, server shard 8, failed the handover simulation's first
filing at 23:28 UTC. The same case failed on untouched main `59be31e3b7`; logging the fake's
reply showed invoice date `07-11-2026` and refusal `1112`. The simulation now starts its shared
`Date` clock at noon with `shouldAdvanceTime: true`, leaving real waits running and preserving
its handover assertions. Its teardown restores the real clock after both boxes close.

| Source | Exact words | What they establish |
| --- | --- | --- |
| [AEAT validations v1.2.2, §3.1.3.1](https://www.agenciatributaria.es/static_files/AEAT_Desarrolladores/EEDD/IVA/VERI-FACTU/Validaciones_Errores_Veri-Factu.pdf), checked 1 November 2026 | “La FechaExpedicionFactura no podrá ser superior a la fecha actual.” | The date may not exceed the current date. This section does not name its comparison time zone. |
| [AEAT error catalogue](https://prewww2.aeat.es/static_files/common/internet/dep/aplicaciones/es/aeat/tikeV1.0/cont/ws/errores.properties), archived source SHA-256 `06519ceb23422bd6b0ad3bfb659e3007615050da4920781d12cff536481d5902` | “El campo FechaExpedicionFactura es superior a la fecha actual.” | The wording of `1112`. It does not resolve the comparison zone. |

A1270's probe answered the zone on 28 November 2026. At 00:10:13 Madrid (23:10:13 UTC on
27 November), AEAT's TEST service accepted a record dated 27-11-2026 and one dated 28-11-2026,
both with the generation time written in Madrid time, plus one dated 28-11-2026 with that time
written in UTC. It refused one dated 29-11-2026 with `1112`. So AEAT compares the invoice date
with today's date in Madrid (or with UTC, allowing at least 50 minutes; this run cannot tell the
two apart, and both accept every Madrid-dated record a box writes). The owner ran the probe with
a real certificate; its code is kept off `main`, on the branch `feat/a1270-aeat-midnight-probe` at
[`4aa61ba4a8`](https://github.com/clintongormley/waitron/tree/4aa61ba4a8f7d39301449c75137fa902ddf7ada1/apps/server/scripts)
(the probe script and its test are on that branch only).
`@waitron/verifactu` 0.2.1's fake compared with midnight UTC, so between 22:00 or 23:00
and midnight UTC it refused a record dated today in Madrid that AEAT accepts. Since 0.3.0 it
compares the invoice date with today's date in Madrid
(`madridDateNumber` in its `dist/testing/fake-aeat.js`;
[waitron-io/verifactu#157](https://github.com/waitron-io/verifactu/pull/157)). The fixtures above
keep their noon clocks.

## A recent timestamp can belong to the previous business day

When a database read filters by the current business day, make your fixture's day boundary
explicit. A notice from one minute ago belongs to yesterday during the first minute after
changeover. For a test about ordering or returned fields, place the changeover safely away from
both the notice and the read. Keep the separate tests that check the boundary itself.

On 2026-10-19, main CI run `39207241987`, venue-service shard 2, ran
`kitchen-notices.test.ts` at 06:00 UTC. The two batch-read cases inserted notices one minute ago
but left the UTC location's changeover at its 06:00 default. Both reads returned `[]`.
Running `pnpm --filter @waitron/venue-service exec vitest run src/kitchen-notices.test.ts`
with the batch-read group parameterised at midnight, 05:59:59, 06:00, 06:00:30, noon and 23:59:59
reproduced four failures: those same two cases at 06:00 and 06:00:30. The other 90 cases passed.
Setting those two fixtures' changeover to 90 minutes after the controlled clock produced
94 passing cases with every original assertion unchanged. The group fakes only `Date` and
restores it after each case.

## Four shapes of flaky test that keep coming back

Each shape below failed tests whose code under test was right, again and again across the lanes'
logs of 3 October to 1 November 2026 (the owner's reading of those logs). The instances named are
the ones whose fixes are on `main`.

- **A random value can contain what the test looks for.** A search of a whole record or file for a
  short literal fails when a generated id, path or time happens to contain it. A308 (#1330, "Stop
  the stored-PIN check failing when a random id happens to contain the PIN's digits"): submission id
  `2f655b01-9590-4fb7-94d0-f0b7777d5a8f` held the test PIN `7777`. A1010 (#1978, "Fix deployment
  status command checks"): the temporary folder `waitron-sh-bupOFl` matched `compose .*up`. A1239
  (#2296, "test(server): distinguish exported amounts from session timestamps"): a session opened
  at `…:19.993Z` contained `19.99`, the colleague's pay the test searched for. Give the fixture a
  fixed value, or compare whole values — a parsed field, a split word — never substrings. More on
  the PIN case: [Check stored secrets as values](#check-stored-secrets-as-values-and-inspect-every-write).
- **A wait that starts before the slow part.** A806 (#1894, "Say "this invoice number is already
  used" when a sale would reuse one", inner commit "Give the boot email test's wait the whole
  start-up, not just the send"): in `apps/server/src/boot.invoice-delivery.test.ts` a 5-second wait
  for an email began at the `startServer` call, so it also had to cover all of start-up, and CI run
  39327970268 ran it out. Start a wait's clock at the event it waits for. Where a test cannot —
  that one's start-up fails on purpose, so it cannot wait for start-up to finish — size the wait for
  everything before the event too; that fix made it 30 seconds.
- **"The latest row" picked by time alone.** Rows written in the same millisecond share a time, so
  a read ordered by time alone returns them in either order. A tie broken by id does not help here:
  older IDs are random UUIDs, and time-ordered IDs still have random ties within a millisecond.
  A846 (#1896,
  inner commit "Pick the newer of two alerts handled at the same moment as the last one handled"):
  ordering by handling time then id sometimes picked the older alert. A533 (#1606, "Orders:
  same-moment rows keep their writing order, …") breaks such ties with SQLite's `rowid`, the order
  the rows were written in. Order by time, then by something that follows writing order. In the
  test, give both rows the same stored time and make the IDs sort against writing order, so the
  test fails if the tie-break goes. For minted IDs use `mockRowIdOrder` in
  `apps/server/src/testing/descending-ids.ts` and set the stored time separately. For
  fixture-supplied IDs use `descendingIds`.
- **The edges of the day and the hour.** A test that compares "now" with a stored time can pass
  all day and fail in the minutes around midnight, the venue's business-day change, the hour or a
  summer-time change. A1117 (#2100, "test(server): floor suites keep their till API on a fixed clock
  across the 05:00 day change") is the instance with a fix on `main`; the receipts are in
  [A floor test pins the till API's clock](#a-floor-test-pins-the-till-apis-clock-away-from-the-day-change)
  and [A recent timestamp can belong to the previous business day](#a-recent-timestamp-can-belong-to-the-previous-business-day).
  The root `CLAUDE.md` rule that a floor suite "pins the API's clock at its own fixed time" is one
  case of this: a test whose answer depends on the hour or the day fixes every clock it reads at a
  time away from those edges, and a test about an edge sets the clock to each side of it on purpose.

**`vitest run --project root` runs nothing.** The root `vitest.config.ts` declares no projects, so
none is named `root`. Run on 1 November 2026 with Vitest 4.1.12 from the repository root,
`pnpm exec vitest run --project root scripts/journal-monotonic.test.ts` printed
`Error: No projects matched the filter "root".` and exited 1; the same command piped through
`tail -3` showed three blank lines and the pipe exited 0, which reads as a clean pass (the trap in
[A run that shows no `Tests` count](#a-run-that-shows-no-tests-count-is-no-evidence-that-anything-passed)).
To run one root guard, name the file and no project:
`pnpm exec vitest run scripts/journal-monotonic.test.ts` printed `Tests 17 passed (17)` and exited 0.

**Owning and cleaning up a database in a suite**

## Don't own a database in a suite — let a helper own it.

`useVenueDb` (`@waitron/db/testing/venue-db.js`) registers its own hooks and returns an accessor
whose `db` throws if it is read before `beforeAll` has run. Raw `beforeAll`/`afterAll` only when
the suite legitimately builds its own resource, and then guarded
(`if (db !== undefined) await db.close()`) —
enforced by `scripts/guarded-teardowns.test.ts`, whose header records why an ESLint rule was
rejected. Suites sharing a database clean up in a `finally`, order-independent.

## The retired helper's name stays retired, and a guard enforces that.

The rule is in `.claude/rules/testing.md` and the guard is `scripts/venue-db-helper.test.ts`: no `.ts` file
under `packages/` or `apps/` may NAME `usePgliteDb` — not call it, name it. Nothing defines that
function any more, so all the guard holds today is that a reintroduced helper of that name, or a
comment pointing a reader at one, is reported rather than quietly accumulating. It says so in its
own header, at some length, so nobody mistakes it for a check on how suites open databases.

**It forbids the NAME and not just the call**, and that is the part worth carrying: the dead
pointers this sweep kept finding were in comments — seven stood when the guard was written, five
of them in a `vitest.config.ts`, which no call-shaped grep over suites would ever have opened.

Which files take the seam is a grep rather than a list here, because a list is stale by the next
pull request. Run it from the workspace root; the paths it prints are relative to it, and the
`grep -v` is anchored to that form:

```bash
grep -rlE "useVenueDb[(]" --include="*.ts" packages apps \
  | grep -vE "^packages/db/src/testing/venue-db([.]test)?[.]ts$"
```

What that exclusion drops is `venue-db.ts` and `venue-db.test.ts`, the seam and its contract test,
which take the seam without being anyone's conversion. Read the output for what it is: the command
lists FILES, not packages and not call sites, and not every file it lists is a suite — some are
shared fixtures under a package's `test/` directory.

**The rule and the guard landed AFTER the last conversion (#473), deliberately.** A rule with standing
violations needs a guard, and the guard could not pass while a single suite still called the old
helper. That is the shape the column-vocabulary rollout ended in too: #414 was the last conversion,
and #416 added `scripts/column-vocabulary.test.ts` and the `CLAUDE.md` line together afterwards.

## Populate an upgrade fixture using its predecessor's schema

When an upgrade test opens an older schema, seed its rows through operations that use only that
schema's columns. Keep its populated rows, audit history and whole-database comparisons; add an
explicit empty-table expectation for each new table the upgrade creates. Do not make a live request
handler understand an old schema just to populate a test.

(2026-11-07, A1422) The upgrade tests named below were deleted with the frozen history; the two
receipts describe them as they were.

Receipt, 2026-10-17, A773-1: running
`pnpm --filter @waitron/server exec vitest run src/canvas-retirement-upgrade.test.ts` after integration
failed while populating the predecessor. Calling the same group submission directly exposed
`no such column: "display_number"` in `nextGroupNumber`, before the migration under test ran. The
fixture now inserts its historical group shape, prices and inserts the recorded dish through the
lower-level helpers, and retains its submission event and command record. Its five cases passed;
the full snapshot also checks that A773's recalled-line and service-cancellation tables start empty.

Receipt, 2026-10-28, A963: the database guest-count upgrade and server canvas-retirement fixtures
failed before reaching their migration checks because today's sales insert named the new recipient
identity columns. The former now inserts its predecessor's sales column set directly. The latter
already preapplies named later additions for its current-writer fill; its explicit list gains the
new nullable identity columns. That composite canvas fixture is not an untouched historical schema.
All original expectation/matcher calls remain unchanged. Database coverage ran1,505cases; the
four selected server upgrade files ran9cases. RED/GREEN and assertion inventory:
`~/waitron-campaign-e/receipts/a963-task8-20261028/` (`upgrade-fixture-red.log`,
`historical-server-fixtures.log`, `db-coverage.log`, `historical-server-fixtures-green.log`).

The same branch's Madrid seed baseline compares the current schema with a frozen capture.
After adding nullable columns, extend the in-memory expected schema explicitly; do not
regenerate the capture or remove schema/row comparisons. Running
`pnpm --filter @waitron/server exec vitest run scripts/demo-seed/seed.madrid-baseline.test.ts`
reproduced the two missing-column failures, then passed after the four identity columns
were appended to each expected phase. The captures, digests and original assertions stayed
unchanged (`madrid-red.log` and `madrid-green.log` in the same receipt folder).

A new demo product in a new category is added to the expected capture with `madridWithAddedRows`
(`apps/server/scripts/demo-seed/testing/madrid-added-rows.ts`): its caller declares each new
category's section names and each product's names, price, unit, category, menu and image.
The helper takes every other cell of the new rows, and the other fields of the new section and
offers in the published menu, from the seeded output; what it refuses is stated at its export.
A demo product in an existing category, a product offered on another menu too, or a changed cell
of an existing row goes through `madridWithSharedOffers`
(`apps/server/scripts/demo-seed/testing/madrid-shared-offers.ts`) instead: the baseline test lists
each changed cell, each new product's facts and each added row by the cells that identify it.
For the demo's lunch set menus, it also lists removed row keys and the new set-menu ids in
the holder's published version. Check prices, inclusion lines and dishes in the published
copies in `seed-set-menus.test.ts`.

## A migration set gets a whole database-backed suite by calling one function.

`packages/db/src/testing/schema-conformance.ts` is a suite FACTORY — a function you call at the top
level of a test file, which declares a whole suite of cases for you. One call and the calling
package has a suite that builds a real database from a migration set and then compares it, table by
table, with the drizzle declarations that set is supposed to have built — down to what each column
and each constraint says, plus an inventory case both ways and one rule the database cannot state.
**The exact list is written out at the top of the factory itself, and is not copied here**, because
a second copy of it is a thing to keep in step and the last one had already dropped two entries.
Read the header comment of `packages/db/src/testing/schema-conformance.ts`, and
`SchemaConformanceOptions` below it, before you write a call site or read a failure.

Two other checks in the tree look at the schema, and knowing what they leave out is how to see what
this one is for. `scripts/schema-constraints.test.ts` holds every set's built database to three
hand-written lists, noticing only an entry the schema is MISSING, and fails any schema object whose
SQL text contains "tenant"; note that only two of the three
match by name — its foreign-key list is `[child table, child columns, parent table]`, not a name,
while its unique indexes and its check constraints are matched by name. The
`schema-ownership.test.ts` several packages carry checks the table names a barrel exports against a
hand-written list of the tables that package owns. Neither of them reads a column's own definition
or what an object SAYS, in any systematic way, beyond that one word. So a retyped column, a nullability or a default that
moved, a referential action dropped, a foreign key pointing at the wrong parent column, an index's
columns or its filter, or a changed check-constraint body went unnoticed until a query failed at
runtime. Those are what the factory compares. The one narrow exception, so nobody reads "unnoticed"
as "unreachable": two ownership suites do assert a parent column by hand, four keys in all —
`packages/payments/src/schema-ownership.test.ts` and
`packages/fiscal-verifactu/src/schema-ownership.test.ts` each name two in the generated SQL. Nothing
makes the next key get a line.

It reaches other packages through `@waitron/db`'s enumerated exports map, as
`@waitron/db/testing/schema-conformance.js`; inside `packages/db` the import is relative. A call
site lives at `packages/<pkg>/src/schema/schema-conformance.test.ts` and is a handful of lines.
`ls packages/*/src/schema/schema-conformance.test.ts` says which sets have one; a set with none is
not checked by anything.

**What a call site states.** `SchemaConformanceOptions` in the factory is the list to trust, with a
sentence on each field; this is the shape of it. Four fields are required:

- `subject` — the migration set under test.
- `subjectName` — the name the suite's own case names will use, `core` or `menu`. It names the
  SET, not the package, and it is read by whoever reads a failure.
- `declarations` — the package's schema barrel, handed in as `import * as barrel from "./index.js"`.
  A module set whose table definitions have moved into a folder of `@waitron/db` or
  `@waitron/workforce` while its suite stayed in the module package imports that folder's barrel
  through the owning package's `exports` entry instead, as
  `import * as barrel from "@waitron/db/schema/menu.js"`. These are the declarations the
  subject set is supposed to have built. A package with no barrel
  hands in the schema file its `drizzle.config.ts` generates from, as `packages/bookings` does;
  the suite reads only the exports that are tables.
- `declaresClosedVocabularies` — whether any column in this set is declared with a closed
  vocabulary. The caller states it and the suite checks the statement, rather than the suite
  counting. The vocabulary block is one case per such column, so a set with none leaves that list
  empty, and an empty list of cases is indistinguishable from a list that passed. `menu` states
  `false` and is the reason the field exists.

Three more are optional:

- `prerequisites` — the sets applied BEFORE the subject, in order. Omit it for a set
  that has none; core is one, and so is any module set whose SQL names no other set's table.
- `reload` — an arrow function that re-imports that same module from inside a test. It earns its
  keep only in a package that runs a mutation test, which among these callers is `packages/db`
  alone, and that is the one call site passing it; the reason is written out at the field itself.
  If you do pass it, it has to be written in the CALLING module: a relative specifier such as
  `./index.js` resolves against the file it is written in, never the file that calls it.
- `timeoutMs` — a bigger budget for this suite's own setup, passed straight through to
  `useVenueDb`. No call site needs one today.

**How the suite knows which tables are the subject's** is worth knowing before you read a failure. A
module's database also holds its prerequisites' tables, so "every table in the database" would be
the wrong inventory for anything but core. `useVenueDb` applies the sets it is handed and only then
calls `setup`, so the factory hands it the prerequisites as its `migrations` and applies the
subject alone inside `setup`: a list of the table names, then the subject set, then a second list.
The difference between the two lists is the subject's own tables. A set with no prerequisites hands
over an empty list and takes its first reading of an unmigrated database, which is the same code
path rather than a special case.

**A trigger-backed vocabulary is not a CHECK constraint.** On 2026-10-05, A231's
`pnpm --filter @waitron/db exec vitest run src/schema/schema-conformance.test.ts` failed
`working_orders.invoice_type`: its `enumType` declaration advertised a CHECK-backed vocabulary,
while `0101_bill_invoice_choice_transition.sql` enforced the values through insert and update
triggers. The declaration now uses a typed `label`, as the trigger-backed product ordering does.
`pnpm --filter @waitron/db db:generate --name invoice_choice_trigger_type` reported no schema
changes. `packages/db/src/schema/orders.transition.test.ts` tries both valid insert values and a
third value, and keeps its invalid-update assertion. In an installed disposable candidate,
removing either invoice-type trigger made its corresponding refusal assertion fail. The factory's
vocabulary case checks CHECK constraints; these write tests check the triggers instead.

**Finding a module's prerequisites: read them off the set's own SQL, do not guess.** They are the
other sets whose tables the set's own `drizzle/*.sql` names — a foreign key's `REFERENCES`, the
table a `CREATE TRIGGER … ON` names, or a trigger body — and only those, in runtime order. A passing
suite does not confirm the list. A missing prerequisite reached only through a foreign key or a
trigger body does not stop a set migrating on this engine — a foreign key naming a table that does
not exist is refused at the first write, not at migrate time — so a clean migrate alone would not
have told you, and an existing `useVenueDb` call in the package is a place to start reading, not an
answer. `packages/workforce/src/schema/schema-conformance.test.ts` is the worked example, and it
states the reason for its list in the comment beside it: core, because the set's foreign keys point
at core's tables. That is the database those keys resolve in, not something the migration needs —
the suite also passed with an empty list (measured 2026-09-23, when the list was core and the old
identity set) — which is why each call site writes the reason
down rather than just the list. A package's suites can apply MORE than its set's tables need,
though: `packages/workforce/src/migrations.test.ts` applies core also for the `taxpayer` row its
setup seeds and the `locations` and `nodes` rows its cases seed (`seedLocation`, `seedNode`).

_2026-11-14 (A1308 5h):_ the venue fixtures now write settings documents; the old table and helper are removed.

**Adding a call site can turn a module's own suite red, and that is the point.** A set getting its
first check may report real drift. Treat that as its own piece of work rather than something to fix
in passing.

**Making the factory shared changed which gates the machinery itself has to pass.** The code left a
`.test.ts` and landed in `src/testing/`, and `packages/db` both measures that directory for coverage
and mutates it. What that cost, with the figures, is in [ci-and-gates.md](ci-and-gates.md) →
"Moving harness code out of a `.test.ts` changes what gates it".

## A missing delete rule fails the schema comparison

On 2026-10-19, A812 ran the existing staffing schema-conformance suite in an independently
installed disposable checkout of `a3de98c14d2f01f982b78a746a436437e9a001be`:

```bash
pnpm --filter @waitron/staffing exec vitest run --project node src/schema/schema-conformance.test.ts
```

The unchanged checkout passed all eight cases. Removing only `ON DELETE restrict` from the
`shift_assignments.staff_role_id` reference to `staff_roles.id` in
staffing's `0001_staffing_days_blocks_assignments.sql` (then in `packages/staffing/drizzle/`; frozen
at A760, deleted with that frozen history on 2026-11-07 (A1422), and readable with
`git show f519799de0:scripts/fixtures/a760-history/staffing/0001_staffing_days_blocks_assignments.sql`), leaving the declaration and test
unchanged, made the `shift_assignments` comparison fail with this difference:

```diff
- staff_role_id -> staff_roles(id) on delete restrict on update no action
+ staff_role_id -> staff_roles(id) on delete no action on update no action
```

That run exited 1 with one failed case and seven passed. Restoring the original migration bytes
and repeating the command passed all eight cases; `git status --porcelain` was empty afterwards.
This checks one omitted rule through an existing opted-in migration set. It does not reproduce
drizzle-kit's generation of an added column or exercise deletion of populated rows. A migration
set without a call to `describeSchemaConformance` gets no comparison from this suite.

**Containers and Docker**

## A container port-binding timeout needs Docker state as well as the container's own logs.

Save `docker inspect`'s `HostConfig.PortBindings` and `NetworkSettings.Ports` before removing the
failed test fixture. Measured in September 2026: the reader-adoption gate
found a healthy container with a requested TCP binding but an empty published-port list, and a
focused rerun passed without explaining the first failure. During #329's full gate `docker inspect`
showed `HostConfig.PortBindings["5432/tcp"] = [{ HostIp: "", HostPort: "0" }]` beside
`NetworkSettings.Ports["5432/tcp"] = []`. Nothing under `packages/`
or `apps/` starts a container now, so the live subject is `bench/sqlite-failover/src/store.ts`, which publishes a port with
`withExposedPorts(9000)` and reads it back with `getMappedPort(9000)`, which is the same shape the
failure above took. The rule was briefly pruned from `CLAUDE.md` §4 on 2026-09-23 on the ground that
no PACKAGE fixture binds a port — true, and narrower than "the tree" — and restored with that hedge
the same day; moved here 2026-10-07.

## Draw a configured port from `freePorts(n)`, never by binding port 0 and releasing it.

A suite that needs a released configured port takes it from `freePorts(n)` in
`apps/server/src/testing/free-ports.ts`, because `WAITRON_HTTP_PORT` refuses `"0"`. The helper used
to bind port 0 and release what the system chose, so its ports came from the range every port-0 bind
and outgoing connection draws from, and anything else doing either could take one before the test
bound it. Twice in CI a port it had handed out was refused with `EADDRINUSE` in
`boot.failed-start.test.ts` (runs 42692866626 and 42736079093, attempt 1); what held the port was
not recorded. It now draws from 20000–32499, below Linux's default automatic range (32768–60999)
and macOS's (49152–65535), and each worker walks its own slice of 500 ports chosen by
`VITEST_POOL_ID` modulo 25, skipping any port already in use. One call never returns a port twice;
successive calls in one process return different ports until the slice wraps.

Limits: two separate Vitest runs on one machine share slice numbers, and so do pool ids 25 apart,
so a port can still be taken between the check and the test's bind; a port drawn to stay unused
(an "unreachable peer") is free until something binds it; and the helper does not know about rows
an earlier test left naming a port ([below](#a-drawn-port-can-be-one-an-earlier-test-in-the-same-database-already-registered)).
Nothing checks that a new suite uses the helper rather than its own copy. The S3 test server
recovers from a taken port, because versitygw exits when its port is already bound and so can be
started again on another (the stream loop test's section below, "The S3 test server knows its own
server"). A Waitron server using its configured port is not retried: a taken HTTP port is
`server.listen_failed` (the `EADDRINUSE` case in `apps/server/src/boot.test.ts`).

Use `freeDualLoopbackPort()` when the same port number serves on `127.0.0.1` and must refuse
on `::1`. It checks both loopbacks and the IPv6 wildcard before returning a port from the
worker’s slice. On macOS a bind to `::1` can succeed while a listener on `::` already holds
that port. The IPv6 port stays unbound after the check, so a later explicit bind can still
answer the test’s call.

### Keep a process fixture’s socket bound through handoff

For a new server process, reserve a socket with `retainHttpListener` from
`apps/server/src/testing/retained-http-listener.ts`, and pass its positive `port` and exact `host`
to the child’s environment. Keep the socket open. Add `--import retainedHttpPreload` to the child’s
Node arguments and give that child a dedicated `ipc` stdio slot. The preload is plain JavaScript;
bundled-entry checks still run without a TypeScript loader. A crash fixture’s progress pipe stays
at fd 3; append the IPC slot after it.

Attach the child’s output and exit handlers before awaiting `transferRetainedListeners`.
The hour-entry helper requests its landing listener with `{ landing: true }`.
Transfer both the main and enabled landing sockets. The child asks for the handles after attaching
its receiver and acknowledges receipt; the parent then closes its copies. Before the real server
adopts a socket, its holder destroys incoming connections. The preload redirects the matching
positive-port bind to the held socket, checks its address and requested host, and restores the
original `listen` after the reservations are consumed. It disconnects its temporary IPC channel.
Node workers can inherit the preload argument. The preload receives handles only on the child’s
main thread, which has the launcher’s IPC channel.
Do not apply it to a process whose IPC channel belongs to another caller.

Give each new child its own reservation and update the client destinations after a restart.
Use one startup deadline for the transfer and readiness checks. The transfer closes the parent’s
reservations on failure; the caller still owns stopping and collecting the child. When cleanup
needs only process death, wait for its recorded `exit`. Keep any required pipe draining separate
and bounded.

The standalone `apps/server/scripts/cloud-integration-fixture.ts` installs `adoptRetainedListeners` directly
in its own process for the first launch and waits for the actual bind before writing `ready.json`.
Its reservation uses the configured host, including the external fixture’s wildcard host. It keeps
Cloud’s existing IPC channel. Its saved-origin restarts retain the configured binding: holding the
port while that process is dead is work for Cloud’s external runner, recorded in A80.

Run `src/testing/retained-http-listener.test.ts` for HTTP, HTTPS, paired ports, address refusals,
failed-handoff cleanup and real release checks. The party/kitchen restart suites, the three
`first-fiscal-hour*.test.ts` entry suites, `first-setup-bundle.test.ts`, `first-fiscal-boot.test.ts`,
`handover-stepdown.crash.test.ts` and `apps/server/scripts/cloud-integration-fixture.test.ts` exercise the callers.
Production’s `WAITRON_HTTP_PORT` parser is unchanged; `src/config.test.ts` keeps the zero refusal.
This fixture does not change a later waiting-start rebind inside one process, nor reserve a port
that represents an unreachable peer.

For in-process starts, install one adoption scope at a time and use a fresh holder for a later bind.
Close the retained holder only after any check that the server released
its port. Closing the holder can close the adopted listener's shared socket and hide a server-close
leak. A 17 November 2026 deletion control removed the upgrade checker's listener close: the old
cleanup order passed, while leaving holder cleanup until after the rebind made that check fail
with `EADDRINUSE`.

### Select a boot test's port at the real listener bind when its contract permits it

A drawn port is not reserved through boot.
`apps/server/src/boot.till-clock.test.ts` wraps only Hono's `serve` call to pass port 0, delegates
all other options and the callback to the real implementation, and waits for that listener's
`listening` event before reading its address. Its clock routes, boot modes, database, authentication
and requests stay real. The production config parser still receives a positive port. Tests about
configured ports, bind failures or advertised origins must keep checking those contracts.

A907 followed main CI run `39198057052`, server shard 6: the mirror clock case failed with
`EADDRINUSE` on 127.0.0.1:37003 despite drawing only one port and disabling the landing listener.
A controlled competing HTTP listener reproduced `EADDRINUSE` in the same case. With the final
bind changed to port 0, `pnpm --filter @waitron/server exec vitest run
src/boot.till-clock.test.ts src/testing/free-ports.test.ts --reporter=dot` passed all 12 cases.
Each real-listener clock case keeps its configured port occupied and requests the actual bound
port instead. This checks the test harness against the occupied-port condition; it does not
identify which process took port 37003 in the original CI run or measure the race's frequency.

A1152, 27 October 2026, extends this approach through
`apps/server/src/testing/ephemeral-server-fixture.ts`. In a test file, mock
`@hono/node-server` with `ephemeralHttpMock` from `testing/ephemeral-listener.ts`, then use
`ephemeralServerFixture()` and its `httpPort()` for client destinations. The wrapper waits for
the actual listener before returning. Hono's options other than the port, its request adapter,
TLS setup and the listening callback still run. The server-write guard remains the existing
`serverFixture` guard. `startConfiguredServer` preserves the original configured binding and
return timing for a case that checks those contracts; it does not wait for the bind.

The pending-SMTP-acceptance case in `boot.invoice-delivery.test.ts` holds a real competing socket
on the configured port throughout boot. Before the fixture change, the same case failed with
`EADDRINUSE` and the fatal-exit path. The source failure was main run `40487363595`, server
shard 6, at port 46869. The controlled reproduction establishes that an occupied configured port
can cause that failure; it does not identify the competing process in the historical run.
The in-process boot siblings use this fixture except cases that assert configured-port,
advertised-origin, tunnel-target, paired landing-listener, distinct unused-peer or exact listener-release contracts.
7 November 2026: A951-S retires the old TCP relay and its tunnel-target case; the other
configured-binding checks remain.
The unused-peer reservations and Cloud’s fixed-origin stop/relaunch gap remain in
[the CI backlog](../backlog/ci.md#what-the-landing-port-fix-a80-pr-740-left-open).

A1221, 30 October 2026, applies the same fixture to both real-listener cases in
`recovery-backup-preview.test.ts`. Each keeps an HTTP listener on its configured port throughout
boot and requests the actual HTTPS port instead. With the original boot call, the private-preview
case failed with `EADDRINUSE` and the fatal-exit path. With the fixture, the preview suite and
`testing/free-ports.test.ts` passed all ten cases; the competing listeners still answered 503.
This reproduces the occupied-port condition from main run `40984093555`, not the identity of
the process that held its port. Other setup/recovery suites remain in the linked backlog.

### A drawn port can be one an earlier test in the same database already registered

A file that keeps one database across its tests (`resetPerTest: false`) keeps the rows earlier
tests left, and a port drawn for an earlier test can be drawn again once the slice wraps. A row
keyed by address then belongs to the earlier test while the later one reads it as its own. A945
followed main CI run `39537349722`, `test-server (16)`: in `apps/server/src/print-agent-e2e.test.ts`,
discovery after a delete reported a printer at the test's address as registered. Measured
2026-10-21 on macOS (Node v26.11.1): with the final test edited to use the port of a printer an
earlier test in the file had left registered, `pnpm --filter @waitron/server exec vitest run
src/print-agent-e2e.test.ts` failed that same assertion, and the id discovery reported was the
earlier printer's, not the deleted one's. The CI log does not say whose id it was, so a reused port
is the explanation this reproduction supports, not a measurement of the CI run. That test now draws
its ports again while a printer row names its printer port, giving up after 20 draws with an error
naming that port and the rows there, and checks before discovery that the deleted printer is the
only row at the address. With the collision forced, the file passed; with the redraw also removed,
it failed at that check; with every draw forced to collide, it failed at once with that error. Nothing checks other suites for the same shape.

17 November 2026: the port-ownership fixture change replaces that redraw step. In
`portsNoPrinterNames`, bind the recording printer first, then check whether a saved row names its
actual port. Close and retry a named candidate, keeping the existing 20-attempt bound, and keep
the selected listener open through discovery. The earlier control above describes the former
released-port fixture.

## Locate the unfinished package before diagnosing a silent shard as database contention.

Four inspected `test-light-a` hangs left only Bookings' browser files unfinished while Sync and
every database file completed; two jobs ran for about six hours. A Vitest test timer does not
bound a browser whose event loop has stopped. Preserve the job log and use an outer process/job
deadline, not a retry as proof of repair. Evidence and limits (#291): the four job logs were read
on 2026-09-09; [Vitest issue 10791](https://github.com/vitest-dev/vitest/issues/10791) says
"testTimeout and retry are enforced inside the tester iframe's own JS", and `@vitest/browser` 3.2.7
called `orchestrator.createTesters()` with no deadline in `BrowserPool.runNextTest`. That is a
possible mechanism, not a diagnosis of those runs, and the hang was not reproduced locally.

For package coverage and shard commands, CI uses a diagnostic process deadline.
Read the unfinished-file list, any `[file-progress] stack:` lines and the process snapshot
before retrying anything; a file in that list may still be waiting for a browser worker. See
[the deadline's evidence and limits](ci-and-gates.md#a-browser-shard-reports-before-its-job-limit).

## Three `apps/server` suites added their own timer turn before `useVenueDb` gave one

Awaited synchronous queries can run from one case into the next without letting timers run, with or
without `resetPerTest: false` (next section). `bill-payments.test.ts`,
`bill-payments.signed-in.test.ts` and `till-money.write-session.test.ts` in `apps/server` each added
an `afterEach` hook awaiting `setImmediate` from `node:timers/promises` before `useVenueDb` gave a
turn of its own; whether they still need it was not measured.

Measured 2026-10-08 on Node v26.7.0, macOS, Vitest 4.1.11: a disposable copy of
`apps/server/src/bill-payments.test.ts`, with `setVenueLivenessTimings` set to a 10-second kill
bound, 100 ms tick and heartbeat, and 500 ms stack-capture bound, was killed after 57 cases.
Its stack ended in the rollback snapshot equality assertion. Adding only the between-case
`setImmediate` hook let all 103 cases pass at those same timings. Removing the hook killed
another run after 47 cases. The snapshots, fixture and all assertions were retained. The
unchanged production watchdog's bound is 120 seconds; these accelerated local probes do not
measure Linux shard duration. CI run `37674514404`, attempts 1 and 2, each logged
`venue.holder_frozen` inside that rollback comparison before the worker exit.

## A file of synchronous database work gets no timer turn unless `useVenueDb` yields one

An `await` on a `node:sqlite` query is satisfied by synchronous work, and under Vitest 4.1.11 the
run measured below took no timer turn between one test and the next. A file made of such tests can therefore run from
its first test to its last without any interval firing — including the venue watchdog's stamp
(`packages/store/src/venue-liveness.ts`). Once the file outlasts `WATCHDOG_KILL_MS` (120 s on 2026-10-16),
the watchdog kills the worker as frozen. `useVenueDb` awaits one real `setTimeout(…, 0)` in its
`afterEach`, after any reset, so every test in a suite that uses it ends with a timer turn. The
`setTimeout` is captured when the module loads, so a suite that calls `vi.useFakeTimers()` and
leaves them on cannot replace it and stall the hook.

The incident. `main` run 38932759150, job `test-venue-service (1)` (job 117080878600, runner region
eastus2), was cancelled at its 10-minute limit at 16:47:08Z with `src/routes.test.ts` and
`src/routing.test.ts` still running. Its log at 16:44:02.087Z shows
`{"code":"provisioning.database_holder_frozen","kind":"script","pid":2757,"lockedAt":"2026-10-16T16:41:59.557Z","lastTickAt":"2026-10-16T16:41:59.566Z","stack":null,...}`:
the watchdog killed the Vitest worker running `routes.test.ts`, whose stamp interval had not fired
after the folder was opened. That runner was slow throughout: `pnpm install` took 54.5 s and the
pnpm self-install 13 s, against 3.1 s and 1 s on run 38921822907's passing shard 1 (centralus),
where `routes.test.ts` took 21.0 s in all; on the slow runner it took 33 s to reach its first
database open. Inference, not measured: at that speed the shard would have passed its time limit
with or without the kill.

Measured 2026-10-16 on Node v26.11.1, macOS, Vitest 4.1.11: a 50 ms probe interval in the worker
running `routes.test.ts` saw one 20,939 ms stretch with no timer turn — the whole file of 196
tests. With the `afterEach` yield in `useVenueDb`, the same worker's longest gap was 1,262 ms.
Reproduced locally before the yield, with `WATCHDOG_KILL_MS` cut to 5 s (reverted afterwards): the
log printed the frozen line, then `Error: [vitest-pool]: Worker forks emitted error … Worker exited
unexpectedly`; the progress reporter went on listing `routes.test.ts` as running, and Vitest
finished the other files and exited 1.

A test that fakes the clock made a healthy worker look frozen too, until the stamp stopped reading
the faked clock. Under Vitest 4.1.11, `vi.useFakeTimers()` with its default options replaces
`process.hrtime` as well as the timers. The stamp is a real interval, so when it fired while a test
had the clock faked it stored the fake reading — the time the fake clock had moved since the test faked it, near zero
unless the test moved it — and the watchdog thread, comparing it
with its own real clock, saw a silence about as long as the machine had been up. A folder first
taken while the clock was faked got its stamp on a fake interval, which did not fire while the
test's fake clock stood still.
The stamp now reads `process.hrtime.bigint` and runs on `setInterval`, both taken when
`packages/store/src/venue-liveness.ts` loads. Measured 2026-10-16 on Node v26.11.1, macOS, Vitest
4.1.11, before that change: a 1,100 ms `Atomics.wait` added after `vi.useFakeTimers()` in the first
case of "the timer turn under fake timers" and a 1,500 ms one in the second got the worker killed
with `lastTickAt` `2026-08-31T07:10:36.669Z`, 46 days before the run, and Vitest printed
`Worker exited unexpectedly`; after it, both cases passed. The same two waits added to the expiry
case of `packages/payments/src/simulator.test.ts` and the case after it got the worker killed with
`lastTickAt` `2026-08-31T07:20:36.668Z`, ten minutes later — the ten minutes that case moves its
fake clock — and Vitest reported `11 passed (22)`; after the change, `22 passed (22)`. The waits were removed
afterwards.

Guard: the cases "a timer turn after each test" and "the timer turn under fake timers" in
`packages/db/src/testing/venue-db.test.ts`, weaker than the rule: they cover `useVenueDb` alone. A
suite that opens a venue folder another way — calling `openVenueDatabase` or `openVenueStore`
itself, as many suites across `packages/`, `apps/` and `scripts/` do
(`grep -rlE 'openVenue(Database|Store)\(' --include='*.test.ts'`) — gets no yield from it. The
stamp's own clock is guarded by the cases under "a holder whose test fakes the clock" in
`packages/store/src/venue-liveness.test.ts`, for a folder taken through `lockVenueDirectory`
whatever opens it, and weaker than their name: they fake the clock only the way
`vi.useFakeTimers()` does with its default options, and only after `@waitron/store` has loaded.

## A database test keeps the watchdog's monotonic clock real

2026-10-17: A769 ([#1815](https://github.com/clintongormley/waitron/pull/1815)) now captures the
watchdog's clock and interval before a test can fake them. The experiment below records the
previous behavior; see [the current mechanism](#a-file-of-synchronous-database-work-gets-no-timer-turn-unless-usevenuedb-yields-one).

When you fake time beside an open venue store, name only the timer APIs your test needs. For a
refund response deadline, use `vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] })`.
The venue watchdog runs in a separate worker and compares its real monotonic clock with the
heartbeat's `process.hrtime.bigint()`; faking that clock makes the heartbeat look stale.

Measured 2026-10-16 on Node v26.11.1, macOS and Vitest 4.1.11 in an installed disposable checkout:
a `useVenueDb` case enabled default fake timers and awaited a real
`node:timers/promises.setTimeout(2500)`. Its monotonic reading changed from `3990547045443291`
to `0`; the watchdog logged `venue.holder_frozen` and killed the worker before a test completed.
The same case faking only Date, setTimeout and clearTimeout passed, with the monotonic reading
continuing above its starting value. The two timer setups in
`apps/server/src/tender-refunds.test.ts` now keep the real clock; their earlier assertions remain.

## The store caps the values one statement binds at official Node's limit

The SQLite inside the official Node v26.13.0 for macOS reported `limits.variableNumber` 32,766;
Homebrew's Node v26.11.1, linked to Homebrew's SQLite, reported 250,000 (both read on
2026-10-30 with `new DatabaseSync(":memory:").limits.variableNumber`). So an insert binding more
than 32,766 values passed on this Mac and failed in CI: per PR #2265, four cases in
`apps/server/src/till-sale-integrated.db.test.ts` (the walk-up invoice and unfiled-F1 cases with
2,001 coffees) failed in CI with "too many SQL variables" once a counter order stored each dish as
its own line, and failed the same way here under the official Node. The box image's `node:26`
limit was not read: Docker was not running when this was written.

`openVenueStore` (`packages/store/src/index.ts`) opens each file's writer and reader with
`limits: { variableNumber: SQL_VARIABLE_LIMIT }` (32,766), so a local run on either Node refuses
those statements too. With the setting in place, four big-order cases (in
`apps/server/src/order-portions.counter.test.ts` the 17 croquetas raised to 99, the 4,700
croquetas saved down to one and `carryLineReductions`' 6,554 copies; in
`apps/server/src/working-order.many-tickets.test.ts` the send of 2,400 burgers) failed under
Homebrew's Node when their inserts were put back to one statement; with the setting deleted as
well, they passed there.

When an insert's row count follows the bill's dishes, use `insertInChunks`, or
`statementChunks` when you need returned rows or a conflict clause. Both size each chunk by the
table's columns (`packages/db/src/insert-in-chunks.ts`). Keep each dish before its extras so a
parent written in an earlier chunk exists when you insert its child. Collect all returned chunks
before recording the round's contexts or checking its total.

For growing ID filters, the JSON-list predicate in `apps/server/src/bill-actions.ts` binds one
value while retaining the query's ordering. Use it for reads, updates and deletes; insert chunk sizes do
not budget a predicate repeated twice in an update.

The guard, "refuses a statement binding one
value more on the reader and the writer of both files" in `packages/store/src/index.test.ts`,
failed with the setting deleted from the writer alone and from the reader alone. It is weaker
than the rule: it proves the store's connections refuse, not that every growing insert is
chunked, and other openers (the read-only
copies in `packages/provisioning/src/`, `packages/store/src/backup-query.ts`,
`apps/server/src/backup-verification.ts` and `apps/server/src/first-setup-database-holdings.ts`, the
lock files, the inline Node script in `deploy/waitron.sh`, and script and bench fixtures such as
`apps/server/scripts/cloud-backup-fixture.ts`) keep their runtime's own limit.

## A project's own `maxWorkers` wins; the outer config's is the fallback.

Read in vitest 4.1.11: `resolveMaxWorkers(project)` returns `project.config.maxWorkers` when that is
set and only then falls back to the outer config's (`dist/chunks/cli-api.CnMVyzaz.js`). Run
separately on a scratch fixture of four test files: an outer limit of 4 together with a project limit
of 1 gave peak concurrency 1 across four distinct worker processes, and the same fixture without the
project limit peaked at 4. Configs here depend on the project value winning — `packages/bookings`,
`packages/payments-stripe`, `packages/payments-sumup`, `packages/venue-service`,
`packages/adjustments` and `packages/staffing` each set `maxWorkers: 1` inside a project.

**A cap that must apply to every project still belongs on the outer config**, which a project
setting none of its own falls back to.

**Rechecked 2026-10-22 on Vitest 4.1.12, Node v26.11.1, macOS (A1015).**
Four scratch test files each recorded its process id before and after a 700 ms wait.
`node node_modules/vitest/vitest.mjs run --config <fixture>` with outer `maxWorkers: 4`
and project `maxWorkers: 1` passed all four tests with peak concurrency 1; removing the
project limit passed all four with peak concurrency 4. Each run recorded four distinct
worker processes. Reversing the limits (outer 1, project 4) also passed four tests with peak
concurrency 4; removing that project limit passed four with peak 1. The reversed pair distinguishes
project precedence from choosing the smaller limit. These checks cover these arrangements, not
every pool or project shape. The same four runs on Vitest 5.1.2 (Node v26.13.1, 25 December 2026)
gave the same four peaks.

This section came from Vitest 3, where moving `maxForks: 4`
inside fiscal-verifactu's project in #286 started 17 workers on the local host, observed during a
Sync migration stall; `ps -axo pid,ppid,etime,pcpu,command` counted them, and #291 moved the limit
back to the outer config. fiscal-verifactu later dropped its projects; since A795 it has two
again, a Node project and a Chromium project, with the limit of 4 still on the outer config
(`packages/fiscal-verifactu/vitest.config.ts`).

`scripts/fiscal-test-budget.test.ts` pins these configs and no others: fiscal-verifactu's outer
limit of 4 with none inside a project, and `packages/media/vitest.config.ts`, which also has
projects, keeping its limit of 2 on the outer config with none inside a project. That is a pin on the arrangement those two packages
chose, not on how Vitest resolves the limit.

**The option's NAME changed with Vitest 4** (2026-09-19): `poolOptions.forks.maxForks` became the
top-level `maxWorkers`, and `poolOptions.forks.singleFork: true` became `maxWorkers: 1` — the pool
is still forks by default, so the "one fork" reasoning behind the old name still holds, but the word
`singleFork` no longer exists in a config. Vitest 4 says so itself when it meets the old spelling:
"`test.poolOptions` was removed in Vitest 4. All previous `poolOptions` are now top-level
options." (`vitest@4.1.11`, `dist/chunks/coverage.DM_a_rWm.js:179`.)
`browser.fileParallelism` still works at 4.1.11 — the resolver reads
`browser.fileParallelism ??= options.fileParallelism`, so a project-level `fileParallelism` reaches
the browser pool and the configs here set it there, which is the spelling that survives into 5.

**What the rename costs, measured.** The two spellings do not run the same way:
`poolOptions.forks.singleFork: true` ran a package's test files in ONE reused process, while
`maxWorkers: 1` runs them one at a time in a FRESH process per file. Same package, same tests, two
runs each: `@waitron/shared` (17 test files) reports 1.58s and 1.56s under 4.1.11 with
`maxWorkers: 1`, against 567ms and 588ms under 3.2.7 with `singleFork: true`. Most vitest configs in
this workspace carry that pin, so the cost is paid widely. This is recorded as a cost, not as a
reason to change anything: the alternative that would recover it, `isolate: false`, would newly share
module state between test files, which the upgrade deliberately did not do.

### A package that pins one worker inside one of several projects numbers its `groupOrder`s from 1, never 0

Vitest lifts a `groupOrder: 0` project that runs one isolated worker out of its group and appends
it after every other group, so a database project numbered 0 runs AFTER the browser project it was
ordered before. Two of the lift's three conditions are DEFAULTS — `groupOrder` is 0 when unset and
isolation is on — so stating no `groupOrder` at all does not avoid it. The condition a package can
actually be outside is the third: `packages/media` and `apps/dashboard` split into projects too, and
are unaffected because neither pins a project-level `maxWorkers: 1`. Measured on `packages/bookings`
against the same run on Vitest 3. Guard: `scripts/bookings-test-budget.test.ts`, which pins bookings
alone, not the other packages with the same shape.

### A package's `coverage.include` does not mean "this package's src"

Measured on 4.1.11, reading both installed copies. `include: ["src/**/*.ts"]` is matched by
picomatch against the ABSOLUTE file path with `contains: true`, so any path with a matching
segment matches, wherever that segment sits. What normally keeps another package out is the
external check — and in 4.1.11 that check is
`roots.every((root) => !filename.startsWith(root))`, a bare string prefix with no trailing
separator. So for a package whose directory were called `packages/sync`, a file at
`packages/sync-enrolment/src/migration-tables.ts` would not be judged external — its path starts
with the `packages/sync` root — and the include would then match it on its `src/…/*.ts` segment, so
it would land in that package's report. When `packages/sync` existed (#437, 2026-09-19), its
report counted 114 statements at 81.57% with sync-enrolment's files in it, and 91 at 100% once they
were excluded.

`packages/ui` imports `packages/ui-core`, so its coverage config explicitly excludes
`**/ui-core/**`. Each package's CI job measures its own implementation. When changing
that exclusion, inspect both `coverage-summary.json` file lists as well as their totals.
Vitest's directory-prefix check makes the exclusion necessary with this installed version.

The pairs to watch when adding a package, since the hazard is a NAME prefix and not a dependency:
`country`/`country-es`/`country-gb`/`country-packs`,
`fiscal`/`fiscal-verifactu`/`fiscal-none`, `payments`/`payments-stripe`/`payments-sumup`,
`workforce`/`workforce-es` — every place under `packages/` where one package directory's name is a
prefix of another's, listed on 2026-09-22. Only a pair where the shorter package's own tests load
the longer one's source is actually exposed. Under `apps/` there is no such pair: `dashboard`,
`print-agent`, `server`, `setup` and `till`, none of them a prefix of another.

**A package config must name its own source tree in `coverage.include`, or an untested file stops
being counted.** Without one, Vitest counts only the files a test loaded, so a file nobody imports
is invisible rather than a zero in the denominator: it can never pull the ratio down, and moving
code into one RAISES the percentage. Guard: `scripts/coverage-thresholds.test.ts`, which reads the
configs as TEXT and looks for one exact string, so a config that spells the same include
differently fails it.

## Clicks and fake time

On 21 December 2026 the A2160 reviewer logged timer steps in
`apps/till/src/widgets/till-shell.about.test.ts`. On Vitest 5.1.2 the fake clock advanced
during `userEvent.click` in 27 of 30 runs. One run failed the check a millisecond before
the two-minute deadline. With the button's own `.click()`, 60 of 60 runs passed.

While a click is pending, `@vitest/browser` 5.1.2 runs a real 50 ms interval that moves the fake
clock on 50 ms each time. The code is readable as `advanceFakeTimersWhilePending` in
`dist/context.js`; a click runs the minified copy in `dist/locators-*.js`. So a test of an exact
cutoff can pass when the click is quick and fail when it is slow. On 27 December 2026 "retries only
the current seated basket after editing during a busy spell"
(now in `apps/customer-menu/src/customer-menu-table-order.test.ts`, then in
`customer-menu-app.test.ts`) failed in
[CI](https://github.com/clintongormley/waitron/actions/runs/52107497781/job/161133874487), where the
click on "Increase Roast pepper" took 51 ms. With Chromium slowed twelve times
(`Emulation.setCPUThrottlingRate`) it failed the same way in 20 of 20 runs, and passed 20 of 20 with
that button's own `.click()`. The click before it, which opens the dish, could fail the test too:
held for 1,250 ms, it moved the fake clock 1,300 ms, and the unedited basket's retry went out before
the edit.

## Browser connection timeouts

On Vitest 5.1.2 (21 December 2026), `pnpm exec vitest run src/dashboard/hours-view.test.ts`
in `packages/venue-service` passed 18 tests. Setting a 1 ms connection limit in each of three
separate runs stopped Chromium before any test ran with “Failed to connect to the browser
session”. The three settings were `--browser.connectTimeout=1`, the outer
`test.browser.connectTimeout` and the browser project's own `test.browser.connectTimeout`.

### Vitest 4

Measured locally on Vitest 4.1.11 (A527, 2026-10-12) with `packages/venue-service`'s
`src/dashboard/hours-view.test.ts`: `--browser.connectTimeout=1` on the command line, and
`connectTimeout: 1` in the browser project's own `browser` block, each left the file passing
(12 tests); `test.browser.connectTimeout: 1` in the outer config (a top-level `test.browser`
beside `test.projects`, which `packages/venue-service/vitest.config.ts` does not set today) failed
it with `Failed to connect to the browser session … within the timeout` and `Tests no tests`. Read
in vitest 4.1.11: the session timer reads `project.vitest.config.browser.connectTimeout ?? 6e4`
(`dist/chunks/cli-api.CnMVyzaz.js`), the outer config's, never the project's. A527's first
forced-failure probe used the command-line flag and passed, which is how this was found. A change
that raises the limit belongs in the outer `test.browser` block, and a test of that change needs
that block's failure as its control.

**Rechecked 2026-10-22 on Vitest 4.1.12, Node v26.11.1, macOS (A1015).**
A scratch Chromium project containing one DOM test passed with no connection limit override,
with `--browser.connectTimeout=1`, and with `connectTimeout: 1` in the project's browser block
(one test in each run). Setting the outer `test.browser.connectTimeout: 1` instead returned
exit 1, `Tests no tests`, and `Failed to connect to the browser session … within the timeout`.
Each run used `node node_modules/vitest/vitest.mjs run --config <fixture>`; the outer failure
is the control for the other placements' passing result.

The command-line result depends on the layout. With the same Chromium test in the top-level
`test.browser` block, the baseline and `--browser.connectTimeout=60000` each passed one test;
`--browser.connectTimeout=1` failed twice with the connection-timeout message and no tests.
The command-line flag is therefore ignored in the measured project layout, and honoured in the
measured top-level layout. The earlier receipt tested only the project layout.

## A disposable browser checkout keeps the lockfile's dependency versions

On 2026-10-15, A10-4's disposable checkout installed with `pnpm install --lockfile=false` while
its till manifest had a new workspace dependency. The install resolved Playwright 1.64.1; the
feature checkout's `pnpm --filter @waitron/till exec playwright --version` returned 1.63.0.
The candidate's baseline ran no tests because the newer browser executable was absent.

For that candidate, `pnpm install --lockfile-only --offline --ignore-scripts` added exactly the
new workspace link to its own lockfile. After checking that three-line diff, a frozen install
and the baseline passed. Keep such candidate-only dependency changes explicit, check their diff,
and preserve the feature checkout's lockfile when another lane reserves it. The candidate then
caught thirteen separate guard omissions and passed after their restoration; the first failed
baseline supplied no behavioral evidence.

## Vitest's per-test timeout does not bound a blocking child — it fails healthy runs that outlast it.

It is tempting to read a suite's two timeouts as one overriding the other. They do different things,
and the experiment separates them. Under Vitest's default per-test timeout of 5000ms, with no
`testTimeout` set:

- a child given `timeout: 9000` that sleeps 30s is still killed at **9004ms**, and `spawnSync`
  returns `status: null`, `signal: "SIGTERM"`, `error.code: "ETIMEDOUT"`. Vitest does not shorten
  the spawn timeout and cannot interrupt a blocking `spawnSync` at all;
- the test that then asserts on that result FAILS WITH ITS OWN ASSERTION — the reported error is
  `expected null to be +0`, not Vitest's timeout. A test that throws reports its throw;
- but a child that sleeps 7s and exits **0** — a healthy run, merely slow — is reported as
  `Test timed out in 5000ms`. A test that would have PASSED reports Vitest's timeout.

So the failure mode is precisely this: **a run that completes normally is failed for its duration
alone.** Nothing is lost about a genuine hang; what is lost is the healthy slow run. (Measured
2026-09-18 on an 18-core Mac. The earlier wording here — that a larger spawn timeout is "capped" or
"unreachable" — was wrong, and was corrected after a review ran the control above.)

What a bound has to clear, then, is the longest a healthy TEST can take: the SUM of every wait it
performs plus whatever untimed work sits between them. The largest single wait is only one term.
A tempting shortcut — "set the bound above the spawn timeout and no healthy run can be failed" — is
false, and the control is cheap: two healthy 4s waits, each well inside its own 6s spawn timeout,
failed against a 7s bound. `scripts/pre-push.test.mjs` is the case in this repo, with a test that
invokes the hook three times and a `git()` helper that spawns with no timeout at all; its bound comes
from measuring its cases, not from its spawn timeout. Where a suite's every case makes exactly one
bounded call — `scripts/waitron-sh.test.mjs` and `scripts/main-tag-guard.test.mjs` — the shortcut
does hold for THAT bound, and each says so in its own comment rather than relying on a general rule.
It leaves the other side of the pair open, which is the next section.

### The child's own retry budget is part of the test's worst case

2026-11-12, env2: current runs use `WAITRON_TEST_HEALTH_TRIES` and `WAITRON_TEST_HEALTH_DELAY`; the measurements below keep their original names.

The pair of bounds protects against two different failures, and reasoning about one says nothing
about the other. Vitest's per-test timeout can fail a healthy test for its DURATION; `spawnSync`'s
timeout KILLS a child that is still working. A suite can get the first right and still fail healthy
runs through the second — if the program under test can legitimately take longer than the spawn
timeout allows.

`deploy/waitron.sh` does. Its `wait_healthy` polls a container 36 times, five seconds apart — 35
sleeps, so about 175 seconds — against `scripts/waitron-sh.test.mjs`'s 20-second spawn timeout. `wait_healthy` has TWO call sites — install and reset — and most of that suite's cases pin neither
`WAITRON_SH_MAX_HEALTH_TRIES` nor anything else that bounds the loop, so any probe coming back as
something other than `healthy` put the child into it. Counted on the pre-fix file: the two install
cases and four reset cases, not the two the first version of this entry claimed. Measured with a stubbed `docker` by a review seat that drove each arm in one process and counted the
probes. The first arm pays this suite's cold-stub cost (a freshly written executable costs hundreds of
ms on macOS — see the stub-reuse section below), so it is not comparable with the rest; arms two and
three agree on a warm baseline near 0.1s:

| Arm | Probes | Wall clock | Exit |
| --- | --- | --- | --- |
| healthy on the first probe (cold stubs) | 1 | 0.692s | 0 |
| one probe misses, then healthy | 2 | 5.090s | 0 |
| never healthy, tries pinned to four | 4 | 15.119s | 1 |
| never healthy, 36 tries, delay 0.05 | 36 | 2.179s | 1 |

Each retry costs a whole five-second sleep. Against the 20-second spawn timeout that is finely
balanced, and the arithmetic is worth doing rather than rounding: on the warm baseline of ~0.1s, four
retries land at 20.1s — over the bound by a tenth of a second — and five clear it outright. A killed
child comes back with `status: null`, which reads as a broken test rather than a slow machine.

**That is a hypothesis about the failure recorded against this suite on 2026-09-18** under two
campaign runners and a MinIO container, not an established cause. What is known: the FILE took 29.5s
while its other cases ran at normal speed, which fits one child killed at the 20-second bound rather
than a uniform slowdown. That run's output was not kept, the miss has never been reproduced, and
nothing says what made a deterministic stub answer wrong. Plain CPU contention did not reproduce it:
six runs under 36 busy-loop processes on an 18-core machine (load average 62) all passed, and moved
the `install <ref>` case from 1.30s to 1.48s — a failure to reproduce at one load level, not a cause
eliminated.

The change cuts the WAIT rather than the try count, so the retrying itself survives:
`WAITRON_SH_HEALTH_DELAY` (default 5) sits beside the try-count override the script already had, and
the suite's `run()` sets it to 0.05 for every case. **It reduces the exposure; it does not guarantee
anything.** The seat falsified the stronger claim by patching the stub's `ps` branch to `sleep 0.6` before
answering: 29 probes, then `ETIMEDOUT` at 20.003s. What the change buys is the sleeps — 175 seconds of them down to under two —
while the probes' own cost stays. Unset, the default is unchanged, re-measured on the edited script:
36 probes, 35 sleeps of five seconds, and an empty override falls back to five (`:-` substitutes for
empty as well as unset).

Two cases pin it, both proved by mutation, and they prove different things.
`retries while the container has no health verdict yet, then succeeds` asserts the install succeeds
AND that two probes were recorded; `gives up with the unhealthy message after the shipped number of
tries` asserts the probe count equals the number read out of the script. Pinning the try count to 1
fails both — which is how the first version of this test was caught asserting nothing about retrying,
since a give-up message arrives just as happily after one try. Only the SECOND case holds the spawn
bound: delete the delay default from `run()` and its child retries for ~175s and is killed, measured
at 20.17s with `ETIMEDOUT`, while the first case merely slows to about six seconds and still passes.
Neither sees the shipped five-second default, so `scripts/deploy-image-env.test.ts` pins that as text,
with the closing brace in the pattern — proven by mutating the script to `:-50` and `:-360` and
watching both fail, where the unanchored version had let them through.

`scripts/ci-workflow.test.mjs` paid for this first, on PRs #128 and #129: a cold CI runner with no
warm pnpm store ran its sequential `pnpm ls` spawns at **at least** ~3.3x their warm time (a floor,
derived from their crossing the 5s default, not a measurement of the cold run) and crossed the
default. The lesson did not travel — sibling suites carried the same shape until 2026-09-18:
`scripts/waitron-sh.test.mjs` (20s spawn timeout), `scripts/pre-push.test.mjs` (15s) and
`scripts/main-tag-guard.test.mjs` (30s).

What made waitron-sh the one that actually failed in the #407 incident (2026-09-18, the Vitest side)
was its margin. Its `install <ref>` case takes
~1.3s on an idle host and **4518ms** with the machine driven to load average 66 — CPU burners on
every core plus a loop writing and executing fresh small executables — which is under the old 5000ms
ceiling by under half a second. Nothing in that suite touches Docker: `docker` is a stub on `PATH`.

Raising the bound widens the tolerance; it does not make a suite unfailable. A review deliberately
built a case that ran 31708ms and it failed against the new 30000ms bound, correctly.

Guard: `scripts/spawn-timeout-budget.test.ts`, over `scripts/` ALONE. It reads each root guard
suite's own text for two numbers — the largest `timeout:` option the file declares, and the largest
per-test bound it sets, file-wide with `vi.setConfig({ testTimeout })` or on one case with
`it(name, fn, ms)` — and fails the suite when the bound cannot clear the wait. Every `timeout:`
option counts as a wait, not only `spawnSync`'s: `expect.poll` and `vi.waitFor` are bounded by the
same clock.

**Nothing under `packages/` or `apps/` is scanned, and that is a hole with no guard in it.** That
half was retired on 2026-09-22: `grep -rnE "timeout: *[0-9_]+" packages apps --include="*.test.ts"`
answered nowhere at all, so the half's two non-vacuity cases — which exist to
refuse a scan that has judged no file — went red having nothing left to judge, and were deleted with
the machinery that fed them. **The rule is unchanged under both roots**: a suite there whose test
outlasts its per-test timeout still fails healthy runs, and nothing automated will say so. If you are
writing one, two things the retired half used to work out for you: a file under `packages/` or
`apps/` almost never sets its own bound, so the number that governs it comes from the package's
`vitest.config.ts` (and a `testTimeout` sitting beside `projects` is INERT for a project that does not
set `extends: true`); and a browser project's default bound is 15s, not 5s — Vitest resolves
`testTimeout ??= browser.enabled ? 15e3 : 5e3`.

It is weaker than its name in three ways its own header states: it reads TEXT, so a timeout from an
env var or built in a helper is invisible; it
works per FILE, taking the largest bound anywhere; and it compares that bound against the largest
SINGLE wait, which the paragraph above shows is necessary and not sufficient. It also cannot tell
code from strings, so a number inside a fixture string counts as though it were code — the guard is
its own example, since `budgets()` run over it reports numbers taken from its own test fixtures while
the suite performs no wait at all.

The one design choice worth knowing before trusting it in a gate: **a bound it cannot evaluate makes
it decline to judge the file, not accuse it.** A guard that fails a correct file stops every push, so
where precise reading fails — a bound written as an expression, a per-case bound past a regex literal
or on a template-table `it.each`, a number after some other callback — it goes quiet instead
(`scripts/ci-workflow.test.mjs` and `scripts/migration-upgrade.test.ts` among them,
`docs/backlog.md`). That is
a deliberate hole, and its detector block has a case for each of those shapes recording the decline,
alongside cases for what it does read and what it is blind to.

**`scripts/spawn-timeout-budget.test.ts` does not cover a `spawnSync` timeout clearing the CHILD's
own worst case, retry loops included** (the previous section) — it reads a `scripts/` suite's own
declared waits, never the child's, so nothing guards that rule in general.

## A `spawnSync` timeout kills only the process it started.

When `spawnSync`'s `timeout` fires it signals the child it started, and nothing below it. The
script's own children keep running with no parent, and any of them that writes into a directory
the next test reads changes that test's result. `scripts/ci-workflow.test.mjs` ran its jobs-API
script as `bash -c 'bash -e -c "$VERDICT_SCRIPT" 2>&1'`, and every case shared one stub directory
whose `count` file says how many times the `gh` stand-in ran. Measured 2026-10-16 (Node v26.11.1,
macOS) with a probe that killed the default-window case after 300 ms or 1,200 ms and then ran the
case that expects one `gh` call: in two of four runs the inner `bash -e` was still alive after the
kill, and that case read `count` 2 in one of them and 1 in the other, with the file reading 2 a
second later. That is the "expected 2 to be 1" lane G's push failed on, after two cases were
killed under load.

`exec` in the wrapper makes the kill land on the script's own shell, and that is not enough: the
script calls `gh` and `jq` inside `$(…)`, and the subshell running one outlives the kill. Killed
100 ms in, 40 times with `exec` and 40 without, the stand-in's `count` grew after the kill in every
run both ways (A751's plan review). So each run now keeps its own state directory, passed to the
stubs as `STUB_DIR`, while the stub executables are still built once per file (next section). The
case "keeps a killed run's leftover call out of the next run's count" starts a run whose `gh` call
waits for a `release` file, kills the run with SIGTERM once that call has started, runs the next
run, then releases the leftover call and waits for it to finish. It checks both that the next run's
count is still 1 and that the killed run's own directory received the leftover call; with every run
sharing one directory again it failed with `expected 2 to be 1`.

## Build a suite's executable stubs ONCE per file, not once per test.

Executing a FRESHLY WRITTEN file is expensive on macOS and free on Linux, and that asymmetry decides
who benefits from this.

The same probe — six distinct fresh executables, first run then re-run, so the control rules out a
one-off warm-up — measured:

| | first execution | re-execution |
| --- | --- | --- |
| macOS, idle | ~120ms | ~12ms |
| macOS, loaded | 503–842ms | 3–4ms |
| Linux (container) | 0.2–0.6ms | 0.2–0.3ms |

So on macOS the penalty is real, per file, and swings by an order of magnitude with load; on Linux
there is no penalty to speak of. The cause looks like macOS's first-execution check of a new
executable, but that is the likely explanation rather than something these runs establish — no
`spctl` or `syspolicyd` observation was taken.

**What that means for where the time is saved:** the pre-push hook runs on a developer's machine, so
a macOS developer gets the whole win on every push. CI runs on Linux, where these suites were never
slow for this reason and will not get measurably faster. Worth knowing before reaching for the same
rewrite to speed up a CI job.

A suite that writes a fresh set of stub executables inside a per-test helper pays that per test, and
it is easy to pay it without noticing, because each stub is tiny and the helper looks cheap. Measured
on this host:

| suite | stubs per case | before | after |
| ----- | -------------- | ------ | ----- |
| `scripts/waitron-sh.test.mjs` | 5–6 | ~11.5s | ~2.1s (~4.75s since the two shipped-try-count cases landed on 2026-09-18 — re-measured three times after them) |
| `scripts/main-tag-guard.test.mjs` | 2 | ~3.3s | ~0.55s |
| the whole root Vitest project | — | ~21.7s | ~8.0s |

The rewrite is the same in both: build the stub directory at MODULE scope, and move whatever each
case varies — the health string, a failure flag, the stdout a fake `docker` should print — into
environment variables the stub reads at run time, instead of interpolating them into the stub's body.
Two things come free with it. A value containing a quote stops being a hazard, where interpolating
into a single-quoted shell string could break the stub; and the per-case state shrinks to a temporary
directory, which costs a `mkdir` rather than an exec.

**It does not pay off everywhere, so measure before rewriting.** The cost only matters when the
stubs are a large share of the suite's runtime. `scripts/pre-push.test.mjs` writes one stub per case
but each of its fixtures also runs real `git` commands, and reusing the stub there
measured 10.59s against 12.61s — inside the noise of `git` itself. `scripts/reap-testcontainers.test.mjs`
writes stubs in a single case out of seventeen, so "once per file" and "once per test" are the same
thing. Both were left alone deliberately.

When a suite's stubs go shared, prove the knobs still reach them rather than trusting a green run: a
value that no longer arrives usually leaves the stub taking its default, which is exactly the shape
that passes. Neutralise each variable in turn and confirm the cases that depend on it fail — done
for both suites above, every variable accounted for.

## `TESTCONTAINERS_RYUK_DISABLED=true` is required locally, for the `bench/` rigs.

`bench/sqlite-failover` opens a MinIO container through `startStore`
(`bench/sqlite-failover/src/store.ts`). The earlier PGlite comparison is retired; its source is
[archived](../research/2026-07-20-pglite-throughput-source.ts.txt). Ryuk hangs on this machine, so it has to be off; with it off
an interrupted run leaks, which is the next section.

No test suite under `packages/` or `apps/` starts a container; the rigs under `bench/` do, so a
package suite that seems to hang is not waiting on Docker.

**A recurrent stall needs a retained log and a snapshot of whatever it was waiting on.** Locate the
stalled operation before assigning its cause to resource contention.

## With Ryuk off, INTERRUPTED runs leak containers

The bloat (once: 173 volumes, 23 GB) starved the `freePort` race in `apps/server`'s boot and
end-to-end suites, while an isolated re-run passed and proved nothing. Run `pnpm reap` when that
bites. The command (`scripts/reap-testcontainers.mjs`) removes containers labelled
`com.waitron.reapable` — stamped by `startStore` in `bench/sqlite-failover/src/store.ts`, which
nothing pins, and NOT by the retired PGlite comparison, whose containers `pnpm reap` cannot identify — AND older than 2 h —
so another repo's or a live watch-mode container survives — with their anon volumes. It never
touches images and there is no blanket `docker volume prune` (it would reach other projects and the
named dev volumes). `docker volume inspect` before any manual `rm`. Once a leaked container is gone
its anon VOLUME is orphaned (no `com.waitron.reapable` label to find it by), so `pnpm reap` cannot
reclaim it — a dangling-anon prune would reach the HA repos' testcontainers on this machine, so
those stay a clean-exit-plus-manual-targeted sweep.

## An interrupted run also ORPHANS its vitest workers, and `pnpm reap` sweeps these too.

A hard interrupt (an Esc, a killed parent, a timeout signal) can take the orchestrator while its
workers reparent to launchd (ppid 1) and spin at ~100% CPU indefinitely — SIGTERM did not stop them,
`kill -9` did (cost: four burned the fan for hours on 2026-09-07). The sweep is scoped by ppid 1 AND
the shape vitest leaves in the `ps` command column, NOT a bare `vitest` word anywhere in the line —
that broader match killed a real orphan whose argv only held a `vitest` log path (run-it review).

Vitest 5.1.2 also starts a `vitest-watchdog` process, which kills the workers when the main process
dies. On 25 December 2026, in a plain Node project, stopping a run with a spinning worker by TERM,
INT and KILL, once each, left no child after three seconds. With the watchdog killed first, the
worker was orphaned at 96% CPU. Browser mode was not tried.

There are TWO such shapes: Vitest 3 set a process title, and Vitest 4 and 5 workers do not.
`scripts/reap-testcontainers.mjs` recognises both, and not the watchdog. Vitest 3 set a process TITLE — `node (vitest)` for
the orchestrator, `node (vitest N)` for a tinypool worker — and the parens are the marker, because a
parenthesised `(vitest` is vanishingly unlikely in an ordinary path or flag (`process.title = ` at `vitest@3.2.7`'s
`dist/chunks/utils.XdZDrNZV.js:31` and `cac.BfaZ95xE.js:1410`). Vitest 4 sets no title at all and
spawns its own workers, so a worker appears as its entrypoint path
`…/node_modules/vitest/dist/workers/<pool>.js` and the orchestrator as `…/vitest/vitest.mjs`; there
is no `process.title` anywhere in `vitest@4.1.11`'s `dist/`. Measured 2026-09-19 on
`packages/identity`, one version each: 3.2.7 showed `node (vitest)` and `node (vitest 1)`, 4.1.11
showed no `(vitest` at any sample and a worker running `…/vitest/dist/workers/forks.js`.

**A browser-mode run's test Chromium goes with its vitest process, so `pnpm reap` clears it without a
rule of its own.** Measured 2026-10-08 on `packages/ui`, vitest 4.1.11, Playwright's
`chromium_headless_shell-1243` on macOS, each time with the processes the run started recorded by id
beforehand. (1) `kill -9` on the vitest process: all 15 `chrome-headless-shell` processes (the browser
was vitest's direct child, the renderers, GPU and network processes the browser's) were gone 5 s
later. (2) `kill -9` on the `pnpm --filter @waitron/ui test` above it: vitest was left with ppid 1
and still held its 15 browser processes; `pnpm reap` reported `killed 1 orphaned vitest worker(s)`,
and 5 s later none of the 16 (vitest and its browser) was running. (3) `kill -9` on the browser's main process: every
renderer and the vitest process had exited 5 s later. No run left a test browser with ppid 1, so
the sweep has no browser rule (A426). A failing case would have shown a `…/ms-playwright/…/chrome-headless-shell`
row with ppid 1 after the kill. Never kill a browser by name to clean up: `ms-playwright` also holds
the Playwright MCP's `mcp-chrome-*` profiles, an interactive browser.

## A real unreachable bucket on Linux, already streaming

On 16 November 2026, a disposable `node:26-slim` container in Docker Desktop's aarch64 Linux VM
ran the production stream supervisor with Litestream 0.5.18 and versitygw 1.8.0. The bucket's
container was disconnected from its private Docker network for 201.471 seconds, then reconnected
at the same numeric IP. A separately recorded host watchdog bounded the disconnection. Healthy
listings before and after, a failed fetch while disconnected, and Litestream's “no route to host”
output distinguish this from a frozen server or a DNS failure.

With a 16 MiB test limit and synthetic 4 KiB inserts paced by 20 ms waits:

| Observation | Measured result |
| --- | --- |
| Inserts acknowledged during the outage | 7,758 |
| Peak sampled side file | 4,589,712 bytes |
| Sampled side-file salt changes | 22 |
| Local level-0 bytes before / after the outage | 424,411 / 34,284,269 |
| Natural child exits / restarts / pauses | 0 / 0 / 0 |
| Restored rows, every column compared | 7,958 |
| Restored integrity check | `ok` |

No pause was forced. These are synthetic inserts, not sale times or venue rates. Starting during
an outage, other network failure modes, physical box storage and a bound on local level-0 growth
remain unmeasured. (18 November 2026: a start, and a restart of Litestream, during an outage are
[measured below](#a-start-or-a-restart-of-litestream-during-an-outage-on-linux).) The first attempt's wrapper rejected SQLite's null-prototype integrity row
against a plain object; an independent Linux read matched all 7,965 rows and the `ok` field.
After correcting that assertion, the complete fresh run above passed.

The local command was `python3 ~/waitron-campaign-i/receipts/bucket-copy-stops-20261116/linux-orchestrate.py`.
That disposable probe bundles the production supervisor and restore helper, and imports
`readSideFile`/`framesUnderHeader` from `apps/server/src/testing/stream-pause-diagnostics.ts`.
Its source, watchdog pid, raw process output, samples and `linux-summary.json` are local receipts
under that folder. The probe removes its containers and private network; its owned runtime is
discarded after validation.

### Local level-0 growth at a stated counter-sale rate, 16 November 2026

A separate run on source `0bde6fa48ec24395b7059be9bba315c6adb7b13d` used the production
supervisor and the bench venue's real in-process `/api/sales` route. Docker Desktop ran
Linux/aarch64, Node 26.13.1, Litestream 0.5.18 and versitygw 1.8.0. Each cash sale had four
items, paced at one sale every five seconds. That is an assumed busy-counter load of 720 sales
an hour, not an observed venue rate. Background filing and printer completion were not run.
The bucket was disconnected from its private network and restored at the same numeric IP.
A failed fetch during disconnection and a successful bucket listing afterwards checked both directions.

| Observation | Measured result |
| --- | --- |
| Outage sampling interval | 900.018 seconds |
| Successful sales during that interval | 180 |
| Local level-0 bytes before / after | 770,848 / 43,275,770 |
| Local growth | 42,504,922 bytes |
| Peak sampled side file | 4,556,752 bytes |
| Natural child exits / pauses during the outage | 0 / 0 |

Projecting the average growth at that uninterrupted workload gives 4.08 GB over 24 hours;
the last five minutes alone project to 5.23 GB. A 12-hour busy service projects to 2.04–2.62 GB.
These are estimates from the sample, not a full-day result or an upper bound: the later rate
was higher, and physical storage, DNS and other venue duties remain unqualified.

The 180-second catch-up wait after reconnection **failed**. Litestream's retained output
shows a five-minute retry delay extending past that wait. The probe then stopped the supervisor
normally. A separate restore, without starting another replicate child, matched every column
across 206 tables and 7,268 rows, including all 186 sales (three before, 180 during, three after
the outage), and reported `integrity_check: ok`. This verifies the copy after that stop;
it does not establish uninterrupted catch-up within three minutes.

Source, samples, child output, the failed wait and the independent restore result are retained
locally under `~/waitron-campaign-j/receipts/level0-growth-bound-20261116/`. The owned runtime,
containers and private networks were removed. No size warning or limit was implemented in this run.


## A start, or a restart of Litestream, during an outage on Linux

On 18 November 2026, on source `f70a09fc09`, five runs in Docker Desktop's aarch64 Linux VM each
ran the production stream supervisor (`StreamSupervisor`, `packages/stream/src/supervisor.ts`) in
a disposable `node:26-slim` container (Node 26.13.1) with Litestream 0.5.18, against versitygw
1.8.0 in a second container on a private Docker network. The database was on the container's own
filesystem. Each run wrote synthetic 4 KiB rows paced by 20 ms waits through an outage of about
200 seconds, under a 16 MiB test limit on the side file (a box's is 256 MiB,
`DEFAULT_WAL_LIMIT_BYTES`). It then ended the outage, wrote 100 more rows, waited for the
supervisor to report `streaming` with nothing waiting, stopped it, restored the generation and
compared every row and column with the source.

Three runs started the supervisor with the bucket already out of reach:

| The bucket when the supervisor started | Container frozen (`docker pause`) | Disconnected from the network | Its name not resolving |
| --- | --- | --- | --- |
| What a plain `fetch` of the bucket met first | no answer in 3 s | `EHOSTUNREACH` | `ENOTFOUND` |
| Litestream started during the outage | 0 | 0 | 0 |
| Supervisor state sampled during the outage | `off` at the first sample, then `opening` | `off` at the first sample, then `opening` | `off` at the first sample, then `opening` |
| `stream.open_failed` lines during the outage | 1 | 5 | 7 |
| Peak sampled side file during the outage | 4,128,272 bytes | 4,128,272 bytes | 4,128,272 bytes |
| Rows acknowledged during the outage | 8,528 | 8,286 | 8,311 |
| From the outage's end to `streaming` | 2.1 s | 2.1 s | 12.5 s |
| Restored rows, every column compared | 8,728 | 8,486 | 8,511 |
| Restored integrity check | `ok` | `ok` | `ok` |

Two runs reached `streaming` first, began the outage, then killed Litestream with SIGKILL. The
supervisor started it again one second later, into the outage:

| The bucket when Litestream was started again | Container frozen | Disconnected from the network |
| --- | --- | --- |
| What the restarted Litestream printed about the bucket | nothing while it ran; `shutdown timed out after 4.5s: context deadline exceeded` when the supervisor stopped it | nothing while it ran; when stopped, a `sync error` from `check database behind replica` ending `connect: no route to host` |
| Litestream starts during the outage | 1 | 1 |
| Peak sampled side file | 33,619,232 bytes | 30,809,392 bytes |
| `stream.paused` lines (`side_file_limit`) | 1, 56 s after that start, at 31,608,672 bytes | 1, 56 s after that start, at 31,542,752 bytes |
| Sampled side file while paused | 33,619,232 bytes 4 s after the pause, 2,187,752 at 9 s, then 4,120,032 to 4,132,392 | 811,672 bytes 4 s after the pause, 3,621,512 at 9 s, then 4,120,032 to 4,128,272 |
| Rows acknowledged during the outage | 8,483 | 8,510 |
| From the outage's end to `streaming` | 19.9 s | `stream.resumed` was logged as the network was reconnected |
| Restored rows, every column compared | 8,683 | 8,710 |
| Restored integrity check | `ok` | `ok` |

In the three start runs no Litestream ran while the bucket was out of reach: the supervisor asks
the bucket before it starts one (`#open`). In the two restart runs the side file grew for as long
as the restarted Litestream ran, and passed the test limit before the supervisor's next reading of
it paused the stream; the supervisor reads the side file once a minute while streaming
(`TICK_MS`). Every log line an unreachable bucket caused (`stream.open_failed`,
`stream.prune_failed`, `stream.pause_check_failed`) carried `errorCode`
`backup.stream_request_failed` with no `status` or `errorName`.

These are synthetic inserts in Docker's VM, not sale times, a venue's rate or a physical box's
disk, and the outages were made by Docker, not by a venue's line. The 256 MiB limit was not
reached or tried, and no run restarted Litestream while the bucket's name did not resolve. The
name-lookup run reached its bucket by name over HTTPS, under a certificate made for the run, and
the other four by a private numeric address over plain HTTP: a first name-lookup run over plain
HTTP could not stream once the name resolved, because Litestream 0.5.18 refuses an encryption key
sent over plain HTTP to a named host (`s3: sse-customer-key requires HTTPS endpoint`).

The times to `streaming` depend on where the supervisor's retry stood when the outage ended. By
the logs' times, in the frozen and disconnected start runs the next attempt had begun before the
outage ended; failed attempts were about 39 seconds apart in the disconnected start run and 30 in
the name-lookup run. A paused stream asks the bucket once a minute (`TICK_MS`): the frozen restart
run's question at 14:56:35 UTC failed and its next one, a minute later, resumed the stream.

An earlier attempt at the disconnected and name-lookup start runs is discarded. Its disconnected
run's `fetch` met `ECONNREFUSED`, not an unreachable address, and Docker refused to reconnect
either bucket (`Address already in use`); that fits Docker having given the writer's container the
bucket's freed address, which no receipt records. The runs above gave the bucket and the writer
fixed, separate addresses.

The probe, each run's raw output and samples, and the result files are local receipts under
`~/waitron-campaign-b/receipts/bucket-copy-limits-20261118/`; the command was
`python3 orchestrate.py <run> <tools folder>` there. The saved scripts are their last version:
the frozen start run and both restart runs ran before the fixed addresses, the 10-second `fetch`
and the HTTPS bucket were added. The containers, networks and runtime folders were removed.

### The bucket's refusals as the production store reports them, 18 November 2026

A log line of the stream takes its `status` and `errorName` from one place, the
`backup.stream_request_failed` error the store threw (`failureFields`,
`packages/stream/src/supervisor.ts`). This run shows what the store throws; that a log line then
carries it was shown by reading and by the supervisor's tests with injected errors, except Amazon
S3's 403 to the pause check, logged on 14 October 2026 with `AccessDenied`
([receipts](../receipts/a538/README.md)). `createS3ObjectStore` was run from macOS against versitygw
1.8.0 on loopback, and against Amazon S3 in `eu-west-1` with a made-up access key and a made-up
bucket name:

| Server | Request | Status | Name on the error |
| --- | --- | --- | --- |
| versitygw | list or write with a wrong secret | 403 | `SignatureDoesNotMatch` |
| versitygw | list with an unknown access key | 404 | `other` |
| versitygw | list, read, write, delete, or delete several, in a missing bucket | 404 | `NoSuchBucket` |
| versitygw | write to a key of 1,100 characters | 400 | `KeyTooLongError` |
| versitygw | create-only write over an existing object; write expecting another version | none | none: `backup.stream_precondition_failed` |
| Amazon S3 | list, write or read with the made-up key | 403 | `InvalidAccessKeyId` |

Two controls answered without an error: a listing with the right key, and a read of a missing
object (null). versitygw 1.8.0's `s3err/s3err.go` defines 75 distinct error codes; 42 are on the
list a log line may carry (`packages/stream/src/bucket-error-names.ts`), and the other 33 are
logged as `other`. Other providers, and Amazon's refusals to a real account's key, were not run.
Measured on 14 November 2026 with versitygw 1.8.0 and carried here from the backlog: starting the
supervisor against a missing bucket reported `stream.bucket_unusable` with reason `write_failed`,
without starting replication.
The script and its output are `error-names.mts` and `error-names.log` in the same receipts folder.

## The stream loop test skips locally without its two binaries, and a skip reads as a pass

`apps/server/src/stream-loop.e2e.test.ts` runs slice 2 end to end with the real pinned Litestream
and a real S3-compatible server started as a plain child process, because no package suite starts a
container. Box A streams to the bucket and dies. Box B is rebuilt with the bucket credentials and master key, sells under a
fresh installation number, opens a generation of its own and moves the pointer; and a restore of B's
generation must equal B's database, every table but Litestream's own two
([conventions-data.md](conventions-data.md), the last section). Then B adds a spare, box C
(`apps/server/src/testing/stream-loop-spare.ts`): C's join is refused while B streams to the
bucket, B stops streaming, C joins and takes its first copy with nothing fiscal written, and B's
start check counts C. On the owner's Mac it takes about twelve seconds without the spare
(2026-09-25). Its timeout is the sum of its waits and budgets, for the reason the "per-test
timeout" section above gives; with the spare's phases that is about sixteen minutes, longer than
the `test-server-stream` job's ten-minute limit, so in CI the job's limit, not the test's, ends a
run that is slow or hung.

The loop itself lives in `apps/server/src/testing/stream-loop-scenario.ts`, so it can also run
against Amazon S3 by hand, without the frozen-server stage's timing check: see [aws-backup-rehearsal.md](aws-backup-rehearsal.md).

**Binaries.** `node scripts/setup-litestream.mjs && node scripts/setup-s3-test-server.mjs` installs
both under `.bin/` at the repository root. Each Litestream setup invocation downloads and verifies
the pinned archive, even with a matching binary installed; offline setup therefore fails.
`WAITRON_LITESTREAM_BIN` and `WAITRON_VERSITYGW_BIN` point
the test elsewhere. A missing binary, or one reporting another version, SKIPS the case locally, and
FAILS it when `CI=true` (GitHub Actions sets it on every job) or `WAITRON_REQUIRE_TEST_TOOLS=1`.
CI runs both tests in `test-server-stream`, the one job that installs both binaries, together
with the S3 test server's own suite, `apps/server/src/testing/s3-test-server.test.ts`, whose
cases that start versitygw skip and fail the same way; its other cases start a stub or Node in
versitygw's place and always run (`.github/workflows/ci.yml`; see
[ci-and-gates.md](ci-and-gates.md), "The stream loop and pause tests run in a job of their own").
The same job runs `apps/server/src/s3-rehearsal-scenarios.e2e.test.ts`, the Amazon S3 rehearsal's
scenarios against versitygw alone, and the rehearsal's send gate and interrupt suites,
`apps/server/src/aws-send-gate.e2e.test.ts` and `apps/server/src/aws-rehearsal-interrupt.e2e.test.ts`,
also against versitygw alone, and the spare's store suite, `apps/server/src/spare-store.test.ts`,
whose case that starts the real versitygw does the same, and so does the practice spare's takeover,
`apps/server/src/spare-practice-mark.e2e.test.ts`; each skips and fails the same way. The
two-box joining test, `apps/server/src/spare-join.e2e.test.ts`, needs both binaries, like the
stream loop test.

**A skipped run looks like a quiet pass.** Measured 2026-09-25 with Vitest 4.1.11 and
`WAITRON_LITESTREAM_BIN=/nonexistent`: `pnpm --filter @waitron/server exec vitest run
src/stream-loop.e2e.test.ts` printed `Tests  1 skipped (1)`, `Test Files  1 passed (1)` and exited 0,
with neither the `stream loop test SKIPPED: …` warning the file prints nor the skip note. The same
command with `--reporter=verbose` printed both, the note naming the missing binary and the install
command. With `CI=true` added it failed: `Error: stream loop test cannot run: litestream is not
runnable at /nonexistent`, exit 1. So after a local run of `apps/server`, look for the skip count
before taking the loop as tested.

**What the guard does not see.** The guard on CI installing both binaries is
`scripts/ci-workflow.test.mjs`, which reads `ci.yml` as TEXT, so the install commands left only in
a YAML comment, or in a step an `if:` switches off, pass it.

**The frozen-server stage.** Ten sales are timed with the S3 server up, then it is frozen with
`SIGSTOP` (every call hangs rather than being refused) and ten more are timed. The slowest frozen sale
must stay under the larger of one second and five times the slowest sale before the freeze. It never
drives the side file to its limit. Its sales use `recordFixtureSale`
(`apps/server/scripts/testing/sale.ts`) through the scenario's second store, opened with `exclusive: false` and its own write queue, rather than the server's route
and write queue. The fixture takes an open database and always selects preproduction; it reads no
venue path or deployment mode from the environment. The next test reaches the limit.

**The stream pause test.** `apps/server/src/stream-pause.e2e.test.ts` needs the same two binaries
and skips or fails without them the same way. Its steps live in
`apps/server/src/testing/stream-pause-scenario.ts`, which the test runs against versitygw and the
Amazon S3 rehearsal reuses ([aws-backup-rehearsal.md](aws-backup-rehearsal.md)); the test supplies
the bucket and how to freeze it. The scenario boots one streaming server with `startServer`'s
third argument, a test seam, setting the side-file limit to 16 MiB; a 1 MiB limit paused the stream
while its generation was still opening, from boot's own writes (measured 2026-09-26). One till
session has three sellers posting to `/api/working-orders/:id/payments` at once over the box's
TLS. At least ten sales with the bucket up set the bound, as in the frozen-server stage. The bucket is frozen (the
test stops versitygw with `SIGSTOP`), and a listing sent to it is checked to be still unanswered at the bound. Then the test
kills Litestream (`SIGKILL`, by the PID the supervisor records in
`<stateDir>/stream/litestream.pid`) and waits until the supervisor has started another and logged
`stream.litestream_exited`. The new Litestream takes its read transaction and then waits on the
frozen bucket in its start-up check (`init` in Litestream's `db.go`), so nothing can restart the side file and every sale grows it. A
Litestream left running keeps checkpointing locally without the bucket and restarts the side file
every second or so at CI's sale rate (below, "Why the fill used to time out"). Before the fill, the
test posts one sale at a time and, from a connection of its own, runs `pragma wal_checkpoint(passive)`
after each, for up to 10 seconds: a passive checkpoint stops at the oldest reader's snapshot, so two
in a row that stop short of the file's end at the same mark (`holdProven`,
`apps/server/src/testing/stream-pause-diagnostics.ts`) show a read transaction that outlived a sale.
The fill then records the side file's checkpoint sequence and salt before its first sale, and fails
at once, naming the cause, if they change at any point in it. It also logs when 2,000 frames are
under that header and expects to have seen it — SQLite's automatic checkpoint restarts a side file
no reader holds at about 1,000. The sellers post until the side file passes the limit,
stop, start again three seconds before the supervisor's next once-a-minute measurement, and post
until one of them sees the file folded back; at least ten more sales follow during the pause. While
filling, the sellers post nothing from the bound plus three seconds before a measurement until three
seconds after it: with the test held past a measurement between the fill and the restart, the stream
read `paused` before the sellers started again (measured 2026-09-26). Every frozen sale must beat
the bound, the stream must read `paused`, and each seller must have exactly one sale whose side-file
readings straddle the fold-back: the size measured before it was posted at or over the limit, the
size after its answer under it. Nothing else in the server's own code shrinks that file: the stream
host is `checkpointTruncate`'s only caller, and no `journal_size_limit` is set. Then the bucket is
let run: the stream must read `streaming` on the same generation, a sale from the pause must be in a
restore of that generation, and the server's log must hold exactly one `stream.paused`, at this
limit, followed by `stream.resumed`, and, from the kill on, one `stream.litestream_exited`, the kill's.

What it does not show: whether a straddling sale's own write waited in the write queue behind the
fold-back rather than landing before it — in each of two runs on 2026-09-26, one of the three
straddling sales was answered with the side file at 0 bytes, so its write had landed first — and how
long the fold-back of a 256 MiB file takes. The straddling-sale check does not guard the write queue
either: with `writes.exclusive(...)` in `checkpointTruncate` (`packages/store/src/index.ts`)
replaced by `Promise.resolve().then(...)`, the case still passed (70,258 ms, measured 2026-09-26).
Measured 2026-09-26 on the owner's Mac, with Vitest 4.1.11: 70,586 ms in all, most of it waiting for
the supervisor's measurement; the slowest sale 123 ms with the bucket up, 129 ms frozen before the
pause, 53 to 56 ms for the three straddling sales and 78 ms during the pause, against a bound of
1,000 ms; streaming again 253 ms after the bucket was let run. The fill's deadline was 30 seconds
until CI run 36210908359 (2026-09-26) found the side file at 15,697,232 bytes when it expired; it
is now 180 seconds, and the case's timeout, the sum of its waits and budgets, 546 seconds. Since
the fill starts against a restarted Litestream, it took 1,353 to 1,791 ms (125 to 161 sales) in
three runs on the owner's Mac, and 3,196 ms (89 sales) with an 80 ms wait added before each fill
sale, about CI's rate (2026-10-13). In two earlier runs of the same change with a 10 ms sampler
added, one of them with the 80 ms wait, the side file restarted after 1,035 to 1,038 frames each
time until the replacement held it. With `...seams.stream` deleted from `apps/server/src/boot.ts`,
so the default 256 MiB limit applied, a run on 2026-09-26 failed with `timed out
waiting for the fold-back: the stream reads {"state":"streaming",…}, the side file 27558712 bytes`.

**If the fill fails, read the progress samples first (A529).** The pause test logs
`stream pause sellers` at each seller phase's start and finish, every ten seconds while it runs,
and when a seller fails. You get the elapsed time, completed sales, summed request times, slowest
request, summed waits around the supervisor's measurement, file size and the first 32 bytes'
page size, checkpoint sequence and salt pair. `stream pause: a reader holds the side file` lists
the checkpoint probes, `stream pause: the side file at the fill's start` records the header the
fill checks against, and `stream pause: the side file is held` is logged when 2,000 frames are
under it. The sums cover three concurrent sellers, so they can exceed elapsed time. On failure,
`stream pause failure context` also keeps the last twenty stream events and the synthetic S3
server's log before teardown resumes that server. An unreadable context does not replace the
original failure.

These are observations, not a consistent database snapshot: Litestream can change the file between
its size and header reads. The helper opens the file read-only and checks its header length, magic
and version; it does not check the header checksum, and `framesUnderHeader` counts the frames
carrying the header's salt by a binary search, assuming they run unbroken from the first frame, and
checks no frame's checksum. A changed salt pair at the same file
size is evidence to investigate reuse, not evidence about which process caused it.

**Why the fill used to time out (A549).** It filled the side file with Litestream still running
against the frozen bucket. Litestream 0.5.17 checks the file once a second and checkpoints once it
holds 1,000 pages (`db.go`, `DefaultMonitorInterval` and `DefaultMinCheckpointPageN`) whether or
not the bucket answers, so the side file kept restarting and its size recorded only the most
written between two restarts. In main runs `38288894550` (failed, 3,820 sales in 180.7 s) and
`38342266111` (passed at 51.3 s) the checkpoint sequence rose 6 to 10 every 10 s in both; the pass
came from one longer gap. A514's run `38203241435` ended in the same shape (3,897 sales,
15,499,472 bytes) before header samples existed. On the owner's Mac with an 80 ms wait before each fill sale and the fill's deadline cut to 60 s
(2026-10-13): the fill timed
out at 9,776,792 bytes with the sequence rising 1 to 54; with Litestream's checkpoints switched off
it passed with the sequence fixed at 1; with Litestream killed after the freeze it passed twice,
the sequence fixed from shortly after its replacement started. With the held-file check added and
no kill, the same run failed 1.5 s into the fill: `the side file was restarted during the fill:
something is still checkpointing`. That check began only at 2,000 frames under one header. On
2026-10-14 (A589) it was moved to the fill's first sale: with no kill and a 400 ms wait before each
fill sale, the side file restarted after 1,327 frames, 3,745 ms into the fill, and the test failed
there with that message; the same change against the earlier check timed out after 181.7 s
(`timed out waiting for the side file to reach the limit`, 1,098 sales, checkpoint sequence 57),
never having seen 2,000 frames under one header. Healthy runs of the new check, with no added wait,
passed four times on the owner's Mac; in each, the first three or four probes copied the whole
file back and the next two stopped at mark 0.

| Source | Source wording | What the diagnostic reads |
| --- | --- | --- |
| [SQLite WAL format](https://www.sqlite.org/fileformat.html#wal_file_format) | "The WAL header is 32 bytes in size"; "Checkpoint sequence number" | Big-endian page size at byte 8, checkpoint sequence at byte 12, and the salt pair at bytes 16–23. The same source's WAL Reset section describes salt changes and optional truncation. |
| [SQLite WAL](https://www.sqlite.org/wal.html), "Checkpointing"; [`sqlite3_wal_checkpoint_v2`](https://www.sqlite.org/c3ref/wal_checkpoint_v2.html) | "the checkpoint must stop when it reaches a page in the WAL that is past the end mark of any current reader"; PASSIVE: "Checkpoint as many frames as possible without waiting for any database readers or writers to finish" | `pragma wal_checkpoint(passive)`'s `checkpointed` column as the point where the probe stopped (`holdProven`). |

**In CI their temporary files are in memory.** `test-server-stream` runs the loop and pause tests,
the S3 rehearsal scenarios, the rehearsal's send gate and interrupt suites and the S3 test server's
own suite with `TMPDIR=/dev/shm`, pinned by
`scripts/ci-workflow.test.mjs`, which reads `ci.yml` as text. It is the CI step's environment, not
`scratchParent()`, so a local run still uses the system temporary directory. The loop and pause
tests each make their scratch directory under `tmpdir()`, and that directory holds the server's
database, Litestream's files and versitygw's bucket, so all of them move; the S3 test server's suite
keeps its scratch and its stub programs under `tmpdir()` too, and the scenarios their versitygw
bucket, and the send gate and interrupt suites their versitygw bucket and, for the interrupt suite,
each run's receipts and scratch. Main run 36559470238 (2026-09-29)
failed with the slowest frozen sale at 1,228 ms. A probe with per-sale timing reproduced it on one
runner of 20 (run 36574315468, a sale of 1,262 ms, in the fill stage): that sale's commit took 1,017
ms. The next write waited 1,029 ms to begin, which A130 inferred was Litestream's
own checkpoint (A133 later measured such checkpoints holding a write up: see
[A sale can wait behind Litestream's own checkpoint](#a-sale-can-wait-behind-litestreams-own-checkpoint)),
and Linux's pressure counters showed every process stalled on the disk for 1,094 ms of that sale. The write queue wait was 0 ms and nothing waited on the
bucket. `node:sqlite` commits synchronously on the main thread of the process the test runs the
server in, so while a commit stalls no other request is served. With the stream switched off, sales
still reached 790 ms on slow-disk runners. With `TMPDIR=/dev/shm`, 58 runs across 20 runners
passed, and the slowest frozen sale was 104 ms (run 36575480881). So in CI no timed sale includes
a commit waiting on the runner's disk. What it gave up, in CI only, is timing sales against a real
disk, and with it any view there of how long a sale waits behind a Litestream checkpoint on a slow
disk (A130); its assertions are unchanged. How much of `/dev/shm` the job's tests
use was not measured; the 58 runs passed with it. On one `ubuntu-latest` runner of
`test-venue-service` in A527's probe (run 38189152637), `/dev/shm` was 7,995 MB.

**A bucket question the pause is waiting on.** While paused, the supervisor asks the bucket for a
listing and resumes once one is answered (`#bucketAnswers`, `packages/stream/src/supervisor.ts`).
A server frozen with `SIGSTOP` answers the pending listing once it gets `SIGCONT`, as the pause test
shows. A server that takes the connection and never replies is different. Measured 2026-09-26 with
`@smithy/node-http-handler` 4.12.1, before the S3 store had a limit of its own: a listing sent to a
TCP server that accepts and never writes was still pending after 20,000 ms, and the control, a
server that closes each connection at once, was refused in 259 ms. So each question gives up after
`READ_DEADLINE_MS` (five minutes), logs `stream.pause_check_failed` with `errorCode: "timeout"`, and
the pause asks again on its next tick; the supervisor case "asks the bucket again when a question
during the pause goes unanswered, logs it, and resumes once one is answered" fails with the deadline
taken out of the race (re-run by A44). Since A44 the store also gives a request up when it
has had no reply 30 seconds after it started (`BUCKET_IDLE_MS`,
`packages/stream/src/s3-client.ts`), though not an answer whose body stalls after headers that
arrived within its first three seconds; with that default, a listing to such a server failed after
90,116 ms, three attempts. Against a server that never replies the pause therefore ends each
question as a refusal, before the deadline. Since A51 a refused question is logged once per pause,
`stream.pause_check_failed` with the refusal's code — for that server `backup.stream_request_failed`,
the code the store's "a bucket that stops answering" cases in `packages/stream/src/s3-store.test.ts`
assert for a listing — and a refusal that arrives after the deadline or a stop is not logged. The
supervisor case "logs a question during the pause the bucket refuses once per pause, with its code"
fails with the log line, the once-per-pause check, or the record shared across the pause taken out.
Since A538 one check, `!asking.aborted`, decides whether a refusal is logged, where `asking` joins
the run's signal and the question's own deadline. Three cases were run against changed copies of
that check: "logs nothing more for a question during the pause that is refused after its deadline",
"logs nothing for a question during the pause that is refused while the run is stopping" and "logs
nothing for a question during the pause that is refused after the run was stopped". With the check
reading only the deadline's signal, "while the run is stopping" failed and the other two passed;
reading only the run's signal, "after its deadline" failed and the other two passed; with the check
taken out, all three failed. With `asking` itself built from the deadline's signal alone, "after
the run was stopped" and "while the run is stopping" failed; from the run's signal alone, "after
its deadline" failed; from neither, all three failed.
Since A57 that line, like the supervisor's other lines for a failed bucket request, also
carries the bucket's HTTP `status` when the bucket answered the refusal (the store's case "a
refused listing is a request failure" in `packages/stream/src/s3-store.test.ts` has a listing
answered 403 carry `status: 403`), and only the code when no answer arrived; the cases under "a
refusal the bucket answered is logged with its HTTP status" in
`packages/stream/src/supervisor.test.ts` that expect a status, with the "generation housekeeping"
case "logs a prune the bucket refuses, and streams on", each fail with their own line's status taken
out, and that block's no-answer and not-a-number cases fail with the number check taken out. Since
A60 such a line also carries `errorName`: the bucket's error name when it is on the fixed list in
`packages/stream/src/bucket-error-names.ts`, and `other` when it is not, never the bucket's own text.
The cases under "a refusal the bucket answered names its error, from a fixed list only" fail with
the list check taken out (the unlisted names), with a listed name taken off the list (that name's
case), and with the field taken off the line; a name `s3-store.ts` gives an answer it refused
through `answerRefused` is typed against the list, so a new one missing from it fails the typecheck
(TS2345); `requestFailed` still takes any string, so a refusal written with it type-checks, and since
A62 it stores a name that is not on the list as `other` in the error's params (the cases under
"the bucket's own error name" in `packages/stream/src/s3-store.test.ts`, at statuses 403 and 200);
the log line's check runs again over that.

**Why versitygw 1.8.0.** Five candidates were weighed on 2026-09-23. Four were run with the same
probe: a write "only if absent" over an existing key, a write "only if unchanged" with a stale ETag,
and twenty parallel create-only writes (taken while drafting slice 2's Task 10, which landed as
#652). versitygw, SeaweedFS 4.47 and MinIO's last binary release refused both
conditional writes with 412 and let one writer of twenty win. rclone `serve s3` overwrote the object
both times. The fifth, Garage, was ruled out by reading, not run: it does not support the
conditional write; its issue #1052 is open, and a maintainer wrote that "adding this to Garage is
not possible with our weak-consistency replication model". versitygw was preferred because it
answers `If-Match` on a missing key with 404 as AWS documents (SeaweedFS answers 412), it is one
process on one port, and its release publishes SHA-256 checksums (SeaweedFS publishes MD5). MinIO's
repository is archived and its community binaries are no longer published.

**The S3 test server knows its own server.** `startS3TestServer` draws its port with `freePort()`,
which releases it before versitygw binds it, so another process can take it first. versitygw 1.8.0 prints its "listening on" banner BEFORE it binds, and on a taken port
then prints `bind: address already in use` and exits 1 (run by hand 2026-09-30, on macOS and in
`node:24-slim`). Until 2026-09-30 the harness called a server ready once its port accepted a
connection, and every server shared one set of credentials, so a start whose port the other test's
server had taken came up talking to that server; its own `pause()` then did nothing, because its
process had exited. That is what the pause test's bucket control failing once on `main` looks like
(run 36619928071; `docs/backlog.md`, C88). Now each server has credentials of its own and is ready
only once a listing signed with them is answered; a server that exits on a taken port is started
again on a fresh one, up to five ports within the one `READY_TIMEOUT_MS`, each readiness probe cut
to the time left in it; and `pause()` and `resume()` throw, with the server's log, once its process
has exited. In `apps/server/src/testing/s3-test-server.test.ts`, two cases force a second server
onto the first one's port through a mocked `freePort()` and fail without each server's own
credentials or without the retry; one fails when `pause()` is silent on an exited server; three run
a stub in versitygw's place and fail when the deadline is reset per port, when a bind error written
after the process exited is missed, or when a probe may run past the deadline; and one checks that a
server exiting for another reason is not started again.

**It runs with `--sidecar`** (`apps/server/src/testing/s3-test-server.ts`), which keeps object
metadata in a plain directory instead of extended attributes, so it does not depend on what the
temporary filesystem supports. Litestream 0.5.17 replicated to it and restored from it in both modes
on darwin/arm64 (the same notes). Its first Linux run was #652's CI on 2026-09-25 (run
36173603563), where the loop test passed in 15,989 ms.

**If the conditional-write probe fails**, which is the case's first assertion and prints the probe's
reason and the server's log, suspect the server before the product. Check `.bin/versitygw
--version`. The recorded fallback is SeaweedFS 4.47, whose run passed the same probe; weigh its
MD5-only checksums, eleven listening ports and three-second stop before swapping.

**An interrupted run can leave either binary running.** `pnpm reap` kills a parentless process whose
command starts with a Waitron checkout's `.bin/litestream` or `.bin/versitygw`
(`scripts/reap-testcontainers.mjs`, `isTestBinaryProcess`).

## The stream tests' CI job gives loopback a normal network's packet size

`test-server-stream` runs `sudo ip link set dev lo mtu 1500` before the stream loop and pause
tests, in CI only, pinned by `scripts/ci-workflow.test.mjs`, which reads `ci.yml` as text and never
reads a step's `if:`, so a step an `if:` switches off still passes it. A local run keeps the machine's own loopback.

Why: the pause test's last restore failed twice in CI with `backup.stream_restore_failed`, about
31 s after the stream resumed (runs 37042034082 and 37690377712); the second run's log recorded
`abandoned=true` and empty output. A387 (2026-10-08) reproduced it on GitHub's `ubuntu-latest` (kernel
6.17.0-1022-azure, x86_64, loopback MTU 65536) with Litestream 0.5.17 and versitygw 1.8.0:

- CI's stream shard, looped 173 times, hung once (scratch run 37700080755). The stopped restore's
  goroutine dump had its page merge waiting inside one backup file's download. That connection had
  received nothing for 12 s and had nothing queued to read, and no versitygw goroutine was still
  serving it.
- A harness that repeats only the moment of failure (Litestream restarting after a frozen-bucket
  fill and a fold-back, uploading its backlog while restores run back to back) hung in all six
  jobs of run 37706395290, within one to six cycles. In each, the kernel's `TcpExtTCPRcvQDrop`
  counter rose by 13 to 59, and `PruneCalled` and `RcvPruned` by the same number. On the stuck
  connection the restore had nothing left to read, while the server's end held 137 KB to 2.5 MB
  unsent behind a retransmit timer (in four of the six, versitygw had already closed its end).
- The same harness, run as long with loopback at MTU 1500, made 1,692 restores with no hang, no
  receive-queue drop and no retransmit timeout; the slowest restore took 2.3 s. With the default
  receive buffer raised to 1 MiB instead, it made 1,636 restores without a hang, but still dropped
  46 to 89 times per job and stalled restores for up to 7.0 s.
- A Linux container on Docker Desktop (kernel 6.12.76-linuxkit, arm64, MTU 65536) ran the harness
  for 627 restores without a hang, so whether it hangs depends on the kernel or the machine as well
  as on the packet size.

The reading: Litestream's restore opens a download for every backup file at once and reads them in
page order, so most of its connections sit unread with full receive queues. On that runner's
loopback the receiving kernel then dropped data that arrived inside the window it had advertised.
The sender treated the drops as losses and backed off, so after the restore drained the connection
it still waited for the next retransmission (18 s into each of run 37706395290's six
stalls, the server's retransmit timers had 7.4 to 9.5 s left to run), and the restore passed the probe's 30 s `RESTORE_MS`. A box
reaches its bucket over a real network, not over loopback; the box's own path was not measured,
and its restore keeps its two-minute no-progress bound (`RESTORE_STALL_MS`,
`packages/stream/src/restore.ts`).

## The full-disk start tests run on a small filesystem

A box whose disk fills has to start well enough to say so: delete what it can make again, then
either boot or show the recovery page under `storage.disk_full` (A798-B slice 2). The unit tests in
`apps/server/src/start-space.test.ts`, `boot-failure.test.ts`, `node-entry.test.ts`,
`node-entry.full-disk.test.ts`, `node-entry.full-disk-order.test.ts` and
`recovery-surface.test.ts` test the product code with stubbed free space and stubbed errors. Every
product line the slice added must be covered by them, never by the real-disk file alone, because
that file is skipped on a Linux machine without a small filesystem. In CI the real-disk file's
coverage joins the server's merge too. What only a real disk can show is which error the engine and
the system actually raise when the disk is full, and whether the start then does the right thing.
That is `apps/server/src/start-full-disk.e2e.test.ts`, and it needs a filesystem small enough to
fill in a second.

2026-11-12, env2: current runs use `WAITRON_REQUIRE_TEST_TOOLS=1` and the shared root below; dated run records retain their original names.

**Where the filesystem comes from** (`apps/server/src/testing/full-disk.ts`, `openSmallDisk`):

- Set `WAITRON_FULL_DISK_ROOT` to a parent folder holding eight separate small-filesystem mount points,
  one per file as named below. Each test file uses its own mount point. They refuse it when its filesystem
  holds more than 64 MiB (`blocks × frsize` from `statfs`), so a typo naming a large disk is
  refused, and they work inside a fresh `wt-full-disk-*` folder there that they remove at the end.
  The limit refuses a large filesystem; it does not check that the folder is the one you meant.
- Without it, on macOS, they make their own: an HFS+ image, `disk.dmg`, of the size the file passes
  as `openSmallDisk`'s second argument (32 MiB by default, 48 MiB for
  `start-from-spare.e2e.test.ts` and 64 MiB for `handover-placement-full-disk.e2e.test.ts`), in a fresh `wt-full-disk-*` folder under the system's temporary folder, created
  with `hdiutil create -size 32m -fs HFS+ -volname wt-full-disk -layout NONE` (`-size 48m` for
  `start-from-spare.e2e.test.ts`) and attached at `mnt` beside it with
  `hdiutil attach -nobrowse -noautoopen`. No `sudo` is needed (F1 below). At the end they detach it
  with `-force` and remove the folder. HFS+ rather than APFS because APFS refused writes while
  reporting about 1.2 MB free, and let a new `recovery.json` through on a full disk (F1, F2), where
  HFS+ reported 0 free like both Linux filesystems tried.
- Otherwise, which means Linux without the variable, there is no small filesystem. The cases are
  SKIPPED, with `start-full-disk tests SKIPPED: <reason>` printed (hidden under an AI agent unless
  `AI_AGENT` and `CLAUDECODE` are unset), and **a skip reads as a pass**: the run prints
  `Tests  7 skipped (7)` and exits 0. With `CI=true` or `WAITRON_REQUIRE_TEST_TOOLS=1` the same run
  FAILS instead, each case with `full-disk tests cannot run: <reason>`. This is the stream loop
  test's trap again. Measured 2026-10-21 on macOS by pointing the variable at `/tmp`, whose
  filesystem is far over the limit: `Tests  7 skipped (7)`; with `WAITRON_REQUIRE_FULL_DISK=1` added,
  every case failed with that message (the second at Task 5a, when the file had three cases).

The tests fill the filesystem with one file, `filler`, written in 64 KiB, then 512-byte, then
1-byte writes until the system refuses with `ENOSPC` (any other refusal throws), and `fill(leave)`
then gives back `leave` bytes by shortening it. The free-space floor in these tests is 8 MiB, set
through `freeSpaceFloor`, because a filesystem of 64 MiB or less can never have the product's
256 MiB free.

**In CI** the file runs in `test-server-stream`, which already uses `sudo` for loopback's packet
size. A step before the tests mounts a 32 MiB tmpfs at `$RUNNER_TEMP/full-disk/start` and gives it to the
runner's user. The run step sets `WAITRON_FULL_DISK_ROOT` to `$RUNNER_TEMP/full-disk`, and every `test-server` shard
excludes the file. Guard: the stream job's cases in `scripts/ci-workflow.test.mjs`, weaker than
their name: they read `ci.yml` as text, so a step an `if:` switches off still passes them. Before the
branch's first CI run, the mount had been run only in a privileged Linux container on Docker
Desktop during the slice's review (2026-10-21), where the 32 MiB tmpfs mounted and the fill reached
`ENOSPC`. On a GitHub runner the first run (PR #1941, run 39600285845, job `test-server-stream`,
2026-10-21) printed `✓ src/start-full-disk.e2e.test.ts (7 tests) 1487ms` on the 32 MiB tmpfs, with
`WAITRON_FULL_DISK_DIR: /home/runner/work/_temp/full-disk`; the job's whole run printed
`Tests  36 passed (36)`.

**A second real-disk file has its own small filesystem.** `apps/server/src/start-again-full-disk.e2e.test.ts`
(A1127) checks recovery with a held setup database. On a full disk the first request
returns `507 storage.disk_full` and leaves the files in place. If a journal copy no longer
fits or an invoice is in the write-ahead log alone, the earlier no-sales choice gets
`409 setup.attempt_conflict`. After a restart through `runEntry` releases the spare file,
the two successful cases compare the saved files with the originals. In the case
with no spare file, that restart serves the full-disk page instead. It builds its
held setup from the held-database fixture (`apps/server/test/held-setup-database.ts`), whose
module-level hooks must not run in `start-full-disk.e2e.test.ts`, so it is a file of its own, and
two files filling one filesystem at once could fail each other: the server's test files run up to four at once
(`maxWorkers: 4`, `apps/server/vitest.config.ts`). It calls `openSmallDisk("start-again", 32)`,
and CI mounts a second 32 MiB tmpfs at `$RUNNER_TEMP/full-disk/start-again` for it in the same
`test-server-stream` step. On macOS each file makes its own image. While it runs, the file points
`TMPDIR` at the small disk's `tmp` folder, so each case's folders land on the small disk (the suite's
database, made earlier, does not). In `start-full-disk.e2e.test.ts`, `entryDeps` (which
`startedBefore` uses) sets `spareBytes` to 1 MiB, so a start with room writes a 1 MiB spare; a case
passes `spareBytes: 0` for none.

**A third real-disk file boots a real server from the spare.** `apps/server/src/start-from-spare.e2e.test.ts`
(A1127 slice 2) runs `runEntry` with a real `startServer` on a full disk: with a spare the server
boots and the tills are stopped; without one the full-disk page is served; after a release the
stop holds across a restart; and the running box writes the spare back and lifts it. It needs the
`@hono/node-server` module mock, which must not reach the other two files, so it is a file of its
own. It calls `openSmallDisk("from-spare", 48)`, and CI mounts a third tmpfs
at `$RUNNER_TEMP/full-disk/from-spare` in the same step. CI's tmpfs and the macOS image are 48 MiB
for this file, not 32 (a folder named in `WAITRON_FULL_DISK_ROOT/from-spare` is whatever size its
filesystem is): on 2026-11-03 (A1313) a 32 MiB macOS image held the migrated venue (4374528 bytes)
and the 6 MiB spare with only 21987328 bytes free, less than the no-release case's 21.5 MiB, so its fill
wrote nothing and the case failed. The boot-from-zero case uses the real 8 MiB
spare (a boot of its venue with 8 MiB free resolved with about 4 MiB left; 4 MiB was refused). The
restart, no-release and write-back cases use a 6 MiB spare, chosen while this file ran on a 32 MiB
image, where a booted server holding its 4 MiB change log left about 23.18 MiB free, so the real
24 MiB write-back rule could not be met. On the 48 MiB image the write-back case also passed with
the real 8 MiB spare, in one macOS run during A1313's review; the restart and no-release cases were
not tried with it.
The two cases that rest on free space being above 16 MiB (the restart and the no-release case)
assert it while the server is up, so a run on the edge fails rather than passing on free space alone. Two cases (A1167) give a box a 1 MiB spare and a backup folder on the small disk, fill to 6 MiB free, and check that the start deletes the oldest archive and keeps the spare, and that after `venue.db` is replaced it deletes none and releases the spare. These figures are HFS+; CI's tmpfs is the first Linux run.

**A fourth real-disk file checks that a backup run makes room for itself.** `apps/server/src/backup-room.e2e.test.ts`
(A1167 slice 1) calls `runOnce` with a real `LocalFsBackend` on a small disk: with room for between
two and three copies it deletes the older archive and stores; when even every deletable archive
cannot meet the need it deletes nothing and is refused before copying; and a copy larger than the
estimate is refused before the folder copy. It fills its disk, so it has one of its own: it calls
`openSmallDisk("backup-room", 32)`, and CI mounts a fourth 32 MiB tmpfs at
`$RUNNER_TEMP/full-disk/backup-room` in the same step. On a 32 MiB disk the product's 256 MiB floor
and 2 GiB aim can never be met, so the file passes `spaceFloorBytes` 1 MiB and `spaceAimBytes`
4 MiB with a 6 MiB estimate. Its measured figures are HFS+; CI's tmpfs is its first Linux run.

**A fifth real-disk file checks that a spare's leftover copy does not keep out the next one.**
`apps/server/src/handover-refetch-full-disk.e2e.test.ts` runs the spare's handover duty with its
state folder on a small disk that has room for one 4 MiB copy and holds a leftover `accepted.db`:
the file goes, the copy fits, the operation reaches `copy_accepted`, and with no room to place the
copy it waits on `handover.no_room_to_place` rather than ask the old box to give up filing. Its
control leaves room for half a copy, and the disk refuses with `ENOSPC`. The comparison is a stand-in
and the old box's copy route a stub; the disk is what it is about. It calls
`openSmallDisk("handover", 32)`, and CI mounts a fifth 32 MiB tmpfs at
`$RUNNER_TEMP/full-disk/handover` in the same step.

**A sixth real-disk file checks what a spare says when placing runs out of room.**
`apps/server/src/handover-placement-full-disk.e2e.test.ts` runs production's entry, with a real
start, over a box whose venue and state folders are on a small disk. A 24 MiB accepted copy, with
20 MiB free and then with 2 MiB free, ends in `handover.placement_no_room` and its page, and the next
start with room places. Over 16 MiB free the partial copy's removal leaves too much room for the
start's own full-disk check to name the failure. It calls
`openSmallDisk("placement", 64)`, and CI mounts a sixth tmpfs, 64 MiB, at
`$RUNNER_TEMP/full-disk/placement` in the same step.

**A seventh real-disk file checks that a restore which runs out of room changes nothing.**
`apps/server/src/restore-full-disk.e2e.test.ts` runs `restoreFromArtifact` with the box's state and
venue folders on a small disk and its staging folder on the normal one. With too little room for a
2 MiB secret the restore fails `ENOSPC` while staging that secret; with room for the secrets but not
a 4 MiB database it fails `ENOSPC` copying the database. Both times the box's database, identity and
secrets are left as they were. It calls `openSmallDisk("restore", 32)`, and CI
mounts a seventh 32 MiB tmpfs at `$RUNNER_TEMP/full-disk/restore` in the same step.

`apps/server/src/pay-for-items-full-disk.e2e.test.ts` keeps its suite's database on a small disk
(it points `TMPDIR` there before `useVenueDb` makes it). Its two Pay for items cases fill the disk to 0 bytes after emptying the change log: a large
bill's preview answers its figure and notes nothing; on a printed bill of 301 lines the preview
answers its figure, noting nothing, or `storage.disk_full` (noted by the store when SQLite refuses with
errcode 13, as on CI's tmpfs), and the payment is refused
`storage.disk_full` and noted. It calls `openSmallDisk("pay-for-items",
32)`, and CI mounts an eighth 32 MiB tmpfs at `$RUNNER_TEMP/full-disk/pay-for-items` in the same
step.

**A test that runs a backup through the supervisor or boot depends on the machine's free disk.**
The supervisor passes the run no floor or aim, so the product's defaults apply: below the need plus
2 GiB free, a run deletes old archives in local folders on that disk (only where an installation
start is readable), and it is refused when even deleting every deletable archive cannot reach the
need plus 256 MiB. With both defaults raised past any free disk, 23 tests failed
in `backup-api.route.test.ts`, `backup-supervisor.test.ts`, `backup-supervisor.network.test.ts`
and `boot.backup-network.test.ts` (A1167 slice 1, Task 8 review). A supervisor case that needs a
set free figure passes the supervisor's test-only `statfs`; a `runOnce` case can pass the margins.
A booted server's free-space watch also deletes old archives in a local backup folder on the venue
folder's disk, toward 2.5 GiB, at a reading that finds under 2 GiB free while backups run and no
run holds or waits for the staging turn (again only where an installation start is readable;
A1167 slice 2); a boot case that counts archives can pass `seams.freeSpaceWatch.statfs`.

**A run you interrupt can leave its image attached.** A run stopped with Ctrl-C during the
slice's review (2026-10-21) left its image still attached afterwards. `pnpm reap` does not look for
it. Find it, detach it by its mount path, then remove its folder:

```bash
hdiutil info | grep wt-full-disk      # image-path …/wt-full-disk-XXXXXX/disk.dmg, and /dev/diskN …/wt-full-disk-XXXXXX/mnt
hdiutil detach <mount>                # the …/mnt path from the /dev/diskN line; add -force if it reports busy
rm -rf <the wt-full-disk-XXXXXX folder above it>
```

With `WAITRON_FULL_DISK_ROOT` set, an interrupted run leaves a `wt-full-disk-*` folder, filler
included, inside that file's filesystem below the root instead; delete it.

**What the cases show, on HFS+.** Run 2026-10-21 on macOS 26.6.2, Node v26.11.1, Vitest 4.1.11,
`pnpm --filter @waitron/server exec vitest run src/start-full-disk.e2e.test.ts`: `Tests  7 passed
(7)`. The same command rerun 2026-10-24 on macOS 26.6.2, Node v26.11.1, Vitest 4.1.12, with the
staged-copies case below: `Tests  17 passed (17)`. Rerun 2026-10-25 on the A1042 branch (macOS
26.6.2, Node v26.11.1, Vitest 4.1.12), after its workspace case was removed: `Tests  18 passed
(18)` (the file holds cases this list does not cover). Rerun 2026-10-28 on the A1127 branch (macOS
26.6.2, Node v26.11.1, Vitest 4.1.12) with `WAITRON_REQUIRE_FULL_DISK=1`: `Tests  26 passed (26)`;
the full-disk page's words quoted below are the ones that run asserted.

- A start whose leftovers free enough deletes rotated logs `waitron.log.2` to `.5`, a crash report
  eight days old and a 2 MiB file in `scratch/backup`, keeps `waitron.log.1`, counts itself and
  boots. `recovery.lock` and `venue.lock` keep their inodes.
- A start whose staged recovery copies fill the disk frees them and boots: a 4 MiB `venue.db` and a
  sidecar file under `scratch/restore/staged-recovery/upload-1`, then the filler.
  `pnpm --filter @waitron/server exec vitest run src/start-full-disk.e2e.test.ts -t staged`. Before
  `freeSpaceAtStart` deleted that folder the box stuck: `serveRecovery` was called once and
  `startServer` never (`Tests  1 failed | 16 skipped (17)`). Now `startServer` is called once,
  `staged-recovery` and `scratch/restore`'s `archive-download-x` folder are gone, and
  `scratch` stays.
- A start with nothing to delete and no spare file serves the recovery page at once: over HTTPS, trusting the box's
  own CA, `GET /` answered 200 with the full-disk title, the sentence "The box has deleted the
  temporary copies, old logs and crash reports it can make again, and the disk is still full." (the
  page's words at that run; since #3266 it says "The box has deleted the files it no longer needs,
  and the disk is still full.") and "Free space on the box's disk: 0 MB."
  (see Technical details and `GET /recovery-api/report`);
  `recovery.json` was byte for byte what it was before, and both locks kept their inodes. After the
  filler is removed, the same folder boots.
- A box whose first setup finished gets the full-disk page, not first-setup resolution
  (`/setup-api/status` answered 404), and boots once there is room.
- A venue folder on the full filesystem, its state folder elsewhere, with 8 KiB and with 16 KiB
  left: the start rejects and records `storage.disk_full`. Read through a temporary log at Task 5b:
  the 8 KiB row failed with errcode 14 (`unable to open database file`) and the 16 KiB row with
  4874 (`disk I/O error`). F14 below recorded `ENOSPC` on the lock's holder file at 8 KiB; that did
  not happen here, so **no real-disk case drives the `ENOSPC` branch today**. It rests on the
  `fullDiskFailure` unit cases in `boot-failure.test.ts`.
- A commit on a full disk, through `openVenueStore`, 16 KiB left: a 64 KiB insert ran (held in
  memory), the commit was refused `storage.disk_full`, the table still held only the row committed
  before, and once there was room the next transaction committed. This is the at-commit case slice
  1 could not reach with a page limit.

**The receipts behind the design** are the plan's
([plan, "Measured for this plan"](../superpowers/plans/2026-10-21-a798-2-full-disk-at-start.md#measured-for-this-plan)),
run 2026-10-21 on macOS 26.6.2 with Node v26.11.1, and on Linux in Docker 29.3.0 (Docker Desktop's
kernel `6.12.76-linuxkit`, image `node:26.11.1-slim`, as its unprivileged `node` user in a
`--privileged` container that mounted the filesystem). The probe scripts were kept outside the
repository; the plan names each and how it ran.

- F1. `hdiutil create -size 16m -fs HFS+ -volname <n> -layout NONE <file>.dmg -quiet` and
  `hdiutil attach <file>.dmg -mountpoint <dir> -nobrowse -noautoopen -quiet` both exited 0 as an
  ordinary user, and the same with `-fs APFS`. Filled until `ENOSPC`, free space read 0 on HFS+,
  Linux tmpfs (`mount -t tmpfs -o size=16m`) and Linux ext4 (a loop-mounted 16 MiB image), and
  1,228,800 bytes on APFS.
- F2. The failure count on a full disk, through the real `updateRecoveryState`: HFS+ errcode 14 at
  `begin immediate` on the existing `recovery.lock`; tmpfs and ext4 (engine only) errcode 13; APFS
  took the lock and the new file and failed at the rename with `ENOSPC`.
- F5. The venue lock and the database on a full disk: HFS+ errcode 14 for the lock, the open and a
  plain read; APFS 4874 at the open; tmpfs and ext4 (engine only) 13 for the lock and 4874 for a
  read.
- F6. The engine alone, with nothing opening the database first: with 8 KiB free on HFS+, tmpfs
  and ext4 the lock was `ok` and the open failed with 4874. This is not the order a start meets;
  F11 and F14 are.
- F8. A 64 KiB insert under `withWriteLock` through slice 1's store, HFS+ with 16 KiB left and with
  0, and APFS: the statement `ok`, the transaction rejected `storage.disk_full`, only the earlier row
  kept. tmpfs and ext4, engine only: the statement `ok`, the commit errcode 13, nothing kept.
- F11. The order a finished-setup box meets, from a nearly full disk: on HFS+ the inspection's
  read-only open failed with 4874 at 4 to 16 KiB free and was `ok` at 32 KiB, while the count and
  the venue lock failed with 14 up to 32 KiB; all `ok` from 64 KiB. tmpfs the same with 13 where
  HFS+ printed 14; ext4 failed up to 8 KiB and was `ok` from 16 KiB.
- F14. Today's start, unclaimed, venue folder nearly full, state folder elsewhere, on HFS+: `ENOSPC`
  on the holder file at 8 KiB, 4874 at 16 to 48 KiB, every one recorded `unknown` before this slice.
  The 8 KiB result did not repeat in the real-disk file (above).

**Weaker than its name.** The file runs on HFS+ on a Mac and on tmpfs in CI, never on the installer’s
btrfs volumes under Docker, and never as the image's own user. ext4 with 1 KiB blocks opened the database
with 16 KiB free where tmpfs refused it at 24 KiB (F6, F11), so the rows that leave a few KiB are
written for HFS+ and tmpfs. Every fill is one filler file; a real box fills with Docker images, the
Litestream folder and backups, and none of that was reproduced.

### Full-disk starts on ext4 and btrfs

On 29 December 2026, releasing the 8 MiB spare let the server start with tills stopped on
both formats. **Start again** preserved the saved files in both the ordinary recovery and the
crashed setup case. Without a spare, both startup paths showed the full-disk page.

The Lenovo checked on 20 November used ext4 for state, logs and backups. The installer puts
state and backups on `@volumes` and logs on `@logs` on the same btrfs filesystem
(`deploy/box/install-dev.sh:93–111,132–133` and `deploy/compose.yml:41–44,201–204`).

Lane H ran five cases from `apps/server/src/start-from-spare.e2e.test.ts` and
`start-again-full-disk.e2e.test.ts` as user 10001 in Docker (`node:26`). All five passed on
each format. Each suite used its own disposable image.

- **ext4** at `7d6bc17a42` used 60 MiB, a journal, 4 KiB blocks and 5% reserved for root.
  Each fill left zero bytes available to the server user. The figures below are free space
  readings. The run did not measure how many more bytes a write could use.
- **btrfs** at `1e0145e3eb` used 128 MiB with the installer’s two mounts. The test data went
  under `@volumes`. A temporary change let the test helper accept just those two larger mounts.
  Each fill refused a one-byte write. A separate run filled the disk again after each check
  to measure how many more bytes it accepted.

| After releasing the spare | ext4 bytes reported available | btrfs bytes written on the second fill |
| --- | ---: | ---: |
| Server start | 7,712,768 | 7,643,136 |
| Start again | 8,290,304 | 8,323,072 |
| Start again after a setup crash | 8,323,072 | 8,355,840 |

After boot, btrfs reported 8,388,608 bytes available. The second fill wrote 745,472 fewer
bytes. During shutdown after that fill the test worker died with `SIGBUS`. That run does
not establish the cause or whether a serving box would stop. Lane H kept the mount and run
logs in `~/waitron-campaign-h/receipts/a2607/`.

## A sale can wait behind Litestream's own checkpoint

CLAUDE.md §5 states the rule; these are its figures. SQLite writes each change first to a side
file beside the database (its write-ahead log); a checkpoint copies those changes into the database
itself so SQLite can write the side file again from its beginning (below, "restart the side
file"); a TRUNCATE checkpoint also cuts the file to zero bytes, and the server's fold-back is one
of those (`checkpointTruncate`, `packages/store/src/index.ts`); a PASSIVE checkpoint copies as much
as it can "without waiting for any database readers or writers to finish" (SQLite's
`sqlite3_wal_checkpoint_v2` documentation). Read in Litestream 0.5.17's code (A133), Litestream
holds the write lock through each of its PASSIVE checkpoints; measured by A135 (below), writes also
waited through the TRUNCATE checkpoint it forces when the side file has passed about 477 MiB and a
PASSIVE one could not restart it, and through the snapshot it takes right after that. Measured
2026-09-29 with one seller through `POST /api/sales` (run 36615242523): on a disk delayed 100 ms
per flush, 14 writes in three runs waited 829–831 ms to begin; on a CI runner's normal disk, 288
writes waited 20 ms or more, most of them 33–105 ms and the longest 629 ms. Each such wait spanned
a Litestream checkpoint log line; with streaming off no write waited over 1 ms. How long a write
waits behind a checkpoint with several sellers at once, and on the box's own disk, is not measured.
How A133's probe ran is in the paragraph after this one. Litestream runs two routine
checkpoints, and the product leaves both at Litestream's defaults: a timed one (by default once the
database file has gone a minute without changing, `DefaultCheckpointInterval`, `db.go` line 34 at
tag v0.5.17, checked at line 1479), and a regular page-count one (`min-checkpoint-page-count`,
once the side file holds 1,000 pages by default, line 36). Its emergency checkpoint, at
`truncate-page-n` pages, is separate. What switching off the timed one and setting the regular
page-count one to a billion pages did is below.

**How A133's probe ran** (a throwaway branch, since deleted; workflow run 36615242523, 12
GitHub-hosted runners): it booted the real server on a provisioned venue and sold through
`POST /api/sales` with one seller, one sale at a time, for 150 s. Litestream ran with the
product's own configuration, the bucket answering, and its log at DEBUG written to a file rather
than a pipe. Each write's wait for `begin immediate` was timed in the write queue. The slow disk
was a device-mapper `delay` target: 10 ms per write, 100 ms per flush. Decided before running: if
the stream cannot hold up a sale, writes wait under 20 ms to begin with streaming on, as with it
off. Litestream 0.5.17 holds the database's write lock for a PASSIVE checkpoint
(`checkpointWithExecutor`, `db.go` at tag v0.5.17).

**Switching off Litestream's timed checkpoint and setting its regular page-count one to a billion
pages removed the wait on the delayed disk, but not on the runner's normal disk at about 80 sales a
second** (A135, measured 2026-09-30, run 36657175716, probe commit `bc3b94671` on the throwaway
branch `probe/a135-litestream-checkpoints`, since deleted). The same probe, streaming on, one seller
for 300 s, three runs each of the product's settings and of a variant adding
`checkpoint-interval: 0s` and `min-checkpoint-page-count: 1000000000` to the database's Litestream
entry. On the runner's normal disk Litestream still forced its emergency checkpoints under the
variant: the ones it runs once the side file passes about 477 MiB (third bullet). On the delayed
disk it logged no checkpoint at all; the side file peaked at 278–280 MiB there. Judged by A133's
criterion, reused unchanged: with streaming on, writes wait under 20 ms to begin, as in A133's
streaming-off runs, where none waited over 1 ms. The variant met it on the delayed disk and failed
it on the normal disk, where 10 writes per run waited 20 ms or more.

- Delayed disk (10 ms per write and 100 ms per flush; 50 synced 4 KiB writes took 6.8–7.1 s,
  against 14–17 ms on the runner's own disk). Product settings: 12–13 writes per run waited
  829–831 ms, slowest sale 1.07–1.08 s. Variant: no write waited more than 1 ms to begin, slowest
  sale 0.57–0.65 s. In one run the slowest sale began 1 ms before the server's fold-back, which
  held the write queue for 278–294 ms across the runs, and the sale's first write was recorded the
  millisecond that fold-back ended; in the other two it was a sale whose own commit took
  624–625 ms, about a second before the fold-back.
- The runner's normal disk (about 80 sales a second). Product settings: 125–160 writes per run
  waited 20 ms or more, the longest 129–179 ms. Variant: 10 writes per run waited 20 ms or more and
  6–7 waited 100 ms or more, the longest 430–729 ms. Each of those 30 waits contained one of
  Litestream's emergency checkpoints: the 20 that contained a PASSIVE one lasted 33–179 ms, and
  every wait of 229–729 ms began 21–205 ms after Litestream logged `forcing truncate checkpoint`,
  and lasted through that checkpoint and the snapshot Litestream takes right after it.
- Under the variant SQLite's own automatic checkpoint, still on, did not restart the side file
  (Litestream keeps a read transaction open "to prevent checkpointing", `db.go` line 1183 at tag
  v0.5.17). Measured from the last size measurement before the file began to grow (about 4 MiB)
  to the first at or above 256 MiB, and counting the sales that both started and finished between
  those two measurements, the file grew by 226–228 KiB per one-line cash sale on either disk, over
  1,132–1,155 sales. On the normal disk, past 499,999,112 bytes, Litestream ran an emergency
  PASSIVE checkpoint and, when that did not restart the file, an emergency TRUNCATE one. That byte
  count is the side-file size of 121,359 pages of 4,096 bytes (Litestream's default
  `truncate-page-n`), counting each page's 24-byte header and the file's 32-byte header
  (`calcWALSize`, `db.go` line 1563 at tag v0.5.17); Litestream's own log printed
  `threshold=499999112`. The server measures the file against its 256 MiB limit once a minute
  (`TICK_MS`, `packages/stream/src/supervisor.ts`), so at this rate the file reached 525–529 MiB
  between measurements.
- Under the variant the server paused the stream once per run on the delayed disk and one to three
  times per run on the normal disk (`apps/server/src/alert-sources.ts` lists `backup.stream_paused`
  for as long as the stream reads paused). Every run ended streaming, and every sale in all twelve
  runs was answered 200.
- The stream loop and stream pause tests passed three times each with the variant written into
  every Litestream configuration their runs made.

Not measured: a venue's own sale rate, several sellers at once, and the box's own disk.

The owner chose on 2026-09-30 to leave both routine checkpoints at Litestream's defaults, so neither
setting shipped. The decision as the backlog recorded it:

**DECIDED (owner, 2026-09-30, after A135): leave Litestream's checkpoints as they are; neither
setting ships.** A135 measured switching off the timed checkpoint and moving the page-count one out
of reach: it removed the wait on the delayed disk but not on the runner's normal disk at about 80
sales a second. The owner was offered shipping the two settings, leaving the checkpoints alone, or
first running A133's probe on the box's own disk, and chose to leave them alone.

**14 November 2026, paired spares:** the fifteen-minute threshold below still applies to ordinary
buckets. A paired spare warns above 60 seconds of pending upload/apply delay, and after two
continuous minutes of an unusable store. See [the 3c plan](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-14-a947-3c-spare-follows.md).

**A copy behind, the side file's bound, and the guards.** A copy fifteen minutes behind raises
`backup.stream_behind`, unless a stopped, refused or unusable-settings alert already explains it
(`apps/server/src/alert-sources.ts`). While Litestream runs, its own checkpoints restart the side
file; when that does not hold it under the size limit, stopping Litestream (`backup.stream_paused`)
and then folding the file back bounds it; that fold-back is the server's own checkpoint, and it
takes its turn in the write queue with no busy wait (`checkpointTruncate`,
`packages/store/src/index.ts`), so a sale can queue behind it but never waits on the bucket. Guards,
narrower than the rule: `apps/server/src/stream-pause.e2e.test.ts` freezes the bucket and restarts
Litestream against it, then times the sales of three concurrent sellers on one till session through
the server's own route against a bound while the side file passes a 16 MiB limit, the server folds
it back and the pause holds — it does not observe whether a sale's write waited behind the fold-back
rather than landing before it, nor time the fold-back of a 256 MiB file; the frozen-server stage of
`apps/server/src/stream-loop.e2e.test.ts` records its sales through `recordFixtureSale` and a second store
with its own write queue; both are skipped locally without their binaries (the stream loop test's
section above); the bucket-copy cases in `apps/server/src/health.test.ts` hold `/health`.

## Repeat a named test while keeping each attempt's evidence

When a failure appears only sometimes, keep the failed attempt instead of replacing it with a
successful rerun. You can repeat one command with a fresh log for each attempt:

```bash
node scripts/repeat-test.mjs 10 60 -- pnpm --filter @waitron/server exec vitest run src/certificate-open.bundle.test.ts --reporter=default --silent=false
```

The first two arguments are the attempt count and each attempt's limit in seconds. The tool
prints `Evidence: <temporary directory>`. Each `attempt-N.log` records the literal command,
its output and its exit status. Any failed attempt makes the experiment fail, even if later
attempts pass. An assertion failure adds a process snapshot labelled “after exit”; a deadline
also captures the existing wrapper's snapshot before termination.

To investigate under a chosen load, put its command before the test command:

```bash
node scripts/repeat-test.mjs 10 60 --load node -e 'const { Worker } = require("node:worker_threads"); for (let i = 0; i < 2; i++) new Worker("for (;;) {}", { eval: true });' -- pnpm --filter @waitron/server exec vitest run src/certificate-open.bundle.test.ts --reporter=default --silent=false
```

Measure memory headroom and check other running tests before adding load. An early load exit
makes the experiment invalid and fails it; the current attempt finishes and no further attempt starts. The
first `--` separates the load arguments from the test command, so a load argument cannot itself
be `--`. Ctrl-C stops the owned attempt and load through
`run-with-deadline.mjs`, including its five-second cleanup grace. Arguments go directly to the
commands, without shell expansion. Keep the printed evidence directory until you have recorded
the result, then remove it yourself.

### Loaded browser sample, 12 November 2026

At `3bfbe6bce1`, the following commands ran through the repeated-run rig without
coverage. Every attempt retained the default reporter, file-progress and per-case
traces, and `DEBUG=pw:api`. Two CPU-burning worker threads accompanied the four-file
till sample; a second pair accompanied the standalone parties sample. The named
browser batches overlapped; preflight free-memory readings were 61–62%.

| Sample | Completed attempts | Passing cases per attempt |
| --- | --- | --- |
| Till: concurrent whole `till-app.theme.test.ts`, `widgets/basket.adjustments.test.ts`, `till-app-parties.test.ts` and `till-app-counter-adjustments.test.ts` | 5 | 841 |
| Till: standalone `till-app-parties.test.ts` | 3 | 665 |
| Dashboard: whole `payments-screen.test.ts`, `units-reassignment.unsaved.test.ts`, `department-receipt-editor.preview.test.ts` and `printers-screen.save-state.test.ts` | 10 | 197 |
| UI: `wt-data-table.test.ts`, filtered to “edge scroll reaches hidden column choices during a stationary reorder” | 20 | 1; 584 skipped |
| Till: `screens/till-find-bill-screen.a11y.test.ts` and `till-app-drafts.test.ts`, filtered to the four language/theme saved-view cases, fresh-line local splitting and retaining edits after a refused save | 10 | 6; 373 skipped |

The old reassignment Cancel case changed in `2ba87ae891`; the current whole file
exercises Escape and explicit cancellation. The old recorded-line split/save case
was removed in `a9e8f379b7`; the selected draft cases exercise fresh-line splitting
and save-refusal retention. These samples did not reproduce the named failures.
They establish neither a historical cause nor a repair, and they do not qualify a
whole-package coverage run.

All 48 attempts exited successfully, with 8,250 passing case executions. Each till
parties attempt had a 900-second outer limit. In the first concurrent attempt,
that file completed in 374.8 seconds, with no gap between its case or hook events
longer than 6.072 seconds. This records continued progress beyond five minutes in
that sample; it does not explain the older interruption.

**Timers and real work**

## A child’s exit can precede its readable output

**29 December 2026 (A2595):** the certificate diagnosis tests named here were removed with their engine.

A1257 reproduced the unavailable result reported in main run `41195102945`
by pausing a real child's pipe until after its exit event. The former exit handler
discarded both successful results and last-progress frames in that experiment.
The historical run did not record its pipe ordering.
The runner tests retain those two delayed-output cases and controlled checks for
pipe end, close, cancellation, late messages and a pipe that outlives the child.
Child evidence is delivered only after the recorded process exits; pipe draining
stays within the existing total attempt budget.

## Real-process tests need time to observe child exit

**29 December 2026 (A2595):** the certificate diagnosis tests named here were removed with their engine.

The certificate process suite uses production's 2,000 ms cleanup allowance. Its exact timer
ordering remains covered by the controlled-timer suite.

**16 November 2026:** with four busy worker threads inside a two-CPU Linux container, the original
process file failed three cases and passed nineteen. The retained traces show two shapes: delayed
termination let deadline cases finish after their total attempt allowance, while abort/stop cases
could answer before the exit callback. The latter had 25 ms termination steps; one baseline
SIGKILL-to-exit interval was 52 ms. Increasing cleanup gives both paths more time to observe exit;
the allowance bounds how long the runner waits. The historical CI timelines are missing.

The corrected process file passed five loaded runs at two CPUs and five at four (22 cases each).
Its cache control uses a 2,500 ms loader delay; its native elapsed bound is 4,000 ms
(1,500 work + 2,000 cleanup + 500 margin). Removing deadline scheduling makes the native case
fail by test timeout, before that elapsed assertion is reached; the exact timer case also fails.
The bundle cancellation case now uses the same cleanup allowance because it shared the compressed
setting. Its original seven loaded runs passed; that case's historical failure was not reproduced.
These settings supersede the historical bounds below and the 12 November plan's cache exception.

**28 December 2026 (A2422):** the native case's work limit and its 4,000 ms bound now start when
the child records its start, not when the attempt begins. The "deadline" cases in
`fiscal-certificate-diagnosis-api.verifactu.test.ts` and `fiscal-certificate-diagnosis-parent.test.ts`
start their limit when the request arrives. Startup inside the limit is still covered by "includes
startup in the work deadline and never releases late evidence".

Earlier sightings and retained logs: run 43532895318 (#3121),
`~/waitron-campaign/ci-logs/pr3121-run43532895318-test-server-12.log`;
43585179122 (#3003), `~/waitron-campaign-b/ci-logs/pr3003-run43585179122-test-server-1.log`;
43838316063 (#3487), `~/waitron-campaign-i/receipts/setup-port-handoff-20261116/ci-failed-server-8.log`;
and 43717151594 (#3342), `~/waitron-campaign-l/ci-logs/pr3342-run43717151594-attempt1-test-server-5.log`.

## Compile a process-lifetime fixture before starting its cleanup clock

**29 December 2026 (A2595):** the certificate diagnosis tests named here were removed with their engine.

**12 November 2026:** The two naturally exiting process cases now use a 2,000 ms cleanup
allowance and a controlled 300 ms delay after the dispatch channel closes. Both fail with
200 ms and pass with 2,000 ms. The cache-housekeeping case keeps its 200 ms allowance, so its
300 ms loader control still distinguishes the compiled fixture. The experiment below records
the earlier bounds.

A TypeScript loader can leave work running after the child has sent its result and closed its
pipe. Compile a fixture once per suite when the case measures that child's exit. Keep the real
dispatch code in the bundle, and retain separate cases that refuse a child held after its result.

On 1 November 2026, A1303's Linux experiment started sixteen ordinary certificate fixtures with
`tsx` under the process suite's existing 5,000 ms work and 200 ms cleanup bounds. Nine sent their
47-byte result and closed the pipe, then received the parent's `SIGTERM` about 150 ms after the
result. The same workload with a precompiled fixture completed all sixteen without a parent
termination signal. A second cold-module experiment traced the loader's cache-directory scans;
five children were interrupted, including two whose scans were still open when they were killed.
Warm-cache and cache-disabled controls passed. These experiments reproduced the CI symptom;
the historical failing CI runs did not record enough events to establish their exact ordering.

`fiscal-certificate-diagnosis-process.test.ts` now compiles its fixture once before the suite.
Its cache-housekeeping case delays a child's directory opening by 300 ms in an isolated cache.
With the source fixture it received `interrupted`/`unavailable` after a valid result and parent
`SIGTERM`; the standalone fixture completes. The original result, process-death, admission,
cancellation, output-held and deadline assertions keep their existing bounds.

**28 December 2026 (A2574):** loading counts against a child's whole time limit too. Two recovery
cases, in `hour-recovery-placement-1.test.ts` and `hour-recovery-placement-3.test.ts`, started a
child that loaded about 1,500 source files through `tsx`, which took 3.5 to 5.8 s on a Mac.
Eight such children at once, at background priority with empty `tsx` caches, took 100 s to load; bundled, 11 s. The cases failed landings at the child's 45 s limit;
those landings' output no longer exists, so this cause is likely, not proven. Both now start a
bundle: `useBuiltServer`, or esbuild's `build` with a plugin where modules must be swapped.

## A deadline test must separate timer ordering from filesystem speed

A test that gives a real file copy a short deadline also measures the machine running it.
Use controlled `setTimeout` and `clearTimeout` callbacks when checking cancellation and settlement
ordering. Keep the filesystem real, wait for the destination result, then advance the timer.
Keep real-time deadline coverage in tests that check cancellation itself.

A1035 reproduced the folder failure from main run `39976326621` with 150 ms of synchronous work
after both destinations started. Each had its own 100 ms timer: both fired at about 150 ms,
before the folder's `mkdir` continuation. Without that work, the folder finished in about 3 ms.
This reproduces the symptom; that CI run recorded no destination timeline, so its exact delay
was not measured. The unchanged result assertions in `backup-sweep.network.test.ts` now run with
controlled timers and real files. The folder finishes before the bucket times out; this case
does not exercise two active cancellation signals at that instant. Its companion `backup-destination-call.test.ts` starts a second
call 50 ms later and checks that the first timeout leaves the second signal live.

Run `pnpm --filter @waitron/server exec vitest run src/backup-sweep.network.test.ts
src/backup-destination-call.test.ts`.

The IPP held-job reason cases keep their HTTP exchanges real but control `setTimeout` and
`clearTimeout`. Wait for the hold callback before advancing the held polling interval, then wait
for the completed outcome. These cases check reason classification; the separate timeout cases
check the polling bounds.

A1078 reproduced `unknown/timeout` instead of `sent` by blocking the fake printer for 250 ms
before its `interlock-open-error` reply, exceeding the case's 200 ms poll bound. The same pause
passes with controlled timers and unchanged assertions. This reproduces main CI run
`40102704543`'s symptom; that run recorded no request timeline, so its exact delay is unknown.

## A page that sets its next timer after an answer cannot be moved on by one clock jump

If a page sets its next timer only after a request has answered, a jump of Playwright's fake clock
made before the page has set that timer fires nothing; the timer, set afterwards, falls due beyond
the time the test moved the clock to, so the test waits for a look that never comes. Pause the clock, step it a second at a time, and step only once the page has set its
next timer; bound the steps by page time, not by a real-time wait.

Playwright 1.65's `page.clock.install` leaves the page's clock running at real speed until
`page.clock.pauseAt` is called. A probe page (install, load, a 1-second `setTimeout`, then 2.5 real
seconds) found the timer fired and `Date.now()` 2,502 ms on; after `pauseAt`, the timer had not
fired and `Date.now()` had not moved. So a long real-time poll over a running clock can pass a
test by itself.

`apps/server/src/start-clock-waiting-page.test.ts` does this: it counts the page's looks through
an init script that wraps `setTimeout`, and its `runUntil` steps only between looks.

**Printing on real hardware**

## How long a job of pictures takes to print on the box is not measured

Since 2026-10-01 (C107) every printed line is sent as a `GS v 0` picture rather than as text
(`docs/developers/conventions-ui.md`, "Printed documents take the printer's own layout settings").
No suite times a real printer, and the box's own timings are OWED: a kitchen ticket of 40 or more
lines and a receipt, each sent to the owner's Bluetooth printer through
`apps/print-agent/src/rfcomm-send.py` and to the network printer over TCP, timed to the printer's
answer to a `GS r 1` sent after the job (C106: _"the printer answers it only after the print data
before it"_). Record them here when they are taken.

On 2026-11-25 some jobs were timed on the box to the agent's report, which is earlier than the paper: the
network printer took 0.13–0.15 s for 25 KB and 2.1 s for 76 KB, and the Bluetooth printer, through the
spare's container in the printer's fast state, 0.3–2.1 s for a 13–16 KB slip and 0.8–1.9 s for a
43–48 KB receipt (the states: `docs/backlog/printers.md`, "Printing over RFCOMM"). A one-page A4
invoice took 13.5–13.7 s to the HP's completed answer.

The only measurement to the printer's own answer is C106's, on the owner's Mac, not the box, with Menlo rather than the
font the box draws with. In the queue entry's own words: _"The same 36-line Spanish receipt, 32
columns: as text (ESC t 16, cp1252) 946 bytes; as `GS v 0` images at 384 dots wide, one 24-dot band
per line, Menlo 20 px, 38,292 bytes. … Two runs each: text 2.72 s and 2.74 s to the answer; image
2.19 s and 2.19 s, its bytes sent in 0.86–0.87 s (about 44 KB/s)."_ That was the Bluetooth printer,
driven through IOBluetooth by a Swift sender. The network printer, the same two jobs over TCP:
_"text 946 bytes, answer after 1.50 s; image 38,292 bytes, answer after 1.53 s."_ C106 also lists
what it did not measure: _"80 mm paper (576 dots = 1.5× the image bytes); the box's Linux path
(`apps/print-agent/src/rfcomm-send.py`); a long kitchen ticket; a busy radio."_

**What a test run prints**

## Vitest hides a passing test's console output under an AI agent

Measured 2026-09-28 with Vitest 4.1.11 on Node v26.7.0: a passing test's `console.log` printed with
no agent variables set and with `CI=true`, and was hidden in two separate runs, one with
`AI_AGENT=1` set and one with `CLAUDECODE=1`. Read from the installed source and not run: std-env's
`isAgent`, true for `AI_AGENT`, `CLAUDECODE` and `CLAUDE_CODE` among others, makes Vitest pick its
`agent` reporter, which prints nothing for a passed test. A report written to file descriptor 2 with
`fs.writeSync` from a worker thread was not hidden (the upgrade test's second-thread report,
[ci-and-gates.md](ci-and-gates.md#the-upgrade-test-names-the-phase-it-stalled-in)); a test thread's
own `process.stderr.write` was not tried. To see a passing test's output from an agent session,
unset `AI_AGENT` and `CLAUDECODE` for the run (std-env checks others too): the output was hidden
with either set and shown with neither. Measured 2026-11-24 with Vitest 4.1.12 on Node v26.13.1, a
one-test probe run with `vitest run --root <probe dir>`: `CODEX_SANDBOX` alone and
`CODEX_THREAD_ID` alone each hid the output too, so a Codex session must unset those as well; and
with `CLAUDECODE=1` still set, adding `--reporter=default` showed it. Adding `--reporter=default`
is the simpler way to see the output.

Vite has a separate browser-console forwarding path. A902's 14 November 2026 receipt used
Vite 8.3.4 in `apps/till`:

```sh
pnpm exec vitest run src/till-app-device-management.test.ts -t 'does not leave the dialog busy when a step after the switch throws'
```

With `AI_AGENT` and `CLAUDECODE` set, the passing run printed a `[vite] (client) [Unhandled rejection]`
TypeError about reading `approvedProfiles` from null, with its stack. With both variables unset,
and again with every `CLAUDE*`, `AI_AGENT` and `CODEX*` variable unset, that Vite line was absent,
but Vitest still printed a bare `PromiseRejectionEvent`. All those runs passed. The finishing
review reported no printed rejection with both variables set and `server.forwardConsole: false`
in the till configuration; that last result is the reviewer's report. Dashboard already disables
forwarding.

On 16 November 2026 the owner asked “Turn it off everywhere”. All thirteen browser-package
Vitest configs now disable forwarding; twelve were changed that day, and dashboard already did.
When you add a browser package, set `server: { forwardConsole: false }` at the Vite level.
For an inline browser project without `extends: true`, put it beside that project’s `test`
block, so its browser server receives the setting. A one-off check of actual browser servers
under `AI_AGENT` and `CLAUDECODE` resolved all twenty configured browser variants, including fallback and touch
variants, to disabled forwarding. The same check before the edits found seventeen enabled and
three dashboard variants disabled. This does not silence Vitest’s own output. Worker and optimizer
qualification remain in the [remaining measurements bundle](../backlog/ci.md#bundle-vitest-settings-remaining-measurements).

## The setup optimizer comparison on Vite 8 was inconclusive

On 16 November 2026, macOS, Node v26.13.0, Vite 8.3.8 and Vitest 4.1.12, two fresh-cache
runs selected `apps/setup/src/main.popover.test.ts` and
`apps/setup/src/widgets/test-helpers.a11y.test.ts`. Each passed nine tests. One retained setup's
`optimizeDeps.include`; the other replaced only that list with `[]`. A temporary config imported
the real setup configuration; each arm used a separate empty external `cacheDir`, unlike CI's
normal cache location. Both ran through `scripts/run-with-deadline.mjs 180 --diagnostics`.

Neither arm logged an unexpected test reload or an outdated optimized dependency. Optimizer
metadata included `axe-core` and the popover polyfill in both; only the explicit-include arm
listed `lit/directives/unsafe-html.js`. Metadata shows optimization, not execution of each
entry. In particular, the startup case replaces the Popover startup function. This control
therefore does not establish that the include list prevents a reload, or that removing it
is sound for all setup files. Keep the includes. Dashboard, till and UI were not compared.

## There is no `tsx`, `esbuild` or `playwright` at the workspace root

The root `package.json` declares neither `tsx` nor `esbuild`, and `node_modules/.bin` at the root holds neither
(checked 2026-11-24); `apps/server` declares both. So `pnpm exec tsx` from the root says
`Command "tsx" not found`, and `node scripts/bundle-node.mjs` run from the root fails with
`spawnSync esbuild ENOENT`. Run them through the package that has them:
`pnpm --filter @waitron/server exec node ../../scripts/bundle-node.mjs …`, or `pnpm exec tsx`
from `apps/server`. Lanes lost time to this on many days in November 2026.

`tsx --eval` turns imports into CommonJS, so loading `apps/server/src/theme-defaults.ts` that way
fails with `define_import_meta_default.resolve is not a function`. This loads it (both run on
2 January 2027): `pnpm --filter @waitron/server exec node --import tsx --input-type=module --eval
"import './src/theme-defaults.ts'"`.

The root has no `playwright` either. Node looks for an imported package from the script's own
folder, not the folder you run it in, so keep a script that loads `playwright` inside `packages/ui`,
or run it there with `node --input-type=module --eval`.

## A test that passes in Vitest can still fail the push hook's typecheck

Vitest does not typecheck. Three shapes passed their tests and then failed the hook in November
2026:

- **A relative import of another package's source** fails with `TS6059` (file is not under
  `rootDir`). Import the package's public entry, or keep a local fake at the existing mock seam.
- **`Promise.withResolvers`** fails with `TS2550` where a package's TypeScript library is ES2022,
  although the browser and Node run it. Use the deferred-promise pattern the sibling tests use.
- **A new root `.mjs` test using a Node global** such as `URL`, `setInterval` or `clearInterval`
  fails lint with `no-undef`. Import it (`node:url`, `node:timers`) as the sibling root tests do,
  and run ESLint on the file before pushing.

## A child that loads the Stripe SDK writes a line to its error output under Claude Code

When `CLAUDECODE` or `CLAUDE_CODE_CHILD_SESSION` is set, stripe@23.1.0 writes a
`<claude-code-hint … />` line to standard error as it loads (`esm/stripe.core.js:139`). A test that
reads such a child's error output exactly removes both variables from the child's environment:
`packages/provisioning/test/child-environment.ts`, or a fixed variable list as in
`apps/server/src/first-fiscal-launch.test.ts`.

## A run that shows no `Tests` count is no evidence that anything passed

Measured 2026-10-03 with Vitest 4.1.11 in `packages/shared`: `vitest run src/capitalise.test.ts
--reporter=basic` printed no `Tests` line and exited 1, because `basic` is not a Vitest 4 reporter;
the same command with `--reporter=dot` printed `Tests 6 passed (6)` and exited 0. The logged command
was `vitest run <file> --reporter=basic 2>&1 | tail -3`, so stderr was in the pipe too. An unknown
reporter is a start-up error that Vitest prints followed by `console.error("\n\n")`, so the last
three lines are blank and `tail -3` showed only those, while the pipe's exit status was `tail`'s, 0
(read from the installed source, not run) — which is how it was once read as a clean pass
(2026-09-22). Two other causes were logged, not re-measured here: a `*/` inside a `/** … */` comment
(a glob such as `packages/*/drizzle/`) ends the comment early, so the file fails to parse and every
suite reports `Tests no tests` (2026-09-23); and a run started while another agent ran Vitest in the
same package of the same worktree printed `no tests` or nothing, and passed when re-run
(2026-09-29). Under a reporter that prints the count (`dot` is the one measured here), read the
count; treat a missing or zero count as a broken run and look at the INPUT — the command, the file,
what else is running — before the filter. Not every reporter prints the count:
`--reporter=hanging-process` ran a test, printed nothing and exited 0 (run 2026-10-03 in
`packages/shared`), and it is not the only one (a reviewer of #1139 ran other built-in reporters
that day that printed none), so with a reporter that does not print a count, read that reporter's
own result.

## An array value in `it.each` needs a wrapper

If your test's input is an array, wrap it in an object or a one-element row. Otherwise `it.each`
passes the array's members as separate callback arguments. A rejection test can then pass because
it sent one change instead of the invalid pair it meant to exercise.

Measured 2026-10-15 with Vitest 4.1.11 in the server package: `it.each([["in", "out"]])`
passed `"in"` and `"out"` as two arguments; `it.each([[["in", "out"]]])` passed the complete
array as one argument. The disposable `attendance-table.probe.test.ts` asserted both values through
`pnpm --filter @waitron/server exec vitest run src/attendance-table.probe.test.ts --reporter=verbose`
and reported `2 passed (2)`. The attendance parser's tables use one-element rows, including their
valid-pair controls.

For a parameterized case needing `ctx.skip`, use `it.for` and destructure an array row in its
callback rather than separate arguments. On Vitest 4.1.12, the remaining full-disk read cases’
`it.each(["floor", "delivery"])` callback passed with the small `hdiutil` filesystem available,
but crashed at `ctx.skip` when that filesystem was unavailable. Server typecheck guards the
callback type (TS2345); changing to `it.for` passed that check, the skip control and the real-disk
cases in `start-full-disk.e2e.test.ts`.

**Shelling out to git from a test**

## A test that shells out to `git` must clear `GIT_DIR` and its family

(`GIT_WORK_TREE`, `GIT_INDEX_FILE`, `GIT_COMMON_DIR`, `GIT_OBJECT_DIRECTORY`,
`GIT_ALTERNATE_OBJECT_DIRECTORIES`, `GIT_NAMESPACE`). Git exports `GIT_DIR` to every hook, so a
`mkdtemp` fixture that is isolated by hand writes into the real repo under `.husky/pre-push`: seven
fixture commits pushed three times, `user.name` rewritten in the shared config, and
`core.bare = true` set on the main checkout (`git worktree list` shows `(bare)`;
`git config --unset core.bare` restores it). Run such a suite once under `GIT_DIR` before trusting
it.

**Browser-mode tests**

## A width you set with `commands.setViewportSize` is not a width the component rendered at.

The components under test render inside vitest's own iframe. `commands.setViewportSize` resizes the
OUTER Playwright page and leaves that iframe alone: measured on 2026-09-20 while looking at the
dashboard's modifier screens, `window.innerWidth` inside the test read 414 — the default — after
calling it. `page.viewport(w, h)` is what resizes the iframe; the same measurement read 390 and 1280
through it.

Restore the width and height observed at the start of a browser case in its `finally`, rather
than a chosen desktop size. A669-5's review probe ran its first 390 px capture and then compared
the next case's viewport with the file's initial reading: restoring to 1280×768 changed that
reading from 414×896. Capturing and restoring the incoming dimensions made that probe pass.
The new cases preceded older accessibility cases, so their viewport cleanup changed what those
unchanged assertions exercised.

This is CLAUDE.md §1's "a measurement taken where both answers look alike measures nothing" with a
helper attached: a phone-width screenshot taken through the wrong helper looks like a phone-width
screenshot of a layout that copes, and is a desktop-width screenshot of one that may not. It cost two
separate agents on one branch. State the width you measured, not the width you asked for — read
`window.innerWidth` inside the test and put it in the report. A saved PNG's pixel width is not
evidence either: one session logged PNGs 333 and 1024 px wide after `page.viewport(390, …)` and
`page.viewport(1280, …)`, the frame scaled to the outer page (2026-09-26).

If a capture comes out shrunk, give the outer page more room in a throwaway config:
`playwright({ contextOptions: { deviceScaleFactor: 1, viewport: { width: 1700, height: 1200 } } })`
(reported on 21 December 2026), then check every PNG with `sips -g pixelWidth`. On 2 January 2027 a
1280×720 capture from `packages/ui` with its ordinary config came out full size.

`page.screenshot` takes the whole body even with `fullPage: false`: a 3,000-pixel-tall page in a
1280×720 viewport saved 3,000 rows in the same probe. For one screenful, put the screen in a
scrolling box as tall as the viewport, and check the picture's height too.

## A screenshot is saved only to a path Vite's `server.fs` configuration allows

`page.screenshot({ path: "/tmp/x.png" })` fails with `Access denied to "/tmp/x.png"`. In
`@vitest/browser-playwright` 4.1.11 the command behind it, `takeScreenshot` (`dist/index.js`),
passes the save path to `assertBrowserFileAccess`, which is Vite's `server.fs` allow check. The
workspace is allowed by default and `/tmp` is refused: on 2026-10-03 a reviewer saved a real
Chromium screenshot to `../../../review-shot.png` from `packages/ui` (outside the package, inside
the workspace), and the installed `assertBrowserFileAccess` with a real Vite config allowed a
sibling package's path and refused `/tmp/x.png`. Two sessions lost time to it a day apart
(2026-09-28 and 2026-09-29). Give a path relative to the test file under `__screenshots__/`
(`__screenshots__/look/a.png`, which lands beside it and which git ignores). Guard:
`scripts/screenshot-paths.test.ts`, weaker than its name — it parses only `*.test.ts` files under
`apps/` and `packages/`, reads each `${...}` in a path as one plain segment, fails a path it cannot
read as a literal, and passes unchecked a path outside the repository and any `.screenshot(...)`
call whose options are not an object literal written inline.

A second thing a widget harness does not inherit: icons are registered in each app's `main.ts`, which
a harness mounting one widget never loads, so `wt-icon` renders an empty box and a grip handle looks
like a missing cell. Register the app's icon set in the harness before reading anything into a blank
control.

Nothing guards the `/tmp` refusal or the icon registration.

## Browser passkey tests stub `navigator.credentials`, keeping the WebAuthn library real.

Preloading that library before the old module mocks reproduces `startRegistration is not a spy` and
`mockClear is not a function`; the credential stubs pass with the same preload. Do not rely on a
module mock replacing an already-loaded browser ES module. Evidence and limits: #303's commit
message.

A spy mock (`vi.mock(path, { spy: true })`) of the till's pricing module failed the same way in
main run 39515985837's `test-till (6)`, the only failed run among the last 200 CI runs in which that
test failed (one run's jobs could not be read). Six local runs of that shard's files on Vitest
4.1.11 all passed; the cause was not found. Where a browser test must see what code
hands a function, have the code take the function as a parameter and pass a spy around the real
one (`WorkingOrderStore`'s constructor, A943). Nothing guards it.

## Browser recovery tests read the native control inside a shared component.

A host's `checked` property can report the expected value while its inner checkbox remains visibly
wrong. The printer follow-up review reproduced that split by preserving the emitted change while
suppressing the host update; the old assertion passed and the inner-input assertion failed.
The station printers check reads the multi-select's rendered `aria-selected` options
in `packages/venue-service/src/dashboard/prep-stations-screen.test.ts`, “the station editor retains
printer memberships independently for each station”, rather than relying on the host values alone.

### Wait for the master-key field's PDF read

A test that chooses a recovery pack PDF in `wt-master-key-input` awaits the field's `pdfRead`
before reading the filled key or the refusal line. `pdfRead` is the read the real file-picker
event started, with the real reader, and it settles once the field shows its result. A one-second
assertion window is not the read's completion signal. Cost: on 19 October, A679's full fiscal run
failed a wrong-key case while a helper did not await the old key field's PDF import; a controlled
slow read reproduced it, and awaiting the import passed.

## A reopened polling dialog owns a new in-flight gate.

Reset that gate on close and guard its release with the request's generation as well as guarding
the response. Otherwise an old read blocks the reopened dialog, or its `finally` releases the new
read's gate. The printer review reproduced both shapes
(`apps/dashboard/src/screens/printers-screen.test.ts`, "starts a fresh agent read immediately after
reopening").

## A browser test using fake timers must advance an awaited animation frame or restore real timers first.

The printer modal close test stalled on its own paused `requestAnimationFrame`; asserting the
native dialog's closed state avoids mixing that clock with the browser's queued close event
(`apps/dashboard/src/screens/printers-screen.discovery.test.ts`, "closing Add printer…").
In [the 5 December mutation run](https://github.com/clintongormley/waitron/actions/runs/47481990867), the UI mutation setup's `afterEach` waited on a fake timer. Moving the table test's restore into its own `afterEach` passed all 606 cases in the isolated dry run.
`packages/ui-core` has the same hook since 26 December 2026 (D780).

## Wait for an opening section before clicking a choice inside it

A component's `updateComplete` resolves after its render, while a CSS height transition can still
move its contents. Wait for the frame that starts the transition, then the body's
`getAnimations().map(animation => animation.finished)`, before sending a pointer click.

A749, measured 2026-10-16 in real Chromium on macOS, Vitest 4.1.11: adding a 150 ms press-to-release
delay to `product-editor.nutrition.test.ts` produced 27 failures among 69 cases, including the original
“submission called zero times” assertion. A focused pointer trace recorded the Halal chip at y=657
on press and y=826 on release, with the disclosure's height animation running at both points. The
release and click paths no longer contained the chip; the draft still had no diet and Save stayed
disabled. Waiting for that animation kept the existing expectations and the delayed press.
The normal 12-case file and the same 69-case repetition passed with the wait. The trace identifies a mechanism that reproduces the
CI symptom; the original CI run did not retain pointer geometry.

A882, measured 2026-10-18 in real Chromium on macOS, Vitest 4.1.11: the separate
`product-editor.test.ts` opening helper still awaited rendering alone. Twenty repetitions of
its Vegan-only save case with a 150 ms pointer press produced three failures at the unchanged
`dietaryDeclarations` assertion. In those three traces the chip moved from y=631 to 756,
y=631 to 793, and y=647 to 810 between press and release. Each press path contained the chip;
none of the release or click paths did. The disclosure's height animation was running throughout.
That helper now also waits for the opening animation, and the case covers immediate and 150 ms
presses with the same draft and submitted-value assertions. This reproduces a mechanism for
A828's CI failure; that CI run retained no pointer trace.

Follow-up to #1864, measured 2026-10-19 in the running, seeded demo dashboard: 24 coordinate
presses on the exposed Vegan chip selected it, across 390 px and 1280 px, mouse and Chromium touch
emulation, with requested press delays of 0 and 150 ms (observed holds: 2 to 308.5 ms). The
disclosure was still opening at 23 presses. Each press and release reached the chip at the same
position; the disclosure body's `scrollTop` stayed zero. The probe scrolled with the wheel, then waited until the chip's centre was
hit-testable before pressing, without a locator scrolling the chip into view.

A separate ten-case probe used Playwright's locator click immediately after opening the section.
One press missed: before pointer-down, the disclosure body had scrolled 299 px inside a 19 px-high
clip. By release its scroll was 197 px, its height was 125 px, and the chip had moved from y=626 to
y=728. This is the difference the earlier widget trace did not measure: the automated click can
scroll the opening clip itself. The visible-target sample found no missed presses; it does not
establish every physical device or gesture. Both probes ran against the same product code, with
no test helper or API stubs. Receipt commands: `node
~/waitron-campaign-f/receipts/a882-person-tap-20261018-235902/real-taps.mjs` and the sibling
`locator-control.mjs`; their event traces and `verification.json` are retained beside them.

## A test waits for a browser grant by tracking the request, never by a fixed sleep.

Where the browser has Web Locks, the Payments screen asks for one before it reads a card reader's
status, and the read starts only after the browser answers. How long that answer takes is the
browser's business, so a test that sleeps a fixed time before reading the screen is betting on a
runner's speed. Nothing guards it.

That bet failed in CI, in `apps/dashboard/src/screens/payments-screen.test.ts`:

- **W59 (#1168).** PR #1165's run 37186851640 failed at line 2008 of the file as it then stood,
  with one reader-status call where the test expected two, and main's run 37188446283 failed its
  first attempt at the reordered-readers count. The fix waits for the call count to reach the
  expected number (`waitForReaderStatusCalls`, a `vi.waitFor`) before checking it.
- **A320 (#1342).** Main's run 37585788177 (job `test-dashboard`) failed "isolates a status request
  failure to its row": the second reader's row read `Checking…` where the test expected `Offline`.
  The file's shared `flush` helper gave the lock answer a fixed 10 ms. #1342 reports that with
  every grant made to reach the page 40 ms late, in real Chromium on the owner's Mac, the old file
  failed 29 of its 109 tests (this one with the CI failure's `Checking…`) and the new one passed
  all 109.

A320 wraps `navigator.locks.request` for the whole file, recording each request the page makes, and
`flush` now waits (`lockGrantsSettled`) until each one has been granted or is queued behind one of
the page's own callbacks that still holds its lock. That wait moves to the next task through a
`MessageChannel`, not a timer, so fake timers do not hold it up. Its accepted limit,
from #1342's review: it counts only this page's own lock holders, so a lock another page held and
never gave back would keep `flush` waiting until the test's timeout.

## A held press can reach pointer-up before its hold timer runs

A891's main CI failure (`39180066136`, c55a1a6ad) occurred before Escape: the held press
left no `till-product-info`, and attaching its close listener threw. That run retained no
pointer or timer trace, so the mechanism below is a reproduction, not a measurement of that run.

Measured 2026-10-19 in real Chromium through Vitest 4.1.11 on macOS: a 650 ms native press,
with 500 ms of synchronous renderer work starting 400 ms after pointer-down, reproduced that
missing window in three of three diagnostic cases. Pointer-up's event timestamps were 652–667 ms
after pointer-down, but its handler ran before the overdue hold callback; the dish was added once.
`Gestures` now checks the input event timestamps at release when the hold timer has not run.
The gesture boundary tests cover 499, 500 and 650 ms without running the timer. The nutrition
suite keeps every Escape assertion with and without busy rendering, and checks a queued short
press still adds once. Run `pnpm --filter @waitron/ui exec vitest run src/gestures.test.ts` and
`pnpm --filter @waitron/till exec vitest run src/widgets/menu-browser.nutrition.test.ts`.

The separate shuffled-shard run (`--shard=2/2 --sequence.shuffle --sequence.seed=891`)
passed nutrition but failed `basket.test.ts`'s custom fractional-unit label check. In the
installed disposable checkout at unchanged base `d5230d32d3a111206e29238f0cc029cdfbddb872`,
`pnpm --filter @waitron/till exec vitest run src/widgets/basket.test.ts --sequence.shuffle
--sequence.seed=891` failed the same check (1 failed, 66 passed); without the shuffle options,
all 67 passed. That finding remains separate in the backlog; A891 changes no basket assertion.

The A891 review also found a separate move/pinch gap. Four disposable gesture probes ran
unchanged at base `d5230d32d3a111206e29238f0cc029cdfbddb872` and the A891 candidate:
with the hold timer withheld, a move 20 px at +700 ms pans instead of holding and dragging;
a second pointer at +700 ms enters pinch without reporting hold cancellation. Controls that
ran the timer first reported the hold/drag/drop and hold/cancel respectively. Both trees
returned all four expected observations. Native-device reproduction remains unverified;
this is recorded separately rather than widening A891's stationary-release fix.
Fixed 2026-11-16: an overdue hold now also runs first on a late move and a late second
pointer, pinned by "a $duration ms press that moves before a queued hold timer runs" and "a
second pointer $duration ms into a press, before a queued hold timer runs" in
`packages/ui/src/gestures.test.ts`.

## A browser test waits for a dialog's close event, not a timer

`wt-dialog` (`packages/ui-core/src/components/wt-dialog.ts`) sends `wt-close` only from the browser's own
native `close` event, and many screens act on `wt-close`: a cancel reported to the server, a dialog
removed, a form reset. Chromium queues that native event for the next rendered frame
(`ScheduleCloseEvent` calls `EnqueueAnimationFrameEvent`, `html_dialog_element.cc:454-458` at tag
153.0.8010.12, the build Playwright 1.63 ships). A441 (#1477) measured it in the
`mcr.microsoft.com/playwright:v1.63.0-noble` image with frame production under manual control: with
no frame sent, a closed dialog's close event had not fired after 1.5 s while timers kept running;
one frame later it fired.

So a test that clicks Cancel or presses Escape on such a dialog, and then gives `vi.waitFor` its default one second
to see the effect is betting on the runner producing a frame in time. One such test in
`apps/dashboard/src/screens/devices-screen.test.ts` failed A441's CI with "Number of calls: 0", and
holding the Pair dialog's close back 1.2 s reproduced it. A452 changed such tests to wait for the
dialog's `wt-close` first, with their assertions unchanged; `wt-dialog` itself was left alone by the
owner's decision (2026-10-09, A452: fix the tests, not the dialog). Holding the Pair dialog's native close back 1.5 s, the old wait failed and the new
one passed after 1617 ms. Nothing guards the rule across suites.

The same gap catches a test that waits for the dialog to LOOK closed and then checks what the closed
screen refuses. `wt-dialog`'s `open` turns false as soon as a close is granted, and a screen that
acts on `wt-close`, as the finish-table dialog does, learns of the close only when that event
arrives. Measured 2026-10-20 in A927, on Vitest 4.1.11, on
`apps/till/src/widgets/finish-table-dialog.ts`: after `requestClose("cancel")` resolved, a scripted
`.click()` on the confirm button still sent a choice, with no close reported yet; a real
`userEvent.click` on the same button was refused, "element is not visible". Its test polled
`wt-dialog.open` and then clicked; with 16 `yes` processes loading an 18-core Mac, that failed 3 of
42 runs at the "nothing sent" check, and waiting for the screen's own close event first failed none
of 90.

## A browser test sees a push through `pushState`, not `history.length`

Chromium stops `history.length` at 50. Measured 2026-10-14 in A506-12's run-it review, in
`packages/venue-service`'s Chromium browser project on Vitest 4.1.11: one test called
`history.pushState` 60 times and then read `history.length` as 50. Once the tab's history is that
full, a check that compares the count before and after cannot see a push. A506-12 met it when its
suite ran beside other test files in one browser: a "new history entry" check failed with "expected
50 to be 51", and its "no history entry" checks would have passed whatever the screen did. The
2026-10-05 unsaved-changes audit had met it first. A test spies on
`history.pushState` and `history.replaceState` and reads their calls instead, as `writtenPaths` and
the retired-address cases in `packages/venue-service/src/dashboard/prep-stations-screen.test.ts` do.
Guard: `scripts/no-history-length.test.ts`, weaker than its name. It reads the syntax of each
`.test.ts` file under `apps/` and `packages/` as text, without types, and flags `history.length`,
`window.history.length` and `globalThis.history.length`. A read through another name for the
browser's history (`const h = history; h.length`), `history["length"]`, or one in a helper file that
is not a `.test.ts` is unseen.

## The mouse cursor belongs to the shared page, so a hover outlives the test — and the file — that moved it.

In browser mode every test file in a worker runs in its own iframe but shares ONE browser page, and
the cursor position is the page's. So `userEvent.click` or `userEvent.hover` parks the real cursor at
those coordinates for every test that runs afterwards, in that file and in every file scheduled after
it in the same worker. Whatever renders under those coordinates next is `:hover`ed with nothing in the
test asking for it, and Blink re-evaluates that after layout, so it lands on a freshly mounted element
even though no mouse event was sent. Before A319, `wt-button`'s secondary and ghost hover rule
dimmed text with `--wt-opacity-hover`, which could make an axe scan report a colour-contrast
violation. A319 replaces that dip with a border accent; the reset still keeps tests from inheriting
another test's pointer state. Before A306 the rule dimmed primary and danger buttons too, which is
what the measurement below caught.

Measured, 2026-09-13: `test-dashboard` failed three times on PR #350 on
`floor-screen.a11y.test.ts`'s "renders accessibly with empty lists" (light theme) — always
`wt-button[data-add-zone=""]`, always `#fefefe` on `#3f83ed` at 3.66:1. `#3f83ed` is no design token.
It is `--wt-color-primary` `#1f6feb` at opacity `0.85` over the light `--wt-color-bg` `#f7f7f8`, and
`#fefefe` is `--wt-color-on-primary` `#ffffff` composited the same way — all six channels exact. The
failure was reproduced locally by running a file that hovers a `wt-button` immediately before the
untouched `floor-screen.a11y.test.ts` in one worker (`--no-file-parallelism`): the same one test of
the eight failed, with the same element and the same two colours.

2026-10-11: A429 slice 5 removes the old dashboard floor screen and its
`floor-screen.a11y.test.ts`. The measurement above records the screen that existed at the time.

The fix is a reset in the shared harness, not in the test that happened to be scanned:
`apps/dashboard/src/widgets/test-helpers.ts` calls a `parkPointer` browser command
(`apps/dashboard/vitest.config.ts`) in a `beforeEach`, which moves the Playwright cursor to `(-1, -1)`
— outside the viewport, so no element can be under it. **`userEvent.unhover()` cannot do this job**:
@vitest/browser implements it as a hover of `html > body`, which parks the cursor in the MIDDLE of the
page, on top of whatever the next test mounts. Guard:
`apps/dashboard/src/widgets/pointer-reset.test.ts`, proven by deleting the `beforeEach`. Cost of the
reset, measured over the package's 1,827 tests: about 0.5s of a 6s run.

`apps/till` gained the same reset, in its own `apps/till/src/widgets/test-helpers.ts`. `packages/ui`
has one too, but only in `packages/ui/src/a11y-helpers.ts` — so the `*.a11y.test.ts` files get it and
the behavioural suites, which import `packages/ui/src/test-helpers.ts` instead, do not. Two of
`packages/ui-core/src/components/wt-button.test.ts`'s hover tests end with the cursor still on the button,
and those suites drive the real cursor a lot, so the same latent failure lives there, unpaid for so
far. `packages/adjustments`, `packages/fiscal-verifactu`, `packages/media`, `packages/staffing`
and `packages/venue-service` register `parkPointerCommands` in their vitest configs and DO get the
reset, through `packages/ui`: their a11y suites (`packages/adjustments/src/dashboard/reasons-screen.a11y.test.ts`,
`packages/fiscal-verifactu/src/dashboard/certificate-card.a11y.test.ts` and
`certificate-dialog.a11y.test.ts`,
`packages/media/src/dashboard/image-library.a11y.test.ts`,
`packages/staffing/src/dashboard/staff-roles-screen.a11y.test.ts` and
`packages/venue-service/src/dashboard/departments-list.a11y.test.ts`) import
`packages/ui/src/a11y-helpers.ts`, whose top-level `beforeEach` runs `commands.parkPointer()`.
Each of those packages' vitest configs says so in a comment beside the registration.

## Keep the touch tooltip case in its own browser instance

Both `packages/ui/vitest.config.ts` and `packages/ui-core/vitest.config.ts` run their
`src/**/*.touch.test.ts` files only in the `chromium-touch` instance with `hasTouch` enabled.
The desktop instance excludes them. UI Core runs the icon button touch test. In Linux probe
[43281279397](https://github.com/clintongormley/waitron/actions/runs/43281279397), disabling runtime
touch emulation left hover and fine-pointer media false: the following component tooltip assertion
failed (1 failed, 14 passed). Explicit media restoration also failed in
[43281857420](https://github.com/clintongormley/waitron/actions/runs/43281857420). Separate profiles
passed all 15 original cases in
[43283623327](https://github.com/clintongormley/waitron/actions/runs/43283623327). No runtime touch
toggle is needed.

The two instances are split by file, never by `testNamePattern`: Stryker's Vitest runner (10.1.1)
sets every project's `testNamePattern` to its own filter, or clears it for the initial run, so a
name filter left the touch instance running every case in its file. The desktop tooltip case then
failed there and stopped mutation shards 24, 26 and 27 of
[43369710774](https://github.com/clintongormley/waitron/actions/runs/43369710774). An instance's own
`exclude` replaces the root `test.exclude` (Vitest 4.1.12's `cloneConfig`), so the desktop instance
repeats the root list. Keep the touch test's `iconButton()` fixture in
`packages/ui-core/src/icon-button-test-helpers.ts`. Adding the icon button import to the common
test helper would also make tests that use that helper candidates for icon button mutation runs.

When tracing a failure, preserve test ordering: enlarging this file moved it earlier in Vitest’s
size ordering and hid the failure in three diagnostic runs. Restoring its original sorting rank
reproduced it with tracing in
[43280418238](https://github.com/clintongormley/waitron/actions/runs/43280418238).

`chromium-scaled`, like `chromium-touch`, is split off by file: it runs
`packages/ui/src/components/wt-data-table.scaled.test.ts` at a `deviceScaleFactor` of 1.5, which
applies to the whole browser context.

## Dispatch events when testing a `composedPath()` guard.

An undispatched `KeyboardEvent` has an empty path, so a missing-action test can pass at the
input-type guard without reaching the branch it claims to check. Exercise the event from the real
input and prove the target guard by deletion. Receipt: `packages/ui-core/src/submit-on-enter.test.ts`
(UI keyboard review, 2026-09-06).

## A scripted click runs microtasks only after the whole dispatch

In Chromium, a click started from script (`element.click()`) runs every listener before any
pending microtask runs; a click from a real pointer (`userEvent.click`, a Playwright mouse
click) runs them after each listener. So an update one listener schedules — a Lit re-render, a
`queueMicrotask` — has already happened when a later listener sees a real click, and has not when
it sees a scripted one.

Receipt (A505): the Menus list's Duplicate click handler marks the menu as being copied, and the
screen's next render, in a later microtask, draws the item disabled; `wt-row-actions` used to read
the item's disabled state when the click bubbled to it, after the handler. Every scripted test closed the menu; on the dev stack a Playwright mouse click left it open.
The `wt-row-actions.test.ts` case "closes under a real pointer click when the handler disables the
action through a later update" and the `menus-screen.test.ts` case "closes the row's menu on a real
click on Duplicate, though the click disables the item" each failed against the old component. The
component now judges the click in the capture phase, before the action's own listeners.

## Test an inline Escape warning with the native keypress.

An inline editor that opens a confirmation from `keydown` must cancel Escape's default action as
well as its propagation. On 2026-10-06, W69's printer and Settings choice tests could open the
warning and then observe it closed after the same native Escape. Dispatched events had not exposed
that browser action. The handlers then called `preventDefault`, and the printer regression
observed that the actual keydown was cancelled and the warning stayed open until a subsequent
answer.

**Historical receipt, 2026-10-10:** slice 4 Part B removes the fallback editor; the minutes
editor and its native Escape checks remain. The experiment below describes the earlier two-editor
shape, rather than a deletion control for the current screen.

**2026-10-11, A507 part 1:** the Settings tab is gone, and with it the minutes editor and
`prep-stations-screen.settings-unsaved.test.ts`, so the command below no longer runs. The minutes
are now edited in the station editor, a dialog rather than an inline editor.

Receipt, 2026-10-10: the two Settings cell editors in
`packages/venue-service/src/dashboard/prep-stations-screen.ts` (the fallback choice and the minutes
fields) each call `event.preventDefault()` on Escape, and the case “native Escape keeps the Settings
%s warning open until the next answer” runs one field of each. With the minutes editor's call
deleted,
`pnpm --filter @waitron/venue-service exec vitest run --project browser src/dashboard/prep-stations-screen.settings-unsaved.test.ts -t "native Escape keeps"`
failed the `warmAfterMinutes` case in 6 runs of 6. With the fallback editor's call deleted instead,
the `fallback` case failed in 5 runs of 6 and passed once, so a single green run does not prove that
call is present. Each failure was `AssertionError: expected false to be true`; where the location
was read, it was line 589, the wait for the warning to be open after the first native Escape. With
both calls restored, both cases passed. The case covers these two Settings editors; it does not audit
every inline Escape handler.

## Position a native popover before its first paint.

In Chromium, positioning from the asynchronous `toggle` event left the row menu at `(0, 0)` for its
first frame. Open it synchronously, then measure and position it; the first-frame regression is in
`packages/ui/src/components/wt-row-actions.test.ts`; the dashboard wrapper retains its compatibility
tests.

## A placement check measures a box at its final size, with room for CI's fonts

The Calendar's day box is placed again when its content changes, and on CI's fonts it was taller
than on macOS. On 2026-10-16 the Year view's date-box check
(`a date opens its box over the real Year, from that date's month` in
`packages/venue-service/src/dashboard/opening-hours-screen.test.ts`) failed 3 of the 7 main runs
that ran it between 15:53 and 18:46 UTC, each at 276 px against a 1 px bound. PR #1814's logging
on CI showed the filled box 232 px tall; the same box was 185 px tall on macOS and 191 px in
`mcr.microsoft.com/playwright:v1.63.0-noble`. 10 December sits on the page's last row with 197 px
below it, so the filled box rightly opened above the date (`placePopover`'s flip). In the same CI
log the "Loading…" box (116 px) was first placed below the date and the filled one 10 ms later,
before the click command returned; the check measured whichever placement had run, so it raced the
month's answer.

So: wait for the content that sizes the box before measuring it, and give the trigger room, on the
side the check expects the box, that a larger font still fits, or the check measures font metrics
and timing rather than placement. A control that forced the box to 240 px only once filled (wrapping `show`) failed the
reordered check five times in five without the added room, and passed five times in five with it.

## A check of what fits on a phone draws in a font loaded from a file

The page's `system-ui` is San Francisco on macOS and DejaVu Sans on CI's ubuntu-26.04 runner. On
2026-11-13 the Ready bar's "three short-named tables fit without scrolling at 390 px" cases
([Ready bar tests before removal][historical-ready-bar-tests]) passed on macOS and failed every
warning case in CI run 43397178586, at `expected 189 to be less than or equal to` 160, 150, 172
and 162. DejaVu Sans, copied from Debian trixie's `fonts-dejavu-core` and loaded into the test on
macOS, gave the same six numbers. A phone draws Roboto or San Francisco, so those cases measured
CI's font rather than the bar. Such a check now draws in `PHONE_FONT`, on the till with
`usePhoneFont()`, or by setting `--wt-font-family` after `loadPhoneFont()` (both in
`apps/till/src/widgets/test-helpers.ts`), which loads the server's variable Noto Sans file. Measured that day for the three entries beside "Ready 10 min" at 390 px: Noto Sans
164 px of the 172 the strip has, San Francisco 166 of 172, Roboto 164 of 181, DejaVu Sans 189 of
150. With A1105's narrower padding and gap reverted, the Noto Sans check failed all six
warning cases (196 px against 164 to 183). With it pinned, the file passed on macOS and in a
`node:26-trixie` container with Playwright's Chromium, where `fc-match system-ui` names DejaVu Sans.

[historical-ready-bar-tests]: https://github.com/clintongormley/waitron/blob/646f1e131ee38283b1bf1096a6cd961bf437f4e5/apps/till/src/screens/till-floor-screen.ready-bar.test.ts

`packages/ui/src/test-helpers.ts` exports the same `PHONE_FONT` and `loadPhoneFont()` for the
shared components' checks (`wt-course-heading.test.ts`'s layout cases), loading a subset of that
file kept inside the ui package (see
[the next section](#a-mutation-tested-packages-tests-reach-only-files-inside-it)).
`packages/ui-core/src/test-helpers.ts` exports the same two for the selection bar's tests, with its
own copy of the subset.

The font alone is not enough where a check has less than a pixel to spare: Linux's Chromium puts
each glyph at a whole pixel, macOS's at fractions. On 2026-11-28 CI run 46130471883 failed "every
tile is 76 px tall at 719 px" and "84 px tall at 720 px" (`apps/till/src/widgets/menu-tiles.test.ts`,
86.171875 px) and "fits 3 automatic columns at 360 px and 130% text"
(`menu-browser.home-columns.test.ts`, "verduras" on two lines), all in Noto Sans. In the container
above, "Nothing matches" in the tiles' 12 px semibold measured 103 px against the 102 the tile
holds, so the filter notice took three lines; macOS measured 101.17. With `text-rendering:
geometricPrecision` on the text, the container measured 101.17 too and the three cases passed. A
native button resets `text-rendering` for what it holds, so setting it on the test's host does
nothing inside a tile: `placeGlyphsFractionally()` (`apps/till/src/widgets/test-helpers.ts`) sets it
on every element of the widget's shadow root.

## A mutation-tested package's tests reach only files inside it

Stryker runs a package's tests in a copy of that package at `<package>/.stryker-tmp/sandbox-<random>/`.
A relative path that climbs out of the package then climbs out of the copy instead, to a place
where nothing is: the `../../../apps/server/src/assets/invoice-noto-sans.ttf` that `loadPhoneFont()`
in `packages/ui/src/test-helpers.ts` used to name lands at `packages/ui/apps/server/…`, and the run
fails in its first, unmutated pass. The ui tests now load
`packages/ui/test/fonts/phone-noto-sans.ttf` (ui-core's load a copy in
`packages/ui-core/test/fonts`), a subset of that font whose size, checksum and build
command are in [the Noto Sans README](../../deploy/third-party/noto-sans/README.md#ui-test-phone-subset).

Receipt, from the commit that moved the font: from `packages/ui`,
`pnpm exec stryker run --mutate src/components/wt-icon.ts:75-80` on unchanged main (0332bbfbec)
finished its first pass with the 25 "A network error occurred." failures in
`wt-course-heading.test.ts` that the nightly mutation-ui run had shown; with the package's own copy
of the font it printed "Initial test run succeeded. Ran 4360 tests", with no network errors.

`scripts/ui-test-assets-inside-package.test.ts` refuses a relative path in `packages/ui` or
`packages/ui-core` that resolves outside its own package when it is one string literal in
`new URL(…, import.meta.url)`, a static or bare `import`, an `export … from` or an `import(…)`,
dropping any `?url`, `?raw` or `?inline` query first. It reads only `.ts` files under those two
packages' `src` and `test`: not their root files (such as `vitest.config.ts`), not
`packages/ui/demo`, not `.mjs` files, and no other package. A path held in a variable, a `fetch(…)`,
an `import.meta.glob(…)`, an `import(…)` with a second argument, `vi.mock`, `vi.importActual`,
`import.meta.resolve` and a path that climbs out and back in under the package's own folder pass it. It also refuses such a path written in a comment, in a string, or in an
`import type`.

## A check of what an observer's first report does polls for it, never counts frames

On 2026-10-29 "shows the first tab at the strip's start when the strip comes back after the Floor
had one zone" ([room tab tests before removal][historical-room-tab-tests]) failed two of #2238's
three CI runs at `expected 50 to be close to 6`, 44 px being the start room the Floor scrolls the
strip past. The strip comes back already marked as overflowing, before its tabs are drawn, so
`#restStrip` in `till-floor-screen.ts` finds nothing to scroll and waits for a retry. The only
retry that can land inside the test's two `requestAnimationFrame`s is the intersection observer's
first report, a separate task; the resize observer's retry is queued for a frame and runs after the
test's second frame callback. Debug logging on a run under CPU load had that report land 0.5 ms
before the second frame finished. A stand-in that delivered the report two frames late failed the
two-frame check with CI's numbers, and passed a poll on the first tab's place, the resize observer
having rested the strip. With both observers silenced the poll failed too, as it did with the
Floor's scroll deleted, so the poll still catches a strip that never rests. That CI's runs met a
late report is inferred from these runs; the failing runs logged nothing that shows it.

[historical-room-tab-tests]: https://github.com/clintongormley/waitron/blob/646f1e131ee38283b1bf1096a6cd961bf437f4e5/apps/till/src/screens/till-floor-screen.zone-tabs.test.ts

So: when the outcome hangs on an observer's report, poll for the outcome. Two frames guarantee only
the frames.

For a guarded Back or Forward traversal, poll for the resulting screen state: Your profile’s device-editor retention test reproduced an intermediate address with the modal still open when the guard’s restoring `history.go(1)` was held for 200 ms. On the till, a closed window's history step goes only after the window has, so the window closing is not the end: wait for the address the test expects, and for the entry too with `settledAt` (`apps/till/test/window-back.ts`) when the test reads the entry or presses Back next.

### Back pressed before a window has its history entry

The till draws a window over an order first; `schedule()` in `apps/till/src/order-window-steps.ts` adds
its history entry in a later task. A test that polled only for the page and then called `history.back()`
could land between the two: the page stayed open, and "makes the receipt of a bill overpaid a full invoice
from its menu" failed on main's nightly run 52884894751 and on #7943. #7973 had
fixed another of these, "goes back to the order, closing nothing". With the page caught as soon as it was
drawn, ten cases of `till-app-close-paid-bill.test.ts` gave 8 failures: four lost their Back, and four
failed on the move the case before had left unfinished. The other two pressed Back after the entry was
there, and passed. With `pageEntry` first, all ten passed. In `till-app-close-counter-bill.test.ts`,
"gives focus back to Change when staff leave the customer's page" lost all 10 Backs it pressed that way,
and passed 20 times with the wait.
The unsaved-details case that presses Back in `till-app-advance-full-invoice.test.ts` had the same gap: its
Back was pressed on Pay's own entry, and it failed.

**Guards that read the whole tree**

## Source scanners check filesystem type as well as the filename suffix — select files, not just paths ending in `.ts`.

Vitest stores failure screenshots in directories named `*.test.ts`; treating those directories as
TypeScript files made the vocabulary guard throw `EISDIR` after browser failures. A failing browser
test creates a screenshot directory named after its test file, and the vocabulary guard tried to
read that directory and failed with `EISDIR` after an intentional TDD failure. The vocabulary guard now takes its files from `git ls-files`, which lists no
directory; regression: `scripts/english-only.test.ts`, "reads tracked text files only…".

*(This heading merges two copies of the same rule that appeared separately in section 4 of
CLAUDE.md — same incident, same fix, same regression test.)*

## A guard that reads the whole tree belongs in the ROOT Vitest project (`scripts/`)

The `root-guards` and `root-process-guards` jobs run that project. A package-resident guard
only runs when its package is in scope, and most pushes never reach `packages/db`. Two costs of
living there: the root project does not typecheck (§2), and a module tested only from there must be
in the root `coverage.include` IF IT IS TO BE MEASURED AT ALL, and excluded from its package's.
That `include` is one file-type glob (`scripts/**/*.mjs`) plus the explicit paths added beside it,
so root-level source of another type is
measured only when somebody names it, suite or no suite — `scripts/dev-server-proxy.ts`,
`scripts/check-english-only.ts` and
`scripts/personal-log-scan.ts` are such files today. [CI and gates](ci-and-gates.md) records the cost
of including the dev server proxy.

## Prove a guard by deletion, and confirm a negative control fails for the reason you think.

Delete the guarded code, run the guard, and check that it fails with the message the guard was
written to report, not some other breakage.

## A proof by deletion says nothing about what the guard wrongly REFUSES, and that needs its own case.

A write-queue re-entrancy guard written as a flag passed every case in its own file, including the
one about queued callers (whose three callers are dispatched in ONE tick, before any body starts, so
the flag is still false when each checks it), and turned every concurrent request in
`packages/payments` into a 500. The distinction the flag could not make — nested INSIDE a running
body, versus merely waiting BEHIND one — is now read from asynchronous context, and the missing case
is the second caller in `packages/store/src/write-queue.test.ts` ("serves a caller that arrives after
another body has already started").

Deletion shows the guard catches what it was written for; only a case in the other direction — the
legitimate call that must still be served — shows it is not too wide.

## A proof-by-deletion belongs to the SHAPE of the code it was taken against.

Restructure that code and the deletion can stop failing, with every test still green and nothing
saying so. Re-run the control after the restructure, and move the proof to whatever still catches it.

The instance (2026-09-21). `packages/printing`'s agent pull used to claim jobs in two statements —
a locking selection, then an `UPDATE` keyed only on the ids it returned — and
`runtime.race.test.ts`'s header recorded that deleting the lock let a second agent re-claim the
first agent's row and print the job twice. Then the pair became one statement. With the locking
clause removed from `packages/db/src/job-claim.ts` and nothing else touched,
`pnpm --filter @waitron/printing test -- runtime.race runtime.reclaim` read **5 passed**, against
both the first and the shipped version of the one statement: the old proof held for neither. The
suite that did fail on the shipped version, `packages/db`'s PostgreSQL-era job-claim suite, was
deleted on 2026-09-22 with the database engine it ran against (read it with
`git show aabdde6a8^:packages/db/src/job-claim.pg.test.ts`). Today's `job-claim.ts` has no locking
clause to delete.

## Measure the old version in a throwaway worktree, never by swapping files in the working one

Each way of swapping the old version in and back out cost work:

- `git stash push -- <path>` makes no stash entry when that path has no uncommitted change, and the
  stash list is shared by every worktree of the repository, so the `git stash pop` that follows
  takes whatever entry was already there. On 2026-09-18 that was the owner's work in progress,
  applied with conflicts into a campaign worktree; it survived only because the pop failed and kept
  the entry.
- `git checkout <path>` restores from the index, so it throws away an unstaged rewrite of the
  same file along with the probe, silently and with exit 0. On 2026-09-18, during review fixes on
  #413, it reverted a rewritten test file to its committed version.
- A swap back to `HEAD` meant deleting new, untracked files by hand so the baseline run would not
  see them, and a snapshot built from `git status`'s modified lines alone had nothing to restore
  them from. On 2026-09-22, on the F1 flip branch,
  three new test files were lost this way.
- A probe appended with Python's `rstrip()` and then removed leaves the file without its final
  newline, which `prettier --check` fails while `git diff` shows the last line removed and
  re-added with the same text, marked only by `\ No newline at end of file` (F1 branch,
  2026-09-22).
- Two agents that pick the same hand-named folder under `/tmp` write over each other's files;
  `mktemp -d` gives each a folder of its own.

On 2026-10-03 a reviewer of #1139 ran two checks in a disposable repository: a stash made in
one worktree appeared in the other's `git stash list`, and the remedy worked — a detached
`git worktree add` held the old content while the original working file kept its uncommitted edit.
Nothing else here was re-run.

**The remedy.** `git worktree add --detach <dir> <base-sha>` (a measuring copy, not a feature
worktree: run `pnpm install` in it before running tests, and `git worktree remove` it after) gives
the before state without touching your edits; a copy set aside that cannot be avoided goes in
`mktemp -d`.

## Vitest's default coverage exclude list is empty, and `include`/`exclude` replace rather than merge.

`coverageConfigDefaults.exclude` is `[]` in 4.1.11 and the object has no `all` key; in 3.2.7 it was a
17-entry list — `**/[.]**` among them — with `all: true`. Besides that
list, Vitest 5.1.2 always leaves out setup files, test files, config files and `node_modules`. What else scopes a package's report is its own `coverage.include`. The provider still drops four
things in code rather than as globs (`@vitest/coverage-v8@4.1.11`'s `dist/index.js`): anything whose
URL is not `file://`, anything under `node_modules`, and vitest's and vite's own client chunks.

The failure this section was written for is about the exit code rather than about the default list,
so it still stands. The root config's first version measured `All files | 0 | 0 | 0 | 0`, wrote
`"Unknown"` percentages and **exited 0** with the thresholds intact — that was a Vitest 3 run whose
`include` pointed inside a dot-directory the default list swallowed. Whenever a config's numbers
could plausibly be nothing, read the per-file table, not the exit code. (The root config now carries
no `exclude`.)

## Use the `/* v8 ignore start */` … `/* v8 ignore stop */` pair, not `/* v8 ignore next */`

Measured both ways for #437 (2026-09-19) on `packages/sync-enrolment/src/migration-tables.ts` as it
stood then, with two guard pairs (#511 later added a third), under `@vitest/coverage-v8@4.1.11`: with
the pair the package read 2 of 2 branches and passed; with the same two guards marked `next` it read
4 of 6 and failed the package's branch bar. Whether `next` can ever work is not established — the
provider's `ast-v8-to-istanbul@1.0.6` does parse `next` hints — but it did not here, and it fails
silently, with no message naming the marker. Nothing guards it.

## `errors.ts` reachability is guarded once, in `scripts/errors-reachable.test.ts`,

which discovers every `packages/*` shipping `src/index.ts` + `src/errors.ts` and text-walks the
import graph from the barrel. The thirteen hand-copied per-package versions were deleted on
2026-08-11: six of them (the "construct an `AppError`" shape) passed with `errors.ts` fully
unreachable. It now blanks comments with `blankComments` before reading imports. The regression
case puts both line and block commented imports in a synthetic barrel and expects no edge; a
separate case checks that a real import after `"/*"` inside a string remains reachable. The shared
reader guesses whether `/` opens a regular expression, so a wrong guess can still hide code or
expose a comment. An import-like string can still fake an edge, and dynamic imports are not followed.

`scripts/module-seams.test.ts` uses the same reader before its text match. Its synthetic line and
block comment case expects no regime import; its existing positive controls still find real imports.
An import-like string and the shared reader's regular-expression guesses remain outside that proof.

**What makes a test prove nothing**

## Test public recovery links through the real boot modes that serve them.

Mounting a route on a bare Hono app cannot establish that trading or recovery boot installs it.
B1's standalone route tests passed while the real trading listener returned 404; the boot
regressions now request the real listeners: `apps/server/src/boot.test.ts` fetches the trust page
and the CA certificate, and `node-entry.test.ts` fetches the recovery listener's trust page.

## Test provider HTTP refusals through the real client, as well as a throwing fake seat.

The dashboard request primitive retains structured details as `{code, params, status}`; the till
client flattens them. On 1 November 2026, W41s-7's new recovery-refusal checks initially threw flat
`reason` fields and passed against matching UI code. Replaying HTTP envelopes through the real
`createRequest` exposed three failures. The component now reads `params.reason`, and the checks
exercise the HTTP parser. Read the client boundary before choosing a refusal fixture's shape.

The SumUp unpair route's fake proved that a thrown error preserved the local reader, but the HTTP
client silently accepted 401/403/409. The reader-deletion regressions now reject those responses
and separately retain the already-absent 404 retry
(`packages/payments-sumup/src/sumup-client.test.ts`).

## Local reactivation cannot restore a removed provider registration.

Reader Enable initially accepted a row after Unpair had removed it at SumUp. Successful unpair
records a local marker which only provider-verified adoption clears. A1484 removes Enable; the
provider-list refusal and the adoption-during-unpair cases in `apps/server/src/payments-api.test.ts`
check that Add still requires the provider to list the reader and is refused while Unpair or Delete is at the provider.

2026-12-05 (A1854 1b): the card reader Unpair route is gone; the provider-list refusal and the
adoption-during-delete cases in `apps/server/src/payments-api.test.ts` carry these checks.

## A fixture no check reads is unverified data, and a green suite resting on it proves nothing about the records production can build.

`@waitron/verifactu`'s `validate` had no production caller, so the shared alta fixture had drifted
into a record AEAT would reject — a full invoice naming no recipient — with the whole
`fiscal-verifactu` suite green on it. Cost: every operator-typed field reached the append-only
`registros_facturacion` unchecked, and the bad fixture had been masking a real production defect
(`recordSale` built an F1 and never filled in `Destinatarios`); correcting it took 42 tests from red
to green across eight files and left three red that were the bug. When a fixture describes
something an authority will judge, run the real check over it. Pointer:
`packages/fiscal-verifactu/src/chain.record-validation.test.ts`.

**2026-11-22.** A1308 fiscal 1 renamed the fiscal records table in this example to `verifactu_records`.

## `toMatchObject` checks only the keys you list.

A key you never list is never checked at all; `toEqual` is what put `memberOf` under a matcher for
the first time.

## A page asserted as a STRING, or reached only through its API, has nothing checking that it renders.

An invalid CSS value, an unclosed tag, an unreadable dark-theme colour and a screen that throws on
open all pass every such assertion. Cost: a corrupted colour value on `/setup/trust` that every test
accepted, caught only by opening the page; and, on another branch, an image library that reached a
green gate through review and CI and then answered 500 to the first person who opened it. Open it
and LOOK, in both themes and at phone width. A browser-mode package has the harness already;
`apps/server`'s string-rendered pages have none, so write the rendered string to a file and open it
with the workspace's playwright Chromium.

Before calling a capture dark-theme evidence, check the rendered colours. Each app's `main.ts`
applies tokens to `document.documentElement` and then calls `startThemeChoice`, which sets or
removes `data-theme` on that root from the saved choice — so an attribute set before `main.ts`
runs is removed when nothing is saved. Save the choice before the page loads instead, on the
app's own origin: in Playwright, `page.addInitScript(() => localStorage.setItem("waitron-theme",
"dark"))`. Or set `data-theme` on `document.documentElement` only after the app has started. Then
read the dialog's computed background and text colours. Setting the attribute only on `#app` does
not select the root's dark tokens. Record the computed colours beside the measured
viewport size, and reject the capture if light and dark resolve to the same colours.

A435-1's first details-panel captures on 2026-10-09 set the attribute on `#app` and reported white
surfaces for both themes. The corrected Playwright run set it on `document.documentElement` and
recorded dialog backgrounds of `rgb(255, 255, 255)` in light and `rgb(34, 38, 46)` in dark, at
390px and 1280px in English and Spanish. Both sets of metadata are retained in the lane's local
`receipts/a435-1-task9/visual-invalid-theme.json` and `visual.json`; only the corrected set is
dark-theme evidence. These colour values describe that run, not a permanent token contract.

`scripts/trust-page-logo.test.ts` checks only that the logo pasted into the server's source still
matches the brand lockup; it does not check that the page renders, that either theme is readable,
or that the logo is visible at all.

---

## Concurrent coverage runs must not share a package's report directory

Two local coverage runs can select the same package through expanded dependencies. In A2 (#334),
when the hook still ran package coverage,
two overlapping fiscal-verifactu runs ended with `ENOENT` writing `coverage/.tmp/coverage-41.json`;
Vitest cleans that shared directory. Inspect the resolved selection first, or give an intentional
second run its own `--coverage.reportsDirectory`. Receipt: #334.

**And put that second directory outside the package**, which the advice above did not say and
which is the more expensive half. The receipt it cites already worked that way — A2's follow-up run
used a separate `/tmp` report directory — so the stronger remedy was the practice before it was the
rule. A
directory left inside the package was measured as source by the next PACKAGE run. Every reading in
this section was taken on Vitest 3.2.7, where the only two entries in the default coverage excludes
that would have caught such a directory were `coverage/**` and `**/[.]**`. That list is gone —
`coverageConfigDefaults.exclude` is `[]` in 4.1.11 — so what decides now is the package's own
`coverage.include: ["src/**/*.ts"]`. On 4.1.11 that closes this route: untested-file discovery calls
`glob(include, { cwd: root, … })` with `root` at the package directory (vitest 4.1.11's
`getUntestedFilesByRoot`), so a directory outside `src/` is never scanned, and the `contains` match
described in the include section above widens only over files a test actually loaded — which a report
directory's own assets never are. Keep putting the second directory outside the package anyway: it
costs nothing and does not depend on which Vitest is installed.

Both qualifiers matter, and they rest on different evidence. The NAME
one was measured on
2026-09-18 in `packages/scheduler`: `--coverage.reportsDirectory=.coverage-review` does NOT
contaminate, the next run reading 402/404 at exit 0. The PACKAGE one is a reading, not a run — the
root Vitest project sets its own `coverage.include` (`vitest.config.ts`), which replaces rather than
merges and names nothing under `packages/`, so a stray directory in a package should be invisible
there. Untested.

What a non-dot directory inside the package costs: one run into `./coverage-x`, then an ordinary
`pnpm --filter @waitron/scheduler test:coverage`, and the second run's statement total went from 404
to 671 while its covered count stayed at 402 — **59.91%** against a 90 threshold, exit 1. The 267
extra statements are named in that run's own `coverage-summary.json` and are the HTML reporter's own
assets, written into the directory it had just written: `sorter.js` (192), `block-navigation.js` (73)
and `prettify.js` (2). Each leftover directory adds another 267.

It is worth a paragraph because it does not look like tooling — it looks like a coverage regression.
**Attribute every reading to the tree it came from**, or the receipt misleads exactly the way the
defect does: four successive runs here read 407, 674, 938 and 1205 statements, which is not one
sequence but two, the first two on a tree whose clean total is 407 and the last two on one whose
clean total is 404 (407, 407+267; then 404+2x267, 404+3x267).

**What removing the directories does NOT buy is a repeatable branch count.** Statement readings do
repeat — 405/407 and 402/404, reproduced independently by a second reviewer — but two clean runs of
the same BASE tree gave 98/101 and 99/102 branches, so a before/after branch comparison across runs
measures nothing. Compare statements; do not quote a branch delta.

## A contention test proves the write queue serialises writers, not that a lock blocked

What a contention suite asserts is that one writer holds the venue file at a time
(`packages/store/src/write-queue.ts`). `packages/fiscal-verifactu/src/chain.concurrency.test.ts` is
the worked example, and its header states what one queue costs: every writer waits on the file's one
queue, whichever node's chain it appends to, so two nodes' chains in one file are never written in
parallel.

**Start a writer through `withTransaction`, never through a bare `db.transaction(...)`.** Only the
former takes the write queue (`packages/db/src/tenancy.ts` → `db.withWriteLock`). Twenty bare
`db.transaction(...)` calls started together against one venue file fail
`no such savepoint: wt_sp_1` — measured on a suite since deleted, which is how it was found. Re-run
2026-10-21 on A798-B slice 1's store (twenty bare `transaction` calls on one `openVenueStore`, each
writing, waiting a timer, writing again): one resolved, and nineteen failed
`the engine ended the transaction this savepoint was in`, whose cause is
`no such savepoint: wt_sp_1`, and the table held all twenty first writes, the rejected callers'
included.

## A test that runs the server in its own process writes to the database only while the server is down

`node:sqlite` waits for a lock on the thread that asked for it. A suite that starts the server with
`startServer` runs it in the suite's own process, so a write through the suite's own handle while
one of the server's transactions is open stops the event loop: the server's `commit`, a later turn
of that loop, cannot run, and the suite's `begin immediate` fails `database is locked` once the
busy wait (`BUSY_TIMEOUT_MS`, `packages/store/src/index.ts`) runs out.

Measured 2026-10-13 on Node v26.7.0, two `DatabaseSync` connections to one file in one process:
connection B opened `begin immediate` and scheduled its `commit` on a 100 ms timer, then A, with
`busy_timeout` 5000, asked for the write lock. A was refused `database is locked` after 12,365 ms
and B's timer fired only after that. The control, letting B commit before A asked, wrote in 1 ms.
The same stop is why `recovery.lock` polls instead of setting a busy timeout; that measurement,
with a 1500 ms busy timeout, is in
[conventions-data.md](conventions-data.md#one-process-per-venue-folder).

Cost: main run 38430159396 failed `boot.backup-network.test.ts`'s hanging-destination case this
way, where the case minted a manager session while the server ran. In an instrumented local run
that passed, the server committed 50 ms before the session write began and began its next
transaction 9 ms after it ended, so whether the two overlap is timing. The fix wrote the session
before `startServer`, and the file now refuses a write from its own helpers while its server runs
(`beforeServerStarts`).

## Treat "there is a test" as an unfinished sentence

This project has a documented history of tests that passed while the behaviour they were named
after was absent or broken. (The retired Copilot file cited
`.superpowers/sdd/coverage-mutation-report.md` here; that path does not exist in this repository and
did not when the file was deleted, so the pointer is dropped rather than carried forward.) Coverage
percentage does not rule this out — it only proves a line executed, not that anything asserted on
the result. When reviewing a test, ask specifically: if the behaviour under test were deleted or
reverted, which assertion would fail, and how? "It calls the component and doesn't throw" is not an
answer. `pnpm --filter @waitron/ui mutation` is the tool this repo uses to check that
systematically — a surviving mutant on a boolean flag, a comparison operator, a conditional guard, or
a whole statement deleted means some test suite member exercises that code without noticing when it's
wrong. The deleted-statement kind arrived with Stryker 10, which replaces a call statement, or a
`throw new …`, with an empty one and reports both under the mutator name `CallExpression`. **It only
does so when nothing else in that statement is mutable** — the mutant is dropped again if any other
mutant came out of the statement's subtree, so a string literal or an operator anywhere in the
statement suppresses it, and `throw new AppError("series.not_found", {})` never gets one. Nearly every
`throw new AppError(` in this repo passes a literal code, so do not expect this mutant to police
them. Where it does appear it catches a side effect nobody asserts on: the shape that produced it
here was a memo cache write whose arguments were both plain identifiers.


## A child process that freezes `Date` freezes `performance.now` with it

The setup hour clock (`packages/fiscal-verifactu/src/hour-setup-clock.ts`, `current`) refuses a
held reading with `sif.allocation_invalid` / `clock_corrected` when the wall time and the
process's elapsed time since that reading differ by more than a second. A child that freezes
`Date` but leaves `performance.now` real reads zero wall time against real elapsed time, so it is
refused whenever the run takes over a second between the reading and its re-check — on a busy CI
runner, not on a fast laptop. The in-process form of the same rule, for fake timers, is
[Freeze both clocks in a fixed first-setup fixture](#freeze-both-clocks-in-a-fixed-first-setup-fixture).

Cost: CI run 40594569075 (server shard 7) failed `hour-recovery-placement-1.test.ts`'s
archive process-death case: its child exited with no signal and printed nothing, so it never
reached the kill point. That log omitted the child's error, so the cause there is inferred from the
same outcome. Reproduced locally (A1163) by holding the child for 1.1 s of real time between its
clock reading and the re-check: both of that file's process-death cases (archive and stream)
then exited with code 1 and `clock_corrected`. Freezing `performance.now` beside `Date` made both pass with the hold in
place. The same hold made `hour-recovery-placement-2.test.ts`'s two process-death cases exit 1
with `clock_corrected`. The recovery-placement tests retain their holds. The built-command
case was retired by A1154 on 28 October 2026; its original receipt is preserved in the
[changed-check inventory](../operations/a1154-changed-checks.md#a1163-clock-receipt-before-command-retirement).
`expectChildKilled` (`apps/server/src/testing/child-process-death.ts`) prints the exit code,
stdout and stderr when a child is not killed as expected.

## Rejected writes assert their domain error code

During the Categories review on 2026-09-13, deleting the duplicate-membership guard left
`categories.test.ts` green: the later unique-constraint failure also matched `toBeInstanceOf(Error)`.
Keep rollback assertions, and assert the domain code that the API maps to its client response.

## Allergy submission checks include the HTTP parser and a fresh process

`apps/server/src/party-allergy.restart.test.ts` sends first answers and dish assignments through
both submit routes. Its restart cases stop the server process, start another against the same
venue folder, and compare an unticked held dish with a fresh draft. They include no-preparation
work without a ticket row and held work without a HOLD print stamp. The assignment cases check
both held and immediately fired work and replay the original request.

Run `pnpm --filter @waitron/server exec vitest run src/party-allergy.restart.test.ts`.
Writer-only checks do not exercise these routes' request parsing. These cases do not test a
power failure or a physical printer.

## A default you did not state is not a value you tested

`@simplewebauthn/server` 14 takes its default signature-algorithm list from what the running Node's
Web Crypto reports. 14.0.2 decided it once, when the module loaded:

```js
// esm/registration/generateRegistrationOptions.js:23-30 in 14.0.2, verbatim
export let defaultSupportedAlgorithmIDs = [
    COSEALG.EdDSA,
    COSEALG.ES256,
    COSEALG.RS256,
];
if (SettingsService.runtimeSupportsPQC()) {
    defaultSupportedAlgorithmIDs = [COSEALG.ML_DSA_44, ...defaultSupportedAlgorithmIDs];
}
```

14.0.3 moved it into `getDefaultSupportedAlgorithmIDs()`
(`esm/registration/generateRegistrationOptions.js:22-27`), which runs on every call that leaves the
list out; the probe itself runs at the first such call, and `SettingsService` keeps its answer
(`esm/services/settingsService.js:43`).

Both `.d.ts` files still document the default as `[COSEALG.EdDSA, COSEALG.ES256, COSEALG.RS256]`.
Reading the types tells you three; only running tells you four.

`verifyRegistrationResponse.js:36` defaults its own `supportedAlgorithmIDs` to the same list (in
14.0.3 by calling that function), so one runtime probe decides both what a WebAuthn registration
OFFERS and what it ACCEPTS. On Node 26.7.0 the probe says yes, and it is flagged experimental: the
first call that runs the probe prints two warnings, `"The supports Web Crypto API method is an
experimental feature and might change at any time"` and the same sentence for `"The ML-DSA-44 Web
Crypto API algorithm"`. Measured 2026-10-16 on 14.0.3, Node v26.11.1: importing the package printed
nothing; calling `getDefaultSupportedAlgorithmIDs()` printed both warnings and returned
`[-48,-8,-7,-257]`.

Version 13.3.2 had no such probe. Its options default was the three classical algorithms and its
verify default was a fixed list of ten — `supportedCOSEAlgorithmIdentifiers`,
`[-8,-7,-36,-37,-38,-39,-257,-258,-259,-65535]`, read out of the installed 13.3.2 tree. So pinning
three at both call sites keeps the OFFER identical to 13.3.2's and narrows what registration
ACCEPTS.

What made this worth a rule is the half-fix. Pinning `supportedAlgorithmIDs` on
`generateRegistrationOptions` alone made the OPTIONS byte-identical to 13.3.2's on fixed inputs — a
real measurement, and one that reads like the whole answer. It is not: the verify side still took the
runtime's list. The gate is not a signature check: `verifyRegistrationResponse.js:137` compares the credential public
key's own declared COSE algorithm against the list. A synthetic response whose key declares ML-DSA-44,
an algorithm those pinned options never offered, run against all three configurations:

```text
UNOFFERED -48 v13 REJECT Unexpected public key alg "-48", expected one of "-8, -7, -36, -37, -38, -39, -257, -258, -259, -65535"
UNOFFERED -48 v14 verified= true
UNOFFERED -48 v14 verify pin REJECT Unexpected public key alg "-48", expected one of "-8, -7, -257"
```

The middle line is the defect: the upgrade made the server accept a credential it had stopped asking
for, and this route persists whatever comes back verified (`packages/identity/src/passkey.ts`, the
insert that follows the `verified` check). Three reviewers on the branch reached the same file; the
one that RAN the response is the one that could show the middle line rather than argue about it.

Both call sites now take one module-level list (`SUPPORTED_ALGORITHM_IDS` in
`packages/identity/src/passkey.ts`), and `packages/identity/src/passkey.test.ts` asserts it on both —
the offered `pubKeyCredParams` and the argument handed to the verifier. `verifyAuthenticationResponse`
takes no such parameter (it verifies against the stored public key), so the assertion ceremony has
nothing equivalent to pin.

The general rule: state a default at every call site that shares it — the two ends of one ceremony
drift apart while each looks right.


### Restore the screen language after a test

Restore the previous language in `finally` when a single case changes the global screen locale.
On 2026-10-07, A284's new Spanish split case passed with the name-filtered split cases, then the
full `pnpm --filter @waitron/till exec vitest run src/screens/till-table-order-screen.test.ts`
reported four failures and 219 passes: later transfer cases received Spanish labels instead of
the English labels their existing assertions required. Restoring `currentLocale()` in the new
case's `finally` left those assertions unchanged and produced 223 passes in the full file.

### Touch input gets its own browser context

Run mouse and touch assertions in separate Playwright contexts. The dashboard's
`browser-touch` Vitest project uses `hasTouch: true` and `isMobile: true`; it selects
`dashboard-app.touch.test.ts`, which the mouse project leaves to that project.

A325's 2026-10-08 probe in `mcr.microsoft.com/playwright:v1.63.0-noble` started with
`(pointer: fine)` and `(hover: hover)` true. After `Emulation.setTouchEmulationEnabled`
was enabled and then disabled, both pointer queries were false and `(hover: none)`
was true. Detaching the CDP session and waiting 500ms did not restore them. A second
page in the same context retained its fine pointer and hover throughout. The macOS
focused suites passed while Linux CI failed the later mouse assertions, so a local
pass was not evidence of restored input devices on Linux.


## Pause a Hono JSON request at its text reader

To hold a request between authentication and its write, pause the raw request's `text()` method.
On Hono 4.13.9, `c.req.json()` reads that text and parses it; overriding `Request.json()` leaves
the request running and your test waiting for a gate it never reaches.

Measured 2026-10-14 while building A10-2: a real Hono POST whose handler called `c.req.json()`,
with counters on both raw methods, returned `{"counts":{"json":0,"text":1},"body":{"value":"text"}}`.
The queued clock cases in `apps/server/src/till-clock-api.test.ts` pause `raw.text`, wait for that
read, hold a separate write, and track the clock request's call to `withWriteLock` before releasing
the writer. Removing the clock adapter's session recheck made its queued-ended-session case
return 200 instead of 401. The full probe and test output are retained in the campaign receipts;
the receiver-method measurement is limited to that Hono version.

## Kitchen deletion history and queued writes

The integrated deletion case in `apps/server/src/kitchen-delete.integration.test.ts` creates a
real course, saved draft and held dish, then deletes through authenticated management routes.
It checks held and preparing refusal, fired-ready history, an off explicit KDS binding and its
removal, base/period cleanup, Made at, same-name new ids, and a fresh course-free choice firing
through surviving routing. Full snapshots compare the old tickets, order lines, draft events,
groups, tab, pass and rest-of-order reads before and after station deletion.

Its two queued-write cases hold the first transaction on a promise barrier, wait until the next
write requests `withWriteLock`, then release the first. The course response must include the
new product default and clear it; the station write must refuse newly preparing food. These
cases use no timed sleep to arrange the writes. The separate course-retention suite checks a
new course-free product choice firing earliest after its default clears.


## Root instruction receipts retained on 2026-10-14

These excerpts retain the measurements, mechanisms and guard limits from the root
`CLAUDE.md` before A583 moved their detail here. They do not change the rules.

### Loopback packet size

Cost: the
pause test's last restore failed twice in CI, each about 31 s after the stream resumed, just past
its 30 s ceiling.

### Fixture writes beside an in-process server

**A test that starts the server in its own process writes to the venue database only before
`startServer` or after `close()`**: this engine waits for a lock on the one thread both share,
so the server's open transaction cannot commit and the test's write fails `database is locked`
when its busy wait runs out.

### Fixture write incident

Cost: main run 38430159396 failed `boot.backup-network.test.ts`'s
hanging-destination case.

### Native dialog close

`wt-dialog` sends `wt-close` only when Chromium reports the
native close, which Chromium queues for the next rendered frame.

### Pointer-click microtasks

In
Chromium a scripted click runs pending microtasks only after the whole dispatch; a real pointer
click runs them after each listener.


## An offline-drain fixture advances the fake AEAT clock when it reconnects

`@waitron/verifactu` 0.2.1's fake compared an invoice date, parsed at UTC midnight, with its
`serverNow`, so an invoice issued after local midnight could look future-dated. Since 0.3.0 it compares it
with the date in Madrid. Keep the fake's clock consistent with the fixture's reconnect time.
This describes the fake's check, not a measured AEAT server rule.

Measured for A693 on 2026-10-15, Node v26.11.1 and Vitest 4.1.11: the offline-drain
case in `apps/server/src/transactional-series.test.ts`, with only `Date` faked, passed at
`2026-10-14T12:00:00Z` in UTC, Madrid, Tokyo and New York. At `23:30:00Z` it passed in
UTC and New York and failed in Madrid and Tokyo. Both failures submitted one record,
then retained `rechazado` with code `1112`; the stored invoice date was `2026-10-15`
and the fake's clock was still `2026-10-14T23:30:00Z`. The drain had sent the record
and applied the fake's refusal. Advancing both the fake and reconnect time to
`2026-10-15T12:00:00Z` passed all eight clock cases with the original series and
acceptance assertions retained. The full file passed 16 cases under both host
`TZ=Europe/Madrid` and `TZ=UTC`:

```sh
TZ=Europe/Madrid pnpm --filter @waitron/server exec vitest run src/transactional-series.test.ts
TZ=UTC pnpm --filter @waitron/server exec vitest run src/transactional-series.test.ts
```

Deployment does not set a process time zone in `deploy/Dockerfile`'s runtime `ENV` or
`deploy/compose.yml`'s app environment and mounts. A local
`docker run --rm --network none node:26.11.1-slim node -e
'console.log(Intl.DateTimeFormat().resolvedOptions().timeZone)'` printed `UTC`.
That base-image probe does not measure an operator's configured appliance.

## Kitchen-paper fixtures compare against the venue clock

When paper changes from host time to the saved venue time zone, run all affected paper suites
under a host zone with a different offset. A focused clock test does not read every integration
suite's expected-time helper. Keep fixed expected hours literal and construct fixed fixture
instants with an explicit offset.

A1378's first affected-suite run used a Rome host beside Madrid venue fixtures. Its focused
Canary/Madrid clock cases passed, but five integration helpers still used `getHours()` and a sixth
file constructed its fixed reprint clocks in host time. The driver reproduced 56 failures and
182 passes with `TZ=UTC pnpm --filter @waitron/server exec vitest run --maxWorkers=2` over
`pass-release.test.ts`, `kitchen-request.alerts.test.ts`, `kitchen-print.concurrency.test.ts`,
`kitchen-request.hold-paper.test.ts`, `till-api.service-periods.test.ts` and `print-problems.test.ts`
under `apps/server/src`. The 238 cases passed after replacing those expected hours and instants.
The six files' assertions still check the same venue hours, order, grouping and concurrency.

## Wait for a resolved response to reach the screen before checking its late effect

Resolving a deferred request does not mean its consumer has published a snapshot yet. When your
assertion concerns the resulting screen, let that publication and its render finish before you
inspect the page.

Measured in A10-4 on Node v26.11.1, Vitest 4.1.11 and Playwright 1.63.0: awaiting one
`Promise.resolve()` and the app's current `updateComplete` missed two late effects in
`apps/till/src/till-app.attendance.test.ts`. Removing the Cancel handler's gate reset reached a
later click timeout instead of the intended page assertion. Removing the approver-opening version
check still passed its case. Each request had already been resolved by the test.

The cases now await a rendered frame after resolving their held request, then inspect the page.
In independently installed disposable checkouts, removing the gate reset failed the empty-inbox
case's page assertion, and removing the opening-version check failed the late-PIN assertion.
The restored six attendance behavior suites passed 64 cases. You can run the two owning cases with:

```sh
pnpm --filter @waitron/till exec vitest run src/till-app.attendance.test.ts \
  -t 'late answer never reopens the gate|closing during an approver read' --reporter=dot
```

The controls removed one guard at a time; the command above runs the restored behavior.


## Release a held reply before awaiting shutdown that waits for it

If your test holds a save reply, start shutdown, release the reply, then await shutdown. Awaiting
shutdown first can leave the test waiting for a reply it has not yet allowed to arrive.

On 2026-10-18, the sign-out case in `apps/till/src/state/draft-editing.test.ts` timed out after
15 seconds both on checkpoint `be310ae6` and with the unchanged-read fix. `DraftSync.close()` waits
for its save queue; the test awaited `close()` before resolving its held save. Starting `close()`,
resolving the reply and then awaiting both kept every existing assertion. Run the case with:

```sh
pnpm --filter @waitron/till exec vitest run src/state/draft-editing.test.ts \
  -t 'fences an in-flight save answer at sign-out'
```

Omitting the late-save shutdown check then failed its expected `failed` save-result assertion;
the restored case passed.

## Finished browser probes can still be lint inputs

During A585-6 on 2026-10-15, the normal pre-push hook's `pnpm lint` scanned two untracked
Playwright `.mjs` probes under `.superpowers/sdd/` and reported browser globals such as `document`
and `window` as undefined inside their page callbacks. Git ignored the directory, and
`pnpm exec prettier --file-info <probe.html>` reported `ignored: true`; neither excluded its
JavaScript from root ESLint. Archiving the finished QA workspace outside the checkout and removing
it kept the visual receipts without adding lint exceptions. A package-only lint pass had not
scanned those root-level probe files.

## Await the API operation when checking a late response

A deferred response promise can settle before the request wrapper and the component awaiting it
have resumed. In a race test, track and await the public API method's returned promise before
checking the component. A585-7's first change-week test survived deletion of its generation check
while it awaited only the inner response; awaiting `StaffingApi.changeRotaWeek` made that deletion
fail at the new week's swap notice. `packages/staffing/src/dashboard/rota-races.test.ts` covers that
case and the late publication response.

## Click a visible cell in a table wider than its viewport

When you use `userEvent.click` to open a horizontally scrolling row, target a visible cell.
A row can extend past the viewport even while its first cells are visible.

A737 Part 1's CI run 38826750015 failed its row-opening assertion. In a local Chromium
reproduction at 390 px, the row started at x=17 and measured 762.16 px wide, putting its
centre at x=398.08. Clicking the row produced no document click event and no opening event.
Clicking its first cell passed the same exact bill/transaction event assertions at 390, 800,
1280 and 2560 px.

## Observe an old refund while its resolver still owns it

Resolver ownership prevents another provider operation. It does not settle the refund or remove
its age warning. Test those two effects separately.

A737 Part 2's first whole-branch review found the unresolved-warning path also checking ownership.
The held/released control in `apps/server/src/tender-refunds.test.ts`, "warns after an hour while
resolver ownership is live", moves the trusted clock from 59 minutes to one hour plus 1 ms.
Before the fix, the held case recorded no incident and failed while the released control passed.
After the warning gate changed, both cases passed; the held case still made no provider lookup or
send and retained its pending row. A later pass checks that the warning is recorded once. This
uses a controlled resolver claim and simulated age, not a real hour-long network call.


## Test a fresh refusal as well as a lost refund answer

A durable request keeps its identity while an earlier result is unknown. A first amount refusal
also needs an edit-and-resubmit case: retaining its journal can otherwise disable the very amount
the operator must correct.

A737 Part 2's second review reproduced the disabled native input after a first
`tender.refund_exceeds_payment` response. The application case "a definitive first amount refusal"
now edits that input, sends a corrected request and checks a new submission ID. State cases pair
fresh and PIN-fallback refusals with same-session and reloaded unknown outcomes; the unknown cases
retain their original body and ID. Additional cases keep a replacement request or a learned
pending refund ID when an older refusal arrives. The server's reservation cases pair rejected
amounts with an empty refund table; separate cases replay existing submissions.

The follow-up interleaving control starts another session's unanswered submission at the entry to
`prepare`, before it reads the journal. The local request reuses that submission ID. Its amount
refusal must retain the other session's journal; the paired case with no intervening submission
still releases a fresh refusal. The initial separate freshness read failed that retained-journal
assertion. Marking creation inside `prepare` passed both cases. This checks that scheduling point,
not atomic storage across browser tabs.


## Fingerprint a WAL database after your inspection opens it

SQLite can keep recent writes in a separate journal file, the WAL. If you fingerprint a closed
WAL-mode database before inspecting its rows, your own read can invalidate the fingerprint. In A679's built-command retry on Node v26.11.1 (2026-10-17), the first
read-only inspection created an empty `venue.db-wal`. The next inspection found that file where the
first had recorded it missing, and password recovery refused with `setup.owner_required`.

_2026-11-09, A1379: password recovery and the command that finished publication are removed, and
with them the interrupted case in `packages/provisioning/src/cli-owned-entry.test.ts` this section
described. The lesson stands: sample the files after the inspection connection closes._

## Match file-read probes against physical paths

Resolve a temporary root with `realpath` before comparing intercepted filesystem paths. On macOS,
`tmpdir()` can return `/var/folders/...` while setup opens the same file through
`/private/var/folders/...`. A string comparison against the unresolved spelling misses that read.

Measured in A1334's disposable control: restoring only the old full-inspection startup path made
the unresolved-path growth test pass. The same startup code with a physically resolved fixture
failed with four forbidden `readFile` calls. The corrected startup passed the resolved-path test.
The executable regression is `apps/server/src/first-setup-growth.test.ts`; the paired control
logs remain in Lane F's A1334 receipts.

## Generated test wrappers build without appliance metadata

Use `bundle(pairs)` from `scripts/bundle-node.mjs` for generated test wrappers whose checks
need a standalone executable, fonts or notices, but do not read the appliance's release or
runtime stamp. Keep the default notices. Import it by absolute file URL inside a bounded
Node subprocess when a fixture server is already listening: the builder runs esbuild
synchronously, so calling it in the test process would block that server.

Keep the real CLI for shipped-entry and stamp checks, including the certificate entry/host,
backup permission verifier, provisioning entry and upgrade entry. Give a shipped-only build
its own test group and hook, so a local-wrapper filter does not build it. Keep each file's
temporary outputs and cleanup; this setup adds no shared cross-file cache.

**15 November 2026:** the certificate wrapper and shared snapshot-helper traces make zero
Git or runtime-descriptor calls. The recovery PDF keeps its 60-second API-build limit and
passes the retained 19-second Git / 3-second compiler control without calling Git. The audited CLI
builds retain their stamps and allow 180 seconds for the three 20-second Git reads,
60-second descriptor and compilation; containing hooks and cases clear that total.

## Pin release metadata beside a built command's fixed clock

A child command fixed to yesterday can refuse today's build before reaching the behavior you want
to test. When you fix its clock, supply an explicit synthetic release stamp through the shared
`bundle()` API too. The CLI fixtures below originally bundled the checkout's release metadata
while fixing only the child clock.

Measured on Node v26.11.1 for A679, 2026-10-19: the checkout stamp at `f01a5d00a` was
`2026-10-19T05:50:14Z`, while the CLI fixtures ran at `2026-10-18T11:40:00Z`. Running
`pnpm --filter @waitron/provisioning exec vitest run src/cli-owned-entry.test.ts src/cli-same-hour-entry.test.ts`
reported five `clock_unconfirmed` failures and one pass. Supplying a synthetic 15 October stamp in
the two build fixtures passed all six with the original test bodies preserved. Keep tests of real
build provenance on real build metadata; these fixed-clock fixtures qualify command behavior.

## Theme start-up checks in Chromium and WebKit

`apps/dashboard/src/venue-theme-startup.test.ts` and `apps/till/src/venue-theme-startup.test.ts`
open each app's real `index.html` in a fresh browser context through the shared command
`packages/ui/test/venue-theme-startup.ts`, and check the venue theme's first frames. Each file runs
its eight cases once per engine named in `WAITRON_STARTUP_ENGINES`, read by
`startupEnginesFromEnv` in that command file and passed to the test through each app's
`vitest.config.ts` `provide`. An unset, empty or blank value runs Chromium. The dashboard and till
shards use that default. When CI selects the dashboard's, the till's or `ui-core`'s tests,
`test-webkit-startup` runs both suites with `WAITRON_STARTUP_ENGINES=webkit`. Vitest still needs
Chromium's headless shell for its driver page. To run both engines locally, use these commands.

```sh
pnpm --filter @waitron/till exec playwright install webkit   # once; into the shared Playwright cache
WAITRON_STARTUP_ENGINES=chromium,webkit pnpm --filter @waitron/dashboard exec vitest run src/venue-theme-startup.test.ts
WAITRON_STARTUP_ENGINES=chromium,webkit pnpm --filter @waitron/till exec vitest run src/venue-theme-startup.test.ts
```

Each suite runs sixteen cases. `node -e "const p=require('playwright').webkit.executablePath();console.log(p, require('fs').existsSync(p))"`,
run from an app, prints `true` when WebKit is installed. The command refuses any other engine name
(`not a start-up engine: firefox`). Each result carries the engine's name and version and
`firstThemedAtMs`, the page's `performance.now()` at the first frame that carried the theme root,
and `themeRequestsTraced`, the theme requests that carried the `x-request-id` header the app's
instrumented fetch sets.

WebKit is launched once per run, on its first case, and closed through Vitest's `onClose`; each
case opens its own context in it. Measured 2026-10-21 with a marker written on launch and on
disconnect: one `launched` and one `disconnected` per sixteen-case till run; with the `onClose`
registration removed, `launched` alone, and Vitest printed `something prevents the main process
from exiting`.

After the theme request is answered (or, for a server that never answers, received), each case
waits five more animation frames, not a fixed time. Measured 2026-10-21 in both apps: making a
refused answer empty the sheet and the stored copy failed the refused case (`expected '#f7f7f8' to be '#f0f9f3'`);
making a failed or non-JSON answer empty it failed the till's failed and not-JSON cases; and
dropping an answer that took over 300 ms failed the late case. A fault that acts later can be
missed: in the dashboard in Chromium, a refused answer that emptied the sheet 300 ms after it
arrived still failed the refused case, and one that emptied it 1 s or 3 s after passed (2026-10-21).

**Route API calls by PATH, never by glob.** The page's own modules are served by the Vitest server
from the same origin, so a Playwright route on `**/api/**` also catches `/src/api/client.ts`; the
first run of `~/waitron-campaign/a841-plan3/probes/startup-harness.mjs` did, and its page was never
themed. The command tests
`url.pathname.startsWith("/api/")` and `"/management-api/"`.

**Each app's `optimizeDeps.entries` names `src/main.ts`, as a precaution.** The probe loads the
real `main.ts` through Vitest's server, and Vitest hands Vite's dependency scan the browser test
files, setup files and its own modules, never an app's entry (`@vitest/browser/dist/index.js:1048-1056`,
the `entries` list, in the version installed on 2026-10-21). The plan review's control run — under
a config with only `axe-core` pre-bundled and the test outside the app
(`~/waitron-campaign/a841-plan3/review-probes/vt/`) — printed `optimized dependencies changed.
reloading`, `Vite unexpectedly reloaded a test` and two `504 (Outdated Optimize Dep)`, and the page
never rendered in 60 s (`output-dashboard.txt` there). Under the dashboard's own config its start-up
file passed alone without the entry (2026-10-21); the till was not
run without it. So the entry is kept as a precaution, not because a reload was seen under an app's
own config. It
does merge with Vitest's own: on a cold cache (`rm -rf node_modules/.vite`, then
`DEBUG=vite:deps … vitest run src/venue-theme-startup.test.ts`) Vite's crawled entries listed both
`src/main.ts` and the app's test files, and printed no `reloaded` or `Outdated` line, in the
dashboard and the till.

Measured 2026-10-21, Playwright 1.64.1, Chromium 156.0.8078.4 and WebKit 27.2, one run each, on a
Mac: both apps `Tests 16 passed (16)`. Control: with `startVenueTheme` removed from the till's `main.ts`, its
WebKit cases printed `Tests 6 failed | 2 passed (8)`, the stored-copy case
`expected '#f7f7f8' to be '#edf6f0'` and the dark case `expected '#101216' to be '#0b110d'`.
The fixture's light background was typed by hand then; it is now derived from the theme and reads
`#f0f9f3`.

## The dashboard colour field in WebKit

`test-webkit-startup` also runs `apps/dashboard/src/widgets/color-field.test.ts` in WebKit. Setting
`WAITRON_DASHBOARD_WEBKIT=1` adds a `webkit` instance to the dashboard's browser project for that
file alone. In Playwright 1.65.1's WebKit, measured on macOS on 2026-11-23, Tab did not reach an
`<input type="color">`, even with `tabindex="0"`, while `focus()` did, so the cases that check the
colour input's focus ring press Tab in Chromium and focus the input directly in WebKit.

```sh
WAITRON_DASHBOARD_WEBKIT=1 pnpm --filter @waitron/dashboard exec vitest run src/widgets/color-field.test.ts --project webkit
```

## The held form actions row in WebKit

`test-webkit-startup` also runs `packages/ui-core/src/components/wt-form-actions.held.test.ts` in
WebKit, and the package's own run takes it in Chromium. Setting `WAITRON_UI_CORE_WEBKIT=1` adds a
`webkit` instance to `ui-core`'s browser project for that file alone. In Playwright 1.65.2's
WebKit 27.2, measured on macOS on 2026-12-07, `CSS.supports("container-type: scroll-state")` is
false and `CSS.supports("animation-timeline: view()")` true, so there the row's line and the strip below it come from
scroll-driven animations; the file checks both engines show them while the row is held and not
once it rests.

```sh
WAITRON_UI_CORE_WEBKIT=1 pnpm --filter @waitron/ui-core exec vitest run src/components/wt-form-actions.held.test.ts --project webkit
```

## Qualify the compiled backup-verification entry and its owners separately

The private verifier has two boundaries: its compiled distribution and the data each module owns.
Run `pnpm exec vitest run scripts/backup-verification-runtime.test.mjs` for the compiled import,
embedded target identity and complete exported composition. Its image-copy check reads Dockerfile
text; it does not build or run an image. CI's image checks and the separate pinned Cloud runtime
acceptance supply that evidence.

Run the server's `backup-verification.authority.test.ts` and
`backup-verification.installed.test.ts` for the genuine encrypted local archive and prohibited
operational calls. Keep ordinary restore authority tests and fiscal golden files unchanged.
Use installed disposable copies for independent omission controls, then restore each change and
run an accepting control. The [A850 plan](../superpowers/plans/2026-10-20-a850-backup-verification.md)
records the owner checks and the remaining Cloud isolation/admission requirements.


## Freeze both clocks in a fixed first-setup fixture

A fixed first-setup clock fixture must freeze `Date` and `performance` together. The production
`hour-setup-clock.ts` compares their elapsed times and refuses a difference over one second.
Keep the separate correction-refusal tests on their explicitly controlled clocks.

Measured on 21 October 2026 for A850: an installed disposable checkout with a real 1,200 ms wait
before the final provision in `fiscal-readiness-first-setup.test.ts` returned
`sif.allocation_invalid` / `clock_corrected` at the original success assertion. Changing only
`toFake: ["Date"]` to `toFake: ["Date", "performance"]` passed that same delayed case.
The delay is an experiment, not part of the shipped fixture. The owner approved the exact
one-line correction; every assertion and the initial date stay unchanged. The child-process form
of this rule is
[A child process that freezes `Date` freezes `performance.now` with it](#a-child-process-that-freezes-date-freezes-performancenow-with-it).

The same holds for a steady clock a test injects. Measured on 21 November 2026:
`packages/fiscal-verifactu/src/initial-hour-setup.test.ts` froze `Date`, but its injected steady
clock added the real `performance.now`, and CI's set-clock case (job 136743487217) saw `offsetMs`
120001 against 120000. A spy making `performance.now` gain 2 ms a call reproduced that failure.


## Exact elapsed cutoffs use whole milliseconds

Pin the steady clock to whole milliseconds when the code subtracts two readings and you assert
the exact cutoff. Adding the cutoff to a fractional start and then subtracting that start can yield
slightly more than the cutoff.

On 22 November 2026, in the “accepts Pair up to fifteen seconds” case in `print-api.test.ts`, replace
`const scannedAt = Math.floor(performance.now());` with `const scannedAt = 50977.687828019225;`.
Run `pnpm --filter @waitron/server exec vitest run src/print-api.test.ts -t 'accepts Pair up to fifteen seconds'`.
The list assertion before Pair failed with “expected [] to have a length of 1 but got +0”.
Repeating the experiment with `const scannedAt = 50_977;` passed.

## A floor test pins the till API's clock away from the day change

A suite that sends a room's revision to a today's-floor write route, whether it read the revision
from the API or the database, gives the mounted API a clock fixed at the suite's own time (`{ ...v.clock, now: () => ({ ...v.clock.now(), instant: NOW }) }`),
and seeds its rooms at that same time. The today's-floor write routes
(`apps/server/src/floor-today-api.ts`) call `ensureToday` (`apps/server/src/floor-today-store.ts`)
with the API's clock before checking the revision sent, and it resets a room onto its due layout
once the venue's business day has moved on. The party venue changes day at 05:00 Madrid time, so a revision read
before 05:00 and sent after it can be refused `floor_today.out_of_date`.

Measured on 26 October 2026 for A1117. CI run 40266252596 failed
`floor-today-reset-table.test.ts`'s "Counter 6 free" case at 04:00:00 UTC, which that day was 05:00 in
Madrid. A probe whose API clock read 03:59:59.5 UTC until that case's reset request and 04:00:00.5
after it reproduced the same refusal and revision; the same probe without the step passed. A
process-wide `Date` shifted so the change fell at a different moment of each run failed one
case in 18 of 129 runs across `floor-today-reset-table`, `floor-today-flatten-api`,
`floor-today-split-group`, `till-api.today-joins` and `today-names`, and none of 145 runs failed once
each of the five pinned its clock. `till-api.profile-zones` failed none of 31 such runs and was left on the system clock.
The same shift over `floor-today-api` (36 runs, each starting a different number of milliseconds before the change), `floor-today-merge-api` (31) and
`floor-today-seat-api` (31), the three sweeps running side by side, failed a case in 2, 1 and 0 runs
on the system clock and in none from the same starting points once each pinned its clock. Those failures' error
codes were not recorded.
`floor-today-seat-api` failed none of its runs and was pinned anyway, because it too reads a room's revision from the database and sends it to these routes.
Nothing guards a suite against mounting the API on `v.clock`.

## Run backup verification with worker threads denied

`apps/server/src/backup-verification.permission.test.ts` builds the private verifier separately and imports
that bundle under Node's `--permission` mode without worker, child-process or network permission. The test
grants reads to the checkout and its private fixture folder, and writes to its scratch and ordinary-open
probe directories. It checks every installed owner, compares the source and migrated rows, and
keeps the original archive bytes unchanged. A direct worker control and an ordinary venue open
must both refuse with `WorkerThreads`. A direct program start must refuse with `ChildProcess`. A
permitted ordinary open must create a real watchdog.

The scratch placement runs migrations, so describe it as a check of a disposable copy rather than
a read-only operation throughout. The store's `verification-venue-copy.test.ts` separately tests
process exclusion, ordinary-share promotion, context expiry and cleanup. The caller still needs an
independent process deadline for synchronous work.

## Reset a module spy's failure implementation explicitly

After simulating a filesystem refusal, restore the real operation explicitly between cases.
In `backup-verification.permission.test.ts`, `vi.restoreAllMocks()` alone left the fake `fs.rm`
installed on the module created by `vi.mock("node:fs/promises", { spy: true })`. The next case's
query-close failure therefore appeared protected because directory removal still failed.
The suite restores `vi.mocked(fs.rm).mockImplementation(realFs.rm)` after every case, with
`realFs` obtained through `vi.importActual`.

Measured on Vitest 4.1.11 and Node 26.11.1 (2026-10-22, A1004): removing the placed-query
`cleanupFailed = true` passed the original full file's seven cases but failed its query-close case
alone. Adding a valid verification after the failure cases exposed the leak as
`unavailable / cleanup_uncertain`. With the explicit reset, deleting that failure flag fails the
query-close case in the full eight-case file; restoring it passes all eight.
Run `pnpm --filter @waitron/server exec vitest run src/backup-verification.permission.test.ts`
for the full-file check. The additional valid-verification case guards this file; it does not
check other suites' teardown.

## Keep a positional script's usage header before its imports

Keep a positional script's leading `//` usage block before its imports.
The [former argument guard](https://github.com/clintongormley/waitron/blob/790214ba8cdca2661e4ff70848b2f3c975af21df/apps/server/scripts/script-arguments.test.ts)
read source counts, not argument order or an executed command. Its header reader stopped at the first
non-comment line. A1008 retired it with its last command on 1 November 2026; the incident below is historical.

A1003 ([PR #1973](https://github.com/clintongormley/waitron/pull/1973), 2026-10-22) put a helper
import above each header. CI run `39759743880` and the local unchanged guard both reported two
failures: the headers appeared to have zero arguments. Moving the helper into each existing import
block left the guard unchanged; the argument and affected script suites then passed 23 cases.


## Check stored secrets as values and inspect every write

A short PIN can occur inside a random submission ID. Check the operation's own storage key and
compare the complete saved shape. Inspect each write as well as the final entry, so a later clean
write cannot hide an earlier secret.

A1025's retained main CI log (`39870293918`, job `120143085271`) shows `1234` only inside submission
ID `a11234a4-2836-4178-8508-c9cdc414fead`. In Chromium, forcing that ID reproduced the original
`tender-refund.test.ts` failure. A second case with a different ID and an unrelated storage entry
holding `1234` failed the same all-storage substring check. Both now check the refund's own entry
and every `setItem` call against the full expected non-secret shape. The PIN check includes its JSON
quotes, which distinguish a complete PIN value from digits inside the UUID. The original request,
retry, approval and recovery assertions remain.

The write check observes `Storage.prototype.setItem`; the final read observes only the refund's
own key. In the 1 November retrospective probe, assigning a PIN to a different storage property
still passed all 59 cases. Reading that key explicitly made both lost-answer cases fail. This
test does not check that assignment path.


## Orders and Sales tests across packages

Run the affected suite in `packages/orders-sales` first. Its receipt, invoice, Find a bill and
bill allocation code is measured in that package. Run the server tests below for the routes and
documents that use it.

When changing receipt lines, also run the server's `receipt-document`, `receipt-document.set-menus`,
`invoice-document.set-menus`, `receipt-ticket`, `invoice-layout`, `receipt-adjustments`,
`list-unit-price.fiscal-identity`, `orders-list`, `portion-sale-projection`, `order-group`,
`working-order`, `issuance-pass` and `free-item-share` suites.

When changing the VAT table, also run `receipt-ticket`.

When changing receipt figures, also run the server's
`receipt-adjustments`, `invoice-document`, `invoice-layout`, `receipt-document`,
`invoice-document.set-menus`, `receipt-document.set-menus`, `receipt-ticket`, `invoice-language`
and `free-item-share` suites.

When changing receipt issuer or invoice typing, run `receipt-issuer` with the real till and fiscal
backend. Run `full-invoice-creation-date`, `invoice-recipient-flow.e2e`, `invoice-document` and
`invoice-email` for saved and issued documents. Run `tender-refund-receipt`,
`transaction-receipt-api` and `bill-payments` for refunds, original receipts and payment replay.
Run `receipt-device-evidence` for the till's stored invoice evidence.

When changing receipt lines, receipt figures, receipt issuer or invoice typing, also run Orders
and Sales' `receipt-facts` suite. When changing receipt facts, start with the server's
`receipt-document`, `receipt-document.set-menus`, `invoice-layout`, `invoice-layout.widths`,
`invoice-document`, `invoice-document.set-menus`, `receipt-ticket`, `invoice-language`,
`invoice-pdf`, `invoice-raster`, `free-item-share`, `receipt-deferred-payment`,
`till-receipt-preview`, `receipt-advances`, `receipt-adjustments`, `receipt-print`,
`receipt-guests.routes`, `receipt-preview-api`, `sample-receipt` and `receipt-language` suites.

When changing a shared fixture, find its server consumers with
`git grep -l -F -e full-invoice-fixture -e receipt-cases -- apps/server` and run their suites.

The Find a bill routes and readers remain in the server. When changing the parser, also run
the server's `find-bill-api`, `find-bill-bills`, `find-bill-transactions`,
`find-bill-word-search` and `bill-advances` suites to check the HTTP routes and bill and transaction data. When changing
the shared search limit, also run the server's `orders-api`, `tax-office-list`,
`report-api.returned-invoices` and `bill-payments` suites for their search-length cases.

When changing bill allocation, also run the server payment, receipt and advance suites named in
the bill allocation plan. [Bill allocation plan](../superpowers/plans/2026-11-24-a1308-bill-allocation.md)

For changes to `invalid`, `MONEY`, `money`, `ZERO` or `cashChange`, find the server users with
`git grep 'bill-allocation\.js' -- apps/server/src` and run their focused suites.

When changing `bill.nothing_outstanding`, `bill.tip_not_allowed`,
`bill.allocation_changed` or `order.payment_in_flight`, search the server for that error code
with `git grep -F '<error code>' -- apps/server/src` and run the affected tests.

For changes to filed values, follow [the fiscal landing rule](../superpowers/plans/2026-11-08-a1308-slice-rules.md#6-who-lands).


## The protection list

A1308 changes most of the tables, and every slice of it has to answer one question: did the change
drop or alter a protection the database used to enforce, such as a CHECK, a trigger, a foreign key
or a unique index? Reading the diff does not answer it, so slice 0 built a tool that does. It lives
in `apps/server/scripts/protection-list/` and runs from `apps/server`. It does not run in CI: only
its unit tests do, in `apps/server`'s suite.

It refuses a relative path, because `pnpm --filter … exec` runs a command from the package's
folder, not yours.

### What the schema enforces

`pnpm protection-list list --out <empty absolute dir>` builds the databases from the migrations and
lists every protection in them. It builds two compositions: every module with Veri\*Factu as the
fiscal module (`fiscal-verifactu`), and every module with `fiscal-none` in the fiscal slot instead.
Each is built three ways, called phases:

- `sql-only` runs each set's migration SQL files on a plain connection, so it shows what the SQL
  alone declares;
- `migrated` runs the product's own `applyMigrations`, which adds the triggers its installers make;
- `change-feed` then runs `installChangeFeed`, as the server does at every start.

Each phase gives a `venue.db` entry and a `node.db` entry. The command writes
`protection-list.json` (16 MB), `summary.txt` and the databases under `databases/`, and it refuses an
`--out` that already holds anything. `--migration-root <absolute dir>` reads packaged migration
folders instead of the source tree.

The summary counts each kind of protection, first in total and then by the migration set that made
it; what an installer adds is counted under `applyMigrations` or `installChangeFeed`. This is the start of what it printed on 2026-11-06 at `c320f94bf9`:

```text
composition=fiscal-verifactu phase=sql-only database=venue
  total: 240 tables, 0 views, 301 explicit indexes, 226 implicit indexes, 472 CHECKs, 418 foreign keys, 42 triggers
  core: 95 tables, 0 views, 123 explicit indexes, 90 implicit indexes, 183 CHECKs, 173 foreign keys, 27 triggers
  handover: 1 tables, 0 views, 1 explicit indexes, 1 implicit indexes, 1 CHECKs, 2 foreign keys, 0 triggers
  ...
```

Each `migrated` and `change-feed` entry ends with a `journal rows:` line, which counts each set's
migration journal rows; `sql-only` has no journal tables. Journal tables are not counted as tables.

`pnpm protection-list compare --old <absolute dir> --new <absolute dir> --report <absolute file>` compares two lists
and writes what it prints to the report file. Two builds of the same commit print `EQUAL` and exit 0.
A difference prints one `DIFF` header for each composition, phase and database it affects, then one
line for each object. With `working_orders_enforce_transition` taken out of the new list, it printed
this and exited 1:

```text
DIFF composition=fiscal-none phase=change-feed database=venue
missing trigger working_orders_enforce_transition
DIFF composition=fiscal-none phase=migrated database=venue
missing trigger working_orders_enforce_transition
...
```

An object that only the new list holds is `extra`. An object whose name is unchanged but whose
compared fields differ prints one `changed` line per field, such as `changed trigger x.body`, each
followed by `old:` and `new:` lines. Whitespace between SQL tokens does not count as a
change.

A command it refuses, such as a relative path, exits 2 when you run it through `pnpm protection-list`
or `tsx`. Through `pnpm -s` (pnpm 9.15.0) the same refusal exited 1, the status a difference also
gives. So when a script reads the exit status, don't pass `-s`, or read the printed report too.

`list --path manifest` takes the list of migration sets, their order and their folders from
`packages/migrations/migrations.manifest.json` instead of the module descriptors; the default is
`--path descriptor`. On 2026-11-06, on A760 PR 1's branch rebased on `e589fe0271`, a
manifest list compared with a descriptor list printed `EQUAL`.

### How a slice uses it

1. Before the change, in a throwaway worktree of the base commit (`git worktree add --detach <dir> <base-sha>`,
   then `pnpm install` in it), run `protection-list list` with `--out` outside the repository.
2. After the change, run `protection-list list` again and compare it with the base list. It should
   print `EQUAL`, or exactly the differences the slice means to make.

### What it does not tell you

- **It reads what a freshly built database holds, not what the code does.** A rule that only
  TypeScript enforces is not on it, and neither is a protection that an upgraded database holds but
  a new build does not.

### The A760 baseline tools

A760 replaces each migration set's history with one generated starting migration (a baseline).
Four command groups in `apps/server/scripts/migration-baseline/` support it. Run them from `apps/server`
as `pnpm migration-baseline <command>` and refuse a relative path. `controls` and `copies` exit 0
when all is well, 1 when they find a difference and 2 when they refuse the command. `preserve` exits
0 when it rewrites the baseline or finds nothing to change, and 2 on any difference, because it
refuses every difference it finds. (2 was seen through plain `pnpm`; through `pnpm -s` read the
report as well, as above.) The root guard runs `rebuild-check` for every set in CI; the other
commands do not run there. Their tests run in `apps/server`'s suite, including one real drizzle-kit
determinism case.

- **`rebuild --set <name>`** generates into a temporary folder, appends
  `<package>/triggers/<set>.sql`, replaces the starting SQL, snapshot and journal, and updates the
  epoch's date and hash. It refuses extra migration files before generation. A refusal leaves the set and epoch untouched. The new journal date is at least one
  millisecond after every old entry, or the generation time if later. A second run changes no byte.
  **`rebuild-check --set <name>`** compares without writing the set or epoch. `rebuild` exits 0
  on success and 2 on refusal; `rebuild-check` exits 0 unchanged, 1 if it would change anything,
  and 2 on refusal. `scripts/starting-migrations.test.ts` checks every set and refuses a second
  migration. Until go-live, rebuild instead of adding migrations. Run set rebuilds one at a time: they share the epoch file.
- **`preserve --reference <list dir> --set <name> --from <old set,old set,...>`** rewrites the one
  generated SQL file of the manifest set `<name>`. The reference is a `protection-list list` folder
  built from the old history, and only its `sql-only` phase is read, so triggers the installers add
  later stay out. Each generated table and index keeps its place and takes the old database's
  stored text; the old triggers follow in the order the old database created them, across all
  the named old sets. It refuses a generated table or index the old sets do not have,
  one the generator lost, a generated table or index that enforces something different from the
  old one (a different column order alone is allowed), an old set that owns nothing, and a
  reference whose compositions disagree about the old objects, their text or their owners, or the
  order in which they create the triggers that share a table, timing and event. It never writes
  the journal or snapshot, and a second run changes nothing. The table name in each `CREATE TABLE`
  header keeps the quoting of the file it rewrites, so a table the old history rebuilt, which the
  engine stores as `"name"`, still reads `` `name` `` as drizzle wrote it; a run over a file an
  earlier run already rewrote keeps that file's spelling. Index statements are copied whole: every
  index in the seven sets A760 part 3 preserved already named its table in backticks. In that part,
  generating the seven sets afresh and preserving them again gave the committed files byte for byte.
- **`controls --reference <list dir> --out <empty dir>`** copies the reference's databases under
  `--out`, makes one change in each copy (dropping or editing a trigger, index, CHECK or foreign key,
  changing a column's type or default or a key's columns, adding a table, changing a seeded value)
  and compares the copy with the reference. Each control names exactly the differences it must
  produce; an unchanged copy and a whitespace-only edit must print `EQUAL`. It prints `PASS` or
  `FAIL` for each and writes the same to `controls.txt`. On 2026-11-06, on A760 PR 1's branch rebased on
  `e589fe0271`, run on a fresh list of the real schema, every control printed `PASS` and it exited 0.
- **`copies --dist <dir> --image-root <dir> --report <file>`** compares every file under each
  manifest set's source folder with `drizzle/<set>/` in the built `apps/server/dist` and in an
  image's `/app`, by SHA-256, and reports each `missing`, `extra` or `stale` file and any folder no
  set names. On 2026-11-06 a fresh `pnpm build`'s `dist`, given as both roots, printed `EQUAL`; with
  `/app/drizzle` copied out of a two-week-old `ghcr.io/clintongormley/waitron:main` as the image
  root, it listed that image's missing and stale files and exited 1. No image of this commit was
  built.


## The bench

A1308 changes most of the tables, and the paths staff wait on must not get slower. Slice 0 built a
bench to check that, beside the [protection list](#the-protection-list); it runs from time to time,
not for every slice ([when it runs](#when-the-bench-runs)). It lives in `apps/server/scripts/bench/`
and runs from `apps/server` as `pnpm bench <command>`. It does not run in CI: only its unit tests
do, in `apps/server`'s suite. It refuses a relative path, and a
`--venue` or `--out` inside the repository; a refused command exits 2 through `pnpm bench`
or `tsx`, and exited 1 through `pnpm -s` (pnpm 9.15.0). `bench compare`, which only
reads its two files, takes any path.

The bench builds a venue that trades through the real routes (`app.request`, with no network and a
fake AEAT), then times the requests staff wait on. The dataset is synthetic. It follows
`BENCH_PROFILE` in `apps/server/scripts/bench/profile.ts`: 250 bills a day for 360 days from
2025-11-03, in Europe/Madrid, with 4 tills, 2 kitchen displays, 3 printers, 6 zones of 12 tables
and about two thirds of bills paid by card. Rounds go through a waiter's draft, about a third of the
later rounds are held and fired when due, and about one bill in 25 asks for a full invoice. One
print agent prints every job through the agent routes. Each night the bench files the day's sales,
runs the attendance passes and finishes the drawer close.

**Build it.** Build one venue per commit, in its own folder:

```sh
cd apps/server && C=$(git rev-parse --short HEAD) && mkdir -p ~/waitron-bench/$C && \
  pnpm bench build --out ~/waitron-bench/$C --days 360 --bills-per-day 250 --seed 1
```

It prints two lines a day: the day's total, then each kind of request that day, largest total time
first, with how many were sent and their median time. On a small build, `--days 2 --bills-per-day 30
--seed 7`, it printed, cut short here:

```text
day 1/2 2025-11-03: 30 bills in 5.8 s, 0.195 s a bill
  POST /api/parties/:id/drafts/:id/submit 76 x 19.3 ms; PUT /api/parties/:id/drafts 76 x 6.1 ms; …
day 2/2 2025-11-04: 30 bills in 4.1 s, 0.137 s a bill
  POST /api/parties/:id/drafts/:id/submit 73 x 14.5 ms; PUT /api/parties/:id/drafts 73 x 4.5 ms; …
built 2 days into /tmp/bench-new7-FKz5
```

The folder holds `venue/`, the venue being traded, and `last-day/`, a copy taken after each finished
day. `bench-session.json` records the last finished day, and `volume.json`, written only when the
build finishes, holds the Node and SQLite versions, the row count of every table, the size of
`venue.db`, the seed, the commit and the profile.

`request-timings.jsonl` holds one line of JSON for each finished day: `day`, `node`, `sqlite`,
`sqliteStat4`, `date`, `bills`, `dayMs`, `checkpointMs` and `routes`. `routes` gives, for each kind of request (`METHOD /path` with
every id written `:id`), its `count`, `totalMs`, `medianMs` and `p95Ms`, so a request whose cost grows
with history shows by name across the days. `checkpointMs` is the time spent checkpointing the
database and copying the venue to `last-day/`, measured apart because that copy grows with the
database. `dayMs - checkpointMs - sum(totalMs)` is the time outside requests: the bench's own reads
between them, the overnight filing, the attendance passes and the drawer close. A resumed build adds
to the file and keeps each day once.

If a build stops, run the same command again. It throws away `venue/`, because a half-traded day
cannot be removed from the append-only tables, and carries on from `last-day/`. Running it again with
a larger `--days` extends a finished build, and removes `volume.json` until the extension finishes. It
refuses a different `--seed`, a different `--bills-per-day`, and a `--days` smaller than the days it
has finished. Nothing checks that the code is the same, so never resume a folder with code that plans
the days differently.

Plan for a long run. On 9 November 2026 the full year took 8 h 28 min on the bench server
(2.29.240.15), an otherwise idle 32-core Linux server, not the machine the periodic runs use, with
Node 26.13.0, from 0.18 s a bill on day 1 to 0.49 s on day 360, and left 12.7 million rows in a
15.5 GB `venue.db`; each `measure` with the defaults then took about an hour.

**Measure it.**

```sh
pnpm bench measure --venue ~/waitron-bench/$C --out <absolute file> [--samples 200] [--rounds 3]
```

It needs `volume.json`, so it refuses a build that has not finished. Each case is one request, or
the short run of requests a screen sends when it opens:

| Case | What is timed |
| --- | --- |
| `payment.partial` | `POST /api/working-orders/:id/payments`, paying half a served bill in cash |
| `payment.final` | the same route, paying the whole bill |
| `sale.counter` | `POST /api/working-orders/:id/payments` with a fresh basket and cash tender |
| `floor.read` | `GET /api/tables/state`, with 15 tables seated |
| `floor.open` | `GET /api/zones`, then `GET /api/tables/state` |
| `kitchen.queue` | `GET /api/stations/:id/queue`, with 30 dishes open |
| `kitchen.screen` | `GET /api/device/station-screen`, as the kitchen display |
| `kitchen.pass` | `GET /api/expo/board` |
| `kitchen.pass-screen` | `GET /api/device/pass-board`, as the second display set up as a pass screen |
| `dashboard.open` | `GET /management-api/session/me`, `/reports/overview` and `/reports/overdue-orders` |
| `filing.pass` | one filing pass that sends 50 waiting sales to the fake AEAT |

Only the requests in that column are inside the timer. A case's set-up runs untimed, and the case
stops the run if the answer does not show the set-up, for example if `kitchen.queue` sees fewer than
its 30 open dishes. The command prints the Node and SQLite it ran on, then each case's median for each
round, and writes the whole result, with the Node and SQLite versions, `load: "idle"`, the machine,
the commit, the seed, the profile and the row count.

**Compare two results.**

```sh
pnpm bench compare --before <file> --after <file>
```

It prints the Node and SQLite both results were made by, then the table. For each case it takes the median of the after result's round medians. It prints `slower` if that is
more than 10% above the before result's highest round median, `faster` if more than 10% below the
lowest, and `same` otherwise. Two measurements of the same small build, 3 samples and 2 rounds each,
printed in part, by a compare from before results recorded Node and SQLite (today's compare prints a
Node and SQLite line above the table):

```text
case                 before (round medians)  after (median)  verdict
payment.partial      3.62 ms to 7.12 ms      5.16 ms         same
floor.read           5.67 ms to 7.44 ms      5.59 ms         same
filing.pass          8.68 ms to 12.29 ms     10.45 ms        same
```

3 samples are too few to trust a verdict: keep the default of 200. A case only one result holds is
named under the table, as `only in before: …` or `only in after: …`.

`bench compare` exits 0 whenever it can read and parse both files, because a slower case is for a
person to judge. When the two results differ in Node, SQLite or STAT4, seed, profile or machine,
when either does not record which Node and SQLite made it, or when a case has no rounds or a round
median that is not a number, it prints `not compared: …` instead of the table, and still exits 0.
So read what it prints, never its exit status:

```text
not compared: bench: the two results differ in seed: 1 against 2
```

**Which Node and SQLite made a result.** `volume.json`, every `request-timings.jsonl` line and every
`measure` result record Node's version (`node`), SQLite's version (`sqlite`) and whether SQLite was
built with STAT4 (`sqliteStat4`), read from `node:sqlite` itself. A resumed build's `volume.json` names the run that finished it;
each timing line names its own day's. `bench compare` reads only `measure` results and checks them
as above; nothing checks the build files' stamps, so read them yourself before setting two builds'
day timings side by side.

The same Node version can carry a different SQLite, so a claim about how SQLite plans a query, or
what it was built with, is measured where `node:sqlite` reports the same SQLite and STAT4 as the box
image's base, which `deploy/Dockerfile`'s `runtime` stage names, not with a Mac's Homebrew Node, which links its own SQLite. From the repository root, this prints Node's version, SQLite's version and `1` when
SQLite was built with STAT4:

```sh
docker run --rm --pull always "$(sed -n 's/^FROM \(.*\) AS runtime$/\1/p' deploy/Dockerfile)" node -e 'const {DatabaseSync}=require("node:sqlite");const d=new DatabaseSync(":memory:");console.log(process.version,d.prepare("select sqlite_version() v").get().v,d.prepare("select count(*) n from pragma_compile_options where compile_options = '"'"'ENABLE_STAT4'"'"'").get().n)'
```

On 10 November 2026, run on `node:26-slim`, the base at the time, it printed `v26.13.0 3.54.0 0` (image digest `sha256:5adad64f9a1f…`), and the same script under Homebrew's Node on
macOS printed `v26.13.0 3.54.1 1`. The bench server matched the box image's base that day.

### When the bench runs

The owner decided on 10 November 2026 that the bench is not a step of every slice: "30 days, full
year rarely. that said, 30 days is still 30 minutes of build time. so i would make these tests
periodic rather than automatic", and later that day: "we'll do this seldom, even the 30 day test".
The [protection list](#the-protection-list) still runs before and after every slice.

- **A slice that changes a read on the selling path says so in its PR**, in one line starting
  `Sale-path read changed:` that names the request, so the next run knows which cases to read. A
  sale-path read is one that a request timed in the table above makes.
- **The 30-day run** (`--days 30`) happens when three flagged slices have landed since the last
  run, or on request. The watcher, or the owner, asks one lane to run it; nothing schedules it. It
  builds current `main` and compares it with an earlier run's result (see below).
- **The full year** (`--days 360`) runs only when the owner asks.
- **Where:** a rented Amazon machine, through [the command below](#running-it-on-amazon), started
  from the Debian 13 test box (192.168.10.10) with the `waitron-bench` profile (owner, 2 December
  2026, retiring the old server: "perhaps we should do the other tests on amazon"; the machine
  type and test box are the watcher's choice of the same day, and Stockholm its choice of 3
  December, none approved by the owner separately). Every run uses the same machine type, a
  c7i.xlarge in Stockholm (eu-north-1), and the same Debian image, so that `bench compare`'s
  machine check can match; whether two rentals record the same machine has not been measured yet.
  The first 30-day run there only records a starting result (step 2 of
  [How a run uses it](#how-a-run-uses-it), with `--measures 2`): there is nothing to compare it
  with yet. Its build and measure times go here once measured. Paris is refused for this account
  by its organisation's policy ("with an explicit deny in a service control policy", seen by the
  owner on 3 December 2026).
- **The result:** the lane that ran it writes the compare table, with both commits, into the A1308
  entry in `docs/backlog/architecture.md`, and names any case marked `slower` with the flagged
  slices that could explain it. Every run also writes there its commit, date,
  `--days` and the absolute path of its result folder on the test box (`~/bench-results/…`), so
  the next run and the watcher's count start from it.

The schedule is the watcher's decision of 10 November 2026, made on the owner's words above; the
owner has not approved it separately.

### How a run uses it

1. Build a bench venue on current `main`, in a new folder, and measure it.
2. If the machine type has no earlier run, measure the venue a second time and compare the two
   measurements with each other (`--measures 2`): any case that is not `same` shows how much noise
   that case has on the machine type. That is the starting result, and the run ends there.
3. Otherwise the before side is the measurement of the latest earlier run with the same `--days`,
   `--bills-per-day` and `--seed`; with none, the run takes step 2 for those settings.
   `bench compare` refuses two results whose settings differ, printing
   `not compared: bench: the two results differ in profile: …` (for `--days` or `--bills-per-day`)
   or `… in seed: …`. If it prints `not compared: …` because the two differ in `node`, `sqlite` or
   `sqliteStat4`, run the command again with that run's commit as `--commit`, and compare against
   its measurement. If it names `machine` (the processor, number of cores, memory, platform or
   hostname differ), Amazon has handed out a different machine under the same type: take step 2
   again, so the new machine record gets its own starting result.
4. Run
   `pnpm bench compare --before <earlier folder>/measure-1.json --after <new folder>/measure-1.json`
   from `apps/server` in any checkout with `pnpm install` done, after copying the two files from the
   test box; it only reads them. There is no pass mark: the rule is before against after on one
   machine type. Each run rents its own machine, so two runs may land on different Amazon hosts,
   and a before-and-after carries the noise between hosts as well as the change. The A1308
   design's §5 says that the appendices' absolute figures come from the reference micro PC when
   one is available, not from a developer Mac.

### Running it on Amazon

`apps/server/scripts/bench/aws-run.mjs` imports nothing outside Node, so it runs from any checkout
without `pnpm install`. Run it on the test box with a full commit sha:

```sh
node apps/server/scripts/bench/aws-run.mjs --profile waitron-bench --commit <sha> \
  --days 30 --bills-per-day 250 --seed 1 --max-hours 3 --results ~/bench-results [--measures 2]
```

Every flag but `--measures` is required; `--help` prints them. `--max-hours` is at least 0.25 and
at most 24. Whether a full year (`--days 360`) builds and measures within 24 hours on a c7i.xlarge
has not been measured. The commit must already be on GitHub: the rented machine fetches it from the
public repository by its sha. As written, the script:

1. refuses to start while any machine tagged `waitron.bench` exists in any state but `terminated`,
   and then deletes what an earlier, killed run left behind: its key pairs, and the rule that lets
   the caller's address reach the machine over SSH (the SSH rule, below);
2. rents one c7i.xlarge with the Debian 13 image named in the script and a 100 GiB disk, set to be
   deleted when it switches off, reachable over SSH from the caller's address only, and tells the
   machine at first boot to switch off after `--max-hours`. Once Amazon reports the machine ready,
   it lists the bench machines again: if another run started one at the same moment, this run gives
   way, deletes its own machine and exits with status 1 (both runs may give way);
3. stops before building unless the machine has a switch-off scheduled (`MODE=poweroff` in
   systemd's schedule file; a scheduled restart does not count), takes the switch-off time from the
   machine's own clock, and gives up 15 minutes before it (half the time, for a run under half an
   hour), copying back what exists;
4. builds and measures inside `node:26-slim` with its hostname fixed as `waitron-bench`, because
   `bench measure` records the hostname and `bench compare` refuses two results whose machines
   differ; that name follows the newest Node 26, so before reading a result as the box's, compare
   its Node, SQLite and STAT4 with what the `docker run` command above prints for the box image. The
   script prints the latest day line every three minutes;
5. copies `volume.json`, `request-timings.jsonl`, each measure result and its log, the compare
   table (with `--measures 2` or more), the logs and `run.json` into a new folder,
   `<results>/<UTC start>-<first 10 characters of the commit>-<days>d/` (for example
   `20261202T180000-625f8bbcba-30d`), and refuses to start if that folder exists; the venue itself
   is not kept;
6. on finishing, failing, Ctrl-C or SIGTERM, deletes the machine, waits until Amazon reports it
   `terminated`, writes that answer into `run.json`, and deletes the run's key pair and SSH rule.
   A machine whose launch was still under way is looked for by its tag until two minutes after the
   launch call ends. If the script cannot confirm the machine is gone, it prints `NOT DELETED:` with
   the machine's id and exits with a non-zero status (1; 130 after Ctrl-C, 143 after SIGTERM); that
   machine should still switch itself off at its time limit. The security group `waitron-bench`
   itself is kept between runs; it costs nothing, and the next run clears any SSH rule a run left in
   it (a run killed, stopped while it was opening SSH, or refused the rule's removal).

The script reads the pnpm version from the checked-out commit's root `package.json` on the rented
machine. Run on 2 December 2026 in Paris, the region then used, with lane G's `d618` profile,
which may not read machines there, it stopped at step 1 with Amazon's `UnauthorizedOperation`
message, exit status 1, and created no result folder. Run on 4 December 2026 in Stockholm with the
`waitron-bench` role, it created the security group, imported its key pair and added its SSH rule;
Amazon then refused `ec2:RunInstances` on the Debian image, and the script deleted the key pair,
removed the rule and rented nothing. The role's image rule required the owner to be Debian's
account number, but Amazon's permission check gives images from Amazon and its verified partners,
Debian's among them, the owner `amazon` (its EC2 policy examples: the policy "allows users to
launch instances from all AMIs owned by Amazon, or certain trusted and verified partners";
`describe-images` shows Debian's `ImageOwnerAlias` as `amazon`). The rule then named `amazon`, and
the next run, the same day at commit `b29e14dc70` with
`--days 2 --bills-per-day 30 --seed 1 --max-hours 1.5 --measures 2`, went through every step: it
built once and measured twice (all 13 cases `same` in its compare table), copied the results back,
deleted the machine and exited 0. Amazon records the machine starting at 19:34:18 UTC and its
deletion at 20:27:32 UTC, 53 minutes, about US$0.17 at the c7i.xlarge's US$0.1911 an hour
(Amazon's on-demand price in eu-north-1, read 4 December 2026), plus its disk and public address
for that time. Afterwards no machine tagged `waitron.bench` remained, the run's key pair was gone
and the security group held no rule. The `NOT DELETED:`, giving-way and Ctrl-C paths have run only
against stand-in `aws`, `ssh` and `scp` commands.

**The one-time owner step**, about 10 minutes in the Waitron Dev account's console. Only an
administrator of the account can create a role; lane G's login cannot. Roles and users (IAM) are
not tied to a region, so these steps name none.

The account's default network in Stockholm already exists (seen 3 December 2026); the script
stops with an instruction to create one if it finds none.

1. **IAM → Roles → Create role → Custom trust policy**: paste
   `apps/server/scripts/bench/aws/trust.json`, which lets the existing user `d618-owner-login`
   take the role. Continue without a managed policy, name the role **`waitron-bench`** and create
   it. Then **Permissions → Add permissions → Create inline policy → JSON**: paste
   `apps/server/scripts/bench/aws/policy.json`, name it `waitron-bench` and create it.
2. **IAM → Users → `d618-owner-login` → Permissions → Add permissions → Create inline policy →
   JSON**: paste `apps/server/scripts/bench/aws/user-policy.json`, name it `waitron-bench` and
   create it.

The account number in the files is not a secret. **What the role can and cannot do.** In Stockholm
only, it can start c7i.xlarge machines from images published by Amazon or a partner it has verified
(Debian's among them; the script itself uses only the one Debian image it names), with gp3 disks of
at most 100 GiB each at the speed included in the disk's price, tagged `waitron.bench`, using only a
security group and key pair carrying that tag, and change or delete only things carrying that tag.
It can read a tagged machine's console output (the messages it prints while starting), which the
script never does, so that a person can see why a machine never answered over SSH. It cannot create
logins or roles, reach any other Amazon service, or touch lane G's machines. Amazon's permission
rules cannot cap how many machines run at once, nor how many disks one machine is started with: the
script refuses a second run and, if two start at the same moment, gives way after launching; someone
using the role directly, outside the script, could start several, and each would still switch itself
off only if started the script's way. Nothing else, including the budget action that
`waitron-cloud/docs/d618-account-setup.md` describes (it covers lane G's launcher only), limits what
this role spends. The policy allowed every call of the 4 December run that finished.

Once the owner has done that, the lane, not the owner, adds this profile to the test box's
`~/.aws/config`; no secret moves, because it uses the key the `d618-owner` profile already holds:

```ini
[profile waitron-bench]
role_arn = arn:aws:iam::399258987100:role/waitron-bench
source_profile = d618-owner
region = eu-north-1
```

### What it does not tell you

- **The timings are taken on an idle database.** The cases run one at a time and nothing else uses
  the venue meanwhile. A slice that needs timings under load measures them itself.
- **The dataset is synthetic.** Its volumes and payment mix are the profile's, not a real venue's.
- **Not behind boot's middleware.** The routes are mounted without the middleware boot puts in front of them, so
  the timings leave it out.
- **The bench venue stays open across days.** A real box restarts sometimes; a resumed build
  reopens it, and carries on the attendance scan saved in the folder.
- **Each measure round starts from the same copy of the last day**, at the instant the build ended.
  Rounds do not see each other's writes. Within a round they do: each `filing.pass` sample adds 50
  sales first, so the last of 200 samples reads about 10,000 more sales than the first.
- **The bench's tables have no floor plan, and its stations change only `printHeldWork` from the
  defaults**, so the floor timings leave out the work a floor plan would add.

## Root receipt excerpts moved on 2026-10-23

2026-11-12, env2: the retained excerpts below keep their historical names. Current runs use
`WAITRON_TEST_HEALTH_DELAY`, `WAITRON_REQUIRE_TEST_TOOLS` and `WAITRON_FULL_DISK_ROOT` as described above.


These passages retain the root instruction receipts moved by A1026. They are excerpts
from `CLAUDE.md` at `0285925d8c0ff55c1e4b86423a0471e78ab6e9b8`, not new measurements.

### A test file whose awaits are all synchronous `node:sqlite` work gives the event loop no timer turn, so the venue watchdog kills its worker once the file outlasts `WATCHDOG_KILL_MS`; `useVenueDb` waits one real timer after every test

Cost: main run 38932759150's venue-service shard 1 lost its worker to the watchdog.

The watchdog's stamp reads `process.hrtime.bigint` and `setInterval` captured when `@waitron/store` loads.

### The stream loop test and the stream pause test need two pinned binaries: without them they are SKIPPED locally and FAIL in CI

A skipped run prints `1 skipped` and nothing else, so a local green run of `apps/server` may not have run them.

### On Vitest 4.1.12 a browser configured inside a project reads `connectTimeout` only from the OUTER config's `test.browser` block

Cost: A527's first forced-failure control passed. For Vitest 5 see [Browser connection timeouts](#browser-connection-timeouts).

### A test that starts the server in its own process writes to the venue database only before `startServer` or after `close()`

Cost: main run 38430159396 failed `boot.backup-network.test.ts`.

### In a suite whose `useVenueDb` sets `resetPerTest: false`, a port drawn for a test can be one an earlier test's rows still name

Cost: main run 39537349722's `test-server (16)` failed `print-agent-e2e.test.ts`'s discovery check, which a forced port collision reproduces (A945).

### A fiscal record in a test's database must not be dated more than a minute after the clock of a later write that records

Cost: the check turned fiscal and server fixtures red (A798-B slice 8 plan, E8, E9, decision 13).

### Concurrent coverage runs must not share a package's report directory, and an intentional second one belongs OUTSIDE the package

Vitest cleans a shared directory, so two overlapping runs over the same package end in `ENOENT`.

### A `spawnSync` timeout kills only the process it started; the script's own children keep running, so each run of a script keeps its files apart from the next

Cost: lane G's push failed `ci-workflow`'s paging case on a killed run's leftover call (A751).

### A test that changes the screen's global language restores it before the next case

Cost: A284's split test changed the labels in later transfer cases

### A browser test that checks something a screen does on a dialog's `wt-close` waits for that event first, or for the close event the screen sends from it, never for `vi.waitFor`'s one second alone, nor for the dialog's `open` to turn false

Cost: a devices-screen test failed A441's CI (#1477), and a finish-table test failed once in an 18-file till run and in 3 of 42 runs under CPU load (A927).

### A browser test sees whether a push happened by spying on `history.pushState` and `replaceState`, never by counting `history.length`

Cost: A506-12's Times tab check failed beside other files, and the unsaved-changes audit met it first.

### A test waits for a browser grant, such as a Web Lock, by tracking the request until it is answered — never by a fixed sleep

Cost: the Payments screen's reader-status tests failed CI on a late grant, fixed twice — W59 (#1168), then A320 (#1342).

### A click whose outcome depends on whether an update one listener schedules has run before a later listener sees the click is tested with `userEvent.click`, not `element.click()`

Cost: A505's row menu stayed open on the real page while every scripted test closed it.

### A placement check measures a box after the content that sizes it arrives, with room for CI's larger fonts on the side it expects the box

Cost: A771, the check failed 3 of 7 main runs.

### A proof by deletion says nothing about what the guard wrongly REFUSES, and that needs its own case

Cost: a write-queue re-entrancy guard turned every concurrent request in `packages/payments` into a 500.

### Measure the old version in a throwaway worktree, never by swapping files in the working one

Cost: a stash pop that took another session's stash, and edits and test files lost to swaps.

### A fixture no check reads is unverified data, and a green suite resting on it proves nothing

Cost: the shared alta fixture had drifted into a record AEAT would reject, masking a real defect in `recordSale`.

### A page asserted as a STRING, or reached only through its API, has nothing checking that it renders

Cost: a corrupted colour on `/setup/trust`, and an image library that answered 500 to the first person who opened it.

### In `packages/db`, whose Stryker config sets `ignoreStatic`, a test loads a source module with `import()` inside a case only when that case asserts on what the module builds as it loads

Cost: db's mutation score read about 86% (A539).

**14 November 2026:** paired-spare warnings use the separate 60-second upload/apply and two-minute
continuous-outage policy in [the 3c plan](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-14-a947-3c-spare-follows.md); the ordinary-bucket threshold below is unchanged.

### The bucket stream never makes a sale wait on the BUCKET and never fails `/health` — but a sale can wait behind Litestream's own local checkpoint, for as long as that checkpoint holds the write lock

While Litestream runs, its own checkpoints restart the side file; when that does not hold it under a size limit, stopping Litestream (`backup.stream_paused`) and folding the file back in the write queue (`checkpointTruncate`, `packages/store/src/index.ts`) bounds it.


## Collect an allocation that finishes after its caller stops waiting

When a timed operation allocates an owned resource, pass its cancellation signal
and account for the allocation itself during cleanup. Ending the caller's wait
alone does not establish that no resource was created.

A799 cut 3's `scratch allocation custody` case in
`scripts/a799/fetch.test.mjs` delays the scratch adapter beyond the fetch deadline.
Before the fix, the fetch returned its deadline failure before the adapter
returned a root, so the root was absent from its disposal set. The test now checks
that this late result is collected and disposed within the cleanup reserve.
The separate never-settling case requires `fetch.cleanup`, recording unresolved
allocation rather than reporting a completed handoff. These tests use injected
in-memory resources; the real filesystem adapter remains unqualified.

Run `pnpm exec vitest run scripts/a799/fetch.test.mjs`. The accepting handoff,
late allocation, cancellation rejection and unresolved allocation cases exercise
the same resource owner with different completion orders.


The same cut's whole-branch review supplied compound-failure and cancellation
controls. Pending file operations now settle before partial removal is attempted,
and repeated disposal shares its original promise. A standalone Node probe checks
that a referenced cleanup timer keeps the caller alive to report its refusal;
the original exited with status 13 during its unresolved top-level await. A
separate shared-reserve case caught two overlapping disposals and cleanup steps
that each consumed a fresh allowance. These are synthetic adapter tests; future
real adapters must still qualify cancellation, handle identity and custody.


A final cut-3 probe moved only the JavaScript wall clock backwards while cleanup
waited. The Date-based allowance then renewed across steps; the regression now
checks elapsed time with a monotonic clock. Budget arithmetic uses
`node:perf_hooks` performance time, independently of captured record timestamps.


## Root detail moved on 2026-10-26

These excerpts retain the supporting detail and full guard limits from `CLAUDE.md` at
`fa3e76787188a08a8367477202cb03e5840d1b7d` before A1114 shortened the root entries.
They are source excerpts, not new experiments or changes to the rules.

### A test file whose awaits are all synchronous `node:sqlite` work gives the event loop no timer turn, so the venue watchdog kills its worker once the file outlasts `WATCHDOG_KILL_MS`; `useVenueDb` waits one real timer after every test.

**A test file whose awaits are all synchronous `node:sqlite` work gives the event loop no timer
turn, so the venue watchdog kills its worker once the file outlasts `WATCHDOG_KILL_MS`;
`useVenueDb` waits one real timer after every test.** Guard: two cases in
`packages/db/src/testing/venue-db.test.ts`, weaker than the rule — a suite opening its venue
folder without `useVenueDb` gets no turn. Guard: the cases under "a holder whose test fakes the
clock" in `packages/store/src/venue-liveness.test.ts`, weaker than their name: default options
only, and only when the store loads before the clock is faked. Receipt:
[testing-guide.md](testing-guide.md#a-file-of-synchronous-database-work-gets-no-timer-turn-unless-usevenuedb-yields-one).

### The stream loop test and the stream pause test need two pinned binaries: without them they are SKIPPED locally and FAIL in CI.

**The stream loop test and the stream pause test need two pinned binaries: without them they are
SKIPPED locally and FAIL in CI.** Install both with
`node scripts/setup-litestream.mjs && node scripts/setup-s3-test-server.mjs`. The S3 rehearsal
scenarios, send gate and interrupt suites (`apps/server/src/s3-rehearsal-scenarios.e2e.test.ts`,
`aws-send-gate.e2e.test.ts`, `aws-rehearsal-interrupt.e2e.test.ts`) and the spare's store suite
(`apps/server/src/spare-store.test.ts`) and the practice spare's takeover
(`apps/server/src/spare-practice-mark.e2e.test.ts`) need versitygw alone and skip
and fail the same way; the two-box joining test (`apps/server/src/spare-join.e2e.test.ts`) needs
both. Guard: `scripts/ci-workflow.test.mjs`, weaker than its name — it reads
`ci.yml` as TEXT, so install commands left only in a YAML comment, or in a step an `if:` switches
off, pass it. Receipt:
[testing-guide.md](testing-guide.md#the-stream-loop-test-skips-locally-without-its-two-binaries-and-a-skip-reads-as-a-pass).

### The full-disk start tests need a small real filesystem

2026-11-12, env2: current Linux runs use `WAITRON_FULL_DISK_ROOT`, with one mount point per test file; the source excerpt below retains its old variable name.

**The full-disk start tests need a small real filesystem**: on macOS they make one with
`hdiutil`; on Linux they read `WAITRON_FULL_DISK_DIR`, are SKIPPED locally without it, and FAIL
in CI. Cost avoided: a local Linux skip reads as a pass. An interrupted macOS run can leave its
image attached, and `pnpm reap` does not detach it.
Guard: `scripts/ci-workflow.test.mjs`, weaker than its name — it reads `ci.yml` as text. Receipt:
[testing-guide.md](testing-guide.md#the-full-disk-start-tests-run-on-a-small-filesystem).

### In a suite whose `useVenueDb` sets `resetPerTest: false`, a port drawn for a test can be one an earlier test's rows still name

**In a suite whose `useVenueDb` sets `resetPerTest: false`, a port drawn for a test can be one an
earlier test's rows still name**, so a test that finds a row by address checks that the row
is its own. Guard: `apps/server/src/print-agent-e2e.test.ts`'s `portsNoPrinterNames` and
pre-discovery row check, weaker than the rule — they cover that one test. Receipt:
[testing-guide.md](testing-guide.md#a-drawn-port-can-be-one-an-earlier-test-in-the-same-database-already-registered).

### A suite whose test outlasts Vitest's per-test timeout fails HEALTHY runs.

**A suite whose test outlasts Vitest's per-test timeout fails HEALTHY runs.** Set the bound above
the SUM of its waits plus its untimed work, not the largest one; under `packages/` and `apps/` the
bound usually comes from the package's `vitest.config.ts`. Guard:
`scripts/spawn-timeout-budget.test.ts`, which scans `scripts/` ALONE — nothing checks the rule
under `packages/` and `apps/` — and is weaker than its name over the half it covers: it reads
TEXT and checks only the largest SINGLE wait.

### A `spawnSync` timeout must clear the CHILD's own worst case, retry loops included

2026-11-12, env2: current runs shorten the wait with `WAITRON_TEST_HEALTH_DELAY`; the source excerpt below retains its old variable name.

**A `spawnSync` timeout must clear the CHILD's own worst case, retry loops included**, or it kills
the child and returns `status: null`, which reads as a broken test. Cut the WAIT, not the retrying
(`WAITRON_SH_HEALTH_DELAY`). Nothing guards the rule in general.

### A `spawnSync` timeout kills only the process it started; the script's own children keep running, so each run of a script keeps its files apart from the next.

**A `spawnSync` timeout kills only the process it started; the script's own children keep running,
so each run of a script keeps its files apart from the next.** Receipt:
[testing-guide.md](testing-guide.md#a-spawnsync-timeout-kills-only-the-process-it-started).
Guard: the leftover-call case in `scripts/ci-workflow.test.mjs`, weaker than the rule — it covers
that one script; nothing guards the rule in general.

### A test that shells out to `git` must clear `GIT_DIR` and its family.

**A test that shells out to `git` must clear `GIT_DIR` and its family.** Git exports `GIT_DIR` to
every hook, so a hand-isolated fixture writes into the real repo. Run such a suite once under
`GIT_DIR` before trusting it.

### Browser recovery tests read the native control inside a shared component.

**Browser recovery tests read the native control inside a shared component.** A host's `checked`
property can report the expected value while its inner checkbox is visibly wrong.

### A browser test that checks something a screen does on a dialog's `wt-close` waits for that event first, or for the close event the screen sends from it, never for `vi.waitFor`'s one second alone, nor for the dialog's `open` to turn false.

**A browser test that checks something a screen does on a dialog's `wt-close` waits for that event
first, or for the close event the screen sends from it, never for `vi.waitFor`'s one second alone,
nor for the dialog's `open` to turn false.** Nothing guards it. Receipt:
[testing-guide.md](testing-guide.md#a-browser-test-waits-for-a-dialogs-close-event-not-a-timer).

### A browser test sees whether a push happened by spying on `history.pushState` and `replaceState`, never by counting `history.length`

2026-11-14: now guarded by `scripts/no-history-length.test.ts`; its limits are in
[A browser test sees a push through `pushState`](#a-browser-test-sees-a-push-through-pushstate-not-historylength).

**A browser test sees whether a push happened by spying on `history.pushState` and `replaceState`,
never by counting `history.length`**, which Chromium stops at 50. Nothing guards it. Receipt:
[testing-guide.md](testing-guide.md#a-browser-test-sees-a-push-through-pushstate-not-historylength).

### A proof-by-deletion belongs to the SHAPE of the code it was taken against.

**A proof-by-deletion belongs to the SHAPE of the code it was taken against.** Restructure that
code and the deletion can stop failing while every test stays green — re-run the control, and move
the proof to whatever still catches it.

### Treat "there is a test" as an unfinished sentence.

**Treat "there is a test" as an unfinished sentence.** Coverage proves a line executed, not that
anything asserted on the result. Ask which assertion would fail if the behaviour were deleted; "it
doesn't throw" is not an answer. `pnpm --filter @waitron/ui mutation` checks this systematically.

### A package config must name its own source tree in `coverage.include`, or an untested file stops being counted

**A package config must name its own source tree in `coverage.include`, or an untested file stops
being counted** — and moving code into one RAISES the percentage. Guard:
`scripts/coverage-thresholds.test.ts`, which looks for one exact string. That include is not
anchored to the package, so a sibling whose name extends this one's can land in its report.

### Use the `/* v8 ignore start */` … `/* v8 ignore stop */` pair, not `/* v8 ignore next */`.

**Use the `/* v8 ignore start */` … `/* v8 ignore stop */` pair, not `/* v8 ignore next */`.**
Marked `next`, a package's guards failed its branch bar silently (#437). Nothing guards it.

### In `packages/db`, whose Stryker config sets `ignoreStatic`, a test loads a source module with `import()` inside a case only when that case asserts on what the module builds as it loads

**In `packages/db`, whose Stryker config sets `ignoreStatic`, a test loads a source module with
`import()` inside a case only when that case asserts on what the module builds as it loads** (as
`describeSchemaConformance`'s `reload` does); otherwise it imports at the top of the file. Nothing
guards it. Receipt:
[ci-and-gates.md](ci-and-gates.md#reading-packagesdbs-score-by-hand).

### A default you did not state is not a value you tested

**A default you did not state is not a value you tested**, and a library default can be computed
from the RUNNING runtime. State it at every call site that shares it. Guard: the two
pinned-algorithm cases in `packages/identity/src/passkey.test.ts`.

### The bucket stream never makes a sale wait on the BUCKET and never fails `/health` — but a sale can wait behind Litestream's own local checkpoint, for as long as that checkpoint holds the write lock

**The bucket stream never makes a sale wait on the BUCKET and never fails `/health` — but a sale
can wait behind Litestream's own local checkpoint, for as long as that checkpoint holds the write
lock**. A copy fifteen minutes behind (a copy to a paired spare: over 60 seconds, the worse of
its upload and the spare's apply delay) raises `backup.stream_behind`, unless a stopped, refused
or unusable-settings alert already explains it (`apps/server/src/alert-sources.ts`). Guards, narrower
than the rule: `apps/server/src/stream-pause.e2e.test.ts`,
`apps/server/src/stream-loop.e2e.test.ts` (both skipped locally without their binaries), the
bucket-copy cases in `apps/server/src/health.test.ts`, and the "raises backup.stream_behind at
exactly fifteen minutes" and "warns only above sixty seconds of the worse upload/apply delay and
recovers" cases in `apps/server/src/alert-sources.test.ts`. Receipt:
[testing-guide.md](testing-guide.md#a-sale-can-wait-behind-litestreams-own-checkpoint).

### Dispatch events when testing a `composedPath()` guard.

**Dispatch events when testing a `composedPath()` guard.** An undispatched `KeyboardEvent` has an
empty path, so the test can pass without reaching the branch it claims to check.

### Position a native popover before its first paint.

**Position a native popover before its first paint.** Positioning from the asynchronous `toggle`
event left the menu at `(0, 0)` for its first frame.

### Test public recovery links through the real boot modes that serve them.

**Test public recovery links through the real boot modes that serve them.** Mounting a route on a
bare Hono app cannot establish that trading or recovery boot installs it.

### Test provider HTTP refusals through the real client, as well as a throwing fake seat.

**Test provider HTTP refusals through the real client, as well as a throwing fake seat.** A fake
proved the thrown error preserved the local reader while the HTTP client silently accepted
401/403/409.

## Keep a document identifier on one template text node

When a label and identifier must read as one string, interpolate the complete string. A formatter
can wrap adjacent Lit interpolations onto separate lines, changing the DOM text between them.
The identifier remains unchanged in storage while a screen assertion, copy or reader receives
extra whitespace. The receipt builder now supplies the complete recipient line to the till.

Measured on A963, 2026-10-28: after formatting the new recipient label expression, the unchanged
`NIF: B11223344` assertion and two new passport assertions failed on intervening newlines. One
string interpolation restored all 211 ticket cases without changing their assertions. Receipt
logs: `~/waitron-campaign-e/receipts/a963-task8-20261028/till-dialog-final.log` and
`ticket-final.log`. No change to stored identity was involved.


## Server tests send the till's person header through one setup file

The server refuses a till request whose `x-waitron-person` header does not name the person signed
in on the device (`personRefusal` in `apps/server/src/till-session.ts`). So that the other server
tests send what a correct till sends, `apps/server/vitest.config.ts` loads
`apps/server/src/testing/tab-person-setup.ts` before every test file. It wraps `loginWithPin`,
Hono's `request` and the global `fetch`, and notes the person of each session token: the token
`loginWithPin` returns, and the cookie a successful `POST /api/session` sets when its answer names
a `personId`. A later request carrying a noted token in its cookie and no person header gains that
token's person (`initNamingPerson` in `apps/server/src/testing/tab-person.ts`). It never replaces a
header a test set. A `Request` handed over with no init gains the header in place, so a test that
reuses that object's headers for another person's request still names the first person. The notes
are a module's map, reset with the module graph for every test file. `tab-person-setup.ts`
does not add `x-waitron-venue-mode`: a test acting as a till on a live box sets that itself.

A test of a request naming someone else sets the header itself, and the harness keeps it, as the
person-refusal cases in `till-api.drafts.test.ts`, `till-api.groups.test.ts`
and `draft-discard.test.ts` do. A test of a request naming nobody calls
`leaveSessionAlone(token)` from `testing/tab-person.ts`: that session's requests then carry only the
header the test gives them, or none. `till-session.person.test.ts`,
`till-api.session-person.test.ts`, `till-api.sign-in.test.ts` and `device-api.test.ts` do. A test that gives a session a token or a person in the database
itself notes it with `noteSessionPerson(token, personId)`, as the allergy suites and
`testing/kitchen-allergy-fixture.ts` do. The cost: a server test that sets no header and leaves no
session alone sends the noted person, so it reaches the refusal only by setting the header itself or
by calling `leaveSessionAlone`.

## Till tests start each test without a page sign-in note or a remembered person

`apps/till/vitest.config.ts` loads `apps/till/test/fresh-tab-setup.ts` before every test file, and
it removes the page's sign-in note (`waitron.pageSignIn` in `sessionStorage`) before each test, so
no test inherits a sign-in an earlier test's page noted. It also removes the person each device's
lock screen remembers (`waitron.lastOperator.<device id>` in `localStorage`), so a test that wants
one sets the key inside the test or in its own `beforeEach`. The till fixture's `stubApi` refuses the
reload's sign-in check (`resume`) by default (`apps/till/test/till-app-fixture.ts`), so a remounted
app shows the lock screen. A test that wants a restore saves a note, overrides `resume`, and makes
the page report a reload with `loadedAs("reload")` from `apps/till/test/page-load.ts`: the till
restores only on a load the browser reports as a reload.

## Root receipts moved on 2026-10-31

These excerpts retain the root instruction receipts from `CLAUDE.md` at
`a8ce834d69f298f7e062aaf1cd8b587e62be0171`. They are not new measurements.

### Bound values and growing inserts

2026-11-14, INSERTS-GROW: the table-round exception and its backlog entry are retired. The excerpt
below records the earlier state; use the [current rule](#the-store-caps-the-values-one-statement-binds-at-official-nodes-limit).

- **Official Node's SQLite binds at most 32,766 values in one statement; Homebrew's binds 250,000.**
  `openVenueStore`'s connections set the lower limit, so local runs refuse what CI refuses. An
  insert whose rows grow with an order must go through `insertInChunks` or `statementChunks`; the table round's
  `insertTabRound` does not yet, and no sweep has read every insert (see the backlog). Cost: a
  2,001-dish order passed locally and failed CI. Guard: the bound-value case in
  `packages/store/src/index.test.ts`, weaker than the rule: it proves the store's connections, not
  that growing inserts are chunked. Receipt:
  [testing-guide.md](testing-guide.md#the-store-caps-the-values-one-statement-binds-at-official-nodes-limit).

### Separate full-disk filesystems

2026-11-12, env2: current Linux runs set `WAITRON_FULL_DISK_ROOT` to the parent of separate mount points; the source excerpt below retains its old names.

- **Full-disk tests use a small real filesystem:** macOS makes one with `hdiutil`; Linux
  needs `WAITRON_FULL_DISK_DIR` (and `WAITRON_FULL_DISK_DIR_START_AGAIN`,
  `WAITRON_FULL_DISK_DIR_FROM_SPARE`, `WAITRON_FULL_DISK_DIR_BACKUP_ROOM`,
  `WAITRON_FULL_DISK_DIR_HANDOVER`, `WAITRON_FULL_DISK_DIR_PLACEMENT` and
  `WAITRON_FULL_DISK_DIR_RESTORE` for the second to seventh files: two files filling one filesystem could fail each other, as the server's `maxWorkers: 4` can
  run them at once), otherwise skips locally and fails CI. Interrupted
  macOS images can remain attached; `pnpm reap` does not detach them. Guard:
  `scripts/ci-workflow.test.mjs`, weaker than its name: reads workflow text.

### Child process clock guard scope

2026-11-24: the promotion restart checks moved from `hour-promotion.test.ts` to the in-process boots in `boot.handover-chart-moved-on.test.ts`.

- **A test child process that freezes `Date` freezes `performance.now` with it**, or the hour clock
  refuses it only on a slow runner. Guard: the one-time 1.1-second holds in the children of
  `apps/server/src/hour-recovery-placement-1.test.ts`, `apps/server/src/hour-recovery-placement-2.test.ts`
  and `apps/server/src/hour-promotion.test.ts`, weaker than the rule: those children only. Receipt:
  [testing-guide.md](testing-guide.md#a-child-process-that-freezes-date-freezes-performancenow-with-it).

## Root receipts moved on 2026-11-02

These excerpts retain the root instruction receipts from `CLAUDE.md` at
`1d03a7c42142478f6ecabc834f08ffd58bd04d07`. They are not new measurements.

### Pinned Litestream and versitygw for the stream tests

- **Install pinned Litestream and versitygw before stream loop/pause tests:**
  `node scripts/setup-litestream.mjs && node scripts/setup-s3-test-server.mjs`. S3 rehearsal/send-gate/
  interrupt suites need versitygw alone. Missing binaries skip locally and fail CI. Guard:
  `scripts/ci-workflow.test.mjs`, weaker than its name: text reads accept commented or disabled setup.

### Full-disk test filesystems and attached macOS images

2026-11-12, env2: current Linux runs use `WAITRON_FULL_DISK_ROOT`; the source excerpt below retains its old variable name.

- **Full-disk tests use a small real filesystem:** macOS makes one with `hdiutil`; Linux
  needs `WAITRON_FULL_DISK_DIR`, otherwise skips locally and fails CI. Interrupted macOS images
  can remain attached; `pnpm reap` does not detach them. Guard: `scripts/ci-workflow.test.mjs`,
  weaker than its name: reads workflow text. [Separate filesystems and variables](testing-guide.md#root-receipts-moved-on-2026-10-31).

### Where a project's browser reads connectTimeout

- **On Vitest 4.1.12 a browser configured inside a project reads `connectTimeout` only from the
  OUTER config's `test.browser` block**; the command-line flag and that project's own `browser`
  block are ignored without a word. Nothing guards it. Receipt:
  [testing-guide.md](testing-guide.md#browser-connection-timeouts).

### The browser diagnostic pause and its page.viewport hang

- **A diagnostic pauses a browser test page only after its file has been silent for 60 seconds
  beyond its running cases' time limits and the project's hook time limit, and cancels a pause left
  waiting**: a `page.viewport` call hung until its 30-second hook timeout from the instant of a
  pause, and repeated pauses reproduced the hang locally (A1307). Guard:
  `scripts/vitest-file-progress.test.mjs`, weaker than its name: this reporter only, fake pages, not
  Chromium. Receipt: [ci-and-gates.md](ci-and-gates.md#a-browser-file-silent-past-its-time-limits-gets-a-stack-sample).

### Passkey tests and already-loaded modules

- **Browser passkey tests stub `navigator.credentials`, keeping the WebAuthn library real.** A
  module mock cannot replace an already-loaded browser ES module.

### Source scanners and screenshot directories

- **Source scanners select files, not just paths ending in `.ts`.** A failing browser test creates a
  screenshot DIRECTORY named `*.test.ts`; `sourceFilesIn` checks `isFile()`.

### Whole-tree guards and the root-guards job

**2026-12-24 (A2342).** The hook also runs the document pointer guard on [selected paths](ci-and-gates.md#the-pre-push-hook).

2026-11-08: the hook no longer runs root guards, and pull-request results are no longer reused (#2557); see [the current pre-push checks](ci-and-gates.md#the-pre-push-hook) and [scoped tests and full verification](ci-and-gates.md#scoped-tests-and-full-verification).

- **A guard that reads the whole tree belongs in the ROOT Vitest project**, which the
  `root-guards` job runs unless main reuses verified equal-tree PR CI; the hook runs it on every
  non-docs push. The root project does
  not typecheck, and a module tested only from there must be in the root `coverage.include` to be
  measured at all, and excluded from its own package's.

### Vitest 4's missing default coverage excludes

- **Vitest's default `coverage.exclude` list is empty; it always leaves out only setup files, test
  files, config files, virtual modules and `node_modules`.** What else scopes a package's report now is its
  own `coverage.include`. `include`/`exclude` still replace rather than merge, and a config
  measuring nothing still exits 0 with the thresholds intact, so read the per-file table rather than
  the exit code.

### Checks inside every database test's hooks

- **Code every database test runs — `useVenueDb`'s hooks — never checks something already
  guaranteed**: that check's mutants change nothing, so each runs every test that reaches it, up to every database
  test, and on CI's runners some ran to Stryker's per-mutant timeout. Nothing guards it. [Receipt](ci-and-gates.md#dbs-mutation-shards-are-packed-by-estimated-cost).

## A query plan's index name does not bound its range

When you check a query's cost, check which rows feed its index lookup. A1370's station-queue
case kept passing when its bill subquery selected every bill: the plan still used
`ticket_items_order_idx`, and the outer filter returned the same kitchen work.

`apps/server/src/history-read-plans.test.ts` observes those candidates by wrapping the emitted
subquery's selected bill id in an identity function on the test connection. It checks the ids
the real subquery emits, alongside its plan and public result. Replacing the subquery's filter
with a condition that admits every bill fails that check in the disposable control. Checking
the index name alone missed the historical candidates being passed to the lookup.

Exercise a hot query without planner statistics: a box gathers none
([decision, A1469](../backlog/architecture.md#decisions-and-deliberate-limits)), so that plan is
the one it runs. A1372's printer-id subquery and explicit
status set used both keys of `print_jobs_pull_idx` before statistics were gathered, but the same
fixture planned a full job scan afterwards. The final printer-first candidate lookup names the
existing index, and its history suite checks both planner states. A separate failed-job lookup
also names that index so retry ordering does not scan delivered history for each candidate.


## HOLD paper can remain after its group stops being held

Exercise requested work at the pass as well as a group still marked held when testing instructions
sent to stations with recorded HOLD paper. Keep a never-printed requested-work control: a broad
`requestedAt` arm can send a notice where no HOLD paper was recorded.

A1378's final review found that its new name-change paper reused a note reader that admitted only
fired items or groups still held. Its recorded-HOLD/pass probe printed no name slip. The new F1
cases in `party-name-paper.test.ts` and `order-kitchen-note.corrections.test.ts` failed for recorded
paper and retained the unprinted controls. A temporary base checkout at `1072f1cbd6` reproduced the
note omission too (one failure, one passing unprinted control). Joining the recorded group/station
pair admits the waiting work; both name and note cases then pass. No schema change was needed.


## Poll real I/O without advancing a frozen Date

A test that needs `Date` pinned while it waits on real I/O, and asserts an exact time the code reads
from `Date`, pins it with `vi.setSystemTime` alone and installs no fake timers. Under
`vi.useFakeTimers`, even `toFake: ["Date"]`, Vitest 4.1.12 moves the pinned instant
(`dist/chunks/test.DNmyFkvJ.js`): `vi.waitFor` calls `vi.advanceTimersByTime(interval)` at every
check, the first included, and on each tick while an async check is still pending (about line
3380; `vi.waitUntil` about 3428); `expect.poll` calls it after each failed attempt, before
retrying (about line 3797). The interval defaults to 50 ms. Without fake timers `setSystemTime`
swaps in a fixed mock `Date` (about line 3316) and `vi.isFakeTimers()` is false, so neither wait
moves it; `vi.useRealTimers()` puts the real `Date` back.

Cost: CI run 46523194930 (job 142217971675, server shard 9) read
`apps/server/src/boot.venue-details.test.ts`'s archive deadline as `2026-10-07T12:00:00.050Z`
against `2026-10-07T12:00:00.000Z`. The backup scheduler reads the wall clock for that deadline
when the first scheduled copy settles; which of the file's polls missed and moved `Date` in that
run, the log does not show. Reproduced on 1 December 2026 by holding the start of each copy in
`createBackupSchedule` for real time (not kept), running
`pnpm --filter @waitron/server exec vitest run src/boot.venue-details.test.ts --reporter=default`:
with `vi.useFakeTimers({ toFake: ["Date"] })` the three account-email clock cases failed, reading `.200Z`
and `.250Z` under a 300 ms hold and `.650Z` under 800 ms; with that line removed and the same
polls, all 7 cases passed under both holds. The 8 November version of this section said
`expect.poll` kept the pinned instant, which holds only while every attempt passes first time.

## pnpm test drops a name filter without a bare double dash

Give `pnpm test` a name filter only after a bare `--`. With `pnpm run test` or `exec vitest run`,
leave the `--` out. Measured on 16 November 2026 with pnpm 9.15.0 in `packages/shared`, whose
`test` script is `vitest run`, against `src/scales.test.ts` (43 cases, 6 of them with "counts" in
their names):

| Command                                                                      | What pnpm ran                                   | Tests                |
| ---------------------------------------------------------------------------- | ----------------------------------------------- | -------------------- |
| `pnpm --filter @waitron/shared test src/scales.test.ts -t counts`            | `vitest run "src/scales.test.ts"`               | 43 passed            |
| `pnpm test src/scales.test.ts -t counts`, run in `packages/shared`           | `vitest run "src/scales.test.ts"`               | 43 passed            |
| `pnpm --filter @waitron/shared test src/scales.test.ts -- -t counts`         | `vitest run "src/scales.test.ts" "-t" "counts"` | 6 passed, 37 skipped |
| `pnpm --filter @waitron/shared test -- src/scales.test.ts -t counts`         | `vitest run "src/scales.test.ts" "-t" "counts"` | 6 passed, 37 skipped |
| `pnpm --filter @waitron/shared run test src/scales.test.ts -t counts`        | `vitest run "src/scales.test.ts" "-t" "counts"` | 6 passed, 37 skipped |
| `pnpm --filter @waitron/shared exec vitest run src/scales.test.ts -t counts` | Vitest directly                                 | 6 passed, 37 skipped |

With `exec vitest run` or `pnpm run test`, the bare `--` has the opposite effect. Measured on 2 January 2027 (Vitest 5.1.2) in
`packages/shared` against `src/suggested-tip-rates.test.ts` (12 cases) with one case's name:
`pnpm exec vitest run <file> -t "<name>"` ran 1 and skipped 11, and
`pnpm exec vitest run <file> -- -t "<name>"` ran all 12. `pnpm run test` gave the same two results.

The dropping runs exit 0 and print a passing count, so a filtered run that "passed" may have run
the whole file. `pnpm help test` prints `Usage: pnpm test [-- <args>...]`. This guide's own
commands use `exec vitest run`; some landed plans name the dropping form (for example
[2026-11-12-a1209-help-tooltip-placement.md:33](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-12-a1209-help-tooltip-placement.md)). This was measured on that
one package's script.

## Commands that run, or overwrite, something other than you asked

Each of these cost a session time in November or December 2026. The first three were run again on
2 January 2027 with Vitest 5.1.2, Stryker 10.2.0 and Node 26.13.1.

- **`vitest list --json <file>` overwrites `<file>`.** It takes the next argument as its output
  path. Write `--json=<path>`.
- **Vitest sets `MODE` to `test` in a test's environment.** A run started with `MODE=normal` read
  `process.env.MODE` as `test`. Give a scenario switch another name, and assert its value.
- **`stryker run --incremental false` exits at once** with `Invalid config file "false"`: the flag
  takes no value and only switches incremental mode on, which every package's `stryker.config.json`
  already does. To retest everything, pass `--force`. To switch incremental mode off, use a config
  file that sets `incremental: false`, as `packages/shared/stryker.ci.config.mjs` does.
- **An empty list of changed test files runs every test**, because Vitest with no filter runs the
  package. Print the list and check it is not empty before passing it on.
- **`scripts/run-with-deadline.mjs --diagnostics` prints every process's command line when time runs
  out** (`ps -axo …`), including other sessions' on the shared Mac. The flag also names the unfinished
  test files. Use it only when you need them or that list; then send the output to a local file and
  quote only the test's own lines.
- **Vite can reload part-way through a first browser run**, after it has optimised a module it had
  not seen (`lit/directive.js` was one), and leave no tests run or a failed dynamic import. Run the
  same command again with the cache warm, and read the file and test counts.

## Machine and container traps that look like a broken test run

Each of these cost a session time in December 2026.

- **A browser run that hangs just after launch on macOS**, with `FSEStart` in a process sample, is
  waiting for the Mac's file watcher. Start it with `CHOKIDAR_USEPOLLING=1`.
- **A checkout kept under the Mac's temporary folder loses files**: macOS clears old ones, and then
  `pnpm exec vitest` says `Cannot find module …/vitest.mjs` although `pnpm install` said `Done`.
  `pnpm install --frozen-lockfile --force` puts them back.
- **The `node:26-slim` image has no `ps`, and a container whose main process is `sleep` keeps exited
  orphans**, which `kill -0` still finds. For a test of processes, install `procps` and start the
  container with `docker run --init`.

## A matrix that varies two inputs separately never tests them together

When a test grid varies two inputs, list the pairs a person meets before trusting it — above all
the screen's default load, which is the one pair every visitor sends.

#339 (the image library) passed an isolated run-it review and green CI, and the first person
to open the screen got a 500 on every visit. The library's first read asks for a
relevance sort with an empty search box; with nothing to rank, the sort was built over bare
constants and the database refused it. Every relevance test also typed a search term, and every
empty-search test fell through to date order, so no case crossed the two. #344 fixed it; its
description says the crossed case it added fails without the fix, with the database's error.

## A two-sided concurrency test starts the waiting side after the holding side says it holds

Start the waiting side of a two-writer test only after the holding side signals that it holds the
lock. The first version of #456's racing test started the transaction that holds a row and the save
that should wait for it one after the other, without waiting for the first to hold anything. It
passed locally and failed on CI with "timed out waiting for the save to reach the row the blocker
holds", having proved nothing rather than found a bug (backlog commit `f59a16087e`). The fix did
exactly that. That test was on PostgreSQL; #489 (`aabdde6a8e`) removed it and added a SQLite
version, now `packages/menu/src/product-modifiers.concurrency.test.ts`, which was not checked for
the shape.

## Root receipts moved on 2026-11-09

These supporting fragments are from `CLAUDE.md` at
`c7ca274eeb1426f64a825164ee3411630545efcd`. The headings identify their unchanged root entries.

### Floor-test day changes

> , or a run across the venue's day change can be refused
> `floor_today.out_of_date`.

### Test project order

> : Vitest 4 runs a `groupOrder: 0` project that runs one isolated worker AFTER every other
> group.

### Database helper mutation cost

> : that check's mutants change nothing, and on CI's runners some ran to Stryker's
> per-mutant timeout.

## Root receipts moved on 2026-11-11

These excerpts are from `CLAUDE.md` at `62a38292d2cd628ec2bae8eff3fa6bfba47e95bb`; they are not new
measurements. Each heading names a root entry that still names its guard and says the guard is
weaker than its name or the rule; the excerpt is the original sentence, which says what the guard
does not see.

### One target

> Guard: `scripts/venue-db-helper.test.ts`, weaker than its name — it holds only that nothing names
> the retired helper `usePgliteDb`.

### Synchronous `node:sqlite` tests need a real timer turn for the venue watchdog; `useVenueDb` yields after each test

> Guards: `packages/db/src/testing/venue-db.test.ts` and
> `packages/store/src/venue-liveness.test.ts`, weaker than the rule: only the helper/default options
> and store loaded before fake clocks; manually opened folders get no helper turn.

### A test's timeout must exceed the SUM of its waits plus untimed work

> Guard: `scripts/spawn-timeout-budget.test.ts`, weaker than its name: text scan of `scripts/` only,
> checks only the largest single wait; packages/apps unguarded.

### A package config names its own source tree in `coverage.include`

> Guard: `scripts/coverage-thresholds.test.ts`, weaker than its name: looks for one exact string;
> include paths are not package-anchored.

## Shared component tests: browser helpers, axe and forced colours

Component tests run in real Chromium (Vitest browser mode), not jsdom: computed styles,
`adoptedStyleSheets` and shadow-DOM event composition do not exist in a DOM simulator.
`packages/ui/src/test-helpers.ts`:

- `mount(html)` makes a fresh host `<div>`, calls `applyTokens` on it (its own theme root), sets
  `innerHTML`, awaits the element's `updateComplete` and returns it. `host` is the latest host:
  set token overrides on it to prove a component reads a token. Call `cleanup()` from `afterEach`.
- `chooseOption(el, value)` picks on a single-choice `wt-combobox` (sets `value`, never `values`);
  `chooseOptions(el, values)` on a `multiple` one (sets `values`, sends one event for the whole
  list). Each sends the `wt-change` a row click sends and awaits the render; neither closes the
  list nor moves focus. An app's test imports them as `@waitron/ui/src/test-helpers.js`.

Accessibility tests (`*.a11y.test.ts`) run `axe-core` itself against the mounted shadow-rooted
markup, through `packages/ui/src/a11y-helpers.ts`:

- `mountThemed(html, theme?)` is `mount()` plus the host's background painted from
  `--wt-color-bg` and `data-theme` set, so contrast is checked against the theme's ground rather
  than the browser's white page.
- `expectNoA11yViolations(context)` runs the full default ruleset. **The ruleset is never
  narrowed** to make a test pass. It fails on any violation and on a `color-contrast` check axe
  left undecided for `equalRatio`, `fgAlpha` or `colorParse`; every other undecided result passes,
  so contrast is not checked over an overlapping element (`bgOverlap`), an empty field
  (`emptyValue`), a background image or gradient, or content too short or not text. axe scores no
  contrast for `aria-disabled` content, so `wt-combobox.a11y.test.ts` measures a disabled row at
  4.5:1 itself (`expectReadableDisabledRow`).
- axe traverses open shadow roots (`a11y-helpers.test.ts` proves it with an unnamed icon-only
  `wt-button`), but a rule not firing is not proof: `aria-dialog-name` stayed silent on an unnamed
  `wt-dialog` until the inner `<dialog>` had an explicit `role="dialog"`. Break the component and
  watch the test go red before trusting it.

The sibling `*.forced-colors.test.ts` files turn a Windows contrast theme on with
`emulateForcedColours` from the package's `src/test-helpers.ts`, which calls the `emulateForcedColors`
browser command in the package's `vitest.config.ts`, checks the theme took, and reads pixels from a
real screenshot with `elementPixels`. Examples: `packages/ui-core/src/components/wt-input.forced-colors.test.ts`,
`packages/ui/src/components/wt-switch.forced-colors.test.ts` and
`packages/ui/src/components/wt-tabs.forced-colors.test.ts`.
