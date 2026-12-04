# A1776 Printers page implementation plan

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
- **PRs 1a, 1b and 7:** A1801 (#4976) already uses `formatRecentMinute` for preview times and late
  reprint refusals. Printer details already use it for last seen and last print. Preserve those
  cases and apply the same helper to the remaining printer timestamps in PR7. The server preview
  already uses shared `qrModules` and `QR_QUIET_ZONE` (#5062). Keep its stored-byte reconstruction.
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
- In PR1b put `printout_kind` after `tender_refund_id`. In PR2 put `last_delivery_failure` after
  `printout_kind`. Append each cut's nullable `TEXT` column to the in-memory expected `print_jobs`
  schema in the existing `printJobsTable` transform in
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

## PR 2 · Show which printers need attention

**Decisions 1–12 and 31. About 375 product lines and 235 test lines, including Madrid, plus the
generated baseline.**

- Save the reason and server result time in one nullable `lastDeliveryFailure` field
  (`last_delivery_failure`, JSON in `TEXT`) in `packages/db/src/schema/print-jobs.ts`. Only an
  accepted failed result from `reportPrintJob` or the invoice receipt claim writes it. Stamp it
  when the server accepts the result, on the same clock as `deliveredAt`. A retry overwrites
  `claimedAt` before it has a result and exhaustion clears `nextAttemptAt`. Server actions can
  replace `lastError` with their own reason. Moves, deletes, restarts, claim timeouts and drawer
  expiry leave the delivery result alone.
- Extend `apps/server/src/printer-job-summaries.ts` and its receipt and opt-in A4 consumers in
  `print-printers-routes.ts` and `page-printers-api.ts`. Compare `lastDeliveryFailure` with
  successful document results by their server result times and choose a deterministic winner on a
  tie. The network connection failures are `print_job.could_not_connect`,
  `print_job.connection_refused` and `print_job.stopped_answering`. A queued job has no result. A
  drawer pulse cannot prove printing recovered. Reuse `readSendingPagePrinters` and
  `pagePrinterHold` for current office holds. Keep the existing `printersInTrouble` alert for
  unresolved jobs, even when a later print restores connection status. Use the existing waiting
  total in the Status cell.
- Use `print-api.ts`’s fresh `visibleAt` evidence for a USB or Bluetooth printer and give the
  receipt list the reporting agent IDs. Keep this inventory distinct from the scan and paired lists,
  which serve Add. Keep the network status inferred from the latest outcome, as the queue records
  the owner accepted. A4 uses its registered agent and the existing office failure and hold facts. A
  cloud-poll printer has no agent. In `api/{printing-api,live-queries}.ts`, keep live refresh
  passive and cover discovery changes and expiry even when no new inventory arrives. Reuse the held
  inventory clock and passive reads. Do not start a scan to read the list.
- Put row status, usage and agent labels in
  `apps/dashboard/src/screens/printer-list-presentation.ts`, shared later by the detail window and
  agents tab. Move the touched list cell definitions with it to keep the screen within its cap. Use
  current `printer-profiles` and `printer-stations` reads to group the roles, including combined
  receipt and slip names only for the same profiles. Use local visibility or the latest delivery to
  show the connection wording from the spec. Group attention rows first with `wt-data-table`'s
  `rowGroup` and wire the link to `chooseFilter` on the multi-select Status column. Use the spec’s
  red, amber, grey and green states. The watcher choice below settles the catch-all failure. In
  `printers-screen.ts` and `i18n/strings.ts`, set the Printers title and lead, move Add beside the
  title and reorder the existing `wt-tabs`. Update the Add opener lookup when the button leaves
  the tabs' actions slot. Keep `wt-tab-change`, the no-active-agent default and direct tab links.
  Put Name and Status first. Use the table’s empty sentence and the page’s Add action, following
  A1799 round 2. Show that version beside p9, whose frame shows an icon and repeats Add.
- **Red then green.** In server `print-api.test.ts`, `page-printers-api.test.ts` and
  `print-api.printer-wiring.test.ts`, test a recent retry failure on an older job after a newer job
  printed, a move of the latest failed job leaving that connection warning in place, the next
  successful print clearing it, expired local reports, and an A4 hold disappearing when the job
  ends. Assert an unrelated print clears the connection warning while the existing alert still
  counts the earlier unprinted ticket. A drawer pulse leaves the connection warning in place. Run
  the Madrid comparison with both nullable columns. Use
  the real-agent cases in `print-agent-e2e.test.ts` and `page-print-agent-e2e.test.ts` for receipt
  and office qualification. In dashboard `printers-screen.test.ts`, `printers-screen.search.test.ts`
  and `printers-screen.a11y.test.ts`, assert the explicit tab beats the default, Add is reachable
  from all tabs at 390 px, the two first columns fit, the attention link selects red and amber, and
  assignment and connection names come from different fixtures. Keep saved table preferences for
  columns that still exist.
- **Finish.** Staff can find a printer that needs attention and see its use and connection without
  opening it. Compare p1–p3 and p9. Update the list and navigation wording under `printer-details`,
  `add-printer` and `print-queue` in both guides. Leave the live network-check backlog open. The
  `print_jobs_a4_hold_ck` CHECK limits reported holds to office jobs, so use an A4 hold fixture for
  the amber frame state.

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

**Decisions 18–19. About 140 product lines and 100 test lines.**

- Move the agent tab’s list and explanation into `apps/dashboard/src/screens/print-agents-view.ts`
  and keep its commands in `printers-screen.ts`. Use `print-agent-management-routes.ts`’s
  `onThisBox`, `nodeId`, `host` and Bluetooth facts. Use `deps.readMembership` in that route to
  identify the current spare and its address by `nodeId`. A former box keeps its host text. Render
  the host as text. Use PR2’s local reporting agent IDs, last delivering agent for raw network
  printers and registered A4 agent. Preserve distinct office queues sharing a host and do not infer
  reach from an announced name. Reuse the existing Bluetooth unavailable reasons. Put the secondary
  Add an agent action beside the shared table search. Use the shared badge for Main when A1802
  supplies its current/in-use meaning. Keep Main as text until then. PR5 follows the same rule for
  printer kinds, using the neutral meaning. Put the explanation, headings, labels and next steps
  in `i18n/strings.ts`.
- **Red then green.** In `printers-screen.test.ts`, use different current, spare and independent
  agents, matching local reports, a network printer last delivered by a different agent and two A4
  queues on the same host. Assert readable names under the right agents, a plain host with no raw
  link, and distinct Off with a next step and no fresh report. Keep keyboard, pairing, Delete and
  saved-agent return checks and `printer-agent.unsaved.test.ts`. In server
  `print-api.printer-wiring.test.ts`, check current, spare and former-box IDs against the held
  membership.
- **Finish.** Staff can tell what each agent does, where it runs and whether it is the one they
  need. Compare p5 and update `print-agents` in both guides. Android pairing stays with its later
  work. Use the current agent result and enrolment paths.

## PR 5 · Choose what the printer prints before adding it

**Decisions 20–21 and 34’s Add Bluetooth next step. About 340 product lines and 230 test lines.**

- In
  `apps/dashboard/src/screens/{printers-screen,discovered-printers,discovered-printer-agent-details}.ts`,
  keep discovered identity, agent and address checks and replace found-row presentation. Preserve
  office or IPP-only tagging, lent and unsupported reports, distinct queues and Bluetooth pairing.
  Rename the existing `wt-disclosure` to **Add one by its network address**. Keep its closed
  starting state, probe validation and address draft. Put the Bluetooth next step here so this
  slice ships the complete Add flow. Replace receipt naming
  and `widgets/page-printer-add.ts`’s A4 naming with a common `widgets/printer-add-purpose.ts`
  staged form. Reuse profile eligibility from `equipment-profile-picker.ts`, `listDeviceProfiles`
  and `listStations`, plus house checkboxes, `wt-combobox` and the existing draft and address
  lifetime. Keep the profile picker used by Payments.
- Today receipt Add calls `createPrinter`, then `assignPrinterProfiles` via the separate profile
  dialog. Office Add calls `registerPagePrinter`, then the picker for a new registration. Send
  optional `profileIds` and, for receipt printers, `stationIds` on the existing create requests in
  `api/printing-api.ts`. In `apps/server/src/{print-printers-routes,page-printers-api}.ts`, apply
  registration and assignments in one transaction so a refused selection leaves no registered
  printer for staff to add again. Extract `assignPrinterProfiles(tx, id, profileIds)` to
  `printer-profile-assignments.ts` for both create routes and the existing profile PUT. Reuse its
  eligible-profile check, `readProfilePrinterLists` and `setProfilePrinterLists` append path,
  keeping defaults. Use `station-printers.ts`’s `attachPrinterToStation` to append station routes.
  Use `hardware.manage` for registration and the single-station attach, and also `venue.configure`
  when adding profiles. Keep the current dashboard assignment access. Allow Add unassigned with
  hardware permission alone. Reject office station choices. Keep Use this agent as the repoint
  action with no assignment changes.
- Only final Add writes a registration. Cancel after Pair can leave the operating system paired, and
  writes no Waitron registration or delete. A failed selection rolls back a new or restored
  registration and every assignment. Keep the saved identity, name and settings when a retained
  registration returns. After a successful receipt Add, open calibration using its saved settings.
  Start office printers in the list. Keep timeout, stale discovery and post-save refresh messages
  distinct from a refused write.
- **Red then green.** In `print-api.test.ts`, `print-api.printer-wiring.test.ts` and
  `page-printers-api.test.ts`, assert both receipt roles and the station write, office invoice-only
  append, unchanged defaults, permissions, and full rollback with a retired station or invalid
  profile after another valid selection. In `printers-screen.test.ts` and the existing
  `printer-{address,name,pair}.unsaved.test.ts` and `page-printer-add.unsaved.test.ts` suites,
  assert no create before confirmation, exactly one request with the right IDs, cancel without
  Delete, paired-then-cancel behaviour, restore under the old ID and calibration only after a
  successful receipt write. Retain the two-office-queues and Use this agent cases.
- **Finish.** Staff can add a receipt or office printer with its intended assignments in one save,
  or add it unassigned. Compare p6–p7. Update `add-printer` in both guides. Keep existing service
  defaults and do not send a test print from Add.

## PR 6 · Calibrate the printer and ask about portability first

**Decisions 25–30. About 290 product lines and 245 test lines, plus the generated baseline.**

- Move the wizard out of `apps/dashboard/src/screens/printers-screen.ts` into
  `printer-calibration.ts`. Use `printer-edit-form.ts` for shared portable and drawer questions and
  `wt-segmented-control` with `equal-width`. Use the shared selected text-colour fill from the
  owner's A1811 round 10 decision. Show it beside the earlier primary-colour c4/c7 frames. Reuse
  `SETTING_WIDTHS`, the existing ruler and QR choices in `wt-disclosure`,
  sample and drawer requests, URL step handling and the draft scope. Use saved paper settings for
  initial field values and start new printers on No for portable. Preserve saved answers when
  recalibrating. Keep the dashboard's `wt-modal`, `wt-form-actions` and draft leave checks. For the
  handoff, keep the selected printer and bind the details modal's `open` to both the selection and
  whether details are suspended for calibration. Set that state before waiting for `wt-close` and
  then open calibration. The details dismiss handler clears the printer address, so the handoff uses
  the programmatic close path. After Save or accepted Cancel or Escape, wait for calibration to
  close and clear the suspension to reopen details. Return focus to Calibrate printer and keep the
  details opener for its final close. A direct
  calibration link returns to details, and Add returns to the list. Step Back stays in the wizard.
  Keep width and sample requests secondary and the drawer result a human answer. “Stayed closed”
  shows the checks and still allows Save under the normal draft rules.
- Add `printers_portable_drawer_ck` in `packages/db/src/schema/printers.ts` and
  `printer.portable_with_drawer` in `packages/printing/src/errors.ts`, server `print-api-errors.ts`
  and dashboard `i18n/codes.ts`. The receipt POST calls `packages/printing/src/printers.ts`’s
  `createPrinter`, which inserts both flags for a new row and changes only active/deleted state on a
  retained row. Validate the new pair there and translate the named CHECK on a conflicting write.
  PATCH currently calls `updatePrinter` and then `packages/layouts/src/device-equipment.ts`’s
  `setPrinterPortable`. Validate the effective pair using saved values and the patch inside the
  gate. If turning portable off and adding a drawer together, clear portability and its holder
  first. If removing a drawer and turning portable on, clear the drawer first. Keep
  `setPrinterPortable`’s device choice cleanup and holder release. Audit the direct demo and seed
  `createPrinter` callers and office registration defaults. The other printer updates traced by
  `rg '\.(insert|update)\(printers\)'` write holders, registration, connection or deletion facts.
  Preserve the drawer test gate and audit in `print-printers-routes.ts` and the till’s
  `receipt-print.ts` and `drawer-api.ts` rules.
- **Red then green.** `packages/db/src/schema/printers.checks.test.ts` rejects both flags at insert
  and update. `packages/printing/src/printers.test.ts` and server `print-api.test.ts` assert the new
  code on POST and either partial PATCH, and both valid swaps with the real database and
  holder/choice cleanup. Keep the separate gated, audited, non-resendable test drawer pulse and the
  saved-settings and draft-settings receipt tests. In `printers-screen.test.ts`,
  `printers-screen.save-state.test.ts` and `printer-calibration.unsaved.test.ts`, prove the known 58
  mm/203 dpi path sends no width test, the ruler fills fields and shows a disagreement, answering No
  to the sample returns to open measurement, and each portable/drawer branch gates the right
  controls and saves the right pair. Assert exactly one open modal, Cancel stays in calibration
  if a dirty draft's leave request is refused, details regain focus on return and the original
  details opener regains focus after closing it. Cover the direct-link and Add returns.
- **Finish.** Staff can enter known values, measure if needed and save a drawer even if its test
  stayed closed. Compare c1–c8 and update `calibrate` and the relevant Edit and Add instructions in
  both guides. Keep the existing transport, fiscal test content and drawer delivery behaviour.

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
  Use the dashboard's `formatRecentMinute` in the tab views, detail and `i18n/alert-messages.ts`
  where the printer copy takes an instant. Keep the preview's landed formatter. Give the stuck-jobs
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

## Watcher choice before PR 2

The approved list names connection failures and current holds. A send can also fail with the
catch-all reason, including the first time a printer tries to print. Recommend a single amber
**Printing failed** status for that case, with Spanish **Error de impresión**. Keep the existing
alert and queue for unresolved jobs after the printer starts working again. The watcher can settle
the catch-all wording before PR 2.
