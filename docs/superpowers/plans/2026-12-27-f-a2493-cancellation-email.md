# A2493 · Explain a collection cancellation above the corrective receipt

## Reuse search

[§5](../specs/2026-12-22-online-ordering-design.md#5-collection) covers the refund and correction. Lane G’s `feat/g-a2280-settings` at `db65bd9ea8` shows payment status. Neither supplies the email wording.

**Current design.** Lane F’s reproduction for `queue.md` A2493 at `57d41555fb` used `startServer`, `guestOrderHost` and guest HTTPS. Order 1 returned 200 on cancellation. After a simulated completed SumUp refund of 1,550 cents, local SMTP delivered “Factura rectificativa R/1” and “Total −15,50 €” alone (`receipts/a2493/1.eml`). English was unavailable for Spanish receipts, so `createCollectionOrder` found no match and `saleLanguageFor` used this venue’s Spanish. The correction inherits that language (`record-correction.ts:572`). Keep it.

**Pieces used.** [Emails](../../../DESIGN.md#emails), [Money](../../../DESIGN.md#money), `composeInvoiceEmail` and `renderEmail`. Lane P owns the design rule and words. Start with `orderCancelled` and `cardReturn` in `guest-menu.ts`, adding the number and covering Basque too.

1. Extend the read behind `correctsCancelledCollection` in `partial-corrective.ts`. Preserve its delivery decision. For `invoiceMail`, match the original customer order and guest address. Read the filed correction’s own `readCorrectionLegs` because `confirmedRefunds` includes earlier repayments. Require a refund reserved at cancellation (even a failed attempt, `closed-bill-money.ts:448`) to exclude earlier corrections sent late. Count completed SumUp card returns on that correction, including later retries. Require their applied cents to cover exactly the negative receipt total. Omit cash, mixed and pending repayments.
2. Pass one optional value (order number and amount going back) defined in shared code. After the sender, show “Your order 42 was cancelled.” and “€15.50 goes back to your card.” above the receipt in text and HTML, using the existing money formatter. Keep the subject, negative total, PDF and single delivery.
3. Per the watcher (27 December 04:54), leave Cloud facts unchanged. Record in the PR and `docs/backlog/till.md` before switch-on that Cloud venues await D784 with lane E.

**27 December, 04:59.** The watcher confirmed lane P’s wording in lane F’s questions.md. Use “Your order 42 was cancelled” and “€15.50 refunded to your card.” once the card refund is complete.

**27 December, 06:01.** The watcher cleared the review fixes in lane E’s questions.md. Replace the exact reservation time check with the correction’s opening time at or after cancellation. Require this correction to bring the receipt to zero. Show only what went back on this correction, including any returned tip. Keep the amount together in the new sentence.

**Checks.** Fail then pass with `--maxWorkers=2`. Exercise the mail read beside its existing refund fixtures in `collection-view.test.ts` (guest, replay, delayed partial, pending, failed then card, cash or mixed, different recipient) and `give-back.test.ts` (staff cancellation). In `invoice-email.test.ts` check both formats, Spanish and the unchanged receipt. Repeat the capture for Lane P and owner viewing before switch-on.

```
Land-check:
product: 45-115
tests: 40-145
files:
- apps/server/src/partial-corrective.ts
- apps/server/src/give-back.test.ts
- apps/server/src/bill-payments-loop.test.ts
- apps/server/src/i18n/email-copy.test.ts
- packages/ui-core/src/email.test.ts
- packages/shared/src/guest-email.ts
- packages/shared/src/index.ts
- docs/backlog/till.md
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
