# A240 · Take and settle a waiter's float

Staff can take and add to a float from an assigned till drawer, see their cash from guests on any
device, and count and return what they hold at a till. The daily sales email lists floats still open
at the close. Use the [till redesign](../specs/2026-11-26-till-handheld-redesign-design.md#714-pass-3-clocking-in-and-out-hours-the-cash-drawer-and-a-waiters-float)
§§7.14–15 and §13, and approved frame `ce` 1–4.

- **Keep the cash with the waiter.** Classify `waiter_floats` as a core ledger table with one open
  row per person, opened time, saved counts and settlement figures. Protect the person's identity
  and settled rows in `triggers/core.sql`. Link float withdrawals and deposits in `drawer-entries.ts`
  and cash in `bill-payments.ts`. Set the payment link when `apps/server/src/bill-payments.ts`
  first accepts cash, in that transaction. The cash-only link is fixed by the payment update
  trigger. Use `applied + tip` after change. Keep Takes cash and the person's pay checks.
  Rebuild core's starting migration, name the reset in the PR and run the schema and fiscal guards.
- **Move cash at the drawer.** In `apps/server/src/drawer-api.ts` and `packages/db/src/waiter-floats.ts`,
  read the signed-in person's summary even on a device without a drawer. Take/Add and Settle use
  the active assigned drawer, `cash.drawer`, the fiscal clock check and the separate audited open.
  Take/Add saves cash out and queues one opening together. Settle opens the drawer for the blind
  count. Save the first count before revealing the figures, and preserve it when adding one recount.
  Finish checks the person, float, drawer and reviewed cash in the same transaction as the deposit.
  Show revised figures if cash came in meanwhile. Record a zero return on the float alone. Reuse
  submission IDs so retries return the original result without moving cash twice.
- **Show it under You in More.** In `apps/till/src/widgets/till-shell.ts` and `till-app.ts`, read the person's
  summary when opening More and refresh after writes. The new `api/waiter-float-api.ts` and
  `screens/till-waiter-float.ts` use the existing drawer screen's shared panel, keypad and footer.
  Take/Add shares the €50/€100/€150 and typed amount screen. Settle shows the blind count first,
  then the additions and times, payment count, expected and counted cash, difference and Count
  again. Clear the draft on sign-out. Capture `ce` at 390 px in light and dark for Lane P and the
  owner's picture decision. Update English and Spanish table-service guides.
- **Report open floats.** `apps/server/src/daily-report-mail.ts` and its translations list the
  waiters with a float still open at that business day's close, using the open and settled times
  and existing recipients. Remove A240 from both backlog pages and the remaining drawer-scope note.
- **Cash handling to clear.** Recommend applying §7.14's “any device” at a till too. The waiter
  keeps that payment, so skip the till's drawer entry and kick. For a cash refund of a float payment,
  recommend using the refunding till's drawer and directing an operator without a drawer to a till.
  Scope ends at cash custody and reporting. Filing, clock-out and manager settlement are outside it.
- **Test first.** `waiter-float-api.test.ts` covers access, one opening on retry, clock wait, saved
  count, an intervening payment, exact drawer totals and a zero return with no cash-in entry. In
  `bill-payments-api.test.ts`, the same waiter taking cash on two devices credits one float and
  neither drawer. With no float the existing payment and drawer checks still apply.
  In `tender-refund-drawer.test.ts`, check the refunding drawer and the no-drawer answer if cleared.
  `till-waiter-float.test.ts` checks More, blind count, one recount and Finish with the exact count.
  `daily-report-mail.test.ts` checks a float open at close and one already settled.

Estimate 600–720 authored implementation lines and 250–330 test lines added, plus the generated
core migration and guides. Keep the till app under its checked limit. Land the complete cash cycle
together after focused checks and the two independent Claude run-it reviews.
