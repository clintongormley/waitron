# A2270 · When two boxes disagree about a payment

## Reuse search

- Main `3bbafdc7c1`. `rg 'return-clashes|acceptPermission|inspectReturnedPayments'` found `handover-summary.ts:116`, `handover-return.ts:251–325,457–518,693–727` and `return-clash-acceptance.ts:230–372`. Extend the read. Keep eligibility, signed decisions and retry unchanged.
- `rg 'returnOutstanding|alertButtons|signInInPlace'` found Servers, Alerts and Fiscal filing’s sign-in. Reuse all three. **Will not return** abandons the wait.

## What you compare after a switch

| Same receipt | Stopped box | New main box |
|---|---|---|
| Payment and tip | €22.00 cash including €2.00 tip | €20.00 by card |
| Marked paid separately | €20.00 at 14:05 | €20.00 at 14:09 |
| Same refund request | €5.00 returned | €4.00 returned |
| Refunds exceed €20.00 paid | €12.00 returned | Another €10.00 returned |
| Refunds exceed €3.00 tip | €2.00 returned | Another €2.00 returned |
| Same refund, opposite outcomes | €5.00 completed | €5.00 failed |

**The last row is ineligible on main.** Both sides’ refunds must be complete. #6812 (Lane F, `c73fda1aaf`) allows that failure for matching refund, payment and source box IDs. It also stores distinct excess refunds automatically and alerts separately. Leave both changes to F.

Matching facts, compatible additions and ordinary progress on a pending refund need no decision. Never offer acceptance for pending refunds, forwarded records or different originals.

## One decision per sale per batch

Keep the stopped box’s warning. On the main, **Manage boxes** (`node.manage`) gives you one ongoing alert, “The boxes disagree about a payment”, with **Go to Servers**. Reading and accepting require **Correct fiscal filing** (`fiscal.remedy`). Without it, show only administrator sign-in in place of details. Administrator has both permissions by default. Manager has neither.

In the stopped box’s row, replace the waiting and keep-on messages with **Review payment** and the receipt number for each difference. Open a compact comparison of both accounts for that receipt. Distinguish separate entries even with identical figures. Enter a **Reason** (nonblank, up to 500 characters), press **Accept difference** and confirm identity if asked.

Waitron signs the decision with your account ID, time and reason, and logs the action. No money moves. Nothing filed changes. After the last acceptance show “Restart terraza.local to send its records again.” Use the stopped box’s address here, e.g. “terraza.local”. On retry the main keeps its figures and skips that sale’s incoming payments, settlement and refunds only if the batch and both accounts still match the decision. Later batches can stop again.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) has no Servers or Alerts frame or spec. Use main (7 Dec), phone rows `2026-12-07-phone-rows/` right halves (7 Dec, no spec) and **Confirm it is you** (13 Dec, no frame).
- Draw at 390 and 1440 with shipped pieces. Lane P first, then owner. No screen before the owner’s yes. Stop if filing would change.

## Pieces used

- `servers-table.ts` waiting line, `alert-row.ts` and `alert-format.ts`, `dashboard-read-notice.ts`, `order-detail-dialog.ts` payment words, `formatMoney` (`money-format.ts`) and `formatRecentMinute` (`date-time.ts`).
- `wt-modal.ts`, `wt-textarea.ts`, `wt-form-actions.ts` and `wt-button.ts` for comparison, reason, refusal and action. `leave-controller.ts` for drafts, Dashboard Kit’s `contract.ts` and `fresh-sign-in-dialog.ts` for sign-in.

## One PR after approval

- [ ] `return-records.real.test.ts` first. Two sales, alert until both accepted. Share the verified GET `/management-api/return-clashes` read between the alert and a compact Servers view using `readInvoiceNumbers`. Omit raw evidence. Only current, eligible, unaccepted groups with outstanding payment rows for that sale prompt or alert.
- [ ] `servers-payment-clashes.test.ts` first. Check access, comparison, blank reason, stale refusal and restart. Retry POST `/management-api/return-clashes/:clashId/accept` with unchanged `actionKey` and reason. Refresh both views. Check drafts in `.unsaved.test.ts`. Rerun `return-records`, `handover-return`, `write-path.e2e`, `inmutabilidad` and `guide-content`. Update all five languages and both A1342 pointers.

Land-check:
product: 350-530
tests: 180-320
files:
- apps/server/src/return-clash-acceptance.ts
- apps/server/src/return-records.real.test.ts
- apps/server/src/boot.ts
- apps/server/src/guide/*/servers.md
- apps/dashboard/src/dashboard-app.ts
- apps/dashboard/src/api/servers-api.ts
- apps/dashboard/src/screens/servers-screen.ts
- apps/dashboard/src/screens/servers-table.ts
- apps/dashboard/src/screens/servers-payment-clashes*.ts
- apps/dashboard/src/widgets/order-detail-dialog.ts
- apps/dashboard/src/i18n/alert-messages.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/servers*.ts
- docs/backlog.md
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2026-12-22-k-a2270-payment-clashes.md
