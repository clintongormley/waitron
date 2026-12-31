import type { PaymentHost } from "./bill-payment-results.js";
import type { BillPaying } from "./table-pay-quote.js";
import type { PendingBillPayment } from "./till-app-types.js";
import type { BillPayConfirmDetail, PayRequest } from "../widgets/bill-pay-dialog.js";
import { listedMachineName } from "../widgets/outside-card.js";
import { readyPayReader } from "./pay-equipment.js";
import * as payInvoice from "./pay-invoice-choice.js";
import { shownInvoiceOf } from "./held-invoice.js";
import { confirmationOf, paymentAsk, submissionFor } from "./bill-payment.js";
import { paidDishes } from "./items-paid.js";
import * as items from "./pay-for-items.js";

export function confirmedPayment(
  app: PaymentHost,
  open: BillPaying,
  original: PayRequest,
  { readerId, simulationOutcome, quote, manualCard, ...detail }: BillPayConfirmDetail,
  onReceipt: NonNullable<PendingBillPayment["onReceipt"]>,
) {
  const asked = manualCard === undefined ? original : { ...original, card: manualCard };
  const key = open.billId;
  const preview = open.preview!;
  const revisions = quote?.revisions;
  const confirmation = items.withItems(
    confirmationOf(
      paymentAsk(asked.choice, asked.pay, open.expectedEdit),
      preview,
      asked.card?.entry === "reader"
        ? {
            ...asked.card,
            ...(readerId === undefined ? {} : { readerId }),
            ...(simulationOutcome === undefined ? {} : { simulationOutcome }),
          }
        : asked.card,
    ),
    asked,
    open.expectedEdit,
    revisions ?? (open.surface === "table" ? app.billRevisions() : {}),
  );
  // A tap while the card is out can change the phone’s reader before the answer.
  const ready = app.handheldMode()
    ? readyPayReader(app.deviceEquipment(), app.fixedPayReader())
    : null;
  const readerName =
    readerId !== undefined && ready?.id === readerId ? ready.name : app.readerName(readerId);
  const readerMakesSlip =
    asked.card?.entry === "reader" && app.readerMakesSlip(readerId ?? asked.card.readerId);
  const previous = app.unansweredPayments.get(key);
  const shownInvoice = shownInvoiceOf(payInvoice.payHeldInvoice(open, app.payInvoiceFacts()));
  const body = {
    ...confirmation,
    ...detail,
    ...(asked.useTip && { useTip: asked.useTip }),
    shownInvoice,
  };
  const keyed = submissionFor(open.billId, body, previous ?? null);
  const submission: PendingBillPayment =
    keyed === previous
      ? { ...previous, onReceipt }
      : {
          ...keyed,
          onReceipt,
          readerName,
          readerMakesSlip,
          dishes: paidDishes(asked, open.lines),
          shown: structuredClone({
            ...(open.found && open.printed ? { printed: true as const } : {}),
            asked: {
              ...asked,
              machineName: listedMachineName(asked.card, app.otherCardMachines()),
            },
            preview,
            expectedEdit: open.expectedEdit,
          }),
        };

  return submission;
}
