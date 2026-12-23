# A2298 · Pay a found bill with a full invoice

## Reuse search

- `git grep -nE 'openFoundPay|openBillPay|payInvoiceChoiceFor|payFullRecipient|setOrderInvoiceChoice' 4e3d845e9f -- apps/till/src` found #6890’s Pay. A found bill can open outside the Counter basket. Its row lacks the customer’s address and bill revision. Build locally against A2289 PR 4.
- Reuse `retrievePlacedOrder` for the address, revision and delivery choice. The existing session and zone checks match the table read. Leave the server and Defer payment unchanged.
- Lane E queue A2289 records the owner’s “Yes, build them (Recommended)” for d1 on 22 Dec at 08:52.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) · A1945 task 0, P0-window and P0-counter (9 Dec). A2229 One Pay (21 Dec, 23:31) replaces the old whole-only screens. Keep Back, full screen on phones and the right column on wide tills.
- Payment, till redesign §§7.1–7.11, `ah`, `ba–bd` (26 Nov), printer list §7.4, `o6` frames 1–3 (30 Nov). Use A2011-UI PR 3 task 4, `d1-pay-full-invoice-*` (owner, 22 Dec 08:52, lane E queue A2289).

## Pieces used

- Under `apps/till/src/widgets/`, keep `find-bill-dialog.ts` and `bill-pay-dialog.ts`, `quiet-pay.ts` for totals and buttons, `pay-refusal.ts` for errors, `pay-invoice-line.ts`, `invoice-details-screen.ts`, `pay-delivery.ts`, `pay-device-sheet.ts` and `paid-screen.ts`.
- Keep `packages/ui/src/components/wt-invoice-recipient-fields.ts` and `wt-delivery-choice.ts` for company details, Print and Email. No new layout, format or words on screen.

## One pull request · three hours

From **Find a bill → Pay → Whole bill**, choose **Full invoice instead**, save or change the customer and choose Print or Email before taking payment, even on a phone without the Counter. Keep **Receipt instead** where allowed. Leave issued receipts, splits, card recovery and how invoices are issued unchanged.

- [ ] **Till.** Call `retrievePlacedOrder` on opening Pay for a placed, unpaid, unissued Counter bill without a table and on each invoice refresh. Require `payment.take`, a cash or card action and `take-orders`. If it fails keep ordinary Pay available. Keep `found.payInvoice` separate from the ordinary row. Use `startRead()` and check Pay, bill and sign-in so only the newest answer applies. Use it in `payInvoiceChoiceFor` and `payFullRecipient`, leaving the basket alone. Save through `setOrderInvoiceChoice` with found id, revision and `foundBillEdit`. A refusal keeps input and stops payment.
- [ ] **Charge.** Use one placed answer for the display, saved revision and `shownInvoice`. After a save, lost answer or `invoice.choice_changed`, refresh when idle before allowing a new charge. Both `refreshCollection` and `rereadFoundInvoice` must refresh the preview and the observation that supplies `FoundBillPay` with `shownInvoice` and `expectedEdit`. Never alter a payment already sent or its retry.
- [ ] **Tests first.** See each new case fail, then pass. In `till-app-find-bill-pay.test.ts` use `placedCounter` beside another basket. Check no read before Pay or without payment or order rights, ordinary Pay after a failed read, adding a customer, saved address and email, switching to Print before preview, one payment for the right customer, Receipt instead, no Receipt instead after part payment, stale revision with no charge, newest read winning and Back during the read.
- [ ] **Landing.** Update all five guides. Both A2011 entries in #6890 say to make the receipt a full invoice after payment. Keep that advice for issued bills and tills without order rights. Include parked unsent Counter orders on phones only if a few lines suffice. Otherwise name that gap in both entries. Check phone, sideways and wide in both themes. After lane P passes, file the landing request for the owner.

```
Land-check:
product: 90-180
tests: 130-450
files:
- apps/till/src/screens/found-bill-refresh.ts
- apps/till/src/screens/found-bill-opening.ts
- apps/till/src/screens/invoice-details-view.ts
- apps/till/src/state/found-bill-pay.ts
- apps/till/src/state/held-invoice.ts
- apps/till/src/screens/till-invoice-recipient.ts
- apps/till/src/state/bill-payment-checks.ts
- apps/till/src/state/pay-invoice-choice.ts
- apps/till/src/state/pay-invoice-printer.ts
- apps/till/src/state/table-pay-quote.ts
- apps/till/src/till-app.ts
- apps/till/src/till-pay-views.ts
- apps/till/src/widgets/find-bill-dialog.ts
- apps/till/src/widgets/invoice-details-screen.ts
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
