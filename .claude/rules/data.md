---
paths:
  - "apps/server/**"
  - "apps/print-agent/**"
  - "packages/adjustments/**"
  - "packages/bookings/**"
  - "packages/composition/**"
  - "packages/contract/**"
  - "packages/core/**"
  - "packages/country/**"
  - "packages/country-es/**"
  - "packages/country-gb/**"
  - "packages/country-packs/**"
  - "packages/credentials/**"
  - "packages/db/**"
  - "packages/diagnostics/**"
  - "packages/fiscal/**"
  - "packages/fiscal-none/**"
  - "packages/fiscal-verifactu/**"
  - "packages/handover/**"
  - "packages/identity/**"
  - "packages/media/**"
  - "packages/membership/**"
  - "packages/menu/**"
  - "packages/migrations/**"
  - "packages/module/**"
  - "packages/node-db/**"
  - "packages/orders-sales/**"
  - "packages/payments/**"
  - "packages/payments-stripe/**"
  - "packages/payments-sumup/**"
  - "packages/print-agent/**"
  - "packages/printing/**"
  - "packages/provisioning/**"
  - "packages/purchasing/**"
  - "packages/recovery-pack/**"
  - "packages/reporting/**"
  - "packages/server-kit/**"
  - "packages/shared/**"
  - "packages/staffing/**"
  - "packages/store/**"
  - "packages/stream/**"
  - "packages/sync-enrolment/**"
  - "packages/venue-service/**"
  - "packages/workforce/**"
  - "packages/workforce-es/**"
  - "packages/dashboard-modules/**"
  - "apps/setup/src/setup-app*.ts"
  - "apps/setup/src/api/**"
  - "apps/setup/src/screens/venue-screen*.ts"
  - "apps/setup/src/screens/review-screen*.ts"
  - "deploy/waitron.sh"
  - "scripts/box/upgrades/**"
  - "docs/developers/conventions-data.md"
---

# Rules for the server, data, modules and migrations

The root `CLAUDE.md`'s rules still apply. Paths below are written from the repository root; links
are relative to this file.

## From §2: The gate

- **A migration can fail on a box with an earlier trigger naming what it changes, including in the
  body of a trigger on another table.** Guard: `scripts/migration-upgrade.test.ts`, weaker than its
  name.

## From §3: Screens, forms and the dashboard

- **A replay reports the original transaction facts; side effects are gated separately.**
- **Compare saved selections by values — not by JSON key order, not by the order they were sent, and
  not by the order they were OFFERED in either**, and see which LIST a stored row came from. Guard:
  the quantity-only held-order edit case in `apps/server/src/working-order.test.ts`.
- **A device's profile and the signed-in person must both allow a till action; profile zones bound
  service and its admission list bounds sign-in.** Preserve the stated action exceptions. New routes
  add refusing cases and inventory rows to `apps/server/src/till-api.profile-actions.test.ts` and
  zone rows to `apps/server/src/till-api.profile-zones.test.ts`. The inventory guard is weaker than
  its name.
  [Limits](../../docs/developers/conventions-ui.md#a-devices-profile-and-the-signed-in-person-must-both-allow-what-the-device-does).
- **The unauthenticated recovery page's title, lines and buttons are fixed, chosen by the error code
  from one table (`apps/server/src/start-failure-cause.ts`), with the way to a spare or another box
  where the box's own closed files allow it (`apps/server/src/start-failure-box.ts`); a broken version's lines also depend on which box it is and, on a main box, on the host's upgrade settings and status (`apps/server/src/start-failure-install.ts`); after a Start again
  Move, the restart page takes their place. The report names the set-aside folder until the process
  stops. Each way out opens a page of its own. **Technical details** opens the code, failure time, free space,
  trigger names and masked log without sign-in, including on the box's own screen. Other devices
  also offer **Download details** (owner, 2026-12-29, A2594). The shared report's
  (`apps/server/src/start-failure-report.ts`) log
  tail is written through `redactSecrets` and the personal-data mask (except the frozen-process
  watchdog's own line, which goes through neither)** (owner decision 2026-09-26;
  the partial personal-data mask, 2026-10-26). `redactSecrets` masks only a
  password in a URL; the report also masks most text shaped like `name@domain.ending` (not percent-encoded) and the set values of the variables the environment inventory
  marks secret, from the environment and the box files that own them, including a value a file
  held when the page was built or for an earlier report (`apps/server/src/recovery-secrets.ts`). In place of
  the log it says that the log is hidden when a box file exists but cannot be read,
  when credential keys are missing or invalid and the box has an ID or setup cannot rule out sales, or
  when a set secret is shorter than eight characters.
  A secret outside that inventory, one the box never loaded as a variable or wrote in a file that
  does not own it, a value replaced before the page was built, or a spelling other than raw,
  JSON-escaped once or twice, or URL-encoded still relies on the convention that no code's params and no logged
  message carry a secret. The page's
  password forms, for `setup.start_again_files_found`, `deployment.environment_mismatch`, **Start in safe mode**, **Save a backup**, an unfinished restore's
  **Discard this recovery** and **Go back to Preparation**, take
  the administrator password over HTTPS only. For damaged data or settings, **Open setup** uses the
  same form, omitting the password only when the administrators cannot be read. The first two's Move choices, the last two and **Reset this
  box**, which takes no password, are the exceptions to never suggesting removal (A1098, A1501, A2370,
  A2555). Only `goBackToPractice`
  (`packages/provisioning/src/go-live-swap.ts`) turns a box back, and only from a live restaurant that
  never opened and holds no sale, payment, refund or invoice record. After `go_live.swap_unfinished`, a
  swap between practice and live that the start could not finish, it offers only **Try again**. An open
  page asks `/recovery-api/report-sent` whether Cloud has the report, and opens `/` only when another start answers: a visit to `/` restarts the
  five minutes after which the box tries again by itself. A numbered version whose failure needs
  another version (`waitsForAnotherVersion`, `apps/server/src/start-failure-cause.ts`) is not tried
  again on that timer: another version starts at once, and the same one gets one try per machine
  restart. After the running server stopped itself over its protections (`refused`), none of these
  starts it. The
  tail's span and the cost of taking that password without HTTPS:
  [conventions-ui.md](../../docs/developers/conventions-ui.md#root-receipts-moved-on-2026-11-06). Guard:
  the never-delete cases in `apps/server/src/recovery-surface.test.ts`, weaker than their name;
  for each cause's page, "shows its own page for" in `apps/server/src/start-failure-cause.test.ts`; for the
  way to another box, "the lines and the ways out" in `apps/server/src/start-failure-box.test.ts`; for when the repaired version installs, "says when the repaired one installs" there; for the five
  minutes, "ignores probes" in `apps/server/src/recovery-surface.test.ts`;
  for the wait for another version, "tries again %i times on 1.2.2" there, and "on a box that shows
  the page" and "a box that stopped itself over altered invoice protections" in
  `apps/server/src/node-entry.test.ts`;
  for what stays off the page, "keeps what only the report says off the page of" in
  `apps/server/src/recovery-surface.test.ts`;
  after an unfinished swap, `apps/server/src/go-live-swap-start.test.ts`; for the way back, "does not
  go back to practice when" in `packages/provisioning/src/go-live-swap-move.test.ts` and "offers the
  way back only for a live restaurant that never sold" in `apps/server/src/go-live-swap.boot.test.ts`;
  for the inventory mask, `apps/server/src/recovery-secrets.test.ts` and the wiring cases that read
  each entry's page and report (in `apps/server/src/node-entry.test.ts`,
  `apps/server/src/node-entry.full-disk.test.ts` and
  `apps/server/src/first-setup-resolution.boot.test.ts`), weaker than their names.
  [Limits](../../docs/developers/conventions-ui.md#the-unauthenticated-recovery-page-curated-title-and-action-the-failed-starts-report-and-the-logs-last-lines).

## From §3: Data, modules and migrations

- **Observe commits through SQLite, never by opening and closing its live `-shm` file.** Cost: the observer dropped SQLite's locks and an outside reader truncated the mapping, killing the server with SIGBUS.
  Guards: the held-reader and two-store checkpoint cases in `packages/store/src/connections.test.ts` and `packages/store/src/index.test.ts`, weaker than the rule.
  [Receipt](../../docs/developers/conventions-data.md#read-live-sqlite-state-through-sqlite).
- **Validate a saved time zone as stored; normalize new input separately.** Cost: a padded name
  admitted duties while repair refused it. Guards: `packages/shared/src/time-zone.test.ts` and
  `apps/server/src/boot.zone-admission.test.ts` (the latter covers named duties only).
  [Receipt](../../docs/developers/conventions-data.md#saved-zone-validity-uses-the-stored-spelling).
- **Code that files a box number takes it from `filedInstallation`, and code that shows one from the
  record or a function in `packages/fiscal-verifactu/src/filed-installation.ts`, never from
  `numero_instalacion` alone**, which lacks the venue's prefix. Guard: `packages/fiscal-verifactu/src/filed-installation.test.ts`, weaker than the rule:
  named places only.
  [Detail](../../docs/developers/conventions-data.md#restore-and-promotion-start-a-new-chain-under-a-new-installation-name).
- **Default optional request fields only when absent, and check enum types before comparing values.**
  Explicit null and coerced arrays passed modifier validation. A field whose null is itself a value
  is deliberately outside the rule.
  [Examples](../../docs/developers/conventions-data.md#default-optional-input-only-when-it-is-absent).
- **Error codes name the domain concept, never the throwing package; `server.*` names process facts.**
  Every throwing file imports its registry. Before a venue is live, rename/delete freely; afterwards
  either is a migration (owner, 2026-09-26). Move every tree copy together; once live, rewrite stored
  copies and keep external readers accepting both names until both sides deploy. Stored-copy and
  prefix-matcher locations: [conventions-data.md](../../docs/developers/conventions-data.md).
- **A detail or log field holding a person's name, email or tax number uses a name on
  `PERSONAL_LOG_KEYS` (`apps/server/src/log-personal-data.ts`), which the server's logger masks in
  every line it writes; the answer keeps it. Name it for whose it is (`guestName`,
  `customerTaxId`), never a bare `name` or `taxId` (the listed bare `taxId` is the venue's own):
  the list is flat across every code.** Cost: staff names and emails reached the sign-in-free
  recovery page. Guard: `scripts/personal-log-params.test.ts`, weaker than its name.
  [Limits](../../docs/developers/conventions-data.md#root-receipts-moved-on-2026-10-31).
- **A recorded incident code needs an area claim and English and Spanish alert wording.** Guard:
  `scripts/alert-codes.test.ts`, weaker than its name.
- **The composition list lives in `@waitron/composition`, and it is the only place that names every
  module.** Generic code reaches the regime through the descriptor's `provisioning` and `fiscal`
  seats. The boundary is the swappable SLOT, not "any module". Guards:
  `scripts/module-seams.test.ts` (shrink its allowlist, never grow it) and
  `scripts/fiscal-regime-imports.test.ts` (`apps/server`, `packages/fiscal` and
  `packages/dashboard-kit` only; there it also sees side-effect and dynamic imports), weaker than
  their names.
  `@waitron/dashboard-modules` is the browser-side twin.
- **A configuration bundle value that is not a setup field stays out of `venue`'s own keys** (the
  privacy contact and content languages travel as top-level fields). Cost: from #1752 to A980 S1a2
  no production box could be set up from an export. Guards:
  `apps/server/src/first-fiscal-setup.e2e.test.ts` and `apps/setup/src/setup-app-first-fiscal.test.ts`,
  weaker than the rule. [Limits](../../docs/developers/conventions-data.md#root-receipts-moved-on-2026-10-31).
- **A new product domain lands as a MODULE, not as new code in the core**, filling the contract seats;
  generic code never learns it exists.
- **A country pack is a browser-safe preset over modules, not a module.** Packs name contribution ids
  as strings and never carry an external-provider credential. Setup derives geography-dependent values
  in the browser and repeats the derivation at the server boundary.
- **A command name is declared under `waitron.commands`, never `bin`.**
- **`@waitron/db`'s `exports` map is enumerated, not a wildcard**, so `apps/server` cannot deep-import
  its `errors.ts`.
- **Never build SQL by string concatenation — except where the engine takes no bound value**: an
  identifier, and the body of a generated trigger; and a transfer table's `onlyWhere`, which is
  text. For those, either escape (`quoteIdent`/`quoteLiteral`) or validate and throw. Neither is not acceptable.
- **A `sql` scalar subquery correlated to the OUTER query's table breaks silently when that table is
  the `.from()` base rather than a join** — no error, a wrong answer. Check base-vs-join and READ the
  emitted SQL with `.toSQL()`.
- **A box gathers no SQLite planner statistics (no `ANALYZE`, no `PRAGMA optimize`); a read that
  picks a worse index without them names its index with `indexed by`** (watcher, 2026-11-10,
  A1469). Cost: on the bench's year, gathering them took a day from 0.35 to 1.63 s a bill (#2704).
  Nothing guards it. [Receipt](../../docs/backlog/architecture.md#decisions-and-deliberate-limits).
- **An untargeted `.onConflictDoNothing()` absorbs EVERY unique conflict, not only the primary
  key's.** Name the target when the table has more than one unique constraint and the code reads an
  empty result as a specific cause. Nothing guards this.
- **Rewriting rows one at a time inside a transaction can break a unique index the FINAL state
  satisfies.** Replacing the set — delete then insert — needs the `REFERENCES` grep first:
  nothing outside the table may hold a key into it.
- **Resolve shared menu data once before a basket's line loop.** Never await a zone, product or
  variant read per line. Guard: `apps/server/src/working-order.test.ts` (one zone snapshot, no
  per-line resolver).
- **A write of a table `scripts/write-path-tables.json` lists lives only in the files that
  JSON names; the database refuses no write elsewhere.** Guard: `scripts/write-path-tables.test.ts`
  is the whole of the enforcement, weaker than its name. Receipt: [conventions-data.md](../../docs/developers/conventions-data.md#a-write-of-a-table-scriptswrite-path-tablesjson-lists-lives-only-in-the-files-it-names).
- **Only `apps/server/src/sent-order-open.ts` sets a placed order with no sale back to `open`: to
  move dishes for Pay for items, send a new round, preview or apply a sent dish cancellation, or
  take dishes off at the day close,
  which the database allows only for a Counter order marked for payment after sending with no
  sale; and to write a placed order's pending discounts at its invoice, or work its set menus out
  again when a dish's held discount is removed or replaced, which it allows for a placed order
  with
  no sale holding one** (owner, 2026-11-27: "changing a discount changes what is
  payed, which means we need to open/correct the original and issue a new one. so yes, we should be
  able to reopen it"). **A placed or settled bill holding its receipt goes back to `open` only
  through `reopenBill`, `reopenForAdvance` (the refund of an advance its receipt took off, the day close taking off a dish never sent, or the box correcting a receipt whose booking payment the old box gave back or kept) or the
  rolled-back price preview `previewReopenedBill`
  (`apps/server/src/bill-reopen.ts`), under an open `bill_reopenings` row, and
  the database then lets it leave `open` only for the status and settled time that row recorded.**
  Guard: `scripts/sent-order-open.test.ts`, weaker than its name: it reads literals and named calls.
  [Limits](../../docs/developers/conventions-data.md#only-one-file-sets-a-placed-order-back-to-open).
- **`activity_log` is for people to read: no product decision reads it, though a screen may join
  other tables to its entries for display** (owner, 2026-11-04). Write it through `recordActivity`
  (`recordActivities` for many entries), declaring each kind in `packages/db/src/activity-kinds.ts`; `data` names people by id only.
  Nothing guards the readers' callers. [Receipt](../../docs/developers/conventions-data.md#activity_log-is-for-people-to-read-and-one-function-writes-it).
- **A module's configuration is one document in the shared `settings` table, declared with
  `defineSettingsDocument` and saved only through `saveSettings`; its shape changes on read, never
  in a migration (and not at all before go-live), and a per-module database rule is a trigger on
  `settings`, never a CHECK.** Guards: `scripts/settings-not-migrated.test.ts` and the pinned-CHECK
  case in `packages/db/src/settings.test.ts`, both weaker than the rule.
  [Detail](../../docs/developers/conventions-data.md#a-modules-settings-are-one-document-in-the-shared-settings-table).
- **Multi-table writes share ONE transaction: `withTransaction`.** Write-path functions take `tx: Transaction`, never open their own; handlers open one per request. Secret checks take `Database` and derive outside it,
  taking turns through `inTurn`. **Splitting one logical change across transactions is a commented
  decision, never a default.** **Await queries on one transaction in turn, never `Promise.all`.**
  No guard enforces this convention.
- **Across `venue.db` and `node.db`, take `node.db`'s write lock outside `venue.db`'s; save
  `venue.db` first and `node.db` after, so a re-run repairs `node.db` (a signing key is the stated
  exception); write `node.db` through `withNodeTransaction`, since `withTransaction` refuses the node
  handle at compile time.** Nothing guards the first two. [Rules and sites](../../docs/developers/conventions-data.md#a-local-row-belongs-to-one-node-so-no-foreign-key-may-join-a-local-table-to-a-ledgerstate-one).
- **Housekeeping writes must not take reads down on a full disk.** Last-seen stamps give way.
  A read that writes nothing reads committed rows through `deps.db` (see conventions-data.md), and a
  read that must see this box's waiting change uses `withWriteLock` turns without draining, a stated
  exception to one transaction per route. Guard: `apps/server/src/start-full-disk.e2e.test.ts`,
  weaker than the rule.
- **A read taken while ANOTHER caller's write transaction is open sees committed rows only.** Three
  shapes are outside the rule, each stated at its site. Guard: the routing cases in
  `packages/store/src/index.test.ts` and `connections.test.ts`, weaker than the set looks. Receipt:
  [conventions-data.md](../../docs/developers/conventions-data.md#a-read-taken-while-another-callers-write-transaction-is-open-sees-committed-rows-only).
- **A refused statement normally backs out itself, not its transaction; full-disk and explicit
  ROLLBACK/FAIL variants are exceptions.** Catch full-disk refusals outside the whole `withTransaction`
  in tests. After `storage.disk_full` ends a transaction, later statements in its body must remain
  refused inside the write queue; an intervening outside transaction defeats that protection.
  Guards: `packages/store/src/disk-full.test.ts` and `write-queue.test.ts`, and, for an outside
  transaction in product code, `scripts/no-bare-transaction.test.ts`, all weaker than their names
  (the last reads text). No guard enforces
  the test catch rule.
  [Receipt](../../docs/developers/conventions-data.md#a-statement-this-engine-refuses-backs-out-itself-not-the-transaction-around-it--except-a-full-disk-which-sometimes-ends-the-whole-transaction).
- **Identify result-code 1811 refusals by their words, never `isRefusal` alone (two stated exceptions in bill-request.ts and dish-not-sent-alert.ts, where a payment or the day close must settle).**
  Use `restrictRefused`/`triggerRaised` in `packages/db/src/constraint-target.ts`. Nothing guards it.
- **A full disk is not one error code; code 14 also names a missing folder.**
  `fullDiskFailure` in `apps/server/src/boot-failure.ts` classifies 13 always, 14/4874/`ENOSPC` only
  under 16 MiB free. Guard: its test suite,
  weaker than the rule.
- **Within the server, only the start (on a nearly full disk, before first-setup resolution)
  deletes `<state>/spare-space` (`waitron.sh reset` deletes it too); a release writes
  `spare-space.released` (exceptions in the topic file), which holds the till stop, across
  restarts, until the spare is written back whole. It is never venue data.**
  Guard: `scripts/spare-space.test.ts`, weaker than its name. [Cost and detail](../../docs/developers/conventions-data.md#the-boxs-spare-file).
- **Every server path that replaces or removes the live `venue.db` deletes
  `<state>/backup-room-note.json` first; `waitron.sh reset` removes both together.**
  Guard: `scripts/backup-room-note.test.ts`, weaker than its name. [Cost and detail](../../docs/developers/conventions-data.md#the-backup-room-note).
- **State-folder names live in `packages/store/src/state-layout.ts`, except legacy setup names awaiting their layout slice; a plain reset keeps exactly its `kept` entries, except that it removes `tls/` on a box that joined another, or when empty, unless `tls/` is a link.** Guard:
  `scripts/state-layout.test.ts`, weaker than its name.
  [Detail](../../docs/developers/conventions-data.md#one-state-folder-layout).
- **Start again's choice records and the set-aside folder, in `<state>/records/`, are removed only by
  `waitron.sh reset --all`** (A1042, A1098). Guard: `scripts/start-again-records-writers.test.ts`,
  weaker than its name. [Cost and detail](../../docs/developers/conventions-data.md#root-receipts-moved-on-2026-10-31).
- **A state file is replaced through `writeFileDurable`; the guard names existing exceptions,
  without checking whether they flush, and the venue-holder heartbeat stays unflushed on purpose.**
  Guard: `scripts/durable-writes.test.ts`, weaker than its name.
  [Receipt](../../docs/developers/conventions-data.md#state-file-replacements-flush-the-file-before-replacement-and-its-folder-afterward).
- **One process owns a venue folder at a time.** Tools documented to run beside the server use
  `exclusive: false`; file-changing commands take `lockVenueDatabase` before changing anything.
  Never unlink `venue.lock`/`recovery.lock`; change `recovery.json` only through `updateRecoveryState`.
  Guards: `packages/store/src/venue-lock.test.ts` and `apps/server/src/recovery-race.test.ts`, weaker
  than their names.
- **Anything that writes or deletes in `<state>/scratch/backup` does it inside the staging turn**
  (`apps/server/src/backup-staging-turn.ts`), **except the start's sweeps (`freeSpaceAtStart` and `bootServer`'s `emptyScratch`),
  which run while no backup supervisor is running in this process**. Guard:
  `scripts/backup-staging-touchers.test.ts`, weaker than its name. Receipt:
  [conventions-data.md](../../docs/developers/conventions-data.md#backup-staging-is-touched-only-inside-the-staging-turn).
- **Work that a start does by itself writes no row in `venue.db` or `node.db` while an overnight
  upgrade may still go back (up to three minutes to open, about four on the main box of a pair, then
  the comparison), unless `scripts/box/upgrades/copy.mjs` already lets that column or table differ: the
  box goes back only when nothing else changed. Known exceptions, after which the box stays: the alert after an
  unplanned stop; `clock.unusable`, emailed at once because no sale can be recorded; and cancelling an
  alert email left waiting from before the start.** Never add to those lists to make room for a write. Two exceptions:
  `_litestream_seq` is the bucket copy program's own counter, and `declaraciones_responsables` may
  gain rows, because the owner let a version that never opened take its own declaration with it
  (2026-12-27). A write that every start would repeat waits instead (`START_QUIET_MS`,
  `apps/server/src/job-runner.ts`). Cost: housekeeping ran one second after every
  start, so a venue with old rows could not have gone back. Guard: `apps/server/src/upgrade-go-back.test.ts`,
  weaker than the rule: one venue without a spare, watched for a few seconds. Why: [plan](../../docs/superpowers/plans/2026-12-27-a-a950-go-back.md) and [the
  writes](../../docs/superpowers/plans/2026-12-27-a-a950-go-back-writes.md).
- **Backup/restore staging, stream/entry restore working folders, setup-holdings copies, node
  snapshots and a certificate check's sample invoice use `<state>/scratch/`, made only while the process holds the venue folder (except the
  copies a Go live swap's check and the failed-start page's look for sales read, A2370); every start
  empties `scratch/` once it holds the venue folder (`emptyScratch`).** Nothing guards the first half; `scripts/no-tmpdir-scratch.test.ts`
  guards production calls of `tmpdir`, weaker than its name: reads text. Cloud snapshots keep
  their own staging until the one backup service lands (fl2's explicit exception). A spare's first copy,
  an admitted mirror's selected handover backup and a spare's followed copy taken for an emergency
  switch wait in `<state>/pair-copy/` across the restart that places them (A947 3b-6a, A1188 part 0
  and A947 4b's exceptions). A finished live restaurant waits in `<state>/go-live/live/`, its
  databases not yet in use, until the next start moves it in; a start deletes it when
  there is no `go-live/swap.json` and nothing of practice is set aside (A2370).
  [Detail](../../docs/developers/conventions-data.md#one-process-per-venue-folder),
  [swap](../../docs/developers/conventions-data.md#one-file-says-whether-the-box-is-practice-or-live-2026-12-27-a2370).
- **An open `FileHandle` ends the process when it is collected, so one a route streams also closes
  on `c.req.raw.signal`'s abort: nothing reads or cancels the body of a connection already gone.**
  A test that reads only an `app.request()` status leaks the same way. Guard: "every file the copy
  route opens is closed" in `apps/server/src/handover-source-api.test.ts`, weaker than the rule: this
  route only. [Receipt](../../docs/developers/conventions-data.md#an-open-filehandle-ends-the-process-when-it-is-collected).
- **A duty `bootServer` starts registers its stop on `undoOnFailure` before the next throwing step.**
  The landing listener, started last, is the exception. Guard: `apps/server/src/boot.failed-start.test.ts`,
  weaker than its name.
- **Nothing is scoped by a taxpayer column: the taxpayer is the one row of `taxpayer` (id = 1,
  `taxpayer_singleton_ck`), and a query that wants it reads that row.** Guard:
  `scripts/no-tenant-column.test.ts`, weaker than its name.
  [Receipt](../../docs/developers/conventions-data.md#nothing-is-scoped-by-a-taxpayer-column).
- **Every read of `printers` names its kind** with `isReceiptPrinter()` or the matching kind condition.
  A read that wants both says why at the query. Nothing guards it.
  [Receipt](../../docs/developers/conventions-data.md#every-read-of-printers-names-its-kind).
- **Declare table/column types through `packages/db/src/schema/columns.ts`, never direct engine
  builders.** Exception: `text` in `packages/fiscal-verifactu/src/schema/verifactu-records.ts`. Guard:
  `scripts/column-vocabulary.test.ts`, weaker than its name.
- **Money columns hold whole cents; convert at the row with `decimalToCents`, `centsToDecimal`,
  or `rawCentsToDecimal` for raw SQL (`cast(x as text)`).** Above it use exact `Decimal`; sum JSON
  amounts in JavaScript at money scale. Nothing guards this boundary or makes mistakes loud.
  Narrower guards: `packages/db/src/schema/columns.test.ts`, `packages/shared/src/conventions.test.ts`.
- **On a ticket where a free item took its share of the price paid (A445), or a takeaway set menu's
  price was divided between its dishes, a filed line's total differs from its stored line's, and a
  grouped filed row may not split into whole cents per portion; code pairing or valuing them allows
  for both, and reads a divided set menu's rows' sold amount as `line_gross − set_menu_part`.** Cost: a reprint dropped
  the comp, a reprint dropped a price each, and refunds overshot the filed row. Nothing guards it.
  [Receipt](../../docs/developers/conventions-data.md#a-free-items-share-or-a-divided-set-menu-changes-filed-line-totals).
- **A reader that sums, counts or tests for a sale's correctives goes through `correctivesOf`
  (`@waitron/db`), which leaves a replacement out and takes in its refunds, and does the same
  for a receipt's full invoice, and leaves out the credit of a full invoice Change customer reissued: the original carries the sale.** Guard: `scripts/corrective-sums.test.ts`, weaker than its name.
  [Limits](../../docs/developers/conventions-data.md#a-sales-correctives-are-summed-through-correctivesof).
- **A reader of `bill_payments` or `refunds` that lists money by method leaves out, or explains, the
  rows `tipUsedSql` marks**: a tip used to pay its bill is stored as cash, and no money moved. Nothing
  guards it. [Backlog](../../docs/backlog/till.md#a2604-using-the-tip).
- **Quantity columns hold whole thousandths and rates whole basis points, never money scale.**
  Use `packages/shared/src/scales.ts` converters for bounds; raw total readers bound exact-number
  capacity, and rate CHECKs use 10000. Guard: `packages/db/src/testing/schema-conformance.ts`,
  weaker than a universal check.
- **The database never rounds a quantity — `decimalToThousandths` owns the third place.** A test
  asking storage to round is testing something no product path does.
- **A time stored as text and compared or sorted as text is right only while every writer stores one
  spelling**. Normalise at the writer, as `shiftInterval` and the `storedTime` helpers do. Nothing
  guards the one-spelling rule across the columns.
- **Classify new tables `ledger`, `state` or `local` in the classification of the package holding
  their migration set (`packages/db/src/classification.ts` for core's); use `appendOnly()` for
  uncorrectable tables and `migrationOptionsFor(...)` when migrating.** Marking an existing table
  append-only must be disclosed in the PR because first start, or a restore of a
  backup made before that release, can raise `append_only.triggers_restored`.
  Guards: `scripts/classification-complete.test.ts`, `scripts/append-only-triggers.test.ts`,
  `scripts/apply-migrations-callers.test.ts`; the last is weaker than its name.
- **A new append-only table travels in both its set's exported migration descriptor (the host
  set's, such as `CORE_MIGRATIONS`, for a module with no set) and
  `packages/migrations/migrations.manifest.json`.** Guards:
  `scripts/append-only-migration-sets.test.ts` and `packages/composition/src/composition.test.ts`.
- **Live/restored database and venue-folder operations must expect Litestream's `_litestream_seq`,
  `_litestream_lock` and `.venue.db-litestream/`.** No guard finds a new site that omits them.
- **A `local` row belongs to one node, so no foreign key may join a `local` table to a
  `ledger`/`state` one, in either direction.** A `local` row that needs a venue row keeps the plain
  id and names, at the column, what establishes the target exists — or that nothing does, and where
  the refusal moved to. Guard: `scripts/two-file-foreign-keys.test.ts`, weaker than its name.
- **A `local` table says what ties a row to its node** — a `node_id` column that every read and
  write names, as this box's id or one of the boxes in its takeover history, a seal only a box
  holding the key ring opens, or rows the transaction that wrote them deletes. No guard makes a new `local` table say which.
- **Store anything that works as a live login as a hash.** Guards: database-copy cases in
  `apps/server/src/me-api.test.ts`, `apps/server/src/till-api.test.ts` and the stored-hash cases in
  `packages/identity/src/management-session.test.ts` and
  `packages/identity/src/device-token.test.ts`, weaker than the rule.
- **`requireManagementChangeFromOwnPage` checks the page of a change carrying the dashboard's
  cookie, ahead of every main-app route after the request-id middleware and every waiting-app write
  route; register none ahead of it.** Cost: another port's page changed the start screen (B3 PR 9).
  Guards: sweeps in `apps/server/src/boot.management-origin.test.ts` and
  `apps/server/src/waiting-start.test.ts`, weaker than their names.
  [Receipt](../../docs/developers/conventions-data.md#a-change-carrying-the-dashboards-sign-in-cookie-is-checked-for-the-page-that-sent-it).
- **A till request that needs a signed-in person is checked against the `x-waitron-person` header
  inside `requireSession`, `signedInPersonOn` and sign-out; read the session's person only through
  them.** Guard: `apps/server/src/till-api.session-person.test.ts`, weaker than its name. A new route the walk sees answered as with nobody signed
  in goes in its `BLIND` list, and one that needs a body in `BODIES`.
  [Receipt](../../docs/developers/conventions-data.md#a-till-requests-person-is-checked-where-the-sign-in-is-read).
- **Anything that acts as a signed-in till on a live box names the venue's mode in
  `x-waitron-venue-mode`, or it is refused `session.venue_changed`; a request naming another mode than
  the box's is refused too.** Guards: `apps/server/src/venue-mode-gate.test.ts` and the practice-page
  case in `apps/server/src/boot.identity-change.test.ts`, weaker than the rule: named cases only.
  [Detail](../../docs/developers/conventions-data.md#the-kind-of-venue-a-till-page-was-opened-for).
- **A box sends another box an HTTP request only through `openBoxRequest` (`apps/server/src/mirror-bundle-fetch.ts`), except the spare's bucket-stream pipe, which always connects over TLS
  (`apps/server/src/spare-pipe.ts`); `openBoxRequest` refuses plain http unless the address's host and every address it dials are on this machine,
  in every environment; `parseHello` refuses a joining spare's plain-http contact address off this
  machine** (the watcher, 2026-11-24, kept). Guards: the plain-http cases in
  `apps/server/src/mirror-bundle-fetch.test.ts` and `apps/server/src/box-join-api.test.ts`, weaker
  than the rule.
  [Receipt](../../docs/developers/conventions-data.md#a-box-reaches-another-box-only-over-https-or-on-this-machine).
- **A new fact in the ordinary peer-status exchange between two boxes goes in the answer, never in
  the question: an older box refuses a question with a key it does not know.** Guard:
  `apps/server/src/peer-status-upgrade.test.ts`, weaker than the rule.
  [Limits](../../docs/developers/conventions-data.md#a-new-fact-between-two-boxes-travels-in-the-answer).
- **A spare answers `finished: false` from before it asks its host to restart into its own system until the trial
  ends, and asks its main box again in between, so that the main box's installer does not close for a new version at the same
  time. An installer that puts the old version back does not ask.** Guards:
  `apps/server/src/spare-system.test.ts`, `apps/server/src/peer-status-upgrade.test.ts` and
  `scripts/waitron-box-sh.test.mjs`, weaker than the rule: no test runs two boxes.
- **The main box judges a spare's system and its last upgrade only by the spare's latest answer, and a date
  or version it does not know raises no alert.** Guard: the `spareAlertSource` cases in `apps/server/src/upgrade-alert.test.ts`, weaker than the rule.
  [Detail](../../docs/developers/conventions-data.md#the-main-box-says-when-its-spares-system-is-behind).
- **A new release's installer asks the older, running server for the spare's version: keep
  `/tmp/waitron-upgrade-spare.sock` and its answer's `spare`, `version`, `silent` and `closing` as they are, and on a
  main box `/tmp/waitron-upgrade-main.sock`, its questions `look`, `name <version>` and `spare` and its
  answer's `main`, `named`, `ready` and `spare`.** Guard: the "on the spare of a pair" and "on the main box of a pair"
  cases in `scripts/box/upgrades/host.test.mjs`, weaker than the rule.
  [Limits](../../docs/developers/conventions-data.md#the-installer-asks-a-running-spare-which-version-to-install).
  **It also asks a main box, new and old, `GET /api/node`: `waitingFor` is `"spare"` exactly while the
  start of the venue's main box waits for a box it counts, and none says that it replaced this one or
  does not know it; keep the word and its meaning.** Guards: "goes back when the new version waits" in
  the same file, "says it waits for its spare" in
  `apps/server/src/boot.start-check.test.ts` and "a returning box waits only while the other box answers" in
  `apps/server/src/boot.reconcile.test.ts`, weaker than the rule.
  [Why](../../docs/developers/conventions-data.md#a-main-box-that-waits-for-its-spare-says-so).
- **A module with a migration set names in `requires` every other set its SQL references, puts a
  trigger on, names in a trigger body or writes at top level.** Guard: `scripts/module-graph-honesty.test.ts`,
  weaker than its name.
- **A column of a transferred table that holds another row's id is a foreign key, a declared
  `references` entry or left out of the export** (`omit`); the import notices a
  missing row only through a foreign key, a `references` column or a `jsonReferences` path. A short
  id list kept as JSON (design R4) declares `jsonReferences`. A stored document that must not be
  rewritten declares `leaveBehindWhenNaming`, which only the export checks. Guard: `scripts/id-columns-are-references.test.ts`, weaker than its name.
  [Detail](../../docs/developers/conventions-data.md#a-column-of-a-transferred-table-that-holds-another-rows-id-is-a-foreign-key-a-declared-references-entry-or-left-out-of-the-export).
- **Every table, every column of a table a configuration file carries, and every settings field says
  whether the file carries it; a settings document that transfers and names rows declares
  `clearMissing`.** Guard: `scripts/transferred-fields.test.ts`, weaker than its name.
  [Limits](../../docs/developers/conventions-data.md#same-ids-and-configuration-format-73-2026-12-24-a2370).
- **Going live copies practice's setup inside one box and carries more than a file: a module lists
  the extra tables and columns in `boxTransfer`, never in `configurationTransfer`.** Guard:
  `scripts/transferred-fields.test.ts`, which refuses any table or column `BOX_TABLES` and
  `BOX_COLUMNS` do not name; weaker than its name: it does not notice one that ought to come.
  [Limits](../../docs/developers/conventions-data.md#a-copy-inside-one-box-carries-more-than-a-file-2026-12-26-a2370).
- **A module that can be switched off or swapped keeps a migration set of its own; any other adds
  its tables to core's set, and the commit says which.** Stated exceptions: workforce and staffing, permanent
  since A1002, with staffing's remaining tables in workforce's set, and `node`, whose set is applied
  to `node.db`. The switchable `workforce-es` export owns no tables and uses core's journal when switched on.
  Append-only classification travels with the set. Guard: the seven-sets cases in
  `packages/composition/src/composition.test.ts`, weaker than the rule.
- **Declare every foreign key and unique index in the TypeScript schema.** If impossible, say at the
  column what it cost and where the refusal moved. Guard: `scripts/schema-constraints.test.ts`,
  weaker than its name.
- **A schema change rebuilds the set's one starting migration, never a new migration or a hand edit:**
  change the TypeScript schema (hand-written SQL only in `<package>/triggers/<set>.sql`) and run
  `migration-baseline rebuild --set <name>`; on a rebase conflict take main's copy
  (`git checkout --ours` during the rebase) and rerun it. Until go-live; from go-live, incremental
  migrations and the rebuild hazards below apply again. Guard: `scripts/starting-migrations.test.ts`,
  weaker than its name. Verify by RUNNING `scripts/schema-constraints.test.ts`,
  `scripts/append-only-triggers.test.ts`, `scripts/behavioural-triggers.test.ts`,
  `scripts/starting-migrations.test.ts` and `packages/fiscal-verifactu/src/inmutabilidad.test.ts`.
- **A new column of names in several languages gets a `*_translation_sources_update` trigger and a kind
  in `TRANSLATION_SOURCE_KINDS`; code that changes the main language calls
  `clearOldMainLanguageSources`.** Nothing guards it.
  [Detail](../../docs/developers/conventions-data.md#old-names-are-kept-by-triggers-not-by-the-forms).
- **A drizzle table rebuild on this engine runs with foreign keys ON, so its `DROP TABLE` silently
  deletes every cascading child's rows, and fails on a `no action` or `restrict` child holding
  rows.** Before shipping a rebuild, list the foreign keys that point at the table.
- **A drizzle-kit 0.31.10–0.31.11 generation that rebuilds a table must not also add a column to
  it** (`no such column`). Add the column in one generation and its CHECK in the next.
- **A drizzle-kit 0.31.11 table rebuild writes an expression index back as quoted column names,
  which this engine refuses.** Take the index out of the schema for every generation that rebuilds
  its table and add it back in a generation of its own, with a note at the index.
- **Rehearse a drizzle table rebuild on `node:sqlite`, never the `sqlite3` command line**: the
  `sqlite3` rehearsal fails a sound migration. Nothing guards it.
  [Receipt](../../docs/developers/conventions-data.md#a-drizzle-table-rebuild-is-rehearsed-on-nodesqlite-never-the-sqlite3-cli).
- **From go-live, a migration that rebuilds a table first drops every trigger on another table
  whose body reads it. After the rename it creates again each of those it still needs, and the
  table's own triggers that `DROP TABLE` removed, rewritten for any column the rebuild changed.
  It drops one of the table's own triggers by hand only when that trigger is meant to go**, or
  the box refuses the rename (`no such table`). Guard: `scripts/migration-upgrade.test.ts`,
  weaker than the rule.
  [Receipt](../../docs/developers/conventions-data.md#from-go-live-a-rebuild-drops-and-recreates-every-trigger-whose-body-reads-the-table).
- **A foreign key whose target has no unique index is refused at the first WRITE, not at migrate
  time** (`foreign key mismatch`). So a green migrate is no evidence a new key is sound — write
  through it.
- **Editing a shipped migration file — even only its comments — makes every venue it already
  migrated refuse to start** with `provisioning.database_ahead`. Such an edit ships only with a
  venue reset, said in the PR's first line. Nothing guards it.
- **Drizzle selects migrations by `max(created_at)` alone; keep journal times strictly increasing.**
  Guard: `scripts/journal-monotonic.test.ts`, weaker than a universal check. Start a drizzle bump by grepping for the outgoing version number and
  `grep -rn 'dialect.js'`.
- **`applyMigrations` refuses to report success on a short set**, throwing `migrations.incomplete`
  rather than serving a half-migrated schema.
- **Of the paths that migrate, only boot, bucket rebuild, the contained upgrade data checker, a restore's preview (`readRecoveryCopyPreview`), a restore about to place its copy (`writeValidated`) and the emergency switch's check of a followed copy or backup file (`stageCheckedCopy`) call `assertNotAhead` (a handover's compare refuses such a copy itself); a checked manual `waitron.sh install <ref>`
  restores a failed final check automatically on a configured box. Keep requires unfinished setup or an unusable copy and refuses a producer change.** `assertNotAhead` throws `provisioning.database_ahead`; other migrating paths
  do not carry that check. Their list: [conventions-data.md](../../docs/developers/conventions-data.md).

## From §4: Testing

- **An insert whose rows grow with an order must go through `insertInChunks` or `statementChunks`**.
  Cost: a 2,001-dish order passed locally and failed CI. Guard: the bound-value case in
  `packages/store/src/index.test.ts`, weaker than the rule. [Runtime limits and
  receipt](../../docs/developers/testing-guide.md#root-receipts-moved-on-2026-10-31).
- **Local reactivation cannot restore a removed provider registration.** Successful unpair records a
  marker that only provider-verified adoption clears.
