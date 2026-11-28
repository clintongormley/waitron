# A240 · Take and settle a waiter's float

Staff can take and add to a float from an assigned till drawer, see their cash from guests on any
device, and count and return what they hold at a till. The daily sales email lists floats still open
at the close. Use the [till redesign](../specs/2026-11-26-till-handheld-redesign-design.md#714-pass-3-clocking-in-and-out-hours-the-cash-drawer-and-a-waiters-float)
§§7.14–15 and §13, and approved frame `ce` 1–4.

- **Keep the cash with the waiter.** Add `waiter_floats` in `packages/db/src/schema/` with one open
  row per person and the saved drawer, count, expected amount and time at settlement. Link its
  withdrawals in `drawer-entries.ts` and its received cash in `bill-payments.ts` to that row. Set
  the payment link when `apps/server/src/bill-payments.ts` first accepts cash, in the same
  transaction. Use `applied + tip` after change. Float cash skips the drawer entry and kick;
  other payments follow their existing routes. Keep the device's Takes cash and the person's pay
  checks. Rebuild core's starting migration from schema and triggers, with the venue reset named
  in the PR. Run the schema guards and the unchanged fiscal suites named by the lane.
- **Move cash at the drawer.** In `apps/server/src/drawer-api.ts` and `packages/db/src/waiter-floats.ts`,
  read by signed-in person. Reuse the assigned drawer checks, `cash.drawer`, `appendDrawerEntry`,
  and the separate audited open. Take/Add writes cash out and queues one drawer opening together.
  Settle opens the same assigned drawer through the existing open action. Keep the blind count and
  one recount in the screen. Read fresh float figures when the count is submitted, and finish
  only for that person, float, drawer and figures. If guest cash or an addition came in meanwhile,
  show the updated difference before accepting Finish. Save the counted cash in the drawer and
  the difference against the person in the same transaction. A zero count still settles and records
  the difference. Reuse submission IDs so retries can return the saved result without moving twice.
- **Show it in More.** In `apps/till/src/widgets/till-shell.ts` and `till-app.ts`, read the person's
  summary when opening More and refresh after writes. The new `api/waiter-float-api.ts` and
  `screens/till-waiter-float.ts` use the existing drawer screen's shared panel, keypad and footer.
  Take/Add shares the €50/€100/€150 and typed amount screen. Settle shows the blind count first,
  then the additions and times, payment count, expected and counted cash, difference and Count
  again. Clear the draft on sign-out. Capture `ce` at 390 px in light and dark for Lane P and the
  owner's picture decision. Update English and Spanish table-service guides.
- **Report open floats.** `apps/server/src/daily-report-mail.ts` and its translations list the
  waiters with a float still open at that business day's close, using the existing email recipients.
  Leave sales reporting, fiscal records, cash refunds and clock-out rules as they are. The daily
  email is the follow-up for an open float. Remove A240 from both backlog pages when it lands.
- **Test first.** `drawer-float-api.test.ts` covers the assigned drawer and permissions, a retry
  that queues one opening, an intervening payment and settlement including zero. In
  `bill-payments-api.test.ts`, the same waiter taking cash on two devices credits one float and
  neither drawer. With no float the existing payment and drawer checks still apply.
  `till-waiter-float.test.ts` checks More, blind count, one recount and Finish with the exact count.
  `daily-report-mail.test.ts` checks a float open at close and one already settled.

Estimate 550–650 authored implementation lines and 210–280 test lines added, plus the generated
core migration and guides. Land the complete cash cycle together so staff can settle any float
they take. Run the focused checks before the two independent Claude run-it reviews.
