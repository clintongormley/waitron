# A1776 Printers page implementation plan

The seven pull requests follow [the approved design and visual
contract](../specs/2026-12-01-printers-page-design.md), §1–3. The A1776 entry in
`~/waitron-campaign-e/queue.md` records the owner’s “go” in waitron-e7 on 1 December and the
individual owner calls. The watcher’s 19:16 handover in `~/waitron-campaign-e/questions.md` assigns
Lane E the single plan and the §3 split. The driver verifies and signs off the plan, obtains the
Claude plan read, then asks for watcher clearance under `PLAN FOR APPROVAL`. Build starts after
watcher clearance. The queue names the visual reviews and authorises Lane E to land each slice after
those reviews.

## Shared build and finish requirements

- Build in order. For each behaviour below, write the smallest failing test first, run it and see
  the expected failure, then make it pass. Run the changed suites with `pnpm --filter <package> exec
vitest run <files>` and check the test count. Use `useVenueDb` for database tests and the existing
  dashboard Chromium tests and fixtures. Follow [testing](../../developers/testing-guide.md),
  [workflow](../../developers/workflow-guide.md) and [printing and dashboard
  conventions](../../developers/conventions-ui.md).
- Every screen slice updates the relevant section of `apps/server/src/guide/{en,es}/printers.md` as
  it lands. Keep all six anchors, including `card-readers`. For each such slice, compare the built
  states with the named frame and spec §2 at 390 px and desktop in light and dark. Show the
  comparisons to lane P for its finish review, then to the owner before landing. Keep captures
  outside Git. Use existing `--wt-*` tokens, field primitives, passive reads and draft scopes. Give
  new wording an English and Spanish version. Use “servidor” for a Waitron box.
- `wc -l apps/dashboard/src/screens/printers-screen.ts` reports 5,749 lines against 5,750 in
  `scripts/product-file-size-limits.json`. Replace old rendering or move the changed behaviour into
  the focused files named below. Run `scripts/product-file-size.test.ts` with each screen slice.
  Preserve existing behavioural assertions when UI names and positions change.
- Every printer read identifies its kind or states why it needs both. PRs 1 and 6 rebuild core’s
  starting migration with `pnpm --filter @waitron/server migration-baseline rebuild --set core`. Run
  the root `schema-constraints`, `append-only-triggers`, `behavioural-triggers` and
  `starting-migrations` suites and the fiscal `inmutabilidad` suite. Use the existing error
  registries and EN/ES messages. Expect a pre-live reset for a changed baseline as described in
  `CLAUDE.md` §3.
- Use signed-off commits and normal hooks. Run `finish-branch` after focused checks. The A1776 queue
  specifies two parallel Claude run-it reads for PRs 1 and 6 and one for the other slices. Let the
  usual push hook and current-head CI provide their own checks. Keep each slice within three hours
  to open its PR, and take material changes or growth beyond the runbook’s threshold back to the
  watcher. Update live backlog wording only when the slice changes the behaviour it describes.

## PR 1 · Explain failures and name the printouts

**Decisions 13–14. About 380 product lines and 240 test lines, plus the generated baseline.**

- In `packages/print-agent/src/{transport,agent,client}.ts`, use the existing result request. Send
  one of `print_job.could_not_connect`, `print_job.connection_refused`,
  `print_job.stopped_answering` or `print_job.delivery_failed` in `error`, with optional bounded
  diagnostic text. Classify from the TCP connect or flush stage and socket error. Use the catch-all
  for opaque USB or Bluetooth failures. Agent status also needs safe text because
  `apps/print-agent/src/setup-page.ts` renders it.
- In `apps/server/src/{print-agent-routes,invoice-print,invoice-delivery}.ts` and
  `packages/printing/src/{runtime,errors}.ts`, allowlist those codes. Map legacy raw `error` and
  `transport_failed` to the catch-all and send available details through the server logger. Keep the
  receipt invoice token check and delivery-level `transport_failed`. Stamp the accepted job failure
  and nullable `lastFailedAt` for decision 8, since retries replace `claimedAt` and exhaustion
  clears `nextAttemptAt`. Reuse office outcome times and preserve its codes, holds and uncertainty.
  Use the same classifier in the catch in `runtime.ts`. `demo-printer.ts` only claims and reports
  success through `invoice-print.ts`.
- In `packages/db/src/schema/print-jobs.ts` and `packages/printing/src/outbox.ts`, add nullable enum
  `printoutKind` and copy it on `resendPrintJob`. Stamp unlinked jobs at their enqueue calls in
  `payment-slip-print.ts`, `receipt-print.ts` (collection), `print-printers-routes.ts` (tests and
  equipment labels), `report-api.ts`, `drawer-api.ts` and `kitchen-ticket-{corrections,moves}.ts`
  (unlinked notices). Derive other labels from drawer `kind`, A4 `pageDocument`, `saleId`,
  `tenderRefundId` and `kitchen_print_jobs` on `coalesce(resendOf, id)`.
- In `apps/server/src/print-jobs-routes.ts` and a focused `print-job-labels.ts`, batch label facts
  from linked orders and the sale’s saved label. Use `deliversAsFullInvoice` and the
  `formatInvoiceNumber` call in `invoice-document.ts`. Keep one row per job, the short payload
  header and pagination. Use a generic Printout label when no facts identify it. Share translated
  names and reasons across `api/printing-api.ts`,
  `widgets/{printer-job-status,print-job-preview}.ts`, `screens/printers-screen.ts` and
  `i18n/{strings,codes}.ts`. Put the printer name and attempt count on the failure's second line.
  Preserve hold and server-ended wording, thermal byte preview and its out-of-date branch, and the
  A4 raster preview via `print-job-a4.ts`.
- **Red then green.** `transport.test.ts`, `agent.test.ts` and `client.test.ts` pin refusal, connect
  failure, post-connect timeout and the result body. `runtime.retry.test.ts`, server
  `print-api.test.ts` and `invoice-print-api.test.ts` pin legacy catch-all storage, log-only detail,
  claim authentication, idempotent reports and retry and drawer rules. Exercise real enqueue labels,
  copied labels and one-row kitchen resend in `print-api.test.ts` and `print-job-reprint.test.ts`.
  Pin invoice numbers on roll and A4. In dashboard `print-job-preview.test.ts` and the server
  preview cases, assert paper content and safe status text, including hold and uncertainty. Assert
  the queue shows the printer and attempt count. Run `scripts/alert-codes.test.ts` and
  `scripts/errors-reachable.test.ts` for the registry change.
- **Finish.** Staff can identify a failed printout and read why it failed. Compare the row and
  preview against p4’s wording and status treatment. Patch `print-queue` in both guides. Keep the
  re-layout backlog open. The enum can identify a kind. Re-layout still needs the versioned source
  document and builders described in `docs/backlog/printers.md`. Preserve print layout, sale,
  payment and drawer rules.

## PR 2 · Show which printers need attention

**Decisions 1–12 and 31. About 330 product lines and 210 test lines.**

- Extend the full-history read in `apps/server/src/printer-job-summaries.ts` and its receipt and
  opt-in A4 consumers in `print-printers-routes.ts` and `page-printers-api.ts`. Compare reported
  document failures with deliveries by their actual result times and choose a deterministic winner
  on a tie. A queued job has no result. A drawer pulse cannot prove printing recovered. Reuse
  `readSendingPagePrinters` and `pagePrinterHold` for current office holds. Closed or historical
  holds cannot colour the row. Preserve all-history waiting totals and last delivery agent
  independently of the queue page.
- Use `print-api.ts`’s fresh `visibleAt` evidence for a USB or Bluetooth printer and give the
  receipt list the reporting agent IDs. Keep this inventory distinct from the scan and paired lists,
  which serve Add. Keep the network status inferred from the latest outcome, as the queue records
  the owner accepted. A4 uses its registered agent and the existing office failure and hold facts. A
  cloud-poll printer has no agent. In `api/{printing-api,live-queries}.ts`, keep live refresh
  passive and cover discovery changes and expiry even when no new inventory arrives. Reuse the held
  inventory clock and passive reads. Do not start a scan to read the list.
- Put row status, usage and agent labels in
  `apps/dashboard/src/screens/printer-list-presentation.ts`, shared later by the detail window and
  agents tab. Use current `printer-profiles` and `printer-stations` reads to group the roles,
  including combined receipt and slip names only for the same profiles. Use local visibility or the
  latest delivery to show the connection wording from the spec. Sort attention rows first and wire
  the link to `wt-data-table.chooseFilter` on Status. Use red for lost connection, amber for a live
  hold, and the spec’s grey and green states. If another delivery failure is the only result, use
  the existing plain failure wording as an amber status. An explicit switch-off is grey. In
  `printers-screen.ts` and `i18n/strings.ts`, set the Printers title and lead, move Add beside the
  title and order the tabs. Keep the no-active-agent default and direct tab links. Put Name and
  Status first and use the table’s empty state.
- **Red then green.** In server `print-api.test.ts`, `page-printers-api.test.ts` and
  `print-api.printer-wiring.test.ts`, test a recent retry failure on an older job after a newer job
  printed, the next successful print clearing the warning, expired local reports, and an A4 hold
  disappearing when the job ends. Test that a drawer pulse leaves the document warning in place. Use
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

**Decisions 15–17. About 290 product lines and 235 test lines.**

- The queue read in `apps/server/src/print-jobs-routes.ts` carries every waiting job, pages
  completed jobs in hundreds and caps exhausted failures separately. Group batch candidates by
  source from the full waiting set, before dashboard search, filters or completed-page selection.
  Use `isStuckJob` and `reprintRule` from `print-job-reprint.ts` with current payload availability,
  original reservation and target width checks. Omit jobs that can only print on their own printer
  and say how many were left out. Offer the intersection of other eligible targets. The row action
  needs `canResend` and a nonempty `reprintPrinterIds` as well as a stuck or failed state. Keep
  completed-copy and own-printer actions in their existing menus and preview.
- Add `POST /management-api/print-jobs/move-stuck` in the same route module with `sourcePrinterId`,
  `targetPrinterId` and `jobIds` from the offer. Use `hardware.manage` and its existing transaction.
  Re-read the live eligible set for that printer with the same rule and one visibility snapshot, and
  require exactly the submitted set and a still-eligible target. Refuse an empty, stale or
  mismatched selection with `print_job.move_selection_changed` in the server registry and HTTP error
  map. Compare IDs as sets so a large group needs no per-ID SQL bindings. Refresh the offer after
  refusal. Require the job still to be waiting and endable on its source before each call through
  `reprintJobOn`. Treat a failed `endMovedPrintJob` as a refusal in the batch. Process in queue
  order and roll back all changes on any refusal. Reuse the existing original checks, receipt
  re-layout, byte centring, invoice delivery writes and `resendOf` chain. The result is a queued
  move, with the original delivery stopped where today’s move stops it. Preserve transport retries,
  claim ownership and drawer rules.
- Move queue rendering into `apps/dashboard/src/screens/printer-queue-view.ts` and use the new queue
  lead from `i18n/strings.ts`. Reuse `widgets/print-job-reprint-dialog.ts` for the target picker and
  `api/printing-api.ts` for the new call. Keep the row button in a secondary column before the
  pinned menu and keep the printer filter and older visits to the queue. Close the picker after a
  successful write even if the passive refresh fails.
- **Red then green.** In `print-job-reprint.test.ts` and `print-api.test.ts`, cover a kitchen ticket
  and an original moving together, an omitted own-only job, the width intersection, more than 100
  waiting rows, and a different completed page. Change one job to claimed, add a new candidate or
  disable the target between the read and submit. Assert no source or target rows changed on
  refusal, including a failure on the second move. Assert original marking and stored ticket width
  on success. In `print-job-reprint-dialog.test.ts` and `printers-screen.test.ts`, verify the
  offered intersection and count on a filtered page, hidden actions for an ineligible receipt or
  office job, and refresh after stale submit.
- **Finish.** Staff can move one eligible failed job or the shown set of stuck jobs in one action.
  Compare p4 and update `print-queue` in both guides. Today `isStuckJob` admits only waiting jobs on
  a disabled or unseen printer. Frame p4 shows a network printer with an exhausted job and two still
  waiting. See the watcher decision below before building that exact case.

## PR 4 · Explain Print agents and the printers they reach

**Decisions 18–19. About 140 product lines and 100 test lines.**

- Move the agent tab’s list and explanation into `apps/dashboard/src/screens/print-agents-view.ts`
  and keep its commands in `printers-screen.ts`. Use `print-agent-management-routes.ts`’s
  `onThisBox`, `nodeId`, `host` and Bluetooth facts. Use `deps.readMembership` in that route to
  identify the current spare and its address by `nodeId`. A former box keeps its host text. Render
  the host as text. Use PR2’s local reporting agent IDs, last delivering agent for raw network
  printers and registered A4 agent. Preserve distinct office queues sharing a host and do not infer
  reach from an announced name. Reuse the existing Bluetooth unavailable reasons. Put the secondary
  Add an agent action beside search. `i18n/strings.ts` carries the explanation, headings, pill and
  next steps.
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
  Put the Bluetooth next step here so this slice ships the complete Add flow. Replace receipt naming
  and `widgets/page-printer-add.ts`’s A4 naming with a common `widgets/printer-add-purpose.ts`
  staged form. Reuse profile eligibility from `equipment-profile-picker.ts`, `listDeviceProfiles`
  and `listStations`, plus house checkboxes, `wt-combobox` and the existing draft and address
  lifetime. Keep the profile picker used by Payments.
- Today receipt Add calls `createPrinter`, then `assignPrinterProfiles` via the separate profile
  dialog. Office Add calls `registerPagePrinter`, then the picker for a new registration. Send
  optional `profileIds` and, for receipt printers, `stationIds` on the existing create requests in
  `api/printing-api.ts`. In `apps/server/src/{print-printers-routes,page-printers-api}.ts`, apply
  registration and assignments within each route’s existing transaction. Extract
  `assignPrinterProfiles(tx, id, profileIds)` to `printer-profile-assignments.ts` for both create
  routes and the existing profile PUT. Reuse its eligible-profile check, `readProfilePrinterLists`
  and `setProfilePrinterLists` append path, keeping defaults. Use `station-printers.ts`’s
  `attachPrinterToStation` to append station routes. Use `hardware.manage` for registration and the
  single-station attach, and also `venue.configure` when adding profiles. Keep the current dashboard
  assignment access. Allow Add unassigned with hardware permission alone. Reject office station
  choices. Keep Use this agent as the repoint action with no assignment changes.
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
  the repo’s `wt-segmented-control`. Reuse `SETTING_WIDTHS`, the existing ruler and QR choices,
  sample and drawer requests, URL step handling and the draft scope. Use saved paper settings for
  initial field values and start new printers on No for portable. Preserve saved answers when
  recalibrating. From details, wait for that modal to close before opening calibration. Return there
  when calibration closes, including Cancel and direct calibration links. Step Back stays in the
  wizard. An opening from Add returns to the list. Keep width/sample requests secondary and the
  drawer result a human answer. “Stayed closed” shows the checks and still allows Save under the
  normal draft rules.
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
  `createPrinter` callers and office registration defaults. The other printer updates traced by `rg
'\.(insert|update)\(printers\)'` write holders, registration, connection or deletion facts.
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
  controls and saves the right pair. Assert the modal underneath is closed and the original details
  opener regains focus.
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
  left and Calibrate printer and Edit on the right where they apply. Preserve the office limits and
  the printer’s saved paper and connection details.
- Add queue and agent help through `help-guide.ts` and the two tab views with `mode="help-mode"`.
  Use the shared dashboard formatter in the tab views, preview, detail and `i18n/alert-messages.ts`
  where the printer copy takes an instant. Give the stuck-jobs alert singular and plural forms and
  use Delete… on confirmation openers. In both `guide/{en,es}/printers.md` files, consolidate the
  instructions shipped with PRs 1–6, preserve all anchors and leave the card reader instructions
  intact. Retire the terminal firmware recipe from the venue guide. `deploy/README.md` already
  carries that Debian installation recipe, including adapter replugging.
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

## Watcher decision before PR 3

Should the network failure in p4 let staff move the waiting jobs as well as resend the exhausted
one? `isStuckJob` in `print-job-reprint.ts` uses `seen`, which `print-api.ts` always returns as true
for raw network printers. The exhausted job can already be resent. Recommend using PR2’s latest
connection failure as move evidence for both single and batch actions if p4 governs eligibility. Use
the same width, transaction and end-before-enqueue rules for waiting jobs. Include exhausted jobs
from the current failure episode only, using the existing resend path and trouble checks to leave
out already recovered jobs. Read that set by source beyond the recent-failure cap and compare it on
submit. Agent claim and retry rules still apply. If the watcher keeps today’s rule, show the group
on a disabled or unseen source and keep the exhausted network job’s individual action.
