# A1776 Printers page implementation plan

> 2027-01-01 (A2776). The November split maps and mover are retired. To replay a split, use the map and mover from the commit that added that map. Find it with `git log -1 --diff-filter=A -- scripts/<map>-split.json`.

Follow the [approved design and visual contract](../specs/2026-12-01-printers-page-design.md), §1–3.
The seven design slices ship in eight pull requests. Start with **1a, failure reasons**, then
**1b, printout names**. PRs 2–7 keep their original numbers and order. The estimate is about 1,990
product lines and 1,415 test lines, plus generated baseline changes, moved lines and the guides.

The A1776 entry in `~/waitron-campaign-e/queue.md` records the owner’s “go” in waitron-e7 on
1 December and the individual owner calls. The watcher assigned the item to Lane E at 19:16 and
confirmed that design record and the three-job move at 19:38. The owner put printers below the till
work around 19:40. The watcher’s 4 December 01:49 note in `~/waitron-campaign-e/questions.md`
resumed A1776 after A1817-2 and asked for “what moved, and what the one-of-each rounds already
changed, such as shared sheets, tabs and keypad.” It kept the earlier answers in force. Claude
read and reread the 1 December plan and reviewed the refresh. The watcher’s 4 December 03:06 note
in `~/waitron-campaign-e/questions.md` clears the refresh for cut 1a: “Write changes 1–3 into the
plan, then start cut 1a. Settle change 4 before PR 2.” The owner’s visual decision for each screen
cut comes after the comparisons.

## What main already provides at `03cfc5def0`

The comparison is `git diff f717548ac5..03cfc5def0` on printer paths, the Madrid comparison and
the design system. Follow the controls and behaviour at the new base when matching the frames.
[Design system](../../developers/design-system.md) · [Shared pieces](../../developers/shared-pieces.md)

- **PRs 2–4:** `printers-screen.ts` already uses `wt-tabs` for the three destinations. Reorder its
  items and move the actions as planned. Keep the table's outlined search from A1806 (#5052), the
  shared Filters panel and `tableSearchInput` in browser tests. Put the agent action beside
  search in the table's `toolbar-end` slot.
- **PRs 3, 5–7:** A1798 landed shared till menu and step sheets (#5022, #5095) and shared positioning
  for dashboard pop-ups (#5078, #5081). Keep the printer target picker and dashboard forms on their
  existing `wt-dialog`/`wt-modal` paths. Their row menus, comboboxes and help bubbles already use
  the shared positioning. Reuse the native close and focus sequence for the calibration handoff.
- **PRs 5–6:** A1803 (#5033) already replaced the known-address triangle with `wt-disclosure`.
  PR5 changes its heading and keeps the probe behaviour. A1807-1 (#5061) already made the Edit port
  a `wt-input` with `inputmode="numeric"`. Keep that field and its validation. A1807-2a (#5068)
  shares `amountEntry` and the keypad for till amounts. Printer forms use dashboard fields and
  the landed A1811 `wt-segmented-control` for calibration's Yes/No choices.
- **PRs 1a, 1b and 7:** The server preview uses shared `qrModules` and `QR_QUIET_ZONE` (#5062).
  Keep its stored-byte reconstruction. The dashboard preview and late reprint refusal display
  their timestamps through the shared elapsed-time widget from PR 4.
- **PRs 1b, 3 and 5:** Build against `deliversAsFullInvoice` as used by the current invoice print
  and document-offer paths (#4912). Keep `receipt-print.ts`'s invoice selection and refund drawer
  assignment checks. The printer-wiring fixtures now use POS profiles (`formFactor: "pos"`). Keep
  `equipment-profile-picker.ts`'s shared-display exclusion and carry forward the guide edits for
  the address disclosure, port and preview time.
- At each cut, check main for A1799's shared read states, A1802's status badges and A1812's printer
  option line. Use the existing table empty state and target picker until their shared replacements
  are available. Follow the normal rebase rule if the later landing overlaps.

## Shared build and finish requirements

- Build in order. For each behaviour below, write the smallest failing test first, run it and see
  the expected failure, then make it pass. Run the changed suites with
  `pnpm --filter <package> exec vitest run <files>` and check the test count. Use `useVenueDb` for
  database tests and the existing dashboard Chromium tests and fixtures. Follow
  [testing](../../developers/testing-guide.md), [workflow](../../developers/workflow-guide.md) and
  [printing and dashboard conventions](../../developers/conventions-ui.md).
- Every screen slice updates the relevant section of `apps/server/src/guide/{en,es}/printers.md` as
  it lands. Keep all six anchors, including `card-readers`. For each such slice, compare the built
  states with the named frame and spec §2 at 390 px and desktop in light and dark. Show the
  comparisons to lane P for its finish review, then to the owner before landing. Keep captures
  outside Git. Use existing `--wt-*` tokens, field primitives, passive reads and draft scopes. Give
  new wording an English and Spanish version. Use “servidor” for a Waitron box.
- `git show 03cfc5def0:apps/dashboard/src/screens/printers-screen.ts | wc -l` reports 5,745 lines
  against 5,750 in `scripts/product-file-size-limits.json`. Replace old rendering or move the
  changed behaviour into the focused files named below. Run `scripts/product-file-size.test.ts`
  with each screen slice. Preserve existing behavioural assertions when UI names and positions
  change.
- Estimates count authored product and test lines. Count moved lines as additions and removals in
  the PR and name the generated changes. PRs 1b, 2 and 6 expect roughly 25–40 generated lines
  combined in the core SQL and snapshot. Confirm the true size after regeneration. Every printer
  read identifies its kind or states why it needs both. Rebuild core with
  `pnpm --filter @waitron/server migration-baseline rebuild --set core`. Start the schema PR
  descriptions with the venue reset. Run `schema-constraints`, `append-only-triggers`,
  `behavioural-triggers`, `starting-migrations` and the unchanged fiscal `inmutabilidad` suites. Use
  the existing error registries and EN/ES messages.
- Use signed-off commits and normal hooks. Run `finish-branch` after focused checks. PR1a keeps two
  parallel Claude run-it reads because it changes agent reports across packages. The three schema
  cuts also take two reads. Let the usual push hook and current-head CI provide their own checks. Keep each
  slice within three hours to open its PR. Take material changes or growth beyond the runbook’s
  threshold back to the watcher. Update live backlog wording only when the slice changes the
  behaviour it describes.
  Update `scripts/dashboard-client-split.json` when a slice exports a new type from
  `printing-api.ts`, including in PRs 1a, 1b, 3 or 5 if they add one. Rough move estimates from the
  current rendering blocks are 45 lines in PR1a, 35 in PR1b, 180 in PR2, 60 in PR3, 150 in PR4,
  80 in PR5, 300 in PR6 and 240 in PR7. Count each on both sides of the diff.
- In PR1b put `printout_kind` after `tender_refund_id`. In PR2 put `last_delivery_failure` and
  `last_delivery_failure_at` after `printout_kind`. Append those nullable `TEXT` columns to the
  in-memory expected `print_jobs` schema in the existing `printJobsTable` transform in
  `apps/server/scripts/demo-seed/seed.madrid-baseline.test.ts`, with `notnull: 0`, `dflt_value: null` and
  `pk: 0`. Set the expected value to `null` on any captured rows. The English and Spanish captures
  have zero `print_jobs` rows in `before`, `provisioned` and `seeded`. The column comparison applies
  to every phase. Keep
  `packages/country-es/test-fixtures/demo/madrid-before-move.*.json`, the manifest digests and the
  full table and row comparisons intact. After rebuilding core, see the schema comparison fail on
  the missing column, then extend the expectation and rerun
  `pnpm --filter @waitron/server exec vitest run scripts/demo-seed/seed.madrid-baseline.test.ts`.

## PR 1a · Explain why a print failed

**Decision 13. About 175 product lines and 115 test lines.**

- In `packages/print-agent/src/{transport,agent,client}.ts`, use the existing result request. Send
  one of `print_job.could_not_connect`, `print_job.connection_refused`,
  `print_job.stopped_answering` or `print_job.delivery_failed` in `error`, with optional bounded
  diagnostic text. Classify from the TCP connect or flush stage and socket error. Use the catch-all
  for opaque USB or Bluetooth failures. The TCP transport throws a failure carrying a reason code.
  Export the shared classifier from `@waitron/print-agent` and promote that package from a dev
  dependency to a runtime dependency of `@waitron/printing`.
- In `apps/server/src/{print-agent-routes,invoice-print,invoice-delivery}.ts` and
  `packages/printing/src/{runtime,errors}.ts`, allowlist the four transport codes. Map unknown
  reports to the catch-all and send available diagnostics through the server logger. A failed
  invoice receipt result updates the print job with the typed reason only when the existing invoice
  claim is accepted for that job. The invoice delivery keeps its `transport_failed` code and
  historical, unknown and duplicate-report rules. Preserve office outcome codes, timestamps, holds
  and uncertainty. Audit every `lastError` writer and consumer. Give existing server outcomes
  readable EN/ES wording, including `restart`, `timeout`, disabled, deleted, moved, switched,
  superseded receipt and drawer outcomes. Use the existing page failure mapping for office jobs and
  the safe catch-all for an unknown reason on either surface.
  Store the reason in `lastError`, which stays the source of the row and preview status. A move
  still replaces that reason with the move outcome. Use the same classifier in the send catch in
  `runtime.ts`. `demo-printer.ts` claims and reports success through `invoice-print.ts`.
- In `apps/dashboard/src/widgets/{printer-job-status,print-job-preview}.ts`, `i18n/{strings,codes}.ts`
  and the queue's status cell, render the same localized failure reason in the row and preview.
  Extract the touched status cell into `apps/dashboard/src/screens/printer-queue-view.ts`. Put the
  printer name and actual attempt count on a send failure's second line. An accepted failed report
  on an invoice claim describes that claim's one send. Its stored terminal cap is a queue rule.
  Keep the landed dates, distinct held, uncertain and server-ended messages, the thermal QR and
  out-of-date preview, and the A4 raster preview via `print-job-a4.ts`.
- **Red then green.** The agent transport suite tests the four reasons. The agent and client
  checks preserve the result request, including the code and bounded diagnostic. The server result
  test checks that an unknown report stores the catch-all and puts its diagnostic in the log only.
  The invoice test checks the typed job reason and the invoice’s `transport_failed` delivery code.
  Existing claim, retry, duplicate-report and drawer tests continue to check their own behaviour.
  The dashboard tests check the wording of the queue and preview, including named outcomes and
  the printer and actual attempts in the queue. Run `scripts/alert-codes.test.ts` and
  `scripts/errors-reachable.test.ts`.
- **Finish.** Staff can read why a send failed in the queue and preview. Compare p4's failure
  wording and status treatment. Patch `print-queue` in both guides.

## PR 1b · Name each printout in the queue

**Decision 14. About 190 product lines and 150 test lines, plus the generated baseline.**

The watcher accepted the measured diff on 4 December at 19:56: product +281/−60 and tests +482/−172.

The owner’s “go” on 1 December, recorded in the A1776 queue entry, put the design into the queue.
The watcher’s 4 December 04:09 note cleared this plan with the required argument and first-column
changes below. The 04:47 note cleared building on #5127 at `fc60faf98e`. Rebase onto main once
#5127 lands. Both notes are recorded in Lane E’s `questions.md`.

- **Kitchen.** In `print-jobs-routes.ts` and `print-job-labels.ts`, batch `kitchen_print_jobs` links
  by `resendOf ?? id`. Use `readPlacedOrders` once for distinct orders. Group the labels by first
  job and format distinct table names with `partyTablesName` in stable order. Where a table is
  gone, use the linked `workingOrders.label` if saved, then the order number. This describes the
  linked order, so a table still held can show its current name. Use Kitchen ticket / Comanda de
  cocina for ticket links and Kitchen notice / Aviso de cocina for `correctionSlip`. Retain one row
  per job, pagination and the ten-byte payload read. Keep `linkedKitchenPrintoutSql` for resend
  eligibility as it stands.
- **Sale documents.** Batch only the needed columns. Follow `saleId` to `sales.workingOrderId`
  and use the `workingOrders.label` saved at issuance for Receipt / Ticket and A4 receipt / Ticket
  en A4. On A4, `pageDocument: "receipt"` takes precedence. Use `invoiceTypeSql` to read the
  document type. Label F1 Full invoice / Factura completa, R1/R4 Corrective invoice / Factura
  rectificativa and R5 Corrective receipt / Ticket rectificativo. Append the printed number using
  `formatInvoiceNumber` with the series code and sale counter as in `invoice-document.ts`. Use
  `tenderRefundId` for Refund receipt / Justificante de devolución and `drawer` for Cash drawer /
  Cajón portamonedas. Send only the display kind and available label or number.
- **Unlinked jobs.** Require `printoutKind` in `enqueuePrintJob` in `packages/printing/src/outbox.ts`.
  Linked callers pass `null`. Copy the kind on `resendPrintJob`. Store nullable `TEXT` with
  `enumCheck` and `print_jobs_printout_kind_ck` in `packages/db/src/schema/print-jobs.ts`. Stamp
  these existing enqueue paths.
  - `print-printers-routes.ts` maps `test-print` to `width_test` (Width test / Prueba de ancho),
    `print-test-page` to `test_page` (Test page / Página de prueba), `sample-receipt` to
    `sample_receipt` (Sample receipt / Recibo de muestra) and `equipment-label` to `equipment_label`
    (QR label / Etiqueta QR). Office calibration uses `PageTestPages` outside this queue.
  - Both drawer-close print paths in `report-api.ts` and `drawer-api.ts` use `drawer_close`
    (Drawer close / Cierre de caja). The category report in `report-api.ts` uses `report` (Report / Informe).
  - `receipt-print.ts` uses `collection_ticket` (Collection ticket / Número de recogida), and
    `payment-slip-print.ts` uses `payment_slip` (Payment slip / Justificante de pago).
    `kitchen-ticket-{corrections,moves}.ts` stamp `kitchen_notice` only where there is no kitchen
    link, including the allergy branch. These notices show the kind alone.
- **Dashboard.** Carry facts on `api/printing-api.ts`'s `PrintJobRow`, shared by the queue and
  preview. Put the plain-text Printout column first, before Printer, searchable and visible by
  default with the existing column chooser. Share localized formatting in `printer-queue-view.ts` and
  `widgets/print-job-preview.ts`, with Printout / Documento impreso as fallback. Move the A4
  mentions out of the Printer cell and preview's printer line. Reuse that space so the
  5,750-line `printers-screen.ts` at `fc60faf98e` stays within its cap. Keep the Printer link and
  filter, preview endpoint, A4 actions and 1a's status.
- **Red then green.** `print-job-reprint.test.ts` owns queue labels for a saved receipt after rename,
  a kitchen ticket after table release, a counter order number, a multi-link resend, a refund and
  a correction limited to its own printer. `invoice-print-api.test.ts` checks corrective kinds and
  printed numbers on roll and A4, with customer details absent. Extend the existing checks at the enqueue paths, including
  `today-names.test.ts`, `kitchen-print.allergy.test.ts` and `order-kitchen-note.moves.test.ts`.
  `outbox.test.ts` checks opaque-job resend copies the kind. `print-jobs.test.ts` rejects an unknown
  kind. Run the core rebuild, schema guards and Madrid comparison above. The dashboard queue and
  preview tests check EN/ES names, fallback and the new column appearing in a saved view.
- **Finish.** Compare p4's Printout cell and update both guides' `print-queue` section. The kind
  column holds a label category. The [re-layout work](../../backlog/printers.md#reprint-kitchen-tickets-and-other-printouts-laid-out-again-for-any-printer)
  still needs a versioned printer-independent source and its builders.

## PR 2a · Supply the printer list's status facts

**About 170 product and 135 test lines, plus the generated baseline.** The watcher cleared
this server and API cut on 4 December at 07:16, stacked on #5139 at `406ba57e22`.
The dashboard can read the newest attempt and current visibility or hold without starting discovery.
The visible list changes in 2b.

- In `packages/db/src/schema/print-jobs.ts`, add two nullable columns for the server-accepted
  failure code and time. A check permits only the four cut 1a codes and requires the pair.
  Write them on failures of document jobs on receipt-kind printers, kitchen tickets included,
  in `packages/printing/src/runtime.ts` and the receipt result update in
  `apps/server/src/invoice-delivery.ts`. Use the catch-all for an unclassified result.
  Keep the queue error and retry rules. A move ends the original job and leaves its attempt intact.
- In `printer-job-summaries.ts` and `print-printers-routes.ts`, compare the latest failure and
  success by result time, then job id, preferring success on an exact tie. Drawer jobs supply
  neither result. Use the existing printer/job-kind index and keep the pending count and alert.
  Pass the existing `visibleAt` freshness rule to `print-discovery-routes.ts` for current USB
  and Bluetooth reports. Keep the receipt list's demo-printer exception. Add active office
  holds to the opt-in `page-printers-api.ts` summary using `readSendingPagePrinters` and
  `pagePrinterHold`. Add the response fields in `api/printing-api.ts`.
- Test each writer's stored facts, a late failure after another job printed, a drawer pulse
  preserving the failure, and a later document success clearing it. Keep the move case in the
  reprint suite only. Test visibility expiry and an office hold ending through their routes.
  Rebuild core, check the paired/code constraint with a rejected insert and deletion control, and
  run the Madrid, schema and fiscal guards above. Get two run-it reviews and current-head CI.
  The PR names the venue reset. It can land after the lower cuts land.

## PR 2b · Show which printers need attention

**Decisions 1–12, frames p1–p3. About 220 product and 150 test lines, plus moved cells.**
Managers can identify printers needing attention and see their use and connection in the list.

The watcher relayed the wording and colour decisions in Lane E’s `questions.md` on 4 December
at 12:11 and 12:14. See the spec’s decision 7.

- Extract the changed cells into `printer-list-presentation.ts` and use the facts from 2a.
  Put the status choice in one function. Turned off comes first, then Can't be reached for a
  missing local report or any of the three connection failure codes, then current office holds.
  The newest other failure is amber **Check the printer** / **Revisa la impresora**, with
  “Last print failed at HH:MM” and any waiting count below it. Then come Not used yet and Working.
  The green second line gives the portable holder or waiting count. Test the three connection
  codes and catch-all before and after a success, disabled, held, not seen and demo cases in
  `printer-list-presentation.test.ts`. Keep discovery's passive refresh and visibility expiry.
- In `printers-screen.ts` reuse `wt-tabs`, `wt-data-table`, the queue's dot shape, and the
  profile and station reads. Add decision 5's lead and move Add beside the title on all tabs.
  Keep direct URLs, the no-active-agent default and still-applicable table preferences. Show
  Name, Status, Prints, Reached through, Last printed and the row menu by default. Keep Paper,
  Last seen by and Pending jobs in the column chooser, per the owner's 5 December decision in
  the spec. Put attention first with
  `rowGroup` and use `chooseFilter` for Show only these. Extend `wt-banner` with icon and
  message slots and a link-style or secondary action, including a demo example. The queue cut
  will reuse it. Cover drawing, sorting and filtering in the screen suites.
- Use the shared empty sentence with the page's Add action. Decision 31's full p9 treatment goes
  with Add. Update both guides and the backlog. Compare p1–p3 at 390 px and desktop in both
  themes and languages. Send the watcher one desktop light English picture of Check the printer
  beside Working for the owner's decision. Show all the pictures to Lane P, then the owner.
  Wait for the owner's status and visual decisions before landing.

## PR 3 · Move the jobs that can print elsewhere

**Decisions 15–17. About 330 product lines and 255 test lines.**

- In `apps/server/src/print-jobs-routes.ts`, group candidates before dashboard search, filters and
  paging. The watcher confirmed frame p4’s three-job move at 19:38. Use PR2’s latest connection
  failure as unreachable evidence for waiting network jobs and retain `isStuckJob` for other
  printers. Feed the same reachability check into `isStuckJob` for the individual and group offers
  and into `reprintJobOn` for the write. Include an exhausted job shown in that network group if
  `print-job-trouble.ts` still finds it unresolved and no replacement exists. Reuse `reprintRule`
  and current payload, original reservation and target width checks. Omit own-only jobs and say
  how many were left out. Offer the
  intersection of other eligible targets. Keep the row action for movable stuck or failed jobs and
  completed-copy and own-printer actions in their existing places.
- Add `POST /management-api/print-jobs/move-stuck` to that module with `sourcePrinterId`,
  `targetPrinterId` and the `jobIds` in the offer. Use `hardware.manage` and its existing
  transaction. Recheck the target and offered members with current reachability and job state. Leave
  newly arrived, already moved and in-flight jobs on their current paths. Call `reprintJobOn` in
  queue order. End each waiting job before queuing its replacement. An exhausted job uses the
  existing failed-job resend. Require `endMovedPrintJob` to return true before resending a waiting
  job. Use `withRecoverableWrite` from `@waitron/db` for each job, following its use in
  `optional-document.ts`. Named eligibility refusals such as `print_job.not_resendable` undo that
  job’s partial writes and count as skipped. Rethrow every other error from the recovery callback so
  an unexpected end or storage failure aborts the transaction. Preserve original and copy rules, invoice claim
  ownership, transport retries and drawer rules.
- Extend `apps/dashboard/src/screens/printer-queue-view.ts` in place. Reuse
  `widgets/print-job-reprint-dialog.ts` for the target picker and add the call to
  `api/printing-api.ts`. Keep the row button before the pinned menu and retain the printer filter.
  After a successful write, close the picker and show moved and skipped counts even if the passive
  refresh fails.
- **Red then green.** In `print-job-reprint.test.ts` and `print-api.test.ts`, move a kitchen ticket
  and an original together, checking print width and original marking. Cover the own-only omission,
  target intersection, more than 100 waiting rows and separate completed pages. Use a failed
  connection with two waiting jobs and an unresolved exhausted job. Assert all three move, a later
  success clears network move eligibility, and an exhausted job with a replacement stays out. Assert
  a claimed job and a new arrival stay on the original printer while offered eligible jobs move.
  Assert an original blocked by email stays intact while the other jobs move, a repeated request
  cannot move the same job twice and an unexpected second write failure rolls back the first. In
  `print-job-reprint-dialog.test.ts` and `printers-screen.test.ts`, verify offered counts and
  targets on a filtered page, skipped counts on success and absent actions for ineligible jobs.
- **Finish.** Staff can move one eligible failed job or the shown set of stuck jobs in one action.
  Compare p4 and update `print-queue` in both guides.

## PR 4 · Explain Print agents and the printers they reach

**Decisions 18–19, frame p5.** Staff can see where a print agent runs, which printers it reaches,
and whether it can look for Bluetooth printers. The cut covers the agent list and its guide.
Android pairing, Add printer, calibration and the printer window ship in their own work.
The 1 December 19:38 watcher note in `~/waitron-campaign-e/archive/questions-to-2026-12-01.md`
confirms the design record. The queue quotes the owner's “go” in waitron-e7 to queue the build.

1. In `apps/server/src/print-agent-management-routes.ts` and `PrintAgentRow` in
   `apps/dashboard/src/api/printing-api.ts`, add `spare: { address: string | null } | null` to
   the existing management list. Use one `deps.readMembership()` snapshot after the existing
   permission check. Use `standingOf` and match `nodeId` for a serving secondary, with this box
   taking precedence. Take the display host and port from `contactUrl`. The spare keeps its label
   when the chart has no address. Other agents show their reported host. Extend the mount in
   `print-api.printer-wiring.test.ts` to accept a `signedMembershipDoc` fixture from
   `testing/membership-doc-fixture.ts`. First show the route test failing on the missing data.
   Cover this box, a spare with and without an address, and former boxes with evicted and revoked
   IDs. Keep the existing access checks.
2. In `apps/dashboard/src/screens/print-agents-view.ts`, draw the short explanation, Help bubble
   and five columns. Reuse the screen's `wt-data-table` and its saved view, including the `host` and
   `lastSeen` column keys. Show one Add an agent button in `toolbar-end` when active agents exist.
   Keep the empty-table Add in `empty-action`. Change `printers-screen.ts`'s `#tabAction` to find
   the active toolbar or empty action so closing, deleting and the first Add can restore focus.
   Keep editing, row menus and pairing in the screen. Use `wt-lozenge tone="current"` for Main.
   Render addresses as text, including when a setup URL exists. Add labels and explanations in
   `i18n/strings.ts` and `i18n/strings/printers.ts` for all four Dashboard languages.
   Replace the old On this box and On another box markers and their translations. Preserve the
   location information for retained agents using the same Runs on wording. Follow p5 for the
   colour of agent names and use the Printers tab's horizontal scroll on phones. Keep Name and
   Runs on visible at the start, with the row menu pinned.
3. Reuse the printer lists the screen loads. Show a saved USB or Bluetooth printer under every
   active agent whose report names it as currently visible, with its connection in parentheses.
   Printers keeps showing the newest reporter. The watcher cleared this at 23:25 CET on
   6 December after the review reproduced a shared printer. Use `lastPrintAgentId` for raw network
   printers and the registered `agentId` for office printers, keeping separate queue IDs on one
   host. Use On for available,
   Off for a reported unavailability, and a missing value for no recent report. Give `failed`
   and `dbus_unreachable` distinct factual reasons in `printer-bluetooth-commands.ts`. The
   watcher cleared the other work on 6 December at 21:11 CET. At 23:11 CET the owner chose
   “Say why only (Recommended)”. Put the reported reason below Off and record the choice in
   decision 19.
4. First extend `printers-screen.test.ts` and watch the old view fail the new row assertions.
   Use separate main, spare and independent agents, a scan-only Bluetooth report and stale USB
   report, a raw network printer delivered through a different agent from the one that found it,
   and two office queues on one host. Give two agents live reports for one Bluetooth printer and
   check both agent rows and the newest reporter in Printers. Check plain addresses,
   On, Off and no recent Bluetooth report, and one Add action with focus after pairing or closing.
   Carry forward the old markers' active and retained location checks and search coverage through
   Runs on, and check the Main lozenge in place of the old marker's font.
   Keep phone fit, saved columns, editing and `printer-agent.unsaved.test.ts` coverage. Run the
   changed Server and Dashboard suites again after implementation, plus `product-file-size`,
   `dashboard-table-customisation`, `staff-catalogues` and the guide guards.
5. Update `print-agents` in `apps/server/src/guide/{en,es}/printers.md` and the A1776 backlog line.
   Compare p5 at 390 px and desktop, in English and Spanish, light and dark. Send the comparison
   to Lane P and then the owner. Use two finish-branch reads for the Server–Dashboard contract.
   Wait for current-head CI and the owner's visual decision before landing.
6. The owner’s 7 December decisions at 08:55 and 08:57 CET, relayed in Lane E `questions.md`,
   move the agent explanation into the shared Help bubble and move recent-minute timestamps across
   Printers, Print queue, Print agents and their windows to `relativeTime()`. Keep the original
   timestamps for sorting and show the exact date and time on demand. Check that the elapsed
   words update without rereading the lists.
7. On 7 December at 10:13 CET the watcher cleared shared inline placement for the Help badge.
   Use it in Print agents, menu rows, Floor plans and the Calendar key. Menu rows keep their larger
   tap target. Compare each existing caller before and after the change.

**Estimate.** About 210 product and 135 test lines, plus the relocated table rendering and guides.
The screen is 5,737 lines at `c39a055617` against a cap of 5,750.

## PR 5 · Choose what the printer prints before adding it

**Decisions 20–21. About 360 product lines and 230 test lines, plus the guides and moved code.**

- **Find the printer.** In `apps/dashboard/src/screens/printers-screen.ts`, use neutral `wt-lozenge`
  tags for **Receipt printer** and **Office printer (A4)**, connection details, secondary Add
  buttons and `wt-spinner` while searching. Reuse `#officeRow` and the
  neighbouring `discovered-printers.ts` and `discovered-printer-agent-details.ts`. Keep separate
  office queues by host, port and path, and refuse unsupported or borrowed reports as today.
  **Use this agent** still moves only the selected queue and keeps its assignments. Rename the
  closed `wt-disclosure` to **Add one by its network address**. Keep address checks and drafts.
  Keep the shared Bluetooth availability wording and controls. Describe what a Bluetooth printer
  pairs with. The found list shows an office printer’s host and includes the port and path only
  when needed to distinguish queues at the same host.
  Put wording for all dashboard languages in `apps/dashboard/src/i18n/{strings.ts,strings/printers.ts}`.
- **What will it print?** Replace receipt naming, `profileAssignment` and `widgets/page-printer-add.ts`
  with `apps/dashboard/src/widgets/printer-add-purpose.ts`. Keep Payments’ `equipment-profile-picker.ts`
  and reuse its `listDeviceProfiles` and `isSharedDisplay` rule. Show the name and native checkboxes
  with multiselect `wt-combobox` fields inside each selected choice. Receipt printers offer receipts
  and slips together and kitchen tickets separately. A4 offers full invoices. A tick needs a
  selection. Keep the screen’s
  existing assignment gate. Load choices through `listDeviceProfiles` and `listStations`, which
  includes active stations with no printer. Hardware access alone can confirm the name. A new
  printer with no assignments shows **Nothing yet** under Prints.
- Reuse the A4 form’s `FormFeedback`, `saveActionState`, Enter and name selection. Use the shared
  close guard and `wt-form-actions`. Track name and ID sets with `draftScopeFor` under the address
  draft. Enable Add when visible fields are valid and show field refusals beside their controls.
  In frame p7, show **Set up {device}** by itself at the found window’s width, with the kind and
  connection line and **What will it print?**.
  **Back** returns to the found list, leaves pairing as it stands and sends nothing. Keep Pair-only and
  Pair again. Use the retained name and the existing disabled-printer lookup to choose the flow.
  A new receipt printer has an editable name and a calibration hint. On `created`, close the Add
  dialogs and open calibration with the existing new-printer defaults, even if refresh fails. A
  deleted receipt printer has a read-only saved name, purpose choices and no calibration hint.
  Confirming restores its ID and settings, saves the new assignments and returns to the list.
  A switched-off printer and **Use this agent** keep their direct actions and assignments. A new
  office printer has an editable name and returns to the list. Commit the submitted draft and
  matching address before refreshing. A refresh failure leaves the save complete.
- **Save together.** In `apps/dashboard/src/api/printing-api.ts`, add optional `profileIds` to both
  create requests and `stationIds` to receipt create. Use the existing `hardware.manage` gates in
  `apps/server/src/{print-printers-routes,page-printers-api}.ts`. Validate and deduplicate IDs and
  keep registration and assignments in one transaction. Require `venue.configure` when profiles
  are selected. Move the profile PUT’s eligibility and append logic into
  `apps/server/src/printer-profile-assignments.ts` for both POSTs. Remove the unused PUT,
  `assignPrinterProfiles` and `printerProfileAssignment` as the old step goes. Reuse
  `readProfilePrinterLists` and `setProfilePrinterLists` to append to the two receipt roles or the
  invoice list. Preserve defaults and refusal details. Reuse
  `apps/server/src/station-printers.ts`’s `attachPrinterToStation` under `hardware.manage`.
  Reject station IDs on A4. A refusal rolls back the registration or restoration and every append.
- **Prove it.** Move the profile PUT assertions for lists, defaults and access to the POSTs in
  `apps/server/src/print-api.test.ts` and `apps/server/src/page-printers-api.test.ts`. The office
  tests pin invoice-only assignment, rollback and repoint. Extend
  `apps/server/src/print-api.printer-wiring.test.ts` for station append and rollback of a restored
  receipt printer and its assignments when a later station is retired. Update the retired client
  route assertion in `apps/dashboard/src/api/client-routes.test.ts` to cover the create payload.
  Reuse identity, freshness and sibling-queue cases. Update
  `apps/dashboard/src/screens/printers-screen.test.ts` and `printer-{address,name,pair}.unsaved.test.ts`
  and carry `widgets/page-printer-add.unsaved.test.ts` into `widgets/printer-add-purpose.unsaved.test.ts`.
  Check one POST with the chosen IDs after confirmation, unassigned Add, cancels and late replies,
  saved names on restoration and calibration only for a new receipt printer. Keep existing draft
  and focus checks.
- Compare p6 and p7 at 390 px and desktop in light and dark. Update `add-printer` in
  `apps/server/src/guide/{en,es}/printers.md`. Follow the shared build and finish requirements above.
  Check that Add still opens from p9’s empty table. Test printing stays in calibration and the
  calibration redesign stays in PR 6.

## PR 6 · Calibrate the printer and ask about portability first

**Decisions 25–30. About 340 product lines and 275 test lines, plus moves and the core baseline.**
Staff can enter or measure paper settings, try a receipt and save even if the drawer stayed closed.
The watcher’s 7 December 03:13 note in Lane E’s `questions.md` asks for this plan. Build from main.
Cut 5 (#5422) shares `printers-screen.ts`, `print-printers-routes.ts`, their tests and the guides.
Whichever lands second integrates and reruns the Add handoff, save-state and POST cases.

- **Window.** Move calibration rendering and styles from `apps/dashboard/src/screens/printers-screen.ts`
  to `printer-calibration.ts`. Keep draft, URL, save-before-refresh and stale-opening guards. Close
  details programmatically with the printer address retained before calibration opens. After Save
  or accepted Cancel/Escape, close calibration before reopening details and focusing **Calibrate
  printer**. Keep details’ final opener. Direct links return to details. From Edit, Keep editing stays in Edit and calibration does not open. Discard starts from
  saved values, then calibration returns to details.
  Add keeps its ready Save and returns to the list. Back stays in the wizard.
- **Steps.** Use **Calibrate {printer}** and the modal `description` for **Step N of 3 · {step name}**.
  Start c1/c5 with Edit’s width and resolution fields, filled from saved values. c2 reuses
  `SETTING_WIDTHS`, ruler and QR choices in `wt-disclosure`. Fill the fields, show confirmation
  and keep the disagreement. Open measurement for ruler and QR search links. c3 prints a sample
  from the draft. No opens measurement on step 1 with the draft intact. Print actions are secondary.
  In c4/c6/c7 use equal-width `wt-segmented-control` at least 44 px tall. **Is it portable?** has no
  hint and defaults to No for Add or the saved value on Edit or recalibration. Yes shows **When
  someone picks it up, use it for** and clears the drawer flag. No asks **Is a cash drawer plugged
  into it?**. Drawer Yes reveals its test in calibration. Share the questions with
  `printer-edit-form.ts`, keeping Edit’s switches, placing portability first, hiding the drawer switch while portable,
  and removing the portability hint. Keep shared settings listed once in
  `apps/dashboard/src/printer-setting-search.ts`, with drawer results for fixed printers.
- **c8.** Keep the separate active-receipt drawer test, its two permissions, one-shot job and
  manager audit. The person reports the result. If it stayed closed, keep the frame’s cable and
  lock checks, the option to try again, and Save. Remove the sentence promising an open command
  after every cash sale. The watcher cleared this wording on 7 December at 04:48.
- **Writes.** Add `printers_portable_drawer_ck` in `packages/db/src/schema/printers.ts`. Keep read
  kind filters and rebuild core’s starting migration. Report the venue reset. In
  `packages/printing/src/printers.ts` reject explicit conflicting flags before restore and map
  the CHECK in `translatePrinterWriteError`. A valid restore uses saved settings. Register
  `printer.portable_with_drawer` in `errors.ts`, server `print-api-errors.ts` (400) and Dashboard
  `i18n/codes.ts` (“The printer cannot be portable and have a cash drawer.” / “Una impresora
  portátil no puede tener un cajón portamonedas.”). In `print-printers-routes.ts` validate the
  effective PATCH pair inside the transaction. Turning portable off runs `setPrinterPortable`
  before saving a drawer. The reverse clears the drawer first. Keep holder and choice cleanup
  and saved drawer links. Keep the **Close first** Edit link and say the drawer setting is off in
  `apps/dashboard/src/widgets/printer-delete-copy.ts`. Keep sale, fiscal and transport paths out.
- **Tests.** See each changed behaviour fail before implementing. In `printers.checks.test.ts`
  pin the named CHECK on insert and update. In `printers.test.ts` check fresh and retained creates. In `print-api.test.ts` check one
  POST refusal, both partial PATCH refusals and valid swaps with holder/choice effects. Keep the existing test
  pulse and print-settings assertions. Repair conflicting fixtures in `printers.test.ts`,
  `device-{equipment,printers}.db.test.ts` and `printer-delete.db.test.ts`. Make drawer links while
  fixed before testing their cleanup after conversion. Extend the `drawer-close-api.test.ts`
  delete-impact case and retain the close and restore assertions.
- **Browser and finish.** Use `printers-screen.test.ts` for known 58 mm/203 dpi without width print,
  ruler fill/disagreement, sample No, portable-only controls, c8 Save, the **Close first** Edit link
  and one-modal/focus return. Keep draft and Add checks in `printer-{calibration,details}.unsaved.test.ts`
  and `printers-screen.save-state.test.ts`. Run `printers-screen.search.test.ts` and
  `printer-setting-search.test.ts` against the mounted labels and drawer results. Update the
  affected strings in each language, and calibration, Edit and **Close first** in both guides.
  Run the shared schema and size checks, `scripts/errors-reachable.test.ts` and `scripts/alert-codes.test.ts`.
  Compare c1–c8 at desktop and 390 px, English and Spanish, both themes, for Lane P and the owner. Include the Edit form in both settings.

## PR 7 · Finish the printer window and consolidate the guide

**Decisions 22–24, 32–33 and the rest of 34. About 180 product lines and 120 test lines, plus the
guide.**

- Replace the old receipt and office detail layout in
  `apps/dashboard/src/screens/printers-screen.ts` with focused rendering in
  `printer-details-view.ts`, using PR2’s status and assignment presentation. Keep edit, calibration,
  delete impact, Pair again and office test actions on their current paths. Make See them open Print
  queue with the source printer selected through the existing navigation and table filter. Keep
  usable tap targets while aligning the first label and linked value. Place Close and Delete… on the
  left and Calibrate printer and Edit on the right where they apply. Keep the shared delete
  confirmation and the modal's close and focus hooks. Preserve the office limits and the printer’s
  saved paper and connection details.
- Add queue and agent help through `help-guide.ts` and the two tab views with `mode="help-mode"`.
  Keep the shared time display from PR 4 wherever the screen and preview show past timestamps.
  Give the stuck-jobs
  alert singular and plural forms and use Delete… on confirmation openers. In both
  `guide/{en,es}/printers.md` files, consolidate the instructions shipped with PRs 1a through 6,
  preserve all anchors and leave the card reader instructions intact. Retire the terminal firmware
  recipe from the venue guide. `deploy/README.md` already carries that Debian installation recipe,
  including adapter replugging.
- **Red then green.** In `printers-screen.test.ts`, `printers-screen.a11y.test.ts` and
  `printer-details{,-a4}.unsaved.test.ts`, assert a status sentence with the right agent, a link
  opening the queue and filtering to that printer, working and warning styles, linked assignments,
  and receipt and office footer actions with existing close and draft behaviour. Check both locales
  in `i18n/alerts.test.ts` for singular and plural and shared time rendering. Run server
  `guide-content.test.ts` and root `guide-links.test.ts` and `help-tooltip-mode.test.ts` to check
  the served sections and help targets.
- **Finish.** Staff can open a printer, see what to check, jump to its jobs and reach the right
  guide from Help. Compare p8 and the help states on p4 and p5. Keep network reachability, physical
  office qualification and re-layout backlog items open. Edit only current backlog wording made
  stale by a delivered slice.
