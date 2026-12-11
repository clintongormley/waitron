# A2002 · Demo card reader

On a demo or preparation box, staff choose what the demo reader does when Pay is ready to send. Staff can practise pairing physical readers. A later preparation-only check verifies a real charge and its refund. Source: the owner's 11 December 12:07 decision, Part 2 items 1–5, in `desk/answered/20261211-1125-g-cloud-preproduction-venues.md`.

## Current design

- Till: `2026-11-26-till-handheld-redesign` frame `k` 3, spec §7.6 and §7.11, approved 26 November. The presented bill follows `2026-12-08-collection-reader` frames `C3-at-reader` and `C4-paid`, approved 9 December. The 11 December decision places the choices at the reader step and supersedes the result controls in the older Pay form. Take that reader layout to Lane P and the owner for the new choice drawing before UI work. Show phone and wide, light and dark, English and Spanish before landing.
- Dashboard: `2026-12-04-a1854-card-readers` frames `r10`–`r13`, spec Parts 4 and 5, approved 4 December. The 11 December decision removes the test-account switch shown in `r14` (spec decision 10). Take the later test action, result and updated simulation banner for a separate drawing before UI work.

## Pieces used

- Till: reader-step placement in `apps/till/src/widgets/card-waiting.ts`, `sideways-foot.ts` for sideways controls, and `wt-full-screen-panel`, `wt-top-bar`, `wt-foot-button-bar` and `wt-button` from `packages/ui/src/components/`. The amount uses `packages/shared/src/money-format.ts`. Reuse the outcome and refusal views.
- Dashboard: `apps/dashboard/src/widgets/reader-details-dialog.ts`, existing provider dialogs, `packages/ui/src/components/wt-form-actions.ts` and `wt-button.ts`, including `formMessage`. Use the shared money formatter for the check.

## First PR · Choose at the demo reader

- Make both modes use `card-simulator.ts` through `till-card-collector.ts`. Use `till-setup.ts`'s existing simulator signal. Remove `testProviders` from payments settings, defaults and `payments-provider-settings-routes.ts`, and remove its Dashboard panel. Remove the old key from the settings reader. Pre-production boxes with an existing saved key need a reset, as cleared by the watcher at 14:58. `git grep testProviders` found no engineering script that enables it. Update the server README and English and Spanish Modules guides that describe it.
- Share one choice view across `tender-pay-card.ts`, `bill-pay-dialog.ts` and `presented-pay-dialog.ts`. Follow their send paths through `tender-pay.ts`, `presented-tender.ts`, `till-app.ts`, `bill-payment.ts` and `pay-for-items.ts`, using the existing request field. Remove the result choice inside `tender-pay-card.ts` and `bill-pay-dialog.ts` and its draft field in `bill-pay-draft.ts` and `tender-pay.ts`. Ask at the reader for each new attempt. Approve, Decline and No answer send `captured`, `declined` and `attempting`. Cancel payment leaves the attempt unsent. An unanswered request is replayed with its original choice.
- Browser tests first for Counter, Table Order parts and a presented bill. Check that Cancel payment leaves the amount and sends nothing, and that each choice reaches the existing request. Server tests in `boot-card-provider.test.ts`, `payments-api.test.ts` and `bill-payments.card.test.ts` cover Prepare boot, tips settings and an assigned real reader that receives no order request. Use real mode as the control. Keep the receipt and fiscal paths outside the change. Estimate 250–350 product lines and 180–260 test lines.

- Claude reviewed the plan and the watcher cleared this first PR with changes on 11 December at 13:25. The owner cleared the revised drawing at 14:18 with “Same screen, with the real reader's ‘Cancel payment’ link in place of Back.”
- Design rule change: Payment shows the demo reader step at the point where a connected reader would receive the attempt.
- Design rule change: Card readers drops frame r14's provider test-account switch (owner, 11 December).

## After the first PR

- Qualify existing NFC, QR, list and provider pairing flows before changing them. Both providers document physical hardware in their test environments. Fix only a demonstrated Waitron gap. [Stripe physical-reader testing](https://support.stripe.com/questions/test-your-terminal-integration?locale=en-GB) · [SumUp sandbox pairing](https://developer.sumup.com/terminal-payments/testing/)
- Plan the preparation-only check before adding live credentials. `packages/payments/src/provider.ts` requires an order and holding device for `collect`, and reconciliation reads those payment rows. Propose a separate order-free check record with its provider references, using the existing checkout and refund calls. Qualify charge lookup after silence, refund recovery after restart and what happens if a reader is busy. Keep account-wide reconciliation away from a preparation box's live credentials. Set the fixed amount and settle this narrow provider context with the watcher before a build. The Dashboard result must show charge and refund separately and warn of a possible fee. Estimate after the provider qualification.
