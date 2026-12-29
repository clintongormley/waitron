# A2178 · Booking deposits and advances by card

## Reuse search

Use the bill’s reader, Stop and recovery for a booking without a bill. On Dashboard, open the till’s
**Refund** for the payment’s receipt. **Record a payment received…** stays for money taken elsewhere.

**29 December.** The watcher cleared PR 1’s server work against A2396 part 1a (#7700)
at 08:59 and requested the split below at 09:08 (J’s `questions.md`). Hold PR 1 until
part 1b lands and the checks below pass. PR 1 resets test venues. The owner lands all three PRs.

**29 December, 13:58.** The owner approved the revised drawing with **Advance payment**
as the only kind (J’s `questions.md`, watcher 13:58, #7810). This supersedes the choice
below. Leave the payment kind out of the reader request, saved document and replay check.

<details><summary>Current design, pieces used and review evidence</summary>

- **Current design.** Owner, 26 Dec 13:04, “Yes, build it (Recommended)”
  (`desk/done/20261226-0450-j-a2178-booking-card.md`). Use P’s `designs/a2178/design.md`,
  frames 1–15 and Limits, in place of 20 Dec drawing 2’s payment choices. Keep DESIGN.md’s
  22 Dec `d4-booking-*` delivery and 24 Dec A2374 Find. For frames 11–13 keep the refusal and use
  A2402’s “Standard refund window (Recommended)” (owner, 26 Dec, J’s `questions.md:532`),
  8 Dec one-refund-window §4 and 24 Dec A2313 frames 03a–j, 03l–o.
- **Order and review.** The watcher set the order on 26 Dec at 15:15 (J’s `questions.md:630–631`).
  Booking refunds open on Dashboard, where staff cancel or mark a no-show. The till’s booking
  screen takes payments. Claude reviewed an earlier draft. This revision of `9ad0eab598` takes
  L’s six changes and cut (`receipts/reads/a2178-plan.md`, 27 Dec 21:53) at the watcher’s
  direction (21:59). L ran examples with constructed payments. The checks below are for the build.
- **Pieces used.** Read J’s `receipts/a2178/facts.md` against `origin/main` at `f270def67a`.
  Extend `bill-reader-payment.ts`, `insertAttempting` and `bill-payments-loop.ts`. Reuse Prepare’s
  reader and account checks. Split preparation from issue in `booking-advance.ts` because
  `recordBookingAdvance` assumes money already received. Keep A2395’s `bill-payment-tenders.ts`
  link. Follow lane C’s ordinary advance plan §§2–4 for overpayments. Use `refundChoices` in `way-lines.ts`, shared by
  `bill-refund-ways.ts` and `order-money.ts`. Extend A2396 plan 3 §§2A, 3, 5 and 11
  (see the split in `2026-12-26-a2396-found-refunds.md:3–7` and #7700’s bill join in
  `found-refunds.ts:89–91`).
- Till uses `found-booking-dialog.ts`, `till-manager-pin.ts`, `pay-invoice-line.ts`,
  `pay-device-sheet.ts`, `pay-equipment.ts`, `card-waiting.ts` and `paid-screen.ts`. Dashboard
  uses `booking-payment-dialog.ts` and `booking-payment-actions.ts`. Share `booking-payment-line.ts`
  with Find a customer, `list-refusal-actions.ts`, `money-format.ts`, `date-time.ts` and the
  `wt-*` dialog/modal, segmented-control, price-input, invoice-recipient-fields, combobox,
  button, form-actions, row-actions and icon (P’s card and menu-retry).
- Allow three hours per PR. Run named cases failing then passing, one run at a time with
  `--maxWorkers=2`. Translate screens and guides in every language, update both shared guides,
  include `Design rule change:` and request landing by section after finish-branch and P’s
  phone and wide review in both themes, including Galician. Estimates exclude generated
  migrations, epoch metadata and guide translations.

</details>

## PR 1 · Take €100 on the till and issue the receipt

- [ ] **Server now, against 1a** (estimate 450–650 product lines and 300–480 test lines,
  included in PR 1 below). Build the reservation, reader charge, issue, recovery, daily
  comparison, handover and refund eligibility below with their server and package tests.
  Keep Deposit or Advance payment on the booking. Issue a receipt or full invoice only
  once the reader charge is confirmed.
- [ ] **After lane L’s 1b lands**, connect the check before each refund and run the
  `look-before-refund.test.ts` cases below. A refund already made must never be sent again.
- [ ] **Screens and browser tests wait for the owner** to review DRAW-J-A2178-2 alongside
  A2591 frames 05, 10–13 and 20–23. These replace the extra payment step in A2178.
  In **Find a bill**, offer **Take card payment…** for a Booked reservation with a reader.
  Require Manage bookings or a manager’s PIN. Open the ordinary bill payment window
  without a second purpose choice or a tip.
- [ ] While the answer is missing, show **Check again** on the booking and seated bill.
  Hide and block Take and Record. Block Cancel and No-show. Allow Seat and Edit.
  A decline releases the payment and keeps the draft.
- [ ] With €10.00 paid on a €6.00 meal, show the ordinary **Refund** and **Keep as tip**
  for €4.00. Either leaves the bill open, just as an exact €10.00 payment does on a €10.00
  meal. Staff close it. After final deduction hide the booking’s separate refund.

<details><summary>PR 1 · Charge, issue, recover and check the bill</summary>

**Before asking the reader** (L §2.4). Check profile, zone, permission, booking status, reader,
account, confirmed clock, fiscal eligibility, amount, customer and print/email choice. Reject
€3,500 without a customer before any send. In one transaction check Booked again and
reserve the attempt by submission. Save the booking date and party size, purpose, requested amount,
operator, source, device, collecting box, reader, recipient and delivery choice. Print that original
booking date even if staff move the booking. Keep Record’s manual date and status checks.

**One charge** (L §2.6). Require exactly one of `payments.working_order_id` and `booking_id`.
Validate the plain booking ID through the optional bookings module. Keep ownership fixed in the
triggers. Commit the attempt before sending. Stripe’s `client.ts:85–86` keys bill requests by bill.
Give each booking attempt its own key, stable for retries. Two €50 deposits on one booking need two
keys. A repeat with different details is refused.

**One document** (L §§2.2–2.4). The live reply, Check again, manager decision and restart finish
the same attempt. Save the charge even if the box starts waiting for its clock. Resume issuance
once time is confirmed, without repeating entry checks. The serving box issues in its own series.
Keep the collecting box, operator and device or Dashboard origin for attribution only. In one
transaction issue the document and link the booking, card payment and sale, even after seating
or completion. A retry returns that document.
€9 captured on a €10 request means a €9 document and refundable payment. Queue delivery once.
If the printer disappears, issue and list the document as undelivered.

| Date | Source and check |
| --- | --- |
| Operation and dine-in VAT rate | Use `cardSaleMoment` in `sale-day.ts` in venue time. A late check’s `settled_at` can be the check time. Cap a future provider time at the box’s confirmed time, including across midnight. |
| Receipt or invoice | Use the confirmation day on the serving box’s confirmed clock. |
| Daily takings | Set `tenders.settled_at` from `reportedAt` in `sale-day.ts:48` for `cash-up.ts`. Count it on the paying business day while open, otherwise on the confirmation day. |

**Recovery and checks** (L §§2.3, 2.6). Extend the daily comparison and Check card payments to
include booking charges with no order. Check both `store.ts` and SumUp’s `reconciler.ts`, keeping
hosted-order recovery separate. Follow booking IDs through holds, amount differences, reader audit,
device deletion, old-box exports, customer search, personal data including the saved customer,
and receipt replay. Name the booking in alerts and distinguish its attempt in `incidents_open_dedup`
and `recordIncidentOnce`, preserving A2396’s separate alerts per found refund.

Carry the charge reference with returned receipts in `handover-return.ts`. In
`taken-over-correction.ts` match by provider and booking charge across boxes. If both issued the
same deposit, raise #7480’s `bill.corrected_twice` alert once. Leave the decision to staff.

**Refunds from the first charge** (L §2.1 and §3). Keep the original card payment and identify a
booking deduction through `bill_advances` and its `booking_advance` bill payment. Check that link
where `tender-refund-balance.ts:247`, `give-back-read.ts:412,442`, `give-back-plan.ts:419` and
`bill-refunds.ts:510` decide which ways are available and validate the payment. Keep the ordinary
receipt refund available while eligible. PR 2 adds the Dashboard shortcuts. On the paid bill
suppress the offer on both the booking receipt and bill and keep the server refusal.

Extend 1a’s daily check to a booking payment with a sale but no bill. Extend 1b’s check
before a refund to the same payment once 1b lands. Use the provider’s name in shared wording. Count a refund
made in its app once against the correct payment, including before take-off. A daily find raises
its alert and files nothing. If the press finds the exact return, correct once with no send or
drawer movement. For a different return refresh the balance. Preserve the provider’s operation
time and the day Waitron learned of it for reporting.

**Checks to add**

- `till-booking-api.test.ts`, profile and zone suites, `found-booking-dialog.test.ts` —
  refusals before collection send nothing. Check reader selection in Hardware, a refused Stop,
  the draft after a decline and the card and document after success.
- `store.card-and-replay.test.ts`, both providers’ `provider.test.ts` — exclusive owner, competing
  starts, changed submission, retry and two equal deposits. Rebuild changed starting migrations.
- `bill-payments-loop.test.ts`, `booking-advance.test.ts`, `sale-day.test.ts` — race reply,
  check and restart after Edit, Seat or completion. Check the three dates across midnight,
  including a fast provider clock. In `bill-payments.cash-up.test.ts` leave the finished report
  unchanged. Cover amount mismatch, printer loss and a clock wait between send and answer.
  Expect one linked document and delivery attempt on recovery, none on decline.
- `booking-payments-pay.test.ts`, `bookings-screen.payments.test.ts` — amber pending line,
  `pendingRows` with Check again and no Take off, blocked actions explain `bill_pay.earlier_pending`.
- `give-back-advances.test.ts` — no card offer after final deduction, stale press refused,
  unrelated bill card still eligible. Lane C covers the ordinary bill staying open at zero.
- `reconcile.test.ts`, SumUp’s `reconciler.test.ts`, `found-refunds.test.ts`, `look-before-refund.test.ts`
  — one booking and one bill in the check, provider-app returns whole and in part, no double count
  or second payout. `personal-data.test.ts` covers the saved recipient.
- `payments-api.stuck.test.ts`, `payments-screen.bill-recovery.test.ts`, `incidents.test.ts` —
  two bookings get two alerts, repeated checks add none. Cover the hour boundary, missing evidence
  after restore, manager versus restart and retrying issuance without another charge.
  `old-box-sold.test.ts` — two €20 receipts for one charge raise one alert, two distinct charges
  on the same booking raise none.

```
Land-check:
product: 640-940
tests: 430-700
files:
- docs/superpowers/plans/2026-12-26-j-a2178-booking-card.md
- docs/compliance/asesor-questions.md
- packages/db/src/schema/incidents.ts
- packages/db/src/schema/incidents.test.ts
- packages/db/drizzle/0000_baseline.sql
- packages/db/drizzle/meta/*.json
- packages/core/src/incidents.ts
- packages/core/src/incidents.test.ts
- packages/fiscal-verifactu/src/handover-return*.ts
- packages/payments/src/schema/payments.ts
- packages/payments/src/provider.ts
- packages/payments/src/store.ts
- packages/payments/src/store.card-and-replay.test.ts
- packages/payments/src/resolutions.ts
- packages/payments/src/reconcile.ts
- packages/payments/src/reconcile.test.ts
- packages/payments/src/simulator.ts
- packages/payments/src/personal-data*.ts
- packages/payments/src/held-alert.ts
- packages/payments/src/held-alert.test.ts
- packages/payments/src/capture-mismatch.ts
- packages/payments/src/capture-mismatch.test.ts
- packages/payments/src/holds.ts
- packages/payments/src/holds.test.ts
- packages/payments/triggers/payments.sql
- packages/payments/drizzle/0000_baseline.sql
- packages/payments/drizzle/meta/*.json
- packages/payments-stripe/src/client.ts
- packages/payments-stripe/src/provider*.ts
- packages/payments-sumup/src/provider*.ts
- packages/payments-sumup/src/reconciler.ts
- packages/payments-sumup/src/reconciler.test.ts
- scripts/migration-baseline-epoch.json
- packages/module/src/booking-seats.ts
- packages/bookings/src/schema/bookings.ts
- packages/bookings/src/schema/booking-advances*.ts
- packages/bookings/src/personal-data.ts
- packages/bookings/src/personal-data.test.ts
- packages/bookings/drizzle/0000_baseline.sql
- packages/bookings/drizzle/meta/*.json
- packages/bookings/src/bookings.ts
- packages/bookings/src/bookings.test.ts
- packages/bookings/src/customer-bookings.ts
- packages/bookings/src/payments-seat*.ts
- packages/bookings/src/routes*.ts
- packages/bookings/src/dashboard/booking-actions*.ts
- packages/bookings/src/dashboard/booking-payment-actions*.ts
- packages/bookings/src/dashboard/booking-payment-row.ts
- packages/bookings/src/dashboard/bookings-screen.ts
- packages/bookings/src/dashboard/bookings-screen.payments.test.ts
- packages/bookings/src/dashboard/customer-bookings-view*.ts
- packages/bookings/src/dashboard/client.ts
- packages/bookings/src/dashboard/strings.ts
- apps/server/src/booking-reader*.ts
- apps/server/src/booking-advance.ts
- apps/server/src/booking-advance.test.ts
- apps/server/src/booking-advance-outcome*.ts
- apps/server/src/booking-advance-waiting*.ts
- apps/server/src/booking-advance-take-off*.ts
- apps/server/src/booking-advance-left.ts
- apps/server/src/booking-payment-delivery*.ts
- apps/server/src/till-booking-api*.ts
- apps/server/src/till-api.profile-actions.test.ts
- apps/server/src/till-api.profile-zones.test.ts
- apps/server/src/till-sale.ts
- apps/server/src/sale-day.test.ts
- apps/server/src/bill-payments.cash-up.test.ts
- apps/server/src/tender-refund-balance.ts
- apps/server/src/tender-refund-balance.test.ts
- apps/server/src/give-back-read.ts
- apps/server/src/give-back-plan.ts
- apps/server/src/give-back-advances.test.ts
- apps/server/src/bill-refunds.ts
- apps/server/src/bill-payment-tenders.ts
- apps/server/src/invoice-correction-cash.ts
- apps/server/src/found-refunds*.ts
- apps/server/src/look-before-refund*.ts
- apps/server/src/reconcile-duty*.ts
- apps/server/src/paired-reader-audit.ts
- apps/server/src/payments-held-routes.ts
- apps/server/src/payments-api.held.test.ts
- apps/server/src/personal-data-order-actions.ts
- apps/server/src/personal-data-order-actions.test.ts
- apps/server/src/device-delete.ts
- apps/server/src/old-box-data-since.ts
- apps/server/src/old-box-data-since.test.ts
- apps/server/src/customer-search-sources.ts
- apps/server/src/taken-over-correction.ts
- apps/server/src/old-box-sold.test.ts
- apps/server/src/errors.ts
- apps/dashboard/src/i18n/alert-messages.ts
- apps/server/src/bill-reader-payment.ts
- apps/server/src/bill-payments-loop*.ts
- apps/server/src/bill-balance*.ts
- apps/server/src/bill-refund-alerts.ts
- apps/server/src/payments-resolution-routes.ts
- apps/server/src/payments-api.stuck.test.ts
- apps/dashboard/src/api/payments-api.ts
- apps/dashboard/src/screens/payments-screen.ts
- apps/dashboard/src/screens/payments-screen.bill-recovery.test.ts
- apps/till/src/api/find-bill-api.ts
- apps/till/src/api/find-bill-types.ts
- apps/till/src/api/payments-api.ts
- apps/till/src/widgets/found-booking-dialog*.ts
- apps/till/src/widgets/booking-card*.ts
- apps/till/src/widgets/bill-payments-list*.ts
- apps/till/src/widgets/booking-payments-pay*.ts
- apps/till/src/widgets/paid-screen*.ts
- apps/till/src/i18n/strings/find-bill*.ts
- packages/ui/src/booking-payment-line*.ts
- packages/ui/src/i18n/booking-payment-strings.ts
- apps/server/src/guide/*/table-service.md
- apps/server/src/guide/*/modules.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
```

</details>

## PR 2 · Refund to the original card from Dashboard

- [ ] **Cancel** and **No-show** offer Keep or Refund. Refund and a payment’s **Refund…** open
  the standard window. Require Manage bookings and Issue corrective receipts and invoices.
  Offer the eligible original card first, then the drawer or Outside Waitron. For several payments,
  refund each card separately. The combined total offers only the drawer or Outside Waitron.
- [ ] On success, mark the payment given back and finish Cancel or No-show. An immediate refusal
  keeps the window open and booking unchanged. On Cancel or No-show, free the table immediately
  if the refund has no answer.
  A late refusal restores **Refund…** and **Keep** without reopening the booking.
  A payment’s own **Refund…** leaves the booking status alone.

<details><summary>PR 2 · Reuse the receipt’s Refund and check late answers</summary>

**One refund path** (L §3, cases A, B, L, M and Q). Use A2402’s Dashboard fields and drawer
accounting. Share `cardFields` through dashboard-kit if still app-only. Pass the waiting receipt to
the ordinary Refund flow. It owns the balance check, reservation, send, recovery, correction and
delivery. An open correction already blocks Keep, take-off and duplicate sends. Store no separate
closing choice. After immediate success, file, queue delivery and mark the payment before closing
the booking. For an unanswered refund, show **No answer yet** and **Check again** on the payment.
Only the correction and payment mark wait for confirmation.

Extend `fileCorrectionIn` and `recordGivenBackOnBill` to record `given_back` once for a waiting
booking payment when the correction returns the last of it, including via the ordinary receipt
and late recovery. Keep the history for payments already on bills. After a definitive refusal
discard the refund’s empty correction through the existing close logic only if nothing moved
and nothing is pending. Keep fiscal clock and approval checks.

**Dashboard recovery** (L §2.5). Wait for A2546’s fix on main before PR 2. Verify
that `invoice-correction-alerts.ts` restores a validated Dashboard origin with a null
device for automatic filing. Keep `request-config.ts:24`’s device-only check for till calls.
Do not invent a till or substitute the person who checked.

- `booking-payment-actions.refund.test.ts`, `bookings-screen.payments.test.ts` — both rights,
  provider refusal with other choices intact, separate cards even with matching last four,
  mixed payments, combined total and a payment’s own Refund… leaving status unchanged.
- `booking-advance-outcome.test.ts`, `booking-advance-give-back.test.ts` — reject a stale amount,
  unrelated charge or combined card request. A €10 refund gives one −€10 correction, delivery
  and mark. Cover a waiting payment and one on an open bill. After an ordinary €4 partial refund,
  only €6 remains for Keep, Refund or take-off.
- `tender-refund-recovery.test.ts`, `invoice-correction-alerts.test.ts` — open on Dashboard,
  lose the answer and check twice. One send, table free, no early filing. While waiting, refuse
  Keep, take-off and a fresh Cancel that omits the payment. Late success files and
  delivers once under Dashboard without `origin.invalid`. A failed filing retries without another
  refund. Late refusal files nothing, releases Keep and Refund… and leaves the table free.
  Check the hour alert and a return found at the provider with zero sends.

```
Land-check:
product: 150-260
tests: 150-260
files:
- packages/module/src/booking-seats.ts
- packages/bookings/src/bookings.ts
- packages/bookings/src/bookings.test.ts
- packages/bookings/src/customer-bookings.ts
- packages/bookings/src/payments-seat*.ts
- packages/bookings/src/routes*.ts
- packages/bookings/src/dashboard/booking-actions*.ts
- packages/bookings/src/dashboard/booking-payment-actions*.ts
- packages/bookings/src/dashboard/booking-payment-row.ts
- packages/bookings/src/dashboard/bookings-screen.ts
- packages/bookings/src/dashboard/bookings-screen.payments.test.ts
- packages/bookings/src/dashboard/customer-bookings-view*.ts
- packages/bookings/src/dashboard/client.ts
- packages/bookings/src/dashboard/strings.ts
- apps/server/src/booking-advance-outcome*.ts
- apps/server/src/booking-advance-waiting*.ts
- apps/server/src/booking-advance-give-back.test.ts
- apps/server/src/bill-refund-alerts.ts
- apps/server/src/invoice-corrections.ts
- apps/server/src/invoice-correction-alerts.test.ts
- apps/server/src/tender-refund-recovery*.ts
- apps/server/src/tender-refund-completion.ts
- packages/dashboard-kit/src/refund-fields*.ts
- apps/dashboard/src/widgets/order-money*.ts
- packages/ui/src/booking-payment-line*.ts
- packages/ui/src/i18n/booking-payment-strings.ts
- apps/server/src/guide/*/table-service.md
- apps/server/src/guide/*/modules.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
```

</details>

## PR 3 · Take the same payment in Dashboard

- [ ] Put **Take card payment…** before **Record a payment received…**. Require Manage bookings.
  Replace Received on with this browser’s last eligible reader, otherwise select a sole reader
  or ask. Hide Take without a reader. Share PR 1’s waiting and Paid screens.

<details><summary>PR 3 · Reader assignment and checks</summary>

Save the operator, `source=dashboard`, null device ID and collecting box. Only for this booking
route, allow collection on an eligible connected reader without taking its assignment. Check
and reserve it atomically against till and Dashboard starts. Share waiting and Paid through
`booking-card-result`. Remove A2178 from the backlog on completion.

- `booking-payment-dialog.test.ts` — keep the booking’s purpose, reader defaults (`wt-combobox`,
  `search="auto"`, `preserve-order`), permission, decline and Done back to list.
- `routes.test.ts`, payments `store.test.ts` — check operator, account and active payments in
  the reservation transaction. A competing till keeps its assignment and only one charge starts.

```
Land-check:
product: 180-320
tests: 110-210
files:
- packages/bookings/src/routes*.ts
- packages/bookings/src/dashboard/booking-actions*.ts
- packages/bookings/src/dashboard/booking-payment-dialog*.ts
- packages/bookings/src/dashboard/bookings-screen.ts
- packages/bookings/src/dashboard/bookings-screen.payments.test.ts
- packages/bookings/src/dashboard/client.ts
- packages/bookings/src/dashboard/strings.ts
- packages/payments/src/device-readers*.ts
- packages/payments/src/store.ts
- packages/payments/src/store.test.ts
- packages/payments/src/provider.ts
- packages/module/src/booking-seats.ts
- apps/server/src/booking-reader*.ts
- apps/server/src/payments-reader-check-routes.ts
- apps/till/src/widgets/card-waiting*.ts
- apps/till/src/widgets/paid-screen*.ts
- packages/ui/src/booking-card-result*.ts
- packages/ui/src/i18n/booking-payment-strings.ts
- packages/ui/src/components/wt-icon*.ts
- apps/server/src/guide/*/modules.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- docs/backlog.md
```

</details>

## Limits

Managers get an alert after an hour without a charge or refund answer, and immediately on late
refusal or failed filing. **Check again** never resends. Managers resolve uncertain charges in
**Check card payments**.

<details><summary>Late payments, emergency switches and the adviser’s list</summary>

- **Year end.** Paid 31 December and confirmed 1 January means December’s operation date
  and VAT rate, a 1 January invoice and VAT in the next quarter. Include this A2458 example
  in `docs/compliance/asesor-questions.md` with PR 1.
- **Meal already paid.** If the guest paid the full €120 before the €100 charge was confirmed,
  issue the €100 document, leave the bill paid and alert staff that €100 awaits refund.
- **Switch before the answer.** If the copy missed the attempt entirely, staff could charge again.
  Surface the unmatched charge through the daily provider comparison used by A2396
  (`reconcile.ts:371–383`). A refund lookup alone cannot recover the missing booking link.
- **Several deposits.** Match the original charge by provider and reference. The last four digits
  are for display (`packages/payments/src/provider.ts:71–76`). Booking refund permissions apply
  on Dashboard. The waiter’s existing bill overpayment rules stay separate.

</details>
