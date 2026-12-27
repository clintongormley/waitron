# A2493 · Explain a collection cancellation above the corrective receipt

## Reuse search

[§5](../specs/2026-12-22-online-ordering-design.md#5-collection) covers the refund and correction. Lane G’s `feat/g-a2280-settings` at `db65bd9ea8` shows payment status. Neither supplies the email wording.

**Current design.** Lane F’s reproduction for `queue.md` A2493 at `57d41555fb` used `startServer`, `guestOrderHost` and guest HTTPS. Order 1 returned 200 on cancellation. After a simulated completed SumUp refund of 1,550 cents, local SMTP delivered “Factura rectificativa R/1” and “Total −15,50 €” alone (`receipts/a2493/1.eml`). English was unavailable for Spanish receipts, so `createCollectionOrder` found no match and `saleLanguageFor` used this venue’s Spanish. The correction inherits that language (`record-correction.ts:572`). Keep it.

**Pieces used.** [Emails](../../../DESIGN.md#emails), [Money](../../../DESIGN.md#money), `invoiceMail`, `composeInvoiceEmail` and `renderEmail`.

1. In the existing mail read, follow `delivery.saleId` → `invoiceCorrections.correctiveSaleId` → original customer sale → working order and cancelled collection. Match the guest address. Follow that correction’s `invoiceCorrectionRefunds.tenderRefundId` to the original sale’s refunds. Identify the cancellation by the refund reserved at `cancelledAt` (`closed-bill-money.ts:448`). Require completed SumUp card refunds whose applied cents equal the magnitude of the negative receipt total. Omit the opening for cash or mixed repayments. Pass only the order number.
2. Add an optional opening after the sender in plain text and HTML. Lane P supplies the title “Your order 42 was cancelled.” and sentence “€15.50 goes back to your card.” in every language. Format the positive magnitude of `receiptFacts.total` in its locale. Keep the subject, receipt heading, negative total, PDF and single delivery. Cloud renders separate invoice facts (`cloud-email.ts:438`). Flag the missing cancellation field to the watcher. This change covers the venue’s own mail server.

**Checks.** Run one file at a time with `--maxWorkers=2`, first failing then passing. `collection-view.test.ts` “explains only the cancellation’s completed card refund” covers replay, earlier partial correction, pending, declined then cash, and another recipient. `invoice-email.test.ts` “puts the positive refund above the unchanged correction” checks both formats and Spanish for the demo. Repeat the server capture for P’s picture check and owner viewing before collection is enabled.

```
Land-check:
product: 45-110
tests: 40-110
files:
- apps/server/src/invoice-mail.ts
- apps/server/src/invoice-email.ts
- apps/server/src/i18n/invoice-email-message.ts
- apps/server/src/collection-view.test.ts
- apps/server/src/invoice-email.test.ts
- packages/ui-core/src/email.ts
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- docs/superpowers/plans/2026-12-27-f-a2493-cancellation-email.md
```
