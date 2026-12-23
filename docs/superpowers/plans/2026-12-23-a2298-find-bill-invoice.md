# A2298 · Pay a found bill with a full invoice

## Reuse search

- `git grep -nE 'openFoundPay|openBillPay|payInvoiceChoiceFor|payFullRecipient|setOrderInvoiceChoice' 4e3d845e9f -- apps/till/src` found #6890’s Pay. A found bill can open outside the Counter basket. Its row lacks the customer’s address and bill revision. Extend this path after A2289 PR 4.
- Reuse the single bill and zone check in `find-bill-api.ts`, and the customer and delivery fields in `parties.ts`. Leave Defer payment’s `close` alone. It requires separate permission and can be absent.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) · A1945 task 0, P0-window and P0-counter (9 Dec). A2229 One Pay (21 Dec, 23:31) replaces the old whole-only screens. Keep Back, full screen on phones and the right column on wide tills.
- Payment, till redesign §§7.1–7.11, `ah`, `ba–bd` (26 Nov), printer list §7.4, `o6` frames 1–3 (30 Nov). Use A2011-UI PR 3 task 4, `d1-pay-full-invoice-*` (owner, 22 Dec 08:52, lane E queue A2289).

## Pieces used

- Under `apps/till/src/widgets/`, keep `find-bill-dialog.ts` and `bill-pay-dialog.ts`, `quiet-pay.ts` for totals and buttons, `pay-refusal.ts` for errors, `pay-invoice-line.ts`, `invoice-details-screen.ts`, `pay-delivery.ts`, `pay-device-sheet.ts` and `paid-screen.ts`.
- Keep `packages/ui/src/components/wt-invoice-recipient-fields.ts` and `wt-delivery-choice.ts` for company details, Print and Email. No new layout, format or words on screen.

## One pull request · three hours

From **Find a bill → Pay → Whole bill**, choose **Full invoice instead**, save or change the customer and choose Print or Email before taking payment, even on a phone without the Counter. Keep **Receipt instead** where allowed. Leave issued receipts, splits, card recovery and how invoices are issued unchanged.

- [ ] **Box.** Only for `GET /api/bills/:workingOrderId?pay=true`, require `payment.take`, `take-orders` and matching device proof through `requireSession`, plus any cash or card action from `PAYMENT_ACTIONS`. In the same transaction as `checkZones` and `readFindBill`, return `payInvoice` only for that placed Counter order (no party, no sale, money owed). Select its revision alongside `INVOICE_CHOICE_SELECT`. Send the type and, for a full invoice, `storedBillRecipient` including address and country, and any saved `billInvoiceDelivery`. Leave lists and ordinary reads unchanged.
- [ ] **Till.** Ask only as Pay opens or refreshes for an eligible bill and user. Keep the answer in `found.invoice`. Ignore replies for another bill, Pay or sign-in. Let `payInvoiceChoiceFor` and `payFullRecipient` use it instead of the Counter basket. Save customer, printer, delivery and receipt changes through `setOrderInvoiceChoice` with the found id, revision and `foundBillEdit`. Refresh that Pay after a save, lost answer or `invoice.choice_changed`, even while busy. Refresh the preview and send the displayed customer’s identity as `shownInvoice`. A refused save keeps the input and stops the charge.
- [ ] **Tests first.** See each new case fail, then pass. In `find-bill-api.test.ts` check the exact reply without Defer permission and absence on lists, ordinary reads, held and issued bills. Cover missing rights, wrong device and wrong zone in the profile suites. Check the Pay URL in `find-bill-client.test.ts`. In `till-app-find-bill-pay.test.ts` use `placedCounter` beside another basket. Check no early read, adding a customer, saved address and email, switching to Print before preview, one payment for the right customer, Receipt instead, stale revision with no charge and Back during the read.
- [ ] **Landing.** Update all five guides. Both A2011 entries in #6890 say to make the receipt a full invoice after payment. Replace that advice in this PR. Check phone, sideways and wide in both themes. After lane P passes, file the landing request for the owner.

```
Land-check:
product: 150-255
tests: 200-350
files:
- apps/server/src/device-session.ts
- apps/server/src/find-bill-api.ts
- apps/server/src/find-bill-api.test.ts
- apps/server/src/till-api.profile-actions.test.ts
- apps/server/src/till-api.profile-zones.test.ts
- apps/till/src/api/find-bill-api.ts
- apps/till/src/api/find-bill-client.test.ts
- apps/till/src/screens/found-bill-refresh.ts
- apps/till/src/screens/till-invoice-recipient.ts
- apps/till/src/state/bill-payment-checks.ts
- apps/till/src/state/pay-invoice-choice.ts
- apps/till/src/state/pay-invoice-printer.ts
- apps/till/src/state/table-pay-quote.ts
- apps/till/src/till-app.ts
- apps/till/src/till-app-find-bill-pay.test.ts
- apps/server/src/guide/ca/table-service.md
- apps/server/src/guide/ca-ES-valencia/table-service.md
- apps/server/src/guide/en/table-service.md
- apps/server/src/guide/es/table-service.md
- apps/server/src/guide/gl/table-service.md
- docs/backlog.md
- docs/backlog/fiscal.md
- docs/superpowers/plans/2026-12-23-a2298-find-bill-invoice.md
```
