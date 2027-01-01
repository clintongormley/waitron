# A1959 — Delete the server's unused payment-slip path and its always-false column

> 2027-01-01 (A2776). The November split maps and mover are retired. To replay a split, use the map and mover from the commit that added that map. Find it with `git log -1 --diff-filter=A -- scripts/<map>-split.json`.

Lane B, 2026-12-08. Branch `refactor/b-a1959-server-slip-path`. One pull request, three tasks, each
leaving the tree green.

## Outcome

Nothing a person sees changes. The server stops carrying a second way to print a payment slip that
no till reaches: the slip "asked for" in the payment request itself (`printCardSlip`). The Print
payment slip link (`POST /api/working-orders/:id/payment-slip`, `printReceivedPaymentSlip`) is the
one way a slip prints, and the reader's own-slip setting still stops it. `bill_payments.slip_wanted`
goes; a venue reset is needed (pre-live; no compatibility code).

## Why it is dead (receipts)

- No till sends `printCardSlip` since #3920 (`3e6eaf02b4`, 2026-11-21); A1956 (#5631) removed the
  till's handling of the failure answer, and `apps/till/src/api/client.test.ts:1659` pins that no
  request body carries it. `rg printCardSlip` finds only the server's parser, type, fingerprint and
  tests; only `POST /api/working-orders/:id/payments` parses it (Pay for items' `parseItemsPayment`
  never reads it). `slip_wanted` is written only by the insert at `bill-payments.ts:682-705`.
  2026-12-09, review: that till test was deleted, since the box now ignores the field.
- Probe (plan read, 2026-12-08): with `readerSlipWanted` and `enqueueRequestedPaymentSlip` forced to
  decline and `slipDue` finding nothing, 41 payment test files ran 1,453 tests; the 87 failures were
  all in the files listed below, none elsewhere.
- `withSettledSlip`'s second attempt runs only once the first attempt reached its slip step
  (`payment-slip-print.ts:95`), which a payment whose slip choice is off never reaches; with the
  choice always off, it re-throws the same error, so removing it changes no error or retry outcome.

## Test rule for every task

A case that only drives the removed path is deleted. A case that also asserts something the Print
payment slip link still does — the time in the venue's time zone, the printer's paper width and
resolution, which printer (including after the device switches printer), the sale's language, the
bytes a print-queue resend prints — is **rewritten to go through
`POST /api/working-orders/:id/payment-slip`**, unless a twin that already goes through the link
asserts the same thing (name the twin). Known ones: "prints the payment instant on the next date in
the venue's time zone" (`payment-slip-print.test.ts:121`), "lays the payment slip out for the device
printer's paper width and resolution" (`till-api.receipt.test.ts`); likely also "prints the next
payment slip on the printer the device switched to", "prints a requested payment slip on the
device's payment slip printer…", "a payment slip resent from the print queue prints the bytes it was
queued with". Each task's report lists every deleted case with why, and every rewritten case.

## Task 1a — the slip asked for at payment time

- `bill-payments-api.ts:180-182` stops parsing `printCardSlip`; `bill-payment-types.ts` drops
  `printCardSlip` and `slipPrintFailed`; `bill-payment-fingerprint.ts` drops `printCardSlip`;
  `packages/orders-sales/src/receipt-sale-types.ts:53` drops `slipPrintFailed` (no other writer).
- `payment-slip-print.ts`: delete `readerSlipWanted` and `enqueueRequestedPaymentSlip`;
  `bill-payments.ts` inserts no `slipWanted` value (the column keeps its default until Task 2) and
  makes no requested-slip call. `optional-document.ts` drops `enqueueRequestedPaymentSlip`.
- Tests that send the field: the probe's failures in `bill-payments.test.ts`,
  `till-api.receipt.test.ts`, `kitchen-language.boundaries.test.ts`, `bill-advances.test.ts`,
  `payment-slip-print.test.ts`, plus the passing cases that test the field itself ("refuses
  non-boolean slip choice …" ×3, "accepts a slip field on …" ×2, "prints nothing when no slip was
  asked for"). Tests that insert `slipWanted: true` rows directly stay for Task 1b.

## Task 1b — the slip after a reader payment settles

- `payment-slip-print.ts`: delete `CardSlipRequest`, `freezeWantedSlip`, `SettledSlipPrinter`,
  `withSettledSlip`, `slipDue`, `printSettledPaymentSlip`, and `printReceivedPaymentSlip`'s
  `if (payment.slipWanted) return;`.
- Unthread `print` and the frozen slip: `bill-reader-payment.ts` (incl.
  `ReaderBillPaymentDeps.settleCapturedReplay`, `BegunReaderPayment.slip`, the comment at `:343`),
  `bill-payments-api.ts:384` (`settleCapturedReplay`), `bill-payments-loop.ts`, `pay-for-items.ts`,
  `payments-api.ts` (`pinGated`), `payments-resolution-routes.ts`, `payments-held-routes.ts`,
  `payments-refunds-routes.ts`, `testing/bill-payment-fixture.ts:122`, and tests
  `placed-order-one-payment.test.ts:495`, `zone-bill-payment-boundaries.test.ts` (`noSlip`).
- `optional-document.ts`: with both payment-slip operations gone, delete the `PaymentSlip` type,
  `isPaymentSlip` and the `workingOrderId` variant.
- The "Payment not taken" slip is unreachable (the link prints only received payments): delete
  `notTaken` (`payment-slip-print.ts`, `payment-slip.ts`) and the `paymentNotTakenHeading` label
  (`packages/country/src/country.ts:151`, `packages/country-es/src/receipt-labels.ts`, the
  `spain.test.ts:347` pin, the `payment-slip.test.ts` case). Grep every country pack for the label.
- Tests: the probe's failures in `payments-api.stuck.test.ts`, `payment-slip-print.test.ts`,
  `payment-slip-print.disk-full.test.ts` (whole file goes if nothing else remains),
  `payment-slip-full-disk.e2e.test.ts` (its two reader cases, the 8 MiB slip mock, `oversized` and
  the settle helpers). The e2e file then holds only Pay for items cases: keep its name (the CI
  tmpfs mount and pins in `.github/workflows/ci.yml` and `scripts/ci-workflow.test.mjs` name it) and
  correct its header to say what it now tests.
  2026-12-09, review: the file was renamed `pay-for-items-full-disk.e2e.test.ts` (small-disk folder
  `pay-for-items`) instead of keeping its name.
- Docs: `docs/developers/testing-guide.md:1873-1885` drops the reader-slip sentences and the
  "8 MiB slip" claim; `docs/superpowers/specs/2026-10-22-a739-owner-payment-and-receipt-flow.md`
  gets a dated pointer line, not a rewrite; `scripts/payments-api-split.json` replaces
  `SettledSlipPrinter` signatures as #5273 did. Grep `docs/` and comments for `withSettledSlip`,
  `printCardSlip`, `slipPrintFailed`, "asked for a slip", "not taken".

## Task 2 — the column

- `packages/db/src/schema/bill-payments.ts`: drop `slipWanted`. Rebuild with
  `pnpm --filter @waitron/server migration-baseline rebuild --set core`; commit the four generated
  files it changes (`0000_baseline.sql`, `meta/0000_snapshot.json`, `meta/_journal.json`,
  `scripts/migration-baseline-epoch.json`), never hand-edited.
- `packages/db/triggers/core.sql:95` (`bill_payments_guard_update`): drop the `slip_wanted` line.
- Tests: delete the whole slip-choice case `packages/db/src/schema/bill-payments.test.ts:350-375`;
  the column-list pins `personal-data-actions.coverage.test.ts:187` and
  `seed.madrid-baseline.test.ts:1998` lose the column (PR "Changed test checks").
- Guards: `pnpm exec vitest run scripts/starting-migrations.test.ts scripts/schema-constraints.test.ts
  scripts/append-only-triggers.test.ts scripts/behavioural-triggers.test.ts
  scripts/classification-complete.test.ts scripts/two-file-foreign-keys.test.ts`;
  `pnpm --filter @waitron/fiscal-verifactu exec vitest run inmutabilidad` and
  `src/write-path.e2e.test.ts` unedited and passing.

## Checks

Each task: its changed test files, the 41 payment-related server test files, server/db/country
typechecks, lint and format on changed files, coverage of `apps/server` files it touched. Full
review wave in `/finish-branch` (payments and a migration), Codex run-it seat twice. The PR's first
line says a venue reset is needed.

## Not in scope

Any change to the Print payment slip link's behaviour, the reader's own-slip setting, or the slip's
layout.
