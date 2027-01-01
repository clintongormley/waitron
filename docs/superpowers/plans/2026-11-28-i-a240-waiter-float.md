# A240 · Take and settle a waiter's float

> 1 January 2027: [A2780 §6](../specs/2027-01-01-a2780-simpler-drawer-and-floats-design.md#6-the-permission-goes) removes the drawer permission and its PIN.

> 11 December 2026: [A2004](2026-12-11-f-a2004-daily-report-download.md) moves the list of open floats to the full report linked in the email.

Staff can take and add to a float from an assigned till drawer, see their cash from guests on any
device, and count and return what they hold at a till. The daily sales email lists floats still open
at the close. Use the [till redesign](../specs/2026-11-26-till-handheld-redesign-design.md#714-pass-3-clocking-in-and-out-hours-the-cash-drawer-and-a-waiters-float)
§§7.14–15 and §13, and approved frame `ce` 1–4.

- **Keep the cash with the waiter.** Classify `waiter_floats` as a core ledger table with one open
  row per person, opened time, saved counts and settlement figures. Protect the person's identity
  and settled rows in `triggers/core.sql`. Link float withdrawals and deposits in `drawer-entries.ts`
  and cash in `bill-payments.ts`. Set the payment link when `apps/server/src/bill-payments.ts`
  first accepts cash, in that transaction. Add a cash-only check and freeze the link in
  `bill_payments_guard_update`. Use `applied + tip` after change. Keep Takes cash and the person's pay checks.
  Rebuild core's starting migration, name the reset in the PR and run the schema and fiscal guards.
- **Move cash at the drawer.** In `apps/server/src/drawer-api.ts` and `packages/db/src/waiter-floats.ts`,
  read the signed-in person's summary even on a device without a drawer. Take/Add and Settle use
  the active assigned drawer, `cash.drawer`, the fiscal clock check and the separate audited open.
  Take/Add saves cash out and queues one opening together. Settle opens the drawer for the blind
  count. Save the first count before revealing the figures, and preserve it when adding one recount.
  Finish checks the person, float, drawer and reviewed cash in the same transaction as the deposit.
  Calculate expected cash inside the Finish transaction. Record a zero return on the float alone.
  Reuse submission IDs so retries return the original result without moving cash twice.
- **Show it under You in More.** In `apps/till/src/widgets/till-shell.ts` and `till-app.ts`, read the person's
  summary from the shell or screen when opening More and refresh after writes. Keep only bindings in
  `till-app.ts` (estimate 10–20 lines). The new `api/waiter-float-api.ts` and
  `screens/till-waiter-float.ts` use the existing drawer screen's shared panel, keypad and footer.
  Take/Add shares the €50/€100/€150 and typed amount screen. Settle shows the blind count first,
  then the additions and times, payment count, expected and counted cash, difference and Count again.
  Match frame `ce`: “Take a float”, “From · Bar drawer”, “Take €100.00 · opens the drawer”;
  “Your float”, “Cash you took from guests”, “You should hold”, “Add to float”, “Settle”;
  “<name> · Bar drawer · step 1 of 2”, the open-drawer instruction, “The cash you hold”,
  “Waitron shows what it expected after you save.”, “Save the count”;
  “Float taken” with amounts and times, “Cash from guests” with payment count, “You counted”,
  “Count again”, the return-to-drawer and difference note, and “Finish · float settled”.
  Clear the draft on sign-out. Capture 390 px light and dark for Lane P and the owner's picture
  decision. Update both table-service guides and the drawer rule in `docs/developers/conventions-ui.md`.
- **Report open floats.** `apps/server/src/daily-report-mail.ts` and its translations list the
  waiters with a float still open at that business day's close, using the open and settled times
  and existing recipients. Remove A240 from both backlog pages and the remaining drawer-scope note.
- **Cash custody.** The waiter keeps the payment on a till as well, as cleared by the watcher
  on 28 November at 19:30. Skip the till's drawer entry and kick. For a cash refund of a float
  payment, use the refunding till's drawer and direct operators without a drawer to a till. The
  owner chose this in the 20:02 lane note (“yes” to “Always from a till drawer; a waiter on a phone
  is told to do it at a till.”). The scope is cash custody and reporting.
- **Test first.** `waiter-float-api.test.ts` covers access, one opening on retry, clock wait, saved
  count, exact drawer totals and a zero return with no cash-in entry. In
  `bill-payments-api.test.ts`, the same waiter taking cash on two devices credits one float and
  neither drawer. With no float the existing payment and drawer checks still apply.
  In `tender-refund-drawer.test.ts`, check the refunding drawer and the no-drawer answer.
  `schema/bill-payments.test.ts` checks that only cash can link and the link cannot change.
  `till-waiter-float.test.ts` checks More, blind count, one recount and Finish with the exact count.
  `daily-report-mail.test.ts` checks a float open at close and one already settled.

On 28 November at 21:15, the watcher cleared a fresh drawer opening for each separate Start
request, refusing Add after a saved count, showing the final difference when it changes, and
including the waiter's own float times and counts in the staff download. At 21:19 the watcher
cleared keeping the same drawer once the first count is saved and naming it if another till tries
to settle. Route, browser and staff download tests cover these changes.

Estimate 950–1,200 implementation lines (400–500 for the till) and 300–420 test lines, plus the
generated core migration and guides. If the size grows past 1.5×, take the split to the watcher:
database, server and email first, then screens, guides and pictures. Keep the till app under its
checked limit. Land after focused checks and two independent Claude run-it reviews.
